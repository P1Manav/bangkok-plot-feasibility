# Known Issues & Next Steps (`KNOWN_ISSUES.md`)

1. **4th Revision Draft Enactment Timeline**
   - *Issue:* The 4th Revision Draft (`ย.10-5` east / `ย.9-26` west of Sukhumvit Rd) was approved at committee level on `9 April 2026` and enters a `90-day public posting` before targeted enactment around `2027`. Thus the enacted 2013 rule pack (`ย.7-21`) remains the default legal baseline.
   - *Next:* Reconcile final Royal Gazette clauses upon enactment and update `legalStatus` in [plan4thDraft.json](rules/plan4thDraft.json) and [plan4thDraftWest.json](rules/plan4thDraftWest.json).

2. **Hand-Digitised Study Zone Polygons (`public/data/zone.geojson`)**
   - *Issue:* BMA does not publish a clean open GeoJSON API for zoning parcels; `zone.geojson` (`ย.7-21`, `ย.10-5`, `ย.9-26`) is aligned to mapped roads/canals from official descriptions and marked `"approximate": true`. Plots centered outside mapped polygons cleanly disable feasibility instead of extrapolating.
   - *Next:* Georeference official BMA GIS raster/vector tiles for parcel-exact boundary snapping.

3. **Context Building Snapshot & Road ROW Estimates (`2023-06-30` Snapshot, `31%` Class-Default Roads)**
   - *Issue:* Across `8,336` deduplicated footprints in `public/data/site.geojson`, `97.84%` carry measured heights (`8,073` Google Open Buildings 2.5D Temporal `2023-06-30` snapshot `CC BY 4.0`, `80` OSM `levels_x_3m`, `3` `osm_height`) while `180` (`2.16%`) use a continuous deterministic heuristic (`heuristic_continuous`). Because Google 2.5D is a `2023-06-30` snapshot, newer post-2023 towers can diverge (`33` OSM-tagged buildings disagreed by `> 30%`; OSM values are retained). Among `1,525` roads (`841` two-sided building corridor, `67` one-sided, `27` sibling-street, `97` named override, `16` lane estimate, `476` `class_default`, `1` `osm_width`), `1,524` remain `widthVerified: false` with amber `estimated` badges and `"Result depends on estimated road width"` warnings.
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
