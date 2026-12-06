import * as turf from '@turf/turf';
import type { Feature, FeatureCollection, LineString } from 'geojson';
import type { LngLatRing, PlotEdgeInput } from '../engine';
import { toLngLat, toUtm } from '../engine/projection';
import { normalizePlotRingCcw, prefillEdgesFromOsm } from './osmRoadPrefill';
import presetsDataRaw from './presetsData.json';

export interface PlotPreset {
  id: string;
  label: string;
  description: string;
  center: [number, number];
  ring: LngLatRing;
  edges: PlotEdgeInput[];
}

export interface PresetResolveResult {
  preset?: PlotPreset;
  derivedFromRoads: boolean;
  error: string | null;
}

const BANG_CHAK_SUKHUMVIT_ANCHOR: [number, number] = [100.6050, 13.6978];
const SOI_97_ANCHOR: [number, number] = [100.6070, 13.6982];

const presetCache = new WeakMap<
  FeatureCollection<LineString>,
  { presets: PlotPreset[]; error: string | null }
>();

function unitVec(a: [number, number], b: [number, number]): [number, number] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) throw new Error('Zero-length road segment');
  return [dx / len, dy / len];
}

function computeCenter(ring: LngLatRing): [number, number] {
  const n = ring.length;
  const avgLon = ring.reduce((s, p) => s + p[0], 0) / n;
  const avgLat = ring.reduce((s, p) => s + p[1], 0) / n;
  return [Math.round(avgLon * 1e6) / 1e6, Math.round(avgLat * 1e6) / 1e6];
}

function featureLengthM(f: Feature<LineString>): number {
  const coords = f.geometry.coordinates;
  let total = 0;
  for (let i = 0; i + 1 < coords.length; i++) {
    const a = toUtm(coords[i] as [number, number]);
    const b = toUtm(coords[i + 1] as [number, number]);
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return total;
}

function findSemanticSukhumvitEast(roadsFC: FeatureCollection<LineString>): Feature<LineString> {
  const candidates = roadsFC.features.filter((f) => {
    const name = String(f.properties?.['name'] ?? '');
    const hw = String(f.properties?.['highway'] ?? '');
    const width = Number(f.properties?.['width'] ?? 0);
    const coords = f.geometry.coordinates;
    if (coords.length < 2) return false;
    if (!name.includes('สุขุมวิท') || name.includes('ซอย')) return false;
    if (hw !== 'primary' && hw !== 'trunk') return false;
    if (width < 25) return false;
    // Southbound east carriageway goes generally north-to-south
    return coords[0][1] > coords[coords.length - 1][1];
  });
  if (candidates.length === 0) {
    throw new Error('Primary arterial road (ถนนสุขุมวิท eastbound corridor, >= 25 m) not found');
  }

  const anchorPt = turf.point(BANG_CHAK_SUKHUMVIT_ANCHOR);
  let best = candidates[0];
  let bestScore = Infinity;
  for (const cand of candidates) {
    const snapped = turf.nearestPointOnLine(cand, anchorPt, { units: 'meters' });
    const dist = snapped.properties.dist ?? Infinity;
    const len = featureLengthM(cand);
    // Prefer long straight corridor passing right past Bang Chak BTS / Soi 97
    const score = dist - Math.min(len, 1200) * 0.02;
    if (score < bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

function findSemanticSoi97(roadsFC: FeatureCollection<LineString>): {
  road: Feature<LineString>;
  segIdx: number;
} {
  const candidates = roadsFC.features.filter((f) => {
    const name = String(f.properties?.['name'] ?? '').trim();
    const hw = String(f.properties?.['highway'] ?? '');
    const width = Number(f.properties?.['width'] ?? 8);
    if (f.geometry.coordinates.length < 2) return false;
    const isSoi97 = /^ซอยสุขุมวิท\s*97$/.test(name) || (name.includes('สุขุมวิท 97') && !name.includes('/'));
    return isSoi97 && (hw === 'residential' || hw === 'unclassified' || hw === 'living_street') && width <= 10;
  });
  if (candidates.length === 0) {
    throw new Error('Semantic road (ซอยสุขุมวิท 97, <= 10 m) not found');
  }

  const anchorPt = turf.point(SOI_97_ANCHOR);
  let bestRoad = candidates[0];
  let bestSeg = 0;
  let bestScore = Infinity;

  for (const cand of candidates) {
    const coords = cand.geometry.coordinates;
    for (let i = 0; i + 1 < coords.length; i++) {
      const a = coords[i] as [number, number];
      const b = coords[i + 1] as [number, number];
      const aUtm = toUtm(a);
      const bUtm = toUtm(b);
      const segLen = Math.hypot(bUtm[0] - aUtm[0], bUtm[1] - aUtm[1]);
      if (segLen < 55) continue;
      const segLine = turf.lineString([a, b]);
      const dist = turf.nearestPointOnLine(segLine, anchorPt, { units: 'meters' }).properties.dist ?? Infinity;
      if (dist < bestScore) {
        bestScore = dist;
        bestRoad = cand;
        bestSeg = i;
      }
    }
  }
  if (!Number.isFinite(bestScore)) {
    throw new Error('Semantic road (ซอยสุขุมวิท 97) has no interior leg >= 55 m');
  }
  return { road: bestRoad, segIdx: bestSeg };
}

function findSemanticCornerPair(roadsFC: FeatureCollection<LineString>): {
  arterial: Feature<LineString>;
  soi: Feature<LineString>;
  cornerLngLat: [number, number];
} {
  const arterials = roadsFC.features.filter((f) => {
    const name = String(f.properties?.['name'] ?? '');
    const hw = String(f.properties?.['highway'] ?? '');
    const width = Number(f.properties?.['width'] ?? 0);
    return (
      f.geometry.coordinates.length >= 2 &&
      name.includes('สุขุมวิท') &&
      !name.includes('ซอย') &&
      (hw === 'primary' || hw === 'trunk') &&
      width >= 25
    );
  });
  const sois85 = roadsFC.features.filter((f) => {
    const name = String(f.properties?.['name'] ?? '');
    const hw = String(f.properties?.['highway'] ?? '');
    const width = Number(f.properties?.['width'] ?? 8);
    return (
      f.geometry.coordinates.length >= 2 &&
      name.includes('สุขุมวิท 85') &&
      (hw === 'residential' || hw === 'tertiary' || hw === 'unclassified') &&
      width <= 10
    );
  });

  if (arterials.length === 0 || sois85.length === 0) {
    throw new Error('Corner pair roads (ถนนสุขุมวิท >= 25 m + ซอยสุขุมวิท 85 <= 10 m) not found');
  }

  for (const arterial of arterials) {
    for (const soi of sois85) {
      const hits = turf.lineIntersect(arterial, soi);
      if (hits.features.length > 0) {
        return {
          arterial,
          soi,
          cornerLngLat: hits.features[0].geometry.coordinates as [number, number],
        };
      }
    }
  }
  throw new Error('No geometric intersection found between ถนนสุขุมวิท and ซอยสุขุมวิท 85');
}

/**
 * Derives all sample presets programmatically from actual Sukhumvit / Phra Khanong
 * road centerlines in `roads.geojson` via semantic properties (road name, class, width,
 * geometry) rather than brittle OSM IDs or segment indices.
 */
export function buildPresetsFromRoads(
  roadsFC: FeatureCollection<LineString>
): PlotPreset[] {
  // 1. L-Shape flush to east side of Sukhumvit Rd (>=25m arterial, BMA DPW 31m)
  const sukh = findSemanticSukhumvitEast(roadsFC);
  const sukhSnapped = turf.nearestPointOnLine(sukh, turf.point(BANG_CHAK_SUKHUMVIT_ANCHOR), {
    units: 'meters',
  });
  const sIdx = Math.min(sukhSnapped.properties.index ?? 0, sukh.geometry.coordinates.length - 2);
  const sA = toUtm(sukh.geometry.coordinates[sIdx] as [number, number]);
  const sB = toUtm(sukh.geometry.coordinates[sIdx + 1] as [number, number]);
  let [sUx, sUy] = unitVec(sA, sB);
  // Orient unit tangent southward along east carriageway (negative UTM North component)
  if (sUy > 0) {
    sUx = -sUx;
    sUy = -sUy;
  }
  // East outward normal from Sukhumvit east carriageway (sUx*ny - sUy*nx = +1)
  const sNx = -sUy;
  const sNy = sUx;

  const anchorUtm = toUtm(sukhSnapped.geometry.coordinates as [number, number]);
  const sukhOffsetM = 9.0;
  // Place northern corner ~24m north of the snapped Bang Chak anchor along Sukhumvit east reserve
  const lOrigin: [number, number] = [
    anchorUtm[0] - sUx * 24 + sNx * sukhOffsetM,
    anchorUtm[1] - sUy * 24 + sNy * sukhOffsetM,
  ];
  const lPtsUtm: [number, number][] = [
    lOrigin,
    [lOrigin[0] + sUx * 56, lOrigin[1] + sUy * 56],
    [lOrigin[0] + sUx * 56 + sNx * 30, lOrigin[1] + sUy * 56 + sNy * 30],
    [lOrigin[0] + sUx * 30 + sNx * 30, lOrigin[1] + sUy * 30 + sNy * 30],
    [lOrigin[0] + sUx * 30 + sNx * 55, lOrigin[1] + sUy * 30 + sNy * 55],
    [lOrigin[0] + sNx * 55, lOrigin[1] + sNy * 55],
  ];
  const lRing = normalizePlotRingCcw(lPtsUtm.map(toLngLat));
  const lEdges = prefillEdgesFromOsm(lRing, roadsFC);

  // 2. Interior 6 m Soi Plot flush to Soi Sukhumvit 97
  const { road: soi97, segIdx: soiSegIdx } = findSemanticSoi97(roadsFC);
  const soiP0 = toUtm(soi97.geometry.coordinates[soiSegIdx] as [number, number]);
  const soiP1 = toUtm(soi97.geometry.coordinates[soiSegIdx + 1] as [number, number]);
  let [kUx, kUy] = unitVec(soiP0, soiP1);
  // Orient eastbound (positive UTM East)
  if (kUx < 0) {
    kUx = -kUx;
    kUy = -kUy;
  }
  const kNx = -kUy;
  const kNy = kUx;
  const soiSnapped = turf.nearestPointOnLine(
    turf.lineString([
      soi97.geometry.coordinates[soiSegIdx],
      soi97.geometry.coordinates[soiSegIdx + 1],
    ]),
    turf.point(SOI_97_ANCHOR),
    { units: 'meters' }
  );
  const soiMidUtm = toUtm(soiSnapped.geometry.coordinates as [number, number]);
  const soiOffsetM = 4.5;
  const sOrigin: [number, number] = [
    soiMidUtm[0] - kUx * 20 + kNx * soiOffsetM,
    soiMidUtm[1] - kUy * 20 + kNy * soiOffsetM,
  ];
  const sPtsUtm: [number, number][] = [
    sOrigin,
    [sOrigin[0] + kUx * 40, sOrigin[1] + kUy * 40],
    [sOrigin[0] + kUx * 40 + kNx * 32, sOrigin[1] + kUy * 40 + kNy * 32],
    [sOrigin[0] + kNx * 32, sOrigin[1] + kNy * 32],
  ];
  const sRing = normalizePlotRingCcw(sPtsUtm.map(toLngLat));
  const sEdges = prefillEdgesFromOsm(sRing, roadsFC);

  // 3. Corner Plot flush to real intersection of Sukhumvit Rd (31m) & Soi Sukhumvit 85 (6m BMA official)
  const { arterial: cornerArt, soi: cornerSoi, cornerLngLat } = findSemanticCornerPair(roadsFC);
  const cornerUtm = toUtm(cornerLngLat);
  const artSnap = turf.nearestPointOnLine(cornerArt, turf.point(cornerLngLat), { units: 'meters' });
  const aIdx = Math.min(artSnap.properties.index ?? 0, cornerArt.geometry.coordinates.length - 2);
  let [cSx, cSy] = unitVec(
    toUtm(cornerArt.geometry.coordinates[aIdx] as [number, number]),
    toUtm(cornerArt.geometry.coordinates[aIdx + 1] as [number, number])
  );
  if (cSy > 0) {
    cSx = -cSx;
    cSy = -cSy;
  }
  const cNx = -cSy;
  const cNy = cSx;

  const soi85Snap = turf.nearestPointOnLine(cornerSoi, turf.point(cornerLngLat), { units: 'meters' });
  const jIdx = Math.min(soi85Snap.properties.index ?? 0, cornerSoi.geometry.coordinates.length - 2);
  let [jUx, jUy] = unitVec(
    toUtm(cornerSoi.geometry.coordinates[jIdx] as [number, number]),
    toUtm(cornerSoi.geometry.coordinates[jIdx + 1] as [number, number])
  );
  // Orient jU eastward away from Sukhumvit
  if (jUx * cNx + jUy * cNy < 0) {
    jUx = -jUx;
    jUy = -jUy;
  }

  const cOrigin: [number, number] = [
    cornerUtm[0] + cNx * 9.0 + cSx * 6.5,
    cornerUtm[1] + cNy * 9.0 + cSy * 6.5,
  ];
  const frontSukhM = 46;
  const frontSoiM = 46;
  const pEastNorth: [number, number] = [
    cOrigin[0] + jUx * frontSoiM,
    cOrigin[1] + jUy * frontSoiM,
  ];
  const pSouthWest: [number, number] = [
    cOrigin[0] + cSx * frontSukhM,
    cOrigin[1] + cSy * frontSukhM,
  ];
  const pSouthEast: [number, number] = [
    pSouthWest[0] + jUx * frontSoiM,
    pSouthWest[1] + jUy * frontSoiM,
  ];
  const cRing = normalizePlotRingCcw(
    [cOrigin, pSouthWest, pSouthEast, pEastNorth].map(toLngLat)
  );
  const cEdges = prefillEdgesFromOsm(cRing, roadsFC);

  return [
    {
      id: 'l-sukhumvit',
      label: 'L-Shape (Sukhumvit 31m)',
      description: '56 m frontage flush to Sukhumvit Rd east reserve (BMA 31 m ROW, near Bang Chak BTS)',
      center: computeCenter(lRing),
      ring: lRing,
      edges: lEdges,
    },
    {
      id: 'soi-6m',
      label: '6 m Soi Plot',
      description: '40 m × 32 m parcel flush to Soi Sukhumvit 97 (6 m estimated ROW, <23 m cap)',
      center: computeCenter(sRing),
      ring: sRing,
      edges: sEdges,
    },
    {
      id: 'corner-unequal',
      label: 'Corner Plot (31m + 6m)',
      description: 'Corner parcel flush to Sukhumvit Rd (31 m) & Soi Sukhumvit 85 (6 m BMA)',
      center: computeCenter(cRing),
      ring: cRing,
      edges: cEdges,
    },
  ];
}

export function getPresetsFromRoadsMemoized(
  roadsFC?: FeatureCollection<LineString> | null
): { presets: PlotPreset[]; derivedFromRoads: boolean; error: string | null } {
  if (!roadsFC || roadsFC.features.length === 0) {
    return { presets: PLOT_PRESETS, derivedFromRoads: false, error: null };
  }
  const cached = presetCache.get(roadsFC);
  if (cached) {
    return { ...cached, derivedFromRoads: cached.error === null };
  }
  try {
    const presets = buildPresetsFromRoads(roadsFC);
    const invalid = presets.filter((p) => {
      const roadEdges = p.edges.filter((e) => e.role === 'road');
      return roadEdges.length === 0 || roadEdges.some((e) => e.notAdjacentToMappedRoad);
    });
    if (invalid.length > 0) {
      const errMsg = `Derived preset road check failed for: ${invalid.map((p) => p.id).join(', ')}`;
      console.error('[presets]', errMsg);
      const entry = { presets: PLOT_PRESETS, error: errMsg };
      presetCache.set(roadsFC, entry);
      return { ...entry, derivedFromRoads: false };
    }
    const entry = { presets, error: null };
    presetCache.set(roadsFC, entry);
    return { ...entry, derivedFromRoads: true };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error('[presets] Derivation failed, using bundled fallback:', errMsg);
    const entry = { presets: PLOT_PRESETS, error: `Preset road derivation failed (${errMsg}).` };
    presetCache.set(roadsFC, entry);
    return { ...entry, derivedFromRoads: false };
  }
}

export const PLOT_PRESETS: PlotPreset[] = presetsDataRaw as PlotPreset[];

export function resolvePresetWithStatus(
  presetId: string,
  roadsFC?: FeatureCollection<LineString> | null
): PresetResolveResult {
  const { presets, derivedFromRoads, error } = getPresetsFromRoadsMemoized(roadsFC);
  const found = presets.find((p) => p.id === presetId) ?? PLOT_PRESETS.find((p) => p.id === presetId);
  if (!found) {
    return {
      preset: undefined,
      derivedFromRoads: false,
      error: error ?? `Unknown plot preset "${presetId}".`,
    };
  }
  return { preset: found, derivedFromRoads, error };
}

export function resolvePreset(
  presetId: string,
  roadsFC?: FeatureCollection<LineString> | null
): PlotPreset | undefined {
  return resolvePresetWithStatus(presetId, roadsFC).preset;
}
