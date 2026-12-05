import {
  ClipType,
  EndType,
  FillRule,
  JoinType,
  PolyPathD,
  PolyTreeD,
  booleanOpDWithPolyTree,
  inflatePathsD,
  makePathD,
  unionD,
  type PathD,
  type PathsD,
} from 'clipper2-ts';
import type { LngLatRing, UtmPolygon, UtmRing } from './types';
import { polygonAreaUtm, ringToUtm, signedAreaUtm } from './projection';

const CLIPPER_PRECISION = 4; // 0.1 mm resolution in UTM metres

export function utmRingToPathD(ring: UtmRing): PathD {
  const flat: number[] = [];
  const n = ring.length;
  const isClosed =
    n > 1 &&
    Math.hypot(ring[0][0] - ring[n - 1][0], ring[0][1] - ring[n - 1][1]) < 1e-6;
  const limit = isClosed ? n - 1 : n;
  for (let i = 0; i < limit; i++) {
    flat.push(ring[i][0], ring[i][1]);
  }
  return makePathD(flat);
}

export function pathDToUtmRing(path: PathD): UtmRing {
  return path.map((pt) => [pt.x, pt.y]);
}

export function utmPolygonsToPathsD(polys: UtmPolygon[]): PathsD {
  const paths: PathsD = [];
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i++) {
      const ring = poly[i];
      if (ring.length < 3) continue;
      // Ensure CCW for outer (i === 0), CW for holes (i > 0)
      const area = signedAreaUtm(ring);
      const wantPositive = i === 0;
      const ordered = (area >= 0) === wantPositive ? ring : [...ring].reverse();
      paths.push(utmRingToPathD(ordered));
    }
  }
  return paths;
}

function extractNodePolygons(node: PolyPathD, out: UtmPolygon[]): void {
  const polyPath = node.poly;
  if (!polyPath || polyPath.length < 3) {
    for (let i = 0; i < node.count; i++) {
      extractNodePolygons(node.child(i), out);
    }
    return;
  }

  let outer = pathDToUtmRing(polyPath);
  if (signedAreaUtm(outer) < 0) outer = [...outer].reverse();

  const holes: UtmRing[] = [];
  for (let i = 0; i < node.count; i++) {
    const holeNode = node.child(i);
    if (holeNode.poly && holeNode.poly.length >= 3) {
      let holeRing = pathDToUtmRing(holeNode.poly);
      if (signedAreaUtm(holeRing) > 0) holeRing = [...holeRing].reverse();
      if (Math.abs(signedAreaUtm(holeRing)) > 0.01) {
        holes.push(holeRing);
      }
    }
    // Nested islands inside holes become separate outer polygons
    for (let j = 0; j < holeNode.count; j++) {
      extractNodePolygons(holeNode.child(j), out);
    }
  }

  const assembled: UtmPolygon = [outer, ...holes];
  if (polygonAreaUtm(assembled) > 0.05) {
    out.push(assembled);
  }
}

export function polyTreeToUtmPolygons(tree: PolyTreeD): UtmPolygon[] {
  const out: UtmPolygon[] = [];
  for (let i = 0; i < tree.count; i++) {
    extractNodePolygons(tree.child(i), out);
  }
  return out;
}

export function booleanOpUtm(
  clipType: ClipType,
  subject: UtmPolygon[],
  clip: UtmPolygon[] | null,
  fillRule: FillRule = FillRule.NonZero
): UtmPolygon[] {
  if (subject.length === 0) return [];
  const subjPaths = utmPolygonsToPathsD(subject);
  const clipPaths = clip && clip.length > 0 ? utmPolygonsToPathsD(clip) : null;
  const tree = new PolyTreeD();
  booleanOpDWithPolyTree(clipType, subjPaths, clipPaths, tree, fillRule, CLIPPER_PRECISION);
  return polyTreeToUtmPolygons(tree);
}

export function differenceUtm(subject: UtmPolygon[], clip: UtmPolygon[]): UtmPolygon[] {
  if (subject.length === 0) return [];
  if (clip.length === 0) return subject;
  return booleanOpUtm(ClipType.Difference, subject, clip);
}

export function intersectUtm(subject: UtmPolygon[], clip: UtmPolygon[]): UtmPolygon[] {
  if (subject.length === 0 || clip.length === 0) return [];
  return booleanOpUtm(ClipType.Intersection, subject, clip);
}

export function unionUtm(subject: UtmPolygon[]): UtmPolygon[] {
  if (subject.length === 0) return [];
  return booleanOpUtm(ClipType.Union, subject, null);
}

/**
 * Buffers an open polyline segment into a capsule polygon of radius `distanceM`.
 * Used for exact Euclidean per-edge setbacks (handles concave/reflex corners accurately).
 */
export function makeEdgeCapsuleUtm(
  p1: [number, number],
  p2: [number, number],
  distanceM: number,
  arcTolerance = 0.05
): UtmPolygon[] {
  if (distanceM <= 0.001) return [];
  const segPath = makePathD([p1[0], p1[1], p2[0], p2[1]]);
  const inflated = inflatePathsD(
    [segPath],
    distanceM,
    JoinType.Round,
    EndType.Round,
    2.0,
    CLIPPER_PRECISION,
    arcTolerance
  );
  const out: UtmPolygon[] = [];
  for (const path of inflated) {
    if (path.length < 3) continue;
    let ring = pathDToUtmRing(path);
    if (signedAreaUtm(ring) < 0) ring = ring.reverse();
    const poly: UtmPolygon = [ring];
    if (polygonAreaUtm(poly) > 0.05) {
      out.push(poly);
    }
  }
  return out;
}

/**
 * Builds an inward half-space strip from edge (p1 -> p2) along inwardNormal by `depthM`,
 * extended along the edge tangent by `extendM` on both sides (for height-plane clipping).
 */
export function makeInwardHalfSpaceStripUtm(
  p1: [number, number],
  p2: [number, number],
  inwardNormal: [number, number],
  depthM: number,
  extendM = 1000
): UtmPolygon | null {
  if (depthM <= 0.001) return null;
  const dx = p2[0] - p1[0];
  const dy = p2[1] - p1[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return null;
  const ux = dx / len;
  const uy = dy / len;

  // Start slightly outward (-0.5m) so boundary collinearities clip cleanly
  const outPush = -0.5;
  const ax = p1[0] - ux * extendM + inwardNormal[0] * outPush;
  const ay = p1[1] - uy * extendM + inwardNormal[1] * outPush;
  const bx = p2[0] + ux * extendM + inwardNormal[0] * outPush;
  const by = p2[1] + uy * extendM + inwardNormal[1] * outPush;
  const cx = p2[0] + ux * extendM + inwardNormal[0] * depthM;
  const cy = p2[1] + uy * extendM + inwardNormal[1] * depthM;
  const ddx = p1[0] - ux * extendM + inwardNormal[0] * depthM;
  const ddy = p1[1] - uy * extendM + inwardNormal[1] * depthM;

  let ring: UtmRing = [
    [ax, ay],
    [bx, by],
    [cx, cy],
    [ddx, ddy],
  ];
  if (signedAreaUtm(ring) < 0) ring = ring.reverse();
  return [ring];
}

export function offsetPolygonsUtm(polys: UtmPolygon[], deltaM: number): UtmPolygon[] {
  if (polys.length === 0) return [];
  if (Math.abs(deltaM) < 1e-4) return polys;
  const paths = utmPolygonsToPathsD(polys);
  const inflated = inflatePathsD(
    paths,
    deltaM,
    JoinType.Miter,
    EndType.Polygon,
    2.5,
    CLIPPER_PRECISION,
    0.05
  );
  const tree = new PolyTreeD();
  booleanOpDWithPolyTree(ClipType.Union, inflated, null, tree, FillRule.NonZero, CLIPPER_PRECISION);
  return polyTreeToUtmPolygons(tree);
}

/**
 * Trims a polygon set cleanly via binary-search inward offset so its total area
 * matches `targetAreaSqm` (while staying strictly inside `polys`), ensuring
 * sum(floor areas) === total GFA for the top FAR-truncated slice.
 */
export function trimPolygonsToTargetArea(
  polys: UtmPolygon[],
  targetAreaSqm: number
): UtmPolygon[] {
  if (polys.length === 0 || targetAreaSqm <= 0.5) return [];
  const fullArea = polys.reduce((acc, p) => acc + polygonAreaUtm(p), 0);
  if (fullArea <= targetAreaSqm + 0.25) return polys;

  // Binary search inward offset delta in [0, maxRadius]
  let lo = 0;
  let hi = Math.sqrt(fullArea) * 0.75;
  let best = polys;
  for (let iter = 0; iter < 13; iter++) {
    const mid = (lo + hi) * 0.5;
    const candidate = offsetPolygonsUtm(polys, -mid);
    const area = candidate.reduce((acc, p) => acc + polygonAreaUtm(p), 0);
    if (area > targetAreaSqm) {
      lo = mid;
    } else {
      best = candidate;
      hi = mid;
      if (targetAreaSqm - area < 0.05) break;
    }
  }
  const bestArea = best.reduce((acc, p) => acc + polygonAreaUtm(p), 0);
  if (best.length > 0 && bestArea >= 1.0 && bestArea <= targetAreaSqm) {
    return best;
  }

  // Fallback for ultra-thin slivers: scale largest polygon uniformly around its centroid
  const largest = [...polys].sort((a, b) => polygonAreaUtm(b) - polygonAreaUtm(a))[0];
  const lArea = polygonAreaUtm(largest);
  if (lArea <= 0.5) return [];
  const scale = Math.sqrt(Math.min(1, targetAreaSqm / lArea));
  const outer = largest[0];
  let cx = 0;
  let cy = 0;
  for (const [x, y] of outer) {
    cx += x;
    cy += y;
  }
  cx /= outer.length;
  cy /= outer.length;
  const scaled: UtmPolygon = largest.map((ring) =>
    ring.map(([x, y]) => [cx + (x - cx) * scale, cy + (y - cy) * scale] as [number, number])
  );
  return intersectUtm(polys, [scaled]);
}

function segmentsIntersectProper(
  a: [number, number],
  b: [number, number],
  c: [number, number],
  d: [number, number]
): boolean {
  const cross = (p: [number, number], q: [number, number], r: [number, number]) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) &&
    ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6));
}

export function hasSelfIntersection(ring: UtmRing): boolean {
  const n = ring.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = ring[j];
      const d = ring[(j + 1) % n];
      if (segmentsIntersectProper(a, b, c, d)) return true;
    }
  }
  return false;
}

export interface ValidatedPlot {
  valid: boolean;
  errorMessage?: string;
  outerRingUtm: UtmRing;
  areaSqm: number;
  repairedFromSelfIntersection: boolean;
  warnings: string[];
}

export function validateAndRepairPlot(plotRingLngLat: LngLatRing): ValidatedPlot {
  const warnings: string[] = [];
  if (!plotRingLngLat || plotRingLngLat.length < 3) {
    return {
      valid: false,
      errorMessage: 'Plot must have at least 3 vertices.',
      outerRingUtm: [],
      areaSqm: 0,
      repairedFromSelfIntersection: false,
      warnings,
    };
  }

  const rawUtm = ringToUtm(plotRingLngLat);
  // Strip closing duplicate and consecutive near-duplicates (< 0.2 m)
  const deduped: UtmRing = [];
  for (const pt of rawUtm) {
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) >= 0.2) {
      deduped.push(pt);
    }
  }
  if (
    deduped.length > 1 &&
    Math.hypot(deduped[0][0] - deduped[deduped.length - 1][0], deduped[0][1] - deduped[deduped.length - 1][1]) < 0.2
  ) {
    deduped.pop();
  }

  if (deduped.length < 3) {
    return {
      valid: false,
      errorMessage: 'Plot collapses to fewer than 3 distinct vertices.',
      outerRingUtm: [],
      areaSqm: 0,
      repairedFromSelfIntersection: false,
      warnings,
    };
  }

  const selfIntersecting = hasSelfIntersection(deduped);
  let repairedRing = deduped;
  if (signedAreaUtm(repairedRing) < 0) {
    repairedRing = [...repairedRing].reverse();
  }

  if (selfIntersecting) {
    warnings.push('Self-intersecting polygon detected and automatically repaired via Clipper union.');
    const path = utmRingToPathD(repairedRing);
    const repaired = unionD([path], FillRule.EvenOdd, CLIPPER_PRECISION);
    const tree = new PolyTreeD();
    booleanOpDWithPolyTree(ClipType.Union, repaired, null, tree, FillRule.NonZero, CLIPPER_PRECISION);
    const polys = polyTreeToUtmPolygons(tree);
    if (polys.length === 0) {
      return {
        valid: false,
        errorMessage: 'Self-intersecting polygon could not be repaired into a valid area.',
        outerRingUtm: [],
        areaSqm: 0,
        repairedFromSelfIntersection: true,
        warnings,
      };
    }
    polys.sort((a, b) => polygonAreaUtm(b) - polygonAreaUtm(a));
    if (polys.length > 1) {
      warnings.push('Self-intersection split plot into multiple regions; using largest parcel.');
    }
    repairedRing = polys[0][0];
    if (signedAreaUtm(repairedRing) < 0) {
      repairedRing = [...repairedRing].reverse();
    }
  }

  const areaSqm = Math.abs(signedAreaUtm(repairedRing));
  if (areaSqm < 25) {
    return {
      valid: false,
      errorMessage: `Plot area (${areaSqm.toFixed(1)} m²) is below minimum feasible parcel threshold (25 m²).`,
      outerRingUtm: repairedRing,
      areaSqm,
      repairedFromSelfIntersection: selfIntersecting,
      warnings,
    };
  }

  if (areaSqm < 100) {
    warnings.push(`Very small plot (${areaSqm.toFixed(0)} m²); setbacks may consume the entire buildable footprint.`);
  }

  return {
    valid: true,
    outerRingUtm: repairedRing,
    areaSqm,
    repairedFromSelfIntersection: selfIntersecting,
    warnings,
  };
}
