# Verified Regulatory Rules Spot-Check Checklist (`VERIFICATION_CHECKLIST.md`)

Every rule marked `"status": "verified"` in [plan2013.json](../rules/plan2013.json), [plan4thDraft.json](../rules/plan4thDraft.json), and [plan4thDraftWest.json](../rules/plan4thDraftWest.json) carries an inline `sourceFile`, `matchTier`, and `thaiExcerpt` checked against extracted primary statutory texts in [data-sources/](../data-sources/MANIFEST.sha256) via `npm run verify:quotes` ([scripts/verify-quotes.ts](../scripts/verify-quotes.ts)). Rules flagged `"unverified"` (unsettled legal questions) or `"assumption"` (engineering/market inputs) stay visibly badged in JSON packs and the UI and are excluded from statutory verification.

### Automated Quote, Clause & Numeric Audit

**`141` verified rules checked, `0` failures: `141` strict matches, `0` lenient matches** across the three JSON rule packs (`47` verified entries per pack, including `osrDenominator` with explicit keyword support under `MR 56 ข้อ ๔` / `Draft 4 ข้อ ๒`, `MR 55 ข้อ 22` floor height minimums, and `BMA 2544 ข้อ 86(1)` car stall dimensions). All legacy ASA PDF PUA ligatures (`\uF701–\uF714`) and legacy ASCII tone-mark glyph substitutions use heuristic decode, audited per-file (`17,916` substitutions logged across `4` ASA text files) and OCR cross-checked via `tesseract -l tha` on `30` distinct ASA PDF page samples (`29/30` matched at `>=72%` 4-gram recall, `96.0%` mean similarity).

Note: `podiumParkingCountsTowardFar` and `basementParkingCountsTowardFar` are **separated and marked `"unverified"`** (`supportType: "inferred"`) because `MR 56 ข้อ ๔` / `Draft 4 ข้อ ๒` count all enclosed floors while remaining silent on underground basements (`ใต้ดิน`) and `MR 56 ข้อ ๕๔` exempts only public park-and-ride stalls at 8 named stations; both default conservatively to `true` (`Yes`) with a live UI toggle.

---

## Top 10 Clauses to Spot-Check First (Ranked by Feasibility Impact)

1. **Bangkok Comprehensive Plan B.E. 2556 `ข้อ ๑๔ (๑๑)` vs Draft 4 `Clause 15(12)`** — Governs whether Condominium GFA `>= 10,000 m²` is permitted (`>= 30 m` road OR `<= 500 m` BTS transit station).
2. **MR 33 (B.E. 2535) `ข้อ ๒`** — Governs the strict `< 23.0 m` height & `< 10,000 m²` vs `> 30,000 m²` access gates (`>= 10 m / 18 m` road & `>= 12 m` continuous frontage).
3. **Bangkok Plan `ข้อ ๑๔ วรรคสาม (๑)–(๒)` & Draft 4 `ข้อ ๑๔ / ข้อ ๑๕`** — Core zone FAR (`5.0` -> `5.5` East `ย.10-5` / `5.0` West `ย.9-26`) and OSR denominator (`6.0%` -> `7.5%` / `8.0%` against total floor area).
4. **MR 55 `ข้อ ๔๔–๔๖`** — Enforces the `2x` opposite-road-boundary height plane (`h <= 2*(d+w)`) and strict `60 m` unequal-road corner/flanking limits.
5. **MR 55 `ข้อ ๕๐` vs BMA Ordinance 2544 `ข้อ ๕๔`** — Unsettled legal conflict governing whether mid-rise setbacks (`2.0 m` vs `3.0 m`) trigger by whole-building height or per-wall elevation.
6. **MR 33 `ข้อ ๔`** — Triggers `6.00 m` all-sides setback for any high-rise (`>= 23.0 m`) or extra-large (`>= 10,000 m²`) building.
7. **MR 55 `ข้อ ๔๑` / BMA 2544 `ข้อ ๕๐`** — Centerline and fraction road setbacks (`3 m CL`, `6 m CL`, `0.10w`, `2.0 m`) on non-high-rise plots.
8. **Bangkok Plan `ข้อ ๔` & `ข้อ ๕๔` / Draft 4 `ข้อ ๒` vs Basement Silence** — Confirms enclosed floors (`ทุกชั้น`) count toward FAR while highlighting statutory silence on underground basements (`ใต้ดิน`).
9. **MR 33 `ข้อ ๖ (๑)–(๒)` & BMA 2544 `ข้อ ๕๒`** — Enforces minimum `30%` (residential/mixed-use) vs `10%` (commercial office/hotel) plot-level uncovered open space.
10. **BMA 2544 `ข้อ ๘๓ (๓), (๑๖)` & `ข้อ ๘๔ (๖), (๑๖), (๑๘)`** — Drives the `>= 60 m²` condo `1/unit` bracket flip and commercial/large-building parking stall counts.

---

| Rule / Bonus ID | Value & Unit | Document & Clause | Page | Exact Thai Source Quote | Match Tier | Reviewer and date | Licensed architect/engineer |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `farBase` (2013 ย.7-21) | `5.0 ratio` | Bangkok Comprehensive Plan B.E. 2556 · ข้อ ๑๔ วรรคสาม (๑) | p. 30 | `มีอัตราส่วนพื้นที่อาคารรวมต่อพื้นที่ดินไม่เกิน ๕ : ๑` | `strict` | `[ ]` | `[ ]` |
| `osrMinPercent` (2013 ย.7-21) | `6.0 % of GFA` | Bangkok Comprehensive Plan B.E. 2556 · ข้อ ๑๔ วรรคสาม (๒) | p. 30 | `มีอัตราส่วนของที่ว่างต่อพื้นที่อาคารรวมไม่น้อยกว่าร้อยละ ๖` | `strict` | `[ ]` | `[ ]` |
| `podiumParkingCountsTowardFar` / `basementParkingCountsTowardFar` (2013) | `true` default (`unverified`, `inferred`) | Bangkok Comprehensive Plan B.E. 2556 · ข้อ ๔ และ ข้อ ๕๔ | p. 2 & 78 | `“อัตราส่วนพื้นที่อาคารรวมต่อพื้นที่ดิน” หมายความว่า อัตราส่วนพื้นที่อาคารรวมทุกชั้น ของอาคารทุกหลังต่อพื้นที่ดินที่ใช้เป็นที่ตั้งอาคาร` | `unverified` (inferred default) | `[ ]` | `[ ]` |
| `farBase` (4th Draft ย.10-5) | `5.5 ratio` | Draft 4th Revision (`09_ข้อกำหนดฯ`) · Clause 15, Para 3(1) (ย.10) | p. 44 | `มีอัตราส่วนพื้นที่อาคารรวมไม่เกิน ๕.๕ : ๑` | `strict` | `[ ]` | `[ ]` |
| `osrMinPercent` (4th Draft ย.10-5) | `7.5 % of GFA` | Draft 4th Revision (`09_ข้อกำหนดฯ`) · Clause 15, Para 3(2) (ย.10) | p. 44 | `มีอัตราส่วนพื้นที่ว่างไม่น้อยกว่าร้อยละเจ็ดจุดห้า และต้องมีที่ว่างไม่ต่ำกว่าเกณฑ์ขั้นต่ำ ของที่ว่างตามกฎหมายว่าด้วยการควบคุมอาคาร` | `strict` | `[ ]` | `[ ]` |
| `farBase` (4th Draft West ย.9-26) | `5.0 ratio` | Draft 4th Revision (`09_ข้อกำหนดฯ`) · Clause 14, Para 3(1) (ย.9) | p. 40 | `ข้อ ๑๔ ที่ดินประเภท ย. ๙ ... (๑) มีอัตราส่วนพื้นที่อาคารรวมไม่เกิน ๕ : ๑` | `strict` | `[ ]` | `[ ]` |
| `osrMinPercent` (4th Draft West ย.9-26) | `8.0 % of GFA` | Draft 4th Revision (`09_ข้อกำหนดฯ`) · Clause 14, Para 3(2) (ย.9) | p. 40 | `(๒) มีอัตราส่วนพื้นที่ว่างไม่น้อยกว่าร้อยละแปด` | `strict` | `[ ]` | `[ ]` |
| `condoOver10000MinRoadWidthM` / `TransitRadiusM` (2013 ย.7) | `30.0 m` / `500 m` | Bangkok Comprehensive Plan B.E. 2556 · ข้อ ๑๔ (๑๑) | p. 27 | `ที่ตั้งอยู่ริมถนนสาธารณะที่มีขนาดเขตทางไม่น้อยกว่า ๓๐ เมตร ... ภายในระยะ ๕๐๐ เมตร จากบริเวณโดยรอบสถานีรถไฟฟ้าขนส่งมวลชน` | `strict` | `[ ]` | `[ ]` |
| `officeZoningGate` (2013 ย.7) | `1,000–10,000 m²` | Bangkok Comprehensive Plan B.E. 2556 · ข้อ ๑๔ (๑๓) | p. 27 | `สำนักงานที่มีพื้นที่ประกอบการเกิน ๓๐๐ ตารางเมตร ... ที่ตั้งอยู่ริมถนนสาธารณะที่มีขนาดเขตทาง ไม่น้อยกว่า ๑๒ เมตร หรือตั้งอยู่ภายในระยะ ๕๐๐ เมตร` | `strict` | `[ ]` | `[ ]` |
| `hotelZoningGate` (2013 ย.7) | `<= 50 / <= 80 rooms` | Bangkok Comprehensive Plan B.E. 2556 · ข้อ ๑๔ (๘) | p. 26 | `(ก) โรงแรมที่มีจำนวนห้องพักไม่เกิน ๕๐ ห้อง ... (ข) โรงแรมที่มีจำนวนห้องพักเกิน ๕๐ ห้อง แต่ไม่เกิน ๘๐ ห้อง` | `strict` | `[ ]` | `[ ]` |
| `bcaMaxFarCap` | `10.0 ratio` | MR 33 (B.E. 2535, amended No. 50 B.E. 2540) · ข้อ 5 | p. 2 | `อัตราส่วนพื้นที่อาคารรวมกันทุกชั้นของอาคารทุกหลังต่อพื้นที่ดินที่ใช้เป็นที่ตั้งอาคารไม่เกิน 10 ต่อ 1` | `strict` | `[ ]` | `[ ]` |
| `bcaOpenSpaceMinPercentGeneral` | `30 % of plot` | BMA Ordinance B.E. 2544 · ข้อ 52(1) | p. 15 | `(1) อาคารอยู่อาศัย ต้องมีที่ว่างไม่น้อยกว่า 30 ใน 100 ส่วนของพื้นที่ที่ดิน` | `strict` | `[ ]` | `[ ]` |
| `bcaOpenSpaceMinPercentHighRise` / `Condo` | `30 % of plot` | MR 33 · ข้อ 6(1) & BMA Ordinance 2544 · ข้อ 52(1) | p. 2 / 15 | `(1) อาคารที่อยู่อาศัยต้องมีที่ว่างไม่น้อยกว่าร้อยละ 30 ของพื้นที่ดินที่ใช้เป็นที่ตั้งอาคาร` | `strict` | `[ ]` | `[ ]` |
| `officeBcaOpenSpace` / `hotelBcaOpenSpace` | `10 % of plot` | MR 33 · ข้อ 6(2) | p. 2 | `(2) อาคารพาณิชย์ โรงงาน อาคารสาธารณะ และอาคารอื่นที่ไม่ได้ใช้เป็นที่อยู่อาศัยต้องมีที่ว่างไม่น้อย กว่าร้อยละ 10 ของพื้นที่ดิน` | `strict` | `[ ]` | `[ ]` |
| `highRiseHeightThresholdM` | `23.0 m` | MR 33 (B.E. 2535) · ข้อ 1 | p. 1 | `“อาคารสูง” หมายความว่า อาคารที่บุคคลอาจเข้าอยู่หรือเข้าใช้สอยได้โดยมีความสูงตั้งแต่ 23.00 เมตรขึ้นไป` | `strict` | `[ ]` | `[ ]` |
| `extraLargeGfaThresholdSqm` | `10,000 m²` | MR 33 (B.E. 2535) · ข้อ 1 | p. 1 | `“อาคารขนาดใหญ่พิเศษ” หมายความว่า อาคารที่ก่อสร้างขึ้นเพื่อใช้อาคารหรือส่วนหนึ่งส่วนใดของอาคารเป็นที่อยู่ อาศัยหรือประกอบกิจการประเภทเดียวหรือหลายประเภทโดยมีพื้นที่รวมกันทุกชั้นหรือชั้นหนึ่งชั้นใดในหลังเดียวกันตั้งแต่ 10,000 ตารางเมตรขึ้นไป` | `strict` | `[ ]` | `[ ]` |
| `highRiseUnder30000MinRoadWidthM` / `Over30000` / `MinFrontage` | `10.0 / 18.0 / 12.0 m` | MR 33 (amended No. 50 B.E. 2540) · ข้อ 2 | p. 2 | `ไม่เกิน 30,000 ตารางเมตร ต้องมีด้านหนึ่งด้านใดของที่ดินนั้นยาวไม่น้อยกว่า 12.00 เมตร ติดถนนสาธารณะที่มีเขตทางกว้างไม่น้อยกว่า 10.00 เมตร ... มากกว่า 30,000 ตารางเมตร ... 18.00 เมตร` | `strict` | `[ ]` | `[ ]` |
| `highRisePerimeterFireRoadM` | `6.0 m` | MR 33 (amended No. 50 B.E. 2540) · ข้อ 3 | p. 2 | `ผิวการจราจรกว้างไม่น้อยกว่า 6.00 เมตร ที่ ปราศจากสิ่งปกคลุมโดยรอบอาคาร` | `strict` | `[ ]` | `[ ]` |
| `highRiseAllSidesSetbackM` | `6.0 m` | MR 33 (amended No. 50 B.E. 2540) · ข้อ 4 | p. 2 | `ต้องห่างจากเขตที่ดินของผู้อื่นหรือถนนสาธารณะไม่น้อยกว่า 6.00 เมตร` | `strict` | `[ ]` | `[ ]` |
| `roadSetbackUnder6mRoadLowM` / `Under10m` / `10to20m` / `Over20m` | `3m CL` / `6m CL` / `0.1w` / `2m` | MR 55 (B.E. 2543) · ข้อ 41 / BMA 2544 · ข้อ 50 | p. 9 | `ความกว้างน้อยกว่า 6 เมตร ให้ร่นแนวอาคารห่างจาก กึ่งกลางถนนสาธารณะอย่างน้อย 3 เมตร ... (1) น้อยกว่า 10 เมตร ... 6 เมตร (2) ตั้งแต่ 10 เมตรขึ้นไป แต่ไม่เกิน 20 เมตร ... อย่างน้อย 1 ใน 10 (3) เกิน 20 เมตร ... 2 เมตร` | `strict` | `[ ]` | `[ ]` |
| `heightPlaneSlopeFactor` | `2.0 ratio` | MR 55 (B.E. 2543) · ข้อ 44 | p. 9 | `ความสูงของอาคารไม่ว่าจากจุดหนึ่งจุดใด ต้องไม่เกินสองเท่าของระยะราบ วัดจากจุดนั้นไปตั้งฉากกับแนว เขตด้านตรงข้ามของถนนสาธารณะ` | `strict` | `[ ]` | `[ ]` |
| `unequalFlankingMaxDistanceM` | `60.0 m` | MR 55 (B.E. 2543) · ข้อ 45 | p. 10 | `ถนนสาธารณะสองสายขนาดไม่เท่ากันขนาบอยู่เมื่อระยะระหว่างถนนสาธารณะ สองสายนั้นไม่เกิน 60 เมตร และส่วนกว้างของอาคารตามแนวถนนสาธารณะที่กว้างกว่าไม่เกิน 60 เมตร` | `strict` | `[ ]` | `[ ]` |
| `cornerUnequalRoadMaxNarrowLengthM` | `60.0 m` | MR 55 (B.E. 2543) · ข้อ 46 | p. 10 | `มุมถนนสาธารณะสองสายขนาดไม่เท่ากัน ... ความยาวของอาคารตามแนวถนนสาธารณะที่แคบกว่าต้องไม่เกิน 60 เมตร` | `strict` | `[ ]` | `[ ]` |
| `neighbourSetbackUpTo9mM` / `9to23mM` | `2.0 m` / `3.0 m` | MR 55 (B.E. 2543) · ข้อ 50(1),(2) / BMA 2544 · ข้อ 54 | p. 11 | `(1) อาคารที่มีความสูงไม่เกิน 9 เมตร ... ไม่น้อยกว่า 2 เมตร (2) อาคารที่มีความสูงเกิน 9 เมตร แต่ไม่ถึง 23 เมตร ... ไม่น้อยกว่า 3 เมตร` | `strict` | `[ ]` | `[ ]` |
| `bonusCombinedTotalCapPercent` (2013) | `20 % of base FAR` | Bangkok Comprehensive Plan B.E. 2556 · ข้อ ๕๗ | p. 79 | `ข้อ ๕๗ การเพิ่มอัตราส่วนพื้นที่อาคารรวมต่อพื้นที่ดินตามข้อ ๕๑ ถึงข้อ ๕๖ ให้มีอัตราส่วนพื้นที่อาคารรวมต่อพื้นที่ดินรวมกันเพิ่มได้ไม่เกินร้อยละยี่สิบ` | `strict` | `[ ]` | `[ ]` |
| `bonusPublicBenefitCapPercent` / `CombinedCap` (4th Draft) | `20%` / `25%` | Draft 4th Revision (`09_ข้อกำหนดฯ`) · Clauses 85 & 95 | pp. 111, 113 | `ข้อ ๘๕ ... เพิ่มได้ไม่เกินร้อยละยี่สิบ` / `ข้อ ๙๕ ... รวมกันเพิ่มได้ไม่เกินร้อยละยี่สิบห้า` | `strict` | `[ ]` | `[ ]` |
| `tod_transit_500m` (4th Draft) | `+20 %` (within 500 m) | Draft 4th Revision (`09_ข้อกำหนดฯ`) · Clause 73 | p. 108 | `ข้อ ๗๓ มาตรการเพิ่มอัตราส่วนพื้นที่อาคารรวม กรณีการพัฒนาพื้นที่บริเวณเปลี่ยนถ่ายการสัญจรของระบบรถไฟฟ้าขนส่งมวลชน` | `strict` | `[ ]` | `[ ]` |
| `officeParkingSqmPerSpace` | `60 m² / space` | BMA Ordinance B.E. 2544 · ข้อ 84(6) | p. 28 | `(6) สำนักงาน ให้มีที่จอดรถ 1 คันต่อพื้นที่อาคาร 60 ตารางเมตร` | `strict` | `[ ]` | `[ ]` |
| `parkingUnitThresholdSqm` / `LargeBuildingRatio` | `60 m²` / `120 m²` | BMA Ordinance B.E. 2544 · ข้อ 83(3),(16) & 84(3),(16) | pp. 27–28 | `(3) อาคารอยู่อาศัยรวมหรืออาคารชุด ที่มีพื้นที่ห้องชุดแต่ละห้องชุดตั้งแต่ 60 ตารางเมตรขึ้นไป` / `(16) อาคารขนาดใหญ่ ให้มีที่จอดรถ 1 คันต่อพื้นที่อาคาร 120 ตารางเมตร` | `strict` | `[ ]` | `[ ]` |
| `minResidential/Office/RetailFloorToFloorM` | `2.60 / 3.00 / 3.50 m` | MR 55 (B.E. 2543) · ข้อ 22 | p. 5 | `ต้องมีความสูงของชั้นไม่น้อยกว่าระยะที่กำหนดไว้ดังต่อไปนี้ (1) อาคารพักอาศัย ... 2.60 เมตร ... (3) อาคารสำนักงาน ... 3.00 เมตร ... (5) อาคารพาณิชย์ ... 3.50 เมตร` | `strict` | `[ ]` | `[ ]` |
| `minCarStallWidthM` / `minCarStallLengthM` | `2.40 m x 5.00 m` | BMA Ordinance B.E. 2544 · ข้อ 86(1) | p. 29 | `(1) ความกว้างไม่น้อยกว่า 2.40 เมตร ความยาวไม่น้อยกว่า 5 เมตร` | `strict` | `[ ]` | `[ ]` |
