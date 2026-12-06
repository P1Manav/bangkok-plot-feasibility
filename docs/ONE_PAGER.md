# Bangkok Plot Feasibility 3D Tool

## What I understood

The goal was a static, client-side Bangkok building feasibility simulator running on free infrastructure with zero runtime API keys and strict legal honesty. Users open a fast landing page, draw any parcel on a 3D map, inspect and override edge road widths, choose a building program and zoning plan, and watch both the legal envelope and concept massing update live. Numeric claims trace back to primary Thai statutory texts with visible verified, unverified, or assumption badges.

## What I did and why

Live at https://bangkok-plot-feasibility-seven.vercel.app, the tool covers Phra Khanong (Sukhumvit Soi 81–101/1 near BTS Bang Chak and Punnawithi): Orange Zone Y.7-21 under the enacted 2013 Plan, shifting under the April 2026 Draft 4th Revision to Y.10-5 east and Y.9-26 west of Sukhumvit Road. Across three rule packs, 141 verified parameters (45 in 2013, 48 in Draft East, 48 in Draft West; 40 or 43 active items for a selected type) pass strict Thai quote checks with 0 failures. Unsettled issues—parking-FAR ambiguity, whole-building vs per-wall setbacks, and hotel ratios—stay explicitly unverified in a collapsible drawer with live delta toggles. Presets derive mathematically flush against mapped BMA/OSM street reserves (`L-Shape Sukhumvit 31m`, `6 m Soi Plot`, `Corner Plot 31m + 6m`) via segment-bbox matching, backed by 100-step undo/redo (`Ctrl/Cmd+Z` with vertex undo), validated assumptions, `#bkk1_` share links, mobile bottom-sheet snaps, and A4 print summaries, verified by 44 Vitest tests and 4 Playwright WebGL E2E tests.

## Technical decisions and why

The geometry kernel runs in TypeScript inside a Comlink Web Worker in UTM Zone 47N metres so edits stay instant while MapLibre renders map-anchored sunlit slices, opaque context buildings, a CAD envelope rim, recessed slab-revealed concept facades, and outward HTML edge pills. Zone containment runs before size limits so outside parcels report cleanly. Lazy-loading the workbench keeps the landing JS entry at 46.01 kB (14.89 kB gzip) and 320-plot fuzz runtime at 11.29 ms median and 40.10 ms p95. Context layers combine OpenFreeMap, 8,336 buildings (96.85% Google 2.5D Temporal 2023-06-30 CC BY 4.0), and 1,525 roads calibrated via per-class Leave-One-Out Cross-Validation against 114 BMA segments (overall MAE 0.93 m, 91.2% coverage).

## What is still wrong and what next

First, 1,410 private and sub-soi segments still rely on LOOCV estimates, 33 OSM towers disagree with the 2023 Google snapshot by over 30%, and zone polygons remain street-traced approximations. Second, frontage checks adjacent edges without street-network routing. Third, legal conflicts, engineering assumptions, and licensed architect sign-off checkboxes remain honestly labeled rather than invented. Next steps are loading official BMA zoning tiles, adding street-network connectivity, and completing architect sign-off.
