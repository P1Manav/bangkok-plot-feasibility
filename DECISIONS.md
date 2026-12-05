# Technical & Product Decisions (`DECISIONS.md`)

1. **Study Corridor & Zone Split: `ย.7-21` (2013) vs `ย.10-5` East / `ย.9-26` West (4th Draft)**
   - *Reason:* Royal Gazette B.E. 2556 and Draft 4 (`09_ข้อกำหนดฯ`, `11_แนบท้ายฯ`) publish explicit street/canal boundaries around Phra Khanong (`Soi 81–101/1`), pairing a `30 m` BTS arterial with `6–10 m` sois and automatic centroid lookup across East/West sub-zones.

2. **OSR Evaluated Against Total Floor Area (GFA), Plus Type-Specific BCA Open-Space Floors**
   - *Reason:* `MR 56 ข้อ ๔` and `Draft 4 ข้อ ๒` define OSR as `Open Space / Total Floor Area`, while `MR 33 ข้อ 6(1)/(2)` enforces `30% of plot area` for residential/mixed-use (`BMA 2544 ข้อ 52(1)`) and `10%` for commercial office/hotel buildings, measured against the ground-projected union of all floor slices (capturing cantilevers).

3. **Pure TypeScript Geometry Core (`src/engine/`) with `clipper2-ts` + `proj4` (EPSG:32647)**
   - *Reason:* Running `clipper2-ts` in UTM 47N metres avoids WebMercator latitude distortion (`~3%` at `13.7°N`) and WASM init stalls; precomputed edge-pair bounds + rule-value-fingerprinted LRU caching yield `6.47 ms` median / `24.50 ms` p95 (`33.97 ms` max, median-of-3 on `12th Gen i7-12700`) across `320` random star plots.

4. **Transparent Setback Conflict (`whole_building` Default vs Live `per_wall` Toggle) & Capsule Subtraction**
   - *Reason:* Default applies the conservative whole-building height band (`unverified`, `MR 55 ข้อ 50`) while a live `Setback: Whole bldg / Per wall` UI toggle models `BMA 2544 ข้อ 54` stepped setbacks cleanly in both `envelope.ts` and `concepts.ts` and displays exact GFA/height delta; subtracting rounded segment capsules ensures concave plots hold corner clearance.

5. **2x Height Plane + Strict MR 55 Clauses 45/46 Adjacent Corner & Opposing Flanking Exemptions**
   - *Reason:* Each slice at `h` subtracts `max(0, h/2 - w)` inward half-space + Euclidean capsule; Clause 46 measures `60 m` strictly along the narrower road from a shared corner vertex, and Clause 45 restricts opposing-road flanking relief (`<= 60 m`) without chain-exemptions.

6. **No Silent Road Invention + Explicit Basement vs Podium Parking Trade-off**
   - *Reason:* Unmarked plots default all edges to `'neighbour'` with an explicit `< 23 m` banner (`road_frontage` fails), while basement (non-FAR up to 5 setback-clear levels) vs podium parking (`counted in FAR`) toggles stall capacity cleanly across Condo, Office, Hotel, and Mixed-Use modes.

7. **Exact Shoelace Reconciliation + Per-Floor Use Tagging**
   - *Reason:* Binary-search inward offsetting trims top slabs and assigns `Parking`, `Retail / Podium`, `Office`, `Hotel`, or `Residential` uses so polygon areas, table sums, Net/Core breakdowns, units/keys, and reported GFA reconcile identically.

8. **Code-Split 3D Workbench, Reproducible BMA+Overture+Google2.5D Calibration, Three-Tier Statuses, Share Token & A4 Summary**
   - *Reason:* Lazy-loaded MapLibre (`1,054 kB`, `chunkSizeWarningLimit: 1100`), lazy panels (`DataQualityPanel`, `AssumptionsPanel`, `PrintSummaryModal`, `RoadSensitivityTable`, `RulesPackTab`), and `#bkk1_<base64url>` hash sharing keep the main entry to ~`61 kB` (~`18 kB` gzip). `enrich:site` reads committed SHA-256 `data-sources/overture_buildings_phra_khanong.json.gz` (with env/DuckDB/CLI fallback), matches `114` BMA `ROAD_BMA` ground-truth segments (`MAE 6.43 m` calibration), `verify:quotes` enforces lossless ASA glyph Tier-1 strict matching (`144` verified rules checked, `0` failures: `144` strict matches, `0` lenient matches), and three clear status tiers (`verified`, `unverified`, `assumption`) keep statutory vs engineering decisions transparent.
