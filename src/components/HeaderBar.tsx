import { useEffect, useRef, useState } from 'react';
import { RULES_PACKS, useAppStore } from '../store/useAppStore';
import { PLOT_PRESETS } from '../utils/presets';

export function HeaderBar() {
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const helpWrapRef = useRef<HTMLDivElement | null>(null);
  const moreWrapRef = useRef<HTMLDivElement | null>(null);
  const drawMode = useAppStore((s) => s.drawMode);
  const setDrawMode = useAppStore((s) => s.setDrawMode);
  const clearPlot = useAppStore((s) => s.clearPlot);
  const activePresetId = useAppStore((s) => s.activePresetId);
  const lastPresetId = useAppStore((s) => s.lastPresetId);
  const applyPreset = useAppStore((s) => s.applyPreset);
  const resetToActivePreset = useAppStore((s) => s.resetToActivePreset);
  const packId = useAppStore((s) => s.packId);
  const setPackId = useAppStore((s) => s.setPackId);
  const buildingTypeId = useAppStore((s) => s.buildingTypeId);
  const setBuildingTypeId = useAppStore((s) => s.setBuildingTypeId);
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const result = useAppStore((s) => s.result);
  const generateShareUrl = useAppStore((s) => s.generateShareUrl);
  const shareFeedback = useAppStore((s) => s.shareFeedback);
  const togglePrintSummary = useAppStore((s) => s.togglePrintSummary);
  const historyPast = useAppStore((s) => s.historyPast);
  const historyFuture = useAppStore((s) => s.historyFuture);
  const canUndo = historyPast.length > 0;
  const canRedo = historyFuture.length > 0;
  const nextUndoLabel = historyPast[historyPast.length - 1]?.label;
  const nextRedoLabel = historyFuture[historyFuture.length - 1]?.label;
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);
  const openLandingView = useAppStore((s) => s.openLandingView);

  useEffect(() => {
    if (!showShortcuts && !moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (showShortcuts && helpWrapRef.current && !helpWrapRef.current.contains(e.target as Node)) {
        setShowShortcuts(false);
      }
      if (moreOpen && moreWrapRef.current && !moreWrapRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowShortcuts(false);
        setMoreOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [showShortcuts, moreOpen]);

  return (
    <header className="header-bar">
      <a
        href="/"
        className="brand-block brand-link"
        data-testid="brand-home-link"
        title="Back to overview (your current plot stays saved in this session)"
        onClick={(e) => {
          if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
            e.preventDefault();
            openLandingView();
          }
        }}
      >
        <div className="brand-mark" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path
              d="M3 3h10v4H7v6H3V3z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <path
              d="M7 7l6-4"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </div>
        <div>
          <div className="brand-title">Bangkok Plot Feasibility</div>
          <div className="brand-sub">
            Phra Khanong · Sukhumvit 81–101/1 (
            {packId === 'plan2013' ? '2013 ย.7-21' : '4th Draft ย.10-5'})
          </div>
        </div>
      </a>

      <div className="header-controls">
        <div className="seg-group header-desktop-only" role="group" aria-label="Plot editing mode">
          <button
            type="button"
            className={`seg-btn ${drawMode === 'select' ? 'active' : ''}`}
            onClick={() => setDrawMode('select')}
            title="Drag vertices or midpoints to reshape the plot live"
          >
            Edit Vertices
          </button>
          <button
            type="button"
            className={`seg-btn ${drawMode === 'polygon' ? 'active' : ''}`}
            onClick={() => setDrawMode('polygon')}
            title="Click on the map to draw a new polygon plot"
          >
            Draw Plot
          </button>
          <button
            type="button"
            className="seg-btn"
            onClick={clearPlot}
            title="Clear current plot and start drawing"
          >
            Clear
          </button>
        </div>

        <div className="seg-group" role="group" aria-label="Undo and redo history">
          <button
            type="button"
            className="seg-btn"
            disabled={!canUndo}
            onClick={() => undo()}
            title={nextUndoLabel ? `Undo: ${nextUndoLabel} (Ctrl+Z / Cmd+Z)` : 'Undo (Ctrl+Z / Cmd+Z)'}
            data-testid="undo-btn"
            aria-label={nextUndoLabel ? `Undo: ${nextUndoLabel}` : 'Undo (nothing to undo)'}
          >
            Undo
          </button>
          <button
            type="button"
            className="seg-btn"
            disabled={!canRedo}
            onClick={() => redo()}
            title={nextRedoLabel ? `Redo: ${nextRedoLabel} (Ctrl+Shift+Z / Ctrl+Y)` : 'Redo (Ctrl+Shift+Z / Ctrl+Y)'}
            data-testid="redo-btn"
            aria-label={nextRedoLabel ? `Redo: ${nextRedoLabel}` : 'Redo (nothing to redo)'}
          >
            Redo
          </button>
        </div>

        <label className="header-label header-desktop-only">
          <span className="header-label-text">Preset</span>
          <select
            className="select-ctrl"
            aria-label="Plot preset"
            value={activePresetId ?? ''}
            onChange={(e) => {
              if (e.target.value) applyPreset(e.target.value, { source: 'dropdown', frameCamera: true });
            }}
          >
            <option value="" disabled>
              Custom Drawn Plot
            </option>
            {PLOT_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="btn compact header-desktop-only"
          onClick={() => resetToActivePreset()}
          title={`Reset plot to ${PLOT_PRESETS.find((p) => p.id === (activePresetId ?? lastPresetId ?? 'l-sukhumvit'))?.label ?? 'preset'} & center view`}
          data-testid="reset-preset-btn"
        >
          Reset to preset
        </button>

        <label className="header-label header-desktop-only">
          <span className="header-label-text">Type</span>
          <select
            className="select-ctrl"
            aria-label="Building type"
            value={buildingTypeId}
            onChange={(e) => setBuildingTypeId(e.target.value)}
            data-testid="building-type-select"
          >
            {RULES_PACKS[packId].buildingTypes.map((bt) => (
              <option key={bt.id} value={bt.id}>
                {bt.label}
              </option>
            ))}
          </select>
        </label>

        <div className="seg-group header-desktop-only" role="group" aria-label="Zoning rules pack">
          <button
            type="button"
            className={`seg-btn ${packId === 'plan2013' ? 'active' : ''}`}
            onClick={() => setPackId('plan2013')}
            data-testid="pack-2013"
          >
            2013 (ย.7-21)
          </button>
          <button
            type="button"
            className={`seg-btn ${packId === 'plan4thDraft' ? 'active' : ''}`}
            onClick={() => setPackId('plan4thDraft')}
            data-testid="pack-4th"
          >
            4th Draft (ย.10-5)
          </button>
        </div>

        <div className="header-secondary-desktop">
          <button
            type="button"
            className="btn"
            disabled={!result?.valid}
            onClick={() => {
              void generateShareUrl();
            }}
            data-testid="share-link-btn"
            title="Encode plot, edges, assumptions & setback mode into URL hash"
          >
            {shareFeedback ?? 'Share'}
          </button>

          <button
            type="button"
            className="btn"
            disabled={!result?.valid}
            onClick={togglePrintSummary}
            data-testid="print-summary-btn"
            title="Open A4 printable Feasibility Summary"
          >
            Summary / Print
          </button>

          <button
            type="button"
            className="btn"
            onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
            aria-label="Toggle color theme"
          >
            {theme === 'light' ? 'Dark' : 'Light'}
          </button>

          <div ref={helpWrapRef} style={{ position: 'relative' }}>
            <button
              type="button"
              className="btn compact"
              onClick={() => setShowShortcuts((v) => !v)}
              aria-expanded={showShortcuts}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts & tips (?)"
              data-testid="shortcuts-help-btn"
            >
              ?
            </button>
            {showShortcuts && (
              <div className="shortcuts-popover" role="dialog" aria-label="Keyboard shortcuts" data-testid="shortcuts-popover">
                <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 6 }}>Shortcuts</div>
                <div className="shortcut-row">
                  <span>Undo last edit / draw vertex</span>
                  <kbd>Ctrl / Cmd + Z</kbd>
                </div>
                <div className="shortcut-row">
                  <span>Redo edit</span>
                  <kbd>Ctrl + Shift + Z</kbd>
                </div>
                <div className="shortcut-row">
                  <span>Redo (alt)</span>
                  <kbd>Ctrl + Y</kbd>
                </div>
                <div className="shortcut-row">
                  <span>Cancel draw / close dialog</span>
                  <kbd>Esc</kbd>
                </div>
                <div className="shortcut-row">
                  <span>Reshape parcel live</span>
                  <span>Drag vertices</span>
                </div>
                <div className="shortcut-row">
                  <span>Set road width</span>
                  <span>Click edge pill</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Collapsed actions menu (< 1100px mobile & tablet) */}
        <div ref={moreWrapRef} className="header-more-mobile" style={{ position: 'relative' }}>
          <button
            type="button"
            className="btn compact"
            aria-expanded={moreOpen}
            aria-label="More actions"
            data-testid="header-more-btn"
            onClick={() => setMoreOpen((v) => !v)}
          >
            More ▾
          </button>
          {moreOpen && (
            <div className="shortcuts-popover" style={{ width: 220 }} role="menu" data-testid="header-more-menu">
              <div className="mobile-menu-section">
                <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-muted)' }}>Zoning Plan</div>
                <div className="seg-group" style={{ width: '100%' }}>
                  <button
                    type="button"
                    className={`seg-btn ${packId === 'plan2013' ? 'active' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => {
                      setPackId('plan2013');
                      setMoreOpen(false);
                    }}
                  >
                    2013 (ย.7-21)
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${packId === 'plan4thDraft' ? 'active' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => {
                      setPackId('plan4thDraft');
                      setMoreOpen(false);
                    }}
                  >
                    4th Draft
                  </button>
                </div>
                <select
                  className="select-ctrl compact"
                  aria-label="Program selector"
                  value={buildingTypeId}
                  onChange={(e) => {
                    setBuildingTypeId(e.target.value);
                    setMoreOpen(false);
                  }}
                >
                  {RULES_PACKS[packId].buildingTypes.map((bt) => (
                    <option key={bt.id} value={bt.id}>
                      {bt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn compact"
                  onClick={() => {
                    resetToActivePreset();
                    setMoreOpen(false);
                  }}
                >
                  Reset to preset
                </button>
              </div>
              <button
                type="button"
                className="btn compact"
                disabled={!result?.valid}
                onClick={() => {
                  void generateShareUrl();
                  setMoreOpen(false);
                }}
              >
                {shareFeedback ?? 'Copy Share Link'}
              </button>
              <button
                type="button"
                className="btn compact"
                disabled={!result?.valid}
                onClick={() => {
                  togglePrintSummary();
                  setMoreOpen(false);
                }}
              >
                Summary / Print A4
              </button>
              <button
                type="button"
                className="btn compact"
                onClick={() => {
                  setTheme(theme === 'light' ? 'dark' : 'light');
                  setMoreOpen(false);
                }}
              >
                Theme: {theme === 'light' ? 'Switch to Dark' : 'Switch to Light'}
              </button>
              <button
                type="button"
                className="btn compact"
                onClick={() => {
                  openLandingView();
                  setMoreOpen(false);
                }}
              >
                Overview / Home
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
