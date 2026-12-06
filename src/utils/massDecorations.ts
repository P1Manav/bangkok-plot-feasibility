import { booleanIntersects, polygon as turfPolygon } from '@turf/turf';
import type { Feature, FeatureCollection, Polygon } from 'geojson';
import type { FloorSlice, LngLatRing, ResolvedEdgeInfo } from '../engine';
import { differenceUtm, offsetPolygonsUtm } from '../engine/polygonOps';
import { polygonsUtmToLngLat, ringToUtm, toLngLat } from '../engine/projection';

/**
 * Splits context buildings outside the active plot into near (<= 400 m) and far (> 400 m)
 * features, adding a deterministic `variant` index (0..3) for subtle tonal variation.
 */
export function prepareContextBuildings(
  buildings: FeatureCollection<Polygon>,
  plotRing: LngLatRing
): { near: FeatureCollection<Polygon>; far: FeatureCollection<Polygon> } {
  const hasPlot = plotRing.length >= 3;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let cxUtm = 0;
  let cyUtm = 0;

  if (hasPlot) {
    for (const [x, y] of plotRing) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    const utmPlot = ringToUtm(plotRing);
    for (const [ux, uy] of utmPlot) {
      cxUtm += ux;
      cyUtm += uy;
    }
    cxUtm /= utmPlot.length;
    cyUtm /= utmPlot.length;
  }

  let plotPoly: Feature<Polygon> | null = null;
  if (hasPlot) {
    try {
      plotPoly = turfPolygon([[...plotRing, plotRing[0]]]);
    } catch {
      plotPoly = null;
    }
  }

  const nearFeatures: Feature<Polygon>[] = [];
  const farFeatures: Feature<Polygon>[] = [];

  for (let i = 0; i < buildings.features.length; i++) {
    const f = buildings.features[i];
    const ring = f.geometry.coordinates[0];
    if (!ring || ring.length < 3) continue;

    if (plotPoly) {
      let bMinX = Infinity;
      let bMinY = Infinity;
      let bMaxX = -Infinity;
      let bMaxY = -Infinity;
      for (const [x, y] of ring) {
        if (x < bMinX) bMinX = x;
        if (y < bMinY) bMinY = y;
        if (x > bMaxX) bMaxX = x;
        if (y > bMaxY) bMaxY = y;
      }
      if (!(bMaxX < minX || bMinX > maxX || bMaxY < minY || bMinY > maxY)) {
        try {
          if (booleanIntersects(f, plotPoly)) continue;
        } catch {
          // Keep building if intersection test fails
        }
      }
    }

    const p0 = ring[0];
    const hash = Math.abs(Math.round(p0[0] * 1e5) ^ Math.round(p0[1] * 1e5)) % 4;
    let isFar = false;
    if (hasPlot) {
      // Fast equirectangular distance in metres around Bangkok (13.7 deg N)
      const dxM = (p0[0] - (minX + maxX) * 0.5) * 108100;
      const dyM = (p0[1] - (minY + maxY) * 0.5) * 110600;
      isFar = Math.hypot(dxM, dyM) > 400;
    }

    const enriched: Feature<Polygon> = {
      type: 'Feature',
      properties: {
        ...f.properties,
        height: Number(f.properties?.['height'] ?? 9),
        minHeight: Number(f.properties?.['minHeight'] ?? 0),
        variant: hash,
      },
      geometry: f.geometry,
    };

    if (isFar) {
      farFeatures.push(enriched);
    } else {
      nearFeatures.push(enriched);
    }
  }

  return {
    near: { type: 'FeatureCollection', features: nearFeatures },
    far: { type: 'FeatureCollection', features: farFeatures },
  };
}

/**
 * Generates an architectural 0.22 m inset top rim & 0.14 m corner posts (+0.10 m outside envelope
 * so zero coplanar faces ever z-fight with translucent ghost walls).
 */
export function buildEnvelopeDecorations(
  farSlices: FloorSlice[],
  options: { includeCornerPosts?: boolean } = {}
): FeatureCollection<Polygon> {
  if (farSlices.length === 0) return { type: 'FeatureCollection', features: [] };

  const features: Feature<Polygon>[] = [];
  const topSlice = farSlices[farSlices.length - 1];
  const includePosts = options.includeCornerPosts ?? true;

  // Clean roofline silhouette around top envelope crown
  const outerExpanded = offsetPolygonsUtm(topSlice.polygonsUtm, 0.08);
  const baseOuter = outerExpanded.length > 0 ? outerExpanded : topSlice.polygonsUtm;
  const inset = offsetPolygonsUtm(baseOuter, -0.18);
  const rimPolys = inset.length > 0 ? differenceUtm(baseOuter, inset) : baseOuter;
  const rimLngLat = polygonsUtmToLngLat(rimPolys);
  const rimBase = Math.max(0, topSlice.heightM - 0.24);
  for (const poly of rimLngLat) {
    if (poly.length === 0 || poly[0].length < 4) continue;
    features.push({
      type: 'Feature',
      properties: { minHeight: rimBase, height: topSlice.heightM + 0.06, kind: 'rim' },
      geometry: { type: 'Polygon', coordinates: poly },
    });
  }

  if (includePosts && topSlice.polygonsUtm[0]?.[0]) {
    const outerRing = topSlice.polygonsUtm[0][0];
    const seen = new Set<string>();
    for (let i = 0; i < outerRing.length - 1 && seen.size < 8; i++) {
      const [x, y] = outerRing[i];
      const key = `${Math.round(x)}:${Math.round(y)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const r = 0.09;
      const postRing: [number, number][] = [
        [x - r, y - r],
        [x + r, y - r],
        [x + r, y + r],
        [x - r, y + r],
        [x - r, y - r],
      ];
      const postLngLat = polygonsUtmToLngLat([[postRing]]);
      for (const poly of postLngLat) {
        features.push({
          type: 'Feature',
          properties: { minHeight: 0, height: topSlice.heightM, kind: 'post' },
          geometry: { type: 'Polygon', coordinates: poly },
        });
      }
    }
  }

  return { type: 'FeatureCollection', features };
}

/**
 * Generates horizontal structural slab bands (-0.06 m inside envelope), slightly recessed
 * facade glass polygons (-0.16 m inside envelope to eliminate coplanar z-fighting),
 * and a roof parapet ring around the highest floorplate.
 */
export function buildConceptArchitecturalLayers(slices: FloorSlice[]): {
  facade: FeatureCollection<Polygon>;
  trim: FeatureCollection<Polygon>;
} {
  if (slices.length === 0) {
    return {
      facade: { type: 'FeatureCollection', features: [] },
      trim: { type: 'FeatureCollection', features: [] },
    };
  }
  const facadeFeatures: Feature<Polygon>[] = [];
  const trimFeatures: Feature<Polygon>[] = [];

  for (let i = 0; i < slices.length; i++) {
    const s = slices[i];
    const slabUtm = offsetPolygonsUtm(s.polygonsUtm, -0.06);
    const glassUtm = offsetPolygonsUtm(s.polygonsUtm, -0.16);
    const slabLngLat = polygonsUtmToLngLat(slabUtm.length > 0 ? slabUtm : s.polygonsUtm);
    const glassLngLat = polygonsUtmToLngLat(glassUtm.length > 0 ? glassUtm : s.polygonsUtm);
    const slabH = Math.min(s.heightM, s.minHeightM + 0.24);
    const facadeBase = Math.min(s.heightM, s.minHeightM + 0.24);

    for (const poly of slabLngLat) {
      if (poly.length === 0 || poly[0].length < 4) continue;
      trimFeatures.push({
        type: 'Feature',
        properties: { minHeight: s.minHeightM, height: slabH, kind: 'slab' },
        geometry: { type: 'Polygon', coordinates: poly },
      });
    }
    for (const poly of glassLngLat) {
      if (poly.length === 0 || poly[0].length < 4) continue;
      facadeFeatures.push({
        type: 'Feature',
        properties: {
          floorNumber: s.floorNumber,
          minHeight: s.minHeightM,
          facadeBase,
          height: s.heightM,
          topHeight: Math.max(facadeBase + 0.05, s.heightM),
          area: s.footprintAreaSqm,
          useType: s.useType ?? 'Envelope',
        },
        geometry: { type: 'Polygon', coordinates: poly },
      });
    }
  }

  // Roof parapet around the highest habitable floorplate
  const topSlice = slices[slices.length - 1];
  const topOuter = offsetPolygonsUtm(topSlice.polygonsUtm, -0.06);
  const topSrc = topOuter.length > 0 ? topOuter : topSlice.polygonsUtm;
  const insetTop = offsetPolygonsUtm(topSrc, -0.35);
  const parapetUtm = insetTop.length > 0 ? differenceUtm(topSrc, insetTop) : topSrc;
  const parapetLngLat = polygonsUtmToLngLat(parapetUtm);
  for (const poly of parapetLngLat) {
    if (poly.length === 0 || poly[0].length < 4) continue;
    trimFeatures.push({
      type: 'Feature',
      properties: {
        minHeight: topSlice.heightM,
        height: topSlice.heightM + 0.5,
        kind: 'parapet',
      },
      geometry: { type: 'Polygon', coordinates: poly },
    });
  }

  return {
    facade: { type: 'FeatureCollection', features: facadeFeatures },
    trim: { type: 'FeatureCollection', features: trimFeatures },
  };
}

/**
 * Legacy helper alias for unit tests.
 */
export function buildConceptArchitecturalTrim(slices: FloorSlice[]): FeatureCollection<Polygon> {
  return buildConceptArchitecturalLayers(slices).trim;
}

/**
 * Places edge pills 6.5 m outward along each edge's outward normal and applies
 * iterative pair repulsion in UTM so adjacent badges never overlap.
 */
export function computeOutwardEdgeBadgePositions(
  edges: ResolvedEdgeInfo[]
): Array<{ edge: ResolvedEdgeInfo; lngLat: [number, number]; compact: boolean }> {
  if (edges.length === 0) return [];

  const pointsUtm = edges.map((e) => {
    const mx = (e.startUtm[0] + e.endUtm[0]) * 0.5;
    const my = (e.startUtm[1] + e.endUtm[1]) * 0.5;
    const outX = -e.inwardNormalUtm[0];
    const outY = -e.inwardNormalUtm[1];
    const offsetM = e.role === 'road' ? 7.5 : Math.min(8.5, Math.max(5.5, 4.5 + e.lengthM * 0.08));
    return [mx + outX * offsetM, my + outY * offsetM] as [number, number];
  });

  const minSepM = 16.5;
  for (let pass = 0; pass < 8; pass++) {
    for (let i = 0; i < pointsUtm.length; i++) {
      for (let j = i + 1; j < pointsUtm.length; j++) {
        const dx = pointsUtm[j][0] - pointsUtm[i][0];
        const dy = pointsUtm[j][1] - pointsUtm[i][1];
        const d = Math.hypot(dx, dy);
        if (d < minSepM && d > 1e-4) {
          const push = (minSepM - d) * 0.5;
          const ux = dx / d;
          const uy = dy / d;
          pointsUtm[i][0] -= ux * push;
          pointsUtm[i][1] -= uy * push;
          pointsUtm[j][0] += ux * push;
          pointsUtm[j][1] += uy * push;
        }
      }
    }
  }

  return edges.map((edge, idx) => ({
    edge,
    lngLat: toLngLat(pointsUtm[idx]),
    compact: edge.lengthM < 14 && edge.role !== 'road',
  }));
}
