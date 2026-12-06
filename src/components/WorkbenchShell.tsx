import { Suspense, lazy } from 'react';
import { RULES_PACKS, useAppStore } from '../store/useAppStore';
import { HeaderBar } from './HeaderBar';
import { EdgeEditorOverlay } from './EdgeEditorOverlay';
import { GhostLayersControl } from './GhostLayersControl';
import { InspectorPanel } from './InspectorPanel';

const LazyMapView = lazy(() =>
  import('./MapView').then((mod) => ({ default: mod.MapView }))
);
const LazyPrintSummaryModal = lazy(() => import('./PrintSummaryModal'));

export default function WorkbenchShell() {
  const shareDecodeWarning = useAppStore((s) => s.shareDecodeWarning);
  const clearShareWarning = useAppStore((s) => s.clearShareWarning);
  const presetError = useAppStore((s) => s.presetError);
  const clearPresetError = useAppStore((s) => s.clearPresetError);
  const showPrintSummary = useAppStore((s) => s.showPrintSummary);
  const togglePrintSummary = useAppStore((s) => s.togglePrintSummary);
  const result = useAppStore((s) => s.result);
  const packId = useAppStore((s) => s.packId);
  const buildingTypeId = useAppStore((s) => s.buildingTypeId);
  const selectedConceptId = useAppStore((s) => s.selectedConceptId);
  const toastMessage = useAppStore((s) => s.toastMessage);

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
            margin: '8px 16px 0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <span>{shareDecodeWarning}</span>
          <button
            type="button"
            className="btn compact"
            onClick={clearShareWarning}
          >
            Dismiss
          </button>
        </div>
      )}
      {presetError && (
        <div
          className="banner error"
          data-testid="preset-error-banner"
          style={{
            margin: '8px 16px 0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <span>{presetError}</span>
          <button
            type="button"
            className="btn compact"
            onClick={clearPresetError}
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

      {toastMessage && (
        <div
          className="toast-pill"
          role="status"
          aria-live="polite"
          data-testid="history-toast"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
