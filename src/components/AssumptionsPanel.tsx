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
  onChange: (patch: Partial<AssumptionOverrides>) => void;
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
      className="select-ctrl mono"
      style={{ width: 70, textAlign: 'right' }}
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
      style={{
        padding: '10px',
        borderRadius: 8,
        border: '1px solid var(--border)',
        background: 'var(--surface-muted)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <strong style={{ fontSize: 12 }}>Engineering & Market Assumptions</strong>
          <span className="badge assumption" title="Engineering or market practice, not law">
            assumption
          </span>
        </div>
        <button
          type="button"
          className="btn"
          style={{ fontSize: 10.5, padding: '2px 7px' }}
          onClick={onReset}
          data-testid="reset-assumptions-btn"
        >
          Reset
        </button>
      </div>

      <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
        Editable inputs that reflect market or engineering practice (not law). Statutory minimums (MR 55 Cl. 22 & BMA 2544 Cl. 86) clamp out-of-range edits automatically.
      </div>

      {assumptionWarnings.length > 0 && (
        <div
          className="banner warn"
          data-testid="assumption-warnings"
          role="status"
          style={{ fontSize: 10.5 }}
        >
          <strong>Out-of-range assumption clamped:</strong>
          <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>
            {assumptionWarnings.map((w) => (
              <li key={w.field}>
                <strong>{w.label}:</strong> {String(w.inputValue)} → {w.appliedValue} ({w.reason})
              </li>
            ))}
          </ul>
        </div>
      )}

      {(buildingCfg.id === 'condo' || buildingCfg.id === 'mixed_use') && (
        <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 11 }}>
          <div>
            <div>Avg Condo Unit Size (m²)</div>
            <div style={{ fontSize: 10, color: unitBracketFlipped ? 'var(--warn)' : 'var(--text-muted)' }}>
              {unitBracketFlipped
                ? '>= 60 m² -> BMA 2544 Cl. 83(3) 1 stall/unit bracket active'
                : '< 60 m² -> uses Large Building 1 stall / 120 m²'}
            </div>
          </div>
          <NumericDraftInput
            value={avgUnit}
            min={bounds.avgCondoUnitSizeSqm.min}
            max={bounds.avgCondoUnitSizeSqm.max}
            step={1}
            testId="assumption-avg-unit"
            onCommit={(v) => onChange({ avgCondoUnitSizeSqm: v })}
          />
        </label>
      )}

      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 11 }}>
        <div>
          <div>Tower Floor-to-Floor (m)</div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            {bounds.floorToFloorMeters.minReason} (range {bounds.floorToFloorMeters.min.toFixed(1)}–{bounds.floorToFloorMeters.max.toFixed(1)} m)
          </div>
        </div>
        <NumericDraftInput
          value={f2f}
          min={bounds.floorToFloorMeters.min}
          max={bounds.floorToFloorMeters.max}
          step={0.1}
          testId="assumption-f2f"
          onCommit={(v) => onChange({ floorToFloorMeters: v })}
        />
      </label>

      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 11 }}>
        <div>
          <div>Podium Floor-to-Floor (m)</div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            {bounds.podiumFloorToFloorMeters.minReason} (range {bounds.podiumFloorToFloorMeters.min.toFixed(1)}–{bounds.podiumFloorToFloorMeters.max.toFixed(1)} m)
          </div>
        </div>
        <NumericDraftInput
          value={podF2f}
          min={bounds.podiumFloorToFloorMeters.min}
          max={bounds.podiumFloorToFloorMeters.max}
          step={0.1}
          testId="assumption-podium-f2f"
          onCommit={(v) => onChange({ podiumFloorToFloorMeters: v })}
        />
      </label>

      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 11 }}>
        <div>
          <div>Gross Parking Allowance (m²/car)</div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            Range {bounds.parkingSpaceAreaAllowanceSqm.min}–{bounds.parkingSpaceAreaAllowanceSqm.max} m²/car incl. aisle/ramp; statutory net stall is 2.40 x 5.00 m
          </div>
        </div>
        <NumericDraftInput
          value={sqmPerCar}
          min={bounds.parkingSpaceAreaAllowanceSqm.min}
          max={bounds.parkingSpaceAreaAllowanceSqm.max}
          step={1}
          testId="assumption-sqm-per-car"
          onCommit={(v) => onChange({ parkingSpaceAreaAllowanceSqm: v })}
        />
      </label>

      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 11 }}>
        <div>
          <div>Basement Level Cap (levels)</div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            Soft-clay / groundwater engineering practice ({bounds.maxBasementParkingLevels.min}–{bounds.maxBasementParkingLevels.max})
          </div>
        </div>
        <NumericDraftInput
          value={baseCap}
          min={bounds.maxBasementParkingLevels.min}
          max={bounds.maxBasementParkingLevels.max}
          step={1}
          testId="assumption-basement-cap"
          onCommit={(v) => onChange({ maxBasementParkingLevels: v })}
        />
      </label>
    </div>
  );
}
