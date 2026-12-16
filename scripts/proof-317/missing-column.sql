-- D147 #317 proof: the new writer's shape against a copy WITHOUT the column must fail, not silently succeed.
-- Run on the un-migrated source; rolled back.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'd1470000-0000-4000-8000-00000000000a', true);
DO $$
BEGIN
  BEGIN
    EXECUTE 'UPDATE public.estimate_line_components SET waste_pct = 5 WHERE component_type = ''material''';
    RAISE EXCEPTION 'waste_pct write succeeded on a copy without the column';
  EXCEPTION WHEN undefined_column THEN
    RAISE NOTICE 'PROOF317 PASS missing-column new-shape write fails with undefined_column (42703) before migration';
  END;
END $$;
ROLLBACK;
