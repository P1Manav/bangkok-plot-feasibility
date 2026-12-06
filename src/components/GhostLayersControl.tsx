import { lazy, Suspense, useEffect, useState } from 'react';
import { useAppStore, type GhostVisibility } from '../store/useAppStore';

const LazyLayersPanel = lazy(() => import('./LayersPanel'));

const GHOST_ITEMS: Array<{ key: keyof GhostVisibility; label: string; color: string }> = [
  { key: 'plot', label: 'Plot', color: '#64748b' },
  { key: 'setbacks', label: '+ Setbacks', color: '#9333ea' },
  { key: 'height_plane', label: '+ Height Plane', color: '#0891b2' },
  { key: 'caps', label: '+ Road/Ht Caps', color: '#d97706' },
  { key: 'far_mass', label: 'Allowed Mass', color: '#2563eb' },
  { key: 'concept', label: 'Concept 3D', color: '#0f766e' },
  { key: 'contextBuildings', label: 'OSM Context', color: '#94a3b8' },
];

export function GhostLayersControl() {
  const [layersOpen, setLayersOpen] = useState(false);
  const [fpsValue, setFpsValue] = useState<number | null>(null);
  const ghostVisibility = useAppStore((s) => s.ghostVisibility);
  const toggleGhostLayer = useAppStore((s) => s.toggleGhostLayer);
  const sunAzimuthDeg = useAppStore((s) => s.sunAzimuthDeg);
  const setSunAzimuthDeg = useAppStore((s) => s.setSunAzimuthDeg);
  const siteData = useAppStore((s) => s.siteData);
  const showDataQuality = useAppStore((s) => s.showDataQuality);
  const toggleDataQuality = useAppStore((s) => s.toggleDataQuality);
  const resolvedLowPower = useAppStore((s) => s.resolvedLowPower);

  useEffect(() => {
    if (typeof window === 'undefined' || !/[?&]debug=1?(?:&|$)/.test(window.location.search)) {
      return;
    }
    let frames = 0;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      frames++;
      if (now - last >= 1000) {
        setFpsValue(Math.round((frames * 1000) / (now - last)));
        frames = 0;
        last = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
      {layersOpen && (
        <Suspense fallback={null}>
          <LazyLayersPanel onClose={() => setLayersOpen(false)} />
        </Suspense>
      )}
      <div className="floating-card ghost-strip" role="group" aria-label="3D rule layer toggles">
        <button
          type="button"
          className={`ghost-chip ${layersOpen ? 'active' : ''}`}
          onClick={() => setLayersOpen((v) => !v)}
          aria-expanded={layersOpen}
          data-testid="layers-panel-toggle"
        >
          <span className="swatch" style={{ background: resolvedLowPower ? 'var(--warn)' : 'var(--accent)' }} />
          <span>Layers{resolvedLowPower ? ' (Perf)' : ''}</span>
        </button>

        {GHOST_ITEMS.map((item) => {
          const active = ghostVisibility[item.key];
          return (
            <button
              key={item.key}
              type="button"
              className={`ghost-chip ghost-chip-rule ${active ? 'active' : ''}`}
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
        >
          <span className="swatch" style={{ background: 'var(--warn)' }} />
          <span>Est./2.5D heights{siteData ? ` (${siteData.buildings.features.length.toLocaleString()})` : ''}</span>
        </button>

        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            marginLeft: 4,
            paddingLeft: 8,
            borderLeft: '1px solid var(--border)',
            fontSize: 11,
            fontWeight: 500,
            color: 'var(--text-secondary)',
          }}
          title="Rotate 3D directional sun shading & shadows"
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
            style={{ width: 60, accentColor: 'var(--accent)', cursor: 'pointer' }}
          />
          <span className="mono" style={{ minWidth: 32 }}>
            {sunAzimuthDeg}°
          </span>
        </label>

        {fpsValue !== null && (
          <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)', paddingLeft: 4 }} data-testid="fps-overlay">
            {fpsValue} fps
          </span>
        )}
      </div>
    </div>
  );
}
