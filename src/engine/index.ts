import type {
  FeasibilityInput,
  FeasibilityResult,
  GhostLayerData,
  GhostStage,
} from './types';
import { validateAndRepairPlot } from './polygonOps';
import { polygonsUtmToLngLat, ringPerimeterUtm } from './projection';
import {
  checkZoneContainment,
  resolveRegulationContext,
} from './rulesResolver';
import { computeEnvelopeAndGhostLayers } from './envelope';
import { generateConceptDesigns } from './concepts';

export * from './types';
export { toUtm, toLngLat, ringToUtm, polygonsUtmToLngLat } from './projection';
export { validateAndRepairPlot, hasSelfIntersection } from './polygonOps';
export { resolveRegulationContext } from './rulesResolver';
export { computeProjectedFootprintUnionArea } from './concepts';

const FEASIBILITY_CACHE = new Map<string, FeasibilityResult>();
const FEASIBILITY_CACHE_MAX = 64;

function buildInputCacheKey(input: FeasibilityInput): string {
  const ringKey = input.plotRingLngLat
    .map(([x, y]) => `${Math.round(x * 1e6)},${Math.round(y * 1e6)}`)
    .join(';');
  const edgeKey = (input.edges ?? [])
    .map((e) => `${e.index}:${e.role}:${e.roadWidthM.toFixed(2)}`)
    .join('|');
  const bonusesKey = [...input.activeBonusIds].sort().join(',');
  return [
    input.rulesPack.packId,
    input.rulesPackWest?.packId ?? '',
    input.buildingTypeId,
    input.parkingStrategy ?? 'basement',
    bonusesKey,
    edgeKey,
    ringKey,
    input.stationsLngLat?.length ?? 0,
    input.zoneFeatures?.length ?? 0,
  ].join('#');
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
  const validated = validateAndRepairPlot(input.plotRingLngLat, input.rulesPack);

  if (!validated.valid) {
    return {
      valid: false,
      errorMessage: validated.errorMessage ?? 'Invalid plot polygon.',
      noRoadFrontage: false,
      validationWarnings: validated.warnings,
      repairedFromSelfIntersection: validated.repairedFromSelfIntersection,
      outsideZone: false,
      straddlingZone: false,
      activeZoneCode: input.rulesPack.zone.code,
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
      ghostLayers: makeEmptyGhostLayers(),
      allowedEnvelopeSlices: [],
      envelopeMaxHeightM: 0,
      envelopeCappedGfaSqm: 0,
      concepts: [],
      appliedRules: [],
      computeTimeMs: Math.round((performance.now() - t0) * 100) / 100,
    };
  }

  // 3.3 East/West sub-zone selection (ย.10-5 vs ย.9-26) & strict out-of-zone blocking
  const zoneAudit = checkZoneContainment(
    input.plotRingLngLat,
    input.rulesPack.packId,
    input.zoneFeatures
  );

  if (input.zoneFeatures && input.zoneFeatures.length > 0 && zoneAudit.outsideZone) {
    return {
      valid: false,
      errorMessage:
        `Plot centroid lies outside modelled Phra Khanong zones (${input.rulesPack.packId === 'plan2013' ? 'ย.7-21' : 'ย.10-5 East / ย.9-26 West'}). Evaluation is disabled outside mapped boundaries instead of extrapolating.`,
      noRoadFrontage: false,
      validationWarnings: [],
      repairedFromSelfIntersection: validated.repairedFromSelfIntersection,
      outsideZone: true,
      straddlingZone: false,
      activeZoneCode: 'Outside Study Zone',
      plotAreaSqm: Math.round(validated.areaSqm * 100) / 100,
      plotPerimeterM: Math.round(ringPerimeterUtm(validated.outerRingUtm) * 100) / 100,
      plotPolygonLngLat: polygonsUtmToLngLat([[validated.outerRingUtm]])[0],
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
      ghostLayers: makeEmptyGhostLayers(),
      allowedEnvelopeSlices: [],
      envelopeMaxHeightM: 0,
      envelopeCappedGfaSqm: 0,
      concepts: [],
      appliedRules: [],
      computeTimeMs: Math.round((performance.now() - t0) * 100) / 100,
    };
  }

  const effectivePack =
    zoneAudit.matchedSubZonePackId === 'plan4thDraftWest' && input.rulesPackWest
      ? input.rulesPackWest
      : input.rulesPack;

  const buildingCfg =
    effectivePack.buildingTypes.find((b) => b.id === input.buildingTypeId) ??
    effectivePack.buildingTypes[0];
  const floorToFloorM = buildingCfg?.floorToFloorMeters.value ?? 3.2;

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
    floorToFloorM
  );

  const concepts = generateConceptDesigns(
    validated.outerRingUtm,
    validated.areaSqm,
    env.allowedEnvelopeSlices,
    ctx,
    effectivePack,
    floorToFloorM,
    input.parkingStrategy ?? 'basement'
  );

  const warnings = [...validated.warnings];
  if (ctx.straddlingZone) {
    warnings.push(`Plot straddles the ${effectivePack.zone.code} boundary (evaluated using centroid zone).`);
  }
  const noRoadFrontage = ctx.roadEdges.length === 0;
  if (noRoadFrontage) {
    warnings.push('No road frontage selected - height capped below 23 m');
  }

  const anyConceptAvailable = concepts.some((c) => c.available && c.floorCount > 0);
  let infeasibleReason: string | undefined;
  if (!anyConceptAvailable) {
    if (env.allowedEnvelopeSlices.length === 0) {
      if (env.ghostLayers.setbacks.slices.length === 0) {
        infeasibleReason = `Perimeter setbacks consumed the entire buildable footprint (${validated.areaSqm.toFixed(0)} m² plot, min width ${validated.minThicknessM.toFixed(1)} m).`;
      } else if (env.ghostLayers.height_plane.slices.length === 0) {
        infeasibleReason = `2x road height plane clipped all buildable area above perimeter setbacks.`;
      } else {
        infeasibleReason = `Zoning height/area caps (${ctx.heightCapReason}) left zero feasible buildable floors.`;
      }
    } else {
      const pocketArea = env.allowedEnvelopeSlices[0]?.footprintAreaSqm ?? 0;
      infeasibleReason = `Remaining setback-clear pocket (${pocketArea.toFixed(1)} m²) is too narrow or small to fit a viable concept floorplate.`;
    }
  }

  const plotPolygonLngLat = polygonsUtmToLngLat([[validated.outerRingUtm]])[0];

  const computed: FeasibilityResult = {
    valid: true,
    infeasibleReason,
    noRoadFrontage,
    validationWarnings: warnings,
    repairedFromSelfIntersection: validated.repairedFromSelfIntersection,
    outsideZone: ctx.outsideZone,
    straddlingZone: ctx.straddlingZone,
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
