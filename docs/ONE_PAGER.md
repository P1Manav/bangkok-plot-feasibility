# Bangkok Plot Feasibility 3D Tool — Project One-Pager

## 1. What I Understood
I built a zero-backend, static client-side condominium feasibility tool for Bangkok parcel evaluation under real statutory constraints. The core requirement was precision with honest provenance: every numeric limit must come from primary Thai legal sources (with document, clause, URL/page, and `verified`/`unverified` badges in the UI), never invented numbers. Spatially, the user draws any polygon on a real 3D neighborhood map, sets per-edge road widths, switches between enacted B.E. 2556 (2013) rules and the 4th Revision Draft, and watches both the layered legal envelope and parametric building designs update live inside 50 ms on a standard laptop.

---

## 2. What I Did, and Why
I focused thoroughly on one real corridor in **Phra Khanong along Sukhumvit East Side (Soi 81–101/1, BTS Bang Chak–Punnawithi)**: Orange sub-zone **`ย.7-21`** (2013, FAR `5.0`, OSR `6.0%`) transforming into **`ย.10-5`** (4th Draft, FAR `5.5`, OSR `7.5%`, `+20%` TOD bonus within `500 m` BTS). Reading the primary Thai PDFs offline (`PyMuPDF` + local Ollama `qwen2.5:7b` checked word-for-word against Royal Gazette / CPUD texts) resolved critical legal details—notably that OSR (`อัตราส่วนของที่ว่างต่อพื้นที่อาคารรวม`) divides uncovered open space by **Total Floor Area (GFA)** rather than plot area, alongside BMA's `30%` plot open-space floor (`DECISIONS.md`, `AI_MISSES.md`).

On top of verified JSON packs (`rules/plan2013.json`, `rules/plan4thDraft.json`), I built a pure TypeScript metric geometry engine (`src/engine/`), 10 Vitest invariants, and a MapLibre 3D workbench where toggleable ghost stages (`Plot`, `+ Setbacks`, `+ Height Plane`, `+ Road/Ht Caps`, `Allowed Mass`) wrap three parametric condo concepts (**Slab**, **Podium + Tower**, and **Courtyard / L-Wing**) with reconciling floor GFA tables.

---

## 3. Technical Decisions, and Why
- **Fixed Client-Side Stack:** Vite + React + TypeScript (`strict`), `MapLibre GL JS` + `terra-draw` (`fill-extrusion` `min_height`/`height` slices), `Zustand`, and `Comlink` Web Worker — zero runtime API keys, free OpenFreeMap vector tiles, smooth desktop interaction.
- **How Allowed Space Is Computed:** User GeoJSON coordinates reproject from WGS84 to **EPSG:32647 (UTM 47N metres)** via `proj4`. Per floor slice (`3.2 m`), `clipper2-ts` subtracts Euclidean segment capsules (`MR 55 ข้อ 41/50` setbacks, switching to `MR 33 ข้อ 4` `6.0 m` all-sides above `23 m` or `10,000 m²`) and inward half-space height-plane strips (`max(0, h/2 - w)` under `MR 55 ข้อ 44`, applying `ข้อ 46`'s `60 m` wider-road corner exemption), caps height/area on `< 10 m` / `< 18 m` roads, fills FAR budget upward, and binary-search trims the top floor so `sum(floors) === totalGFA`.
- **Site Context Data:** `scripts/prep-site.ts` pulled `3,837` OSM buildings (`99.9%` height-estimated via `levels * 3 m` or `9 m`), `1,525` road segments, `45` landuse polygons, and `4` BTS stations via Overpass into static `public/data/*.geojson`, plus hand-digitised `zone.geojson` (`approximate: true`). OSM footprints overlapping the active plot are hidden automatically.
- **Smoothness:** Geometry executes off the main thread in a `Comlink` Web Worker with `requestAnimationFrame` debouncing and monotonic job-ID cancellation for stale drag frames; Playwright clocked 12 rapid pack/preset switches in `366 ms` (`~30 ms` per update) with `0` console errors.

---

## 4. What's Still Wrong, and What I Would Do Next
1. **Approximate Boundaries & 4th Draft Sub-Zone Split:** `public/data/zone.geojson` is hand-digitised from legal descriptions, and the 4th Draft splits Sukhumvit Rd into `ย.10-5` (east) and `ย.9-26` (west) while the UI defaults to `ย.10-5`. *Next:* ingest georeferenced BMA GIS tiles and auto-detect east/west sub-zone lookup.
2. **OSM Width vs. Legal Right-of-Way (`เขตทาง`):** Dual-carriageway Sukhumvit OSM ways report carriageway lanes (`~9.8 m`) instead of the `30 m` legal ROW, and `99.9%` of context buildings have estimated heights. *Next:* join BMA ROW tables and open DSM heights.
3. **Single Building Type & Simplified Network Check:** Only Condominium (`อาคารชุด`) is active in the selector, and `MR 33 ข้อ 2` checks edge frontage/width locally without routing network connectivity across `roads.geojson` or modeling 4th Draft `40%` green-wall/roof tree credits spatially. *Next:* add `Office`/`Mixed-Use` packs (`docs/EXTENDING.md`) and a BFS road-network connectivity validator.
