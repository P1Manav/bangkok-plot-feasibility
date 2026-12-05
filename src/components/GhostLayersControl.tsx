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
      {ghostVisibility.contextBuildings && (
        <span
          className="badge warn"
          title="Only 0.04% of buildings carry explicit OSM height and 0.97% carry tagged levels; ~99% use heuristic height estimates (footprint area, Sukhumvit/BTS distance, landuse)."
          data-testid="estimated-heights-legend"
        >
          Est. heights (99%)
        </span>
      )}
    </div>
  );
}
