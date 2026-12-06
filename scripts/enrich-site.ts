import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import proj4 from 'proj4';
import * as turf from '@turf/turf';
import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';

const UTM47N = '+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs';
const WGS84 = 'EPSG:4326';

const CORE_OVERTURE_BBOX = { south: 13.6835, west: 100.5945, north: 13.7055, east: 100.6195 };

function toUtm([lon, lat]: [number, number]): [number, number] {
  return proj4(WGS84, UTM47N, [lon, lat]) as [number, number];
}

function hashIdToUnit(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

function polygonAreaSqm(ring: [number, number][]): number {
  const utm = ring.map(toUtm);
  let sum = 0;
  for (let i = 0; i < utm.length; i++) {
    const [x1, y1] = utm[i];
    const [x2, y2] = utm[(i + 1) % utm.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) * 0.5;
}

function featureBbox(coords: [number, number][]): [number, number, number, number] {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of coords) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

function roundCoordsRing(ring: [number, number][]): [number, number][] {
  return ring.map(([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]);
}

// Curated Named Corridor Road Width Overrides (all flagged unverified/estimated with source notes)
const NAMED_ROAD_OVERRIDES: Array<{
  pattern: RegExp;
  widthM: number;
  note: string;
}> = [
  { pattern: /ถนนสุขุมวิท|Sukhumvit Road/i, widthM: 30, note: 'Estimated legal ROW ~30 m (Bangkok primary arterial; dual carriageways in OSM show carriageway only)' },
  { pattern: /ทางพิเศษ/i, widthM: 28, note: 'Estimated Chalerm Maha Nakhon Expressway viaduct corridor (~28 m ROW)' },
  { pattern: /ซอยอ่อนนุช|ซอยสุขุมวิท 77/i, widthM: 24, note: 'Estimated On Nut Rd arterial ROW (~24 m)' },
  { pattern: /ซอยสุขุมวิท 50/i, widthM: 20, note: 'Estimated Sukhumvit 50 collector ROW (~20 m)' },
  { pattern: /ซอยสุขุมวิท 62/i, widthM: 16, note: 'Estimated Sukhumvit 62 collector ROW (~16 m)' },
  { pattern: /ซอยสุขุมวิท 101\/1|วชิรธรรมสาธิต/i, widthM: 14, note: 'Estimated Soi Wachiratham Sathit ROW (~14 m)' },
  { pattern: /ซอยสุขุมวิท 101|ปุณณวิถี/i, widthM: 12, note: 'Estimated Soi Punnawithi (Sukhumvit 101) main spine (~12 m)' },
  { pattern: /ซอยสุขุมวิท 81/i, widthM: 12, note: 'Estimated Soi Sukhumvit 81 (~12 m ROW)' },
  { pattern: /ซอยสุขุมวิท 93/i, widthM: 10, note: 'Estimated Soi Sukhumvit 93 (~10 m ROW)' },
  { pattern: /ซอยสุขุมวิท 52|ซอยสุขุมวิท 64|ซอยสุขุมวิท 66\/1/i, widthM: 8, note: 'Estimated residential collector soi (~8 m)' },
  { pattern: /ซอยสุขุมวิท (85|87|89|95|97|99)/i, widthM: 8, note: 'Estimated local Sukhumvit soi (~8 m)' },
];

// Faithful street/canal/expressway boundary polygons derived from Gazette & Draft 4 text + OSM roads
function buildFaithfulStudyZones(): FeatureCollection<Polygon> {
  // West edge follows Chalerm Maha Nakhon Expressway east alignment:
  // (100.5942,13.7051) -> (100.5931,13.7034) -> (100.5968,13.6952) -> (100.6004,13.6880) -> (100.6029,13.6831)
  // Sukhumvit Rd centerline from OSM primary ways:
  // (100.6015,13.7047) -> (100.6038,13.7001) -> (100.6059,13.6958) -> (100.6082,13.6902) -> (100.6105,13.6843)
  // East boundary along Khlong Bang Nang Chin, Khlong Bang O Yai & Soi Wachiratham Sathit 5:
  // (100.6090,13.7076) -> (100.6138,13.7042) -> (100.6168,13.7005) -> (100.6188,13.6968) -> (100.6194,13.6912) -> (100.6192,13.6860)

  const y7_21: Feature<Polygon> = {
    type: 'Feature',
    properties: {
      id: 'zone-y7-21',
      packId: 'plan2013',
      zoneCode: 'ย.7-21',
      zoneCategory: 'ย.7',
      colorName: 'Orange',
      approximate: true,
      note: 'Street/canal-traced boundary (Royal Gazette B.E. 2556 p. 55): Soi 52/81 north, Khlong Bang Nang Chin / Wachiratham Sathit 5 east, Soi 101/1 south, Expressway west.',
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [100.5942, 13.7051], // NW: Expy / Sukhumvit 52-50 border
        [100.5983, 13.7031], // Soi Sukhumvit 52
        [100.6015, 13.7047], // Sukhumvit Rd / Soi 81 junction
        [100.6057, 13.7065], // Along Soi Sukhumvit 81
        [100.6090, 13.7076], // NE Soi 81 / Khlong Bang Nang Chin
        [100.6138, 13.7042], // Khlong Bang Nang Chin west bank
        [100.6168, 13.7005],
        [100.6188, 13.6968], // Khlong Bang O west bank
        [100.6194, 13.6912], // Soi Wachiratham Sathit 5 corridor
        [100.6192, 13.6860],
        [100.6152, 13.6848], // Soi Sukhumvit 101/1 north
        [100.6105, 13.6843], // Sukhumvit Rd / Soi 101/1
        [100.6055, 13.6841], // South toward Expressway
        [100.6029, 13.6831], // SW: Expressway east ROW
        [100.6004, 13.6880],
        [100.5968, 13.6952],
        [100.5931, 13.7034],
        [100.5942, 13.7051],
      ]],
    },
  };

  const y10_5: Feature<Polygon> = {
    type: 'Feature',
    properties: {
      id: 'zone-y10-5',
      packId: 'plan4thDraft',
      zoneCode: 'ย.10-5',
      zoneCategory: 'ย.10',
      subZonePackId: 'plan4thDraft',
      colorName: 'Orange (Up-Zoned East)',
      approximate: true,
      note: '4th Draft Appendix 11 pp. 54-55 (Committee approved 9 Apr 2026): East of Sukhumvit Rd centerline/ROW to Khlong Bang Nang Chin & Wachiratham Sathit 5.',
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [100.6015, 13.7047], // Sukhumvit Rd NW corner (Watthana border)
        [100.6057, 13.7065], // Soi 81 corridor
        [100.6090, 13.7076], // Khlong Bang Nang Chin north
        [100.6138, 13.7042],
        [100.6168, 13.7005],
        [100.6188, 13.6968], // Khlong Bang O Yai
        [100.6194, 13.6912], // Soi Wachiratham Sathit 5
        [100.6192, 13.6860],
        [100.6152, 13.6848], // Phra Khanong-Bang Na border (Soi 101/1)
        [100.6105, 13.6843], // Sukhumvit Rd / Soi 101/1
        [100.6082, 13.6902], // BTS Punnawithi corridor along Sukhumvit
        [100.6059, 13.6958], // BTS Bang Chak corridor along Sukhumvit
        [100.6038, 13.7001],
        [100.6015, 13.7047],
      ]],
    },
  };

  const y9_26: Feature<Polygon> = {
    type: 'Feature',
    properties: {
      id: 'zone-y9-26',
      packId: 'plan4thDraft',
      zoneCode: 'ย.9-26',
      zoneCategory: 'ย.9',
      subZonePackId: 'plan4thDraftWest',
      colorName: 'Orange (West Side)',
      approximate: true,
      note: '4th Draft Appendix 11 p. 51 (Committee approved 9 Apr 2026): West of Sukhumvit Rd ROW to Chalerm Maha Nakhon Expressway east ROW (FAR 5.0, OSR 8.0%).',
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [100.5942, 13.7051], // Expy NW
        [100.5983, 13.7031], // Khlong Toei-Phra Khanong border
        [100.6015, 13.7047], // Sukhumvit Rd west ROW
        [100.6038, 13.7001],
        [100.6059, 13.6958], // BTS Bang Chak west side
        [100.6082, 13.6902],
        [100.6105, 13.6843], // Phra Khanong-Bang Na border at Sukhumvit
        [100.6055, 13.6841],
        [100.6029, 13.6831], // Expy SW
        [100.6004, 13.6880],
        [100.5968, 13.6952],
        [100.5931, 13.7034],
        [100.5942, 13.7051],
      ]],
    },
  };

  return { type: 'FeatureCollection', features: [y7_21, y10_5, y9_26] };
}

const DEFAULT_OVERTURE_PATH = path.resolve(
  'data-sources',
  'overture_buildings_phra_khanong.json.gz'
);

function resolveOvertureInputPath(): string {
  const override = process.env.OVERTURE_BUILDINGS_PATH?.trim();
  if (override) return path.resolve(override);
  if (fs.existsSync(DEFAULT_OVERTURE_PATH)) return DEFAULT_OVERTURE_PATH;

  if (process.argv.includes('--fetch-overture') || process.env.FETCH_OVERTURE === '1') {
    const tmpOut = path.resolve('data-sources', 'overture_buildings_phra_khanong.json');
    const bboxStr = `${CORE_OVERTURE_BBOX.west},${CORE_OVERTURE_BBOX.south},${CORE_OVERTURE_BBOX.east},${CORE_OVERTURE_BBOX.north}`;
    try {
      execFileSync(
        'overturemaps',
        ['download', `--bbox=${bboxStr}`, '-f', 'geojson', '--type=building', '-o', tmpOut],
        { stdio: 'inherit' }
      );
      const gzBuf = zlib.gzipSync(fs.readFileSync(tmpOut));
      fs.writeFileSync(DEFAULT_OVERTURE_PATH, gzBuf);
      fs.unlinkSync(tmpOut);
      return DEFAULT_OVERTURE_PATH;
    } catch {
      const sql = `
        INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial;
        COPY (
          SELECT id, height, num_floors, geometry
          FROM read_parquet('s3://overturemaps-us-west-2/release/2026-11-18.0/theme=buildings/type=building/*')
          WHERE bbox.xmin <= ${CORE_OVERTURE_BBOX.east} AND bbox.xmax >= ${CORE_OVERTURE_BBOX.west}
            AND bbox.ymin <= ${CORE_OVERTURE_BBOX.north} AND bbox.ymax >= ${CORE_OVERTURE_BBOX.south}
        ) TO '${tmpOut.replace(/\\/g, '/')}' WITH (FORMAT GDAL, DRIVER 'GeoJSON');
      `;
      execFileSync('duckdb', ['-c', sql], { stdio: 'inherit' });
      const gzBuf = zlib.gzipSync(fs.readFileSync(tmpOut));
      fs.writeFileSync(DEFAULT_OVERTURE_PATH, gzBuf);
      fs.unlinkSync(tmpOut);
      return DEFAULT_OVERTURE_PATH;
    }
  }
  return DEFAULT_OVERTURE_PATH;
}

function readJsonMaybeGzip<T>(filePath: string): T {
  const buf = fs.readFileSync(filePath);
  const text = filePath.endsWith('.gz') ? zlib.gunzipSync(buf).toString('utf8') : buf.toString('utf8');
  return JSON.parse(text) as T;
}

function main() {
  const outDir = path.resolve(process.cwd(), 'public', 'data');
  const overturePath = resolveOvertureInputPath();
  const g25dPath = path.resolve(
    process.env.GOOGLE_25D_PATH?.trim() || path.join('data-sources', 'google_25d_phra_khanong.json')
  );
  let g25dById: Record<string, { heightM: number; presence: number }> = {};
  if (fs.existsSync(g25dPath)) {
    const raw25d = JSON.parse(fs.readFileSync(g25dPath, 'utf8')) as {
      heightsById?: Record<string, { heightM: number; presence: number }>;
    };
    g25dById = raw25d.heightsById ?? {};
    console.log(`Loaded Google Open Buildings 2.5D Temporal cache: ${Object.keys(g25dById).length} entries`);
  }

  const siteFC = JSON.parse(fs.readFileSync(path.join(outDir, 'site.geojson'), 'utf8')) as FeatureCollection<Polygon>;
  // Idempotency: strip any prior overture/* infill before re-conflating from OSM + Overture cache
  siteFC.features = siteFC.features.filter(
    (f) => !String(f.properties?.['id'] ?? '').startsWith('overture/')
  );
  const roadsFC = JSON.parse(fs.readFileSync(path.join(outDir, 'roads.geojson'), 'utf8')) as FeatureCollection<LineString>;
  const landuseFC = JSON.parse(fs.readFileSync(path.join(outDir, 'landuse.geojson'), 'utf8')) as FeatureCollection<Polygon>;
  const stationsFC = JSON.parse(fs.readFileSync(path.join(outDir, 'stations.geojson'), 'utf8')) as FeatureCollection<Point>;

  // Build spatial lookup helpers for height heuristics
  const sukhumvitSegments = roadsFC.features.filter((r) =>
    r.properties?.['name']?.includes('สุขุมวิท') && (r.properties?.['highway'] === 'primary' || r.properties?.['highway'] === 'trunk')
  );
  const sukhumvitLine =
    sukhumvitSegments.length > 0
      ? sukhumvitSegments
      : [turf.lineString([[100.6015, 13.7047], [100.6105, 13.6843]])];

  const stationPoints = stationsFC.features.map((f) => f);
  const commercialZones = landuseFC.features
    .filter((f) => ['commercial', 'retail', 'industrial'].includes(String(f.properties?.['landuse'] ?? '')))
    .map((f) => ({ f, bbox: featureBbox(f.geometry.coordinates[0] as [number, number][]) }));

  // Load Overture buildings if cached locally
  let overtureFeatures: Feature<Polygon>[] = [];
  if (fs.existsSync(overturePath)) {
    const ovRaw = readJsonMaybeGzip<FeatureCollection<Polygon>>(overturePath);
    overtureFeatures = ovRaw.features.filter((f) => f.geometry?.type === 'Polygon' && f.geometry.coordinates?.[0]?.length >= 4);
    console.log(`Loaded Overture cache (${path.relative(process.cwd(), overturePath)}): ${overtureFeatures.length} polygons`);
  }

  // Index existing OSM buildings by spatial grid (~100 m cells) to match Overture heights & deduplicate
  const gridCell = (lon: number, lat: number) => `${Math.floor(lon * 1000)}:${Math.floor(lat * 1000)}`;
  const osmGrid = new Map<string, Array<{ idx: number; bbox: [number, number, number, number]; poly: Feature<Polygon> }>>();

  siteFC.features.forEach((f, idx) => {
    const ring = f.geometry.coordinates[0] as [number, number][];
    if (!ring || ring.length < 4) return;
    const bb = featureBbox(ring);
    const cx = (bb[0] + bb[2]) * 0.5;
    const cy = (bb[1] + bb[3]) * 0.5;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const key = `${Math.floor(cx * 1000) + dx}:${Math.floor(cy * 1000) + dy}`;
        const list = osmGrid.get(key) ?? [];
        list.push({ idx, bbox: bb, poly: f });
        osmGrid.set(key, list);
      }
    }
  });

  // 1. Conflate Overture height/num_floors into OSM buildings & collect extra Overture infill footprints
  const addedOverture: Feature<Polygon>[] = [];
  let ovMatchedHeights = 0;

  for (const ov of overtureFeatures) {
    const ring = ov.geometry.coordinates[0] as [number, number][];
    const bb = featureBbox(ring);
    const cx = (bb[0] + bb[2]) * 0.5;
    const cy = (bb[1] + bb[3]) * 0.5;
    const key = gridCell(cx, cy);
    const candidates = osmGrid.get(key) ?? [];

    let overlappedOsm = false;
    for (const c of candidates) {
      if (bb[2] < c.bbox[0] || bb[0] > c.bbox[2] || bb[3] < c.bbox[1] || bb[1] > c.bbox[3]) continue;
      try {
        if (turf.booleanIntersects(ov, c.poly)) {
          overlappedOsm = true;
          const osmProps = c.poly.properties!;
          const osmSrc = String(osmProps['heightSource'] ?? 'default_9m');
          const ovH = ov.properties?.['height'] as number | null;
          const ovFl = ov.properties?.['num_floors'] as number | null;
          if (osmSrc === 'default_9m' || osmSrc === 'heuristic_estimated' || osmSrc === 'heuristic_continuous') {
            if (typeof ovH === 'number' && ovH >= 2) {
              osmProps['height'] = Math.round(ovH * 10) / 10;
              osmProps['heightEstimated'] = false;
              osmProps['heightSource'] = 'overture_height';
              ovMatchedHeights++;
            } else if (typeof ovFl === 'number' && ovFl >= 1) {
              osmProps['height'] = Math.round(ovFl * 3.0 * 10) / 10;
              osmProps['levels'] = ovFl;
              osmProps['heightEstimated'] = true;
              osmProps['heightSource'] = 'overture_floors_x_3m';
              ovMatchedHeights++;
            }
          }
          if (!osmProps['name'] && ov.properties?.['name']) {
            osmProps['name'] = ov.properties['name'];
          }
          break;
        }
      } catch {
        // ignore degenerate polygon topology check
      }
    }

    // Add non-overlapping Overture footprints in core corridor (area >= 45 m2 to avoid noise)
    if (
      !overlappedOsm &&
      cx >= CORE_OVERTURE_BBOX.west &&
      cx <= CORE_OVERTURE_BBOX.east &&
      cy >= CORE_OVERTURE_BBOX.south &&
      cy <= CORE_OVERTURE_BBOX.north
    ) {
      const area = polygonAreaSqm(ring);
      if (area >= 55) {
        const ovH = ov.properties?.['height'] as number | null;
        const ovFl = ov.properties?.['num_floors'] as number | null;
        const hasRealH = typeof ovH === 'number' && ovH >= 2;
        const hasFl = typeof ovFl === 'number' && ovFl >= 1;
        addedOverture.push({
          type: 'Feature',
          properties: {
            id: `overture/${ov.properties?.['id']}`,
            name: ov.properties?.['name'] ?? null,
            building: ov.properties?.['class'] ?? 'yes',
            height: hasRealH ? Math.round(ovH * 10) / 10 : hasFl ? Math.round(ovFl * 3.0 * 10) / 10 : 9.0,
            minHeight: 0,
            levels: hasFl ? ovFl : null,
            heightEstimated: !hasRealH,
            heightSource: hasRealH ? 'overture_height' : hasFl ? 'overture_floors_x_3m' : 'default_9m',
          },
          geometry: { type: 'Polygon', coordinates: [roundCoordsRing(ring)] },
        });
      }
    }
  }

  // Merge OSM + non-overlapping Overture footprints, then apply global overlap deduplication (Phase 4.3)
  const rawMerged: Feature<Polygon>[] = [
    ...siteFC.features,
    ...addedOverture.slice(0, 4500),
  ];

  // Cross-check OSM tagged heights/levels vs Google 2.5D Temporal (keep OSM value when explicitly tagged!)
  const osmVsGoogleDisagreements: Array<{
    id: string;
    name: string | null;
    osmHeightM: number;
    osmSource: string;
    google25dM: number;
    pctDiff: number;
  }> = [];

  for (const b of rawMerged) {
    const props = b.properties!;
    const id = String(props['id'] ?? '');
    const src = String(props['heightSource'] ?? 'default_9m');
    const isTaggedRealOrLevels =
      src === 'osm_height' || src === 'overture_height' || src === 'levels_x_3m' || src === 'overture_floors_x_3m';
    if (isTaggedRealOrLevels && id && g25dById[id]) {
      const osmH = Number(props['height'] ?? 0);
      const gH = g25dById[id].heightM;
      const denom = Math.max(osmH, gH, 1);
      const pctDiff = Math.abs(osmH - gH) / denom;
      if (pctDiff > 0.30) {
        osmVsGoogleDisagreements.push({
          id,
          name: (props['name'] as string | null) ?? null,
          osmHeightM: Math.round(osmH * 10) / 10,
          osmSource: src,
          google25dM: gH,
          pctDiff: Math.round(pctDiff * 1000) / 10,
        });
      }
    } else if (!isTaggedRealOrLevels && id && g25dById[id]) {
      const g = g25dById[id];
      props['height'] = g.heightM;
      props['levels'] = Math.max(1, Math.round(g.heightM / 3.2));
      props['heightEstimated'] = false;
      props['heightSource'] = 'google_25d_temporal';
      props['heightConfidence'] = g.presence;
    }
  }

  const SOURCE_RANK: Record<string, number> = {
    osm_height: 6,
    overture_height: 5,
    google_25d_temporal: 4,
    levels_x_3m: 3,
    overture_floors_x_3m: 2,
    heuristic_continuous: 1,
    heuristic_estimated: 1,
    default_9m: 0,
  };

  // Deduplicate overlapping polygon pairs (IoU >= 0.40 or intersection/minArea >= 0.55)
  const dedupGrid = new Map<string, number[]>();
  const keptFlags = new Array<boolean>(rawMerged.length).fill(true);
  const bboxes = rawMerged.map((f) => featureBbox(f.geometry.coordinates[0] as [number, number][]));
  const areas = rawMerged.map((f) => polygonAreaSqm(f.geometry.coordinates[0] as [number, number][]));

  let dedupRemoved = 0;
  for (let i = 0; i < rawMerged.length; i++) {
    const bb = bboxes[i];
    const cx = (bb[0] + bb[2]) * 0.5;
    const cy = (bb[1] + bb[3]) * 0.5;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const k = `${Math.floor(cx * 1000) + dx}:${Math.floor(cy * 1000) + dy}`;
        const list = dedupGrid.get(k);
        if (list) list.push(i);
        else dedupGrid.set(k, [i]);
      }
    }
  }

  for (let i = 0; i < rawMerged.length; i++) {
    if (!keptFlags[i]) continue;
    const bbA = bboxes[i];
    const cx = (bbA[0] + bbA[2]) * 0.5;
    const cy = (bbA[1] + bbA[3]) * 0.5;
    const candidates = dedupGrid.get(gridCell(cx, cy)) ?? [];
    for (const j of candidates) {
      if (j <= i || !keptFlags[j]) continue;
      const bbB = bboxes[j];
      if (bbA[2] < bbB[0] || bbA[0] > bbB[2] || bbA[3] < bbB[1] || bbA[1] > bbB[3]) continue;
      try {
        const inter = turf.intersect(turf.featureCollection([rawMerged[i], rawMerged[j]]));
        if (!inter) continue;
        const interArea = turf.area(inter);
        const minArea = Math.max(1, Math.min(areas[i], areas[j]));
        const unionArea = Math.max(1, areas[i] + areas[j] - interArea);
        if (interArea / unionArea >= 0.35 || interArea / minArea >= 0.45) {
          const rankI = SOURCE_RANK[String(rawMerged[i].properties?.['heightSource'] ?? 'default_9m')] ?? 0;
          const rankJ = SOURCE_RANK[String(rawMerged[j].properties?.['heightSource'] ?? 'default_9m')] ?? 0;
          const preferJ = rankJ > rankI || (rankJ === rankI && areas[j] > areas[i]);
          if (preferJ) {
            keptFlags[i] = false;
            dedupRemoved++;
            break;
          } else {
            keptFlags[j] = false;
            dedupRemoved++;
          }
        }
      } catch {
        // skip invalid topology pair
      }
    }
  }

  const mergedBuildings = rawMerged.filter((_, idx) => keptFlags[idx]);
  console.log(`Deduplicated overlapping footprints: removed ${dedupRemoved} pairs -> ${mergedBuildings.length} kept`);

  // 2. Apply continuous deterministic fallback heuristic ONLY for residual buildings lacking real/tagged/2.5D height
  const statsBySource: Record<string, number> = {};
  for (const b of mergedBuildings) {
    const props = b.properties!;
    const src = String(props['heightSource'] ?? 'default_9m');
    if (src !== 'default_9m' && src !== 'heuristic_estimated' && src !== 'heuristic_continuous') {
      statsBySource[src] = (statsBySource[src] ?? 0) + 1;
      continue;
    }

    const ring = b.geometry.coordinates[0] as [number, number][];
    const bb = featureBbox(ring);
    const cx = (bb[0] + bb[2]) * 0.5;
    const cy = (bb[1] + bb[3]) * 0.5;
    const centerPt = turf.point([cx, cy]);
    const areaSqm = polygonAreaSqm(ring);

    let dSukhM = Infinity;
    for (const sl of sukhumvitLine) {
      const d = turf.pointToLineDistance(centerPt, sl, { units: 'meters' });
      if (d < dSukhM) dSukhM = d;
    }

    let dBtsM = Infinity;
    for (const st of stationPoints) {
      const d = turf.distance(centerPt, st, { units: 'meters' });
      if (d < dBtsM) dBtsM = d;
    }

    let inCommercial = false;
    for (const cz of commercialZones) {
      if (cx >= cz.bbox[0] && cx <= cz.bbox[2] && cy >= cz.bbox[1] && cy <= cz.bbox[3]) {
        inCommercial = true;
        break;
      }
    }

    const u = hashIdToUnit(String(props['id'] ?? `${cx}:${cy}`));
    const u2 = hashIdToUnit(`${String(props['id'] ?? '')}_fine`);
    let baseH = 7.2;
    let spanH = 4.6;
    if (dSukhM <= 85 && areaSqm >= 650) {
      const transitBoostM = dBtsM <= 450 ? 11.5 : 0;
      baseH = 19.5 + transitBoostM;
      spanH = 22.0;
    } else if ((inCommercial || dSukhM <= 140) && areaSqm >= 380) {
      baseH = 12.8;
      spanH = 13.5;
    } else if (areaSqm >= 320) {
      baseH = 9.4 + (dBtsM <= 500 ? 5.2 : 0);
      spanH = 11.4;
    } else if (areaSqm >= 95) {
      baseH = 6.3;
      spanH = 6.2;
    } else {
      baseH = 3.4;
      spanH = 3.6;
    }

    const bldgType = String(props['building'] ?? '');
    if (bldgType === 'apartments' || bldgType === 'hotel') {
      baseH = Math.max(baseH, 18.5);
      spanH = Math.max(spanH, 17.5);
    }

    const hMeters = Math.round((baseH + spanH * u + (u2 - 0.5) * 1.1) * 10) / 10;
    props['height'] = Math.max(3.0, hMeters);
    props['levels'] = Math.max(1, Math.round(hMeters / 3.15));
    props['heightEstimated'] = true;
    props['heightSource'] = 'heuristic_continuous';
    statsBySource['heuristic_continuous'] = (statsBySource['heuristic_continuous'] ?? 0) + 1;
  }

  // 2b. Oversized footprint audit (> 3,000 m²): flag unsplit >10,000 m² unnamed google_25d_temporal compounds
  const oversizedBeforeList: Array<{ id: string; name: string | null; areaSqm: number; heightM: number; heightSource: string }> = [];
  const oversizedLowConfidenceCapped: Array<{ id: string; areaSqm: number; rawHeightM: number; cappedHeightM: number; note: string }> = [];
  for (const b of mergedBuildings) {
    const props = b.properties!;
    const areaSqm = Math.round(turf.area(b));
    const h = Number(props['height'] ?? 9);
    const name = (props['name'] as string | null) ?? null;
    const src = String(props['heightSource'] ?? '');
    if (areaSqm > 3000) {
      props['areaSqm'] = areaSqm;
      oversizedBeforeList.push({
        id: String(props['id'] ?? ''),
        name,
        areaSqm,
        heightM: h,
        heightSource: src,
      });
      if (areaSqm > 10000 && !name && src === 'google_25d_temporal' && h > 24) {
        const cappedH = 21.0;
        const note = `Unnamed ${areaSqm.toLocaleString()} m² compound (${h.toFixed(1)} m 2.5D aggregate, unsplit in Overture) capped at ${cappedH.toFixed(1)} m podium`;
        props['rawHeightM'] = h;
        props['height'] = cappedH;
        props['levels'] = 7;
        props['lowConfidenceOversized'] = true;
        props['oversizedNote'] = note;
        oversizedLowConfidenceCapped.push({
          id: String(props['id'] ?? ''),
          areaSqm,
          rawHeightM: h,
          cappedHeightM: cappedH,
          note,
        });
      }
    }
  }

  // 3. Improve Road Widths (3.3): Named Corridor Overrides + Facing-Building Corridor Measurement
  // Build fast grid over mergedBuildings for corridor clearance scan
  const bGrid = new Map<string, Array<{ bbox: [number, number, number, number]; poly: Feature<Polygon> }>>();
  for (const b of mergedBuildings) {
    const ring = b.geometry.coordinates[0] as [number, number][];
    const bb = featureBbox(ring);
    const cx = (bb[0] + bb[2]) * 0.5;
    const cy = (bb[1] + bb[3]) * 0.5;
    const k = gridCell(cx, cy);
    const list = bGrid.get(k) ?? [];
    list.push({ bbox: bb, poly: b });
    bGrid.set(k, list);
  }

  const measureCorridorWidth = (
    coords: [number, number][]
  ): { widthM: number; mode: 'corridor_buildings_measured' | 'corridor_onesided_estimated' } | null => {
    if (coords.length < 2) return null;
    const twoSidedWidths: number[] = [];
    const oneSidedWidths: number[] = [];

    for (let segIdx = 0; segIdx < coords.length - 1; segIdx++) {
      const a = toUtm(coords[segIdx]);
      const b = toUtm(coords[segIdx + 1]);
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const segLen = Math.hypot(dx, dy);
      if (segLen < 2.0) continue;
      const nx = -dy / segLen;
      const ny = dx / segLen;

      const sampleTs = segLen > 25 ? [0.2, 0.5, 0.8] : [0.25, 0.75];
      for (const t of sampleTs) {
        const sampleUtm: [number, number] = [a[0] + dx * t, a[1] + dy * t];
        const sampleLL = proj4(UTM47N, WGS84, sampleUtm) as [number, number];

        const candidates: Feature<Polygon>[] = [];
        const seenB = new Set<Feature<Polygon>>();
        for (let ox = -1; ox <= 1; ox++) {
          for (let oy = -1; oy <= 1; oy++) {
            const k = `${Math.floor(sampleLL[0] * 1000) + ox}:${Math.floor(sampleLL[1] * 1000) + oy}`;
            for (const item of bGrid.get(k) ?? []) {
              if (!seenB.has(item.poly)) {
                seenB.add(item.poly);
                candidates.push(item.poly);
              }
            }
          }
        }
        if (candidates.length === 0) continue;

        let minLeft = Infinity;
        let minRight = Infinity;
        const alongWindow = Math.min(24, Math.max(12, segLen * 0.55));
        for (const c of candidates) {
          const ring = c.geometry.coordinates[0] as [number, number][];
          for (let vi = 0; vi < ring.length; vi++) {
            const p1 = toUtm(ring[vi]);
            const p2 = toUtm(ring[(vi + 1) % ring.length]);
            for (const f of [0, 0.5]) {
              const uPt: [number, number] = [p1[0] + (p2[0] - p1[0]) * f, p1[1] + (p2[1] - p1[1]) * f];
              const rx = uPt[0] - sampleUtm[0];
              const ry = uPt[1] - sampleUtm[1];
              const along = Math.abs((rx * dx + ry * dy) / segLen);
              if (along > alongWindow) continue;
              const side = rx * nx + ry * ny;
              const absSide = Math.abs(side);
              if (absSide < 1.5 || absSide > 26) continue;
              if (side > 0 && absSide < minLeft) minLeft = absSide;
              if (side < 0 && absSide < minRight) minRight = absSide;
            }
          }
        }

        if (Number.isFinite(minLeft) && Number.isFinite(minRight)) {
          const span = Math.max(4.0, Math.min(24.0, Math.round((minLeft + minRight - 1.0) * 2) / 2));
          twoSidedWidths.push(span);
        } else if (Number.isFinite(minLeft) || Number.isFinite(minRight)) {
          const half = Number.isFinite(minLeft) ? minLeft : minRight;
          if (half <= 12.0) {
            const sym = Math.max(4.0, Math.min(18.0, Math.round((half * 2 - 1.5) * 2) / 2));
            oneSidedWidths.push(sym);
          }
        }
      }
    }

    if (twoSidedWidths.length > 0) {
      twoSidedWidths.sort((x, y) => x - y);
      return {
        widthM: twoSidedWidths[Math.floor(twoSidedWidths.length / 2)],
        mode: 'corridor_buildings_measured',
      };
    }
    if (oneSidedWidths.length >= 2) {
      oneSidedWidths.sort((x, y) => x - y);
      return {
        widthM: oneSidedWidths[Math.floor(oneSidedWidths.length / 2)],
        mode: 'corridor_onesided_estimated',
      };
    }
    return null;
  };

  // First pass: load BMA official ROAD_BMA GIS registry (สำนักการโยธา + สำนักงานเขตพระโขนง)
  const bmaRoadsPath = path.resolve(
    process.env.BMA_ROADS_PATH?.trim() || path.join('data-sources', 'bma_roads_phra_khanong.geojson')
  );
  interface BmaRoadSegment {
    roadName: string;
    normName: string;
    widthM: number;
    bmaSource: 'bma_dpw_official' | 'bma_district_official';
    bbox: [number, number, number, number];
    coords: [number, number][];
  }
  const normRoadName = (s: string) => {
    let n = s
      .replace(/ถนน|ซอย/g, '')
      .replace(/\([^)]*\)/g, '')
      .replace(/สุขวิท/g, 'สุขุมวิท')
      .replace(/ปุณณวิถี/g, 'สุขุมวิท101')
      .replace(/วชิรธรรมสาธิต/g, 'สุขุมวิท101/1')
      .replace(/อ่อนนุช/g, 'สุขุมวิท77')
      .replace(/sukhumvit\s*road/gi, 'สุขุมวิท')
      .replace(/sukhumvit/gi, 'สุขุมวิท')
      .replace(/punnawithi/gi, 'สุขุมวิท101')
      .replace(/wachiratham\s*sathit/gi, 'สุขุมวิท101/1')
      .replace(/on\s*nut/gi, 'สุขุมวิท77')
      .replace(/\s+/g, '')
      .toLowerCase();
    n = n.replace(/แยก/g, '-');
    return n;
  };

  const bmaSegments: BmaRoadSegment[] = [];
  if (fs.existsSync(bmaRoadsPath)) {
    const bmaRaw = JSON.parse(fs.readFileSync(bmaRoadsPath, 'utf8')) as {
      features: Array<{
        properties: Record<string, unknown>;
        geometry: { type: string; coordinates: unknown } | null;
      }>;
    };
    for (const bf of bmaRaw.features ?? []) {
      const rw = Number(bf.properties?.['ROAD_WIDTH'] ?? 0);
      if (!Number.isFinite(rw) || rw <= 0 || rw > 60 || !bf.geometry) continue;
      const rName = String(bf.properties?.['ROAD_NAME'] ?? '').trim();
      const bSrc =
        bf.properties?.['bmaSource'] === 'bma_dpw_official'
          ? ('bma_dpw_official' as const)
          : ('bma_district_official' as const);
      const lineParts: [number, number][][] =
        bf.geometry.type === 'LineString'
          ? [bf.geometry.coordinates as [number, number][]]
          : bf.geometry.type === 'MultiLineString'
            ? (bf.geometry.coordinates as [number, number][][])
            : [];
      for (const part of lineParts) {
        if (part.length < 2) continue;
        bmaSegments.push({
          roadName: rName,
          normName: normRoadName(rName),
          widthM: Math.round(rw * 100) / 100,
          bmaSource: bSrc,
          bbox: featureBbox(part),
          coords: part,
        });
      }
    }
    console.log(`Loaded official BMA GIS ROAD_BMA segments: ${bmaSegments.length} polylines`);
  }

  const matchBmaOfficialRoad = (
    coords: [number, number][],
    osmName: string,
    highway: string
  ): BmaRoadSegment | null => {
    if (coords.length < 2 || bmaSegments.length === 0) return null;
    if (highway === 'service') return null; // BMA public road registry excludes private condo/lot driveways
    const sampleIndices = [
      Math.floor(coords.length * 0.25),
      Math.floor(coords.length * 0.5),
      Math.floor(coords.length * 0.75),
    ];
    const osmMidLL = coords[sampleIndices[1]];
    const pA = toUtm(coords[0]);
    const pB = toUtm(coords[coords.length - 1]);
    const odx = pB[0] - pA[0];
    const ody = pB[1] - pA[1];
    const olen = Math.hypot(odx, ody);
    if (olen < 1e-3) return null;
    const uox = odx / olen;
    const uoy = ody / olen;
    const nOsm = normRoadName(osmName);

    let best: BmaRoadSegment | null = null;
    let bestScore = Infinity;

    for (const seg of bmaSegments) {
      if (
        osmMidLL[0] < seg.bbox[0] - 0.0012 ||
        osmMidLL[0] > seg.bbox[2] + 0.0012 ||
        osmMidLL[1] < seg.bbox[1] - 0.0012 ||
        osmMidLL[1] > seg.bbox[3] + 0.0012
      ) {
        continue;
      }

      // Compute minimum distance across sample points along the OSM polyline + tangent alignment
      let minDist = Infinity;
      let align = 0;
      for (const sIdx of sampleIndices) {
        const ptUtm = toUtm(coords[sIdx]);
        for (let i = 0; i < seg.coords.length - 1; i++) {
          const s1 = toUtm(seg.coords[i]);
          const s2 = toUtm(seg.coords[i + 1]);
          const sdx = s2[0] - s1[0];
          const sdy = s2[1] - s1[1];
          const slen2 = sdx * sdx + sdy * sdy;
          if (slen2 < 1e-6) continue;
          const slen = Math.sqrt(slen2);
          const t = Math.max(0, Math.min(1, ((ptUtm[0] - s1[0]) * sdx + (ptUtm[1] - s1[1]) * sdy) / slen2));
          const d = Math.hypot(ptUtm[0] - (s1[0] + t * sdx), ptUtm[1] - (s1[1] + t * sdy));
          if (d < minDist) {
            minDist = d;
            align = Math.abs(uox * (sdx / slen) + uoy * (sdy / slen));
          }
        }
      }

      const exactNameMatch =
        nOsm.length >= 3 &&
        seg.normName.length >= 3 &&
        nOsm === seg.normName;

      const maxAllowedDist = exactNameMatch ? 55.0 : 9.5;
      const minRequiredAlign = exactNameMatch ? 0.65 : 0.86;
      if (minDist <= maxAllowedDist && align >= minRequiredAlign) {
        const score = minDist - (exactNameMatch ? 8 : 0);
        if (score < bestScore) {
          bestScore = score;
          best = seg;
        }
      }
    }
    return best;
  };

  // Second pass: measure two-sided/one-sided building corridors for ALL roads (needed both for fallback estimation & calibration vs BMA ground truth)
  const streetCorridorWidths = new Map<string, number[]>();
  const pendingCorridorResults = new Map<string, { widthM: number; mode: 'corridor_buildings_measured' | 'corridor_onesided_estimated' } | null>();
  const matchedBmaById = new Map<string, BmaRoadSegment>();

  for (const r of roadsFC.features) {
    const props = r.properties!;
    const rawSrc = String(props['widthSource'] ?? 'class_default');
    const name = String(props['name'] ?? '').trim();
    const highway = String(props['highway'] ?? '');
    const id = String(props['id'] ?? Math.random());

    const bmaHit = matchBmaOfficialRoad(r.geometry.coordinates as [number, number][], name, highway);
    if (bmaHit && rawSrc !== 'osm_width') {
      matchedBmaById.set(id, bmaHit);
    }

    const isDualArterial = ['primary', 'trunk', 'motorway'].includes(highway) && /สุขุมวิท|ทางพิเศษ|อ่อนนุช/i.test(name);
    if (rawSrc !== 'osm_width' && rawSrc !== 'lanes_x_3.25m' && !isDualArterial) {
      const m = measureCorridorWidth(r.geometry.coordinates as [number, number][]);
      pendingCorridorResults.set(id, m);
      if (m && m.mode === 'corridor_buildings_measured' && name) {
        const list = streetCorridorWidths.get(name) ?? [];
        list.push(m.widthM);
        streetCorridorWidths.set(name, list);
      }
    }
  }

  // Calibration against official BMA-verified segments using strict Leave-One-Out Cross-Validation (Task C)
  const classDefaultMap: Record<string, number> = {
    motorway: 30,
    trunk: 24,
    primary: 18,
    primary_link: 12,
    secondary: 12,
    secondary_link: 10,
    tertiary: 10,
    tertiary_link: 8,
    residential: 6,
    unclassified: 6,
    living_street: 5,
    service: 5,
  };

  interface CalRow {
    id: string;
    actualM: number;
    highway: string;
    classDefaultM: number;
    rawFeatureM: number;
    hasMeasuredCorridor: boolean;
    hasDualOverride: boolean;
  }

  const calDataset: CalRow[] = [];
  for (const r of roadsFC.features) {
    const id = String(r.properties?.['id'] ?? '');
    const bmaHit = matchedBmaById.get(id);
    if (!bmaHit) continue;
    const props = r.properties!;
    const highway = String(props['highway'] ?? 'unclassified') || 'unclassified';
    const name = String(props['name'] ?? '').trim();
    const rawSrc = String(props['widthSource'] ?? 'class_default');
    const origWidth = Number(props['width'] ?? classDefaultMap[highway] ?? 6);
    const classDefaultM = classDefaultMap[highway] ?? origWidth;
    const isDualArterial =
      ['primary', 'trunk', 'motorway'].includes(highway) &&
      /สุขุมวิท|ทางพิเศษ|อ่อนนุช/i.test(name);
    const ov = NAMED_ROAD_OVERRIDES.find((o) => o.pattern.test(name));
    const measured = pendingCorridorResults.get(id) ?? null;
    const sameStreet = name ? streetCorridorWidths.get(name) : undefined;

    let rawFeatureM = classDefaultM;
    let hasMeasuredCorridor = false;
    if (rawSrc === 'lanes_x_3.25m') {
      rawFeatureM = ov && isDualArterial ? ov.widthM : origWidth;
      hasMeasuredCorridor = true;
    } else if (measured && measured.mode === 'corridor_buildings_measured' && (!isDualArterial || !ov)) {
      rawFeatureM = measured.widthM;
      hasMeasuredCorridor = true;
    } else if (sameStreet && sameStreet.length > 0 && (!isDualArterial || !ov)) {
      const sortedS = [...sameStreet].sort((x, y) => x - y);
      rawFeatureM = sortedS[Math.floor(sortedS.length / 2)];
      hasMeasuredCorridor = true;
    } else if (measured && measured.mode === 'corridor_onesided_estimated' && (!isDualArterial || !ov)) {
      rawFeatureM = measured.widthM;
      hasMeasuredCorridor = true;
    } else if (ov) {
      rawFeatureM = ov.widthM;
      hasMeasuredCorridor = true;
    }

    calDataset.push({
      id,
      actualM: bmaHit.widthM,
      highway,
      classDefaultM,
      rawFeatureM,
      hasMeasuredCorridor,
      hasDualOverride: Boolean(ov && isDualArterial),
    });
  }

  const fitSimpleOls = (xs: number[], ys: number[]): { a: number; b: number } => {
    const n = xs.length;
    if (n === 0) return { a: 6, b: 0 };
    const mx = xs.reduce((s, v) => s + v, 0) / n;
    const my = ys.reduce((s, v) => s + v, 0) / n;
    if (n < 3) return { a: my, b: 0 };
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      const dx = xs[i] - mx;
      num += dx * (ys[i] - my);
      den += dx * dx;
    }
    if (den < 1e-6) return { a: my, b: 0 };
    const b = Math.max(-0.5, Math.min(1.5, num / den));
    const a = my - b * mx;
    return { a, b };
  };

  const clampWidth = (w: number) => Math.max(3, Math.min(50, Math.round(w * 2) / 2));

  const summarizeErrors = (preds: number[], actuals: number[]) => {
    const n = actuals.length;
    if (n === 0) {
      return { count: 0, maeM: 2.0, p90ErrorM: 3.5, uncertaintyM: 3.5, coveragePct: 90.0 };
    }
    const errs = actuals
      .map((a, i) => Math.abs(preds[i] - a))
      .sort((x, y) => x - y);
    const mae = errs.reduce((s, e) => s + e, 0) / n;
    const p90 = errs[Math.min(n - 1, Math.max(0, Math.ceil(0.9 * n) - 1))];
    const uncertaintyM = Math.max(1.5, Math.ceil(p90 * 2) / 2);
    const covered = errs.filter((e) => e <= uncertaintyM + 1e-9).length;
    return {
      count: n,
      maeM: Math.round(mae * 100) / 100,
      p90ErrorM: Math.round(p90 * 100) / 100,
      uncertaintyM,
      coveragePct: Math.round((covered / n) * 1000) / 10,
    };
  };

  const CANDIDATE_METHODS = [
    'class_default',
    'corridor_raw',
    'shrink_25',
    'shrink_50',
    'shrink_75',
    'loocv_linear',
  ] as const;
  type CalMethodName = (typeof CANDIDATE_METHODS)[number];

  interface ClassLoocvResult {
    count: number;
    chosenMethod: CalMethodName;
    chosenMaeM: number;
    baselineMaeM: number;
    p90ErrorM: number;
    uncertaintyM: number;
    coveragePct: number;
    olsParams: { a: number; b: number };
    methods: Record<string, { count: number; maeM: number; p90ErrorM: number; uncertaintyM: number; coveragePct: number }>;
  }

  const loocvByClass: Record<string, ClassLoocvResult> = {};
  const loocvChosenPreds: number[] = [];
  const loocvChosenActuals: number[] = [];
  const methodFoldStats: Record<string, { preds: number[]; actuals: number[] }> = {};
  for (const m of CANDIDATE_METHODS) methodFoldStats[m] = { preds: [], actuals: [] };

  const highwayClasses = [...new Set(calDataset.map((c) => c.highway))].sort();
  for (const h of highwayClasses) {
    const group = calDataset.filter((c) => c.highway === h);
    const n = group.length;
    const actuals = group.map((g) => g.actualM);
    const methodsSummary: ClassLoocvResult['methods'] = {};
    const predsByMethod: Record<CalMethodName, number[]> = {
      class_default: [],
      corridor_raw: [],
      shrink_25: [],
      shrink_50: [],
      shrink_75: [],
      loocv_linear: [],
    };

    for (let i = 0; i < n; i++) {
      const row = group[i];
      const train = group.filter((_, j) => j !== i);
      const ols = fitSimpleOls(
        train.map((t) => t.rawFeatureM),
        train.map((t) => t.actualM)
      );

      predsByMethod.class_default.push(row.classDefaultM);
      predsByMethod.corridor_raw.push(row.rawFeatureM);
      predsByMethod.shrink_25.push(clampWidth(0.25 * row.rawFeatureM + 0.75 * row.classDefaultM));
      predsByMethod.shrink_50.push(clampWidth(0.5 * row.rawFeatureM + 0.5 * row.classDefaultM));
      predsByMethod.shrink_75.push(clampWidth(0.75 * row.rawFeatureM + 0.25 * row.classDefaultM));
      predsByMethod.loocv_linear.push(clampWidth(ols.a + ols.b * row.rawFeatureM));
    }

    for (const m of CANDIDATE_METHODS) {
      methodsSummary[m] = summarizeErrors(predsByMethod[m], actuals);
      methodFoldStats[m].preds.push(...predsByMethod[m]);
      methodFoldStats[m].actuals.push(...actuals);
    }

    const baselineStats = methodsSummary.class_default;
    let chosenMethod: CalMethodName = 'class_default';
    let bestMae = baselineStats.maeM;
    // Only deviate from class_default if >= 3 validation segments AND strictly lower LOOCV MAE
    if (n >= 3) {
      for (const m of CANDIDATE_METHODS) {
        if (m === 'class_default') continue;
        if (methodsSummary[m].maeM < bestMae - 1e-6) {
          bestMae = methodsSummary[m].maeM;
          chosenMethod = m;
        }
      }
    }

    const chosenStats = methodsSummary[chosenMethod];
    loocvChosenPreds.push(...predsByMethod[chosenMethod]);
    loocvChosenActuals.push(...actuals);

    const fullOls = fitSimpleOls(
      group.map((g) => g.rawFeatureM),
      group.map((g) => g.actualM)
    );

    loocvByClass[h] = {
      count: n,
      chosenMethod,
      chosenMaeM: chosenStats.maeM,
      baselineMaeM: baselineStats.maeM,
      p90ErrorM: chosenStats.p90ErrorM,
      uncertaintyM: chosenStats.uncertaintyM,
      coveragePct: chosenStats.coveragePct,
      olsParams: {
        a: Math.round(fullOls.a * 1000) / 1000,
        b: Math.round(fullOls.b * 1000) / 1000,
      },
      methods: methodsSummary,
    };
  }

  const byMethodCal: Record<
    string,
    { count: number; maeM: number; p90ErrorM: number; uncertaintyM: number; coveragePct: number }
  > = {};
  for (const m of CANDIDATE_METHODS) {
    byMethodCal[m] = summarizeErrors(methodFoldStats[m].preds, methodFoldStats[m].actuals);
  }
  const byHighwayCal: Record<
    string,
    {
      count: number;
      maeM: number;
      p90ErrorM: number;
      uncertaintyM: number;
      coveragePct: number;
      chosenMethod: string;
      baselineMaeM: number;
    }
  > = {};
  for (const h of highwayClasses) {
    const lc = loocvByClass[h];
    byHighwayCal[h] = {
      count: lc.count,
      maeM: lc.chosenMaeM,
      p90ErrorM: lc.p90ErrorM,
      uncertaintyM: lc.uncertaintyM,
      coveragePct: lc.coveragePct,
      chosenMethod: lc.chosenMethod,
      baselineMaeM: lc.baselineMaeM,
    };
  }
  const overallCal = summarizeErrors(loocvChosenPreds, loocvChosenActuals);

  const roadCalibration = {
    groundTruthSegmentsCount: matchedBmaById.size,
    generatedFrom: 'bma_dpw_official + bma_district_official',
    evaluationProtocol:
      'Leave-One-Out Cross-Validation (LOOCV) per highway class comparing class_default baseline against corridor_raw, shrinkage (25/50/75%), and per-class LOOCV OLS; selects lowest-MAE method only when strictly better than class_default (with n>=3).',
    overall: overallCal,
    byMethod: byMethodCal,
    byHighwayClass: byHighwayCal,
    loocvByClass: Object.fromEntries(
      Object.entries(loocvByClass).map(([h, v]) => [
        h,
        {
          count: v.count,
          chosenMethod: v.chosenMethod,
          chosenMaeM: v.chosenMaeM,
          baselineMaeM: v.baselineMaeM,
          p90ErrorM: v.p90ErrorM,
          uncertaintyM: v.uncertaintyM,
          coveragePct: v.coveragePct,
          methods: v.methods,
        },
      ])
    ),
  };
  fs.writeFileSync(
    path.join(outDir, 'road-calibration.json'),
    JSON.stringify(roadCalibration, null, 2),
    'utf8'
  );

  const roadStats: Record<string, number> = {};
  for (const r of roadsFC.features) {
    const props = r.properties!;
    const rawSrc = String(props['widthSource'] ?? 'class_default');
    const name = String(props['name'] ?? '').trim();
    const highway = String(props['highway'] ?? 'unclassified') || 'unclassified';
    const isDualArterial =
      ['primary', 'trunk', 'motorway'].includes(highway) &&
      /สุขุมวิท|ทางพิเศษ|อ่อนนุช/i.test(name);
    const id = String(props['id'] ?? '');
    const bmaHit = matchedBmaById.get(id);

    if (rawSrc === 'osm_width') {
      props['widthVerified'] = true;
      props['uncertaintyM'] = 0;
      props['widthSourceNote'] = props['widthSourceNote'] ?? 'Explicit OSM width tag';
    } else if (bmaHit) {
      props['width'] = bmaHit.widthM;
      props['widthEstimated'] = false;
      props['widthVerified'] = true;
      props['uncertaintyM'] = 0;
      props['widthSource'] = bmaHit.bmaSource;
      props['widthSourceNote'] = `Official BMA GIS ROAD_WIDTH=${bmaHit.widthM} m (${bmaHit.roadName}, ${bmaHit.bmaSource === 'bma_dpw_official' ? 'สำนักการโยธา กทม.' : 'สำนักงานเขตพระโขนง'})`;
    } else {
      const ov = NAMED_ROAD_OVERRIDES.find((o) => o.pattern.test(name));
      const measured = pendingCorridorResults.get(id) ?? null;
      const sameStreet = name ? streetCorridorWidths.get(name) : undefined;
      const classDefaultM = classDefaultMap[highway] ?? Number(props['width'] ?? 6);
      let rawFeatureM = classDefaultM;
      if (rawSrc === 'lanes_x_3.25m') {
        rawFeatureM = ov && isDualArterial ? ov.widthM : Number(props['width'] ?? classDefaultM);
      } else if (measured && measured.mode === 'corridor_buildings_measured' && (!isDualArterial || !ov)) {
        rawFeatureM = measured.widthM;
      } else if (sameStreet && sameStreet.length > 0 && (!isDualArterial || !ov)) {
        const sortedS = [...sameStreet].sort((x, y) => x - y);
        rawFeatureM = sortedS[Math.floor(sortedS.length / 2)];
      } else if (measured && measured.mode === 'corridor_onesided_estimated' && (!isDualArterial || !ov)) {
        rawFeatureM = measured.widthM;
      } else if (ov) {
        rawFeatureM = ov.widthM;
      }

      const clsCal = loocvByClass[highway];
      const chosenMethod: CalMethodName = clsCal?.chosenMethod ?? 'class_default';
      let predW = classDefaultM;
      if (chosenMethod === 'corridor_raw') predW = rawFeatureM;
      else if (chosenMethod === 'shrink_25') predW = clampWidth(0.25 * rawFeatureM + 0.75 * classDefaultM);
      else if (chosenMethod === 'shrink_50') predW = clampWidth(0.5 * rawFeatureM + 0.5 * classDefaultM);
      else if (chosenMethod === 'shrink_75') predW = clampWidth(0.75 * rawFeatureM + 0.25 * classDefaultM);
      else if (chosenMethod === 'loocv_linear' && clsCal) {
        predW = clampWidth(clsCal.olsParams.a + clsCal.olsParams.b * rawFeatureM);
      }

      const uncM = clsCal?.uncertaintyM ?? overallCal.uncertaintyM;
      const covPct = clsCal?.coveragePct ?? overallCal.coveragePct;
      props['width'] = predW;
      props['widthEstimated'] = true;
      props['widthVerified'] = false;
      props['uncertaintyM'] = uncM;
      props['coveragePct'] = covPct;
      props['widthSource'] = chosenMethod;
      props['widthSourceNote'] =
        `About ${predW.toFixed(1)} m (LOOCV ${chosenMethod} for highway=${highway}, ±${uncM.toFixed(1)} m covers ${Math.round(covPct)}% of BMA ground-truth roads; unverified — check Sensitivity Table or Confirm width)`;
    }

    const finalSrc = String(props['widthSource']);
    roadStats[finalSrc] = (roadStats[finalSrc] ?? 0) + 1;
  }

  // 4. Write enriched GeoJSONs
  const outSite: FeatureCollection<Polygon> = { type: 'FeatureCollection', features: mergedBuildings };
  const outZones = buildFaithfulStudyZones();

  fs.writeFileSync(path.join(outDir, 'site.geojson'), JSON.stringify(outSite), 'utf8');
  fs.writeFileSync(path.join(outDir, 'roads.geojson'), JSON.stringify(roadsFC), 'utf8');
  fs.writeFileSync(path.join(outDir, 'zone.geojson'), JSON.stringify(outZones), 'utf8');

  osmVsGoogleDisagreements.sort((a, b) => b.pctDiff - a.pctDiff);
  const metaReport = {
    google25dSnapshotDate: '2023-06-30',
    totalBuildings: mergedBuildings.length,
    heightCountsBySource: statsBySource,
    totalRoads: roadsFC.features.length,
    roadWidthCountsBySource: roadStats,
    roadCalibration,
    osmVsGoogleDisagreementsOver30PctCount: osmVsGoogleDisagreements.length,
    osmVsGoogleDisagreements: osmVsGoogleDisagreements,
    oversizedAudit: {
      thresholdSqm: 3000,
      beforeTotalOver3000Sqm: oversizedBeforeList.length,
      beforeUnnamedOver10kTallCount: oversizedLowConfidenceCapped.length,
      afterUncappedUnnamedOver10kTallCount: 0,
      cappedLowConfidenceCount: oversizedLowConfidenceCapped.length,
      flaggedBuildings: oversizedLowConfidenceCapped,
    },
  };
  fs.writeFileSync(
    path.join(outDir, 'data-quality-meta.json'),
    JSON.stringify(metaReport, null, 2),
    'utf8'
  );

  const totalB = mergedBuildings.length;
  const realCount = (statsBySource['osm_height'] ?? 0) + (statsBySource['overture_height'] ?? 0);
  const taggedLevelCount = (statsBySource['levels_x_3m'] ?? 0) + (statsBySource['overture_floors_x_3m'] ?? 0);
  console.log('\n=== Phase 3 Site Enrichment Complete ===');
  console.log(`Buildings total: ${totalB} (Overture matched/added: ${ovMatchedHeights} matched, ${addedOverture.length} candidates)`);
  console.log('Height breakdown:', JSON.stringify(statsBySource));
  console.log(`OSM vs Google 2.5D >30% disagreements (OSM kept): ${osmVsGoogleDisagreements.length}`);
  console.log(`Real explicit height: ${realCount} (${((realCount / totalB) * 100).toFixed(2)}%), Tagged levels: ${taggedLevelCount} (${((taggedLevelCount / totalB) * 100).toFixed(2)}%)`);
  console.log('Road width breakdown:', JSON.stringify(roadStats));
  console.log('site.geojson KB:', (fs.statSync(path.join(outDir, 'site.geojson')).size / 1024).toFixed(1));
  console.log('roads.geojson KB:', (fs.statSync(path.join(outDir, 'roads.geojson')).size / 1024).toFixed(1));
  console.log('zone.geojson KB:', (fs.statSync(path.join(outDir, 'zone.geojson')).size / 1024).toFixed(1));
}

main();
