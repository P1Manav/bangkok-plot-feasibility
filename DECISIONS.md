# Technical & Product Decisions (`DECISIONS.md`)

1. **Study Corridor & Zone Split: `ย.7-21` (2013) vs `ย.10-5` East / `ย.9-26` West (4th Draft)**
   - *Reason:* Royal Gazette B.E. 2556 and Draft 4 (`09_ข้อกำหนดฯ`, `11_แนบท้ายฯ`) publish explicit street/canal boundaries around Phra Khanong (`Soi 81–101/1`), pairing a `30 m` BTS arterial with `6–10 m` sois and automatic centroid lookup across East/West sub-zones.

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

8. **Code-Split 3D Workbench, Reproducible LOOCV Calibration, Shared Assumption Guards, Share Token & A4 Summary**
   - *Reason:* Lazy-loaded MapLibre (`1,054 kB`, `chunkSizeWarningLimit: 1100`), lazy panels (`DataQualityPanel`, `AssumptionsPanel`, `PrintSummaryModal`, `RoadSensitivityTable`, `RulesPackTab`), and `#bkk1_<base64url>` hash sharing keep the main entry to `66.55 kB` (`19.32 kB` gzip). `enrich:site` reads committed SHA-256 `data-sources/overture_buildings_phra_khanong.json.gz` (with env/DuckDB/CLI fallback) and runs per-class LOOCV against `114` BMA `ROAD_BMA` segments (`overall MAE 0.93 m`, `91.2%` coverage, keeping `class_default` whenever corridor spans fail to beat baseline); `verify:quotes` enforces heuristic ASA decode (audited & OCR cross-checked via Tesseract `-l tha` on `30` samples: `29/30`, `96.0%` mean similarity) + claim-support checks (`141` verified rules checked, `0` failures: `141` strict matches, `0` lenient matches); `src/engine/assumptions.ts` enforces uniform MR 55 Cl. 22 bounds across UI, engine & share decode; and three status tiers (`verified`, `unverified`, `assumption`) keep statutory vs engineering decisions transparent.
