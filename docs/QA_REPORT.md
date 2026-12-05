# QA Report — Baseline & Hardening Telemetry

## Phase 0 Baseline (`320` Seeded Random Star-Shaped Plots)

Executed via [tests/fuzz.test.ts](file:///d:/Projects/general%20machines%20+%20silicon%20bricks/tests/fuzz.test.ts) (`seed = 20261205`, `3–11` vertices, radius `8–78 m`, road widths `{6, 8, 12, 18, 30}`, alternating `plan2013` / `plan4thDraft` with randomized bonuses):

| Metric | Baseline Value | Target (after Phase 1 / Phase 5) |
| :--- | :--- | :--- |
| Plots with zero passing concepts | `10 / 320` (`3.1%`) | `< 5%`, with explicit infeasible reason string |
| Compute time `p50` | `79.35 ms` | `< 30 ms` |
| Compute time `p95` | `265.42 ms` | `< 50 ms` |
| Compute time `max` | `550.21 ms` | `< 120 ms` |
| Engine exceptions | `0` | `0` |
| Non-finite (`NaN`/`Infinity`) outputs | `0` | `0` |
| Envelope slices outside plot | `0` | `0` |
| Concept slices outside envelope | `0` | `0` |
| Height-plane breaches (`h > 2*(d+w)`) | **`162`** | `0` |
| Per-edge setback breaches | **`1,178`** | `0` |
| Independent polygon-sum GFA mismatches | `0` | `0` |
| FAR budget exceedances | `0` | `0` |

### Baseline Checklist Failure Histogram (Available Concepts)
- `setbacks`: **`101`** failures (caused by the Phase 1.1 contradiction where `envelope.ts` applies `2–3 m` setbacks on lower floors `< 23 m` while `concepts.ts` demands the whole-building `9–23 m` or `6 m` high-rise band across all floors).
- Zero other checklist items failed because `height_cap`, `osr` (ground-only), and `parking` did not yet enforce independent checks.

### Sample Baseline Invariant Violations Caught
- **Height-plane breaches (`162`):** e.g., Trial 4 `ENV height plane: slice 12F (38.4m) > 2*(7.06+12)=38.11m on edge 4` and `slice 14F (44.8m) > 2*(9.81+12)=43.63m on edge 2` (concave bays / non-adjacent corner exemption capsule over-granting).
- **Per-edge setback breaches (`1,178`):** Driven by stepped lower-floor setbacks in `envelope.ts` conflicting with whole-building setback thresholds required on ground/podium plates, plus lack of explicit per-edge clearance verification.
