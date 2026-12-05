import type { AssumptionOverrides, BuildingTypeConfig, RulesPack } from '../engine';

interface Props {
  pack: RulesPack;
  buildingCfg: BuildingTypeConfig;
  overrides: AssumptionOverrides;
  onChange: (patch: Partial<AssumptionOverrides>) => void;
  onReset: () => void;
}

export default function AssumptionsPanel({
  pack,
  buildingCfg,
  overrides,
  onChange,
  onReset,
}: Props) {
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
        Editable inputs that reflect market or engineering practice (not law). Statutory minimums (MR 55 Cl. 22 & BMA 2544 Cl. 86) stay locked as verified rules.
      </div>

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
          <input
            type="number"
            min={18}
            max={250}
            step={1}
            value={avgUnit}
            onChange={(e) => {
              const v = Number.parseFloat(e.target.value);
              if (Number.isFinite(v)) onChange({ avgCondoUnitSizeSqm: v });
            }}
            className="select-ctrl mono"
            style={{ width: 70, textAlign: 'right' }}
            data-testid="assumption-avg-unit"
          />
        </label>
      )}

      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 11 }}>
        <div>
          <div>Tower Floor-to-Floor (m)</div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            Min 2.60 m resi / 3.00 m office under MR 55 Cl. 22
          </div>
        </div>
        <input
          type="number"
          min={2.6}
          max={6.0}
          step={0.1}
          value={f2f}
          onChange={(e) => {
            const v = Number.parseFloat(e.target.value);
            if (Number.isFinite(v)) onChange({ floorToFloorMeters: v });
          }}
          className="select-ctrl mono"
          style={{ width: 70, textAlign: 'right' }}
          data-testid="assumption-f2f"
        />
      </label>

      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 11 }}>
        <div>
          <div>Podium Floor-to-Floor (m)</div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            Min 3.50 m commercial retail under MR 55 Cl. 22(5)
          </div>
        </div>
        <input
          type="number"
          min={2.8}
          max={6.5}
          step={0.1}
          value={podF2f}
          onChange={(e) => {
            const v = Number.parseFloat(e.target.value);
            if (Number.isFinite(v)) onChange({ podiumFloorToFloorMeters: v });
          }}
          className="select-ctrl mono"
          style={{ width: 70, textAlign: 'right' }}
          data-testid="assumption-podium-f2f"
        />
      </label>

      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 11 }}>
        <div>
          <div>Gross Parking Allowance (m²/car)</div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            Includes aisle/ramp; statutory net stall is 2.40 x 5.00 m
          </div>
        </div>
        <input
          type="number"
          min={15}
          max={50}
          step={1}
          value={sqmPerCar}
          onChange={(e) => {
            const v = Number.parseFloat(e.target.value);
            if (Number.isFinite(v)) onChange({ parkingSpaceAreaAllowanceSqm: v });
          }}
          className="select-ctrl mono"
          style={{ width: 70, textAlign: 'right' }}
          data-testid="assumption-sqm-per-car"
        />
      </label>

      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 11 }}>
        <div>
          <div>Basement Level Cap (levels)</div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            Soft-clay / groundwater engineering practice (1–8)
          </div>
        </div>
        <input
          type="number"
          min={1}
          max={8}
          step={1}
          value={baseCap}
          onChange={(e) => {
            const v = Number.parseInt(e.target.value, 10);
            if (Number.isFinite(v)) onChange({ maxBasementParkingLevels: v });
          }}
          className="select-ctrl mono"
          style={{ width: 70, textAlign: 'right' }}
          data-testid="assumption-basement-cap"
        />
      </label>
    </div>
  );
}
