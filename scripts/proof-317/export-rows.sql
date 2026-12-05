-- D147 #317 proof: the rows the app calculation check reads (projects, estimates, lines, components).
-- One JSON document on stdout. Superuser read of synthetic data in a disposable database.
\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
SELECT json_build_object(
  'projects', (SELECT coalesce(json_agg(to_jsonb(p) ORDER BY p.name), '[]') FROM public.projects p WHERE p.name LIKE 'Proof317 %'),
  'estimates', (SELECT coalesce(json_agg(to_jsonb(e) ORDER BY e.project_id, e.id), '[]') FROM public.estimates e
                 JOIN public.projects p ON p.id = e.project_id WHERE p.name LIKE 'Proof317 %'),
  'lines', (SELECT coalesce(json_agg(to_jsonb(l) ORDER BY l.estimate_id, l.description), '[]') FROM public.estimate_lines l
             JOIN public.estimates e ON e.id = l.estimate_id JOIN public.projects p ON p.id = e.project_id WHERE p.name LIKE 'Proof317 %'),
  'components', (SELECT coalesce(json_agg(to_jsonb(c) ORDER BY c.estimate_line_id, c.sort_order, c.description), '[]')
                   FROM public.estimate_line_components c)
);
