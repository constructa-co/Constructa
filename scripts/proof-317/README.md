# #317 existing-data proof (D147)

Proves, on **synthetic data in disposable PostgreSQL only**, that #317's `waste_pct` migration
(`fixtures/20261129120000_d134_material_waste_pct.sql`, byte-identical to `34add99c`, blob `3a2ab059`)
can be applied to a database that already holds contractor data, after a backup has been restored.

1. Replay main's 120 migrations into a fresh source database and seed two owners, three jobs (one accepted,
   so locked) and 17 resources of all six types through main's own signup trigger, project RPC and RLS.
2. Record a baseline: per-table row counts and content digests, the schema, the security surface of
   `estimate_line_components`, and the rows the app check reads. Show the new writer's shape fails without the column.
3. **Backup:** `pg_dump -Fc` of `public`, `auth` and `storage`; record its sha256.
4. **Restore** into a new, empty database on a separate instance, then prove data, schema and security surface
   identical (`schema-compare.sh` allows one recorded deparse-only line pair and nothing else).
5. **Migrate** the restored copy only, twice (idempotent).
6. **Verify** at SQL level (`verify.sql`): column shape, existing rows 0, CHECK boundaries, materials only,
   owner isolation, the pre-contract lock, old and new writer shapes, privileges, and that no other data moved.
7. The app check (`app-invariance.proof.ts`) runs main's real pricing and publication code, and #317's pinned
   waste module, over the exported rows: prices, VAT and the client snapshot are unchanged; waste moves only
   wasted materials' build-ups and never reaches the client snapshot.

CI: `.github/workflows/d147-317-existing-data-proof.yml` (pinned `supabase/postgres` services, `contents: read`,
no secrets, loopback only). Nothing here touches a hosted database, and nothing is dropped: rollback is a forward fix.
