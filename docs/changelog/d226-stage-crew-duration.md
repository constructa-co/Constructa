# D226 — explicit stage crew-duration review

Actual cloud baseline c0738ea0: eleven new real-planner cases failed on the absent review control; 2045 other shard cases passed/4 skipped. Later numerical/Apply assertions were unreached, not eleven separate arithmetic failures.

The detailed planner now consumes existing deriveCrewDuration through explicit stage review. Only complete quantity-one labour build-ups with a unique matched stage and matching recorded hours are confirmed whole-job contributions; missing/partial/ambiguous data stays unknown. Planned crew may come only from consistent single-shift/single-crew applied settings, otherwise the contractor enters blank capacity fields. Paid minimum gang never supplies productive capacity.

Current, crew-derived and chosen manual durations are distinct. A manual reason is review-local and is not persisted. Explicit Apply changes only the selected duration and uses the existing calendar for an already-simple sequence; complex gaps/overlaps/dependencies and unrepresentable zero stages are refused rather than overwritten/clamped. Existing unpublished draft autosave remains disclosed; no automatic Save to Proposal, cost Apply or repricing. A current-vs-published planning comparison retains the cost-review warning across reopened draft state without new persisted flags.

No schema, persisted review fields, financial calculation, client output or saved-on-open change. Source and tests require full cloud verification and independent review before acceptance.
