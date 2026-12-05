# Bangkok Plot Feasibility 3D Tool

## What I understood

The goal was a static, client-side Bangkok building feasibility simulator running on free infrastructure with zero runtime API keys and strict legal honesty. Users draw any parcel shape on a 3D map, inspect and override edge road widths, choose a building program and zoning plan, and watch both the legal envelope and concept massing update live. Every numeric rule had to trace back to primary Thai statutory PDFs with explicit verified or unverified status badges rather than invented heuristics.

## What I did and why

I focused on one real corridor in Phra Khanong along Sukhumvit Soi 81 to 101/1 near BTS Bang Chak and Punnawithi: Orange Zone Y.7-21 under the enacted 2013 Bangkok Comprehensive Plan, shifting under the April 2026 Draft 4th Revision to Y.10-5 east of Sukhumvit Road and Y.9-26 west of Sukhumvit Road. Checking primary Thai PDFs word for word against local model drafts, I encoded structured JSON rule packs for Condominium, Office, Hotel, and Mixed-Use projects with automatic east/west zone lookup, basement versus podium parking trade-offs, per-floor uses, net/core breakdowns, and failing checklist hints. I verified geometry and regulatory arithmetic via 19 unit fixtures, a 320-plot independent fuzz harness, and headless Chromium WebGL tests covering polygon editing, themes, keyboard drawers, out-of-zone blocking, and narrow phone viewports.

## Technical decisions and why

The geometry kernel runs purely in TypeScript inside a Comlink Web Worker in UTM Zone 47N metres so polygon drags stay responsive and MapLibre receives ready-to-extrude floor slices. Per-edge setbacks subtract rounded segment capsules rather than naive insets so concave L-shaped and courtyard plots keep accurate corner clearance. Height planes enforce Ministerial Regulation 55 Clauses 44 through 46 strictly along shared corners and opposing flanking streets within 60 metres of a wider road. Precomputed edge exemptions plus an LRU cache push cold 320-plot evaluation to 12.3 ms median and 47.5 ms at the 95th percentile. Concept generators fit oriented slabs, podium-tower splits, and courtyards inside the legal envelope while binary-trimming top slabs so polygon shoelace areas match tables identically. Free OpenFreeMap vector tiles plus 8,337 OSM and Overture footprints and 1,525 width-enriched roads run statically without backend APIs.

## What is still wrong and what next

First, 99 percent of context building heights and most un-tagged road widths are heuristic estimates, and zone polygons remain street-traced approximations. Second, road frontage checks edge width and length locally without validating downstream street-network connectivity under Ministerial Regulation 33. Third, whole-building setback triggers, floor heights, and apartment parking unit thresholds remain unverified pending municipal confirmation. Next steps are loading official BMA GIS zoning tiles, adding street-network connectivity checks, and completing local architect sign-off.
