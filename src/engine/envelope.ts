import type {
  ConstraintAttribution,
  FloorSlice,
  GhostLayerData,
  GhostStage,
  ResolvedEdgeInfo,
  RulesPack,
  UtmPolygon,
  UtmRing,
} from './types';
import {
  differenceUtm,
  makeEdgeCapsuleUtm,
  makeInwardHalfSpaceStripUtm,
  trimPolygonsToTargetArea,
} from './polygonOps';
import { polygonsAreaUtm, polygonsUtmToLngLat } from './projection';
import {
  computeNeighbourSetback,
  computeRoadSetbackForWidth,
  type ResolvedRegulationContext,
} from './rulesResolver';

export interface EnvelopeComputation {
  highRiseRegimeActive: boolean;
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
    const t = lenSq > 1e-9 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq)) : 0;
    const d = (p[0] - (a[0] + t * dx)) ** 2 + (p[1] - (a[1] + t * dy)) ** 2;
    if (d < best) best = d;
  }
  return best;
}

/**
 * Computes per-height setback footprint inside `plotPoly`.
 */
export function applySetbacksAtHeight(
  plotPoly: UtmPolygon[],
  edges: ResolvedEdgeInfo[],
  heightM: number,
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
      setback = computeRoadSetbackForWidth(edge.roadWidthM, heightM, pack);
    } else {
      setback = computeNeighbourSetback(heightM, pack);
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
 * at slice elevation `heightM`.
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
  const widestEdges = roadEdges.filter((e) => Math.abs(e.roadWidthM - maxWidth) < 0.05);
  const cornerLimitM = pack.rules.cornerUnequalRoadMaxNarrowLengthM.value; // 60 m

  let current = footprint;
  let cornerClauseApplied = false;

  for (const edge of roadEdges) {
    const depth = Math.max(0, heightM / slope - edge.roadWidthM);
    if (depth <= 0.01) continue;

    const strip = makeInwardHalfSpaceStripUtm(
      edge.startUtm,
      edge.endUtm,
      edge.inwardNormalUtm,
      depth,
      1000
    );
    if (!strip) continue;

    // Clauses 45/46: if this is a narrower road edge connected to or within 60 m of a wider road,
    // the wider road's opposite-boundary plane governs within 60 m along the narrower road.
    const isNarrower = edge.roadWidthM < maxWidth - 0.05;
    if (isNarrower && widestEdges.length > 0) {
      let within60mOfWider = false;
      const exemptionZones: UtmPolygon[] = [];
      for (const wide of widestEdges) {
        const dist = Math.sqrt(
          segmentDistanceSq(edge.startUtm, edge.endUtm, wide.startUtm, wide.endUtm)
        );
        if (dist <= cornerLimitM) {
          within60mOfWider = true;
          const cap = makeEdgeCapsuleUtm(wide.startUtm, wide.endUtm, cornerLimitM);
          exemptionZones.push(...cap);
        }
      }
      if (within60mOfWider && exemptionZones.length > 0) {
        cornerClauseApplied = true;
        const activeStrip = differenceUtm([strip], exemptionZones);
        if (activeStrip.length > 0) {
          current = differenceUtm(current, activeStrip);
        }
        continue;
      }
    }

    current = differenceUtm(current, [strip]);
    if (current.length === 0) return { polys: [], cornerClauseApplied };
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

export function computeEnvelopeAndGhostLayers(
  outerRingUtm: UtmRing,
  plotAreaSqm: number,
  ctx: ResolvedRegulationContext,
  pack: RulesPack,
  floorToFloorM: number
): EnvelopeComputation {
  const plotPoly: UtmPolygon[] = [[outerRingUtm]];
  const maxHardFloors = 60;

  // Test if 6.0m high-rise setback leaves a viable tower plate (>= 80 m2) and FAR can reach >= 23m
  let highRiseRegimeActive = false;
  if (ctx.highRiseAllowed) {
    const hrBase = applySetbacksAtHeight(plotPoly, ctx.edges, 23.0, true, pack);
    const hrBaseArea = polygonsAreaUtm(hrBase);
    const minFloorsFor23m = Math.ceil(pack.rules.highRiseHeightThresholdM.value / floorToFloorM);
    if (hrBaseArea >= 80 && ctx.maxAllowedGfaSqm >= hrBaseArea * (minFloorsFor23m - 1)) {
      highRiseRegimeActive = true;
    }
  }

  const setbackModeNotes = highRiseRegimeActive
    ? 'MR33 Clause 4: 6.0 m all-sides setback for >=23 m / >=10,000 m² building'
    : 'MR55 Clauses 41 & 50: road width setbacks + 2 m (<=9 m) / 3 m (9–23 m) neighbour setbacks';

  // Compute stage 2, 3, 4 floor stacks up to uncapped visual reference (at least 10 floors / 32m)
  const capFloors = Math.min(
    maxHardFloors,
    Math.max(1, Math.floor(ctx.effectiveHeightCapM / floorToFloorM))
  );
  const referenceFloors = Math.min(
    maxHardFloors,
    Math.max(10, capFloors + 3)
  );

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

  for (let fl = 1; fl <= referenceFloors; fl++) {
    const minH = (fl - 1) * floorToFloorM;
    const h = fl * floorToFloorM;

    const pSlice = makeSlice(fl, minH, h, plotPoly, cumPlot);
    cumPlot = pSlice.cumulativeAreaSqm;
    plotSlices.push(pSlice);

    const sbPolys = applySetbacksAtHeight(
      plotPoly,
      ctx.edges,
      h,
      highRiseRegimeActive,
      pack
    );
    if (sbPolys.length > 0) {
      const sSlice = makeSlice(fl, minH, h, sbPolys, cumSetback);
      cumSetback = sSlice.cumulativeAreaSqm;
      setbackSlices.push(sSlice);

      const hpRes = applyHeightPlaneAtHeight(sbPolys, ctx.edges, h, pack);
      if (hpRes.cornerClauseApplied) cornerClauseUsed = true;

      if (hpRes.polys.length > 0) {
        const hpSlice = makeSlice(fl, minH, h, hpRes.polys, cumHp);
        cumHp = hpSlice.cumulativeAreaSqm;
        heightPlaneSlices.push(hpSlice);

        if (h <= ctx.effectiveHeightCapM + 1e-4) {
          const capSlice = makeSlice(fl, minH, h, hpRes.polys, cumCap);
          cumCap = capSlice.cumulativeAreaSqm;
          capSlices.push(capSlice);

          // FAR budget fill from ground up
          const remaining = ctx.maxAllowedGfaSqm - cumFar;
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
  }

  // Re-check OSR minimum: note envelope shows max spatial envelope; concept designs enforce OSR ground coverage
  const envelopeMaxHeightM =
    farSlices.length > 0 ? farSlices[farSlices.length - 1].heightM : 0;

  const plotConstraint: ConstraintAttribution = {
    ruleId: 'plotBoundary',
    label: 'Parcel Boundary (UTM 47N)',
    clause: 'Surveyed / Drawn Plot',
    document: 'User Plot Input',
    status: 'verified',
    effectSummary: `Plot area ${plotAreaSqm.toFixed(1)} m²`,
  };
  const setbackConstraint: ConstraintAttribution = {
    ruleId: highRiseRegimeActive ? 'highRiseAllSidesSetbackM' : 'neighbourSetback9to23mM',
    label: 'Perimeter Setbacks',
    clause: highRiseRegimeActive ? 'MR33 Clause 4' : 'MR55 Clauses 41 & 50',
    document: 'Building Control Act B.E. 2522',
    status: 'verified',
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

  const ghostLayers: Record<GhostStage, GhostLayerData> = {
    plot: {
      stage: 'plot',
      label: '1. Plot Outline',
      slices: plotSlices.slice(0, Math.max(1, Math.min(plotSlices.length, farSlices.length + 2))),
      constraints: [plotConstraint],
    },
    setbacks: {
      stage: 'setbacks',
      label: '2. + Setbacks',
      slices: setbackSlices.slice(0, Math.max(1, Math.min(setbackSlices.length, farSlices.length + 2))),
      constraints: [plotConstraint, setbackConstraint],
    },
    height_plane: {
      stage: 'height_plane',
      label: '3. + Height Plane',
      slices: heightPlaneSlices.slice(0, Math.max(1, Math.min(heightPlaneSlices.length, farSlices.length + 2))),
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
    ghostLayers,
    allowedEnvelopeSlices: farSlices,
    envelopeMaxHeightM,
    envelopeCappedGfaSqm: Math.round(cumFar * 100) / 100,
  };
}
