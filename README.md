# Bangkok Plot Feasibility 3D Tool

An interactive, zero-backend, client-side **Bangkok Multi-Use Plot Feasibility & 3D Envelope Simulator** for the Sukhumvit Corridor, Phra Khanong (`Soi 81–101/1`, BTS Bang Chak – Punnawithi) covering **Orange Zone `ย.7-21`** (Bangkok Comprehensive Plan B.E. 2556 / 2013) and **Draft 4th Revision East (`ย.10-5`) & West (`ย.9-26`)**.

- **Live Deployment:** [https://bangkok-plot-feasibility-seven.vercel.app](https://bangkok-plot-feasibility-seven.vercel.app)
- **Source Repository:** [https://github.com/P1Manav/bangkok-plot-feasibility](https://github.com/P1Manav/bangkok-plot-feasibility)

Draw any plot polygon (L-shapes, courtyards, corners, irregular parcels) on a live 3D map, inspect and override per-edge road widths (`estimated` badged when heuristic), switch across **Condominium**, **Office**, **Hotel**, and **Mixed-Use** programs, toggle FAR bonuses, **Basement / Podium** parking strategies and **Basement FAR Counted (Yes / No)** interpretation, inspect the **Binding Constraint & Rules Applied** drawer, adjust directional 3D **Sun Light** shading, and compare parametric concept designs (`A`, `B`, `C`) with per-floor use tagging (`Parking`, `Retail / Podium`, `Office`, `Hotel`, `Residential`), net saleable areas, core areas, and shoelace-reconciled floor GFA tables.

---

## Features & Regulatory Scope

- **Regulatory Provenance Everywhere:** Every rule in [rules/plan2013.json](rules/plan2013.json), [rules/plan4thDraft.json](rules/plan4thDraft.json), and [rules/plan4thDraftWest.json](rules/plan4thDraftWest.json) validates against [rules/schema.json](rules/schema.json) with a three-tier status model (**`"verified"`**, **`"unverified"`**, **`"assumption"`**), `matchTier` (`strict | lenient`), `supportType` (`explicit | inferred`), interactive **Assumptions** overrides validated against `MR 55 ข้อ 22` minimums (`src/engine/assumptions.ts`), a prominent **Key Assumptions** strip, and live **`Setback: Whole bldg / Per wall`** and **`Basement parking counts toward FAR: Yes / No`** conflict toggles showing GFA and height deltas (`141 verified rules checked, 0 failures: 141 strict matches, 0 lenient matches`).
- **Shareable URL & Printable A4 Summary:** Encodes plot geometry, edges, confirmed widths, pack, bonuses, parking strategy, setback-band mode, and assumptions into a versioned `#bkk1_<token>` URL hash (`src/utils/shareState.ts`), plus an A4 printable **Feasibility Summary** view.
- **Exact Metric Envelope Engine (`src/engine/`):**
  - Reprojects WGS84 plot rings to **EPSG:32647 (UTM Zone 47N metres)** via `proj4`, validates/repairs self-intersections, auto-detects **East (`ย.10-5`) vs West (`ย.9-26`)** sub-zone centroids under the 4th Draft, and cleanly disables evaluation outside mapped boundaries.
  - Evaluates **2013 (`ย.7-21`)** vs **Draft 4 (`ย.10-5` / `ย.9-26`)** across FAR (`5.0` vs `5.5` / `5.0`), OSR against **Total Floor Area** (`6.0%` vs `7.5%` / `8.0%`), type-specific BCA plot open-space floors (`30%` Condo/Mixed-Use vs `10%` Office/Hotel under `MR 33 ข้อ 6(1)–(2)`), and FAR bonuses (`+20%` cap in 2013; `+20%` TOD within `500 m` BTS + `+25%` combined cap in Draft 4).
  - Applies road-width and type zoning gates (`< 10 m` caps `< 23 m` & `< 10,000 m²`; `>= 10 m` unlocks `<= 30,000 m²`; `>= 18 m` unlocks `> 30,000 m²`; Condo `> 10,000 m²` `>= 30 m` road or `<= 500 m` BTS; Office `1,000 / 10,000 m²` in 2013 `ย.7` vs unlocked in Draft 4 `ย.10`; Hotel `<= 50` rooms gate). Unmarked plots stay `'neighbour'` (`0` road edges) with a visible `< 23 m` cap warning instead of inventing a road.
  - Subtracts Euclidean segment capsules (`whole_building` conservative default or `per_wall` stepped BMA 2544 mode; `MR 33 ข้อ 4` `6.0 m` all-sides when `>= 23 m`) and enforces `2x` opposite-roadway height planes (`MR 55 ข้อ 44`) with strict corner (`[0..60 m]` along narrower road) and opposing-flanking exemptions (`MR 55 ข้อ 45/46`).
  - Trims top slabs via binary-search inward offsetting so polygon shoelace areas reconcile identically with GFA, Net, and Core tables.
- **Responsive Code-Split 3D Architecture:**
  - Lazy-loaded `MapLibre GL JS` `fill-extrusion` (`1,054 kB` async chunk) + `terra-draw` vertex editing + `Zustand` + `Comlink` Web Worker + lazy secondary panels (`66.55 kB` main entry JS, rule-fingerprinted LRU cache hitting `11.57 ms` p50 / `41.17 ms` p95 median-of-3 across `320` plots; `RoadSensitivityTable` `6–30 m` matrix, inline `Confirm width`, LOOCV `uncertaintyM` ranges & coverage `%` calibrated against `114` BMA ground-truth roads).

---

## Quick Start (Local Development)

**Prerequisites:** Node.js `>= 20` and npm.

```bash
npm install
npm run dev
```

Open the URL printed by Vite (typically `http://localhost:5173`).

---

## Scripts, Testing & CI

Continuous Integration runs automatically on GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)): `npx tsc --noEmit`, `npm run build`, `npm test`, and Playwright Chromium WebGL `npm run test:e2e`.

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start Vite dev server with hot reload |
| `npm run build` | Type-check (`tsc -b`) and build static code-split bundle into `dist/` |
| `npm test` | Run Vitest suite (`engine.test.ts`: 35 tests + `drills.test.ts`: 3 extension drills + `fuzz.test.ts`: 320 plots) |
| `npm run verify:quotes` | Heuristic ASA decode (with per-file audit), Tier-1/2 Thai quote, clause-owner, numeric value & non-numeric claim-support checks (`rules/*.json`) |
| `npm run ocr:crosscheck` | Offline Tesseract (`-l tha`) cross-check against `30` rendered ASA PDF page samples |
| `npm run check:paths` | Scan all tracked text files (`ts/tsx/json/yml/md/mjs/mmd/html/css/txt` & dotfiles) for local drive paths, file URIs, or user home directories |
| `npm run test:e2e` | Run Playwright headless Chromium WebGL E2E & adversarial suite ([e2e/feasibility.spec.ts](e2e/feasibility.spec.ts)) |
| `npm run smoke:live` | Smoke test deployed Vercel URL in headless Chromium (`LIVE_URL` override supported) |
| `npm run preview` | Preview built `dist/` locally |
| `npm run enrich:site` | Reproducibly fuse pinned Overture (`data-sources/overture_buildings_phra_khanong.json.gz`), Google 2.5D, OSM & BMA `ROAD_BMA` GIS + calibrate road estimators into `public/data/` |

### Reproducible Spatial Enrichment (`enrich:site`)

`npm run enrich:site` reads committed, SHA-256-verified inputs from `data-sources/` (`overture_buildings_phra_khanong.json.gz` pinned to Overture release `2026-11-18.0`, `google_25d_phra_khanong.json`, and `bma_roads_phra_khanong.geojson`). All inputs can be overridden via environment variables or downloaded directly over public Overture S3 Parquet (`overturemaps` CLI or `duckdb`):

```bash
# Standard reproducible run using committed SHA-256 data-sources/
npm run enrich:site

# Optional: fetch Overture buildings fresh via overturemaps/DuckDB for bbox 100.5945,13.6835,100.6195,13.7055
FETCH_OVERTURE=1 npm run enrich:site

# Optional explicit input path overrides
OVERTURE_BUILDINGS_PATH=/path/to/ov.json.gz GOOGLE_25D_PATH=/path/to/g25d.json BMA_ROADS_PATH=/path/to/bma.geojson npm run enrich:site
```

---

## Static Deployment

No backend, database, or runtime API keys are required (`dist/` is static HTML/JS/CSS + GeoJSON):

```bash
npm run build
vercel --prod --yes
```

---

## Data Sources, Licences & Attributions

- **OpenStreetMap:** Map & building/road extract data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License (**ODbL 1.0**).
- **Overture Maps:** © OpenStreetMap contributors, [Overture Maps Foundation](https://overturemaps.org/) (`2026-11-18.0` Buildings/Transportation layers under **ODbL 1.0**; Places/metadata under **CDLA-Permissive-2.0**).
- **Google Open Buildings 2.5D Temporal & Official BMA GIS (`ROAD_BMA`):** Contains building data from Google Open Buildings 2.5D Temporal Dataset (Google Research, **`2023-06-30` snapshot**, derived from Copernicus Sentinel-2), licensed under [**CC BY 4.0**](https://creativecommons.org/licenses/by/4.0/) (`https://sites.research.google/gr/open-buildings/temporal/`), and official Phra Khanong public road right-of-way (`เขตทาง`) widths from BMA Department of Public Works & District Office ArcGIS layers (`ROAD_BMA`). Across `8,336` deduplicated buildings, `8,073` (`96.85%`) use Google 2.5D, `80` OSM `levels_x_3m`, `3` `osm_height`, `180` continuous residual heuristics (`33` OSM-vs-Google `> 30%` disagreements retain explicit OSM values). Across `1,525` road segments: **`115` verified** (`80` BMA District official, `34` BMA DPW official, `1` `osm_width`) and `1,410` estimated (`775` corridor-measured, `470` `class_default`, `65` one-sided, `62` named overrides, `22` sibling-street, `16` lane estimates; ground-truth calibration `MAE 6.43 m`, `p90 18.0 m` over `114` BMA segments saved in `public/data/road-calibration.json`).
- **Basemap Vector Tiles & Styles:** [OpenFreeMap](https://openfreemap.org/) (`OpenFreeMap © OpenMapTiles Data from OpenStreetMap`, MIT style/code & ODbL data).
- **Documentation Additions:** [docs/VERIFICATION_LEDGER.md](docs/VERIFICATION_LEDGER.md) (external review proof ledger) and [docs/SUBMISSION_CHECKLIST.md](docs/SUBMISSION_CHECKLIST.md) (deliverables map).
- **Primary Thai Regulatory Sources:**
  - Bangkok Comprehensive Plan B.E. 2556 (`mr56-bma-full.pdf`, Royal Gazette Vol. 130 Part 41 Kor, 16 May B.E. 2556).
  - Draft 4th Revision of the Bangkok Comprehensive Plan (Committee-approved `9 April 2026` -> `90-day public posting` -> targeted enactment `~2027`; `plan4bangkok.com` `09_ข้อกำหนดฯ`, `11_แนบท้ายฯ`).
  - Building Control Act B.E. 2522 — Ministerial Regulations No. 33 (upd. No. 69), No. 55 (upd. No. 68), and BMA Ordinance B.E. 2544.
  - [public/data/zone.geojson](public/data/zone.geojson) polygons (`ย.7-21`, `ย.10-5`, `ย.9-26`) are street/canal-aligned approximations marked `"approximate": true`.

---

## Documentation Index

- [docs/VERIFICATION_CHECKLIST.md](docs/VERIFICATION_CHECKLIST.md) — Verified statutory rules table with exact Thai PDF quotes and human sign-off column.
- [docs/QA_REPORT.md](docs/QA_REPORT.md) — Before/after 320-plot fuzz metrics, invariant verification, Overture/OSM breakdowns, and browser QA summary.
- [docs/ONE_PAGER.md](docs/ONE_PAGER.md) — Concise `<= 450-word` technical overview.
- [docs/RESEARCH.md](docs/RESEARCH.md) — Primary clause verification, OSR proof, landmark heights, and study-zone analysis.
- [docs/ASSUMPTIONS.md](docs/ASSUMPTIONS.md) — Engineering and legal interpretation judgment calls.
- [docs/AI_MISSES.md](docs/AI_MISSES.md) — Running log of where initial AI/LLM assumptions differed from primary Thai statutory texts.
- [docs/EXTENDING.md](docs/EXTENDING.md) — Worked `< 10-minute` examples for adding sub-zones, setback rules, and building types.
- [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) — 5-minute walkthrough and live-edit curveball guide.
- [DECISIONS.md](DECISIONS.md) — Architectural & product choices.
- [KNOWN_ISSUES.md](KNOWN_ISSUES.md) — Known gaps and roadmap.
