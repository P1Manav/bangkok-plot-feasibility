import { useAppStore, type PerformanceModePreference } from '../store/useAppStore';

interface Props {
  onClose: () => void;
}

const DATA_LAYER_ROWS: Array<{
  key: 'zoning' | 'roads' | 'buildings' | 'landuse' | 'todRings';
  label: string;
  swatch: string;
  legend: string;
}> = [
  {
    key: 'zoning',
    label: 'Zoning boundary',
    swatch: '#ea580c',
    legend: 'Orange dashed study zone (ย.7-21 / ย.10-5 / ย.9-26)',
  },
  {
    key: 'roads',
    label: 'Roads by ROW width',
    swatch: 'linear-gradient(90deg, #ea580c 33%, #0284c7 33% 66%, #64748b 66%)',
    legend: 'Orange >=30 m · Blue 12–30 m · Slate <12 m (dashed = est.)',
  },
  {
    key: 'buildings',
    label: 'Context buildings (2.5D)',
    swatch: 'linear-gradient(180deg, #b5ad9d 0%, #ded9ce 100%)',
    legend: '8,336 Google 2.5D/OSM footprints (dashed = heuristic)',
  },
  {
    key: 'landuse',
    label: 'Land use tints',
    swatch: 'linear-gradient(90deg, #22c55e 33%, #f97316 33% 66%, #60a5fa 66%)',
    legend: 'Green park · Orange commercial · Blue residential',
  },
  {
    key: 'todRings',
    label: 'BTS 500 m TOD rings',
    swatch: '#059669',
    legend: '500 m transit radius driving condo >=10k & +20% bonus',
  },
];

export default function LayersPanel({ onClose }: Props) {
  const dataLayers = useAppStore((s) => s.dataLayers);
  const resolvedLowPower = useAppStore((s) => s.resolvedLowPower);
  const updateDataLayer = useAppStore((s) => s.updateDataLayer);
  const setShadowsEnabled = useAppStore((s) => s.setShadowsEnabled);
  const setPerformanceMode = useAppStore((s) => s.setPerformanceMode);
  const sunAzimuthDeg = useAppStore((s) => s.sunAzimuthDeg);
  const setSunAzimuthDeg = useAppStore((s) => s.setSunAzimuthDeg);

  const modes: Array<{ id: PerformanceModePreference; label: string }> = [
    { id: 'auto', label: 'Auto' },
    { id: 'quality', label: 'Quality' },
    { id: 'performance', label: 'Perf' },
  ];

  return (
    <div
      className="floating-card layers-panel"
      role="dialog"
      aria-label="Map data layers and rendering quality"
      data-testid="layers-panel"
    >
      <div className="layers-panel-head">
        <div>
          <strong style={{ fontSize: 13, fontWeight: 500 }}>Map Layers &amp; 3D Quality</strong>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Persisted for this browser session (excluded from undo)
          </div>
        </div>
        <button
          type="button"
          className="btn compact"
          onClick={onClose}
          aria-label="Close layers panel"
          data-testid="layers-panel-close"
        >
          Done
        </button>
      </div>

      {/* Rendering Quality & Shadows */}
      <div className="layers-quality-box">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 500 }}>3D Rendering</span>
          <span
            className={`badge ${resolvedLowPower ? 'warn' : 'pass'}`}
            data-testid="performance-status-badge"
          >
            {resolvedLowPower ? 'Performance fallback' : 'Shadows + Edges'}
          </span>
        </div>

        <div className="seg-group" style={{ width: '100%' }} role="group" aria-label="3D quality mode">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`seg-btn ${dataLayers.performanceMode === m.id ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setPerformanceMode(m.id)}
              data-testid={`perf-mode-${m.id}`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <label className="layers-shadow-toggle">
          <input
            type="checkbox"
            checked={dataLayers.shadows && !resolvedLowPower}
            disabled={resolvedLowPower}
            onChange={(e) => setShadowsEnabled(e.target.checked)}
            data-testid="layer-shadows-toggle"
          />
          <span>
            Cast ground &amp; neighbour sun shadows
            {resolvedLowPower && ' (disabled in Performance mode)'}
          </span>
        </label>

        <label className="layers-sun-row">
          <span>Sun azimuth ({sunAzimuthDeg}°)</span>
          <input
            type="range"
            min={0}
            max={360}
            step={15}
            value={sunAzimuthDeg}
            onChange={(e) => setSunAzimuthDeg(Number(e.target.value))}
            aria-label="Sun azimuth in layers panel"
            data-testid="layers-sun-angle-slider"
            style={{ width: 96, accentColor: 'var(--accent)', cursor: 'pointer' }}
          />
        </label>
      </div>

      {/* Context Data Layers + Opacity Sliders + Legends */}
      <div className="layers-list">
        {DATA_LAYER_ROWS.map((row) => {
          const cfg = dataLayers[row.key];
          return (
            <div key={row.key} className="layer-row">
              <label className="layer-row-top">
                <input
                  type="checkbox"
                  checked={cfg.visible}
                  onChange={(e) => updateDataLayer(row.key, { visible: e.target.checked })}
                  data-testid={`layer-toggle-${row.key}`}
                />
                <span
                  className="layer-thumb"
                  style={{ background: row.swatch }}
                  aria-hidden="true"
                />
                <span style={{ fontWeight: 500, fontSize: 12, flex: 1 }}>{row.label}</span>
                <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {Math.round(cfg.opacity * 100)}%
                </span>
              </label>
              <div className="layer-row-sub">
                <span style={{ fontSize: 12, color: 'var(--text-muted)', flex: 1 }}>{row.legend}</span>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={cfg.opacity}
                  disabled={!cfg.visible}
                  onChange={(e) => updateDataLayer(row.key, { opacity: Number(e.target.value) })}
                  aria-label={`${row.label} opacity`}
                  data-testid={`layer-opacity-${row.key}`}
                  style={{ width: 64, accentColor: 'var(--accent)', cursor: 'pointer' }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
