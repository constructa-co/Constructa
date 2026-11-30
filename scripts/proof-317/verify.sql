-- D147 #317 existing-data proof: SQL-level checks on the RESTORED copy after the exact #317 migration.
-- Each check raises an exception on failure and prints "PROOF317 PASS <name>" on success.
-- The whole file runs in one transaction that is rolled back, so the restored copy is left as migrated.
\set ON_ERROR_STOP on
BEGIN;

CREATE FUNCTION pg_temp.component_id(p_project text, p_description text) RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT c.id FROM public.estimate_line_components c
    JOIN public.estimate_lines l ON l.id = c.estimate_line_id
    JOIN public.estimates e ON e.id = l.estimate_id
    JOIN public.projects p ON p.id = e.project_id
   WHERE p.name = p_project AND c.description = p_description
$$;
CREATE FUNCTION pg_temp.line_id(p_project text, p_description text) RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT l.id FROM public.estimate_lines l
    JOIN public.estimates e ON e.id = l.estimate_id
    JOIN public.projects p ON p.id = e.project_id
   WHERE p.name = p_project AND l.description = p_description
$$;
GRANT EXECUTE ON FUNCTION pg_temp.component_id(text, text), pg_temp.line_id(text, text) TO authenticated;

-- 1. Column shape: NUMERIC(5,2) NOT NULL DEFAULT 0, and the exact CHECK.
DO $$
DECLARE col record; def text;
BEGIN
  SELECT data_type, numeric_precision, numeric_scale, is_nullable, column_default INTO col
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'estimate_line_components' AND column_name = 'waste_pct';
  IF NOT FOUND THEN RAISE EXCEPTION 'waste_pct column missing'; END IF;
  IF col.data_type <> 'numeric' OR col.numeric_precision <> 5 OR col.numeric_scale <> 2
     OR col.is_nullable <> 'NO' OR col.column_default NOT IN ('0', '0::numeric') THEN
    RAISE EXCEPTION 'waste_pct shape wrong: %', row_to_json(col);
  END IF;
  SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint
   WHERE conname = 'estimate_line_components_waste_pct_check'
     AND conrelid = 'public.estimate_line_components'::regclass;
  IF def IS NULL OR def NOT LIKE '%waste_pct >= (0)%' OR def NOT LIKE '%waste_pct <= (100)%'
     OR def NOT LIKE '%component_type = ''material''%' THEN
    RAISE EXCEPTION 'waste_pct CHECK wrong or missing: %', def;
  END IF;
  RAISE NOTICE 'PROOF317 PASS column-shape numeric(5,2) not null default 0; check=%', def;
END $$;

-- 2. Every pre-existing row reads 0; row count unchanged (17 seeded).
DO $$
DECLARE n int; nz int;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE waste_pct <> 0) INTO n, nz FROM public.estimate_line_components;
  IF n <> 17 OR nz <> 0 THEN RAISE EXCEPTION 'existing rows: % rows, % non-zero waste', n, nz; END IF;
  RAISE NOTICE 'PROOF317 PASS existing-rows-zero 17 rows, all waste_pct = 0';
END $$;

-- 3. Generated line_total still equals quantity * unit_rate on every row.
DO $$
DECLARE bad int;
BEGIN
  SELECT count(*) INTO bad FROM public.estimate_line_components WHERE line_total IS DISTINCT FROM round(quantity * unit_rate, 2);
  IF bad <> 0 THEN RAISE EXCEPTION '% rows with line_total <> quantity * unit_rate', bad; END IF;
  RAISE NOTICE 'PROOF317 PASS generated-line-total unchanged rule on all rows';
END $$;

-- 4. CHECK boundaries on a material resource of the open job (A1): 0, 0.01, 12.5, 100 accepted.
DO $$
DECLARE cid uuid := pg_temp.component_id('Proof317 A1 open job', 'C25 concrete'); v numeric; got numeric;
BEGIN
  FOREACH v IN ARRAY ARRAY[0, 0.01, 12.5, 100]::numeric[] LOOP
    UPDATE public.estimate_line_components SET waste_pct = v WHERE id = cid RETURNING waste_pct INTO got;
    IF got IS DISTINCT FROM v THEN RAISE EXCEPTION 'material waste % stored as %', v, got; END IF;
  END LOOP;
  UPDATE public.estimate_line_components SET waste_pct = 0 WHERE id = cid;
  RAISE NOTICE 'PROOF317 PASS material-accepts 0, 0.01, 12.5, 100';
END $$;

-- 5. Refused on a material resource: negative, above 100, NULL.
DO $$
DECLARE cid uuid := pg_temp.component_id('Proof317 A1 open job', 'C25 concrete'); v numeric; refused int := 0;
BEGIN
  FOREACH v IN ARRAY ARRAY[-0.01, 100.01]::numeric[] LOOP
    BEGIN
      UPDATE public.estimate_line_components SET waste_pct = v WHERE id = cid;
      RAISE EXCEPTION 'material waste % was accepted', v;
    EXCEPTION WHEN check_violation THEN refused := refused + 1;
    END;
  END LOOP;
  BEGIN
    UPDATE public.estimate_line_components SET waste_pct = NULL WHERE id = cid;
    RAISE EXCEPTION 'NULL waste was accepted';
  EXCEPTION WHEN not_null_violation THEN refused := refused + 1;
  END;
  IF refused <> 3 THEN RAISE EXCEPTION 'expected 3 refusals, got %', refused; END IF;
  RAISE NOTICE 'PROOF317 PASS material-refuses -0.01 (check), 100.01 (check), NULL (not null)';
END $$;

-- 6. Non-material resources: any non-zero waste refused, 0 accepted, for each of the five other types.
DO $$
DECLARE r record; refused int := 0; accepted int := 0;
BEGIN
  FOR r IN SELECT c.id, c.component_type FROM public.estimate_line_components c
             JOIN public.estimate_lines l ON l.id = c.estimate_line_id
             JOIN public.estimates e ON e.id = l.estimate_id
             JOIN public.projects p ON p.id = e.project_id
            WHERE p.name = 'Proof317 A1 open job' AND c.component_type <> 'material' LOOP
    BEGIN
      UPDATE public.estimate_line_components SET waste_pct = 5 WHERE id = r.id;
      RAISE EXCEPTION 'non-material % accepted waste 5', r.component_type;
    EXCEPTION WHEN check_violation THEN refused := refused + 1;
    END;
    UPDATE public.estimate_line_components SET waste_pct = 0 WHERE id = r.id;
    accepted := accepted + 1;
  END LOOP;
  IF refused <> 6 OR accepted <> 6 THEN RAISE EXCEPTION 'non-material: refused %, accepted-zero %', refused, accepted; END IF;
  RAISE NOTICE 'PROOF317 PASS non-material-refuses-nonzero 6 rows (labour x2, plant, consumable, temp_works, subcontract); zero accepted';
END $$;

-- 7. Main's pre-contract lock still refuses a waste write to the accepted job (A2), even as superuser.
DO $$
DECLARE cid uuid := pg_temp.component_id('Proof317 A2 accepted job', 'Porcelain tile');
BEGIN
  BEGIN
    UPDATE public.estimate_line_components SET waste_pct = 5 WHERE id = cid;
    RAISE EXCEPTION 'locked component accepted a waste write';
  EXCEPTION WHEN check_violation THEN NULL;  -- lock raises ERRCODE 23514
  END;
  RAISE NOTICE 'PROOF317 PASS precontract-lock refuses waste write on accepted job';
END $$;

-- 8. Row level security, as owner A and owner B through main's real policies.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'd1470000-0000-4000-8000-00000000000a', true);
DO $$
DECLARE cid uuid := pg_temp.component_id('Proof317 A1 open job', '100mm dense blocks'); got numeric; n int;
BEGIN
  SELECT count(*) INTO n FROM public.estimate_line_components;
  IF n <> 13 THEN RAISE EXCEPTION 'owner A sees % components, expected 13 (own only)', n; END IF;
  -- New writer shape (#317 updateComponentAction with waste_pct), round trip as the owner.
  UPDATE public.estimate_line_components SET waste_pct = 12.5 WHERE id = cid RETURNING waste_pct INTO got;
  IF got IS DISTINCT FROM 12.50 THEN RAISE EXCEPTION 'owner A waste round trip got %', got; END IF;
  -- Old writer shape (main updateComponentAction: no waste_pct) leaves waste as it is.
  UPDATE public.estimate_line_components SET quantity = 11 WHERE id = cid RETURNING waste_pct INTO got;
  IF got IS DISTINCT FROM 12.50 THEN RAISE EXCEPTION 'old-shape update changed waste to %', got; END IF;
  UPDATE public.estimate_line_components SET waste_pct = 0, quantity = 10 WHERE id = cid;
  RAISE NOTICE 'PROOF317 PASS rls-owner-a sees own 13 rows; new-shape round trip 12.50; old-shape update keeps waste';
END $$;
DO $$
DECLARE got numeric; lid uuid := pg_temp.line_id('Proof317 A1 open job', 'Blockwork wall, built up');
BEGIN
  -- Old writer shape (main addComponentAction column set): omitting waste_pct stores 0.
  INSERT INTO public.estimate_line_components
    (estimate_line_id, component_type, description, quantity, unit, unit_rate, manhours_per_unit, sort_order)
  VALUES (lid, 'material', 'Old-writer insert', 1, 'nr', 2.00, 0, 9) RETURNING waste_pct INTO got;
  IF got IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'old-shape insert stored waste %', got; END IF;
  -- New writer shape (#317 addComponentAction with waste_pct on a material) round trip.
  INSERT INTO public.estimate_line_components
    (estimate_line_id, component_type, description, quantity, unit, unit_rate, manhours_per_unit, sort_order, waste_pct)
  VALUES (lid, 'material', 'New-writer insert', 1, 'nr', 2.00, 0, 10, 7.5) RETURNING waste_pct INTO got;
  IF got IS DISTINCT FROM 7.50 THEN RAISE EXCEPTION 'new-shape insert stored waste %', got; END IF;
  BEGIN
    INSERT INTO public.estimate_line_components
      (estimate_line_id, component_type, description, quantity, unit, unit_rate, manhours_per_unit, sort_order, waste_pct)
    VALUES (lid, 'labour', 'New-writer non-material', 1, 'hr', 30.00, 1, 11, 5);
    RAISE EXCEPTION 'non-material insert with waste accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  DELETE FROM public.estimate_line_components WHERE description IN ('Old-writer insert', 'New-writer insert');
  RAISE NOTICE 'PROOF317 PASS writers old-shape insert stores 0; new-shape insert 7.50; non-material insert refused';
END $$;
DO $$
DECLARE cid uuid := pg_temp.component_id('Proof317 A2 accepted job', 'Adhesive');
BEGIN
  BEGIN
    UPDATE public.estimate_line_components SET waste_pct = 2 WHERE id = cid;
    RAISE EXCEPTION 'owner A changed waste on the locked job';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'PROOF317 PASS rls-owner-a lock refuses own accepted job';
END $$;
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'd1470000-0000-4000-8000-00000000000b', true);
DO $$
DECLARE n int; a_comp uuid; a_line uuid; changed int;
BEGIN
  SELECT count(*) INTO n FROM public.estimate_line_components;
  IF n <> 4 THEN RAISE EXCEPTION 'owner B sees % components, expected 4', n; END IF;
  RESET ROLE;
  a_comp := pg_temp.component_id('Proof317 A1 open job', 'C25 concrete');
  a_line := pg_temp.line_id('Proof317 A1 open job', 'Blockwork wall, built up');
  SET LOCAL ROLE authenticated;
  UPDATE public.estimate_line_components SET waste_pct = 50 WHERE id = a_comp;
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 0 THEN RAISE EXCEPTION 'owner B changed owner A waste (% rows)', changed; END IF;
  BEGIN
    INSERT INTO public.estimate_line_components
      (estimate_line_id, component_type, description, quantity, unit, unit_rate, manhours_per_unit, sort_order, waste_pct)
    VALUES (a_line, 'material', 'B into A', 1, 'nr', 1, 0, 1, 5);
    RAISE EXCEPTION 'owner B inserted into owner A line';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'PROOF317 PASS rls-owner-b sees own 4 rows; cannot update or insert on owner A';
END $$;
RESET ROLE;

DO $$
BEGIN
  IF NOT has_column_privilege('authenticated', 'public.estimate_line_components', 'waste_pct', 'UPDATE')
     OR has_table_privilege('anon', 'public.estimate_line_components', 'SELECT') THEN
    RAISE EXCEPTION 'column/table privileges not as expected';
  END IF;
  RAISE NOTICE 'PROOF317 PASS privileges authenticated may update waste_pct via table grant; anon has no SELECT';
END $$;

ROLLBACK;
