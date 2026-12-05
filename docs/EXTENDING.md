# Extending the Bangkok Plot Feasibility Tool (`EXTENDING.md`)

This guide shows how to add a new Bangkok zone, a new setback/height rule, or a new building type in minutes without rewriting the core UI or Web Worker.

---

## 1. Adding a New Zone (e.g. Brown `ย.8-20` or Commercial `พ.3-32`)

1. **Create or duplicate a rules pack** in `rules/` (e.g., `rules/plan2013_p3.json`), conforming to [schema.json](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/rules/schema.json):
   - Update `zone.code`, `zone.category`, `zone.colorName`, `zone.colorHex`, `zone.boundarySummary`, and `zone.source`.
   - Update `rules.farBase.value` (e.g., `6.0` for `ย.8`, `7.0` for `พ.3`), `rules.osrMinPercent.value` (`5.0` for `ย.8`, `4.5` for `พ.3`), and road-width gates (`condoOver10000MinRoadWidthM` / `5,000 m²` commercial threshold).
   - Every rule entry **must** include `value`, `unit`, `source: { document, clause, urlOrPage }`, and `status: "verified" | "unverified"`.
2. **Add the zone boundary polygon** to `public/data/zone.geojson` (either by extending `scripts/prep-site.ts` or appending a GeoJSON `Feature` with `properties.packId`).
3. **Register the pack** in `RULES_PACKS` inside [useAppStore.ts](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/src/store/useAppStore.ts) and add a button in [HeaderBar.tsx](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/src/components/HeaderBar.tsx).
4. **Validate schema & tests:** Run `npm test` and validate against `rules/schema.json`.

---

## 2. Adding a New Setback or Envelope Rule

All spatial setbacks and height-plane rules live in two pure, DOM-free functions inside [envelope.ts](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/src/engine/envelope.ts):

1. **Add the rule parameter** to `rules/schema.json`, `rules/*.json`, and `RulesPack['rules']` in [types.ts](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/src/engine/types.ts).
2. **Apply the geometric cut:**
   - For an edge-distance setback (e.g., a canal/waterway setback under `MR 55 Clause 42`), add a clause inside `applySetbacksAtHeight()` in [envelope.ts](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/src/engine/envelope.ts) using `makeEdgeCapsuleUtm(edge.startUtm, edge.endUtm, setbackM)` and `differenceUtm(...)`.
   - For a sloped/elevation-dependent cut (like a daylight plane), add a half-space subtraction inside `applyHeightPlaneAtHeight()` using `makeInwardHalfSpaceStripUtm(...)`.
3. **Attach provenance & checklist check:**
   - Add a `ConstraintAttribution` entry in `ghostLayers` ([envelope.ts](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/src/engine/envelope.ts)) so toggling the Ghost Layer surfaces the new rule, and add a pass/fail check inside `buildChecklist()` in [concepts.ts](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/src/engine/concepts.ts).
4. **Add a Vitest fixture** in [engine.test.ts](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/tests/engine.test.ts) verifying all invariants (`envelope inside plot`, `design inside envelope`, `sum(floors) === GFA`).

---

## 3. Adding a New Building Type (e.g. Office `สำนักงาน` or Hotel `โรงแรม`)

1. **Add a `BuildingTypeConfig` entry** to `buildingTypes` in `rules/plan2013.json` and `rules/plan4thDraft.json`:
   ```json
   {
     "id": "office",
     "label": "Office Building (อาคารสำนักงาน)",
     "thaiLegalTerm": "สำนักงาน",
     "farApplies": true,
     "osrApplies": true,
     "floorToFloorMeters": {
       "id": "officeFloorToFloorM",
       "label": "Typical Office Floor-to-Floor Height",
       "value": 3.8,
       "unit": "m",
       "source": { "document": "Design Assumption", "clause": "Typical Grade-A Office", "urlOrPage": "docs/ASSUMPTIONS.md" },
       "status": "unverified"
     }
   }
   ```
2. **Update type-specific gates & parking** in [rulesResolver.ts](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/src/engine/rulesResolver.ts) and `buildChecklist()` in [concepts.ts](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/src/engine/concepts.ts):
   - Office in `ย.7`: `> 1,000 m²` to `<= 10,000 m²` requires `>= 16 m` road or `<= 500 m` BTS (`MR 56 ข้อ ๑๔(๑๓)`), and parking is `1 space per 60 m²` (`BMA 2544 ข้อ 84(6)`).
   - Office/Public Building (`อาคารสาธารณะ`) unlocks `MR 56 ข้อ ๕๓` (public plaza) and `ข้อ ๕๔` (transit park-and-ride) bonuses where eligible.
3. **Expose the option** in the `<select aria-label="Building type">` inside [HeaderBar.tsx](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/src/components/HeaderBar.tsx).
