import { useMemo, useState } from 'react';
import { RULES_PACKS, useAppStore, type SelectedConceptId } from '../store/useAppStore';
import { RoadSensitivityTable } from './RoadSensitivityTable';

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
  const selectedConceptId = useAppStore((s) => s.selectedConceptId);
  const setSelectedConceptId = useAppStore((s) => s.setSelectedConceptId);
  const inspectorTab = useAppStore((s) => s.inspectorTab);
  const setInspectorTab = useAppStore((s) => s.setInspectorTab);
  const selectedEdgeIndex = useAppStore((s) => s.selectedEdgeIndex);
  const selectEdge = useAppStore((s) => s.selectEdge);
  const updateEdge = useAppStore((s) => s.updateEdge);
  const markNearestEdgeAsRoad = useAppStore((s) => s.markNearestEdgeAsRoad);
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

  const ruleStatusCounts = useMemo(() => {
    const items = [...allRulesEntries, ...pack.bonuses];
    let verified = 0;
    let unverified = 0;
    for (const item of items) {
      if (item.status === 'verified') verified++;
      else unverified++;
    }
    return { verified, unverified, total: items.length };
  }, [allRulesEntries, pack.bonuses]);

  const dataQualityStats = useMemo(() => {
    if (!siteData) return null;
    const hCounts: Record<string, number> = {};
    for (const f of siteData.buildings.features) {
      const k = String(f.properties?.['heightSource'] ?? 'unknown');
      hCounts[k] = (hCounts[k] ?? 0) + 1;
    }
    const wCounts: Record<string, number> = {};
    for (const f of siteData.roads.features) {
      const k = String(f.properties?.['widthSource'] ?? 'unknown');
      wCounts[k] = (wCounts[k] ?? 0) + 1;
    }
    return {
      totalBuildings: siteData.buildings.features.length,
      totalRoads: siteData.roads.features.length,
      hEntries: Object.entries(hCounts).sort((a, b) => b[1] - a[1]),
      wEntries: Object.entries(wCounts).sort((a, b) => b[1] - a[1]),
    };
  }, [siteData]);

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
    <aside className="inspector" aria-label="Feasibility inspector">
      <div className="inspector-scroll">
        {/* Zone header badge */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span
                className="swatch"
                style={{ background: pack.zone.colorHex, width: 11, height: 11 }}
              />
              <span style={{ fontWeight: 700, fontSize: 13 }} data-testid="active-zone-code">
                Zone {result?.valid ? result.activeZoneCode : pack.zone.code} ({pack.zone.category})
              </span>
              <span className={`badge ${pack.legalStatus === 'enacted' ? 'verified' : 'draft'}`}>
                {pack.legalStatus}
              </span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
              {pack.zone.district} · {pack.zone.studyCorridor}
            </div>
            {pack.legalStatus === 'draft' && (
              <div
                style={{ fontSize: 10.5, color: 'var(--warn)', marginTop: 3, fontWeight: 500 }}
                data-testid="draft-status-timeline"
              >
                {pack.draftStatusTimeline ??
                  'Draft status: Committee approved 9 Apr 2026 -> 90-day public posting -> targeted enactment ~2027'}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="btn"
              style={{ fontSize: 10.5, padding: '3px 7px' }}
              onClick={toggleDataQuality}
              aria-expanded={showDataQuality}
              data-testid="data-quality-toggle"
            >
              Data Quality
            </button>
            {result?.valid && (
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                {result.computeTimeMs.toFixed(1)} ms
              </span>
            )}
          </div>
        </div>

        {showDataQuality && dataQualityStats && (
          <div
            data-testid="data-quality-panel"
            style={{
              padding: '8px 10px',
              borderRadius: 8,
              border: '1px solid var(--border)',
              background: 'var(--surface-muted)',
              fontSize: 11,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>Site Context Data Quality</strong>
              <button
                type="button"
                className="btn"
                style={{ fontSize: 10, padding: '2px 6px' }}
                onClick={toggleDataQuality}
              >
                Close
              </button>
            </div>
            <div>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)' }}>
                Building Heights ({dataQualityStats.totalBuildings.toLocaleString()} footprints)
              </div>
              <div className="mono" style={{ fontSize: 10.5, marginTop: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
                {dataQualityStats.hEntries.map(([src, cnt]) => (
                  <div key={src} style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>{src}</span>
                    <span>
                      {cnt.toLocaleString()} ({((cnt / dataQualityStats.totalBuildings) * 100).toFixed(1)}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)' }}>
                Road Widths ({dataQualityStats.totalRoads.toLocaleString()} segments)
              </div>
              <div className="mono" style={{ fontSize: 10.5, marginTop: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
                {dataQualityStats.wEntries.map(([src, cnt]) => (
                  <div key={src} style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>{src}</span>
                    <span>
                      {cnt.toLocaleString()} ({((cnt / dataQualityStats.totalRoads) * 100).toFixed(1)}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {computeError && <div className="banner error">{computeError}</div>}

        {!result && (
          <div className="banner warn">
            No active plot. Use <strong>Draw Plot</strong> or select a <strong>Preset</strong> in the top bar.
          </div>
        )}

        {result && !result.valid && (
          <div className="banner error">{result.errorMessage ?? 'Invalid plot geometry.'}</div>
        )}

        {result && result.valid && (
          <>
            {result.noRoadFrontage && (
              <div
                className="banner error"
                data-testid="no-road-banner"
                style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              >
                <div>
                  <strong>No road frontage - not buildable as drawn.</strong> All plot edges are
                  marked Neighbour (`0 m`). Building Control requires public road access; concepts
                  below are <em>illustrative only (fail road frontage)</em>.
                </div>
                <button
                  type="button"
                  className="btn primary"
                  style={{ alignSelf: 'flex-start', fontSize: 11.5, padding: '4px 10px' }}
                  onClick={markNearestEdgeAsRoad}
                  data-testid="mark-nearest-road-btn"
                >
                  Mark nearest edge as road
                </button>
              </div>
            )}

            {result.infeasibleReason && (
              <div className="banner error" data-testid="infeasible-reason-banner">
                <strong>No buildable concept generated:</strong> {result.infeasibleReason}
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
                {result.estimatedRoadEdgesAffecting.map((i) => `#${i + 1}`).join(', ')}). Verify ROW
                width against cadastral survey or explore thresholds in Edges.
              </div>
            )}

            {/* KPI Summary Grid */}
            <div className="kpi-grid">
              <div className="kpi-card">
                <div className="kpi-label">Plot Area</div>
                <div className="kpi-value mono" data-testid="kpi-plot-area">
                  {Math.round(result.plotAreaSqm).toLocaleString()} m²
                </div>
                <div className="kpi-sub">{Math.round(result.plotPerimeterM)} m perimeter</div>
              </div>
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
                  Env: {Math.round(result.envelopeCappedGfaSqm).toLocaleString()} m²
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Max Road</div>
                <div className="kpi-value mono" data-testid="kpi-max-road">
                  {result.effectiveMaxRoadWidthM.toFixed(1)} m
                </div>
                <div className="kpi-sub">{result.highRiseAllowed ? '>=23 m unlocked' : '<23 m capped'}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Envelope Ht</div>
                <div className="kpi-value mono" data-testid="kpi-env-height">
                  {result.envelopeMaxHeightM.toFixed(1)} m
                </div>
                <div className="kpi-sub">{result.allowedEnvelopeSlices.length} floors</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Nearest BTS</div>
                <div className="kpi-value mono">
                  {result.nearestStationM !== null ? `${result.nearestStationM} m` : 'N/A'}
                </div>
                <div className="kpi-sub">
                  {result.withinTransitRadius ? '<= 500 m (TOD/10k OK)' : '> 500 m'}
                </div>
              </div>
            </div>

            {/* Binding Constraint & One-Click Rules Applied Drawer */}
            {bindingConstraint && (
              <div
                data-testid="binding-constraint-card"
                style={{
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: 'var(--surface-muted)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                      Binding Constraint
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 700 }} data-testid="binding-constraint-label">
                      {bindingConstraint.label}
                    </div>
                  </div>
                  <span className={`badge ${bindingConstraint.status}`}>{bindingConstraint.status}</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  {bindingConstraint.detail} · <span className="mono">{bindingConstraint.clause}</span>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn"
                    style={{ fontSize: 11, padding: '4px 8px', flex: 1 }}
                    onClick={() => setRulesDrawerOpen((v) => !v)}
                    aria-expanded={rulesDrawerOpen}
                    data-testid="rules-drawer-toggle"
                  >
                    {rulesDrawerOpen
                      ? 'Hide Rules Applied'
                      : `Rules Applied (${result.appliedRules.length})`}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    style={{ fontSize: 11, padding: '4px 8px' }}
                    onClick={() => setInspectorTab('rules')}
                    data-testid="open-rules-tab-btn"
                  >
                    Full Pack →
                  </button>
                </div>
                {rulesDrawerOpen && (
                  <div
                    data-testid="rules-applied-drawer"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5,
                      marginTop: 2,
                      paddingTop: 6,
                      borderTop: '1px solid var(--border)',
                    }}
                  >
                    {result.appliedRules.map((ar, idx) => (
                      <div key={`${ar.ruleId}-${idx}`} style={{ fontSize: 11 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                          <strong>{ar.label}</strong>
                          <span className={`badge ${ar.status}`}>{ar.status}</span>
                        </div>
                        <div style={{ color: 'var(--text-secondary)' }}>
                          {ar.effectSummary}
                        </div>
                        <div className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                          {ar.document} · {ar.clause}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Concept Switcher */}
            <div>
              <div className="section-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span>Concept Designs & Envelope</span>
                {result.noRoadFrontage && (
                  <span className="badge fail" data-testid="illustrative-no-road-badge">
                    Illustrative — fails road frontage
                  </span>
                )}
              </div>
              <div className="seg-group" style={{ width: '100%' }} role="tablist" aria-label="Concept designs">
                {(['A', 'B', 'C', 'envelope'] as SelectedConceptId[]).map((cid) => {
                  const c = result.concepts.find((x) => x.id === cid);
                  if (cid === 'C' && (!c || !c.available)) return null;
                  const label =
                    cid === 'envelope'
                      ? 'Envelope'
                      : cid === 'A'
                        ? 'Design A'
                        : cid === 'B'
                          ? 'Design B'
                          : 'Design C';
                  return (
                    <button
                      key={cid}
                      type="button"
                      role="tab"
                      aria-selected={selectedConceptId === cid}
                      className={`seg-btn ${selectedConceptId === cid ? 'active' : ''}`}
                      style={{ flex: 1 }}
                      onClick={() => setSelectedConceptId(cid)}
                      data-testid={`concept-tab-${cid}`}
                    >
                      {label}
                      {c && c.available && (
                        <span
                          style={{
                            marginLeft: 5,
                            color: c.overallPass ? 'var(--pass)' : 'var(--fail)',
                            fontWeight: 700,
                          }}
                        >
                          {c.overallPass ? '✓' : '!'}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {selectedConcept && (
                <div
                  style={{
                    marginTop: 8,
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--surface-muted)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 12 }}>{selectedConcept.name}</strong>
                    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                      {result.noRoadFrontage && (
                        <span className="badge fail">
                          Illustrative only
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
                    className="mono"
                    style={{ fontSize: 11, marginTop: 5, display: 'flex', gap: 10, flexWrap: 'wrap' }}
                    data-testid="concept-summary-metrics"
                  >
                    <span>GFA: {Math.round(selectedConcept.totalGfaSqm).toLocaleString()} m²</span>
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
                      ({selectedConcept.parkingStrategy === 'basement'
                        ? `${selectedConcept.basementLevelsCount}B`
                        : `${selectedConcept.parkingFloorsCount}F podium`})
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Parking Strategy (Explicit Basement vs Podium FAR toggle) */}
            <div>
              <div className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>Parking Strategy</span>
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
                  Basement (Non-FAR)
                </button>
                <button
                  type="button"
                  className={`seg-btn ${parkingStrategy === 'podium' ? 'active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setParkingStrategy('podium')}
                  data-testid="parking-podium"
                >
                  Podium Floors (Counted in FAR)
                </button>
              </div>
            </div>

            {/* FAR Bonus Toggles */}
            <div>
              <div className="section-title">
                FAR Bonus Measures (Cap +{pack.rules.bonusCombinedTotalCapPercent.value}%)
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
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
                            <span className={`badge ${item.status}`}>{item.status}</span>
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
                      <tr style={{ fontWeight: 700, background: 'var(--surface-muted)' }}>
                        <td colSpan={3}>Total Reconciled</td>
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
                            <span>Edge #{e.index + 1} · {e.role === 'road' ? `Road (${e.roadWidthM}m)` : 'Neighbour'}</span>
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
                              {e.widthSourceNote ?? 'Estimated road width [unverified — verify ROW]'}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn"
                          style={{ fontSize: 11, padding: '3px 7px' }}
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
                      {selectedEdgeIndex === e.index && e.role === 'road' && (
                        <div style={{ padding: '0 6px 6px' }}>
                          <RoadSensitivityTable edgeIndex={e.index} currentWidthM={e.roadWidthM} />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Tab 4: All Rules & Verification Citations */}
              {inspectorTab === 'rules' && (
                <div className="check-list" style={{ marginTop: 10 }}>
                  {result.appliedRules.map((ar, idx) => (
                    <div key={`applied-${ar.ruleId}-${idx}`} className="check-item">
                      <div className="check-head">
                        <span className="check-title">{ar.label} (Applied)</span>
                        <span className={`badge ${ar.status}`}>{ar.status}</span>
                      </div>
                      <div className="check-meta mono">
                        <span>{ar.effectSummary}</span>
                      </div>
                      <div className="check-reason">
                        {ar.document} — <strong>{ar.clause}</strong>
                      </div>
                    </div>
                  ))}
                  {allRulesEntries.map((rule) => (
                    <div key={rule.id} className="check-item">
                      <div className="check-head">
                        <span className="check-title">{rule.label}</span>
                        <span className={`badge ${rule.status}`}>{rule.status}</span>
                      </div>
                      <div className="check-meta mono">
                        <span>
                          Value: {String(rule.value)} {rule.unit}
                        </span>
                      </div>
                      <div className="check-reason">
                        {rule.source.document} — <strong>{rule.source.clause}</strong>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
      <div
        data-testid="rules-verification-footer"
        style={{
          padding: '6px 12px',
          borderTop: '1px solid var(--border)',
          background: 'var(--surface-muted)',
          fontSize: 11,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
          flexShrink: 0,
        }}
      >
        <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
          Rule Provenance ({pack.zone.code})
        </span>
        <span className="mono">
          <strong style={{ color: 'var(--pass)' }}>{ruleStatusCounts.verified} verified</strong>
          {' · '}
          <strong style={{ color: 'var(--warn)' }}>{ruleStatusCounts.unverified} unverified</strong>
        </span>
      </div>
    </aside>
  );
}
