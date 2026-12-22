-- D289: restore the hardened future-signup bootstrap; no existing-user backfill.
BEGIN;
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  new_org_id uuid;
  full_name_val text;
BEGIN
  full_name_val := NEW.raw_user_meta_data->>'full_name';

  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, NEW.email, full_name_val);

  INSERT INTO public.organizations (name)
  VALUES (
    COALESCE(NULLIF(full_name_val, ''), split_part(NEW.email, '@', 1))
      || '''s Team'
  )
  RETURNING id INTO new_org_id;

  INSERT INTO public.organization_members (organization_id, user_id, role)
  VALUES (new_org_id, NEW.id, 'Owner');

  UPDATE public.profiles
     SET active_organization_id = new_org_id
   WHERE id = NEW.id;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO service_role;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
COMMIT;
