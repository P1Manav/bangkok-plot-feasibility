# QA Report — Baseline, Hardening, and Performance Telemetry

## 1. Fuzz Harness Summary (`320` Seeded Random Star-Shaped Plots)

Executed via [tests/fuzz.test.ts](../tests/fuzz.test.ts) (`seed = 20261205`, `3–11` vertices, radius `8–78 m`, road widths `{6, 8, 12, 18, 30}`, alternating `plan2013` / `plan4thDraft` with randomized bonuses and independent verifier checks that import zero engine geometry helpers):

| Metric | Phase 0 Baseline | Phase 1 (Correctness) | Final Median-of-3 CI Gate |
| :--- | :--- | :--- | :--- |
| Plots with zero passing concepts | `10 / 320` (`3.1%`) | `5 / 320` (`1.6%`) | `5 / 320` (`1.6%`) |
| Compute time `p50` | `79.35 ms` | `82.64 ms` | **`6.47 ms`** (`12.3x` faster) |
| Compute time `p95` | `265.42 ms` | `232.36 ms` | **`24.50 ms`** (`< 50 ms` local / `< 100 ms` CI) |
| Compute time `max` (telemetry only) | `550.21 ms` | `332.23 ms` | **`33.97 ms`** (not asserted in CI) |
| Engine exceptions | `0` | `0` | `0` |
| Non-finite (`NaN`/`Infinity`) outputs | `0` | `0` | `0` |
| Envelope slices outside plot | `0` | `0` | `0` |
| Concept slices outside envelope | `0` | `0` | `0` |
| Height-plane breaches (`h > 2*(d+w)`) | **`162`** | `0` | **`0`** |
| Per-edge setback breaches | **`1,178`** | `0` | **`0`** |
| Independent polygon-sum GFA mismatches | `0` | `0` | **`0`** |
| FAR budget exceedances | `0` | `0` | **`0`** |

- **Benchmark Machine Hardware:** `12th Gen Intel(R) Core(TM) i7-12700` (`20` threads, `win32/x64`, `34 GB RAM`), 5-trial JIT warmup + median-of-3 cold passes (`clearFeasibilityCache()` per plot) with env-scalable `FUZZ_P95_BUDGET_MS` (`50 ms` local, `100 ms` when `CI=true`).
- **Current Checklist Failure Histogram (`320` plots):** `{"osr": 5, "road_frontage": 15}` — `"parking"` failures dropped to `0` after adding multi-level basement + automatic podium fallback parking. Remaining `5` plots correspond to geometric open-space/landlocked frontage hard limits.

---

## 2. Site Context Data Quality (`public/data/`)

Enriched via [scripts/enrich-site.ts](../scripts/enrich-site.ts) combining OpenStreetMap Overpass extracts, Overture Maps (`2026-11-18.0`) footprints, Google Open Buildings 2.5D Temporal, and official BMA GIS `ROAD_BMA` ArcGIS registries (`MapServer/0` DPW + `MapServer/1` Phra Khanong District Office) across Phra Khanong (`Soi 81–101/1`):

| Layer | Total Features | Breakdown by Source Tag | Completeness Notes |
| :--- | :--- | :--- | :--- |
| `site.geojson` (Buildings) | **`8,336`** | `google_25d_temporal`: `8,073` (`96.85%`), `levels_x_3m`: `80` (`0.96%`), `osm_height`: `3` (`0.04%`), `heuristic_continuous`: `180` (`2.16%`) | Enriched via Google Open Buildings 2.5D Temporal (`CC BY 4.0`, **`2023-06-30` snapshot**, `2.00 m` COG overview -> may miss newer post-2023 towers unless explicitly tagged in OSM). Cross-checked OSM `osm_height`/`levels_x_3m` vs Google 2.5D: **`33`** buildings disagreed by `> 30%` (OSM values kept and flagged in `Data Quality` + `data-quality-meta.json`). |
| `roads.geojson` (Roads) | **`1,525`** | Official BMA/OSM verified: **`104`** (`bma_district_official`: `71`, `bma_dpw_official`: `32`, `osm_width`: `1`); Estimated: **`1,421`** (`corridor_buildings_measured`: `783`, `class_default`: `470`, `named_corridor_override`: `67`, `corridor_onesided_estimated`: `66`, `corridor_same_street`: `19`, `lanes_x_3.25m`: `16`) | BMA `ROAD_BMA` (`179` official polylines, `136` with positive `ROAD_WIDTH`) verifies Sukhumvit `30 m`, Soi 101 `10.5 m`, Soi 101/1 `13.3–15.9 m`, Soi 50 `11.5–15 m`, Soi 81 `8.25 m`, Soi 85–91 `6.0 m`, etc. Unregistered private/sub-soi segments keep `widthVerified: false` & amber `estimated` badges. |
| `zone.geojson` (Zoning) | **`3`** | `ย.7-21` (2013), `ย.10-5` (Draft 4 East), `ย.9-26` (Draft 4 West) | Street/canal-aligned polygons marked `"approximate": true`; plots outside mapped bounds disable evaluation cleanly. |

---

## 3. Build & Browser Verification Summary

- **Bundle Splitting:** Lazy-loaded MapLibre (`1,054.29 kB` / `285.15 kB` gzip, justified via `chunkSizeWarningLimit: 1100`), plus lazy secondary panels (`DataQualityPanel`, `RoadSensitivityTable`, `RulesPackTab`, `RulesAppliedDrawer`) and Rollup `manualChunks` keep the main entry `dist/assets/index-*.js` lean (~`46 kB` / `14 kB` gzip).
- **Quote & Value Verification (`npm run verify:quotes`):** `141 / 141` verified rules passed Thai numeric/value & text verification (`57` strict Tier-1 NFC passes + `84` explicitly warned legacy ASA PDF Tier-2 glyph matches; `0` failures).
- **Unit, Extension Drills & Fuzz Tests:** `29 / 29` passed (`tests/engine.test.ts`: `25/25` covering quote mutation failure, BMA official road provenance, hard-gate `infeasibleReasons[]`, & multi-level basement + podium fallback; `tests/drills.test.ts`: `3/3`; `tests/fuzz.test.ts`: `320` plots, median-of-3 `p95 = 24.50 ms`, `max = 33.97 ms`, `0` breaches).
- **Playwright E2E, Responsive Audit & Live Smoke (`npm run test:e2e`, `npm run smoke:live`):** `3 / 3` passed cleanly in Chromium headless with `0` console/page errors across desktop and `390x844` mobile viewports.
