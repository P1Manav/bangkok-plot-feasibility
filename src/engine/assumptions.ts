import type { AssumptionOverrides, AssumptionWarning, RulesPack } from './types';

export interface NumericBound {
  min: number;
  max: number;
  integer?: boolean;
  label: string;
  minReason: string;
  maxReason: string;
}

export interface AssumptionBoundsSpec {
  floorToFloorMeters: NumericBound;
  podiumFloorToFloorMeters: NumericBound;
  avgCondoUnitSizeSqm: NumericBound;
  parkingSpaceAreaAllowanceSqm: NumericBound;
  maxBasementParkingLevels: NumericBound;
}

const DEFAULT_FALLBACKS: Record<string, {
  floorToFloorMeters: number;
  podiumFloorToFloorMeters: number;
  avgCondoUnitSizeSqm: number;
}> = {
  condo: { floorToFloorMeters: 3.2, podiumFloorToFloorMeters: 3.2, avgCondoUnitSizeSqm: 35 },
  office: { floorToFloorMeters: 3.8, podiumFloorToFloorMeters: 4.2, avgCondoUnitSizeSqm: 0 },
  hotel: { floorToFloorMeters: 3.4, podiumFloorToFloorMeters: 4.2, avgCondoUnitSizeSqm: 36 },
  mixed_use: { floorToFloorMeters: 3.2, podiumFloorToFloorMeters: 3.8, avgCondoUnitSizeSqm: 35 },
};

/**
 * Single shared bounds specification used by UI inputs, engine override sanitization,
 * and URL share-token decoding. Floor-to-floor minimums cite MR 55 Clause 22 directly;
 * all upper bounds and sizing ranges are pragmatic engineering bounds.
 */
export function getAssumptionBounds(buildingTypeId: string): AssumptionBoundsSpec {
  const towerMin = buildingTypeId === 'office' ? 3.0 : 2.6;
  const towerMinClause =
    buildingTypeId === 'office'
      ? 'MR 55 Clause 22(2) requires >= 3.00 m floor-to-floor for offices'
      : 'MR 55 Clause 22(1) requires >= 2.60 m floor-to-floor for residential/hotel rooms';

  const podiumMin =
    buildingTypeId === 'mixed_use'
      ? 3.5
      : buildingTypeId === 'office' || buildingTypeId === 'hotel'
        ? 3.0
        : 2.6;
  const podiumMinClause =
    buildingTypeId === 'mixed_use'
      ? 'MR 55 Clause 22(3) requires >= 3.50 m floor-to-floor for retail/commercial podiums'
      : buildingTypeId === 'office' || buildingTypeId === 'hotel'
        ? 'MR 55 Clause 22(2) requires >= 3.00 m floor-to-floor for office/restaurant podiums'
        : 'MR 55 Clause 22(1) requires >= 2.60 m minimum floor-to-floor';

  return {
    floorToFloorMeters: {
      min: towerMin,
      max: 6.0,
      label: 'Floor-to-floor height (m)',
      minReason: towerMinClause,
      maxReason: 'Capped at 6.0 m structural assumption maximum',
    },
    podiumFloorToFloorMeters: {
      min: podiumMin,
      max: 6.5,
      label: 'Podium floor-to-floor height (m)',
      minReason: podiumMinClause,
      maxReason: 'Capped at 6.5 m structural podium maximum',
    },
    avgCondoUnitSizeSqm: {
      min: 18,
      max: 250,
      label: 'Assumed avg condo/key size (m²)',
      minReason: 'Practical minimum habitable unit size is 18 m²',
      maxReason: 'Capped at 250 m² per unit',
    },
    parkingSpaceAreaAllowanceSqm: {
      min: 15,
      max: 50,
      label: 'Gross m² per parking car',
      minReason: 'Minimum 15 m²/car gross stall + aisle allowance',
      maxReason: 'Capped at 50 m²/car gross allowance',
    },
    maxBasementParkingLevels: {
      min: 1,
      max: 8,
      integer: true,
      label: 'Max basement parking levels',
      minReason: 'Minimum 1 basement parking level',
      maxReason: 'Capped at 8 basement levels',
    },
  };
}

export function getAssumptionDefaults(
  buildingTypeId: string,
  pack?: RulesPack
): {
  floorToFloorMeters: number;
  podiumFloorToFloorMeters: number;
  avgCondoUnitSizeSqm: number;
  parkingSpaceAreaAllowanceSqm: number;
  maxBasementParkingLevels: number;
} {
  const fb = DEFAULT_FALLBACKS[buildingTypeId] ?? DEFAULT_FALLBACKS.condo;
  const bt = pack?.buildingTypes.find((b) => b.id === buildingTypeId);
  return {
    floorToFloorMeters: bt?.floorToFloorMeters.value ?? fb.floorToFloorMeters,
    podiumFloorToFloorMeters: bt?.podiumFloorToFloorMeters.value ?? fb.podiumFloorToFloorMeters,
    avgCondoUnitSizeSqm:
      bt?.avgUnitOrKeySizeSqm?.value ||
      pack?.rules.assumedAvgCondoUnitSizeSqm?.value ||
      fb.avgCondoUnitSizeSqm ||
      35,
    parkingSpaceAreaAllowanceSqm: pack?.rules.parkingSpaceAreaAllowanceSqm?.value ?? 28,
    maxBasementParkingLevels: pack?.rules.maxBasementParkingLevels?.value ?? 5,
  };
}

function validateNumericField(
  field: keyof AssumptionBoundsSpec,
  raw: unknown,
  spec: NumericBound,
  fallbackValue: number,
  warnings: AssumptionWarning[]
): number {
  const numeric = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  const inputDisplay: string | number =
    typeof raw === 'number' || typeof raw === 'string' ? raw : String(raw);

  if (!Number.isFinite(numeric)) {
    const applied = spec.integer ? Math.round(fallbackValue) : fallbackValue;
    warnings.push({
      field,
      label: spec.label,
      inputValue: Number.isNaN(raw) ? 'NaN' : inputDisplay,
      appliedValue: applied,
      reason: `Non-finite or invalid number; reverted to default ${applied}`,
    });
    return applied;
  }

  let applied = numeric;
  const reasons: string[] = [];

  if (numeric <= 0) {
    applied = spec.min;
    reasons.push(`Must be positive (${spec.minReason})`);
  } else if (numeric < spec.min) {
    applied = spec.min;
    reasons.push(`${spec.minReason}; clamped to ${spec.min}`);
  } else if (numeric > spec.max) {
    applied = spec.max;
    reasons.push(`${spec.maxReason}; clamped to ${spec.max}`);
  }

  if (spec.integer) {
    const rounded = Math.round(applied);
    if (Math.abs(rounded - applied) > 1e-9 && reasons.length === 0) {
      reasons.push(`Rounded to nearest integer level (${rounded})`);
    }
    applied = rounded;
  }

  if (reasons.length > 0) {
    warnings.push({
      field,
      label: spec.label,
      inputValue: numeric,
      appliedValue: applied,
      reason: reasons.join('; '),
    });
  }

  return applied;
}

export function validateAssumptionOverrides(
  overrides: AssumptionOverrides | Record<string, unknown> | undefined,
  buildingTypeId: string,
  pack?: RulesPack
): { sanitized: AssumptionOverrides; warnings: AssumptionWarning[] } {
  if (!overrides) {
    return { sanitized: {}, warnings: [] };
  }

  const bounds = getAssumptionBounds(buildingTypeId);
  const defaults = getAssumptionDefaults(buildingTypeId, pack);
  const sanitized: AssumptionOverrides = {};
  const warnings: AssumptionWarning[] = [];
  const rawObj = overrides as Record<string, unknown>;

  if (rawObj.floorToFloorMeters !== undefined) {
    sanitized.floorToFloorMeters = validateNumericField(
      'floorToFloorMeters',
      rawObj.floorToFloorMeters,
      bounds.floorToFloorMeters,
      defaults.floorToFloorMeters,
      warnings
    );
  }
  if (rawObj.podiumFloorToFloorMeters !== undefined) {
    sanitized.podiumFloorToFloorMeters = validateNumericField(
      'podiumFloorToFloorMeters',
      rawObj.podiumFloorToFloorMeters,
      bounds.podiumFloorToFloorMeters,
      defaults.podiumFloorToFloorMeters,
      warnings
    );
  }
  if (rawObj.avgCondoUnitSizeSqm !== undefined) {
    sanitized.avgCondoUnitSizeSqm = validateNumericField(
      'avgCondoUnitSizeSqm',
      rawObj.avgCondoUnitSizeSqm,
      bounds.avgCondoUnitSizeSqm,
      defaults.avgCondoUnitSizeSqm,
      warnings
    );
  }
  if (rawObj.parkingSpaceAreaAllowanceSqm !== undefined) {
    sanitized.parkingSpaceAreaAllowanceSqm = validateNumericField(
      'parkingSpaceAreaAllowanceSqm',
      rawObj.parkingSpaceAreaAllowanceSqm,
      bounds.parkingSpaceAreaAllowanceSqm,
      defaults.parkingSpaceAreaAllowanceSqm,
      warnings
    );
  }
  if (rawObj.maxBasementParkingLevels !== undefined) {
    sanitized.maxBasementParkingLevels = validateNumericField(
      'maxBasementParkingLevels',
      rawObj.maxBasementParkingLevels,
      bounds.maxBasementParkingLevels,
      defaults.maxBasementParkingLevels,
      warnings
    );
  }
  if (typeof rawObj.basementParkingCountsTowardFar === 'boolean') {
    sanitized.basementParkingCountsTowardFar = rawObj.basementParkingCountsTowardFar;
  }

  return { sanitized, warnings };
}
