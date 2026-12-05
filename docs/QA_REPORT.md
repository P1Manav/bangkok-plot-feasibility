# QA Report — Baseline, Hardening, and Performance Telemetry

## 1. Fuzz Harness Summary (`320` Seeded Random Star-Shaped Plots)

Executed via [tests/fuzz.test.ts](../tests/fuzz.test.ts) (`seed = 20261205`, `3–11` vertices, radius `8–78 m`, road widths `{6, 8, 12, 18, 30}`, alternating `plan2013` / `plan4thDraft` with randomized bonuses and independent verifier checks that import zero engine geometry helpers):

| Metric | Phase 0 Baseline | Phase 1 (Correctness) | Phase 7 (Hardened + CI Gate) |
| :--- | :--- | :--- | :--- |
| Plots with zero passing concepts | `10 / 320` (`3.1%`) | `5 / 320` (`1.6%`) | `5 / 320` (`1.6%`) |
| Compute time `p50` | `79.35 ms` | `82.64 ms` | **`6.77 ms`** (`11.7x` faster) |
| Compute time `p95` | `265.42 ms` | `232.36 ms` | **`28.09 ms`** (`< 50 ms` CI gate) |
| Compute time `max` | `550.21 ms` | `332.23 ms` | **`40.70 ms`** (`< 120 ms` CI gate) |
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

Enriched via [scripts/enrich-site.ts](../scripts/enrich-site.ts) combining OpenStreetMap Overpass extracts with Overture Maps (`2026-11-18.0`) footprint infill across Phra Khanong (`Soi 81–101/1`):

| Layer | Total Features | Breakdown by Source Tag | Completeness Notes |
| :--- | :--- | :--- | :--- |
| `site.geojson` (Buildings) | **`8,336`** | `google_25d_temporal`: `8,073` (`96.85%`), `levels_x_3m`: `80` (`0.96%`), `osm_height`: `3` (`0.04%`), `heuristic_continuous`: `180` (`2.16%`) | Enriched via Google Open Buildings 2.5D Temporal (`CC BY 4.0`, `2.00 m` resolution COG overview over Phra Khanong; `97.84%` real/measured, `2.16%` continuous residual heuristic without `3 m` step quantization). Deduplicated overlapping footprints (`8,337 -> 8,336`). Live counts & `%` inspectable via `Data Quality` panel. |
| `roads.geojson` (Roads) | **`1,525`** | `osm_width`: `1`, `lanes_x_3.25m`: `16`, `corridor_buildings_measured`: `718`, `named_corridor_override`: `137`, `class_default`: `653` | Priority reordered so physical building-corridor spans (`718`) supersede unverified named overrides (`137`). Every road carries `widthVerified` & explicit provenance surfaced with an amber `estimated` badge in Edge Editor & Edges tab. |
| `zone.geojson` (Zoning) | **`3`** | `ย.7-21` (2013), `ย.10-5` (Draft 4 East), `ย.9-26` (Draft 4 West) | Street/canal-aligned polygons marked `"approximate": true`; plots outside mapped bounds disable evaluation cleanly. |

---

## 3. Build & Browser Verification Summary

- **Bundle Splitting:** Dynamic lazy load of MapLibre + manual Rollup chunks keeps initial main entry JS (`dist/assets/index-*.js`) at **`542.39 kB`** (`152.18 kB` gzip; down from `1,743 kB` pre-split).
- **Quote Verification (`npm run verify:quotes`):** `126 / 126` verified rules across all 3 JSON packs match contiguous verbatim Thai clauses inside `data-sources/*.txt` (`0` failures).
- **Unit, Extension Drills & Fuzz Tests:** `27 / 27` passed (`tests/engine.test.ts`: `23/23`; `tests/drills.test.ts`: `3/3` in `46.85 ms`, `21.80 ms`, and `6.28 ms`; `tests/fuzz.test.ts`: `320` star plots, `p95 = 28.09 ms`, `max = 40.70 ms`, `0` breaches).
- **Playwright E2E, Responsive Audit & Live Smoke (`npm run test:e2e`, `npm run smoke:live`):** `2 / 2` passed with `0` console/page errors across desktop (`1440x900`), laptop (`1366x768`), and mobile (`390x844`), covering L-plot drawing, `6 -> 30 m` road sensitivity matrix & estimated-width warning, bonuses, 2013 -> Draft 4 East (`ย.10-5`) & West (`ย.9-26`), `Data Quality` panel, no-road / sliver / huge plot guards, keyboard navigation, and dark/light themes.
