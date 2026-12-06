import { useEffect, useState } from 'react';
import type {
  AssumptionOverrides,
  AssumptionWarning,
  BuildingTypeConfig,
  RulesPack,
} from '../engine';
import { getAssumptionBounds } from '../engine/assumptions';

interface Props {
  pack: RulesPack;
  buildingCfg: BuildingTypeConfig;
  overrides: AssumptionOverrides;
  assumptionWarnings?: AssumptionWarning[];
  onChange: (patch: Partial<AssumptionOverrides>, opts?: { coalesceKey?: string }) => void;
  onReset: () => void;
}

function NumericDraftInput({
  value,
  min,
  max,
  step,
  testId,
  onCommit,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  testId: string;
  onCommit: (nextVal: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft((prev) => {
      const parsed = Number(prev);
      if (Number.isFinite(parsed) && parsed === value) return prev;
      return String(value);
    });
  }, [value]);

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={draft}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === '') {
          onCommit(Number.NaN);
          return;
        }
        onCommit(Number(raw));
      }}
      className="select-ctrl compact mono"
      style={{ width: 72, textAlign: 'right' }}
      data-testid={testId}
    />
  );
}

export default function AssumptionsPanel({
  pack,
  buildingCfg,
  overrides,
  assumptionWarnings = [],
  onChange,
  onReset,
}: Props) {
  const bounds = getAssumptionBounds(buildingCfg.id);
  const avgUnit =
    overrides.avgCondoUnitSizeSqm ??
    buildingCfg.avgUnitOrKeySizeSqm?.value ??
    pack.rules.assumedAvgCondoUnitSizeSqm?.value ??
    35;
  const f2f = overrides.floorToFloorMeters ?? buildingCfg.floorToFloorMeters.value;
  const podF2f = overrides.podiumFloorToFloorMeters ?? buildingCfg.podiumFloorToFloorMeters.value;
  const sqmPerCar =
    overrides.parkingSpaceAreaAllowanceSqm ??
    pack.rules.parkingSpaceAreaAllowanceSqm?.value ??
    28;
  const baseCap =
    overrides.maxBasementParkingLevels ??
    pack.rules.maxBasementParkingLevels?.value ??
    5;

  const unitBracketFlipped = avgUnit >= (pack.rules.parkingUnitThresholdSqm?.value ?? 60);

  return (
    <div
      data-testid="assumptions-panel"
      className="section-card"
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 600 }}>Engineering & market assumptions</span>
          <span className="badge assumption" title="Engineering or market practice, not law">
            assumption
          </span>
        </div>
        <button
          type="button"
          className="btn compact"
          onClick={onReset}
          data-testid="reset-assumptions-btn"
        >
          Reset
        </button>
      </div>

      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
        Editable inputs reflecting engineering practice rather than statute. Statutory minimums clamp out-of-range values
      </div>

      {assumptionWarnings.length > 0 && (
        <div
          className="banner warn"
          data-testid="assumption-warnings"
          role="status"
          style={{ fontSize: 11 }}
        >
          <span style={{ fontWeight: 600 }}>Out-of-range assumption clamped</span>
          <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>
            {assumptionWarnings.map((w) => (
              <li key={w.field}>
                <span style={{ fontWeight: 500 }}>{w.label}:</span> {String(w.inputValue)} → {w.appliedValue} ({w.reason})
              </li>
            ))}
          </ul>
        </div>
      )}

      {(buildingCfg.id === 'condo' || buildingCfg.id === 'mixed_use') && (
        <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12 }}>
          <div>
            <div>Avg condo unit size (m²)</div>
            <div style={{ fontSize: 11, color: unitBracketFlipped ? 'var(--warn)' : 'var(--text-muted)' }}>
              {unitBracketFlipped
                ? '>= 60 m² · BMA 2544 Cl. 83(3) 1 stall/unit bracket active'
                : '< 60 m² · Large building 1 stall / 120 m²'}
            </div>
          </div>
          <NumericDraftInput
            value={avgUnit}
            min={bounds.avgCondoUnitSizeSqm.min}
            max={bounds.avgCondoUnitSizeSqm.max}
            step={1}
            testId="assumption-avg-unit"
            onCommit={(v) => onChange({ avgCondoUnitSizeSqm: v }, { coalesceKey: 'assumption-avg-unit' })}
          />
        </label>
      )}

      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12 }}>
        <div>
          <div>Tower floor-to-floor (m)</div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {bounds.floorToFloorMeters.minReason} (range {bounds.floorToFloorMeters.min.toFixed(1)}–{bounds.floorToFloorMeters.max.toFixed(1)} m)
          </div>
        </div>
        <NumericDraftInput
          value={f2f}
          min={bounds.floorToFloorMeters.min}
          max={bounds.floorToFloorMeters.max}
          step={0.1}
          testId="assumption-f2f"
          onCommit={(v) => onChange({ floorToFloorMeters: v }, { coalesceKey: 'assumption-f2f' })}
        />
      </label>

      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12 }}>
        <div>
          <div>Podium floor-to-floor (m)</div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {bounds.podiumFloorToFloorMeters.minReason} (range {bounds.podiumFloorToFloorMeters.min.toFixed(1)}–{bounds.podiumFloorToFloorMeters.max.toFixed(1)} m)
          </div>
        </div>
        <NumericDraftInput
          value={podF2f}
          min={bounds.podiumFloorToFloorMeters.min}
          max={bounds.podiumFloorToFloorMeters.max}
          step={0.1}
          testId="assumption-podium-f2f"
          onCommit={(v) => onChange({ podiumFloorToFloorMeters: v }, { coalesceKey: 'assumption-podium-f2f' })}
        />
      </label>

      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12 }}>
        <div>
          <div>Gross parking allowance (m²/car)</div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Range {bounds.parkingSpaceAreaAllowanceSqm.min}–{bounds.parkingSpaceAreaAllowanceSqm.max} m²/car incl. aisle; net stall 2.40 × 5.00 m
          </div>
        </div>
        <NumericDraftInput
          value={sqmPerCar}
          min={bounds.parkingSpaceAreaAllowanceSqm.min}
          max={bounds.parkingSpaceAreaAllowanceSqm.max}
          step={1}
          testId="assumption-sqm-per-car"
          onCommit={(v) => onChange({ parkingSpaceAreaAllowanceSqm: v }, { coalesceKey: 'assumption-sqm-per-car' })}
        />
      </label>

      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12 }}>
        <div>
          <div>Basement level cap (levels)</div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Soft-clay / groundwater engineering practice ({bounds.maxBasementParkingLevels.min}–{bounds.maxBasementParkingLevels.max})
          </div>
        </div>
        <NumericDraftInput
          value={baseCap}
          min={bounds.maxBasementParkingLevels.min}
          max={bounds.maxBasementParkingLevels.max}
          step={1}
          testId="assumption-basement-cap"
          onCommit={(v) => onChange({ maxBasementParkingLevels: v }, { coalesceKey: 'assumption-basement-cap' })}
        />
      </label>
    </div>
  );
}
