import type {
  ConstraintAttribution,
  FloorSlice,
  GhostLayerData,
  GhostStage,
  ResolvedEdgeInfo,
  RulesPack,
  SetbackRegime,
  UtmPolygon,
  UtmRing,
} from './types';
import {
  differenceUtm,
  intersectUtm,
  makeEdgeCapsuleUtm,
  makeInwardHalfSpaceStripUtm,
  trimPolygonsToTargetArea,
  unionUtm,
} from './polygonOps';
import { polygonsAreaUtm, polygonsUtmToLngLat, signedAreaUtm } from './projection';
import {
  computeNeighbourSetback,
  computeRoadSetbackForWidth,
  type ResolvedRegulationContext,
} from './rulesResolver';

export interface EnvelopeComputation {
  highRiseRegimeActive: boolean;
  setbackRegimeUsed: SetbackRegime;
  ghostLayers: Record<GhostStage, GhostLayerData>;
  allowedEnvelopeSlices: FloorSlice[];
  envelopeMaxHeightM: number;
  envelopeCappedGfaSqm: number;
}

function segmentDistanceSq(
  p1: [number, number],
  p2: [number, number],
  q1: [number, number],
  q2: [number, number]
): number {
  const pts: Array<[[number, number], [number, number], [number, number]]> = [
    [p1, q1, q2],
    [p2, q1, q2],
    [q1, p1, p2],
    [q2, p1, p2],
  ];
  let best = Infinity;
  for (const [p, a, b] of pts) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lenSq = dx * dx + dy * dy;
    const t =
      lenSq > 1e-9
        ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq))
        : 0;
    const d = (p[0] - (a[0] + t * dx)) ** 2 + (p[1] - (a[1] + t * dy)) ** 2;
    if (d < best) best = d;
  }
  return best;
}

function makeCornerRunBoxUtm(
  cornerPt: [number, number],
  alongUnit: [number, number],
  inwardNormal: [number, number],
  runLimitM: number
): UtmPolygon {
  const backAlong = -4;
  const fwdAlong = runLimitM;
  const outNormal = -250;
  const inNormal = 1200;

  const pt = (s: number, n: number): [number, number] => [
    cornerPt[0] + alongUnit[0] * s + inwardNormal[0] * n,
    cornerPt[1] + alongUnit[1] * s + inwardNormal[1] * n,
  ];

  let ring: UtmRing = [
    pt(backAlong, outNormal),
    pt(fwdAlong, outNormal),
    pt(fwdAlong, inNormal),
    pt(backAlong, inNormal),
  ];
  if (signedAreaUtm(ring) < 0) ring = ring.reverse();
  return [ring];
}

function findSharedCornerVertex(
  narrow: ResolvedEdgeInfo,
  wide: ResolvedEdgeInfo
): { corner: [number, number]; awayEnd: [number, number] } | null {
  const corners: Array<[[number, number], [number, number], [number, number]]> = [
    [narrow.startUtm, narrow.endUtm, wide.startUtm],
    [narrow.startUtm, narrow.endUtm, wide.endUtm],
    [narrow.endUtm, narrow.startUtm, wide.startUtm],
    [narrow.endUtm, narrow.startUtm, wide.endUtm],
  ];
  let bestDist = Infinity;
  let best: { corner: [number, number]; awayEnd: [number, number] } | null = null;
  for (const [nCorner, nAway, wPt] of corners) {
    const d = Math.hypot(nCorner[0] - wPt[0], nCorner[1] - wPt[1]);
    if (d <= 0.5 && d < bestDist) {
      bestDist = d;
      best = { corner: nCorner, awayEnd: nAway };
    }
  }
  return best;
}

/**
 * Computes perimeter setback footprint inside `plotPoly` using the governing whole-building height band
 * (1.1: unified across envelope & checklist under conservative MR 55 Cl. 50 / MR 33 Cl. 4 reading).
 */
export function applySetbacksAtHeight(
  plotPoly: UtmPolygon[],
  edges: ResolvedEdgeInfo[],
  regimeBandHeightM: number,
  useHighRiseAllSides: boolean,
  pack: RulesPack
): UtmPolygon[] {
  const r = pack.rules;
  let current = plotPoly;
  for (const edge of edges) {
    let setback = 0;
    if (useHighRiseAllSides) {
      setback = r.highRiseAllSidesSetbackM.value;
    } else if (edge.role === 'road') {
      setback = computeRoadSetbackForWidth(edge.roadWidthM, regimeBandHeightM, pack);
    } else {
      setback = computeNeighbourSetback(regimeBandHeightM, pack);
    }
    if (setback > 0.01) {
      const capsule = makeEdgeCapsuleUtm(edge.startUtm, edge.endUtm, setback);
      current = differenceUtm(current, capsule);
      if (current.length === 0) return [];
    }
  }
  return current;
}

/**
 * Applies MR 55 Clause 44 height plane (and Clauses 45/46 unequal corner/flanking rules)
 * at slice elevation `heightM`. Uses Euclidean segment capsule union half-space strip so concave
 * star bays behind an edge's extended line cannot breach `h <= 2*(d + w)`.
 */
export function applyHeightPlaneAtHeight(
  footprint: UtmPolygon[],
  edges: ResolvedEdgeInfo[],
  heightM: number,
  pack: RulesPack
): { polys: UtmPolygon[]; cornerClauseApplied: boolean } {
  if (footprint.length === 0) return { polys: [], cornerClauseApplied: false };
  const roadEdges = edges.filter((e) => e.role === 'road');
  if (roadEdges.length === 0) return { polys: footprint, cornerClauseApplied: false };

  const slope = pack.rules.heightPlaneSlopeFactor.value;
  const maxWidth = Math.max(...roadEdges.map((e) => e.roadWidthM));
  const cornerLimitM = pack.rules.cornerUnequalRoadMaxNarrowLengthM.value; // 60 m
  const flankLimitM = pack.rules.unequalFlankingMaxDistanceM.value; // 60 m

  let current = footprint;
  let cornerClauseApplied = false;

  for (const edge of roadEdges) {
    const depth = Math.max(0, heightM / slope - edge.roadWidthM);
    if (depth <= 0.01) continue;

    const capsule = makeEdgeCapsuleUtm(edge.startUtm, edge.endUtm, depth);
    const strip = makeInwardHalfSpaceStripUtm(
      edge.startUtm,
      edge.endUtm,
      edge.inwardNormalUtm,
      depth,
      1000
    );
    const blockedZone = strip ? unionUtm([strip, ...capsule]) : capsule;
    if (blockedZone.length === 0) continue;

    // Clauses 45/46 apply strictly relative to genuinely adjacent or flanking wider roads.
    const widerEdges = roadEdges.filter((w) => w.roadWidthM > edge.roadWidthM + 0.05);
    if (widerEdges.length > 0) {
      const exemptionZones: UtmPolygon[] = [];

      for (const wide of widerEdges) {
        // Clause 46 (Corner of two unequal roads): measure 60 m ALONG narrow edge from shared corner.
        const shared = findSharedCornerVertex(edge, wide);
        if (shared) {
          const dx = shared.awayEnd[0] - shared.corner[0];
          const dy = shared.awayEnd[1] - shared.corner[1];
          const len = Math.hypot(dx, dy);
          if (len > 1e-6) {
            const boxAlongNarrow = makeCornerRunBoxUtm(
              shared.corner,
              [dx / len, dy / len],
              edge.inwardNormalUtm,
              cornerLimitM
            );
            // Only waive narrow edge's plane where wider road's own plane permits this elevation
            const wideDepth = Math.max(0, heightM / slope - wide.roadWidthM);
            let zone: UtmPolygon[] = [boxAlongNarrow];
            if (wideDepth > 0.01) {
              const wideCap = makeEdgeCapsuleUtm(wide.startUtm, wide.endUtm, wideDepth);
              const wideStrip = makeInwardHalfSpaceStripUtm(
                wide.startUtm,
                wide.endUtm,
                wide.inwardNormalUtm,
                wideDepth,
                1000
              );
              const wideBlocked = wideStrip ? unionUtm([wideStrip, ...wideCap]) : wideCap;
              zone = differenceUtm(zone, wideBlocked);
            }
            if (zone.length > 0) {
              exemptionZones.push(...zone);
              cornerClauseApplied = true;
            }
          }
          continue;
        }

        // Clause 45 (Two unequal flanking roads): opposing normals + gap <= 60 m + span <= 60 m along wide edge
        const normalDot =
          edge.inwardNormalUtm[0] * wide.inwardNormalUtm[0] +
          edge.inwardNormalUtm[1] * wide.inwardNormalUtm[1];
        if (normalDot < -0.35) {
          const segDist = Math.sqrt(
            segmentDistanceSq(edge.startUtm, edge.endUtm, wide.startUtm, wide.endUtm)
          );
          if (segDist <= flankLimitM) {
            const wDx = wide.endUtm[0] - wide.startUtm[0];
            const wDy = wide.endUtm[1] - wide.startUtm[1];
            const wLen = Math.hypot(wDx, wDy);
            if (wLen > 1e-6) {
              const spanM = Math.min(flankLimitM, wLen);
              const uWide: [number, number] = [wDx / wLen, wDy / wLen];
              const wMid: [number, number] = [
                (wide.startUtm[0] + wide.endUtm[0]) * 0.5,
                (wide.startUtm[1] + wide.endUtm[1]) * 0.5,
              ];
              const halfSpan = spanM * 0.5;
              let flankBox: UtmRing = [
                [
                  wMid[0] - uWide[0] * halfSpan - wide.inwardNormalUtm[0] * 10,
                  wMid[1] - uWide[1] * halfSpan - wide.inwardNormalUtm[1] * 10,
                ],
                [
                  wMid[0] + uWide[0] * halfSpan - wide.inwardNormalUtm[0] * 10,
                  wMid[1] + uWide[1] * halfSpan - wide.inwardNormalUtm[1] * 10,
                ],
                [
                  wMid[0] + uWide[0] * halfSpan + wide.inwardNormalUtm[0] * (flankLimitM + 20),
                  wMid[1] + uWide[1] * halfSpan + wide.inwardNormalUtm[1] * (flankLimitM + 20),
                ],
                [
                  wMid[0] - uWide[0] * halfSpan + wide.inwardNormalUtm[0] * (flankLimitM + 20),
                  wMid[1] - uWide[1] * halfSpan + wide.inwardNormalUtm[1] * (flankLimitM + 20),
                ],
              ];
              if (signedAreaUtm(flankBox) < 0) flankBox = flankBox.reverse();
              const reachCap = makeEdgeCapsuleUtm(wide.startUtm, wide.endUtm, flankLimitM);
              let cappedFlank = intersectUtm([[flankBox]], reachCap);
              const wideDepth = Math.max(0, heightM / slope - wide.roadWidthM);
              if (cappedFlank.length > 0 && wideDepth > 0.01) {
                const wideCap = makeEdgeCapsuleUtm(wide.startUtm, wide.endUtm, wideDepth);
                const wideStrip = makeInwardHalfSpaceStripUtm(
                  wide.startUtm,
                  wide.endUtm,
                  wide.inwardNormalUtm,
                  wideDepth,
                  1000
                );
                const wideBlocked = wideStrip ? unionUtm([wideStrip, ...wideCap]) : wideCap;
                cappedFlank = differenceUtm(cappedFlank, wideBlocked);
              }
              if (cappedFlank.length > 0) {
                exemptionZones.push(...cappedFlank);
                cornerClauseApplied = true;
              }
            }
          }
        }
      }

      if (exemptionZones.length > 0) {
        const activeBlocked = differenceUtm(blockedZone, exemptionZones);
        if (activeBlocked.length > 0) {
          current = differenceUtm(current, activeBlocked);
        }
        if (current.length === 0) return { polys: [], cornerClauseApplied };
        continue;
      }
    }

    if (edge.roadWidthM <= maxWidth) {
      current = differenceUtm(current, blockedZone);
      if (current.length === 0) return { polys: [], cornerClauseApplied };
    }
  }

  return { polys: current, cornerClauseApplied };
}

function makeSlice(
  floorNumber: number,
  minHeightM: number,
  heightM: number,
  polysUtm: UtmPolygon[],
  prevCumulative: number
): FloorSlice {
  const area = Math.round(polygonsAreaUtm(polysUtm) * 100) / 100;
  return {
    floorNumber,
    minHeightM: Math.round(minHeightM * 100) / 100,
    heightM: Math.round(heightM * 100) / 100,
    footprintAreaSqm: area,
    cumulativeAreaSqm: Math.round((prevCumulative + area) * 100) / 100,
    polygonsUtm: polysUtm,
    polygonsLngLat: polygonsUtmToLngLat(polysUtm),
  };
}

interface RegimeEvalResult {
  regime: SetbackRegime;
  highRiseRegimeActive: boolean;
  valid: boolean;
  setbackBandHeightM: number;
  plotSlices: FloorSlice[];
  setbackSlices: FloorSlice[];
  heightPlaneSlices: FloorSlice[];
  capSlices: FloorSlice[];
  farSlices: FloorSlice[];
  totalFarGfa: number;
  maxHeightM: number;
  cornerClauseUsed: boolean;
}

function evaluateRegimeEnvelope(
  plotPoly: UtmPolygon[],
  ctx: ResolvedRegulationContext,
  pack: RulesPack,
  floorToFloorM: number,
  regime: SetbackRegime
): RegimeEvalResult {
  const maxHardFloors = 60;
  const r = pack.rules;
  const useHighRiseAllSides = regime === 'high_rise_xl_6m';
  const setbackBandHeightM =
    regime === 'high_rise_xl_6m' ? r.highRiseHeightThresholdM.value : regime === 'mid_rise_23m' ? 16.0 : 6.4;

  const regimeHeightCapM =
    regime === 'high_rise_xl_6m'
      ? ctx.effectiveHeightCapM
      : regime === 'mid_rise_23m'
        ? Math.min(ctx.effectiveHeightCapM, r.highRiseHeightThresholdM.value - 0.01)
        : Math.min(ctx.effectiveHeightCapM, 9.0);

  const regimeGfaCapSqm =
    regime === 'high_rise_xl_6m'
      ? ctx.maxAllowedGfaSqm
      : Math.min(ctx.maxAllowedGfaSqm, r.extraLargeGfaThresholdSqm.value - 0.1);

  const sbPolys = applySetbacksAtHeight(
    plotPoly,
    ctx.edges,
    setbackBandHeightM,
    useHighRiseAllSides,
    pack
  );

  if (sbPolys.length === 0 || polygonsAreaUtm(sbPolys) < 10) {
    return {
      regime,
      highRiseRegimeActive: useHighRiseAllSides,
      valid: false,
      setbackBandHeightM,
      plotSlices: [],
      setbackSlices: [],
      heightPlaneSlices: [],
      capSlices: [],
      farSlices: [],
      totalFarGfa: 0,
      maxHeightM: 0,
      cornerClauseUsed: false,
    };
  }

  const upperFloorH = floorToFloorM;
  const podiumFloorH = ctx.buildingCfg?.podiumFloorToFloorMeters?.value ?? upperFloorH;
  const podiumCapFloors =
    ctx.buildingCfg?.id === 'mixed_use'
      ? 3
      : ctx.buildingCfg?.id === 'office' || ctx.buildingCfg?.id === 'hotel'
        ? 1
        : 0;

  const getFloorBounds = (fl: number, prevH: number): [number, number] => {
    const step = fl <= podiumCapFloors ? podiumFloorH : upperFloorH;
    return [prevH, prevH + step];
  };

  const capFloors = Math.min(
    maxHardFloors,
    Math.max(1, Math.floor(regimeHeightCapM / Math.min(upperFloorH, podiumFloorH)))
  );
  const referenceFloors = Math.min(maxHardFloors, Math.max(10, capFloors + 3));

  const plotSlices: FloorSlice[] = [];
  const setbackSlices: FloorSlice[] = [];
  const heightPlaneSlices: FloorSlice[] = [];
  const capSlices: FloorSlice[] = [];
  const farSlices: FloorSlice[] = [];

  let cornerClauseUsed = false;
  let cumPlot = 0;
  let cumSetback = 0;
  let cumHp = 0;
  let cumCap = 0;
  let cumFar = 0;
  let curH = 0;

  for (let fl = 1; fl <= referenceFloors; fl++) {
    const [minH, h] = getFloorBounds(fl, curH);
    curH = h;

    const pSlice = makeSlice(fl, minH, h, plotPoly, cumPlot);
    cumPlot = pSlice.cumulativeAreaSqm;
    plotSlices.push(pSlice);

    const sSlice = makeSlice(fl, minH, h, sbPolys, cumSetback);
    cumSetback = sSlice.cumulativeAreaSqm;
    setbackSlices.push(sSlice);

    const hpRes = applyHeightPlaneAtHeight(sbPolys, ctx.edges, h, pack);
    if (hpRes.cornerClauseApplied) cornerClauseUsed = true;

    if (hpRes.polys.length > 0 && polygonsAreaUtm(hpRes.polys) >= 1) {
      const hpSlice = makeSlice(fl, minH, h, hpRes.polys, cumHp);
      cumHp = hpSlice.cumulativeAreaSqm;
      heightPlaneSlices.push(hpSlice);

      if (h <= regimeHeightCapM + 1e-4) {
        const capSlice = makeSlice(fl, minH, h, hpRes.polys, cumCap);
        cumCap = capSlice.cumulativeAreaSqm;
        capSlices.push(capSlice);

        const remaining = regimeGfaCapSqm - cumFar;
        if (remaining >= 1.0) {
          if (capSlice.footprintAreaSqm <= remaining + 0.25) {
            const fSlice = makeSlice(fl, minH, h, hpRes.polys, cumFar);
            cumFar = fSlice.cumulativeAreaSqm;
            farSlices.push(fSlice);
          } else {
            const trimmed = trimPolygonsToTargetArea(hpRes.polys, remaining);
            if (trimmed.length > 0 && polygonsAreaUtm(trimmed) >= 1.0) {
              const fSlice = makeSlice(fl, minH, h, trimmed, cumFar);
              cumFar = fSlice.cumulativeAreaSqm;
              farSlices.push(fSlice);
            }
          }
        }
      }
    }
  }

  const totalFarGfa = Math.round(cumFar * 100) / 100;
  const maxHeightM = farSlices.length > 0 ? farSlices[farSlices.length - 1].heightM : 0;

  let regimeValid = farSlices.length > 0;
  if (regime === 'high_rise_xl_6m') {
    const reachesThreshold =
      maxHeightM >= r.highRiseHeightThresholdM.value - 1e-4 ||
      totalFarGfa >= r.extraLargeGfaThresholdSqm.value - 1e-4;
    const gatePermits =
      (maxHeightM >= r.highRiseHeightThresholdM.value - 1e-4 ? ctx.highRiseAllowed : true) &&
      (totalFarGfa >= r.extraLargeGfaThresholdSqm.value - 1e-4 ? ctx.over10000Allowed : true);
    regimeValid = regimeValid && reachesThreshold && gatePermits && polygonsAreaUtm(sbPolys) >= 60;
  }

  return {
    regime,
    highRiseRegimeActive: useHighRiseAllSides && regimeValid,
    valid: regimeValid,
    setbackBandHeightM,
    plotSlices,
    setbackSlices,
    heightPlaneSlices,
    capSlices,
    farSlices,
    totalFarGfa,
    maxHeightM,
    cornerClauseUsed,
  };
}

export function computeEnvelopeAndGhostLayers(
  outerRingUtm: UtmRing,
  plotAreaSqm: number,
  ctx: ResolvedRegulationContext,
  pack: RulesPack,
  floorToFloorM: number
): EnvelopeComputation {
  const plotPoly: UtmPolygon[] = [[outerRingUtm]];
  const candidates: RegimeEvalResult[] = [];

  if (ctx.highRiseAllowed) {
    candidates.push(evaluateRegimeEnvelope(plotPoly, ctx, pack, floorToFloorM, 'high_rise_xl_6m'));
  }
  candidates.push(evaluateRegimeEnvelope(plotPoly, ctx, pack, floorToFloorM, 'mid_rise_23m'));
  candidates.push(evaluateRegimeEnvelope(plotPoly, ctx, pack, floorToFloorM, 'low_rise_9m'));

  const validCandidates = candidates.filter((c) => c.valid);
  // Choose legal regime achieving maximum feasible envelope GFA
  let chosen =
    validCandidates.sort((a, b) => b.totalFarGfa - a.totalFarGfa)[0] ?? candidates[candidates.length - 1];

  const {
    regime,
    highRiseRegimeActive,
    plotSlices,
    setbackSlices,
    heightPlaneSlices,
    capSlices,
    farSlices,
    totalFarGfa,
    maxHeightM,
    cornerClauseUsed,
  } = chosen;

  const setbackModeNotes =
    regime === 'high_rise_xl_6m'
      ? 'MR33 Clause 4: 6.0 m all-sides setback for >=23 m / >=10,000 m² building'
      : regime === 'mid_rise_23m'
        ? 'MR55 Clauses 41 & 50 (whole-building conservative band): 3.0 m neighbour / road setbacks (<23 m)'
        : 'MR55 Clauses 41 & 50 (<=9 m low-rise band): 2.0 m neighbour / low-rise road setbacks';

  const plotConstraint: ConstraintAttribution = {
    ruleId: 'plotBoundary',
    label: 'Parcel Boundary (UTM 47N)',
    clause: 'Surveyed / Drawn Plot',
    document: 'User Plot Input',
    status: 'verified',
    effectSummary: `Plot area ${plotAreaSqm.toFixed(1)} m²`,
  };
  const setbackConstraint: ConstraintAttribution = {
    ruleId:
      regime === 'high_rise_xl_6m' ? 'highRiseAllSidesSetbackM' : 'setbackBandGovernsByWholeBuilding',
    label: 'Perimeter Setbacks',
    clause: regime === 'high_rise_xl_6m' ? 'MR33 Clause 4' : 'MR55 Cl. 41 & 50 / BMA 2544 Cl. 54',
    document: 'Building Control Act B.E. 2522',
    status:
      regime === 'high_rise_xl_6m'
        ? 'verified'
        : pack.rules.setbackBandGovernsByWholeBuilding.status,
    effectSummary: setbackModeNotes,
  };
  const hpConstraint: ConstraintAttribution = {
    ruleId: 'heightPlaneSlopeFactor',
    label: '2x Road Height Plane',
    clause: cornerClauseUsed ? 'MR55 Clauses 44, 45/46' : 'MR55 Clause 44',
    document: 'Ministerial Regulation No. 55 (B.E. 2543)',
    status: 'verified',
    effectSummary: cornerClauseUsed
      ? 'h <= 2 * (d + w); unequal corner/flanking clause active within 60 m of wider road'
      : 'h <= 2 * (d + w) perpendicular to road edge',
  };
  const capConstraint: ConstraintAttribution = {
    ruleId: 'highRiseUnder30000MinRoadWidthM',
    label: 'Height & Size Gates',
    clause: 'MR33 Clause 2 & Zoning Condo Gate',
    document: `${pack.name} & MR33`,
    status: 'verified',
    effectSummary: ctx.heightCapReason,
  };
  const farConstraint: ConstraintAttribution = {
    ruleId: 'farBase',
    label: 'FAR Budget Envelope',
    clause: pack.rules.farBase.source.clause,
    document: pack.name,
    status: pack.rules.farBase.status,
    effectSummary: `Effective FAR ${ctx.effectiveFarCap.toFixed(2)}:1 (max ${ctx.maxAllowedGfaSqm.toFixed(0)} m²)`,
  };

  const visualCapLen = Math.max(1, farSlices.length + 2);
  const ghostLayers: Record<GhostStage, GhostLayerData> = {
    plot: {
      stage: 'plot',
      label: '1. Plot Outline',
      slices: plotSlices.slice(0, Math.min(plotSlices.length, visualCapLen)),
      constraints: [plotConstraint],
    },
    setbacks: {
      stage: 'setbacks',
      label: '2. + Setbacks',
      slices: setbackSlices.slice(0, Math.min(setbackSlices.length, visualCapLen)),
      constraints: [plotConstraint, setbackConstraint],
    },
    height_plane: {
      stage: 'height_plane',
      label: '3. + Height Plane',
      slices: heightPlaneSlices.slice(0, Math.min(heightPlaneSlices.length, visualCapLen)),
      constraints: [plotConstraint, setbackConstraint, hpConstraint],
    },
    caps: {
      stage: 'caps',
      label: '4. + Height & Road Caps',
      slices: capSlices,
      constraints: [plotConstraint, setbackConstraint, hpConstraint, capConstraint],
    },
    far_mass: {
      stage: 'far_mass',
      label: '5. Allowed Mass (FAR)',
      slices: farSlices,
      constraints: [plotConstraint, setbackConstraint, hpConstraint, capConstraint, farConstraint],
    },
  };

  return {
    highRiseRegimeActive,
    setbackRegimeUsed: regime,
    ghostLayers,
    allowedEnvelopeSlices: farSlices,
    envelopeMaxHeightM: maxHeightM,
    envelopeCappedGfaSqm: totalFarGfa,
  };
}
