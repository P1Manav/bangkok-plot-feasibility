# Phase 0 Research: Bangkok Zoning & Building Control Regulations

## 1. Local Tooling & Translation Pipeline
- **PDF extraction:** `PyMuPDF` (`pymupdf`) extracted clean Thai UTF-8 text from official Royal Gazette and BMA/ASA PDFs (`pdftotext` and `tesseract` were not installed on `PATH`; `PyMuPDF` succeeded with zero OCR fallback needed for the Royal Gazette and 4th Draft PDFs, though older ASA PDFs for MR 55 / MR 33 / BMA 2544 had custom tone-mark glyph offsets that were cross-checked directly).
- **Local Ollama models detected:** `qwen2.5:7b`, `qwen2.5-coder:14b`, `qwen2.5-coder:7b`, `gemma3:4b`, `qwen2.5:7b-instruct-q4_K_M`, `llama3.1:8b-instruct-q4_K_M`.
- **Translation workflow:** `qwen2.5:7b` generated draft English translations of the primary Thai legal clauses offline. All machine outputs were initially flagged `unverified` and manually cross-checked word-by-word against the Thai source texts (catching several proper-noun and legal-term translation errors documented in [AI_MISSES.md](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/docs/AI_MISSES.md)).

## 2. Primary Sources Consulted
1. **Bangkok Comprehensive Plan B.E. 2556 (2013)** — Ministerial Regulation (`กฎกระทรวงให้ใช้บังคับผังเมืองรวมกรุงเทพมหานคร พ.ศ. ๒๕๕๖`), Royal Gazette Vol. 130, Part 41 Kor, 16 May B.E. 2556 (`mr56-bma-full.pdf` via ASA: https://download.asa.or.th/03media/04law/cpa/mr56-bma-full.pdf).
2. **Draft 4th Revision of the Bangkok Comprehensive Plan** — Official 15-day Public Posting (`ร่างข้อบัญญัติกรุงเทพมหานคร เรื่อง การใช้บังคับผังเมืองรวมกรุงเทพมหานคร พ.ศ. .... (ปรับปรุงครั้งที่ 4)`), Department of City Planning and Urban Development (CPUD / BMA), `plan4bangkok.com`:
   - `09_ข้อกำหนดการใช้ประโยชน์ที่ดิน.pdf` (116 pages, land use regulations)
   - `11_รายการประกอบแผนผังแสดงการใช้ประโยชน์ที่ดินตามที่ได้จำแนกประเภท.pdf` (125 pages, zone boundaries)
   - `22_ตารางสรุปข้อกำหนด.pdf` (summary matrix)
   - Land-use seminar deck (`กลุ่มย่อยที่ 1 : การใช้ประโยชน์ที่ดินฯ`)
3. **Building Control Act B.E. 2522 — Ministerial Regulation No. 55 (B.E. 2543)**, updated through Ministerial Regulation No. 68 (B.E. 2563) (`mr43-55-upd68.pdf` via ASA: https://download.asa.or.th/03media/04law/cba/mr/mr43-55-upd68.pdf).
4. **Building Control Act B.E. 2522 — Ministerial Regulation No. 33 (B.E. 2535)** (High-Rise & Extra-Large Buildings), updated through Ministerial Regulation No. 69 (B.E. 2564) (`mr35-33-upd69.pdf` via ASA: https://download.asa.or.th/03media/04law/cba/mr/mr35-33-upd69.pdf).
5. **BMA Building Control Ordinance B.E. 2544** (`ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. ๒๕๔๔`, `bb44-03.pdf` via ASA: https://download.asa.or.th/03media/04law/cba/bb/bb44-03.pdf).
6. **Condominium Act B.E. 2522** (amended B.E. 2551) — verified for unit vs. common-property boundary definitions (`อ.ช. 2` land-office title area vs. Building Control Act GFA).

## 3. Selected Sub-Zone & Study District (5-Line Justification)
- **2013 Sub-zone:** **`ย.7-21`** (Orange Zone `ย.7`, Medium-Density Residential), Phra Khanong District, Bangkok.
- **4th Draft Mapping:** **`ย.10-5`** (east of Sukhumvit Rd, BTS Bang Chak – Punnawithi) / `ย.9-26` (west of Sukhumvit Rd). We center the study corridor on the **Sukhumvit Road East Side from Soi Sukhumvit 81 to Soi Sukhumvit 101/1 (BTS Bang Chak to BTS Punnawithi)**, which sits cleanly inside `ย.7-21` (2013) and `ย.10-5` (4th Draft).
- **Justification:**
  1. Both 2013 (`ย.7-21`, pp. 55) and 4th Draft (`ย.10-5`, pp. 54–55) publish explicit, street-and-canal-anchored boundaries in primary documents.
  2. The corridor pairs a major `30–40 m` arterial (Sukhumvit Rd with BTS Skytrain) against dense `6–10 m` residential sois (Soi 93, 95, 97/1, 99, 101), letting users test dramatic live transitions across the `23 m` and `10,000 m²` road-width gates.
  3. Switching from 2013 (`ย.7`: FAR `5.0`, OSR `6.0%`) to 4th Draft (`ย.10`: FAR `5.5`, OSR `7.5%`, +20% TOD bonus, 40% tree-planting rule) creates clear, measurable rule deltas.
  4. Real-world condominium context along BTS Bang Chak–Punnawithi includes both low-rise soi condos (`<= 23 m`, `< 10,000 m²`) and high-rise Sukhumvit towers.
  5. Falling back to this verified Orange sub-zone avoids multi-zone ambiguity while modeling one Bangkok zone thoroughly.

## 4. Resolved Regulatory Findings (a–g)

### (a) FAR, OSR, and the Exact Definition of OSR
- **FAR (อัตราส่วนพื้นที่อาคารรวมต่อพื้นที่ดิน):** `Total Floor Area of all floors of all buildings / Plot Area`.
  - 2013 `ย.7` (`ข้อ ๑๔`, p. 30): Max **5.0 : 1**.
  - 4th Draft `ย.10` (`ข้อ ๑๕`, p. 44): Max **5.5 : 1** (`ย.9` = **5.0 : 1**, p. 40).
  - National high-rise cap (`MR 33 ข้อ 5`): Max **10.0 : 1** across all zones.
- **OSR (อัตราส่วนของที่ว่างต่อพื้นที่อาคารรวม):** Confirmed **against Total Floor Area (GFA), NOT plot area**:
  - `MR 56 ข้อ ๔` (p. 2): *"อัตราส่วนของที่ว่างอันปราศจากสิ่งปกคลุมของพื้นที่ดินที่ใช้เป็นที่ตั้งอาคารต่อพื้นที่อาคารรวมทุกชั้นของอาคารทุกหลัง"* (`Open uncovered ground area / Total Floor Area`). Same wording in Draft 4 `ข้อ ๒` (p. 2).
  - 2013 `ย.7` (`ข้อ ๑๔(๒)`, p. 30): Min **6.0%** of Total Floor Area, with **>= 50%** of that open space permeable for tree planting.
  - 4th Draft `ย.10` (`ข้อ ๑๕(๒)`, p. 44): Min **7.5%** of Total Floor Area (`ย.9` = **8.0%**), **>= 50%** permeable, and **>= 40%** tree-planting area (at least 50% on ground for large/extra-large buildings; remainder allowed on roof at `2x` or green wall at `3x` equivalent area).
- **Building Control Act Minimum Open Space Floor (critical interaction):**
  - Both 2013 `ข้อ ๑๔(๒)` and Draft 4 `ข้อ ๑๕(๒)` explicitly state open space must **also** not fall below the Building Control Act minimum:
  - `MR 55 ข้อ 33(1)` (general residential `< 23 m`, `< 10,000 m²`): **>= 30%** of the largest floor area.
  - `MR 33 ข้อ 6(1)` (high-rise `>= 23 m` or extra-large `>= 10,000 m²` residential): **>= 30% of the land plot area**.
  - `BMA Ordinance 2544 ข้อ 52(1)` (Bangkok local residential): **>= 30% of the land plot area**.
  - *Math check:* At FAR `5.0` and OSR `6.0%`, `6.0% * 5.0 = 30.0%` of plot area! Under 4th Draft `ย.10` at FAR `5.5` and OSR `7.5%`, `7.5% * 5.5 = 41.25%` of plot area — OSR becomes stricter than the 30% plot floor.

### (b) What Counts Toward FAR
- Under `MR 56 ข้อ ๔` ("พื้นที่อาคารรวมทุกชั้นของอาคารทุกหลัง") and Building Control Act floor area definitions (`MR 55` / `MR 33`), **all enclosed floors count toward FAR**, including:
  - Residential units, corridors, lobbies, stair/elevator shafts, mechanical rooms.
  - **Balconies / verandas** (`ระเบียง / เฉลียง`) — explicitly included in building floor area under Building Control regulations.
  - **Enclosed parking structures & basement floors** (`ชั้นใต้ดิน / อาคารจอดรถ`) — counted toward FAR unless specifically exempted by statute (only **bonus public transit parking** under 2013 `ข้อ ๕๔` / Draft 4 `ข้อ ๗๙` is explicitly exempted from FAR and OSR!).
  - **Uncovered surface parking** on grade does NOT count toward FAR (no roof covering), and can count toward general `ที่ว่าง` under `MR 33 ข้อ 1` (`ที่จอดรถที่อยู่ภายนอกอาคาร`), though NOT toward the 50% permeable/planted OSR requirement.
- Note contrast with **Condominium Act B.E. 2522**: Title-deed (`อ.ช. 2`) unit area excludes exterior structural walls and common corridors/shafts, whereas Building Control GFA / FAR measures to the outer perimeter of walls/beams and includes common areas.

### (c) Setbacks by Height Band & Edge Role
- **Road-facing edges (general buildings `< 23 m` & `< 10,000 m²` — `MR 55 ข้อ 41` & `BMA 2544 ข้อ 50`):**
  - Road width `< 6 m` (and height `<= 8 m`, `<= 2` floors): `>= 3.0 m` from **road centerline** (`max(0, 3.0 - w/2)` from plot boundary).
  - Road width `< 10 m` (height `> 8 m` or `> 2` floors, or commercial/shophouse/public): `>= 6.0 m` from **road centerline** (`max(0, 6.0 - w/2)` from plot boundary).
  - Road width `10 m` to `20 m`: `>= 0.10 * w` from **road boundary**.
  - Road width `> 20 m`: `>= 2.0 m` from **road boundary**.
- **Neighbour-facing edges (general buildings `< 23 m` & `< 10,000 m²` — `MR 55 ข้อ 50` & `BMA 2544 ข้อ 54–55`):**
  - Height `<= 9 m` (with windows/openings/balconies): `>= 2.0 m` from property line.
  - Height `> 9 m` and `< 23 m` (with windows/openings/balconies): `>= 3.0 m` from property line.
  - Blank wall option (`MR 55 ข้อ 50` & `BMA 2544 ข้อ 55`): National `MR 55` allows `>= 0.50 m` (or `0 m` up to `15 m` height with written neighbour consent + `1.8 m` parapet), **but in Bangkok**, `BMA 2544 ข้อ 55` mandates `>= 1.0 m` open space around buildings `<= 15 m` and `>= 2.0 m` around buildings `> 15 m` (except houses `<= 300 m²`). For condominiums with habitable windows/balconies, `2.0 m` (`<= 9 m`) and `3.0 m` (`9–23 m`) govern.
- **High-Rise (`>= 23 m`) or Extra-Large (`>= 10,000 m²`) (`MR 33 ข้อ 3 & ข้อ 4`):**
  - **ALL edges (both road AND neighbour):** Outermost boundary above and below ground (excluding foundations) must be **`>= 6.00 m`** from property lines and public roads (`ข้อ 4`), AND an uncovered perimeter fire road with traffic surface **`>= 6.00 m`** must surround the building (`ข้อ 3`).

### (d) Height-Plane Formula & Corner / Unequal-Road Clauses
- **Base Height Plane (`MR 55 ข้อ 44`):** At any point on the building, height `h <= 2 × d_opposite`, where `d_opposite` is the shortest horizontal perpendicular distance from that point to the **opposite boundary of the nearest public road** (`d_opposite = d_from_road_edge + road_width`). Equivalently, at slice elevation `h`, the building must set back from the road edge by at least `max(0, h / 2 - w)`.
  - Roof mechanical structures/tanks/building-act ancillary structures are excluded from `h` (`MR 55 ข้อ 44` para 3, added by `MR 68 B.E. 2563`).
- **Two Unequal Flanking Roads (`MR 55 ข้อ 45`):** If a single building sits between two unequal public roads separated by `<= 60 m` AND the building width along the wider road is `<= 60 m`, `h` at any point may be measured using `2 ×` perpendicular distance to the **opposite boundary of the wider road**.
- **Corner of Two Unequal Roads (`MR 55 ข้อ 46`):** For a single building at the corner of two unequal public roads, `h` at any point may be measured using `2 ×` perpendicular distance to the **opposite boundary of the wider road**, provided the building length along the **narrower road is `<= 60 m`** (or `<= 15 m` for rowhouses/shophouses).

### (e) Road-Width Gates
1. **High-Rise (`>= 23 m`) or Extra-Large (`>= 10,000 m²`) Access Gate (`MR 33 ข้อ 2`):**
   - Total GFA `<= 30,000 m²`: Needs `>= 12.0 m` frontage on a public road **`>= 10.0 m`** wide (continuous to another `>= 10.0 m` road) + `>= 12.0 m` clear access to building.
   - Total GFA `> 30,000 m²`: Needs `>= 12.0 m` frontage on a public road **`>= 18.0 m`** wide + `>= 12.0 m` clear access.
   - *Consequence:* On a road `< 10 m` wide (e.g. a `6 m` or `8 m` Sukhumvit soi), a building is **strictly capped below `23 m` height AND below `10,000 m²` GFA**!
2. **Fire Perimeter Gate (`MR 33 ข้อ 3`):** High-rise / extra-large buildings require a `6.0 m` unobstructed perimeter fire road around the building.
3. **Comprehensive Plan `ย.7` / `ย.10` Condo Size Gate (`MR 56 ข้อ ๑๔(๑๑)` / `Draft 4 ข้อ ๑๕(๑๒)`):**
   - Multi-family residential (`อาคารอยู่อาศัยรวม`) with GFA **`> 10,000 m²`** is **PROHIBITED** unless the plot fronts a public road **`>= 30 m`** wide **OR** lies within **`500 m`** of a BTS/MRT station (or `800 m` of an interchange station in Draft 4).

### (f) Bonus FAR Cases and Caps
- **2013 Plan (`MR 56 ข้อ ๕๑–๕๗`, pp. 77–79):**
  - Combined cap across all bonuses: **`+20%`** (`ข้อ ๕๗`).
  - Applicable to condos in `ย.7`:
    - `ข้อ ๕๒`: Below-market / low-income housing (`+20%` max, `<= 4x` affordable area; price/income `>= 20%` below avg).
    - `ข้อ ๕๕`: On-site stormwater retention (`+5%` at `>= 1 m³ / 50 m²` plot area, proportional up to `+20%`).
    - `ข้อ ๕๖`: Green / energy-saving building certified by Thai Green Building Institute (`TREES` Tier 1 `+5%`, Tier 2 `+10%`, Tier 3 `+15%`, Tier 4 `+20%`).
  - *Not applicable in `ย.7` / condo caveat:* `ข้อ ๕๓` (public open space) is restricted to `ย.8–ย.10` & `พ.2–พ.5` and `อาคารสาธารณะ`; `ข้อ ๕๔` (transit public parking within 500 m of On Nut/Udom Suk/Bearing etc.) is restricted to `อาคารสาธารณะ` (Bang Chak / Punnawithi are also not on the 2013 Clause 54 station list, though On Nut is).
- **4th Revision Draft (`ข้อ ๗๒–๘๖, ๙๕`, pp. 108–114):**
  - **NEW `ข้อ ๗๓` TOD Bonus:** **`+20%`** automatic FAR bonus for `ย.1–ย.10` within `500 m` of a BTS/MRT station (or `800 m` of an interchange)!
  - **Expanded Public-Benefit Cases (`ข้อ ๗๔ (1)–(10)`):** Adds childcare/eldercare day-care (`ข้อ ๗๖`, specifically for condos & offices), riverside parks, transit hub facilities, sidewalk widening, connecting public road. Combined cap for Clause 74(1)–(10) = **`+20%`** (`ข้อ ๘๕`).
  - **Overall Combined Cap (`ข้อ ๙๕`):** TOD (`ข้อ ๗๓`) + Public-benefit (`ข้อ ๗๔`) + TDR (`ข้อ ๙๓`) combined cannot exceed **`+25%`**.

### (g) Parking Minimums for Condos
- **`BMA Ordinance 2544 ข้อ 83(3), 83(16), 84(3), 84(16)` (pp. 27–28):**
  - If individual condo units are **`>= 60 m²`**: **`1 car space per unit`** (`ข้อ 83(3)` + `ข้อ 84(3)`).
  - If the building qualifies as a **Large Building** (`อาคารขนาดใหญ่`: total GFA `> 2,000 m²`, OR height `>= 15 m` & GFA `> 1,000 m²` per `BMA 2544 ข้อ 4`): **`1 car space per 120 m²` of building area** (`ข้อ 84(16)`), or sum of use-type minimums, **whichever is greater** (`ข้อ 85`).
  - *Implication:* For typical Bangkok `< 60 m²` units, the binding statutory minimum is **`ceil(GFA / 120)`** spaces (or `max(units >= 60 m², ceil(GFA / 120))`). Standard perpendicular bay size = `2.40 m × 5.00 m` (`ข้อ 86(1)`).
  - *(Note: Draft 4 `ข้อ ๘๖` introduces up to 25% parking reduction near listed inner-CBD stations, which does NOT include Bang Chak / Punnawithi.)*

## 5. Contradictions & Open Questions
1. **National `MR 55 ข้อ 33(1)` vs. Bangkok `BMA 2544 ข้อ 52(1)` open space denominator:** `MR 55` uses `30%` of the largest single floor area; `BMA 2544` and `MR 33` use `30%` of plot area. We enforce Bangkok's stricter `30% of plot area` rule alongside the zoning `OSR% * GFA` rule.
2. **`อาคารสาธารณะ` status of condos for Bonus Clauses 53/54:** Under Building Control Act definitions, a private residential condo is NOT an `อาคารสาธารณะ` (public building) unless it includes qualifying public commercial ground-floor/open-access uses. We therefore disable Clause 53/54 for pure residential condos and document this in [ASSUMPTIONS.md](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/docs/ASSUMPTIONS.md).
3. **4th Revision Draft legal status:** Committee approved the draft on **9 April 2026**, followed by a 90-day public posting period, with targeted enactment around **2027**. The 2013 Comprehensive Plan (`ย.7-21`) remains the enacted default; `plan4thDraft.json` (`ย.10-5` East, FAR `5.5` / OSR `7.5%`) and `plan4thDraftWest.json` (`ย.9-26` West, FAR `5.0` / OSR `8.0%`) are surfaced as a dated draft scenario.
4. **Right-of-Way (`เขตทาง`) vs. OSM carriageway width:** Statutory road widths are legal right-of-way (boundary-to-boundary), whereas OSM often maps carriageway widths or omits `width` tags; Phase 3 estimates corridor widths between facing buildings plus curated corridor ROW overrides and flags every non-tag width as `estimated` in the Edge Editor.

## 6. Known Corridor Landmark Towers & Enriched Site Sources (Phase 3)
Tagged heights in `public/data/site.geojson` (`8,337` total features merging OSM + Overture Maps release `2026-11-18.0`):
- **Phra Viriyamongkol Chedi / Wat Dhammamongkol (`way/332038842`):** `94.8 m` (`height` tag, `osm_height`)
- **Ideo Verve Sukhumvit (`way/156496247`):** `90.0 m` (`30` levels, `levels_x_3m`)
- **Ideo Mobi Sukhumvit (`rel/7342575`):** `69.0 m` (`23` levels, `levels_x_3m`)
- **Garden Tower (`way/318042417`):** `66.0 m` (`22` levels, `levels_x_3m`)
- **The President Sukhumvit (`way/328740942`):** `60.0 m` (`20` levels, `levels_x_3m`)
- **Mayfair Place Sukhumvit 50 (`overture` / OSM):** `51.0 m` (`17` floors, `levels_x_3m` / `overture_floors_x_3m`)
- **Fair Tower (`way` / Overture):** `36.0 m` (`12` floors)
- **Grand City (`way/332038801`):** `33.0 m` (`11` levels, `levels_x_3m`)
- **The Next Garden Suites (`rel/7198362`), X2 Vibe Bangkok Sukhumvit (`rel/7507583`), Tree Condo (`way/332038807`):** `24.0 m` (`8` levels, `levels_x_3m`)
- Remaining `8,253` untagged buildings use `heuristic_estimated` (footprint area, distance to Sukhumvit/BTS, landuse, deterministic variation) rather than a flat `9 m` default.
