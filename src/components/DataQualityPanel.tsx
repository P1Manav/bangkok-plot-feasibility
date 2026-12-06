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
      className="section-card"
      style={{ fontSize: 12 }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontWeight: 600 }}>Site context data quality</span>
        <button
          type="button"
          className="btn compact"
          onClick={onClose}
          data-testid="data-quality-close"
        >
          Close
        </button>
      </div>

      <div
        className="banner warn"
        style={{ fontSize: 11, padding: '6px 8px' }}
        data-testid="google-snapshot-caveat"
      >
        Google Open Buildings 2.5D Temporal heights reflect a{' '}
        <span style={{ fontWeight: 600 }}>{meta?.google25dSnapshotDate ?? '2023-06-30'}</span> satellite snapshot (CC BY 4.0)
        and may omit post-2023 towers unless tagged in OSM
      </div>

      <div>
        <div style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-muted)' }}>
          Building heights ({totalBuildings.toLocaleString()} footprints)
        </div>
        <div className="mono" style={{ fontSize: 11, marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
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

      {meta?.oversizedAudit && (
        <div
          style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}
          data-testid="oversized-footprints-audit"
        >
          <div style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-muted)' }}>
            Oversized footprints (&gt;3,000 m²): {meta.oversizedAudit.beforeTotalOver3000Sqm} audited · {meta.oversizedAudit.cappedLowConfidenceCount} low-confidence capped
          </div>
          {meta.oversizedAudit.flaggedBuildings.map((b) => (
            <div key={b.id} className="mono" style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 3 }}>
              {b.id}: {b.note}
            </div>
          ))}
        </div>
      )}

      {meta && (
        <div
          style={{
            borderTop: '1px solid var(--border)',
            paddingTop: 8,
          }}
          data-testid="osm-google-disagreements"
        >
          <div style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-muted)' }}>
            OSM vs Google 2.5D &gt;30% disagreements: {meta.osmVsGoogleDisagreementsOver30PctCount} (OSM kept)
          </div>
          {meta.osmVsGoogleDisagreements.length > 0 && (
            <div className="mono" style={{ fontSize: 11, marginTop: 4, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 2 }}>
              {meta.osmVsGoogleDisagreements.slice(0, 4).map((d) => (
                <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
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
        <div style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-muted)' }}>
          Road widths ({totalRoads.toLocaleString()} segments · unsurveyed badged estimated)
        </div>
        <div className="mono" style={{ fontSize: 11, marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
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
          style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}
          data-testid="road-calibration-section"
        >
          <div style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-muted)' }}>
            Road estimator calibration ({meta.roadCalibration.groundTruthSegmentsCount} BMA ground-truth segs)
          </div>
          <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>
            LOOCV MAE: {meta.roadCalibration.overall.maeM} m · p90: {meta.roadCalibration.overall.p90ErrorM} m
            {meta.roadCalibration.overall.coveragePct !== undefined
              ? ` · Coverage: ${meta.roadCalibration.overall.coveragePct}%`
              : ''}
          </div>
          <div className="mono" style={{ fontSize: 11, marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {Object.entries(meta.roadCalibration.byHighwayClass).map(([cls, st]) => (
              <div key={cls} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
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
