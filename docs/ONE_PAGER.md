# Bangkok Plot Feasibility 3D Tool

## What I understood

The goal was a static, client-side Bangkok building feasibility simulator running on free infrastructure with zero runtime API keys and strict legal honesty. Users draw any parcel shape on a 3D map, inspect and override edge road widths, choose a building program and zoning plan, and watch both the legal envelope and concept massing update live. Every numeric rule had to trace back to primary Thai statutory PDFs with explicit verified or unverified badges rather than invented heuristics.

## What I did and why

Deployed live at https://bangkok-plot-feasibility-seven.vercel.app, the tool focuses on Phra Khanong along Sukhumvit Soi 81 to 101/1 near BTS Bang Chak and Punnawithi: Orange Zone Y.7-21 under the enacted 2013 Bangkok Comprehensive Plan, shifting under the April 2026 Draft 4th Revision to Y.10-5 east of Sukhumvit Road and Y.9-26 west of Sukhumvit Road. Verifying primary Thai PDFs line by line via two-tier whitespace and numeric value checks across 126 verified entries, I encoded JSON packs for Condominium, Office, Hotel, and Mixed-Use buildings with east/west centroid lookup, multi-level basement plus automatic podium fallback parking, per-floor uses, road-width sensitivity tables, and explicit failure reasons when no road or frontage fails. I verified geometry and UI via 28 unit and extension drills, a 320-plot 3-pass fuzz harness, and Playwright Chromium WebGL checks.

## Technical decisions and why

The geometry kernel runs purely in TypeScript inside a Comlink Web Worker in UTM Zone 47N metres so drags stay responsive and MapLibre receives ready-to-extrude slices. Per-edge setbacks subtract rounded segment capsules so concave L-shaped and courtyard plots keep accurate corner clearance. Height planes enforce Ministerial Regulation 55 Clauses 44 through 46 strictly along shared corners and opposing streets within 60 metres of a wider road. Rule-fingerprinted LRU caching plus lazy-loaded secondary panels shrink the main entry bundle to 46 kB and push median 320-plot evaluation to 6.2 ms median and 23.6 ms at the 95th percentile. Context layers run statically on OpenFreeMap tiles alongside 8,336 buildings (96.8 percent from Google Open Buildings 2.5D Temporal 2023-06-30 CC BY 4.0) and 1,525 corridor-measured roads.

## What is still wrong and what next

First, 31 percent of road segments still use class defaults while 99.9 percent lack cadastral survey tags, 33 OSM-tagged towers disagree with the 2023 Google snapshot by over 30 percent, and zone polygons remain street-traced approximations. Second, frontage checks local edges without verifying downstream street-network connectivity. Third, whole-building setback triggers, basement excavation limits, and apartment parking unit thresholds remain unverified pending municipal sign-off. Next steps are loading official BMA GIS zoning tiles, adding street connectivity checks, and completing architect review.
