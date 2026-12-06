import proj4 from 'proj4';
import type { LngLatPolygon, LngLatRing, UtmPolygon, UtmRing } from './types';

export const UTM47N = '+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs';
export const WGS84 = 'EPSG:4326';

const UTM47N_CONVERTER = proj4(WGS84, UTM47N);

export function toUtm([lon, lat]: [number, number]): [number, number] {
  const [x, y] = UTM47N_CONVERTER.forward([lon, lat]);
  return [x, y];
}

export function toLngLat([x, y]: [number, number]): [number, number] {
  const [lon, lat] = UTM47N_CONVERTER.inverse([x, y]);
  return [Math.round(lon * 1e7) / 1e7, Math.round(lat * 1e7) / 1e7];
}

export function ringToUtm(ring: LngLatRing): UtmRing {
  return ring.map(toUtm);
}

export function ringToLngLat(ring: UtmRing): LngLatRing {
  const mapped = ring.map(toLngLat);
  if (mapped.length >= 3) {
    const first = mapped[0];
    const last = mapped[mapped.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      mapped.push([first[0], first[1]]);
    }
  }
  return mapped;
}

export function polygonsUtmToLngLat(polys: UtmPolygon[]): LngLatPolygon[] {
  return polys.map((poly) => poly.map(ringToLngLat));
}

export function signedAreaUtm(ring: UtmRing): number {
  if (ring.length < 3) return 0;
  let sum = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % n];
    sum += x1 * y2 - x2 * y1;
  }
  return sum * 0.5;
}

export function polygonAreaUtm(poly: UtmPolygon): number {
  if (poly.length === 0) return 0;
  let total = Math.abs(signedAreaUtm(poly[0]));
  for (let i = 1; i < poly.length; i++) {
    total -= Math.abs(signedAreaUtm(poly[i]));
  }
  return Math.max(0, total);
}

export function polygonsAreaUtm(polys: UtmPolygon[]): number {
  let sum = 0;
  for (const p of polys) {
    sum += polygonAreaUtm(p);
  }
  return sum;
}

export function ringPerimeterUtm(ring: UtmRing): number {
  if (ring.length < 2) return 0;
  let total = 0;
  const n = ring.length;
  const isClosed =
    ring[0][0] === ring[n - 1][0] && ring[0][1] === ring[n - 1][1];
  const limit = isClosed ? n - 1 : n;
  for (let i = 0; i < limit; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % n];
    total += Math.hypot(x2 - x1, y2 - y1);
  }
  return total;
}
