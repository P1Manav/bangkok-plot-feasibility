# QA Report — Baseline, Hardening, Road Calibration, and Performance Telemetry

## 1. Fuzz Harness Summary (`320` Seeded Random Star-Shaped Plots)

Executed via [tests/fuzz.test.ts](../tests/fuzz.test.ts) (`seed = 20261205`, `3–11` vertices, radius `8–78 m`, road widths `{6, 8, 12, 18, 30}`, alternating `plan2013` / `plan4thDraft` with randomized bonuses and independent verifier checks that import zero engine geometry helpers):

| Metric | Phase 0 Baseline | Phase 1 (Correctness) | Round 1 CI Gate | Round 2 (`+Design D`) CI Gate |
| :--- | :--- | :--- | :--- | :--- |
| Plots with zero passing concepts | `10 / 320` (`3.1%`) | `5 / 320` (`1.6%`) | `5 / 320` (`1.6%`) | `5 / 320` (`1.6%`) |
| Compute time `p50` | `79.35 ms` | `82.64 ms` | `11.29 ms` | **`11.09 ms`** (`7.2x` faster) |
| Compute time `p95` | `265.42 ms` | `232.36 ms` | `40.10 ms` | **`38.26 ms`** (`< 50 ms` local / `< 100 ms` CI) |
| Compute time `max` (telemetry only) | `550.21 ms` | `332.23 ms` | `58.66 ms` | **`71.59 ms`** (not asserted in CI) |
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

---

## 3. Build, Quote Check, Path Guard, OCR & Browser Verification

- **Path Hygiene (`npm run check:paths`):** Scans all tracked `.ts`, `.tsx`, `.js`, `.jsx`, `.cjs`, `.mjs`, `.json`, `.yml`, `.yaml`, `.md`, `.mmd`, `.html`, `.css`, `.txt`, and dotfiles (excluding `node_modules/`, `dist/`, `test-results/`, and `data-sources/*.txt`) for drive letters, file URIs, `/Users/<name>/`, or `/home/<name>/` — `0` hits.
- **Quote, Clause & Claim-Support Check (`npm run verify:quotes`):** **`141` verified rules checked, `0` failures: `141` strict matches, `0` lenient matches** (`plan2013`: `45`, `plan4thDraft`: `48`, `plan4thDraftWest`: `48`; UI active Condo+pack view renders `40` / `43` alongside full-pack and total counts) with heuristic ASA decode (audited `17,916` substitutions) + clause-owner checks + Thai/Arabic numeric checks + mandatory `supportType="explicit"` and `keywordsInExcerpt` checks on non-numeric `verified` rules.
- **Offline Thai OCR Cross-Check (`npm run ocr:crosscheck`):** Rendered `30` distinct ASA PDF pages via `pymupdf` and cross-checked with Tesseract (`tha`) -> **`29 / 30` matched** (`>= 72%` 4-gram recall, `96.0%` mean similarity).
- **Bundle Splitting:** Lazy-loaded `WorkbenchShell` (`58.02 kB`), `MapView` (`113.41 kB`), `Three.js` custom layer (`568.19 kB` / `144.44 kB` gzip async chunk), `MapLibre GL JS 5.24.1` (`1,054.29 kB` / `285.15 kB` gzip), and secondary panels keep landing entry `dist/assets/index-*.js` at **`58.20 kB`** (`18.60 kB` gzip).
- **Lighthouse (`13.7.0`, local Vite preview, SwiftShader WebGL):** Landing `/` (`Perf 100, A11y 100, Best Practices 96`); Tool `/#app` (`Perf 41, A11y 93, Best Practices 96` vs Round 1 baseline `45 / 96 / 96` under MapLibre globe + Liberty + Three.js layers).
- **Unit, Drills, Fuzz & E2E Tests (`npm test` + `npm run test:e2e`):** `45 / 45` Vitest tests (`engine.test.ts`: `41`, `drills.test.ts`: `3`, `fuzz.test.ts`: `320` plots across `4` concepts including `Max-Yield`) + **`8 / 8`** Playwright Chromium WebGL tests passed (including P1 Preset Matrix, P2 8-step Undo/Redo Matrix, P3–P4 Globe/Liberty/Three.js Layers, P5–P7 Compact Mobile Toolbar & `Max-Yield` Utilization).
