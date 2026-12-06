# External Verification Ledger (`VERIFICATION_LEDGER.md`)

A clean, repository-relative audit ledger of reproducible checks, build outputs, live deployment smoke checks, and intentionally non-fabricated legal/engineering items.

- **Repository:** `https://github.com/P1Manav/bangkok-plot-feasibility` (`master`)
- **Live Deployment:** `https://bangkok-plot-feasibility-seven.vercel.app`

---

## 1. Automated Source, Quote, OCR & Hygiene Checks

- **`npm run check:paths` ([scripts/check-paths.mjs](../scripts/check-paths.mjs)):** Scans `.ts`, `.tsx`, `.js`, `.jsx`, `.cjs`, `.mjs`, `.json`, `.yml`, `.yaml`, `.md`, `.mmd`, `.html`, `.css`, `.txt`, and dotfiles (excluding `node_modules/`, `dist/`, `test-results/`, `data-sources/*.txt`) for generic drive-letter paths, file URIs, `/Users/<name>/`, and `/home/<name>/` (no hardcoded username literal) -> `0` hits; tested with and without Git in [tests/engine.test.ts](../tests/engine.test.ts) (Test 35).
- **`npm run verify:quotes` ([scripts/verify-quotes.ts](../scripts/verify-quotes.ts)):**
  - **`141` verified rules checked, `0` failures: `141` strict matches, `0` lenient matches** across [plan2013.json](../rules/plan2013.json), [plan4thDraft.json](../rules/plan4thDraft.json), and [plan4thDraftWest.json](../rules/plan4thDraftWest.json).
  - Uses **heuristic decode, audited and OCR cross-checked on 30 samples** for legacy ASA PDF PUA (`\uF701–\uF71A`) and legacy control/ASCII tone codes while logging per-file substitution counts (`bma2544.txt`: `2,807`, `mr35-33-upd69.txt`: `1,129`, `mr43-55-upd68.txt`: `1,086`, `mr56-bma-full.txt`: `12,894`) and guarding digits cleanly (`ข้อ3`, `สูง 3 เมตร`, `ชั้น 4` preserved — Test 34).
  - Enforces clause ownership (`ข้อ <N>` heading owning the quoted passage), numeric/Thai-digit/ratio values, AND mandatory `supportType === "explicit"` + `keywordsInExcerpt` verification for every non-numeric `verified` rule (`rules.osrDenominator`; any `"inferred"` non-numeric rule fails if marked `verified` — Test 31).
  - **Downgrade Log (Parking FAR):** Previously `rules.enclosedParkingCountsTowardFar = true` was marked `verified` citing `MR 56 ข้อ ๔` / `Draft 4 ข้อ ๒`, which only define total floor area across all buildings without mentioning private parking or basements (`MR 33 ข้อ ๑` excludes only roof decks/exterior roof stairs; `MR 56 ข้อ ๕๔` exempts only public transit park-and-ride stalls; `BMA 2544 ข้อ ๔(14)/40` & `MR 55 ข้อ 42/43` address basement fire safety & exterior parking setbacks). It has been replaced by two explicit `"unverified"` (`supportType: "inferred"`) entries — `podiumParkingCountsTowardFar` and `basementParkingCountsTowardFar` (both defaulting conservatively to `true`, with live `Yes / No` UI toggle).
- **`npm run ocr:crosscheck` ([scripts/ocr-crosscheck.ts](../scripts/ocr-crosscheck.ts)):** Offline cross-check rendering `30` random distinct ASA PDF excerpts via `pymupdf` and running Tesseract (`-l tha`): **`29 / 30` matched (`>= 72%` 4-gram recall), `96.0%` mean similarity**.
- **Primary Source Checksums ([data-sources/MANIFEST.sha256](../data-sources/MANIFEST.sha256)):** Maps every UTF-8 `data-sources/*.txt`, `google_25d_phra_khanong.json`, `bma_roads_phra_khanong.geojson`, and pinned `overture_buildings_phra_khanong.json.gz` input to immutable SHA-256 digests and public ASA / plan4bangkok / BMA / Google / Overture URLs.

---

## 2. Geometry, Engine, Calibration & UI Verification

- **Build & Typecheck (`npx tsc --noEmit`, `npm run build`):** `0` errors; static bundle split into `dist/assets/` with lazy MapLibre (`1,054.29 kB`) and `66.55 kB` main entry JS (`19.32 kB` gzip).
- **Unit, Extension Drills & Fuzz Suite (`npm test`):** `39 / 39` passed across `3` test files:
  - [tests/drills.test.ts](../tests/drills.test.ts) (`3/3`): custom sub-zone pack, setback config override, new `retail_mall` building type.
  - [tests/engine.test.ts](../tests/engine.test.ts) (`35/35`): includes parking FAR toggle tests across rectangle/L-shape/corner plots and all 4 building types (Test 30), claim-support gate checks (Test 31), LOOCV calibration optimality (Test 32), out-of-range assumption clamping & `#bkk1_` token warnings (Test 33), ASA digit-safety (Test 34), and path-guard scans with and without Git (Test 35).
  - [tests/fuzz.test.ts](../tests/fuzz.test.ts): `320` seeded star-shaped plots (5-trial warmup, median-of-3 cold timing) -> `p50 = 11.57 ms`, `p95 = 41.17 ms` (`< 50 ms` local / `< 100 ms` CI), `max = 58.79 ms`, `0` exceptions/breaches.
- **Playwright Chromium WebGL Suite (`npm run test:e2e`, [e2e/feasibility.spec.ts](../e2e/feasibility.spec.ts)):** Exercises L-plot draw, 4 building types, presets, `Confirm width`, setback & basement FAR toggles, Assumptions panel clamping, share hash restore & invalid hash recovery, printable A4 summary, Data Quality LOOCV calibration panel, light/dark themes, and keyboard navigation.
- **Live Vercel Smoke Test (`npm run smoke:live`, [scripts/smoke-live.mjs](../scripts/smoke-live.mjs)):** Verifies signed-out load on `https://bangkok-plot-feasibility-seven.vercel.app` (HTTP 200, WebGL canvas rendered, `pack-4th` FAR update, `Data Quality` panel open, `0` console/page errors).

---

## 3. Intentionally Non-Verified Categories (`unverified` vs `assumption`)

1. **`unverified` (Unsettled Legal Conflicts / Statutory Silence):**
   - `setbackBandGovernsByWholeBuilding` (`MR 55 ข้อ 50` vs `BMA 2544 ข้อ 54`) — Both Thai passages are quoted side-by-side in [docs/ASSUMPTIONS.md](ASSUMPTIONS.md); conservative whole-building mode is default with live `Whole bldg / Per wall` UI toggle.
   - `podiumParkingCountsTowardFar` (`true` conservative default, `inferred`) and `basementParkingCountsTowardFar` (`true` conservative default, `inferred`) — Plan/Draft texts count all enclosed floors while remaining silent on private garages and underground basements (`ใต้ดิน`), with a live `Yes / No` UI toggle showing exact GFA & height impact.
   - `hotel.parkingPerRoomsThreshold` / `parkingSqmPerSpace` — Simplified `1/10 rooms` vs `1/120 m²` scalar rather than the piecewise `10 / 5 / 10` stair-step curve in `BMA 2544 ข้อ 84(2)`.
2. **`assumption` (Engineering or Market Inputs, Not Law):**
   - Typology floor-to-floor heights (`3.2–4.2 m` clamped against `MR 55 ข้อ 22` `2.60/3.00/3.50 m` minimums via `src/engine/assumptions.ts`), `35 m²` condo unit size mix, `28 m²/car` gross parking bay+ramp allowance (vs verified `2.40 x 5.00 m` net stall under `BMA 2544 ข้อ 86(1)`), `5`-level geotechnical basement excavation cap, plot area sanity bounds, and efficiency/core ratios — all validated consistently across UI, engine, and `#bkk1_` share tokens with visible clamping warnings.
3. **Human Peer Review (`[ ]` Boxes):**
   - All checkboxes in [docs/VERIFICATION_CHECKLIST.md](VERIFICATION_CHECKLIST.md) stay unticked for licensed Thai architect/engineer sign-off.
4. **Estimated Sub-Soi Roads (`1,410 / 1,525`):**
   - Unsurveyed lanes not found in BMA `ROAD_BMA` (`1,393` `class_default`, `17` `shrink_25` per LOOCV selection) remain badged `estimated` with calibrated `±uncertaintyM`, empirical BMA coverage `%`, sensitivity tables, and inline `Confirm width` controls.
5. **Final Hardening Verification (Run `CI=true` Locally + Clean Temp Copy):**
   - Bundled Earth WebP provenance (`data-sources/earth-bluemarble.txt` & SHA-256 in `data-sources/MANIFEST.sha256`, `275,668 bytes`), oversized compound audit (`way/1553932650` `27,108 m²` capped `57.5 m -> 21.0 m`, verified in `tests/engine.test.ts` #42), offline external-host abort regression (`0` JS/app console errors), deterministic Playwright E2E (`10 / 10`), `46 / 46` Vitest specs, and Vite build stamp (`__BUILD_SHA__` / `__BUILD_DATE__`) checked by `scripts/smoke-live.mjs`.
