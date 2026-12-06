# Bangkok Plot Feasibility 3D Tool

## What I understood

The goal was a static, client-side Bangkok building feasibility simulator running on free infrastructure with zero runtime API keys and strict legal honesty. Users open a fast landing page, fly from a 3D globe into Phra Khanong, draw or select any parcel, verify edge road widths, toggle zoning plans and map data layers, and watch both the legal envelope and concept massing update live with primary Thai statutory provenance badges (`verified`, `unverified`, `assumption`).

## What I did and why

Live at https://bangkok-plot-feasibility-seven.vercel.app (passing Node 24 CI across 46 Vitest specs and 10 Playwright WebGL tests), the tool covers Phra Khanong (`Soi 81–101/1`, BTS Bang Chak – Punnawithi): Orange Zone `ย.7-21` under the enacted 2013 Plan, shifting under the April 2026 Draft 4th Revision to `ย.10-5` east and `ย.9-26` west of Sukhumvit Rd. Across three rule packs, 141 verified parameters (`45` in 2013, `48` Draft East, `48` Draft West) pass strict Thai quote, clause-owner, numeric, and claim-support checks with zero failures. Unsettled issues—parking-FAR ambiguity, whole-building vs per-wall setbacks, and hotel ratios—stay honestly labeled with live delta toggles. Semantic presets resolve across all states via atomic sync counters alongside 100-step undo/redo (`Ctrl/Cmd+Z` + vertex undo), `#bkk1_` share links, A4 print summaries, collapsed landing IMAGO preview, compact mobile UI (`>= 55%` map space), footer SHA stamps, and `Design D (Max-Yield)`.

## Technical decisions and why

The metric kernel runs inside a Comlink Web Worker in UTM 47N (`clipper2-ts`, `5.83 ms` p50 / `19.69 ms` p95 across `320` fuzz plots) while MapLibre `5.24.1` renders globe projection from a bundled public-domain NASA Blue Marble WebP (`269.2 kB`), adding optional NASA GIBS and OpenFreeMap `liberty` vector tiles online with zero JS errors offline. Lazy **Three.js** (MIT) adds crown silhouettes over per-use concept slabs and `PCFSoftShadowMap` shadows, while `60 m` camera-ray occluder fading, unoccluded `Reset view` bearings, and hover-expanded edge badges preserve sightlines. Context fuses `8,336` buildings (`96.85%` Google 2.5D Temporal `CC BY 4.0`, capping unsplit compound `way/1553932650` `27,108 m²` @ `57.5 m` down to a `21.0 m` low-confidence podium) and `1,525` LOOCV-calibrated roads (`115` BMA/OSM verified).

## What is still wrong and what next

First, `1,410` sub-soi segments use LOOCV estimates (`MAE 0.93 m`), 33 OSM towers diverge `> 30%` from Google 2.5D, unsplit compounds stay single hulls, street-level satellite tiles are unlicensed, and zone polygons are street-traced approximations. Second, frontage checks adjacent edges without network routing. Third, legal conflicts, assumptions, and architect sign-off checkboxes stay unticked. Next steps are loading official BMA zoning/cadastral layers, street-graph routing, and architect sign-off.
