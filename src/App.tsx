import { useEffect } from 'react';
import { useAppStore } from './store/useAppStore';
import { HeaderBar } from './components/HeaderBar';
import { MapView } from './components/MapView';
import { EdgeEditorOverlay } from './components/EdgeEditorOverlay';
import { GhostLayersControl } from './components/GhostLayersControl';
import { InspectorPanel } from './components/InspectorPanel';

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
          <MapView />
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
