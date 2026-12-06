import * as turf from '@turf/turf';
import type { Feature, FeatureCollection, LineString } from 'geojson';
import type { LngLatRing, PlotEdgeInput } from '../engine';
import { ringToUtm, signedAreaUtm } from '../engine/projection';

/**
 * Normalizes a closed or open LngLat ring to clean open CCW order in UTM 47N,
 * matching `resolveEdges` edge indexing 1:1.
 */
export function normalizePlotRingCcw(ring: LngLatRing): LngLatRing {
  const clean: LngLatRing = [];
  for (const pt of ring) {
    const prev = clean[clean.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 1e-7) {
      clean.push([pt[0], pt[1]]);
    }
  }
  if (
    clean.length > 1 &&
    Math.hypot(clean[0][0] - clean[clean.length - 1][0], clean[0][1] - clean[clean.length - 1][1]) < 1e-6
  ) {
    clean.pop();
  }
  if (clean.length < 3) return clean;
  const utm = ringToUtm(clean);
  if (signedAreaUtm(utm) < 0) {
    return [...clean].reverse();
  }
  return clean;
}

export function roadMatchThresholdM(roadWidthM: number): number {
  return Math.min(22, Math.max(4, roadWidthM) * 0.5 + 6.0);
}

/**
 * Checks polyline bounding-box / segment-bbox intersection with the padded plot bbox
 * so long arterial segments (like Sukhumvit Rd with vertices >500m away) are never skipped.
 */
function filterCandidateRoads(
  ring: LngLatRing,
  roadsFC: FeatureCollection<LineString> | null,
  padDeg: number
): Feature<LineString>[] {
  if (!roadsFC || roadsFC.features.length === 0 || ring.length === 0) return [];
  const lons = ring.map((p) => p[0]);
  const lats = ring.map((p) => p[1]);
  const minLon = Math.min(...lons) - padDeg;
  const maxLon = Math.max(...lons) + padDeg;
  const minLat = Math.min(...lats) - padDeg;
  const maxLat = Math.max(...lats) + padDeg;

  return roadsFC.features.filter((f) => {
    const coords = f.geometry.coordinates;
    for (let k = 0; k < coords.length; k++) {
      const [x1, y1] = coords[k];
      if (x1 >= minLon && x1 <= maxLon && y1 >= minLat && y1 <= maxLat) return true;
      if (k + 1 < coords.length) {
        const [x2, y2] = coords[k + 1];
        if (
          Math.max(x1, x2) >= minLon &&
          Math.min(x1, x2) <= maxLon &&
          Math.max(y1, y2) >= minLat &&
          Math.min(y1, y2) <= maxLat
        ) {
          return true;
        }
      }
    }
    return false;
  });
}

/**
 * Prefills edge roles (`road` vs `neighbour`) and road widths from nearby OSM roads.
 * An edge is marked `road` if its midpoint is within `min(22, w/2 + 6)` m of a mapped road centerline
 * and aligned within <= 25 deg of the road segment bearing.
 */
export function prefillEdgesFromOsm(
  plotRingLngLat: LngLatRing,
  roadsFC: FeatureCollection<LineString> | null
): PlotEdgeInput[] {
  const ring = normalizePlotRingCcw(plotRingLngLat);
  const n = ring.length;
  if (n < 3) return [];

  const candidateRoads = filterCandidateRoads(ring, roadsFC, 0.0012);

  const edges: PlotEdgeInput[] = [];

  for (let i = 0; i < n; i++) {
    const p1 = ring[i];
    const p2 = ring[(i + 1) % n];
    const mid: [number, number] = [(p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5];
    const midPt = turf.point(mid);
    const edgeBearing = turf.bearing(turf.point(p1), turf.point(p2));

    let bestRoad: Feature<LineString> | null = null;
    let bestDistM = Infinity;

    for (const road of candidateRoads) {
      const snapped = turf.nearestPointOnLine(road, midPt, { units: 'meters' });
      const distM = snapped.properties.dist ?? Infinity;
      const roadW = Number(road.properties?.['width'] ?? 8);
      const thresholdM = roadMatchThresholdM(roadW);
      if (distM > thresholdM) continue;

      // Check local road segment bearing alignment
      const idx = snapped.properties.index ?? 0;
      const coords = road.geometry.coordinates;
      const a = coords[Math.min(idx, coords.length - 2)];
      const b = coords[Math.min(idx + 1, coords.length - 1)];
      const rBearing = turf.bearing(turf.point(a), turf.point(b));
      let diff = Math.abs(((edgeBearing - rBearing + 540) % 180) - 90);
      diff = 90 - diff; // 0 = parallel, 90 = perpendicular
      if (diff <= 25 && distM < bestDistM) {
        bestDistM = distM;
        bestRoad = road;
      }
    }

    if (bestRoad) {
      const widthM = Number(bestRoad.properties?.['width'] ?? 8);
      const roadName = (bestRoad.properties?.['name'] as string | null) ?? undefined;
      const widthSource = String(bestRoad.properties?.['widthSource'] ?? 'class_default');
      const widthSourceNote = (bestRoad.properties?.['widthSourceNote'] as string | undefined) ?? undefined;
      const uncertaintyM = Number(bestRoad.properties?.['uncertaintyM'] ?? 0);
      const osmEstimated =
        bestRoad.properties?.['widthVerified'] === true ? false : widthSource !== 'osm_width';
      edges.push({
        index: i,
        role: 'road',
        roadWidthM: widthM,
        roadName,
        osmEstimated,
        widthSource,
        notAdjacentToMappedRoad: false,
        nearestMappedRoadDistanceM: Math.round(bestDistM * 10) / 10,
        widthSourceNote:
          uncertaintyM > 0 && osmEstimated
            ? `About ${widthM} m, typically within ±${uncertaintyM} m (calibrated p90 error; not a guarantee)`
            : widthSourceNote,
      });
    } else {
      edges.push({
        index: i,
        role: 'neighbour',
        roadWidthM: 0,
      });
    }
  }

  return edges;
}

/**
 * Checks whether any edge marked `road` actually sits adjacent to a mapped road in `roadsFC`.
 * Used to flag user-forced road frontages > threshold away with `notAdjacentToMappedRoad`.
 */
export function auditEdgeRoadAdjacency(
  plotRingLngLat: LngLatRing,
  edges: PlotEdgeInput[],
  roadsFC: FeatureCollection<LineString> | null
): PlotEdgeInput[] {
  if (!roadsFC || roadsFC.features.length === 0) return edges;
  const ring = normalizePlotRingCcw(plotRingLngLat);
  if (ring.length < 3) return edges;

  const candidateRoads = filterCandidateRoads(ring, roadsFC, 0.0025);

  return edges.map((e) => {
    if (e.role !== 'road' || e.index < 0 || e.index >= ring.length) {
      if (!e.notAdjacentToMappedRoad && e.nearestMappedRoadDistanceM === undefined) return e;
      return { ...e, notAdjacentToMappedRoad: undefined, nearestMappedRoadDistanceM: undefined };
    }
    const p1 = ring[e.index];
    const p2 = ring[(e.index + 1) % ring.length];
    const midPt = turf.point([(p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5]);
    const edgeBearing = turf.bearing(turf.point(p1), turf.point(p2));

    let minAnyDist = Infinity;
    let minAnyRoadW = 0;
    let bestAlignedDist = Infinity;
    for (const road of candidateRoads) {
      const snapped = turf.nearestPointOnLine(road, midPt, { units: 'meters' });
      const distM = snapped.properties.dist ?? Infinity;
      const roadW = Number(road.properties?.['width'] ?? 8);
      if (distM < minAnyDist) {
        minAnyDist = distM;
        minAnyRoadW = roadW;
      }
      const idx = snapped.properties.index ?? 0;
      const coords = road.geometry.coordinates;
      const a = coords[Math.min(idx, coords.length - 2)];
      const b = coords[Math.min(idx + 1, coords.length - 1)];
      const rBearing = turf.bearing(turf.point(a), turf.point(b));
      let diff = Math.abs(((edgeBearing - rBearing + 540) % 180) - 90);
      diff = 90 - diff;
      if (diff <= 25 && distM <= roadMatchThresholdM(roadW) && distM < bestAlignedDist) {
        bestAlignedDist = distM;
      }
    }

    const distOut = Number.isFinite(bestAlignedDist) ? bestAlignedDist : minAnyDist;
    const thresh = roadMatchThresholdM(minAnyRoadW || 6);
    const notAdjacent = !Number.isFinite(bestAlignedDist) && distOut > thresh;
    return {
      ...e,
      notAdjacentToMappedRoad: notAdjacent,
      nearestMappedRoadDistanceM: Number.isFinite(distOut) ? Math.round(distOut * 10) / 10 : undefined,
    };
  });
}

/**
 * Finds the single plot edge closest to any mapped OSM/enriched road for the explicit
 * one-click "Mark nearest edge as road" action (never applied silently).
 */
export function findNearestRoadEdgeMatch(
  plotRingLngLat: LngLatRing,
  roadsFC: FeatureCollection<LineString> | null
): PlotEdgeInput {
  const ring = normalizePlotRingCcw(plotRingLngLat);
  const n = ring.length;
  if (n < 3) {
    return {
      index: 0,
      role: 'road',
      roadWidthM: 8,
      osmEstimated: true,
      widthSource: 'fallback_default',
      widthSourceNote: 'Fallback 8 m lane assumption (user clicked mark nearest road)',
    };
  }

  let bestEdgeIdx = 0;
  let bestDistM = Infinity;
  let bestRoad: Feature<LineString> | null = null;

  const roadFeatures = roadsFC?.features ?? [];
  if (roadFeatures.length > 0) {
    const nearby = filterCandidateRoads(ring, roadsFC, 0.003);
    const pool = nearby.length > 0 ? nearby : roadFeatures;

    for (let i = 0; i < n; i++) {
      const p1 = ring[i];
      const p2 = ring[(i + 1) % n];
      const mid = turf.point([(p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5]);
      for (const road of pool) {
        const snapped = turf.nearestPointOnLine(road, mid, { units: 'meters' });
        const distM = snapped.properties.dist ?? Infinity;
        if (distM < bestDistM) {
          bestDistM = distM;
          bestEdgeIdx = i;
          bestRoad = road;
        }
      }
    }
  }

  if (bestRoad) {
    const widthM = Number(bestRoad.properties?.['width'] ?? 8);
    const widthSource = String(bestRoad.properties?.['widthSource'] ?? 'class_default');
    const widthVerified =
      bestRoad.properties?.['widthVerified'] === true ||
      widthSource === 'osm_width' ||
      widthSource === 'bma_dpw_official' ||
      widthSource === 'bma_district_official';
    return {
      index: bestEdgeIdx,
      role: 'road',
      roadWidthM: widthM,
      roadName: (bestRoad.properties?.['name'] as string | null) ?? undefined,
      osmEstimated: !widthVerified,
      widthSource,
      widthSourceNote:
        (bestRoad.properties?.['widthSourceNote'] as string | undefined) ??
        `Matched nearest road edge (${bestDistM.toFixed(0)} m away)`,
    };
  }

  return {
    index: 0,
    role: 'road',
    roadWidthM: 8,
    osmEstimated: true,
    widthSource: 'fallback_default',
    widthSourceNote: 'Marked nearest edge with 8 m assumed width (no OSM roads loaded)',
  };
}
