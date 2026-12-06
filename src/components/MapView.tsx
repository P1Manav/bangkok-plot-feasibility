import { circle as turfCircle } from '@turf/turf';
import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { TerraDraw, TerraDrawModeUndoRedo, TerraDrawPolygonMode, TerraDrawSelectMode } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import type { Feature, FeatureCollection, LineString, Polygon } from 'geojson';
import type { FloorSlice, GhostStage, LngLatRing } from '../engine';
import { useAppStore, type HistorySnapshot } from '../store/useAppStore';
import { normalizePlotRingCcw } from '../utils/osmRoadPrefill';
import { PLOT_PRESETS } from '../utils/presets';
import {
  buildConceptArchitecturalLayers,
  buildEnvelopeDecorations,
  computeOutwardEdgeBadgePositions,
  prepareContextBuildings,
} from '../utils/massDecorations';

import type { ThreeSiteLayerController } from './threeSiteLayer';

const OPENFREEMAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const CUSTOM_LAYER_PREFIXES = ['nasa-', 'three-', 'study-zone', 'context-', 'ghost-', 'concept-', 'envelope-', 'plot-', 'td-'];
const MAPLIBRE_SITE_LAYER_IDS = [
  'concept-shadow-fill',
  'ghost-plot-3d',
  'ghost-setbacks-3d',
  'ghost-height_plane-3d',
  'ghost-caps-3d',
  'ghost-far_mass-3d',
  'concept-trim-3d',
  'concept-slices-3d',
  'envelope-decorations-3d',
];

function applySkyForAltitude(map: maplibregl.Map, theme: 'light' | 'dark', isSpaceMode: boolean): void {
  const mapWithSky = map as maplibregl.Map & {
    setSky?: (spec: Record<string, unknown>) => void;
  };
  if (typeof mapWithSky.setSky !== 'function') return;
  try {
    if (isSpaceMode) {
      mapWithSky.setSky({
        'sky-color': '#02040a',
        'sky-horizon-blend': 0.08,
        'horizon-color': '#1e40af',
        'horizon-fog-blend': 0.12,
        'fog-color': '#02040a',
        'fog-ground-blend': 0.0,
        'atmosphere-blend': 0.38,
      });
    } else {
      mapWithSky.setSky(
        theme === 'dark'
          ? {
              'sky-color': '#080e1a',
              'sky-horizon-blend': 0.55,
              'horizon-color': '#182438',
              'horizon-fog-blend': 0.72,
              'fog-color': '#111827',
              'fog-ground-blend': 0.42,
              'atmosphere-blend': 0.6,
            }
          : {
              'sky-color': '#7dd3fc',
              'sky-horizon-blend': 0.5,
              'horizon-color': '#e0f2fe',
              'horizon-fog-blend': 0.55,
              'fog-color': '#f2efe9',
              'fog-ground-blend': 0.22,
              'atmosphere-blend': 0.45,
            }
      );
    }
  } catch {
    // Optional in fallback WebGL drivers
  }
}

function applyBasemapTheme(map: maplibregl.Map, theme: 'light' | 'dark', isSpaceMode = false): void {
  const style = map.getStyle();
  if (!style?.layers) return;

  for (const layer of style.layers) {
    if (CUSTOM_LAYER_PREFIXES.some((p) => layer.id.startsWith(p))) continue;
    // Hide built-in OpenFreeMap buildings & pale natural_earth relief so Blue Marble + 2.5D context render cleanly
    if (/building|natural_earth/i.test(layer.id)) {
      map.setLayoutProperty(layer.id, 'visibility', 'none');
      continue;
    }

    const lid = layer.id.toLowerCase();
    try {
      if (layer.type === 'background') {
        map.setPaintProperty(
          layer.id,
          'background-color',
          isSpaceMode ? '#1c3e2f' : theme === 'dark' ? '#111620' : '#f4f0e8'
        );
      } else if (layer.type === 'fill') {
        if (/water/.test(lid)) {
          map.setPaintProperty(
            layer.id,
            'fill-color',
            isSpaceMode ? '#061f40' : theme === 'dark' ? '#123152' : '#9ed2f7'
          );
        } else if (/park|green|wood|grass|landcover|cemetery|pitch/.test(lid)) {
          map.setPaintProperty(
            layer.id,
            'fill-color',
            isSpaceMode ? '#1f4430' : theme === 'dark' ? '#173828' : '#c9e8b2'
          );
        } else if (/hospital|school/.test(lid)) {
          map.setPaintProperty(
            layer.id,
            'fill-color',
            isSpaceMode ? '#1f4430' : theme === 'dark' ? '#242234' : '#f3e8d8'
          );
        } else if (/landuse|residential|commercial|industrial|aerodrome/.test(lid)) {
          map.setPaintProperty(
            layer.id,
            'fill-color',
            isSpaceMode ? '#1c3b2d' : theme === 'dark' ? '#18202d' : '#ede8df'
          );
        }
      } else if (layer.type === 'line') {
        if (/water/.test(lid)) {
          map.setPaintProperty(
            layer.id,
            'line-color',
            isSpaceMode ? '#0b2d56' : theme === 'dark' ? '#19416b' : '#85c3f2'
          );
        } else if (/highway|motorway|trunk|primary/.test(lid)) {
          map.setPaintProperty(layer.id, 'line-color', theme === 'dark' ? '#d97706' : '#f5b841');
        } else if (/road|street|secondary|tertiary|minor|service|path|track|rail|transit/.test(lid)) {
          map.setPaintProperty(layer.id, 'line-color', theme === 'dark' ? '#334155' : '#e0dcd2');
        } else if (/boundary|admin/.test(lid)) {
          map.setPaintProperty(
            layer.id,
            'line-color',
            isSpaceMode ? 'rgba(148, 197, 255, 0.45)' : theme === 'dark' ? '#475569' : '#94a3b8'
          );
        }
      } else if (layer.type === 'symbol') {
        map.setPaintProperty(
          layer.id,
          'text-color',
          isSpaceMode ? '#f1f5f9' : theme === 'dark' ? '#e2e8f0' : '#334155'
        );
        map.setPaintProperty(
          layer.id,
          'text-halo-color',
          isSpaceMode ? 'rgba(2, 6, 18, 0.88)' : theme === 'dark' ? '#0b1018' : '#ffffff'
        );
      }
    } catch {
      // Some vector layers use data expressions not scalar paint overrides; ignore safely
    }
  }

  if (map.getLayer('space-bg')) {
    map.setPaintProperty(
      'space-bg',
      'background-color',
      isSpaceMode ? '#02040a' : theme === 'dark' ? '#0f1722' : '#efeae0'
    );
  }

  applySkyForAltitude(map, theme, isSpaceMode);
}

function slicesToGeoJSON(slices: FloorSlice[], extraProps?: Record<string, unknown>): FeatureCollection<Polygon> {
  const features: Feature<Polygon>[] = [];
  for (const s of slices) {
    for (const poly of s.polygonsLngLat) {
      if (poly.length === 0 || poly[0].length < 4) continue;
      features.push({
        type: 'Feature',
        properties: {
          floorNumber: s.floorNumber,
          minHeight: s.minHeightM,
          facadeBase: Math.min(s.heightM, s.minHeightM + 0.24),
          height: s.heightM,
          topHeight: Math.max(s.minHeightM + 0.05, s.heightM),
          area: s.footprintAreaSqm,
          useType: s.useType ?? 'Envelope',
          netArea: s.netUsableAreaSqm ?? 0,
          coreArea: s.coreAreaSqm ?? 0,
          units: s.estimatedUnitsOrKeys ?? 0,
          ...extraProps,
        },
        geometry: {
          type: 'Polygon',
          coordinates: poly,
        },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

const LOCAL_BASE_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    'earth-local': {
      type: 'image',
      url: '/data/earth-bluemarble-2k.webp',
      coordinates: [
        [-180, 85.051129],
        [180, 85.051129],
        [180, -85.051129],
        [-180, -85.051129],
      ],
    },
  },
  layers: [
    {
      id: 'space-bg',
      type: 'background',
      paint: { 'background-color': '#02040a' },
    },
    {
      id: 'earth-local-layer',
      type: 'raster',
      source: 'earth-local',
      paint: {
        'raster-opacity': ['interpolate', ['linear'], ['zoom'], 6.8, 1, 9.8, 0.52, 12.2, 0],
        'raster-fade-duration': 0,
      },
    },
  ],
};

function computeCameraSightlineOccluders(
  buildings: FeatureCollection<Polygon> | undefined,
  ring: LngLatRing,
  bearingDeg: number,
  maxDistanceM = 60
): { occluderIndices: Set<number>; totalBlockedHeightM: number } {
  const occluderIndices = new Set<number>();
  let totalBlockedHeightM = 0;
  if (!buildings || buildings.features.length === 0 || ring.length < 3) {
    return { occluderIndices, totalBlockedHeightM };
  }
  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length;
  const cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  const scaleX = Math.cos((cy * Math.PI) / 180) * 111320;
  const scaleY = 110540;

  let maxSpanSq = 0;
  for (const [x, y] of ring) {
    const dx = (x - cx) * scaleX;
    const dy = (y - cy) * scaleY;
    maxSpanSq = Math.max(maxSpanSq, dx * dx + dy * dy);
  }
  const plotRadiusM = Math.sqrt(maxSpanSq);
  const corridorHalfWidthM = Math.max(20, Math.min(44, plotRadiusM + 10));

  // MapLibre bearing B looks toward (sin B, cos B); plot->camera direction is (-sin B, -cos B).
  const rad = (bearingDeg * Math.PI) / 180;
  const toCamX = -Math.sin(rad);
  const toCamY = -Math.cos(rad);
  const perpX = Math.cos(rad);
  const perpY = -Math.sin(rad);

  for (let i = 0; i < buildings.features.length; i++) {
    const f = buildings.features[i];
    const outer = f.geometry.coordinates[0];
    if (!outer || outer.length < 3) continue;
    let bx = 0;
    let by = 0;
    for (const pt of outer) {
      bx += pt[0];
      by += pt[1];
    }
    bx = (bx / outer.length - cx) * scaleX;
    by = (by / outer.length - cy) * scaleY;

    const along = bx * toCamX + by * toCamY;
    if (along <= plotRadiusM * 0.45 || along > maxDistanceM + plotRadiusM) continue;
    const perp = Math.abs(bx * perpX + by * perpY);
    if (perp > corridorHalfWidthM) continue;
    const h = Number(f.properties?.['height'] ?? 9);
    if (h < 7) continue;
    occluderIndices.add(i);
    totalBlockedHeightM += h;
  }
  return { occluderIndices, totalBlockedHeightM };
}

function chooseUnoccludedBearing(
  ring: LngLatRing,
  buildings?: FeatureCollection<Polygon>
): number {
  const candidates = [-22, 38, -78, 128, -135, 85];
  if (!buildings || buildings.features.length === 0) return -22;
  let bestBearing = -22;
  let bestScore = Infinity;
  for (const b of candidates) {
    const { totalBlockedHeightM } = computeCameraSightlineOccluders(buildings, ring, b, 60);
    if (totalBlockedHeightM === 0) return b;
    if (totalBlockedHeightM < bestScore) {
      bestScore = totalBlockedHeightM;
      bestBearing = b;
    }
  }
  return bestBearing;
}

function frameRingOnMap(
  map: maplibregl.Map,
  ring: LngLatRing,
  duration = 550,
  buildings?: FeatureCollection<Polygon>
): void {
  if (ring.length < 3) return;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const midLat = (minY + maxY) * 0.5;
  const spanM = Math.max(
    (maxX - minX) * Math.cos((midLat * Math.PI) / 180) * 111320,
    (maxY - minY) * 110540
  );
  const bearing = chooseUnoccludedBearing(ring, buildings);
  const isSmallPlot = spanM < 45;
  map.fitBounds(
    [
      [minX, minY],
      [maxX, maxY],
    ],
    {
      padding: isSmallPlot
        ? { top: 96, bottom: 122, left: 88, right: 88 }
        : { top: 88, bottom: 112, left: 74, right: 74 },
      pitch: isSmallPlot ? 52 : 48,
      bearing,
      maxZoom: isSmallPlot ? 18.2 : 17.6,
      duration,
    }
  );
}

function coalesceGhostSlices(slices: FloorSlice[]): FloorSlice[] {
  if (slices.length <= 1) return slices;
  const merged: FloorSlice[] = [];
  let prevKey = '';
  for (const s of slices) {
    const key = `${s.footprintAreaSqm.toFixed(2)}:${s.polygonsLngLat.length}:${s.polygonsLngLat[0]?.[0]?.length ?? 0}`;
    if (merged.length > 0 && key === prevKey) {
      const top = merged[merged.length - 1];
      merged[merged.length - 1] = { ...top, heightM: s.heightM };
    } else {
      merged.push(s);
      prevKey = key;
    }
  }
  return merged;
}

function ringKey(ring: LngLatRing): string {
  return ring.map(([x, y]) => `${x.toFixed(6)},${y.toFixed(6)}`).join(';');
}

export function MapView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const drawRef = useRef<TerraDraw | null>(null);
  const edgeMarkersRef = useRef<maplibregl.Marker[]>([]);
  const mapLoadedRef = useRef(false);
  const [mapLoaded, setMapLoaded] = useState(false);
  const initialBuildingsPushedRef = useRef(false);
  const lastSyncedKeyRef = useRef<string>('');
  const suppressDrawSyncRef = useRef(false);
  const dragStartSnapshotRef = useRef<HistorySnapshot | null>(null);
  const selectEdgeRef = useRef<(idx: number | null) => void>(() => {});

  const siteData = useAppStore((s) => s.siteData);
  const theme = useAppStore((s) => s.theme);
  const drawMode = useAppStore((s) => s.drawMode);
  const clearCounter = useAppStore((s) => s.clearCounter);
  const plotSyncCounter = useAppStore((s) => s.plotSyncCounter);
  const cameraFrameCounter = useAppStore((s) => s.cameraFrameCounter);
  const introPlaying = useAppStore((s) => s.introPlaying);
  const setIntroPlaying = useAppStore((s) => s.setIntroPlaying);
  const skipIntro = useAppStore((s) => s.skipIntro);
  const plotRingLngLat = useAppStore((s) => s.plotRingLngLat);
  const lastFramedCounterRef = useRef(-1);
  const introActiveRef = useRef(false);
  const introStartCounterRef = useRef(-1);
  const introTimerRef = useRef<number | null>(null);
  const isSpaceSkyRef = useRef(false);
  const [isSpaceSky, setIsSpaceSky] = useState(
    () => typeof window !== 'undefined' && useAppStore.getState().shouldPlayIntroOnEnter
  );
  const selectedEdgeIndex = useAppStore((s) => s.selectedEdgeIndex);
  const selectedConceptId = useAppStore((s) => s.selectedConceptId);
  const ghostVisibility = useAppStore((s) => s.ghostVisibility);
  const dataLayers = useAppStore((s) => s.dataLayers);
  const resolvedLowPower = useAppStore((s) => s.resolvedLowPower);
  const reportFpsDrop = useAppStore((s) => s.reportFpsDrop);
  const sunAzimuthDeg = useAppStore((s) => s.sunAzimuthDeg);
  const packId = useAppStore((s) => s.packId);
  const result = useAppStore((s) => s.result);
  const threeCtrlRef = useRef<ThreeSiteLayerController | null>(null);
  const [threeReady, setThreeReady] = useState(false);
  const nearBuildingsRef = useRef<FeatureCollection<Polygon>>({ type: 'FeatureCollection', features: [] });
  const [nearBuildingsTick, setNearBuildingsTick] = useState(0);

  const updatePlotFromDraw = useAppStore((s) => s.updatePlotFromDraw);
  const captureSnapshot = useAppStore((s) => s.captureSnapshot);
  const recordHistoryFromSnapshot = useAppStore((s) => s.recordHistoryFromSnapshot);
  const registerDrawHandlers = useAppStore((s) => s.registerDrawHandlers);
  const clearPlot = useAppStore((s) => s.clearPlot);
  const setDrawMode = useAppStore((s) => s.setDrawMode);
  const selectEdge = useAppStore((s) => s.selectEdge);
  selectEdgeRef.current = selectEdge;

  const selectedConcept = useMemo(
    () => result?.concepts.find((c) => c.id === selectedConceptId && c.available) ?? null,
    [result, selectedConceptId]
  );

  // Initialize MapLibre (globe projection + NASA GIBS space-to-street) + TerraDraw once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const st0 = useAppStore.getState();
    const reducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const wantsIntro = st0.shouldPlayIntroOnEnter && !reducedMotion;
    introActiveRef.current = wantsIntro;
    introStartCounterRef.current = st0.cameraFrameCounter;
    if (wantsIntro) {
      st0.setIntroPlaying(true);
    }

    const startRing = st0.plotRingLngLat.length >= 3 ? st0.plotRingLngLat : PLOT_PRESETS[0].ring;
    const startCenter: [number, number] = [
      startRing.reduce((s, p) => s + p[0], 0) / startRing.length,
      startRing.reduce((s, p) => s + p[1], 0) / startRing.length,
    ];

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: LOCAL_BASE_STYLE,
      center: wantsIntro ? [62, 16] : startCenter,
      zoom: wantsIntro ? 0.9 : 17.5,
      pitch: wantsIntro ? 8 : 52,
      bearing: wantsIntro ? -8 : -22,
      maxPitch: 75,
    });
    map.on('error', () => {
      // Optional remote vector/imagery tile failures must never surface uncaught errors; local assets remain active.
    });

    map.once('style.load', () => {
      try {
        map.setProjection({ type: 'globe' });
      } catch {
        // Fallback to Mercator on unsupported contexts
      }
      applyBasemapTheme(map, useAppStore.getState().theme, wantsIntro || map.getZoom() < 11.8);
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    mapRef.current = map;

    const interruptIntroFromUser = () => {
      if (!introActiveRef.current) return;
      if (introTimerRef.current !== null) {
        window.clearTimeout(introTimerRef.current);
        introTimerRef.current = null;
      }
      introActiveRef.current = false;
      useAppStore.getState().setIntroPlaying(false);
    };
    const canvasEl = map.getCanvas();
    canvasEl.addEventListener('pointerdown', interruptIntroFromUser, { passive: true });
    canvasEl.addEventListener('wheel', interruptIntroFromUser, { passive: true });
    canvasEl.addEventListener('touchstart', interruptIntroFromUser, { passive: true });

    map.on('load', () => {
      mapLoadedRef.current = true;
      try {
        map.setProjection({ type: 'globe' });
      } catch {
        // Fallback to Mercator on unsupported contexts
      }
      const startSpaceMode = wantsIntro || map.getZoom() < 11.8;
      isSpaceSkyRef.current = startSpaceMode;
      setIsSpaceSky(startSpaceMode);
      applyBasemapTheme(map, useAppStore.getState().theme, startSpaceMode);

      // Optional online enhancements (OpenFreeMap Liberty vector street tiles + mid-zoom NASA GIBS)
      // Bundled earth-local + offline geojson roads/landuse/buildings always render first with zero network reliance.
      void (async () => {
        try {
          const styleResp = await fetch(OPENFREEMAP_STYLE, { signal: AbortSignal.timeout(2500) });
          if (!styleResp.ok || !mapLoadedRef.current || mapRef.current !== map) return;
          const styleJson = (await styleResp.json()) as maplibregl.StyleSpecification;
          if (!styleJson.sources || !Array.isArray(styleJson.layers)) return;
          for (const [srcId, srcSpec] of Object.entries(styleJson.sources)) {
            if (!map.getSource(srcId)) {
              map.addSource(srcId, srcSpec);
            }
          }
          const insertBefore = map.getLayer('study-zone-fill') ? 'study-zone-fill' : undefined;
          for (const lyr of styleJson.layers) {
            if (lyr.type === 'background' || lyr.id.includes('building-3d') || map.getLayer(lyr.id)) {
              continue;
            }
            try {
              map.addLayer(lyr, insertBefore);
            } catch {
              // Skip vendor layers referencing unsupported sprite/glyph entries in minimal stubs
            }
          }
          applyBasemapTheme(map, useAppStore.getState().theme, map.getZoom() < 10.8);
        } catch {
          // Offline or blocked external host: keep offline local vector + bundled Earth canvas silently
        }
      })();

      void (async () => {
        try {
          const probe = await fetch(
            'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/GoogleMapsCompatible_Level8/3/6/4.jpeg',
            { signal: AbortSignal.timeout(2500) }
          );
          if (!probe.ok || !mapLoadedRef.current || mapRef.current !== map || map.getSource('nasa-gibs-bluemarble')) {
            return;
          }
          map.addSource('nasa-gibs-bluemarble', {
            type: 'raster',
            tiles: [
              'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg',
            ],
            tileSize: 256,
            maxzoom: 8,
            attribution: 'NASA Earth Observatory / GIBS',
          });
          const insertBefore = map.getLayer('study-zone-fill') ? 'study-zone-fill' : undefined;
          map.addLayer(
            {
              id: 'nasa-gibs-earth',
              type: 'raster',
              source: 'nasa-gibs-bluemarble',
              paint: {
                'raster-opacity': ['interpolate', ['linear'], ['zoom'], 6.2, 0, 7.2, 0.88, 10.5, 0.35, 11.8, 0],
                'raster-fade-duration': 150,
              },
            },
            insertBefore
          );
        } catch {
          // Offline/blocked GIBS: bundled earth-bluemarble-2k.webp handles space/orbital view cleanly
        }
      })();

      // Static site context sources
      const emptyFC: FeatureCollection = { type: 'FeatureCollection', features: [] };
      map.addSource('study-zone', { type: 'geojson', data: emptyFC });
      map.addSource('context-landuse', { type: 'geojson', data: emptyFC });
      map.addSource('context-roads', { type: 'geojson', data: emptyFC });
      map.addSource('context-buildings', { type: 'geojson', data: emptyFC });
      map.addSource('context-buildings-lowconf', { type: 'geojson', data: emptyFC });
      map.addSource('context-buildings-occluders', { type: 'geojson', data: emptyFC });
      map.addSource('context-buildings-far', { type: 'geojson', data: emptyFC });
      map.addSource('context-stations', { type: 'geojson', data: emptyFC });
      map.addSource('context-stations-tod', { type: 'geojson', data: emptyFC });

      // Ghost & concept sources
      const stages: GhostStage[] = ['plot', 'setbacks', 'height_plane', 'caps', 'far_mass'];
      for (const st of stages) {
        map.addSource(`ghost-${st}`, { type: 'geojson', data: emptyFC });
      }
      map.addSource('envelope-decorations', { type: 'geojson', data: emptyFC });
      map.addSource('concept-shadow', { type: 'geojson', data: emptyFC });
      map.addSource('concept-slices', { type: 'geojson', data: emptyFC });
      map.addSource('concept-trim', { type: 'geojson', data: emptyFC });
      map.addSource('plot-edges', { type: 'geojson', data: emptyFC });

      // 1. Landuse tint, 500 m BTS TOD catchment & Study zone overlay
      map.addLayer({
        id: 'context-landuse-fill',
        type: 'fill',
        source: 'context-landuse',
        paint: {
          'fill-color': [
            'match',
            ['coalesce', ['get', 'landuse'], ['get', 'leisure'], 'other'],
            ['grass', 'recreation_ground', 'orchard', 'park', 'meadow'],
            '#22c55e',
            ['commercial', 'retail'],
            '#f97316',
            ['residential'],
            '#60a5fa',
            ['industrial', 'construction'],
            '#94a3b8',
            '#cbd5e1',
          ],
          'fill-opacity': 0.22,
        },
      });
      map.addLayer({
        id: 'context-stations-tod-fill',
        type: 'fill',
        source: 'context-stations-tod',
        paint: {
          'fill-color': '#059669',
          'fill-opacity': 0.06,
        },
      });
      map.addLayer({
        id: 'context-stations-tod-line',
        type: 'line',
        source: 'context-stations-tod',
        paint: {
          'line-color': '#059669',
          'line-width': 1.5,
          'line-dasharray': [4, 3],
          'line-opacity': 0.65,
        },
      });
      map.addLayer({
        id: 'study-zone-fill',
        type: 'fill',
        source: 'study-zone',
        paint: {
          'fill-color': '#ea580c',
          'fill-opacity': 0.07,
        },
      });
      map.addLayer({
        id: 'study-zone-line',
        type: 'line',
        source: 'study-zone',
        paint: {
          'line-color': '#ea580c',
          'line-width': 2.5,
          'line-dasharray': [5, 3],
          'line-opacity': 0.9,
        },
      });

      // 2. Context roads coloured by ROW width class (verified solid vs estimated dashed)
      map.addLayer({
        id: 'context-roads-line',
        type: 'line',
        source: 'context-roads',
        filter: ['==', ['get', 'widthVerified'], true],
        paint: {
          'line-color': [
            'step',
            ['coalesce', ['get', 'width'], 6],
            '#64748b',
            12,
            '#0284c7',
            30,
            '#ea580c',
          ],
          'line-width': ['interpolate', ['linear'], ['zoom'], 13, 1.5, 17, 5],
          'line-opacity': 0.78,
        },
      });
      map.addLayer({
        id: 'context-roads-estimated',
        type: 'line',
        source: 'context-roads',
        filter: ['!=', ['get', 'widthVerified'], true],
        paint: {
          'line-color': [
            'step',
            ['coalesce', ['get', 'width'], 6],
            '#64748b',
            12,
            '#0284c7',
            30,
            '#ea580c',
          ],
          'line-width': ['interpolate', ['linear'], ['zoom'], 13, 1.2, 17, 3.6],
          'line-dasharray': [3, 2.5],
          'line-opacity': 0.62,
        },
      });

      // 3. Context 3D buildings (ground contact AO + estimated dashed outline + vertical gradient near/far)
      map.addLayer({
        id: 'context-buildings-ground-ao',
        type: 'fill',
        source: 'context-buildings',
        paint: {
          'fill-color': '#0f172a',
          'fill-opacity': 0.12,
        },
      });
      map.addLayer({
        id: 'context-buildings-estimated-outline',
        type: 'line',
        source: 'context-buildings',
        filter: ['==', ['get', 'heightSource'], 'heuristic_continuous'],
        paint: {
          'line-color': '#d97706',
          'line-width': 1.25,
          'line-dasharray': [2, 2],
          'line-opacity': 0.55,
        },
      });
      map.addLayer({
        id: 'context-buildings-far-3d',
        type: 'fill-extrusion',
        source: 'context-buildings-far',
        paint: {
          'fill-extrusion-color': '#cbd5e1',
          'fill-extrusion-height': ['number', ['get', 'height'], 9],
          'fill-extrusion-base': ['number', ['get', 'minHeight'], 0],
          'fill-extrusion-opacity': 0.56,
          'fill-extrusion-vertical-gradient': true,
        },
      });
      map.addLayer({
        id: 'context-buildings-3d',
        type: 'fill-extrusion',
        source: 'context-buildings',
        paint: {
          'fill-extrusion-color': '#cbd5e1',
          'fill-extrusion-height': ['number', ['get', 'height'], 9],
          'fill-extrusion-base': ['number', ['get', 'minHeight'], 0],
          'fill-extrusion-opacity': 0.94,
          'fill-extrusion-vertical-gradient': true,
        },
      });
      map.addLayer({
        id: 'context-buildings-lowconf-3d',
        type: 'fill-extrusion',
        source: 'context-buildings-lowconf',
        paint: {
          'fill-extrusion-color': '#ece7dc',
          'fill-extrusion-height': ['number', ['get', 'height'], 18],
          'fill-extrusion-base': ['number', ['get', 'minHeight'], 0],
          'fill-extrusion-opacity': 0.54,
          'fill-extrusion-vertical-gradient': true,
        },
      });
      map.addLayer({
        id: 'context-buildings-occluders-3d',
        type: 'fill-extrusion',
        source: 'context-buildings-occluders',
        paint: {
          'fill-extrusion-color': '#cbd5e1',
          'fill-extrusion-height': ['number', ['get', 'height'], 9],
          'fill-extrusion-base': ['number', ['get', 'minHeight'], 0],
          'fill-extrusion-opacity': 0.18,
          'fill-extrusion-vertical-gradient': true,
        },
      });

      // 4. Subtle ground shadow under active concept mass + ghost rule layers
      map.addLayer({
        id: 'concept-shadow-fill',
        type: 'fill',
        source: 'concept-shadow',
        paint: {
          'fill-color': '#0f172a',
          'fill-opacity': 0.16,
        },
      });
      map.addLayer({
        id: 'ghost-plot-3d',
        type: 'fill-extrusion',
        source: 'ghost-plot',
        paint: {
          'fill-extrusion-color': '#64748b',
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': ['get', 'minHeight'],
          'fill-extrusion-opacity': 0.12,
        },
      });
      map.addLayer({
        id: 'ghost-setbacks-3d',
        type: 'fill-extrusion',
        source: 'ghost-setbacks',
        paint: {
          'fill-extrusion-color': '#9333ea',
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': ['get', 'minHeight'],
          'fill-extrusion-opacity': 0.22,
        },
      });
      map.addLayer({
        id: 'ghost-height_plane-3d',
        type: 'fill-extrusion',
        source: 'ghost-height_plane',
        paint: {
          'fill-extrusion-color': '#0891b2',
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': ['get', 'minHeight'],
          'fill-extrusion-opacity': 0.25,
        },
      });
      map.addLayer({
        id: 'ghost-caps-3d',
        type: 'fill-extrusion',
        source: 'ghost-caps',
        paint: {
          'fill-extrusion-color': '#d97706',
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': ['get', 'minHeight'],
          'fill-extrusion-opacity': 0.28,
        },
      });
      map.addLayer({
        id: 'ghost-far_mass-3d',
        type: 'fill-extrusion',
        source: 'ghost-far_mass',
        paint: {
          'fill-extrusion-color': '#2563eb',
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': ['get', 'minHeight'],
          'fill-extrusion-opacity': 0.1,
        },
      });
      // 5. Active Concept Design 3D floors (drawn BEFORE outer translucent far_mass cage; recessed glass eliminates z-fighting)
      map.addLayer({
        id: 'concept-trim-3d',
        type: 'fill-extrusion',
        source: 'concept-trim',
        paint: {
          'fill-extrusion-color': [
            'case',
            ['==', ['get', 'kind'], 'parapet'],
            '#334155',
            '#1e293b',
          ],
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': ['get', 'minHeight'],
          'fill-extrusion-opacity': 0.98,
        },
      });
      map.addLayer({
        id: 'concept-slices-3d',
        type: 'fill-extrusion',
        source: 'concept-slices',
        paint: {
          'fill-extrusion-color': [
            'match',
            ['get', 'useType'],
            'Parking',
            '#64748b',
            'Retail / Podium',
            '#f97316',
            'Office',
            '#0ea5e9',
            'Hotel',
            '#8b5cf6',
            '#14b8a6',
          ],
          'fill-extrusion-height': ['get', 'topHeight'],
          'fill-extrusion-base': ['get', 'facadeBase'],
          'fill-extrusion-opacity': 0.98,
        },
      });
      map.addLayer({
        id: 'envelope-decorations-3d',
        type: 'fill-extrusion',
        source: 'envelope-decorations',
        paint: {
          'fill-extrusion-color': '#3b82f6',
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': ['get', 'minHeight'],
          'fill-extrusion-opacity': 0.72,
        },
      });

      // 6. Plot edge roles overlay & clickable line hit-target
      map.addLayer({
        id: 'plot-edges-hit',
        type: 'line',
        source: 'plot-edges',
        paint: {
          'line-color': '#000000',
          'line-width': 18,
          'line-opacity': 0.01,
        },
      });
      map.addLayer({
        id: 'plot-edges-line',
        type: 'line',
        source: 'plot-edges',
        paint: {
          'line-color': [
            'case',
            ['==', ['get', 'selected'], 1],
            '#0f62fe',
            ['==', ['get', 'role'], 'road'],
            '#f59e0b',
            '#64748b',
          ],
          'line-width': [
            'case',
            ['==', ['get', 'selected'], 1],
            5.5,
            3.5,
          ],
        },
      });

      // 7. BTS stations
      map.addLayer({
        id: 'context-stations-circle',
        type: 'circle',
        source: 'context-stations',
        paint: {
          'circle-radius': 7,
          'circle-color': '#059669',
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff',
        },
      });
      map.addLayer({
        id: 'context-stations-label',
        type: 'symbol',
        source: 'context-stations',
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Regular'],
          'text-size': 11,
          'text-offset': [0, 1.3],
          'text-anchor': 'top',
        },
        paint: {
          'text-color': '#065f46',
          'text-halo-color': '#ffffff',
          'text-halo-width': 1.5,
        },
      });

      // Edge click interactions on boundary line
      const handleEdgeClick = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
        const idx = e.features?.[0]?.properties?.['index'];
        if (typeof idx === 'number') {
          selectEdgeRef.current(idx);
        }
      };
      map.on('click', 'plot-edges-hit', handleEdgeClick);
      map.on('mouseenter', 'plot-edges-hit', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'plot-edges-hit', () => {
        map.getCanvas().style.cursor = '';
      });

      // Initialize TerraDraw
      const draw = new TerraDraw({
        adapter: new TerraDrawMapLibreGLAdapter({ map }),
        undoRedo: {
          modeLevel: new TerraDrawModeUndoRedo({ maxStackSize: 50 }),
        },
        modes: [
          new TerraDrawPolygonMode({
            styles: {
              fillColor: '#0f62fe',
              fillOpacity: 0.1,
              outlineColor: '#0f62fe',
              outlineWidth: 2,
              closingPointColor: '#0f62fe',
              closingPointWidth: 5,
            },
          }),
          new TerraDrawSelectMode({
            flags: {
              polygon: {
                feature: {
                  draggable: true,
                  coordinates: {
                    midpoints: true,
                    draggable: true,
                    deletable: true,
                  },
                },
              },
            },
            styles: {
              selectedPolygonColor: '#0f62fe',
              selectedPolygonFillOpacity: 0.03,
              selectedPolygonOutlineColor: '#0f62fe',
              selectedPolygonOutlineWidth: 1.5,
              selectionPointColor: '#ffffff',
              selectionPointOutlineColor: '#0f62fe',
              selectionPointOutlineWidth: 2,
              selectionPointWidth: typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches ? 6 : 4,
              midPointColor: '#0f62fe',
              midPointOutlineColor: '#ffffff',
              midPointOutlineWidth: 1.5,
              midPointWidth: typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches ? 4.5 : 3,
            },
          }),
        ],
      });

      draw.start();
      draw.setMode(useAppStore.getState().drawMode);
      drawRef.current = draw;

      // Sync initial plot into TerraDraw
      const initRing = useAppStore.getState().plotRingLngLat;
      if (initRing.length >= 3) {
        const closed = [...initRing, initRing[0]];
        suppressDrawSyncRef.current = true;
        const added = draw.addFeatures([
          {
            type: 'Feature',
            geometry: { type: 'Polygon', coordinates: [closed] },
            properties: { mode: 'polygon' },
          },
        ]);
        lastSyncedKeyRef.current = ringKey(initRing);
        if (added[0]?.id && useAppStore.getState().drawMode === 'select') {
          draw.selectFeature(added[0].id);
        }
        suppressDrawSyncRef.current = false;
      }

      draw.on('change', (_ids, type) => {
        if (suppressDrawSyncRef.current) return;
        if (type !== 'update' && type !== 'create' && type !== 'delete') return;
        const snapshot = draw.getSnapshot();
        const polys = snapshot.filter((f) => f.geometry.type === 'Polygon' && !f.properties?.['currentlyDrawing']);
        if (polys.length === 0) return;
        const latest = polys[polys.length - 1];
        const coords = (latest.geometry as Polygon).coordinates[0] as LngLatRing;
        if (coords.length < 4) return;
        const normalized = normalizePlotRingCcw(coords);
        const key = ringKey(normalized);
        if (key === lastSyncedKeyRef.current) return;
        const isSelecting = draw.getMode() === 'select';
        if (isSelecting && !dragStartSnapshotRef.current) {
          dragStartSnapshotRef.current = captureSnapshot();
        }
        lastSyncedKeyRef.current = key;
        updatePlotFromDraw(normalized, true, { recordHistory: !isSelecting, label: 'Reshape plot' });
      });

      draw.on('finish', (finishedId) => {
        if (suppressDrawSyncRef.current) return;
        const modeBefore = draw.getMode();
        const snapshot = draw.getSnapshot();
        // Keep only the newly drawn polygon so single-plot editing stays crisp
        const others = snapshot.filter((f) => f.id !== finishedId && f.geometry.type === 'Polygon').map((f) => f.id as string);
        if (others.length > 0) {
          suppressDrawSyncRef.current = true;
          draw.removeFeatures(others);
          suppressDrawSyncRef.current = false;
        }
        const finished = snapshot.find((f) => f.id === finishedId);
        if (finished && finished.geometry.type === 'Polygon') {
          const coords = finished.geometry.coordinates[0] as LngLatRing;
          const normalized = normalizePlotRingCcw(coords);
          lastSyncedKeyRef.current = ringKey(normalized);
          if (modeBefore === 'polygon') {
            dragStartSnapshotRef.current = null;
            updatePlotFromDraw(normalized, false, { recordHistory: true, label: 'Draw plot' });
          } else {
            updatePlotFromDraw(normalized, true, { recordHistory: false });
            if (dragStartSnapshotRef.current) {
              recordHistoryFromSnapshot(dragStartSnapshotRef.current, 'Reshape plot');
              dragStartSnapshotRef.current = null;
            }
          }
        } else if (dragStartSnapshotRef.current) {
          recordHistoryFromSnapshot(dragStartSnapshotRef.current, 'Reshape plot');
          dragStartSnapshotRef.current = null;
        }
        setDrawMode('select');
        draw.setMode('select');
        draw.selectFeature(finishedId);
      });

      const updateMarkersAndSpaceByZoom = () => {
        const z = map.getZoom();
        const show = z >= 13.5 && !introActiveRef.current;
        for (const m of edgeMarkersRef.current) {
          m.getElement().style.display = show ? '' : 'none';
        }
        const nextSpace = z < 10.8;
        if (nextSpace !== isSpaceSkyRef.current) {
          isSpaceSkyRef.current = nextSpace;
          setIsSpaceSky(nextSpace);
          applyBasemapTheme(map, useAppStore.getState().theme, nextSpace);
        }
      };
      map.on('zoom', updateMarkersAndSpaceByZoom);

      // Lazy-load Three.js site model custom layer (falls back automatically to MapLibre fill-extrusion if unavailable)
      void import('./threeSiteLayer')
        .then(({ ThreeSiteLayerController }) => {
          if (!mapLoadedRef.current || mapRef.current !== map) return;
          const ctrl = new ThreeSiteLayerController();
          map.addLayer(ctrl, 'plot-edges-hit');
          if (ctrl.isHealthy()) {
            threeCtrlRef.current = ctrl;
            for (const lid of MAPLIBRE_SITE_LAYER_IDS) {
              if (map.getLayer(lid)) map.setLayoutProperty(lid, 'visibility', 'none');
            }
            setThreeReady(true);
          } else {
            if (map.getLayer(ctrl.id)) map.removeLayer(ctrl.id);
          }
        })
        .catch(() => {
          // Keep MapLibre fill-extrusion site layers active as automatic fallback
        });

      setMapLoaded(true);

      if (introActiveRef.current) {
        const curRing = useAppStore.getState().plotRingLngLat;
        const flyRing = curRing.length >= 3 ? curRing : PLOT_PRESETS[0].ring;
        const targetCenter: [number, number] = [
          flyRing.reduce((s, p) => s + p[0], 0) / flyRing.length,
          flyRing.reduce((s, p) => s + p[1], 0) / flyRing.length,
        ];
        // Brief orbital glide in deep space before descending cleanly to Phra Khanong (<= 2.65 s total)
        map.easeTo({
          center: [82, 15],
          zoom: 1.05,
          pitch: 10,
          bearing: -10,
          duration: 620,
          essential: false,
        });
        introTimerRef.current = window.setTimeout(() => {
          introTimerRef.current = null;
          if (!introActiveRef.current || mapRef.current !== map) return;
          map.flyTo({
            center: targetCenter,
            zoom: 17.35,
            pitch: 52,
            bearing: -22,
            duration: 1900,
            curve: 1.45,
            essential: false,
          });
          map.once('moveend', () => {
            if (!introActiveRef.current) return;
            introActiveRef.current = false;
            useAppStore.getState().setIntroPlaying(false);
            const latestRing = useAppStore.getState().plotRingLngLat;
            if (latestRing.length >= 3) {
              frameRingOnMap(map, latestRing, 280, nearBuildingsRef.current);
            }
          });
        }, 680);
      }
    });

    const onWindowPointerUp = () => {
      if (dragStartSnapshotRef.current) {
        recordHistoryFromSnapshot(dragStartSnapshotRef.current, 'Reshape plot');
        dragStartSnapshotRef.current = null;
      }
    };
    window.addEventListener('pointerup', onWindowPointerUp);

    registerDrawHandlers(
      () => {
        const d = drawRef.current;
        if (d && d.getMode() === 'polygon' && d.getModeState() === 'drawing' && d.canUndo()) {
          return d.undo();
        }
        return false;
      },
      () => {
        const d = drawRef.current;
        if (d && d.getMode() === 'polygon' && d.getModeState() === 'drawing') {
          clearPlot();
          return true;
        }
        return false;
      }
    );

    return () => {
      if (introTimerRef.current !== null) {
        window.clearTimeout(introTimerRef.current);
        introTimerRef.current = null;
      }
      canvasEl.removeEventListener('pointerdown', interruptIntroFromUser);
      canvasEl.removeEventListener('wheel', interruptIntroFromUser);
      canvasEl.removeEventListener('touchstart', interruptIntroFromUser);
      window.removeEventListener('pointerup', onWindowPointerUp);
      registerDrawHandlers(null, null);
      for (const m of edgeMarkersRef.current) m.remove();
      edgeMarkersRef.current = [];
      drawRef.current?.stop();
      drawRef.current = null;
      map.remove();
      mapRef.current = null;
      mapLoadedRef.current = false;
      initialBuildingsPushedRef.current = false;
      setMapLoaded(false);
    };
  }, []);

  // Push static site context data (excluding buildings) to MapLibre when loaded or pack changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || !siteData) return;

    (map.getSource('context-roads') as maplibregl.GeoJSONSource | undefined)?.setData(siteData.roads);
    (map.getSource('context-landuse') as maplibregl.GeoJSONSource | undefined)?.setData(siteData.landuse);
    (map.getSource('context-stations') as maplibregl.GeoJSONSource | undefined)?.setData(siteData.stations);
    const todRings: FeatureCollection<Polygon> = {
      type: 'FeatureCollection',
      features: siteData.stations.features.map((st) =>
        turfCircle(st.geometry.coordinates as [number, number], 0.5, {
          steps: 48,
          units: 'kilometers',
          properties: { name: st.properties?.['name'] ?? 'BTS' },
        })
      ),
    };
    (map.getSource('context-stations-tod') as maplibregl.GeoJSONSource | undefined)?.setData(todRings);

    const activeZones: FeatureCollection<Polygon> = {
      type: 'FeatureCollection',
      features: siteData.zones.features.filter((f) => f.properties?.['packId'] === packId),
    };
    (map.getSource('study-zone') as maplibregl.GeoJSONSource | undefined)?.setData(activeZones);
  }, [siteData, packId, mapLoaded]);

  // Partition near context buildings into regular, low-confidence oversized, and <=60m camera-ray occluders
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || !siteData) return;

    const pushPartitioned = (near: FeatureCollection<Polygon>) => {
      const bearing = map.getBearing();
      const { occluderIndices } =
        map.getZoom() >= 13.5 && plotRingLngLat.length >= 3
          ? computeCameraSightlineOccluders(near, plotRingLngLat, bearing, 60)
          : { occluderIndices: new Set<number>() };

      const regular: Feature<Polygon>[] = [];
      const lowConf: Feature<Polygon>[] = [];
      const occluders: Feature<Polygon>[] = [];

      for (let i = 0; i < near.features.length; i++) {
        const f = near.features[i];
        if (occluderIndices.has(i)) {
          occluders.push(f);
        } else if (f.properties?.['lowConfidenceOversized'] === true) {
          lowConf.push(f);
        } else {
          regular.push(f);
        }
      }

      (map.getSource('context-buildings') as maplibregl.GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: regular,
      });
      (map.getSource('context-buildings-lowconf') as maplibregl.GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: lowConf,
      });
      (map.getSource('context-buildings-occluders') as maplibregl.GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: occluders,
      });
      containerRef.current?.setAttribute('data-occluder-count', String(occluders.length));
    };

    const pushBuildings = () => {
      const { near, far } = prepareContextBuildings(siteData.buildings, plotRingLngLat);
      nearBuildingsRef.current = near;
      pushPartitioned(near);
      (map.getSource('context-buildings-far') as maplibregl.GeoJSONSource | undefined)?.setData(far);
      initialBuildingsPushedRef.current = true;
      setNearBuildingsTick((t) => t + 1);
    };

    const onMoveEnd = () => {
      if (nearBuildingsRef.current.features.length > 0) {
        pushPartitioned(nearBuildingsRef.current);
      }
    };
    map.on('moveend', onMoveEnd);

    if (!initialBuildingsPushedRef.current) {
      pushBuildings();
      return () => {
        map.off('moveend', onMoveEnd);
      };
    }
    const timer = window.setTimeout(pushBuildings, 120);
    return () => {
      window.clearTimeout(timer);
      map.off('moveend', onMoveEnd);
    };
  }, [siteData, plotRingLngLat, mapLoaded]);

  // Sync drawMode store -> TerraDraw
  useEffect(() => {
    const draw = drawRef.current;
    if (!draw) return;
    if (draw.getMode() !== drawMode) {
      draw.setMode(drawMode);
      if (drawMode === 'select') {
        const poly = draw.getSnapshot().find((f) => f.geometry.type === 'Polygon');
        if (poly?.id) draw.selectFeature(poly.id);
      }
    }
  }, [drawMode]);

  // Sync store plotRingLngLat -> TerraDraw (when presets, reset, undo/redo, share or clear trigger)
  useEffect(() => {
    const draw = drawRef.current;
    if (!draw) return;
    const key = ringKey(plotRingLngLat);
    if (plotRingLngLat.length === 0) {
      suppressDrawSyncRef.current = true;
      dragStartSnapshotRef.current = null;
      if (draw.getMode() !== drawMode) draw.setMode(drawMode);
      draw.clear();
      lastSyncedKeyRef.current = '';
      suppressDrawSyncRef.current = false;
      return;
    }
    if (key === lastSyncedKeyRef.current && draw.getMode() === drawMode) return;

    suppressDrawSyncRef.current = true;
    dragStartSnapshotRef.current = null;
    if (draw.getMode() !== 'select') {
      draw.setMode('select');
    }
    draw.clear();
    lastSyncedKeyRef.current = key;
    if (plotRingLngLat.length >= 3) {
      const closed = [...plotRingLngLat, plotRingLngLat[0]];
      const added = draw.addFeatures([
        {
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [closed] },
          properties: { mode: 'polygon' },
        },
      ]);
      if (added[0]?.id && (drawMode === 'select' || draw.getMode() === 'select')) {
        draw.selectFeature(added[0].id);
      }
    }
    suppressDrawSyncRef.current = false;
  }, [plotRingLngLat, clearCounter, plotSyncCounter, drawMode, mapLoaded]);

  // React to store Skip Intro (Esc or Skip button)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || introPlaying || !introActiveRef.current) return;
    if (introTimerRef.current !== null) {
      window.clearTimeout(introTimerRef.current);
      introTimerRef.current = null;
    }
    introActiveRef.current = false;
    map.stop();
    if (plotRingLngLat.length >= 3) {
      frameRingOnMap(map, plotRingLngLat, 0);
    }
  }, [introPlaying, mapLoaded, plotRingLngLat]);

  // Auto-frame camera whenever a preset, reset, or share link bumps cameraFrameCounter (works even if queued before mapLoaded)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || plotRingLngLat.length < 3) return;
    if (introActiveRef.current) {
      if (cameraFrameCounter <= introStartCounterRef.current) return;
      if (introTimerRef.current !== null) {
        window.clearTimeout(introTimerRef.current);
        introTimerRef.current = null;
      }
      introActiveRef.current = false;
      setIntroPlaying(false);
      map.stop();
    }
    if (cameraFrameCounter > 0 && lastFramedCounterRef.current !== cameraFrameCounter) {
      lastFramedCounterRef.current = cameraFrameCounter;
      frameRingOnMap(map, plotRingLngLat, introPlaying ? 0 : 480, nearBuildingsRef.current);
    }
  }, [cameraFrameCounter, mapLoaded, plotRingLngLat, introPlaying, setIntroPlaying]);

  // Push FeasibilityResult ghost slices, concept slices, architectural trim & outward HTML edge markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const clearMarkers = () => {
      for (const m of edgeMarkersRef.current) m.remove();
      edgeMarkersRef.current = [];
    };

    const emptyFC: FeatureCollection = { type: 'FeatureCollection', features: [] };
    const stages: GhostStage[] = ['plot', 'setbacks', 'height_plane', 'caps', 'far_mass'];

    if (plotRingLngLat.length < 3 || !result || !result.valid) {
      for (const st of stages) {
        (map.getSource(`ghost-${st}`) as maplibregl.GeoJSONSource | undefined)?.setData(emptyFC);
      }
      (map.getSource('envelope-decorations') as maplibregl.GeoJSONSource | undefined)?.setData(emptyFC);
      (map.getSource('concept-shadow') as maplibregl.GeoJSONSource | undefined)?.setData(emptyFC);
      (map.getSource('concept-slices') as maplibregl.GeoJSONSource | undefined)?.setData(emptyFC);
      (map.getSource('concept-trim') as maplibregl.GeoJSONSource | undefined)?.setData(emptyFC);
      (map.getSource('plot-edges') as maplibregl.GeoJSONSource | undefined)?.setData(emptyFC);
      clearMarkers();
      return;
    }

    const mutedNoRoad = Boolean(result.noRoadFrontage || result.infeasible || selectedConcept?.infeasible);

    if (threeReady && threeCtrlRef.current) {
      threeCtrlRef.current.updateScene({
        plotRingLngLat,
        ghostSlices: {
          plot: result.ghostLayers.plot.slices,
          setbacks: result.ghostLayers.setbacks.slices,
          height_plane: result.ghostLayers.height_plane.slices,
          caps: result.ghostLayers.caps.slices,
          far_mass: result.ghostLayers.far_mass.slices,
        },
        ghostVisibility,
        conceptSlices: selectedConcept?.slices ?? [],
        nearbyBuildings: nearBuildingsRef.current,
        theme,
        sunAzimuthDeg,
        shadowsEnabled: dataLayers.shadows,
        performanceMode: resolvedLowPower,
        mutedNoRoad,
      });
    } else {
      for (const st of stages) {
        const data = ghostVisibility[st]
          ? slicesToGeoJSON(coalesceGhostSlices(result.ghostLayers[st].slices))
          : emptyFC;
        (map.getSource(`ghost-${st}`) as maplibregl.GeoJSONSource | undefined)?.setData(data);
      }

      const hasConcept = Boolean(ghostVisibility.concept && selectedConcept && selectedConcept.slices.length > 0);
      const envDeco =
        ghostVisibility.far_mass && !mutedNoRoad && result.ghostLayers.far_mass.slices.length > 0
          ? buildEnvelopeDecorations(result.ghostLayers.far_mass.slices, { includeCornerPosts: !hasConcept })
          : emptyFC;
      (map.getSource('envelope-decorations') as maplibregl.GeoJSONSource | undefined)?.setData(envDeco);

      const archLayers =
        hasConcept
          ? buildConceptArchitecturalLayers(selectedConcept!.slices)
          : { facade: emptyFC, trim: emptyFC };
      const conceptData = hasConcept ? archLayers.facade : emptyFC;
      const trimData = hasConcept && !mutedNoRoad ? archLayers.trim : emptyFC;
      const shadowData = hasConcept ? slicesToGeoJSON([selectedConcept!.slices[0]]) : emptyFC;

      (map.getSource('concept-shadow') as maplibregl.GeoJSONSource | undefined)?.setData(shadowData);
      (map.getSource('concept-slices') as maplibregl.GeoJSONSource | undefined)?.setData(conceptData);
      (map.getSource('concept-trim') as maplibregl.GeoJSONSource | undefined)?.setData(trimData);

      map.setPaintProperty('concept-slices-3d', 'fill-extrusion-opacity', mutedNoRoad ? 0.3 : 0.98);
      map.setPaintProperty('concept-trim-3d', 'fill-extrusion-opacity', mutedNoRoad ? 0.25 : 0.98);
      map.setPaintProperty('ghost-far_mass-3d', 'fill-extrusion-opacity', mutedNoRoad ? 0.04 : hasConcept ? 0.065 : 0.11);
      map.setPaintProperty('envelope-decorations-3d', 'fill-extrusion-opacity', hasConcept ? 0.55 : 0.82);
    }

    const edgeLines: FeatureCollection<LineString> = {
      type: 'FeatureCollection',
      features: result.edges.map((e) => ({
        type: 'Feature',
        properties: {
          index: e.index,
          role: e.role,
          roadWidthM: e.roadWidthM,
          selected: e.index === selectedEdgeIndex ? 1 : 0,
        },
        geometry: {
          type: 'LineString',
          coordinates: [e.startLngLat, e.endLngLat],
        },
      })),
    };
    (map.getSource('plot-edges') as maplibregl.GeoJSONSource | undefined)?.setData(edgeLines);

    // Outward-normal HTML markers rendered above canvas & 3D buildings so never occluded
    clearMarkers();
    const placed = computeOutwardEdgeBadgePositions(result.edges);
    for (const { edge, lngLat, compact } of placed) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected = edge.index === selectedEdgeIndex;
      btn.className = `map-edge-pill ${edge.role === 'road' ? 'is-road' : 'is-neighbour'} ${isSelected ? 'is-selected' : ''} ${compact ? 'is-compact' : ''} ${edge.notAdjacentToMappedRoad ? 'is-warn' : ''}`;
      btn.dataset.testid = `map-edge-pill-${edge.index}`;
      const fullLabel =
        edge.role === 'road'
          ? `Edge #${edge.index + 1} · ${edge.roadWidthM.toFixed(0)}m ROW (${edge.lengthM.toFixed(1)}m)`
          : `Edge #${edge.index + 1} · Neighbour (${edge.lengthM.toFixed(1)}m)`;
      btn.setAttribute(
        'aria-label',
        edge.role === 'road'
          ? `Edge ${edge.index + 1}, road width ${edge.roadWidthM} metres${edge.osmEstimated !== false ? ' estimated' : ''}`
          : `Edge ${edge.index + 1}, neighbour lot`
      );
      btn.title = fullLabel;
      btn.dataset.fullLabel = fullLabel;
      btn.textContent =
        edge.role === 'road'
          ? `${Math.round(edge.roadWidthM)}m${edge.osmEstimated !== false && !edge.confirmedWidth ? '*' : ''}`
          : `N${edge.index + 1}`;
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        selectEdgeRef.current(edge.index);
      });
      const show = map.getZoom() >= 13.5 && !introActiveRef.current;
      btn.style.display = show ? '' : 'none';
      const marker = new maplibregl.Marker({ element: btn, anchor: 'center' })
        .setLngLat(lngLat)
        .addTo(map);
      edgeMarkersRef.current.push(marker);
    }
  }, [
    result,
    selectedConcept,
    selectedEdgeIndex,
    ghostVisibility,
    mapLoaded,
    plotRingLngLat,
    introPlaying,
    threeReady,
    nearBuildingsTick,
    theme,
    sunAzimuthDeg,
    dataLayers.shadows,
    resolvedLowPower,
  ]);

  // Clear Three.js scene when plot cleared/invalid
  useEffect(() => {
    if (!threeReady || !threeCtrlRef.current) return;
    if (plotRingLngLat.length < 3 || !result || !result.valid) {
      threeCtrlRef.current.updateScene({
        plotRingLngLat: [],
        ghostSlices: { plot: [], setbacks: [], height_plane: [], caps: [], far_mass: [] },
        ghostVisibility,
        conceptSlices: [],
        nearbyBuildings: { type: 'FeatureCollection', features: [] },
        theme,
        sunAzimuthDeg,
        shadowsEnabled: dataLayers.shadows,
        performanceMode: resolvedLowPower,
        mutedNoRoad: false,
      });
    }
  }, [threeReady, plotRingLngLat, result, ghostVisibility, theme, sunAzimuthDeg, dataLayers.shadows, resolvedLowPower]);

  // Auto-detect sustained FPS drops during interaction & step down to Performance mode in 'auto'
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || dataLayers.performanceMode !== 'auto' || resolvedLowPower) return;
    let slowStreak = 0;
    let lastTs = 0;
    const onRender = () => {
      const now = performance.now();
      if (lastTs > 0 && now - lastTs < 1500) {
        const dt = now - lastTs;
        if (dt > 90) {
          slowStreak++;
          if (slowStreak >= 6) {
            reportFpsDrop();
          }
        } else {
          slowStreak = 0;
        }
      }
      lastTs = now;
    };
    map.on('render', onRender);
    return () => {
      map.off('render', onRender);
    };
  }, [mapLoaded, dataLayers.performanceMode, resolvedLowPower, reportFpsDrop]);

  // Sync dataLayers visibility/opacity, tonal palette, basemap theme & map-anchored sun light
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const curIsSpace = map.getZoom() < 10.8;
    isSpaceSkyRef.current = curIsSpace;
    setIsSpaceSky(curIsSpace);
    applyBasemapTheme(map, theme, curIsSpace);

    const bldgVis = ghostVisibility.contextBuildings && dataLayers.buildings.visible ? 'visible' : 'none';
    map.setLayoutProperty('context-buildings-3d', 'visibility', bldgVis);
    map.setLayoutProperty('context-buildings-lowconf-3d', 'visibility', bldgVis);
    map.setLayoutProperty('context-buildings-occluders-3d', 'visibility', bldgVis);
    map.setLayoutProperty('context-buildings-far-3d', 'visibility', bldgVis);
    map.setLayoutProperty('context-buildings-ground-ao', 'visibility', bldgVis);
    map.setLayoutProperty('context-buildings-estimated-outline', 'visibility', bldgVis);
    map.setPaintProperty('context-buildings-3d', 'fill-extrusion-opacity', dataLayers.buildings.opacity);
    map.setPaintProperty(
      'context-buildings-lowconf-3d',
      'fill-extrusion-opacity',
      Math.min(0.56, dataLayers.buildings.opacity * 0.58)
    );
    map.setPaintProperty(
      'context-buildings-occluders-3d',
      'fill-extrusion-opacity',
      Math.min(0.2, dataLayers.buildings.opacity * 0.22)
    );
    map.setPaintProperty(
      'context-buildings-far-3d',
      'fill-extrusion-opacity',
      Math.min(0.6, dataLayers.buildings.opacity * 0.6)
    );

    const zoneVis = dataLayers.zoning.visible ? 'visible' : 'none';
    map.setLayoutProperty('study-zone-fill', 'visibility', zoneVis);
    map.setLayoutProperty('study-zone-line', 'visibility', zoneVis);
    map.setPaintProperty('study-zone-fill', 'fill-opacity', 0.08 * dataLayers.zoning.opacity);
    map.setPaintProperty('study-zone-line', 'line-opacity', 0.9 * dataLayers.zoning.opacity);

    const roadVis = dataLayers.roads.visible ? 'visible' : 'none';
    map.setLayoutProperty('context-roads-line', 'visibility', roadVis);
    map.setLayoutProperty('context-roads-estimated', 'visibility', roadVis);
    map.setPaintProperty('context-roads-line', 'line-opacity', 0.85 * dataLayers.roads.opacity);
    map.setPaintProperty('context-roads-estimated', 'line-opacity', 0.7 * dataLayers.roads.opacity);

    const luVis = dataLayers.landuse.visible ? 'visible' : 'none';
    map.setLayoutProperty('context-landuse-fill', 'visibility', luVis);
    map.setPaintProperty('context-landuse-fill', 'fill-opacity', dataLayers.landuse.opacity);

    const todVis = dataLayers.todRings.visible ? 'visible' : 'none';
    map.setLayoutProperty('context-stations-tod-fill', 'visibility', todVis);
    map.setLayoutProperty('context-stations-tod-line', 'visibility', todVis);
    map.setPaintProperty('context-stations-tod-fill', 'fill-opacity', 0.09 * dataLayers.todRings.opacity);
    map.setPaintProperty('context-stations-tod-line', 'line-opacity', 0.78 * dataLayers.todRings.opacity);

    // Height-ramped + per-ID variant tonal palette (warm limestone in light, legible cool slate in dark)
    const nearColorExpr =
      theme === 'dark'
        ? [
            'match',
            ['get', 'variant'],
            0,
            ['interpolate', ['linear'], ['get', 'height'], 6, '#364357', 24, '#44536b', 60, '#5a6d8c'],
            1,
            ['interpolate', ['linear'], ['get', 'height'], 6, '#3c4a60', 24, '#4b5b75', 60, '#627696'],
            2,
            ['interpolate', ['linear'], ['get', 'height'], 6, '#313d4f', 24, '#3e4c62', 60, '#536582'],
            ['interpolate', ['linear'], ['get', 'height'], 6, '#404e66', 24, '#50617d', 60, '#687d9e'],
          ]
        : [
            'match',
            ['get', 'variant'],
            0,
            ['interpolate', ['linear'], ['get', 'height'], 6, '#e3ded3', 24, '#d1cabd', 60, '#bbb2a1'],
            1,
            ['interpolate', ['linear'], ['get', 'height'], 6, '#dad5ca', 24, '#c7c0b3', 60, '#b0a796'],
            2,
            ['interpolate', ['linear'], ['get', 'height'], 6, '#e8e4da', 24, '#d6d0c4', 60, '#bfb7a6'],
            ['interpolate', ['linear'], ['get', 'height'], 6, '#ded9ce', 24, '#ccc5b7', 60, '#b5ac9b'],
          ];

    map.setPaintProperty('context-buildings-3d', 'fill-extrusion-color', nearColorExpr);
    map.setPaintProperty(
      'context-buildings-occluders-3d',
      'fill-extrusion-color',
      theme === 'dark' ? '#475569' : '#d6d0c4'
    );
    map.setPaintProperty(
      'context-buildings-lowconf-3d',
      'fill-extrusion-color',
      theme === 'dark' ? '#2c3749' : '#ece7dc'
    );
    map.setPaintProperty(
      'context-buildings-far-3d',
      'fill-extrusion-color',
      theme === 'dark' ? '#242d3b' : '#dedad0'
    );
    map.setPaintProperty(
      'envelope-decorations-3d',
      'fill-extrusion-color',
      theme === 'dark' ? '#60a5fa' : '#3b82f6'
    );
    map.setPaintProperty(
      'context-stations-label',
      'text-color',
      theme === 'dark' ? '#6ee7b7' : '#065f46'
    );
    map.setPaintProperty(
      'context-stations-label',
      'text-halo-color',
      theme === 'dark' ? '#0b1018' : '#ffffff'
    );
    const roadColorExpr = [
      'step',
      ['coalesce', ['get', 'width'], 6],
      theme === 'dark' ? '#94a3b8' : '#64748b',
      12,
      theme === 'dark' ? '#38bdf8' : '#0284c7',
      30,
      theme === 'dark' ? '#f59e0b' : '#ea580c',
    ];
    map.setPaintProperty('context-roads-line', 'line-color', roadColorExpr);
    map.setPaintProperty('context-roads-estimated', 'line-color', roadColorExpr);
    map.setLight({
      anchor: 'map',
      position: [1.5, sunAzimuthDeg, 48],
      intensity: theme === 'dark' ? 0.55 : 0.68,
      color: theme === 'dark' ? '#dbeafe' : '#fff7ed',
    });
    threeCtrlRef.current?.updateLighting(
      sunAzimuthDeg,
      theme,
      dataLayers.shadows,
      resolvedLowPower
    );
  }, [
    ghostVisibility.contextBuildings,
    dataLayers,
    resolvedLowPower,
    theme,
    sunAzimuthDeg,
    mapLoaded,
  ]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <div
        ref={containerRef}
        className={`map-canvas ${theme === 'dark' ? 'is-dark' : 'is-light'} ${introPlaying || isSpaceSky ? 'is-space-sky' : ''} ${mapLoaded ? 'is-loaded' : ''}`}
        data-map-loaded={mapLoaded ? 'true' : 'false'}
        aria-label="3D Bangkok Zoning Map"
      />
      {introPlaying && (
        <div className="map-intro-overlay">
          <span className="map-intro-tag mono">Globe → Bangkok · Phra Khanong</span>
          <button
            type="button"
            className="btn primary compact"
            onClick={() => skipIntro()}
            data-testid="skip-intro-btn"
          >
            Skip intro (Esc)
          </button>
        </div>
      )}
      {plotRingLngLat.length >= 3 && (
        <button
          type="button"
          className="btn compact map-reset-view-btn"
          data-testid="reset-view-btn"
          title="Re-center camera on active plot"
          onClick={() => {
            const map = mapRef.current;
            if (introActiveRef.current) {
              skipIntro();
            } else if (map && plotRingLngLat.length >= 3) {
              frameRingOnMap(map, plotRingLngLat, 450, nearBuildingsRef.current);
            }
          }}
        >
          Reset view
        </button>
      )}
    </div>
  );
}
