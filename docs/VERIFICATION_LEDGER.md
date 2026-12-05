# External Verification Ledger (`VERIFICATION_LEDGER.md`)

A clean, repository-relative audit ledger of reproducible checks, build outputs, live deployment smoke checks, and intentionally non-fabricated legal/engineering items.

- **Repository:** `https://github.com/P1Manav/bangkok-plot-feasibility` (`master`)
- **Live Deployment:** `https://bangkok-plot-feasibility-seven.vercel.app`

---

## 1. Automated Source, Quote & Hygiene Checks

- **`npm run check:paths` ([scripts/check-paths.mjs](../scripts/check-paths.mjs)):** Scans every Git-tracked `.ts`, `.tsx`, `.json`, `.yml`, `.md`, and `.mjs` file (excluding `data-sources/*.txt`) for drive-letter paths, file URIs, macOS home directories, and local usernames -> `0` hits.
- **`npm run verify:quotes` ([scripts/verify-quotes.ts](../scripts/verify-quotes.ts)):**
  - **`144` verified rules checked, `0` failures: `144` strict matches, `0` lenient matches** across [plan2013.json](../rules/plan2013.json), [plan4thDraft.json](../rules/plan4thDraft.json), and [plan4thDraftWest.json](../rules/plan4thDraftWest.json).
  - Losslessly decodes legacy ASA PDF PUA (`\uF701–\uF714`) and legacy ASCII tone codes while preserving every Thai tone mark (`่ ้ ๊ ๋ ์`), checks clause ownership (`ข้อ <N>` heading owning the quoted passage), and verifies numeric/Thai-digit/ratio values and inclusive FAR wording.
  - Mutation self-tests in [tests/engine.test.ts](../tests/engine.test.ts) (Test 21) prove failures when: (1) mutating a numeric value, (2) mutating a Thai numeral (`๕` -> `๙`), (3) mutating a clause reference (`ข้อ ๑๔` -> `ข้อ ๙๙`), or (4) fabricating an excerpt.
- **Primary Source Checksums ([data-sources/MANIFEST.sha256](../data-sources/MANIFEST.sha256)):** Maps every UTF-8 `data-sources/*.txt`, `google_25d_phra_khanong.json`, `bma_roads_phra_khanong.geojson`, and pinned `overture_buildings_phra_khanong.json.gz` input to immutable SHA-256 digests and public ASA / plan4bangkok / BMA / Google / Overture URLs.

---

## 2. Geometry, Engine, Calibration & UI Verification

- **Build & Typecheck (`npx tsc --noEmit`, `npm run build`):** `0` errors; static bundle split into `dist/assets/` with lazy MapLibre (`1.05 MB` async chunk) and ~`61 kB` main entry JS.
- **Unit, Extension Drills & Fuzz Suite (`npm test`):** `33 / 33` passed across `3` test files:
  - [tests/drills.test.ts](../tests/drills.test.ts) (`3/3`): custom sub-zone pack, setback config override, new `retail_mall` building type.
  - [tests/engine.test.ts](../tests/engine.test.ts) (`29/29`): includes `setbackBandMode` whole-building vs per-wall tests on rectangle/L-shape/corner plots (Test 26), `avgCondoUnitSizeSqm` crossing `60 m²` flipping parking brackets (Test 27), `#bkk1_` URL share token validation/rejection (Test 28), A4 summary rendering across all 4 building types (Test 29), and BMA `road-calibration.json` assertions (Test 22).
  - [tests/fuzz.test.ts](../tests/fuzz.test.ts): `320` seeded star-shaped plots (5-trial warmup, median-of-3 cold timing) -> `0` exceptions, `0` non-finite outputs, `0` containment/height-plane/setback/GFA/FAR invariant breaches.
- **Playwright Chromium WebGL Suite (`npm run test:e2e`, [e2e/feasibility.spec.ts](../e2e/feasibility.spec.ts)):** `3 / 3` tests passed in headless Chromium (`0` console/page errors) across `1440x900`, `1366x768`, and `390x844`, exercising L-plot draw, 4 building types, presets, `Confirm width`, setback toggle, Assumptions panel, share hash restore & invalid hash recovery, printable A4 summary, Data Quality calibration panel, light/dark themes, and keyboard navigation.
- **Live Vercel Smoke Test (`npm run smoke:live`, [scripts/smoke-live.mjs](../scripts/smoke-live.mjs)):** Verifies signed-out load on `https://bangkok-plot-feasibility-seven.vercel.app` (HTTP 200, WebGL canvas rendered, `pack-4th` FAR update, `Data Quality` panel open, `0` console/page errors).

---

## 3. Intentionally Non-Verified Categories (`unverified` vs `assumption`)

1. **`unverified` (Unsettled Legal Conflicts / Statutory Silence):**
   - `setbackBandGovernsByWholeBuilding` (`MR 55 ข้อ 50` vs `BMA 2544 ข้อ 54`) — Both Thai passages are quoted side-by-side in [docs/ASSUMPTIONS.md](ASSUMPTIONS.md); conservative whole-building mode is default with live `Whole bldg / Per wall` UI toggle.
   - `basementParkingCountsTowardFar` (`false`) — `mr56-bma-full.txt` and `draft4_09_regulations.txt` do not mention underground basements (`ใต้ดิน`), whereas `enclosedParkingCountsTowardFar = true` is `verified` under `MR 56 ข้อ ๔` / `Draft 4 ข้อ ๒`.
   - `hotel.parkingPerRoomsThreshold` / `parkingSqmPerSpace` — Simplified `1/10 rooms` vs `1/120 m²` scalar rather than the piecewise `10 / 5 / 10` stair-step curve in `BMA 2544 ข้อ 84(2)`.
2. **`assumption` (Engineering or Market Inputs, Not Law):**
   - Typology floor-to-floor heights (`3.2–4.2 m` vs verified `2.60/3.00/3.50 m` minimums under `MR 55 ข้อ 22`), `35 m²` condo unit size mix, `28 m²/car` gross parking bay+ramp allowance (vs verified `2.40 x 5.00 m` net stall under `BMA 2544 ข้อ 86(1)`), `5`-level geotechnical basement excavation cap, plot area sanity bounds, and efficiency/core ratios — all editable live in the UI `Assumptions` panel.
3. **Human Peer Review (`[ ]` Boxes):**
   - All checkboxes in [docs/VERIFICATION_CHECKLIST.md](docs/VERIFICATION_CHECKLIST.md) stay unticked for licensed Thai architect/engineer sign-off.
4. **Estimated Sub-Soi Roads (`1,410 / 1,525`):**
   - Private lanes and unregistered sub-sois not found in BMA `ROAD_BMA` remain badged `estimated` with calibrated `p90` uncertainty ranges and inline `Confirm width` buttons.
