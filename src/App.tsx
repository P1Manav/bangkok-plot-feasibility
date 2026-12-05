import { Suspense, lazy, useEffect } from 'react';
import { useAppStore } from './store/useAppStore';
import { HeaderBar } from './components/HeaderBar';
import { EdgeEditorOverlay } from './components/EdgeEditorOverlay';
import { GhostLayersControl } from './components/GhostLayersControl';
import { InspectorPanel } from './components/InspectorPanel';

const LazyMapView = lazy(() =>
  import('./components/MapView').then((mod) => ({ default: mod.MapView }))
);

export function App() {
  const loadSiteData = useAppStore((s) => s.loadSiteData);

  useEffect(() => {
    void loadSiteData();
  }, [loadSiteData]);

  return (
    <div className="app-shell">
      <HeaderBar />
      <main className="workspace">
        <section className="map-stage" aria-label="3D Site Canvas">
          <Suspense
            fallback={
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 13,
                  color: 'var(--text-muted)',
                }}
              >
                Initializing 3D MapLibre canvas…
              </div>
            }
          >
            <LazyMapView />
          </Suspense>
          <div className="map-overlay-tl">
            <EdgeEditorOverlay />
          </div>
          <div className="map-overlay-bl">
            <GhostLayersControl />
          </div>
        </section>
        <InspectorPanel />
      </main>
    </div>
  );
}

export default App;
