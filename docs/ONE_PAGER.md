# Bangkok Plot Feasibility 3D Tool

## What I understood

The goal was a static, client-side Bangkok building feasibility simulator running on free infrastructure with zero runtime API keys and strict legal honesty. Users draw any parcel shape on a 3D map, inspect and override edge road widths, choose a building program and zoning plan, and watch both the legal envelope and concept massing update live. Every numeric claim had to trace back to primary Thai statutory texts with visible verified, unverified, or assumption badges rather than invented heuristics.

## What I did and why

Live at https://bangkok-plot-feasibility-seven.vercel.app, the tool covers Phra Khanong along Sukhumvit Soi 81 to 101/1 near BTS Bang Chak and Punnawithi: Orange Zone Y.7-21 under the enacted 2013 Plan, shifting under the April 2026 Draft 4th Revision to Y.10-5 east and Y.9-26 west of Sukhumvit Road. With 141 verified rules checked, 0 failures (141 strict matches, 0 lenient matches — including keyword-backed osrDenominator, MR 55 Clause 22 floor minimums, and BMA 2544 Clause 86 stalls), while parking-FAR ambiguity, whole-building vs per-wall setbacks, and hotel ratios stay explicitly unverified with live delta toggles, I built Condo, Office, Hotel, and Mixed-Use workflows with validated assumptions, road confirmation, share links, and A4 print summaries, verified across 39 unit/drill/fuzz tests and Playwright Chromium WebGL checks.

## Technical decisions and why

The geometry kernel runs in TypeScript inside a Comlink Web Worker in UTM Zone 47N metres so edits stay instant and MapLibre receives ready-to-extrude slices. Per-edge setbacks subtract rounded capsules so concave plots hold corner clearance under whole-building or per-wall modes. Height planes enforce MR 55 Clauses 44 through 46 within 60 metres of wider streets, and parking-aware extrusion honors basement and podium FAR rules. Fingerprint caching keeps the main bundle at 66.6 kB and 320-plot speed at 11.6 ms median and 41.2 ms p95. Context layers combine OpenFreeMap, 8,336 buildings (96.8 percent Google 2.5D Temporal 2023-06-30 CC BY 4.0), and 1,525 roads calibrated via per-class Leave-One-Out Cross-Validation against 114 official BMA segments (overall MAE 0.93 m, 91.2 percent empirical coverage).

## What is still wrong and what next

First, 1,410 private and sub-soi segments still rely on LOOCV estimates (1,393 class_default where corridor spans overpredicted narrow sois, 17 shrink_25 on tertiary roads), 33 OSM towers disagree with the 2023 Google snapshot by over 30 percent, and zone polygons remain street-traced approximations. Second, frontage checks adjacent edges without network graph connectivity. Third, unsettled legal conflicts (MR 55 Clause 50 vs BMA 2544 Clause 54; silent private/basement parking FAR exemptions), editable assumptions, and licensed architect checkboxes remain honestly labeled rather than invented. Next steps are loading official BMA zoning tiles, adding street-network connectivity, and completing licensed architect sign-off.
