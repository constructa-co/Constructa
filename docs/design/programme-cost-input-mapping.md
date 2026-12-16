# Programme-cost input mapping

The importer reads quantities and rates; a rate-only price does not establish labour hours. The existing programme engine owns gang floors, supervision, supplier hire and planned capacity. This draft adds a visible provenance warning at that existing input, rather than inventing another cost engine.

## Input contract

| Cost/check | Required contractor evidence | Existing owner |
|---|---|---|
| Already-costed operatives | Priced labour hours on dated stages, or an explicit operative override | programmeStagesForCosts / derivedCostedOperatives / shiftWindows |
| Minimum paid gang | Shift selection, minimum gang, operative rate; subtract genuinely already-priced labour | gangFloorUplift |
| Supervision | Chosen shift, contractor shift rate, unique working-window union | supervisionUnion |
| Supplier hire | Named plant, supplier period/rate/minimum/chargeable days, on/off anchors, notice/collection/transport | hireCost |
| Planned capacity | Explicit crew size/productive hours and priced labour hours | crewFeasibility; never priced |

## Bounded UI change

When a stage has no positive stored labour hours, explain that missing and measured-zero provenance are not distinguishable in the current stored shape. A blank override is calculated as zero already-costed operatives; it can therefore add a full gang floor on top of bundled labour. Show a text prompt instead of a derived0.00 placeholder. Preserve explicit manual override, including confirmed0. The warning remains even with a manual override: that is a contractor assertion, not recovered source provenance.

No inference from selling rates, total money or planned crew. No engine/date/save/schema/default/application-signature change, and no claim of full benchmark parity. Positive-hour stages retain their current derivation. Supervision and hire inputs remain explicit; no supplier terms are inferred from programme length.

## Verification

Use synthetic domestic and55-line commercial estimates. Test missing/zero hours warning, explicit0/manual override round-trip, positive-hours existing path, unchanged estimate/programme inputs and current cost engine totals. Separate source review from cloud checks and authenticated persistence. If full durable provenance needs a schema change, it remains a separate proposal.

## Independent-review limits

Positive stage hours can cover only built-up lines while labour in other rates remains unknown; this warning is not comprehensive provenance detection. New build-ups do not update the saved programme automatically. Regenerate from estimate replaces existing stages and can require shifts/hire anchors to be selected again; explicit manual operative review avoids pretending those stage hours have already refreshed. No regeneration is performed by this draft.
