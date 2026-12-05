# D133: release order for the held database packages (#238, #176, #185, #222, #223, #224)

Status: **PLAN ONLY. Nothing here has been executed, and nothing here approves anything.** **No tested release candidate exists, and none is approved.** Every stage needs Rob's own yes on that stage, given when the stage is reached. Approving one stage approves nothing after it.

Written 29 Nov 2026 by Claude Sonnet 5.5 for D133. It was read from main `c7452b06` and the six held heads with `git show`, `git diff`, `git merge-base` and `git merge-tree` only.

**Revision 2.** This corrects revision 1 (`a3e5bdfc`), which wrongly described #176 → #185 → #222 → #223 → #224 as an exact stack in which each PR adds one feature. That is false; see section 1.

**D134 addendum (29 Nov 2026, Claude Sonnet 5.5).** This copy is the plan as of `be1e04ae` (held draft #300), unchanged except that it slots in the held D134 material-wastage migration and code: one row in section 2, coupling 5, blocker 11, stage 8 and section 7. It is Markdown only and carries none of the held product code or history. Where this copy and #300 differ, the only differences are those D134 additions.

## 0. What is known, and what is not

- **The current applied state of every database is UNKNOWN.** That covers production, QA and any isolated target. No database was read for this plan.
  - The only production fact cited is the dated 28 Nov D129 receipt: deployment READY. That is not a schema readback.
  - **Stage 0 must establish the applied state by readback before anything else.**
- **Nothing on main applies migrations automatically.** No workflow on main runs `supabase db push` or a hosted migration apply. The CI replay jobs use disposable containers.
  - Merging to main **does** auto-deploy the application (Vercel). Merging code is a production release, even though it applies no SQL.
- **Main already holds migration files whose hosted state is unknown,** and some are marked as held drafts:
  - `20261114032000_platform_terms_per_version_acceptance.sql` ("DRAFT ONLY … Rob approves before `supabase db push`", A023);
  - `20261114201500_a074_proposal_cover_photo.sql`;
  - `20261118003000_con044_programme_planner_draft.sql` ("Applies only when Rob runs migrations").
- **Never run a blanket `supabase db push` or `--include-all` for any stage.** It applies every pending file, including main's own held drafts. Each stage applies only its named file or files, with readback before and after.
- **Timestamp order is broken.** The held `20261115120000`, `20261116103000` and `20261116140000` all sort before main's `20261118003000`. If that one is applied anywhere, the CLI refuses them unless `--include-all` is used, and that is ruled out above.

## 1. What each head actually contains (merge effect onto main `c7452b06`)

### Ancestry
`git merge-base --is-ancestor` returns false for **every** ordered pair of the six heads, so **there is no stack**.
- #176, #185, #222, #223 and #224 all share the merge base `ae746fc9`, main as of 24 Nov.
- #238's base `af3d3429` is already on main.
- **None of #176's nine own commits is in #185, #222, #223 or #224.** For example: `92af0c4a` adds the company markup method, `9468b512` stamps it on blank-project graph estimates, and `cf922aa0`/`f6dda4d5` add the D101 drill.
- Even so, those four heads carry **#176's latest D36 content through separate commits.** Of #176's 43 changed files:
  - 37 are byte-identical in #185, #222 and #223 (32 in #224);
  - the rest differ only by those heads' own additions (VAT in the profile and publication files, CON-068 in the pricing files);
  - all 19 `src` files that mention `markup_method` are present in every head.
- **Merging any one of #185, #222, #223 or #224 therefore releases all of D36 (#176) as well,** whether or not #176 itself merged.

### Merge effect of each head
Each row is `git merge-tree` of main and the head. All six merge into main with no conflict.

| Head | Files changed on main | New SQL under `supabase/` | Other carried content (release contents, not only its title feature) |
|---|---|---|---|
| **#238** `0ee85f6d` | 5 | `20261122120000_d92_proposal_price_parity.sql`, plus `supabase/rollbacks/…rollback.sql` | `scripts/test-proposal-publication-sql.sh`. **No app code.** |
| **#176** `d85bf23b` | 43 (27 under `src/`) | M1 `20261115120000_d36_markup_method.sql`, M2 `20261116140000_d36_phase1_project_graph_markup_method.sql` | The D36 markup code. The new workflow `.github/workflows/d101-markup-undo-drill.yml`, `scripts/d101/*`, and `scripts/rollback/d36-markup-method/*`. |
| **#185** `3ed35bdf` | 75 (43 under `src/`) | M1, M2, **`20261116103000_con018_profile_vat_settings.sql`** | Everything above that #176 carries, except its 9 commits' history. **CON-018** VAT settings (`company-vat-settings.ts`, profile and publication selects). **CON-025** interview storage-missing tolerance (`company-interview/storage-ready.ts`, `service.ts`, `settings/profile/interview/page.tsx`). **CON-026** cover upload placement (`proposal-site-photos.ts`, `proposal/review-send-client.tsx`, `proposal/page.tsx`, `proposal/actions.ts`, `proposal-review.ts`). **D68 schema-sequence fixtures** under `scripts/fixtures/d68-schema-sequence/`: SQL copies of `20261115120000`, `20261116103000`, `20261116140000`, `20261118003000` con044, `20261120032000` **con073** and `20261120040000` **con068**, plus manifests. The con073 and con068 copies are byte-identical to #224's migrations; neither is on main. **Changed replay scripts** that CI runs: `scripts/ci-replay-in-container.sh`, `scripts/verify-migration-replay.sh`, `scripts/test-replay-bootstrap.sh`. **Two root PDFs:** `14_Example_Road_bathroom_refit_Proposal_22222222-V1.pdf` and `…_Draft.pdf`. |
| **#222** `e0db914b` | 79 | Same 3 as #185 | Everything #185 carries, including the root PDFs. Two-dot from #185 adds `docs/cursor-change-log.md`, `docs/delivery/2026-11-20/con044-durable-planner-draft.md`, `scripts/verify-phase1-smoke.sql`, and **two more PDFs under `temp-files/`**. Its own doc says con044's migration and code are already on main ("No application code was changed"). |
| **#223** `ef675cb6` | 85 | #185's 3, plus **`20261120032000_con073_pipeline_stage_history.sql`** | Everything #222 carries, including all four PDFs. Plus CON-073: `pipeline-stage-history.ts` and `dashboard/board-actions.ts`. |
| **#224** `e70b5fca` | 95 (59 under `src/`) | #223's 4, plus **`20261120040000_con068_estimate_line_included.sql`** | Everything #223 carries **except all four PDFs,** which #224 deletes. Plus CON-068 "Included (not charged)": `simple-actions.ts`, `estimate-mapping.ts`, `estimate-client.tsx`, `simple-estimate.ts`, `types.ts`, `domain.ts`. |

**Sequential merge probe.** These are scratch commits on no branch.
- Main + #238 is clean. Then + #176 is clean.
- Then + #185 **conflicts in `docs/cursor-change-log.md`**, the change log only.
- Releasing them as separate PRs in that order needs at least a change-log refresh at #185. Later heads were not probed past that point.

## 2. What the SQL and code need (correct regardless of packaging)

| SQL | Rollback in source | Code that needs it | Is the code safe if the SQL is missing? |
|---|---|---|---|
| #238 `publish_proposal_publication` (function only) | Yes, an exact pre-D92 restore | none | **The SQL is safe on main's schema.** It reads `to_jsonb(estimate)->>'markup_method'`, so a missing column means compound, as on main. |
| M1 `markup_method` columns | Yes (`down-20261115120000…`). It refuses unless every estimate method is NULL. | The profile form always posts `markup_method` and `profile-update.ts` writes it. `simple-actions.ts` (first price line) and `costs/actions.ts` (`createEstimateAction`) write `estimates.markup_method`. | **No.** Profile save, the first price line and new estimates fail. |
| M2 `create_phase1_project_graph` stamps the company method | Yes (`down-20261116140000…`, run first) | none directly | See coupling 3 |
| con018 VAT columns | **None** | VAT reads and writes, gated by `CONSTRUCTA_PROFILE_VAT_SETTINGS=1` | Yes while the gate is off |
| con073 `project_pipeline_stage_events` | **None** | `pipeline-stage-history.ts` | Yes: `42P01` is treated as a schema gate |
| con068 `estimate_lines.included` | **None**, and dropping it loses contractors' choices | `simple-actions.ts` inserts and selects `included` unconditionally | **No.** Line save and reload fail. |
| D134 `estimate_line_components.waste_pct` (`20261129120000_d134_material_waste_pct.sql`) | **None** as a script. The migration header states the drop and its data loss; prefer a forward fix | The D134 build-up panel saves `waste_pct` on material resources (`costs/actions.ts` `updateComponentAction`) | **Partly.** Reading tolerates a missing column (waste reads as 0, rates unchanged). **Saving a waste % fails** until the column exists, so the code must not release first. |

### Couplings
1. **Schema before the code that writes it.**
   - M1 before any D36 code. That means before #176, #185, #222, #223 or #224 merges, because **all five carry D36 code**.
   - con068 before #224's code.
   - The VAT columns before the VAT gate is turned on.
2. **#238's function before any D36 code.** Main's function is compound-only. With D36 code live and without #238, an on-net proposal is **refused at publish when the rounded canonical total differs from the submitted total**. Zero allowances or other matching totals need not trigger that refusal; they do not prove the methods are compatible. The parity check fails closed on a mismatch.
3. **M2 after D36 code, not before.**
   - Suppose M1, M2 and #238 are applied while main code is live. M2 stamps new graph-created estimates `on_net`, main code prices compound, and #238 honours on_net, so publication can be refused where the rounded canonical total differs from the submitted total.
   - Before M2, the old function leaves the column NULL, which reads as compound everywhere.
4. **Packaging, not history, decides the order.** No head contains another, but each of #185 to #224 contains D36. Merging any of them is a D36 release.
5. **D134 wastage: its migration before its code.** The column has a constant default of 0 and a CHECK (0–100, material resources only), so applying it alone changes no price or behaviour on main. The D134 code needs it to save a waste %. It is independent of D36, VAT, CON-073 and CON-068, and it sorts after every held file, so it does not depend on their order. It still must not be applied by `db push` (section 0).

## 3. Release blockers (all open)

1. **No tested release candidate is approved.** Green per-PR CI is not approval.
2. **Database applied state UNKNOWN**, and there is no A079 backup/restore proof.
3. **D36 is in five PRs.** #185, #222, #223 and #224 each re-release #176's content without its commits. Approving #176 alone does not cover what they carry, and approving any of them approves D36 too.
4. **Carried schema beyond each PR's title.**
   - #185 carries con073 and con068 **as fixture SQL** in `scripts/fixtures/d68-schema-sequence/`, plus a copy of main's con044.
   - #222 carries #185's content: con018 SQL and the fixtures.
   - #223 carries con018.
   - #224 carries con018 and con073.
5. **Changed CI replay scripts** in #185 to #224: `ci-replay-in-container.sh`, `verify-migration-replay.sh` and `test-replay-bootstrap.sh` change what the migration replay jobs check. They need a workflow-effect review before any merge.
6. **Committed PDFs.**
   - #185, #222 and #223 add the two root `14_Example_Road_bathroom_refit_Proposal_*.pdf`.
   - #222 and #223 also add the same two under `temp-files/`.
   - #224 removes all four.
   - Review before any merge, or drop them in a repackage.
7. **No rollback scripts** for con018, con073 or con068.
8. **The sequential change-log conflict** at #185 after #176.
9. **The broken timestamp order** (section 0).
10. **Unknown pending dependencies:**
    - whether main's own held migrations (`20261114032000`, `20261114201500`, `20261118003000`) are applied anywhere;
    - whether the D68 fixture sequence assumes any of them;
    - whether #185's CON-025 interview tolerance and CON-026 cover changes depend on any schema not listed here. I found none in source; none is confirmed by a database.
11. **D134 wastage is held like the rest:** no rollback script, applied state UNKNOWN, no isolated rehearsal yet, and its code must wait for its own column (coupling 5).

## 4. Staged order (only for SQL and for code packaged as in section 5)

Each stage lists its approval, undo and failure state. A stage starts only after the previous stage's readback is recorded. If Rob does not repackage, every code stage's "merge" must name the actual head and its full merge effect from section 1.

### Stage 0: preconditions (no change)
- Rob's approval on each item.
- A079 restore proof.
- An isolated rehearsal of every SQL stage, in order.
- Credential containment confirmed (A105/A106).
- Readback of the target: applied migrations; whether each column and table exists; the current definitions of `publish_proposal_publication` and `create_phase1_project_graph`, saved as function backups.
- The missing rollback scripts written and drilled.
- **Exit:** applied state recorded. If any held file is already applied, **stop and re-plan.**

### Stage 1: SQL. #238's function
- **Approval:** Rob.
- **Applies:** `20261122120000_d92_proposal_price_parity.sql` only.
- **Effect:** none intended on main code.
- **Undo:** `supabase/rollbacks/20261122120000_…rollback.sql`.
- **Failure:** a legacy publication is refused. Roll back and investigate with `scripts/test-proposal-publication-sql.sh`.
- **Merge of #238:** its merge effect is that SQL plus its rollback and test script. No app code. It is a separate yes.

### Stage 2: SQL. M1 only
- **Approval:** Rob.
- **Undo:** `down-20261115120000…`.
- **Effect on main code:** none.

### Stage 3: code. The first D36 code release
- **Approval:** Rob's yes on the **exact head** being merged. Packaged as section 5 option 2, or #176 as is.
- **What Rob is approving:**
  - new estimates default to `on_net`;
  - the method sentence printed on every proposal (D132 K4).
- **Precondition:** stages 1 and 2 read back on production.
- **Undo:** Vercel instant rollback. **Caveat:** estimates created as on_net while D36 was live can be refused at publish after the app is rolled back, where the rounded canonical total differs from the submitted total.
- **Failure:**
  - profile save or new-estimate errors mean M1 is missing;
  - on-net publication refusals require checking #238 and the recorded methods; a refusal alone does not identify the cause.
- Either way, roll back the app.

### Stage 4: SQL. M2
- Only after stage 3 is live.
- **Undo:** `down-20261116140000…`.

### Stage 5: VAT (CON-018, with CON-025/026 as carried in #185)
SQL `20261116103000`, after its rollback is drilled → code with the gate off → Rob sets `CONSTRUCTA_PROFILE_VAT_SETTINGS=1`.

### Stage 6: CON-073
SQL `20261120032000`, after its rollback is drilled → code. The code is schema-gated, so this order is a preference.

### Stage 7: CON-068
SQL `20261120040000`, after its rollback is drilled → code. **The code requires the column.**

### Stage 8: D134 material wastage
- **Approval:** Rob, separately for the SQL and for the code merge. Approving any earlier stage does not approve this one, and this one does not need D36 or any earlier stage.
- **SQL first:** `20261129120000_d134_material_waste_pct.sql` only, applied by hand after readback, never by `db push`. Rehearse it in isolation first, and write and drill a rollback script before applying.
  - **Readback:** the column exists with default 0 and the CHECK; every existing row reads 0; owner isolation on `estimate_line_components` is unchanged.
  - **Effect on main code:** none. All built-up rates are unchanged.
- **Then code:** the exact D134 head, only after the SQL readback on production.
  - **Undo:** Vercel instant rollback. Saved waste percentages stay in the column and price nothing until code reads them again. Line prices already applied with waste keep their stored rate, as any applied rate does.
  - **Failure:** "Resource save was not confirmed" on a waste % save means the column is missing. Roll back the app and check the SQL readback.
- **Never:** a separate client line for waste, or waste in the client PDF, Excel BoQ export, publication or portal. The D134 tests pin that.

The con044 migration and code are already on main. Applying `20261118003000` is main's own held SQL, a separate yes, and outside this sequence.

## 5. Repackaging options for Rob (decisions, not executed)

1. **Rebuild the code PRs from current main as single-feature branches:**
   - D36 code;
   - CON-018 VAT, with CON-025/026 split out or explicitly included;
   - CON-073;
   - CON-068.
   Each holds only its own SQL and code, with no carried D36 content, no root or `temp-files` PDFs and no unrelated fixture copies. The D68 fixtures and replay-script changes would go in their own CI PR with a workflow review. This makes each merge effect equal its title.
2. **Split D36** into an SQL-plus-drill PR, merged first and applied by hand, and a code PR merged at stage 3.
3. **Re-time the held migrations** after main's latest, with matching drill and fixture paths. Or apply each file by hand after readback, never through `db push`.
4. **Write the missing rollbacks** for con018, con073 and con068.
5. **Close or supersede** whichever of #185 to #224 the rebuilds replace. Originals stay untouched until Rob decides.

## 6. D133 code-only refresh candidates (29 Nov, R1)

The inventory above describes the original held heads. The current approval candidates are these fresh, single-parent branches from main `c7452b06213af7d853e26735b0533586458036a4`:

| Original | Refreshed draft | Exact head |
|---|---|---|
| #185 | #312 | `dd58505770b66bd81fef25814d86a5ce7b217bc6` |
| #222 | #313 | `e0abff7e053450cf44fcd9fe7fee3c391b318701` |
| #223 | #314 | `e0aacd910bf01c7be37af3e6f7acf3d0b2ef3c68` |
| #224 | #309 | `ca9365dcc74d6e6aff500532890b2525ecdeded3` |

R1 verified each against the automatic merge of its original head into current main. Every code blob is retained. Shared change logs are reconciled; unrelated legacy PDFs are omitted from the new #312–#314 trees. The originals and their files remain unchanged. The fresh commits and source bundles contain no added PDF objects. This resolves the PDF-packaging blocker for these refreshed drafts, without changing their carried code or approving their release.

The D36/VAT/CON-025/026/D68 overlap remains; #314 also carries CON-073, and #309 carries CON-073 and CON-068. These are not isolated single-feature approvals. #176 (`d85bf23b`) and #238 (`0ee85f6d`) remain the original held candidates. All schema-order, applied-state, backup/restore, rollback and commercial decisions above still apply. No database has been inspected or changed for this update.

The refreshed code heads passed R1's exact-head Node 24 build, typecheck, affected tests and source/history secret scans. Individual GitHub checks are tracked separately in the decision pack; those checks are not a tested combined release or approval. No original PR was closed, no merge was performed, and no settings or hosted writes were enabled.

## 7. D134 material wastage (held draft, 29 Nov, Claude)

- **Branch:** `codex/d134-material-wastage-20261129`, one normal commit on main `c7452b06213af7d853e26735b0533586458036a4`. Not pushed. R1 owns the review, the backup and the held draft PR.
- **SQL:** `supabase/migrations/20261129120000_d134_material_waste_pct.sql`. It adds the column only, with no new table, policy, function or grant. It has never been applied anywhere by this work.
- **Code:** waste % on material resources in the rate build-up, blank by default. It is folded into the built-up rate once, when the contractor applies the rate. There is an internal waste report in Advanced estimating. Nothing changes in the client PDF, Excel BoQ export, publication or portal.
- **Order:** stage 8 above. Migration first, then code.
