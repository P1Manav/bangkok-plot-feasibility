# Extending the Bangkok Plot Feasibility Tool (`EXTENDING.md`)

This guide gives worked `< 10-minute` examples for adding a new Bangkok zoning sub-zone, setback/height rule, or building type without rewriting the core UI or Comlink worker.

---

## Example 1: Adding a New Sub-Zone (`< 10 min`) — Commercial `พ.3-32` or Brown `ย.8-20`

1. **Duplicate and edit a rules pack** in `rules/` (for example copy [plan2013.json](../rules/plan2013.json) to `rules/plan2013_y8.json`):
   - Validate against [schema.json](../rules/schema.json).
   - Set `packId`, `zone.code` (`"ย.8-20"`), `zone.colorHex` (`"#854d0e"`), `rules.farBase.value` (`6.0`), and `rules.osrMinPercent.value` (`5.0`).
   - Attach `{ "document", "clause", "urlOrPage" }` and `"status": "verified" | "unverified"` to every field.
2. **Add the polygon** to [public/data/zone.geojson](../public/data/zone.geojson) with `properties.packId` and `properties.subZonePackId` pointing to your new `packId`.
3. **Register it cleanly** in `RULES_PACKS` inside [useAppStore.ts](../src/store/useAppStore.ts) and map it in `checkZoneContainment()` inside [rulesResolver.ts](../src/engine/rulesResolver.ts).
4. **Verify:** Run `npm test` — `assertEngineInvariants()` validates containment and FAR ceilings automatically.

---

## Example 2: Adding a New Setback or Waterway Rule (`< 10 min`) — e.g. Canal Setback `MR 55 Cl. 42`

All geometric boundary cuts live purely inside [envelope.ts](../src/engine/envelope.ts):

1. **Add the role & distance rule** to `PlotEdgeInput` (`src/engine/types.ts`) and `RulesPack['rules']` (`rules/schema.json`, `rules/*.json`).
2. **Subtract its capsule** inside `applyUniformSetbacks()` (`src/engine/envelope.ts`):
   ```ts
   if (edge.role === 'canal') {
     const canalSetback = 6.0; // MR 55 Cl. 42
     current = differenceUtm(current, makeEdgeCapsuleUtm(edge.startUtm, edge.endUtm, canalSetback));
   }
   ```
3. **Add audit & attribution:** Check the new edge in `verifyPerEdgeSetbacks()` (`src/engine/concepts.ts`) and push a `ConstraintAttribution` item into `ghostLayers.setbacks.constraints` (`src/engine/envelope.ts`) so the Binding Constraint card and Rules tab surface it immediately.

---

## Example 3: Adding a New Building Type (`< 10 min`) — e.g. Retail Mall / Commercial (`พาณิชยกรรม`)

The engine is already data-driven across `condo`, `office`, `hotel`, and `mixed_use`:

1. **Append a `BuildingTypeConfig` block** to `buildingTypes` in [plan2013.json](../rules/plan2013.json) and [plan4thDraft.json](../rules/plan4thDraft.json):
   - Set `bcaMinOpenSpacePlotPercent` (`10%` under `MR 33 Clause 6(2)`), `parkingSqmPerSpace` (`60 m²` or `20 m²` for department store under `BMA 2544 ข้อ 84(5)`), `floorToFloorMeters` (`4.2 m`), `eligibleBonusIds`, and `osrApplies: true`.
2. **Wire type zoning gate** inside `resolveRegulationContext()` (`src/engine/rulesResolver.ts`) if the new type carries bespoke FAR/road scale thresholds.
3. **Add per-floor use & test:** Tag `'Retail / Podium'` (or inherit fallback efficiency & floor-use mapping automatically) in `enrichConceptSlicesWithUses()` (`src/engine/concepts.ts`) and add an assertion in [engine.test.ts](../tests/engine.test.ts) or [drills.test.ts](../tests/drills.test.ts) — [HeaderBar.tsx](../src/components/HeaderBar.tsx) reads `buildingTypes` dynamically with zero extra UI wiring!

---

## Re-Running Site Context Enrichment (`scripts/enrich-site.ts`)

All source files live in `data-sources/` with SHA-256 verification in [data-sources/MANIFEST.sha256](../data-sources/MANIFEST.sha256):

```bash
# Re-generate public/data/{site,roads,zone,road-calibration,data-quality-meta}.json
npm run enrich:site

# Re-fetch Overture Maps release 2026-11-18.0 for Phra Khanong via overturemaps CLI / DuckDB
FETCH_OVERTURE=1 npm run enrich:site

# Override specific source inputs cleanly via env vars
OVERTURE_BUILDINGS_PATH=./custom-overture.json.gz BMA_ROADS_PATH=./custom-bma.geojson npm run enrich:site
```
