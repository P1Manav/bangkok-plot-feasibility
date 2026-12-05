import { create } from 'zustand';
import type { FeatureCollection, LineString, Point, Polygon } from 'geojson';
import type {
  EdgeRole,
  FeasibilityInput,
  FeasibilityResult,
  GhostStage,
  LngLatRing,
  ParkingStrategy,
  PlotEdgeInput,
  RoadWidthSensitivityRow,
  RulesPack,
} from '../engine';
import plan2013Raw from '../../rules/plan2013.json';
import plan4thRaw from '../../rules/plan4thDraft.json';
import plan4thWestRaw from '../../rules/plan4thDraftWest.json';
import { runRoadSensitivityWorker, scheduleEvaluation } from '../worker/client';
import {
  findNearestRoadEdgeMatch,
  normalizePlotRingCcw,
  prefillEdgesFromOsm,
} from '../utils/osmRoadPrefill';
import { PLOT_PRESETS } from '../utils/presets';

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

export interface DataQualityMeta {
  google25dSnapshotDate: string;
  totalBuildings: number;
  osmVsGoogleDisagreementsOver30PctCount: number;
  osmVsGoogleDisagreements: OsmGoogleDisagreement[];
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
export type SelectedConceptId = 'A' | 'B' | 'C' | 'envelope';
export type InspectorTab = 'checklist' | 'floors' | 'edges' | 'rules';

export interface GhostVisibility {
  plot: boolean;
  setbacks: boolean;
  height_plane: boolean;
  caps: boolean;
  far_mass: boolean;
  concept: boolean;
  contextBuildings: boolean;
}

interface AppState {
  siteData: SiteContextData | null;
  siteLoading: boolean;
  siteError: string | null;

  theme: 'light' | 'dark';
  drawMode: DrawMode;
  activePresetId: string | null;
  plotRingLngLat: LngLatRing;
  edges: PlotEdgeInput[];
  selectedEdgeIndex: number | null;

  buildingTypeId: string;
  packId: ActivePackId;
  activeBonusIds: string[];
  parkingStrategy: ParkingStrategy;
  selectedConceptId: SelectedConceptId;
  inspectorTab: InspectorTab;
  ghostVisibility: GhostVisibility;
  sunAzimuthDeg: number;
  showDataQuality: boolean;

  computing: boolean;
  computeError: string | null;
  result: FeasibilityResult | null;
  sensitivityRows: RoadWidthSensitivityRow[];
  sensitivityLoading: boolean;

  loadSiteData: () => Promise<void>;
  setTheme: (theme: 'light' | 'dark') => void;
  setDrawMode: (mode: DrawMode) => void;
  applyPreset: (presetId: string) => void;
  updatePlotFromDraw: (ring: LngLatRing, preserveEdgesIfSameCount?: boolean) => void;
  clearPlot: () => void;
  selectEdge: (index: number | null) => void;
  updateEdge: (index: number, patch: Partial<Pick<PlotEdgeInput, 'role' | 'roadWidthM'>>) => void;
  markNearestEdgeAsRoad: () => void;
  setPackId: (packId: ActivePackId) => void;
  setBuildingTypeId: (id: string) => void;
  toggleBonus: (bonusId: string) => void;
  setParkingStrategy: (strategy: ParkingStrategy) => void;
  setSelectedConceptId: (id: SelectedConceptId) => void;
  setInspectorTab: (tab: InspectorTab) => void;
  toggleGhostLayer: (key: keyof GhostVisibility) => void;
  setSunAzimuthDeg: (deg: number) => void;
  toggleDataQuality: () => void;
  runEvaluate: () => void;
}

const initialPreset = PLOT_PRESETS[0];

function buildFeasibilityInput(state: AppState): FeasibilityInput {
  return {
    plotRingLngLat: state.plotRingLngLat,
    edges: state.edges,
    buildingTypeId: state.buildingTypeId,
    rulesPack: RULES_PACKS[state.packId],
    rulesPackWest: RULES_PACKS.plan4thDraftWest,
    activeBonusIds: state.activeBonusIds,
    parkingStrategy: state.parkingStrategy,
    stationsLngLat:
      state.siteData?.stations.features.map(
        (f) => f.geometry.coordinates as [number, number]
      ) ?? [],
    zoneFeatures: state.siteData?.zones.features ?? [],
  };
}

export const useAppStore = create<AppState>((set, get) => ({
  siteData: null,
  siteLoading: true,
  siteError: null,

  theme: 'light',
  drawMode: 'select',
  activePresetId: initialPreset.id,
  plotRingLngLat: normalizePlotRingCcw(initialPreset.ring),
  edges: initialPreset.edges,
  selectedEdgeIndex: null,

  buildingTypeId: 'condo',
  packId: 'plan2013',
  activeBonusIds: [],
  parkingStrategy: 'basement',
  selectedConceptId: 'B',
  inspectorTab: 'checklist',
  ghostVisibility: {
    plot: false,
    setbacks: false,
    height_plane: false,
    caps: false,
    far_mass: true,
    concept: true,
    contextBuildings: true,
  },
  sunAzimuthDeg: 135,
  showDataQuality: false,

  computing: false,
  computeError: null,
  result: null,
  sensitivityRows: [],
  sensitivityLoading: false,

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
      set({
        siteData: { buildings, roads, landuse, stations, zones, qualityMeta },
        siteLoading: false,
      });
      get().runEvaluate();
    } catch (err) {
      set({
        siteLoading: false,
        siteError: err instanceof Error ? err.message : 'Failed to load site data.',
      });
    }
  },

  setTheme: (theme) => {
    document.documentElement.setAttribute('data-theme', theme);
    set({ theme });
  },

  setDrawMode: (drawMode) => set({ drawMode }),

  applyPreset: (presetId) => {
    const preset = PLOT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    set({
      activePresetId: preset.id,
      drawMode: 'select',
      plotRingLngLat: normalizePlotRingCcw(preset.ring),
      edges: preset.edges,
      selectedEdgeIndex: null,
      selectedConceptId: 'B',
    });
    get().runEvaluate();
  },

  updatePlotFromDraw: (ring, preserveEdgesIfSameCount = true) => {
    const normalized = normalizePlotRingCcw(ring);
    if (normalized.length < 3) {
      set({ plotRingLngLat: [], edges: [], result: null, activePresetId: null });
      return;
    }
    const prevEdges = get().edges;
    const roadsFC = get().siteData?.roads ?? null;
    const nextEdges =
      preserveEdgesIfSameCount && prevEdges.length === normalized.length
        ? prevEdges
        : prefillEdgesFromOsm(normalized, roadsFC);

    set({
      activePresetId: null,
      plotRingLngLat: normalized,
      edges: nextEdges,
      selectedEdgeIndex:
        get().selectedEdgeIndex !== null && get().selectedEdgeIndex! < nextEdges.length
          ? get().selectedEdgeIndex
          : null,
    });
    get().runEvaluate();
  },

  clearPlot: () => {
    set({
      activePresetId: null,
      plotRingLngLat: [],
      edges: [],
      selectedEdgeIndex: null,
      result: null,
      sensitivityRows: [],
      drawMode: 'polygon',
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

  updateEdge: (index, patch) => {
    const edges = get().edges.map((e) => {
      if (e.index !== index) return e;
      const role: EdgeRole = patch.role ?? e.role;
      const roadWidthM =
        role === 'road'
          ? Math.max(2, Math.min(60, patch.roadWidthM ?? (e.roadWidthM > 0 ? e.roadWidthM : 8)))
          : 0;
      return {
        ...e,
        role,
        roadWidthM,
        osmEstimated: patch.roadWidthM !== undefined ? false : e.osmEstimated,
        widthSource: patch.roadWidthM !== undefined ? 'user_survey' : e.widthSource,
        widthSourceNote: patch.roadWidthM !== undefined ? 'Overridden by user in Edge Editor' : e.widthSourceNote,
      };
    });
    set({ edges });
    get().runEvaluate();
  },

  markNearestEdgeAsRoad: () => {
    const state = get();
    if (state.plotRingLngLat.length < 3) return;
    const match = findNearestRoadEdgeMatch(state.plotRingLngLat, state.siteData?.roads ?? null);
    const existing =
      state.edges.length === state.plotRingLngLat.length
        ? state.edges
        : state.plotRingLngLat.map((_, idx) => ({
            index: idx,
            role: 'neighbour' as const,
            roadWidthM: 0,
          }));
    const edges = existing.map((e) => (e.index === match.index ? match : e));
    set({ edges, selectedEdgeIndex: match.index });
    get().runEvaluate();
  },

  setPackId: (packId) => {
    // Filter active bonuses to ones existing in the target pack
    const targetBonuses = new Set(RULES_PACKS[packId].bonuses.map((b) => b.id));
    const filteredBonuses = get().activeBonusIds.filter((id) => targetBonuses.has(id));
    set({ packId, activeBonusIds: filteredBonuses });
    get().runEvaluate();
  },

  setBuildingTypeId: (buildingTypeId) => {
    set({ buildingTypeId });
    get().runEvaluate();
  },

  toggleBonus: (bonusId) => {
    const cur = get().activeBonusIds;
    const next = cur.includes(bonusId)
      ? cur.filter((id) => id !== bonusId)
      : [...cur, bonusId];
    set({ activeBonusIds: next });
    get().runEvaluate();
  },

  setParkingStrategy: (parkingStrategy) => {
    set({ parkingStrategy });
    get().runEvaluate();
  },

  setSelectedConceptId: (selectedConceptId) => set({ selectedConceptId }),
  setInspectorTab: (inspectorTab) => set({ inspectorTab }),

  toggleGhostLayer: (key) => {
    set({
      ghostVisibility: {
        ...get().ghostVisibility,
        [key]: !get().ghostVisibility[key],
      },
    });
  },

  setSunAzimuthDeg: (deg) => set({ sunAzimuthDeg: ((deg % 360) + 360) % 360 }),
  toggleDataQuality: () => set({ showDataQuality: !get().showDataQuality }),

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
