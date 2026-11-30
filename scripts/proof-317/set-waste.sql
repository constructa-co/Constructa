-- D147 #317 proof: after verification, the owner sets waste on three materials of the open job (A1),
-- through the real policies, so the app check can see a material-only effect. Committed on the
-- disposable restored copy only. The accepted job (A2) and owner B's job are left untouched.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'd1470000-0000-4000-8000-00000000000a', true);
UPDATE public.estimate_line_components c SET waste_pct = v.pct
  FROM (VALUES ('C25 concrete', 7.5), ('100mm dense blocks', 5), ('Mortar', 12.5), ('Wall ties (zero rate)', 10)) AS v(description, pct)
 WHERE c.description = v.description;
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.estimate_line_components WHERE waste_pct > 0;
  IF n <> 4 THEN RAISE EXCEPTION 'expected waste on 4 materials, found %', n; END IF;
  RAISE NOTICE 'PROOF317 PASS set-waste owner A set waste on 4 materials of the open job';
END $$;
COMMIT;
