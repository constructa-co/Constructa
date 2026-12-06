# Crew-derived programme days — D172 bounded draft

The missing capability is a proposed working duration that uses planned crew capacity. Current `estimateSectionsFromWork` divides person-hours by one operative's programme day; `crewFeasibility` checks an already saved duration and is warning-only. Neither is a crew-based duration engine today.

This first unused pure API deliberately delegates positive known hours to that existing one-operative rule, returning `basis: one_operative_baseline`. The same API and test expectations will be used for the implementation after actual cloud RED: a synthetic domestic 96 hours/two people/eight productive hours requires six days instead of twelve; a synthetic 55-line 440-hour package/eight people requires seven days instead of fifty-five. The one-operative 80-hour reference remains ten days. No private tender inputs are included.

The target formula is ceiling of explicit person-hours / (planned crew size × productive hours per shift). Per-bill-unit hours multiply the confirmed quantity once; whole-job hours do not. Missing hours/quantity/crew/capacity remain unknown, not an invented five-day duration. Known zero effort is zero. A manual duration needs a reason and must expose implied shortfall when capacity can be checked. Paid gang minimum is a cost floor and is not an input to this capacity API.

Scope is one homogeneous crew on one stage. This is not proof of shared-crew availability, overlapping shifts, paid costs or a saved quote/programme revision. Existing `crewFeasibility` still owns shared-window warnings. Existing `computeProgrammePlan` and calendar helpers still own dates, weekdays, UK holidays, overnight windows and year crossing; do not add another date engine. The cohort six-stage cap and all production consumers remain unchanged.

Local builds/tests/installs are NOT RUN while disk is below 16 GiB. Exact-head cloud RED/PASS and independent review with commercial/domestic attacks are required. No UI, persistence, schema, settings, account, hosted write, merge or production action is authorised by this draft.
