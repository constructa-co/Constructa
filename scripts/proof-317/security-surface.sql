-- D147 #317 proof: the security surface of estimate_line_components (policies, grants, triggers, RLS flag).
-- Compared byte for byte between the pre-migration source and the migrated restored copy.
\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
SELECT 'rls|' || relrowsecurity || '|' || relforcerowsecurity FROM pg_class WHERE oid = 'public.estimate_line_components'::regclass;
SELECT 'policy|' || policyname || '|' || cmd || '|' || array_to_string(roles, ',') || '|' || coalesce(qual, '') || '|' || coalesce(with_check, '')
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'estimate_line_components' ORDER BY policyname;
SELECT 'grant|' || grantee || '|' || privilege_type
  FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = 'estimate_line_components' ORDER BY grantee, privilege_type;
SELECT 'trigger|' || tgname || '|' || pg_get_triggerdef(oid)
  FROM pg_trigger WHERE tgrelid = 'public.estimate_line_components'::regclass AND NOT tgisinternal ORDER BY tgname;
