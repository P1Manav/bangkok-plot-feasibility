import type { ConstraintAttribution, RuleEntry } from '../engine';
import { formatStatusLabel, getStatusTooltip } from '../utils/statusFormat';

interface Props {
  appliedRules: ConstraintAttribution[];
  allRulesEntries: RuleEntry[];
}

export default function RulesPackTab({ appliedRules, allRulesEntries }: Props) {
  return (
    <div className="check-list" style={{ marginTop: 12 }}>
      <div
        data-testid="status-legend"
        className="section-card"
        style={{ fontSize: 11, gap: 4 }}
      >
        <div>
          <span className="badge verified">verified</span> Primary Thai clause quote + numeric value confirmed (strict Tier-1)
        </div>
        <div>
          <span className="badge unverified">unverified</span> Legal ambiguity or statutory silence pending municipal ruling
        </div>
        <div>
          <span className="badge assumption">assumption</span> Engineering or market benchmark (editable in Assumptions)
        </div>
      </div>

      {appliedRules.map((ar, idx) => (
        <div key={`applied-${ar.ruleId}-${idx}`} className="check-item">
          <div className="check-head">
            <span className="check-title">{ar.label} (Applied)</span>
            <span
              className={`badge ${ar.status}`}
              title={getStatusTooltip(ar.status, ar.matchTier, ar.sourceNote)}
            >
              {formatStatusLabel(ar.status, ar.matchTier)}
            </span>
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
            <span
              className={`badge ${rule.status}`}
              title={getStatusTooltip(rule.status, rule.matchTier, rule.notes)}
            >
              {formatStatusLabel(rule.status, rule.matchTier)}
            </span>
          </div>
          <div className="check-meta mono">
            <span>
              Value: {String(rule.value)} {rule.unit}
            </span>
          </div>
          <div className="check-reason">
            {rule.source.document} — <strong>{rule.source.clause}</strong>
            {rule.notes ? ` · ${rule.notes}` : ''}
          </div>
        </div>
      ))}
    </div>
  );
}
