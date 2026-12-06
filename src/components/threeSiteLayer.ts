import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import maplibregl from 'maplibre-gl';
import type { FeatureCollection, Polygon } from 'geojson';
import type { FloorSlice, GhostStage, LngLatRing } from '../engine';

export interface ThreeSiteSceneInput {
  plotRingLngLat: LngLatRing;
  ghostSlices: Record<GhostStage, FloorSlice[]>;
  ghostVisibility: Record<GhostStage | 'concept' | 'contextBuildings', boolean>;
  conceptSlices: FloorSlice[];
  nearbyBuildings: FeatureCollection<Polygon>;
  theme: 'light' | 'dark';
  sunAzimuthDeg: number;
  shadowsEnabled: boolean;
  performanceMode: boolean;
  mutedNoRoad: boolean;
}

interface OriginBasis {
  originMerc: maplibregl.MercatorCoordinate;
  scale: number;
  modelMatrix: THREE.Matrix4;
}

const USE_COLORS_LIGHT: Record<string, number> = {
  Parking: 0x64748b,
  'Retail / Podium': 0xd97706,
  Office: 0x0284c7,
  Hotel: 0x7c3aed,
  Residential: 0x0f766e,
  Envelope: 0x2563eb,
};

const USE_COLORS_DARK: Record<string, number> = {
  Parking: 0x94a3b8,
  'Retail / Podium': 0xf59e0b,
  Office: 0x38bdf8,
  Hotel: 0xa78bfa,
  Residential: 0x14b8a6,
  Envelope: 0x60a5fa,
};

const GHOST_STYLE: Record<GhostStage, { color: number; opacity: number; edgeColor: number }> = {
  plot: { color: 0x64748b, opacity: 0.14, edgeColor: 0x475569 },
  setbacks: { color: 0x9333ea, opacity: 0.2, edgeColor: 0xa855f7 },
  height_plane: { color: 0x0891b2, opacity: 0.22, edgeColor: 0x06b6d4 },
  caps: { color: 0xd97706, opacity: 0.24, edgeColor: 0xf59e0b },
  far_mass: { color: 0x2563eb, opacity: 0.14, edgeColor: 0x1d4ed8 },
};

function computeOrigin(ring: LngLatRing): OriginBasis {
  const n = Math.max(1, ring.length);
  const lon = ring.reduce((s, p) => s + p[0], 0) / n;
  const lat = ring.reduce((s, p) => s + p[1], 0) / n;
  const originMerc = maplibregl.MercatorCoordinate.fromLngLat([lon, lat], 0);
  const scale = originMerc.meterInMercatorCoordinateUnits();
  const modelMatrix = new THREE.Matrix4()
    .makeTranslation(originMerc.x, originMerc.y, originMerc.z)
    .scale(new THREE.Vector3(scale, -scale, scale))
    .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
  return { originMerc, scale, modelMatrix };
}

function lngLatToLocalEN([lon, lat]: [number, number], origin: OriginBasis): [number, number] {
  const mc = maplibregl.MercatorCoordinate.fromLngLat([lon, lat], 0);
  return [
    (mc.x - origin.originMerc.x) / origin.scale,
    (origin.originMerc.y - mc.y) / origin.scale,
  ];
}

function cleanRingEN(ring: number[][], origin: OriginBasis, expandM = 0): [number, number][] {
  let pts = ring.map((p) => lngLatToLocalEN([p[0], p[1]], origin));
  if (
    pts.length > 1 &&
    Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-4
  ) {
    pts = pts.slice(0, -1);
  }
  if (expandM !== 0 && pts.length >= 3) {
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    pts = pts.map(([x, y]) => {
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy) || 1;
      return [x + (dx / d) * expandM, y + (dy / d) * expandM];
    });
  }
  return pts;
}

function buildRingShape(ringsLngLat: number[][][], origin: OriginBasis, expandM = 0): THREE.Shape | null {
  if (!ringsLngLat.length || ringsLngLat[0].length < 3) return null;
  const ptsEN = cleanRingEN(ringsLngLat[0], origin, expandM);
  if (ptsEN.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(ptsEN[0][0], ptsEN[0][1]);
  for (let i = 1; i < ptsEN.length; i++) {
    shape.lineTo(ptsEN[i][0], ptsEN[i][1]);
  }
  shape.closePath();

  for (let h = 1; h < ringsLngLat.length; h++) {
    const hPts = cleanRingEN(ringsLngLat[h], origin, 0);
    if (hPts.length < 3) continue;
    const path = new THREE.Path();
    path.moveTo(hPts[0][0], hPts[0][1]);
    for (let i = 1; i < hPts.length; i++) path.lineTo(hPts[i][0], hPts[i][1]);
    path.closePath();
    shape.holes.push(path);
  }
  return shape;
}

function extrudeToBuffer(
  ringsLngLat: number[][][],
  minH: number,
  maxH: number,
  origin: OriginBasis,
  expandM = 0
): THREE.BufferGeometry | null {
  const depth = Math.max(0.06, maxH - minH);
  const shape = buildRingShape(ringsLngLat, origin, expandM);
  if (!shape) return null;
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 1,
  });
  geom.rotateX(-Math.PI / 2);
  if (minH !== 0) {
    geom.translate(0, minH, 0);
  }
  return geom;
}

function mergeSafe(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geoms.length === 0) return null;
  if (geoms.length === 1) return geoms[0];
  const merged = mergeGeometries(geoms, false);
  for (const g of geoms) g.dispose();
  return merged;
}

function coalesceUniformSlices(slices: FloorSlice[]): FloorSlice[] {
  if (slices.length <= 1) return slices;
  const out: FloorSlice[] = [];
  let prevKey = '';
  for (const s of slices) {
    const key = `${s.footprintAreaSqm.toFixed(1)}:${s.polygonsLngLat.length}:${s.polygonsLngLat[0]?.[0]?.length ?? 0}`;
    if (out.length > 0 && key === prevKey) {
      out[out.length - 1] = { ...out[out.length - 1], heightM: s.heightM };
    } else {
      out.push(s);
      prevKey = key;
    }
  }
  return out;
}

function disposeGroup(group: THREE.Group): void {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh | THREE.LineSegments;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) {
      if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
      else mesh.material.dispose();
    }
  });
  group.clear();
}

export class ThreeSiteLayerController {
  readonly id = 'three-site-model';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;

  private map: maplibregl.Map | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private worldGroup = new THREE.Group();
  private hemiLight = new THREE.HemisphereLight(0xf8fafc, 0xcbd5e1, 0.85);
  private sunLight = new THREE.DirectionalLight(0xfff5e4, 1.55);
  private basis: OriginBasis | null = null;
  private lastSceneKey = '';
  private failed = false;

  onAdd(map: maplibregl.Map, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl,
        antialias: true,
      });
      this.renderer.autoClear = false;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.05;

      this.scene.add(this.hemiLight);
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
      this.sunLight.shadow.camera.near = 20;
      this.sunLight.shadow.camera.far = 520;
      const d = 145;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.bias = -0.0005;
      this.sunLight.shadow.normalBias = 0.04;
      this.scene.add(this.sunLight);
      this.scene.add(this.sunLight.target);
      this.scene.add(this.worldGroup);
    } catch {
      this.failed = true;
    }
  }

  isHealthy(): boolean {
    return !this.failed && this.renderer !== null;
  }

  updateLighting(sunAzimuthDeg: number, theme: 'light' | 'dark', shadowsOn: boolean, performanceMode: boolean): void {
    if (!this.renderer) return;
    const allowShadows = shadowsOn && !performanceMode;
    this.renderer.shadowMap.enabled = allowShadows;
    this.sunLight.castShadow = allowShadows;

    const az = (sunAzimuthDeg * Math.PI) / 180;
    const elev = (42 * Math.PI) / 180;
    const dist = 220;
    this.sunLight.position.set(
      Math.sin(az) * Math.cos(elev) * dist,
      Math.sin(elev) * dist,
      -Math.cos(az) * Math.cos(elev) * dist
    );
    if (theme === 'dark') {
      this.hemiLight.color.setHex(0xbfdbfe);
      this.hemiLight.groundColor.setHex(0x1e293b);
      this.hemiLight.intensity = 0.78;
      this.sunLight.color.setHex(0xe0f2fe);
      this.sunLight.intensity = 1.35;
    } else {
      this.hemiLight.color.setHex(0xffffff);
      this.hemiLight.groundColor.setHex(0xcbd5e1);
      this.hemiLight.intensity = 0.9;
      this.sunLight.color.setHex(0xfff3de);
      this.sunLight.intensity = 1.55;
    }
    this.map?.triggerRepaint();
  }

  updateScene(input: ThreeSiteSceneInput): void {
    if (this.failed) return;

    this.updateLighting(
      input.sunAzimuthDeg,
      input.theme,
      input.shadowsEnabled,
      input.performanceMode
    );

    const hasConcept =
      input.ghostVisibility.concept && input.conceptSlices.length > 0;
    const firstSliceKey = input.conceptSlices[0]?.footprintAreaSqm ?? 0;
    const lastConceptSlice = input.conceptSlices[input.conceptSlices.length - 1];
    const sceneKey = JSON.stringify({
      plot: input.plotRingLngLat,
      nFloors: input.conceptSlices.length,
      cTop: lastConceptSlice?.heightM ?? 0,
      firstArea: firstSliceKey,
      gv: input.ghostVisibility,
      envTop: input.ghostSlices.far_mass[input.ghostSlices.far_mass.length - 1]?.heightM ?? 0,
      theme: input.theme,
      shadows: input.shadowsEnabled,
      perf: input.performanceMode,
      muted: input.mutedNoRoad,
      nbCount: input.nearbyBuildings.features.length,
    });
    if (sceneKey === this.lastSceneKey) return;
    this.lastSceneKey = sceneKey;

    disposeGroup(this.worldGroup);
    if (input.plotRingLngLat.length < 3) {
      this.basis = null;
      this.map?.triggerRepaint();
      return;
    }

    const origin = computeOrigin(input.plotRingLngLat);
    this.basis = origin;
    const allowShadows = input.shadowsEnabled && !input.performanceMode;

    // 1. Shadow-catcher ground plane
    if (allowShadows && hasConcept) {
      const groundGeom = new THREE.PlaneGeometry(680, 680);
      groundGeom.rotateX(-Math.PI / 2);
      const groundMat = new THREE.ShadowMaterial({
        opacity: input.theme === 'dark' ? 0.36 : 0.24,
      });
      const groundMesh = new THREE.Mesh(groundGeom, groundMat);
      groundMesh.position.y = 0.03;
      groundMesh.receiveShadow = true;
      this.worldGroup.add(groundMesh);

      // Nearby buildings (<= 250 m) receive real cast shadows from proposed tower via 1 merged ShadowMaterial draw call
      if (input.ghostVisibility.contextBuildings && input.nearbyBuildings.features.length > 0) {
        const nbGeoms: THREE.BufferGeometry[] = [];
        for (const f of input.nearbyBuildings.features) {
          const h = Number(f.properties?.['height'] ?? 9);
          const minH = Number(f.properties?.['minHeight'] ?? 0);
          const [lon0, lat0] = f.geometry.coordinates[0][0];
          const [ex, ny] = lngLatToLocalEN([lon0, lat0], origin);
          if (Math.hypot(ex, ny) > 250) continue;
          const g = extrudeToBuffer(f.geometry.coordinates, minH, h + 0.04, origin, 0.03);
          if (g) nbGeoms.push(g);
        }
        const mergedNb = mergeSafe(nbGeoms);
        if (mergedNb) {
          const nbMat = new THREE.ShadowMaterial({
            opacity: input.theme === 'dark' ? 0.32 : 0.24,
            side: THREE.DoubleSide,
          });
          const nbMesh = new THREE.Mesh(mergedNb, nbMat);
          nbMesh.receiveShadow = true;
          nbMesh.castShadow = false;
          this.worldGroup.add(nbMesh);
        }
      }
    }

    // 2. Active Concept Massing (floor bands, plinth ground tone, crisp slab reveals, parapet & clean EdgesGeometry)
    if (hasConcept) {
      const palette = input.theme === 'dark' ? USE_COLORS_DARK : USE_COLORS_LIGHT;
      const byUse = new Map<string, THREE.BufferGeometry[]>();
      const slabGeoms: THREE.BufferGeometry[] = [];
      const edgeGeoms: THREE.BufferGeometry[] = [];

      for (const s of input.conceptSlices) {
        const useKey = s.floorNumber === 1 ? `__plinth_${s.useType ?? 'Residential'}` : (s.useType ?? 'Residential');
        const slabH = Math.min(s.heightM, s.minHeightM + 0.24);
        for (const poly of s.polygonsLngLat) {
          const slabG = extrudeToBuffer(poly, s.minHeightM, slabH, origin, 0.04);
          if (slabG) slabGeoms.push(slabG);
          const bodyG = extrudeToBuffer(poly, slabH, Math.max(slabH + 0.05, s.heightM), origin, -0.04);
          if (bodyG) {
            const arr = byUse.get(useKey) ?? [];
            arr.push(bodyG);
            byUse.set(useKey, arr);
            if (!input.performanceMode) {
              edgeGeoms.push(bodyG.clone());
            }
          }
        }
      }

      // Roof parapet
      const top = input.conceptSlices[input.conceptSlices.length - 1];
      for (const poly of top.polygonsLngLat) {
        const capG = extrudeToBuffer(poly, top.heightM, top.heightM + 0.45, origin, 0.04);
        if (capG) slabGeoms.push(capG);
      }

      const slabMerged = mergeSafe(slabGeoms);
      if (slabMerged) {
        const slabMat = new THREE.MeshStandardMaterial({
          color: input.theme === 'dark' ? 0x334155 : 0xe2e8f0,
          roughness: 0.72,
          metalness: 0.05,
          transparent: input.mutedNoRoad,
          opacity: input.mutedNoRoad ? 0.32 : 1,
          side: THREE.DoubleSide,
        });
        const slabMesh = new THREE.Mesh(slabMerged, slabMat);
        slabMesh.castShadow = allowShadows;
        slabMesh.receiveShadow = allowShadows;
        this.worldGroup.add(slabMesh);
      }

      const activePalette: Record<string, number> =
        input.theme === 'dark'
          ? {
              Parking: 0x94a3b8,
              'Retail / Podium': 0xfb923c,
              Office: 0x38bdf8,
              Hotel: 0xa78bfa,
              Residential: 0x2dd4bf,
              Envelope: 0x60a5fa,
            }
          : {
              Parking: 0x64748b,
              'Retail / Podium': 0xf97316,
              Office: 0x0ea5e9,
              Hotel: 0x8b5cf6,
              Residential: 0x14b8a6,
              Envelope: 0x3b82f6,
            };

      for (const [useKey, geoms] of byUse.entries()) {
        const merged = mergeSafe(geoms);
        if (!merged) continue;
        const isPlinth = useKey.startsWith('__plinth_');
        const rawUse = isPlinth ? useKey.replace('__plinth_', '') : useKey;
        const baseColor = new THREE.Color(activePalette[rawUse] ?? palette[rawUse] ?? 0x14b8a6);
        if (isPlinth) baseColor.multiplyScalar(0.9);

        const mat = new THREE.MeshStandardMaterial({
          color: baseColor,
          roughness: input.performanceMode ? 0.72 : 0.34,
          metalness: input.performanceMode ? 0.04 : 0.16,
          transparent: input.mutedNoRoad,
          opacity: input.mutedNoRoad ? 0.32 : 0.99,
          side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(merged, mat);
        mesh.castShadow = allowShadows;
        mesh.receiveShadow = allowShadows;
        this.worldGroup.add(mesh);
      }

      if (!input.performanceMode && edgeGeoms.length > 0) {
        const combinedForEdges = mergeSafe(edgeGeoms);
        if (combinedForEdges) {
          const edgesGeom = new THREE.EdgesGeometry(combinedForEdges, 26);
          combinedForEdges.dispose();
          const lineMat = new THREE.LineBasicMaterial({
            color: input.theme === 'dark' ? 0xf8fafc : 0x0f172a,
            transparent: true,
            opacity: input.mutedNoRoad ? 0.2 : 0.36,
          });
          const lines = new THREE.LineSegments(edgesGeom, lineMat);
          this.worldGroup.add(lines);
        }
      }
    }

    // 3. Rule Ghost Layers (clean translucent massing + crown roofline silhouette when concept is visible)
    const hasConceptShown = input.ghostVisibility.concept && input.conceptSlices.length > 0;
    const ghostOrder: GhostStage[] = ['plot', 'setbacks', 'height_plane', 'caps', 'far_mass'];
    for (const stage of ghostOrder) {
      if (!input.ghostVisibility[stage]) continue;
      const rawSlices = input.ghostSlices[stage];
      if (!rawSlices || rawSlices.length === 0) continue;

      const coalesced = stage === 'plot' ? rawSlices : coalesceUniformSlices(rawSlices);
      const geoms: THREE.BufferGeometry[] = [];
      for (const s of coalesced) {
        for (const poly of s.polygonsLngLat) {
          const expand = stage === 'far_mass' ? 0.08 : 0;
          const g = extrudeToBuffer(poly, s.minHeightM, s.heightM, origin, expand);
          if (g) geoms.push(g);
        }
      }
      const merged = mergeSafe(geoms);
      if (!merged) continue;

      const stCfg = GHOST_STYLE[stage];
      const baseGhostOpacity =
        stage === 'far_mass' && hasConceptShown ? 0.065 : stCfg.opacity;
      const mat = new THREE.MeshStandardMaterial({
        color: stCfg.color,
        transparent: true,
        opacity: input.mutedNoRoad ? 0.05 : baseGhostOpacity,
        roughness: 0.65,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(merged, mat);
      this.worldGroup.add(mesh);

      if (!input.performanceMode) {
        // When concept 3D is shown alongside Allowed Mass, keep ONLY a clean top crown roofline outline (no heavy vertical wireframe cage).
        const outlineGeoms: THREE.BufferGeometry[] = [];
        const tierBreaks: FloorSlice[] = [];
        if (stage === 'far_mass' && hasConceptShown && coalesced.length > 0) {
          const top = coalesced[coalesced.length - 1];
          tierBreaks.push({
            ...top,
            minHeightM: Math.max(top.minHeightM, top.heightM - 0.18),
          });
        } else {
          for (let i = 0; i < coalesced.length; i++) {
            const cur = coalesced[i];
            const prev = tierBreaks[tierBreaks.length - 1];
            const isLast = i === coalesced.length - 1;
            if (!prev) {
              tierBreaks.push({ ...cur });
            } else if (
              !isLast &&
              prev.footprintAreaSqm > 0 &&
              Math.abs(cur.footprintAreaSqm - prev.footprintAreaSqm) / prev.footprintAreaSqm > 0.22
            ) {
              prev.heightM = coalesced[i - 1].heightM;
              tierBreaks.push({ ...cur });
            } else {
              prev.heightM = cur.heightM;
            }
          }
        }
        for (const s of tierBreaks) {
          for (const poly of s.polygonsLngLat) {
            const g = extrudeToBuffer(poly, s.minHeightM, s.heightM, origin, stage === 'far_mass' ? 0.09 : 0.02);
            if (g) outlineGeoms.push(g);
          }
        }
        const mergedOutline = mergeSafe(outlineGeoms);
        if (mergedOutline) {
          const edgeGeom = new THREE.EdgesGeometry(mergedOutline, 28);
          mergedOutline.dispose();
          const lineMat = new THREE.LineBasicMaterial({
            color: input.theme === 'dark' && stage === 'far_mass' ? 0x93c5fd : stCfg.edgeColor,
            transparent: true,
            opacity: stage === 'far_mass' ? (hasConceptShown ? 0.54 : 0.86) : 0.72,
          });
          const lines = new THREE.LineSegments(edgeGeom, lineMat);
          this.worldGroup.add(lines);
        }
      }
    }

    this.map?.triggerRepaint();
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, options: maplibregl.CustomRenderMethodInput): void {
    if (this.failed || !this.renderer || !this.basis || !this.map) return;
    // Skip site model rendering when zoomed way out on globe view
    if (this.map.getZoom() < 11.5) return;

    const mapMat = new THREE.Matrix4().fromArray(
      Array.from(options.defaultProjectionData.mainMatrix)
    );
    this.camera.projectionMatrix.copy(mapMat).multiply(this.basis.modelMatrix);
    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
  }

  onRemove(): void {
    disposeGroup(this.worldGroup);
    this.renderer?.dispose();
    this.renderer = null;
    this.map = null;
  }
}
