# Known Issues & Next Steps (`KNOWN_ISSUES.md`)

1. **4th Revision Draft Enactment Timeline**
   - *Issue:* The 4th Revision Draft (`ย.10-5` east / `ย.9-26` west of Sukhumvit Rd) was approved at committee level on `9 April 2026` and enters a `90-day public posting` before targeted enactment around `2027`. Thus the enacted 2013 rule pack (`ย.7-21`) remains the default legal baseline.
   - *Next:* Reconcile final Royal Gazette clauses upon enactment and update `legalStatus` in [plan4thDraft.json](rules/plan4thDraft.json) and [plan4thDraftWest.json](rules/plan4thDraftWest.json).

2. **Hand-Digitised Study Zone Polygons (`public/data/zone.geojson`)**
   - *Issue:* BMA does not publish a clean open GeoJSON API for zoning parcels; `zone.geojson` (`ย.7-21`, `ย.10-5`, `ย.9-26`) is aligned to mapped roads/canals from official descriptions and marked `"approximate": true`. Plots centered outside mapped polygons cleanly disable feasibility instead of extrapolating.
   - *Next:* Georeference official BMA GIS raster/vector tiles for parcel-exact boundary snapping.

3. **Context Building Residuals & Road ROW Estimates (`2.16%` Residual Building Heights, `~99%` Road ROWs Unverified)**
   - *Issue:* Across `8,336` deduplicated footprints in `public/data/site.geojson`, `97.84%` now carry measured heights (`8,073` Google Open Buildings 2.5D Temporal `CC BY 4.0`, `80` OSM `levels_x_3m`, `3` `osm_height`) while `180` (`2.16%`) use a continuous deterministic heuristic (`heuristic_continuous`). Conversely, `1,524` of `1,525` road segments in `public/data/roads.geojson` (`718` building-corridor spans, `137` named overrides, `653` class defaults, `16` lane estimates) lack cadastral `osm_width` and carry `widthVerified: false`, an amber `estimated` badge, a `"Result depends on estimated road width"` warning banner, and an interactive width sensitivity matrix (`EdgeEditorOverlay` & `Edges` tab).
   - *Next:* Join BMA cadastral road-ROW (`เขตทาง`) registries when published.

4. **Whole-Building Setback Band & Parking Thresholds (`UNVERIFIED` Badges)**
   - *Issue:* Whether `< 23 m` setbacks follow whole-building max height across every floor or per-wall elevation under `MR 55 ข้อ 50` vs `BMA 2544 ข้อ 54`, assumed `< 60 m²` average unit size (`35 m²`), floor-to-floor heights (`3.2–4.2 m`), and enclosed parking FAR deductions carry visible `unverified` badges.
   - *Next:* Complete architect sign-off in [VERIFICATION_CHECKLIST.md](docs/VERIFICATION_CHECKLIST.md).

5. **Local Road Frontage Check vs. Full Street-Network Graph Connectivity**
   - *Issue:* `MR 33 Clause 2` verifies `>= 10 m / 18 m` road width and `>= 12 m` continuous frontage directly on adjacent plot edges, without running downstream graph reachability across `roads.geojson` to connect to the wider arterial network.
   - *Next:* Add BFS/Dijkstra public-road connectivity validation over `roads.geojson`.

6. **Permeable Tree-Planting Share & Green-Wall Credits**
   - *Issue:* Checklists enforce total uncovered OSR area (`6% / 7.5% / 8.0%` of GFA plus `30%` / `10%` plot open-space floors), while Draft 4's `40%` tree-planting (`2x` roof / `3x` vertical wall coefficients) is cited in Rules & Sources rather than modeled as an explicit 3D landscape surface.
   - *Next:* Add podium-deck planter & green-wall area calculators.
