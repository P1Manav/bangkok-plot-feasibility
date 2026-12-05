# Bangkok Plot Feasibility 3D Tool

## What I understood

The goal was a static, client-side Bangkok building feasibility simulator running on free infrastructure with zero runtime API keys and strict legal honesty. Users draw any parcel shape on a 3D map, inspect and override edge road widths, choose a building program and zoning plan, and watch both the legal envelope and concept massing update live. Every numeric rule had to trace back to primary Thai statutory PDFs with explicit verified or unverified badges rather than invented heuristics.

## What I did and why

Live at https://bangkok-plot-feasibility-seven.vercel.app, the tool covers Phra Khanong along Sukhumvit Soi 81 to 101/1 near BTS Bang Chak and Punnawithi: Orange Zone Y.7-21 under the enacted 2013 Plan, shifting under the April 2026 Draft 4th Revision to Y.10-5 east and Y.9-26 west of Sukhumvit Road. With 144 verified rules checked, 0 failures (144 strict matches, 0 lenient matches — including MR 56 Clause 4 enclosed floors, MR 55 Clause 22 floor heights, and BMA 2544 Clause 86 stalls), I built JSON packs for Condo, Office, Hotel, and Mixed-Use buildings with editable engineering assumptions, live setback-conflict toggles, road confirmation, compact share links, and printable A4 summaries, verified by 32 unit/drill tests, 320 fuzz plots, and Playwright Chromium WebGL checks.

## Technical decisions and why

The geometry kernel runs in TypeScript inside a Comlink Web Worker in UTM Zone 47N metres so edits stay instant and MapLibre receives ready-to-extrude slices. Per-edge setbacks subtract rounded capsules so concave plots hold corner clearance under either conservative whole-building or stepped per-wall interpretations. Height planes enforce MR 55 Clauses 44 through 46 along corners and flanking streets within 60 metres of a wider road. Rule-fingerprinted caching and lazy-loaded panels keep the main bundle near 61 kB and 320-plot speed at 6.7 ms median and 26.1 ms p95. Context layers run statically on OpenFreeMap alongside 8,336 buildings (96.8 percent Google 2.5D Temporal 2023-06-30 CC BY 4.0) and 1,525 roads (115 official BMA ROAD_BMA/OSM widths, calibrated remainder MAE 6.4 m).

## What is still wrong and what next

First, 1,410 private and sub-soi segments still use calibrated estimates (facade spans overestimate narrow sub-sois, p90 error 18 m), 33 OSM towers disagree with the 2023 Google snapshot by over 30 percent, and zone polygons remain street-traced approximations. Second, frontage checks adjacent edges without network graph connectivity. Third, unsettled legal conflicts (MR 55 Clause 50 vs BMA 2544 Clause 54; silent underground basement FAR rules), editable market assumptions, and licensed architect checkboxes remain honestly labeled rather than invented. Next steps are loading official BMA zoning tiles, adding street-network connectivity, and completing licensed architect sign-off.
