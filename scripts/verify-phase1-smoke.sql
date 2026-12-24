\set ON_ERROR_STOP on

\ir ../supabase/migrations/20261222190500_restore_signup_bootstrap.sql
\ir ../supabase/migrations/20261222190500_restore_signup_bootstrap.sql

BEGIN;

-- Supabase Auth is not running in the hosted PostgreSQL service. Inserting the
-- same durable user row exercises the real signup trigger and all downstream
-- database boundaries without touching production.
INSERT INTO auth.users (
  id,
  email,
  raw_user_meta_data
) VALUES (
  '10000000-0000-0000-0000-000000000001',
  'phase1-smoke@example.test',
  '{"full_name":"Phase One Smoke"}'::jsonb
);

DO $$
DECLARE
  v_organization_id uuid;
BEGIN
  SELECT profile.active_organization_id
    INTO v_organization_id
    FROM public.profiles profile
   WHERE profile.id = '10000000-0000-0000-0000-000000000001';

  IF v_organization_id IS NULL
     OR NOT EXISTS (
       SELECT 1
         FROM public.organization_members membership
        WHERE membership.organization_id = v_organization_id
          AND membership.user_id = '10000000-0000-0000-0000-000000000001'
          AND membership.role = 'Owner'
     ) THEN
    RAISE EXCEPTION 'Signup trigger did not create the profile, organization and owner membership.';
  END IF;
END;
$$;

-- D289 made-up duplicate delivery must not create a second team.
INSERT INTO auth.users (id,email,raw_user_meta_data)
VALUES ('10000000-0000-0000-0000-000000000001','phase1-smoke@example.test','{}')
ON CONFLICT (id) DO NOTHING;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.profiles WHERE id='10000000-0000-0000-0000-000000000001') <> 1
 OR (SELECT count(*) FROM public.organization_members WHERE user_id='10000000-0000-0000-0000-000000000001') <> 1 THEN
 RAISE EXCEPTION 'D289 duplicate bootstrap'; END IF;
END $$;
CREATE FUNCTION pg_temp.d289_fail_profile() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'D289 synthetic bootstrap failure'; END $$;
CREATE TRIGGER d289_fail_profile BEFORE INSERT ON public.profiles
FOR EACH ROW WHEN (NEW.id='10000000-0000-0000-0000-000000000099')
EXECUTE FUNCTION pg_temp.d289_fail_profile();
DO $$ BEGIN
 BEGIN
  INSERT INTO auth.users(id,email) VALUES('10000000-0000-0000-0000-000000000099','d289-failure@example.test');
  RAISE EXCEPTION 'D289 failure was hidden';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'D289 synthetic bootstrap failure' THEN RAISE; END IF;
 END;
 IF EXISTS(SELECT 1 FROM auth.users WHERE id='10000000-0000-0000-0000-000000000099') THEN
 RAISE EXCEPTION 'D289 failed signup persisted'; END IF;
END $$;
DROP TRIGGER d289_fail_profile ON public.profiles;

-- D290: inject each later bootstrap write failure on disposable made-up rows.
CREATE FUNCTION pg_temp.d290_fail_step() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'D290 synthetic step failure'; END $$;
DO $$
DECLARE target text; event_name text; n int:=90; uid uuid;
 before_profiles bigint; before_orgs bigint; before_members bigint;
BEGIN
 FOREACH target IN ARRAY ARRAY['organizations','organization_members','profiles'] LOOP
  n:=n+1; uid:=('10000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid;
  event_name:=CASE WHEN target='profiles' THEN 'UPDATE' ELSE 'INSERT' END;
  SELECT count(*) INTO before_profiles FROM public.profiles;
  SELECT count(*) INTO before_orgs FROM public.organizations;
  SELECT count(*) INTO before_members FROM public.organization_members;
  EXECUTE format('CREATE TRIGGER d290_fail_step BEFORE %s ON public.%I FOR EACH ROW EXECUTE FUNCTION pg_temp.d290_fail_step()',event_name,target);
  BEGIN
   INSERT INTO auth.users(id,email,raw_user_meta_data)
   VALUES(uid,'d290-'||n||'@example.test','{"full_name":"D290 Synthetic"}');
   RAISE EXCEPTION 'D290 expected failure absent';
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM <> 'D290 synthetic step failure' THEN RAISE; END IF;
  END;
  EXECUTE format('DROP TRIGGER d290_fail_step ON public.%I',target);
  IF EXISTS(SELECT 1 FROM auth.users WHERE id=uid)
   OR (SELECT count(*) FROM public.profiles)<>before_profiles
   OR (SELECT count(*) FROM public.organizations)<>before_orgs
   OR (SELECT count(*) FROM public.organization_members)<>before_members THEN
    RAISE EXCEPTION 'D290 partial bootstrap survived at %',target;
  END IF;
  RAISE NOTICE 'D290 rollback checked: %',target;
 END LOOP;
END $$;

-- D292 made-up missing accounts, isolated replay only; final smoke ROLLBACK removes all data.
\ir repair-missing-accounts.sql
ALTER TABLE auth.users DISABLE TRIGGER on_auth_user_created;
INSERT INTO auth.users(id,email) VALUES
 ('20000000-0000-0000-0000-000000000091','repair-one@example.test'),
 ('20000000-0000-0000-0000-000000000092','repair-two@example.test');
ALTER TABLE auth.users ENABLE TRIGGER on_auth_user_created;
DO $$ DECLARE ids uuid[]:=ARRAY['20000000-0000-0000-0000-000000000091','20000000-0000-0000-0000-000000000092']::uuid[];
 n int; bp bigint; bo bigint; bm bigint; healthy jsonb;
BEGIN
 SELECT to_jsonb(p) INTO healthy FROM public.profiles p WHERE p.id='10000000-0000-0000-0000-000000000001';
 SELECT count(*) INTO bp FROM public.profiles; SELECT count(*) INTO bo FROM public.organizations; SELECT count(*) INTO bm FROM public.organization_members;
 SELECT count(*) INTO n FROM pg_temp.repair_missing_accounts(ids) r WHERE r.changed;
 IF n<>2 THEN RAISE EXCEPTION 'D292 expected two repairs'; END IF;
 SELECT count(*) INTO n FROM pg_temp.repair_missing_accounts(ids) r WHERE r.changed;
 IF n<>0 OR (SELECT count(*) FROM public.profiles)<>bp+2 OR (SELECT count(*) FROM public.organizations)<>bo+2 OR (SELECT count(*) FROM public.organization_members)<>bm+2
 OR healthy IS DISTINCT FROM (SELECT to_jsonb(p) FROM public.profiles p WHERE p.id='10000000-0000-0000-0000-000000000001') THEN RAISE EXCEPTION 'D292 duplicate or healthy change'; END IF;
 RAISE NOTICE 'D292 two accounts repaired twice; complete profile unchanged';
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claim.sub',
  '10000000-0000-0000-0000-000000000001',
  true
);

SELECT *
  FROM public.create_phase1_project_graph(
    '20000000-0000-0000-0000-000000000001',
    jsonb_build_object(
      'name', 'Phase 1 Smoke Project',
      'client_name', 'Example Client',
      'client_email', 'client@example.test',
      'site_address', '1 Test Street',
      'project_type', 'Extension',
      'potential_value', 100,
      'status', 'Estimating',
      'proposal_complexity', 'full',
      'brief_scope', 'Deterministic hosted database smoke journey',
      'brief_trade_sections', jsonb_build_array('General'),
      'brief_completed', true,
      'proposal_introduction', 'A test proposal.',
      'scope_text', 'Complete the described works.'
    ),
    jsonb_build_array(
      jsonb_build_object(
        'version_name', 'Estimate v1',
        'total_cost', 100,
        'overhead_pct', 0,
        'risk_pct', 0,
        'profit_pct', 0,
        'prelims_pct', 0,
        'is_active', true,
        'lines', jsonb_build_array(
          jsonb_build_object(
            'trade_section', 'General',
            'description', 'Smoke-tested works',
            'quantity', 1,
            'unit', 'item',
            'unit_rate', 100,
            'line_total', 100,
            'pricing_mode', 'simple',
            'line_type', 'general'
          )
        )
      )
    )
  );

-- A retry with the same request ID must return the existing graph.
SELECT *
  FROM public.create_phase1_project_graph(
    '20000000-0000-0000-0000-000000000001',
    '{"name":"Phase 1 Smoke Project"}'::jsonb,
    '[]'::jsonb
  );

RESET ROLE;

DO $$
DECLARE
  v_organization_id uuid;
  v_project_id uuid;
  v_estimate_id uuid;
BEGIN
  SELECT active_organization_id
    INTO v_organization_id
    FROM public.profiles
   WHERE id = '10000000-0000-0000-0000-000000000001';

  SELECT id
    INTO v_project_id
    FROM public.projects
   WHERE user_id = '10000000-0000-0000-0000-000000000001'
     AND creation_request_id = '20000000-0000-0000-0000-000000000001';

  SELECT id
    INTO v_estimate_id
    FROM public.estimates
   WHERE project_id = v_project_id
     AND is_active IS TRUE;

  IF v_project_id IS NULL OR v_estimate_id IS NULL
     OR (SELECT count(*) FROM public.projects
          WHERE creation_request_id = '20000000-0000-0000-0000-000000000001') <> 1
     OR (SELECT count(*) FROM public.estimates WHERE project_id = v_project_id) <> 1
     OR (SELECT count(*) FROM public.estimate_lines WHERE estimate_id = v_estimate_id) <> 1
     OR NOT EXISTS (
       SELECT 1
         FROM public.projects project
        WHERE project.id = v_project_id
          AND project.organization_id = v_organization_id
     ) THEN
    RAISE EXCEPTION 'Atomic project graph or idempotent retry assertion failed.';
  END IF;
END;
$$;

SELECT id AS smoke_project_id
  FROM public.projects
 WHERE creation_request_id = '20000000-0000-0000-0000-000000000001'
\gset

SELECT id AS smoke_estimate_id
  FROM public.estimates
 WHERE project_id = :'smoke_project_id'::uuid
   AND is_active IS TRUE
\gset

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claim.sub',
  '10000000-0000-0000-0000-000000000001',
  true
);

-- Exercise the same named RPC arguments as the brief server action, then
-- read the project back under the same authenticated identity.
SELECT public.save_phase1_brief(
  p_project_id => :'smoke_project_id'::uuid,
  p_brief => jsonb_build_object(
    'brief_scope', 'Updated smoke brief',
    'brief_trade_sections', jsonb_build_array('General'),
    'brief_completed', true,
    'client_type', 'domestic',
    'start_date', '2027-02-01'
  )
);

SELECT EXISTS (
  SELECT 1
    FROM public.projects
   WHERE id = :'smoke_project_id'::uuid
     AND brief_scope = 'Updated smoke brief'
     AND brief_completed IS TRUE
     AND start_date = DATE '2027-02-01'
) AS smoke_brief_saved
\gset
\if :smoke_brief_saved
\else
DO $$ BEGIN RAISE EXCEPTION 'Authenticated brief save did not persist.'; END $$;
\endif

SELECT *
  FROM public.publish_proposal_publication(
    :'smoke_project_id'::uuid,
    '30000000-0000-0000-0000-000000000001',
    :'smoke_estimate_id'::uuid,
    1,
    repeat('a', 64),
    jsonb_build_object(
      'schema_version', 1,
      'project', jsonb_build_object('id', :'smoke_project_id'),
      'publication', jsonb_build_object(
        'id', '30000000-0000-0000-0000-000000000001',
        'version_number', 1,
        'sent_at', '2099-01-01T00:00:00Z',
        'expires_at', '2099-01-31T00:00:00Z',
        'validity_days', 30,
        'response_mode', 'binding_acceptance'
      ),
      'commercial', jsonb_build_object(
        'estimate_id', :'smoke_estimate_id',
        'contract_sum_ex_vat', 100,
        'vat_rate', 20,
        'vat_amount', 20,
        'contract_sum_inc_vat', 120
      )
    ),
    repeat('b', 64),
    100,
    20,
    20,
    120,
    '2099-01-01T00:00:00Z',
    30,
    '2099-01-31T00:00:00Z',
    NULL
  );

RESET ROLE;

SET LOCAL ROLE service_role;

SELECT *
  FROM public.resolve_proposal_publication(repeat('a', 64), true);

SELECT *
  FROM public.respond_to_proposal_publication(
    repeat('a', 64),
    'accepted',
    'Example Client',
    'client@example.test',
    'Accepted in the hosted smoke journey.'
  );

-- The same response is idempotent and must not duplicate its audit event.
SELECT *
  FROM public.respond_to_proposal_publication(
    repeat('a', 64),
    'accepted',
    'Example Client',
    'client@example.test',
    'Accepted in the hosted smoke journey.'
  );

RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claim.sub',
  '10000000-0000-0000-0000-000000000001',
  true
);

UPDATE public.profiles
   SET data_consent = true,
       data_consent_at = now()
 WHERE id = '10000000-0000-0000-0000-000000000001';

INSERT INTO public.archive_snapshots (
  project_id,
  user_id,
  contract_value,
  total_costs_posted,
  gross_margin_pct,
  total_invoiced,
  total_paid,
  retention_outstanding,
  planned_duration_days,
  actual_duration_days,
  programme_delay_days,
  variation_count,
  approved_variation_total,
  notes
) VALUES (
  :'smoke_project_id'::uuid,
  '10000000-0000-0000-0000-000000000001',
  100,
  75,
  25,
  100,
  100,
  0,
  10,
  12,
  2,
  1,
  10,
  'Hosted archive trigger smoke'
);

UPDATE public.projects
   SET is_archived = true,
       archived_at = now(),
       archived_by = '10000000-0000-0000-0000-000000000001',
       archive_reason = 'Hosted archive trigger smoke'
 WHERE id = :'smoke_project_id'::uuid;

RESET ROLE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
     FROM public.proposal_publications publication
     WHERE publication.id = '30000000-0000-0000-0000-000000000001'
       AND publication.project_id = (
         SELECT id
           FROM public.projects
          WHERE creation_request_id = '20000000-0000-0000-0000-000000000001'
       )
       AND publication.status = 'accepted'
       AND publication.first_viewed_at IS NOT NULL
       AND publication.responded_by = 'Example Client'
       AND publication.snapshot_hash = repeat('b', 64)
  ) THEN
    RAISE EXCEPTION 'Immutable proposal did not complete the view and response journey.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.projects project
     WHERE project.creation_request_id = '20000000-0000-0000-0000-000000000001'
       AND project.current_proposal_publication_id = '30000000-0000-0000-0000-000000000001'
       AND project.accepted_proposal_publication_id = '30000000-0000-0000-0000-000000000001'
       AND project.proposal_status = 'accepted'
       AND project.proposal_accepted_at IS NOT NULL
       AND project.status = 'Won'
  ) THEN
    RAISE EXCEPTION 'Accepted proposal did not update the project pointers and status.';
  END IF;

  IF (SELECT count(*)
        FROM public.proposal_publication_events
       WHERE publication_id = '30000000-0000-0000-0000-000000000001'
         AND event_type = 'published') <> 1
     OR (SELECT count(*)
           FROM public.proposal_publication_events
          WHERE publication_id = '30000000-0000-0000-0000-000000000001'
            AND event_type = 'viewed') <> 1
     OR (SELECT count(*)
           FROM public.proposal_publication_events
          WHERE publication_id = '30000000-0000-0000-0000-000000000001'
            AND event_type = 'accepted') <> 1 THEN
    RAISE EXCEPTION 'Proposal publication audit events are incomplete or duplicated.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.project_benchmarks benchmark
     WHERE benchmark.project_type = 'Extension'
       AND benchmark.contract_value_band = '0-50k'
       AND benchmark.gross_margin_pct = 25
       AND benchmark.planned_duration_days = 10
       AND benchmark.actual_duration_days = 12
       AND benchmark.programme_delay_days = 2
       AND benchmark.variation_count = 1
       AND benchmark.variation_rate_pct = 10
       AND benchmark.subcontract_cost_pct = 0
  ) OR (SELECT count(*) FROM public.project_benchmarks) <> 1 THEN
    RAISE EXCEPTION 'Archive benchmark trigger did not capture the expected anonymized outcome.';
  END IF;
END;
$$;

ROLLBACK;

\echo 'constructa-phase1-database-smoke: pass'
