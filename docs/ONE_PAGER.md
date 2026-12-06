# Bangkok Plot Feasibility 3D Tool

## What I understood

The goal was a static, client-side Bangkok building feasibility simulator running on free infrastructure with zero runtime API keys and strict legal honesty. Users open a fast landing page, fly from a 3D globe into Phra Khanong, draw or select any parcel, verify edge road widths, toggle zoning plans and map data layers, and watch both the legal envelope and concept massing update live with primary Thai statutory provenance badges (`verified`, `unverified`, `assumption`).

## What I did and why

Live at https://bangkok-plot-feasibility-seven.vercel.app, the tool covers Phra Khanong (`Soi 81–101/1`, BTS Bang Chak – Punnawithi): Orange Zone `ย.7-21` under the enacted 2013 Plan, shifting under the April 2026 Draft 4th Revision to `ย.10-5` east and `ย.9-26` west of Sukhumvit Rd. Across three rule packs, 141 verified parameters (`45` in 2013, `48` Draft East, `48` Draft West; `40`/`43` active Condo view) pass strict Thai quote, clause-owner, numeric, and claim-support checks with zero failures. Unsettled issues—parking-FAR ambiguity, whole-building vs per-wall setbacks, and hotel ratios—stay honestly labeled with live delta toggles. Semantic road-derived presets (`L-Shape Sukhumvit 31m`, `6 m Soi Plot`, `Corner Plot 31m + 6m`) resolve reliably across every UI state via atomic map-sync counters, alongside strict step-by-step 100-entry undo/redo (`Ctrl/Cmd+Z` + vertex undo), `#bkk1_` share links, A4 print summaries, a `54 px` mobile header + `44 px` bottom toolbar, and concept designs `A`, `B`, `C`, plus `Max-Yield` showing utilization % and limiting constraints, verified by 45 Vitest and 8 Playwright WebGL E2E suites.

## Technical decisions and why

The metric kernel runs inside a Comlink Web Worker in UTM 47N (`clipper2-ts`) while MapLibre `5.24.1` renders globe projection (`NASA GIBS Blue Marble`), OpenFreeMap `liberty` basemap tiles, selectable data/TOD catchment layers (`LayersPanel`), and a lazy **Three.js** (MIT) custom site layer (`PCFSoftShadowMap` shadows, crisp `EdgesGeometry` silhouettes, automatic `fill-extrusion` fallback). Zone containment runs before size limits. Lazy-loading the workbench (`58.02 kB`), MapView (`113.41 kB`), and Three.js (`144.44 kB` gzip) keeps landing JS at `58.20 kB` (`18.60 kB` gzip; Lighthouse `/` `100` Perf / `100` A11y). Context fuses `8,336` buildings (`96.85%` Google 2.5D Temporal `CC BY 4.0`) and `1,525` LOOCV-calibrated roads (`115` BMA/OSM verified).

## What is still wrong and what next

First, `1,410` private/sub-soi segments rely on LOOCV estimates (`MAE 0.93 m`), 33 OSM towers diverge `> 30%` from the 2023 Google snapshot, street-level satellite tiles remain unlicensed, and zone polygons are street-traced approximations. Second, frontage checks adjacent edges without network routing. Third, legal conflicts, assumptions, and architect sign-off checkboxes stay unticked. Next steps are loading official BMA zoning/cadastral layers, street-graph routing, and architect sign-off.
