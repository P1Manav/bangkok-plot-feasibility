import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { TerraDraw, TerraDrawModeUndoRedo, TerraDrawPolygonMode, TerraDrawSelectMode } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import { booleanIntersects, polygon as turfPolygon } from '@turf/turf';
import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import type { FloorSlice, GhostStage, LngLatRing } from '../engine';
import { useAppStore, type HistorySnapshot } from '../store/useAppStore';
import { normalizePlotRingCcw } from '../utils/osmRoadPrefill';
import { PLOT_PRESETS, resolvePreset } from '../utils/presets';

const OPENFREEMAP_STYLE = 'https://tiles.openfreemap.org/styles/positron';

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
          height: s.heightM,
          topHeight: Math.max(s.minHeightM + 0.05, s.heightM - 0.12),
          area: s.footprintAreaSqm,
          useType: s.useType ?? 'Envelope',
          netArea: s.netUsableAreaSqm ?? 0,
          coreArea: s.coreAreaSqm ?? 0,
          units: s.estimatedUnitsOrKeys ?? 0,
          isEvenFloor: s.floorNumber % 2 === 0 ? 1 : 0,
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

function ringKey(ring: LngLatRing): string {
  return ring.map(([x, y]) => `${x.toFixed(6)},${y.toFixed(6)}`).join(';');
}

function filterContextBuildingsOutsidePlot(
  buildings: FeatureCollection<Polygon>,
  plotRing: LngLatRing
): FeatureCollection<Polygon> {
  if (plotRing.length < 3) return buildings;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of plotRing) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const closed = [...plotRing, plotRing[0]];
  let poly: Feature<Polygon>;
  try {
    poly = turfPolygon([closed]);
  } catch {
    return buildings;
  }

  return {
    type: 'FeatureCollection',
    features: buildings.features.filter((f) => {
      const ring = f.geometry.coordinates[0];
      if (!ring || ring.length < 3) return true;
      let bMinX = Infinity;
      let bMinY = Infinity;
      let bMaxX = -Infinity;
      let bMaxY = -Infinity;
      for (const [x, y] of ring) {
        if (x < bMinX) bMinX = x;
        if (y < bMinY) bMinY = y;
        if (x > bMaxX) bMaxX = x;
        if (y > bMaxY) bMaxY = y;
      }
      if (bMaxX < minX || bMinX > maxX || bMaxY < minY || bMinY > maxY) return true;
      try {
        return !booleanIntersects(f, poly);
      } catch {
        return true;
      }
    }),
  };
}

export function MapView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const drawRef = useRef<TerraDraw | null>(null);
  const mapLoadedRef = useRef(false);
  const [mapLoaded, setMapLoaded] = useState(false);
  const initialBuildingsPushedRef = useRef(false);
  const lastSyncedKeyRef = useRef<string>('');
  const suppressDrawSyncRef = useRef(false);
  const dragStartSnapshotRef = useRef<HistorySnapshot | null>(null);

  const siteData = useAppStore((s) => s.siteData);
  const theme = useAppStore((s) => s.theme);
  const drawMode = useAppStore((s) => s.drawMode);
  const clearCounter = useAppStore((s) => s.clearCounter);
  const activePresetId = useAppStore((s) => s.activePresetId);
  const plotRingLngLat = useAppStore((s) => s.plotRingLngLat);
  const selectedEdgeIndex = useAppStore((s) => s.selectedEdgeIndex);
  const selectedConceptId = useAppStore((s) => s.selectedConceptId);
  const ghostVisibility = useAppStore((s) => s.ghostVisibility);
  const sunAzimuthDeg = useAppStore((s) => s.sunAzimuthDeg);
  const packId = useAppStore((s) => s.packId);
  const result = useAppStore((s) => s.result);

  const updatePlotFromDraw = useAppStore((s) => s.updatePlotFromDraw);
  const captureSnapshot = useAppStore((s) => s.captureSnapshot);
  const recordHistoryFromSnapshot = useAppStore((s) => s.recordHistoryFromSnapshot);
  const registerDrawHandlers = useAppStore((s) => s.registerDrawHandlers);
  const clearPlot = useAppStore((s) => s.clearPlot);
  const setDrawMode = useAppStore((s) => s.setDrawMode);
  const selectEdge = useAppStore((s) => s.selectEdge);

  const selectedConcept = useMemo(
    () => result?.concepts.find((c) => c.id === selectedConceptId && c.available) ?? null,
    [result, selectedConceptId]
  );

  // Initialize MapLibre + TerraDraw once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: OPENFREEMAP_STYLE,
      center: PLOT_PRESETS[0].center,
      zoom: 17.5,
      pitch: 58,
      bearing: -22,
      maxPitch: 75,
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    mapRef.current = map;

    map.on('load', () => {
      mapLoadedRef.current = true;

      // Static site context sources
      const emptyFC: FeatureCollection = { type: 'FeatureCollection', features: [] };
      map.addSource('study-zone', { type: 'geojson', data: emptyFC });
      map.addSource('context-landuse', { type: 'geojson', data: emptyFC });
      map.addSource('context-roads', { type: 'geojson', data: emptyFC });
      map.addSource('context-buildings', { type: 'geojson', data: emptyFC });
      map.addSource('context-stations', { type: 'geojson', data: emptyFC });

      // Ghost & concept sources
      const stages: GhostStage[] = ['plot', 'setbacks', 'height_plane', 'caps', 'far_mass'];
      for (const st of stages) {
        map.addSource(`ghost-${st}`, { type: 'geojson', data: emptyFC });
      }
      map.addSource('concept-slices', { type: 'geojson', data: emptyFC });
      map.addSource('plot-edges', { type: 'geojson', data: emptyFC });
      map.addSource('plot-edge-midpoints', { type: 'geojson', data: emptyFC });

      // 1. Zone boundary overlay
      map.addLayer({
        id: 'study-zone-fill',
        type: 'fill',
        source: 'study-zone',
        paint: {
          'fill-color': '#eb7b2d',
          'fill-opacity': 0.05,
        },
      });
      map.addLayer({
        id: 'study-zone-line',
        type: 'line',
        source: 'study-zone',
        paint: {
          'line-color': '#eb7b2d',
          'line-width': 2.5,
          'line-dasharray': [4, 3],
          'line-opacity': 0.85,
        },
      });

      // 2. Context roads
      map.addLayer({
        id: 'context-roads-line',
        type: 'line',
        source: 'context-roads',
        paint: {
          'line-color': [
            'match',
            ['get', 'highway'],
            ['trunk', 'primary'],
            '#f59e0b',
            ['secondary', 'tertiary'],
            '#94a3b8',
            '#cbd5e1',
          ],
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 1, 17, 4],
          'line-opacity': 0.45,
        },
      });

      // 3. Context 3D buildings (OSM)
      map.addLayer({
        id: 'context-buildings-3d',
        type: 'fill-extrusion',
        source: 'context-buildings',
        paint: {
          'fill-extrusion-color': '#cbd5e1',
          'fill-extrusion-height': ['number', ['get', 'height'], 9],
          'fill-extrusion-base': ['number', ['get', 'minHeight'], 0],
          'fill-extrusion-opacity': 0.52,
        },
      });

      // 4. Ghost rule layers (fill-extrusion with min_height/height per slice)
      map.addLayer({
        id: 'ghost-plot-3d',
        type: 'fill-extrusion',
        source: 'ghost-plot',
        paint: {
          'fill-extrusion-color': '#64748b',
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': ['get', 'minHeight'],
          'fill-extrusion-opacity': 0.08,
        },
      });
      map.addLayer({
        id: 'ghost-setbacks-3d',
        type: 'fill-extrusion',
        source: 'ghost-setbacks',
        paint: {
          'fill-extrusion-color': '#a855f7',
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': ['get', 'minHeight'],
          'fill-extrusion-opacity': 0.12,
        },
      });
      map.addLayer({
        id: 'ghost-height_plane-3d',
        type: 'fill-extrusion',
        source: 'ghost-height_plane',
        paint: {
          'fill-extrusion-color': '#06b6d4',
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': ['get', 'minHeight'],
          'fill-extrusion-opacity': 0.13,
        },
      });
      map.addLayer({
        id: 'ghost-caps-3d',
        type: 'fill-extrusion',
        source: 'ghost-caps',
        paint: {
          'fill-extrusion-color': '#f59e0b',
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': ['get', 'minHeight'],
          'fill-extrusion-opacity': 0.15,
        },
      });
      map.addLayer({
        id: 'ghost-far_mass-3d',
        type: 'fill-extrusion',
        source: 'ghost-far_mass',
        paint: {
          'fill-extrusion-color': '#3b82f6',
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': ['get', 'minHeight'],
          'fill-extrusion-opacity': 0.16,
        },
      });

      // 5. Active Concept Design 3D floors (color-coded by per-floor useType)
      map.addLayer({
        id: 'concept-slices-3d',
        type: 'fill-extrusion',
        source: 'concept-slices',
        paint: {
          'fill-extrusion-color': [
            'match',
            ['get', 'useType'],
            'Parking',
            ['case', ['==', ['get', 'isEvenFloor'], 1], '#475569', '#64748b'],
            'Retail / Podium',
            ['case', ['==', ['get', 'isEvenFloor'], 1], '#b45309', '#d97706'],
            'Office',
            ['case', ['==', ['get', 'isEvenFloor'], 1], '#0369a1', '#0284c7'],
            'Hotel',
            ['case', ['==', ['get', 'isEvenFloor'], 1], '#6d28d9', '#7c3aed'],
            ['case', ['==', ['get', 'isEvenFloor'], 1], '#0d9488', '#14b8a6'],
          ],
          'fill-extrusion-height': ['get', 'topHeight'],
          'fill-extrusion-base': ['get', 'minHeight'],
          'fill-extrusion-opacity': 0.92,
        },
      });

      // 6. Plot edge roles overlay & clickable hit-target
      map.addLayer({
        id: 'plot-edges-hit',
        type: 'line',
        source: 'plot-edges',
        paint: {
          'line-color': '#000000',
          'line-width': 16,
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

      map.addLayer({
        id: 'plot-edge-labels',
        type: 'circle',
        source: 'plot-edge-midpoints',
        paint: {
          'circle-radius': 12,
          'circle-color': [
            'case',
            ['==', ['get', 'selected'], 1],
            '#0f62fe',
            ['==', ['get', 'role'], 'road'],
            '#d97706',
            '#475569',
          ],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff',
        },
      });
      map.addLayer({
        id: 'plot-edge-labels-text',
        type: 'symbol',
        source: 'plot-edge-midpoints',
        layout: {
          'text-field': ['get', 'label'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 10.5,
          'text-allow-overlap': true,
          'text-ignore-placement': true,
        },
        paint: {
          'text-color': '#ffffff',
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

      // Edge click interactions
      const handleEdgeClick = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
        const idx = e.features?.[0]?.properties?.['index'];
        if (typeof idx === 'number') {
          selectEdge(idx);
        }
      };
      map.on('click', 'plot-edges-hit', handleEdgeClick);
      map.on('click', 'plot-edge-labels', handleEdgeClick);
      map.on('mouseenter', 'plot-edges-hit', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'plot-edges-hit', () => {
        map.getCanvas().style.cursor = '';
      });
      map.on('mouseenter', 'plot-edge-labels', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'plot-edge-labels', () => {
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
              selectionPointOutlineWidth: 1.5,
              selectionPointWidth: 4.5,
              midPointColor: '#0f62fe',
              midPointOutlineColor: '#ffffff',
              midPointOutlineWidth: 1,
              midPointWidth: 3,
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

      setMapLoaded(true);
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
      window.removeEventListener('pointerup', onWindowPointerUp);
      registerDrawHandlers(null, null);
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

    const activeZones: FeatureCollection<Polygon> = {
      type: 'FeatureCollection',
      features: siteData.zones.features.filter((f) => f.properties?.['packId'] === packId),
    };
    (map.getSource('study-zone') as maplibregl.GeoJSONSource | undefined)?.setData(activeZones);
  }, [siteData, packId, mapLoaded]);

  // Push context buildings excluding footprints overlapping the active plot (debounced during vertex drag)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || !siteData) return;
    const pushBuildings = () => {
      const filtered = filterContextBuildingsOutsidePlot(siteData.buildings, plotRingLngLat);
      (map.getSource('context-buildings') as maplibregl.GeoJSONSource | undefined)?.setData(filtered);
      initialBuildingsPushedRef.current = true;
    };
    if (!initialBuildingsPushedRef.current) {
      pushBuildings();
      return;
    }
    const timer = window.setTimeout(pushBuildings, 120);
    return () => window.clearTimeout(timer);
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

  // Sync store plotRingLngLat -> TerraDraw (when presets or clearPlot trigger externally)
  useEffect(() => {
    const draw = drawRef.current;
    if (!draw) return;
    const key = ringKey(plotRingLngLat);
    if (plotRingLngLat.length === 0) {
      suppressDrawSyncRef.current = true;
      draw.clear();
      lastSyncedKeyRef.current = '';
      suppressDrawSyncRef.current = false;
      return;
    }
    if (key === lastSyncedKeyRef.current) return;

    suppressDrawSyncRef.current = true;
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
      if (added[0]?.id && draw.getMode() === 'select') {
        draw.selectFeature(added[0].id);
      }
    }
    suppressDrawSyncRef.current = false;
  }, [plotRingLngLat, clearCounter]);

  // Fly map when preset changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !activePresetId) return;
    const preset = resolvePreset(activePresetId, siteData?.roads);
    if (preset) {
      map.easeTo({ center: preset.center, zoom: 17.5, pitch: 58, bearing: -22, duration: 550 });
    }
  }, [activePresetId, siteData]);

  // Push FeasibilityResult ghost slices, concept slices, and edge overlays to MapLibre
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const emptyFC: FeatureCollection = { type: 'FeatureCollection', features: [] };
    const stages: GhostStage[] = ['plot', 'setbacks', 'height_plane', 'caps', 'far_mass'];

    if (plotRingLngLat.length < 3 || !result || !result.valid) {
      for (const st of stages) {
        (map.getSource(`ghost-${st}`) as maplibregl.GeoJSONSource | undefined)?.setData(emptyFC);
      }
      (map.getSource('concept-slices') as maplibregl.GeoJSONSource | undefined)?.setData(emptyFC);
      (map.getSource('plot-edges') as maplibregl.GeoJSONSource | undefined)?.setData(emptyFC);
      (map.getSource('plot-edge-midpoints') as maplibregl.GeoJSONSource | undefined)?.setData(emptyFC);
      return;
    }

    for (const st of stages) {
      const data = ghostVisibility[st]
        ? slicesToGeoJSON(coalesceGhostSlices(result.ghostLayers[st].slices))
        : emptyFC;
      (map.getSource(`ghost-${st}`) as maplibregl.GeoJSONSource | undefined)?.setData(data);
    }

    const conceptData =
      ghostVisibility.concept && selectedConcept
        ? slicesToGeoJSON(selectedConcept.slices)
        : emptyFC;
    (map.getSource('concept-slices') as maplibregl.GeoJSONSource | undefined)?.setData(conceptData);

    const mutedNoRoad = Boolean(result.noRoadFrontage || result.infeasible || selectedConcept?.infeasible);
    map.setPaintProperty('concept-slices-3d', 'fill-extrusion-opacity', mutedNoRoad ? 0.28 : 0.92);
    map.setPaintProperty('ghost-far_mass-3d', 'fill-extrusion-opacity', mutedNoRoad ? 0.07 : 0.16);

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

    const edgePoints: FeatureCollection<Point> = {
      type: 'FeatureCollection',
      features: result.edges.map((e) => ({
        type: 'Feature',
        properties: {
          index: e.index,
          role: e.role,
          selected: e.index === selectedEdgeIndex ? 1 : 0,
          label: e.role === 'road' ? `${Math.round(e.roadWidthM)}m` : `N${e.index + 1}`,
        },
        geometry: {
          type: 'Point',
          coordinates: e.midLngLat,
        },
      })),
    };
    (map.getSource('plot-edge-midpoints') as maplibregl.GeoJSONSource | undefined)?.setData(edgePoints);
  }, [result, selectedConcept, selectedEdgeIndex, ghostVisibility, mapLoaded, plotRingLngLat]);

  // Toggle context buildings visibility & theme tint without destroying TerraDraw
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    map.setLayoutProperty(
      'context-buildings-3d',
      'visibility',
      ghostVisibility.contextBuildings ? 'visible' : 'none'
    );
    map.setPaintProperty(
      'context-buildings-3d',
      'fill-extrusion-color',
      theme === 'dark' ? '#334155' : '#cbd5e1'
    );
    map.setPaintProperty(
      'context-stations-label',
      'text-color',
      theme === 'dark' ? '#6ee7b7' : '#065f46'
    );
    map.setPaintProperty(
      'context-stations-label',
      'text-halo-color',
      theme === 'dark' ? '#0f172a' : '#ffffff'
    );
    map.setLight({
      anchor: 'viewport',
      position: [1.5, sunAzimuthDeg, 45],
      intensity: theme === 'dark' ? 0.35 : 0.48,
      color: '#ffffff',
    });
  }, [ghostVisibility.contextBuildings, theme, sunAzimuthDeg, mapLoaded]);

  return (
    <div
      ref={containerRef}
      className="map-canvas"
      style={{
        filter: theme === 'dark' ? 'brightness(0.88) contrast(1.06)' : undefined,
      }}
      aria-label="3D Bangkok Zoning Map"
    />
  );
}
