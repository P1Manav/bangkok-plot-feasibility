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

function findRoad(
  roadsFC: FeatureCollection<LineString>,
  id: string,
  fallbackName: string
): Feature<LineString> {
  const byId = roadsFC.features.find(
    (f) => f.id === id || f.properties?.['id'] === id
  );
  if (byId) return byId;
  const byName = roadsFC.features.find((f) =>
    String(f.properties?.['name'] ?? '').includes(fallbackName)
  );
  if (byName) return byName;
  throw new Error(`Road ${id} (${fallbackName}) not found in roads.geojson`);
}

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

/**
 * Derives all sample presets programmatically from actual Sukhumvit / Phra Khanong
 * road centerlines in `roads.geojson` so no preset floats away from its road reserve,
 * and populates edge roles/widths directly via `prefillEdgesFromOsm`.
 */
export function buildPresetsFromRoads(
  roadsFC: FeatureCollection<LineString>
): PlotPreset[] {
  // 1. L-Shape flush to east side of Sukhumvit Rd (way/450149632, w=31m BMA DPW official)
  // Clean single-frontage corridor stretch (~t = 825..881 m along Sukhumvit east carriageway, near Bang Chak BTS)
  const sukh = findRoad(roadsFC, 'way/450149632', 'สุขุมวิท');
  const sA = toUtm(sukh.geometry.coordinates[0] as [number, number]);
  const sB = toUtm(sukh.geometry.coordinates[1] as [number, number]);
  const [sUx, sUy] = unitVec(sA, sB); // South-southeast along Sukhumvit
  // East outward normal from Sukhumvit east carriageway (sUx*ny - sUy*nx = +1)
  const sNx = -sUy;
  const sNy = sUx;

  // Dual carriageways are ~18m apart within a 31m corridor -> outer reserve sits ~9.0m east of east carriageway centerline
  const sukhOffsetM = 9.0;
  const lOrigin: [number, number] = [
    sA[0] + sUx * 825 + sNx * sukhOffsetM,
    sA[1] + sUy * 825 + sNy * sukhOffsetM,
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

  // 2. Interior 6 m Soi Plot flush to Soi Sukhumvit 97 (way/151000020, w=6m class_default estimated)
  const soi97 = findRoad(roadsFC, 'way/151000020', 'สุขุมวิท 97');
  const kCoords = soi97.geometry.coordinates;
  // Use the straight interior leg from west toward east (coords[3] -> coords[2])
  const kA = toUtm(kCoords[Math.min(3, kCoords.length - 1)] as [number, number]);
  const kB = toUtm(kCoords[Math.max(0, Math.min(2, kCoords.length - 2))] as [number, number]);
  const [kUx, kUy] = unitVec(kA, kB);
  const kNx = -kUy;
  const kNy = kUx;
  const soiOffsetM = 4.5; // Half of 6m ROW (3m) + 1.5m reserve/verge
  const sOrigin: [number, number] = [
    kA[0] + kUx * 100 + kNx * soiOffsetM,
    kA[1] + kUy * 100 + kNy * soiOffsetM,
  ];
  const sPtsUtm: [number, number][] = [
    sOrigin,
    [sOrigin[0] + kUx * 40, sOrigin[1] + kUy * 40],
    [sOrigin[0] + kUx * 40 + kNx * 32, sOrigin[1] + kUy * 40 + kNy * 32],
    [sOrigin[0] + kNx * 32, sOrigin[1] + kNy * 32],
  ];
  const sRing = normalizePlotRingCcw(sPtsUtm.map(toLngLat));
  const sEdges = prefillEdgesFromOsm(sRing, roadsFC);

  // 3. Corner Plot flush to real intersection of Sukhumvit Rd (31m) & Soi Sukhumvit 85 (way/156501171, 6m BMA official)
  // Using actual lineIntersect point keeps both corner road edges aligned flush against their road reserves.
  const soi85 = findRoad(roadsFC, 'way/156501171', 'สุขุมวิท 85');
  const hits = turf.lineIntersect(sukh, soi85);
  const cornerUtm =
    hits.features.length > 0
      ? toUtm(hits.features[0].geometry.coordinates as [number, number])
      : toUtm(soi85.geometry.coordinates[0] as [number, number]);
  const jA = toUtm(soi85.geometry.coordinates[0] as [number, number]);
  const jB = toUtm(soi85.geometry.coordinates[1] as [number, number]);
  let [jUx, jUy] = unitVec(jA, jB);
  // Ensure jU points eastward away from Sukhumvit
  if (jUx * sNx + jUy * sNy < 0) {
    jUx = -jUx;
    jUy = -jUy;
  }
  // Point along Sukhumvit southward from corner, and eastward along Soi 85
  const cOrigin: [number, number] = [
    cornerUtm[0] + sNx * 9.0 + sUx * 6.5,
    cornerUtm[1] + sNy * 9.0 + sUy * 6.5,
  ];
  const frontSukhM = 46;
  const frontSoiM = 46;
  const pEastNorth: [number, number] = [
    cOrigin[0] + jUx * frontSoiM,
    cOrigin[1] + jUy * frontSoiM,
  ];
  const pSouthWest: [number, number] = [
    cOrigin[0] + sUx * frontSukhM,
    cOrigin[1] + sUy * frontSukhM,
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

export const PLOT_PRESETS: PlotPreset[] = presetsDataRaw as PlotPreset[];

export function resolvePreset(
  presetId: string,
  roadsFC?: FeatureCollection<LineString> | null
): PlotPreset | undefined {
  if (roadsFC && roadsFC.features.length > 0) {
    try {
      const built = buildPresetsFromRoads(roadsFC);
      const found = built.find((p) => p.id === presetId);
      if (found) return found;
    } catch {
      // Fall back to static generated bundle data
    }
  }
  return PLOT_PRESETS.find((p) => p.id === presetId);
}
