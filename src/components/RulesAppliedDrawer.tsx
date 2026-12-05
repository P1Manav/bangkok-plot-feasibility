import type { ConstraintAttribution } from '../engine';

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
        gap: 5,
        marginTop: 2,
        paddingTop: 6,
        borderTop: '1px solid var(--border)',
      }}
    >
      {appliedRules.map((ar, idx) => (
        <div key={`${ar.ruleId}-${idx}`} style={{ fontSize: 11 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
            <strong>{ar.label}</strong>
            <span className={`badge ${ar.status}`}>{ar.status}</span>
          </div>
          <div style={{ color: 'var(--text-secondary)' }}>{ar.effectSummary}</div>
          <div className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            {ar.document} · {ar.clause}
          </div>
        </div>
      ))}
    </div>
  );
}
