# Submission Mapping Checklist (`SUBMISSION_CHECKLIST.md`)

Maps the seven required submission deliverables to verified repository artifacts or explicit owner-only placeholders (`TODO`). Nothing in this file invents or summarizes unprinted private sessions or personal details.

| # | Required Submission Part | Repository Artifact / Action | Status |
| :--- | :--- | :--- | :--- |
| 1 | **Live Link** | `https://bangkok-plot-feasibility-seven.vercel.app` (verified HTTP 200 signed out via [scripts/smoke-live.mjs](../scripts/smoke-live.mjs)) | Ready |
| 2 | **Repository** | `https://github.com/P1Manav/bangkok-plot-feasibility` (`master` branch + green GitHub Actions `CI` workflow) | Ready |
| 3 | **One-Pager** | [docs/ONE_PAGER.md](ONE_PAGER.md) (`<= 450` words, four required headings + live link) | Ready |
| 4 | **Raw AI Transcripts (starting from MCP session)** | `TODO — Owner must attach raw exported conversation transcripts starting from the initial MCP session` | TODO (Owner) |
| 5 | **Setup Answers** | `TODO — Owner must complete toolchain/environment setup responses` | TODO (Owner) |
| 6 | **Best Project** | `TODO — Owner selection & brief explanation of standout project` | TODO (Owner) |
| 7 | **About** | `TODO — Owner bio, background, and links` | TODO (Owner) |

---

## Draft Note: What the AI Missed and How It Was Caught

*(Derived strictly from recorded entries in [docs/AI_MISSES.md](AI_MISSES.md) and verified code/script checks.)*

1. **Zoning Color & OSR Denominator Mistakes:** Secondary web summaries mislabeled Bangkok Zone `ย.7` as Brown instead of **Orange (`สีส้ม`)**, and initial logic treated OSR as `% of plot area`. Reading `mr56-bma-full.pdf` (`ข้อ ๔`, `ข้อ ๑๓–๑๔`) and Draft 4 (`ข้อ ๒`) verbatim proved Orange classification and proved OSR divides uncovered land by **Total Floor Area (GFA)**, separate from Bangkok's `30%` / `10%` plot open-space floor (`BMA 2544 ข้อ 52` / `MR 33 ข้อ 6`).
2. **Draft 4 East/West Split & Bonus Eligibility:** Assuming `ย.7` carried across uniformly missed that Draft 4 splits Phra Khanong along Sukhumvit Rd into `ย.10-5` (east, FAR `5.5`) and `ย.9-26` (west, FAR `5.0`), while Royal Gazette `2013` Clauses `53–54` restrict public-plaza / park-and-ride bonuses strictly to excluded zones or named stations (`draft4_09_regulations.txt`, `mr56-bma-full.txt`).
3. **Geometry Bugs Caught by Independent Fuzzing (`320` Plots):** Initial envelope logic stepped setbacks per floor (`2 m` / `3 m`) while the checklist demanded whole-building bands (`1,178` per-edge fuzz failures), and unconstrained width exemptions allowed chain-exemptions along corners (`162` height-plane breaches). Independent polygon checks reduced both breach counts to **`0`**.
4. **Source Encoding, Missing Tone Marks, and Stale Road Estimates:** `verify-quotes` initially allowed tone-mark stripping across `84` rules (hiding wrong `MR 55 Clause 33` citations on Draft 4 `bcaOpenSpaceMinPercentGeneral` and `19` misspelled `thaiExcerpt` strings per pack). Adding lossless ASA PDF glyph decoding (`\uF701–\uF714` and ASA font tone codes) + clause-owner checks fixed all citations to `0` lenient fallbacks. Similarly, ingesting official BMA `ROAD_BMA` GIS data calibrated fallback estimators (`114` ground-truth segments) and revealed that facade-to-facade building spans overestimate narrow sub-soi ROWs (`MAE 6.35 m`) compared with cadastral widths.
