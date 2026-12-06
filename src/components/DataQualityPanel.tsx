import type { SiteContextData } from '../store/useAppStore';

interface Props {
  siteData: SiteContextData;
  onClose: () => void;
}

export default function DataQualityPanel({ siteData, onClose }: Props) {
  const hCounts: Record<string, number> = {};
  for (const f of siteData.buildings.features) {
    const k = String(f.properties?.['heightSource'] ?? 'unknown');
    hCounts[k] = (hCounts[k] ?? 0) + 1;
  }
  const wCounts: Record<string, number> = {};
  for (const f of siteData.roads.features) {
    const k = String(f.properties?.['widthSource'] ?? 'unknown');
    wCounts[k] = (wCounts[k] ?? 0) + 1;
  }

  const totalBuildings = siteData.buildings.features.length;
  const totalRoads = siteData.roads.features.length;
  const hEntries = Object.entries(hCounts).sort((a, b) => b[1] - a[1]);
  const wEntries = Object.entries(wCounts).sort((a, b) => b[1] - a[1]);
  const meta = siteData.qualityMeta;

  return (
    <div
      data-testid="data-quality-panel"
      style={{
        padding: '8px 10px',
        borderRadius: 8,
        border: '1px solid var(--border)',
        background: 'var(--surface-muted)',
        fontSize: 11,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong>Site Context Data Quality</strong>
        <button
          type="button"
          className="btn"
          style={{ fontSize: 10, padding: '2px 6px' }}
          onClick={onClose}
        >
          Close
        </button>
      </div>

      <div
        style={{
          fontSize: 10,
          color: 'var(--warn)',
          background: 'rgba(245, 158, 11, 0.1)',
          padding: '4px 6px',
          borderRadius: 5,
        }}
        data-testid="google-snapshot-caveat"
      >
        Google Open Buildings 2.5D Temporal heights reflect a{' '}
        <strong>{meta?.google25dSnapshotDate ?? '2023-06-30'}</strong> satellite snapshot (CC BY 4.0)
        and may miss newer post-2023 towers unless explicitly tagged in OSM.
      </div>

      <div>
        <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)' }}>
          Building Heights ({totalBuildings.toLocaleString()} footprints)
        </div>
        <div className="mono" style={{ fontSize: 10.5, marginTop: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
          {hEntries.map(([src, cnt]) => (
            <div key={src} style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{src}</span>
              <span>
                {cnt.toLocaleString()} ({((cnt / totalBuildings) * 100).toFixed(1)}%)
              </span>
            </div>
          ))}
        </div>
      </div>

      {meta && (
        <div
          style={{
            borderTop: '1px solid var(--border)',
            paddingTop: 5,
          }}
          data-testid="osm-google-disagreements"
        >
          <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)' }}>
            OSM vs Google 2.5D &gt;30% Disagreements: {meta.osmVsGoogleDisagreementsOver30PctCount} (OSM kept)
          </div>
          {meta.osmVsGoogleDisagreements.length > 0 && (
            <div className="mono" style={{ fontSize: 9.5, marginTop: 3, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 2 }}>
              {meta.osmVsGoogleDisagreements.slice(0, 4).map((d) => (
                <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {d.name ?? d.id}
                  </span>
                  <span style={{ flexShrink: 0 }}>
                    OSM {d.osmHeightM}m vs 2.5D {d.google25dM}m ({d.pctDiff}%)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div>
        <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)' }}>
          Road Widths ({totalRoads.toLocaleString()} segments · unsurveyed badged estimated)
        </div>
        <div className="mono" style={{ fontSize: 10.5, marginTop: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
          {wEntries.map(([src, cnt]) => (
            <div key={src} style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{src}</span>
              <span>
                {cnt.toLocaleString()} ({((cnt / totalRoads) * 100).toFixed(1)}%)
              </span>
            </div>
          ))}
        </div>
      </div>

      {meta?.roadCalibration && (
        <div
          style={{ borderTop: '1px solid var(--border)', paddingTop: 5 }}
          data-testid="road-calibration-section"
        >
          <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)' }}>
            Road Estimator Calibration ({meta.roadCalibration.groundTruthSegmentsCount} BMA Ground-Truth Segs)
          </div>
          <div className="mono" style={{ fontSize: 10, color: 'var(--text-secondary)', marginTop: 2 }}>
            LOOCV MAE: {meta.roadCalibration.overall.maeM} m · p90: {meta.roadCalibration.overall.p90ErrorM} m
            {meta.roadCalibration.overall.coveragePct !== undefined
              ? ` · Coverage: ${meta.roadCalibration.overall.coveragePct}%`
              : ''}
          </div>
          <div className="mono" style={{ fontSize: 9.5, marginTop: 2, display: 'flex', flexDirection: 'column', gap: 1 }}>
            {Object.entries(meta.roadCalibration.byHighwayClass).map(([cls, st]) => (
              <div key={cls} style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                <span>
                  {cls} (n={st.count}
                  {st.chosenMethod ? `, ${st.chosenMethod}` : ''})
                </span>
                <span>
                  MAE {st.maeM}m{st.baselineMaeM !== undefined ? ` vs ${st.baselineMaeM}m base` : ''} ·{' '}
                  {st.coveragePct !== undefined ? `${st.coveragePct}% cov` : `p90 ${st.p90ErrorM}m`}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
