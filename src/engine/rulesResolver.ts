import * as turf from '@turf/turf';
import type { Feature, Polygon } from 'geojson';
import type {
  ConstraintAttribution,
  LngLatRing,
  PlotEdgeInput,
  ResolvedEdgeInfo,
  RulesPack,
  UtmRing,
} from './types';
import { toLngLat } from './projection';

export interface ResolvedRegulationContext {
  edges: ResolvedEdgeInfo[];
  roadEdges: ResolvedEdgeInfo[];
  maxRoadWidthM: number;
  maxQualifiedFrontageRoadWidthM: number;
  maxRoadFrontageM: number;
  nearestStationM: number | null;
  withinTransitRadius: boolean;
  baseFar: number;
  bonusFarPercent: number;
  effectiveFarCap: number;
  maxAllowedGfaSqm: number;
  highRiseAllowed: boolean;
  over10000Allowed: boolean;
  over30000Allowed: boolean;
  effectiveHeightCapM: number;
  heightCapReason: string;
  outsideZone: boolean;
  straddlingZone: boolean;
  appliedRules: ConstraintAttribution[];
}

export function resolveEdges(
  outerRingUtm: UtmRing,
  edgeInputs?: PlotEdgeInput[]
): ResolvedEdgeInfo[] {
  const n = outerRingUtm.length;
  const inputByIdx = new Map<number, PlotEdgeInput>();
  if (edgeInputs) {
    for (const e of edgeInputs) inputByIdx.set(e.index, e);
  }

  const edges: ResolvedEdgeInfo[] = [];
  for (let i = 0; i < n; i++) {
    const p1 = outerRingUtm[i];
    const p2 = outerRingUtm[(i + 1) % n];
    const dx = p2[0] - p1[0];
    const dy = p2[1] - p1[1];
    const len = Math.hypot(dx, dy);
    // Counter-clockwise outer ring: inward normal is (-dy/L, dx/L)
    const nx = len > 1e-6 ? -dy / len : 0;
    const ny = len > 1e-6 ? dx / len : 1;

    const custom = inputByIdx.get(i);
    // Default edge 0 to road (8m) if caller provided no edge metadata
    const role = custom ? custom.role : i === 0 ? 'road' : 'neighbour';
    const roadWidthM =
      role === 'road' ? Math.max(1, custom?.roadWidthM ?? 8) : 0;

    const startLngLat = toLngLat(p1);
    const endLngLat = toLngLat(p2);
    const midLngLat = toLngLat([(p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5]);

    edges.push({
      index: i,
      role,
      roadWidthM,
      roadName: custom?.roadName,
      osmEstimated: custom?.osmEstimated,
      lengthM: Math.round(len * 100) / 100,
      startLngLat,
      endLngLat,
      midLngLat,
      startUtm: p1,
      endUtm: p2,
      inwardNormalUtm: [nx, ny],
      setbackLowRiseM: 0,
      setbackMidRiseM: 0,
      setbackHighRiseM: 0,
    });
  }
  return edges;
}

export function computeRoadSetbackForWidth(
  roadWidthM: number,
  heightM: number,
  pack: RulesPack
): number {
  const r = pack.rules;
  if (heightM >= r.highRiseHeightThresholdM.value) {
    return r.highRiseAllSidesSetbackM.value;
  }
  if (roadWidthM < 6 && heightM <= 8) {
    return Math.max(0, r.roadSetbackUnder6mRoadLowM.value - roadWidthM * 0.5);
  }
  if (roadWidthM < 10) {
    return Math.max(0, r.roadSetbackUnder10mRoadTallCenterlineM.value - roadWidthM * 0.5);
  }
  if (roadWidthM <= 20) {
    return roadWidthM * r.roadSetback10to20mRoadFraction.value;
  }
  return r.roadSetbackOver20mRoadM.value;
}

export function computeNeighbourSetback(heightM: number, pack: RulesPack): number {
  const r = pack.rules;
  if (heightM >= r.highRiseHeightThresholdM.value) {
    return r.highRiseAllSidesSetbackM.value;
  }
  if (heightM <= 9) {
    return r.neighbourSetbackUpTo9mM.value;
  }
  return r.neighbourSetback9to23mM.value;
}

export function computeNearestStationDistanceM(
  plotRingLngLat: LngLatRing,
  stationsLngLat?: [number, number][]
): number | null {
  if (!stationsLngLat || stationsLngLat.length === 0 || plotRingLngLat.length < 3) {
    return null;
  }
  const closed = [...plotRingLngLat];
  if (
    closed[0][0] !== closed[closed.length - 1][0] ||
    closed[0][1] !== closed[closed.length - 1][1]
  ) {
    closed.push(closed[0]);
  }
  const plotPoly = turf.polygon([closed]);
  const centroid = turf.centroid(plotPoly);
  let minD = Infinity;
  for (const st of stationsLngLat) {
    const pt = turf.point(st);
    if (turf.booleanPointInPolygon(pt, plotPoly)) {
      return 0;
    }
    const d = turf.distance(centroid, pt, { units: 'meters' });
    if (d < minD) minD = d;
  }
  return Number.isFinite(minD) ? Math.round(minD) : null;
}

export function checkZoneContainment(
  plotRingLngLat: LngLatRing,
  packId: RulesPack['packId'],
  zoneFeatures?: Feature<Polygon>[]
): { outsideZone: boolean; straddlingZone: boolean } {
  if (!zoneFeatures || zoneFeatures.length === 0 || plotRingLngLat.length < 3) {
    return { outsideZone: false, straddlingZone: false };
  }
  const matching = zoneFeatures.filter(
    (f) => f.properties?.['packId'] === packId || !f.properties?.['packId']
  );
  const zones = matching.length > 0 ? matching : zoneFeatures;

  const closed = [...plotRingLngLat];
  if (
    closed[0][0] !== closed[closed.length - 1][0] ||
    closed[0][1] !== closed[closed.length - 1][1]
  ) {
    closed.push(closed[0]);
  }
  const plotPoly = turf.polygon([closed]);

  let anyInside = false;
  let allInside = false;
  for (const z of zones) {
    if (turf.booleanWithin(plotPoly, z)) {
      allInside = true;
      anyInside = true;
      break;
    }
    if (turf.booleanIntersects(plotPoly, z)) {
      anyInside = true;
    }
  }
  return {
    outsideZone: !anyInside,
    straddlingZone: anyInside && !allInside,
  };
}

export function resolveRegulationContext(
  plotAreaSqm: number,
  plotRingLngLat: LngLatRing,
  outerRingUtm: UtmRing,
  pack: RulesPack,
  activeBonusIds: string[],
  edgeInputs?: PlotEdgeInput[],
  stationsLngLat?: [number, number][],
  zoneFeatures?: Feature<Polygon>[]
): ResolvedRegulationContext {
  const r = pack.rules;
  const edges = resolveEdges(outerRingUtm, edgeInputs);
  for (const edge of edges) {
    edge.setbackLowRiseM =
      edge.role === 'road'
        ? computeRoadSetbackForWidth(edge.roadWidthM, 6.4, pack)
        : computeNeighbourSetback(6.4, pack);
    edge.setbackMidRiseM =
      edge.role === 'road'
        ? computeRoadSetbackForWidth(edge.roadWidthM, 16.0, pack)
        : computeNeighbourSetback(16.0, pack);
    edge.setbackHighRiseM = r.highRiseAllSidesSetbackM.value;
  }

  const roadEdges = edges.filter((e) => e.role === 'road');
  const maxRoadWidthM =
    roadEdges.length > 0 ? Math.max(...roadEdges.map((e) => e.roadWidthM)) : 0;
  const maxRoadFrontageM =
    roadEdges.length > 0 ? Math.max(...roadEdges.map((e) => e.lengthM)) : 0;

  const qualifiedFrontageEdges = roadEdges.filter(
    (e) => e.lengthM >= r.highRiseMinFrontageAndAccessM.value
  );
  const maxQualifiedFrontageRoadWidthM =
    qualifiedFrontageEdges.length > 0
      ? Math.max(...qualifiedFrontageEdges.map((e) => e.roadWidthM))
      : 0;

  const nearestStationM = computeNearestStationDistanceM(plotRingLngLat, stationsLngLat);
  const transitRadiusM = r.condoOver10000TransitRadiusM.value;
  const withinTransitRadius =
    nearestStationM !== null && nearestStationM <= transitRadiusM;

  // Bonuses
  let publicBenefitPct = 0;
  let todPct = 0;
  for (const b of pack.bonuses) {
    if (!activeBonusIds.includes(b.id)) continue;
    if (!b.applicableToCondo || b.value <= 0) continue;
    if (b.requiresTransitProximityM !== null) {
      if (nearestStationM === null || nearestStationM > b.requiresTransitProximityM) {
        continue;
      }
    }
    if (b.category === 'tod') {
      todPct = Math.max(todPct, b.value);
    } else if (b.category === 'public_benefit') {
      publicBenefitPct += b.value;
    }
  }

  publicBenefitPct = Math.min(publicBenefitPct, r.bonusPublicBenefitCapPercent.value);
  const bonusFarPercent = Math.min(
    publicBenefitPct + todPct,
    r.bonusCombinedTotalCapPercent.value
  );
  const baseFar = r.farBase.value;
  const effectiveFarCap = Math.min(
    r.bcaMaxFarCap.value,
    baseFar * (1 + bonusFarPercent / 100)
  );

  // Road-width gates (MR33 Clause 2 & Zoning Clause 14(11)/15(12))
  const highRiseAllowed =
    maxQualifiedFrontageRoadWidthM >= r.highRiseUnder30000MinRoadWidthM.value;
  const over30000Allowed =
    maxQualifiedFrontageRoadWidthM >= r.highRiseOver30000MinRoadWidthM.value;
  const over10000ZoningAllowed =
    maxRoadWidthM >= r.condoOver10000MinRoadWidthM.value || withinTransitRadius;
  // Extra-large (>=10,000 m2) ALSO triggers MR33 Clause 2 (>=10m road & >=12m frontage)
  const over10000BcaAllowed =
    maxQualifiedFrontageRoadWidthM >= r.highRiseUnder30000MinRoadWidthM.value;
  const over10000Allowed = over10000ZoningAllowed && over10000BcaAllowed;

  let maxAllowedGfaSqm = plotAreaSqm * effectiveFarCap;
  if (!over10000Allowed) {
    maxAllowedGfaSqm = Math.min(maxAllowedGfaSqm, r.extraLargeGfaThresholdSqm.value - 0.1);
  } else if (!over30000Allowed) {
    maxAllowedGfaSqm = Math.min(maxAllowedGfaSqm, 30000);
  }

  // Height cap
  const effectiveHeightCapM = highRiseAllowed
    ? 200.0 // No fixed statutory zone height cap in ย.7 / ย.10; governed by 2x height plane & FAR
    : r.highRiseHeightThresholdM.value - 0.01; // strictly < 23.0 m

  const heightCapReason = highRiseAllowed
    ? `No fixed zone height ceiling in ${pack.zone.code}; governed by 2x road height plane & FAR`
    : roadEdges.length === 0
      ? 'No road frontage marked — capped strictly below 23.0 m (MR33 Clause 2)'
      : maxRoadWidthM < r.highRiseUnder30000MinRoadWidthM.value
        ? `Road width ${maxRoadWidthM.toFixed(1)} m < 10.0 m — capped strictly below 23.0 m (MR33 Clause 2)`
        : `Plot road frontage ${maxRoadFrontageM.toFixed(1)} m < 12.0 m — high-rise (<23 m cap) requires 12 m frontage (MR33 Clause 2)`;

  const { outsideZone, straddlingZone } = checkZoneContainment(
    plotRingLngLat,
    pack.packId,
    zoneFeatures
  );

  const appliedRules: ConstraintAttribution[] = [
    {
      ruleId: 'farBase',
      label: r.farBase.label,
      clause: r.farBase.source.clause,
      document: r.farBase.source.document,
      status: r.farBase.status,
      effectSummary: `Base FAR ${baseFar}:1` + (bonusFarPercent > 0 ? ` + ${bonusFarPercent}% bonus = ${effectiveFarCap.toFixed(2)}:1` : ''),
    },
    {
      ruleId: 'osrMinPercent',
      label: r.osrMinPercent.label,
      clause: r.osrMinPercent.source.clause,
      document: r.osrMinPercent.source.document,
      status: r.osrMinPercent.status,
      effectSummary: `Open space >= ${r.osrMinPercent.value}% of total GFA and >= 30% of plot area`,
    },
    {
      ruleId: 'heightPlaneSlopeFactor',
      label: r.heightPlaneSlopeFactor.label,
      clause: r.heightPlaneSlopeFactor.source.clause,
      document: r.heightPlaneSlopeFactor.source.document,
      status: r.heightPlaneSlopeFactor.status,
      effectSummary: `Height <= 2x distance to opposite road boundary`,
    },
    {
      ruleId: 'highRiseUnder30000MinRoadWidthM',
      label: r.highRiseUnder30000MinRoadWidthM.label,
      clause: r.highRiseUnder30000MinRoadWidthM.source.clause,
      document: r.highRiseUnder30000MinRoadWidthM.source.document,
      status: r.highRiseUnder30000MinRoadWidthM.status,
      effectSummary: highRiseAllowed
        ? `High-rise (>=23 m) permitted on ${maxQualifiedFrontageRoadWidthM.toFixed(1)} m road; 6.0 m all-sides setback applies if >=23 m`
        : heightCapReason,
    },
    {
      ruleId: 'condoOver10000MinRoadWidthM',
      label: r.condoOver10000MinRoadWidthM.label,
      clause: r.condoOver10000MinRoadWidthM.source.clause,
      document: r.condoOver10000MinRoadWidthM.source.document,
      status: r.condoOver10000MinRoadWidthM.status,
      effectSummary: over10000Allowed
        ? `Condo >10,000 m² permitted (${withinTransitRadius ? `within ${nearestStationM} m of BTS` : `road >= 30 m`})`
        : `Condo GFA capped < 10,000 m² (requires road >= 30 m or <= 500 m from BTS, plus >= 10 m road under MR33)`,
    },
  ];

  return {
    edges,
    roadEdges,
    maxRoadWidthM,
    maxQualifiedFrontageRoadWidthM,
    maxRoadFrontageM,
    nearestStationM,
    withinTransitRadius,
    baseFar,
    bonusFarPercent,
    effectiveFarCap,
    maxAllowedGfaSqm,
    highRiseAllowed,
    over10000Allowed,
    over30000Allowed,
    effectiveHeightCapM,
    heightCapReason,
    outsideZone,
    straddlingZone,
    appliedRules,
  };
}
