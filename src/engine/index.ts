import type {
  FeasibilityInput,
  FeasibilityResult,
  GhostLayerData,
  GhostStage,
} from './types';
import { validateAndRepairPlot } from './polygonOps';
import { polygonsUtmToLngLat, ringPerimeterUtm } from './projection';
import { resolveRegulationContext } from './rulesResolver';
import { computeEnvelopeAndGhostLayers } from './envelope';
import { generateConceptDesigns } from './concepts';

export * from './types';
export { toUtm, toLngLat, ringToUtm, polygonsUtmToLngLat } from './projection';
export { validateAndRepairPlot, hasSelfIntersection } from './polygonOps';
export { resolveRegulationContext } from './rulesResolver';
export { computeProjectedFootprintUnionArea } from './concepts';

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
  const validated = validateAndRepairPlot(input.plotRingLngLat);

  if (!validated.valid) {
    return {
      valid: false,
      errorMessage: validated.errorMessage ?? 'Invalid plot polygon.',
      validationWarnings: validated.warnings,
      repairedFromSelfIntersection: validated.repairedFromSelfIntersection,
      outsideZone: false,
      straddlingZone: false,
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

  const buildingCfg =
    input.rulesPack.buildingTypes.find((b) => b.id === input.buildingTypeId) ??
    input.rulesPack.buildingTypes[0];
  const floorToFloorM = buildingCfg?.floorToFloorMeters.value ?? 3.2;

  const ctx = resolveRegulationContext(
    validated.areaSqm,
    input.plotRingLngLat,
    validated.outerRingUtm,
    input.rulesPack,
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
    input.rulesPack,
    floorToFloorM
  );

  const concepts = generateConceptDesigns(
    validated.outerRingUtm,
    validated.areaSqm,
    env.allowedEnvelopeSlices,
    ctx,
    input.rulesPack,
    floorToFloorM,
    input.parkingStrategy ?? 'basement'
  );

  const warnings = [...validated.warnings];
  if (ctx.outsideZone) {
    warnings.push(
      `Plot lies outside ${input.rulesPack.zone.code} boundary; rules shown are extrapolated from ${input.rulesPack.zone.code}.`
    );
  } else if (ctx.straddlingZone) {
    warnings.push(`Plot straddles the ${input.rulesPack.zone.code} boundary.`);
  }
  if (ctx.roadEdges.length === 0) {
    warnings.push('No road frontage selected - height capped below 23 m');
  }

  const plotPolygonLngLat = polygonsUtmToLngLat([[validated.outerRingUtm]])[0];

  return {
    valid: true,
    validationWarnings: warnings,
    repairedFromSelfIntersection: validated.repairedFromSelfIntersection,
    outsideZone: ctx.outsideZone,
    straddlingZone: ctx.straddlingZone,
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
}
