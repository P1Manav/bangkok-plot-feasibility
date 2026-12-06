import type {
  ChecklistItem,
  ConceptDesign,
  FloorSlice,
  FloorUseType,
  ParkingStrategy,
  ResolvedEdgeInfo,
  RulesPack,
  SetbackBandMode,
  UtmPolygon,
  UtmRing,
} from './types';
import {
  differenceUtm,
  intersectUtm,
  offsetPolygonsUtm,
  trimPolygonsToTargetArea,
  unionUtm,
} from './polygonOps';
import { polygonAreaUtm, polygonsAreaUtm, polygonsUtmToLngLat } from './projection';
import {
  computeNeighbourSetback,
  computeRoadSetbackForWidth,
  type ResolvedRegulationContext,
} from './rulesResolver';

function pointInRing(pt: [number, number], ring: UtmRing): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect =
      yi > pt[1] !== yj > pt[1] &&
      pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInUtmPolygons(pt: [number, number], polys: UtmPolygon[]): boolean {
  for (const poly of polys) {
    if (poly.length === 0 || !pointInRing(pt, poly[0])) continue;
    let inHole = false;
    for (let h = 1; h < poly.length; h++) {
      if (pointInRing(pt, poly[h])) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

function rotatePoint(pt: [number, number], angleRad: number): [number, number] {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return [pt[0] * c - pt[1] * s, pt[0] * s + pt[1] * c];
}

/**
 * Finds the largest axis-aligned rectangle inside `polys` rotated by `-angleRad`,
 * clipped back against `polys` to guarantee 100% containment even on concave shapes.
 */
function findLargestOrientedRectangle(
  polys: UtmPolygon[],
  angleRad: number
): UtmPolygon[] {
  if (polys.length === 0) return [];
  const rotPolys: UtmPolygon[] = polys.map((poly) =>
    poly.map((ring) => ring.map((pt) => rotatePoint(pt, -angleRad)))
  );

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of rotPolys) {
    for (const [x, y] of poly[0]) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  const w = maxX - minX;
  const h = maxY - minY;
  if (w < 1 || h < 1) return [];

  const cols = 24;
  const rows = 24;
  const dx = w / cols;
  const dy = h / rows;

  const heights = new Array<number>(cols).fill(0);
  let bestArea = 0;
  let bestRect = { r0: 0, c0: 0, r1: -1, c1: -1 };

  for (let r = 0; r < rows; r++) {
    const cy = minY + (r + 0.5) * dy;
    for (let c = 0; c < cols; c++) {
      const cx = minX + (c + 0.5) * dx;
      heights[c] = pointInUtmPolygons([cx, cy], rotPolys) ? heights[c] + 1 : 0;
    }

    const stack: number[] = [];
    for (let c = 0; c <= cols; c++) {
      const curH = c === cols ? 0 : heights[c];
      while (stack.length > 0 && heights[stack[stack.length - 1]] > curH) {
        const top = stack.pop()!;
        const rectH = heights[top];
        const left = stack.length === 0 ? 0 : stack[stack.length - 1] + 1;
        const rectW = c - left;
        const area = rectW * dx * (rectH * dy);
        if (area > bestArea) {
          bestArea = area;
          bestRect = { r0: r - rectH + 1, c0: left, r1: r, c1: c - 1 };
        }
      }
      stack.push(c);
    }
  }

  if (bestRect.r1 < bestRect.r0 || bestRect.c1 < bestRect.c0) {
    return polys;
  }

  const x0 = minX + bestRect.c0 * dx + 0.15;
  const x1 = minX + (bestRect.c1 + 1) * dx - 0.15;
  const y0 = minY + bestRect.r0 * dy + 0.15;
  const y1 = minY + (bestRect.r1 + 1) * dy - 0.15;
  if (x1 - x0 < 2 || y1 - y0 < 2) return polys;

  const rectUtm: UtmRing = [
    rotatePoint([x0, y0], angleRad),
    rotatePoint([x1, y0], angleRad),
    rotatePoint([x1, y1], angleRad),
    rotatePoint([x0, y1], angleRad),
  ];
  const clipped = intersectUtm(polys, [[rectUtm]]);
  return clipped.length > 0 ? clipped : polys;
}

function pointToSegmentDist(
  p: [number, number],
  a: [number, number],
  b: [number, number]
): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  const t =
    lenSq > 1e-9
      ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq))
      : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function orient2D(a: [number, number], b: [number, number], c: [number, number]): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function segmentsIntersect(
  a1: [number, number],
  a2: [number, number],
  b1: [number, number],
  b2: [number, number]
): boolean {
  const o1 = orient2D(a1, a2, b1);
  const o2 = orient2D(a1, a2, b2);
  const o3 = orient2D(b1, b2, a1);
  const o4 = orient2D(b1, b2, a2);
  return (
    ((o1 > 1e-6 && o2 < -1e-6) || (o1 < -1e-6 && o2 > 1e-6)) &&
    ((o3 > 1e-6 && o4 < -1e-6) || (o3 < -1e-6 && o4 > 1e-6))
  );
}

function segmentToSegmentDist(
  a1: [number, number],
  a2: [number, number],
  b1: [number, number],
  b2: [number, number]
): number {
  if (segmentsIntersect(a1, a2, b1, b2)) return 0;
  return Math.min(
    pointToSegmentDist(a1, b1, b2),
    pointToSegmentDist(a2, b1, b2),
    pointToSegmentDist(b1, a1, a2),
    pointToSegmentDist(b2, a1, a2)
  );
}

/**
 * 1.4 Independent shoelace area directly from polygon coordinates (not precomputed floor properties).
 */
function shoelaceSignedArea(ring: UtmRing): number {
  if (ring.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    sum += x1 * y2 - x2 * y1;
  }
  return 0.5 * sum;
}

function independentPolygonsArea(polys: UtmPolygon[]): number {
  let total = 0;
  for (const poly of polys) {
    if (poly.length === 0) continue;
    let pArea = Math.abs(shoelaceSignedArea(poly[0]));
    for (let h = 1; h < poly.length; h++) {
      pArea -= Math.abs(shoelaceSignedArea(poly[h]));
    }
    total += Math.max(0, pArea);
  }
  return total;
}

/**
 * 1.2 Exact per-edge setback audit across all floor slices & edges.
 */
function verifyPerEdgeSetbacks(
  slices: FloorSlice[],
  edges: ResolvedEdgeInfo[],
  maxHeightM: number,
  totalGfaSqm: number,
  pack: RulesPack,
  setbackBandMode: SetbackBandMode = 'whole_building'
): {
  pass: boolean;
  minClearanceM: number;
  worstEdgeIndex: number | null;
  worstActualM: number;
  worstRequiredM: number;
  summary: string;
} {
  if (slices.length === 0 || edges.length === 0) {
    return {
      pass: false,
      minClearanceM: 0,
      worstEdgeIndex: null,
      worstActualM: 0,
      worstRequiredM: 0,
      summary: 'No floor plates generated',
    };
  }

  const r = pack.rules;
  const isHighRiseOrXL =
    maxHeightM >= r.highRiseHeightThresholdM.value - 1e-4 ||
    totalGfaSqm >= r.extraLargeGfaThresholdSqm.value - 1e-4;
  // Whole-building conservative height band vs per-wall stepped band
  const governingBandH = isHighRiseOrXL
    ? r.highRiseHeightThresholdM.value
    : maxHeightM <= 9.0
      ? 6.4
      : 16.0;

  let globalMinDist = Infinity;
  let worstMargin = Infinity;
  let worstEdgeIndex = 0;
  let worstActualM = 0;
  let worstRequiredM = 0;

  for (const edge of edges) {
    const reqForBand = (bandH: number) =>
      isHighRiseOrXL
        ? r.highRiseAllSidesSetbackM.value
        : edge.role === 'road'
          ? computeRoadSetbackForWidth(edge.roadWidthM, bandH, pack)
          : computeNeighbourSetback(bandH, pack);

    let edgeMinDist = Infinity;
    let edgeWorstMargin = Infinity;
    let edgeWorstActual = 0;
    let edgeWorstReq = reqForBand(governingBandH);

    const isFixedBand = setbackBandMode !== 'per_wall' || isHighRiseOrXL;
    let lastPolysRef: UtmPolygon[] | null = null;
    let lastBandH = -1;
    let lastMinDist = Infinity;
    for (const slice of slices) {
      const bandH = isFixedBand
        ? governingBandH
        : slice.heightM <= 9.0 + 1e-4
          ? 6.4
          : 16.0;
      const sliceReq = reqForBand(bandH);
      let sliceMin: number;
      if (slice.polygonsUtm === lastPolysRef && bandH === lastBandH) {
        sliceMin = lastMinDist;
      } else {
        sliceMin = Infinity;
        for (const poly of slice.polygonsUtm) {
          if (poly.length === 0) continue;
          const ring = poly[0];
          for (let i = 0; i < ring.length; i++) {
            const d = segmentToSegmentDist(
              ring[i],
              ring[(i + 1) % ring.length],
              edge.startUtm,
              edge.endUtm
            );
            if (d < sliceMin) sliceMin = d;
          }
        }
        lastPolysRef = slice.polygonsUtm;
        lastBandH = bandH;
        lastMinDist = sliceMin;
      }
      if (sliceMin < edgeMinDist) edgeMinDist = sliceMin;
      const m = sliceMin - sliceReq;
      if (m < edgeWorstMargin) {
        edgeWorstMargin = m;
        edgeWorstActual = sliceMin;
        edgeWorstReq = sliceReq;
      }
    }

    if (edgeMinDist < globalMinDist) globalMinDist = edgeMinDist;
    if (edgeWorstMargin < worstMargin) {
      worstMargin = edgeWorstMargin;
      worstEdgeIndex = edge.index;
      worstActualM = edgeWorstActual;
      worstRequiredM = edgeWorstReq;
    }
  }

  const pass = worstMargin + 0.08 >= 0;
  const worstRole = edges[worstEdgeIndex]?.role === 'road' ? 'road' : 'neighbour';
  return {
    pass,
    minClearanceM: Number.isFinite(globalMinDist) ? Math.round(globalMinDist * 100) / 100 : 0,
    worstEdgeIndex,
    worstActualM: Math.round(worstActualM * 100) / 100,
    worstRequiredM: Math.round(worstRequiredM * 100) / 100,
    summary: `Edge #${worstEdgeIndex + 1} (${worstRole}): ${worstActualM.toFixed(2)} m vs >= ${worstRequiredM.toFixed(2)} m`,
  };
}

/**
 * 1.3 Independent height-plane verifier over vertices and edge midpoints against every road edge,
 * honouring strictly documented MR 55 Cl. 45/46 corner or flanking exemptions.
 */
function verifyHeightPlaneIndependently(
  slices: FloorSlice[],
  edges: ResolvedEdgeInfo[],
  pack: RulesPack
): { pass: boolean; worstMarginM: number; detail: string } {
  const roadEdges = edges.filter((e) => e.role === 'road');
  if (slices.length === 0 || roadEdges.length === 0) {
    return {
      pass: true,
      worstMarginM: 0,
      detail: roadEdges.length === 0 ? 'No road edges (capped <23 m)' : 'No floors',
    };
  }

  const slope = pack.rules.heightPlaneSlopeFactor.value;
  const cornerMax = pack.rules.cornerUnequalRoadMaxNarrowLengthM.value; // 60 m
  const flankMax = pack.rules.unequalFlankingMaxDistanceM.value; // 60 m

  let worstMargin = Infinity;
  let worstDetail = 'All floor vertices & edge samples within 2x road plane';

  // Audit only the highest slice in each consecutive run of identical footprint polygons
  // (for equal horizontal coordinates, higher heightM strictly dominates all lower slices).
  const peakSlices: FloorSlice[] = [];
  for (let i = 0; i < slices.length; i++) {
    if (i === slices.length - 1 || slices[i].polygonsUtm !== slices[i + 1].polygonsUtm) {
      peakSlices.push(slices[i]);
    }
  }

  for (const road of roadEdges) {
    const widerEdges = roadEdges.filter((w) => w.roadWidthM > road.roadWidthM + 0.05);

    for (const slice of peakSlices) {
      for (const poly of slice.polygonsUtm) {
        if (poly.length === 0) continue;
        const ring = poly[0];
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i];
          const b = ring[(i + 1) % ring.length];
          for (const t of [0, 0.5]) {
            const pt: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            const d = pointToSegmentDist(pt, road.startUtm, road.endUtm);
            const limitH = slope * (d + road.roadWidthM);
            const margin = limitH - slice.heightM;

            if (margin + 0.15 >= 0) {
              if (margin < worstMargin) worstMargin = margin;
              continue;
            }

            // Test documented MR 55 Cl. 45 / 46 exemption against genuinely wider adjacent or flanking road
            let exempted = false;
            for (const wide of widerEdges) {
              const corners: Array<[[number, number], [number, number], [number, number]]> = [
                [road.startUtm, road.endUtm, wide.startUtm],
                [road.startUtm, road.endUtm, wide.endUtm],
                [road.endUtm, road.startUtm, wide.startUtm],
                [road.endUtm, road.startUtm, wide.endUtm],
              ];
              let sharedCorner: { corner: [number, number]; away: [number, number] } | null = null;
              for (const [nc, na, wpt] of corners) {
                if (Math.hypot(nc[0] - wpt[0], nc[1] - wpt[1]) <= 0.5) {
                  sharedCorner = { corner: nc, away: na };
                  break;
                }
              }

              if (sharedCorner) {
                const dx = sharedCorner.away[0] - sharedCorner.corner[0];
                const dy = sharedCorner.away[1] - sharedCorner.corner[1];
                const len = Math.hypot(dx, dy);
                const alongProj =
                  len > 1e-6
                    ? ((pt[0] - sharedCorner.corner[0]) * dx +
                        (pt[1] - sharedCorner.corner[1]) * dy) /
                      len
                    : Infinity;
                const dWide = pointToSegmentDist(pt, wide.startUtm, wide.endUtm);
                const wideLimitH = slope * (dWide + wide.roadWidthM);
                if (alongProj <= cornerMax + 0.25 && slice.heightM <= wideLimitH + 0.15) {
                  exempted = true;
                  break;
                }
              } else {
                const dotN =
                  road.inwardNormalUtm[0] * wide.inwardNormalUtm[0] +
                  road.inwardNormalUtm[1] * wide.inwardNormalUtm[1];
                const sep = segmentToSegmentDist(road.startUtm, road.endUtm, wide.startUtm, wide.endUtm);
                if (dotN < -0.35 && sep <= flankMax + 0.25) {
                  const dWide = pointToSegmentDist(pt, wide.startUtm, wide.endUtm);
                  const wideLimitH = slope * (dWide + wide.roadWidthM);
                  if (dWide <= flankMax + 0.25 && slice.heightM <= wideLimitH + 0.15) {
                    exempted = true;
                    break;
                  }
                }
              }
            }

            if (!exempted && margin < worstMargin) {
              worstMargin = margin;
              worstDetail = `${slice.floorNumber}F (${slice.heightM.toFixed(1)}m) exceeds ${limitH.toFixed(1)}m limit on Edge #${road.index + 1} (${road.roadWidthM}m road)`;
            }
          }
        }
      }
    }
  }

  return {
    pass: worstMargin + 0.15 >= 0,
    worstMarginM: Number.isFinite(worstMargin) ? Math.round(worstMargin * 100) / 100 : 0,
    detail: worstDetail,
  };
}

/**
 * 1.5 Compute ground coverage as union of ALL floor footprints projected to ground (captures overhangs/cantilevers).
 */
export function computeProjectedFootprintUnionArea(slices: FloorSlice[]): number {
  if (slices.length === 0) return 0;
  const seenSlices = new Set<UtmPolygon[]>();
  const uniquePolys: UtmPolygon[] = [];
  for (const s of slices) {
    if (seenSlices.has(s.polygonsUtm)) continue;
    seenSlices.add(s.polygonsUtm);
    for (const p of s.polygonsUtm) {
      uniquePolys.push(p);
    }
  }
  if (seenSlices.size === 1) {
    return Math.round(polygonsAreaUtm(slices[0].polygonsUtm) * 100) / 100;
  }
  const groundUnion = unionUtm(uniquePolys);
  return Math.round(polygonsAreaUtm(groundUnion) * 100) / 100;
}

/**
 * Exported helper for Concept checklist evaluation (also testable directly on synthetic cantilevered slices).
 */
export function buildChecklist(
  slices: FloorSlice[],
  totalGfaSqm: number,
  maxHeightM: number,
  plotAreaSqm: number,
  ctx: ResolvedRegulationContext,
  pack: RulesPack,
  parkingStrategy: ParkingStrategy,
  parkingSpacesProvided: number,
  parkingSpacesRequired: number,
  parkingStrategiesTried: string[] = [],
  usedPodiumFallback = false,
  setbackBandMode: SetbackBandMode = 'whole_building',
  farTotalGfaSqmInput?: number,
  basementGfaCountedSqm = 0,
  podiumParkingGfaExcludedSqm = 0,
  precomputedGroundUnionArea?: number
): {
  checklist: ChecklistItem[];
  overallPass: boolean;
  openSpaceSqm: number;
  osrActualPercent: number;
  openSpacePlotPercent: number;
  groundFootprintAreaSqm: number;
  minEdgeClearanceM: number;
  worstSetbackEdgeIndex: number | null;
} {
  const r = pack.rules;
  const bt = ctx.buildingCfg;
  const farTotalGfaSqm = farTotalGfaSqmInput ?? totalGfaSqm;
  const farUsed = plotAreaSqm > 0 ? farTotalGfaSqm / plotAreaSqm : 0;

  // 1.5 True footprint union across ALL floors projected onto ground
  const groundFootprintAreaSqm =
    precomputedGroundUnionArea !== undefined
      ? precomputedGroundUnionArea
      : computeProjectedFootprintUnionArea(slices);
  const openSpaceSqm = Math.max(0, plotAreaSqm - groundFootprintAreaSqm);
  const osrActualPercent = farTotalGfaSqm > 0 ? (openSpaceSqm / farTotalGfaSqm) * 100 : 100;
  const openSpacePlotPercent = plotAreaSqm > 0 ? (openSpaceSqm / plotAreaSqm) * 100 : 0;

  const isHighRise = maxHeightM >= r.highRiseHeightThresholdM.value - 1e-4;
  const isExtraLarge = totalGfaSqm >= r.extraLargeGfaThresholdSqm.value - 1e-4;

  const minOsrRequiredSqm = bt.osrApplies ? (r.osrMinPercent.value / 100) * farTotalGfaSqm : 0;
  const minPlotOpenPct = bt.bcaMinOpenSpacePlotPercent?.value ?? r.bcaOpenSpaceMinPercentHighRise.value;
  const minBcaOpenSqm = (minPlotOpenPct / 100) * plotAreaSqm;
  const osrPass = openSpaceSqm + 0.5 >= Math.max(minOsrRequiredSqm, minBcaOpenSqm);

  const farPass =
    farTotalGfaSqm <= ctx.maxAllowedGfaSqm + 0.5 && farUsed <= ctx.effectiveFarCap + 0.005;

  // 1.3 Separate independent Height Plane check AND separate 23m/10m Road Cap check
  const hpAudit = verifyHeightPlaneIndependently(slices, ctx.edges, pack);
  const roadCapPass = maxHeightM <= ctx.effectiveHeightCapM + 0.05;
  const hasRoadFrontage = ctx.roadEdges.length > 0;

  const highRiseGatePass =
    !isHighRise && !isExtraLarge
      ? true
      : totalGfaSqm > 30000
        ? ctx.maxQualifiedFrontageRoadWidthM >= r.highRiseOver30000MinRoadWidthM.value
        : ctx.maxQualifiedFrontageRoadWidthM >= r.highRiseUnder30000MinRoadWidthM.value;

  const typeZoningGatePass =
    ctx.typeGateAllowedGfaCapSqm === null || totalGfaSqm <= ctx.typeGateAllowedGfaCapSqm + 0.5;

  // 1.2 Exact per-edge setback audit
  const sbAudit = verifyPerEdgeSetbacks(slices, ctx.edges, maxHeightM, totalGfaSqm, pack, setbackBandMode);

  // 1.4 Independent polygon shoelace sum vs reported GFA & table sum (+ net/core sanity)
  const indPolySum = Math.round(
    slices.reduce((acc, s) => acc + independentPolygonsArea(s.polygonsUtm), 0) * 100
  ) / 100;
  const reportedTableSum =
    Math.round(slices.reduce((acc, s) => acc + s.footprintAreaSqm, 0) * 100) / 100;
  const hasPerFloorNetCore = slices.some((s) => s.netUsableAreaSqm !== undefined);
  const netCoreMismatch = hasPerFloorNetCore
    ? slices.some(
        (s) =>
          s.useType !== 'Parking' &&
          Math.abs((s.netUsableAreaSqm ?? 0) + (s.coreAreaSqm ?? 0) - s.footprintAreaSqm) > 0.05
      )
    : false;
  const reconciliationPass =
    !netCoreMismatch &&
    Math.abs(indPolySum - totalGfaSqm) < Math.max(0.5, slices.length * 0.05) &&
    Math.abs(indPolySum - reportedTableSum) < Math.max(0.5, slices.length * 0.05);

  // 1.8 Parking pass/fail check
  const parkingPass = parkingSpacesProvided >= parkingSpacesRequired;
  const avgUnitSize = r.assumedAvgCondoUnitSizeSqm?.value ?? 35;

  const checklist: ChecklistItem[] = [
    {
      id: 'road_frontage',
      label: 'Public Road Frontage',
      pass: hasRoadFrontage,
      actual: hasRoadFrontage
        ? `${ctx.roadEdges.length} road edge(s), max ${ctx.maxRoadWidthM.toFixed(1)} m (${ctx.maxRoadFrontageM.toFixed(1)} m frontage)`
        : '0 road edges selected',
      limit: '>= 1 public road edge (>= 12 m frontage & >= 10 m width for >= 23 m high-rise)',
      reason: !hasRoadFrontage
        ? 'No road frontage selected — illustrative only (not buildable as drawn; requires >= 1 public road edge)'
        : !ctx.highRiseAllowed
          ? ctx.heightCapReason
          : 'Site connects to qualifying public road frontage',
      fixHint: hasRoadFrontage
        ? undefined
        : 'Click "Mark nearest edge as road" or toggle an edge to Road in the Edge Editor.',
      ruleId: 'highRiseUnder30000MinRoadWidthM',
      clause: 'MR33 Cl. 2 / MR55 Cl. 41',
      status: 'verified',
    },
    {
      id: 'far',
      label: 'Floor Area Ratio (FAR)',
      pass: farPass,
      actual:
        basementGfaCountedSqm > 0
          ? `${farUsed.toFixed(2)}:1 (${Math.round(farTotalGfaSqm).toLocaleString()} m² incl. ${Math.round(basementGfaCountedSqm).toLocaleString()} m² basement)`
          : podiumParkingGfaExcludedSqm > 0
            ? `${farUsed.toFixed(2)}:1 (${Math.round(farTotalGfaSqm).toLocaleString()} m² excl. ${Math.round(podiumParkingGfaExcludedSqm).toLocaleString()} m² podium parking)`
            : `${farUsed.toFixed(2)}:1 (${Math.round(farTotalGfaSqm).toLocaleString()} m²)`,
      limit: `<= ${ctx.effectiveFarCap.toFixed(2)}:1 (${Math.round(ctx.maxAllowedGfaSqm).toLocaleString()} m²)`,
      reason: farPass ? 'Within zone FAR & bonus budget' : 'Exceeds allowed FAR GFA budget',
      fixHint: farPass
        ? undefined
        : 'Reduce tower floorplate or floor count, toggle non-FAR basement interpretation if applicable, or enable an eligible FAR bonus.',
      ruleId: 'farBase',
      clause: r.farBase.source.clause,
      status: r.farBase.status,
      matchTier: r.farBase.matchTier,
    },
    {
      id: 'osr',
      label: `Open Space Ratio (OSR + ${minPlotOpenPct}% BCA Floor)`,
      pass: osrPass,
      actual: `${osrActualPercent.toFixed(1)}% GFA (${openSpacePlotPercent.toFixed(1)}% plot, ${Math.round(openSpaceSqm)} m² free)`,
      limit: `>= ${r.osrMinPercent.value}% GFA & >= ${minPlotOpenPct}% plot (${Math.round(Math.max(minOsrRequiredSqm, minBcaOpenSqm))} m²)`,
      reason: osrPass
        ? `Union footprint ${Math.round(groundFootprintAreaSqm)} m² leaves required uncovered open space`
        : `Projected union footprint ${Math.round(groundFootprintAreaSqm)} m² leaves insufficient uncovered open space`,
      fixHint: osrPass
        ? undefined
        : 'Shrink podium/ground footprint or eliminate upper cantilevers to increase uncovered site area.',
      ruleId: 'osrMinPercent',
      clause: `${r.osrMinPercent.source.clause} & ${bt.bcaMinOpenSpacePlotPercent.source.clause}`,
      status: r.osrMinPercent.status,
      matchTier: r.osrMinPercent.matchTier,
    },
    {
      id: 'height_plane',
      label: '2x Road Height Plane',
      pass: hpAudit.pass,
      actual: `${maxHeightM.toFixed(1)} m (min margin ${hpAudit.worstMarginM.toFixed(1)} m)`,
      limit: 'h <= 2*(d + w) per road edge',
      reason: hpAudit.pass ? hpAudit.detail : hpAudit.detail,
      fixHint: hpAudit.pass
        ? undefined
        : 'Pull upper tower plates back from the narrower street edge or reduce floor count.',
      ruleId: 'heightPlaneSlopeFactor',
      clause: 'MR55 Cl. 44–46',
      status: r.heightPlaneSlopeFactor.status,
      matchTier: r.heightPlaneSlopeFactor.matchTier,
    },
    {
      id: 'height_cap',
      label: '23 m / 10 m Road Height Cap',
      pass: roadCapPass,
      actual: `${maxHeightM.toFixed(1)} m (${slices.length}F)`,
      limit: ctx.highRiseAllowed ? 'High-rise unlocked (>=10 m road)' : `< ${r.highRiseHeightThresholdM.value.toFixed(1)} m`,
      reason: roadCapPass ? 'Complies with road-width height cap' : ctx.heightCapReason,
      fixHint: roadCapPass
        ? undefined
        : 'Keep maximum roof height < 23.0 m or connect at least >= 12 m frontage to a >= 10 m public road.',
      ruleId: 'highRiseUnder30000MinRoadWidthM',
      clause: 'MR33 Cl. 2',
      status: 'verified',
      matchTier: r.highRiseUnder30000MinRoadWidthM.matchTier,
    },
    {
      id: 'setbacks',
      label: 'Per-Edge Setback Clearance',
      pass: sbAudit.pass,
      actual: sbAudit.summary,
      limit:
        isHighRise || isExtraLarge
          ? 'High-Rise / XL 6.0 m all sides'
          : setbackBandMode === 'per_wall'
            ? 'Per-wall stepped <23 m band (BMA 2544)'
            : 'Whole-building <23 m band (MR55 conservative)',
      reason: sbAudit.pass
        ? 'Every floor plate & edge clears its specific road/neighbour setback'
        : `Worst breach on ${sbAudit.summary}`,
      fixHint: sbAudit.pass
        ? undefined
        : 'Pull massing inside the highlighted setback band or drop height below 23 m / 9 m threshold.',
      ruleId: isHighRise || isExtraLarge ? 'highRiseAllSidesSetbackM' : 'setbackBandGovernsByWholeBuilding',
      clause: isHighRise || isExtraLarge ? 'MR33 Cl. 4' : 'MR55 Cl. 41 & 50 / BMA 2544 Cl. 54',
      status: isHighRise || isExtraLarge ? 'verified' : r.setbackBandGovernsByWholeBuilding.status,
      matchTier: isHighRise || isExtraLarge ? r.highRiseAllSidesSetbackM.matchTier : undefined,
    },
    {
      id: 'high_rise_road_gate',
      label: 'MR33 Access & Frontage Gate',
      pass: highRiseGatePass,
      actual: `${ctx.maxRoadWidthM.toFixed(1)} m road (${ctx.maxRoadFrontageM.toFixed(1)} m frontage)`,
      limit:
        isHighRise || isExtraLarge
          ? totalGfaSqm > 30000
            ? '>= 18 m road, >= 12 m frontage'
            : '>= 10 m road, >= 12 m frontage'
          : 'N/A (<23 m & <=10,000 m²)',
      reason: highRiseGatePass
        ? !ctx.highRiseAllowed
          ? `Low-rise (<23 m & <=10,000 m²) permitted (${ctx.heightCapReason})`
          : 'Road width & frontage satisfy MR33 access gate'
        : ctx.maxRoadFrontageM < r.highRiseMinFrontageAndAccessM.value
          ? `Short road frontage ${ctx.maxRoadFrontageM.toFixed(1)} m < ${r.highRiseMinFrontageAndAccessM.value.toFixed(1)} m required for high-rise/extra-large (MR33 Cl. 2)`
          : `Narrow road ${ctx.maxRoadWidthM.toFixed(1)} m < ${(totalGfaSqm > 30000 ? r.highRiseOver30000MinRoadWidthM.value : r.highRiseUnder30000MinRoadWidthM.value).toFixed(1)} m required for high-rise/extra-large`,
      fixHint: highRiseGatePass
        ? undefined
        : 'Keep GFA <= 10,000 m² and height < 23 m, or ensure >= 12 m continuous frontage onto >= 10 m road.',
      ruleId: 'highRiseUnder30000MinRoadWidthM',
      clause: 'MR33 Cl. 2',
      status: 'verified',
      matchTier: r.highRiseUnder30000MinRoadWidthM.matchTier,
    },
    {
      id: 'type_zoning_gate',
      label: ctx.typeGateLabel,
      pass: typeZoningGatePass,
      actual: `${Math.round(totalGfaSqm).toLocaleString()} m² (${ctx.withinTransitRadius ? `${ctx.nearestStationM} m to BTS` : `${ctx.maxRoadWidthM.toFixed(1)} m road`})`,
      limit:
        ctx.typeGateAllowedGfaCapSqm !== null
          ? `<= ${Math.round(ctx.typeGateAllowedGfaCapSqm).toLocaleString()} m² under current road/BTS`
          : `Permitted up to FAR ceiling (${ctx.maxAllowedGfaSqm.toFixed(0)} m²)`,
      reason: ctx.typeGateReason,
      fixHint: typeZoningGatePass
        ? undefined
        : 'Switch building type, move within 500 m of BTS, connect to >= 12 m / 30 m road, or compare 4th Draft.',
      ruleId: 'typeZoningGate',
      clause: ctx.typeGateClause,
      status: ctx.typeGateStatus,
      matchTier: ctx.typeGateStatus === 'verified' ? 'strict' : undefined,
    },
    {
      id: 'floor_reconcile',
      label: 'Polygon-Verified Floor Reconciliation',
      pass: reconciliationPass,
      actual: `${indPolySum.toFixed(1)} m² polygon sum = ${totalGfaSqm.toFixed(1)} m² GFA`,
      limit: 'Exact shoelace match & GFA = Net + Core',
      reason: reconciliationPass
        ? 'Independent UTM shoelace sum matches table, GFA, and Net+Core breakdown'
        : `Shoelace/Net+Core mismatch (${indPolySum.toFixed(1)} vs ${totalGfaSqm.toFixed(1)})`,
      fixHint: reconciliationPass ? undefined : 'Re-run geometry evaluation after fixing invalid vertices.',
      ruleId: 'farBase',
      clause: 'Arithmetic Invariant',
      status: 'verified',
    },
    {
      id: 'parking',
      label: `${bt.label.split(' ')[0]} Parking (Provided vs Required)`,
      pass: parkingPass,
      actual: `${parkingSpacesProvided} provided vs ${parkingSpacesRequired} req${usedPodiumFallback ? ' (basement + podium fallback)' : ` (${parkingStrategy})`}`,
      limit:
        parkingSpacesRequired > 0
          ? `>= ${parkingSpacesRequired} spaces (${bt.id === 'office' ? '1/60 m² Office' : bt.id === 'hotel' ? 'max(1/10 keys, 1/120 m²)' : bt.id === 'mixed_use' ? `1/60 retail + ${avgUnitSize >= (r.parkingUnitThresholdSqm?.value ?? 60) ? `1/unit (>=${avgUnitSize} m²)` : '1/120 resi'}` : avgUnitSize >= (r.parkingUnitThresholdSqm?.value ?? 60) ? `1/unit (assumes ${avgUnitSize} m² >= 60 m²)` : `1/120 m²; assumes ${avgUnitSize} m² unit`})`
          : 'Exempt (<1,000–2,000 m² threshold)',
      reason: parkingPass
        ? usedPodiumFallback
          ? `Reached ${r.maxBasementParkingLevels?.value ?? 5}-level basement cap; satisfied via automatic podium parking fallback (${parkingStrategiesTried.join(' -> ')})`
          : parkingStrategy === 'basement'
            ? `Multi-level basement (${parkingStrategiesTried.join(', ') || 'non-FAR assumption'}) satisfies requirement`
            : `Podium parking floors (counted in FAR: ${parkingStrategiesTried.join(', ')}) satisfy requirement`
        : `Exhausted all allowed strategies (${parkingStrategiesTried.join('; ') || parkingStrategy}): ${parkingSpacesProvided} < ${parkingSpacesRequired} required`,
      fixHint: parkingPass
        ? undefined
        : 'Plot pocket is too small across max allowed basement levels and podium floors; reduce GFA or merge adjacent lots.',
      ruleId: bt.parkingSqmPerSpace.id,
      clause: bt.parkingSqmPerSpace.source.clause,
      status: bt.id === 'hotel' ? 'unverified' : bt.id === 'condo' || bt.id === 'mixed_use' ? 'assumption' : 'verified',
      matchTier: bt.id === 'office' ? bt.parkingSqmPerSpace.matchTier : undefined,
    },
  ];

  const overallPass = checklist.every((c) => c.pass);
  return {
    checklist,
    overallPass,
    openSpaceSqm: Math.round(openSpaceSqm * 100) / 100,
    osrActualPercent: Math.round(osrActualPercent * 100) / 100,
    openSpacePlotPercent: Math.round(openSpacePlotPercent * 100) / 100,
    groundFootprintAreaSqm,
    minEdgeClearanceM: sbAudit.minClearanceM,
    worstSetbackEdgeIndex: sbAudit.worstEdgeIndex,
  };
}

function extrudeDesignWithinEnvelope(
  envelopeSlices: FloorSlice[],
  footprintByFloor: (floorNum: number, envPolys: UtmPolygon[]) => UtmPolygon[],
  maxTotalGfaSqm: number,
  maxFloorsLimit: number,
  plotAreaSqm: number,
  osrMinPercent: number,
  bcaMinOpenPlotPct = 30,
  explicitGroundCapSqm?: number,
  skipLngLat = false
): FloorSlice[] {
  if (envelopeSlices.length === 0) return [];

  const envGround = envelopeSlices[0].polygonsUtm;
  const rawGround = footprintByFloor(1, envGround);
  const rawGroundArea = polygonsAreaUtm(rawGround);
  if (rawGroundArea < 10) return [];

  const maxAllowedGroundByBca = plotAreaSqm * Math.max(0.1, 1 - bcaMinOpenPlotPct / 100);
  let groundCap = Math.min(rawGroundArea, maxAllowedGroundByBca, explicitGroundCapSqm ?? Infinity);
  const maxGroundByOsr =
    plotAreaSqm - (osrMinPercent / 100) * Math.min(maxTotalGfaSqm, rawGroundArea * maxFloorsLimit);
  if (maxGroundByOsr > 10) {
    groundCap = Math.min(groundCap, maxGroundByOsr);
  }

  const slices: FloorSlice[] = [];
  let cumulative = 0;

  let prevBaseTarget: UtmPolygon[] | null = null;
  let prevEnvPolys: UtmPolygon[] | null = null;
  let prevPolys: UtmPolygon[] | null = null;
  let prevArea = 0;
  let prevLngLat: FloorSlice['polygonsLngLat'] | null = null;

  for (let i = 0; i < envelopeSlices.length && i < maxFloorsLimit; i++) {
    const env = envelopeSlices[i];
    const remaining = maxTotalGfaSqm - cumulative;
    if (remaining < 10) break;

    const target = footprintByFloor(env.floorNumber, env.polygonsUtm);
    if (
      prevPolys &&
      prevLngLat &&
      prevBaseTarget === target &&
      prevEnvPolys === env.polygonsUtm &&
      prevArea <= remaining + 0.25
    ) {
      cumulative = Math.round((cumulative + prevArea) * 100) / 100;
      slices.push({
        floorNumber: env.floorNumber,
        minHeightM: env.minHeightM,
        heightM: env.heightM,
        footprintAreaSqm: prevArea,
        cumulativeAreaSqm: cumulative,
        polygonsUtm: prevPolys,
        polygonsLngLat: prevLngLat,
      });
      continue;
    }

    let polys: UtmPolygon[];
    let precomputedArea: number | null = null;
    let precomputedLngLat: FloorSlice['polygonsLngLat'] | null = null;

    if (target === env.polygonsUtm) {
      polys = env.polygonsUtm;
      if (env.footprintAreaSqm <= groundCap + 0.5) {
        precomputedArea = env.footprintAreaSqm;
        precomputedLngLat = env.polygonsLngLat;
      } else {
        polys = trimPolygonsToTargetArea(polys, groundCap);
      }
    } else if (prevBaseTarget === target && prevPolys && env.polygonsUtm === envGround) {
      polys = prevPolys;
      precomputedArea = prevArea;
      precomputedLngLat = prevLngLat;
    } else {
      polys = intersectUtm(target, env.polygonsUtm);
      if (polys.length === 0) break;
      if (polygonsAreaUtm(polys) > groundCap + 0.5) {
        polys = trimPolygonsToTargetArea(polys, groundCap);
      }
    }

    const area = precomputedArea ?? polygonsAreaUtm(polys);
    if (area < 10) break;

    let wasTrimmed = false;
    if (area > remaining + 0.25) {
      polys = trimPolygonsToTargetArea(polys, remaining);
      precomputedLngLat = null;
      wasTrimmed = true;
    }
    const finalArea = Math.round((wasTrimmed ? polygonsAreaUtm(polys) : area) * 100) / 100;
    if (finalArea < 10) break;

    const lngLat: FloorSlice['polygonsLngLat'] = skipLngLat
      ? []
      : precomputedLngLat ?? polygonsUtmToLngLat(polys);
    cumulative = Math.round((cumulative + finalArea) * 100) / 100;
    slices.push({
      floorNumber: env.floorNumber,
      minHeightM: env.minHeightM,
      heightM: env.heightM,
      footprintAreaSqm: finalArea,
      cumulativeAreaSqm: cumulative,
      polygonsUtm: polys,
      polygonsLngLat: lngLat,
    });

    if (!wasTrimmed) {
      prevBaseTarget = target;
      prevEnvPolys = env.polygonsUtm;
      prevPolys = polys;
      prevArea = finalArea;
      prevLngLat = lngLat;
    }
  }

  return slices;
}

function evaluateConceptParking(
  slices: FloorSlice[],
  groundEnvelopeAreaSqm: number,
  totalGfaSqm: number,
  maxHeightM: number,
  parkingStrategy: ParkingStrategy,
  ctx: ResolvedRegulationContext,
  pack: RulesPack
): {
  required: number;
  provided: number;
  podiumFloors: number;
  basementLevels: number;
  podiumParkingAreaSqm: number;
  basementAreaSqm: number;
  strategiesTried: string[];
  usedPodiumFallback: boolean;
} {
  if (slices.length === 0) {
    return {
      required: 0,
      provided: 0,
      podiumFloors: 0,
      basementLevels: 0,
      podiumParkingAreaSqm: 0,
      basementAreaSqm: 0,
      strategiesTried: [],
      usedPodiumFallback: false,
    };
  }
  const r = pack.rules;
  const bt = ctx.buildingCfg;
  const stallArea = r.parkingSpaceAreaAllowanceSqm?.value ?? 28;
  const unitThreshold = r.parkingUnitThresholdSqm?.value ?? 60;
  const largeRatio = r.parkingLargeBuildingRatioSqm.value;
  const maxBasementCap = Math.max(1, Math.round(r.maxBasementParkingLevels?.value ?? 5));
  const maxPodiumCap = Math.max(1, Math.round(r.maxPodiumParkingFloors?.value ?? 5));

  const isLargeBuilding = totalGfaSqm > 2000 || (maxHeightM >= 15 && totalGfaSqm > 1000);
  const byLargeRule = isLargeBuilding ? Math.ceil(totalGfaSqm / largeRatio) : 0;

  const computeRequiredForGfa = (activeGfaSqm: number, parkingFloorGfa: number): number => {
    const netActiveGfa = Math.max(0, activeGfaSqm - parkingFloorGfa);
    if (
      bt.id === 'office' ||
      (!bt.avgUnitOrKeySizeSqm && !bt.parkingPerRoomsThreshold && bt.id !== 'mixed_use' && bt.parkingSqmPerSpace?.value)
    ) {
      const ratio = bt.parkingSqmPerSpace.value || 60;
      const byRatio = netActiveGfa >= 300 ? Math.ceil(netActiveGfa / ratio) : 0;
      return Math.max(byRatio, byLargeRule);
    }
    if (bt.id === 'hotel') {
      const avgKeySqm = bt.avgUnitOrKeySizeSqm?.value ?? 36;
      const roomsPerSpace = bt.parkingPerRoomsThreshold?.value ?? 10;
      const keys = Math.floor((netActiveGfa * bt.efficiencyRatio.value) / avgKeySqm);
      return Math.max(Math.ceil(keys / roomsPerSpace), byLargeRule);
    }
    if (bt.id === 'mixed_use') {
      // First 3 podium floors (minus podium parking if podium strategy) count at commercial 1/60 m2
      const podiumSliceLimit = Math.min(3, slices.length);
      let podiumTotal = 0;
      for (let idx = 0; idx < podiumSliceLimit; idx++) {
        podiumTotal += independentPolygonsArea(slices[idx].polygonsUtm);
      }
      const commercialGfa = Math.max(0, podiumTotal - parkingFloorGfa);
      const resiGfa = Math.max(0, netActiveGfa - commercialGfa);
      const avgUnit = bt.avgUnitOrKeySizeSqm?.value ?? r.assumedAvgCondoUnitSizeSqm?.value ?? 35;
      const unitSpaces = avgUnit >= unitThreshold ? Math.ceil((resiGfa * (bt.efficiencyRatio?.value ?? 0.76)) / avgUnit) : 0;
      const byUseSum = Math.ceil(commercialGfa / 60) + Math.max(unitSpaces, Math.ceil(resiGfa / 120));
      return Math.max(byUseSum, byLargeRule);
    }
    // Condo default
    const avgUnitSize = bt.avgUnitOrKeySizeSqm?.value ?? r.assumedAvgCondoUnitSizeSqm?.value ?? 35;
    const unitSpaces =
      avgUnitSize >= unitThreshold
        ? Math.ceil((netActiveGfa * (bt.efficiencyRatio?.value ?? 0.78)) / avgUnitSize)
        : 0;
    return Math.max(byLargeRule, unitSpaces);
  };

  // Estimate maximum bays per typical plate (require >= 140 m2 net for internal ramp + aisle)
  const bayCapacityForArea = (areaSqm: number) =>
    areaSqm >= 140 ? Math.floor((areaSqm * 0.80) / stallArea) : Math.floor((areaSqm * 0.55) / stallArea);

  const strategiesTried: string[] = [];
  const baysPerBasement = bayCapacityForArea(groundEnvelopeAreaSqm);

  if (parkingStrategy === 'basement') {
    const requiredBase = computeRequiredForGfa(totalGfaSqm, 0);
    if (requiredBase === 0) {
      return {
        required: 0,
        provided: 0,
        podiumFloors: 0,
        basementLevels: 0,
        podiumParkingAreaSqm: 0,
        basementAreaSqm: 0,
        strategiesTried: ['exempt (<1,000-2,000 m2 threshold)'],
        usedPodiumFallback: false,
      };
    }

    const basementLevels =
      baysPerBasement > 0 ? Math.min(maxBasementCap, Math.ceil(requiredBase / baysPerBasement)) : 0;
    const basementProvided = basementLevels * baysPerBasement;
    // Excavated basement area for required bays (partial plate if <= 1 level; full lower plates + partial top overflow)
    const minBasementPlateSqm =
      basementLevels === 0
        ? 0
        : basementLevels === 1
          ? Math.min(groundEnvelopeAreaSqm, Math.max(140, Math.ceil((requiredBase * stallArea) / 0.8)))
          : (basementLevels - 1) * groundEnvelopeAreaSqm +
            Math.min(
              groundEnvelopeAreaSqm,
              Math.max(140, Math.ceil(((requiredBase - (basementLevels - 1) * baysPerBasement) * stallArea) / 0.8))
            );
    const basementAreaSqm = Math.round(minBasementPlateSqm * 100) / 100;
    strategiesTried.push(`basement (${basementLevels}/${maxBasementCap}L -> ${basementProvided} bays)`);

    if (basementProvided >= requiredBase) {
      return {
        required: requiredBase,
        provided: basementProvided,
        podiumFloors: 0,
        basementLevels,
        podiumParkingAreaSqm: 0,
        basementAreaSqm,
        strategiesTried,
        usedPodiumFallback: false,
      };
    }

    // D: Basement cap reached -> automatically fall back to converting lower podium floors to Parking
    const maxFallbackPodium = Math.min(maxPodiumCap, Math.max(0, slices.length - 1));
    let podiumFloors = 0;
    let podiumProvided = 0;
    let parkingGfa = 0;
    let reqNow = requiredBase;

    for (let i = 0; i < maxFallbackPodium; i++) {
      const sArea = independentPolygonsArea(slices[i].polygonsUtm);
      podiumFloors++;
      parkingGfa += sArea;
      podiumProvided += bayCapacityForArea(sArea);
      reqNow = computeRequiredForGfa(totalGfaSqm, parkingGfa);
      if (basementProvided + podiumProvided >= reqNow) {
        strategiesTried.push(
          `podium fallback (${podiumFloors}/${maxFallbackPodium}F -> ${basementProvided + podiumProvided} total bays)`
        );
        return {
          required: reqNow,
          provided: basementProvided + podiumProvided,
          podiumFloors,
          basementLevels,
          podiumParkingAreaSqm: Math.round(parkingGfa * 100) / 100,
          basementAreaSqm,
          strategiesTried,
          usedPodiumFallback: true,
        };
      }
    }

    strategiesTried.push(
      `podium fallback (${podiumFloors}/${maxPodiumCap}F -> ${basementProvided + podiumProvided} total bays)`
    );
    return {
      required: reqNow,
      provided: basementProvided + podiumProvided,
      podiumFloors,
      basementLevels,
      podiumParkingAreaSqm: Math.round(parkingGfa * 100) / 100,
      basementAreaSqm,
      strategiesTried,
      usedPodiumFallback: podiumFloors > 0,
    };
  }

  // Explicit Podium parking strategy, falling back to basement only if podium alone falls short
  const maxPodiumCandidate = Math.max(1, Math.min(maxPodiumCap, Math.floor(slices.length / 2)));
  let podiumFloors = 0;
  let provided = 0;
  let parkingGfa = 0;
  let reqNow = computeRequiredForGfa(totalGfaSqm, 0);

  for (let i = 0; i < maxPodiumCandidate; i++) {
    const sArea = independentPolygonsArea(slices[i].polygonsUtm);
    podiumFloors++;
    parkingGfa += sArea;
    provided += bayCapacityForArea(sArea);
    reqNow = computeRequiredForGfa(totalGfaSqm, parkingGfa);
    if (provided >= reqNow) {
      strategiesTried.push(`podium (${podiumFloors}F -> ${provided} bays)`);
      return {
        required: reqNow,
        provided,
        podiumFloors,
        basementLevels: 0,
        podiumParkingAreaSqm: Math.round(parkingGfa * 100) / 100,
        basementAreaSqm: 0,
        strategiesTried,
        usedPodiumFallback: false,
      };
    }
  }

  strategiesTried.push(`podium (${podiumFloors}/${maxPodiumCandidate}F -> ${provided} bays)`);
  if (baysPerBasement > 0 && reqNow > provided) {
    const extraNeeded = reqNow - provided;
    const basementLevels = Math.min(maxBasementCap, Math.ceil(extraNeeded / baysPerBasement));
    const totalWithBase = provided + basementLevels * baysPerBasement;
    strategiesTried.push(`basement overflow (${basementLevels}/${maxBasementCap}L -> ${totalWithBase} total bays)`);
    return {
      required: reqNow,
      provided: totalWithBase,
      podiumFloors,
      basementLevels,
      podiumParkingAreaSqm: Math.round(parkingGfa * 100) / 100,
      basementAreaSqm: Math.round(basementLevels * groundEnvelopeAreaSqm * 100) / 100,
      strategiesTried,
      usedPodiumFallback: false,
    };
  }

  return {
    required: reqNow,
    provided,
    podiumFloors,
    basementLevels: 0,
    podiumParkingAreaSqm: Math.round(parkingGfa * 100) / 100,
    basementAreaSqm: 0,
    strategiesTried,
    usedPodiumFallback: false,
  };
}

function enrichConceptSlicesWithUses(
  slices: FloorSlice[],
  podiumParkingFloors: number,
  explicitPodiumFloors: number,
  buildingTypeId: string,
  _parkingStrategy: ParkingStrategy,
  avgCondoUnitSqm: number
): {
  slices: FloorSlice[];
  netSaleableAreaSqm: number;
  coreAreaSqm: number;
  estimatedUnitCount: number;
} {
  let netSaleableAreaSqm = 0;
  let coreAreaSqm = 0;
  let estimatedUnitCount = 0;

  const enriched = slices.map((s, idx) => {
    let useType: FloorUseType;
    let coreRatio = 0.2;
    let units = 0;
    let net = 0;
    let core = 0;

    if (idx < podiumParkingFloors) {
      useType = 'Parking';
      coreRatio = 0.08;
      core = Math.round(s.footprintAreaSqm * coreRatio * 100) / 100;
      net = 0;
    } else if (idx < explicitPodiumFloors) {
      useType = 'Retail / Podium';
      coreRatio = 0.16;
      core = Math.round(s.footprintAreaSqm * coreRatio * 100) / 100;
      net = Math.round(Math.max(0, s.footprintAreaSqm - core) * 100) / 100;
    } else if (buildingTypeId === 'office') {
      useType = 'Office';
      coreRatio = 0.18;
      core = Math.round(s.footprintAreaSqm * coreRatio * 100) / 100;
      net = Math.round(Math.max(0, s.footprintAreaSqm - core) * 100) / 100;
    } else if (buildingTypeId === 'hotel') {
      useType = 'Hotel';
      coreRatio = 0.22;
      core = Math.round(s.footprintAreaSqm * coreRatio * 100) / 100;
      net = Math.round(Math.max(0, s.footprintAreaSqm - core) * 100) / 100;
      units = Math.floor(net / 38);
    } else {
      useType = 'Residential';
      coreRatio = 0.20;
      core = Math.round(s.footprintAreaSqm * coreRatio * 100) / 100;
      net = Math.round(Math.max(0, s.footprintAreaSqm - core) * 100) / 100;
      units = Math.floor(net / avgCondoUnitSqm);
    }

    netSaleableAreaSqm = Math.round((netSaleableAreaSqm + net) * 100) / 100;
    coreAreaSqm = Math.round((coreAreaSqm + core) * 100) / 100;
    estimatedUnitCount += units;

    return {
      ...s,
      useType,
      netUsableAreaSqm: net,
      coreAreaSqm: core,
      estimatedUnitsOrKeys: units,
    };
  });

  return { slices: enriched, netSaleableAreaSqm, coreAreaSqm, estimatedUnitCount };
}

export interface ConceptDesignsWithDelta {
  concepts: ConceptDesign[];
  computeAltMetricsForBasementFar: (altBasementCountsFar: boolean) => {
    gfa: number;
    height: number;
    hasBasement: boolean;
  };
}

export function generateConceptDesigns(
  outerRingUtm: UtmRing,
  plotAreaSqm: number,
  envelopeSlices: FloorSlice[],
  ctx: ResolvedRegulationContext,
  pack: RulesPack,
  floorToFloorM: number,
  parkingStrategy: ParkingStrategy = 'basement',
  setbackBandMode: SetbackBandMode = 'whole_building',
  metricsOnly = false
): ConceptDesign[] {
  return generateConceptDesignsWithDelta(
    outerRingUtm,
    plotAreaSqm,
    envelopeSlices,
    ctx,
    pack,
    floorToFloorM,
    parkingStrategy,
    setbackBandMode,
    metricsOnly
  ).concepts;
}

export function generateConceptDesignsWithDelta(
  outerRingUtm: UtmRing,
  plotAreaSqm: number,
  envelopeSlices: FloorSlice[],
  ctx: ResolvedRegulationContext,
  pack: RulesPack,
  floorToFloorM: number,
  parkingStrategy: ParkingStrategy = 'basement',
  setbackBandMode: SetbackBandMode = 'whole_building',
  metricsOnly = false
): ConceptDesignsWithDelta {
  if (envelopeSlices.length === 0) {
    const emptyBase = {
      available: false,
      unavailableReason:
        ctx.roadEdges.length === 0
          ? 'No road frontage selected & remaining footprint < 25 m².'
          : 'Plot too narrow for required setbacks.',
      slices: [] as FloorSlice[],
      totalGfaSqm: 0,
      farTotalGfaSqm: 0,
      basementGfaCountedSqm: 0,
      podiumParkingGfaExcludedSqm: 0,
      netSaleableAreaSqm: 0,
      coreAreaSqm: 0,
      estimatedUnitCount: 0,
      groundFootprintAreaSqm: 0,
      maxHeightM: 0,
      floorCount: 0,
      farUsed: 0,
      openSpaceSqm: plotAreaSqm,
      osrActualPercent: 100,
      openSpacePlotPercent: 100,
      parkingStrategy,
      parkingSpacesRequired: 0,
      parkingSpacesProvided: 0,
      parkingFloorsCount: 0,
      basementLevelsCount: 0,
      parkingStrategiesTried: [] as string[],
      usedPodiumFallback: false,
      gfaUtilizationPercent: 0,
      farUtilizationPercent: 0,
      utilizationLimitingReason: 'No buildable footprint after setbacks',
      infeasible: true,
      infeasibleReasons: [
        ctx.roadEdges.length === 0
          ? 'No public road frontage selected — permit requires >= 1 public road edge.'
          : 'Perimeter setbacks / road width left no buildable envelope floorplate.',
      ],
      minEdgeClearanceM: 0,
      worstSetbackEdgeIndex: null,
      checklist: [] as ChecklistItem[],
      overallPass: false,
    };
    return {
      concepts: [
        { id: 'A', name: 'Concept A — Slab / Bar', subtitle: 'No buildable footprint after setbacks', ...emptyBase },
        { id: 'B', name: 'Concept B — Podium + Tower', subtitle: 'No buildable footprint after setbacks', ...emptyBase },
      ],
      computeAltMetricsForBasementFar: () => ({ gfa: 0, height: 0, hasBasement: false }),
    };
  }

  const refEdges = ctx.roadEdges.length > 0 ? ctx.roadEdges : ctx.edges;
  const longestEdge = [...refEdges].sort((a, b) => b.lengthM - a.lengthM)[0];
  const alignAngleRad = Math.atan2(
    longestEdge.endUtm[1] - longestEdge.startUtm[1],
    longestEdge.endUtm[0] - longestEdge.startUtm[0]
  );

  const groundEnv = envelopeSlices[0].polygonsUtm;
  const groundEnvelopeAreaSqm = independentPolygonsArea(groundEnv);
  const osrPct = ctx.buildingCfg.osrApplies ? pack.rules.osrMinPercent.value : 0;
  const bcaMinOpenPct = ctx.buildingCfg.bcaMinOpenSpacePlotPercent.value;

  const bt = ctx.buildingCfg;
  const slabCoverRatio =
    bt.id === 'office' ? 0.68 : bt.id === 'hotel' ? 0.48 : bt.id === 'mixed_use' ? 0.58 : 0.55;
  const podiumFloorsCfg =
    bt.id === 'office' ? 1 : bt.id === 'hotel' ? 2 : 3;
  const podiumCoverRatio =
    bt.id === 'office' ? 0.78 : bt.id === 'hotel' ? 0.65 : bt.id === 'mixed_use' ? 0.70 : 0.66;
  const towerInsetFactor =
    bt.id === 'office' ? 0.08 : bt.id === 'hotel' ? 0.16 : bt.id === 'mixed_use' ? 0.14 : 0.12;

  const avgUnitSqm = ctx.buildingCfg.avgUnitOrKeySizeSqm?.value ?? pack.rules.assumedAvgCondoUnitSizeSqm?.value ?? 35;
  const podiumCountsFar = pack.rules.podiumParkingCountsTowardFar?.value ?? true;
  const basementCountsFar = pack.rules.basementParkingCountsTowardFar?.value ?? true;

  const slicePrefixWithinBudget = (
    baseSlices: FloorSlice[],
    budgetSqm: number,
    skipLngLat = false
  ): FloorSlice[] => {
    const out: FloorSlice[] = [];
    let cum = 0;
    for (const s of baseSlices) {
      const rem = budgetSqm - cum;
      if (rem < 10) break;
      if (s.footprintAreaSqm <= rem + 0.25) {
        cum = Math.round((cum + s.footprintAreaSqm) * 100) / 100;
        out.push({ ...s, cumulativeAreaSqm: cum });
      } else {
        const trimmed = trimPolygonsToTargetArea(s.polygonsUtm, rem);
        const area = Math.round(polygonsAreaUtm(trimmed) * 100) / 100;
        if (area < 10) break;
        cum = Math.round((cum + area) * 100) / 100;
        out.push({
          ...s,
          footprintAreaSqm: area,
          cumulativeAreaSqm: cum,
          polygonsUtm: trimmed,
          polygonsLngLat: metricsOnly || skipLngLat ? [] : polygonsUtmToLngLat(trimmed),
        });
        break;
      }
    }
    return out;
  };

  const solveParkingAwareSlices = (
    footprintFn: (floorNum: number, envPolys: UtmPolygon[]) => UtmPolygon[],
    maxFloorsLimit: number,
    explicitGroundCapSqm?: number,
    skipAltClosure = false
  ): {
    slices: FloorSlice[];
    pkg: ReturnType<typeof evaluateConceptParking>;
    totalGfaSqm: number;
    farTotalGfaSqm: number;
    basementGfaCountedSqm: number;
    podiumParkingGfaExcludedSqm: number;
    maxHeightM: number;
    solveForBasementFarFlag: (flag: boolean) => {
      totalGfaSqm: number;
      maxHeightM: number;
      available: boolean;
      hasBasement: boolean;
    };
  } => {
    const scoreSlicesWithFlag = (
      slices: FloorSlice[],
      useBasementCountsFar: boolean,
      cachedPkg?: ReturnType<typeof evaluateConceptParking>
    ) => {
      const totalGfaSqm = slices.length > 0 ? slices[slices.length - 1].cumulativeAreaSqm : 0;
      const maxHeightM = slices.length > 0 ? slices[slices.length - 1].heightM : 0;
      const pkg =
        cachedPkg ??
        evaluateConceptParking(
          slices,
          groundEnvelopeAreaSqm,
          totalGfaSqm,
          maxHeightM,
          parkingStrategy,
          ctx,
          pack
        );
      const basementGfaCountedSqm = useBasementCountsFar ? pkg.basementAreaSqm : 0;
      const podiumParkingGfaExcludedSqm = !podiumCountsFar ? pkg.podiumParkingAreaSqm : 0;
      const farTotalGfaSqm =
        Math.round(Math.max(0, totalGfaSqm + basementGfaCountedSqm - podiumParkingGfaExcludedSqm) * 100) / 100;
      return {
        slices,
        pkg,
        totalGfaSqm,
        farTotalGfaSqm,
        basementGfaCountedSqm,
        podiumParkingGfaExcludedSqm,
        maxHeightM,
      };
    };

    const initialSlices = extrudeDesignWithinEnvelope(
      envelopeSlices,
      footprintFn,
      ctx.maxAllowedGfaSqm,
      maxFloorsLimit,
      plotAreaSqm,
      osrPct,
      bcaMinOpenPct,
      explicitGroundCapSqm,
      metricsOnly
    );
    const initialBase = scoreSlicesWithFlag(initialSlices, basementCountsFar);

    const resolveWithFlag = (useBasementCountsFar: boolean, skipLngLatAlt = false) => {
      const init =
        useBasementCountsFar === basementCountsFar
          ? initialBase
          : scoreSlicesWithFlag(initialSlices, useBasementCountsFar, initialBase.pkg);
      if (init.slices.length === 0) return init;

      const evalAtBudget = (budgetSqm: number, deferLngLat = false) =>
        budgetSqm <= init.totalGfaSqm + 0.25
          ? scoreSlicesWithFlag(slicePrefixWithinBudget(initialSlices, budgetSqm, deferLngLat), useBasementCountsFar)
          : scoreSlicesWithFlag(
              extrudeDesignWithinEnvelope(
                envelopeSlices,
                footprintFn,
                budgetSqm,
                maxFloorsLimit,
                plotAreaSqm,
                osrPct,
                bcaMinOpenPct,
                explicitGroundCapSqm,
                metricsOnly || skipLngLatAlt || deferLngLat
              ),
              useBasementCountsFar
            );

      const ensureLngLat = (res: ReturnType<typeof scoreSlicesWithFlag>) => {
        if (metricsOnly || skipLngLatAlt) return res;
        const need = res.slices.some((s) => s.polygonsLngLat.length === 0);
        if (!need) return res;
        return {
          ...res,
          slices: res.slices.map((s) =>
            s.polygonsLngLat.length > 0 ? s : { ...s, polygonsLngLat: polygonsUtmToLngLat(s.polygonsUtm) }
          ),
        };
      };

      // Fast path: already satisfies FAR budget and no non-FAR podium expansion applies
      if (init.farTotalGfaSqm <= ctx.maxAllowedGfaSqm + 0.5) {
        if (podiumCountsFar || init.podiumParkingGfaExcludedSqm <= 0) {
          return init;
        }
        let best = init;
        for (let iter = 0; iter < 2; iter++) {
          const nextBudget =
            ctx.maxAllowedGfaSqm + best.podiumParkingGfaExcludedSqm - best.basementGfaCountedSqm;
          const cand = evalAtBudget(nextBudget, true);
          if (
            cand.farTotalGfaSqm <= ctx.maxAllowedGfaSqm + 0.5 &&
            cand.totalGfaSqm > best.totalGfaSqm + 0.5
          ) {
            best = cand;
          } else {
            break;
          }
        }
        return ensureLngLat(best);
      }

      let budget = Math.max(0, ctx.maxAllowedGfaSqm - init.basementGfaCountedSqm + init.podiumParkingGfaExcludedSqm);
      let bestValid: ReturnType<typeof evalAtBudget> | null = null;
      for (let iter = 0; iter < 3; iter++) {
        const cand = evalAtBudget(budget, true);
        if (cand.farTotalGfaSqm <= ctx.maxAllowedGfaSqm + 0.5) {
          if (!bestValid || cand.totalGfaSqm > bestValid.totalGfaSqm) {
            bestValid = cand;
          }
          const headroom = ctx.maxAllowedGfaSqm - cand.farTotalGfaSqm;
          if (headroom > 200 && iter < 2) {
            budget = cand.totalGfaSqm + headroom;
            continue;
          }
          break;
        }
        const nextBudget = Math.max(
          0,
          ctx.maxAllowedGfaSqm - cand.basementGfaCountedSqm + cand.podiumParkingGfaExcludedSqm
        );
        if (nextBudget >= budget - 1) {
          budget = Math.max(0, budget - Math.max(50, cand.farTotalGfaSqm - ctx.maxAllowedGfaSqm));
        } else {
          budget = nextBudget;
        }
      }
      if (!bestValid || bestValid.slices.length === 0) {
        let lo = 0;
        let hi = ctx.maxAllowedGfaSqm;
        for (let step = 0; step < 5; step++) {
          const mid = (lo + hi) / 2;
          const cand = evalAtBudget(mid, true);
          if (cand.farTotalGfaSqm <= ctx.maxAllowedGfaSqm + 0.5) {
            if (cand.slices.length > 0 && (!bestValid || cand.totalGfaSqm > bestValid.totalGfaSqm)) {
              bestValid = cand;
            }
            lo = mid;
          } else {
            hi = mid;
          }
        }
      }
      return ensureLngLat(bestValid ?? evalAtBudget(0, false));
    };

    const solvedPrimary = resolveWithFlag(basementCountsFar, false);
    return {
      ...solvedPrimary,
      solveForBasementFarFlag: skipAltClosure
        ? () => ({ totalGfaSqm: 0, maxHeightM: 0, available: false, hasBasement: false })
        : (altFlag: boolean) => {
            const alt = resolveWithFlag(altFlag, true);
            return {
              totalGfaSqm: alt.totalGfaSqm,
              maxHeightM: alt.maxHeightM,
              available: alt.slices.length > 0,
              hasBasement: alt.pkg.basementLevels > 0,
            };
          },
    };
  };

  const envCappedGfa =
    envelopeSlices.length > 0 ? envelopeSlices[envelopeSlices.length - 1].cumulativeAreaSqm : 0;
  const envMaxH = envelopeSlices.length > 0 ? envelopeSlices[envelopeSlices.length - 1].heightM : 0;

  const finalizeConcept = (
    id: 'A' | 'B' | 'C' | 'D',
    name: string,
    subtitle: string,
    solved: ReturnType<typeof solveParkingAwareSlices>,
    unavailableReason?: string,
    explicitPodiumFloors?: number,
    singleFootprintNestedInGround = false
  ): ConceptDesign => {
    const {
      slices,
      pkg,
      totalGfaSqm,
      farTotalGfaSqm,
      basementGfaCountedSqm,
      podiumParkingGfaExcludedSqm,
      maxHeightM,
    } = solved;
    if (metricsOnly) {
      return {
        id,
        name,
        subtitle,
        available: slices.length > 0,
        unavailableReason,
        infeasible: slices.length === 0,
        infeasibleReasons: [],
        slices,
        totalGfaSqm,
        farTotalGfaSqm,
        basementGfaCountedSqm,
        podiumParkingGfaExcludedSqm,
        gfaUtilizationPercent: 0,
        farUtilizationPercent: 0,
        utilizationLimitingReason: '',
        netSaleableAreaSqm: 0,
        coreAreaSqm: 0,
        estimatedUnitCount: 0,
        maxHeightM,
        floorCount: slices.length,
        farUsed: plotAreaSqm > 0 ? Math.round((farTotalGfaSqm / plotAreaSqm) * 100) / 100 : 0,
        parkingStrategy,
        parkingSpacesRequired: pkg.required,
        parkingSpacesProvided: pkg.provided,
        parkingFloorsCount: pkg.podiumFloors,
        basementLevelsCount: pkg.basementLevels,
        parkingStrategiesTried: pkg.strategiesTried,
        usedPodiumFallback: pkg.usedPodiumFallback,
        groundFootprintAreaSqm: slices.length > 0 ? slices[0].footprintAreaSqm : 0,
        openSpaceSqm: 0,
        osrActualPercent: 0,
        openSpacePlotPercent: 0,
        minEdgeClearanceM: 0,
        worstSetbackEdgeIndex: null,
        checklist: [],
        overallPass: slices.length > 0,
      };
    }
    const defaultPodium =
      explicitPodiumFloors ?? (bt.id === 'mixed_use' ? Math.min(2, slices.length) : bt.id === 'hotel' ? 1 : 0);
    const enriched = enrichConceptSlicesWithUses(
      slices,
      pkg.podiumFloors,
      defaultPodium,
      bt.id,
      parkingStrategy,
      avgUnitSqm
    );
    const singleFootprintGroundArea =
      singleFootprintNestedInGround && enriched.slices.length > 0
        ? enriched.slices[0].footprintAreaSqm
        : singleFootprintNestedInGround
          ? 0
          : undefined;
    const check = buildChecklist(
      enriched.slices,
      totalGfaSqm,
      maxHeightM,
      plotAreaSqm,
      ctx,
      pack,
      parkingStrategy,
      pkg.provided,
      pkg.required,
      pkg.strategiesTried,
      pkg.usedPodiumFallback,
      setbackBandMode,
      farTotalGfaSqm,
      basementGfaCountedSqm,
      podiumParkingGfaExcludedSqm,
      singleFootprintGroundArea
    );
    const hardGateReasons: string[] = [];
    if (enriched.slices.length === 0) {
      hardGateReasons.push(unavailableReason ?? 'No buildable floorplate after setbacks / height plane.');
    }
    for (const item of check.checklist) {
      if (
        !item.pass &&
        (item.id === 'road_frontage' ||
          item.id === 'height_cap' ||
          item.id === 'high_rise_road_gate' ||
          item.id === 'type_zoning_gate')
      ) {
        hardGateReasons.push(item.reason);
      }
    }
    const gfaUtilizationPercent =
      envCappedGfa > 1 ? Math.min(100, Math.round((totalGfaSqm / envCappedGfa) * 1000) / 10) : 0;
    const farUtilizationPercent =
      ctx.maxAllowedGfaSqm > 1
        ? Math.min(100, Math.round((farTotalGfaSqm / ctx.maxAllowedGfaSqm) * 1000) / 10)
        : 0;
    let utilizationLimitingReason = '';
    if (enriched.slices.length === 0) {
      utilizationLimitingReason = unavailableReason ?? 'No buildable floorplate after setbacks';
    } else if (basementGfaCountedSqm > 0 && farTotalGfaSqm >= ctx.maxAllowedGfaSqm * 0.94) {
      utilizationLimitingReason = `Limited by parking: ${Math.round(basementGfaCountedSqm).toLocaleString()} m² basement counts toward FAR (unverified)`;
    } else if (!ctx.highRiseAllowed && maxHeightM >= pack.rules.highRiseHeightThresholdM.value - 3.6) {
      utilizationLimitingReason = `Limited by road access (<23 m cap on ${ctx.maxRoadWidthM.toFixed(1)} m road)`;
    } else if (basementGfaCountedSqm > 0) {
      utilizationLimitingReason = `Limited by typology massing at ${maxHeightM.toFixed(1)} m (${Math.round(basementGfaCountedSqm).toLocaleString()} m² basement counted in FAR, unverified)`;
    } else if (farUtilizationPercent >= 94) {
      utilizationLimitingReason = `At full zoning FAR ceiling (${ctx.effectiveFarCap.toFixed(2)}:1)`;
    } else if (maxHeightM >= envMaxH - 0.5) {
      utilizationLimitingReason = `Limited by 2x road height plane & envelope (${envMaxH.toFixed(1)} m) plus typology setbacks`;
    } else {
      utilizationLimitingReason = `Limited by OSR (${check.osrActualPercent.toFixed(1)}%) & open-space footprint bounds`;
    }

    return {
      id,
      name,
      subtitle,
      available: enriched.slices.length > 0,
      unavailableReason,
      infeasible: hardGateReasons.length > 0,
      infeasibleReasons: hardGateReasons,
      slices: enriched.slices,
      totalGfaSqm,
      farTotalGfaSqm,
      basementGfaCountedSqm,
      podiumParkingGfaExcludedSqm,
      gfaUtilizationPercent,
      farUtilizationPercent,
      utilizationLimitingReason,
      netSaleableAreaSqm: enriched.netSaleableAreaSqm,
      coreAreaSqm: enriched.coreAreaSqm,
      estimatedUnitCount: enriched.estimatedUnitCount,
      maxHeightM,
      floorCount: enriched.slices.length,
      farUsed: plotAreaSqm > 0 ? Math.round((farTotalGfaSqm / plotAreaSqm) * 100) / 100 : 0,
      parkingStrategy,
      parkingSpacesRequired: pkg.required,
      parkingSpacesProvided: pkg.provided,
      parkingFloorsCount: pkg.podiumFloors,
      basementLevelsCount: pkg.basementLevels,
      parkingStrategiesTried: pkg.strategiesTried,
      usedPodiumFallback: pkg.usedPodiumFallback,
      ...check,
    };
  };

  // --- CONCEPT A: Slab / Bar ---
  const barFootprint = findLargestOrientedRectangle(groundEnv, alignAngleRad);
  const midRiseMaxFloors = Math.max(
    1,
    Math.floor((pack.rules.highRiseHeightThresholdM.value - 0.1) / floorToFloorM)
  );
  const slabTargetFootprint = trimPolygonsToTargetArea(
    barFootprint,
    Math.min(polygonsAreaUtm(barFootprint), plotAreaSqm * slabCoverRatio)
  );
  const solvedA = solveParkingAwareSlices(
    () => slabTargetFootprint,
    ctx.highRiseAllowed ? envelopeSlices.length : midRiseMaxFloors
  );
  const conceptAName =
    bt.id === 'office'
      ? 'Concept A — Deep-Plate Office Block'
      : bt.id === 'hotel'
        ? 'Concept A — Daylight Guestroom Wing'
        : bt.id === 'mixed_use'
          ? 'Concept A — Compact Mixed Bar'
          : 'Concept A — Oriented Slab / Bar';
  const conceptA = finalizeConcept(
    'A',
    conceptAName,
    `${bt.label} slab aligned to longest frontage (${bt.floorToFloorMeters.value.toFixed(1)} m/F)`,
    solvedA,
    solvedA.slices.length === 0 ? 'Buildable slab too narrow after setbacks.' : undefined,
    undefined,
    true
  );

  // --- CONCEPT B: Podium + Tower ---
  const podiumFloors = Math.min(podiumFloorsCfg, Math.max(1, envelopeSlices.length - 1));
  const maxGroundByBca = plotAreaSqm * Math.max(0.1, 1 - bcaMinOpenPct / 100);
  const podiumTarget = trimPolygonsToTargetArea(
    groundEnv,
    Math.min(polygonsAreaUtm(groundEnv), plotAreaSqm * podiumCoverRatio, maxGroundByBca)
  );
  const upperRefIdx = Math.min(podiumFloors, envelopeSlices.length - 1);
  const upperEnv = envelopeSlices[upperRefIdx].polygonsUtm;
  const upperRect = findLargestOrientedRectangle(upperEnv, alignAngleRad);
  const upperArea = polygonsAreaUtm(upperRect);
  const towerInset = offsetPolygonsUtm(
    upperRect,
    -Math.max(1.2, Math.sqrt(upperArea) * towerInsetFactor)
  );
  const towerBase =
    towerInset.length > 0 && polygonsAreaUtm(towerInset) >= 60
      ? towerInset
      : trimPolygonsToTargetArea(upperRect, upperArea * 0.64);

  const solvedB = solveParkingAwareSlices(
    (fl) => (fl <= podiumFloors ? podiumTarget : towerBase),
    envelopeSlices.length
  );
  const conceptBName =
    bt.id === 'mixed_use'
      ? 'Concept B — Retail Podium + Residential Tower'
      : bt.id === 'office'
        ? 'Concept B — Lobby Podium + Office Tower'
        : bt.id === 'hotel'
          ? 'Concept B — F&B Podium + Hotel Tower'
          : ctx.highRiseAllowed
            ? 'Concept B — Podium + Tower'
            : 'Concept B — Stepped Podium';
  const conceptB = finalizeConcept(
    'B',
    conceptBName,
    `${podiumFloors}F podium (${bt.podiumFloorToFloorMeters.value.toFixed(1)} m/F) + upper tower (${bt.floorToFloorMeters.value.toFixed(1)} m/F)`,
    solvedB,
    solvedB.slices.length === 0 ? 'Podium/tower footprint infeasible after setbacks.' : undefined,
    podiumFloors
  );

  // --- CONCEPT C: Concave / Courtyard Perimeter Block ---
  const hullPolys = (() => {
    const pts = [...outerRingUtm].sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]));
    const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
      (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower: UtmRing = [];
    for (const p of pts) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
      lower.push(p);
    }
    const upper: UtmRing = [];
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
      upper.push(p);
    }
    lower.pop();
    upper.pop();
    return [...lower, ...upper];
  })();
  const hullArea = polygonAreaUtm([hullPolys]);
  const solidity = hullArea > 0 ? plotAreaSqm / hullArea : 1;
  const courtyardEligible = solidity < 0.90 || plotAreaSqm >= 1200;

  let conceptC: ConceptDesign | null = null;
  let solvedC: ReturnType<typeof solveParkingAwareSlices> | null = null;
  if (courtyardEligible) {
    const coreRect = barFootprint;
    const coreArea = polygonsAreaUtm(coreRect);
    const courtyardVoid = offsetPolygonsUtm(coreRect, -Math.max(3.5, Math.sqrt(coreArea) * 0.25));
    let courtyardFootprint =
      courtyardVoid.length > 0 && polygonsAreaUtm(courtyardVoid) >= 36
        ? differenceUtm(groundEnv, courtyardVoid)
        : groundEnv;
    const courtyardCap = plotAreaSqm * Math.max(0.1, 1 - bcaMinOpenPct / 100);
    if (polygonsAreaUtm(courtyardFootprint) > courtyardCap + 0.5) {
      courtyardFootprint = trimPolygonsToTargetArea(courtyardFootprint, courtyardCap);
    }

    solvedC = solveParkingAwareSlices(
      () => courtyardFootprint,
      envelopeSlices.length
    );

    if (solvedC.slices.length > 0) {
      conceptC = finalizeConcept(
        'C',
        'Concept C — Courtyard / L-Wing',
        solidity < 0.9
          ? 'Follows concave plot wings with landscaped court'
          : 'Perimeter block with central landscaped courtyard',
        solvedC,
        undefined,
        undefined,
        true
      );
    }
  }

  // --- CONCEPT D: Max-Yield Within Envelope ---
  const maxYieldOsrGroundCap = Math.max(
    10,
    plotAreaSqm - (osrPct / 100) * ctx.maxAllowedGfaSqm
  );
  const maxYieldCap = Math.max(
    10,
    Math.min(maxGroundByBca, maxYieldOsrGroundCap) - 0.5
  );
  const solvedD = solveParkingAwareSlices(
    (_fl, envPolys) => envPolys,
    envelopeSlices.length,
    maxYieldCap
  );
  const conceptD = finalizeConcept(
    'D',
    'Design D — Max-Yield',
    'Maximizes compliant floorplates up to envelope, open-space & parking FAR limits',
    solvedD,
    solvedD.slices.length === 0 ? 'Buildable envelope too small after setbacks.' : undefined,
    undefined,
    true
  );

  const concepts = conceptC ? [conceptA, conceptB, conceptC, conceptD] : [conceptA, conceptB, conceptD];
  const solvedList = conceptC ? [solvedA, solvedB, solvedC, solvedD] : [solvedA, solvedB, solvedD];
  return {
    concepts,
    computeAltMetricsForBasementFar: (altFlag: boolean) => {
      let topGfa = 0;
      let topHeight = 0;
      let anyBasement = false;
      for (const s of solvedList) {
        if (!s) continue;
        const m = s.solveForBasementFarFlag(altFlag);
        if (m.hasBasement) anyBasement = true;
        if (m.available && m.totalGfaSqm > topGfa) {
          topGfa = m.totalGfaSqm;
          topHeight = m.maxHeightM;
        }
      }
      return {
        gfa: Math.round(topGfa * 100) / 100,
        height: Math.round(topHeight * 100) / 100,
        hasBasement: anyBasement,
      };
    },
  };
}
