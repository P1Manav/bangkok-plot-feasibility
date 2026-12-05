# QA Report — Baseline, Hardening, and Performance Telemetry

## 1. Fuzz Harness Summary (`320` Seeded Random Star-Shaped Plots)

Executed via [tests/fuzz.test.ts](../tests/fuzz.test.ts) (`seed = 20261205`, `3–11` vertices, radius `8–78 m`, road widths `{6, 8, 12, 18, 30}`, alternating `plan2013` / `plan4thDraft` with randomized bonuses and independent verifier checks that import zero engine geometry helpers):

| Metric | Phase 0 Baseline | Phase 1 (Correctness) | Final Median-of-3 CI Gate |
| :--- | :--- | :--- | :--- |
| Plots with zero passing concepts | `10 / 320` (`3.1%`) | `5 / 320` (`1.6%`) | `5 / 320` (`1.6%`) |
| Compute time `p50` | `79.35 ms` | `82.64 ms` | **`6.20 ms`** (`12.8x` faster) |
| Compute time `p95` | `265.42 ms` | `232.36 ms` | **`23.61 ms`** (`< 50 ms` local / `< 100 ms` CI) |
| Compute time `max` (telemetry only) | `550.21 ms` | `332.23 ms` | **`32.72 ms`** (not asserted in CI) |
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

Enriched via [scripts/enrich-site.ts](../scripts/enrich-site.ts) combining OpenStreetMap Overpass extracts with Overture Maps (`2026-11-18.0`) footprint infill across Phra Khanong (`Soi 81–101/1`):

| Layer | Total Features | Breakdown by Source Tag | Completeness Notes |
| :--- | :--- | :--- | :--- |
| `site.geojson` (Buildings) | **`8,336`** | `google_25d_temporal`: `8,073` (`96.85%`), `levels_x_3m`: `80` (`0.96%`), `osm_height`: `3` (`0.04%`), `heuristic_continuous`: `180` (`2.16%`) | Enriched via Google Open Buildings 2.5D Temporal (`CC BY 4.0`, **`2023-06-30` snapshot**, `2.00 m` COG overview -> may miss newer post-2023 towers). Cross-checked OSM `osm_height`/`levels_x_3m` vs Google 2.5D: **`33`** buildings disagreed by `> 30%` (OSM values kept and flagged in `Data Quality` + `data-quality-meta.json`). |
| `roads.geojson` (Roads) | **`1,525`** | `corridor_buildings_measured`: `841`, `class_default`: `476` (down from `653`), `named_corridor_override`: `97`, `corridor_onesided_estimated`: `67`, `corridor_same_street`: `27`, `lanes_x_3.25m`: `16`, `osm_width`: `1` | Multi-sample polyline scans (`t = 0.2, 0.5, 0.8`), one-sided centerline clearances, and sibling street spans cut `class_default` from `653 -> 476`. Every non-`osm_width` road keeps `widthVerified: false` & amber `estimated` badges. |
| `zone.geojson` (Zoning) | **`3`** | `ย.7-21` (2013), `ย.10-5` (Draft 4 East), `ย.9-26` (Draft 4 West) | Street/canal-aligned polygons marked `"approximate": true`; plots outside mapped bounds disable evaluation cleanly. |

---

## 3. Build & Browser Verification Summary

- **Bundle Splitting:** Lazy-loaded MapLibre (`1,054.29 kB` / `285.15 kB` gzip, justified via `chunkSizeWarningLimit: 1100`), plus lazy secondary panels (`DataQualityPanel` `3.29 kB`, `RoadSensitivityTable` `1.88 kB`, `RulesPackTab` `1.15 kB`, `RulesAppliedDrawer` `0.76 kB`) and Rollup `manualChunks` keep the main entry `dist/assets/index-*.js` at **`46.03 kB`** (`13.79 kB` gzip).
- **Quote & Value Verification (`npm run verify:quotes`):** `126 / 126` verified rules passed Thai numeric/value & text verification (`42` strict Tier-1 NFC passes + `84` explicitly warned legacy ASA PDF Tier-2 glyph matches; `0` failures).
- **Unit, Extension Drills & Fuzz Tests:** `29 / 29` passed (`tests/engine.test.ts`: `25/25` covering quote mutation failure, hard-gate `infeasibleReasons[]`, & multi-level basement + podium fallback; `tests/drills.test.ts`: `3/3`; `tests/fuzz.test.ts`: `320` plots, median-of-3 `p95 = 23.61 ms`, `max = 32.72 ms`, `0` breaches).
- **Playwright E2E, Responsive Audit & Live Smoke (`npm run test:e2e`, `npm run smoke:live`):** `2 / 2` passed with `0` console/page errors across `1440x900`, `1366x768`, and `390x844` verifying L-plot draw, `6 -> 30 m` sensitivity matrix, all 4 types, bonuses, East/West split, `Data Quality` snapshot caveat & `33` disagreements, `infeasible` muted cards, official ODbL/CC-BY-4.0 attributions, keyboard navigation, and dark/light themes.
