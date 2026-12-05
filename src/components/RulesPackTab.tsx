import type { ConstraintAttribution, RuleEntry } from '../engine';

interface Props {
  appliedRules: ConstraintAttribution[];
  allRulesEntries: RuleEntry[];
}

export default function RulesPackTab({ appliedRules, allRulesEntries }: Props) {
  return (
    <div className="check-list" style={{ marginTop: 10 }}>
      {appliedRules.map((ar, idx) => (
        <div key={`applied-${ar.ruleId}-${idx}`} className="check-item">
          <div className="check-head">
            <span className="check-title">{ar.label} (Applied)</span>
            <span className={`badge ${ar.status}`}>{ar.status}</span>
          </div>
          <div className="check-meta mono">
            <span>{ar.effectSummary}</span>
          </div>
          <div className="check-reason">
            {ar.document} — <strong>{ar.clause}</strong>
          </div>
        </div>
      ))}
      {allRulesEntries.map((rule) => (
        <div key={rule.id} className="check-item">
          <div className="check-head">
            <span className="check-title">{rule.label}</span>
            <span className={`badge ${rule.status}`}>{rule.status}</span>
          </div>
          <div className="check-meta mono">
            <span>
              Value: {String(rule.value)} {rule.unit}
            </span>
          </div>
          <div className="check-reason">
            {rule.source.document} — <strong>{rule.source.clause}</strong>
          </div>
        </div>
      ))}
    </div>
  );
}
