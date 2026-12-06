import type {
  ConstraintAttribution,
  FloorSlice,
  GhostLayerData,
  GhostStage,
  ResolvedEdgeInfo,
  RulesPack,
  SetbackBandMode,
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
  setbackConflictDelta?: {
    wholeMaxGfaSqm: number;
    perWallMaxGfaSqm: number;
    gfaDeltaSqm: number;
    wholeMaxHeightM: number;
    perWallMaxHeightM: number;
    heightDeltaM: number;
  };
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
function polyBbox(polys: UtmPolygon[]): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of polys) {
    for (const [x, y] of poly[0]) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return [minX, minY, maxX, maxY];
}

function pointSegDist(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function footprintClearsEdgeDepth(
  bbox: [number, number, number, number],
  edge: ResolvedEdgeInfo,
  depth: number
): boolean {
  const [minX, minY, maxX, maxY] = bbox;
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const radius = Math.hypot(maxX - minX, maxY - minY) * 0.5;
  if (pointSegDist([cx, cy], edge.startUtm, edge.endUtm) - radius <= depth + 0.25) {
    return false;
  }
  const [nx, ny] = edge.inwardNormalUtm;
  const [sx, sy] = edge.startUtm;
  const minInward = Math.min(
    (minX - sx) * nx + (minY - sy) * ny,
    (maxX - sx) * nx + (minY - sy) * ny,
    (maxX - sx) * nx + (maxY - sy) * ny,
    (minX - sx) * nx + (maxY - sy) * ny
  );
  return minInward > depth + 0.25;
}

interface PrecomputedHpExemptionSource {
  wideEdge: ResolvedEdgeInfo;
  baseZone: UtmPolygon[];
}

function precomputeHpExemptions(
  edges: ResolvedEdgeInfo[],
  pack: RulesPack
): Map<number, PrecomputedHpExemptionSource[]> {
  const result = new Map<number, PrecomputedHpExemptionSource[]>();
  const roadEdges = edges.filter((e) => e.role === 'road');
  if (roadEdges.length <= 1) return result;

  const cornerLimitM = pack.rules.cornerUnequalRoadMaxNarrowLengthM.value; // 60 m
  const flankLimitM = pack.rules.unequalFlankingMaxDistanceM.value; // 60 m

  for (const edge of roadEdges) {
    const widerEdges = roadEdges.filter((w) => w.roadWidthM > edge.roadWidthM + 0.05);
    if (widerEdges.length === 0) continue;

    const list: PrecomputedHpExemptionSource[] = [];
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
          list.push({ wideEdge: wide, baseZone: [boxAlongNarrow] });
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
            const reachCap = makeEdgeCapsuleUtm(wide.startUtm, wide.endUtm, flankLimitM, 0.12);
            const cappedFlank = intersectUtm([[flankBox]], reachCap);
            if (cappedFlank.length > 0) {
              list.push({ wideEdge: wide, baseZone: cappedFlank });
            }
          }
        }
      }
    }
    if (list.length > 0) {
      result.set(edge.index, list);
    }
  }
  return result;
}

export function applyHeightPlaneAtHeight(
  footprint: UtmPolygon[],
  edges: ResolvedEdgeInfo[],
  heightM: number,
  pack: RulesPack,
  precomputedExemptions?: Map<number, PrecomputedHpExemptionSource[]>
): { polys: UtmPolygon[]; cornerClauseApplied: boolean } {
  if (footprint.length === 0) return { polys: [], cornerClauseApplied: false };
  const roadEdges = edges.filter((e) => e.role === 'road');
  if (roadEdges.length === 0) return { polys: footprint, cornerClauseApplied: false };

  const exemptionsMap = precomputedExemptions ?? precomputeHpExemptions(edges, pack);
  const slope = pack.rules.heightPlaneSlopeFactor.value;
  const maxWidth = Math.max(...roadEdges.map((e) => e.roadWidthM));

  let current = footprint;
  let bbox = polyBbox(current);
  let cornerClauseApplied = false;

  for (const edge of roadEdges) {
    const depth = Math.max(0, heightM / slope - edge.roadWidthM);
    if (depth <= 0.01) continue;
    if (footprintClearsEdgeDepth(bbox, edge, depth)) continue;

    // Clauses 45/46 apply strictly relative to precomputed adjacent/flanking wider roads.
    const sources = exemptionsMap.get(edge.index);
    const exemptionZones: UtmPolygon[] = [];

    if (sources && sources.length > 0) {
      for (const src of sources) {
        const wide = src.wideEdge;
        const wideDepth = Math.max(0, heightM / slope - wide.roadWidthM);
        let zone = src.baseZone;
        if (wideDepth > 0.01) {
          const wideStrip = makeInwardHalfSpaceStripUtm(
            wide.startUtm,
            wide.endUtm,
            wide.inwardNormalUtm,
            wideDepth,
            1000
          );
          if (wideStrip) zone = differenceUtm(zone, [wideStrip]);
          if (zone.length > 0) {
            const wideCap = makeEdgeCapsuleUtm(wide.startUtm, wide.endUtm, wideDepth, 0.05);
            zone = differenceUtm(zone, wideCap);
          }
        }
        if (zone.length > 0) {
          exemptionZones.push(...zone);
          cornerClauseApplied = true;
        }
      }
    }

    const capsule = makeEdgeCapsuleUtm(edge.startUtm, edge.endUtm, depth, 0.05);
    const strip = makeInwardHalfSpaceStripUtm(
      edge.startUtm,
      edge.endUtm,
      edge.inwardNormalUtm,
      depth,
      1000
    );

    if (exemptionZones.length > 0) {
      const blockedZone = strip ? unionUtm([strip, ...capsule]) : capsule;
      const activeBlocked = differenceUtm(blockedZone, exemptionZones);
      if (activeBlocked.length > 0) {
        current = differenceUtm(current, activeBlocked);
      }
      if (current.length === 0) return { polys: [], cornerClauseApplied };
      bbox = polyBbox(current);
      continue;
    }

    if (edge.roadWidthM <= maxWidth) {
      const subtractors = strip ? [strip, ...capsule] : capsule;
      if (subtractors.length > 0) {
        current = differenceUtm(current, subtractors);
      }
      if (current.length === 0) return { polys: [], cornerClauseApplied };
      bbox = polyBbox(current);
    }
  }

  return { polys: current, cornerClauseApplied };
}

function makeSliceCached(
  floorNumber: number,
  minHeightM: number,
  heightM: number,
  polysUtm: UtmPolygon[],
  polysLngLat: FloorSlice['polygonsLngLat'],
  area: number,
  prevCumulative: number
): FloorSlice {
  return {
    floorNumber,
    minHeightM: Math.round(minHeightM * 100) / 100,
    heightM: Math.round(heightM * 100) / 100,
    footprintAreaSqm: area,
    cumulativeAreaSqm: Math.round((prevCumulative + area) * 100) / 100,
    polygonsUtm: polysUtm,
    polygonsLngLat: polysLngLat,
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
  regime: SetbackRegime,
  precomputedExemptions?: Map<number, PrecomputedHpExemptionSource[]>,
  setbackBandMode: SetbackBandMode = 'whole_building',
  skipLngLat = false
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

  const isSteppedPerWall = setbackBandMode === 'per_wall' && regime === 'mid_rise_23m';
  const sbPolysMid = applySetbacksAtHeight(
    plotPoly,
    ctx.edges,
    setbackBandHeightM,
    useHighRiseAllSides,
    pack
  );
  const sbPolysLow = isSteppedPerWall
    ? applySetbacksAtHeight(plotPoly, ctx.edges, 6.4, false, pack)
    : sbPolysMid;
  const sbPolys = isSteppedPerWall ? sbPolysLow : sbPolysMid;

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

  const plotAreaCached = Math.round(polygonsAreaUtm(plotPoly) * 100) / 100;
  const plotLngLatCached = skipLngLat ? [] : polygonsUtmToLngLat(plotPoly);
  const sbLowAreaCached = Math.round(polygonsAreaUtm(sbPolysLow) * 100) / 100;
  const sbLowLngLatCached = skipLngLat ? [] : polygonsUtmToLngLat(sbPolysLow);
  const sbMidAreaCached =
    sbPolysMid === sbPolysLow ? sbLowAreaCached : Math.round(polygonsAreaUtm(sbPolysMid) * 100) / 100;
  const sbMidLngLatCached = skipLngLat
    ? []
    : sbPolysMid === sbPolysLow
      ? sbLowLngLatCached
      : polygonsUtmToLngLat(sbPolysMid);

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

  let curHpPolys: UtmPolygon[] = sbPolysLow;
  let steppedAbove9m = false;
  let prevHpPolysRef: UtmPolygon[] | null = null;
  let prevHpArea = sbLowAreaCached;
  let prevHpLngLat = sbLowLngLatCached;

  for (let fl = 1; fl <= referenceFloors; fl++) {
    const [minH, h] = getFloorBounds(fl, curH);
    curH = h;

    const pSlice = makeSliceCached(fl, minH, h, plotPoly, plotLngLatCached, plotAreaCached, cumPlot);
    cumPlot = pSlice.cumulativeAreaSqm;
    plotSlices.push(pSlice);

    const useUpperStepSb = isSteppedPerWall && h > 9.0 + 1e-4;
    const floorSbPolys = useUpperStepSb ? sbPolysMid : sbPolysLow;
    const floorSbArea = useUpperStepSb ? sbMidAreaCached : sbLowAreaCached;
    const floorSbLngLat = useUpperStepSb ? sbMidLngLatCached : sbLowLngLatCached;
    if (floorSbPolys.length === 0 || floorSbArea < 10) break;

    const sSlice = makeSliceCached(fl, minH, h, floorSbPolys, floorSbLngLat, floorSbArea, cumSetback);
    cumSetback = sSlice.cumulativeAreaSqm;
    setbackSlices.push(sSlice);

    if (useUpperStepSb && !steppedAbove9m) {
      steppedAbove9m = true;
      curHpPolys = intersectUtm(curHpPolys, sbPolysMid);
      if (curHpPolys.length === 0) break;
    }

    const hpRes = applyHeightPlaneAtHeight(curHpPolys, ctx.edges, h, pack, precomputedExemptions);
    if (hpRes.cornerClauseApplied) cornerClauseUsed = true;

    if (hpRes.polys.length === 0) break;

    let hpArea: number;
    let hpLngLat: FloorSlice['polygonsLngLat'];
    if (hpRes.polys === sbPolysLow) {
      hpArea = sbLowAreaCached;
      hpLngLat = sbLowLngLatCached;
    } else if (hpRes.polys === sbPolysMid) {
      hpArea = sbMidAreaCached;
      hpLngLat = sbMidLngLatCached;
    } else if (hpRes.polys === prevHpPolysRef) {
      hpArea = prevHpArea;
      hpLngLat = prevHpLngLat;
    } else {
      hpArea = Math.round(polygonsAreaUtm(hpRes.polys) * 100) / 100;
      if (hpArea < 1) break;
      hpLngLat = skipLngLat ? [] : polygonsUtmToLngLat(hpRes.polys);
    }

    curHpPolys = hpRes.polys;
    prevHpPolysRef = hpRes.polys;
    prevHpArea = hpArea;
    prevHpLngLat = hpLngLat;

    const hpSlice = makeSliceCached(fl, minH, h, hpRes.polys, hpLngLat, hpArea, cumHp);
    cumHp = hpSlice.cumulativeAreaSqm;
    heightPlaneSlices.push(hpSlice);

    if (h <= regimeHeightCapM + 1e-4) {
      const capSlice = makeSliceCached(fl, minH, h, hpRes.polys, hpLngLat, hpArea, cumCap);
      cumCap = capSlice.cumulativeAreaSqm;
      capSlices.push(capSlice);

      const remaining = regimeGfaCapSqm - cumFar;
      if (remaining >= 1.0) {
        if (capSlice.footprintAreaSqm <= remaining + 0.25) {
          const fSlice = makeSliceCached(fl, minH, h, hpRes.polys, hpLngLat, hpArea, cumFar);
          cumFar = fSlice.cumulativeAreaSqm;
          farSlices.push(fSlice);
        } else {
          const trimmed = trimPolygonsToTargetArea(hpRes.polys, remaining);
          const trimmedArea = Math.round(polygonsAreaUtm(trimmed) * 100) / 100;
          if (trimmed.length > 0 && trimmedArea >= 1.0) {
            const trimmedLngLat = skipLngLat ? [] : polygonsUtmToLngLat(trimmed);
            const fSlice = makeSliceCached(fl, minH, h, trimmed, trimmedLngLat, trimmedArea, cumFar);
            cumFar = fSlice.cumulativeAreaSqm;
            farSlices.push(fSlice);
          }
        }
      }
    }

    if (skipLngLat && (h > regimeHeightCapM + 1e-4 || cumFar >= regimeGfaCapSqm - 1.0)) {
      break;
    }
    if (cumFar >= regimeGfaCapSqm - 1.0 && fl >= farSlices.length + 4) {
      break;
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
  floorToFloorM: number,
  setbackBandMode: SetbackBandMode = 'whole_building',
  skipLngLat = false
): EnvelopeComputation {
  const plotPoly: UtmPolygon[] = [[outerRingUtm]];
  const candidates: RegimeEvalResult[] = [];
  const precomputedExemptions = precomputeHpExemptions(ctx.edges, pack);
  const xlCap = pack.rules.extraLargeGfaThresholdSqm.value - 0.1;
  const midTheoreticalMax = Math.min(ctx.maxAllowedGfaSqm, xlCap);

  let highRes: RegimeEvalResult | null = null;
  if (ctx.highRiseAllowed) {
    highRes = evaluateRegimeEnvelope(
      plotPoly,
      ctx,
      pack,
      floorToFloorM,
      'high_rise_xl_6m',
      precomputedExemptions,
      setbackBandMode,
      skipLngLat
    );
    candidates.push(highRes);
  }

  let midRes: RegimeEvalResult | null = null;
  // Only run mid-rise (<23m) if high-rise didn't already saturate mid-rise's GFA ceiling
  if (!highRes || !highRes.valid || highRes.totalFarGfa < midTheoreticalMax - 0.5) {
    midRes = evaluateRegimeEnvelope(
      plotPoly,
      ctx,
      pack,
      floorToFloorM,
      'mid_rise_23m',
      precomputedExemptions,
      setbackBandMode,
      skipLngLat
    );
    candidates.push(midRes);
  }

  let lowRes: RegimeEvalResult | null = null;
  // Only run low-rise (<=9m, <=3F) if no valid regime already exceeds low-rise's theoretical max
  const lowTheoreticalMax = Math.min(midTheoreticalMax, plotAreaSqm * 3.0);
  const bestSoFar = candidates.reduce((m, c) => (c.valid && c.totalFarGfa > m ? c.totalFarGfa : m), 0);
  if (bestSoFar < lowTheoreticalMax - 0.5) {
    lowRes = evaluateRegimeEnvelope(
      plotPoly,
      ctx,
      pack,
      floorToFloorM,
      'low_rise_9m',
      precomputedExemptions,
      setbackBandMode,
      skipLngLat
    );
    candidates.push(lowRes);
  }

  const validCandidates = candidates.filter((c) => c.valid);
  // Choose legal regime achieving maximum feasible envelope GFA
  let chosen =
    validCandidates.sort((a, b) => b.totalFarGfa - a.totalFarGfa)[0] ?? candidates[candidates.length - 1];

  let setbackConflictDelta: EnvelopeComputation['setbackConflictDelta'];
  if (!skipLngLat) {
    if (chosen.regime === 'high_rise_xl_6m') {
      setbackConflictDelta = {
        wholeMaxGfaSqm: Math.round(chosen.totalFarGfa * 100) / 100,
        perWallMaxGfaSqm: Math.round(chosen.totalFarGfa * 100) / 100,
        gfaDeltaSqm: 0,
        wholeMaxHeightM: chosen.maxHeightM,
        perWallMaxHeightM: chosen.maxHeightM,
        heightDeltaM: 0,
      };
    } else {
      const altMode: SetbackBandMode = setbackBandMode === 'whole_building' ? 'per_wall' : 'whole_building';
      const altMidRes = evaluateRegimeEnvelope(
        plotPoly,
        ctx,
        pack,
        floorToFloorM,
        'mid_rise_23m',
        precomputedExemptions,
        altMode,
        true
      );
      const altCandidates: RegimeEvalResult[] = [];
      if (highRes) altCandidates.push(highRes);
      altCandidates.push(altMidRes);
      if (lowRes) {
        altCandidates.push(lowRes);
      } else {
        const altBest = altCandidates.reduce((m, c) => (c.valid && c.totalFarGfa > m ? c.totalFarGfa : m), 0);
        if (altBest < lowTheoreticalMax - 0.5) {
          altCandidates.push(
            evaluateRegimeEnvelope(
              plotPoly,
              ctx,
              pack,
              floorToFloorM,
              'low_rise_9m',
              precomputedExemptions,
              altMode,
              true
            )
          );
        }
      }
      const altValid = altCandidates.filter((c) => c.valid);
      const altChosen =
        altValid.sort((a, b) => b.totalFarGfa - a.totalFarGfa)[0] ?? altCandidates[altCandidates.length - 1];
      const wholeGfa = setbackBandMode === 'whole_building' ? chosen.totalFarGfa : altChosen.totalFarGfa;
      const perWallGfa = setbackBandMode === 'per_wall' ? chosen.totalFarGfa : altChosen.totalFarGfa;
      const wholeHt = setbackBandMode === 'whole_building' ? chosen.maxHeightM : altChosen.maxHeightM;
      const perWallHt = setbackBandMode === 'per_wall' ? chosen.maxHeightM : altChosen.maxHeightM;
      setbackConflictDelta = {
        wholeMaxGfaSqm: Math.round(wholeGfa * 100) / 100,
        perWallMaxGfaSqm: Math.round(perWallGfa * 100) / 100,
        gfaDeltaSqm: Math.round((perWallGfa - wholeGfa) * 100) / 100,
        wholeMaxHeightM: wholeHt,
        perWallMaxHeightM: perWallHt,
        heightDeltaM: Math.round((perWallHt - wholeHt) * 100) / 100,
      };
    }
  }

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
        ? setbackBandMode === 'per_wall'
          ? 'BMA 2544 Clause 54 (per-wall stepped reading): 2.0 m <=9 m floors stepping to 3.0 m >9 m (<23 m)'
          : 'MR55 Clauses 41 & 50 (whole-building conservative band): 3.0 m neighbour / road setbacks (<23 m)'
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
    setbackConflictDelta,
  };
}
