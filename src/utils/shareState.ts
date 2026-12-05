import type {
  AssumptionOverrides,
  LngLatRing,
  ParkingStrategy,
  PlotEdgeInput,
  SetbackBandMode,
} from '../engine';

export const MAX_SHARE_TOKEN_LENGTH = 4096;

export interface ShareableAppState {
  plotRingLngLat: LngLatRing;
  edges: PlotEdgeInput[];
  buildingTypeId: string;
  packId: 'plan2013' | 'plan4thDraft';
  activeBonusIds: string[];
  parkingStrategy: ParkingStrategy;
  setbackBandMode: SetbackBandMode;
  assumptionOverrides: AssumptionOverrides;
}

interface CompactPayloadV1 {
  v: 1;
  p: Array<[number, number]>;
  e: Array<[number, 0 | 1, number, 0 | 1, 0 | 1, string?]>;
  bt: string;
  pk: 'plan2013' | 'plan4thDraft';
  bn: string[];
  ps: 0 | 1;
  sb: 0 | 1;
  ov?: AssumptionOverrides;
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(b64u: string): string {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/**
 * Encodes current app state into a plain alphanumeric-underscore `#bkk1_<token>` URL hash.
 */
export function encodeShareStateToken(state: ShareableAppState): string {
  const payload: CompactPayloadV1 = {
    v: 1,
    p: state.plotRingLngLat.map(([lon, lat]) => [
      Math.round(lon * 1e6) / 1e6,
      Math.round(lat * 1e6) / 1e6,
    ]),
    e: state.edges.map((edge) => {
      const tuple: [number, 0 | 1, number, 0 | 1, 0 | 1, string?] = [
        edge.index,
        edge.role === 'road' ? 1 : 0,
        Math.round(edge.roadWidthM * 100) / 100,
        edge.confirmedWidth ? 1 : 0,
        edge.osmEstimated === false ? 0 : 1,
      ];
      if (edge.roadName) tuple.push(edge.roadName.slice(0, 48));
      return tuple;
    }),
    bt: state.buildingTypeId,
    pk: state.packId,
    bn: [...state.activeBonusIds],
    ps: state.parkingStrategy === 'podium' ? 1 : 0,
    sb: state.setbackBandMode === 'per_wall' ? 1 : 0,
  };
  if (Object.keys(state.assumptionOverrides).length > 0) {
    payload.ov = state.assumptionOverrides;
  }
  return `bkk1_${toBase64Url(JSON.stringify(payload))}`;
}

export function decodeShareStateToken(
  rawHash: string
): { ok: true; state: ShareableAppState } | { ok: false; error: string } {
  const token = rawHash.startsWith('#') ? rawHash.slice(1).trim() : rawHash.trim();
  if (!token) {
    return { ok: false, error: 'Empty share token.' };
  }
  if (token.length > MAX_SHARE_TOKEN_LENGTH) {
    return {
      ok: false,
      error: `Share link token is oversized (${token.length} > ${MAX_SHARE_TOKEN_LENGTH} chars); loaded default plot.`,
    };
  }
  if (!/^bkk1_[A-Za-z0-9_-]+$/.test(token)) {
    return {
      ok: false,
      error: 'Invalid or malformed share hash token; loaded default plot.',
    };
  }

  let parsed: CompactPayloadV1;
  try {
    parsed = JSON.parse(fromBase64Url(token.slice(5))) as CompactPayloadV1;
  } catch {
    return {
      ok: false,
      error: 'Corrupted share link payload; loaded default plot.',
    };
  }

  if (
    !parsed ||
    parsed.v !== 1 ||
    !Array.isArray(parsed.p) ||
    parsed.p.length < 3 ||
    parsed.p.length > 60
  ) {
    return {
      ok: false,
      error: 'Unsupported share link version or vertex count; loaded default plot.',
    };
  }

  for (const pt of parsed.p) {
    if (
      !Array.isArray(pt) ||
      pt.length !== 2 ||
      !Number.isFinite(pt[0]) ||
      !Number.isFinite(pt[1]) ||
      pt[0] < 99 ||
      pt[0] > 102 ||
      pt[1] < 12 ||
      pt[1] > 15
    ) {
      return {
        ok: false,
        error: 'Share link coordinates are outside valid Thailand WGS84 bounds; loaded default plot.',
      };
    }
  }

  const validBts = new Set(['condo', 'office', 'hotel', 'mixed_use']);
  const buildingTypeId = validBts.has(parsed.bt) ? parsed.bt : 'condo';
  const packId = parsed.pk === 'plan4thDraft' ? 'plan4thDraft' : 'plan2013';

  const edges: PlotEdgeInput[] = [];
  if (Array.isArray(parsed.e)) {
    for (const item of parsed.e) {
      if (!Array.isArray(item) || item.length < 5) continue;
      const idx = Number(item[0]);
      const isRoad = item[1] === 1;
      const width = Number(item[2]);
      const confirmed = item[3] === 1;
      const est = item[4] === 1;
      if (!Number.isInteger(idx) || idx < 0 || idx >= parsed.p.length) continue;
      edges.push({
        index: idx,
        role: isRoad ? 'road' : 'neighbour',
        roadWidthM: isRoad && Number.isFinite(width) ? Math.max(1, Math.min(80, width)) : 0,
        confirmedWidth: confirmed,
        osmEstimated: confirmed ? false : est,
        widthSource: confirmed ? 'user_confirmed' : est ? 'shared_estimate' : 'verified_shared',
        roadName: typeof item[5] === 'string' ? item[5] : undefined,
      });
    }
  }

  const ov: AssumptionOverrides = {};
  if (parsed.ov && typeof parsed.ov === 'object') {
    const checkNum = (val: unknown, lo: number, hi: number): number | undefined =>
      typeof val === 'number' && Number.isFinite(val) && val >= lo && val <= hi ? val : undefined;
    const avgUnit = checkNum(parsed.ov.avgCondoUnitSizeSqm, 18, 250);
    const f2f = checkNum(parsed.ov.floorToFloorMeters, 2.6, 6.0);
    const podF2f = checkNum(parsed.ov.podiumFloorToFloorMeters, 2.8, 6.5);
    const pkgSqm = checkNum(parsed.ov.parkingSpaceAreaAllowanceSqm, 15, 50);
    const baseCap = checkNum(parsed.ov.maxBasementParkingLevels, 1, 8);
    if (avgUnit !== undefined) ov.avgCondoUnitSizeSqm = avgUnit;
    if (f2f !== undefined) ov.floorToFloorMeters = f2f;
    if (podF2f !== undefined) ov.podiumFloorToFloorMeters = podF2f;
    if (pkgSqm !== undefined) ov.parkingSpaceAreaAllowanceSqm = pkgSqm;
    if (baseCap !== undefined) ov.maxBasementParkingLevels = Math.round(baseCap);
  }

  return {
    ok: true,
    state: {
      plotRingLngLat: parsed.p,
      edges,
      buildingTypeId,
      packId,
      activeBonusIds: Array.isArray(parsed.bn) ? parsed.bn.filter((x) => typeof x === 'string') : [],
      parkingStrategy: parsed.ps === 1 ? 'podium' : 'basement',
      setbackBandMode: parsed.sb === 1 ? 'per_wall' : 'whole_building',
      assumptionOverrides: ov,
    },
  };
}
