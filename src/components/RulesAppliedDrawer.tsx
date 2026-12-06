import type { ConstraintAttribution } from '../engine';
import { formatStatusLabel, getStatusTooltip } from '../utils/statusFormat';

interface Props {
  appliedRules: ConstraintAttribution[];
}

export default function RulesAppliedDrawer({ appliedRules }: Props) {
  return (
    <div
      data-testid="rules-applied-drawer"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        marginTop: 4,
        paddingTop: 8,
        borderTop: '1px solid var(--border)',
      }}
    >
      {appliedRules.map((ar, idx) => (
        <div key={`${ar.ruleId}-${idx}`} style={{ fontSize: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ fontWeight: 500 }}>{ar.label}</span>
            <span
              className={`badge ${ar.status}`}
              title={getStatusTooltip(ar.status, ar.matchTier, ar.sourceNote)}
            >
              {formatStatusLabel(ar.status, ar.matchTier)}
            </span>
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{ar.effectSummary}</div>
          <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {ar.document} · {ar.clause}
          </div>
        </div>
      ))}
    </div>
  );
}
