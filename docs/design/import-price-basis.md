# Imported rate basis

The contractor chooses cost or already-marked-up sell rates. Nothing is inferred from the filename, quantities, prices or total agreement. A missing, unknown or invalid choice refuses creation before any database access.

Cost keeps the existing import settings: 10% overhead, then 15% profit, with risk and percentage preliminaries at zero. Explicit sell choice uses zero additional overhead and profit. PC/provisional classification and quantity/rate reconciliation are unchanged. Choosing a new file or tab selection clears the basis. A mixed cost/sell bill needs a consistently prepared copy before import.

The saved percentages are the result of this one-time choice. They also apply to lines added later, so review adjustments before adding cost-priced work. There is no new durable provenance field or price lock. No schema, cohort enablement, resource mapping, new endpoint, financial-engine change or migration of existing estimates. This does not implement preliminaries absorption into client rates or full Shoreline parity.

Synthetic 12-row domestic £12,000 and 55-row Shoreline-shaped £1,500,000 bills retain those sums for sell. Cost remains £15,180 and £1,897,500. The real server-action tests use a recording database. Browser cases render the real dialog/parser with an in-memory callback that refuses persistence. No Auth/RLS, hosted-save or private-original proof.
