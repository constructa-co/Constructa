# Explicit markup bases — D170 bounded draft design

This slice introduces an unused pure API, not a runtime switch or a migration. `financial.ts` and all existing consumers/defaults stay unchanged. The initial draft deliberately delegates to the legacy cascade so cloud CI can show numerical RED for the same selected-base tests that the implementation must make PASS. `basis: legacy_baseline` and `calculationVersion: legacy-v1` identify that temporary result honestly. It is not a new capability or a bug in the legacy calculator.

## Contract and next implementation

- Input money is signed safe-integer GBP pence; `decimal-pence-v2` must be explicitly selected. No string coercion, nonfinite value or unsafe intermediate/output is accepted.
- Construction = measured direct + supplied programme costs + prelims. Face-value sums are excluded from all markup bases and added once at the end. These supplied programme aggregates do not prove how dates/crews generated them.
- Each adjustment has a unique ID/order, kind and explicit base: `direct`, `construction`, current `running`, or the subtotal after a named earlier adjustment. Reject missing/unknown bases, duplicate orders, forward references and cycles rather than guessing.
- An adjustment contains exactly one fixed pence amount or percentage in basis points. Percentage profit explicitly chooses cost mark-up or sell-margin; a 25% mark-up and 25% margin must produce different results. No default interpretation is silently changed.
- Optional phased percentage fluctuation names a declared phase and an explicit 0–100% share. Validate identity/share/duplicate application. No date allocation or default escalation is inferred; the later programme/phase work owns derivation.
- Final arithmetic rounds each adjustment half away from zero using integer ratios, then adds its signed pence to the running subtotal. Preserve credits and zero bases; never clamp them into invented positive costs. Explain base and amount in the result ledger.

## Proof and limits

The two initial synthetic tests require direct-base domestic OH/risk/profit and construction-base commercial risk/profit. The baseline's fixed legacy order will fail those numeric expectations. Their calls and expectations remain the same for the implementation. A separate legacy golden check protects the existing authorised default and negative tie behaviour.

After actual cloud RED, add bounded validation/markup/margin/fixed/phase/credit cases and implement the contract in this module. No local build/test/install while disk is below 16 GiB. Required exact-head cloud CI and independent Cursor review with at least ten commercial/domestic attacks follow. No main merge, UI wiring, database/persistence/atomic replace, hosted write or complete-programme claim is authorised by this draft.
