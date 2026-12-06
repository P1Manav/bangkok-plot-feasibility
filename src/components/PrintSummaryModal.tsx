import type { ConceptDesign, FeasibilityResult, RulesPack } from '../engine';
import { formatDelta, normalizeZero } from '../utils/format';

interface Props {
  result: FeasibilityResult;
  pack: RulesPack;
  buildingTypeLabel: string;
  selectedConcept: ConceptDesign | null;
  onClose: () => void;
}

export default function PrintSummaryModal({
  result,
  pack,
  buildingTypeLabel,
  selectedConcept,
  onClose,
}: Props) {
  const confidenceLabel =
    result.bindingRoadConfidence === 'verified_bma'
      ? 'Verified (BMA ROAD_BMA / OSM)'
      : result.bindingRoadConfidence === 'user_confirmed'
        ? 'User-confirmed ROW width'
        : result.bindingRoadConfidence === 'estimated'
          ? 'Estimated — result depends on unverified ROW widths'
          : 'None (no road frontage)';

  const primaryConcepts = result.concepts.filter((c) => c.available);

  return (
    <div
      className="print-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Printable Feasibility Summary"
      data-testid="feasibility-summary-modal"
    >
      <div className="print-sheet" id="printable-feasibility-sheet">
        <div className="print-toolbar no-print">
          <strong>A4 Feasibility Summary Preview</strong>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn primary"
              onClick={() => window.print()}
              data-testid="trigger-print-btn"
            >
              Print / Save PDF
            </button>
            <button
              type="button"
              className="btn"
              onClick={onClose}
              data-testid="close-print-summary-btn"
            >
              Close
            </button>
          </div>
        </div>

        <div className="print-content">
          <div className="print-header">
            <div>
              <h1 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Bangkok Plot Feasibility Summary</h1>
              <div style={{ fontSize: 10.5, color: '#4b5563' }}>
                {pack.name} · Zone {result.activeZoneCode} ({pack.legalStatus.toUpperCase()}) · {buildingTypeLabel}
              </div>
            </div>
            <div style={{ textAlign: 'right', fontSize: 10.5 }} className="mono">
              <div>Area: {Math.round(result.plotAreaSqm).toLocaleString()} m² ({Math.round(result.plotPerimeterM)} m perim.)</div>
              <div>Road Confidence: {confidenceLabel}</div>
            </div>
          </div>

          <div className="print-grid-4">
            <div className="print-box">
              <div className="print-k">Allowed FAR</div>
              <div className="print-v mono">{result.effectiveFarCap.toFixed(2)}:1</div>
            </div>
            <div className="print-box">
              <div className="print-k">Max Legal GFA</div>
              <div className="print-v mono">{Math.round(result.maxAllowedGfaSqm).toLocaleString()} m²</div>
            </div>
            <div className="print-box">
              <div className="print-k">Envelope Ceiling</div>
              <div className="print-v mono">
                {result.envelopeMaxHeightM.toFixed(1)} m / {Math.round(result.envelopeCappedGfaSqm).toLocaleString()} m²
              </div>
            </div>
            <div className="print-box">
              <div className="print-k">Setback Band Mode</div>
              <div className="print-v mono">
                {result.setbackBandMode === 'whole_building' ? 'Whole-bldg' : 'Per-wall'}
                {result.setbackConflictDelta && normalizeZero(result.setbackConflictDelta.gfaDeltaSqm, 0) !== 0
                  ? ` (Δ ${formatDelta(result.setbackConflictDelta.gfaDeltaSqm, 0, 'm²')})`
                  : ''}
              </div>
            </div>
          </div>

          <h2 className="print-h2">Edge road ROW & confirmation status</h2>
          <div className="print-list mono" style={{ fontSize: 9.5 }}>
            {result.edges.map((e) => (
              <div key={e.index}>
                Edge #{e.index + 1} ({e.lengthM.toFixed(1)} m): {e.role === 'road' ? `Road ${e.roadWidthM.toFixed(1)} m — ${e.confirmedWidth ? 'user confirmed' : e.osmEstimated === false ? 'verified BMA/OSM' : 'estimated (unverified)'}` : 'Neighbour lot'}
              </div>
            ))}
          </div>

          <h2 className="print-h2">Applied regulatory rules & status</h2>
          <table className="print-table">
            <thead>
              <tr>
                <th>Rule</th>
                <th>Status</th>
                <th>Clause</th>
                <th>Effect</th>
              </tr>
            </thead>
            <tbody>
              {result.appliedRules.map((ar, idx) => (
                <tr key={idx}>
                  <td>{ar.label}</td>
                  <td>{ar.status}{ar.matchTier ? ` (${ar.matchTier})` : ''}</td>
                  <td>{ar.clause}</td>
                  <td>{ar.effectSummary}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <h2 className="print-h2">Concept designs & compliance checklists</h2>
          <div className="print-concepts">
            {(primaryConcepts.length > 0 ? primaryConcepts : selectedConcept ? [selectedConcept] : []).map((c) => (
              <div key={c.id} className="print-concept-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, fontSize: 10 }}>
                  <span>{c.name}</span>
                  <span>
                    {Math.round(c.totalGfaSqm).toLocaleString()} m²
                    {c.basementGfaCountedSqm > 0 ? ` (+${Math.round(c.basementGfaCountedSqm).toLocaleString()} m² bsmt)` : ''}
                    {' '}· FAR {c.farUsed.toFixed(2)} · {c.maxHeightM.toFixed(1)} m · {c.overallPass ? 'PASS' : 'FAIL'}
                  </span>
                </div>
                <div style={{ fontSize: 9, color: '#374151', marginTop: 2 }}>
                  {c.checklist.map((ck) => `${ck.label}: ${ck.pass ? 'PASS' : 'FAIL'}`).join(' · ')}
                </div>
              </div>
            ))}
          </div>

          <h2 className="print-h2">Key Unverified Legal Questions & Engineering Assumptions</h2>
          <div className="print-list" style={{ fontSize: 9.5 }}>
            <div>
              <strong>[UNVERIFIED] Basement Parking FAR Mode:</strong>{' '}
              {result.basementParkingCountsTowardFar ? 'Counted toward FAR (Yes — conservative default)' : 'Excluded from FAR (No)'}
              {result.basementFarConflictDelta &&
              (normalizeZero(result.basementFarConflictDelta.gfaDeltaSqm, 0) !== 0 ||
                normalizeZero(result.basementFarConflictDelta.heightDeltaM, 1) !== 0)
                ? ` · Exempt vs Counted delta: ${formatDelta(result.basementFarConflictDelta.gfaDeltaSqm, 0, 'm² GFA')} · ${formatDelta(result.basementFarConflictDelta.heightDeltaM, 1, 'm ht')}`
                : ''}
            </div>
            {result.keyAssumptions.map((ka) => (
              <div key={ka.ruleId}>
                <strong>[{ka.status.toUpperCase()}] {ka.label}:</strong> {ka.valueSummary} ({ka.clause})
              </div>
            ))}
            {result.assumptionWarnings.length > 0 && (
              <div style={{ marginTop: 4, color: '#92400e' }}>
                <strong>Out-of-range overrides clamped:</strong>{' '}
                {result.assumptionWarnings
                  .map((w) => `${w.label} (${String(w.inputValue)} -> ${w.appliedValue})`)
                  .join('; ')}
              </div>
            )}
          </div>

          <div style={{ marginTop: 8, paddingTop: 6, borderTop: '1px solid #d1d5db', fontSize: 8.5, color: '#4b5563' }}>
            <div>
              <strong>Data Caveats:</strong> Zoning polygons in zone.geojson are approximate street/canal traces; Google Open Buildings 2.5D Temporal reflects a 2023-06-30 snapshot (CC BY 4.0); private sub-sois without BMA ROAD_BMA entries show estimated widths.
            </div>
            <div>
              <strong>Attributions:</strong> Map & roads © OpenStreetMap contributors (ODbL) · Overture Maps Foundation (ODbL / CDLA-Permissive-2.0) · Google Open Buildings 2.5D Temporal (CC BY 4.0) · BMA ROAD_BMA GIS · OpenFreeMap © OpenMapTiles · NASA Earth Observatory / GIBS Blue Marble · IMAGO Map (CC0) · Three.js (MIT)
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
