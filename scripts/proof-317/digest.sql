-- D147 #317 proof: per-table row count and content digest for the application schemas.
-- Output lines: schema.table|rows|md5. waste_pct is left out so a pre-migration copy and a
-- migrated copy are compared on exactly the same columns; every other column, including the
-- generated line_total and total_manhours, is in the digest.
\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
CREATE FUNCTION pg_temp.proof_digest() RETURNS TABLE(tbl text, n bigint, digest text)
LANGUAGE plpgsql AS $$
DECLARE r record; cols text;
BEGIN
  FOR r IN SELECT c.oid, n.nspname, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname IN ('public', 'auth', 'storage') AND c.relkind IN ('r', 'p')
            ORDER BY n.nspname, c.relname LOOP
    SELECT string_agg(format('%I', a.attname), ', ' ORDER BY a.attnum) INTO cols
      FROM pg_attribute a
     WHERE a.attrelid = r.oid AND a.attnum > 0 AND NOT a.attisdropped
       AND NOT (r.nspname = 'public' AND r.relname = 'estimate_line_components' AND a.attname = 'waste_pct');
    tbl := r.nspname || '.' || r.relname;
    EXECUTE format('SELECT count(*), coalesce(md5(string_agg(h, %L ORDER BY h)), %L) FROM (SELECT md5(ROW(%s)::text) AS h FROM %I.%I) s',
                   '', 'empty', cols, r.nspname, r.relname) INTO n, digest;
    RETURN NEXT;
  END LOOP;
END $$;
SELECT tbl || '|' || n || '|' || digest FROM pg_temp.proof_digest();
