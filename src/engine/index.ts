import type {
  AssumptionOverrides,
  FeasibilityInput,
  FeasibilityResult,
  GhostLayerData,
  GhostStage,
  RoadWidthSensitivityRow,
  RulesPack,
  SetbackBandMode,
} from './types';
import { validateAndRepairPlot } from './polygonOps';
import { polygonsUtmToLngLat, ringPerimeterUtm, ringToUtm, signedAreaUtm } from './projection';
import {
  checkZoneContainment,
  resolveRegulationContext,
} from './rulesResolver';
import { computeEnvelopeAndGhostLayers } from './envelope';
import { generateConceptDesigns } from './concepts';
import { validateAssumptionOverrides } from './assumptions';

export * from './types';
export { toUtm, toLngLat, ringToUtm, polygonsUtmToLngLat } from './projection';
export { validateAndRepairPlot, hasSelfIntersection } from './polygonOps';
export { resolveRegulationContext } from './rulesResolver';
export { computeProjectedFootprintUnionArea, buildChecklist } from './concepts';
export { validateAssumptionOverrides, getAssumptionBounds, getAssumptionDefaults } from './assumptions';

const FEASIBILITY_CACHE = new Map<string, FeasibilityResult>();
const FEASIBILITY_CACHE_MAX = 64;

export function clearFeasibilityCache(): void {
  FEASIBILITY_CACHE.clear();
}

function buildPackFingerprint(pack: RulesPack): string {
  const ruleVals = Object.values(pack.rules)
    .map((r) => (typeof r === 'object' && r !== null && 'value' in r ? String(r.value) : ''))
    .join(',');
  const bt = pack.buildingTypes
    .map((b) => `${b.id}:${b.floorToFloorMeters.value}:${b.parkingSqmPerSpace.value}:${b.bcaMinOpenSpacePlotPercent.value}`)
    .join(';');
  const bon = pack.bonuses.map((b) => `${b.id}:${b.value}`).join(',');
  return `${pack.packId}|${ruleVals}|${bt}|${bon}`;
}

function buildInputCacheKey(input: FeasibilityInput): string {
  const ringKey = input.plotRingLngLat
    .map(([x, y]) => `${Math.round(x * 1e6)},${Math.round(y * 1e6)}`)
    .join(';');
  const edgeKey = (input.edges ?? [])
    .map(
      (e) =>
        `${e.index}:${e.role}:${e.roadWidthM.toFixed(2)}:${e.confirmedWidth ? 'c' : e.osmEstimated === false ? 'v' : 'e'}`
    )
    .join('|');
  const bonusesKey = [...input.activeBonusIds].sort().join(',');
  const ov = input.assumptionOverrides;
  const ovKey = ov
    ? `${ov.avgCondoUnitSizeSqm ?? ''}:${ov.floorToFloorMeters ?? ''}:${ov.podiumFloorToFloorMeters ?? ''}:${ov.parkingSpaceAreaAllowanceSqm ?? ''}:${ov.maxBasementParkingLevels ?? ''}:${ov.basementParkingCountsTowardFar ?? ''}`
    : '';
  return [
    buildPackFingerprint(input.rulesPack),
    input.rulesPackWest ? buildPackFingerprint(input.rulesPackWest) : '',
    input.buildingTypeId,
    input.parkingStrategy ?? 'basement',
    input.setbackBandMode ?? 'whole_building',
    ovKey,
    bonusesKey,
    edgeKey,
    ringKey,
    input.stationsLngLat?.length ?? 0,
    input.zoneFeatures?.length ?? 0,
  ].join('#');
}

function applyAssumptionOverrides(
  pack: RulesPack,
  buildingTypeId: string,
  overrides?: AssumptionOverrides
): { pack: RulesPack; warnings: ReturnType<typeof validateAssumptionOverrides>['warnings'] } {
  if (!overrides) return { pack, warnings: [] };
  const { sanitized, warnings } = validateAssumptionOverrides(overrides, buildingTypeId, pack);
  const hasAny =
    sanitized.avgCondoUnitSizeSqm !== undefined ||
    sanitized.floorToFloorMeters !== undefined ||
    sanitized.podiumFloorToFloorMeters !== undefined ||
    sanitized.parkingSpaceAreaAllowanceSqm !== undefined ||
    sanitized.maxBasementParkingLevels !== undefined ||
    sanitized.basementParkingCountsTowardFar !== undefined;
  if (!hasAny) return { pack, warnings };

  const nextRules = { ...pack.rules };
  if (sanitized.avgCondoUnitSizeSqm !== undefined && nextRules.assumedAvgCondoUnitSizeSqm) {
    nextRules.assumedAvgCondoUnitSizeSqm = {
      ...nextRules.assumedAvgCondoUnitSizeSqm,
      value: sanitized.avgCondoUnitSizeSqm,
    };
  }
  if (sanitized.parkingSpaceAreaAllowanceSqm !== undefined && nextRules.parkingSpaceAreaAllowanceSqm) {
    nextRules.parkingSpaceAreaAllowanceSqm = {
      ...nextRules.parkingSpaceAreaAllowanceSqm,
      value: sanitized.parkingSpaceAreaAllowanceSqm,
    };
  }
  if (sanitized.maxBasementParkingLevels !== undefined && nextRules.maxBasementParkingLevels) {
    nextRules.maxBasementParkingLevels = {
      ...nextRules.maxBasementParkingLevels,
      value: sanitized.maxBasementParkingLevels,
    };
  }
  if (sanitized.basementParkingCountsTowardFar !== undefined && nextRules.basementParkingCountsTowardFar) {
    nextRules.basementParkingCountsTowardFar = {
      ...nextRules.basementParkingCountsTowardFar,
      value: sanitized.basementParkingCountsTowardFar,
    };
  }

  const nextBts = pack.buildingTypes.map((bt) => {
    if (bt.id !== buildingTypeId) return bt;
    const copy = { ...bt };
    if (sanitized.floorToFloorMeters !== undefined) {
      copy.floorToFloorMeters = {
        ...copy.floorToFloorMeters,
        value: sanitized.floorToFloorMeters,
      };
    }
    if (sanitized.podiumFloorToFloorMeters !== undefined) {
      copy.podiumFloorToFloorMeters = {
        ...copy.podiumFloorToFloorMeters,
        value: sanitized.podiumFloorToFloorMeters,
      };
    }
    if (sanitized.avgCondoUnitSizeSqm !== undefined && copy.avgUnitOrKeySizeSqm && bt.id !== 'hotel') {
      copy.avgUnitOrKeySizeSqm = {
        ...copy.avgUnitOrKeySizeSqm,
        value: sanitized.avgCondoUnitSizeSqm,
      };
    }
    return copy;
  });

  return { pack: { ...pack, rules: nextRules, buildingTypes: nextBts }, warnings };
}

function makeEmptyGhostLayers(): Record<GhostStage, GhostLayerData> {
  return {
    plot: { stage: 'plot', label: '1. Plot Outline', slices: [], constraints: [] },
    setbacks: { stage: 'setbacks', label: '2. + Setbacks', slices: [], constraints: [] },
    height_plane: { stage: 'height_plane', label: '3. + Height Plane', slices: [], constraints: [] },
    caps: { stage: 'caps', label: '4. + Height & Road Caps', slices: [], constraints: [] },
    far_mass: { stage: 'far_mass', label: '5. Allowed Mass (FAR)', slices: [], constraints: [] },
  };
}

export function evaluateFeasibility(input: FeasibilityInput): FeasibilityResult {
  const t0 = performance.now();
  const cacheKey = buildInputCacheKey(input);
  const cached = FEASIBILITY_CACHE.get(cacheKey);
  if (cached) {
    // Move to most-recent & report fast cache-hit computeTimeMs
    FEASIBILITY_CACHE.delete(cacheKey);
    FEASIBILITY_CACHE.set(cacheKey, cached);
    return {
      ...cached,
      computeTimeMs: Math.round((performance.now() - t0) * 100) / 100,
    };
  }
  if (!input.plotRingLngLat || input.plotRingLngLat.length < 3) {
    return {
      valid: false,
      errorMessage: 'Plot requires at least 3 distinct vertices.',
      infeasible: true,
      infeasibleReasons: ['Plot requires at least 3 distinct vertices.'],
      noRoadFrontage: false,
      dependsOnEstimatedRoadWidth: false,
      estimatedRoadEdgesAffecting: [],
      validationWarnings: [],
      assumptionWarnings: [],
      repairedFromSelfIntersection: false,
      outsideZone: false,
      straddlingZone: false,
      outsideVertexCount: 0,
      totalVertexCount: input.plotRingLngLat?.length ?? 0,
      activeZoneCode: input.rulesPack.zone.code,
      plotAreaSqm: 0,
      plotPerimeterM: 0,
      plotPolygonLngLat: [],
      nearestStationM: null,
      withinTransitRadius: false,
      edges: [],
      effectiveMaxRoadWidthM: 0,
      baseFar: input.rulesPack.rules.farBase.value,
      bonusFarPercent: 0,
      effectiveFarCap: input.rulesPack.rules.farBase.value,
      maxAllowedGfaSqm: 0,
      effectiveHeightCapM: 0,
      heightCapReason: 'Invalid plot',
      highRiseAllowed: false,
      over10000Allowed: false,
      setbackRegimeUsed: 'low_rise_9m',
      setbackBandMode: input.setbackBandMode ?? 'whole_building',
      basementParkingCountsTowardFar: Boolean(input.rulesPack.rules.basementParkingCountsTowardFar?.value ?? true),
      bindingRoadConfidence: 'none',
      keyAssumptions: [],
      ghostLayers: makeEmptyGhostLayers(),
      allowedEnvelopeSlices: [],
      envelopeMaxHeightM: 0,
      envelopeCappedGfaSqm: 0,
      concepts: [],
      appliedRules: [],
      computeTimeMs: Math.round((performance.now() - t0) * 100) / 100,
    };
  }

  // (a) Zone containment check FIRST (before area limits) so outside-zone oversize boxes report Outside study area
  const zoneAudit = checkZoneContainment(
    input.plotRingLngLat,
    input.rulesPack.packId,
    input.zoneFeatures
  );

  if (input.zoneFeatures && input.zoneFeatures.length > 0 && zoneAudit.outsideZone) {
    const rawUtm = ringToUtm(input.plotRingLngLat);
    const rawAreaSqm = Math.abs(signedAreaUtm(rawUtm));
    const rawPerimM = ringPerimeterUtm(rawUtm);
    const safeRing = signedAreaUtm(rawUtm) < 0 ? [...rawUtm].reverse() : rawUtm;
    return {
      valid: false,
      errorMessage:
        `Plot centroid lies outside modelled Phra Khanong zones (${input.rulesPack.packId === 'plan2013' ? 'ย.7-21' : 'ย.10-5 East / ย.9-26 West'}). Evaluation is disabled outside mapped boundaries instead of extrapolating.`,
      infeasible: true,
      infeasibleReasons: [
        `Plot centroid lies outside modelled Phra Khanong zones (${input.rulesPack.packId === 'plan2013' ? 'ย.7-21' : 'ย.10-5 East / ย.9-26 West'}).`,
      ],
      noRoadFrontage: false,
      dependsOnEstimatedRoadWidth: false,
      estimatedRoadEdgesAffecting: [],
      validationWarnings: [],
      assumptionWarnings: [],
      repairedFromSelfIntersection: false,
      outsideZone: true,
      straddlingZone: false,
      outsideVertexCount: zoneAudit.outsideVertexCount,
      totalVertexCount: zoneAudit.totalVertexCount,
      activeZoneCode: 'Outside study area',
      plotAreaSqm: Math.round(rawAreaSqm * 100) / 100,
      plotPerimeterM: Math.round(rawPerimM * 100) / 100,
      plotPolygonLngLat: safeRing.length >= 3 ? polygonsUtmToLngLat([[safeRing]])[0] : [],
      nearestStationM: null,
      withinTransitRadius: false,
      edges: [],
      effectiveMaxRoadWidthM: 0,
      baseFar: 0,
      bonusFarPercent: 0,
      effectiveFarCap: 0,
      maxAllowedGfaSqm: 0,
      effectiveHeightCapM: 0,
      heightCapReason: 'Outside modelled zone boundaries',
      highRiseAllowed: false,
      over10000Allowed: false,
      setbackRegimeUsed: 'low_rise_9m',
      setbackBandMode: input.setbackBandMode ?? 'whole_building',
      basementParkingCountsTowardFar: Boolean(input.rulesPack.rules.basementParkingCountsTowardFar?.value ?? true),
      bindingRoadConfidence: 'none',
      keyAssumptions: [],
      ghostLayers: makeEmptyGhostLayers(),
      allowedEnvelopeSlices: [],
      envelopeMaxHeightM: 0,
      envelopeCappedGfaSqm: 0,
      concepts: [],
      appliedRules: [],
      computeTimeMs: Math.round((performance.now() - t0) * 100) / 100,
    };
  }

  // (b) Plot geometry, oversize (>50,000 m2), and sliver validation AFTER zone check
  const validated = validateAndRepairPlot(input.plotRingLngLat, input.rulesPack);

  if (!validated.valid) {
    return {
      valid: false,
      errorMessage: validated.errorMessage ?? 'Invalid plot polygon.',
      infeasible: true,
      infeasibleReasons: [validated.errorMessage ?? 'Invalid plot polygon.'],
      noRoadFrontage: false,
      dependsOnEstimatedRoadWidth: false,
      estimatedRoadEdgesAffecting: [],
      validationWarnings: validated.warnings,
      assumptionWarnings: [],
      repairedFromSelfIntersection: validated.repairedFromSelfIntersection,
      outsideZone: false,
      straddlingZone: zoneAudit.straddlingZone,
      outsideVertexCount: zoneAudit.outsideVertexCount,
      totalVertexCount: zoneAudit.totalVertexCount,
      activeZoneCode: zoneAudit.matchedZoneCode ?? input.rulesPack.zone.code,
      plotAreaSqm: Math.round(validated.areaSqm * 100) / 100,
      plotPerimeterM: Math.round(ringPerimeterUtm(validated.outerRingUtm) * 100) / 100,
      plotPolygonLngLat: [],
      nearestStationM: null,
      withinTransitRadius: false,
      edges: [],
      effectiveMaxRoadWidthM: 0,
      baseFar: input.rulesPack.rules.farBase.value,
      bonusFarPercent: 0,
      effectiveFarCap: input.rulesPack.rules.farBase.value,
      maxAllowedGfaSqm: 0,
      effectiveHeightCapM: 0,
      heightCapReason: 'Invalid plot',
      highRiseAllowed: false,
      over10000Allowed: false,
      setbackRegimeUsed: 'low_rise_9m',
      setbackBandMode: input.setbackBandMode ?? 'whole_building',
      basementParkingCountsTowardFar: Boolean(input.rulesPack.rules.basementParkingCountsTowardFar?.value ?? true),
      bindingRoadConfidence: 'none',
      keyAssumptions: [],
      ghostLayers: makeEmptyGhostLayers(),
      allowedEnvelopeSlices: [],
      envelopeMaxHeightM: 0,
      envelopeCappedGfaSqm: 0,
      concepts: [],
      appliedRules: [],
      computeTimeMs: Math.round((performance.now() - t0) * 100) / 100,
    };
  }

  const baseEffectivePack =
    zoneAudit.matchedSubZonePackId === 'plan4thDraftWest' && input.rulesPackWest
      ? input.rulesPackWest
      : input.rulesPack;
  const { pack: effectivePack, warnings: assumptionWarnings } = applyAssumptionOverrides(
    baseEffectivePack,
    input.buildingTypeId,
    input.assumptionOverrides
  );

  const buildingCfg =
    effectivePack.buildingTypes.find((b) => b.id === input.buildingTypeId) ??
    effectivePack.buildingTypes[0];
  const floorToFloorM = buildingCfg?.floorToFloorMeters.value ?? 3.2;
  const setbackBandMode: SetbackBandMode = input.setbackBandMode ?? 'whole_building';

  const ctx = resolveRegulationContext(
    validated.areaSqm,
    input.plotRingLngLat,
    validated.outerRingUtm,
    effectivePack,
    input.activeBonusIds,
    input.edges,
    input.stationsLngLat,
    input.zoneFeatures,
    buildingCfg?.id ?? 'condo'
  );

  const env = computeEnvelopeAndGhostLayers(
    validated.outerRingUtm,
    validated.areaSqm,
    ctx,
    effectivePack,
    floorToFloorM,
    setbackBandMode
  );

  // Compare whole_building vs per_wall envelope GFA & height transparently (when not already MR33 high-rise 6m all-sides)
  let setbackConflictDelta: FeasibilityResult['setbackConflictDelta'];
  if (env.setbackRegimeUsed === 'high_rise_xl_6m') {
    setbackConflictDelta = {
      wholeMaxGfaSqm: env.envelopeCappedGfaSqm,
      perWallMaxGfaSqm: env.envelopeCappedGfaSqm,
      gfaDeltaSqm: 0,
      wholeMaxHeightM: env.envelopeMaxHeightM,
      perWallMaxHeightM: env.envelopeMaxHeightM,
      heightDeltaM: 0,
    };
  } else {
    const altMode: SetbackBandMode = setbackBandMode === 'whole_building' ? 'per_wall' : 'whole_building';
    const altEnv = computeEnvelopeAndGhostLayers(
      validated.outerRingUtm,
      validated.areaSqm,
      ctx,
      effectivePack,
      floorToFloorM,
      altMode
    );
    const wholeEnv = setbackBandMode === 'whole_building' ? env : altEnv;
    const perWallEnv = setbackBandMode === 'per_wall' ? env : altEnv;
    setbackConflictDelta = {
      wholeMaxGfaSqm: Math.round(wholeEnv.envelopeCappedGfaSqm * 100) / 100,
      perWallMaxGfaSqm: Math.round(perWallEnv.envelopeCappedGfaSqm * 100) / 100,
      gfaDeltaSqm: Math.round((perWallEnv.envelopeCappedGfaSqm - wholeEnv.envelopeCappedGfaSqm) * 100) / 100,
      wholeMaxHeightM: wholeEnv.envelopeMaxHeightM,
      perWallMaxHeightM: perWallEnv.envelopeMaxHeightM,
      heightDeltaM: Math.round((perWallEnv.envelopeMaxHeightM - wholeEnv.envelopeMaxHeightM) * 100) / 100,
    };
  }

  const concepts = generateConceptDesigns(
    validated.outerRingUtm,
    validated.areaSqm,
    env.allowedEnvelopeSlices,
    ctx,
    effectivePack,
    floorToFloorM,
    input.parkingStrategy ?? 'basement',
    setbackBandMode
  );

  // Compare basementParkingCountsTowardFar=true vs false transparently (when basement parking can affect FAR)
  const basementCountsFar = effectivePack.rules.basementParkingCountsTowardFar?.value ?? true;
  const pickPrimaryMetrics = (list: typeof concepts) => {
    const avail = list.filter((c) => c.available);
    if (avail.length === 0) return { gfa: 0, height: 0, hasBasement: false };
    const top = [...avail].sort((a, b) => b.totalGfaSqm - a.totalGfaSqm)[0];
    return {
      gfa: Math.round(top.totalGfaSqm * 100) / 100,
      height: Math.round(top.maxHeightM * 100) / 100,
      hasBasement: list.some((c) => c.basementLevelsCount > 0),
    };
  };
  const currentMetrics = pickPrimaryMetrics(concepts);
  const groundEnvAreaEst = env.allowedEnvelopeSlices[0]?.footprintAreaSqm ?? 0;
  const needsCounterfactual =
    (basementCountsFar && currentMetrics.hasBasement) ||
    (!basementCountsFar &&
      concepts.some(
        (c) =>
          c.basementLevelsCount > 0 &&
          c.totalGfaSqm + c.basementLevelsCount * groundEnvAreaEst > ctx.maxAllowedGfaSqm + 0.5
      ));
  let basementFarConflictDelta: FeasibilityResult['basementFarConflictDelta'];
  if (!needsCounterfactual) {
    basementFarConflictDelta = {
      countBasementGfaSqm: currentMetrics.gfa,
      exemptBasementGfaSqm: currentMetrics.gfa,
      gfaDeltaSqm: 0,
      countBasementMaxHeightM: currentMetrics.height,
      exemptBasementMaxHeightM: currentMetrics.height,
      heightDeltaM: 0,
    };
  } else {
    const altPack: RulesPack = {
      ...effectivePack,
      rules: {
        ...effectivePack.rules,
        basementParkingCountsTowardFar: {
          ...effectivePack.rules.basementParkingCountsTowardFar,
          value: !basementCountsFar,
        },
      },
    };
    const altConcepts = generateConceptDesigns(
      validated.outerRingUtm,
      validated.areaSqm,
      env.allowedEnvelopeSlices,
      ctx,
      altPack,
      floorToFloorM,
      input.parkingStrategy ?? 'basement',
      setbackBandMode
    );
    const altMetrics = pickPrimaryMetrics(altConcepts);
    const countM = basementCountsFar ? currentMetrics : altMetrics;
    const exemptM = basementCountsFar ? altMetrics : currentMetrics;
    basementFarConflictDelta = {
      countBasementGfaSqm: countM.gfa,
      exemptBasementGfaSqm: exemptM.gfa,
      gfaDeltaSqm: Math.round((exemptM.gfa - countM.gfa) * 100) / 100,
      countBasementMaxHeightM: countM.height,
      exemptBasementMaxHeightM: exemptM.height,
      heightDeltaM: Math.round((exemptM.height - countM.height) * 100) / 100,
    };
  }

  const warnings = [...validated.warnings];
  if (zoneAudit.outsideVertexCount > 0) {
    warnings.push(
      `${zoneAudit.outsideVertexCount} of ${zoneAudit.totalVertexCount} plot vertices lie outside the modelled study zone boundary.`
    );
  }
  if (ctx.straddlingZone) {
    warnings.push(`Plot straddles the ${effectivePack.zone.code} boundary (evaluated using centroid zone).`);
  }
  const noRoadFrontage = ctx.roadEdges.length === 0;
  if (noRoadFrontage) {
    warnings.push('No road frontage selected - height capped below 23 m');
  }

  const anyConceptAvailable = concepts.some((c) => c.available && c.floorCount > 0);
  const infeasibleReasons: string[] = [];
  if (noRoadFrontage) {
    infeasibleReasons.push('No public road frontage selected — building permit requires >= 1 public road edge.');
  }
  if (!anyConceptAvailable) {
    if (env.allowedEnvelopeSlices.length === 0) {
      if (env.ghostLayers.setbacks.slices.length === 0) {
        infeasibleReasons.push(
          `Perimeter setbacks consumed the entire buildable footprint (${validated.areaSqm.toFixed(0)} m² plot, min width ${validated.minThicknessM.toFixed(1)} m).`
        );
      } else if (env.ghostLayers.height_plane.slices.length === 0) {
        infeasibleReasons.push(`2x road height plane clipped all buildable area above perimeter setbacks.`);
      } else {
        infeasibleReasons.push(`Zoning height/area caps (${ctx.heightCapReason}) left zero feasible buildable floors.`);
      }
    } else {
      const pocketArea = env.allowedEnvelopeSlices[0]?.footprintAreaSqm ?? 0;
      infeasibleReasons.push(
        `Remaining setback-clear pocket (${pocketArea.toFixed(1)} m²) is too narrow or small to fit a viable concept floorplate.`
      );
    }
  } else if (concepts.every((c) => c.infeasible)) {
    for (const c of concepts) {
      for (const r of c.infeasibleReasons) {
        if (!infeasibleReasons.includes(r)) infeasibleReasons.push(r);
      }
    }
  }
  const infeasible = infeasibleReasons.length > 0;
  const infeasibleReason = infeasibleReasons[0];

  const plotPolygonLngLat = polygonsUtmToLngLat([[validated.outerRingUtm]])[0];

  const estimatedRoadEdgesAffecting = ctx.roadEdges
    .filter((e) => e.osmEstimated !== false && !e.confirmedWidth)
    .map((e) => e.index);
  const dependsOnEstimatedRoadWidth = estimatedRoadEdgesAffecting.length > 0;
  const bindingRoadConfidence: FeasibilityResult['bindingRoadConfidence'] = noRoadFrontage
    ? 'none'
    : dependsOnEstimatedRoadWidth
      ? 'estimated'
      : ctx.roadEdges.some((e) => e.confirmedWidth === true || e.widthSource === 'user_confirmed')
        ? 'user_confirmed'
        : 'verified_bma';

  const er = effectivePack.rules;
  const keyAssumptions: FeasibilityResult['keyAssumptions'] = [
    {
      ruleId: er.setbackBandGovernsByWholeBuilding.id,
      label: er.setbackBandGovernsByWholeBuilding.label,
      valueSummary: setbackBandMode === 'whole_building' ? 'Whole-building band (conservative)' : 'Per-wall stepped band (BMA 2544)',
      status: er.setbackBandGovernsByWholeBuilding.status,
      clause: er.setbackBandGovernsByWholeBuilding.source.clause,
      sourceNote: er.setbackBandGovernsByWholeBuilding.notes ?? 'Conflicting MR55 ข้อ 50 vs BMA 2544 ข้อ 54 wording.',
    },
    ...(input.parkingStrategy === 'basement' || concepts.some((c) => c.basementLevelsCount > 0)
      ? [
          {
            ruleId: er.basementParkingCountsTowardFar.id,
            label: er.basementParkingCountsTowardFar.label,
            valueSummary: er.basementParkingCountsTowardFar.value
              ? 'Counted toward FAR (conservative unverified default)'
              : 'Excluded from FAR (user interpretation)',
            status: er.basementParkingCountsTowardFar.status,
            clause: er.basementParkingCountsTowardFar.source.clause,
            sourceNote: er.basementParkingCountsTowardFar.notes ?? 'Plan/Draft texts silent on basements.',
          },
          ...(er.maxBasementParkingLevels
            ? [
                {
                  ruleId: er.maxBasementParkingLevels.id,
                  label: er.maxBasementParkingLevels.label,
                  valueSummary: `${er.maxBasementParkingLevels.value} levels max`,
                  status: er.maxBasementParkingLevels.status,
                  clause: er.maxBasementParkingLevels.source.clause,
                  sourceNote: er.maxBasementParkingLevels.notes ?? 'Geotechnical practice, not law.',
                },
              ]
            : []),
        ]
      : []),
    ...(input.parkingStrategy === 'podium' || concepts.some((c) => c.parkingFloorsCount > 0)
      ? [
          {
            ruleId: er.podiumParkingCountsTowardFar.id,
            label: er.podiumParkingCountsTowardFar.label,
            valueSummary: er.podiumParkingCountsTowardFar.value
              ? 'Counted toward FAR (conservative unverified default)'
              : 'Excluded from FAR',
            status: er.podiumParkingCountsTowardFar.status,
            clause: er.podiumParkingCountsTowardFar.source.clause,
            sourceNote: er.podiumParkingCountsTowardFar.notes ?? 'Plan/Draft texts have no private podium parking exclusion.',
          },
        ]
      : []),
    {
      ruleId: 'floorToFloorMeters',
      label: `${buildingCfg.label.split(' ')[0]} Floor-to-Floor`,
      valueSummary: `${buildingCfg.floorToFloorMeters.value.toFixed(1)} m (podium ${buildingCfg.podiumFloorToFloorMeters.value.toFixed(1)} m)`,
      status: buildingCfg.floorToFloorMeters.status,
      clause: buildingCfg.floorToFloorMeters.source.clause,
      sourceNote: buildingCfg.floorToFloorMeters.notes ?? 'Typical practice above MR55 ข้อ 22 statutory minimum.',
    },
    {
      ruleId: er.parkingSpaceAreaAllowanceSqm.id,
      label: er.parkingSpaceAreaAllowanceSqm.label,
      valueSummary: `${er.parkingSpaceAreaAllowanceSqm.value} m²/car gross`,
      status: er.parkingSpaceAreaAllowanceSqm.status,
      clause: er.parkingSpaceAreaAllowanceSqm.source.clause,
      sourceNote: er.parkingSpaceAreaAllowanceSqm.notes ?? 'Stall + drive aisle efficiency, not law.',
    },
    ...(buildingCfg.id === 'condo' || buildingCfg.id === 'mixed_use'
      ? [
          {
            ruleId: 'assumedAvgCondoUnitSizeSqm',
            label: 'Assumed Avg Condo Unit Size',
            valueSummary: `${buildingCfg.avgUnitOrKeySizeSqm?.value ?? er.assumedAvgCondoUnitSizeSqm?.value ?? 35} m² (${(buildingCfg.avgUnitOrKeySizeSqm?.value ?? er.assumedAvgCondoUnitSizeSqm?.value ?? 35) >= 60 ? '>=60 m² 1/unit' : '<60 m² -> 1/120 m²'})`,
            status: er.assumedAvgCondoUnitSizeSqm?.status ?? 'assumption',
            clause: er.parkingUnitThresholdSqm.source.clause,
            sourceNote: er.assumedAvgCondoUnitSizeSqm?.notes ?? 'Market product mix assumption, not law.',
          },
        ]
      : buildingCfg.id === 'hotel' && buildingCfg.parkingPerRoomsThreshold
        ? [
            {
              ruleId: buildingCfg.parkingPerRoomsThreshold.id,
              label: buildingCfg.parkingPerRoomsThreshold.label,
              valueSummary: `1/${buildingCfg.parkingPerRoomsThreshold.value} keys vs 1/120 m²`,
              status: buildingCfg.parkingPerRoomsThreshold.status,
              clause: buildingCfg.parkingPerRoomsThreshold.source.clause,
              sourceNote: buildingCfg.parkingPerRoomsThreshold.notes ?? 'Simplified hotel parking bracket.',
            },
          ]
        : []),
  ];

  const computed: FeasibilityResult = {
    valid: true,
    infeasible,
    infeasibleReasons,
    infeasibleReason,
    noRoadFrontage,
    dependsOnEstimatedRoadWidth,
    estimatedRoadEdgesAffecting,
    bindingRoadConfidence,
    validationWarnings: warnings,
    assumptionWarnings,
    repairedFromSelfIntersection: validated.repairedFromSelfIntersection,
    outsideZone: ctx.outsideZone,
    straddlingZone: ctx.straddlingZone,
    outsideVertexCount: zoneAudit.outsideVertexCount,
    totalVertexCount: zoneAudit.totalVertexCount,
    activeZoneCode: effectivePack.zone.code,
    plotAreaSqm: Math.round(validated.areaSqm * 100) / 100,
    plotPerimeterM: Math.round(ringPerimeterUtm(validated.outerRingUtm) * 100) / 100,
    plotPolygonLngLat,
    nearestStationM: ctx.nearestStationM,
    withinTransitRadius: ctx.withinTransitRadius,
    edges: ctx.edges,
    effectiveMaxRoadWidthM: ctx.maxRoadWidthM,
    baseFar: ctx.baseFar,
    bonusFarPercent: ctx.bonusFarPercent,
    effectiveFarCap: Math.round(ctx.effectiveFarCap * 1000) / 1000,
    maxAllowedGfaSqm: Math.round(ctx.maxAllowedGfaSqm * 100) / 100,
    effectiveHeightCapM: ctx.effectiveHeightCapM,
    heightCapReason: ctx.heightCapReason,
    highRiseAllowed: ctx.highRiseAllowed,
    over10000Allowed: ctx.over10000Allowed,
    setbackRegimeUsed: env.setbackRegimeUsed,
    setbackBandMode,
    setbackConflictDelta,
    basementParkingCountsTowardFar: basementCountsFar,
    basementFarConflictDelta,
    keyAssumptions,
    ghostLayers: env.ghostLayers,
    allowedEnvelopeSlices: env.allowedEnvelopeSlices,
    envelopeMaxHeightM: env.envelopeMaxHeightM,
    envelopeCappedGfaSqm: env.envelopeCappedGfaSqm,
    concepts,
    appliedRules: ctx.appliedRules,
    computeTimeMs: Math.round((performance.now() - t0) * 100) / 100,
  };

  if (FEASIBILITY_CACHE.size >= FEASIBILITY_CACHE_MAX) {
    const oldest = FEASIBILITY_CACHE.keys().next().value;
    if (oldest !== undefined) FEASIBILITY_CACHE.delete(oldest);
  }
  FEASIBILITY_CACHE.set(cacheKey, computed);
  return computed;
}

export function evaluateRoadWidthSensitivity(
  input: FeasibilityInput,
  edgeIndex: number,
  widths: number[] = [6, 8, 10, 12, 18, 30]
): RoadWidthSensitivityRow[] {
  const base = evaluateFeasibility(input);
  if (!base.valid) return [];

  const baseEdges =
    input.edges && input.edges.length > 0
      ? input.edges
      : base.edges.map((e) => ({
          index: e.index,
          role: e.role,
          roadWidthM: e.roadWidthM,
          roadName: e.roadName,
          osmEstimated: e.osmEstimated,
          widthSource: e.widthSource,
          widthSourceNote: e.widthSourceNote,
        }));

  return widths.map((w) => {
    const nextEdges = baseEdges.map((e) =>
      e.index === edgeIndex
        ? { ...e, role: 'road' as const, roadWidthM: w, osmEstimated: false }
        : e
    );
    const res = evaluateFeasibility({ ...input, edges: nextEdges });
    const achievableGfaSqm = res.concepts
      .filter((c) => c.available)
      .reduce((mx, c) => Math.max(mx, c.totalGfaSqm), 0);

    const flippedGates: string[] = [];
    if (res.highRiseAllowed !== base.highRiseAllowed) {
      flippedGates.push(res.highRiseAllowed ? 'High-rise >=23m unlocked' : 'Height <23m capped');
    }
    if (res.over10000Allowed !== base.over10000Allowed) {
      flippedGates.push(res.over10000Allowed ? '>=10k m² unlocked' : '<10k m² capped');
    } else if (Math.abs(res.maxAllowedGfaSqm - base.maxAllowedGfaSqm) > 50) {
      flippedGates.push(
        res.maxAllowedGfaSqm > base.maxAllowedGfaSqm
          ? `GFA cap -> ${Math.round(res.maxAllowedGfaSqm).toLocaleString()} m²`
          : `GFA cap <- ${Math.round(res.maxAllowedGfaSqm).toLocaleString()} m²`
      );
    }
    if (res.setbackRegimeUsed !== base.setbackRegimeUsed) {
      flippedGates.push(`Setback: ${res.setbackRegimeUsed.replace(/_/g, ' ')}`);
    }

    return {
      widthM: w,
      maxGfaSqm: Math.round(res.maxAllowedGfaSqm),
      achievableGfaSqm: Math.round(achievableGfaSqm),
      maxHeightM: Math.round(res.envelopeMaxHeightM * 10) / 10,
      highRiseAllowed: res.highRiseAllowed,
      over10000Allowed: res.over10000Allowed,
      setbackRegime: res.setbackRegimeUsed,
      flippedGates,
    };
  });
}
