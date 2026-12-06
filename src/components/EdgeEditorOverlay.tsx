import { lazy, Suspense } from 'react';
import { useAppStore } from '../store/useAppStore';

const RoadSensitivityTable = lazy(() => import('./RoadSensitivityTable'));

const QUICK_WIDTHS = [6, 10, 16, 30];

export function EdgeEditorOverlay() {
  const result = useAppStore((s) => s.result);
  const selectedEdgeIndex = useAppStore((s) => s.selectedEdgeIndex);
  const selectEdge = useAppStore((s) => s.selectEdge);
  const updateEdge = useAppStore((s) => s.updateEdge);
  const confirmEdgeWidth = useAppStore((s) => s.confirmEdgeWidth);
  const siteData = useAppStore((s) => s.siteData);
  const drawMode = useAppStore((s) => s.drawMode);

  if (drawMode === 'polygon') {
    return (
      <div className="floating-card" role="status">
        <div style={{ fontWeight: 600, fontSize: 12 }}>Drawing Plot Polygon</div>
        <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
          Click corners on the map. Double-click or click the first vertex to finish.
        </div>
      </div>
    );
  }

  if (selectedEdgeIndex === null || !result || !result.valid) {
    return (
      <div className="floating-card" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
        Click any plot edge badge (<strong>30m</strong> / <strong>N</strong>) on the map to set road width, or drag vertices to reshape.
      </div>
    );
  }

  const edge = result.edges.find((e) => e.index === selectedEdgeIndex);
  if (!edge) return null;

  const calMeta = siteData?.qualityMeta?.roadCalibration;
  const methodStats = calMeta?.byMethod?.[edge.widthSource ?? ''];
  const methodUnc =
    methodStats?.uncertaintyM ??
    methodStats?.p90ErrorM ??
    calMeta?.overall?.uncertaintyM ??
    calMeta?.overall?.p90ErrorM ??
    3.5;
  const roundedUnc = Math.max(1.5, Math.ceil(methodUnc * 2) / 2);
  const coveragePct =
    methodStats?.coveragePct ?? calMeta?.overall?.coveragePct ?? 88;

  return (
    <div className="floating-card" data-testid="edge-editor-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div>
          <span style={{ fontWeight: 700, fontSize: 12 }}>Edge #{edge.index + 1}</span>
          <span className="mono" style={{ marginLeft: 8, fontSize: 11, color: 'var(--text-muted)' }}>
            {edge.lengthM.toFixed(1)} m
          </span>
        </div>
        <button
          type="button"
          className="btn"
          style={{ padding: '2px 7px', fontSize: 11 }}
          onClick={() => selectEdge(null)}
          aria-label="Close edge editor"
        >
          Close
        </button>
      </div>

      {(edge.roadName || edge.role === 'road') && (
        <div style={{ marginTop: 4 }}>
          <div style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span>{edge.roadName ? `Road: ${edge.roadName}` : 'Unmapped road edge'}</span>
            {edge.role === 'road' && edge.confirmedWidth ? (
              <span className="badge pass" data-testid="edge-confirmed-badge">
                user-confirmed
              </span>
            ) : edge.role === 'road' && edge.osmEstimated === false ? (
              <span className="badge verified" data-testid="edge-verified-badge">
                verified (BMA)
              </span>
            ) : edge.role === 'road' ? (
              <span
                className="badge warn"
                title={edge.widthSourceNote ?? 'Width not surveyed in BMA ROAD_BMA or OSM'}
                data-testid="edge-estimated-badge"
              >
                estimated · unverified
              </span>
            ) : null}
          </div>

          {edge.role === 'road' && edge.osmEstimated !== false && !edge.confirmedWidth && (
            <div
              style={{
                marginTop: 4,
                padding: '5px 7px',
                borderRadius: 6,
                background: 'var(--warn-bg)',
                border: '1px solid var(--warn)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
                fontSize: 10.5,
              }}
            >
              <span data-testid="edge-width-source-note">
                About <strong>{edge.roadWidthM.toFixed(1)} m</strong>, within ±{roundedUnc.toFixed(1)} m (covers {Math.round(coveragePct)}% of BMA ground-truth roads; not a guarantee — see sensitivity table below).
              </span>
              <button
                type="button"
                className="btn primary"
                style={{ fontSize: 10.5, padding: '2px 8px', flexShrink: 0 }}
                onClick={() => confirmEdgeWidth(edge.index)}
                data-testid="confirm-edge-width-btn"
              >
                Confirm width
              </button>
            </div>
          )}

          {edge.role === 'road' && (edge.confirmedWidth || edge.osmEstimated === false) && edge.widthSourceNote && (
            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }} data-testid="edge-width-source-note">
              {edge.widthSourceNote}
            </div>
          )}
        </div>
      )}

      <div className="seg-group" style={{ marginTop: 8, width: '100%' }} role="group" aria-label="Edge role">
        <button
          type="button"
          className={`seg-btn ${edge.role === 'road' ? 'active' : ''}`}
          style={{ flex: 1 }}
          onClick={() => updateEdge(edge.index, { role: 'road' })}
          data-testid="edge-role-road"
        >
          Public Road
        </button>
        <button
          type="button"
          className={`seg-btn ${edge.role === 'neighbour' ? 'active' : ''}`}
          style={{ flex: 1 }}
          onClick={() => updateEdge(edge.index, { role: 'neighbour' })}
          data-testid="edge-role-neighbour"
        >
          Neighbour Lot
        </button>
      </div>

      {edge.role === 'road' && (
        <div style={{ marginTop: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
            <label htmlFor="edge-width-number">Road Width (ROW):</label>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <input
                id="edge-width-number"
                type="number"
                min={2}
                max={60}
                step={0.5}
                value={edge.roadWidthM}
                onChange={(e) => {
                  const val = Number.parseFloat(e.target.value);
                  if (Number.isFinite(val)) updateEdge(edge.index, { roadWidthM: val, confirmedWidth: true });
                }}
                className="select-ctrl mono"
                style={{ width: 62, padding: '2px 5px', textAlign: 'right' }}
                aria-label="Road width in metres"
              />
              <span>m</span>
            </div>
          </div>

          <input
            id="edge-width-range"
            type="range"
            min={4}
            max={40}
            step={1}
            value={edge.roadWidthM}
            onChange={(e) => updateEdge(edge.index, { roadWidthM: Number(e.target.value), confirmedWidth: true })}
            style={{ width: '100%', marginTop: 4 }}
            aria-label="Road width slider"
          />

          <div style={{ display: 'flex', gap: 4, marginTop: 5 }}>
            {QUICK_WIDTHS.map((w) => (
              <button
                key={w}
                type="button"
                className={`btn ${Math.abs(edge.roadWidthM - w) < 0.1 ? 'primary' : ''}`}
                style={{ flex: 1, justifyContent: 'center', padding: '3px 6px', fontSize: 11 }}
                onClick={() => updateEdge(edge.index, { roadWidthM: w, confirmedWidth: true })}
                data-testid={`quick-width-${w}`}
              >
                {w}m
              </button>
            ))}
          </div>

          <Suspense fallback={<div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 6 }}>Loading sensitivity...</div>}>
            <RoadSensitivityTable edgeIndex={edge.index} currentWidthM={edge.roadWidthM} />
          </Suspense>
        </div>
      )}
    </div>
  );
}
