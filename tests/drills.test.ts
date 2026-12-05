import { describe, expect, it } from 'vitest';
import type { Feature, Polygon } from 'geojson';
import {
  evaluateFeasibility,
  type PlotEdgeInput,
  type RulesPack,
} from '../src/engine';
import { toLngLat } from '../src/engine/projection';
import plan2013Raw from '../rules/plan2013.json';

const plan2013 = plan2013Raw as unknown as RulesPack;

function rectMeters(w: number, d: number, originX = 673850, originY = 1514900): [number, number][] {
  return [
    toLngLat([originX, originY]),
    toLngLat([originX + w, originY]),
    toLngLat([originX + w, originY + d]),
    toLngLat([originX, originY + d]),
  ];
}

describe('Phase 7 — EXTENDING.md Live Extension Drills (<10 min)', () => {
  it('Drill 1: Add new zone pack (ย.8-20 brown FAR 6.0 / OSR 5.0) & polygon -> invariants hold', () => {
    const t0 = performance.now();
    const y8Pack: RulesPack = {
      ...structuredClone(plan2013),
      packId: 'plan2013',
      name: 'Drill Brown ย.8-20',
      zone: {
        ...plan2013.zone,
        code: 'ย.8-20 (Brown Drill)',
        colorHex: '#854d0e',
      },
      rules: {
        ...plan2013.rules,
        farBase: { ...plan2013.rules.farBase, value: 6.0, status: 'unverified' },
        osrMinPercent: { ...plan2013.rules.osrMinPercent, value: 5.0, status: 'unverified' },
      },
    };
    const ring = rectMeters(55, 50);
    const closed = [...ring, ring[0]];
    const zoneFeature: Feature<Polygon> = {
      type: 'Feature',
      properties: { packId: 'plan2013', zoneCode: 'ย.8-20' },
      geometry: { type: 'Polygon', coordinates: [closed] },
    };
    const edges: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 30, osmEstimated: false },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];
    const res = evaluateFeasibility({
      plotRingLngLat: ring,
      edges,
      buildingTypeId: 'condo',
      rulesPack: y8Pack,
      activeBonusIds: [],
      zoneFeatures: [zoneFeature],
    });
    const dt = performance.now() - t0;
    console.log(`[Drill 1 New Zone Pack] runtime=${dt.toFixed(2)}ms valid=${res.valid} maxGFA=${res.maxAllowedGfaSqm}`);

    expect(res.valid).toBe(true);
    expect(res.outsideZone).toBe(false);
    expect(res.baseFar).toBe(6.0);
    expect(res.maxAllowedGfaSqm).toBeCloseTo(res.plotAreaSqm * 6.0, -1);
    expect(res.concepts.some((c) => c.available && c.overallPass)).toBe(true);
  });

  it('Drill 2: Tighten setback rule via config override (5 m neighbour / 0.35 road) -> reduces envelope before/after', () => {
    const t0 = performance.now();
    const ring = rectMeters(36, 30);
    const edges: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 8, osmEstimated: false },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];

    const baseline = evaluateFeasibility({
      plotRingLngLat: ring,
      edges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });

    const stricterPack = structuredClone(plan2013);
    stricterPack.rules.neighbourSetback9to23mM.value = 5.0;
    stricterPack.rules.neighbourSetback9to23mM.status = 'unverified';

    const tightened = evaluateFeasibility({
      plotRingLngLat: ring,
      edges,
      buildingTypeId: 'condo',
      rulesPack: stricterPack,
      activeBonusIds: [],
    });
    const dt = performance.now() - t0;
    console.log(
      `[Drill 2 Setback Override] runtime=${dt.toFixed(2)}ms baseFloor1=${baseline.allowedEnvelopeSlices[0]?.footprintAreaSqm} tighterFloor1=${tightened.allowedEnvelopeSlices[0]?.footprintAreaSqm}`
    );

    expect(baseline.valid && tightened.valid).toBe(true);
    expect(tightened.allowedEnvelopeSlices[0]!.footprintAreaSqm).toBeLessThan(
      baseline.allowedEnvelopeSlices[0]!.footprintAreaSqm
    );
  });

  it('Drill 3: Add new building type (retail_mall with 4.2m floor-to-floor, 10% BCA open space, 60 m²/car) -> works end-to-end', () => {
    const t0 = performance.now();
    const packWithRetail = structuredClone(plan2013);
    const baseOffice = structuredClone(
      packWithRetail.buildingTypes.find((b) => b.id === 'office') ?? packWithRetail.buildingTypes[0]
    );
    packWithRetail.buildingTypes.push({
      ...baseOffice,
      id: 'retail_mall',
      label: 'Retail Mall / Community Center (ศูนย์การค้า)',
      thaiLegalTerm: 'พาณิชยกรรม',
      floorToFloorMeters: {
        ...baseOffice.floorToFloorMeters,
        id: 'retailFloorToFloor',
        value: 4.2,
        status: 'unverified',
      },
      efficiencyRatio: {
        ...baseOffice.efficiencyRatio,
        id: 'retailEfficiencyRatio',
        value: 0.78,
        status: 'unverified',
      },
      parkingSqmPerSpace: {
        ...baseOffice.parkingSqmPerSpace,
        id: 'retailParkingSqmPerSpace',
        value: 60,
        status: 'unverified',
      },
      bcaMinOpenSpacePlotPercent: {
        ...baseOffice.bcaMinOpenSpacePlotPercent,
        id: 'retailBcaOpenSpace',
        value: 10,
        status: 'verified',
      },
      avgUnitOrKeySizeSqm: undefined,
      parkingPerRoomsThreshold: undefined,
      farApplies: true,
      osrApplies: true,
      gates: {
        tier1MaxGfaSqm: 1000,
        tier1RoadOrTransitPass: { minRoadWidthM: 10, transitRadiusM: 500, clause: 'Clause 14', status: 'unverified' },
      },
    });

    const ring = rectMeters(60, 50);
    const res = evaluateFeasibility({
      plotRingLngLat: ring,
      edges: [
        { index: 0, role: 'road', roadWidthM: 30, osmEstimated: false },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'neighbour', roadWidthM: 0 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      buildingTypeId: 'retail_mall',
      rulesPack: packWithRetail,
      activeBonusIds: [],
    });
    const dt = performance.now() - t0;
    const c = res.concepts.find((x) => x.available)!;
    console.log(
      `[Drill 3 New Building Type] runtime=${dt.toFixed(2)}ms gfa=${c.totalGfaSqm} pkgReq=${c.parkingSpacesRequired} envHt=${res.envelopeMaxHeightM}`
    );

    expect(res.valid).toBe(true);
    expect(c.slices[0]!.heightM).toBeCloseTo(4.2, 1);
    expect(c.parkingSpacesRequired).toBe(Math.ceil(c.totalGfaSqm / 60));
    expect(res.concepts.some((x) => x.available && x.overallPass)).toBe(true);
  });
});
