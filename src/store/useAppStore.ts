import { create } from 'zustand';
import type { FeatureCollection, LineString, Point, Polygon } from 'geojson';
import type {
  AssumptionOverrides,
  EdgeRole,
  FeasibilityInput,
  FeasibilityResult,
  GhostStage,
  LngLatRing,
  ParkingStrategy,
  PlotEdgeInput,
  RoadWidthSensitivityRow,
  RulesPack,
  SetbackBandMode,
} from '../engine';
import plan2013Raw from '../../rules/plan2013.json';
import plan4thRaw from '../../rules/plan4thDraft.json';
import plan4thWestRaw from '../../rules/plan4thDraftWest.json';
import { cancelPendingEvaluation, runRoadSensitivityWorker, scheduleEvaluation } from '../worker/client';
import {
  auditEdgeRoadAdjacency,
  findNearestRoadEdgeMatch,
  normalizePlotRingCcw,
  prefillEdgesFromOsm,
} from '../utils/osmRoadPrefill';
import { PLOT_PRESETS, resolvePresetWithStatus } from '../utils/presets';
import { decodeShareStateToken, encodeShareStateToken } from '../utils/shareState';

export type ActivePackId = 'plan2013' | 'plan4thDraft';

export const RULES_PACKS: Record<RulesPack['packId'], RulesPack> = {
  plan2013: plan2013Raw as unknown as RulesPack,
  plan4thDraft: plan4thRaw as unknown as RulesPack,
  plan4thDraftWest: plan4thWestRaw as unknown as RulesPack,
};

export interface OsmGoogleDisagreement {
  id: string;
  name: string | null;
  osmHeightM: number;
  osmSource: string;
  google25dM: number;
  pctDiff: number;
}

export interface RoadCalibrationGroupStats {
  count: number;
  maeM: number;
  p90ErrorM: number;
  coveragePct?: number;
  uncertaintyM?: number;
  chosenMethod?: string;
  baselineMaeM?: number;
}

export interface RoadCalibrationMeta {
  groundTruthSegmentsCount: number;
  generatedFrom: string;
  evaluationProtocol?: string;
  overall: RoadCalibrationGroupStats;
  byMethod: Record<string, RoadCalibrationGroupStats>;
  byHighwayClass: Record<string, RoadCalibrationGroupStats>;
  loocvByClass?: Record<
    string,
    {
      count: number;
      chosenMethod: string;
      chosenMaeM: number;
      baselineMaeM: number;
      p90ErrorM: number;
      uncertaintyM: number;
      coveragePct: number;
      methods: Record<string, { maeM: number; p90ErrorM: number; coveragePct: number }>;
    }
  >;
}

export interface OversizedFootprintAudit {
  thresholdSqm: number;
  beforeTotalOver3000Sqm: number;
  beforeUnnamedOver10kTallCount: number;
  afterUncappedUnnamedOver10kTallCount: number;
  cappedLowConfidenceCount: number;
  flaggedBuildings: Array<{
    id: string;
    areaSqm: number;
    rawHeightM: number;
    cappedHeightM: number;
    note: string;
  }>;
}

export interface DataQualityMeta {
  google25dSnapshotDate: string;
  totalBuildings: number;
  osmVsGoogleDisagreementsOver30PctCount: number;
  osmVsGoogleDisagreements: OsmGoogleDisagreement[];
  roadCalibration?: RoadCalibrationMeta;
  oversizedAudit?: OversizedFootprintAudit;
}

export interface SiteContextData {
  buildings: FeatureCollection<Polygon>;
  roads: FeatureCollection<LineString>;
  landuse: FeatureCollection<Polygon>;
  stations: FeatureCollection<Point>;
  zones: FeatureCollection<Polygon>;
  qualityMeta?: DataQualityMeta | null;
}

export type DrawMode = 'select' | 'polygon';
export type SelectedConceptId = 'A' | 'B' | 'C' | 'D' | 'envelope';
export type InspectorTab = 'checklist' | 'floors' | 'edges' | 'rules';
export type PerformanceModePreference = 'auto' | 'quality' | 'performance';

export interface DataLayerConfig {
  visible: boolean;
  opacity: number;
}

export interface MapDataLayersState {
  zoning: DataLayerConfig;
  roads: DataLayerConfig;
  buildings: DataLayerConfig;
  landuse: DataLayerConfig;
  todRings: DataLayerConfig;
  shadows: boolean;
  performanceMode: PerformanceModePreference;
}

const LAYER_SESSION_KEY = 'bkk_layers_v1';
const INTRO_SEEN_SESSION_KEY = 'bkk_intro_seen_v1';

function hasSeenIntroThisSession(): boolean {
  if (typeof window === 'undefined') return false;
  if (/[?&]intro=0(?:&|$)/.test(window.location.search)) return true;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
  try {
    return window.sessionStorage?.getItem(INTRO_SEEN_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function markIntroSeenThisSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage?.setItem(INTRO_SEEN_SESSION_KEY, '1');
  } catch {
    // Ignore storage restriction
  }
}

const DEFAULT_DATA_LAYERS: MapDataLayersState = {
  zoning: { visible: true, opacity: 1.0 },
  roads: { visible: true, opacity: 0.85 },
  buildings: { visible: true, opacity: 0.94 },
  landuse: { visible: true, opacity: 0.24 },
  todRings: { visible: true, opacity: 0.7 },
  shadows: true,
  performanceMode: 'auto',
};

function loadSessionDataLayers(): MapDataLayersState {
  if (typeof window === 'undefined' || !window.sessionStorage) return DEFAULT_DATA_LAYERS;
  try {
    const raw = window.sessionStorage.getItem(LAYER_SESSION_KEY);
    if (!raw) return DEFAULT_DATA_LAYERS;
    const parsed = JSON.parse(raw) as Partial<MapDataLayersState>;
    return {
      zoning: { ...DEFAULT_DATA_LAYERS.zoning, ...parsed.zoning },
      roads: { ...DEFAULT_DATA_LAYERS.roads, ...parsed.roads },
      buildings: { ...DEFAULT_DATA_LAYERS.buildings, ...parsed.buildings },
      landuse: { ...DEFAULT_DATA_LAYERS.landuse, ...parsed.landuse },
      todRings: { ...DEFAULT_DATA_LAYERS.todRings, ...parsed.todRings },
      shadows: typeof parsed.shadows === 'boolean' ? parsed.shadows : DEFAULT_DATA_LAYERS.shadows,
      performanceMode:
        parsed.performanceMode === 'quality' || parsed.performanceMode === 'performance'
          ? parsed.performanceMode
          : 'auto',
    };
  } catch {
    return DEFAULT_DATA_LAYERS;
  }
}

function saveSessionDataLayers(layers: MapDataLayersState): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.setItem(LAYER_SESSION_KEY, JSON.stringify(layers));
  } catch {
    // Ignore storage quota errors in hardened private sessions
  }
}

export function detectAutoLowPower(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(max-width: 719px)').matches) return true;
  if (typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 4) <= 2) return true;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return true;
  } catch {
    return true;
  }
  return false;
}

export interface GhostVisibility {
  plot: boolean;
  setbacks: boolean;
  height_plane: boolean;
  caps: boolean;
  far_mass: boolean;
  concept: boolean;
  contextBuildings: boolean;
}

export interface HistorySnapshot {
  plotRingLngLat: LngLatRing;
  edges: PlotEdgeInput[];
  activePresetId: string | null;
  packId: ActivePackId;
  buildingTypeId: string;
  activeBonusIds: string[];
  parkingStrategy: ParkingStrategy;
  setbackBandMode: SetbackBandMode;
  assumptionOverrides: AssumptionOverrides;
}

export interface HistoryEntry {
  snapshot: HistorySnapshot;
  label: string;
  coalesceKey?: string;
  timestampMs: number;
}

export const HISTORY_LIMIT = 100;
export const HISTORY_COALESCE_MS = 400;

export type AppView = 'landing' | 'app';

export function resolveInitialView(hash = '', search = ''): AppView {
  const h = hash.trim();
  if (h.startsWith('#bkk1_') || h === '#app' || /[?&]app=1(?:&|$)/.test(search)) {
    return 'app';
  }
  return 'landing';
}

interface AppState {
  view: AppView;
  hasEnteredApp: boolean;
  introPlaying: boolean;
  shouldPlayIntroOnEnter: boolean;
  siteData: SiteContextData | null;
  siteLoading: boolean;
  siteError: string | null;

  theme: 'light' | 'dark';
  drawMode: DrawMode;
  clearCounter: number;
  plotSyncCounter: number;
  cameraFrameCounter: number;
  activePresetId: string | null;
  lastPresetId: string | null;
  queuedPresetId: string | null;
  presetError: string | null;
  plotRingLngLat: LngLatRing;
  edges: PlotEdgeInput[];
  selectedEdgeIndex: number | null;

  buildingTypeId: string;
  packId: ActivePackId;
  activeBonusIds: string[];
  parkingStrategy: ParkingStrategy;
  setbackBandMode: SetbackBandMode;
  assumptionOverrides: AssumptionOverrides;
  selectedConceptId: SelectedConceptId;
  inspectorTab: InspectorTab;
  ghostVisibility: GhostVisibility;
  dataLayers: MapDataLayersState;
  resolvedLowPower: boolean;
  fpsDroppedLowPower: boolean;
  sunAzimuthDeg: number;
  showDataQuality: boolean;
  showAssumptionsPanel: boolean;
  showPrintSummary: boolean;
  shareDecodeWarning: string | null;
  shareFeedback: string | null;

  computing: boolean;
  computeError: string | null;
  result: FeasibilityResult | null;
  sensitivityRows: RoadWidthSensitivityRow[];
  sensitivityLoading: boolean;

  historyPast: HistoryEntry[];
  historyFuture: HistoryEntry[];
  toastMessage: string | null;
  drawVertexUndoHandler: (() => boolean) | null;
  cancelDrawHandler: (() => boolean) | null;

  loadSiteData: () => Promise<void>;
  openAppView: (opts?: { presetId?: string; pushHistory?: boolean; skipIntro?: boolean }) => void;
  openLandingView: (pushHistory?: boolean) => void;
  setIntroPlaying: (playing: boolean) => void;
  skipIntro: () => void;
  initFromUrlHash: (rawHash: string) => boolean;
  clearShareWarning: () => void;
  clearPresetError: () => void;
  generateShareUrl: () => Promise<string | null>;
  setTheme: (theme: 'light' | 'dark') => void;
  setDrawMode: (mode: DrawMode) => void;
  applyPreset: (
    presetId: string,
    opts?: { source?: 'dropdown' | 'landing_chip' | 'empty_btn' | 'reset'; frameCamera?: boolean }
  ) => void;
  resetToActivePreset: () => void;
  updatePlotFromDraw: (
    ring: LngLatRing,
    preserveEdgesIfSameCount?: boolean,
    opts?: { recordHistory?: boolean; label?: string }
  ) => void;
  clearPlot: () => void;
  selectEdge: (index: number | null) => void;
  updateEdge: (
    index: number,
    patch: Partial<Pick<PlotEdgeInput, 'role' | 'roadWidthM' | 'confirmedWidth'>>,
    opts?: { coalesceKey?: string }
  ) => void;
  confirmEdgeWidth: (index: number) => void;
  markNearestEdgeAsRoad: () => void;
  setPackId: (packId: ActivePackId) => void;
  setBuildingTypeId: (id: string) => void;
  toggleBonus: (bonusId: string) => void;
  setParkingStrategy: (strategy: ParkingStrategy) => void;
  setSetbackBandMode: (mode: SetbackBandMode) => void;
  updateAssumptions: (
    patch: Partial<AssumptionOverrides>,
    opts?: { coalesceKey?: string }
  ) => void;
  resetAssumptions: () => void;
  captureSnapshot: () => HistorySnapshot;
  recordHistoryFromSnapshot: (
    before: HistorySnapshot,
    label: string,
    coalesceKey?: string
  ) => void;
  undo: () => boolean;
  redo: () => boolean;
  showToast: (msg: string) => void;
  dismissToast: () => void;
  registerDrawHandlers: (
    undoVertex: (() => boolean) | null,
    cancelDraw: (() => boolean) | null
  ) => void;
  setSelectedConceptId: (id: SelectedConceptId) => void;
  setInspectorTab: (tab: InspectorTab) => void;
  sheetSnap: 'peek' | 'half' | 'full';
  setSheetSnap: (snap: 'peek' | 'half' | 'full' | ((cur: 'peek' | 'half' | 'full') => 'peek' | 'half' | 'full')) => void;
  toggleGhostLayer: (key: keyof GhostVisibility) => void;
  updateDataLayer: (
    key: 'zoning' | 'roads' | 'buildings' | 'landuse' | 'todRings',
    patch: Partial<DataLayerConfig>
  ) => void;
  setShadowsEnabled: (shadows: boolean) => void;
  setPerformanceMode: (mode: PerformanceModePreference) => void;
  reportFpsDrop: () => void;
  setSunAzimuthDeg: (deg: number) => void;
  toggleDataQuality: () => void;
  toggleAssumptionsPanel: () => void;
  togglePrintSummary: () => void;
  runEvaluate: () => void;
}

const initialPreset = PLOT_PRESETS[0];

let toastTimer: ReturnType<typeof setTimeout> | null = null;

function cloneSnapshotFromState(st: AppState): HistorySnapshot {
  return {
    plotRingLngLat: st.plotRingLngLat.map((p) => [p[0], p[1]] as [number, number]),
    edges: st.edges.map((e) => ({ ...e })),
    activePresetId: st.activePresetId,
    packId: st.packId,
    buildingTypeId: st.buildingTypeId,
    activeBonusIds: [...st.activeBonusIds],
    parkingStrategy: st.parkingStrategy,
    setbackBandMode: st.setbackBandMode,
    assumptionOverrides: { ...st.assumptionOverrides },
  };
}

function snapshotsEqual(a: HistorySnapshot, b: HistorySnapshot): boolean {
  if (
    a.activePresetId !== b.activePresetId ||
    a.packId !== b.packId ||
    a.buildingTypeId !== b.buildingTypeId ||
    a.parkingStrategy !== b.parkingStrategy ||
    a.setbackBandMode !== b.setbackBandMode ||
    a.plotRingLngLat.length !== b.plotRingLngLat.length ||
    a.edges.length !== b.edges.length ||
    a.activeBonusIds.length !== b.activeBonusIds.length
  ) {
    return false;
  }
  const bA = [...a.activeBonusIds].sort();
  const bB = [...b.activeBonusIds].sort();
  for (let i = 0; i < bA.length; i++) {
    if (bA[i] !== bB[i]) return false;
  }
  const keysA = Object.keys(a.assumptionOverrides) as Array<keyof AssumptionOverrides>;
  const keysB = Object.keys(b.assumptionOverrides) as Array<keyof AssumptionOverrides>;
  const allKeys = new Set([...keysA, ...keysB]);
  for (const k of allKeys) {
    if (a.assumptionOverrides[k] !== b.assumptionOverrides[k]) return false;
  }
  for (let i = 0; i < a.plotRingLngLat.length; i++) {
    if (
      Math.abs(a.plotRingLngLat[i][0] - b.plotRingLngLat[i][0]) > 1e-7 ||
      Math.abs(a.plotRingLngLat[i][1] - b.plotRingLngLat[i][1]) > 1e-7
    ) {
      return false;
    }
  }
  for (let i = 0; i < a.edges.length; i++) {
    const ea = a.edges[i];
    const eb = b.edges[i];
    if (
      ea.role !== eb.role ||
      ea.roadWidthM !== eb.roadWidthM ||
      Boolean(ea.confirmedWidth) !== Boolean(eb.confirmedWidth)
    ) {
      return false;
    }
  }
  return true;
}

function appendHistoryEntry(
  past: HistoryEntry[],
  before: HistorySnapshot,
  label: string,
  coalesceKey?: string,
  nowMs = Date.now()
): HistoryEntry[] {
  const last = past[past.length - 1];
  if (
    coalesceKey &&
    last &&
    last.coalesceKey === coalesceKey &&
    nowMs - last.timestampMs <= HISTORY_COALESCE_MS
  ) {
    const next = past.slice(0, -1);
    next.push({ ...last, label, timestampMs: nowMs });
    return next;
  }
  const next = [...past, { snapshot: before, label, coalesceKey, timestampMs: nowMs }];
  if (next.length > HISTORY_LIMIT) {
    return next.slice(next.length - HISTORY_LIMIT);
  }
  return next;
}

function buildFeasibilityInput(state: AppState): FeasibilityInput {
  return {
    plotRingLngLat: state.plotRingLngLat,
    edges: state.edges,
    buildingTypeId: state.buildingTypeId,
    rulesPack: RULES_PACKS[state.packId],
    rulesPackWest: RULES_PACKS.plan4thDraftWest,
    activeBonusIds: state.activeBonusIds,
    parkingStrategy: state.parkingStrategy,
    setbackBandMode: state.setbackBandMode,
    assumptionOverrides: state.assumptionOverrides,
    stationsLngLat:
      state.siteData?.stations.features.map(
        (f) => f.geometry.coordinates as [number, number]
      ) ?? [],
    zoneFeatures: state.siteData?.zones.features ?? [],
  };
}

const initialView: AppView =
  typeof window !== 'undefined'
    ? resolveInitialView(window.location.hash, window.location.search)
    : 'landing';

const initialSessionLayers = loadSessionDataLayers();
const initialAutoLowPower = detectAutoLowPower();

function computeResolvedLowPower(
  pref: PerformanceModePreference,
  autoLowPower: boolean,
  fpsDropped: boolean
): boolean {
  if (pref === 'performance') return true;
  if (pref === 'quality') return false;
  return autoLowPower || fpsDropped;
}

export const useAppStore = create<AppState>((set, get) => ({
  view: initialView,
  hasEnteredApp: initialView === 'app',
  introPlaying: false,
  shouldPlayIntroOnEnter: false,
  siteData: null,
  siteLoading: false,
  siteError: null,

  theme: 'light',
  drawMode: 'select',
  clearCounter: 0,
  plotSyncCounter: 0,
  cameraFrameCounter: 0,
  activePresetId: initialPreset.id,
  lastPresetId: initialPreset.id,
  queuedPresetId: null,
  presetError: null,
  plotRingLngLat: normalizePlotRingCcw(initialPreset.ring),
  edges: initialPreset.edges,
  selectedEdgeIndex: null,

  buildingTypeId: 'condo',
  packId: 'plan2013',
  activeBonusIds: [],
  parkingStrategy: 'basement',
  setbackBandMode: 'whole_building',
  assumptionOverrides: {},
  selectedConceptId: 'B',
  inspectorTab: 'checklist',
  sheetSnap: 'half',
  ghostVisibility: {
    plot: false,
    setbacks: false,
    height_plane: false,
    caps: false,
    far_mass: true,
    concept: true,
    contextBuildings: initialSessionLayers.buildings.visible,
  },
  dataLayers: initialSessionLayers,
  resolvedLowPower: computeResolvedLowPower(initialSessionLayers.performanceMode, initialAutoLowPower, false),
  fpsDroppedLowPower: false,
  sunAzimuthDeg: 135,
  showDataQuality: false,
  showAssumptionsPanel: false,
  showPrintSummary: false,
  shareDecodeWarning: null,
  shareFeedback: null,

  computing: false,
  computeError: null,
  result: null,
  sensitivityRows: [],
  sensitivityLoading: false,

  historyPast: [],
  historyFuture: [],
  toastMessage: null,
  drawVertexUndoHandler: null,
  cancelDrawHandler: null,

  openAppView: (opts) => {
    const st = get();
    const isFreshFromLanding = st.view === 'landing' && !st.hasEnteredApp;
    const urlForceNoIntro =
      typeof window !== 'undefined' &&
      (/[?&]intro=0(?:&|$)/.test(window.location.search) || /[?&]preset=/.test(window.location.search));
    const urlForceIntro =
      typeof window !== 'undefined' && /[?&]intro=1(?:&|$)/.test(window.location.search);
    const playIntro = Boolean(
      !opts?.skipIntro &&
        !opts?.presetId &&
        !urlForceNoIntro &&
        (urlForceIntro || (isFreshFromLanding && !hasSeenIntroThisSession()))
    );
    if (opts?.presetId) {
      get().applyPreset(opts.presetId, { source: 'landing_chip', frameCamera: true });
    }
    set({
      view: 'app',
      hasEnteredApp: true,
      shouldPlayIntroOnEnter: playIntro,
    });
    if (opts?.pushHistory !== false && typeof window !== 'undefined') {
      if (!window.location.hash.startsWith('#bkk1_') && window.location.hash !== '#app') {
        window.history.pushState({ view: 'app' }, '', '#app');
      }
    }
  },

  openLandingView: (pushHistory = true) => {
    set({ view: 'landing', introPlaying: false, shouldPlayIntroOnEnter: false });
    if (pushHistory && typeof window !== 'undefined') {
      if (window.location.hash) {
        window.history.pushState({ view: 'landing' }, '', window.location.pathname || '/');
      }
    }
  },

  setIntroPlaying: (introPlaying) => {
    if (!introPlaying) markIntroSeenThisSession();
    set({
      introPlaying,
      ...(introPlaying ? {} : { shouldPlayIntroOnEnter: false }),
    });
  },

  skipIntro: () => {
    markIntroSeenThisSession();
    set({
      introPlaying: false,
      shouldPlayIntroOnEnter: false,
      cameraFrameCounter: get().cameraFrameCounter + 1,
    });
  },

  initFromUrlHash: (rawHash) => {
    const trimmed = rawHash.trim();
    if (!trimmed || trimmed === '#' || trimmed === '#app' || trimmed === '#landing') {
      if (trimmed === '#app') set({ view: 'app', hasEnteredApp: true });
      if (trimmed === '#landing') set({ view: 'landing' });
      return false;
    }
    set({
      view: 'app',
      hasEnteredApp: true,
      introPlaying: false,
      shouldPlayIntroOnEnter: false,
    });
    const decoded = decodeShareStateToken(trimmed);
    if (!decoded.ok) {
      set({
        shareDecodeWarning: decoded.error,
        activePresetId: initialPreset.id,
        plotRingLngLat: normalizePlotRingCcw(initialPreset.ring),
        edges: initialPreset.edges,
      });
      return false;
    }
    const s = decoded.state;
    const warningMsg =
      decoded.assumptionWarnings.length > 0
        ? `Share link had out-of-range assumptions (clamped): ${decoded.assumptionWarnings
            .map((w) => `${w.label} (${w.inputValue} -> ${w.appliedValue})`)
            .join('; ')}`
        : null;
    const normalizedShareRing = normalizePlotRingCcw(s.plotRingLngLat);
    set({
      activePresetId: null,
      queuedPresetId: null,
      presetError: null,
      drawMode: 'select',
      plotRingLngLat: normalizedShareRing,
      edges: s.edges,
      buildingTypeId: s.buildingTypeId,
      packId: s.packId,
      activeBonusIds: s.activeBonusIds,
      parkingStrategy: s.parkingStrategy,
      setbackBandMode: s.setbackBandMode,
      assumptionOverrides: s.assumptionOverrides,
      shareDecodeWarning: warningMsg,
      selectedEdgeIndex: null,
      plotSyncCounter: get().plotSyncCounter + 1,
      cameraFrameCounter: get().cameraFrameCounter + 1,
    });
    if (get().siteData) get().runEvaluate();
    return true;
  },

  clearShareWarning: () => set({ shareDecodeWarning: null }),
  clearPresetError: () => set({ presetError: null }),

  generateShareUrl: async () => {
    const st = get();
    if (st.plotRingLngLat.length < 3) return null;
    const token = encodeShareStateToken({
      plotRingLngLat: st.plotRingLngLat,
      edges: st.edges,
      buildingTypeId: st.buildingTypeId,
      packId: st.packId,
      activeBonusIds: st.activeBonusIds,
      parkingStrategy: st.parkingStrategy,
      setbackBandMode: st.setbackBandMode,
      assumptionOverrides: st.assumptionOverrides,
    });
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#${token}`);
      try {
        await navigator.clipboard?.writeText(window.location.href);
      } catch {
        // Clipboard permission optional in headless browsers
      }
      set({ shareFeedback: 'Copied' });
      setTimeout(() => {
        if (get().shareFeedback === 'Copied') set({ shareFeedback: null });
      }, 1800);
      return window.location.href;
    }
    return `#${token}`;
  },

  loadSiteData: async () => {
    set({ siteLoading: true, siteError: null });
    try {
      const [buildingsRes, roadsRes, landuseRes, stationsRes, zonesRes, metaRes] = await Promise.all([
        fetch('/data/site.geojson'),
        fetch('/data/roads.geojson'),
        fetch('/data/landuse.geojson'),
        fetch('/data/stations.geojson'),
        fetch('/data/zone.geojson'),
        fetch('/data/data-quality-meta.json'),
      ]);
      if (!buildingsRes.ok || !roadsRes.ok || !stationsRes.ok || !zonesRes.ok) {
        throw new Error('Failed to load static GeoJSON site assets from /public/data/.');
      }
      const [buildings, roads, landuse, stations, zones, qualityMeta] = await Promise.all([
        buildingsRes.json(),
        roadsRes.json(),
        landuseRes.ok ? landuseRes.json() : { type: 'FeatureCollection', features: [] },
        stationsRes.json(),
        zonesRes.json(),
        metaRes.ok ? metaRes.json() : null,
      ]);
      const cur = get();
      let nextPatch: Partial<AppState> = {
        siteData: { buildings, roads, landuse, stations, zones, qualityMeta },
        siteLoading: false,
      };
      if (cur.queuedPresetId && roads) {
        const resolved = resolvePresetWithStatus(cur.queuedPresetId, roads);
        if (resolved.error) {
          nextPatch.presetError = resolved.error;
        }
        if (resolved.preset) {
          const nextRing = normalizePlotRingCcw(resolved.preset.ring);
          const nextEdges = auditEdgeRoadAdjacency(nextRing, resolved.preset.edges, roads);
          const sameRing =
            nextRing.length === cur.plotRingLngLat.length &&
            nextRing.every(
              (pt, idx) =>
                Math.abs(pt[0] - cur.plotRingLngLat[idx][0]) < 1e-7 &&
                Math.abs(pt[1] - cur.plotRingLngLat[idx][1]) < 1e-7
            );
          const sameEdges =
            nextEdges.length === cur.edges.length &&
            nextEdges.every(
              (e, idx) =>
                e.role === cur.edges[idx].role &&
                e.roadWidthM === cur.edges[idx].roadWidthM &&
                Boolean(e.notAdjacentToMappedRoad) === Boolean(cur.edges[idx].notAdjacentToMappedRoad)
            );
          if (!sameRing || !sameEdges) {
            nextPatch = {
              ...nextPatch,
              plotRingLngLat: nextRing,
              edges: nextEdges,
              plotSyncCounter: cur.plotSyncCounter + 1,
              cameraFrameCounter: cur.cameraFrameCounter + 1,
            };
          }
        }
        nextPatch.queuedPresetId = null;
      }
      set(nextPatch);
      get().runEvaluate();
    } catch (err) {
      set({
        siteLoading: false,
        siteError: err instanceof Error ? err.message : 'Failed to load site data.',
      });
    }
  },

  setTheme: (theme) => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
    set({ theme });
  },

  setDrawMode: (drawMode) => set({ drawMode }),

  applyPreset: (presetId, opts) => {
    const st = get();
    cancelPendingEvaluation();
    const roads = st.siteData?.roads ?? null;
    const resolved = resolvePresetWithStatus(presetId, roads);
    if (!resolved.preset) {
      set({
        presetError: resolved.error ?? `Preset "${presetId}" could not be loaded.`,
      });
      return;
    }
    const preset = resolved.preset;
    const nextRing = normalizePlotRingCcw(preset.ring);
    const nextEdges = roads
      ? auditEdgeRoadAdjacency(nextRing, preset.edges, roads)
      : preset.edges.map((e) => ({ ...e }));

    const before = cloneSnapshotFromState(st);
    const after: HistorySnapshot = {
      ...before,
      plotRingLngLat: nextRing,
      edges: nextEdges,
      activePresetId: preset.id,
    };
    const changed = !snapshotsEqual(before, after);
    const label = opts?.source === 'reset' ? `Reset: ${preset.label}` : `Preset: ${preset.label}`;

    set({
      historyPast: changed ? appendHistoryEntry(st.historyPast, before, label) : st.historyPast,
      historyFuture: changed ? [] : st.historyFuture,
      activePresetId: preset.id,
      lastPresetId: preset.id,
      queuedPresetId: roads ? null : preset.id,
      presetError: resolved.error,
      drawMode: 'select',
      plotRingLngLat: nextRing,
      edges: nextEdges,
      selectedEdgeIndex: null,
      selectedConceptId: 'B',
      plotSyncCounter: st.plotSyncCounter + 1,
      cameraFrameCounter:
        opts?.frameCamera === false ? st.cameraFrameCounter : st.cameraFrameCounter + 1,
    });
    get().runEvaluate();
  },

  resetToActivePreset: () => {
    const st = get();
    const targetId = st.activePresetId ?? st.lastPresetId ?? PLOT_PRESETS[0].id;
    get().applyPreset(targetId, { source: 'reset', frameCamera: true });
  },

  updatePlotFromDraw: (ring, preserveEdgesIfSameCount = true, opts) => {
    const st = get();
    const before = cloneSnapshotFromState(st);
    const normalized = normalizePlotRingCcw(ring);
    if (normalized.length < 3) {
      cancelPendingEvaluation();
      set({
        historyPast:
          opts?.recordHistory !== false && st.plotRingLngLat.length >= 3
            ? appendHistoryEntry(st.historyPast, before, opts?.label ?? 'Clear plot')
            : st.historyPast,
        historyFuture: opts?.recordHistory !== false ? [] : st.historyFuture,
        plotRingLngLat: [],
        edges: [],
        result: null,
        computing: false,
        activePresetId: null,
        queuedPresetId: null,
        plotSyncCounter: st.plotSyncCounter + 1,
        clearCounter: st.clearCounter + 1,
      });
      return;
    }
    const prevEdges = st.edges;
    const roadsFC = st.siteData?.roads ?? null;
    const baseEdges =
      preserveEdgesIfSameCount && prevEdges.length === normalized.length
        ? prevEdges
        : prefillEdgesFromOsm(normalized, roadsFC);
    const nextEdges = auditEdgeRoadAdjacency(normalized, baseEdges, roadsFC);

    const record = opts?.recordHistory !== false;
    const after: HistorySnapshot = {
      ...before,
      plotRingLngLat: normalized,
      edges: nextEdges,
      activePresetId: null,
    };
    const changed = !snapshotsEqual(before, after);
    set({
      historyPast:
        record && changed
          ? appendHistoryEntry(st.historyPast, before, opts?.label ?? 'Reshape plot')
          : st.historyPast,
      historyFuture: record && changed ? [] : st.historyFuture,
      activePresetId: null,
      queuedPresetId: null,
      plotRingLngLat: normalized,
      edges: nextEdges,
      selectedEdgeIndex:
        st.selectedEdgeIndex !== null && st.selectedEdgeIndex < nextEdges.length
          ? st.selectedEdgeIndex
          : null,
    });
    get().runEvaluate();
  },

  clearPlot: () => {
    const st = get();
    cancelPendingEvaluation();
    const hadPlot = st.plotRingLngLat.length >= 3;
    const before = cloneSnapshotFromState(st);
    set({
      historyPast: hadPlot
        ? appendHistoryEntry(st.historyPast, before, 'Erase plot')
        : st.historyPast,
      historyFuture: hadPlot ? [] : st.historyFuture,
      activePresetId: null,
      queuedPresetId: null,
      plotRingLngLat: [],
      edges: [],
      selectedEdgeIndex: null,
      result: null,
      computing: false,
      sensitivityRows: [],
      drawMode: 'polygon',
      clearCounter: st.clearCounter + 1,
      plotSyncCounter: st.plotSyncCounter + 1,
    });
  },

  selectEdge: (selectedEdgeIndex) => {
    set({ selectedEdgeIndex, sensitivityRows: [] });
    if (selectedEdgeIndex !== null) {
      const state = get();
      const edge = state.edges.find((e) => e.index === selectedEdgeIndex);
      if (edge?.role === 'road' && state.plotRingLngLat.length >= 3) {
        set({ sensitivityLoading: true });
        void runRoadSensitivityWorker(buildFeasibilityInput(state), selectedEdgeIndex).then(
          (rows) => {
            if (get().selectedEdgeIndex === selectedEdgeIndex) {
              set({ sensitivityRows: rows, sensitivityLoading: false });
            }
          },
          () => set({ sensitivityLoading: false })
        );
      }
    }
  },

  updateEdge: (index, patch, opts) => {
    const st = get();
    const before = cloneSnapshotFromState(st);
    const edges = st.edges.map((e) => {
      if (e.index !== index) return e;
      const role: EdgeRole = patch.role ?? e.role;
      const roadWidthM =
        role === 'road'
          ? Math.max(2, Math.min(60, patch.roadWidthM ?? (e.roadWidthM > 0 ? e.roadWidthM : 8)))
          : 0;
      const confirmed =
        patch.confirmedWidth !== undefined
          ? patch.confirmedWidth
          : patch.roadWidthM !== undefined
            ? true
            : e.confirmedWidth;
      return {
        ...e,
        role,
        roadWidthM,
        confirmedWidth: confirmed,
        osmEstimated: confirmed ? false : patch.roadWidthM !== undefined ? false : e.osmEstimated,
        widthSource: confirmed ? 'user_confirmed' : e.widthSource,
        widthSourceNote:
          patch.roadWidthM !== undefined
            ? 'Confirmed / overridden by user in Edge Editor'
            : confirmed
              ? 'Width confirmed by user in Edge Editor'
              : e.widthSourceNote,
      };
    });
    const auditedEdges = auditEdgeRoadAdjacency(
      st.plotRingLngLat,
      edges,
      st.siteData?.roads ?? null
    );
    const after: HistorySnapshot = { ...before, edges: auditedEdges };
    if (snapshotsEqual(before, after)) return;

    const label =
      patch.role !== undefined
        ? `Edge #${index + 1} -> ${patch.role}`
        : patch.roadWidthM !== undefined
          ? `Edge #${index + 1} width`
          : `Confirm Edge #${index + 1}`;
    set({
      historyPast: appendHistoryEntry(st.historyPast, before, label, opts?.coalesceKey),
      historyFuture: [],
      queuedPresetId: null,
      edges: auditedEdges,
    });
    get().runEvaluate();
  },

  confirmEdgeWidth: (index) => {
    const edge = get().edges.find((e) => e.index === index);
    if (!edge || edge.confirmedWidth) return;
    get().updateEdge(index, { confirmedWidth: true });
  },

  markNearestEdgeAsRoad: () => {
    const state = get();
    if (state.plotRingLngLat.length < 3) return;
    const before = cloneSnapshotFromState(state);
    const match = findNearestRoadEdgeMatch(state.plotRingLngLat, state.siteData?.roads ?? null);
    const existing =
      state.edges.length === state.plotRingLngLat.length
        ? state.edges
        : state.plotRingLngLat.map((_, idx) => ({
            index: idx,
            role: 'neighbour' as const,
            roadWidthM: 0,
          }));
    const rawEdges = existing.map((e) => (e.index === match.index ? match : e));
    const edges = auditEdgeRoadAdjacency(
      state.plotRingLngLat,
      rawEdges,
      state.siteData?.roads ?? null
    );
    set({
      historyPast: appendHistoryEntry(state.historyPast, before, 'Mark nearest road'),
      historyFuture: [],
      queuedPresetId: null,
      edges,
      selectedEdgeIndex: match.index,
    });
    get().runEvaluate();
  },

  setPackId: (packId) => {
    const st = get();
    if (st.packId === packId) return;
    const before = cloneSnapshotFromState(st);
    const targetBonuses = new Set(RULES_PACKS[packId].bonuses.map((b) => b.id));
    const filteredBonuses = st.activeBonusIds.filter((id) => targetBonuses.has(id));
    set({
      historyPast: appendHistoryEntry(st.historyPast, before, `Pack: ${packId === 'plan2013' ? '2013' : '4th Draft'}`),
      historyFuture: [],
      packId,
      activeBonusIds: filteredBonuses,
    });
    get().runEvaluate();
  },

  setBuildingTypeId: (buildingTypeId) => {
    const st = get();
    if (st.buildingTypeId === buildingTypeId) return;
    const before = cloneSnapshotFromState(st);
    set({
      historyPast: appendHistoryEntry(st.historyPast, before, `Type: ${buildingTypeId}`),
      historyFuture: [],
      buildingTypeId,
    });
    get().runEvaluate();
  },

  toggleBonus: (bonusId) => {
    const st = get();
    const before = cloneSnapshotFromState(st);
    const cur = st.activeBonusIds;
    const next = cur.includes(bonusId)
      ? cur.filter((id) => id !== bonusId)
      : [...cur, bonusId];
    set({
      historyPast: appendHistoryEntry(st.historyPast, before, 'Toggle FAR bonus'),
      historyFuture: [],
      activeBonusIds: next,
    });
    get().runEvaluate();
  },

  setParkingStrategy: (parkingStrategy) => {
    const st = get();
    if (st.parkingStrategy === parkingStrategy) return;
    const before = cloneSnapshotFromState(st);
    set({
      historyPast: appendHistoryEntry(st.historyPast, before, `Parking: ${parkingStrategy}`),
      historyFuture: [],
      parkingStrategy,
    });
    get().runEvaluate();
  },

  setSetbackBandMode: (setbackBandMode) => {
    const st = get();
    if (st.setbackBandMode === setbackBandMode) return;
    const before = cloneSnapshotFromState(st);
    set({
      historyPast: appendHistoryEntry(st.historyPast, before, `Setback mode: ${setbackBandMode}`),
      historyFuture: [],
      setbackBandMode,
    });
    get().runEvaluate();
  },

  updateAssumptions: (patch, opts) => {
    const st = get();
    const before = cloneSnapshotFromState(st);
    set({
      historyPast: appendHistoryEntry(
        st.historyPast,
        before,
        'Update assumption',
        opts?.coalesceKey
      ),
      historyFuture: [],
      assumptionOverrides: { ...st.assumptionOverrides, ...patch },
    });
    get().runEvaluate();
  },

  resetAssumptions: () => {
    const st = get();
    if (Object.keys(st.assumptionOverrides).length === 0) return;
    const before = cloneSnapshotFromState(st);
    set({
      historyPast: appendHistoryEntry(st.historyPast, before, 'Reset assumptions'),
      historyFuture: [],
      assumptionOverrides: {},
    });
    get().runEvaluate();
  },

  captureSnapshot: () => cloneSnapshotFromState(get()),

  recordHistoryFromSnapshot: (before, label, coalesceKey) => {
    const st = get();
    const current = cloneSnapshotFromState(st);
    if (snapshotsEqual(before, current)) return;
    set({
      historyPast: appendHistoryEntry(st.historyPast, before, label, coalesceKey),
      historyFuture: [],
    });
  },

  showToast: (msg) => {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toastMessage: msg });
    toastTimer = setTimeout(() => {
      if (get().toastMessage === msg) set({ toastMessage: null });
    }, 1700);
  },

  dismissToast: () => {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toastMessage: null });
  },

  registerDrawHandlers: (drawVertexUndoHandler, cancelDrawHandler) => {
    set({ drawVertexUndoHandler, cancelDrawHandler });
  },

  undo: () => {
    const st = get();
    if (st.historyPast.length === 0) return false;
    const entry = st.historyPast[st.historyPast.length - 1];
    const current = cloneSnapshotFromState(st);
    const nextPast = st.historyPast.slice(0, -1);
    const nextFuture = [
      ...st.historyFuture,
      { snapshot: current, label: entry.label, timestampMs: Date.now() },
    ].slice(-HISTORY_LIMIT);

    const restored = entry.snapshot;
    const emptyPlot = restored.plotRingLngLat.length < 3;
    if (emptyPlot) cancelPendingEvaluation();
    const roadsFC = st.siteData?.roads ?? null;
    const auditedEdges = auditEdgeRoadAdjacency(restored.plotRingLngLat, restored.edges, roadsFC);

    set({
      historyPast: nextPast,
      historyFuture: nextFuture,
      queuedPresetId: null,
      plotRingLngLat: normalizePlotRingCcw(restored.plotRingLngLat),
      edges: auditedEdges,
      activePresetId: restored.activePresetId,
      packId: restored.packId,
      buildingTypeId: restored.buildingTypeId,
      activeBonusIds: [...restored.activeBonusIds],
      parkingStrategy: restored.parkingStrategy,
      setbackBandMode: restored.setbackBandMode,
      assumptionOverrides: { ...restored.assumptionOverrides },
      drawMode: emptyPlot ? 'polygon' : 'select',
      plotSyncCounter: st.plotSyncCounter + 1,
      selectedEdgeIndex:
        st.selectedEdgeIndex !== null && st.selectedEdgeIndex < auditedEdges.length
          ? st.selectedEdgeIndex
          : null,
      ...(emptyPlot
        ? { result: null, computing: false, clearCounter: st.clearCounter + 1 }
        : {}),
    });
    if (!emptyPlot) get().runEvaluate();
    get().showToast(`Undid: ${entry.label}`);
    return true;
  },

  redo: () => {
    const st = get();
    if (st.historyFuture.length === 0) return false;
    const entry = st.historyFuture[st.historyFuture.length - 1];
    const current = cloneSnapshotFromState(st);
    const nextFuture = st.historyFuture.slice(0, -1);
    const nextPast = appendHistoryEntry(st.historyPast, current, entry.label);

    const restored = entry.snapshot;
    const emptyPlot = restored.plotRingLngLat.length < 3;
    if (emptyPlot) cancelPendingEvaluation();
    const roadsFC = st.siteData?.roads ?? null;
    const auditedEdges = auditEdgeRoadAdjacency(restored.plotRingLngLat, restored.edges, roadsFC);

    set({
      historyPast: nextPast,
      historyFuture: nextFuture,
      queuedPresetId: null,
      plotRingLngLat: normalizePlotRingCcw(restored.plotRingLngLat),
      edges: auditedEdges,
      activePresetId: restored.activePresetId,
      packId: restored.packId,
      buildingTypeId: restored.buildingTypeId,
      activeBonusIds: [...restored.activeBonusIds],
      parkingStrategy: restored.parkingStrategy,
      setbackBandMode: restored.setbackBandMode,
      assumptionOverrides: { ...restored.assumptionOverrides },
      drawMode: emptyPlot ? 'polygon' : 'select',
      plotSyncCounter: st.plotSyncCounter + 1,
      selectedEdgeIndex:
        st.selectedEdgeIndex !== null && st.selectedEdgeIndex < auditedEdges.length
          ? st.selectedEdgeIndex
          : null,
      ...(emptyPlot
        ? { result: null, computing: false, clearCounter: st.clearCounter + 1 }
        : {}),
    });
    if (!emptyPlot) get().runEvaluate();
    get().showToast(`Redid: ${entry.label}`);
    return true;
  },

  setSelectedConceptId: (selectedConceptId) => set({ selectedConceptId }),
  setInspectorTab: (inspectorTab) => set({ inspectorTab }),
  setSheetSnap: (snap) =>
    set({
      sheetSnap: typeof snap === 'function' ? snap(get().sheetSnap) : snap,
    }),

  toggleGhostLayer: (key) => {
    const st = get();
    const nextVal = !st.ghostVisibility[key];
    const nextLayers =
      key === 'contextBuildings'
        ? { ...st.dataLayers, buildings: { ...st.dataLayers.buildings, visible: nextVal } }
        : st.dataLayers;
    if (key === 'contextBuildings') saveSessionDataLayers(nextLayers);
    set({
      ghostVisibility: {
        ...st.ghostVisibility,
        [key]: nextVal,
      },
      dataLayers: nextLayers,
    });
  },

  updateDataLayer: (key, patch) => {
    const st = get();
    const nextLayer = {
      ...st.dataLayers[key],
      ...patch,
    };
    const nextLayers: MapDataLayersState = {
      ...st.dataLayers,
      [key]: nextLayer,
    };
    saveSessionDataLayers(nextLayers);
    set({
      dataLayers: nextLayers,
      ...(key === 'buildings' && patch.visible !== undefined
        ? {
            ghostVisibility: {
              ...st.ghostVisibility,
              contextBuildings: patch.visible,
            },
          }
        : {}),
    });
  },

  setShadowsEnabled: (shadows) => {
    const st = get();
    const nextLayers = { ...st.dataLayers, shadows };
    saveSessionDataLayers(nextLayers);
    set({ dataLayers: nextLayers });
  },

  setPerformanceMode: (performanceMode) => {
    const st = get();
    const nextLayers = { ...st.dataLayers, performanceMode };
    saveSessionDataLayers(nextLayers);
    set({
      dataLayers: nextLayers,
      fpsDroppedLowPower: performanceMode === 'quality' ? false : st.fpsDroppedLowPower,
      resolvedLowPower: computeResolvedLowPower(
        performanceMode,
        detectAutoLowPower(),
        performanceMode === 'quality' ? false : st.fpsDroppedLowPower
      ),
    });
  },

  reportFpsDrop: () => {
    const st = get();
    if (st.fpsDroppedLowPower || st.dataLayers.performanceMode !== 'auto') return;
    set({
      fpsDroppedLowPower: true,
      resolvedLowPower: true,
    });
  },

  setSunAzimuthDeg: (deg) => set({ sunAzimuthDeg: ((deg % 360) + 360) % 360 }),
  toggleDataQuality: () => set({ showDataQuality: !get().showDataQuality }),
  toggleAssumptionsPanel: () => set({ showAssumptionsPanel: !get().showAssumptionsPanel }),
  togglePrintSummary: () => set({ showPrintSummary: !get().showPrintSummary }),

  runEvaluate: () => {
    const state = get();
    if (state.plotRingLngLat.length < 3) {
      set({ result: null, computing: false });
      return;
    }

    set({ computing: true, computeError: null });
    scheduleEvaluation(
      buildFeasibilityInput(state),
      (result) => {
        if (get().plotRingLngLat.length < 3) return;
        // Fallback if Concept C was selected on a plot that no longer qualifies
        const curSel = get().selectedConceptId;
        const cAvail = result.concepts.some((c) => c.id === curSel && c.available);
        const nextSel =
          curSel === 'envelope' || cAvail
            ? curSel
            : (result.concepts.find((c) => c.available)?.id ?? 'envelope');

        set({ result, computing: false, computeError: null, selectedConceptId: nextSel });
        const selEdgeIdx = get().selectedEdgeIndex;
        const selEdge = selEdgeIdx !== null ? get().edges.find((e) => e.index === selEdgeIdx) : undefined;
        if (selEdgeIdx !== null && selEdge?.role === 'road') {
          set({ sensitivityLoading: true });
          void runRoadSensitivityWorker(buildFeasibilityInput(get()), selEdgeIdx).then(
            (rows) => {
              if (get().selectedEdgeIndex === selEdgeIdx) {
                set({ sensitivityRows: rows, sensitivityLoading: false });
              }
            },
            () => set({ sensitivityLoading: false })
          );
        } else if (selEdgeIdx !== null) {
          set({ sensitivityRows: [], sensitivityLoading: false });
        }
      },
      (err) => {
        set({ computing: false, computeError: err.message });
      }
    );
  },
}));

export type { GhostStage };
