# Technical & Product Decisions (`DECISIONS.md`)

1. **Single Study Zone: Orange `ย.7-21` (2013) -> `ย.10-5` (4th Draft), Phra Khanong (`Sukhumvit 81–101/1`)**
   - *Reason:* Both 2013 Royal Gazette and 4th Draft 15-day notice texts publish explicit street/canal boundaries, pairing a `30 m` BTS arterial with `6–10 m` residential sois and clear FAR (`5.0` -> `5.5`) + OSR (`6.0%` -> `7.5%`) deltas.

2. **OSR Evaluated Against Total Floor Area (GFA), Plus 30% Plot-Area BMA Minimum**
   - *Reason:* `MR 56 ข้อ ๔` and `Draft 4 ข้อ ๒` define OSR as `Open Space / Total Floor Area`, while `BMA Ordinance 2544 ข้อ 52(1)` and `MR 33 ข้อ 6(1)` enforce a `30% of plot area` open-space floor for residential buildings.

3. **Pure TypeScript Geometry Core (`src/engine/`) with `clipper2-ts` + `proj4` (EPSG:32647)**
   - *Reason:* Running `clipper2-ts` in UTM 47N metres avoids WebMercator latitude distortion (~3% at 13.7°N) and WASM worker-init latency, keeping full 3D slice evaluation at `< 50 ms` typical in a Comlink Web Worker.

4. **Euclidean Capsule Subtraction for Per-Edge Setbacks**
   - *Reason:* Subtracting `inflatePathsD` segment capsules per edge handles concave L-shapes and U-courtyards accurately around reflex corners without over-cutting narrow tips, unlike naive mitered polygon insetting.

5. **2x Height Plane + MR 55 Clauses 45/46 Corner Exemption**
   - *Reason:* Each floor slice at height `h` subtracts `max(0, h/2 - w)` inward from road lines; when unequal roads meet at a corner, the narrower road's height-plane strip is waived within `60 m` of the wider road per `MR 55 ข้อ 46`.

6. **Two Distinct High-Rise (`>=23 m`) vs Mid-Rise (`<23 m`) Setback Regimes**
   - *Reason:* `MR 33 ข้อ 4` mandates `6.0 m` setbacks on all sides once height `>= 23 m` or GFA `>= 10,000 m²`, whereas `MR 55 ข้อ 41/50` allows `2–3 m` setbacks below `23 m`. Small/sliver plots automatically stay in `< 23 m` regime rather than collapsing to `0 m²`.

7. **Top-Floor Binary-Search Area Trimming for Exact Floor Reconciliation**
   - *Reason:* When FAR budget truncates the top floor, binary-search inward offsetting trims the actual top polygon so `sum(floor.footprintAreaSqm) === totalGFA` geometrically as well as numerically.

8. **Deterministic Concept Generators (A: Oriented Slab/Bar, B: Podium + Tower, C: Courtyard/L-Wing)**
   - *Reason:* Histogram largest-oriented-rectangle aligned to the longest frontage plus clipped podium/courtyard extrusions ensure every concept stays 100% inside the allowed envelope for arbitrary concave shapes.

9. **MapLibre GL JS `fill-extrusion` Only + OpenFreeMap Basemap + Static Overpass GeoJSON**
   - *Reason:* Zero paid APIs, zero runtime keys, fast `min_height`/`height` slice rendering for 3,837 real OSM context buildings and live concept massing on an ordinary laptop.

10. **rAF Debounce + Monotonic Job ID Cancellation in Comlink Worker**
    - *Reason:* Coalesces rapid `terra-draw` vertex-drag events per animation frame and discards stale worker responses so UI remains responsive at 60 fps.

11. **Verified vs Unverified Rule Provenance Schema (`rules/schema.json`)**
    - *Reason:* Every statutory number carries an exact document + clause + URL/page; non-statutory assumptions (`3.2 m` floor height, `<60 m²` unit size, enclosed parking FAR interpretation) carry visible `UNVERIFIED` badges in the UI.
