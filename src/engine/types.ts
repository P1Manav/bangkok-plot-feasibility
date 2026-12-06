import type { Feature, Polygon } from 'geojson';

export type VerificationStatus = 'verified' | 'unverified' | 'assumption';
export type QuoteMatchTier = 'strict' | 'lenient';
export type EdgeRole = 'road' | 'neighbour';
export type GhostStage = 'plot' | 'setbacks' | 'height_plane' | 'caps' | 'far_mass';
export type ParkingStrategy = 'basement' | 'podium';
export type SetbackRegime = 'low_rise_9m' | 'mid_rise_23m' | 'high_rise_xl_6m';
export type SetbackBandMode = 'whole_building' | 'per_wall';

export interface RuleSource {
  document: string;
  clause: string;
  urlOrPage: string;
}

export interface RuleEntry<T = number | boolean | string | null> {
  id: string;
  label: string;
  value: T;
  unit: string;
  source: RuleSource;
  status: VerificationStatus;
  matchTier?: QuoteMatchTier;
  supportType?: 'explicit' | 'inferred';
  keywordsInExcerpt?: string[];
  thaiExcerpt?: string;
  notes?: string;
}

export interface BonusRule extends RuleEntry<number> {
  category: 'public_benefit' | 'tod' | 'tdr';
  applicableToCondo: boolean;
  requiresTransitProximityM: number | null;
  condition?: string;
}

export interface BuildingTypeGates {
  tier1MaxGfaSqm?: number;
  tier1RoadOrTransitPass?: { minRoadWidthM: number; transitRadiusM: number; clause: string; status: VerificationStatus };
  tier2MaxGfaSqm?: number;
  tier2RoadOrTransitPass?: { minRoadWidthM: number; transitRadiusM: number; clause: string; status: VerificationStatus };
  commercialMidMaxGfaSqm?: number;
  commercialMidRoadOrTransit?: { minRoadWidthM: number; transitRadiusM: number; clause: string; status: VerificationStatus };
  maxRoomsWithoutGate?: number;
  maxZoneAllowedGfaSqm?: number | null;
  maxZoneClause?: string;
}

export interface BuildingTypeConfig {
  id: string;
  label: string;
  thaiLegalTerm: string;
  allowedInZone: boolean;
  farApplies: boolean;
  osrApplies: boolean;
  bcaMinOpenSpacePlotPercent: RuleEntry<number>;
  floorToFloorMeters: RuleEntry<number>;
  podiumFloorToFloorMeters: RuleEntry<number>;
  parkingSqmPerSpace: RuleEntry<number>;
  parkingPerRoomsThreshold?: RuleEntry<number>;
  avgUnitOrKeySizeSqm?: RuleEntry<number>;
  efficiencyRatio: RuleEntry<number>;
  coreAreaRatio: RuleEntry<number>;
  eligibleBonusIds?: string[];
  gates: BuildingTypeGates;
}

export interface RulesPack {
  schemaVersion: string;
  packId: 'plan2013' | 'plan4thDraft' | 'plan4thDraftWest';
  name: string;
  legalStatus: 'enacted' | 'draft';
  effectiveYearBE: number;
  draftStatusTimeline?: string;
  zone: {
    code: string;
    category: string;
    colorName: string;
    colorHex: string;
    district: string;
    studyCorridor: string;
    boundarySummary: string;
    source: RuleSource;
  };
  buildingTypes: BuildingTypeConfig[];
  rules: {
    farBase: RuleEntry<number>;
    bcaMaxFarCap: RuleEntry<number>;
    osrMinPercent: RuleEntry<number>;
    osrDenominator: RuleEntry<string>;
    osrPermeableMinPercent: RuleEntry<number>;
    osrTreePlantingMinPercent?: RuleEntry<number>;
    bcaOpenSpaceMinPercentGeneral: RuleEntry<number>;
    bcaOpenSpaceMinPercentHighRise: RuleEntry<number>;
    highRiseHeightThresholdM: RuleEntry<number>;
    extraLargeGfaThresholdSqm: RuleEntry<number>;
    highRiseUnder30000MinRoadWidthM: RuleEntry<number>;
    highRiseOver30000MinRoadWidthM: RuleEntry<number>;
    highRiseMinFrontageAndAccessM: RuleEntry<number>;
    highRisePerimeterFireRoadM: RuleEntry<number>;
    condoOver10000MinRoadWidthM: RuleEntry<number>;
    condoOver10000TransitRadiusM: RuleEntry<number>;
    condoOver10000InterchangeRadiusM?: RuleEntry<number>;
    roadSetbackUnder6mRoadLowM: RuleEntry<number>;
    roadSetbackUnder10mRoadTallCenterlineM: RuleEntry<number>;
    roadSetback10to20mRoadFraction: RuleEntry<number>;
    roadSetbackOver20mRoadM: RuleEntry<number>;
    neighbourSetbackUpTo9mM: RuleEntry<number>;
    neighbourSetback9to23mM: RuleEntry<number>;
    highRiseAllSidesSetbackM: RuleEntry<number>;
    heightPlaneSlopeFactor: RuleEntry<number>;
    cornerUnequalRoadMaxNarrowLengthM: RuleEntry<number>;
    unequalFlankingMaxDistanceM: RuleEntry<number>;
    bonusPublicBenefitCapPercent: RuleEntry<number>;
    bonusCombinedTotalCapPercent: RuleEntry<number>;
    parkingUnitThresholdSqm: RuleEntry<number>;
    parkingLargeBuildingRatioSqm: RuleEntry<number>;
    podiumParkingCountsTowardFar: RuleEntry<boolean>;
    basementParkingCountsTowardFar: RuleEntry<boolean>;
    parkingSpaceAreaAllowanceSqm: RuleEntry<number>;
    setbackBandGovernsByWholeBuilding: RuleEntry<boolean>;
    assumedAvgCondoUnitSizeSqm?: RuleEntry<number>;
    minPlotAreaSqm?: RuleEntry<number>;
    warnLargePlotAreaSqm?: RuleEntry<number>;
    maxPlotAreaSqm?: RuleEntry<number>;
    minAverageWidthM?: RuleEntry<number>;
    maxBasementParkingLevels?: RuleEntry<number>;
    maxPodiumParkingFloors?: RuleEntry<number>;
    [key: string]: RuleEntry | undefined;
  };
  bonuses: BonusRule[];
}

export interface PlotEdgeInput {
  index: number;
  role: EdgeRole;
  roadWidthM: number;
  roadName?: string;
  osmEstimated?: boolean;
  confirmedWidth?: boolean;
  widthSource?: string;
  widthSourceNote?: string;
  notAdjacentToMappedRoad?: boolean;
  nearestMappedRoadDistanceM?: number;
}

export interface ResolvedEdgeInfo extends PlotEdgeInput {
  lengthM: number;
  startLngLat: [number, number];
  endLngLat: [number, number];
  midLngLat: [number, number];
  startUtm: [number, number];
  endUtm: [number, number];
  inwardNormalUtm: [number, number];
  setbackLowRiseM: number;
  setbackMidRiseM: number;
  setbackHighRiseM: number;
}

export interface AssumptionOverrides {
  avgCondoUnitSizeSqm?: number;
  floorToFloorMeters?: number;
  podiumFloorToFloorMeters?: number;
  parkingSpaceAreaAllowanceSqm?: number;
  maxBasementParkingLevels?: number;
  basementParkingCountsTowardFar?: boolean;
}

export interface AssumptionWarning {
  field: keyof AssumptionOverrides | string;
  label: string;
  inputValue: string | number;
  appliedValue: number;
  reason: string;
}

export interface FeasibilityInput {
  plotRingLngLat: [number, number][];
  edges?: PlotEdgeInput[];
  buildingTypeId: string;
  rulesPack: RulesPack;
  rulesPackWest?: RulesPack;
  activeBonusIds: string[];
  parkingStrategy?: ParkingStrategy;
  setbackBandMode?: SetbackBandMode;
  assumptionOverrides?: AssumptionOverrides;
  stationsLngLat?: [number, number][];
  zoneFeatures?: Feature<Polygon>[];
}

export interface ConstraintAttribution {
  ruleId: string;
  label: string;
  clause: string;
  document: string;
  status: VerificationStatus;
  matchTier?: QuoteMatchTier;
  sourceNote?: string;
  valueSummary?: string;
  effectSummary: string;
}

export type UtmRing = [number, number][];
export type UtmPolygon = UtmRing[]; // [outer, ...holes]
export type LngLatRing = [number, number][];
export type LngLatPolygon = LngLatRing[];

export type FloorUseType = 'Parking' | 'Retail / Podium' | 'Residential' | 'Office' | 'Hotel';

export interface FloorSlice {
  floorNumber: number;
  minHeightM: number;
  heightM: number;
  footprintAreaSqm: number;
  cumulativeAreaSqm: number;
  useType?: FloorUseType;
  netUsableAreaSqm?: number;
  coreAreaSqm?: number;
  estimatedUnitsOrKeys?: number;
  polygonsLngLat: LngLatPolygon[];
  polygonsUtm: UtmPolygon[];
}

export interface ChecklistItem {
  id: string;
  label: string;
  pass: boolean;
  actual: string;
  limit: string;
  reason: string;
  fixHint?: string;
  ruleId: string;
  clause: string;
  status: VerificationStatus;
  matchTier?: QuoteMatchTier;
}

export interface ConceptDesign {
  id: 'A' | 'B' | 'C' | 'D';
  name: string;
  subtitle: string;
  available: boolean;
  unavailableReason?: string;
  slices: FloorSlice[];
  totalGfaSqm: number;
  farTotalGfaSqm: number;
  basementGfaCountedSqm: number;
  podiumParkingGfaExcludedSqm: number;
  gfaUtilizationPercent: number;
  farUtilizationPercent: number;
  utilizationLimitingReason: string;
  netSaleableAreaSqm: number;
  coreAreaSqm: number;
  estimatedUnitCount: number;
  groundFootprintAreaSqm: number;
  maxHeightM: number;
  floorCount: number;
  farUsed: number;
  openSpaceSqm: number;
  osrActualPercent: number;
  openSpacePlotPercent: number;
  parkingStrategy: ParkingStrategy;
  parkingSpacesRequired: number;
  parkingSpacesProvided: number;
  parkingFloorsCount: number;
  basementLevelsCount: number;
  parkingStrategiesTried?: string[];
  usedPodiumFallback?: boolean;
  infeasible: boolean;
  infeasibleReasons: string[];
  minEdgeClearanceM: number;
  worstSetbackEdgeIndex: number | null;
  checklist: ChecklistItem[];
  overallPass: boolean;
}

export interface GhostLayerData {
  stage: GhostStage;
  label: string;
  slices: FloorSlice[];
  constraints: ConstraintAttribution[];
}

export interface RoadWidthSensitivityRow {
  widthM: number;
  maxGfaSqm: number;
  achievableGfaSqm: number;
  maxHeightM: number;
  highRiseAllowed: boolean;
  over10000Allowed: boolean;
  setbackRegime: SetbackRegime;
  flippedGates: string[];
}

export interface FeasibilityResult {
  valid: boolean;
  errorMessage?: string;
  infeasible: boolean;
  infeasibleReasons: string[];
  infeasibleReason?: string;
  noRoadFrontage: boolean;
  dependsOnEstimatedRoadWidth: boolean;
  estimatedRoadEdgesAffecting: number[];
  validationWarnings: string[];
  assumptionWarnings: AssumptionWarning[];
  repairedFromSelfIntersection: boolean;
  outsideZone: boolean;
  straddlingZone: boolean;
  outsideVertexCount?: number;
  totalVertexCount?: number;
  activeZoneCode: string;
  plotAreaSqm: number;
  plotPerimeterM: number;
  plotPolygonLngLat: LngLatPolygon;
  nearestStationM: number | null;
  withinTransitRadius: boolean;
  edges: ResolvedEdgeInfo[];
  effectiveMaxRoadWidthM: number;
  baseFar: number;
  bonusFarPercent: number;
  effectiveFarCap: number;
  maxAllowedGfaSqm: number;
  effectiveHeightCapM: number;
  heightCapReason: string;
  highRiseAllowed: boolean;
  over10000Allowed: boolean;
  setbackRegimeUsed: SetbackRegime;
  setbackBandMode: SetbackBandMode;
  setbackConflictDelta?: {
    wholeMaxGfaSqm: number;
    perWallMaxGfaSqm: number;
    gfaDeltaSqm: number;
    wholeMaxHeightM: number;
    perWallMaxHeightM: number;
    heightDeltaM: number;
  };
  basementParkingCountsTowardFar: boolean;
  basementFarConflictDelta?: {
    countBasementGfaSqm: number;
    exemptBasementGfaSqm: number;
    gfaDeltaSqm: number;
    countBasementMaxHeightM: number;
    exemptBasementMaxHeightM: number;
    heightDeltaM: number;
  };
  bindingRoadConfidence: 'verified_bma' | 'user_confirmed' | 'estimated' | 'none';
  keyAssumptions: Array<{
    ruleId: string;
    label: string;
    valueSummary: string;
    status: VerificationStatus;
    clause: string;
    sourceNote: string;
  }>;
  ghostLayers: Record<GhostStage, GhostLayerData>;
  allowedEnvelopeSlices: FloorSlice[];
  envelopeMaxHeightM: number;
  envelopeCappedGfaSqm: number;
  concepts: ConceptDesign[];
  appliedRules: ConstraintAttribution[];
  computeTimeMs: number;
}
