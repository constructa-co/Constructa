-- Operator-only temporary-session helper. Caller must BEGIN, use approved two-ID allowlist, verify, then COMMIT or ROLLBACK.
CREATE OR REPLACE FUNCTION pg_temp.repair_missing_accounts(ids uuid[])
RETURNS TABLE(repaired_user uuid, created_org uuid, changed boolean)
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE uid uuid; org uuid; u record; p record;
BEGIN
 IF cardinality(ids) IS DISTINCT FROM 2 OR (SELECT count(DISTINCT x) FROM unnest(ids) x)<>2 THEN RAISE EXCEPTION 'Exactly two distinct approved IDs required'; END IF;
 PERFORM 1 FROM auth.users a WHERE a.id=ANY(ids) ORDER BY a.id FOR UPDATE;
 IF (SELECT count(*) FROM auth.users a WHERE a.id=ANY(ids))<>2 THEN RAISE EXCEPTION 'Approved user missing'; END IF;
 FOREACH uid IN ARRAY ids LOOP
  SELECT * INTO u FROM auth.users a WHERE a.id=uid;
  SELECT * INTO p FROM public.profiles q WHERE q.id=uid;
  IF FOUND THEN
   IF p.active_organization_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.organization_members m WHERE m.user_id=uid AND m.organization_id=p.active_organization_id) THEN
    repaired_user:=uid; created_org:=NULL; changed:=false; RETURN NEXT; CONTINUE;
   END IF;
   RAISE EXCEPTION 'Partial profile requires separate reconciliation';
  END IF;
  IF EXISTS(SELECT 1 FROM public.organization_members m WHERE m.user_id=uid) THEN RAISE EXCEPTION 'Existing membership requires separate reconciliation'; END IF;
  INSERT INTO public.profiles(id,email,full_name) VALUES(uid,u.email,u.raw_user_meta_data->>'full_name');
  INSERT INTO public.organizations(name) VALUES(concat(COALESCE(NULLIF(u.raw_user_meta_data->>'full_name',''),split_part(u.email,'@',1)),chr(39),'s Team')) RETURNING id INTO org;
  INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,uid,'Owner');
  UPDATE public.profiles SET active_organization_id=org WHERE id=uid;
  repaired_user:=uid; created_org:=org; changed:=true; RETURN NEXT;
 END LOOP;
END $$;
