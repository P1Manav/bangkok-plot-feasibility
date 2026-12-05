import { describe, expect, it } from 'vitest';
import os from 'node:os';
import proj4 from 'proj4';
import {
  clearFeasibilityCache,
  evaluateFeasibility,
  type FeasibilityInput,
  type FeasibilityResult,
  type FloorSlice,
  type PlotEdgeInput,
  type RulesPack,
} from '../src/engine';
import plan2013Raw from '../rules/plan2013.json';
import plan4thRaw from '../rules/plan4thDraft.json';

const plan2013 = plan2013Raw as unknown as RulesPack;
const plan4thDraft = plan4thRaw as unknown as RulesPack;

const IND_UTM47N = '+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs';
const IND_WGS84 = 'EPSG:4326';
const STUDY_ANCHOR_UTM: [number, number] = [673850, 1514900];
const BANG_CHAK_STATION: [number, number] = [100.6054, 13.6967];
const ROAD_WIDTH_CHOICES = [6, 8, 12, 18, 30] as const;

type Pt = [number, number];

// ---------- Independent deterministic PRNG ----------
function createRng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function indUtmToLngLat([x, y]: Pt): Pt {
  const [lon, lat] = proj4(IND_UTM47N, IND_WGS84, [x, y]);
  return [Math.round(lon * 1e7) / 1e7, Math.round(lat * 1e7) / 1e7];
}

function indLngLatToUtm([lon, lat]: Pt): Pt {
  const [x, y] = proj4(IND_WGS84, IND_UTM47N, [lon, lat]);
  return [x, y];
}

// ---------- Independent Euclidean geometry helpers (no imports from src/engine/polygonOps) ----------
function indShoelaceSignedArea(ring: Pt[]): number {
  if (ring.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    sum += x1 * y2 - x2 * y1;
  }
  return 0.5 * sum;
}

function indPolygonArea(poly: Pt[][]): number {
  if (poly.length === 0) return 0;
  let total = Math.abs(indShoelaceSignedArea(poly[0]));
  for (let h = 1; h < poly.length; h++) {
    total -= Math.abs(indShoelaceSignedArea(poly[h]));
  }
  return Math.max(0, total);
}

function indPolygonsArea(polys: Pt[][][]): number {
  let sum = 0;
  for (const p of polys) sum += indPolygonArea(p);
  return sum;
}

function indPointToSegmentDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  const t =
    lenSq > 1e-12
      ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq))
      : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function indOrient(a: Pt, b: Pt, c: Pt): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function indSegmentsIntersect(a1: Pt, a2: Pt, b1: Pt, b2: Pt): boolean {
  const o1 = indOrient(a1, a2, b1);
  const o2 = indOrient(a1, a2, b2);
  const o3 = indOrient(b1, b2, a1);
  const o4 = indOrient(b1, b2, a2);
  if ((o1 > 1e-6 && o2 < -1e-6 || o1 < -1e-6 && o2 > 1e-6) &&
      (o3 > 1e-6 && o4 < -1e-6 || o3 < -1e-6 && o4 > 1e-6)) {
    return true;
  }
  return false;
}

function indSegmentToSegmentDist(a1: Pt, a2: Pt, b1: Pt, b2: Pt): number {
  if (indSegmentsIntersect(a1, a2, b1, b2)) return 0;
  return Math.min(
    indPointToSegmentDist(a1, b1, b2),
    indPointToSegmentDist(a2, b1, b2),
    indPointToSegmentDist(b1, a1, a2),
    indPointToSegmentDist(b2, a1, a2)
  );
}

function indPointOnRingBoundary(pt: Pt, ring: Pt[], tol: number): boolean {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (indPointToSegmentDist(pt, a, b) <= tol) return true;
  }
  return false;
}

function indPointInRingStrictOrBoundary(pt: Pt, ring: Pt[], tol = 0.2): boolean {
  if (indPointOnRingBoundary(pt, ring, tol)) return true;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > pt[1]) !== (yj > pt[1])) {
      const xHit = ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi;
      if (pt[0] < xHit) inside = !inside;
    }
  }
  return inside;
}

function indPointInPolygons(pt: Pt, polys: Pt[][][], tol = 0.2): boolean {
  for (const poly of polys) {
    if (poly.length === 0) continue;
    if (!indPointInRingStrictOrBoundary(pt, poly[0], tol)) continue;
    let deepInHole = false;
    for (let h = 1; h < poly.length; h++) {
      if (!indPointOnRingBoundary(pt, poly[h], Math.abs(tol)) && indPointInRingStrictOrBoundary(pt, poly[h], 0)) {
        deepInHole = true;
        break;
      }
    }
    if (!deepInHole) return true;
  }
  return false;
}

function indSliceInsidePolygons(slicePolys: Pt[][][], outerPolys: Pt[][][], tol = 0.25): boolean {
  for (const poly of slicePolys) {
    if (poly.length === 0) continue;
    const outer = poly[0];
    for (let i = 0; i < outer.length; i++) {
      const a = outer[i];
      const b = outer[(i + 1) % outer.length];
      for (const t of [0, 0.25, 0.5, 0.75]) {
        const sample: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if (!indPointInPolygons(sample, outerPolys, tol)) {
          return false;
        }
      }
    }
  }
  return true;
}

function indMinDistPolygonsToSegment(polys: Pt[][][], a: Pt, b: Pt): number {
  let minD = Infinity;
  for (const poly of polys) {
    if (poly.length === 0) continue;
    const ring = poly[0];
    for (let i = 0; i < ring.length; i++) {
      const p1 = ring[i];
      const p2 = ring[(i + 1) % ring.length];
      const d = indSegmentToSegmentDist(p1, p2, a, b);
      if (d < minD) minD = d;
    }
  }
  return minD;
}

function indRequiredEdgeSetback(
  edge: PlotEdgeInput,
  sliceHeightM: number,
  isHighRiseOrXL: boolean,
  pack: RulesPack
): number {
  const r = pack.rules;
  if (isHighRiseOrXL) return r.highRiseAllSidesSetbackM.value;
  if (edge.role === 'road') {
    const w = edge.roadWidthM;
    if (w < 6 && sliceHeightM <= 8) {
      return Math.max(0, r.roadSetbackUnder6mRoadLowM.value - w * 0.5);
    }
    if (w < 10) {
      return Math.max(0, r.roadSetbackUnder10mRoadTallCenterlineM.value - w * 0.5);
    }
    if (w <= 20) return w * r.roadSetback10to20mRoadFraction.value;
    return r.roadSetbackOver20mRoadM.value;
  }
  return sliceHeightM <= 9
    ? r.neighbourSetbackUpTo9mM.value
    : r.neighbourSetback9to23mM.value;
}

function indHasNoNaN(val: unknown, path = 'root'): string | null {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? null : `Non-finite number ${val} at ${path}`;
  }
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) {
      const err = indHasNoNaN(val[i], `${path}[${i}]`);
      if (err) return err;
    }
    return null;
  }
  if (val && typeof val === 'object') {
    for (const [k, v] of Object.entries(val)) {
      const err = indHasNoNaN(v, `${path}.${k}`);
      if (err) return err;
    }
  }
  return null;
}

function generateStarPlot(rng: () => number): {
  ringLngLat: Pt[];
  ringUtm: Pt[];
  edges: PlotEdgeInput[];
} {
  const n = 3 + Math.floor(rng() * 9); // 3..11 vertices
  const baseRotation = rng() * Math.PI * 2;
  const rawAngles: number[] = [];
  for (let i = 0; i < n; i++) {
    const step = (Math.PI * 2) / n;
    const jitter = (rng() - 0.5) * step * 0.48;
    rawAngles.push(baseRotation + i * step + jitter);
  }
  rawAngles.sort((a, b) => a - b);

  const ringUtm: Pt[] = rawAngles.map((ang) => {
    const r = 8 + rng() * 70; // 8..78 m
    return [STUDY_ANCHOR_UTM[0] + Math.cos(ang) * r, STUDY_ANCHOR_UTM[1] + Math.sin(ang) * r];
  });

  // Ensure CCW order independently via shoelace
  if (indShoelaceSignedArea(ringUtm) < 0) {
    ringUtm.reverse();
  }
  const ringLngLat = ringUtm.map(indUtmToLngLat);

  // Randomize road vs neighbour roles (keep ~2% genuinely landlocked 0-road parcels)
  const allowZeroRoad = rng() < 0.02;
  const allowRoadProb = allowZeroRoad ? 0 : 0.35 + rng() * 0.35;
  const edges: PlotEdgeInput[] = [];
  for (let i = 0; i < n; i++) {
    const isRoad = rng() < allowRoadProb;
    const width = isRoad
      ? ROAD_WIDTH_CHOICES[Math.floor(rng() * ROAD_WIDTH_CHOICES.length)]
      : 0;
    edges.push({ index: i, role: isRoad ? 'road' : 'neighbour', roadWidthM: width });
  }
  if (!allowZeroRoad && !edges.some((e) => e.role === 'road')) {
    const pickIdx = Math.floor(rng() * n);
    edges[pickIdx] = {
      index: pickIdx,
      role: 'road',
      roadWidthM: ROAD_WIDTH_CHOICES[Math.floor(rng() * ROAD_WIDTH_CHOICES.length)],
    };
  }

  return { ringLngLat, ringUtm, edges };
}

function indCheckHeightPlaneSlice(
  slice: FloorSlice,
  plotEdgesUtm: Array<{ start: Pt; end: Pt; inwardNormal: Pt; edge: PlotEdgeInput }>,
  pack: RulesPack
): string | null {
  const roadEdges = plotEdgesUtm.filter((e) => e.edge.role === 'road');
  if (roadEdges.length === 0) return null;

  const slope = pack.rules.heightPlaneSlopeFactor.value;
  const cornerMax = pack.rules.cornerUnequalRoadMaxNarrowLengthM.value; // 60 m

  for (const road of roadEdges) {
    const widerRoads = roadEdges.filter((w) => w.edge.roadWidthM > road.edge.roadWidthM + 0.05);
    for (const poly of slice.polygonsUtm) {
      if (poly.length === 0) continue;
      const ring = poly[0];
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        for (const t of [0, 0.5]) {
          const pt: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          const d = indPointToSegmentDist(pt, road.start, road.end);
          const limit = slope * (d + road.edge.roadWidthM);
          if (slice.heightM <= limit + 0.18) continue;

          // Check whether a genuine documented corner / flanking exemption applies (MR 55 Cl. 45 / 46)
          let exempted = false;
          for (const wide of widerRoads) {
            const corners: Array<[Pt, Pt, Pt]> = [
              [road.start, road.end, wide.start],
              [road.start, road.end, wide.end],
              [road.end, road.start, wide.start],
              [road.end, road.start, wide.end],
            ];
            let shared: { corner: Pt; away: Pt } | null = null;
            for (const [nc, na, wpt] of corners) {
              if (Math.hypot(nc[0] - wpt[0], nc[1] - wpt[1]) <= 0.5) {
                shared = { corner: nc, away: na };
                break;
              }
            }
            if (shared) {
              const dx = shared.away[0] - shared.corner[0];
              const dy = shared.away[1] - shared.corner[1];
              const len = Math.hypot(dx, dy);
              const alongProj =
                len > 1e-6
                  ? ((pt[0] - shared.corner[0]) * dx + (pt[1] - shared.corner[1]) * dy) / len
                  : Infinity;
              const distFromWide = indPointToSegmentDist(pt, wide.start, wide.end);
              const wideLimit = slope * (distFromWide + wide.edge.roadWidthM);
              if (alongProj <= cornerMax + 0.25 && slice.heightM <= wideLimit + 0.18) {
                exempted = true;
                break;
              }
            } else {
              const dotN =
                road.inwardNormal[0] * wide.inwardNormal[0] +
                road.inwardNormal[1] * wide.inwardNormal[1];
              const segDist = indSegmentToSegmentDist(road.start, road.end, wide.start, wide.end);
              if (dotN < -0.35 && segDist <= cornerMax + 0.25) {
                const distFromWide = indPointToSegmentDist(pt, wide.start, wide.end);
                const wideLimit = slope * (distFromWide + wide.edge.roadWidthM);
                if (distFromWide <= cornerMax + 0.25 && slice.heightM <= wideLimit + 0.18) {
                  exempted = true;
                  break;
                }
              }
            }
          }
          if (!exempted) {
            return `slice ${slice.floorNumber}F (${slice.heightM}m) > 2*(${d.toFixed(2)}+${road.edge.roadWidthM})=${limit.toFixed(2)}m on edge ${road.edge.index}`;
          }
        }
      }
    }
  }
  return null;
}

describe('Phase 0 — Independent Property-Based Fuzz Harness (320 star plots)', () => {
  it('validates geometric, setback, height-plane, GFA/FAR invariants and collects QA baseline', () => {
    const rng = createRng(20261205);
    const TRIALS = 320;

    const timesMs: number[] = [];
    const checklistFailHistogram: Record<string, number> = {};
    const violationCounts = {
      exception: 0,
      nanOrInf: 0,
      envOutsidePlot: 0,
      conceptOutsideEnv: 0,
      heightPlaneBreach: 0,
      perEdgeSetbackBreach: 0,
      floorSumMismatch: 0,
      farExceeded: 0,
    };
    const sampleViolations: string[] = [];
    let noPassingConceptCount = 0;

    // Warm up JIT / proj4 / clipper2 before timing 320 trials across 3 cold passes
    for (let w = 0; w < 5; w++) {
      clearFeasibilityCache();
      evaluateFeasibility({
        plotRingLngLat: generateStarPlot(createRng(w + 1)).ringLngLat,
        edges: [{ index: 0, role: 'road', roadWidthM: 30 }],
        buildingTypeId: 'condo',
        rulesPack: plan2013,
        activeBonusIds: [],
        stationsLngLat: [BANG_CHAK_STATION],
      });
    }

    const inputs: Array<{
      trial: number;
      input: FeasibilityInput;
      pack: RulesPack;
      edges: PlotEdgeInput[];
    }> = [];
    for (let trial = 0; trial < TRIALS; trial++) {
      const { ringLngLat, edges } = generateStarPlot(rng);
      const pack = trial % 2 === 0 ? plan2013 : plan4thDraft;
      const useBonuses = rng() < 0.5;
      const eligibleBonuses = pack.bonuses.filter((b) => b.applicableToCondo).map((b) => b.id);
      const activeBonusIds = useBonuses
        ? eligibleBonuses.slice(0, 1 + Math.floor(rng() * eligibleBonuses.length))
        : [];
      inputs.push({
        trial,
        pack,
        edges,
        input: {
          plotRingLngLat: ringLngLat,
          edges,
          buildingTypeId: 'condo',
          rulesPack: pack,
          activeBonusIds,
          stationsLngLat: [BANG_CHAK_STATION],
        },
      });
    }

    const perTrialPasses: number[][] = Array.from({ length: TRIALS }, () => []);
    const passResults: FeasibilityResult[] = [];
    const PASSES = 3;
    for (let pass = 0; pass < PASSES; pass++) {
      for (let i = 0; i < TRIALS; i++) {
        clearFeasibilityCache();
        try {
          const res = evaluateFeasibility(inputs[i]!.input);
          perTrialPasses[i]!.push(res.computeTimeMs);
          if (pass === 0) passResults.push(res);
        } catch (err) {
          if (pass === 0) {
            violationCounts.exception++;
            sampleViolations.push(`Trial ${i} threw: ${err instanceof Error ? err.message : String(err)}`);
            passResults.push(null as unknown as FeasibilityResult);
          }
        }
      }
    }

    for (let i = 0; i < TRIALS; i++) {
      const s = [...perTrialPasses[i]!].sort((a, b) => a - b);
      if (s.length > 0) timesMs.push(s[Math.floor(s.length / 2)]!);
    }

    for (let trial = 0; trial < TRIALS; trial++) {
      const { pack, edges } = inputs[trial]!;
      const res = passResults[trial];
      if (!res) continue;

      const nanErr = indHasNoNaN(res);
      if (nanErr) {
        violationCounts.nanOrInf++;
        if (sampleViolations.length < 30) sampleViolations.push(`Trial ${trial} NaN: ${nanErr}`);
      }

      if (!res.valid) continue;

      // Recompute plot vertices independently from LngLat (no engine polygonOps)
      const indPlotUtmRing = res.plotPolygonLngLat[0].slice(0, -1).map(indLngLatToUtm);
      const indPlotPoly: Pt[][][] = [[indPlotUtmRing]];
      const indPlotArea = indPolygonArea(indPlotPoly[0]);

      const plotEdgesUtm = res.edges.map((e, idx) => {
        const s = indLngLatToUtm(e.startLngLat);
        const en = indLngLatToUtm(e.endLngLat);
        const dx = en[0] - s[0];
        const dy = en[1] - s[1];
        const len = Math.hypot(dx, dy);
        return {
          start: s,
          end: en,
          inwardNormal: (len > 1e-6 ? [-dy / len, dx / len] : [0, 1]) as Pt,
          edge: edges[idx] ?? { index: idx, role: e.role, roadWidthM: e.roadWidthM },
        };
      });

      // Histogram of checklist failures across available concepts
      const availConcepts = res.concepts.filter((c) => c.available);
      if (!availConcepts.some((c) => c.overallPass)) {
        noPassingConceptCount++;
        const hasExplainableReason =
          availConcepts.length === 0
            ? res.concepts.some((c) => Boolean(c.unavailableReason && c.unavailableReason.length > 5))
            : availConcepts.some((c) => c.checklist.some((item) => !item.pass && item.reason.length > 5));
        expect(hasExplainableReason).toBe(true);
      }
      for (const c of availConcepts) {
        for (const item of c.checklist) {
          if (!item.pass) {
            checklistFailHistogram[item.id] = (checklistFailHistogram[item.id] ?? 0) + 1;
          }
        }
      }

      // Check envelope invariants
      let envPolySum = 0;
      const envIsHighRise =
        res.envelopeMaxHeightM >= pack.rules.highRiseHeightThresholdM.value ||
        res.envelopeCappedGfaSqm >= pack.rules.extraLargeGfaThresholdSqm.value;

      for (const slice of res.allowedEnvelopeSlices) {
        if (!indSliceInsidePolygons(slice.polygonsUtm, indPlotPoly, 0.35)) {
          violationCounts.envOutsidePlot++;
          if (sampleViolations.length < 30) {
            sampleViolations.push(`Trial ${trial}: env slice ${slice.floorNumber}F outside plot`);
          }
        }

        const hpErr = indCheckHeightPlaneSlice(slice, plotEdgesUtm, pack);
        if (hpErr) {
          violationCounts.heightPlaneBreach++;
          if (sampleViolations.length < 30) {
            sampleViolations.push(`Trial ${trial} ENV height plane: ${hpErr}`);
          }
        }

        for (const pe of plotEdgesUtm) {
          const req = indRequiredEdgeSetback(pe.edge, res.envelopeMaxHeightM, envIsHighRise, pack);
          const minD = indMinDistPolygonsToSegment(slice.polygonsUtm, pe.start, pe.end);
          if (minD + 0.15 < req) {
            violationCounts.perEdgeSetbackBreach++;
            if (sampleViolations.length < 30) {
              sampleViolations.push(
                `Trial ${trial} ENV setback edge ${pe.edge.index} (${pe.edge.role} ${pe.edge.roadWidthM}m) slice ${slice.floorNumber}F (${slice.heightM}m): dist ${minD.toFixed(2)}m < req ${req.toFixed(2)}m`
              );
            }
          }
        }

        envPolySum += indPolygonsArea(slice.polygonsUtm);
      }

      if (Math.abs(envPolySum - res.envelopeCappedGfaSqm) > Math.max(1.5, res.allowedEnvelopeSlices.length * 0.15)) {
        violationCounts.floorSumMismatch++;
        if (sampleViolations.length < 30) {
          sampleViolations.push(
            `Trial ${trial} ENV GFA mismatch: polySum=${envPolySum.toFixed(2)} reported=${res.envelopeCappedGfaSqm}`
          );
        }
      }
      if (envPolySum > res.effectiveFarCap * indPlotArea + 2.0) {
        violationCounts.farExceeded++;
        if (sampleViolations.length < 30) {
          sampleViolations.push(`Trial ${trial} ENV exceeds FAR: ${envPolySum.toFixed(1)} > ${(res.effectiveFarCap * indPlotArea).toFixed(1)}`);
        }
      }

      // Check concept invariants
      for (const c of availConcepts) {
        let conceptPolySum = 0;
        const cIsHighRise =
          c.maxHeightM >= pack.rules.highRiseHeightThresholdM.value ||
          c.totalGfaSqm >= pack.rules.extraLargeGfaThresholdSqm.value;

        for (const slice of c.slices) {
          const envSlice = res.allowedEnvelopeSlices.find((e) => e.floorNumber === slice.floorNumber);
          if (!envSlice || !indSliceInsidePolygons(slice.polygonsUtm, envSlice.polygonsUtm, 0.35)) {
            violationCounts.conceptOutsideEnv++;
            if (sampleViolations.length < 30) {
              sampleViolations.push(`Trial ${trial} Concept ${c.id} slice ${slice.floorNumber}F outside envelope`);
            }
          }

          const hpErr = indCheckHeightPlaneSlice(slice, plotEdgesUtm, pack);
          if (hpErr) {
            violationCounts.heightPlaneBreach++;
            if (sampleViolations.length < 30) {
              sampleViolations.push(`Trial ${trial} Concept ${c.id} height plane: ${hpErr}`);
            }
          }

          for (const pe of plotEdgesUtm) {
            const req = indRequiredEdgeSetback(pe.edge, c.maxHeightM, cIsHighRise, pack);
            const minD = indMinDistPolygonsToSegment(slice.polygonsUtm, pe.start, pe.end);
            if (minD + 0.15 < req) {
              violationCounts.perEdgeSetbackBreach++;
              if (sampleViolations.length < 30) {
                sampleViolations.push(
                  `Trial ${trial} Concept ${c.id} setback edge ${pe.edge.index} slice ${slice.floorNumber}F (${slice.heightM}m): dist ${minD.toFixed(2)}m < req ${req.toFixed(2)}m`
                );
              }
            }
          }

          conceptPolySum += indPolygonsArea(slice.polygonsUtm);
        }

        if (Math.abs(conceptPolySum - c.totalGfaSqm) > Math.max(1.5, c.slices.length * 0.15)) {
          violationCounts.floorSumMismatch++;
          if (sampleViolations.length < 30) {
            sampleViolations.push(
              `Trial ${trial} Concept ${c.id} GFA mismatch: polySum=${conceptPolySum.toFixed(2)} reported=${c.totalGfaSqm}`
            );
          }
        }
        if (conceptPolySum > res.effectiveFarCap * indPlotArea + 2.0) {
          violationCounts.farExceeded++;
          if (sampleViolations.length < 30) {
            sampleViolations.push(
              `Trial ${trial} Concept ${c.id} exceeds FAR: ${conceptPolySum.toFixed(1)} > ${(res.effectiveFarCap * indPlotArea).toFixed(1)}`
            );
          }
        }
      }
    }

    const sortedTimes = [...timesMs].sort((a, b) => a - b);
    const p50 = sortedTimes[Math.floor(sortedTimes.length * 0.5)] ?? 0;
    const p95 = sortedTimes[Math.floor(sortedTimes.length * 0.95)] ?? 0;
    const maxTime = sortedTimes[sortedTimes.length - 1] ?? 0;
    const noPassPct = ((noPassingConceptCount / TRIALS) * 100).toFixed(1);
    const defaultBudget = process.env.CI === 'true' ? 100 : 50;
    const p95BudgetMs = Number(process.env.FUZZ_P95_BUDGET_MS ?? defaultBudget);
    const cpus = os.cpus();

    console.log('\n=== FUZZ SUMMARY (320 random star plots, median of 3 passes) ===');
    console.log(`Machine: ${cpus[0]?.model ?? 'unknown'} (${cpus.length} threads, ${os.platform()}/${os.arch()}, ${Math.round(os.totalmem() / 1e9)} GB RAM)`);
    console.log(`No passing concept: ${noPassingConceptCount}/${TRIALS} (${noPassPct}%)`);
    console.log(`Compute time ms (median-of-3): p50=${p50.toFixed(2)} p95=${p95.toFixed(2)} max=${maxTime.toFixed(2)} (p95 budget=${p95BudgetMs} ms)`);
    console.log('Checklist failure histogram:', JSON.stringify(checklistFailHistogram));
    console.log('Invariant violation counts:', JSON.stringify(violationCounts));
    if (sampleViolations.length > 0) {
      console.log('Sample violations (first 15):\n' + sampleViolations.slice(0, 15).join('\n'));
    }

    expect(violationCounts.exception).toBe(0);
    expect(violationCounts.nanOrInf).toBe(0);
    expect(violationCounts.envOutsidePlot).toBe(0);
    expect(violationCounts.conceptOutsideEnv).toBe(0);
    expect(violationCounts.heightPlaneBreach).toBe(0);
    expect(violationCounts.perEdgeSetbackBreach).toBe(0);
    expect(violationCounts.floorSumMismatch).toBe(0);
    expect(violationCounts.farExceeded).toBe(0);
    expect(noPassingConceptCount / TRIALS).toBeLessThan(0.05);
    // Scalable CI performance gate: assert median-of-3 p95 < budget; max recorded for telemetry only
    expect(p95).toBeLessThan(p95BudgetMs);
  }, 90_000);
});
