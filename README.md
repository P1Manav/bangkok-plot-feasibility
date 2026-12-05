# Bangkok Plot Feasibility 3D Tool

An interactive, zero-backend, client-side **Bangkok Condominium Plot Feasibility & 3D Envelope Simulator** for the Sukhumvit Corridor, Phra Khanong (`Soi 81–101/1`, BTS Bang Chak – Punnawithi) covering **Orange Zone `ย.7-21`** (Bangkok Comprehensive Plan B.E. 2556 / 2013) and **`ย.10-5`** (Draft 4th Revision).

Draw any plot polygon (L-shapes, courtyards, corners, irregular parcels) on a live 3D map, label road vs. neighbour edges and road widths (prefilled from OpenStreetMap and overridable), toggle regulatory regimes and FAR bonuses, inspect toggleable 3D rule-constraint ghost envelopes, and compare three deterministic parametric concept designs (`A`: Oriented Slab, `B`: Podium + Tower, `C`: Courtyard / L-Wing) with a verified pass/fail checklist and floor-by-floor GFA reconciliation.

---

## Features & Verified Regulatory Scope

- **RegulatoryProvenance Everywhere:** Every rule in [`rules/plan2013.json`](rules/plan2013.json) and [`rules/plan4thDraft.json`](rules/plan4thDraft.json) validates against [`rules/schema.json`](rules/schema.json) with `value`, `unit`, `source` (document, clause, URL/page), and `"verified" | "unverified"` status badges surfaced in the UI.
- **Exact Metric Envelope Engine (`src/engine/`):**
  - Reprojects WGS84 plot rings to **EPSG:32647 (UTM Zone 47N metres)** via `proj4` and normalises winding / self-intersecting rings.
  - Evaluates **2013 (`ย.7-21`)** vs. **Draft 4 (`ย.10-5`)**: FAR (`5.0` vs. `5.5`), OSR against **Total Floor Area** (`6.0%` vs. `7.5%`), BMA `30%` plot open-space minimum, and FAR bonuses (`+20%` cap in 2013; `+20%` TOD within `500 m` BTS + `+25%` combined cap in Draft 4).
  - Applies road-width gates (`< 10 m` caps `< 23 m` & `< 10,000 m²`; `>= 10 m` unlocks `<= 30,000 m²`; `>= 18 m` unlocks `> 30,000 m²`; `ย.7`/`ย.10` `> 10,000 m²` gate requiring `>= 30 m` road or `<= 500 m` BTS).
  - Subtracts capsule-based setbacks per height band (`MR 55 ข้อ 41/50` low/mid-rise vs. `MR 33 ข้อ 4` `6.0 m` all-sides high-rise/extra-large) and `2x` opposite-roadway height plane (`MR 55 ข้อ 44`) with unequal corner-road `60 m` exemption (`MR 55 ข้อ 45/46`).
  - Trims top floors via binary-search inward offsetting so `sum(floor.footprintAreaSqm) === totalGFA`.
- **Responsive 3D Map & Worker Architecture:**
  - `MapLibre GL JS` `fill-extrusion` (`min_height` / `height` per slice) + `terra-draw` vertex editing + `Zustand` + `Comlink` Web Worker (`rAF` debounced, stale job cancellation).

---

## Quick Start (Local Development)

**Prerequisites:** Node.js `>= 20` and npm.

```bash
npm install
npm run dev
```

Open the URL printed by Vite (typically `http://localhost:5173`).

---

## Scripts, Testing & Build

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start Vite dev server with hot reload |
| `npm test` | Run headless Vitest suite (`tests/engine.test.ts`: 10 geometric & regulatory fixtures + invariants) |
| `npm run test:e2e` | Run Playwright headless Chromium WebGL E2E & adversarial suite (`e2e/feasibility.spec.ts`) |
| `npm run build` | Type-check (`tsc -b`) and build static bundle into `dist/` |
| `npm run preview` | Preview built `dist/` locally |
| `npm run prep-site` | Re-fetch Phra Khanong OSM buildings, roads, landuse & BTS stations via Overpass into `public/data/` |

---

## Static Deployment

No server, database, or runtime API keys are required. The production output in `dist/` is purely static HTML/JS/CSS + GeoJSON:

```bash
npm run build
# Deploy dist/ to Vercel, Netlify, or GitHub Pages
vercel --prod
```

---

## Data Sources, Research & Attributions

- **Map Context & Buildings (`public/data/*.geojson`):** Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, available under the **Open Database License (ODbL)**. Fetched for the Phra Khanong study corridor via Overpass; missing building heights (`99.9%` of 3,837 footprints) and road widths without `width` tags are flagged as estimated in geojson properties.
- **Basemap Vector Tiles & Fonts:** Served free via [OpenFreeMap](https://openfreemap.org/) (`positron` style, OpenMapTiles / Natural Earth / OSM).
- **Primary Thai Regulatory Sources:**
  - Bangkok Comprehensive Plan B.E. 2556 (`กฎกระทรวงให้ใช้บังคับผังเมืองรวมกรุงเทพมหานคร พ.ศ. ๒๕๕๖`, Royal Gazette Vol. 130 Part 41 Kor, 16 May B.E. 2556; ASA mirror `mr56-bma-full.pdf`).
  - Draft 4th Revision of the Bangkok Comprehensive Plan (BMA CPUD official 15-day notice texts, `plan4bangkok.com`).
  - Building Control Act B.E. 2522 — Ministerial Regulations No. 33 (updated to No. 69), No. 55 (updated to No. 68), and BMA Ordinance B.E. 2544.
  - [`public/data/zone.geojson`](public/data/zone.geojson) study-zone boundary is hand-digitised from the written Royal Gazette / Draft 4 legal descriptions and marked `"approximate": true`.

---

## Documentation Index

- [`docs/RESEARCH.md`](docs/RESEARCH.md) — Primary clause verification (`a–g`), OSR definition proof, corner/unequal-road mechanics, study-zone justification.
- [`docs/ASSUMPTIONS.md`](docs/ASSUMPTIONS.md) — Every engineering & legal interpretation judgment call.
- [`docs/AI_MISSES.md`](docs/AI_MISSES.md) — Log of where initial AI/LLM assumptions differed from primary Thai statutory text.
- [`docs/EXTENDING.md`](docs/EXTENDING.md) — Step-by-step guide to adding a new Bangkok zone, setback rule, or building type in minutes.
- [`DECISIONS.md`](DECISIONS.md) — Concise 1–2 line summary of key product & architecture choices.
- [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md) — Honest gaps and recommended next steps.
- [`docs/ONE_PAGER.md`](docs/ONE_PAGER.md) — Concise 1-page technical summary of the build.
