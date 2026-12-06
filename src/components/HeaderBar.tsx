import { RULES_PACKS, useAppStore } from '../store/useAppStore';
import { PLOT_PRESETS } from '../utils/presets';

export function HeaderBar() {
  const drawMode = useAppStore((s) => s.drawMode);
  const setDrawMode = useAppStore((s) => s.setDrawMode);
  const clearPlot = useAppStore((s) => s.clearPlot);
  const activePresetId = useAppStore((s) => s.activePresetId);
  const applyPreset = useAppStore((s) => s.applyPreset);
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

  return (
    <header className="header-bar">
      <div className="brand-block">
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
      </div>

      <div className="header-controls">
        <div className="seg-group" role="group" aria-label="Plot editing mode">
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

        <label className="header-label">
          <span className="header-label-text">Preset</span>
          <select
            className="select-ctrl"
            aria-label="Plot preset"
            value={activePresetId ?? ''}
            onChange={(e) => {
              if (e.target.value) applyPreset(e.target.value);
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

        <label className="header-label">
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

        <div className="seg-group" role="group" aria-label="Zoning rules pack">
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
      </div>
    </header>
  );
}
