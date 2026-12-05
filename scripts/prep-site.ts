import fs from 'node:fs';
import path from 'node:path';
import proj4 from 'proj4';
import * as turf from '@turf/turf';
import type { Feature, FeatureCollection, Geometry, LineString, MultiPolygon, Point, Polygon } from 'geojson';

const UTM47N = '+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs';
const WGS84 = 'EPSG:4326';

// Study area: Phra Khanong Sukhumvit corridor (BTS Bang Chak - Punnawithi, Soi 81 to 101/1)
const BBOX = {
  south: 13.6810,
  west: 100.5935,
  north: 13.7070,
  east: 100.6225,
};

const STATION_BBOX = {
  south: 13.6750,
  west: 100.5880,
  north: 13.7120,
  east: 100.6280,
};

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

interface OverpassNode {
  type: 'node';
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}

interface OverpassWay {
  type: 'way';
  id: number;
  nodes: number[];
  tags?: Record<string, string>;
}

interface OverpassRelation {
  type: 'relation';
  id: number;
  members: Array<{ type: string; ref: number; role: string }>;
  tags?: Record<string, string>;
}

type OverpassElement = OverpassNode | OverpassWay | OverpassRelation;

interface OverpassResponse {
  elements: OverpassElement[];
}

function roundCoord(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

function projectCoord([lon, lat]: [number, number]): [number, number] {
  return proj4(WGS84, UTM47N, [lon, lat]) as [number, number];
}

function unprojectCoord([x, y]: [number, number]): [number, number] {
  const [lon, lat] = proj4(UTM47N, WGS84, [x, y]) as [number, number];
  return [roundCoord(lon), roundCoord(lat)];
}

function perpendicularDistance(pt: [number, number], start: [number, number], end: [number, number]): number {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return Math.hypot(pt[0] - start[0], pt[1] - start[1]);
  }
  const t = ((pt[0] - start[0]) * dx + (pt[1] - start[1]) * dy) / lenSq;
  const projX = start[0] + t * dx;
  const projY = start[1] + t * dy;
  return Math.hypot(pt[0] - projX, pt[1] - projY);
}

function douglasPeucker(pts: [number, number][], toleranceM: number): [number, number][] {
  if (pts.length <= 2) return pts;
  let maxDist = 0;
  let index = 0;
  const end = pts.length - 1;
  for (let i = 1; i < end; i++) {
    const d = perpendicularDistance(pts[i], pts[0], pts[end]);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > toleranceM) {
    const left = douglasPeucker(pts.slice(0, index + 1), toleranceM);
    const right = douglasPeucker(pts.slice(index), toleranceM);
    return [...left.slice(0, -1), ...right];
  }
  return [pts[0], pts[end]];
}

function simplifyRingInMeters(ring: [number, number][], toleranceM: number): [number, number][] | null {
  if (ring.length < 4) return null;
  const open = ring.slice(0, -1).map(projectCoord);
  if (open.length < 3) return null;
  // Closed ring simplification: split at farthest point from index 0
  let farIdx = 1;
  let farDist = -1;
  for (let i = 1; i < open.length; i++) {
    const d = Math.hypot(open[i][0] - open[0][0], open[i][1] - open[0][1]);
    if (d > farDist) {
      farDist = d;
      farIdx = i;
    }
  }
  const partA = douglasPeucker(open.slice(0, farIdx + 1), toleranceM);
  const partB = douglasPeucker([...open.slice(farIdx), open[0]], toleranceM);
  const combined = [...partA.slice(0, -1), ...partB.slice(0, -1)];
  if (combined.length < 3) return null;
  const closed = [...combined, combined[0]].map(unprojectCoord);
  return closed;
}

function simplifyLineInMeters(coords: [number, number][], toleranceM: number): [number, number][] | null {
  if (coords.length < 2) return null;
  const projected = coords.map(projectCoord);
  const simplified = douglasPeucker(projected, toleranceM);
  if (simplified.length < 2) return null;
  return simplified.map(unprojectCoord);
}

function parsePositiveNumber(raw?: string): number | null {
  if (!raw) return null;
  const match = raw.replace(',', '.').match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const val = Number.parseFloat(match[1]);
  return Number.isFinite(val) && val > 0 ? val : null;
}

function estimateBuildingHeight(tags: Record<string, string>): {
  height: number;
  minHeight: number;
  levels: number | null;
  heightEstimated: boolean;
  heightSource: 'osm_height' | 'levels_x_3m' | 'default_9m';
} {
  const minHeightTag = parsePositiveNumber(tags['min_height']);
  const minLevelsTag = parsePositiveNumber(tags['building:min_level']);
  const minHeight = minHeightTag ?? (minLevelsTag ? minLevelsTag * 3.0 : 0);

  const rawHeight = parsePositiveNumber(tags['height']);
  const rawLevels = parsePositiveNumber(tags['building:levels']);

  if (rawHeight !== null && rawHeight >= 2.0 && rawHeight <= 400) {
    return {
      height: Math.round(rawHeight * 10) / 10,
      minHeight,
      levels: rawLevels,
      heightEstimated: false,
      heightSource: 'osm_height',
    };
  }
  if (rawLevels !== null && rawLevels >= 1 && rawLevels <= 120) {
    return {
      height: Math.round(rawLevels * 3.0 * 10) / 10,
      minHeight,
      levels: rawLevels,
      heightEstimated: true,
      heightSource: 'levels_x_3m',
    };
  }
  return {
    height: 9.0,
    minHeight,
    levels: null,
    heightEstimated: true,
    heightSource: 'default_9m',
  };
}

function classDefaultRoadWidth(highway: string): number {
  switch (highway) {
    case 'motorway':
    case 'motorway_link':
      return 24.0;
    case 'trunk':
    case 'primary':
      return 30.0;
    case 'trunk_link':
    case 'primary_link':
    case 'secondary':
      return 16.0;
    case 'secondary_link':
    case 'tertiary':
    case 'tertiary_link':
      return 12.0;
    case 'residential':
      return 8.0;
    case 'unclassified':
    case 'living_street':
    case 'service':
    default:
      return 6.0;
  }
}

function estimateRoadWidth(tags: Record<string, string>): {
  width: number;
  widthEstimated: boolean;
  widthSource: 'osm_width' | 'lanes_x_3.25m' | 'class_default';
} {
  const w = parsePositiveNumber(tags['width']);
  if (w !== null && w >= 2 && w <= 80) {
    return { width: Math.round(w * 10) / 10, widthEstimated: false, widthSource: 'osm_width' };
  }
  const lanes = parsePositiveNumber(tags['lanes']);
  if (lanes !== null && lanes >= 1 && lanes <= 12) {
    return { width: Math.round(lanes * 3.25 * 10) / 10, widthEstimated: true, widthSource: 'lanes_x_3.25m' };
  }
  const highway = tags['highway'] ?? 'residential';
  return {
    width: classDefaultRoadWidth(highway),
    widthEstimated: true,
    widthSource: 'class_default',
  };
}

async function fetchOverpass(query: string): Promise<OverpassResponse> {
  let lastErr: unknown;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      console.log(`Querying Overpass: ${endpoint}`);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const data = (await res.json()) as OverpassResponse;
      if (!Array.isArray(data.elements)) {
        throw new Error('Malformed Overpass response');
      }
      return data;
    } catch (err) {
      lastErr = err;
      console.warn(`Endpoint ${endpoint} failed:`, err instanceof Error ? err.message : err);
    }
  }
  throw new Error(`All Overpass endpoints failed: ${String(lastErr)}`);
}

function buildPolygonFromWay(way: OverpassWay, nodeMap: Map<number, OverpassNode>): [number, number][] | null {
  if (way.nodes.length < 4) return null;
  const coords: [number, number][] = [];
  for (const nid of way.nodes) {
    const n = nodeMap.get(nid);
    if (!n) return null;
    coords.push([n.lon, n.lat]);
  }
  const first = coords[0];
  const last = coords[coords.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    coords.push([first[0], first[1]]);
  }
  return coords;
}

function stitchRings(ways: OverpassWay[], nodeMap: Map<number, OverpassNode>): [number, number][][] {
  const segments: [number, number][][] = [];
  for (const w of ways) {
    const pts: [number, number][] = [];
    let ok = true;
    for (const nid of w.nodes) {
      const n = nodeMap.get(nid);
      if (!n) {
        ok = false;
        break;
      }
      pts.push([n.lon, n.lat]);
    }
    if (ok && pts.length >= 2) segments.push(pts);
  }
  const rings: [number, number][][] = [];
  const used = new Array(segments.length).fill(false);

  const eq = (a: [number, number], b: [number, number]) =>
    Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;

  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const cur = [...segments[i]];
    let progressed = true;
    while (!eq(cur[0], cur[cur.length - 1]) && progressed) {
      progressed = false;
      const tail = cur[cur.length - 1];
      for (let j = 0; j < segments.length; j++) {
        if (used[j]) continue;
        const seg = segments[j];
        if (eq(tail, seg[0])) {
          cur.push(...seg.slice(1));
          used[j] = true;
          progressed = true;
          break;
        }
        if (eq(tail, seg[seg.length - 1])) {
          cur.push(...[...seg].reverse().slice(1));
          used[j] = true;
          progressed = true;
          break;
        }
      }
    }
    if (eq(cur[0], cur[cur.length - 1]) && cur.length >= 4) {
      rings.push(cur);
    }
  }
  return rings;
}

function createStudyZoneGeoJSON(): FeatureCollection<Polygon> {
  // Hand-digitised from official BMA 2556 (ย.7-21) & Draft 4th Revision (ย.10-5) descriptions:
  // Bounds: Soi Sukhumvit 52/81 north, Khlong Bang Nang Chin / Wachiratham Sathit 5 east,
  // Soi Sukhumvit 101/1 south, Chalerm Maha Nakhon Expy west (2013 ย.7-21),
  // split east of Sukhumvit Rd for Draft 4 ย.10-5.
  const y7_21: Feature<Polygon> = {
    type: 'Feature',
    properties: {
      id: 'zone-y7-21',
      packId: 'plan2013',
      zoneCode: 'ย.7-21',
      zoneCategory: 'ย.7',
      colorName: 'Orange',
      approximate: true,
      note: 'Approximate boundary hand-digitised from Royal Gazette B.E. 2556 boundary description (p. 56).',
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [100.5948, 13.7042], // NW: Expy / Sukhumvit 52 area
        [100.6012, 13.7049], // Sukhumvit Rd at Soi 52/81
        [100.6138, 13.7040], // Along Soi 81 / Khlong Bang Nang Chin north
        [100.6188, 13.6968], // Khlong Bang Nang Chin / Bang O east
        [100.6194, 13.6860], // Soi Wachiratham Sathit 5 east
        [100.6105, 13.6840], // Sukhumvit 101/1 at Sukhumvit Rd
        [100.6002, 13.6844], // Khlong Bang O west
        [100.5955, 13.6915], // Expy west edge
        [100.5948, 13.7042],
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
      colorName: 'Orange (Up-Zoned)',
      approximate: true,
      note: 'Approximate boundary hand-digitised from 4th Draft Appendix 11 (pp. 54-55), east of Sukhumvit Rd.',
    },
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [100.6012, 13.7049], // Sukhumvit Rd / Phra Khanong-Watthana border
        [100.6138, 13.7040], // Khlong Bang Nang Chin
        [100.6188, 13.6968], // Khlong Bang O Yai
        [100.6194, 13.6860], // Soi Wachiratham Sathit 5
        [100.6105, 13.6840], // Phra Khanong-Bang Na border at Sukhumvit Rd
        [100.6054, 13.6967], // Along Sukhumvit Rd (BTS Bang Chak)
        [100.6012, 13.7049],
      ]],
    },
  };

  return {
    type: 'FeatureCollection',
    features: [y7_21, y10_5],
  };
}

async function main() {
  const outDir = path.resolve(process.cwd(), 'public', 'data');
  fs.mkdirSync(outDir, { recursive: true });

  const bboxStr = `${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east}`;
  const stBboxStr = `${STATION_BBOX.south},${STATION_BBOX.west},${STATION_BBOX.north},${STATION_BBOX.east}`;

  const query = `
[out:json][timeout:60];
(
  way["building"](${bboxStr});
  relation["building"](${bboxStr});
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|service|trunk_link|primary_link|secondary_link)$"](${bboxStr});
  way["landuse"](${bboxStr});
  way["leisure"="park"](${bboxStr});
  node["railway"="station"](${stBboxStr});
  node["station"="subway"](${stBboxStr});
);
(._;>;);
out body;
`;

  const data = await fetchOverpass(query);
  const nodeMap = new Map<number, OverpassNode>();
  const wayMap = new Map<number, OverpassWay>();
  const relations: OverpassRelation[] = [];

  for (const el of data.elements) {
    if (el.type === 'node') nodeMap.set(el.id, el);
    else if (el.type === 'way') wayMap.set(el.id, el);
    else if (el.type === 'relation') relations.push(el);
  }

  // 1. Buildings
  const buildings: Feature<Polygon | MultiPolygon>[] = [];
  const relationWayIds = new Set<number>();
  let estimatedHeights = 0;

  for (const rel of relations) {
    if (!rel.tags?.['building']) continue;
    const outerWays: OverpassWay[] = [];
    for (const m of rel.members) {
      if (m.type === 'way' && (m.role === 'outer' || m.role === '')) {
        const w = wayMap.get(m.ref);
        if (w) {
          outerWays.push(w);
          relationWayIds.add(w.id);
        }
      }
    }
    const rings = stitchRings(outerWays, nodeMap);
    for (const ring of rings) {
      const simplified = simplifyRingInMeters(ring, 0.35);
      if (!simplified) continue;
      const hInfo = estimateBuildingHeight(rel.tags);
      if (hInfo.heightEstimated) estimatedHeights++;
      buildings.push({
        type: 'Feature',
        properties: {
          id: `rel/${rel.id}`,
          name: rel.tags['name'] ?? rel.tags['name:en'] ?? null,
          building: rel.tags['building'],
          ...hInfo,
        },
        geometry: { type: 'Polygon', coordinates: [simplified] },
      });
    }
  }

  for (const way of wayMap.values()) {
    if (!way.tags?.['building'] || relationWayIds.has(way.id)) continue;
    const ring = buildPolygonFromWay(way, nodeMap);
    if (!ring) continue;
    const simplified = simplifyRingInMeters(ring, 0.35);
    if (!simplified) continue;
    const hInfo = estimateBuildingHeight(way.tags);
    if (hInfo.heightEstimated) estimatedHeights++;
    buildings.push({
      type: 'Feature',
      properties: {
        id: `way/${way.id}`,
        name: way.tags['name'] ?? way.tags['name:en'] ?? null,
        building: way.tags['building'],
        ...hInfo,
      },
      geometry: { type: 'Polygon', coordinates: [simplified] },
    });
  }

  // 2. Roads
  const roads: Feature<LineString>[] = [];
  for (const way of wayMap.values()) {
    if (!way.tags?.['highway']) continue;
    const rawCoords: [number, number][] = [];
    let ok = true;
    for (const nid of way.nodes) {
      const n = nodeMap.get(nid);
      if (!n) {
        ok = false;
        break;
      }
      rawCoords.push([n.lon, n.lat]);
    }
    if (!ok) continue;
    const simplified = simplifyLineInMeters(rawCoords, 1.0);
    if (!simplified) continue;
    const wInfo = estimateRoadWidth(way.tags);
    roads.push({
      type: 'Feature',
      properties: {
        id: `way/${way.id}`,
        name: way.tags['name'] ?? way.tags['name:en'] ?? way.tags['ref'] ?? null,
        highway: way.tags['highway'],
        ...wInfo,
      },
      geometry: { type: 'LineString', coordinates: simplified },
    });
  }

  // 3. Landuse & Parks
  const landuse: Feature<Polygon>[] = [];
  for (const way of wayMap.values()) {
    const lu = way.tags?.['landuse'] ?? (way.tags?.['leisure'] === 'park' ? 'park' : undefined);
    if (!lu) continue;
    const ring = buildPolygonFromWay(way, nodeMap);
    if (!ring) continue;
    const simplified = simplifyRingInMeters(ring, 1.5);
    if (!simplified) continue;
    landuse.push({
      type: 'Feature',
      properties: {
        id: `way/${way.id}`,
        landuse: lu,
        name: way.tags?.['name'] ?? null,
      },
      geometry: { type: 'Polygon', coordinates: [simplified] },
    });
  }

  // 4. Transit Stations (BTS Green Line & nearby)
  const stations: Feature<Point>[] = [];
  const seenStations = new Set<string>();
  for (const node of nodeMap.values()) {
    if (!node.tags) continue;
    if (node.tags['railway'] === 'station' || node.tags['station'] === 'subway') {
      const name = node.tags['name:en'] ?? node.tags['name'] ?? `station-${node.id}`;
      const key = `${name}:${roundCoord(node.lon)}:${roundCoord(node.lat)}`;
      if (seenStations.has(key)) continue;
      seenStations.add(key);
      stations.push({
        type: 'Feature',
        properties: {
          id: `node/${node.id}`,
          name,
          nameTh: node.tags['name'] ?? name,
          network: node.tags['network'] ?? 'BTS',
          isInterchange: false,
        },
        geometry: { type: 'Point', coordinates: [roundCoord(node.lon), roundCoord(node.lat)] },
      });
    }
  }

  // Ensure key BTS stations along Sukhumvit corridor exist even if OSM tags vary
  const fallbackStations: Array<{ id: string; name: string; nameTh: string; coords: [number, number] }> = [
    { id: 'bts-on-nut', name: 'BTS On Nut', nameTh: 'อ่อนนุช', coords: [100.60096, 13.70565] },
    { id: 'bts-bang-chak', name: 'BTS Bang Chak', nameTh: 'บางจาก', coords: [100.60542, 13.69672] },
    { id: 'bts-punnawithi', name: 'BTS Punnawithi', nameTh: 'ปุณณวิถี', coords: [100.60895, 13.68923] },
    { id: 'bts-udom-suk', name: 'BTS Udom Suk', nameTh: 'อุดมสุข', coords: [100.60962, 13.68011] },
  ];
  for (const st of fallbackStations) {
    const exists = stations.some(
      (f) => turf.distance(f, turf.point(st.coords), { units: 'meters' }) < 150
    );
    if (!exists) {
      stations.push({
        type: 'Feature',
        properties: { id: st.id, name: st.name, nameTh: st.nameTh, network: 'BTS', isInterchange: false },
        geometry: { type: 'Point', coordinates: st.coords },
      });
    }
  }

  const siteFC: FeatureCollection<Polygon | MultiPolygon> = { type: 'FeatureCollection', features: buildings };
  const roadsFC: FeatureCollection<LineString> = { type: 'FeatureCollection', features: roads };
  const landuseFC: FeatureCollection<Polygon> = { type: 'FeatureCollection', features: landuse };
  const stationsFC: FeatureCollection<Point> = { type: 'FeatureCollection', features: stations };
  const zoneFC = createStudyZoneGeoJSON();

  const files: Array<[string, unknown]> = [
    ['site.geojson', siteFC],
    ['roads.geojson', roadsFC],
    ['landuse.geojson', landuseFC],
    ['stations.geojson', stationsFC],
    ['zone.geojson', zoneFC],
  ];

  for (const [name, payload] of files) {
    const filePath = path.join(outDir, name);
    fs.writeFileSync(filePath, JSON.stringify(payload), 'utf8');
    const sizeKB = (fs.statSync(filePath).size / 1024).toFixed(1);
    console.log(`Wrote ${name}: ${sizeKB} KB`);
  }

  const pctEstimated = buildings.length > 0 ? ((estimatedHeights / buildings.length) * 100).toFixed(1) : '0.0';
  console.log(`\n=== Phase 1 Summary ===`);
  console.log(`Buildings: ${buildings.length} (${estimatedHeights} estimated = ${pctEstimated}%)`);
  console.log(`Roads: ${roads.length}`);
  console.log(`Landuse polygons: ${landuse.length}`);
  console.log(`Transit stations: ${stations.length}`);
  console.log(`Zone polygons: ${zoneFC.features.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
