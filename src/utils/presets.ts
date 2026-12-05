import type { LngLatRing, PlotEdgeInput } from '../engine';
import { toLngLat } from '../engine/projection';

export interface PlotPreset {
  id: string;
  label: string;
  description: string;
  center: [number, number];
  ring: LngLatRing;
  edges: PlotEdgeInput[];
}

// Anchors flush on Sukhumvit Rd East Side in Phra Khanong (BTS Bang Chak - Punnawithi)
const SUKHUMVIT_ANCHOR_UTM: [number, number] = [673634, 1514915];
const SOI_INTERIOR_UTM: [number, number] = [674180, 1514840];
const CORNER_ANCHOR_UTM: [number, number] = [673698, 1514775];

function rotPolyUtm(
  origin: [number, number],
  pts: Array<[number, number]>,
  angleDeg: number
): LngLatRing {
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return pts.map(([x, y]) =>
    toLngLat([origin[0] + x * c - y * s, origin[1] + x * s + y * c])
  );
}

function ringCenter(ring: LngLatRing): [number, number] {
  let sx = 0;
  let sy = 0;
  for (const [x, y] of ring) {
    sx += x;
    sy += y;
  }
  return [sx / ring.length, sy / ring.length];
}

const lSukhumvitRing = rotPolyUtm(
  SUKHUMVIT_ANCHOR_UTM,
  [
    [0, 0],
    [60, 0],
    [60, 26],
    [28, 26],
    [28, 56],
    [0, 56],
  ],
  -24
);

const soi6mRing = rotPolyUtm(
  SOI_INTERIOR_UTM,
  [
    [0, 0],
    [44, 0],
    [44, 30],
    [0, 30],
  ],
  -20
);

const cornerRing = rotPolyUtm(
  CORNER_ANCHOR_UTM,
  [
    [0, 0],
    [46, 0],
    [46, 40],
    [0, 40],
  ],
  -24
);

export const PLOT_PRESETS: PlotPreset[] = [
  {
    id: 'l-sukhumvit',
    label: 'L-Shape (Sukhumvit 30m)',
    description: 'Concave L-shaped parcel fronting Sukhumvit Rd near BTS Bang Chak (~2,400 m²)',
    center: ringCenter(lSukhumvitRing),
    ring: lSukhumvitRing,
    edges: [
      { index: 0, role: 'neighbour', roadWidthM: 0 },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
      { index: 4, role: 'neighbour', roadWidthM: 0 },
      {
        index: 5,
        role: 'road',
        roadWidthM: 30,
        roadName: 'ถนนสุขุมวิท (Sukhumvit Rd)',
        osmEstimated: false,
        widthSource: 'bma_dpw_official',
        widthSourceNote: 'Official BMA DPW GIS ROAD_WIDTH = 30.0 m (ถนนสุขุมวิท)',
      },
    ],
  },
  {
    id: 'soi-6m',
    label: '6 m Soi Plot',
    description: 'Interior residential plot on a 6 m soi (~1,320 m²), capped <23 m & <10,000 m²',
    center: ringCenter(soi6mRing),
    ring: soi6mRing,
    edges: [
      { index: 0, role: 'road', roadWidthM: 6, roadName: 'Soi Sukhumvit 95 (6 m)', osmEstimated: true },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
    ],
  },
  {
    id: 'corner-unequal',
    label: 'Corner Plot (30m + 8m)',
    description: 'Corner parcel fronting 30 m Sukhumvit & 8 m soi (MR55 Cl. 46 unequal road rule)',
    center: ringCenter(cornerRing),
    ring: cornerRing,
    edges: [
      { index: 0, role: 'road', roadWidthM: 8, roadName: 'Soi Sukhumvit 97 (8 m)', osmEstimated: true },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      {
        index: 3,
        role: 'road',
        roadWidthM: 30,
        roadName: 'ถนนสุขุมวิท (Sukhumvit Rd)',
        osmEstimated: false,
        widthSource: 'bma_dpw_official',
        widthSourceNote: 'Official BMA DPW GIS ROAD_WIDTH = 30.0 m (ถนนสุขุมวิท)',
      },
    ],
  },
];
