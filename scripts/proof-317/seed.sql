-- D147 #317 existing-data proof: synthetic pre-migration data (no real data, no secrets).
-- Runs on main's schema BEFORE the waste_pct migration. Every write goes through main's own
-- objects: the auth.users signup trigger, public.create_phase1_project_graph() as the owner,
-- and component inserts as the owner under the real row level security policies.
\set ON_ERROR_STOP on

BEGIN;

-- Two owners. The real signup trigger creates each profile, organization and Owner membership.
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('d1470000-0000-4000-8000-00000000000a', 'owner-a@proof317.example.test', '{"full_name":"Synthetic Owner A"}'::jsonb),
  ('d1470000-0000-4000-8000-00000000000b', 'owner-b@proof317.example.test', '{"full_name":"Synthetic Owner B"}'::jsonb);

-- Owner A: an open job (A1) and a job that will be accepted, so its records are locked (A2).
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'd1470000-0000-4000-8000-00000000000a', true);

SELECT * FROM public.create_phase1_project_graph(
  'd1470000-0000-4000-8000-0000000000a1',
  jsonb_build_object('name', 'Proof317 A1 open job', 'client_name', 'Synthetic Client A1',
    'site_address', '1 Proof Street', 'project_type', 'Extension', 'potential_value', 40000,
    'status', 'Estimating', 'proposal_complexity', 'full', 'brief_scope', 'Synthetic scope A1',
    'brief_trade_sections', jsonb_build_array('Groundworks', 'Masonry'), 'brief_completed', true),
  jsonb_build_array(jsonb_build_object(
    'version_name', 'Estimate v1', 'total_cost', 0, 'overhead_pct', 10, 'risk_pct', 5,
    'profit_pct', 15, 'prelims_pct', 10, 'is_active', true,
    'lines', jsonb_build_array(
      jsonb_build_object('trade_section', 'Groundworks', 'description', 'Strip foundation, built up',
        'quantity', 12.5, 'unit', 'm', 'unit_rate', 187.37, 'line_total', 2342.13,
        'pricing_mode', 'buildup', 'line_type', 'general'),
      jsonb_build_object('trade_section', 'Masonry', 'description', 'Blockwork wall, built up',
        'quantity', 36, 'unit', 'm2', 'unit_rate', 64.20, 'line_total', 2311.20,
        'pricing_mode', 'buildup', 'line_type', 'general'),
      jsonb_build_object('trade_section', 'Masonry', 'description', 'Simple priced line, no resources',
        'quantity', 1, 'unit', 'item', 'unit_rate', 480, 'line_total', 480,
        'pricing_mode', 'simple', 'line_type', 'general'))
  ))
);

SELECT * FROM public.create_phase1_project_graph(
  'd1470000-0000-4000-8000-0000000000a2',
  jsonb_build_object('name', 'Proof317 A2 accepted job', 'client_name', 'Synthetic Client A2',
    'site_address', '2 Proof Street', 'project_type', 'Refurbishment', 'potential_value', 9000,
    'status', 'Estimating', 'proposal_complexity', 'full', 'brief_scope', 'Synthetic scope A2',
    'brief_trade_sections', jsonb_build_array('Finishes'), 'brief_completed', true),
  jsonb_build_array(jsonb_build_object(
    'version_name', 'Estimate v1', 'total_cost', 0, 'overhead_pct', 8, 'risk_pct', 0,
    'profit_pct', 12, 'prelims_pct', 0, 'is_active', true,
    'lines', jsonb_build_array(
      jsonb_build_object('trade_section', 'Finishes', 'description', 'Wall tiling, built up',
        'quantity', 24, 'unit', 'm2', 'unit_rate', 58.75, 'line_total', 1410,
        'pricing_mode', 'buildup', 'line_type', 'general'))
  ))
);

-- Owner A's resources, inserted with main's addComponentAction column set, as the owner (RLS applies).
-- Every component_type, a fractional quantity, a zero quantity and a zero rate are present.
INSERT INTO public.estimate_line_components
  (estimate_line_id, component_type, description, quantity, unit, unit_rate, manhours_per_unit, sort_order)
SELECT l.id, c.component_type, c.description, c.quantity, c.unit, c.unit_rate, c.manhours_per_unit, c.sort_order
  FROM public.estimate_lines l
  JOIN public.estimates e ON e.id = l.estimate_id
  JOIN public.projects p ON p.id = e.project_id
  JOIN (VALUES
    ('Strip foundation, built up', 'labour',      'Groundworker',          1.25,   'hr',  28.50, 1.25, 0),
    ('Strip foundation, built up', 'plant',       '1.5t excavator',        0.375,  'day', 165.00, 0,   1),
    ('Strip foundation, built up', 'material',    'C25 concrete',          0.33,   'm3',  132.40, 0,   2),
    ('Strip foundation, built up', 'consumable',  'Sundries',              1,      'item', 3.15, 0,    3),
    ('Strip foundation, built up', 'temp_works',  'Trench support',        0,      'item', 45.00, 0,   4),
    ('Strip foundation, built up', 'subcontract', 'Spoil removal',         0.125,  'load', 210.00, 0,  5),
    ('Blockwork wall, built up',   'labour',      'Bricklayer',            0.8,    'hr',  32.00, 0.8,  0),
    ('Blockwork wall, built up',   'material',    '100mm dense blocks',    10.0,   'nr',   1.87, 0,    1),
    ('Blockwork wall, built up',   'material',    'Mortar',                0.0125, 'm3', 118.00, 0,    2),
    ('Blockwork wall, built up',   'material',    'Wall ties (zero rate)', 2.5,    'nr',   0.00, 0,    3)
  ) AS c(line_description, component_type, description, quantity, unit, unit_rate, manhours_per_unit, sort_order)
    ON c.line_description = l.description
 WHERE p.user_id = 'd1470000-0000-4000-8000-00000000000a'
   AND p.creation_request_id = 'd1470000-0000-4000-8000-0000000000a1';

INSERT INTO public.estimate_line_components
  (estimate_line_id, component_type, description, quantity, unit, unit_rate, manhours_per_unit, sort_order)
SELECT l.id, c.component_type, c.description, c.quantity, c.unit, c.unit_rate, c.manhours_per_unit, c.sort_order
  FROM public.estimate_lines l
  JOIN public.estimates e ON e.id = l.estimate_id
  JOIN public.projects p ON p.id = e.project_id
  JOIN (VALUES
    ('labour',   'Tiler',          0.9,  'hr', 30.00, 0.9, 0),
    ('material', 'Porcelain tile', 1.1,  'm2', 21.50, 0,   1),
    ('material', 'Adhesive',       0.25, 'bag', 14.00, 0,  2)
  ) AS c(component_type, description, quantity, unit, unit_rate, manhours_per_unit, sort_order) ON true
 WHERE p.user_id = 'd1470000-0000-4000-8000-00000000000a'
   AND p.creation_request_id = 'd1470000-0000-4000-8000-0000000000a2';

RESET ROLE;

-- Owner B: one open job with resources.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'd1470000-0000-4000-8000-00000000000b', true);

SELECT * FROM public.create_phase1_project_graph(
  'd1470000-0000-4000-8000-0000000000b1',
  jsonb_build_object('name', 'Proof317 B1 open job', 'client_name', 'Synthetic Client B1',
    'site_address', '3 Proof Street', 'project_type', 'New build', 'potential_value', 15000,
    'status', 'Estimating', 'proposal_complexity', 'full', 'brief_scope', 'Synthetic scope B1',
    'brief_trade_sections', jsonb_build_array('Roofing'), 'brief_completed', true),
  jsonb_build_array(jsonb_build_object(
    'version_name', 'Estimate v1', 'total_cost', 0, 'overhead_pct', 12, 'risk_pct', 3,
    'profit_pct', 10, 'prelims_pct', 7.5, 'is_active', true,
    'lines', jsonb_build_array(
      jsonb_build_object('trade_section', 'Roofing', 'description', 'Pitched roof covering, built up',
        'quantity', 48, 'unit', 'm2', 'unit_rate', 71.10, 'line_total', 3412.80,
        'pricing_mode', 'buildup', 'line_type', 'general'))
  ))
);

INSERT INTO public.estimate_line_components
  (estimate_line_id, component_type, description, quantity, unit, unit_rate, manhours_per_unit, sort_order)
SELECT l.id, c.component_type, c.description, c.quantity, c.unit, c.unit_rate, c.manhours_per_unit, c.sort_order
  FROM public.estimate_lines l
  JOIN public.estimates e ON e.id = l.estimate_id
  JOIN public.projects p ON p.id = e.project_id
  JOIN (VALUES
    ('labour',   'Roofer',            0.6,  'hr', 31.00, 0.6, 0),
    ('material', 'Concrete tiles',    10.5, 'nr',  2.40, 0,   1),
    ('material', 'Battens',           3.3,  'm',   0.95, 0,   2),
    ('plant',    'Scaffold hoist',    0.02, 'wk', 95.00, 0,   3)
  ) AS c(component_type, description, quantity, unit, unit_rate, manhours_per_unit, sort_order) ON true
 WHERE p.user_id = 'd1470000-0000-4000-8000-00000000000b'
   AND p.creation_request_id = 'd1470000-0000-4000-8000-0000000000b1';

RESET ROLE;

-- Accept A2's proposal: main's pre-contract lock now refuses every write to its records.
UPDATE public.projects
   SET proposal_accepted_at = '2026-11-28T10:00:00Z', proposal_status = 'accepted'
 WHERE creation_request_id = 'd1470000-0000-4000-8000-0000000000a2';

COMMIT;

-- Seed sanity: the shape the proof depends on.
DO $$
DECLARE n_users int; n_projects int; n_components int; n_types int; n_locked int;
BEGIN
  SELECT count(*) INTO n_users FROM auth.users WHERE email LIKE '%@proof317.example.test';
  SELECT count(*) INTO n_projects FROM public.projects WHERE name LIKE 'Proof317 %';
  SELECT count(*), count(DISTINCT component_type) INTO n_components, n_types FROM public.estimate_line_components;
  SELECT count(*) INTO n_locked FROM public.projects WHERE name LIKE 'Proof317 %' AND proposal_accepted_at IS NOT NULL;
  IF n_users <> 2 OR n_projects <> 3 OR n_components <> 17 OR n_types <> 6 OR n_locked <> 1 THEN
    RAISE EXCEPTION 'seed shape wrong: users %, projects %, components %, types %, locked %',
      n_users, n_projects, n_components, n_types, n_locked;
  END IF;
  RAISE NOTICE 'PROOF317 seed: 2 owners, 3 projects (1 locked), 17 components across 6 types';
END $$;
