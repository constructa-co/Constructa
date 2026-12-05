# Explicit markup bases — D170 bounded draft design

This slice implements an unused pure API, not a runtime switch or a migration. `financial.ts` and all existing consumers/defaults stay unchanged. Initial cloud head `adce4a57` deliberately delegated to the legacy cascade and returned `legacy_baseline`; CI47583638910 recorded two numerical failures and a passing legacy golden. The current implementation uses the same API and unchanged first two tests, returning `basis: explicit` / `decimal-pence-v2`. Fresh cloud verification is pending; no local test/build was run below the 16 GiB disk floor.

## Implemented contract

- Input money is signed safe-integer GBP pence; `decimal-pence-v2` must be explicitly selected. No string coercion, nonfinite value or unsafe intermediate/output is accepted.
- Construction = measured direct + supplied programme costs + prelims. Face-value sums are excluded from all markup bases and added once at the end. These supplied programme aggregates do not prove how dates/crews generated them.
- Each adjustment has a unique ID/order, kind and explicit base: `direct`, `construction`, current `running`, or the subtotal after a named earlier adjustment. Reject missing/unknown bases, duplicate orders, forward references and cycles rather than guessing.
- An adjustment contains exactly one fixed pence amount or nonnegative integer basis-point rate. Percentage profit explicitly chooses cost mark-up or sell-margin; margin must be below 100%, while cost mark-up has no invented 100% cap. Fixed discounts are positive inputs with a negative effect; signed credit bases retain their algebra. No default interpretation is silently changed.
- Optional phased percentage fluctuation names a declared phase and an explicit 0–100% share; duplicate use of that phase is refused. This is a supplied fraction, not a derived calendar allocation or proof that multiple fractions form a correct programme partition. Fixed amounts do not accept percentage shares. No default escalation is inferred; later programme/phase work owns derivation.
- Integer-ratio arithmetic multiplies the full base, rate and optional share **before one half-away-from-zero rounding** per adjustment. For example, 1p × 50% share × 50% rate becomes 0p, not a prematurely rounded 1p. The ledger retains the full base plus explicit share metadata. Safe-integer validation covers money inputs, stored intermediate subtotals and outputs; BigInt is internal only and all result values remain JSON-safe numbers.

## Proof and limits

The two initial synthetic tests require direct-base domestic OH/risk/profit and construction-base commercial risk/profit. Their calls and expectations are unchanged from actual cloud RED. Additional tests cover ordered/named bases, fixed amounts, mark-up versus margin, phase rounding, signed credits, zero, invalid choices/references and overflow. Explicit scale coverage uses a wholly synthetic 150,000,000p (£1.5M) package; no private workbook figures are used. A runtime wrong-version case verifies the explicit version boundary. A separate unchanged legacy golden check protects the existing authorised default and negative tie behaviour.

Required exact-head cloud CI and independent Cursor review with at least ten commercial/domestic attacks follow. No main merge, UI wiring, database/persistence/atomic replace, hosted write, VAT calculation or complete-programme claim is authorised by this draft.

Runtime requirement: the unused calculator uses native BigInt internally and requires Node24 or a browser with BigInt before any future consumer is connected; TS ES2017 emit does not polyfill it. Returned ledger/output values are ordinary JSON-safe numbers.
