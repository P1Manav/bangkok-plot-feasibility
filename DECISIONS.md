# Technical & Product Decisions (`DECISIONS.md`)

1. **Study Corridor & Zone Split: Orange `ย.7-21` (2013) vs `ย.10-5` East / `ย.9-26` West (4th Draft)**
   - *Reason:* Royal Gazette B.E. 2556 (`ข้อ ๑๓–๑๔`, Orange Zone `ย.7-21`) and Draft 4 (`09_ข้อกำหนดฯ`, `11_แนบท้ายฯ`) publish explicit street/canal boundaries around Phra Khanong (`Soi 81–101/1`), pairing a `31 m` BTS arterial (`ถนนสุขุมวิท` in BMA DPW) with `6–12.5 m` sois and automatic centroid lookup across East/West sub-zones (`ย.7-21` is kept specifically as an enacted Orange benchmark against the 4th Revision draft).

2. **OSR Evaluated Against Total Floor Area (GFA), Plus Type-Specific BCA Open-Space Floors**
   - *Reason:* `MR 56 ข้อ ๔` and `Draft 4 ข้อ ๒` define OSR as `Open Space / Total Floor Area`, while `MR 33 ข้อ 6(1)/(2)` enforces `30% of plot area` for residential/mixed-use (`BMA 2544 ข้อ 52(1)`) and `10%` for commercial office/hotel buildings, measured against the ground-projected union of all floor slices (capturing cantilevers).

3. **Pure TypeScript Geometry Core (`src/engine/`) with `clipper2-ts` + `proj4` (EPSG:32647)**
   - *Reason:* Running `clipper2-ts` in UTM 47N metres avoids WebMercator latitude distortion (`~3%` at `13.7°N`) and WASM init stalls; precomputed edge-pair bounds + rule-value-fingerprinted LRU caching + tail-slice budget trimming yield `11.57 ms` median / `41.17 ms` p95 (`58.79 ms` max, median-of-3 on `12th Gen i7-12700`) across `320` random star plots.

4. **Transparent Setback Conflict (`whole_building` Default vs Live `per_wall` Toggle) & Capsule Subtraction**
   - *Reason:* Default applies the conservative whole-building height band (`unverified`, `MR 55 ข้อ 50`) while a live `Setback: Whole bldg / Per wall` UI toggle models `BMA 2544 ข้อ 54` stepped setbacks cleanly in both `envelope.ts` and `concepts.ts` and displays exact GFA/height delta; subtracting rounded segment capsules ensures concave plots hold corner clearance.

5. **2x Height Plane + Strict MR 55 Clauses 45/46 Adjacent Corner & Opposing Flanking Exemptions**
   - *Reason:* Each slice at `h` subtracts `max(0, h/2 - w)` inward half-space + Euclidean capsule; Clause 46 measures `60 m` strictly along the narrower road from a shared corner vertex, and Clause 45 restricts opposing-road flanking relief (`<= 60 m`) without chain-exemptions.

6. **No Silent Road Invention & Parking FAR Honesty (`Yes / No` Toggle)**
   - *Reason:* Unmarked plots default all edges to `'neighbour'` with an explicit `< 23 m` banner (`road_frontage` fails); `podiumParkingCountsTowardFar` and `basementParkingCountsTowardFar` stay `unverified` (`supportType: "inferred"`) defaulting conservatively to `true`, with a live `Yes / No` basement FAR UI toggle displaying exact GFA & height impact across Condo, Office, Hotel, and Mixed-Use modes.

7. **Exact Shoelace Reconciliation + Per-Floor Use Tagging**
   - *Reason:* Binary-search inward offsetting trims top slabs and assigns `Parking`, `Retail / Podium`, `Office`, `Hotel`, or `Residential` uses so polygon areas, table sums, Net/Core breakdowns, units/keys, and reported GFA reconcile identically.

8. **Code-Split Landing & 3D Workbench, Globe Intro, Three.js Lazy Site Layer, Semantic Presets, Stepwise Undo/Redo & Mobile Toolbar**
   - *Reason:* Routing `/` to `LandingPage` (with engine-computed `landingSample.json` and collapsed technical details, plus desktop-only idle `LandingGlobeHero`) and lazy-loading `WorkbenchShell` (`58.02 kB`) + `MapView` (`113.41 kB`) + `MapLibre GL JS 5.24.1` (`1,054.29 kB` / `285.15 kB` gzip) keeps main entry `index-*.js` at `58.20 kB` (`18.60 kB` gzip) while opening `#app` and `#bkk1_<base64url>` directly into the tool. MapLibre uses globe projection (`setProjection({ type: 'globe' })`), sky atmosphere, NASA GIBS `BlueMarble_NextGeneration` (Public Domain) cross-fading cleanly (`z6..11.5`) into OpenFreeMap `liberty` vector tiles, plus an interruptible Earth-to-Phra Khanong intro (`Skip intro (Esc)` / `Esc` / pointer). `build-presets.ts` computes 3 presets flush against `public/data/roads.geojson`, while `presets.ts` uses `WeakMap`-memoized semantic selectors (`findSemanticSukhumvitEast`, `findSemanticSoi97`, `findSemanticCornerPair`) instead of brittle OSM IDs, guaranteeing atomic `plotSyncCounter` + `cameraFrameCounter` reloads from every UI state.

9. **Explicit Three.js (`MIT`) Allowance Decision for the MapLibre Custom Site Layer**
   - *Decision:* Round 2 explicitly overturns the Round 0 "`fill-extrusion`-only / no Three.js" constraint **strictly for the lazy-loaded MapLibre custom 3D layer (`src/components/threeSiteLayer.ts`, `three` MIT, `568.19 kB` / `144.44 kB` gzip async chunk)** rendering the active parcel, setback planes, stepped 2x road height envelopes, banded concept slabs (`Design A`–`Max-Yield`) with crisp `EdgesGeometry` silhouettes, shadow-catcher ground, and `PCFSoftShadowMap` shadows onto surrounding `<=250 m` buildings (with automatic WebGL fallback to MapLibre `fill-extrusion` and user-toggleable `Auto / Quality / Perf` + FPS guard). Paid proprietary tiles (such as Google Photorealistic 3D Tiles) remain strictly forbidden.

10. **Strict 1-Action = 1-Step Undo/Redo, Layers Panel, `Design D (Max-Yield)` & Compact Mobile Layout**
    - *Reason:* Every user mutation commits one entry in the 100-step undo/redo stack (`plotVersion`-aware equality check + distinct `edge-range-*` / `edge-num-*` slider/input coalescing + disabled `.seg-btn:disabled` styling). `LayersPanel` persists visual layer toggles/opacities (Parcels, Land Use, Roads, Buildings, BTS TOD `500 m` catchments, Study Zone, Shadows, Quality mode) in `sessionStorage` (`bkk_layers_v1`) outside undo. `Design D — Max-Yield` packs floorplates directly within the intersected 3D zoning envelope and exposes FAR/Envelope GFA utilization % plus the exact bottleneck reason, alongside a compact `54 px` mobile header (`More ▾` overflow) and `44 px` bottom action toolbar (`<720 px`).
