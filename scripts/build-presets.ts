import fs from 'node:fs';
import path from 'node:path';
import type { FeatureCollection, LineString, Point, Polygon } from 'geojson';
import { buildPresetsFromRoads } from '../src/utils/presets';
import { checkZoneContainment } from '../src/engine/rulesResolver';
import { evaluateFeasibility, type RulesPack } from '../src/engine';
import plan2013Raw from '../rules/plan2013.json';
import plan4thRaw from '../rules/plan4thDraft.json';
import plan4thWestRaw from '../rules/plan4thDraftWest.json';

const roadsPath = path.resolve('public/data/roads.geojson');
const zonesPath = path.resolve('public/data/zone.geojson');
const stationsPath = path.resolve('public/data/stations.geojson');
const outPath = path.resolve('src/utils/presetsData.json');
const landingOutPath = path.resolve('src/utils/landingSample.json');

const roads = JSON.parse(fs.readFileSync(roadsPath, 'utf8')) as FeatureCollection<LineString>;
const zones = JSON.parse(fs.readFileSync(zonesPath, 'utf8')) as FeatureCollection<Polygon>;
const stations = JSON.parse(fs.readFileSync(stationsPath, 'utf8')) as FeatureCollection<Point>;
const stationsLngLat = stations.features.map((f) => f.geometry.coordinates as [number, number]);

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

const lPreset = presets.find((p) => p.id === 'l-sukhumvit')!;
const res2013 = evaluateFeasibility({
  plotRingLngLat: lPreset.ring,
  edges: lPreset.edges,
  buildingTypeId: 'condo',
  rulesPack: plan2013Raw as unknown as RulesPack,
  activeBonusIds: [],
  stationsLngLat,
  zoneFeatures: zones.features,
});
const res4th = evaluateFeasibility({
  plotRingLngLat: lPreset.ring,
  edges: lPreset.edges,
  buildingTypeId: 'condo',
  rulesPack: plan4thRaw as unknown as RulesPack,
  rulesPackWest: plan4thWestRaw as unknown as RulesPack,
  activeBonusIds: [],
  stationsLngLat,
  zoneFeatures: zones.features,
});
const pickB = (res: typeof res2013) => res.concepts.find((c) => c.id === 'B')!;
const landingSample = {
  presetId: lPreset.id,
  presetLabel: lPreset.label,
  plotAreaSqm: Math.round(res2013.plotAreaSqm),
  maxRoadWidthM: res2013.effectiveMaxRoadWidthM,
  nearestStationM: res2013.nearestStationM,
  packs: [
    {
      packId: 'plan2013',
      zoneCode: res2013.activeZoneCode,
      legalStatus: 'enacted',
      baseFar: res2013.baseFar,
      maxAllowedGfaSqm: Math.round(res2013.maxAllowedGfaSqm),
      envelopeMaxHeightM: res2013.envelopeMaxHeightM,
      conceptBGfaSqm: Math.round(pickB(res2013).totalGfaSqm),
      conceptBHeightM: pickB(res2013).maxHeightM,
      conceptBFloors: pickB(res2013).floorCount,
      conceptBUnits: pickB(res2013).estimatedUnitCount,
    },
    {
      packId: 'plan4thDraft',
      zoneCode: res4th.activeZoneCode,
      legalStatus: 'draft',
      baseFar: res4th.baseFar,
      maxAllowedGfaSqm: Math.round(res4th.maxAllowedGfaSqm),
      envelopeMaxHeightM: res4th.envelopeMaxHeightM,
      conceptBGfaSqm: Math.round(pickB(res4th).totalGfaSqm),
      conceptBHeightM: pickB(res4th).maxHeightM,
      conceptBFloors: pickB(res4th).floorCount,
      conceptBUnits: pickB(res4th).estimatedUnitCount,
    },
  ],
};
fs.writeFileSync(landingOutPath, `${JSON.stringify(landingSample, null, 2)}\n`, 'utf8');
console.log(`Wrote engine-computed landing sample to ${landingOutPath}`);
