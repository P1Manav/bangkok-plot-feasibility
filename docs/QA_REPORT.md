# QA Report — Baseline, Hardening, and Performance Telemetry

## 1. Fuzz Harness Summary (`320` Seeded Random Star-Shaped Plots)

Executed via [tests/fuzz.test.ts](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/tests/fuzz.test.ts) (`seed = 20261205`, `3–11` vertices, radius `8–78 m`, road widths `{6, 8, 12, 18, 30}`, alternating `plan2013` / `plan4thDraft` with randomized bonuses and independent verifier checks that import zero engine geometry helpers):

| Metric | Phase 0 Baseline | Phase 1 (Correctness) | Phase 5 (Optimized Engine) |
| :--- | :--- | :--- | :--- |
| Plots with zero passing concepts | `10 / 320` (`3.1%`) | `5 / 320` (`1.6%`) | `5 / 320` (`1.6%`) |
| Compute time `p50` | `79.35 ms` | `82.64 ms` | **`12.29 ms`** (`6.5x` faster) |
| Compute time `p95` | `265.42 ms` | `232.36 ms` | **`47.53 ms`** (`< 50 ms` target) |
| Compute time `max` | `550.21 ms` | `332.23 ms` | **`85.53 ms`** (`< 120 ms` target) |
| Engine exceptions | `0` | `0` | `0` |
| Non-finite (`NaN`/`Infinity`) outputs | `0` | `0` | `0` |
| Envelope slices outside plot | `0` | `0` | `0` |
| Concept slices outside envelope | `0` | `0` | `0` |
| Height-plane breaches (`h > 2*(d+w)`) | **`162`** | `0` | **`0`** |
| Per-edge setback breaches | **`1,178`** | `0` | **`0`** |
| Independent polygon-sum GFA mismatches | `0` | `0` | **`0`** |
| FAR budget exceedances | `0` | `0` | **`0`** |

- **Current Checklist Failure Histogram (`320` plots):** `{"parking": 2, "osr": 5, "road_frontage": 15}` — every failure corresponds to legitimate geometric or regulatory limits (tiny setback-pinched plots unable to fit ramp bays/open-space or zero road frontage).

---

## 2. Site Context Data Quality (`public/data/`)

Enriched via [scripts/enrich-site.ts](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/scripts/enrich-site.ts) combining OpenStreetMap Overpass extracts with Overture Maps (`2026-11-18.0`) footprint infill across Phra Khanong (`Soi 81–101/1`):

| Layer | Total Features | Breakdown by Source Tag | Completeness Notes |
| :--- | :--- | :--- | :--- |
| `site.geojson` (Buildings) | **`8,337`** | `osm_height`: `3` (`0.04%`), `levels_x_3m`: `80` (`0.96%`), `overture_floors_x_3m`: `1` (`0.01%`), `heuristic_estimated`: `8,253` (`98.99%`) | Replaced flat `9.0 m` fallback with documented area/Sukhumvit/BTS/landuse heuristic (`99%` estimated legend badged in UI). Landmark towers documented in [RESEARCH.md](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/docs/RESEARCH.md) Section 6. |
| `roads.geojson` (Roads) | **`1,525`** | `osm_width`: `1`, `lanes_x_3.25m`: `16`, `named_corridor_override`: `249`, `corridor_buildings_measured`: `606`, `class_default`: `653` | Unsurveyed widths carry an amber `estimated` badge in Edge Editor & Edges tab. |
| `zone.geojson` (Zoning) | **`3`** | `ย.7-21` (2013), `ย.10-5` (Draft 4 East), `ย.9-26` (Draft 4 West) | Street/canal-aligned polygons marked `"approximate": true`; plots outside mapped bounds disable evaluation cleanly. |

---

## 3. Build & Browser Verification Summary

- **Bundle Splitting:** Dynamic lazy load of MapLibre + manual Rollup chunks reduced initial main entry JS (`dist/assets/index-*.js`) from `1,743 kB` (`479 kB` gzip) down to **`499.55 kB`** (`145.05 kB` gzip).
- **Unit & Fuzz Tests:** `20 / 20` passed (`tests/engine.test.ts` + `tests/fuzz.test.ts`).
- **Playwright E2E & Adversarial UI:** `2 / 2` passed covering L-plot polygon drawing, `6 m` soi vs `30 m` Sukhumvit Rd switching, FAR bonuses, 2013 -> 4th Draft East (`ย.10-5`) & West (`ย.9-26`) auto-selection, multi-type switching, podium/basement parking, floor GFA & net area reconciliation, binding constraint drawer keyboard navigation, empty/out-of-zone banners, light/dark theme switching, and mobile (`390x844`) responsive layout with `0` console/page errors.
