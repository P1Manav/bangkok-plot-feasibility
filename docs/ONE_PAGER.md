# Bangkok Plot Feasibility 3D Tool

## What I understood

The goal was a static, client-side Bangkok building feasibility simulator running on free infrastructure with zero runtime API keys and strict legal honesty. Users draw any parcel shape on a 3D map, inspect and override edge road widths, choose a building program and zoning plan, and watch both the legal envelope and concept massing update live. Every numeric rule had to trace back to primary Thai statutory PDFs with explicit verified or unverified badges rather than invented heuristics.

## What I did and why

Live at https://bangkok-plot-feasibility-seven.vercel.app, the tool covers Phra Khanong along Sukhumvit Soi 81 to 101/1 near BTS Bang Chak and Punnawithi: Orange Zone Y.7-21 under the enacted 2013 Plan, shifting under the April 2026 Draft 4th Revision to Y.10-5 east and Y.9-26 west of Sukhumvit Road. Checking primary Thai PDFs via whitespace and numeric value verification across 141 rules (including MR 55 Clause 22 floor heights and BMA 2544 Clause 86 stalls), I built JSON packs for Condominium, Office, Hotel, and Mixed-Use buildings with east/west lookup, basement plus automatic podium parking, per-floor uses, road-width sensitivity tables, and explicit failure reasons. I verified behavior with 28 unit drills, a 320-plot fuzz harness, and Playwright WebGL tests.

## Technical decisions and why

The geometry kernel runs in TypeScript inside a Comlink Web Worker in UTM Zone 47N metres so edits stay instant and MapLibre receives ready-to-extrude slices. Per-edge setbacks subtract rounded capsules so concave plots hold corner clearance. Height planes enforce MR 55 Clauses 44 through 46 along corners and flanking streets within 60 metres of a wider road. Rule-fingerprinted caching and lazy-loaded panels keep the main bundle near 46 kB and 320-plot speed at 6.5 ms median and 24.5 ms p95. Context layers run statically on OpenFreeMap alongside 8,336 buildings (96.8 percent Google 2.5D Temporal 2023-06-30 CC BY 4.0) and 1,525 roads (104 official BMA ROAD_BMA/OSM widths, remainder estimated).

## What is still wrong and what next

First, 1,421 private and sub-soi segments still use building-corridor or class-default width estimates, 33 OSM towers disagree with the 2023 Google snapshot by over 30 percent, and zone polygons remain street-traced approximations. Second, frontage checks adjacent edges without network graph connectivity. Third, whole-building setback conflicts (MR 55 Clause 50 vs BMA 2544 Clause 54), developer slab-to-slab and unit-mix inputs, basement caps, and architect checkboxes remain intentionally unverified. Next steps are loading official BMA zoning tiles, adding street-network connectivity, and completing licensed architect sign-off.
