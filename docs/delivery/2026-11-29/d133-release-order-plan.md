# D133: release order for the held database packages (#176/#238 and #185 → #222 → #223 → #224)

Status: **PLAN ONLY. Nothing here has been executed, and nothing here approves anything.** Every stage needs Rob's own yes on that stage, given when the stage is reached. Approving one stage approves nothing after it.

Written 29 Nov 2026 by Claude Sonnet 5.5 for D133, from source at main `c7452b06` and the held PR heads listed below. It was read with `git show`/`git diff` only.

## 0. What is known, and what is not

- **The current applied state of every database is UNKNOWN.** That covers production, QA and any isolated target. No database was read for this plan.
  - The only production fact cited is the dated 28 Nov D129 receipt: deployment READY. That is not a schema readback.
- **Stage 0 must establish the applied state by readback before anything else.**
- **Nothing on main applies migrations automatically.** No workflow on main runs `supabase db push` or a migration apply against a hosted database.
  - The CI replay jobs use disposable containers only.
  - Merging to main **does** auto-deploy the application (Vercel). So merging code is a production release, even though it applies no SQL.
- **Main already holds migration files whose hosted state is unknown,** and some are marked as held drafts:
  - `20261114032000_platform_terms_per_version_acceptance.sql`: "DRAFT ONLY — not applied by automation; Rob approves before `supabase db push`" (A023).
  - `20261114201500_a074_proposal_cover_photo.sql`.
  - `20261118003000_con044_programme_planner_draft.sql`: "Applies only when Rob runs migrations; app code detects the column before writing."
- **Consequence: never run a blanket `supabase db push` for any stage below.** It applies every pending file, which would include main's own held drafts. Each stage applies only its named file or files, read back before and after.
- **Timestamp order is broken for the held files.**
  - #176's `20261115120000` and `20261116140000`, and #185's `20261116103000`, all sort before main's `20261118003000`.
  - If `20261118003000` is already applied anywhere, the CLI refuses the older files unless `--include-all` is used, and `--include-all` also sweeps in every other pending file.
  - Section 5 lists the repackaging choice.

## 1. Inventory: what each held PR adds

Heads are the open-PR heads in the D132 ledger. The stack is cumulative: each of #185, #222, #223 and #224 **contains every PR before it**. Merging #224 therefore releases all five, and merging any later PR releases the earlier ones too.

| PR | Head | New SQL in this PR | Rollback present | Code that needs the SQL | Is the code safe if the SQL is missing? |
|---|---|---|---|---|---|
| #238 | `0ee85f6d` | `20261122120000_d92_proposal_price_parity.sql`: replaces `publish_proposal_publication` and adds the canonical-sum parity check | Yes: `supabase/rollbacks/20261122120000_…rollback.sql` restores the exact pre-D92 function, with no data change | None. It is SQL only. | **The SQL is safe on main's schema.** It reads `to_jsonb(estimate)->>'markup_method'`, so a missing column means compound, as on main. |
| #176 | `d85bf23b` | **M1** `20261115120000_d36_markup_method.sql`: `profiles.markup_method NOT NULL DEFAULT 'on_net'` and `estimates.markup_method` nullable, with no backfill. **M2** `20261116140000_d36_phase1_project_graph_markup_method.sql`: redefines `create_phase1_project_graph` with the same signature, so that new initial estimates copy the company method. | Yes: `scripts/rollback/d36-markup-method/down-20261115120000-markup-columns.sql` and `down-20261116140000-phase1-graph-rpc.sql`. The D101 drill workflow proves apply → rollback → roll-forward in a disposable Postgres. | The profile form always posts `markup_method` and `profile-update.ts` writes it. `simple-actions.ts` (first price line) and `costs/actions.ts` (`createEstimateAction`) write `estimates.markup_method`. `financial.ts` prices `on_net` or `compound`. | **No.** Without M1, profile save, the first price line and new estimates fail (missing column). Reads through `company-markup-method.ts` degrade safely. |
| #185 | `3ed35bdf` | `20261116103000_con018_profile_vat_settings.sql`: `profiles.vat_registered`, `default_vat_rate`, `default_vat_reverse_charge` | **No rollback script** | VAT settings reads and writes, all behind `CONSTRUCTA_PROFILE_VAT_SETTINGS=1` (`company-vat-settings.ts`, `profile-update.ts`) | **Yes while the gate is off.** With the gate on and the columns missing, profile save and the publication select fail. |
| #222 | `e0db914b` | None. Its delta over #185 is `scripts/verify-phase1-smoke.sql` plus **two committed PDFs under `temp-files/`** (`14_Example_Road_bathroom_refit_Proposal_*.pdf`, added by merge commit `08674087`). | n/a | none new | Yes. **Review the two committed PDFs before any merge;** they look like local working files. |
| #223 | `ef675cb6` | `20261120032000_con073_pipeline_stage_history.sql`: `project_pipeline_stage_events` table, append-only, owner RLS | **No rollback script** | `pipeline-stage-history.ts` writes events | **Yes.** It catches a missing table (`42P01`) as a schema gate and shows "history not confirmed". |
| #224 | `e70b5fca` | `20261120040000_con068_estimate_line_included.sql`: `estimate_lines.included boolean NOT NULL DEFAULT false` | **No rollback script.** Dropping the column would lose the contractors' "Included (not charged)" choices. | `simple-actions.ts` inserts and selects `included` unconditionally; `estimate-mapping.ts`, the proposal document and publication read it | **No.** Without the column, line saves and the reload select fail. |

Out of scope, listed so nobody applies it by accident: #228 `c0cc4cd5` adds `20261120174500_founding_cohort_ai_monthly_pence_caps.sql` (A043 AI caps). It has its own approval.

## 2. The couplings that set the order

1. **Schema before the code that writes it.** M1 before #176 code; the VAT columns before the #185 gate is turned on; con068 before #224 code. Con073 is gated, so its order is free.
2. **#238's function before #176 code.**
   - Main's `publish_proposal_publication` is compound-only, and #176 code prices new estimates `on_net` by default.
   - If #176 code is live without #238's function, every new on-net proposal is **refused at publish**. That is a parity failure: it fails closed, never a wrong price.
3. **M2 after #176 code, not before.** This refines "schema first".
   - M2 makes `create_phase1_project_graph` stamp new initial estimates with the company method, and the default is `on_net`.
   - Suppose M1, M2 and #238 are applied while **main** code is still live. Main code ignores `markup_method` and prices compound, but #238's function honours the stored `on_net`. Publication of every new project created through the graph would then be refused.
   - So M2 is applied only once #176 code is live. Before M2, the old function leaves the column NULL, which both main and #176 code read as compound. That is consistent.
4. **The stack forces the merge order** #176 → #185 → #222 → #223 → #224. A later PR cannot merge without releasing the earlier ones.

## 3. Staged order

Each stage lists: the approval needed, whether it is SQL or code, how to undo it, and what failure looks like. A stage starts only after the previous stage's readback is recorded.

### Stage 0: preconditions (no change)
- **Approval:** Rob, on each item.
- **Restore proof (A079).** A verified backup of the target database, and a successful restore into an isolated database. B3 in the D132 review.
- **Isolated rehearsal target.** Every SQL stage below is rehearsed in order on a disposable or isolated database first. The D101 and D92 SQL drills already cover M1, M2 and #238 in containers; they do not cover #185, #223 or #224, which have no drill.
- **Credential containment confirmed (A105/A106).**
- **Readback of the target:** the list of applied migrations; whether each column and table above exists; and the current definitions of `publish_proposal_publication` and `create_phase1_project_graph`, with hashes saved as the function backup that the #238 rollback header requires.
- **Write the missing rollback scripts** for #185, #223 and #224, and drill them in a disposable database, before their stages. That is a code PR of its own.
- **Exit:** applied state known and recorded. If any held file is found already applied, **stop and re-plan.** This plan assumes none are.

### Stage 1: SQL. Apply #238's function only
- **Approval:** Rob's yes for this SQL on this target.
- **Applies:** `20261122120000_d92_proposal_price_parity.sql`, and nothing else.
- **Effect on live main code:** none intended. Compound prices still match. Publication now also checks the canonical sum.
- **Undo:** `supabase/rollbacks/20261122120000_…rollback.sql`, which restores the exact previous function. Published snapshots are untouched.
- **Failure looks like:** a publication refused on a legacy estimate that used to publish. Stop, roll back, and investigate with the D92 test (`scripts/test-proposal-publication-sql.sh`).
- **Note:** merging the #238 PR itself releases only the SQL file and docs, with no app behaviour change. Its merge is a separate yes.

### Stage 2: SQL. Apply #176 M1 only
- **Approval:** Rob.
- **Applies:** `20261115120000_d36_markup_method.sql`, and nothing else. Not M2.
- **Effect on live main code:** none. The new profile default is unused, and estimates stay NULL, which means compound.
- **Undo:** `down-20261115120000-markup-columns.sql`. Safe while no row holds a non-NULL estimate method, which is true until #176 code is live.
- **Failure looks like:** the apply errors, or the readback is missing a column. Stop.

### Stage 3: code. Merge #176 (auto-deploys)
- **Approval:** Rob's yes on PR #176 specifically. That includes the D36 behaviour:
  - new estimates default to `on_net`, a lower sell price for the same percentages;
  - the method sentence is printed on **every** proposal, legacy ones included (D132 K4).
- **Precondition:** stages 1 and 2 are read back on the **production** target.
- **Undo:** Vercel instant rollback to the previous production deployment.
  - **Caveat:** estimates created while #176 was live keep `markup_method = 'on_net'`. Main code ignores it and prices compound, while #238's function honours on_net. **Publication of those estimates is refused** after an app rollback, until #176 is restored or those rows are reviewed.
  - The undo is clean only if no on_net estimate was created in the window.
- **Failure looks like:**
  - profile save or new-estimate errors mean M1 is missing: roll back the app;
  - publication refusals on new estimates mean #238 is missing: roll back the app.

### Stage 4: SQL. Apply #176 M2
- **Approval:** Rob.
- **Applies:** `20261116140000_d36_phase1_project_graph_markup_method.sql`. **Only after stage 3 is live.**
- **Undo:** `down-20261116140000-phase1-graph-rpc.sql`, which restores the previous function.
- **Failure looks like:** project creation errors (stop and undo), or a new project's estimate method that differs from the company setting.

### Stage 5: SQL, then code, then setting. #185 VAT
1. **SQL:** `20261116103000_con018_profile_vat_settings.sql`, after its new rollback script is drilled. Approval: Rob.
2. **Code:** merge #185 with the VAT gate **off**. Approval: Rob's yes on #185. Undo: app rollback; safe, because nothing writes the columns while the gate is off.
3. **Setting:** `CONSTRUCTA_PROFILE_VAT_SETTINGS=1`. This is a settings change, so Rob does it himself. Undo: remove the variable and redeploy.
- **Failure looks like:** profile save or publication select errors after the gate is turned on. Turn the gate off.

### Stage 6: code. Merge #222
- **Approval:** Rob's yes on #222. **Resolve the two committed PDFs first.**
- **No SQL.**
- **Undo:** app rollback.

### Stage 7: SQL, then code. #223 pipeline history
1. **SQL:** `20261120032000_con073_pipeline_stage_history.sql`, after its rollback script is drilled. Approval: Rob.
2. **Code:** merge #223. Approval: Rob. The code is schema-gated, so this order is a preference, not a requirement.
- **Undo:** app rollback. Dropping the SQL loses the recorded history events, so treat it as one-way once events exist.

### Stage 8: SQL, then code. #224 "Included (not charged)"
1. **SQL:** `20261120040000_con068_estimate_line_included.sql`, after its rollback script is drilled. Approval: Rob.
2. **Code:** merge #224. Approval: Rob. **The code requires the column.**
- **Undo:** app rollback. Removing the column loses included flags, so treat it as one-way once used.
- **Failure looks like:** line save or reload errors. Roll back the app; the column stays.

## 4. Things this plan does not allow

- Merging #176, or any later PR, before stages 1 and 2 are read back on production. Merging means deploying.
- A blanket `supabase db push`, or `--include-all`.
- Applying M2 before #176 code is live.
- Treating green CI, the container drills or this plan as approval.
- Any future stage being approved by an earlier one.

## 5. Repackaging options for Rob (decisions, not recommendations to execute)

1. **Timestamp order.** Re-issue the held migrations under new timestamps after main's latest, so they apply in order, with matching edits to the D101 drill paths and rollback names. Or keep the files and apply each one by hand after readback, never through `db push`. Either way it is a code PR and needs its own review.
2. **Split #176.** Today #176 carries its SQL files, the D101 workflow and the code together. A split would put the SQL and drill in one PR, merged first and applied by hand, and the code in a second PR merged at stage 3. That keeps "code that needs schema" in its own merge.
3. **Unstack #185, #223 and #224.** Each currently contains #176. Rebuilt from main once #176 has landed, each could merge on its own approval.
4. **Write the rollbacks** for con018, con073 and con068 before their stages (stage 0).
