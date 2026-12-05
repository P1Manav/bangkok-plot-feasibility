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

/**
 * Prefills edge roles (`road` vs `neighbour`) and road widths from nearby OSM roads.
 * An edge is marked `road` if its midpoint is within 24 m of an OSM road centerline
 * (or scaled by half the road width + 10 m) and approximately parallel (< 35 deg).
 */
export function prefillEdgesFromOsm(
  plotRingLngLat: LngLatRing,
  roadsFC: FeatureCollection<LineString> | null
): PlotEdgeInput[] {
  const ring = normalizePlotRingCcw(plotRingLngLat);
  const n = ring.length;
  if (n < 3) return [];

  // Pre-filter roads within 120 m of plot bbox for speed
  let candidateRoads: Feature<LineString>[] = [];
  if (roadsFC && roadsFC.features.length > 0) {
    const lons = ring.map((p) => p[0]);
    const lats = ring.map((p) => p[1]);
    const pad = 0.0012; // ~130 m
    const minLon = Math.min(...lons) - pad;
    const maxLon = Math.max(...lons) + pad;
    const minLat = Math.min(...lats) - pad;
    const maxLat = Math.max(...lats) + pad;

    candidateRoads = roadsFC.features.filter((f) =>
      f.geometry.coordinates.some(
        ([x, y]) => x >= minLon && x <= maxLon && y >= minLat && y <= maxLat
      )
    );
  }

  const edges: PlotEdgeInput[] = [];
  let anyRoadDetected = false;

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
      const thresholdM = Math.max(14, roadW * 0.65 + 8);
      if (distM > thresholdM) continue;

      // Check local road segment bearing alignment
      const idx = snapped.properties.index ?? 0;
      const coords = road.geometry.coordinates;
      const a = coords[Math.min(idx, coords.length - 2)];
      const b = coords[Math.min(idx + 1, coords.length - 1)];
      const rBearing = turf.bearing(turf.point(a), turf.point(b));
      let diff = Math.abs(((edgeBearing - rBearing + 540) % 180) - 90);
      diff = 90 - diff; // 0 = parallel, 90 = perpendicular
      if (diff <= 38 && distM < bestDistM) {
        bestDistM = distM;
        bestRoad = road;
      }
    }

    if (bestRoad) {
      anyRoadDetected = true;
      const widthM = Number(bestRoad.properties?.['width'] ?? 8);
      const roadName = (bestRoad.properties?.['name'] as string | null) ?? undefined;
      const osmEstimated = Boolean(bestRoad.properties?.['widthEstimated']);
      edges.push({
        index: i,
        role: 'road',
        roadWidthM: widthM,
        roadName,
        osmEstimated,
      });
    } else {
      edges.push({
        index: i,
        role: 'neighbour',
        roadWidthM: 0,
      });
    }
  }

  // Ensure at least one edge defaults to road if plot drawn away from mapped OSM centerline
  if (!anyRoadDetected && edges.length > 0) {
    edges[0] = { index: 0, role: 'road', roadWidthM: 8, osmEstimated: true };
  }

  return edges;
}
