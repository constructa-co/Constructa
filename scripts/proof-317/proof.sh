#!/usr/bin/env bash
# D147 #317 existing-data proof: BACKUP -> RESTORE -> MIGRATE -> VERIFY on disposable databases.
#
# Synthetic data only. Two separate, disposable PostgreSQL instances on loopback:
#   PROOF_SOURCE_URL         fresh database on instance 1 (main's migrations are replayed into it)
#   PROOF_RESTORE_ADMIN_URL  maintenance database on instance 2; the proof creates proof317_restored there
#   PROOF_OUT                directory for receipts (created; must not exist yet)
#   PROOF_RESTORED_DB        optional; proof317_restored (default) or proof317_restored_<suffix>, created new
# Needs psql, pg_dump and pg_restore on PATH (the CI job uses the pinned supabase/postgres image's own).
#
# Fails closed on: any non-loopback URL, connection-option overrides, libpq PG* overrides, a non-fresh
# source, an existing proof317_restored, or a migration fixture that is not byte-identical to #317's.
# It never connects anywhere else and never drops a database or a column.
set -euo pipefail

PINNED_MIGRATION_SHA256="87613f3df5d1393a97889614571bdcc31d2ac4a91d2c9e7b2f0cde8fff53be47"
FIXTURE="scripts/proof-317/fixtures/20261129120000_d134_material_waste_pct.sql"
FIRST_MIGRATION="supabase/migrations/20260117000000_foundations_estimator.sql"
RESTORED_DB="${PROOF_RESTORED_DB:-proof317_restored}"
[[ "$RESTORED_DB" =~ ^proof317_restored(_[a-z0-9]{1,24})?$ ]] || { echo "PROOF317 FAIL: PROOF_RESTORED_DB must be proof317_restored or proof317_restored_<a-z0-9>." >&2; exit 1; }

die() { echo "PROOF317 FAIL: $*" >&2; exit 1; }
step() { echo "== PROOF317 $*"; }
sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

for v in PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS PGPASSFILE PGSSLMODE PGTARGETSESSIONATTRS; do
  [[ -z "${!v:-}" ]] || die "libpq override $v is set; refusing."
done
loopback_url() {
  [[ "$1" != *'?'* && "$1" != *'#'* ]] || return 1
  [[ "$1" =~ ^postgres(ql)?://[^@/]+@(localhost|127\.0\.0\.1):([0-9]+)/([A-Za-z0-9_]+)$ ]] || return 1
}
src="${PROOF_SOURCE_URL:-}"; adm="${PROOF_RESTORE_ADMIN_URL:-}"; out="${PROOF_OUT:-}"
loopback_url "$src" || die "PROOF_SOURCE_URL must be postgresql://user:pass@localhost|127.0.0.1:PORT/db with no options."
src_port="${BASH_REMATCH[3]}"
loopback_url "$adm" || die "PROOF_RESTORE_ADMIN_URL must be postgresql://user:pass@localhost|127.0.0.1:PORT/db with no options."
adm_port="${BASH_REMATCH[3]}"; adm_db="${BASH_REMATCH[4]}"
[[ "$src_port" != "$adm_port" ]] || die "source and restore must be separate instances (ports $src_port / $adm_port)."
rst="${adm%/$adm_db}/$RESTORED_DB"
loopback_url "$rst" || die "derived restore URL failed the loopback guard."
[[ -n "$out" && ! -e "$out" ]] || die "PROOF_OUT must be a new directory."
for tool in psql pg_dump pg_restore; do command -v "$tool" >/dev/null || die "$tool is required."; done
[[ -f "$FIXTURE" ]] || die "missing $FIXTURE"
fixture_sha="$(sha256 "$FIXTURE")"
[[ "$fixture_sha" == "$PINNED_MIGRATION_SHA256" ]] || die "migration fixture sha256 $fixture_sha is not #317's $PINNED_MIGRATION_SHA256."
[[ ! -e supabase/migrations/20261129120000_d134_material_waste_pct.sql ]] \
  || die "the #317 migration is already in supabase/migrations; this proof must start from main's schema."
mkdir -p "$out"

q() { psql "$1" -X -q -v ON_ERROR_STOP=1 "${@:2}"; }
fresh="$(psql "$src" -X -At -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")"
[[ "$fresh" == "0" ]] || die "source database is not fresh ($fresh public tables)."
exists="$(psql "$adm" -X -At -c "SELECT count(*) FROM pg_database WHERE datname = '$RESTORED_DB'")"
[[ "$exists" == "0" ]] || die "$RESTORED_DB already exists on the restore instance; refusing to overwrite."

{
  echo "client_psql=$(psql --version)"
  echo "client_pg_dump=$(pg_dump --version)"
  echo "client_pg_restore=$(pg_restore --version)"
  echo "server_source=$(psql "$src" -X -At -c 'SELECT version()')"
  echo "server_restore=$(psql "$adm" -X -At -c 'SELECT version()')"
  echo "source_port=$src_port restore_port=$adm_port"
  echo "migration_fixture_sha256=$fixture_sha"
} > "$out/versions.txt"
cat "$out/versions.txt"

step "1 replay main's migrations into the source (pre-#317 schema)"
q "$src" -f scripts/fixtures/supabase-storage.sql >/dev/null
first=""; count=0
for m in $(find supabase/migrations -maxdepth 1 -type f -name '*.sql' | LC_ALL=C sort); do
  [[ -n "$first" ]] || first="$m"
  q "$src" -f "$m" > "$out/replay-last.log" 2>&1 || { tail -40 "$out/replay-last.log" >&2; die "migration $m failed after $count."; }
  count=$((count + 1))
done
[[ "$first" == "$FIRST_MIGRATION" ]] || die "first migration is $first, expected $FIRST_MIGRATION."
echo "replayed=$count" | tee "$out/replay.txt"

step "2 seed synthetic pre-migration data through main's own objects"
q "$src" -f scripts/proof-317/seed.sql > "$out/seed.log" 2>&1 || { cat "$out/seed.log" >&2; die "seed failed."; }
grep 'PROOF317 seed' "$out/seed.log"

normalise() { grep -v -E '^(--|\\restrict|\\unrestrict|SET |SELECT pg_catalog.set_config)' | sed '/^$/d'; }
schema_hash() { pg_dump --schema-only -n public -n auth -n storage "$1" | normalise > "$2"; sha256 "$2"; }

step "3 baseline of the source"
q "$src" -f scripts/proof-317/digest.sql > "$out/baseline-source.digest"
q "$src" -f scripts/proof-317/security-surface.sql > "$out/security-before.txt"
q "$src" -f scripts/proof-317/export-rows.sql > "$out/rows-baseline.json"
schema_source="$(schema_hash "$src" "$out/schema-source.sql")"
echo "tables=$(wc -l < "$out/baseline-source.digest" | tr -d ' ') schema_sha256=$schema_source digest_sha256=$(sha256 "$out/baseline-source.digest")"

step "4 the new writer shape fails on a copy without the column"
q "$src" -f scripts/proof-317/missing-column.sql 2>&1 | tee "$out/missing-column.log" | grep 'PROOF317 PASS' || die "missing-column check did not pass."

step "5 BACKUP: pg_dump custom format of the application schemas"
pg_dump -Fc -n public -n auth -n storage -f "$out/backup.dump" "$src"
dump_sha="$(sha256 "$out/backup.dump")"
pg_restore -l "$out/backup.dump" > "$out/backup.toc"
echo "dump_sha256=$dump_sha dump_bytes=$(wc -c < "$out/backup.dump" | tr -d ' ') toc_entries=$(grep -vc '^;' "$out/backup.toc")" | tee "$out/backup.txt"

step "6 RESTORE into a new, empty database on the separate instance"
psql "$adm" -X -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE $RESTORED_DB TEMPLATE template0"
psql "$src" -X -At -c "SELECT unnest(setconfig) FROM pg_db_role_setting WHERE setdatabase = (SELECT oid FROM pg_database WHERE datname = current_database()) AND setrole = 0" > "$out/source-db-settings.txt"
while IFS= read -r setting; do
  [[ -n "$setting" ]] || continue
  name="${setting%%=*}"; value="${setting#*=}"
  [[ "$name" =~ ^[a-z_.]+$ ]] || die "unexpected database setting name: $name"
  psql "$adm" -X -q -v ON_ERROR_STOP=1 -c "ALTER DATABASE $RESTORED_DB SET $name = $value"
done < "$out/source-db-settings.txt"
q "$rst" -f scripts/proof-317/restore-target-bootstrap.sql
# A new database already has an empty public schema, so the dump's own CREATE SCHEMA public (and its
# comment) is skipped from the restore list; nothing is dropped. Every other entry is restored, and the
# schema comparison below still covers the public schema's owner, ACL and every object in it.
grep -vE '^[0-9]+; [0-9]+ [0-9]+ (SCHEMA - public|COMMENT - SCHEMA public) ' "$out/backup.toc" > "$out/restore.list"
skipped=$(( $(grep -vc '^;' "$out/backup.toc") - $(grep -vc '^;' "$out/restore.list") ))
[[ "$skipped" == "2" ]] || die "expected to skip 2 TOC entries (SCHEMA public and its comment), skipped $skipped."
pg_restore --exit-on-error -L "$out/restore.list" -d "$rst" "$out/backup.dump" > "$out/restore.log" 2>&1 || { cat "$out/restore.log" >&2; die "pg_restore failed."; }
q "$rst" -f scripts/proof-317/digest.sql > "$out/restored.digest"
q "$rst" -f scripts/proof-317/security-surface.sql > "$out/security-restored.txt"
schema_restored="$(schema_hash "$rst" "$out/schema-restored.sql")"
diff "$out/baseline-source.digest" "$out/restored.digest" > "$out/restore-equivalence.diff" || die "restored data differs from the source (see restore-equivalence.diff)."
# The schema must be identical line for line. schema-compare.sh allows exactly one recorded deparse-only
# line pair (job_assistant_attempts_labels, redundant AND parentheses) and compares every other line exactly.
diff "$out/schema-source.sql" "$out/schema-restored.sql" > "$out/restore-schema.diff" || true
bash scripts/proof-317/schema-compare.sh "$out/schema-source.sql" "$out/schema-restored.sql" > "$out/restore-schema-tolerance.txt" \
  || { cat "$out/restore-schema-tolerance.txt" >&2; die "restored schema differs from the source (see restore-schema.diff)."; }
cat "$out/restore-schema-tolerance.txt"
diff "$out/security-before.txt" "$out/security-restored.txt" > /dev/null || die "restored security surface differs."
echo "PROOF317 PASS restore-equivalence all $(wc -l < "$out/restored.digest" | tr -d ' ') tables identical (rows+content); schema identical except the recorded exact pair ($(cat "$out/restore-schema-tolerance.txt")); security surface identical"

step "7 MIGRATE: apply #317's exact SQL to the restored copy only, then again (idempotent)"
q "$rst" -f "$FIXTURE" > "$out/migrate-1.log" 2>&1 || { cat "$out/migrate-1.log" >&2; die "migration failed."; }
q "$rst" -f "$FIXTURE" > "$out/migrate-2.log" 2>&1 || { cat "$out/migrate-2.log" >&2; die "second apply failed (not idempotent)."; }
echo "PROOF317 PASS migrate applied twice without error"
src_cols="$(psql "$src" -X -At -c "SELECT count(*) FROM information_schema.columns WHERE table_name = 'estimate_line_components' AND column_name = 'waste_pct'")"
[[ "$src_cols" == "0" ]] || die "the source was migrated; only the restored copy may be."

step "8 VERIFY: SQL-level checks on the migrated copy"
q "$rst" -f scripts/proof-317/verify.sql > "$out/verify.log" 2>&1 || { cat "$out/verify.log" >&2; die "verify failed."; }
grep -o 'PROOF317 PASS.*' "$out/verify.log"
q "$rst" -f scripts/proof-317/digest.sql > "$out/migrated.digest"
diff "$out/baseline-source.digest" "$out/migrated.digest" > "$out/migrate-equivalence.diff" || die "migration changed existing data outside waste_pct (see migrate-equivalence.diff)."
q "$rst" -f scripts/proof-317/security-surface.sql > "$out/security-after.txt"
diff "$out/security-before.txt" "$out/security-after.txt" > "$out/security.diff" || die "migration changed policies, grants, triggers or RLS (see security.diff)."
echo "PROOF317 PASS migrate-equivalence every table's rows and every non-waste column identical to the pre-migration source; security surface unchanged"
q "$rst" -f scripts/proof-317/export-rows.sql > "$out/rows-migrated.json"
q "$rst" -f scripts/proof-317/set-waste.sql 2>&1 | grep -o 'PROOF317 PASS.*'
q "$rst" -f scripts/proof-317/export-rows.sql > "$out/rows-waste.json"

{
  echo "{"
  echo "  \"result\": \"PASS\","
  echo "  \"replayed_migrations\": $count,"
  echo "  \"migration_fixture_sha256\": \"$fixture_sha\","
  echo "  \"dump_sha256\": \"$dump_sha\","
  echo "  \"baseline_digest_sha256\": \"$(sha256 "$out/baseline-source.digest")\","
  echo "  \"restored_digest_sha256\": \"$(sha256 "$out/restored.digest")\","
  echo "  \"migrated_digest_sha256\": \"$(sha256 "$out/migrated.digest")\","
  echo "  \"schema_source_sha256\": \"$schema_source\","
  echo "  \"schema_restored_sha256\": \"$schema_restored\","
  echo "  \"security_surface_sha256\": \"$(sha256 "$out/security-before.txt")\","
  echo "  \"rows_baseline_sha256\": \"$(sha256 "$out/rows-baseline.json")\","
  echo "  \"rows_migrated_sha256\": \"$(sha256 "$out/rows-migrated.json")\","
  echo "  \"rows_waste_sha256\": \"$(sha256 "$out/rows-waste.json")\","
  echo "  \"pass_lines\": $(grep -ho 'PROOF317 PASS[^"]*' "$out"/*.log | wc -l | tr -d ' ')"
  echo "}"
} > "$out/receipt.json"
cat "$out/receipt.json"
echo "PROOF317 SQL proof complete. No column or database was dropped; the source was never migrated."
