import { lazy, Suspense, useMemo, useRef, useState } from 'react';
import { RULES_PACKS, useAppStore, type SelectedConceptId } from '../store/useAppStore';
import { formatDelta, formatNumber, normalizeZero } from '../utils/format';
import { formatStatusLabel, getStatusTooltip } from '../utils/statusFormat';

const AssumptionsPanel = lazy(() => import('./AssumptionsPanel'));
const DataQualityPanel = lazy(() => import('./DataQualityPanel'));
const RoadSensitivityTable = lazy(() => import('./RoadSensitivityTable'));
const RulesAppliedDrawer = lazy(() => import('./RulesAppliedDrawer'));
const RulesPackTab = lazy(() => import('./RulesPackTab'));

const ROAD_AFFECTED_CHECK_IDS = new Set([
  'road_frontage',
  'height_plane',
  'height_cap',
  'setbacks',
  'high_rise_road_gate',
  'type_zoning_gate',
]);

export function InspectorPanel() {
  const packId = useAppStore((s) => s.packId);
  const buildingTypeId = useAppStore((s) => s.buildingTypeId);
  const activeBonusIds = useAppStore((s) => s.activeBonusIds);
  const toggleBonus = useAppStore((s) => s.toggleBonus);
  const parkingStrategy = useAppStore((s) => s.parkingStrategy);
  const setParkingStrategy = useAppStore((s) => s.setParkingStrategy);
  const setbackBandMode = useAppStore((s) => s.setbackBandMode);
  const setSetbackBandMode = useAppStore((s) => s.setSetbackBandMode);
  const assumptionOverrides = useAppStore((s) => s.assumptionOverrides);
  const updateAssumptions = useAppStore((s) => s.updateAssumptions);
  const resetAssumptions = useAppStore((s) => s.resetAssumptions);
  const showAssumptionsPanel = useAppStore((s) => s.showAssumptionsPanel);
  const toggleAssumptionsPanel = useAppStore((s) => s.toggleAssumptionsPanel);
  const sheetSnap = useAppStore((s) => s.sheetSnap);
  const setSheetSnap = useAppStore((s) => s.setSheetSnap);
  const confirmEdgeWidth = useAppStore((s) => s.confirmEdgeWidth);
  const selectedConceptId = useAppStore((s) => s.selectedConceptId);
  const setSelectedConceptId = useAppStore((s) => s.setSelectedConceptId);
  const inspectorTab = useAppStore((s) => s.inspectorTab);
  const setInspectorTab = useAppStore((s) => s.setInspectorTab);
  const selectedEdgeIndex = useAppStore((s) => s.selectedEdgeIndex);
  const selectEdge = useAppStore((s) => s.selectEdge);
  const updateEdge = useAppStore((s) => s.updateEdge);
  const markNearestEdgeAsRoad = useAppStore((s) => s.markNearestEdgeAsRoad);
  const applyPreset = useAppStore((s) => s.applyPreset);
  const setDrawMode = useAppStore((s) => s.setDrawMode);
  const siteData = useAppStore((s) => s.siteData);
  const showDataQuality = useAppStore((s) => s.showDataQuality);
  const toggleDataQuality = useAppStore((s) => s.toggleDataQuality);
  const siteLoading = useAppStore((s) => s.siteLoading);
  const siteError = useAppStore((s) => s.siteError);
  const computeError = useAppStore((s) => s.computeError);
  const result = useAppStore((s) => s.result);

  const activePack = useMemo(() => {
    if (
      packId === 'plan4thDraft' &&
      result?.valid &&
      result.activeZoneCode.includes('ย.9')
    ) {
      return RULES_PACKS.plan4thDraftWest;
    }
    return RULES_PACKS[packId];
  }, [packId, result]);
  const pack = activePack;

  const selectedConcept = useMemo(
    () => result?.concepts.find((c) => c.id === selectedConceptId && c.available) ?? null,
    [result, selectedConceptId]
  );

  const activeSlices = useMemo(() => {
    if (selectedConceptId === 'envelope') return result?.allowedEnvelopeSlices ?? [];
    return selectedConcept?.slices ?? [];
  }, [result, selectedConcept, selectedConceptId]);

  const activeFloorSum = useMemo(
    () => Math.round(activeSlices.reduce((acc, s) => acc + s.footprintAreaSqm, 0) * 100) / 100,
    [activeSlices]
  );
  const activeNetSum = useMemo(
    () => Math.round(activeSlices.reduce((acc, s) => acc + (s.netUsableAreaSqm ?? 0), 0) * 100) / 100,
    [activeSlices]
  );
  const activeCoreSum = useMemo(
    () => Math.round(activeSlices.reduce((acc, s) => acc + (s.coreAreaSqm ?? 0), 0) * 100) / 100,
    [activeSlices]
  );
  const activeUnitsSum = useMemo(
    () => activeSlices.reduce((acc, s) => acc + (s.estimatedUnitsOrKeys ?? 0), 0),
    [activeSlices]
  );

  const [rulesDrawerOpen, setRulesDrawerOpen] = useState(false);
  const [assumptionsAccordionOpen, setAssumptionsAccordionOpen] = useState(false);
  const dragStartYRef = useRef<number | null>(null);

  const cycleSheetSnap = () => {
    setSheetSnap((cur) => (cur === 'peek' ? 'half' : cur === 'half' ? 'full' : 'peek'));
  };

  const bindingConstraint = useMemo(() => {
    if (!result || !result.valid) return null;
    const roadCount = result.edges.filter((e) => e.role === 'road').length;
    if (roadCount === 0) {
      return {
        label: 'No Public Road Frontage -> <23 m Cap',
        detail: 'All edges marked Neighbour; envelope locked under <23 m (<10k m²) gate.',
        clause: 'MR33 Cl. 2 / MR55 Cl. 41',
        status: 'verified' as const,
      };
    }
    const typeGate = result.appliedRules.find((r) => r.ruleId === 'typeZoningGate');
    if (
      !result.highRiseAllowed &&
      result.envelopeMaxHeightM >= pack.rules.highRiseHeightThresholdM.value - 3.5
    ) {
      return {
        label: `<10 m Road Access Cap (<${pack.rules.highRiseHeightThresholdM.value} m)`,
        detail: `Max qualified road frontage ${result.effectiveMaxRoadWidthM.toFixed(1)} m blocks high-rise regime.`,
        clause: 'MR33 Clause 2',
        status: 'verified' as const,
      };
    }
    if (typeGate && result.envelopeCappedGfaSqm < result.maxAllowedGfaSqm - 20 && !result.over10000Allowed) {
      return {
        label: typeGate.label,
        detail: typeGate.effectSummary,
        clause: typeGate.clause,
        status: typeGate.status,
      };
    }
    if (result.envelopeCappedGfaSqm >= result.maxAllowedGfaSqm - 10) {
      return {
        label: `FAR Budget Ceiling (${result.effectiveFarCap.toFixed(2)}:1)`,
        detail: `Envelope reaches maximum ${Math.round(result.maxAllowedGfaSqm).toLocaleString()} m² zoning GFA budget.`,
        clause: pack.rules.farBase.source.clause,
        status: pack.rules.farBase.status,
      };
    }
    const sb0 = result.ghostLayers.setbacks.slices[0]?.footprintAreaSqm ?? 0;
    const hp0 = result.ghostLayers.height_plane.slices[0]?.footprintAreaSqm ?? 0;
    const hpTop = result.ghostLayers.height_plane.slices[result.ghostLayers.height_plane.slices.length - 1]?.footprintAreaSqm ?? 0;
    if (sb0 > 0 && (hpTop < sb0 * 0.96 || hp0 < sb0 * 0.98)) {
      return {
        label: '2x Road Height Plane (h <= 2*(d + w))',
        detail: 'Sloped daylight plane tapers upper floorplates before reaching FAR ceiling.',
        clause: 'MR55 Cl. 44–46',
        status: pack.rules.heightPlaneSlopeFactor.status,
      };
    }
    return {
      label: `Setback Regime (${result.setbackRegimeUsed.replace(/_/g, ' ')})`,
      detail: 'Perimeter setbacks & minimum open space define buildable plate.',
      clause:
        result.setbackRegimeUsed === 'high_rise_xl_6m'
          ? 'MR33 Cl. 4'
          : 'MR55 Cl. 41 & 50',
      status:
        result.setbackRegimeUsed === 'high_rise_xl_6m'
          ? ('verified' as const)
          : pack.rules.setbackBandGovernsByWholeBuilding.status,
    };
  }, [result, pack]);

  const allRulesEntries = useMemo(() => {
    const entries = Object.values(pack.rules).filter((r): r is NonNullable<typeof r> => Boolean(r));
    const activeBt =
      pack.buildingTypes.find((b) => b.id === buildingTypeId) ?? pack.buildingTypes[0];
    const btEntries = activeBt
      ? [
          activeBt.floorToFloorMeters,
          activeBt.podiumFloorToFloorMeters,
          activeBt.bcaMinOpenSpacePlotPercent,
          activeBt.parkingSqmPerSpace,
          activeBt.efficiencyRatio,
          activeBt.coreAreaRatio,
          ...(activeBt.parkingPerRoomsThreshold ? [activeBt.parkingPerRoomsThreshold] : []),
          ...(activeBt.avgUnitOrKeySizeSqm ? [activeBt.avgUnitOrKeySizeSqm] : []),
        ]
      : [];
    return [...entries, ...btEntries];
  }, [pack, buildingTypeId]);

  const activeBtCfg = useMemo(
    () => pack.buildingTypes.find((b) => b.id === buildingTypeId) ?? pack.buildingTypes[0],
    [pack, buildingTypeId]
  );

  const ruleStatusCounts = useMemo(() => {
    const items = [...allRulesEntries, ...pack.bonuses];
    let verified = 0;
    let lenient = 0;
    let unverified = 0;
    let assumption = 0;
    for (const item of items) {
      if (item.status === 'verified') {
        verified++;
        if (item.matchTier === 'lenient') lenient++;
      } else if (item.status === 'assumption') {
        assumption++;
      } else {
        unverified++;
      }
    }
    return { verified, lenient, unverified, assumption, total: items.length };
  }, [allRulesEntries, pack.bonuses]);

  const packTotalVerifiedCount = useMemo(() => {
    const btItems = pack.buildingTypes.flatMap((bt) => [
      bt.floorToFloorMeters,
      bt.podiumFloorToFloorMeters,
      bt.bcaMinOpenSpacePlotPercent,
      bt.parkingSqmPerSpace,
      bt.efficiencyRatio,
      bt.coreAreaRatio,
      ...(bt.parkingPerRoomsThreshold ? [bt.parkingPerRoomsThreshold] : []),
      ...(bt.avgUnitOrKeySizeSqm ? [bt.avgUnitOrKeySizeSqm] : []),
    ]);
    const rulesItems = Object.values(pack.rules).filter((r): r is NonNullable<typeof r> => Boolean(r));
    return [...rulesItems, ...pack.bonuses, ...btItems].filter((x) => x.status === 'verified').length;
  }, [pack]);

  const verdictSummary = useMemo(() => {
    if (!result || !result.valid) return null;
    const btShort = activeBtCfg?.label.split(' ')[0] ?? 'Building';
    if (result.noRoadFrontage) {
      return {
        tone: 'fail' as const,
        headline: 'Not buildable — no public road frontage',
        detail: 'Mark at least one plot edge facing a public road to compute statutory setbacks and permit access.',
      };
    }
    if (result.infeasible) {
      return {
        tone: 'fail' as const,
        headline: 'Not buildable as drawn',
        detail: result.infeasibleReasons[0] ?? 'Setbacks or height caps reduce buildable core to zero.',
      };
    }
    const maxConcept = selectedConcept;
    if (!result.highRiseAllowed) {
      return {
        tone: maxConcept?.overallPass ? ('warn' as const) : ('fail' as const),
        headline: `Low-rise only (<23 m) on ${result.effectiveMaxRoadWidthM.toFixed(1)} m road`,
        detail: maxConcept
          ? `${maxConcept.name}: ${formatNumber(maxConcept.totalGfaSqm)} m² GFA · ${maxConcept.maxHeightM.toFixed(1)} m (${maxConcept.floorCount}F)`
          : `Allowed up to ${result.envelopeMaxHeightM.toFixed(1)} m (${formatNumber(result.envelopeCappedGfaSqm)} m² env).`,
      };
    }
    return {
      tone: maxConcept?.overallPass || selectedConceptId === 'envelope' ? ('pass' as const) : ('warn' as const),
      headline: maxConcept?.overallPass
        ? `Feasible for high-rise ${btShort.toLowerCase()}`
        : `High-rise envelope unlocked (${result.effectiveMaxRoadWidthM.toFixed(1)} m road)`,
      detail: maxConcept
        ? `Design ${maxConcept.id}: ${formatNumber(maxConcept.totalGfaSqm)} m² GFA · FAR ${maxConcept.farUsed.toFixed(2)}:1 · ${maxConcept.maxHeightM.toFixed(1)} m (${maxConcept.floorCount}F)`
        : `Max envelope: ${formatNumber(result.envelopeCappedGfaSqm)} m² · ${result.envelopeMaxHeightM.toFixed(1)} m (${result.allowedEnvelopeSlices.length}F).`,
    };
  }, [result, activeBtCfg, selectedConcept, selectedConceptId]);

  // DataQualityPanel is lazy-loaded when toggled to keep initial main entry chunk < 500 kB.

  if (siteLoading) {
    return (
      <aside className="inspector" aria-label="Feasibility inspector">
        <div className="inspector-scroll">
          <div className="banner warn">Loading Phra Khanong OSM buildings, roads & BTS data…</div>
        </div>
      </aside>
    );
  }

  if (siteError) {
    return (
      <aside className="inspector" aria-label="Feasibility inspector">
        <div className="inspector-scroll">
          <div className="banner error">{siteError}</div>
        </div>
      </aside>
    );
  }

  return (
    <aside
      className={`inspector sheet-${sheetSnap}`}
      aria-label="Feasibility inspector"
    >
      <div
        className="sheet-handle-bar"
        onPointerDown={(e) => {
          dragStartYRef.current = e.clientY;
        }}
        onPointerUp={(e) => {
          if (dragStartYRef.current !== null) {
            const dy = e.clientY - dragStartYRef.current;
            dragStartYRef.current = null;
            if (Math.abs(dy) > 30) {
              setSheetSnap((cur) => {
                if (dy < 0) return cur === 'peek' ? 'half' : 'full';
                return cur === 'full' ? 'half' : 'peek';
              });
              return;
            }
          }
          cycleSheetSnap();
        }}
      >
        <button
          type="button"
          className="sheet-handle-btn"
          data-testid="mobile-sheet-handle"
          aria-label={`Toggle mobile panel height (currently ${sheetSnap})`}
        >
          <span className="sheet-pill" aria-hidden="true" />
          <span className="sheet-handle-label">
            {verdictSummary ? verdictSummary.headline : 'Feasibility panel'} ·{' '}
            {sheetSnap === 'peek' ? 'Expand' : sheetSnap === 'half' ? 'Full' : 'Collapse'}
          </span>
        </button>
      </div>
      <div className="sr-only" aria-live="polite" data-testid="inspector-live-summary">
        {verdictSummary
          ? `${verdictSummary.headline}. ${verdictSummary.detail}`
          : result?.outsideZone
            ? 'Outside study area.'
            : 'Plot cleared — select a preset or draw a parcel.'}
      </div>
      <div className="inspector-scroll">
        {/* Zone header block */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {result?.outsideZone ? (
                <span className="badge warn" data-testid="active-zone-code">
                  Outside study area
                </span>
              ) : (
                <>
                  <span
                    className="swatch"
                    style={{ background: pack.zone.colorHex, width: 10, height: 10 }}
                  />
                  <span style={{ fontWeight: 600, fontSize: 14 }} data-testid="active-zone-code">
                    Zone {result?.valid ? result.activeZoneCode : pack.zone.code} ({pack.zone.category})
                  </span>
                  <span className={`badge ${pack.legalStatus === 'enacted' ? 'verified' : 'draft'}`}>
                    {pack.legalStatus}
                  </span>
                </>
              )}
            </div>
            <div className="inspector-zone-sub" style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
              {pack.zone.district} · {pack.zone.studyCorridor}
            </div>
            {pack.legalStatus === 'draft' && (
              <div
                style={{ fontSize: 11, color: 'var(--warn)', marginTop: 4, fontWeight: 500 }}
                data-testid="draft-status-timeline"
              >
                {pack.draftStatusTimeline ??
                  'Draft status: Committee approved 9 Apr 2026 -> 90-day public posting -> targeted enactment ~2027'}
              </div>
            )}
          </div>
          <div className="inspector-zone-actions" style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn compact"
              onClick={toggleAssumptionsPanel}
              aria-expanded={showAssumptionsPanel}
              data-testid="assumptions-toggle-btn"
            >
              Assumptions
            </button>
            <button
              type="button"
              className="btn compact"
              onClick={toggleDataQuality}
              aria-expanded={showDataQuality}
              data-testid="data-quality-toggle"
            >
              Data Quality
            </button>
            {result?.valid && (
              <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {result.computeTimeMs.toFixed(1)} ms
              </span>
            )}
          </div>
        </div>

        {result?.valid && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span
              data-testid="road-confidence-badge"
              className={`badge ${
                result.bindingRoadConfidence === 'verified_bma'
                  ? 'verified'
                  : result.bindingRoadConfidence === 'user_confirmed'
                    ? 'pass'
                    : result.bindingRoadConfidence === 'estimated'
                      ? 'warn'
                      : 'fail'
              }`}
              title="Confidence of the binding public road ROW width driving access gates and height plane"
            >
              Road width:{' '}
              {result.bindingRoadConfidence === 'verified_bma'
                ? 'verified (BMA)'
                : result.bindingRoadConfidence === 'user_confirmed'
                  ? 'user-confirmed'
                  : result.bindingRoadConfidence === 'estimated'
                    ? 'estimated - result depends on it'
                    : 'no road selected'}
            </span>
          </div>
        )}

        {showAssumptionsPanel && activeBtCfg && (
          <Suspense fallback={<div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Loading Assumptions...</div>}>
            <AssumptionsPanel
              pack={pack}
              buildingCfg={activeBtCfg}
              overrides={assumptionOverrides}
              assumptionWarnings={result?.assumptionWarnings}
              onChange={updateAssumptions}
              onReset={resetAssumptions}
            />
          </Suspense>
        )}

        {showDataQuality && siteData && (
          <Suspense fallback={<div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Loading Data Quality...</div>}>
            <DataQualityPanel siteData={siteData} onClose={toggleDataQuality} />
          </Suspense>
        )}

        {computeError && <div className="banner error">{computeError}</div>}

        {!result && (
          <div className="banner warn" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div>
              <strong>No active plot.</strong> Draw a polygon directly on the map, or load a Sukhumvit / Soi preset to inspect zoning limits.
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn primary compact"
                data-testid="empty-load-preset-btn"
                onClick={() => applyPreset('l-sukhumvit', { source: 'empty_btn', frameCamera: true })}
              >
                Load Sukhumvit 31m
              </button>
              <button
                type="button"
                className="btn compact"
                onClick={() => setDrawMode('polygon')}
              >
                Draw polygon
              </button>
            </div>
          </div>
        )}

        {result && !result.valid && (
          <div className="banner error" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div>{result.errorMessage ?? 'Invalid plot geometry.'}</div>
            {result.outsideZone && (
              <button
                type="button"
                className="btn compact"
                style={{ alignSelf: 'flex-start' }}
                onClick={() => applyPreset('l-sukhumvit', { source: 'empty_btn', frameCamera: true })}
              >
                Jump back to Phra Khanong parcel
              </button>
            )}
          </div>
        )}

        {result && result.valid && (
          <>
            {result.noRoadFrontage && (
              <div
                className="banner error"
                data-testid="no-road-banner"
                style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
              >
                <div>
                  <span style={{ fontWeight: 600 }}>No road frontage — not buildable as drawn.</span> All plot edges are
                  marked Neighbour (0 m). Building Control requires public road access; concepts
                  below are illustrative only (fail road frontage).
                </div>
                <button
                  type="button"
                  className="btn primary compact"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={markNearestEdgeAsRoad}
                  data-testid="mark-nearest-road-btn"
                >
                  Mark nearest edge as road
                </button>
              </div>
            )}

            {!result.noRoadFrontage && result.infeasible && result.infeasibleReasons.length > 0 && (
              <div className="banner error" data-testid="infeasible-reason-banner">
                <strong>Not buildable as drawn:</strong>{' '}
                {result.infeasibleReasons.join(' ')}
              </div>
            )}

            {result.validationWarnings
              .filter((w) => !(result.noRoadFrontage && /No road frontage/i.test(w)))
              .map((w, i) => (
                <div key={i} className="banner warn" data-testid="validation-warning">
                  {w}
                </div>
              ))}

            {result.dependsOnEstimatedRoadWidth && (
              <div className="banner warn" data-testid="estimated-road-dependency-banner">
                <strong>Result depends on estimated road width</strong> (Edge{' '}
                {result.estimatedRoadEdgesAffecting.map((i) => `#${i + 1}`).join(', ')}). Check the{' '}
                <strong>Sensitivity Table</strong> or click <strong>Confirm width</strong> in Edge Editor / Edges tab.
              </div>
            )}

            {verdictSummary && (
              <div
                className={`section-card verdict-card tone-${verdictSummary.tone}`}
                data-testid="verdict-card"
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>{verdictSummary.headline}</span>
                  <span className={`badge ${verdictSummary.tone}`}>
                    {verdictSummary.tone === 'pass' ? 'FEASIBLE' : verdictSummary.tone === 'warn' ? 'LIMITED' : 'BLOCKED'}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{verdictSummary.detail}</div>
              </div>
            )}

            {/* KPI Summary Deck: Primary Regulatory Limits over Site/Road Parameters */}
            <div className="kpi-deck">
              <div className="kpi-grid-primary">
                <div className="kpi-card">
                  <div className="kpi-label">Allowed FAR</div>
                  <div className="kpi-value mono" data-testid="kpi-far">
                    {result.effectiveFarCap.toFixed(2)}:1
                  </div>
                  <div className="kpi-sub">
                    Base {result.baseFar} {result.bonusFarPercent > 0 ? `+ ${result.bonusFarPercent}%` : ''}
                  </div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">Max GFA</div>
                  <div className="kpi-value mono" data-testid="kpi-max-gfa">
                    {Math.round(result.maxAllowedGfaSqm).toLocaleString()} m²
                  </div>
                  <div className="kpi-sub">
                    Env {Math.round(result.envelopeCappedGfaSqm).toLocaleString()} m²
                  </div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">Envelope ht</div>
                  <div className="kpi-value mono" data-testid="kpi-env-height">
                    {result.envelopeMaxHeightM.toFixed(1)} m
                  </div>
                  <div className="kpi-sub">{result.allowedEnvelopeSlices.length} floors</div>
                </div>
              </div>
              <div className="kpi-grid-secondary">
                <div className="kpi-card compact">
                  <div className="kpi-label">Plot area</div>
                  <div className="kpi-value mono" data-testid="kpi-plot-area">
                    {Math.round(result.plotAreaSqm).toLocaleString()} m²
                  </div>
                  <div className="kpi-sub">{Math.round(result.plotPerimeterM)} m perim</div>
                </div>
                <div className="kpi-card compact">
                  <div className="kpi-label">Max road</div>
                  <div className="kpi-value mono" data-testid="kpi-max-road">
                    {result.effectiveMaxRoadWidthM.toFixed(1)} m
                  </div>
                  <div className="kpi-sub">{result.highRiseAllowed ? '>=23 m unlocked' : '<23 m capped'}</div>
                </div>
                <div className="kpi-card compact">
                  <div className="kpi-label">Nearest BTS</div>
                  <div className="kpi-value mono">
                    {result.nearestStationM !== null ? `${result.nearestStationM} m` : 'N/A'}
                  </div>
                  <div className="kpi-sub">
                    {result.withinTransitRadius ? '<= 500 m TOD/10k' : '> 500 m'}
                  </div>
                </div>
              </div>
            </div>

            {/* Concept Switcher & Details Tabs FIRST for client scanning */}
            <div>
              <div className="section-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span>Concept designs & envelope</span>
                {(result.noRoadFrontage || result.infeasible) && (
                  <span className="badge fail" data-testid="illustrative-no-road-badge">
                    Illustrative — not buildable as drawn
                  </span>
                )}
              </div>
              <div className="seg-group" style={{ width: '100%' }} role="tablist" aria-label="Concept designs">
                {(['A', 'B', 'C', 'D', 'envelope'] as SelectedConceptId[]).map((cid) => {
                  const c = result.concepts.find((x) => x.id === cid);
                  if ((cid === 'C' || cid === 'D') && (!c || !c.available)) return null;
                  const label =
                    cid === 'envelope'
                      ? 'Envelope'
                      : cid === 'A'
                        ? 'Design A'
                        : cid === 'B'
                          ? 'Design B'
                          : cid === 'C'
                            ? 'Design C'
                            : 'Max-Yield';
                  return (
                    <button
                      key={cid}
                      type="button"
                      role="tab"
                      aria-selected={selectedConceptId === cid}
                      className={`seg-btn ${selectedConceptId === cid ? 'active' : ''}`}
                      style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                      onClick={() => setSelectedConceptId(cid)}
                      data-testid={`concept-tab-${cid}`}
                    >
                      <span>{label}</span>
                      {c && c.available && (
                        <span
                          aria-hidden="true"
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: 999,
                            background: c.overallPass ? 'var(--pass)' : 'var(--fail)',
                          }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {!selectedConcept && selectedConceptId === 'envelope' && result.infeasible && (
                <div
                  style={{
                    marginTop: 8,
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--surface-muted)',
                    border: '1px dashed var(--fail)',
                    opacity: 0.78,
                    fontSize: 11,
                    color: 'var(--fail)',
                  }}
                  data-testid="envelope-infeasible-card"
                >
                  <strong>Illustrative Envelope Only — Not Buildable As Drawn:</strong>{' '}
                  {result.infeasibleReasons.join(' ')}
                </div>
              )}

              {selectedConcept && (
                <div
                  style={{
                    marginTop: 8,
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--surface-muted)',
                    border: selectedConcept.infeasible
                      ? '1px dashed var(--fail)'
                      : '1px solid var(--border)',
                    opacity: selectedConcept.infeasible ? 0.78 : 1,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 12 }}>{selectedConcept.name}</strong>
                    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                      {selectedConcept.infeasible && (
                        <span className="badge fail">
                          Illustrative — not buildable as drawn
                        </span>
                      )}
                      <span className={`badge ${selectedConcept.overallPass ? 'pass' : 'fail'}`}>
                        {selectedConcept.overallPass ? 'ALL CHECKS PASS' : 'CHECKLIST FAIL'}
                      </span>
                    </div>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                    {selectedConcept.subtitle}
                  </div>
                  <div
                    style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 3 }}
                    data-testid="concept-active-assumptions"
                  >
                    Active inputs: {(assumptionOverrides.floorToFloorMeters ?? activeBtCfg?.floorToFloorMeters.value ?? 3.2).toFixed(1)} m/F ·{' '}
                    {assumptionOverrides.avgCondoUnitSizeSqm ?? activeBtCfg?.avgUnitOrKeySizeSqm?.value ?? pack.rules.assumedAvgCondoUnitSizeSqm?.value ?? 35} m²/unit ·{' '}
                    {assumptionOverrides.parkingSpaceAreaAllowanceSqm ?? pack.rules.parkingSpaceAreaAllowanceSqm?.value ?? 28} m²/car
                    {Object.keys(assumptionOverrides).length > 0 ? ' (modified)' : ''}
                  </div>
                  <div
                    style={{ fontSize: 11, marginTop: 4, color: 'var(--text-secondary)' }}
                    data-testid="concept-utilization"
                  >
                    <strong className="mono">{selectedConcept.farUtilizationPercent.toFixed(0)}% FAR</strong>{' '}
                    <span className="mono">({selectedConcept.gfaUtilizationPercent.toFixed(0)}% envelope GFA)</span>
                    {' · '}
                    <span>{selectedConcept.utilizationLimitingReason}</span>
                  </div>
                  {selectedConcept.infeasible && selectedConcept.infeasibleReasons.length > 0 && (
                    <div
                      style={{ fontSize: 10.5, color: 'var(--fail)', marginTop: 4 }}
                      data-testid="concept-infeasible-reasons"
                    >
                      {selectedConcept.infeasibleReasons.join(' ')}
                    </div>
                  )}
                  <div
                    className="mono"
                    style={{ fontSize: 11, marginTop: 5, display: 'flex', gap: 10, flexWrap: 'wrap' }}
                    data-testid="concept-summary-metrics"
                  >
                    <span>GFA: {Math.round(selectedConcept.totalGfaSqm).toLocaleString()} m²</span>
                    {selectedConcept.basementGfaCountedSqm > 0 && (
                      <span>
                        FAR GFA: {Math.round(selectedConcept.farTotalGfaSqm).toLocaleString()} m² (incl. {Math.round(selectedConcept.basementGfaCountedSqm).toLocaleString()} m² bsmt)
                      </span>
                    )}
                    <span>Net: {Math.round(selectedConcept.netSaleableAreaSqm).toLocaleString()} m²</span>
                    <span>Core: {Math.round(selectedConcept.coreAreaSqm).toLocaleString()} m²</span>
                    {selectedConcept.estimatedUnitCount > 0 && (
                      <span>
                        {buildingTypeId === 'hotel' ? 'Keys' : 'Units'}: ~{selectedConcept.estimatedUnitCount}
                      </span>
                    )}
                    <span>FAR: {selectedConcept.farUsed.toFixed(2)}</span>
                    <span>Ht: {selectedConcept.maxHeightM.toFixed(1)} m ({selectedConcept.floorCount}F)</span>
                    <span>OSR: {selectedConcept.osrActualPercent.toFixed(1)}%</span>
                    <span>
                      Pkg: {selectedConcept.parkingSpacesProvided}/{selectedConcept.parkingSpacesRequired}{' '}
                      ({selectedConcept.basementLevelsCount > 0 && selectedConcept.parkingFloorsCount > 0
                        ? `${selectedConcept.basementLevelsCount}B+${selectedConcept.parkingFloorsCount}F podium`
                        : selectedConcept.parkingStrategy === 'basement'
                          ? `${selectedConcept.basementLevelsCount}B`
                          : `${selectedConcept.parkingFloorsCount}F podium`})
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Parking Strategy & FAR Bonuses */}
            <div>
              <div className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>Parking strategy</span>
                <span className="badge unverified">unverified</span>
              </div>
              <div className="seg-group" style={{ width: '100%' }} role="radiogroup" aria-label="Parking strategy">
                <button
                  type="button"
                  className={`seg-btn ${parkingStrategy === 'basement' ? 'active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setParkingStrategy('basement')}
                  data-testid="parking-basement"
                >
                  Basement ({result.basementParkingCountsTowardFar ? 'FAR Counted' : 'FAR Exempt'})
                </button>
                <button
                  type="button"
                  className={`seg-btn ${parkingStrategy === 'podium' ? 'active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setParkingStrategy('podium')}
                  data-testid="parking-podium"
                >
                  Podium Floors ({pack.rules.podiumParkingCountsTowardFar?.value === false ? 'FAR Exempt' : 'FAR Counted'})
                </button>
              </div>
            </div>

            {/* Binding Constraint & One-Click Rules Applied Drawer */}
            {bindingConstraint && (
              <div data-testid="binding-constraint-card" className="section-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-muted)' }}>
                      Binding constraint
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 600 }} data-testid="binding-constraint-label">
                      {bindingConstraint.label}
                    </div>
                  </div>
                  <span className={`badge ${bindingConstraint.status}`}>{bindingConstraint.status}</span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {bindingConstraint.detail} · <span className="mono">{bindingConstraint.clause}</span>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn compact"
                    style={{ flex: 1 }}
                    onClick={() => setRulesDrawerOpen((v) => !v)}
                    aria-expanded={rulesDrawerOpen}
                    data-testid="rules-drawer-toggle"
                  >
                    {rulesDrawerOpen
                      ? 'Hide rules applied'
                      : `Rules applied (${result.appliedRules.length})`}
                  </button>
                  <button
                    type="button"
                    className="btn compact"
                    onClick={() => setInspectorTab('rules')}
                    data-testid="open-rules-tab-btn"
                  >
                    Full pack
                  </button>
                </div>
                {rulesDrawerOpen && (
                  <Suspense fallback={<div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Loading rules…</div>}>
                    <RulesAppliedDrawer appliedRules={result.appliedRules} />
                  </Suspense>
                )}
              </div>
            )}

            {/* FAR Bonus Toggles */}
            <div>
              <div className="section-title">
                FAR bonus measures (cap +{pack.rules.bonusCombinedTotalCapPercent.value}%)
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {pack.bonuses.map((b) => {
                  const checked = activeBonusIds.includes(b.id);
                  const activeBt =
                    pack.buildingTypes.find((x) => x.id === buildingTypeId) ?? pack.buildingTypes[0];
                  const eligibleForType = activeBt?.eligibleBonusIds
                    ? activeBt.eligibleBonusIds.includes(b.id)
                    : b.applicableToCondo;
                  const transitBlocked =
                    b.requiresTransitProximityM !== null &&
                    (result.nearestStationM === null ||
                      result.nearestStationM > b.requiresTransitProximityM);
                  const disabled = !eligibleForType || transitBlocked;
                  return (
                    <label
                      key={b.id}
                      className={`bonus-row ${disabled ? 'disabled' : ''}`}
                      data-testid={`bonus-toggle-${b.id}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked && !disabled}
                        disabled={disabled}
                        onChange={() => toggleBonus(b.id)}
                        style={{ marginTop: 2 }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                          <span style={{ fontSize: 11.5, fontWeight: 600 }}>{b.label}</span>
                          <span className={`badge ${b.status}`}>{b.status}</span>
                        </div>
                        <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                          {transitBlocked
                            ? `Requires <= ${b.requiresTransitProximityM} m to BTS (currently ${result.nearestStationM ?? 'N/A'} m)`
                            : b.condition}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Collapsed Key Assumptions & Open Legal Questions Accordion */}
            <div className="section-card" style={{ padding: 0 }}>
              <button
                type="button"
                className="accordion-trigger"
                aria-expanded={assumptionsAccordionOpen}
                onClick={() => setAssumptionsAccordionOpen((v) => !v)}
                data-testid="assumptions-accordion-toggle"
              >
                <span style={{ fontWeight: 600, fontSize: 12 }}>
                  Assumptions and open legal questions ({result.keyAssumptions.length})
                </span>
                <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {assumptionsAccordionOpen ? 'Hide ▴' : 'Show ▾'}
                </span>
              </button>
              {assumptionsAccordionOpen && (
                <div
                  data-testid="key-assumptions-strip"
                  style={{
                    padding: '0 12px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    borderTop: '1px solid var(--border)',
                    paddingTop: 10,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 11, fontWeight: 500 }}>Setback band reading</span>
                    <div className="seg-group" role="radiogroup" aria-label="Setback band mode">
                      <button
                        type="button"
                        className={`seg-btn ${setbackBandMode === 'whole_building' ? 'active' : ''}`}
                        style={{ fontSize: 11, padding: '4px 8px' }}
                        onClick={() => setSetbackBandMode('whole_building')}
                        data-testid="setback-whole-building"
                        title="Conservative MR 55 Cl. 50 reading: building height band governs all floors"
                      >
                        Setback: Whole bldg
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${setbackBandMode === 'per_wall' ? 'active' : ''}`}
                        style={{ fontSize: 11, padding: '4px 8px' }}
                        onClick={() => setSetbackBandMode('per_wall')}
                        data-testid="setback-per-wall"
                        title="Stepped BMA 2544 Cl. 54 reading: 2 m <=9 m floors, 3 m >9 m"
                      >
                        Per wall
                      </button>
                    </div>
                  </div>

                  {result.setbackConflictDelta && (
                    <div
                      className="mono"
                      style={{ fontSize: 11, color: 'var(--text-secondary)' }}
                      data-testid="setback-conflict-delta"
                    >
                      {normalizeZero(result.setbackConflictDelta.gfaDeltaSqm, 0) === 0 &&
                      normalizeZero(result.setbackConflictDelta.heightDeltaM, 1) === 0
                        ? `Whole vs Per-wall delta: 0 m² / 0.0 m (${result.setbackRegimeUsed === 'high_rise_xl_6m' ? 'MR33 6 m all-sides governs >=23 m' : 'identical footprint'})`
                        : `Per-wall vs Whole delta: ${formatDelta(result.setbackConflictDelta.gfaDeltaSqm, 0, 'm² GFA')} · ${formatDelta(result.setbackConflictDelta.heightDeltaM, 1, 'm ht')}`}
                    </div>
                  )}

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                      paddingTop: 8,
                      borderTop: '1px solid var(--border)',
                    }}
                  >
                    <span style={{ fontSize: 11, fontWeight: 500 }} title="Unverified legal question: Plan/Draft sum all floors without an explicit private basement parking exemption.">
                      Basement parking counts toward FAR{' '}
                      <span className="badge unverified">unverified</span>
                    </span>
                    <div className="seg-group" role="radiogroup" aria-label="Basement parking counts toward FAR">
                      <button
                        type="button"
                        className={`seg-btn ${result.basementParkingCountsTowardFar ? 'active' : ''}`}
                        style={{ fontSize: 11, padding: '4px 8px' }}
                        onClick={() => updateAssumptions({ basementParkingCountsTowardFar: true })}
                        data-testid="basement-far-yes"
                      >
                        Yes
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${!result.basementParkingCountsTowardFar ? 'active' : ''}`}
                        style={{ fontSize: 11, padding: '4px 8px' }}
                        onClick={() => updateAssumptions({ basementParkingCountsTowardFar: false })}
                        data-testid="basement-far-no"
                      >
                        No
                      </button>
                    </div>
                  </div>

                  {result.basementFarConflictDelta && (
                    <div
                      className="mono"
                      style={{ fontSize: 11, color: 'var(--text-secondary)' }}
                      data-testid="basement-far-delta"
                    >
                      {normalizeZero(result.basementFarConflictDelta.gfaDeltaSqm, 0) === 0 &&
                      normalizeZero(result.basementFarConflictDelta.heightDeltaM, 1) === 0
                        ? `Basement FAR Exempt vs Counted delta: 0 m² / 0.0 m (FAR headroom not saturated)`
                        : `Basement Exempt vs Counted delta: ${formatDelta(result.basementFarConflictDelta.gfaDeltaSqm, 0, 'm² GFA')} · ${formatDelta(result.basementFarConflictDelta.heightDeltaM, 1, 'm ht')}`}
                    </div>
                  )}

                  {result.assumptionWarnings.length > 0 && !showAssumptionsPanel && (
                    <div
                      className="banner warn"
                      data-testid="assumption-warnings"
                      style={{ fontSize: 11, padding: '4px 8px' }}
                    >
                      <span style={{ fontWeight: 600 }}>Clamped assumptions:</span>{' '}
                      {result.assumptionWarnings
                        .map((w) => `${w.label} (${w.inputValue} → ${w.appliedValue})`)
                        .join(' · ')}
                    </div>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11 }}>
                    {result.keyAssumptions.map((ka) => (
                      <div
                        key={ka.ruleId}
                        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
                        title={ka.sourceNote}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          <span style={{ fontWeight: 500, color: 'var(--text)' }}>{ka.label}:</span> {ka.valueSummary} ({ka.clause})
                        </span>
                        <span className={`badge ${ka.status}`}>{ka.status}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Sub-Tabs */}
            <div>
              <div className="seg-group" style={{ width: '100%' }} role="tablist" aria-label="Details view">
                {(
                  [
                    ['checklist', 'Checklist'],
                    ['floors', 'Floor GFA'],
                    ['edges', `Edges (${result.edges.length})`],
                    ['rules', 'Rules'],
                  ] as const
                ).map(([tid, label]) => (
                  <button
                    key={tid}
                    type="button"
                    role="tab"
                    aria-selected={inspectorTab === tid}
                    className={`seg-btn ${inspectorTab === tid ? 'active' : ''}`}
                    style={{ flex: 1, padding: '5px 6px' }}
                    onClick={() => setInspectorTab(tid)}
                    data-testid={`inspector-tab-${tid}`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Tab 1: Pass/Fail Checklist */}
              {inspectorTab === 'checklist' && (
                <div className="check-list" style={{ marginTop: 10 }}>
                  {(selectedConcept?.checklist ?? []).length === 0 ? (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Select Design A, B, or C to inspect its compliance checklist.
                    </div>
                  ) : (
                    selectedConcept!.checklist.map((item) => (
                      <div key={item.id} className="check-item" data-testid={`check-${item.id}`}>
                        <div className="check-head">
                          <span className="check-title">{item.label}</span>
                          <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                            {result.dependsOnEstimatedRoadWidth && ROAD_AFFECTED_CHECK_IDS.has(item.id) && (
                              <span
                                className="badge warn"
                                title="Result depends on an estimated road width"
                                data-testid={`check-est-road-${item.id}`}
                              >
                                est. road
                              </span>
                            )}
                            <span
                              className={`badge ${item.status}`}
                              title={getStatusTooltip(item.status, item.matchTier)}
                            >
                              {formatStatusLabel(item.status, item.matchTier)}
                            </span>
                            <span className={`badge ${item.pass ? 'pass' : 'fail'}`}>
                              {item.pass ? 'PASS' : 'FAIL'}
                            </span>
                          </div>
                        </div>
                        <div className="check-meta mono">
                          <span>Actual: {item.actual}</span>
                          <span>Limit: {item.limit}</span>
                        </div>
                        <div className="check-reason">
                          {item.reason} · <span className="mono">{item.clause}</span>
                        </div>
                        {!item.pass && item.fixHint && (
                          <div
                            style={{
                              marginTop: 4,
                              padding: '4px 6px',
                              borderRadius: 5,
                              background: 'rgba(239, 68, 68, 0.08)',
                              color: 'var(--fail)',
                              fontSize: 10.5,
                              fontWeight: 500,
                            }}
                            data-testid={`fix-hint-${item.id}`}
                          >
                            Fix: {item.fixHint}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Tab 2: Per-Floor GFA Table */}
              {inspectorTab === 'floors' && (
                <div style={{ marginTop: 10 }}>
                  <table className="data-table" data-testid="floor-gfa-table">
                    <thead>
                      <tr>
                        <th>F</th>
                        <th>Use</th>
                        <th className="num">Elev</th>
                        <th className="num">GFA</th>
                        <th className="num">Net</th>
                        <th className="num">Core</th>
                        <th className="num">U/K</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeSlices.map((s) => (
                        <tr key={s.floorNumber}>
                          <td className="mono">F{s.floorNumber}</td>
                          <td style={{ fontSize: 10.5 }}>{s.useType ?? 'Envelope'}</td>
                          <td className="num mono" style={{ fontSize: 10.5 }}>
                            {s.minHeightM.toFixed(0)}–{s.heightM.toFixed(0)}
                          </td>
                          <td className="num mono">{s.footprintAreaSqm.toFixed(1)}</td>
                          <td className="num mono">
                            {s.netUsableAreaSqm !== undefined ? s.netUsableAreaSqm.toFixed(0) : '—'}
                          </td>
                          <td className="num mono">
                            {s.coreAreaSqm !== undefined ? s.coreAreaSqm.toFixed(0) : '—'}
                          </td>
                          <td className="num mono">
                            {s.estimatedUnitsOrKeys !== undefined && s.estimatedUnitsOrKeys > 0
                              ? s.estimatedUnitsOrKeys
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr style={{ fontWeight: 600, background: 'var(--surface-muted)' }}>
                        <td colSpan={3}>Total reconciled</td>
                        <td className="num mono" data-testid="floor-gfa-total">
                          {activeFloorSum.toFixed(1)}
                        </td>
                        <td className="num mono" data-testid="floor-net-total">
                          {activeNetSum.toFixed(1)}
                        </td>
                        <td className="num mono" data-testid="floor-core-total">
                          {activeCoreSum.toFixed(1)}
                        </td>
                        <td className="num mono" data-testid="floor-units-total">
                          {activeUnitsSum}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              {/* Tab 3: Plot Edges List */}
              {inspectorTab === 'edges' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
                  {result.edges.map((e) => (
                    <div key={e.index} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div
                        className={`edge-row ${selectedEdgeIndex === e.index ? 'selected' : ''}`}
                        onClick={() => selectEdge(e.index)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(ev) => {
                          if (ev.key === 'Enter' || ev.key === ' ') selectEdge(e.index);
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: 600, fontSize: 12, display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                            <span>Edge #{e.index + 1} · {e.role === 'road' ? `Road (${formatNumber(e.roadWidthM, 0)}m)` : 'Neighbour'}</span>
                            {e.role === 'road' && e.notAdjacentToMappedRoad && (
                              <span className="badge warn" data-testid={`edges-tab-not-adj-${e.index}`}>
                                not adjacent to a mapped road
                              </span>
                            )}
                            {e.role === 'road' && e.osmEstimated !== false && (
                              <span className="badge warn" data-testid={`edges-tab-est-${e.index}`}>
                                estimated · unverified
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                            Length {e.lengthM.toFixed(1)} m · Setback{' '}
                            {result.highRiseAllowed && result.envelopeMaxHeightM >= 23
                              ? e.setbackHighRiseM
                              : e.setbackMidRiseM}{' '}
                            m
                          </div>
                          {e.role === 'road' && (e.widthSourceNote || e.osmEstimated !== false) && (
                            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
                              {e.widthSourceNote ?? 'Estimated road width [unverified — use Confirm or Sensitivity Table below]'}
                            </div>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                          {e.role === 'road' && e.osmEstimated !== false && !e.confirmedWidth && (
                            <button
                              type="button"
                              className="btn primary"
                              style={{ fontSize: 10.5, padding: '2px 7px' }}
                              data-testid={`edges-tab-confirm-${e.index}`}
                              onClick={(ev) => {
                                ev.stopPropagation();
                                confirmEdgeWidth(e.index);
                              }}
                            >
                              Confirm
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn"
                            style={{ fontSize: 11, padding: '3px 7px' }}
                            data-testid={`edge-toggle-${e.index}`}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              updateEdge(e.index, {
                                role: e.role === 'road' ? 'neighbour' : 'road',
                              });
                            }}
                          >
                            Toggle
                          </button>
                        </div>
                      </div>
                      {selectedEdgeIndex === e.index && e.role === 'road' && (
                        <div style={{ padding: '0 6px 6px' }}>
                          <Suspense fallback={<div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Loading sensitivity...</div>}>
                            <RoadSensitivityTable edgeIndex={e.index} currentWidthM={e.roadWidthM} />
                          </Suspense>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Tab 4: All Rules & Verification Citations */}
              {inspectorTab === 'rules' && (
                <Suspense fallback={<div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 10 }}>Loading rules pack...</div>}>
                  <RulesPackTab appliedRules={result.appliedRules} allRulesEntries={allRulesEntries} />
                </Suspense>
              )}
            </div>
          </>
        )}
      </div>
      <div className="inspector-provenance-footer">
        <div
          data-testid="rules-verification-footer"
          style={{
            fontSize: 11,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <span style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>
            Rule provenance ({pack.zone.code})
          </span>
          <span className="mono" title={`${ruleStatusCounts.verified} active rules/bonuses/type params verified (${packTotalVerifiedCount} across all 7 building types in ${pack.zone.code}; 141 total verified across all 3 rule packs)`}>
            <span style={{ color: 'var(--pass)', fontWeight: 500 }}>
              {ruleStatusCounts.verified} active verified ({packTotalVerifiedCount} pack · 141 total)
            </span>
            {' · '}
            <span style={{ color: 'var(--warn)', fontWeight: 500 }}>{ruleStatusCounts.unverified} unverified</span>
            {' · '}
            <span style={{ color: 'var(--assumption)', fontWeight: 500 }}>{ruleStatusCounts.assumption} assumption</span>
          </span>
        </div>
        <div
          data-testid="data-attributions-footer"
          style={{
            fontSize: 11,
            color: 'var(--text-muted)',
            lineHeight: 1.35,
          }}
        >
          Data: ©{' '}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
            style={{ color: 'var(--text-secondary)', textDecoration: 'underline' }}
          >
            OpenStreetMap contributors
          </a>{' '}
          (ODbL) · Overture Maps Foundation (ODbL / CDLA-Permissive-2.0) · Google Open Buildings 2.5D Temporal (2023-06-30, CC BY 4.0) · BMA ROAD_BMA · OpenFreeMap © OpenMapTiles · NASA Earth Observatory / GIBS Blue Marble · IMAGO Map (CC0) · Three.js (MIT)
        </div>
        <div
          className="mono"
          data-testid="build-stamp"
          style={{
            marginTop: 6,
            paddingTop: 6,
            borderTop: '1px solid var(--border)',
            fontSize: 10.5,
            color: 'var(--text-muted)',
            display: 'flex',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <span>Build {__BUILD_SHA__}</span>
          <span>{__BUILD_DATE__}</span>
        </div>
      </div>
    </aside>
  );
}
