# QA Report — Baseline, Hardening, Road Calibration, and Performance Telemetry

## 1. Fuzz Harness Summary (`320` Seeded Random Star-Shaped Plots)

Executed via [tests/fuzz.test.ts](../tests/fuzz.test.ts) (`seed = 20261205`, `3–11` vertices, radius `8–78 m`, road widths `{6, 8, 12, 18, 30}`, alternating `plan2013` / `plan4thDraft` with randomized bonuses and independent verifier checks that import zero engine geometry helpers):

| Metric | Phase 0 Baseline | Phase 1 (Correctness) | Final Median-of-3 CI Gate |
| :--- | :--- | :--- | :--- |
| Plots with zero passing concepts | `10 / 320` (`3.1%`) | `5 / 320` (`1.6%`) | `5 / 320` (`1.6%`) |
| Compute time `p50` | `79.35 ms` | `82.64 ms` | **`6.69 ms`** (`11.9x` faster) |
| Compute time `p95` | `265.42 ms` | `232.36 ms` | **`26.05 ms`** (`< 50 ms` local / `< 100 ms` CI) |
| Compute time `max` (telemetry only) | `550.21 ms` | `332.23 ms` | **`33.08 ms`** (not asserted in CI) |
| Engine exceptions | `0` | `0` | `0` |
| Non-finite (`NaN`/`Infinity`) outputs | `0` | `0` | `0` |
| Envelope slices outside plot | `0` | `0` | `0` |
| Concept slices outside envelope | `0` | `0` | `0` |
| Height-plane breaches (`h > 2*(d+w)`) | **`162`** | `0` | **`0`** |
| Per-edge setback breaches | **`1,178`** | `0` | **`0`** |
| Independent polygon-sum GFA mismatches | `0` | `0` | **`0`** |
| FAR budget exceedances | `0` | `0` | **`0`** |

- **Benchmark Machine Hardware:** `12th Gen Intel(R) Core(TM) i7-12700` (`20` threads, `win32/x64`, `34 GB RAM`), 5-trial JIT warmup + median-of-3 cold passes (`clearFeasibilityCache()` per plot) with env-scalable `FUZZ_P95_BUDGET_MS` (`50 ms` local, `100 ms` when `CI=true`).
- **GitHub Actions Linux CI (`ubuntu-latest`):** Single `verify` workflow job passes `check:paths`, `verify:quotes`, `tsc --noEmit`, `build`, `vitest`, and `playwright` end-to-end (`~2m` total runtime, `0` skipped jobs).
- **Current Checklist Failure Histogram (`320` plots):** `{"osr": 5, "road_frontage": 15}` — `"parking"` failures dropped to `0` after adding multi-level basement + automatic podium fallback parking. Remaining `5` plots correspond to geometric open-space/landlocked frontage hard limits.

---

## 2. Site Context Data Quality & Road Calibration (`public/data/`)

Enriched reproducibly via [scripts/enrich-site.ts](../scripts/enrich-site.ts) reading pinned, SHA-256-verified inputs from `data-sources/` (Overture `2026-11-18.0`, Google Open Buildings 2.5D Temporal, OSM Overpass extract, and official BMA `ROAD_BMA` ArcGIS registries):

| Layer | Total Features | Breakdown by Source Tag | Completeness Notes |
| :--- | :--- | :--- | :--- |
| `site.geojson` (Buildings) | **`8,336`** | `google_25d_temporal`: `8,073` (`96.85%`), `levels_x_3m`: `80` (`0.96%`), `osm_height`: `3` (`0.04%`), `heuristic_continuous`: `180` (`2.16%`) | Enriched via Google Open Buildings 2.5D Temporal (`CC BY 4.0`, **`2023-06-30` snapshot**, `2.00 m` COG overview). **`33`** OSM-vs-Google `> 30%` disagreements keep OSM values and surface in `Data Quality`. |
| `roads.geojson` (Roads) | **`1,525`** | Official BMA/OSM verified: **`115`** (`bma_district_official`: `80`, `bma_dpw_official`: `34`, `osm_width`: `1`); Estimated: **`1,410`** (`corridor_buildings_measured`: `775`, `class_default`: `470`, `corridor_onesided_estimated`: `65`, `named_corridor_override`: `62`, `corridor_same_street`: `22`, `lanes_x_3.25m`: `16`) | Enhanced alias + 3-point proximity matching against BMA `ROAD_BMA` (`179` official polylines). Estimated roads carry calibrated `uncertaintyM` bounds and inline `Confirm width` controls in the UI. |
| `zone.geojson` (Zoning) | **`3`** | `ย.7-21` (2013), `ย.10-5` (Draft 4 East), `ย.9-26` (Draft 4 West) | Street/canal-aligned polygons marked `"approximate": true`; plots centered outside mapped bounds disable evaluation cleanly. |

### Road Estimator Ground-Truth Calibration (`114` BMA-Verified Segments)

Recorded in [public/data/road-calibration.json](../public/data/road-calibration.json) against `bma_dpw_official + bma_district_official`:

| Grouping | Sample Count | MAE (m) | 90th-Percentile Error (m) | Empirical Finding |
| :--- | :--- | :--- | :--- | :--- |
| **Overall (`114` BMA segments)** | `114` | `6.43` | `18.0` | Facade-span estimators systematically exceed narrower cadastral ROWs where buildings set back from property lines. |
| `class_default` (highway tag baseline) | `112` | `3.14` | `13.0` | Most stable fallback on narrow local lanes (`6 m` residential baseline vs `6–8 m` BMA sois). |
| `corridor_buildings_measured` | `66` | `6.35` | `14.0` | Captures building-to-building facade width (`2–6 m` wider per side on set-back shophouses). |
| `corridor_onesided_estimated` | `2` | `6.50` | `7.0` | Small sample; two-sided symmetry fails along walled compounds. |
| `named_corridor_override` | `35` | `7.00` | `18.0` | High variance along feeder intersections (`Soi 50`, `Soi 81`, `Soi 101`). |
| `corridor_same_street` | `5` | `11.20` | `20.0` | Street-name propagation spans wide commercial vs narrow residential sub-stretches. |
| By Class: `primary` | `18` | `1.00` | `1.0` | Sukhumvit arterial (`30 m`) agrees tightly with DPW ROW. |
| By Class: `residential` | `75` | `7.24` | `18.0` | Building setbacks inflate facade-based residential estimates. |
| By Class: `tertiary` | `19` | `8.32` | `18.5` | Collector sois vary between `8.25 m` (`Soi 81`) and `15.9 m` (`Soi 101/1`). |
| By Class: `primary_link` | `2` | `7.05` | `14.1` | Junction flares differ from main carriageway width. |

---

## 3. Build, Quote Check, Path Guard & Browser Verification

- **Path Hygiene (`npm run check:paths`):** Scans all tracked `.ts`, `.tsx`, `.json`, `.yml`, `.md`, and `.mjs` files (excluding `node_modules/`, `dist/`, and `data-sources/*.txt`) for drive letters, file URIs, macOS home paths, or local usernames — `0` hits.
- **Quote & Clause Verification (`npm run verify:quotes`):** **`144` verified rules checked, `0` failures: `144` strict matches, `0` lenient matches** (lossless ASA glyph decode + section-exact clause ownership + Thai/Arabic numeric checks + self-test mutations).
- **Bundle Splitting:** Lazy MapLibre (`1,054.29 kB`), lazy secondary panels (`DataQualityPanel`, `AssumptionsPanel`, `PrintSummaryModal`, `RoadSensitivityTable`, `RulesPackTab`), main entry `dist/assets/index-*.js` ~`61 kB` (~`18 kB` gzip).
- **Unit, Drills & Fuzz Tests (`npm test`):** `33 / 33` passed (`engine.test.ts`: `29`, `drills.test.ts`: `3`, `fuzz.test.ts`: `320` plots).
- **Playwright E2E & Live Smoke (`npm run test:e2e`, `npm run smoke:live`):** `3 / 3` E2E tests passed with `0` console/page errors across `1440x900`, `1366x768`, and `390x844`, verifying confirm-width, setback toggle, Assumptions panel, shareable `#bkk1_` URL hash + invalid hash warning, and printable A4 summary.
