# Known Issues & Next Steps (`KNOWN_ISSUES.md`)

1. **4th Revision Draft Status & Sub-Zone Split Across Sukhumvit Rd**
   - *Issue:* The 4th Revision Draft is still in post-consultation status (not yet enacted in the Royal Gazette), and its boundaries split `ย.7-21` along Sukhumvit Rd into `ย.10-5` (east, FAR `5.5`) and `ย.9-26` (west, FAR `5.0`). Currently `plan4thDraft.json` models `ย.10-5` across the study corridor.
   - *Next:* Add automatic east/west sub-zone polygon lookup when switching to the 4th Draft pack.

2. **Hand-Digitised Study Zone Polygon (`public/data/zone.geojson`)**
   - *Issue:* BMA does not publish a clean open GeoJSON API for zoning polygons; `zone.geojson` was hand-digitised from the written Royal Gazette / 4th Draft boundary descriptions and is marked `approximate: true`.
   - *Next:* Georeference official BMA GIS raster/vector tiles or WMS layers for parcel-exact boundary snapping.

3. **OSM Context Height & Road Width Completeness (`99.9%` Building Heights Estimated)**
   - *Issue:* Only `3` of `3,837` OSM buildings in this Phra Khanong extract carry an explicit `height` tag; the rest rely on `building:levels * 3 m` or a `9.0 m` default. Similarly, OSM road `width` / `lanes` tags often reflect carriageway rather than legal right-of-way (`เขตทาง`).
   - *Next:* Integrate BMA public road-ROW registries and LiDAR/DSM building heights where available.

4. **Single Building Type Implemented (`Condominium`)**
   - *Issue:* Only `condo` (`อาคารอยู่อาศัยรวม / อาคารชุด`) is wired in the UI; commercial, office, and hotel use-gates (`5,000 m²` / `1,000 m²` thresholds, `1/60 m²` parking) are documented in `docs/EXTENDING.md` but not yet exposed.
   - *Next:* Add `office`, `commercial`, and `mixed-use` options with podium-commercial / tower-residential split.

5. **Simplified Fire-Access & Corner-Length Geometry**
   - *Issue:* `MR 33 Clause 3` (`6 m` perimeter fire road) is enforced geometrically via the `6.0 m` all-sides setback in `MR 33 Clause 4`, and `MR 33 Clause 2` checks edge frontage `>= 12 m` on the plot, but does not verify downstream public-road network continuity to another `>= 10 m / 18 m` road. Similarly, `MR 55 Clause 46` applies the `60 m` wider-road exemption cleanly around the corner without testing shophouse-specific `15 m` caps.
   - *Next:* Add graph connectivity check on `roads.geojson` to verify continuous `>= 10 m / 18 m` network linkage.

6. **Permeable Tree-Planting Share & Podium-Top Green Roofs**
   - *Issue:* Concept checklists verify total uncovered OSR area (`>= 6% / 7.5%` of GFA and `>= 30%` of plot), while the 4th Draft's `40%` tree-planting (`>= 50%` on ground, `2x` roof / `3x` wall greening coefficients) is shown in Rules & Sources rather than modeled as a 3D landscape layer.
   - *Next:* Compute landscaped ground vs podium-deck green credits explicitly.
