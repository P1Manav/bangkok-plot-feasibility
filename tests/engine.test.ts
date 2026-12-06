import { describe, expect, it } from 'vitest';
import {
  buildChecklist,
  computeProjectedFootprintUnionArea,
  evaluateFeasibility,
  evaluateRoadWidthSensitivity,
  resolveRegulationContext,
  type FloorSlice,
  type PlotEdgeInput,
  type RulesPack,
  type UtmPolygon,
} from '../src/engine';
import { ringToUtm } from '../src/engine/projection';
import {
  auditEdgeRoadAdjacency,
  findNearestRoadEdgeMatch,
  prefillEdgesFromOsm,
  roadMatchThresholdM,
} from '../src/utils/osmRoadPrefill';
import {
  buildPresetsFromRoads,
  getPresetsFromRoadsMemoized,
  PLOT_PRESETS,
  resolvePresetWithStatus,
} from '../src/utils/presets';
import { formatDelta, formatNumber } from '../src/utils/format';
import { HISTORY_LIMIT, resolveInitialView, useAppStore } from '../src/store/useAppStore';
import landingSample from '../src/utils/landingSample.json';
import {
  buildConceptArchitecturalTrim,
  buildEnvelopeDecorations,
  computeOutwardEdgeBadgePositions,
} from '../src/utils/massDecorations';
import { differenceUtm } from '../src/engine/polygonOps';
import { polygonsAreaUtm, toLngLat } from '../src/engine/projection';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FeatureCollection, LineString, Polygon } from 'geojson';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { decodeLegacyAsaGlyphs, verifyPackQuotes } from '../scripts/verify-quotes';
import { scanFilesForLocalPaths } from '../scripts/check-paths.mjs';
import { validateAssumptionOverrides } from '../src/engine';
import {
  decodeShareStateToken,
  encodeShareStateToken,
  MAX_SHARE_TOKEN_LENGTH,
} from '../src/utils/shareState';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import PrintSummaryModal from '../src/components/PrintSummaryModal';
import plan2013Raw from '../rules/plan2013.json';
import plan4thRaw from '../rules/plan4thDraft.json';
import plan4thWestRaw from '../rules/plan4thDraftWest.json';

const plan2013 = plan2013Raw as unknown as RulesPack;
const plan4thDraft = plan4thRaw as unknown as RulesPack;
const plan4thDraftWest = plan4thWestRaw as unknown as RulesPack;

// Anchor in Phra Khanong study area (near BTS Bang Chak)
const ORIGIN_UTM: [number, number] = [673650, 1514920];

function rectMeters(w: number, h: number, dx = 0, dy = 0): [number, number][] {
  const pts: [number, number][] = [
    [ORIGIN_UTM[0] + dx, ORIGIN_UTM[1] + dy],
    [ORIGIN_UTM[0] + dx + w, ORIGIN_UTM[1] + dy],
    [ORIGIN_UTM[0] + dx + w, ORIGIN_UTM[1] + dy + h],
    [ORIGIN_UTM[0] + dx, ORIGIN_UTM[1] + dy + h],
  ];
  return pts.map(toLngLat);
}

function polyMeters(pts: Array<[number, number]>): [number, number][] {
  return pts.map(([x, y]) => toLngLat([ORIGIN_UTM[0] + x, ORIGIN_UTM[1] + y]));
}

function assertEngineInvariants(res: ReturnType<typeof evaluateFeasibility>) {
  expect(res.valid).toBe(true);
  const plotPoly: UtmPolygon[] = [[res.edges.map((e) => e.startUtm)]];

  // 1. Envelope strictly inside plot
  for (const slice of res.allowedEnvelopeSlices) {
    const outside = differenceUtm(slice.polygonsUtm, plotPoly);
    expect(polygonsAreaUtm(outside)).toBeLessThan(0.5);
  }

  // 2. Envelope floor sum === envelopeCappedGfaSqm and <= maxAllowedGfaSqm
  const envSum = res.allowedEnvelopeSlices.reduce((a, s) => a + s.footprintAreaSqm, 0);
  expect(Math.abs(envSum - res.envelopeCappedGfaSqm)).toBeLessThan(0.1);
  expect(res.envelopeCappedGfaSqm).toBeLessThanOrEqual(res.maxAllowedGfaSqm + 0.5);

  // 3. Every available concept design satisfies invariants
  const availConcepts = res.concepts.filter((c) => c.available);
  expect(availConcepts.length).toBeGreaterThanOrEqual(2);

  for (const c of availConcepts) {
    const floorSum = c.slices.reduce((a, s) => a + s.footprintAreaSqm, 0);
    expect(Math.abs(floorSum - c.totalGfaSqm)).toBeLessThan(0.1);
    const netSum = c.slices.reduce((a, s) => a + (s.netUsableAreaSqm ?? 0), 0);
    const coreSum = c.slices.reduce((a, s) => a + (s.coreAreaSqm ?? 0), 0);
    const unitSum = c.slices.reduce((a, s) => a + (s.estimatedUnitsOrKeys ?? 0), 0);
    expect(Math.abs(netSum - c.netSaleableAreaSqm)).toBeLessThan(0.1);
    expect(Math.abs(coreSum - c.coreAreaSqm)).toBeLessThan(0.1);
    expect(unitSum).toBe(c.estimatedUnitCount);
    expect(c.totalGfaSqm).toBeLessThanOrEqual(res.effectiveFarCap * res.plotAreaSqm + 0.5);

    // Every design slice strictly inside corresponding envelope slice
    for (const slice of c.slices) {
      const envSlice = res.allowedEnvelopeSlices.find((e) => e.floorNumber === slice.floorNumber);
      expect(envSlice).toBeDefined();
      if (envSlice) {
        const spill = differenceUtm(slice.polygonsUtm, envSlice.polygonsUtm);
        expect(polygonsAreaUtm(spill)).toBeLessThan(0.5);
      }
    }
  }
}

describe('Bangkok Zoning Geometry Engine', () => {
  it('1. Rectangle on 30 m road unlocks high-rise & >10,000 m² with passing concepts', () => {
    const plot = rectMeters(50, 45); // 2,250 m2
    const edges: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 30 },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];
    const res = evaluateFeasibility({
      plotRingLngLat: plot,
      edges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    assertEngineInvariants(res);
    expect(res.highRiseAllowed).toBe(true);
    expect(res.over10000Allowed).toBe(true);
    expect(res.envelopeMaxHeightM).toBeGreaterThan(23);
    expect(res.concepts.some((c) => c.overallPass)).toBe(true);
  });

  it('2. L-shaped concave plot preserves true outline, produces Concept C courtyard/L-wing', () => {
    const lShape = polyMeters([
      [0, 0],
      [60, 0],
      [60, 25],
      [28, 25],
      [28, 55],
      [0, 55],
    ]);
    const edges: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 30 },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
      { index: 4, role: 'neighbour', roadWidthM: 0 },
      { index: 5, role: 'neighbour', roadWidthM: 0 },
    ];
    const res = evaluateFeasibility({
      plotRingLngLat: lShape,
      edges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    assertEngineInvariants(res);
    expect(res.plotAreaSqm).toBeCloseTo(60 * 25 + 28 * 30, -1);
    expect(res.concepts.find((c) => c.id === 'C')?.available).toBe(true);
  });

  it('3. Triangle plot handles acute corners without self-intersection', () => {
    const tri = polyMeters([
      [0, 0],
      [70, 0],
      [35, 55],
    ]);
    const edges: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 16 },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
    ];
    const res = evaluateFeasibility({
      plotRingLngLat: tri,
      edges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    assertEngineInvariants(res);
    expect(res.allowedEnvelopeSlices.length).toBeGreaterThan(2);
  });

  it('4. Sliver plot falls back safely when 6 m high-rise setback would wipe out core', () => {
    // 10m x 55m = 550 m2 on a 30m road: 6m setbacks leave <0m width, so engine falls back to <23m regime (2m/3m)
    const sliver = rectMeters(55, 11);
    const edges: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 30 },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];
    const res = evaluateFeasibility({
      plotRingLngLat: sliver,
      edges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    assertEngineInvariants(res);
    expect(res.envelopeMaxHeightM).toBeLessThan(23);
  });

  it('5. Concave U-courtyard plot remains valid and generates Courtyard design', () => {
    const uShape = polyMeters([
      [0, 0],
      [70, 0],
      [70, 50],
      [50, 50],
      [50, 22],
      [20, 22],
      [20, 50],
      [0, 50],
    ]);
    const edges: PlotEdgeInput[] = Array.from({ length: 8 }, (_, idx) => ({
      index: idx,
      role: idx === 0 ? ('road' as const) : ('neighbour' as const),
      roadWidthM: idx === 0 ? 30 : 0,
    }));
    const res = evaluateFeasibility({
      plotRingLngLat: uShape,
      edges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    assertEngineInvariants(res);
    expect(res.concepts.find((c) => c.id === 'C')?.available).toBe(true);
  });

  it('6. Corner plot with unequal roads (30 m + 6 m) applies MR55 Clause 46 wider-road height plane', () => {
    const corner = rectMeters(45, 40);
    const singleNarrowEdges: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 6 },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];
    const cornerUnequalEdges: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 6 },
      { index: 1, role: 'road', roadWidthM: 30 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];
    const narrowOnly = evaluateFeasibility({
      plotRingLngLat: corner,
      edges: singleNarrowEdges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    const cornerRes = evaluateFeasibility({
      plotRingLngLat: corner,
      edges: cornerUnequalEdges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    assertEngineInvariants(narrowOnly);
    assertEngineInvariants(cornerRes);
    expect(cornerRes.envelopeMaxHeightM).toBeGreaterThan(narrowOnly.envelopeMaxHeightM);
    expect(
      cornerRes.ghostLayers.height_plane.constraints.some((c) => c.clause.includes('45/46'))
    ).toBe(true);
  });

  it('7 & 8. Monotonic road-width response: 6 m soi vs 12 m road vs 30 m road', () => {
    // 1,400 m2 plot: max FAR GFA = 7,000 m2 (<10,000), so 12m road reaches >=23m via slender tower
    const midPlot = rectMeters(40, 35);
    const makeMidRes = (w: number) =>
      evaluateFeasibility({
        plotRingLngLat: midPlot,
        edges: [
          { index: 0, role: 'road', roadWidthM: w },
          { index: 1, role: 'neighbour', roadWidthM: 0 },
          { index: 2, role: 'neighbour', roadWidthM: 0 },
          { index: 3, role: 'neighbour', roadWidthM: 0 },
        ],
        buildingTypeId: 'condo',
        rulesPack: plan2013,
        activeBonusIds: [],
      });

    const r6 = makeMidRes(6);
    const r12 = makeMidRes(12);
    assertEngineInvariants(r6);
    assertEngineInvariants(r12);

    // 6 m soi: strictly < 23 m & < 10,000 m2
    expect(r6.highRiseAllowed).toBe(false);
    expect(r6.envelopeMaxHeightM).toBeLessThan(23);
    expect(r6.envelopeCappedGfaSqm).toBeLessThan(10000);

    // 12 m road (outside 500 m BTS): high-rise >=23 m allowed, still <10,000 m2
    expect(r12.highRiseAllowed).toBe(true);
    expect(r12.over10000Allowed).toBe(false);
    expect(r12.envelopeMaxHeightM).toBeGreaterThanOrEqual(23);

    // Larger 2,750 m2 plot: 6 m soi caps <10,000 m2 while 30 m road unlocks >10,000 m2
    const bigPlot = rectMeters(55, 50);
    const makeBigRes = (w: number) =>
      evaluateFeasibility({
        plotRingLngLat: bigPlot,
        edges: [
          { index: 0, role: 'road', roadWidthM: w },
          { index: 1, role: 'neighbour', roadWidthM: 0 },
          { index: 2, role: 'neighbour', roadWidthM: 0 },
          { index: 3, role: 'neighbour', roadWidthM: 0 },
        ],
        buildingTypeId: 'condo',
        rulesPack: plan2013,
        activeBonusIds: [],
      });
    const big6 = makeBigRes(6);
    const big30 = makeBigRes(30);
    assertEngineInvariants(big6);
    assertEngineInvariants(big30);
    expect(big6.envelopeCappedGfaSqm).toBeLessThan(10000);
    expect(big30.over10000Allowed).toBe(true);
    expect(big30.envelopeCappedGfaSqm).toBeGreaterThan(big6.envelopeCappedGfaSqm);
  });

  it('9. Too-small plot (< 25 m²) returns valid=false gracefully without throwing', () => {
    const tiny = rectMeters(3, 4); // 12 m2
    const res = evaluateFeasibility({
      plotRingLngLat: tiny,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    expect(res.valid).toBe(false);
    expect(res.errorMessage).toBeDefined();
  });

  it('10. Self-intersecting bowtie plot is repaired and passes invariants', () => {
    const bowtie = polyMeters([
      [0, 0],
      [50, 50],
      [50, 0],
      [0, 50],
    ]);
    const res = evaluateFeasibility({
      plotRingLngLat: bowtie,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    expect(res.repairedFromSelfIntersection).toBe(true);
    assertEngineInvariants(res);
  });

  it('11. Rules pack switch (2013 -> 4th Draft + bonuses) updates FAR budget & OSR thresholds', () => {
    const plot = rectMeters(50, 45);
    const edges: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 30 },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];
    const station = [toLngLat([ORIGIN_UTM[0] + 100, ORIGIN_UTM[1] + 50])]; // within 500 m

    const r2013 = evaluateFeasibility({
      plotRingLngLat: plot,
      edges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: ['stormwater_retention'],
      stationsLngLat: station,
    });
    const rDraft4 = evaluateFeasibility({
      plotRingLngLat: plot,
      edges,
      buildingTypeId: 'condo',
      rulesPack: plan4thDraft,
      activeBonusIds: ['tod_transit_500m', 'stormwater_retention'],
      stationsLngLat: station,
    });

    assertEngineInvariants(r2013);
    assertEngineInvariants(rDraft4);
    expect(r2013.baseFar).toBe(5.0);
    expect(r2013.bonusFarPercent).toBe(20);
    expect(rDraft4.baseFar).toBe(5.5);
    expect(rDraft4.bonusFarPercent).toBe(25); // capped by Clause 95 at 25%
    expect(rDraft4.maxAllowedGfaSqm).toBeGreaterThan(r2013.maxAllowedGfaSqm);
  });

  it('12. No silent road invention: unmarked edges stay neighbours with explicit banner & <23m cap', () => {
    const plot = rectMeters(40, 35);
    const inferred = prefillEdgesFromOsm(plot, null);
    expect(inferred.every((e) => e.role === 'neighbour' && e.roadWidthM === 0)).toBe(true);

    const res = evaluateFeasibility({
      plotRingLngLat: plot,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    assertEngineInvariants(res);
    expect(res.edges.every((e) => e.role === 'neighbour')).toBe(true);
    expect(res.highRiseAllowed).toBe(false);
    expect(res.envelopeMaxHeightM).toBeLessThan(23);
    expect(res.validationWarnings.some((w) => /No road frontage selected - height capped below 23 m/i.test(w))).toBe(true);
    expect(res.concepts[0].checklist.find((c) => c.id === 'road_frontage')?.pass).toBe(false);
  });

  it('13. Through-lot Clause 45: < 60 m depth exempts narrow opposite road, > 60 m depth does not', () => {
    // 45 m deep through-lot (30 m front, 6 m back opposite) -> Clause 45 applies
    const shallowThrough = rectMeters(45, 45);
    const shallowRes = evaluateFeasibility({
      plotRingLngLat: shallowThrough,
      edges: [
        { index: 0, role: 'road', roadWidthM: 30 },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'road', roadWidthM: 6 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    assertEngineInvariants(shallowRes);
    expect(shallowRes.ghostLayers.height_plane.constraints.some((c) => c.clause.includes('45/46'))).toBe(true);
    expect(shallowRes.envelopeMaxHeightM).toBeGreaterThan(23);

    // 75 m deep through-lot (> 60 m apart) -> Clause 45 does NOT exempt the 6 m back road
    const deepThrough = rectMeters(45, 75);
    const deepRes = evaluateFeasibility({
      plotRingLngLat: deepThrough,
      edges: [
        { index: 0, role: 'road', roadWidthM: 30 },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'road', roadWidthM: 6 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    assertEngineInvariants(deepRes);
    expect(deepRes.ghostLayers.height_plane.constraints.some((c) => c.clause.includes('45/46'))).toBe(false);
  });

  it('14. L-shaped plot with two unequal corner roads honours 60 m along narrower road', () => {
    const lCorner = polyMeters([
      [0, 0],
      [75, 0],
      [75, 30],
      [35, 30],
      [35, 60],
      [0, 60],
    ]);
    const res = evaluateFeasibility({
      plotRingLngLat: lCorner,
      edges: [
        { index: 0, role: 'road', roadWidthM: 6 },  // 75 m long along bottom
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'neighbour', roadWidthM: 0 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
        { index: 4, role: 'neighbour', roadWidthM: 0 },
        { index: 5, role: 'road', roadWidthM: 30 }, // meets edge 0 at corner (0,0)
      ],
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    assertEngineInvariants(res);
    expect(res.ghostLayers.height_plane.constraints.some((c) => c.clause.includes('45/46'))).toBe(true);
    expect(res.concepts[0].checklist.find((c) => c.id === 'height_plane')?.pass).toBe(true);
  });

  it('15. OSR footprint union captures upper-floor cantilevers beyond floor 1', () => {
    const floor1Poly: UtmPolygon = [[[0, 0], [10, 0], [10, 10], [0, 10]]]; // 100 m2
    const floor2OverhangPoly: UtmPolygon = [[[0, 0], [20, 0], [20, 10], [0, 10]]]; // 200 m2 cantilever east
    const synthSlices: FloorSlice[] = [
      {
        floorNumber: 1,
        minHeightM: 0,
        heightM: 3.2,
        footprintAreaSqm: 100,
        cumulativeAreaSqm: 100,
        polygonsUtm: [floor1Poly],
        polygonsLngLat: [],
      },
      {
        floorNumber: 2,
        minHeightM: 3.2,
        heightM: 6.4,
        footprintAreaSqm: 200,
        cumulativeAreaSqm: 300,
        polygonsUtm: [floor2OverhangPoly],
        polygonsLngLat: [],
      },
    ];
    expect(computeProjectedFootprintUnionArea(synthSlices)).toBeCloseTo(200, 1);
  });

  it('16. Parking strategy toggle: basement vs podium (counted in FAR) & parking checklist', () => {
    const plot = rectMeters(50, 45);
    const edges: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 30 },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];
    const rBase = evaluateFeasibility({
      plotRingLngLat: plot,
      edges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
      parkingStrategy: 'basement',
    });
    const rPodium = evaluateFeasibility({
      plotRingLngLat: plot,
      edges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
      parkingStrategy: 'podium',
    });
    assertEngineInvariants(rBase);
    assertEngineInvariants(rPodium);
    expect(rBase.concepts[1].basementLevelsCount).toBeGreaterThan(0);
    expect(rPodium.concepts[1].parkingFloorsCount).toBeGreaterThan(0);
    expect(rBase.concepts[1].checklist.find((c) => c.id === 'parking')?.pass).toBe(true);
    expect(rPodium.concepts[1].checklist.find((c) => c.id === 'parking')?.pass).toBe(true);
  });

  it('17. Phase 2 Multi-Type: Condo vs Office vs Hotel vs Mixed-Use obey type-specific rules, heights, and parking', () => {
    // 2,500 m2 parcel on 12 m road OUTSIDE 500 m BTS radius:
    // - Condo: <= 9,999.9 m2, 3.2 m/F, 1/120 m2 parking
    // - Office (2013): capped <= 1,000 m2 because road < 16 m & outside 500 m BTS (MR56 Cl. 14(13))!
    // - Hotel (2013): capped <= 50 keys (~2,500 m2) because road < 16 m & outside 500 m BTS!
    const plot12m = rectMeters(50, 50);
    const edges12m: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 12 },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];
    const farStation = [toLngLat([ORIGIN_UTM[0] + 1500, ORIGIN_UTM[1] + 1500])];

    const rCondo12 = evaluateFeasibility({
      plotRingLngLat: plot12m,
      edges: edges12m,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
      stationsLngLat: farStation,
    });
    const rOffice12 = evaluateFeasibility({
      plotRingLngLat: plot12m,
      edges: edges12m,
      buildingTypeId: 'office',
      rulesPack: plan2013,
      activeBonusIds: [],
      stationsLngLat: farStation,
    });
    const rHotel12 = evaluateFeasibility({
      plotRingLngLat: plot12m,
      edges: edges12m,
      buildingTypeId: 'hotel',
      rulesPack: plan2013,
      activeBonusIds: [],
      stationsLngLat: farStation,
    });
    assertEngineInvariants(rCondo12);
    assertEngineInvariants(rOffice12);
    assertEngineInvariants(rHotel12);

    expect(rOffice12.maxAllowedGfaSqm).toBeLessThanOrEqual(1000);
    expect(rCondo12.maxAllowedGfaSqm).toBeGreaterThan(rOffice12.maxAllowedGfaSqm);
    expect(rHotel12.maxAllowedGfaSqm).toBeLessThan(rCondo12.maxAllowedGfaSqm);

    // On 30 m road near BTS: compare 2013 Office (strict <= 10,000 m2) vs 4th Draft Office (>10,000 unlocked) & Mixed-Use
    const edges30m: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 30 },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];
    const nearStation = [toLngLat([ORIGIN_UTM[0] + 100, ORIGIN_UTM[1] + 100])];
    const rOffice2013 = evaluateFeasibility({
      plotRingLngLat: plot12m,
      edges: edges30m,
      buildingTypeId: 'office',
      rulesPack: plan2013,
      activeBonusIds: [],
      stationsLngLat: nearStation,
    });
    const rOfficeDraft4 = evaluateFeasibility({
      plotRingLngLat: plot12m,
      edges: edges30m,
      buildingTypeId: 'office',
      rulesPack: plan4thDraft,
      activeBonusIds: [],
      stationsLngLat: nearStation,
    });
    const rMixed2013 = evaluateFeasibility({
      plotRingLngLat: plot12m,
      edges: edges30m,
      buildingTypeId: 'mixed_use',
      rulesPack: plan2013,
      activeBonusIds: [],
      stationsLngLat: nearStation,
    });
    const rCondo2013 = evaluateFeasibility({
      plotRingLngLat: plot12m,
      edges: edges30m,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
      stationsLngLat: nearStation,
    });

    assertEngineInvariants(rOffice2013);
    assertEngineInvariants(rOfficeDraft4);
    assertEngineInvariants(rMixed2013);
    expect(rOffice2013.maxAllowedGfaSqm).toBe(10000);
    expect(rOfficeDraft4.maxAllowedGfaSqm).toBeGreaterThan(10000);
    // Office requires 1/60 m2 parking vs Condo 1/120 m2
    expect(rOffice2013.concepts[1].parkingSpacesRequired).toBeGreaterThan(
      rCondo2013.concepts[1].parkingSpacesRequired
    );
    // Mixed-use podium floor height (3.8m) makes 3F podium height 11.4m vs Condo 9.6m
    expect(rMixed2013.allowedEnvelopeSlices[2].heightM).toBeCloseTo(11.4, 1);
    expect(rCondo2013.allowedEnvelopeSlices[2].heightM).toBeCloseTo(9.6, 1);
  });

  it('18. Phase 3 Zone split & strict boundary: 4th Draft East (ย.10-5) vs West (ย.9-26) & outside-zone disable', () => {
    const zoneFC = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'public/data/zone.geojson'), 'utf8')
    ) as FeatureCollection<Polygon>;

    // East of Sukhumvit Rd near Bang Chak -> selects ย.10-5 (FAR 5.5)
    const eastPlot = rectMeters(45, 45, 50, 0);
    const eastRes = evaluateFeasibility({
      plotRingLngLat: eastPlot,
      edges: [
        { index: 0, role: 'road', roadWidthM: 30 },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'neighbour', roadWidthM: 0 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      buildingTypeId: 'condo',
      rulesPack: plan4thDraft,
      rulesPackWest: plan4thDraftWest,
      activeBonusIds: [],
      zoneFeatures: zoneFC.features,
    });
    assertEngineInvariants(eastRes);
    expect(eastRes.activeZoneCode).toBe('ย.10-5');
    expect(eastRes.baseFar).toBe(5.5);

    // West of Sukhumvit Rd inside Phra Khanong (around [100.600, 13.694]) -> selects ย.9-26 (FAR 5.0)
    const westPlot = [
      toLngLat([672980, 1514500]),
      toLngLat([673025, 1514500]),
      toLngLat([673025, 1514545]),
      toLngLat([672980, 1514545]),
    ];
    const westRes = evaluateFeasibility({
      plotRingLngLat: westPlot,
      edges: [
        { index: 0, role: 'road', roadWidthM: 12 },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'neighbour', roadWidthM: 0 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      buildingTypeId: 'condo',
      rulesPack: plan4thDraft,
      rulesPackWest: plan4thDraftWest,
      activeBonusIds: [],
      zoneFeatures: zoneFC.features,
    });
    assertEngineInvariants(westRes);
    expect(westRes.activeZoneCode).toBe('ย.9-26');
    expect(westRes.baseFar).toBe(5.0);

    // Far outside modelled zones (west across Expressway) -> valid=false, results disabled cleanly
    const outsidePlot = [
      toLngLat([671000, 1514500]),
      toLngLat([671045, 1514500]),
      toLngLat([671045, 1514545]),
      toLngLat([671000, 1514545]),
    ];
    const outRes = evaluateFeasibility({
      plotRingLngLat: outsidePlot,
      edges: [
        { index: 0, role: 'road', roadWidthM: 30 },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'neighbour', roadWidthM: 0 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      buildingTypeId: 'condo',
      rulesPack: plan4thDraft,
      rulesPackWest: plan4thDraftWest,
      activeBonusIds: [],
      zoneFeatures: zoneFC.features,
    });
    expect(outRes.valid).toBe(false);
    expect(outRes.outsideZone).toBe(true);
    expect(outRes.errorMessage).toMatch(/outside modelled Phra Khanong zones/i);
  });

  it('18. Phase 4: Per-floor use types, net/core/units reconciliation & failing checklist fixHint', () => {
    const res = evaluateFeasibility({
      plotRingLngLat: rectMeters(45, 45),
      edges: [
        { index: 0, role: 'road', roadWidthM: 30 },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'neighbour', roadWidthM: 0 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      buildingTypeId: 'mixed_use',
      rulesPack: plan2013,
      activeBonusIds: [],
      parkingStrategy: 'podium',
    });
    assertEngineInvariants(res);
    const conceptB = res.concepts.find((c) => c.id === 'B')!;
    expect(conceptB.slices.some((s) => s.useType === 'Parking')).toBe(true);
    expect(conceptB.slices.some((s) => s.useType === 'Retail / Podium' || s.useType === 'Residential')).toBe(true);
    expect(conceptB.netSaleableAreaSqm).toBeGreaterThan(0);
    expect(conceptB.coreAreaSqm).toBeGreaterThan(0);
    expect(conceptB.estimatedUnitCount).toBeGreaterThan(0);

    // No-road scenario guarantees road_frontage fails with actionable fixHint
    const noRoad = evaluateFeasibility({
      plotRingLngLat: rectMeters(35, 35),
      edges: [
        { index: 0, role: 'neighbour', roadWidthM: 0 },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'neighbour', roadWidthM: 0 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    const rfItem = noRoad.concepts[0].checklist.find((c) => c.id === 'road_frontage')!;
    expect(rfItem.pass).toBe(false);
    expect(rfItem.fixHint).toMatch(/Edge Editor/i);
  });

  it('19. Phase 5: Adversarial inputs (duplicate/collinear vertices, <20 m² plot, huge straddling parcel)', () => {
    // a) Near-duplicate and strictly collinear midpoint along bottom road edge
    const dupCollinearRing = polyMeters([
      [0, 0],
      [0.05, 0], // near-duplicate (<0.2m) stripped cleanly
      [20, 0], // strictly collinear midpoint
      [40, 0],
      [40, 40],
      [0, 40],
    ]);
    const colRes = evaluateFeasibility({
      plotRingLngLat: dupCollinearRing,
      edges: [
        { index: 0, role: 'road', roadWidthM: 18 },
        { index: 1, role: 'road', roadWidthM: 18 },
        { index: 2, role: 'road', roadWidthM: 18 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
        { index: 4, role: 'neighbour', roadWidthM: 0 },
        { index: 5, role: 'neighbour', roadWidthM: 0 },
      ],
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    assertEngineInvariants(colRes);

    // b) Sub-20 m² plot rejected gracefully with valid=false
    const tinyRes = evaluateFeasibility({
      plotRingLngLat: rectMeters(4, 4),
      edges: [
        { index: 0, role: 'road', roadWidthM: 10 },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'neighbour', roadWidthM: 0 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    expect(tinyRes.valid).toBe(false);
    expect(tinyRes.errorMessage).toMatch(/below minimum feasible parcel threshold/i);

    // c) Huge plot straddling Sukhumvit Rd boundary between ย.10-5 East and ย.9-26 West under 4th Draft
    const fs = require('node:fs') as typeof import('node:fs');
    const path = require('node:path') as typeof import('node:path');
    const zoneFC = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'public/data/zone.geojson'), 'utf-8')
    ) as FeatureCollection<Polygon>;

    const straddleRing: [number, number][] = [
      [100.6052, 13.6953],
      [100.6066, 13.6953],
      [100.6066, 13.6963],
      [100.6052, 13.6963],
    ];
    const straddleRes = evaluateFeasibility({
      plotRingLngLat: straddleRing,
      edges: [
        { index: 0, role: 'road', roadWidthM: 30 },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'neighbour', roadWidthM: 0 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      buildingTypeId: 'condo',
      rulesPack: plan4thDraft,
      rulesPackWest: plan4thDraftWest,
      activeBonusIds: [],
      zoneFeatures: zoneFC.features,
    });
    assertEngineInvariants(straddleRes);
    expect(straddleRes.straddlingZone).toBe(true);
    expect(straddleRes.validationWarnings.some((w) => /straddles/i.test(w))).toBe(true);
  });

  it('20. Phase 2: Input sanity guards (huge, >50k hard stop, 2x80m sliver, no-road mark nearest, outer/east-west straddle, 4 collinear, duplicates)', () => {
    // 1. Huge plot: 25,000 m² triggers soft warning; > 50,000 m² triggers hard stop
    const warnHuge = evaluateFeasibility({
      plotRingLngLat: rectMeters(160, 160), // 25,600 m²
      edges: [
        { index: 0, role: 'road', roadWidthM: 30 },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'neighbour', roadWidthM: 0 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    assertEngineInvariants(warnHuge);
    expect(warnHuge.validationWarnings.some((w) => /Large plot/i.test(w))).toBe(true);

    const stopHuge = evaluateFeasibility({
      plotRingLngLat: rectMeters(240, 240), // 57,600 m² > 50,000
      edges: [{ index: 0, role: 'road', roadWidthM: 30 }],
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    expect(stopHuge.valid).toBe(false);
    expect(stopHuge.errorMessage).toMatch(/50,000/);

    // 2. 2x80 m sliver: valid=true, sliver warning + explicit infeasibleReason (never blank/silent)
    const sliverRes = evaluateFeasibility({
      plotRingLngLat: rectMeters(80, 2),
      edges: [
        { index: 0, role: 'road', roadWidthM: 12 },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'neighbour', roadWidthM: 0 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    expect(sliverRes.valid).toBe(true);
    expect(sliverRes.validationWarnings.some((w) => /sliver/i.test(w))).toBe(true);
    expect(sliverRes.infeasibleReason).toMatch(/setbacks consumed/i);
    expect(sliverRes.concepts.every((c) => !c.available)).toBe(true);

    // 3. No-road state + one-click findNearestRoadEdgeMatch
    const noRoadRes = evaluateFeasibility({
      plotRingLngLat: rectMeters(40, 40),
      edges: [
        { index: 0, role: 'neighbour', roadWidthM: 0 },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'neighbour', roadWidthM: 0 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    expect(noRoadRes.noRoadFrontage).toBe(true);
    const roadsFC = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'public/data/roads.geojson'), 'utf-8')
    ) as FeatureCollection<LineString>;
    const nearest = findNearestRoadEdgeMatch(
      [
        toLngLat([673634, 1514915]),
        toLngLat([673674, 1514915]),
        toLngLat([673674, 1514955]),
        toLngLat([673634, 1514955]),
      ],
      roadsFC
    );
    expect(nearest.role).toBe('road');
    expect(nearest.roadWidthM).toBeGreaterThanOrEqual(4);

    // 4. Outer boundary straddle vs East/West 4th Draft split
    const zoneFC = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'public/data/zone.geojson'), 'utf-8')
    ) as FeatureCollection<Polygon>;
    const outerStraddle = evaluateFeasibility({
      plotRingLngLat: [
        [100.6175, 13.6945],
        [100.6194, 13.6945],
        [100.6194, 13.6955],
        [100.6175, 13.6955], // centroid ~100.61845 inside zone ย.10-5, east edge crosses outside
      ],
      edges: [{ index: 0, role: 'road', roadWidthM: 12 }],
      buildingTypeId: 'condo',
      rulesPack: plan4thDraft,
      rulesPackWest: plan4thDraftWest,
      activeBonusIds: [],
      zoneFeatures: zoneFC.features,
    });
    expect(outerStraddle.valid).toBe(true);
    expect(outerStraddle.straddlingZone).toBe(true);

    // East/West split: centroid west of centerline [100.6059, 13.6958] -> selects ย.9-26 (FAR 5.0)
    const ewWestBias = evaluateFeasibility({
      plotRingLngLat: [
        [100.6048, 13.6953],
        [100.6062, 13.6953],
        [100.6062, 13.6961],
        [100.6048, 13.6961],
      ],
      edges: [{ index: 0, role: 'road', roadWidthM: 30 }],
      buildingTypeId: 'condo',
      rulesPack: plan4thDraft,
      rulesPackWest: plan4thDraftWest,
      activeBonusIds: [],
      zoneFeatures: zoneFC.features,
    });
    expect(ewWestBias.valid).toBe(true);
    expect(ewWestBias.straddlingZone).toBe(true);
    expect(ewWestBias.activeZoneCode).toBe('ย.9-26');
    expect(ewWestBias.baseFar).toBe(5.0);

    // 5. 4 vertices all collinear (degenerate zero area) & duplicate points along valid poly
    const all4Collinear = evaluateFeasibility({
      plotRingLngLat: polyMeters([
        [0, 0],
        [10, 0],
        [20, 0],
        [30, 0],
      ]),
      edges: [{ index: 0, role: 'road', roadWidthM: 12 }],
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    expect(all4Collinear.valid).toBe(false);

    const dupVerticesRes = evaluateFeasibility({
      plotRingLngLat: polyMeters([
        [0, 0],
        [0, 0],
        [40, 0],
        [40, 0.05],
        [40, 40],
        [0, 40],
      ]),
      edges: [{ index: 0, role: 'road', roadWidthM: 18 }],
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    assertEngineInvariants(dupVerticesRes);
  });

  it('21. Phase 3/B: verifyPackQuotes validates strict Tier-1 text, values, Thai-numeral quotes & clause refs, failing on all mutations', () => {
    const res = verifyPackQuotes(
      ['rules/plan2013.json', 'rules/plan4thDraft.json', 'rules/plan4thDraftWest.json'],
      path.resolve(process.cwd(), 'data-sources'),
      false
    );
    expect(res.checkedVerified).toBe(141);
    expect(res.tier1Passes).toBe(141);
    expect(res.warnings).toHaveLength(0);
    expect(res.failures).toHaveLength(0);

    // Self-test 1: mutate a verified rule numeric value in memory -> must fail even with valid verbatim Thai quote
    const tmpValFile = path.join(os.tmpdir(), `tampered-val-${Date.now()}.json`);
    const sampleVal = JSON.parse(fs.readFileSync('rules/plan2013.json', 'utf8'));
    sampleVal.rules.farBase.value = 9.0; // real quote states ๕ : ๑ (5)
    fs.writeFileSync(tmpValFile, JSON.stringify(sampleVal, null, 2), 'utf8');
    try {
      const valFailRun = verifyPackQuotes([tmpValFile], path.resolve(process.cwd(), 'data-sources'), false);
      expect(valFailRun.failures.length).toBeGreaterThanOrEqual(1);
      expect(valFailRun.failures.some((f) => f.rulePath === 'rules.farBase' && /Rule value 9/.test(f.reason))).toBe(true);
    } finally {
      if (fs.existsSync(tmpValFile)) fs.unlinkSync(tmpValFile);
    }

    // Self-test 2: mutate a Thai-numeral quote -> must fail text &/or value match
    const tmpThaiNumFile = path.join(os.tmpdir(), `tampered-thainum-${Date.now()}.json`);
    const sampleThaiNum = JSON.parse(fs.readFileSync('rules/plan2013.json', 'utf8'));
    sampleThaiNum.rules.farBase.thaiExcerpt = sampleThaiNum.rules.farBase.thaiExcerpt.replace('๕', '๙');
    fs.writeFileSync(tmpThaiNumFile, JSON.stringify(sampleThaiNum, null, 2), 'utf8');
    try {
      const tnFailRun = verifyPackQuotes([tmpThaiNumFile], path.resolve(process.cwd(), 'data-sources'), false);
      expect(tnFailRun.failures.length).toBeGreaterThanOrEqual(1);
      expect(tnFailRun.failures.some((f) => f.rulePath === 'rules.farBase')).toBe(true);
    } finally {
      if (fs.existsSync(tmpThaiNumFile)) fs.unlinkSync(tmpThaiNumFile);
    }

    // Self-test 3: mutate a clause reference -> must fail clause verification
    const tmpClauseFile = path.join(os.tmpdir(), `tampered-clause-${Date.now()}.json`);
    const sampleClause = JSON.parse(fs.readFileSync('rules/plan2013.json', 'utf8'));
    sampleClause.rules.farBase.source.clause = 'ข้อ ๙๙';
    fs.writeFileSync(tmpClauseFile, JSON.stringify(sampleClause, null, 2), 'utf8');
    try {
      const clFailRun = verifyPackQuotes([tmpClauseFile], path.resolve(process.cwd(), 'data-sources'), false);
      expect(clFailRun.failures.length).toBeGreaterThanOrEqual(1);
      expect(
        clFailRun.failures.some(
          (f) => f.rulePath === 'rules.farBase' && /Clause reference/i.test(f.reason)
        )
      ).toBe(true);
    } finally {
      if (fs.existsSync(tmpClauseFile)) fs.unlinkSync(tmpClauseFile);
    }

    // Self-test 4: tamper excerpt and verify autoDowngrade flips it to unverified under --fix
    const tmpFile = path.join(os.tmpdir(), `tampered-pack-${Date.now()}.json`);
    const sample = JSON.parse(fs.readFileSync('rules/plan2013.json', 'utf8'));
    sample.rules.farBase.thaiExcerpt = 'ข้อความปลอมที่ไม่มีอยู่ในกฎหมายจริง';
    fs.writeFileSync(tmpFile, JSON.stringify(sample, null, 2), 'utf8');
    try {
      const failRun = verifyPackQuotes([tmpFile], path.resolve(process.cwd(), 'data-sources'), true);
      expect(failRun.failures.length).toBeGreaterThanOrEqual(1);
      expect(failRun.downgraded).toBeGreaterThanOrEqual(1);
      const updated = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
      expect(updated.rules.farBase.status).toBe('unverified');
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });

  it('22. Phase 4: site.geojson & roads.geojson have real 2.5D height coverage, continuous residuals, deduped footprints, and width provenance', () => {
    const site = JSON.parse(fs.readFileSync('public/data/site.geojson', 'utf8'));
    const roads = JSON.parse(fs.readFileSync('public/data/roads.geojson', 'utf8'));
    expect(site.features.length).toBeGreaterThan(8000);

    const bySource: Record<string, number> = {};
    const heuristicHeights: number[] = [];
    for (const f of site.features) {
      const p = f.properties;
      bySource[p.heightSource] = (bySource[p.heightSource] ?? 0) + 1;
      expect(typeof p.height).toBe('number');
      expect(Number.isFinite(p.height)).toBe(true);
      expect(p.height).toBeGreaterThan(1.0);
      if (p.heightSource === 'heuristic_continuous') {
        heuristicHeights.push(p.height);
      }
    }
    const realCount =
      (bySource['google_25d_temporal'] ?? 0) +
      (bySource['osm_height'] ?? 0) +
      (bySource['levels_x_3m'] ?? 0) +
      (bySource['overture_height'] ?? 0) +
      (bySource['overture_floors_x_3m'] ?? 0);
    expect(realCount / site.features.length).toBeGreaterThanOrEqual(0.95);
    // Ensure remaining heuristic heights are continuous (not purely 3m integer steps)
    if (heuristicHeights.length > 10) {
      const nonMultipleOf3 = heuristicHeights.filter((h) => Math.abs(h % 3) > 0.05);
      expect(nonMultipleOf3.length).toBeGreaterThan(heuristicHeights.length * 0.5);
    }

    // Verify roads.geojson carries widthVerified and explicit widthSource including official BMA GIS layers
    expect(roads.features.length).toBeGreaterThan(1000);
    let bmaOfficialCount = 0;
    for (const f of roads.features) {
      const p = f.properties;
      expect(typeof p.widthSource).toBe('string');
      expect(typeof p.widthVerified).toBe('boolean');
      expect(p.width).toBeGreaterThan(0);
      if (p.widthSource === 'bma_dpw_official' || p.widthSource === 'bma_district_official') {
        expect(p.widthVerified).toBe(true);
        bmaOfficialCount++;
      } else if (!p.widthVerified) {
        expect(typeof p.uncertaintyM).toBe('number');
        expect(p.uncertaintyM).toBeGreaterThan(0);
      }
    }
    expect(bmaOfficialCount).toBeGreaterThanOrEqual(100);

    // Task D.4: Verify ground-truth BMA road calibration file exists & has valid MAE/p90 metrics
    expect(fs.existsSync('public/data/road-calibration.json')).toBe(true);
    const cal = JSON.parse(fs.readFileSync('public/data/road-calibration.json', 'utf8'));
    expect(cal.groundTruthSegmentsCount).toBeGreaterThanOrEqual(100);
    expect(Number.isFinite(cal.overall.maeM)).toBe(true);
    expect(cal.overall.p90ErrorM).toBeGreaterThanOrEqual(cal.overall.maeM);
    expect(Object.keys(cal.byMethod).length).toBeGreaterThanOrEqual(3);
    expect(Object.keys(cal.byHighwayClass).length).toBeGreaterThanOrEqual(3);
  });

  it('23. Phase 5: Estimated road width dependency flags & evaluateRoadWidthSensitivity gate flips', () => {
    const plotRing = polyMeters([
      [0, 0],
      [60, 0],
      [60, 50],
      [0, 50],
    ]);
    const estInput = {
      plotRingLngLat: plotRing,
      edges: [
        {
          index: 0,
          role: 'road' as const,
          roadWidthM: 6,
          osmEstimated: true,
          widthSourceNote: 'Corridor building span (unverified)',
        },
        { index: 1, role: 'neighbour' as const, roadWidthM: 0 },
        { index: 2, role: 'neighbour' as const, roadWidthM: 0 },
        { index: 3, role: 'neighbour' as const, roadWidthM: 0 },
      ],
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    };
    const estRes = evaluateFeasibility(estInput);
    expect(estRes.valid).toBe(true);
    expect(estRes.dependsOnEstimatedRoadWidth).toBe(true);
    expect(estRes.estimatedRoadEdgesAffecting).toEqual([0]);

    const sens = evaluateRoadWidthSensitivity(estInput, 0, [6, 8, 10, 12, 18, 30]);
    expect(sens).toHaveLength(6);
    const r6 = sens.find((r) => r.widthM === 6)!;
    const r10 = sens.find((r) => r.widthM === 10)!;
    const r30 = sens.find((r) => r.widthM === 30)!;
    expect(r6.highRiseAllowed).toBe(false);
    expect(r10.highRiseAllowed).toBe(true);
    expect(r10.flippedGates.some((g) => /High-rise/i.test(g))).toBe(true);
    expect(r30.over10000Allowed).toBe(true);
    expect(r30.maxGfaSqm).toBeGreaterThan(r10.maxGfaSqm);

    // User-surveyed width (osmEstimated: false) clears dependency flag (same width cache key must not mask!)
    const verifiedRes = evaluateFeasibility({
      ...estInput,
      edges: estInput.edges.map((e, i) => (i === 0 ? { ...e, osmEstimated: false } : e)),
    });
    expect(verifiedRes.dependsOnEstimatedRoadWidth).toBe(false);
    expect(verifiedRes.estimatedRoadEdgesAffecting).toEqual([]);
  });

  it('24. Task C: Hard-gate infeasibility across no-road, short frontage (<12 m), and narrow road (<10 m) plots', () => {
    // 1. No-road plot -> infeasible=true on result & all concepts with explicit reasons
    const rect40x40 = rectMeters(40, 40);
    const noRoad = evaluateFeasibility({
      plotRingLngLat: rect40x40,
      edges: [0, 1, 2, 3].map((i) => ({ index: i, role: 'neighbour' as const, roadWidthM: 0 })),
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    expect(noRoad.valid).toBe(true);
    expect(noRoad.noRoadFrontage).toBe(true);
    expect(noRoad.infeasible).toBe(true);
    expect(noRoad.infeasibleReasons.some((r) => /road frontage/i.test(r))).toBe(true);
    for (const c of noRoad.concepts) {
      expect(c.infeasible).toBe(true);
      expect(c.infeasibleReasons.some((r) => /road/i.test(r))).toBe(true);
    }

    // 2. Short frontage (< 12 m on 30 m road): blocks high-rise (highRiseAllowed=false), checklists note 12 m min
    const shortFront10m = rectMeters(10, 50);
    const rShort10 = evaluateFeasibility({
      plotRingLngLat: shortFront10m,
      edges: [
        { index: 0, role: 'road', roadWidthM: 30, osmEstimated: false },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'neighbour', roadWidthM: 0 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    expect(rShort10.highRiseAllowed).toBe(false);
    expect(rShort10.heightCapReason).toMatch(/12\.0 m|12 m frontage/i);

    // 3.5 m ultra-short frontage pinched by perimeter setbacks -> infeasible=true on result & concepts
    const shortFrontThin = rectMeters(3.5, 50);
    const rShort5 = evaluateFeasibility({
      plotRingLngLat: shortFrontThin,
      edges: [
        { index: 0, role: 'road', roadWidthM: 30, osmEstimated: false },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'neighbour', roadWidthM: 0 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    expect(rShort5.infeasible).toBe(true);
    expect(rShort5.infeasibleReasons.length).toBeGreaterThan(0);

    // Direct MR33 short-frontage gate check on <12 m frontage >= 23 m building height
    const ctxShortFront = resolveRegulationContext(
      500,
      shortFront10m,
      ringToUtm(shortFront10m),
      plan2013,
      [],
      [
        { index: 0, role: 'road', roadWidthM: 30 },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'neighbour', roadWidthM: 0 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      [],
      [],
      'condo'
    );
    const shortFrontProbe = buildChecklist(
      [
        {
          floorNumber: 1,
          minHeightM: 0,
          heightM: 25.0,
          footprintAreaSqm: 150,
          cumulativeAreaSqm: 150,
          polygonsUtm: [[[[673853, 1514906], [673857, 1514906], [673857, 1514944], [673853, 1514944]]]],
          polygonsLngLat: [],
        },
      ],
      150,
      25.0,
      500,
      ctxShortFront,
      plan2013,
      'basement',
      5,
      2
    );
    const shortHr = shortFrontProbe.checklist.find((i) => i.id === 'high_rise_road_gate')!;
    expect(shortHr.pass).toBe(false);
    expect(shortHr.reason).toMatch(/Short road frontage/i);

    // 3. Narrow road (< 10 m) trying high-rise height (>= 23 m) fails hard gate
    const ctx6m = resolveRegulationContext(
      1600,
      rect40x40,
      ringToUtm(rect40x40),
      plan2013,
      [],
      [
        { index: 0, role: 'road', roadWidthM: 6 },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'neighbour', roadWidthM: 0 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      [],
      [],
      'condo'
    );
    const highRiseProbe = buildChecklist(
      [
        {
          floorNumber: 1,
          minHeightM: 0,
          heightM: 25.0,
          footprintAreaSqm: 200,
          cumulativeAreaSqm: 200,
          polygonsUtm: [[[[673860, 1514910], [673880, 1514910], [673880, 1514920], [673860, 1514920]]]],
          polygonsLngLat: [],
        },
      ],
      200,
      25.0,
      1600,
      ctx6m,
      plan2013,
      'basement',
      10,
      2
    );
    const hrGate = highRiseProbe.checklist.find((i) => i.id === 'high_rise_road_gate')!;
    const htCap = highRiseProbe.checklist.find((i) => i.id === 'height_cap')!;
    expect(hrGate.pass).toBe(false);
    expect(htCap.pass).toBe(false);
    expect(hrGate.reason).toMatch(/Narrow road/i);
  });

  it('25. Task D: Multi-level basement + automatic podium parking fallback on 40x50 m across 4 types & impossible tiny plot', () => {
    const plot40x50 = rectMeters(40, 50); // 2,000 m2
    const edges30m: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 30, osmEstimated: false },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];
    const nearBts = [toLngLat([ORIGIN_UTM[0] + 100, ORIGIN_UTM[1] + 50])];

    for (const bt of ['condo', 'office', 'hotel', 'mixed_use'] as const) {
      const res = evaluateFeasibility({
        plotRingLngLat: plot40x50,
        edges: edges30m,
        buildingTypeId: bt,
        rulesPack: plan4thDraft, // allows high GFA Office (11,000 m2 -> >150 stalls on 40x50!)
        activeBonusIds: [],
        parkingStrategy: 'basement',
        stationsLngLat: nearBts,
      });
      assertEngineInvariants(res);
      const anyPassingParking = res.concepts.some(
        (c) => c.available && c.checklist.find((i) => i.id === 'parking')?.pass
      );
      expect(anyPassingParking).toBe(true);
      if (bt === 'office') {
        // Office on 40x50 exceeds 5 basements (~150 bays) on Concept A/B and succeeds via podium fallback!
        const cB = res.concepts.find((c) => c.id === 'B')!;
        expect(cB.parkingSpacesProvided).toBeGreaterThanOrEqual(cB.parkingSpacesRequired);
        if (cB.usedPodiumFallback) {
          expect(cB.basementLevelsCount).toBe(plan4thDraft.rules.maxBasementParkingLevels?.value ?? 5);
          expect(cB.parkingFloorsCount).toBeGreaterThan(0);
          expect(cB.slices[0]!.useType).toBe('Parking');
        }
      }
    }

    // Genuinely impossible tiny plot for full parking: tiny narrow lot on 30m road where 12x40m yields <140 m2 pocket & high GFA?
    // Even cleaner: check buildChecklist / concept with maxBasementParkingLevels = 1 & maxPodiumParkingFloors = 1 on office 40x50
    const tinyCapPack = structuredClone(plan4thDraft);
    tinyCapPack.rules.maxBasementParkingLevels!.value = 1;
    tinyCapPack.rules.maxPodiumParkingFloors!.value = 1;
    const impossiblePkg = evaluateFeasibility({
      plotRingLngLat: plot40x50,
      edges: edges30m,
      buildingTypeId: 'office',
      rulesPack: tinyCapPack,
      activeBonusIds: [],
      parkingStrategy: 'basement',
      stationsLngLat: nearBts,
    });
    const officePkgCheck = impossiblePkg.concepts[0]!.checklist.find((i) => i.id === 'parking')!;
    expect(officePkgCheck.pass).toBe(false);
    expect(officePkgCheck.reason).toMatch(/Exhausted all allowed strategies/i);
    expect(impossiblePkg.concepts[0]!.parkingStrategiesTried?.length).toBeGreaterThanOrEqual(2);
  });

  it('26. Task C: Setback band whole_building vs per_wall consistent across rectangle, L-shape & corner plots', () => {
    const rect20x30 = rectMeters(20, 30);
    const lShape = polyMeters([
      [0, 0],
      [26, 0],
      [26, 12],
      [14, 12],
      [14, 24],
      [0, 24],
    ]);
    const corner22x26 = rectMeters(22, 26);

    const rectEdges8m: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 8, confirmedWidth: true },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];
    const lEdges8m: PlotEdgeInput[] = lShape.map((_, idx) =>
      idx === 0 ? { index: idx, role: 'road', roadWidthM: 8, confirmedWidth: true } : { index: idx, role: 'neighbour', roadWidthM: 0 }
    );
    const cornerEdges: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 8, confirmedWidth: true },
      { index: 1, role: 'road', roadWidthM: 8, confirmedWidth: true },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];

    for (const [label, ring, edges] of [
      ['rect', rect20x30, rectEdges8m],
      ['L-shape', lShape, lEdges8m],
      ['corner', corner22x26, cornerEdges],
    ] as const) {
      const whole = evaluateFeasibility({
        plotRingLngLat: ring,
        edges,
        buildingTypeId: 'condo',
        rulesPack: plan2013,
        activeBonusIds: [],
        setbackBandMode: 'whole_building',
      });
      const perWall = evaluateFeasibility({
        plotRingLngLat: ring,
        edges,
        buildingTypeId: 'condo',
        rulesPack: plan2013,
        activeBonusIds: [],
        setbackBandMode: 'per_wall',
      });
      assertEngineInvariants(whole);
      expect(perWall.valid, `${label} perWall valid`).toBe(true);
      expect(whole.setbackBandMode).toBe('whole_building');
      expect(perWall.setbackBandMode).toBe('per_wall');
      expect(perWall.envelopeCappedGfaSqm).toBeGreaterThanOrEqual(whole.envelopeCappedGfaSqm - 0.1);
      // Verify per-wall envelope + concept setback checklist stay consistent with per_wall mode
      const sbPassPerWall = perWall.concepts
        .filter((c) => c.available)
        .every((c) => c.checklist.find((ck) => ck.id === 'setbacks')?.pass === true);
      expect(sbPassPerWall, `${label} per-wall checklist setback consistency`).toBe(true);
      expect(whole.setbackConflictDelta).toBeDefined();
      expect(whole.setbackConflictDelta!.perWallMaxGfaSqm).toBeCloseTo(perWall.envelopeCappedGfaSqm, 0);
    }
  });

  it('27. Task E: Assumptions overrides recompute live and crossing 60 m² flips BMA 2544 Clause 83(3) parking bracket', () => {
    const plot40x50 = rectMeters(40, 50);
    const edges: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 30, osmEstimated: false },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];
    const nearBts = [toLngLat([ORIGIN_UTM[0] + 50, ORIGIN_UTM[1] + 50])];

    const smallUnits = evaluateFeasibility({
      plotRingLngLat: plot40x50,
      edges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
      stationsLngLat: nearBts,
      assumptionOverrides: { avgCondoUnitSizeSqm: 55 },
    });
    const largeUnits = evaluateFeasibility({
      plotRingLngLat: plot40x50,
      edges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
      stationsLngLat: nearBts,
      assumptionOverrides: { avgCondoUnitSizeSqm: 65 },
    });
    const reqSmall = smallUnits.concepts.find((c) => c.id === 'B')!.parkingSpacesRequired;
    const reqLarge = largeUnits.concepts.find((c) => c.id === 'B')!.parkingSpacesRequired;
    expect(reqSmall).toBeGreaterThan(0);
    expect(reqLarge).toBeGreaterThan(reqSmall);

    const tallerFloor = evaluateFeasibility({
      plotRingLngLat: plot40x50,
      edges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
      stationsLngLat: nearBts,
      assumptionOverrides: { floorToFloorMeters: 4.5, maxBasementParkingLevels: 2 },
    });
    expect(tallerFloor.concepts[0]!.slices[0]!.heightM).toBeCloseTo(4.5, 1);
    expect(tallerFloor.concepts[0]!.basementLevelsCount).toBeLessThanOrEqual(2);
  });

  it('28. Task F: Shareable URL hash encodes/decodes full state and rejects invalid or oversized tokens gracefully', () => {
    const plot = rectMeters(30, 40);
    const token = encodeShareStateToken({
      plotRingLngLat: plot,
      edges: [
        { index: 0, role: 'road', roadWidthM: 12, confirmedWidth: true, osmEstimated: false },
        { index: 1, role: 'neighbour', roadWidthM: 0 },
        { index: 2, role: 'neighbour', roadWidthM: 0 },
        { index: 3, role: 'neighbour', roadWidthM: 0 },
      ],
      buildingTypeId: 'mixed_use',
      packId: 'plan4thDraft',
      activeBonusIds: ['tod_transit_500m'],
      parkingStrategy: 'podium',
      setbackBandMode: 'per_wall',
      assumptionOverrides: { avgCondoUnitSizeSqm: 65, floorToFloorMeters: 3.4 },
    });
    // Plain alphanumeric/underscore single hash token (no =, &, ?, /)
    expect(token).toMatch(/^bkk1_[A-Za-z0-9_-]+$/);

    const decoded = decodeShareStateToken(`#${token}`);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.state.buildingTypeId).toBe('mixed_use');
      expect(decoded.state.packId).toBe('plan4thDraft');
      expect(decoded.state.activeBonusIds).toEqual(['tod_transit_500m']);
      expect(decoded.state.parkingStrategy).toBe('podium');
      expect(decoded.state.setbackBandMode).toBe('per_wall');
      expect(decoded.state.edges[0]?.confirmedWidth).toBe(true);
      expect(decoded.state.edges[0]?.roadWidthM).toBe(12);
      expect(decoded.state.assumptionOverrides.avgCondoUnitSizeSqm).toBe(65);
    }

    const badQueryHash = decodeShareStateToken('#foo=bar&baz=1');
    expect(badQueryHash.ok).toBe(false);
    const badB64 = decodeShareStateToken('#bkk1_not_valid_json_!!!');
    expect(badB64.ok).toBe(false);
    const oversized = decodeShareStateToken(`#bkk1_${'A'.repeat(MAX_SHARE_TOKEN_LENGTH + 50)}`);
    expect(oversized.ok).toBe(false);
  });

  it('29. Task F: PrintSummaryModal renders complete summary for all four building types', () => {
    const plot = rectMeters(35, 45);
    const edges: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 30, osmEstimated: false, confirmedWidth: false },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];
    for (const bt of plan2013.buildingTypes) {
      const res = evaluateFeasibility({
        plotRingLngLat: plot,
        edges,
        buildingTypeId: bt.id,
        rulesPack: plan2013,
        activeBonusIds: [],
      });
      const html = renderToStaticMarkup(
        createElement(PrintSummaryModal, {
          result: res,
          pack: plan2013,
          buildingTypeLabel: bt.label,
          selectedConcept: res.concepts[0] ?? null,
          onClose: () => {},
        })
      );
      expect(html).toContain('Bangkok Plot Feasibility Summary');
      expect(html).toContain(bt.label);
      expect(html).toContain('OpenStreetMap contributors');
      expect(html).toContain('Key Unverified Legal Questions');
    }
  });

  it('30. Task A.5: basementParkingCountsTowardFar & podiumParkingCountsTowardFar alter engine GFA, height & FAR across 4 building types and 3 shapes', () => {
    // 45x45 m = 2,025 m² rectangle, L-shape & corner lot on 30 m road under plan4thDraft (FAR 8.0) so FAR saturates
    const rect45 = rectMeters(45, 45);
    const lShapeBig: [number, number][] = [
      toLngLat([ORIGIN_UTM[0], ORIGIN_UTM[1]]),
      toLngLat([ORIGIN_UTM[0] + 55, ORIGIN_UTM[1]]),
      toLngLat([ORIGIN_UTM[0] + 55, ORIGIN_UTM[1] + 24]),
      toLngLat([ORIGIN_UTM[0] + 26, ORIGIN_UTM[1] + 24]),
      toLngLat([ORIGIN_UTM[0] + 26, ORIGIN_UTM[1] + 55]),
      toLngLat([ORIGIN_UTM[0], ORIGIN_UTM[1] + 55]),
    ];
    const corner45 = rectMeters(45, 45);

    const rectEdges30: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 30, osmEstimated: false, confirmedWidth: true },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];
    const lEdges30: PlotEdgeInput[] = lShapeBig.map((_, idx) =>
      idx === 0
        ? { index: idx, role: 'road', roadWidthM: 30, osmEstimated: false, confirmedWidth: true }
        : { index: idx, role: 'neighbour', roadWidthM: 0 }
    );
    const cornerEdges30: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 30, osmEstimated: false, confirmedWidth: true },
      { index: 1, role: 'road', roadWidthM: 12, osmEstimated: false, confirmedWidth: true },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];
    const nearBts = [toLngLat([ORIGIN_UTM[0] + 50, ORIGIN_UTM[1] + 50])];

    for (const [shapeName, ring, edges] of [
      ['rect', rect45, rectEdges30],
      ['L-shape', lShapeBig, lEdges30],
      ['corner', corner45, cornerEdges30],
    ] as const) {
      for (const bt of plan4thDraft.buildingTypes) {
        const resCounted = evaluateFeasibility({
          plotRingLngLat: ring,
          edges,
          buildingTypeId: bt.id,
          rulesPack: plan2013,
          activeBonusIds: [],
          stationsLngLat: nearBts,
          parkingStrategy: 'basement',
          assumptionOverrides: { basementParkingCountsTowardFar: true },
        });
        const resExempt = evaluateFeasibility({
          plotRingLngLat: ring,
          edges,
          buildingTypeId: bt.id,
          rulesPack: plan2013,
          activeBonusIds: [],
          stationsLngLat: nearBts,
          parkingStrategy: 'basement',
          assumptionOverrides: { basementParkingCountsTowardFar: false },
        });
        assertEngineInvariants(resCounted);
        assertEngineInvariants(resExempt);

        const cCount = [...resCounted.concepts.filter((c) => c.available)].sort((a, b) => b.totalGfaSqm - a.totalGfaSqm)[0]!;
        const cExempt = [...resExempt.concepts.filter((c) => c.available)].sort((a, b) => b.totalGfaSqm - a.totalGfaSqm)[0]!;
        expect(resCounted.basementParkingCountsTowardFar, `${shapeName}/${bt.id}`).toBe(true);
        expect(resExempt.basementParkingCountsTowardFar, `${shapeName}/${bt.id}`).toBe(false);
        expect(cCount.farTotalGfaSqm, `${shapeName}/${bt.id} FAR bounded when basement counted`).toBeLessThanOrEqual(
          resCounted.maxAllowedGfaSqm + 1.0
        );
        expect(cExempt.totalGfaSqm, `${shapeName}/${bt.id} exempt above-ground GFA > counted`).toBeGreaterThan(
          cCount.totalGfaSqm
        );
        expect(resCounted.basementFarConflictDelta?.gfaDeltaSqm ?? 0).toBeGreaterThan(0);
      }
    }

    // Verify podiumParkingCountsTowardFar toggles above-ground buildable budget & FAR accounting under podium parking strategy
    const podiumExemptPack: RulesPack = {
      ...plan2013,
      rules: {
        ...plan2013.rules,
        podiumParkingCountsTowardFar: {
          ...plan2013.rules.podiumParkingCountsTowardFar,
          value: false,
        },
      },
    };
    const podRing = rectMeters(55, 55);
    const podEdges: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 30, osmEstimated: false, confirmedWidth: true },
      { index: 1, role: 'road', roadWidthM: 30, osmEstimated: false, confirmedWidth: true },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];
    const podCounted = evaluateFeasibility({
      plotRingLngLat: podRing,
      edges: podEdges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
      stationsLngLat: nearBts,
      parkingStrategy: 'podium',
    });
    const podExempt = evaluateFeasibility({
      plotRingLngLat: podRing,
      edges: podEdges,
      buildingTypeId: 'condo',
      rulesPack: podiumExemptPack,
      activeBonusIds: [],
      stationsLngLat: nearBts,
      parkingStrategy: 'podium',
    });
    const bestPodCounted = [...podCounted.concepts.filter((c) => c.available)].sort((a, b) => b.totalGfaSqm - a.totalGfaSqm)[0]!;
    const bestPodExempt = [...podExempt.concepts.filter((c) => c.available)].sort((a, b) => b.totalGfaSqm - a.totalGfaSqm)[0]!;
    expect(bestPodExempt.podiumParkingGfaExcludedSqm).toBeGreaterThan(0);
    expect(bestPodExempt.farTotalGfaSqm).toBeLessThan(bestPodCounted.farTotalGfaSqm);
    expect(bestPodExempt.farUsed).toBeLessThan(bestPodCounted.farUsed);
    expect(bestPodExempt.checklist.find((ck) => ck.id === 'far')?.actual).toContain('excl.');
  });

  it('31. Task B.3: verifyPackQuotes rejects inferred or unsupported non-numeric verified claims and passes explicit keyword-backed osrDenominator', () => {
    const tmpInf = path.join(os.tmpdir(), `tampered-inferred-${Date.now()}.json`);
    const sampleInf = JSON.parse(fs.readFileSync('rules/plan2013.json', 'utf8'));
    // Force basementParkingCountsTowardFar to verified while only inferred -> must fail
    sampleInf.rules.basementParkingCountsTowardFar.status = 'verified';
    sampleInf.rules.basementParkingCountsTowardFar.supportType = 'inferred';
    sampleInf.rules.basementParkingCountsTowardFar.source.clause = 'ข้อ ๔';
    fs.writeFileSync(tmpInf, JSON.stringify(sampleInf, null, 2), 'utf8');
    try {
      const res = verifyPackQuotes([tmpInf], path.resolve(process.cwd(), 'data-sources'), false);
      expect(res.failures.some((f) => f.rulePath === 'rules.basementParkingCountsTowardFar' && /inferred/i.test(f.reason))).toBe(true);
    } finally {
      if (fs.existsSync(tmpInf)) fs.unlinkSync(tmpInf);
    }

    // Strip keywordsInExcerpt from osrDenominator -> must fail non-numeric claim-support gate
    const tmpKw = path.join(os.tmpdir(), `tampered-kw-${Date.now()}.json`);
    const sampleKw = JSON.parse(fs.readFileSync('rules/plan2013.json', 'utf8'));
    sampleKw.rules.osrDenominator.keywordsInExcerpt = ['คำที่ไม่มีอยู่ในข้อความจริง'];
    fs.writeFileSync(tmpKw, JSON.stringify(sampleKw, null, 2), 'utf8');
    try {
      const res = verifyPackQuotes([tmpKw], path.resolve(process.cwd(), 'data-sources'), false);
      expect(res.failures.some((f) => f.rulePath === 'rules.osrDenominator' && /keyword/i.test(f.reason))).toBe(true);
    } finally {
      if (fs.existsSync(tmpKw)) fs.unlinkSync(tmpKw);
    }
  });

  it('32. Task C.4: road-calibration.json LOOCV chosen method never has higher MAE than class_default baseline', () => {
    const cal = JSON.parse(fs.readFileSync('public/data/road-calibration.json', 'utf8'));
    expect(cal.groundTruthSegmentsCount).toBe(114);
    expect(cal.evaluationProtocol).toMatch(/Leave-One-Out Cross-Validation/i);
    expect(cal.loocvByClass).toBeDefined();

    for (const [cls, info] of Object.entries(cal.loocvByClass as Record<string, any>)) {
      expect(info.chosenMaeM, `class ${cls} MAE <= baseline`).toBeLessThanOrEqual(info.baselineMaeM + 1e-9);
      if (info.chosenMethod !== 'class_default') {
        expect(info.chosenMaeM, `non-default ${cls} strictly beats baseline`).toBeLessThan(info.baselineMaeM);
      }
      expect(info.coveragePct, `class ${cls} coverage valid`).toBeGreaterThan(0);
      expect(info.coveragePct, `class ${cls} coverage <= 100`).toBeLessThanOrEqual(100);
      expect(info.uncertaintyM, `class ${cls} uncertainty >= p90`).toBeGreaterThanOrEqual(info.p90ErrorM - 1e-9);
    }
  });

  it('33. Task D.4: out-of-range assumption inputs (0.5, 50, 0, -2, NaN) and share tokens clamp cleanly with structured warnings', () => {
    const plot40x50 = rectMeters(40, 50);
    const edges: PlotEdgeInput[] = [
      { index: 0, role: 'road', roadWidthM: 30, osmEstimated: false },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ];

    const extremeLow = evaluateFeasibility({
      plotRingLngLat: plot40x50,
      edges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
      assumptionOverrides: {
        floorToFloorMeters: 0.5,
        avgCondoUnitSizeSqm: 0,
        maxBasementParkingLevels: -2,
      },
    });
    expect(extremeLow.valid).toBe(true);
    expect(extremeLow.assumptionWarnings.length).toBe(3);
    expect(extremeLow.concepts[0]!.slices[0]!.heightM).toBeCloseTo(2.6, 1);
    expect(extremeLow.concepts[0]!.basementLevelsCount).toBeLessThanOrEqual(1);

    const extremeHighAndNaN = evaluateFeasibility({
      plotRingLngLat: plot40x50,
      edges,
      buildingTypeId: 'mixed_use',
      rulesPack: plan2013,
      activeBonusIds: [],
      assumptionOverrides: {
        floorToFloorMeters: 50,
        podiumFloorToFloorMeters: Number.NaN,
      },
    });
    expect(extremeHighAndNaN.valid).toBe(true);
    expect(extremeHighAndNaN.assumptionWarnings.length).toBe(2);
    // Mixed-use podium uses reverted default 3.8 m on F1-F3, upper tower uses clamped 6.0 m on top floors
    const muSlices = extremeHighAndNaN.concepts[0]!.slices;
    expect(muSlices[0]!.heightM).toBeCloseTo(3.8, 1);
    expect(muSlices[muSlices.length - 1]!.heightM - muSlices[muSlices.length - 2]!.heightM).toBeCloseTo(6.0, 1);

    // Crafted share token carrying out-of-range assumptions & bp flag
    const req = createRequire(import.meta.url);
    const { Buffer } = req('node:buffer');
    const badPayload = {
      v: 1,
      p: plot40x50,
      e: [[0, 1, 18, 1, 0]],
      bt: 'mixed_use',
      pk: 'plan4thDraft',
      bn: [],
      ps: 0,
      sb: 0,
      bp: 0,
      ov: { floorToFloorMeters: 0.5, avgCondoUnitSizeSqm: 0, maxBasementParkingLevels: -2 },
    };
    const b64u = Buffer.from(JSON.stringify(badPayload), 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    const decoded = decodeShareStateToken(`#bkk1_${b64u}`);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.state.assumptionOverrides.floorToFloorMeters).toBe(2.6);
      expect(decoded.state.assumptionOverrides.avgCondoUnitSizeSqm).toBe(18);
      expect(decoded.state.assumptionOverrides.maxBasementParkingLevels).toBe(1);
      expect(decoded.state.assumptionOverrides.basementParkingCountsTowardFar).toBe(false);
      expect(decoded.assumptionWarnings.length).toBe(3);
    }

    const validDefault = validateAssumptionOverrides({ floorToFloorMeters: 3.2 }, 'condo', plan2013);
    expect(validDefault.warnings).toHaveLength(0);
  });

  it('34. Task E.1: ASA glyph digit guard preserves literal numbers like ข้อ3 / สูง 3 เมตร / ชั้น 4 while fixing tone marks', () => {
    const literalNums = 'ข้อ3 สูง 3 เมตร สูง3เมตร ชั้น 4 พื้นที่ 300 ตารางเมตร';
    expect(decodeLegacyAsaGlyphs(literalNums, 'mr35-33-upd69.txt')).toBe(literalNums);
    expect(decodeLegacyAsaGlyphs('าคารที4บุคคล', 'mr35-33-upd69.txt')).toBe('าคารที่บุคคล');
    expect(decodeLegacyAsaGlyphs('่อไปนี3', 'mr35-33-upd69.txt')).toBe('่อไปนี้');
  });

  it('35. Task F.3: check-paths.mjs flags drive-letter, file-URI, /Users/<name>/, and /home/<name>/ in .mmd/.css/.env/.txt with and without Git', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bkk-check-paths-'));
    try {
      const sampleDrive = ['D', ':', '/', 'secret-repo/a.txt'].join('');
      const sampleUri = ['fi', 'le://', '/tmp/report.pdf'].join('');
      const sampleMac = ['/', 'Users', '/alice/workspace'].join('');
      const sampleLinux = ['/', 'home', '/bob/project'].join('');

      fs.writeFileSync(path.join(tmpRoot, 'diagram.mmd'), `A["${sampleDrive}"]\n`, 'utf8');
      fs.writeFileSync(path.join(tmpRoot, 'style.css'), `/* ${sampleUri} */\n`, 'utf8');
      fs.writeFileSync(path.join(tmpRoot, '.env.local'), `DATA_DIR=${sampleMac}\n`, 'utf8');
      fs.writeFileSync(path.join(tmpRoot, 'notes.txt'), `path=${sampleLinux}\n`, 'utf8');

      // 1) Without Git (filesystem walk fallback)
      const hitsNoGit = scanFilesForLocalPaths(tmpRoot, { useGit: false });
      expect(hitsNoGit.length).toBe(4);
      expect(hitsNoGit.some((h) => h.startsWith('diagram.mmd:'))).toBe(true);
      expect(hitsNoGit.some((h) => h.startsWith('style.css:'))).toBe(true);
      expect(hitsNoGit.some((h) => h.startsWith('.env.local:'))).toBe(true);
      expect(hitsNoGit.some((h) => h.startsWith('notes.txt:'))).toBe(true);

      // 2) With real Git index (`git ls-files`)
      execFileSync('git', ['init'], { cwd: tmpRoot, stdio: 'ignore' });
      execFileSync('git', ['add', 'diagram.mmd', 'style.css', '.env.local', 'notes.txt'], {
        cwd: tmpRoot,
        stdio: 'ignore',
      });
      const hitsWithGit = scanFilesForLocalPaths(tmpRoot, { useGit: true });
      expect(hitsWithGit.length).toBe(4);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('36. Phase 1 (D1/D6): road-derived presets sit flush against mapped roads & auditEdgeRoadAdjacency flags forced remote edges', () => {
    const roads = JSON.parse(
      fs.readFileSync('public/data/roads.geojson', 'utf8')
    ) as FeatureCollection<LineString>;
    const derived = buildPresetsFromRoads(roads);
    expect(derived).toHaveLength(3);
    expect(derived.map((p) => p.id)).toEqual(PLOT_PRESETS.map((p) => p.id));

    for (const preset of derived) {
      const roadEdges = preset.edges.filter((e) => e.role === 'road');
      expect(roadEdges.length).toBeGreaterThanOrEqual(1);
      for (const edge of roadEdges) {
        expect(edge.notAdjacentToMappedRoad).toBe(false);
        expect(edge.nearestMappedRoadDistanceM).toBeDefined();
        expect(edge.nearestMappedRoadDistanceM!).toBeLessThanOrEqual(
          roadMatchThresholdM(edge.roadWidthM)
        );
      }
    }

    // Forcing an interior neighbour edge on l-sukhumvit to 'road' flags it notAdjacentToMappedRoad
    const lPreset = derived.find((p) => p.id === 'l-sukhumvit')!;
    const forced = lPreset.edges.map((e) =>
      e.role === 'neighbour' ? { ...e, role: 'road' as const, roadWidthM: 30, confirmedWidth: true } : e
    );
    const audited = auditEdgeRoadAdjacency(lPreset.ring, forced, roads);
    const remoteForced = audited.filter((e) => e.index !== 0 && e.notAdjacentToMappedRoad);
    expect(remoteForced.length).toBeGreaterThan(0);
  });

  it('37. Phase 1 (D7/D11): outside-zone checks run before oversize limits, vertex counts track straddling, and formatters never emit -0', () => {
    const zones = JSON.parse(
      fs.readFileSync('public/data/zone.geojson', 'utf8')
    ) as FeatureCollection<Polygon>;
    const farHugeBox: [number, number][] = [
      [100.5, 13.75],
      [100.51, 13.75],
      [100.51, 13.76],
      [100.5, 13.76],
    ];
    const farRes = evaluateFeasibility({
      plotRingLngLat: farHugeBox,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
      zoneFeatures: zones.features,
    });
    expect(farRes.valid).toBe(false);
    expect(farRes.outsideZone).toBe(true);
    expect(farRes.activeZoneCode).toBe('Outside study area');
    expect(farRes.outsideVertexCount).toBe(4);
    expect(farRes.totalVertexCount).toBe(4);

    // Formatters normalize -0 and tiny negative decimals
    expect(formatNumber(-0.004, 0)).toBe('0');
    expect(formatNumber(-0, 1)).toBe('0.0');
    expect(formatDelta(-0.2, 0, 'm²')).toBe('0 m²');
    expect(formatDelta(-0.04, 1, 'm')).toBe('0.0 m');
    expect(formatDelta(12.3, 0, 'm²')).toBe('+12 m²');
  });

  it('38. Phase 2 (D2): history undo/redo stack enforces 100 cap, coalesces numeric inputs & drag commits, and ignores UI toggles', () => {
    const store = useAppStore;
    store.setState({ historyPast: [], historyFuture: [], toastMessage: null });

    store.getState().setTheme('dark');
    store.getState().setInspectorTab('edges');
    store.getState().toggleGhostLayer('caps');
    store.getState().setSelectedConceptId('A');
    expect(store.getState().historyPast).toHaveLength(0);
    store.getState().setTheme('light');

    store.getState().applyPreset('soi-6m');
    expect(store.getState().activePresetId).toBe('soi-6m');
    expect(store.getState().historyPast).toHaveLength(1);

    store.getState().updateEdge(0, { roadWidthM: 12 }, { coalesceKey: 'edge-0-width' });
    store.getState().updateEdge(0, { roadWidthM: 18 }, { coalesceKey: 'edge-0-width' });
    store.getState().updateEdge(0, { roadWidthM: 30 }, { coalesceKey: 'edge-0-width' });
    expect(store.getState().historyPast).toHaveLength(2);
    expect(store.getState().edges[0].roadWidthM).toBe(30);

    expect(store.getState().undo()).toBe(true);
    expect(store.getState().edges[0].roadWidthM).toBe(6);
    expect(store.getState().toastMessage).toMatch(/Undid:/);

    expect(store.getState().redo()).toBe(true);
    expect(store.getState().edges[0].roadWidthM).toBe(30);
    expect(store.getState().toastMessage).toMatch(/Redid:/);

    const preDrag = store.getState().captureSnapshot();
    const pRing = store.getState().plotRingLngLat;
    const shifted1 = pRing.map(([x, y], idx) => (idx === 0 ? [x + 0.00001, y] as [number, number] : [x, y] as [number, number]));
    const shifted2 = pRing.map(([x, y], idx) => (idx === 0 ? [x + 0.00002, y] as [number, number] : [x, y] as [number, number]));
    const beforeCount = store.getState().historyPast.length;
    store.getState().updatePlotFromDraw(shifted1, true, { recordHistory: false });
    store.getState().updatePlotFromDraw(shifted2, true, { recordHistory: false });
    expect(store.getState().historyPast.length).toBe(beforeCount);
    store.getState().recordHistoryFromSnapshot(preDrag, 'Reshape plot');
    expect(store.getState().historyPast.length).toBe(beforeCount + 1);

    for (let i = 0; i < 120; i++) {
      store.getState().toggleBonus(i % 2 === 0 ? 'stormwater_retention' : 'public_park_bonus');
    }
    expect(store.getState().historyPast.length).toBeLessThanOrEqual(HISTORY_LIMIT);

    store.getState().dismissToast();
  });

  it('39. Phase 3 (D3/D4): initial view routes / to landing and #bkk1_ / #app directly to tool, with engine-backed landing numbers', () => {
    expect(resolveInitialView('', '')).toBe('landing');
    expect(resolveInitialView('#', '')).toBe('landing');
    expect(resolveInitialView('#app', '')).toBe('app');
    expect(resolveInitialView('', '?app=1')).toBe('app');
    expect(resolveInitialView('#bkk1_eyJ2IjoxfQ', '')).toBe('app');
    expect(resolveInitialView('#bkk1_corrupted', '')).toBe('app');

    expect(landingSample.packs).toHaveLength(2);
    expect(landingSample.plotAreaSqm).toBeGreaterThan(2000);
    expect(landingSample.packs[0].maxAllowedGfaSqm).toBeGreaterThan(landingSample.plotAreaSqm * 4);
    expect(landingSample.packs[1].maxAllowedGfaSqm).toBeGreaterThan(landingSample.packs[0].maxAllowedGfaSqm);
  });

  it('40. Phase 4 (D5): massDecorations builds envelope rim/posts, concept slab reveals/parapet, and deconflicted outward edge badges', () => {
    const res = evaluateFeasibility({
      plotRingLngLat: PLOT_PRESETS[0].ring,
      edges: PLOT_PRESETS[0].edges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    expect(res.valid).toBe(true);
    const farDeco = buildEnvelopeDecorations(res.ghostLayers.far_mass.slices);
    expect(farDeco.features.some((f) => f.properties?.['kind'] === 'rim')).toBe(true);
    expect(farDeco.features.some((f) => f.properties?.['kind'] === 'post')).toBe(true);

    const b = res.concepts.find((c) => c.id === 'B')!;
    const trim = buildConceptArchitecturalTrim(b.slices);
    expect(trim.features.some((f) => f.properties?.['kind'] === 'slab')).toBe(true);
    expect(trim.features.some((f) => f.properties?.['kind'] === 'parapet')).toBe(true);

    const badges = computeOutwardEdgeBadgePositions(res.edges);
    expect(badges).toHaveLength(res.edges.length);
    for (let i = 0; i < badges.length; i++) {
      for (let j = i + 1; j < badges.length; j++) {
        const dx = (badges[i].lngLat[0] - badges[j].lngLat[0]) * 108100;
        const dy = (badges[i].lngLat[1] - badges[j].lngLat[1]) * 110600;
        expect(Math.hypot(dx, dy)).toBeGreaterThan(10);
      }
    }
  });

  it('41. Phase 1 (v2 P1/P2): semantic preset derivation survives stripped OSM IDs, memoizes cleanly, surfaces errors, and isolates coalesce keys', () => {
    const roads = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../public/data/roads.geojson'), 'utf8')
    );
    const idStripped = {
      type: 'FeatureCollection' as const,
      features: roads.features.map((f: GeoJSON.Feature<GeoJSON.LineString>) => ({
        ...f,
        id: undefined,
        properties: { ...f.properties, id: undefined },
      })),
    };
    const m1 = getPresetsFromRoadsMemoized(idStripped);
    const m2 = getPresetsFromRoadsMemoized(idStripped);
    expect(m1.derivedFromRoads).toBe(true);
    expect(m1.error).toBeNull();
    expect(m1.presets.map((p) => p.id)).toEqual(['l-sukhumvit', 'soi-6m', 'corner-unequal']);
    expect(m2.presets).toBe(m1.presets); // Memoized per GeoJSON reference

    const emptyRes = resolvePresetWithStatus('l-sukhumvit', { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { name: 'Other Rd', highway: 'residential', width: 6 }, geometry: { type: 'LineString', coordinates: [[100.6, 13.7], [100.601, 13.7]] } }] });
    expect(emptyRes.derivedFromRoads).toBe(false);
    expect(emptyRes.error).toMatch(/not found/i);
    expect(emptyRes.preset?.id).toBe('l-sukhumvit'); // Fallback still supplied

    // Different coalesce keys (range vs number vs different edge) must never merge
    useAppStore.setState({
      historyPast: [],
      historyFuture: [],
      activePresetId: 'corner-unequal',
      plotRingLngLat: PLOT_PRESETS[2].ring,
      edges: PLOT_PRESETS[2].edges,
    });
    const st = useAppStore;
    st.getState().updateEdge(0, { roadWidthM: 28, confirmedWidth: true }, { coalesceKey: 'edge-range-0-width' });
    st.getState().updateEdge(0, { roadWidthM: 26, confirmedWidth: true }, { coalesceKey: 'edge-range-0-width' });
    st.getState().updateEdge(0, { roadWidthM: 24, confirmedWidth: true }, { coalesceKey: 'edge-num-0-width' });
    st.getState().updateEdge(3, { roadWidthM: 12, confirmedWidth: true }, { coalesceKey: 'edge-range-3-width' });
    expect(st.getState().historyPast).toHaveLength(3);
  });

  it('42. Final delivery hardening: bundled Earth texture < 400 kB, way/1553932650 oversized low-confidence cap, and crown-only deco option', () => {
    const earthWebpPath = path.resolve(__dirname, '../public/data/earth-bluemarble-2k.webp');
    expect(fs.existsSync(earthWebpPath)).toBe(true);
    const earthBytes = fs.statSync(earthWebpPath).size;
    expect(earthBytes).toBeGreaterThan(20_000);
    expect(earthBytes).toBeLessThan(400_000);

    const dqMeta = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../public/data/data-quality-meta.json'), 'utf8')
    );
    expect(dqMeta.oversizedAudit).toBeDefined();
    expect(dqMeta.oversizedAudit.thresholdSqm).toBe(3000);
    expect(dqMeta.oversizedAudit.beforeTotalOver3000Sqm).toBe(24);
    expect(dqMeta.oversizedAudit.afterUncappedUnnamedOver10kTallCount).toBe(0);
    expect(dqMeta.oversizedAudit.cappedLowConfidenceCount).toBe(1);

    const site = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../public/data/site.geojson'), 'utf8'));
    const outlier = site.features.find(
      (f: GeoJSON.Feature) => f.id === 'way/1553932650' || f.properties?.['id'] === 'way/1553932650'
    );
    expect(outlier).toBeDefined();
    expect(outlier.properties.lowConfidenceOversized).toBe(true);
    expect(outlier.properties.height).toBe(21);
    expect(outlier.properties.rawHeightM).toBeGreaterThan(50);

    const res = evaluateFeasibility({
      plotRingLngLat: PLOT_PRESETS[0].ring,
      edges: PLOT_PRESETS[0].edges,
      buildingTypeId: 'condo',
      rulesPack: plan2013,
      activeBonusIds: [],
    });
    const crownOnly = buildEnvelopeDecorations(res.ghostLayers.far_mass.slices, {
      includeCornerPosts: false,
    });
    expect(crownOnly.features.some((f) => f.properties?.['kind'] === 'rim')).toBe(true);
    expect(crownOnly.features.some((f) => f.properties?.['kind'] === 'post')).toBe(false);
  });
});
