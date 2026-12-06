import { Suspense, lazy, useState } from 'react';
import { RULES_PACKS, useAppStore } from '../store/useAppStore';
import { PLOT_PRESETS } from '../utils/presets';
import { HeaderBar } from './HeaderBar';
import { EdgeEditorOverlay } from './EdgeEditorOverlay';
import { GhostLayersControl } from './GhostLayersControl';
import { InspectorPanel } from './InspectorPanel';

const LazyMapView = lazy(() =>
  import('./MapView').then((mod) => ({ default: mod.MapView }))
);
const LazyPrintSummaryModal = lazy(() => import('./PrintSummaryModal'));
const LazyLayersPanel = lazy(() => import('./LayersPanel'));

export default function WorkbenchShell() {
  const [mobileLayersOpen, setMobileLayersOpen] = useState(false);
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
  const sheetSnap = useAppStore((s) => s.sheetSnap);
  const drawMode = useAppStore((s) => s.drawMode);
  const setDrawMode = useAppStore((s) => s.setDrawMode);
  const clearPlot = useAppStore((s) => s.clearPlot);
  const activePresetId = useAppStore((s) => s.activePresetId);
  const applyPreset = useAppStore((s) => s.applyPreset);

  const activePack =
    packId === 'plan4thDraft' && result?.valid && result.activeZoneCode.includes('ย.9')
      ? RULES_PACKS.plan4thDraftWest
      : RULES_PACKS[packId];
  const btCfg =
    activePack.buildingTypes.find((b) => b.id === buildingTypeId) ?? activePack.buildingTypes[0];
  const selectedConcept =
    result?.concepts.find((c) => c.id === selectedConceptId && c.available) ?? null;

  return (
    <div className={`app-shell mobile-sheet-${sheetSnap}`}>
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
          {mobileLayersOpen && (
            <div className="mobile-layers-drawer">
              <Suspense fallback={null}>
                <LazyLayersPanel onClose={() => setMobileLayersOpen(false)} />
              </Suspense>
            </div>
          )}
          <div className="mobile-bottom-toolbar" role="toolbar" aria-label="Mobile plot tools" data-testid="mobile-bottom-toolbar">
            <div className="seg-group">
              <button
                type="button"
                className={`seg-btn ${drawMode === 'select' ? 'active' : ''}`}
                onClick={() => setDrawMode('select')}
              >
                Edit
              </button>
              <button
                type="button"
                className={`seg-btn ${drawMode === 'polygon' ? 'active' : ''}`}
                onClick={() => setDrawMode('polygon')}
              >
                Draw
              </button>
              <button type="button" className="seg-btn" onClick={clearPlot}>
                Clear
              </button>
            </div>
            <button
              type="button"
              className={`btn compact ${mobileLayersOpen ? 'primary' : ''}`}
              onClick={() => setMobileLayersOpen((v) => !v)}
              aria-expanded={mobileLayersOpen}
              data-testid="mobile-layers-btn"
            >
              Layers
            </button>
            <select
              className="select-ctrl compact"
              aria-label="Quick parcel selector"
              value={activePresetId ?? ''}
              onChange={(e) => {
                if (e.target.value) applyPreset(e.target.value, { source: 'dropdown', frameCamera: true });
              }}
            >
              <option value="" disabled>
                Custom
              </option>
              {PLOT_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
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
