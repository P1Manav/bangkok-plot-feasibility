import fs from 'node:fs';
import path from 'node:path';
import type { FeatureCollection, LineString, Polygon } from 'geojson';
import { buildPresetsFromRoads } from '../src/utils/presets';
import { checkZoneContainment } from '../src/engine/rulesResolver';

const roadsPath = path.resolve('public/data/roads.geojson');
const zonesPath = path.resolve('public/data/zone.geojson');
const outPath = path.resolve('src/utils/presetsData.json');

const roads = JSON.parse(fs.readFileSync(roadsPath, 'utf8')) as FeatureCollection<LineString>;
const zones = JSON.parse(fs.readFileSync(zonesPath, 'utf8')) as FeatureCollection<Polygon>;

const presets = buildPresetsFromRoads(roads);

for (const preset of presets) {
  const roadEdges = preset.edges.filter((e) => e.role === 'road');
  if (roadEdges.length === 0) {
    throw new Error(`Preset ${preset.id} produced zero prefilled road edges`);
  }
  for (const re of roadEdges) {
    if (re.notAdjacentToMappedRoad) {
      throw new Error(`Preset ${preset.id} edge ${re.index} flagged notAdjacentToMappedRoad`);
    }
  }
  const z2013 = checkZoneContainment(preset.ring, 'plan2013', zones.features);
  const z4th = checkZoneContainment(preset.ring, 'plan4thDraft', zones.features);
  if (z2013.outsideZone || z2013.straddlingZone || z4th.outsideZone || z4th.straddlingZone) {
    throw new Error(
      `Preset ${preset.id} zone containment invalid: 2013=${JSON.stringify(z2013)} 4th=${JSON.stringify(z4th)}`
    );
  }
  console.log(
    `[OK] ${preset.id}: ${preset.ring.length}v, road edges=[${roadEdges
      .map(
        (e) =>
          `#${e.index + 1}:${e.roadName ?? 'unnamed'} ${e.roadWidthM}m (dist=${e.nearestMappedRoadDistanceM}m, ${e.widthSource})`
      )
      .join(', ')}]`
  );
}

fs.writeFileSync(outPath, `${JSON.stringify(presets, null, 2)}\n`, 'utf8');
console.log(`Wrote ${presets.length} road-derived presets to ${outPath}`);
