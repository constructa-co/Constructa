-- D134: material wastage percentage on rate build-up resources (Rob's decision 3, 29 Nov 2026).
--
-- HELD. This file is for review and disposable replay only. It has not been applied to any
-- hosted database, and its applied state anywhere is UNKNOWN until read back.
-- It must be applied BEFORE the application code that reads and writes waste_pct: that code
-- saves waste_pct on material resources and cannot save it without this column.
--
-- Additive only:
--   * one NOT NULL column with a constant default of 0, so every existing resource keeps its
--     current cost and every existing built-up rate is unchanged;
--   * a CHECK that keeps it a percentage between 0 and 100 and keeps it on material resources only.
-- No new table, policy, function or grant. The column is covered by the existing table-level
-- privileges and row level security on public.estimate_line_components, and by the existing
-- pre-contract lock trigger.
-- The generated line_total (quantity * unit_rate) is unchanged and stays the base cost; the
-- waste allowance is derived in application code from waste_pct, so it is never stored twice.
--
-- Rollback (only after the application code that writes waste_pct is withdrawn): dropping the
-- column loses contractors' entered waste percentages; line prices already applied are not
-- changed by a drop. Prefer a forward fix.

BEGIN;

ALTER TABLE public.estimate_line_components
  ADD COLUMN IF NOT EXISTS waste_pct NUMERIC(5,2) NOT NULL DEFAULT 0;

ALTER TABLE public.estimate_line_components
  DROP CONSTRAINT IF EXISTS estimate_line_components_waste_pct_check;

ALTER TABLE public.estimate_line_components
  ADD CONSTRAINT estimate_line_components_waste_pct_check
  CHECK (
    waste_pct >= 0
    AND waste_pct <= 100
    AND (waste_pct = 0 OR component_type = 'material')
  );

COMMENT ON COLUMN public.estimate_line_components.waste_pct IS
  'Contractor-entered waste percentage on a material resource (0 = none). Internal only: folded into the built-up rate; never a client line.';

COMMIT;
