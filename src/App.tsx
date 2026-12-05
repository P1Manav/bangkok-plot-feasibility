import { Suspense, lazy, useEffect } from 'react';
import { RULES_PACKS, useAppStore } from './store/useAppStore';
import { HeaderBar } from './components/HeaderBar';
import { EdgeEditorOverlay } from './components/EdgeEditorOverlay';
import { GhostLayersControl } from './components/GhostLayersControl';
import { InspectorPanel } from './components/InspectorPanel';

const LazyMapView = lazy(() =>
  import('./components/MapView').then((mod) => ({ default: mod.MapView }))
);
const LazyPrintSummaryModal = lazy(() => import('./components/PrintSummaryModal'));

export function App() {
  const loadSiteData = useAppStore((s) => s.loadSiteData);
  const initFromUrlHash = useAppStore((s) => s.initFromUrlHash);
  const shareDecodeWarning = useAppStore((s) => s.shareDecodeWarning);
  const clearShareWarning = useAppStore((s) => s.clearShareWarning);
  const showPrintSummary = useAppStore((s) => s.showPrintSummary);
  const togglePrintSummary = useAppStore((s) => s.togglePrintSummary);
  const result = useAppStore((s) => s.result);
  const packId = useAppStore((s) => s.packId);
  const buildingTypeId = useAppStore((s) => s.buildingTypeId);
  const selectedConceptId = useAppStore((s) => s.selectedConceptId);

  useEffect(() => {
    const syncHash = () => {
      if (typeof window !== 'undefined' && window.location.hash && window.location.hash !== '#') {
        initFromUrlHash(window.location.hash);
      }
    };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    void loadSiteData();
    return () => window.removeEventListener('hashchange', syncHash);
  }, [initFromUrlHash, loadSiteData]);

  const activePack =
    packId === 'plan4thDraft' && result?.valid && result.activeZoneCode.includes('ย.9')
      ? RULES_PACKS.plan4thDraftWest
      : RULES_PACKS[packId];
  const btCfg =
    activePack.buildingTypes.find((b) => b.id === buildingTypeId) ?? activePack.buildingTypes[0];
  const selectedConcept =
    result?.concepts.find((c) => c.id === selectedConceptId && c.available) ?? null;

  return (
    <div className="app-shell">
      <HeaderBar />
      {shareDecodeWarning && (
        <div
          className="banner warn"
          data-testid="share-decode-warning"
          style={{
            margin: '6px 12px 0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <span>{shareDecodeWarning}</span>
          <button
            type="button"
            className="btn"
            style={{ fontSize: 10.5, padding: '2px 7px' }}
            onClick={clearShareWarning}
          >
            Dismiss
          </button>
        </div>
      )}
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

      {showPrintSummary && result?.valid && (
        <Suspense fallback={null}>
          <LazyPrintSummaryModal
            result={result}
            pack={activePack}
            buildingTypeLabel={btCfg?.label ?? buildingTypeId}
            selectedConcept={selectedConcept}
            onClose={togglePrintSummary}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
