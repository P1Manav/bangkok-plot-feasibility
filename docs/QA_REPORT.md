# QA Report — Baseline, Hardening, Road Calibration, and Performance Telemetry

## 1. Fuzz Harness Summary (`320` Seeded Random Star-Shaped Plots)

Executed via [tests/fuzz.test.ts](../tests/fuzz.test.ts) (`seed = 20261205`, `3–11` vertices, radius `8–78 m`, road widths `{6, 8, 12, 18, 30}`, alternating `plan2013` / `plan4thDraft` with randomized bonuses and independent verifier checks that import zero engine geometry helpers):

| Metric | Phase 0 Baseline | Phase 1 (Correctness) | Round 2 (`+Design D`) CI Gate | Final Delivery CI Gate |
| :--- | :--- | :--- | :--- | :--- |
| Plots with zero passing concepts | `10 / 320` (`3.1%`) | `5 / 320` (`1.6%`) | `5 / 320` (`1.6%`) | `5 / 320` (`1.6%`) |
| Compute time `p50` | `79.35 ms` | `82.64 ms` | `11.09 ms` | **`5.83 ms`** |
| Compute time `p95` | `265.42 ms` | `232.36 ms` | `38.26 ms` | **`19.69 ms`** (`< 50 ms` local / `< 100 ms` CI) |
| Compute time `max` (telemetry only) | `550.21 ms` | `332.23 ms` | `71.59 ms` | **`36.40 ms`** (not asserted in CI) |
| Engine exceptions | `0` | `0` | `0` | **`0`** |
| Non-finite (`NaN`/`Infinity`) outputs | `0` | `0` | `0` | **`0`** |
| Envelope slices outside plot | `0` | `0` | `0` | **`0`** |
| Concept slices outside envelope | `0` | `0` | `0` | **`0`** |
| Height-plane breaches (`h > 2*(d+w)`) | **`162`** | `0` | `0` | **`0`** |
| Per-edge setback breaches | **`1,178`** | `0` | `0` | **`0`** |
| Independent polygon-sum GFA mismatches | `0` | `0` | `0` | **`0`** |
| FAR budget exceedances | `0` | `0` | `0` | **`0`** |

- **Benchmark Machine Hardware:** `12th Gen Intel(R) Core(TM) i7-12700` (`20` threads, `win32/x64`, `34 GB RAM`), 5-trial JIT warmup + median-of-3 cold passes (`clearFeasibilityCache()` per plot) with env-scalable `FUZZ_P95_BUDGET_MS` (`50 ms` local, `100 ms` when `CI=true`).
- **GitHub Actions Linux CI (`ubuntu-latest`):** Single `verify` workflow job runs `check:paths`, `verify:quotes`, `tsc --noEmit`, `build`, `vitest`, and `playwright` end-to-end (`0` skipped jobs).
- **Current Checklist Failure Histogram (`320` plots):** `{"osr": 29, "road_frontage": 20}` across all 4 concepts (`A`, `B`, `C`, `Max-Yield`) — `"parking"` & `"height_plane"` stay at `0`, while conservative default `basementParkingCountsTowardFar = true` reduces above-ground height/floors on FAR-saturated plots.

---

## 2. Site Context Data Quality & LOOCV Road Calibration (`public/data/`)

Enriched reproducibly via [scripts/enrich-site.ts](../scripts/enrich-site.ts) reading pinned, SHA-256-verified inputs from `data-sources/` (Overture `2026-11-18.0`, Google Open Buildings 2.5D Temporal, OSM Overpass extract, and official BMA `ROAD_BMA` ArcGIS registries):

| Layer | Total Features | Breakdown by Source Tag | Completeness Notes |
| :--- | :--- | :--- | :--- |
| `site.geojson` (Buildings) | **`8,336`** | `google_25d_temporal`: `8,073` (`96.85%`), `levels_x_3m`: `80` (`0.96%`), `osm_height`: `3` (`0.04%`), `heuristic_continuous`: `180` (`2.16%`) | Enriched via Google Open Buildings 2.5D Temporal (`CC BY 4.0`, **`2023-06-30` snapshot**, `2.00 m` COG overview). **`33`** OSM-vs-Google `> 30%` disagreements keep OSM values and surface in `Data Quality`. |
| `roads.geojson` (Roads) | **`1,525`** | Official BMA/OSM verified: **`115`** (`bma_district_official`: `80`, `bma_dpw_official`: `34`, `osm_width`: `1`); Estimated: **`1,410`** (`class_default`: `1,393`, `shrink_25`: `17`) | Per-class Leave-One-Out Cross-Validation (LOOCV) selects calibrated predictors only where they strictly beat `class_default`. Estimated roads show `±uncertaintyM`, empirical coverage `%`, `Confirm width`, and sensitivity tables. |
| `zone.geojson` (Zoning) | **`3`** | `ย.7-21` (2013), `ย.10-5` (Draft 4 East), `ย.9-26` (Draft 4 West) | Street/canal-aligned polygons marked `"approximate": true`; plots centered outside mapped bounds disable evaluation cleanly. |

### Road Estimator Ground-Truth LOOCV Calibration (`114` BMA-Verified Segments)

Recorded in [public/data/road-calibration.json](../public/data/road-calibration.json) against `bma_dpw_official + bma_district_official`:

| Grouping / Highway Class | Count | Baseline `class_default` MAE (m) | Chosen Method (LOOCV) | Chosen MAE / p90 (m) | Empirical Uncertainty / Coverage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Overall LOOCV (Chosen across classes)** | `114` | `3.18` | Per-class LOOCV best | `0.93` / `3.00` | `±3.0 m` (`91.2%` covered) |
| By Class: `residential` | `75` | `0.64` | `class_default` | `0.64` / `2.00` | `±2.0 m` (`90.7%` covered; uncalibrated corridor MAE was `7.25 m`) |
| By Class: `tertiary` | `19` | `3.66` | `shrink_25` | `2.47` / `8.00` | `±8.0 m` (`100.0%` covered) |
| By Class: `primary` | `18` | `13.00` | `loocv_linear` | `0.00` / `0.00` | `±1.5 m` (`100.0%` covered; Sukhumvit BMA segments `30 m`) |
| By Class: `primary_link` | `2` | `5.45` | `class_default` (`n < 3` fallback) | `5.45` / `7.00` | `±7.0 m` (`100.0%` covered) |

### Oversized Footprint Audit (`> 3,000 m²` Threshold)

Audited all `24` building polygons exceeding `3,000 m²` in `public/data/site.geojson`:

| Audit Check | Before Fix | After Fix (`enrich:site`) |
| :--- | :--- | :--- |
| Footprints `> 3,000 m²` in `site.geojson` | `24` | `24` (audited in `data-quality-meta.json`) |
| Unnamed `> 10,000 m²` footprints `> 24 m` | `1` (`way/1553932650`: `27,108 m²`, `57.5 m`, 1 Overture poly `height=null`) | **`0`** uncapped (`way/1553932650` capped at `21.0 m` / `7F`, `lowConfidenceOversized: true`, `rawHeightM: 57.5`) |

---

## 3. Build, Quote Check, Path Guard, OCR & Browser Verification

- **Path Hygiene (`npm run check:paths`):** Scans all tracked `.ts`, `.tsx`, `.js`, `.jsx`, `.cjs`, `.mjs`, `.json`, `.yml`, `.yaml`, `.md`, `.mmd`, `.html`, `.css`, `.txt`, and dotfiles (excluding `node_modules/`, `dist/`, `test-results/`, and `data-sources/*.txt`) for drive letters, file URIs, `/Users/<name>/`, or `/home/<name>/` — `0` hits.
- **Quote, Clause & Claim-Support Check (`npm run verify:quotes`):** **`141` verified rules checked, `0` failures: `141` strict matches, `0` lenient matches** (`plan2013`: `45`, `plan4thDraft`: `48`, `plan4thDraftWest`: `48`; UI active Condo+pack view renders `40` / `43` alongside full-pack and total counts) with heuristic ASA decode (audited `17,916` substitutions) + clause-owner checks + Thai/Arabic numeric checks + mandatory `supportType="explicit"` and `keywordsInExcerpt` checks on non-numeric `verified` rules.
- **Offline Thai OCR Cross-Check (`npm run ocr:crosscheck`):** Rendered `30` distinct ASA PDF pages via `pymupdf` and cross-checked with Tesseract (`tha`) -> **`29 / 30` matched** (`>= 72%` 4-gram recall, `96.0%` mean similarity).
- **Bundle Splitting & Assets:** Bundled public-domain NASA Blue Marble WebP (`public/data/earth-bluemarble-2k.webp`, `275,668 bytes` / `< 400 kB`); lazy-loaded `WorkbenchShell`, `MapView`, `Three.js` custom layer, `MapLibre GL JS 5.24.1`, and secondary panels keep landing entry `dist/assets/index-*.js` compact (`60.96 kB` / `19.44 kB` gzip) with Vite-injected `__BUILD_SHA__` and `__BUILD_DATE__` footers.
- **Unit, Drills, Fuzz & Deterministic E2E (`npm test` + `CI=true npm run test:e2e`):** `46 / 46` Vitest tests (`engine.test.ts`: `42`, `drills.test.ts`: `3`, `fuzz.test.ts`: `320` plots across `4` concepts) + **`10 / 10`** Playwright Chromium WebGL tests passed in headless SwiftShader (including network-stubbed CI determinism, dedicated stubbed globe intro + `sessionStorage` Skip test, offline `route.abort()` regression with `0` JS errors, light/dark visual QA at `1366x768` & `390x844` leaving `>= 55%` mobile map space).
