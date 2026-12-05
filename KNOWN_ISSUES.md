# Known Issues & Next Steps (`KNOWN_ISSUES.md`)

1. **4th Revision Draft Enactment Timeline**
   - *Issue:* The 4th Revision Draft (`ย.10-5` east / `ย.9-26` west of Sukhumvit Rd) was approved at committee level on `9 April 2026` and enters a `90-day public posting` before targeted enactment around `2027`. Thus the enacted 2013 rule pack (`ย.7-21`) remains the default legal baseline.
   - *Next:* Reconcile final Royal Gazette clauses upon enactment and update `legalStatus` in [plan4thDraft.json](rules/plan4thDraft.json) and [plan4thDraftWest.json](rules/plan4thDraftWest.json).

2. **Hand-Digitised Study Zone Polygons (`public/data/zone.geojson`)**
   - *Issue:* BMA does not publish a clean open GeoJSON API for zoning parcels; `zone.geojson` (`ย.7-21`, `ย.10-5`, `ย.9-26`) is aligned to mapped roads/canals from official descriptions and marked `"approximate": true`. Plots centered outside mapped polygons cleanly disable feasibility instead of extrapolating.
   - *Next:* Georeference official BMA GIS raster/vector tiles for parcel-exact boundary snapping.

3. **Context Building Snapshot & Unregistered Sub-Soi Road ROW Estimates (`2023-06-30` Snapshot, `1,410` Estimated Sub-Sois)**
   - *Issue:* Across `8,336` deduplicated footprints in `public/data/site.geojson`, `97.84%` carry measured heights (`8,073` Google Open Buildings 2.5D Temporal `2023-06-30` snapshot `CC BY 4.0`, `80` OSM `levels_x_3m`, `3` `osm_height`) while `180` (`2.16%`) use `heuristic_continuous` (`33` OSM-vs-Google `> 30%` disagreements retain OSM values). For roads (`1,525` total), **`115` segments are now officially verified** via BMA `ROAD_BMA` GIS (`34` DPW + `80` District) and OSM (`1` `osm_width`); the remaining **`1,410` private/sub-soi segments** (`775` corridor-measured, `470` `class_default`, `65` one-sided, `62` named override, `22` sibling-street, `16` lanes) remain `widthVerified: false` with amber `estimated` badges, calibrated uncertainty ranges (`road-calibration.json`: `MAE 6.43 m`, `p90 18.0 m` on `114` BMA roads), and inline `Confirm width` controls.
   - *Next:* Expand official cadastral road-ROW (`เขตทาง`) lookups as additional BMA sub-sois are surveyed.

4. **Genuine Legal Conflicts (`unverified`), Engineering Inputs (`assumption`) & Architect Sign-off**
   - *Issue:* Enclosed above-ground parking FAR rules (`enclosedParkingCountsTowardFar = true`), `MR 55 ข้อ 22` floor height minimums, and `BMA 2544 ข้อ 86(1)` car stall geometry are `verified` (`144 verified rules checked, 0 failures: 144 strict matches, 0 lenient matches`). Genuine legal conflicts/silences (`setbackBandGovernsByWholeBuilding` `MR 55 ข้อ 50` vs `BMA 2544 ข้อ 54`, underground basement FAR exclusion where Plan/Draft texts are silent on `ใต้ดิน`, simplified hotel parking) stay `unverified` with a live `Whole bldg / Per wall` delta toggle; market/engineering parameters (`3.2–4.2 m` typical slab heights, `35 m²` unit mix, `28 m²/car`, `5`-level basement cap) carry `assumption` badges with editable overrides in the `Assumptions` panel; and `[ ]` checkboxes in [VERIFICATION_CHECKLIST.md](docs/VERIFICATION_CHECKLIST.md) stay unticked pending human architect review.
   - *Next:* Complete licensed Thai architect sign-off in [VERIFICATION_CHECKLIST.md](docs/VERIFICATION_CHECKLIST.md).

5. **Local Road Frontage Check vs. Full Street-Network Graph Connectivity**
   - *Issue:* `MR 33 Clause 2` verifies `>= 10 m / 18 m` road width and `>= 12 m` continuous frontage directly on adjacent plot edges, without running downstream graph reachability across `roads.geojson` to connect to the wider arterial network.
   - *Next:* Add BFS/Dijkstra public-road connectivity validation over `roads.geojson`.

6. **Permeable Tree-Planting Share & Green-Wall Credits**
   - *Issue:* Checklists enforce total uncovered OSR area (`6% / 7.5% / 8.0%` of GFA plus `30%` / `10%` plot open-space floors), while Draft 4's `40%` tree-planting (`2x` roof / `3x` vertical wall coefficients) is cited in Rules & Sources rather than modeled as an explicit 3D landscape surface.
   - *Next:* Add podium-deck planter & green-wall area calculators.
