# Bangkok Plot Feasibility 3D Tool

An interactive, zero-backend, client-side **Bangkok Multi-Use Plot Feasibility & 3D Envelope Simulator** for the Sukhumvit Corridor, Phra Khanong (`Soi 81–101/1`, BTS Bang Chak – Punnawithi) covering **Orange Zone `ย.7-21`** (Bangkok Comprehensive Plan B.E. 2556 / 2013) and **Draft 4th Revision East (`ย.10-5`) & West (`ย.9-26`)**.

- **Live Deployment:** [https://bangkok-plot-feasibility-seven.vercel.app](https://bangkok-plot-feasibility-seven.vercel.app)
- **Source Repository:** [https://github.com/P1Manav/bangkok-plot-feasibility](https://github.com/P1Manav/bangkok-plot-feasibility)

Draw any plot polygon (L-shapes, courtyards, corners, irregular parcels) on a live globe-to-street 3D map, inspect and override per-edge road widths (`estimated` badged when heuristic), switch across **Condominium**, **Office**, **Hotel**, and **Mixed-Use** programs, toggle FAR bonuses, **Basement / Podium** parking strategies and **Basement FAR Counted (Yes / No)** interpretation, toggle map/context overlays and `PCFSoftShadowMap` solar shadows in **Layers**, and compare parametric concept designs (`A`, `B`, `C`, and **`Design D — Max-Yield`**) with FAR/envelope utilization percentages, bottleneck explanations, per-floor use tagging, net saleable areas, core areas, and shoelace-reconciled floor GFA tables.

---

## Features & Regulatory Scope

- **Regulatory Provenance Everywhere:** Every rule in [rules/plan2013.json](rules/plan2013.json), [rules/plan4thDraft.json](rules/plan4thDraft.json), and [rules/plan4thDraftWest.json](rules/plan4thDraftWest.json) validates against [rules/schema.json](rules/schema.json) with a three-tier status model (**`"verified"`**, **`"unverified"`**, **`"assumption"`**), `matchTier` (`strict | lenient`), `supportType` (`explicit | inferred`), interactive **Assumptions** overrides validated against `MR 55 ข้อ 22` minimums (`src/engine/assumptions.ts`), a client-first **Verdict Card** & collapsed **Assumptions and open legal questions** strip with live **`Setback: Whole bldg / Per wall`** and **`Basement parking counts toward FAR: Yes / No`** toggles (`141 verified rules checked across all 3 packs — 45 in plan2013, 48 in plan4thDraft, 48 in plan4thDraftWest, 0 failures; the UI footer also shows active Condo+pack counts 40 / 43`).
- **Landing Route, 100-Step Undo/Redo, Shareable URL & Printable A4 Summary:** Dedicated editorial `/` landing page with engine-computed sample comparison (`src/utils/landingSample.json`) and zero heavy map bundle download until entering `#app` or opening a `#bkk1_<token>` share link; 100-step undo/redo history (`Ctrl/Cmd+Z` with mid-draw TerraDraw vertex undo, `Ctrl+Shift+Z`, drag/input coalescing); and an A4 printable **Feasibility Summary** view.
- **Globe-to-Street 3D Rendering & Data Layers:**
  - MapLibre GL JS `5.24.1` globe projection (`setProjection({ type: 'globe' })` + `setSky` deep outer-space backdrop), **bundled offline NASA Blue Marble WebP** (`public/data/earth-bluemarble-2k.webp`, `269.2 kB`) with optional online NASA GIBS (`z 6.2..11.8`) + OpenFreeMap `liberty` vector enhancements, and a capped (`<= 2.65 s`), once-per-session Earth-to-Phra Khanong intro (`Skip intro (Esc)` / `Esc` persisted in `sessionStorage`, bypassed on `prefers-reduced-motion`, `?intro=0`, `?preset=...`, and `#bkk1_*`).
  - Semantic road-derived presets (`src/utils/presets.ts` matched dynamically against `roads.geojson` geometry rather than brittle OSM IDs) plus guaranteed atomic map sync (`plotSyncCounter` + `cameraFrameCounter`), inline `Reset to preset`, unoccluded `Reset view` framing, `60 m` camera-ray occluder fading, `> 3,000 m²` oversized compound auditing (`way/1553932650`), and `preset-error-banner` alerts.
  - Lazy-loaded **Three.js** (`MIT`) MapLibre custom layer (`src/components/threeSiteLayer.ts`) rendering `PCFSoftShadowMap` shadows, saturated per-use concept floors, crown-only `Allowed Mass` silhouettes, and crisp `EdgesGeometry` envelopes (with automatic fallback to MapLibre `fill-extrusion`, plus `LayersPanel` opacity/sun azimuth controls, `500 m` BTS TOD catchments, `Auto / Quality / Perf` mode, collapsed `<details>` landing IMAGO preview, compact `32vh` mobile sheet with `>= 55%` unobstructed map height, and footer build stamps).
  - Evaluates zone containment **before** size limits (`Outside study area` header pill + vertex straddling count), lazy-loads `WorkbenchShell` (`58.02 kB`) + `MapView` (`113.41 kB`) + `MapLibre` (`1,054.29 kB` / `285.15 kB` gzip) so `/` entry stays `58.20 kB` (`18.60 kB` gzip), and runs `320`-plot fuzz checks under `p95 < 50 ms` local (`< 100 ms` CI).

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

Continuous Integration runs automatically on GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml), Node 24 with `actions/checkout@v7`, `actions/setup-node@v7`, `actions/upload-artifact@v7`): `npm run check:paths`, `npm run verify:quotes`, `npx tsc --noEmit`, `npm run build`, `npm test`, and Playwright Chromium WebGL `npm run test:e2e`.

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start Vite dev server with hot reload |
| `npm run build` | Type-check (`tsc -b`) and build static code-split bundle into `dist/` (injecting `__BUILD_SHA__` & `__BUILD_DATE__`) |
| `npm test` | Run Vitest suite (`engine.test.ts`: 42 tests + `drills.test.ts`: 3 extension drills + `fuzz.test.ts`: 320 plots = 46 total) |
| `npm run build:presets` | Derive `src/utils/presetsData.json` and `src/utils/landingSample.json` from `public/data/roads.geojson` |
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

## Runtime External Dependencies & Offline Fallbacks

The core geometry engine, regulatory rules packs (`rules/*.json`), presets, bundled Earth globe texture (`public/data/earth-bluemarble-2k.webp`), and Phra Khanong context GeoJSONs (`8,336` buildings, `1,525` roads, `landuse`, `stations`, `zone`) ship inside the static deployment with zero backend or API keys. Optional external hosts enhance visuals online and degrade cleanly with zero uncaught JS errors when offline or blocked:

- **OpenFreeMap (`https://tiles.openfreemap.org/**`):** Supplies street-level Liberty vector tiles when reachable within `2.5 s`. If offline or blocked, `MapView` keeps `LOCAL_BASE_STYLE` plus bundled Phra Khanong road/landuse/building vector layers active on an architectural parchment/slate ground.
- **NASA GIBS (`https://gibs.earthdata.nasa.gov/**`):** Probed asynchronously (`2.5 s` timeout) for mid-zoom Blue Marble imagery (`z 6.2..11.8`). If offline or blocked, the bundled `2048x2048` `earth-bluemarble-2k.webp` handles space-to-orbital zoom cleanly.
- **Google Fonts (`https://fonts.googleapis.com`, `https://fonts.gstatic.com`):** Stylesheets fall back silently to system sans/monospace fonts when blocked.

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
- **Basemap Vector Tiles, Globe Texture & 3D Renderer:** [OpenFreeMap](https://openfreemap.org/) (`OpenFreeMap © OpenMapTiles Data from OpenStreetMap`, MIT style/code & ODbL data); [NASA Earth Observatory / GIBS](https://gibs.earthdata.nasa.gov/) `BlueMarble_NextGeneration` global raster tiles (**Public Domain**); [IMAGO pseudo-AuthaGraph SVG](https://commons.wikimedia.org/wiki/File:Blank_world_map_AuthaGraph_projection.svg) by Justinkunimune (**CC0 1.0 Public Domain**, Natural Earth borders); [Three.js](https://threejs.org/) (`three`, **MIT License**) for the lazy-loaded custom WebGL site/shadow layer.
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
