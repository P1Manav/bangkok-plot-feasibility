import { useAppStore, type GhostVisibility } from '../store/useAppStore';

const GHOST_ITEMS: Array<{ key: keyof GhostVisibility; label: string; color: string }> = [
  { key: 'plot', label: 'Plot', color: '#64748b' },
  { key: 'setbacks', label: '+ Setbacks', color: '#a855f7' },
  { key: 'height_plane', label: '+ Height Plane', color: '#06b6d4' },
  { key: 'caps', label: '+ Road/Ht Caps', color: '#f59e0b' },
  { key: 'far_mass', label: 'Allowed Mass', color: '#2563eb' },
  { key: 'concept', label: 'Concept 3D', color: '#0d9488' },
  { key: 'contextBuildings', label: 'OSM Context', color: '#94a3b8' },
];

export function GhostLayersControl() {
  const ghostVisibility = useAppStore((s) => s.ghostVisibility);
  const toggleGhostLayer = useAppStore((s) => s.toggleGhostLayer);
  const sunAzimuthDeg = useAppStore((s) => s.sunAzimuthDeg);
  const setSunAzimuthDeg = useAppStore((s) => s.setSunAzimuthDeg);
  const siteData = useAppStore((s) => s.siteData);
  const showDataQuality = useAppStore((s) => s.showDataQuality);
  const toggleDataQuality = useAppStore((s) => s.toggleDataQuality);

  return (
    <div className="floating-card ghost-strip" role="group" aria-label="3D rule layer toggles">
      <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', marginRight: 2 }}>
        3D LAYERS:
      </span>
      {GHOST_ITEMS.map((item) => {
        const active = ghostVisibility[item.key];
        return (
          <button
            key={item.key}
            type="button"
            className={`ghost-chip ${active ? 'active' : ''}`}
            onClick={() => toggleGhostLayer(item.key)}
            aria-pressed={active}
            data-testid={`ghost-toggle-${item.key}`}
          >
            <span className="swatch" style={{ background: item.color }} />
            <span>{item.label}</span>
          </button>
        );
      })}
      <button
        type="button"
        className={`ghost-chip ${showDataQuality ? 'active' : ''}`}
        onClick={toggleDataQuality}
        aria-expanded={showDataQuality}
        title="Only 0.04% carry explicit OSM height and 0.96% carry tagged levels; ~96.8% use Google Open Buildings 2.5D Temporal (CC BY 4.0) satellite heights and ~2.2% continuous heuristics. Click for full Data Quality breakdown."
        data-testid="estimated-heights-legend"
        style={{ background: 'rgba(245, 158, 11, 0.14)', borderColor: 'rgba(217, 119, 6, 0.45)', color: 'var(--warn)' }}
      >
        <span>Est./2.5D heights{siteData ? ` (${siteData.buildings.features.length.toLocaleString()})` : ''}</span>
      </button>
      <label
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          marginLeft: 4,
          paddingLeft: 6,
          borderLeft: '1px solid var(--border)',
          fontSize: 10.5,
          fontWeight: 600,
          color: 'var(--text-secondary)',
        }}
        title="Rotate MapLibre 3D directional sun shading"
      >
        <span>Sun</span>
        <input
          type="range"
          min={0}
          max={360}
          step={15}
          value={sunAzimuthDeg}
          onChange={(e) => setSunAzimuthDeg(Number(e.target.value))}
          aria-label="Sun light angle"
          data-testid="sun-angle-slider"
          style={{ width: 58, accentColor: 'var(--accent)', cursor: 'pointer' }}
        />
        <span className="mono" style={{ minWidth: 28 }}>
          {sunAzimuthDeg}°
        </span>
      </label>
    </div>
  );
}
