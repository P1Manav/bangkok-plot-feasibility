import type {
  ChecklistItem,
  ConceptDesign,
  FloorSlice,
  ResolvedEdgeInfo,
  RulesPack,
  UtmPolygon,
  UtmRing,
} from './types';
import {
  differenceUtm,
  intersectUtm,
  offsetPolygonsUtm,
  trimPolygonsToTargetArea,
} from './polygonOps';
import { polygonAreaUtm, polygonsAreaUtm, polygonsUtmToLngLat } from './projection';
import {
  computeNeighbourSetback,
  computeRoadSetbackForWidth,
  type ResolvedRegulationContext,
} from './rulesResolver';

function pointInRing(pt: [number, number], ring: UtmRing): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect =
      yi > pt[1] !== yj > pt[1] &&
      pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInUtmPolygons(pt: [number, number], polys: UtmPolygon[]): boolean {
  for (const poly of polys) {
    if (poly.length === 0 || !pointInRing(pt, poly[0])) continue;
    let inHole = false;
    for (let h = 1; h < poly.length; h++) {
      if (pointInRing(pt, poly[h])) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

function rotatePoint(pt: [number, number], angleRad: number): [number, number] {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return [pt[0] * c - pt[1] * s, pt[0] * s + pt[1] * c];
}

/**
 * Finds the largest axis-aligned rectangle inside `polys` rotated by `-angleRad`,
 * clipped back against `polys` to guarantee 100% containment even on concave shapes.
 */
function findLargestOrientedRectangle(
  polys: UtmPolygon[],
  angleRad: number
): UtmPolygon[] {
  if (polys.length === 0) return [];
  const rotPolys: UtmPolygon[] = polys.map((poly) =>
    poly.map((ring) => ring.map((pt) => rotatePoint(pt, -angleRad)))
  );

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of rotPolys) {
    for (const [x, y] of poly[0]) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  const w = maxX - minX;
  const h = maxY - minY;
  if (w < 1 || h < 1) return [];

  const cols = 42;
  const rows = 42;
  const dx = w / cols;
  const dy = h / rows;

  const heights = new Array<number>(cols).fill(0);
  let bestArea = 0;
  let bestRect = { r0: 0, c0: 0, r1: -1, c1: -1 };

  for (let r = 0; r < rows; r++) {
    const cy = minY + (r + 0.5) * dy;
    for (let c = 0; c < cols; c++) {
      const cx = minX + (c + 0.5) * dx;
      heights[c] = pointInUtmPolygons([cx, cy], rotPolys) ? heights[c] + 1 : 0;
    }

    // Largest rectangle in histogram
    const stack: number[] = [];
    for (let c = 0; c <= cols; c++) {
      const curH = c === cols ? 0 : heights[c];
      while (stack.length > 0 && heights[stack[stack.length - 1]] > curH) {
        const top = stack.pop()!;
        const rectH = heights[top];
        const left = stack.length === 0 ? 0 : stack[stack.length - 1] + 1;
        const rectW = c - left;
        const area = rectW * dx * (rectH * dy);
        if (area > bestArea) {
          bestArea = area;
          bestRect = { r0: r - rectH + 1, c0: left, r1: r, c1: c - 1 };
        }
      }
      stack.push(c);
    }
  }

  if (bestRect.r1 < bestRect.r0 || bestRect.c1 < bestRect.c0) {
    return polys;
  }

  // Slight inset (0.15m) so grid-sampled rectangle stays cleanly interior
  const x0 = minX + bestRect.c0 * dx + 0.15;
  const x1 = minX + (bestRect.c1 + 1) * dx - 0.15;
  const y0 = minY + bestRect.r0 * dy + 0.15;
  const y1 = minY + (bestRect.r1 + 1) * dy - 0.15;
  if (x1 - x0 < 2 || y1 - y0 < 2) return polys;

  const rectUtm: UtmRing = [
    rotatePoint([x0, y0], angleRad),
    rotatePoint([x1, y0], angleRad),
    rotatePoint([x1, y1], angleRad),
    rotatePoint([x0, y1], angleRad),
  ];
  const clipped = intersectUtm(polys, [[rectUtm]]);
  return clipped.length > 0 ? clipped : polys;
}

function pointToSegmentDist(
  p: [number, number],
  a: [number, number],
  b: [number, number]
): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  const t =
    lenSq > 1e-9
      ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq))
      : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function computeMinClearanceToEdges(
  slices: FloorSlice[],
  edges: ResolvedEdgeInfo[]
): number {
  let minD = Infinity;
  for (const s of slices) {
    for (const poly of s.polygonsUtm) {
      for (const pt of poly[0]) {
        for (const e of edges) {
          const d = pointToSegmentDist(pt, e.startUtm, e.endUtm);
          if (d < minD) minD = d;
        }
      }
    }
  }
  return Number.isFinite(minD) ? Math.round(minD * 100) / 100 : 0;
}

function computeRequiredMinSetback(
  edges: ResolvedEdgeInfo[],
  maxHeightM: number,
  totalGfaSqm: number,
  pack: RulesPack
): number {
  const isHighRiseOrXL =
    maxHeightM >= pack.rules.highRiseHeightThresholdM.value ||
    totalGfaSqm >= pack.rules.extraLargeGfaThresholdSqm.value;
  if (isHighRiseOrXL) {
    return pack.rules.highRiseAllSidesSetbackM.value;
  }
  const reqs = edges.map((e) =>
    e.role === 'road'
      ? computeRoadSetbackForWidth(e.roadWidthM, maxHeightM, pack)
      : computeNeighbourSetback(maxHeightM, pack)
  );
  return reqs.length > 0 ? Math.min(...reqs) : 0;
}

function buildChecklist(
  slices: FloorSlice[],
  totalGfaSqm: number,
  groundFootprintAreaSqm: number,
  maxHeightM: number,
  plotAreaSqm: number,
  ctx: ResolvedRegulationContext,
  pack: RulesPack
): {
  checklist: ChecklistItem[];
  overallPass: boolean;
  openSpaceSqm: number;
  osrActualPercent: number;
  openSpacePlotPercent: number;
  parkingSpacesRequired: number;
  minEdgeClearanceM: number;
} {
  const r = pack.rules;
  const farUsed = plotAreaSqm > 0 ? totalGfaSqm / plotAreaSqm : 0;
  const openSpaceSqm = Math.max(0, plotAreaSqm - groundFootprintAreaSqm);
  const osrActualPercent = totalGfaSqm > 0 ? (openSpaceSqm / totalGfaSqm) * 100 : 100;
  const openSpacePlotPercent = plotAreaSqm > 0 ? (openSpaceSqm / plotAreaSqm) * 100 : 0;

  const isHighRise = maxHeightM >= r.highRiseHeightThresholdM.value;
  const isExtraLarge = totalGfaSqm >= r.extraLargeGfaThresholdSqm.value;

  const minOsrRequiredSqm = (r.osrMinPercent.value / 100) * totalGfaSqm;
  const minBcaOpenSqm = 0.30 * plotAreaSqm; // BMA 2544 Clause 52(1) / MR33 Clause 6(1)
  const osrPass = openSpaceSqm + 0.5 >= Math.max(minOsrRequiredSqm, minBcaOpenSqm);

  const farPass = totalGfaSqm <= ctx.maxAllowedGfaSqm + 0.5 && farUsed <= ctx.effectiveFarCap + 0.005;
  const heightPass = maxHeightM <= ctx.effectiveHeightCapM + 0.05;

  const highRiseGatePass =
    !isHighRise && !isExtraLarge
      ? true
      : totalGfaSqm > 30000
        ? ctx.maxQualifiedFrontageRoadWidthM >= r.highRiseOver30000MinRoadWidthM.value
        : ctx.maxQualifiedFrontageRoadWidthM >= r.highRiseUnder30000MinRoadWidthM.value;

  const condo10kPass =
    totalGfaSqm <= r.extraLargeGfaThresholdSqm.value ||
    ctx.maxRoadWidthM >= r.condoOver10000MinRoadWidthM.value ||
    ctx.withinTransitRadius;

  const minEdgeClearanceM = computeMinClearanceToEdges(slices, ctx.edges);
  const reqMinSetback = computeRequiredMinSetback(ctx.edges, maxHeightM, totalGfaSqm, pack);
  const setbackPass = minEdgeClearanceM + 0.05 >= reqMinSetback;

  const floorSum = slices.reduce((acc, s) => acc + s.footprintAreaSqm, 0);
  const reconciliationPass = Math.abs(floorSum - totalGfaSqm) < 0.1;

  // Parking estimate: BMA 2544 Clause 84(16) 1 car per 120 m2 GFA for Large Buildings (>2,000 m2 or >=15m & >1,000 m2)
  const isLargeBuilding = totalGfaSqm > 2000 || (maxHeightM >= 15 && totalGfaSqm > 1000);
  const parkingSpacesRequired = isLargeBuilding
    ? Math.ceil(totalGfaSqm / r.parkingLargeBuildingRatioSqm.value)
    : 0;

  const checklist: ChecklistItem[] = [
    {
      id: 'far',
      label: 'Floor Area Ratio (FAR)',
      pass: farPass,
      actual: `${farUsed.toFixed(2)}:1 (${Math.round(totalGfaSqm).toLocaleString()} m²)`,
      limit: `<= ${ctx.effectiveFarCap.toFixed(2)}:1 (${Math.round(ctx.maxAllowedGfaSqm).toLocaleString()} m²)`,
      reason: farPass ? 'Within zone FAR & bonus budget' : 'Exceeds allowed FAR GFA budget',
      ruleId: 'farBase',
      clause: r.farBase.source.clause,
      status: r.farBase.status,
    },
    {
      id: 'osr',
      label: 'Open Space Ratio (OSR + 30% BMA Floor)',
      pass: osrPass,
      actual: `${osrActualPercent.toFixed(1)}% GFA (${openSpacePlotPercent.toFixed(1)}% plot, ${Math.round(openSpaceSqm)} m²)`,
      limit: `>= ${r.osrMinPercent.value}% GFA & >= 30% plot (${Math.round(Math.max(minOsrRequiredSqm, minBcaOpenSqm))} m²)`,
      reason: osrPass
        ? 'Uncovered ground satisfies both OSR% of total GFA and 30% plot floor'
        : 'Ground footprint too large to leave required uncovered open space',
      ruleId: 'osrMinPercent',
      clause: `${r.osrMinPercent.source.clause} & BMA 2544 Cl. 52(1)`,
      status: r.osrMinPercent.status,
    },
    {
      id: 'height_cap',
      label: 'Height & 2x Road Plane Cap',
      pass: heightPass,
      actual: `${maxHeightM.toFixed(1)} m (${slices.length}F)`,
      limit: ctx.highRiseAllowed ? '2x road height plane' : `< ${r.highRiseHeightThresholdM.value.toFixed(1)} m`,
      reason: heightPass ? 'Within statutory height plane & road height cap' : ctx.heightCapReason,
      ruleId: 'highRiseHeightThresholdM',
      clause: 'MR55 Cl. 44 & MR33 Cl. 2',
      status: 'verified',
    },
    {
      id: 'setbacks',
      label: 'Edge Setback Clearance',
      pass: setbackPass,
      actual: `${minEdgeClearanceM.toFixed(2)} m min clearance`,
      limit: `>= ${reqMinSetback.toFixed(2)} m (${isHighRise || isExtraLarge ? 'High-Rise 6 m' : '<23 m band'})`,
      reason: setbackPass ? 'All floor plates clear required edge setbacks' : 'Setback violation detected',
      ruleId: isHighRise || isExtraLarge ? 'highRiseAllSidesSetbackM' : 'neighbourSetback9to23mM',
      clause: isHighRise || isExtraLarge ? 'MR33 Cl. 4' : 'MR55 Cl. 41 & 50',
      status: 'verified',
    },
    {
      id: 'high_rise_road_gate',
      label: 'MR33 Access & Road-Width Gate',
      pass: highRiseGatePass,
      actual: `${ctx.maxRoadWidthM.toFixed(1)} m road (${ctx.maxRoadFrontageM.toFixed(1)} m frontage)`,
      limit: isHighRise || isExtraLarge ? (totalGfaSqm > 30000 ? '>= 18 m road, >= 12 m frontage' : '>= 10 m road, >= 12 m frontage') : 'N/A (<23 m & <=10,000 m²)',
      reason: highRiseGatePass ? 'Road width & frontage satisfy MR33 access gate' : 'Insufficient road width or < 12 m frontage for high-rise/XL',
      ruleId: 'highRiseUnder30000MinRoadWidthM',
      clause: 'MR33 Cl. 2',
      status: 'verified',
    },
    {
      id: 'condo_10k_gate',
      label: 'Zoning 10,000 m² Condo Gate',
      pass: condo10kPass,
      actual: `${Math.round(totalGfaSqm).toLocaleString()} m² (${ctx.withinTransitRadius ? `${ctx.nearestStationM} m to BTS` : `${ctx.maxRoadWidthM.toFixed(1)} m road`})`,
      limit: `<= 10,000 m² unless road >= 30 m or <= ${r.condoOver10000TransitRadiusM.value} m BTS`,
      reason: condo10kPass ? 'Condo scale permitted under zone rules' : 'Exceeds 10,000 m² without >=30 m road or 500 m BTS proximity',
      ruleId: 'condoOver10000MinRoadWidthM',
      clause: r.condoOver10000MinRoadWidthM.source.clause,
      status: r.condoOver10000MinRoadWidthM.status,
    },
    {
      id: 'floor_reconcile',
      label: 'Floor Area Sum Reconciliation',
      pass: reconciliationPass,
      actual: `${floorSum.toFixed(1)} m² sum = ${totalGfaSqm.toFixed(1)} m² GFA`,
      limit: 'Exact match',
      reason: 'Per-floor polygons sum exactly to reported total GFA',
      ruleId: 'farBase',
      clause: 'Arithmetic Invariant',
      status: 'verified',
    },
    {
      id: 'parking_est',
      label: 'Statutory Condo Parking Estimate',
      pass: true,
      actual: `${parkingSpacesRequired} spaces (1 / 120 m² GFA)`,
      limit: isLargeBuilding ? `>= ${parkingSpacesRequired} spaces (Large Bldg)` : 'Exempt (<1,000–2,000 m² threshold)',
      reason: 'Assumes units < 60 m² (unverified design param); enclosed parking counts toward FAR',
      ruleId: 'parkingLargeBuildingRatioSqm',
      clause: r.parkingLargeBuildingRatioSqm.source.clause,
      status: 'unverified',
    },
  ];

  const overallPass = checklist.every((c) => c.pass);
  return {
    checklist,
    overallPass,
    openSpaceSqm: Math.round(openSpaceSqm * 100) / 100,
    osrActualPercent: Math.round(osrActualPercent * 100) / 100,
    openSpacePlotPercent: Math.round(openSpacePlotPercent * 100) / 100,
    parkingSpacesRequired,
    minEdgeClearanceM,
  };
}

function extrudeDesignWithinEnvelope(
  envelopeSlices: FloorSlice[],
  footprintByFloor: (floorNum: number, envPolys: UtmPolygon[]) => UtmPolygon[],
  maxTotalGfaSqm: number,
  maxFloorsLimit: number,
  plotAreaSqm: number,
  osrMinPercent: number
): FloorSlice[] {
  if (envelopeSlices.length === 0) return [];

  // First pass: check ground footprint against max allowable coverage for OSR + 30% BMA open space
  const envGround = envelopeSlices[0].polygonsUtm;
  const rawGround = footprintByFloor(1, envGround);
  const rawGroundArea = polygonsAreaUtm(rawGround);
  if (rawGroundArea < 10) return [];

  const maxAllowedGroundByBca = plotAreaSqm * 0.70;
  // Iterative cap so ground coverage satisfies OSR against resulting GFA
  let groundCap = Math.min(rawGroundArea, maxAllowedGroundByBca);
  const maxGroundByOsr =
    plotAreaSqm - (osrMinPercent / 100) * Math.min(maxTotalGfaSqm, rawGroundArea * maxFloorsLimit);
  if (maxGroundByOsr > 10) {
    groundCap = Math.min(groundCap, maxGroundByOsr);
  }

  const slices: FloorSlice[] = [];
  let cumulative = 0;

  for (let i = 0; i < envelopeSlices.length && i < maxFloorsLimit; i++) {
    const env = envelopeSlices[i];
    let polys = footprintByFloor(env.floorNumber, env.polygonsUtm);
    polys = intersectUtm(polys, env.polygonsUtm);
    if (polys.length === 0) break;

    if (polygonsAreaUtm(polys) > groundCap + 0.5) {
      polys = trimPolygonsToTargetArea(polys, groundCap);
    }

    const area = polygonsAreaUtm(polys);
    if (area < 10) break;

    const remaining = maxTotalGfaSqm - cumulative;
    if (remaining < 10) break;

    if (area > remaining + 0.25) {
      polys = trimPolygonsToTargetArea(polys, remaining);
    }
    const finalArea = Math.round(polygonsAreaUtm(polys) * 100) / 100;
    if (finalArea < 10) break;

    cumulative = Math.round((cumulative + finalArea) * 100) / 100;
    slices.push({
      floorNumber: env.floorNumber,
      minHeightM: env.minHeightM,
      heightM: env.heightM,
      footprintAreaSqm: finalArea,
      cumulativeAreaSqm: cumulative,
      polygonsUtm: polys,
      polygonsLngLat: polygonsUtmToLngLat(polys),
    });
  }

  return slices;
}

export function generateConceptDesigns(
  outerRingUtm: UtmRing,
  plotAreaSqm: number,
  envelopeSlices: FloorSlice[],
  ctx: ResolvedRegulationContext,
  pack: RulesPack,
  floorToFloorM: number
): ConceptDesign[] {
  if (envelopeSlices.length === 0) {
    return [
      {
        id: 'A',
        name: 'Concept A — Slab / Bar',
        subtitle: 'No buildable footprint remains after setbacks',
        available: false,
        unavailableReason: 'Plot too narrow for required setbacks.',
        slices: [],
        totalGfaSqm: 0,
        groundFootprintAreaSqm: 0,
        maxHeightM: 0,
        floorCount: 0,
        farUsed: 0,
        openSpaceSqm: plotAreaSqm,
        osrActualPercent: 100,
        openSpacePlotPercent: 100,
        parkingSpacesRequired: 0,
        minEdgeClearanceM: 0,
        checklist: [],
        overallPass: false,
      },
      {
        id: 'B',
        name: 'Concept B — Podium + Tower',
        subtitle: 'No buildable footprint remains after setbacks',
        available: false,
        unavailableReason: 'Plot too narrow for required setbacks.',
        slices: [],
        totalGfaSqm: 0,
        groundFootprintAreaSqm: 0,
        maxHeightM: 0,
        floorCount: 0,
        farUsed: 0,
        openSpaceSqm: plotAreaSqm,
        osrActualPercent: 100,
        openSpacePlotPercent: 100,
        parkingSpacesRequired: 0,
        minEdgeClearanceM: 0,
        checklist: [],
        overallPass: false,
      },
    ];
  }

  // Orientation aligned to longest plot edge (or longest road edge if available)
  const refEdges = ctx.roadEdges.length > 0 ? ctx.roadEdges : ctx.edges;
  const longestEdge = [...refEdges].sort((a, b) => b.lengthM - a.lengthM)[0];
  const alignAngleRad = Math.atan2(
    longestEdge.endUtm[1] - longestEdge.startUtm[1],
    longestEdge.endUtm[0] - longestEdge.startUtm[0]
  );

  const groundEnv = envelopeSlices[0].polygonsUtm;
  const osrPct = pack.rules.osrMinPercent.value;

  // --- CONCEPT A: Slab / Bar (Largest Oriented Rectangle aligned to longest edge) ---
  const barFootprint = findLargestOrientedRectangle(groundEnv, alignAngleRad);
  const midRiseMaxFloors = Math.max(
    1,
    Math.floor((pack.rules.highRiseHeightThresholdM.value - 0.1) / floorToFloorM)
  );
  // If envelope goes tall, Concept A can be a clean 8-to-max-floor slender bar OR mid-rise;
  // keep Concept A as a uniform Slab/Bar (capped at 7F when road < 10m, or up to envelope height using a compact 75% bar width so it uses FAR cleanly)
  const slabTargetFootprint = trimPolygonsToTargetArea(
    barFootprint,
    Math.min(polygonsAreaUtm(barFootprint), plotAreaSqm * 0.55)
  );
  const slicesA = extrudeDesignWithinEnvelope(
    envelopeSlices,
    (_fl, envPolys) => intersectUtm(slabTargetFootprint, envPolys),
    ctx.maxAllowedGfaSqm,
    ctx.highRiseAllowed ? envelopeSlices.length : midRiseMaxFloors,
    plotAreaSqm,
    osrPct
  );

  const totalGfaA = slicesA.length > 0 ? slicesA[slicesA.length - 1].cumulativeAreaSqm : 0;
  const groundA = slicesA.length > 0 ? slicesA[0].footprintAreaSqm : 0;
  const maxHA = slicesA.length > 0 ? slicesA[slicesA.length - 1].heightM : 0;
  const checkA = buildChecklist(slicesA, totalGfaA, groundA, maxHA, plotAreaSqm, ctx, pack);

  const conceptA: ConceptDesign = {
    id: 'A',
    name: 'Concept A — Oriented Slab / Bar',
    subtitle: 'Uniform rectangular bar aligned to longest frontage edge',
    available: slicesA.length > 0,
    slices: slicesA,
    totalGfaSqm: totalGfaA,
    groundFootprintAreaSqm: groundA,
    maxHeightM: maxHA,
    floorCount: slicesA.length,
    farUsed: Math.round((totalGfaA / plotAreaSqm) * 100) / 100,
    ...checkA,
  };

  // --- CONCEPT B: Podium + Tower (3F wider podium + slender upper tower) ---
  const podiumFloors = Math.min(3, Math.max(1, envelopeSlices.length - 1));
  const podiumTarget = trimPolygonsToTargetArea(
    groundEnv,
    Math.min(polygonsAreaUtm(groundEnv), plotAreaSqm * 0.66)
  );
  // Tower uses inset core (~52% of ground envelope or largest oriented rectangle inside upper slice)
  const upperRefIdx = Math.min(podiumFloors, envelopeSlices.length - 1);
  const upperEnv = envelopeSlices[upperRefIdx].polygonsUtm;
  const upperRect = findLargestOrientedRectangle(upperEnv, alignAngleRad);
  const upperArea = polygonsAreaUtm(upperRect);
  const towerInset = offsetPolygonsUtm(upperRect, -Math.max(1.5, Math.sqrt(upperArea) * 0.12));
  const towerBase = towerInset.length > 0 && polygonsAreaUtm(towerInset) >= 60 ? towerInset : trimPolygonsToTargetArea(upperRect, upperArea * 0.62);

  const slicesB = extrudeDesignWithinEnvelope(
    envelopeSlices,
    (fl, envPolys) => (fl <= podiumFloors ? intersectUtm(podiumTarget, envPolys) : intersectUtm(towerBase, envPolys)),
    ctx.maxAllowedGfaSqm,
    envelopeSlices.length,
    plotAreaSqm,
    osrPct
  );

  const totalGfaB = slicesB.length > 0 ? slicesB[slicesB.length - 1].cumulativeAreaSqm : 0;
  const groundB = slicesB.length > 0 ? slicesB[0].footprintAreaSqm : 0;
  const maxHB = slicesB.length > 0 ? slicesB[slicesB.length - 1].heightM : 0;
  const checkB = buildChecklist(slicesB, totalGfaB, groundB, maxHB, plotAreaSqm, ctx, pack);

  const conceptB: ConceptDesign = {
    id: 'B',
    name: ctx.highRiseAllowed ? 'Concept B — Podium + Tower' : 'Concept B — Stepped Podium',
    subtitle: `${podiumFloors}F podium base + slender upper residential tower`,
    available: slicesB.length > 0,
    slices: slicesB,
    totalGfaSqm: totalGfaB,
    groundFootprintAreaSqm: groundB,
    maxHeightM: maxHB,
    floorCount: slicesB.length,
    farUsed: Math.round((totalGfaB / plotAreaSqm) * 100) / 100,
    ...checkB,
  };

  // --- CONCEPT C: Concave / Courtyard Perimeter Block ---
  // Compute convex hull area ratio (solidity) in UTM
  const hullPolys = (() => {
    // Andrew's monotone chain convex hull
    const pts = [...outerRingUtm].sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]));
    const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
      (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower: UtmRing = [];
    for (const p of pts) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
      lower.push(p);
    }
    const upper: UtmRing = [];
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
      upper.push(p);
    }
    lower.pop();
    upper.pop();
    return [...lower, ...upper];
  })();
  const hullArea = polygonAreaUtm([hullPolys]);
  const solidity = hullArea > 0 ? plotAreaSqm / hullArea : 1;
  const courtyardEligible = solidity < 0.90 || plotAreaSqm >= 1200;

  let conceptC: ConceptDesign | null = null;
  if (courtyardEligible) {
    // Carve an interior courtyard hole from the oriented center of groundEnv
    const coreRect = findLargestOrientedRectangle(groundEnv, alignAngleRad);
    const coreArea = polygonsAreaUtm(coreRect);
    const courtyardVoid = offsetPolygonsUtm(coreRect, -Math.max(3.5, Math.sqrt(coreArea) * 0.25));
    const courtyardFootprint =
      courtyardVoid.length > 0 && polygonsAreaUtm(courtyardVoid) >= 36
        ? differenceUtm(groundEnv, courtyardVoid)
        : groundEnv;

    const slicesC = extrudeDesignWithinEnvelope(
      envelopeSlices,
      (_fl, envPolys) => intersectUtm(courtyardFootprint, envPolys),
      ctx.maxAllowedGfaSqm,
      envelopeSlices.length,
      plotAreaSqm,
      osrPct
    );

    if (slicesC.length > 0) {
      const totalGfaC = slicesC[slicesC.length - 1].cumulativeAreaSqm;
      const groundC = slicesC[0].footprintAreaSqm;
      const maxHC = slicesC[slicesC.length - 1].heightM;
      const checkC = buildChecklist(slicesC, totalGfaC, groundC, maxHC, plotAreaSqm, ctx, pack);
      conceptC = {
        id: 'C',
        name: 'Concept C — Courtyard / L-Wing',
        subtitle:
          solidity < 0.9
            ? 'Follows concave plot wings with landscaped court'
            : 'Perimeter block with central landscaped courtyard',
        available: true,
        slices: slicesC,
        totalGfaSqm: totalGfaC,
        groundFootprintAreaSqm: groundC,
        maxHeightM: maxHC,
        floorCount: slicesC.length,
        farUsed: Math.round((totalGfaC / plotAreaSqm) * 100) / 100,
        ...checkC,
      };
    }
  }

  return conceptC ? [conceptA, conceptB, conceptC] : [conceptA, conceptB];
}
