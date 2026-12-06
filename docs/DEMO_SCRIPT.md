# Bangkok Plot Feasibility — 5-Minute Live Demo & Curveball Guide

Live App: https://bangkok-plot-feasibility-seven.vercel.app

---

## 1. Timed 5-Minute Walkthrough

### 0:00 – 0:45 · Globe-to-Street Intro, Context & Legal Honesty
- **Landing overview at `/` -> click `Try the 3D Tool`** -> opens `#app` with a smooth Earth-to-Phra Khanong globe fly-in (`NASA GIBS Blue Marble` -> `OpenFreeMap Liberty`, click **`Skip intro (Esc)`** or pan/wheel at any point to jump straight to `L-Shape (Sukhumvit 31m)` near BTS Bang Chak, `2,430 m²`, Enacted **`ย.7-21`**). Clicking the brand logo returns to `/` with `Resume your plot` preserved.
- Highlight the 3D scene: lazy **Three.js** `PCFSoftShadowMap` solar shadows onto `8,336` surrounding Phra Khanong footprints (`96.85%` Google 2.5D Temporal), crisp `EdgesGeometry` silhouettes, outward HTML edge pills (`31m` verified BMA Sukhumvit ROW on Edge #1), **`Reset view`**, **`Layers`** panel (Land Use, Roads, BTS `500 m` TOD catchment circles, Shadows, Auto/Quality/Perf), and **`Data Quality`**.
- Inspect the top **Verdict Card** (`Feasible for high-rise condominium · Design B: 6,591 m² GFA`), switch concepts (`Design A`, `Design B`, `Design C`, **`Max-Yield`**) to show FAR/Envelope utilization % + limiting bottleneck, then expand **`Assumptions and open legal questions`** for live legal toggles (`Setback: Whole bldg / Per wall`, `Basement FAR: Yes / No`).

### 0:45 – 1:45 · Interactive Road Widths & Sensitivity Matrix
- Switch preset to **`6 m Soi Plot`** — immediately observe `< 23.0 m` height cap (`MR 33 Cl. 2`), narrow interior envelope, and binding constraint attribution card.
- Open **`Edges`** tab (or click the orange `6m` badge on the map) to open the Edge Editor + **`What if Edge #1 road width is X m?`** matrix (`6 -> 8 -> 10 -> 12 -> 18 -> 30 m`).
- Click row **`10m`** (unlocks high-rise `>= 23 m`!) and click row **`30m`** (unlocks `> 10,000 m²` GFA!), showing real-time geometry recomputation (`~10–30 ms` in Web Worker) and clearing the estimated-width amber warning once user-confirmed.

### 1:45 – 2:45 · Enacted 2013 vs. 4th Revision Draft & East/West Zoning Split
- Switch preset back to **`L-Shape (Sukhumvit 31m)`** and click **`4th Draft (ย.10-5)`** in the top bar:
  - FAR base steps from `5.00:1` (`12,150 m²`) -> `5.50:1` (`13,365 m²`) with OSR `7.5%`, and dated committee milestone note (`Approved 9 April 2026`).
- Enable **`Stormwater Retention`** + **`TOD <= 500 m`** bonuses (`+25%` max combined FAR -> `6.88:1`), watching the allowed mass & Concept B podium+tower grow cleanly inside the 2x road height plane, then test **`Ctrl+Z` / `Undo`** and **`Ctrl+Shift+Z` / `Redo`**.
- Click **`Draw Plot`** and draw across Sukhumvit West (`ย.9-26`, FAR `5.0:1`), vs. outside mapped zone bounds (strictly disabled — no extrapolation).

### 2:45 – 3:45 · Multi-Type & Ghost Stage Layer Dissection
- Toggle **`Type`** dropdown across `Condominium`, `Office`, `Hotel`, and `Mixed-Use`: point out how FAR/BCA open-space floors (`30%` residential vs `10%` commercial), parking thresholds, and podium floor-to-floor (`4.2 m` commercial + `3.2 m` tower) adapt per type.
- Open **`Layers`** and toggle `+ Setbacks`, `+ Height Plane`, `Allowed Mass`, `Transit / BTS TOD`, and scrub **Sun** azimuth (`45°–315°`) while watching real-time shadow projection; test **`<720 px` mobile layout** showing the compact `54 px` header (`More ▾`) and `44 px` bottom toolbar (`Edit / Draw / Clear` + Quick parcel selector).
- Inspect **`Checklist`**, **`Floor GFA`** (polygon-reconciled Net/Core/Units sum), **`Rules Applied`** drawer (`verified` vs `unverified` badges + provenance footer), and switch **`Parking Strategy`** (`Basement` vs `Podium`).

### 3:45 – 5:00 · Reliability & Defensive Engineering Close
- Mention `320` randomized star-plot fuzz checks (`0` breaches, `p95 < 50 ms`), verbatim Thai quote checker (`verify-quotes` against saved PDF text extracts), and CI gates.

---

## 2. Live Curveball Playbook

1. **"Change Base FAR (e.g., 5.5 -> 6.5) live":**
   - Edit `rules/plan4thDraft.json` -> `rules.farBase.value = 6.5`, flip `status` to `"unverified"` if testing a hypothetical cap, save — Vite HMR updates UI immediately.
2. **"Flip whole-building vs per-wall setback band interpretation":**
   - Edit `rules/plan2013.json` -> `rules.setbackBandGovernsByWholeBuilding.value = false`. Both `src/engine/envelope.ts` and `verifyPerEdgeSetbacks()` read that same rule flag in lockstep.
3. **"Add a new FAR bonus":**
   - Append an entry to `bonuses[]` in `rules/plan2013.json` (with `id`, `value`, `category`, `applicableToCondo`, `status: "unverified"`). Checkboxes render automatically from the JSON pack.
4. **"Draw L-shaped / concave U-shaped courtyard parcel":**
   - Click `Draw Plot`, trace 6–8 vertices around a recessed bay, double-click to finish — Concept C (`Courtyard / L-Wing`) preserves the concave wing geometry, while `applyHeightPlaneAtHeight()` cuts 2x road height-plane capsules only from qualifying road edges (including MR55 Cl. 46 `60 m` unequal-road corner exemption).
5. **"What happens on no road / 2x80m sliver / >50k m² parcel?":**
   - Toggle all edges to Neighbour -> amber `No road frontage - not buildable as drawn` banner + muted illustrative geometry + one-click `Mark nearest edge as road`. Draw `2x80 m` sliver -> explicit `infeasibleReason` naming setback consumption instead of empty blank cards.
6. **"Add a new building type or setback rule in under 10 minutes":**
   - Follow [docs/EXTENDING.md](./EXTENDING.md) and run `npx vitest run tests/drills.test.ts` (all 3 live extension drills run in `< 15 ms` end-to-end).
