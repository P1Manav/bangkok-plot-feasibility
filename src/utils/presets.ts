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

// Anchors inside Phra Khanong study corridor (Sukhumvit 93–97, near BTS Bang Chak)
const SUKHUMVIT_ANCHOR_UTM: [number, number] = [673672, 1514925];
const SOI_INTERIOR_UTM: [number, number] = [674180, 1514840];
const CORNER_ANCHOR_UTM: [number, number] = [673760, 1514730];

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

export const PLOT_PRESETS: PlotPreset[] = [
  {
    id: 'l-sukhumvit',
    label: 'L-Shape (Sukhumvit 30m)',
    description: 'Concave L-shaped parcel fronting Sukhumvit Rd near BTS Bang Chak (~2,200 m²)',
    center: [100.6059, 13.6968],
    ring: rotPolyUtm(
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
    ),
    edges: [
      { index: 0, role: 'neighbour', roadWidthM: 0 },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'neighbour', roadWidthM: 0 },
      { index: 4, role: 'neighbour', roadWidthM: 0 },
      { index: 5, role: 'road', roadWidthM: 30, roadName: 'ถนนสุขุมวิท (Sukhumvit Rd)' },
    ],
  },
  {
    id: 'soi-6m',
    label: '6 m Soi Plot',
    description: 'Interior residential plot on a 6 m soi (~1,320 m²), capped <23 m & <10,000 m²',
    center: [100.6105, 13.6958],
    ring: rotPolyUtm(
      SOI_INTERIOR_UTM,
      [
        [0, 0],
        [44, 0],
        [44, 30],
        [0, 30],
      ],
      -20
    ),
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
    center: [100.6068, 13.6950],
    ring: rotPolyUtm(
      CORNER_ANCHOR_UTM,
      [
        [0, 0],
        [46, 0],
        [46, 40],
        [0, 40],
      ],
      -24
    ),
    edges: [
      { index: 0, role: 'road', roadWidthM: 8, roadName: 'Soi Sukhumvit 97 (8 m)', osmEstimated: true },
      { index: 1, role: 'neighbour', roadWidthM: 0 },
      { index: 2, role: 'neighbour', roadWidthM: 0 },
      { index: 3, role: 'road', roadWidthM: 30, roadName: 'ถนนสุขุมวิท (Sukhumvit Rd)' },
    ],
  },
];
