import * as turf from '@turf/turf';
import type { Feature, Polygon } from 'geojson';
import type {
  BuildingTypeConfig,
  ConstraintAttribution,
  LngLatRing,
  PlotEdgeInput,
  ResolvedEdgeInfo,
  RulesPack,
  VerificationStatus,
  UtmRing,
} from './types';
import { toLngLat } from './projection';

export interface ResolvedRegulationContext {
  buildingCfg: BuildingTypeConfig;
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
  typeGateAllowedGfaCapSqm: number | null;
  typeGateLabel: string;
  typeGateClause: string;
  typeGateStatus: VerificationStatus;
  typeGateReason: string;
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
    // 1.7: Never invent a silent road on edge 0; leave unspecified edges as neighbour
    const role = custom ? custom.role : 'neighbour';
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
      osmEstimated: custom?.confirmedWidth ? false : custom?.osmEstimated,
      confirmedWidth: custom?.confirmedWidth,
      widthSource: custom?.confirmedWidth ? 'user_confirmed' : custom?.widthSource,
      widthSourceNote: custom?.widthSourceNote,
      notAdjacentToMappedRoad: custom?.notAdjacentToMappedRoad,
      nearestMappedRoadDistanceM: custom?.nearestMappedRoadDistanceM,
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
): {
  outsideZone: boolean;
  straddlingZone: boolean;
  outsideVertexCount: number;
  totalVertexCount: number;
  matchedZoneCode: string | null;
  matchedSubZonePackId: string | null;
} {
  if (!zoneFeatures || zoneFeatures.length === 0 || plotRingLngLat.length < 3) {
    return {
      outsideZone: false,
      straddlingZone: false,
      outsideVertexCount: 0,
      totalVertexCount: plotRingLngLat.length,
      matchedZoneCode: null,
      matchedSubZonePackId: null,
    };
  }
  const matching = zoneFeatures.filter(
    (f) =>
      f.properties?.['subZonePackId'] === packId ||
      f.properties?.['packId'] === packId ||
      (packId === 'plan4thDraftWest' && f.properties?.['packId'] === 'plan4thDraft') ||
      !f.properties?.['packId']
  );
  const zones = matching.length > 0 ? matching : zoneFeatures;

  let outsideVertexCount = 0;
  for (const pt of plotRingLngLat) {
    const ptGeo = turf.point(pt);
    const inAny = zones.some((z) => turf.booleanPointInPolygon(ptGeo, z));
    if (!inAny) outsideVertexCount++;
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

  let centroidMatch: Feature<Polygon> | null = null;
  let allInsideCentroidZone = false;
  for (const z of zones) {
    if (turf.booleanPointInPolygon(centroid, z)) {
      centroidMatch = z;
      if (turf.booleanWithin(plotPoly, z)) {
        allInsideCentroidZone = true;
      }
      break;
    }
  }

  // Fallback check if centroid lands cleanly outside all polygons even if edge grazes
  if (!centroidMatch) {
    return {
      outsideZone: true,
      straddlingZone: false,
      outsideVertexCount,
      totalVertexCount: plotRingLngLat.length,
      matchedZoneCode: null,
      matchedSubZonePackId: null,
    };
  }

  return {
    outsideZone: false,
    straddlingZone: !allInsideCentroidZone || outsideVertexCount > 0,
    outsideVertexCount,
    totalVertexCount: plotRingLngLat.length,
    matchedZoneCode: String(centroidMatch.properties?.['zoneCode'] ?? '') || null,
    matchedSubZonePackId: String(centroidMatch.properties?.['subZonePackId'] ?? '') || null,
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
  zoneFeatures?: Feature<Polygon>[],
  buildingTypeId = 'condo'
): ResolvedRegulationContext {
  const r = pack.rules;
  const buildingCfg =
    pack.buildingTypes.find((b) => b.id === buildingTypeId) ?? pack.buildingTypes[0];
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

  // Bonuses (respect building-type eligibility)
  const eligibleBonusSet = buildingCfg.eligibleBonusIds
    ? new Set(buildingCfg.eligibleBonusIds)
    : null;
  let publicBenefitPct = 0;
  let todPct = 0;
  for (const b of pack.bonuses) {
    if (!activeBonusIds.includes(b.id)) continue;
    if (eligibleBonusSet && !eligibleBonusSet.has(b.id)) continue;
    if (!eligibleBonusSet && !b.applicableToCondo) continue;
    if (b.value <= 0) continue;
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
  const baseFar = buildingCfg.farApplies ? r.farBase.value : 0;
  const effectiveFarCap = Math.min(
    r.bcaMaxFarCap.value,
    baseFar * (1 + bonusFarPercent / 100)
  );

  // Road-width & building-type gates (MR33 Clause 2 + Zone Clause 14/15 per building type)
  const highRiseAllowed =
    maxQualifiedFrontageRoadWidthM >= r.highRiseUnder30000MinRoadWidthM.value;
  const over30000Allowed =
    maxQualifiedFrontageRoadWidthM >= r.highRiseOver30000MinRoadWidthM.value;

  const passesRoadOrTransit = (gate?: { minRoadWidthM: number; transitRadiusM: number }) =>
    !gate ||
    maxRoadWidthM >= gate.minRoadWidthM ||
    (nearestStationM !== null && nearestStationM <= gate.transitRadiusM);

  const g = buildingCfg.gates;
  let typeGateAllowedGfaCapSqm: number | null = null;
  let typeGateLabel = `Zoning ${buildingCfg.id} Scale Gate`;
  let typeGateClause = r.condoOver10000MinRoadWidthM.source.clause;
  let typeGateStatus: VerificationStatus = 'verified';
  let typeGateReason = `${buildingCfg.label} permitted within FAR`;

  if (buildingCfg.id === 'office') {
    typeGateLabel = 'Office Zoning Scale Gate (1,000 / 10,000 m²)';
    if (!passesRoadOrTransit(g.tier1RoadOrTransitPass) && g.tier1MaxGfaSqm) {
      typeGateAllowedGfaCapSqm = g.tier1MaxGfaSqm;
      typeGateClause = g.tier1RoadOrTransitPass?.clause ?? typeGateClause;
      typeGateReason = `Office capped <= 1,000 m² (needs >= 16 m road or <= ${g.tier1RoadOrTransitPass?.transitRadiusM ?? 500} m BTS)`;
    } else if (g.maxZoneAllowedGfaSqm) {
      typeGateAllowedGfaCapSqm = g.maxZoneAllowedGfaSqm;
      typeGateClause = g.maxZoneClause ?? typeGateClause;
      typeGateReason = `${pack.zone.code} caps Office <= ${g.maxZoneAllowedGfaSqm.toLocaleString()} m² (${typeGateClause})`;
    } else if (g.tier2MaxGfaSqm && !passesRoadOrTransit(g.tier2RoadOrTransitPass)) {
      typeGateAllowedGfaCapSqm = g.tier2MaxGfaSqm;
      typeGateClause = g.tier2RoadOrTransitPass?.clause ?? typeGateClause;
      typeGateReason = `Office >10,000 m² requires >=30 m road or <= 500 m BTS (${typeGateClause})`;
    } else {
      typeGateClause = g.tier2RoadOrTransitPass?.clause ?? g.tier1RoadOrTransitPass?.clause ?? typeGateClause;
      typeGateReason = `Office scale unlocked (>=16 m road or BTS transit radius)`;
    }
  } else if (buildingCfg.id === 'hotel') {
    typeGateLabel = 'Hotel Room-Count Gate (>50 rooms)';
    typeGateClause = g.tier1RoadOrTransitPass?.clause ?? 'MR56 ข้อ ๑๔(๘)';
    if (!passesRoadOrTransit(g.tier1RoadOrTransitPass) && g.maxRoomsWithoutGate) {
      const avgKeySqm = buildingCfg.avgUnitOrKeySizeSqm?.value ?? 36;
      const eff = buildingCfg.efficiencyRatio.value || 0.72;
      typeGateAllowedGfaCapSqm = Math.floor((g.maxRoomsWithoutGate * avgKeySqm) / eff);
      typeGateStatus = 'unverified';
      typeGateReason = `Hotel capped at 50 keys (~${typeGateAllowedGfaCapSqm.toLocaleString()} m² assumed) without >=16 m road or <=${g.tier1RoadOrTransitPass?.transitRadiusM ?? 500} m BTS`;
    } else {
      typeGateReason = `Hotel >50 keys permitted (>=16 m road or within ${g.tier1RoadOrTransitPass?.transitRadiusM ?? 500} m of BTS)`;
    }
  } else if (buildingCfg.id === 'mixed_use') {
    typeGateLabel = 'Mixed-Use Commercial Podium + Residential Gate';
    typeGateClause = g.tier1RoadOrTransitPass?.clause ?? 'MR56 ข้อ ๑๔(๑๑)&(๑๒)';
    if (!passesRoadOrTransit(g.tier1RoadOrTransitPass) && g.tier1MaxGfaSqm) {
      typeGateAllowedGfaCapSqm = g.tier1MaxGfaSqm - 0.1;
      typeGateReason = `Total GFA capped <10,000 m² (requires >=30 m road or <=500 m BTS)`;
    } else {
      typeGateReason = `Commercial podium & residential >10,000 m² unlocked (${withinTransitRadius ? `${nearestStationM} m to BTS` : 'road >=30 m'})`;
    }
  } else {
    typeGateLabel = 'Zoning 10,000 m² Condo Gate';
    typeGateClause = g.tier1RoadOrTransitPass?.clause ?? r.condoOver10000MinRoadWidthM.source.clause;
    if (!passesRoadOrTransit(g.tier1RoadOrTransitPass)) {
      typeGateAllowedGfaCapSqm = (g.tier1MaxGfaSqm ?? r.extraLargeGfaThresholdSqm.value) - 0.1;
      typeGateReason = `Condo capped <10,000 m² without >=30 m road or <=500 m BTS`;
    } else {
      typeGateReason = `Condo >10,000 m² zoning gate cleared (${withinTransitRadius ? `${nearestStationM} m to BTS` : 'road >=30 m'})`;
    }
  }

  // Extra-large (>=10,000 m2) ALSO requires MR33 Clause 2 (>=10m road & >=12m frontage)
  const over10000ZoningAllowed =
    typeGateAllowedGfaCapSqm === null || typeGateAllowedGfaCapSqm >= r.extraLargeGfaThresholdSqm.value;
  const over10000BcaAllowed =
    maxQualifiedFrontageRoadWidthM >= r.highRiseUnder30000MinRoadWidthM.value;
  const over10000Allowed = over10000ZoningAllowed && over10000BcaAllowed;

  let maxAllowedGfaSqm = plotAreaSqm * effectiveFarCap;
  if (typeGateAllowedGfaCapSqm !== null) {
    maxAllowedGfaSqm = Math.min(maxAllowedGfaSqm, typeGateAllowedGfaCapSqm);
  }
  if (!over10000BcaAllowed) {
    maxAllowedGfaSqm = Math.min(maxAllowedGfaSqm, r.extraLargeGfaThresholdSqm.value - 0.1);
  } else if (!over30000Allowed && maxAllowedGfaSqm > 30000) {
    maxAllowedGfaSqm = Math.min(maxAllowedGfaSqm, 30000);
  }

  // Height cap
  const effectiveHeightCapM = highRiseAllowed
    ? 200.0 // No fixed statutory zone height cap in ย.7 / ย.10; governed by 2x height plane & FAR
    : r.highRiseHeightThresholdM.value - 0.01; // strictly < 23.0 m

  const heightCapReason = highRiseAllowed
    ? `No fixed zone height ceiling in ${pack.zone.code}; governed by 2x road height plane & FAR`
    : roadEdges.length === 0
      ? 'No road frontage selected - height capped below 23 m'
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
      matchTier: r.farBase.matchTier,
      sourceNote: r.farBase.notes,
      effectSummary: `Base FAR ${baseFar}:1` + (bonusFarPercent > 0 ? ` + ${bonusFarPercent}% bonus = ${effectiveFarCap.toFixed(2)}:1` : ''),
    },
    {
      ruleId: 'osrMinPercent',
      label: r.osrMinPercent.label,
      clause: `${r.osrMinPercent.source.clause} & ${buildingCfg.bcaMinOpenSpacePlotPercent.source.clause}`,
      document: r.osrMinPercent.source.document,
      status: r.osrMinPercent.status,
      matchTier: r.osrMinPercent.matchTier,
      sourceNote: r.osrMinPercent.notes,
      effectSummary: `Open space >= ${r.osrMinPercent.value}% of total GFA and >= ${buildingCfg.bcaMinOpenSpacePlotPercent.value}% of plot area (${buildingCfg.label})`,
    },
    {
      ruleId: 'heightPlaneSlopeFactor',
      label: r.heightPlaneSlopeFactor.label,
      clause: r.heightPlaneSlopeFactor.source.clause,
      document: r.heightPlaneSlopeFactor.source.document,
      status: r.heightPlaneSlopeFactor.status,
      matchTier: r.heightPlaneSlopeFactor.matchTier,
      sourceNote: r.heightPlaneSlopeFactor.notes,
      effectSummary: `Height <= 2x distance to opposite road boundary`,
    },
    {
      ruleId: 'highRiseUnder30000MinRoadWidthM',
      label: r.highRiseUnder30000MinRoadWidthM.label,
      clause: r.highRiseUnder30000MinRoadWidthM.source.clause,
      document: r.highRiseUnder30000MinRoadWidthM.source.document,
      status: r.highRiseUnder30000MinRoadWidthM.status,
      matchTier: r.highRiseUnder30000MinRoadWidthM.matchTier,
      sourceNote: r.highRiseUnder30000MinRoadWidthM.notes,
      effectSummary: highRiseAllowed
        ? `High-rise (>=23 m) permitted on ${maxQualifiedFrontageRoadWidthM.toFixed(1)} m road; 6.0 m all-sides setback applies if >=23 m`
        : heightCapReason,
    },
    {
      ruleId: 'typeZoningGate',
      label: typeGateLabel,
      clause: typeGateClause,
      document: pack.name,
      status: typeGateStatus,
      matchTier: typeGateStatus === 'verified' ? 'strict' : undefined,
      effectSummary: typeGateReason,
    },
  ];

  return {
    buildingCfg,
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
    typeGateAllowedGfaCapSqm,
    typeGateLabel,
    typeGateClause,
    typeGateStatus,
    typeGateReason,
    outsideZone,
    straddlingZone,
    appliedRules,
  };
}
