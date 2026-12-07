# A quote-building system for small and large contractors

Design draft · 5 December 2026 · D168 · Codex author · Cursor review: ACCEPT WITH NOTES; implementation contracts clarified below

**Outcome:** a contractor can build, explain and revise a defensible quote, from an £8–15k driveway to a £60–120k extension or a £1.5m builders-works package. One calculation engine serves all three. Small jobs get fewer questions, not a different or less trustworthy calculator.

This is a product and calculation design, not implementation or release approval. Source observations are pinned to main `3991e81b633fc591c73e6fc83dc05d363fde6704`. A1 import hardening is a separate draft, #346 at `7bd91a5472ace47c3ecb9bbf67353de6292b1b5d`, not part of that main. Proposed records below are contracts to design against, **not authorised schemas or migrations**. Existing defaults, cohort import OFF and the six-stage cohort limit stay unchanged. No form, signup, payment, publication, settings, live database or held #317 change follows from this document.

## 1. What the contractor is trying to do

The central question is “What must I do, what will it cost me, when can I do it, and what should I charge?” Reproducing one spreadsheet's final number is a useful check, not the product's purpose. A quote can be honest with some missing detail if that uncertainty is visible; it cannot invent a labour split or quietly present a suggested price as verified.

| Reference job | Minimum useful input | Additional detail only when needed | What a completed quote should explain |
|---|---|---|---|
| Driveway, approximately £8–15k | Location, dimensions/area and finish, existing surface, excavation/disposal assumptions, access, drainage, contractor's rate or prices, expected crew and working days | Material depth and quantities, supplier delivery/disposal quote, excavator hire, weather/access allowance | Scope and exclusions, lump sum or a few measured lines, VAT treatment, start assumption and short programme; internal cost/profit check without a commercial-workbook screen |
| Single-storey extension, approximately £60–120k | Scope/drawings and revision, measured trade quantities or contractor allowances, own trade rates/build-ups, subcontract quotes, known duration and crew availability | Ground conditions, temporary works, scaffold/hire, weekly welfare/supervision, client selections and PC/provisional sums, dependencies and lead times | Trade-by-trade price, explicit allowances and qualifications, realistic six-stage cohort programme, internal labour/prelims and margin explanation |
| Builders-works package, approximately £1.5m | Client BoQ and revision, locked client quantities/references, drawing/legend scope, master programme and permitted windows, verified L/P/M/S inputs, contractor commercial rules | Multiple day/night crews, paid gang minimum, shift supervision, airside access/passes, split deliveries, standing plant, off-hire rules, separated work windows and phased fluctuation | Client all-in rates or agreed lump sum, qualifications, programme, and a fully traceable internal cascade from measured work through programme costs and risk to sell |

The ranges are examples of scale, not recommended prices. The private issued Shoreline Rev 0 is the large-job acceptance case; its originals and derived line/resource data must never enter a PR, CI fixture, screenshot or model conversation.

### Inputs and the easiest capture route

| Input | Small job | Extension | Large package | Suggestion versus contractor decision |
|---|---|---|---|---|
| Scope and evidence | Guided questions and optional photos/drawing reference | Questions grouped by trade; attach or reference drawing revisions | Upload/refer to authorised BoQ/drawings/programme, then review an intake ledger | Suggestions may organise scope and flag omissions. Contractor confirms scope, revision, exclusions and measured quantities. No automatic drawing measurement is assumed available. |
| Quantities | Enter area/length/count or one lump-sum item | Measurements and reusable trade assemblies | Deterministic all-visible-tab import; headers, merged cells and totals reconciled; retain original references/units | Contractor confirms measurements. Imported client quantities remain locked unless an explicit revised-quantity version is made; never alter them to make money tie. |
| Rates/build-up | Own saved rate or explicit job amount | Own cost library and labour/material/plant/subcontract build-up | Import/map components and link supplier/subcontract quotations to their scope | Suggest own-library matches with source/date/unit. No invented split percentages or live web-price lookup. A supplier quote, contractor-entered assumption and verified rate remain visibly different evidence. |
| Labour | Crew size, hours per working day, planned days, contractor rate | Productivity/hours by trade and stage; shared crews where relevant | Hours/output rates, day/night rates and crews, active windows, paid minimum and supervision rules | Suggestions can propose a stage order. Contractor chooses crew, productive hours, availability, shift rules and rates. Missing hours means “duration not derived”, not a confident five-day promise. |
| Plant and subcontract | Job amount or declared hire basis | Quote amount; hire periods and delivery/collection | Supplier billing calendar, minimum periods, off-hire/notice basis, mobilisation/logistics and subcontract inclusions | No inferred off-hire or part-period rule. Supplier whole-week hire is distinct from a labour paid-minimum rule. |
| Commercial choices | Existing defaults shown, with a simple internal check | Explicit prelims, OH, risk, profit/discount and VAT treatment | Inspectable bases, phase-specific fluctuation, internal embedded buffers and agreed client presentation | Contractor verifies tax treatment and price choices. Templates can suggest checklist items, never silently add cost or set profit. |

Use one New Project entry. Quick Quote currently redirects there; do not resurrect a competing template-first app. A starter template fills editable activities/units/checklist questions inside that journey. Selecting “driveway” must not create hidden rates, a second calculator or a compulsory labour model.

For import, preview all tabs and account for every row. Hidden tabs must **never** become importable, including explicit selection; show a skip notice. Main's hidden-selection bypass is a bug addressed by draft346, not a feature to preserve. Let the contractor map an unrecognised header; retain duplicate references as separate source rows. Show cached-formula limitations, line-total disagreements and ambiguous subtotal scopes. Import the reviewed items, not a client's subtotal as a priced item. Capture the file/revision and mapping provenance in the working design; persistent provenance requires an approved storage design, not an assumed new column.

## D176 cohort delivery decision — 7 December 2026

CTO decision supersedes the earlier proposed persistence/atomic-replacement gates below for the founding cohort. Gate1b private quote revisions, persistence and RPC work are **PARKED** pending Rob's schema/live-database approval; do not draft migrations now. Atomic replacement is **post-cohort**, not a cohort prerequisite. Keep the existing delete-and-reapply path with explicit confirmation and readback after save; this decision does not authorise deletion or hosted writes in this workflow. The recomputed, never-applied preview in #352 is the cohort answer. No claim of durable quote-wide revision or transactional replacement follows. Existing source-only #349 supplies explicit markup-base arithmetic; #350 supplies a crew-duration foundation and is being normally refreshed, not a proven end-to-end programme consumer.

## 2. One engine, with explicit price meaning

**Direct cost is what the contractor expects to spend on measured work. Client sell is what the customer is charged. They are never interchangeable fields.** Today simple amount/rate entry and component build-up exist, but an imported client's already marked-up rate must not quietly enter a cost cascade and receive profit again.

At capture, identify each amount as one of:

- **Cost build-up:** labour, plant, materials/consumables, subcontract and other existing component types; hours have an explicit per-bill-unit or whole-job basis.
- **Contractor-entered cost allowance:** a known cost with an incomplete split; preserve it and show that hours/capacity cannot yet be derived.
- **Client sell amount/rate:** a deliberately fixed selling price. Preserve that sell commitment; show any internal cost separately. Do not reverse-engineer cost from a guessed margin or mark it up again.
- **Face-value PC/provisional sum:** apply the existing face-value rule. Price attendance or contractor work as separate measured work, not a hidden uplift on that allowance.

Existing estimates keep their current arithmetic. New explicit semantics need a versioned compatibility adapter and approved persistence before rollout; this document does not relabel saved estimates or change defaults.

**Minimum proposed input contract:** `priceMeaning = cost_build_up | cost_allowance | fixed_client_sell | face_value | UNKNOWN`; `hoursBasis = per_bill_unit | whole_job` when hours exist. A fixed sell has its own `clientSellPence` and a separate optional internal cost; missing cost is not zero. “Do not mark up” is derived from meaning, never a second editable flag that could contradict it. New ambiguous imports start `UNKNOWN` and require contractor confirmation; a header containing “sell”, “cost” or “rate” is a hint, not authority. An UNKNOWN draft can be saved, but cannot support a verified calculated quote. Only the explicit legacy adapter retains old cost semantics for existing estimates. Persisting these meanings is gate1b below, not a new field authorised here.

For subcontract work choose one authoritative cost representation, `package_allowance` **or** `component_build_up`, with a source quotation ID/revision and inclusions. The other representation may be reference evidence, not another charged cost. Possible overlapping inclusions raise a duplicate-cost warning for the contractor. Matching numbers alone never suppress a cost; different scopes can legitimately have the same price.

```mermaid
flowchart TD
    A[Scope and source evidence] --> B[Reviewed quantities and price meaning]
    B --> C[Measured direct costs and labour hours]
    C --> D[Stages, crews, calendars and permitted windows]
    D --> E[Derived paid labour, supervision, hire and prelims]
    C --> F[One versioned cost cascade]
    E --> F
    F --> G[Explicit OH, phased fluctuation, risk and profit bases]
    G --> H[Approved sell, VAT and penny allocation]
    H --> I[Client projection]
    H --> J[Internal projection]
    I --> K[Proposal, client Excel and PDF]
    J --> L[Cost build-up and internal Excel]
```

### Calculation pipeline and required distinctions

1. **Normalise, without guessing.** Parse quantities/units/rates and identify price meaning. Calculate each cost component once. For a per-unit labour input, job hours = bill quantity × hours per unit; a whole-job hours input is not multiplied by quantity again. Missing inputs remain unknown. Do not count a subcontract quote both as a package and as the labour/materials it includes.
2. **Derive a proposed programme.** For one homogeneous crew, stage duration = ceiling of required labour hours / (crew size × productive hours per working shift). Multiple crews/shifts use their actual available capacity on eligible windows, not a blanket factor of two. Explicit manual durations remain visible overrides with a reason; show the implied capacity shortfall. Dependencies, permitted weekdays, regional holidays, blocked dates and night windows determine placement.
3. **Calculate programme costs from that proposal.** Use the union of unique worked date × shift windows. Overlapping stages must not pay the same gang or supervisor twice; a shared crew cannot supply its full capacity to both. Idle windows cost £0 under the active-window gang rule. Do not top up a partial working week to five shifts. A separately agreed standing weekly cost is its own declared rule, not an accidental side effect.
4. **Separate duration from the paid minimum.** A minimum paid gang is a cost floor. Its uplift is the extra paid operatives beyond labour already costed in each eligible window, at the declared shift rate. It does not add productive capacity or shorten dates. Supervision counts the declared supervisors per worked shift, separately from operatives; where current code supports one rate per unique shift, preserve that basis rather than imply arbitrary supervisor counts are delivered.
5. **Add prelims and hire on their actual bases.** Job-fixed, mobilisation, per-delivery, per-active-shift and weekly costs are separate rules. Show delivery/collection as logistics/prelims where that is the agreed allocation. Apply supplier minimum hire, calendar and off-hire notice/collection terms explicitly. A supplier whole-week charge does not authorise a labour part-week top-up.
6. **Apply commercial adjustments in a visible ordered cascade.** Each OH/risk/profit adjustment names its rate, base and calculated amount: measured direct; direct plus specified prelims/programme costs; or a stated running subtotal. Phased fluctuation names the dated work-window share, rate, base and amount. Contingency follows its selected base. No default escalation is inserted. Preserve embedded direct-cost buffers as internal provenance, and warn about possible duplicate risk; do not silently remove them or implement held material-wastage code.
7. **Choose mark-up or sell-margin explicitly.** A 25% mark-up on cost gives a 20% margin on sell: `sell = cost × 1.25`; a chosen 25% sell-margin instead gives `sell = cost / 0.75`. Label the difference. Do not switch existing estimates to a new interpretation. Discount and face-value sums retain their explicit ordered treatment. VAT is calculated after the ex-VAT selling amount, using the contractor's configured treatment; no new tax determination is inferred.
8. **Allocate and round once for the approved revision.** Derive client lines, an inspectable rounding ledger, VAT and totals from the same calculated result. Every displayed/exported total must use that revision. Nothing recomputes a different financial rule in a PDF template, spreadsheet button or final server check.

Until A3 delivers an explicitly selected sell-margin option, existing `profit_pct` means the legacy **cost mark-up** in its current compounded order. Renaming it “margin” would change the promise without changing the mathematics.

### Duration: one source of truth for suggestions and saved plans

| Input | Authority for the proposed duration engine | Missing or changed input |
|---|---|---|
| Required hours | Per-bill-unit hours × confirmed quantity, or whole-job hours once, according to `hoursBasis` | Unknown hours require a contractor-confirmed manual duration; the existing five-day placeholder is not authority for paid windows or costs. |
| Planned crew | Contractor-selected crew IDs, size and availability by eligible shift; a shared crew's capacity is available once per window | Show unassigned/overbooked capacity. Never substitute the paid gang minimum or count an overlapping crew twice. |
| Productive hours | Explicit productive hours per crew shift, with the selected calendar/timezone | No daily-to-night-shift inference or silent productivity default. A change invalidates the previous suggestion/result signature. |
| Duration override | Explicit saved duration plus reason and revision; same calendar placement engine as a derived duration | Keep the override visible; show hours shortfall or “cannot check”. A confirmed manual duration can drive time costs while unknown labour capacity stays a warning. |

The target crew-aware engine supplies both suggested stages and the saved-plan recalculation; it must not leave suggestions at one operative while saving a different crew-based plan. This is required A4 work, not a claim about current main.

**Synthetic idle-week example:** two unique day shifts in week1, two already-costed operatives per shift, paid minimum four and £100 per extra operative-shift give an uplift of `2 × 2 × £100 = £400`; one supervisor at £150 per worked shift costs £300. Overlapping stages do not increase those window counts. Idle week2 adds **£0 labour floor and £0 supervision**. If a supplier's explicitly chosen hire spans both weeks and bills whole weeks at £100/week, hire is **£200**, including the idle week. That supplier rule never creates five paid labour shifts. These are synthetic arithmetic inputs, not recommended rates.

### Programme cost refresh: required contract versus current limitation

Changing crew/dates must propose a comparison of previous versus proposed labour, prelims, sell and finish. The contractor accepts or rejects it; a date drag never silently reprices an accepted estimate. **Target requirement:** reapply replaces only the owned derived set and cannot duplicate uplift lines.

**Current limitation:** [applyProgrammeCostsAction](../../src/app/dashboard/projects/costs/programme-costs-actions.ts) is first-apply-only. It returns `alreadyApplied` when an old derived set needs removal; it cannot update/replace that set. The pure replacement-plan unit test in `programme-costs.test.ts` does not establish a transactional server replacement. Its later estimate-total refresh is also separate from the insert. Do not describe reapply as delivered.

Post-cohort only (D176; not required for founding cohort): proposed Rank2a replacement accepts the expected old input/revision signature and the reviewed new input/result signature. The server rereads authorised estimate/programme/owned derived entries, recomputes and verifies both versions, and atomically replaces that owned set, recalculates totals and advances the revision **in one transaction**. Ownership uses explicit derived-set/item identity and provenance, never a description match. Unrelated or manually edited lines remain untouched. Stale programme, a priced-line change, uncertain prior save or competing-tab apply refuses with the reviewed draft retained; no partial delete/insert or silent merge. Identical request IDs are idempotent. Any required RPC/database change needs a separate approved contract and execution authority; no SQL is authorised here.

### Proposed logical records, not database changes

| Record | Essential meaning | Reuse and boundary |
|---|---|---|
| Quote revision | Job, source revisions, currency, input version, compatibility/calculation version and approval state | Reuse project/estimate versions and existing save/readback protections. A durable immutable calculation snapshot and its exact storage contract are proposed, not assumed present. |
| Bill item | Stable item identity, client reference, description, original quantity/unit, quantity lock, section, source locator and cost/sell/allowance meaning | Reuse `estimate_lines`, current client refs/types and library links. Keep provenance and original values distinct from a computed client sell rate. New persistent fields need separate approval. |
| Cost component | Existing component type, quantity basis, rate/source/date, cost and labour hours basis | Reuse `estimate_line_components` and saved build-ups. Preserve existing labour/plant/material/consumable/temp-works/subcontract/consultancy types; grouping into L/P/M/S must not discard their identity. |
| Stage and crew assignment | Required hours, selected crews/shifts, planned/manual duration, dependencies, active windows and calendar | Reuse saved programme phases, working-pattern v2 and existing crew inputs. Add only missing contracts such as stage crew-duration linkage, lag or blocked dates. Cohort remains six stages. |
| Time-related cost rule | Scope of dates/shifts, declared billing basis, rate, anchor, minimum and evidence | Reuse programme-cost inputs and hire/off-hire anchors; do not build another hire engine. Existing note-backed settings are not blanket permission to persist arbitrary new schemas. |
| Adjustment | `{kind, order, baseKind, phaseId?, rate OR fixedAmountPence}`, exactly one of rate/fixed amount, eligible phase share, provenance and rounding rule | `baseKind` names measured direct, specified direct+programme/prelims entries, or the prior running subtotal. A phase share binds to versioned windows/cost entries. Reject duplicate/forward/circular order or ambiguous bases; do not guess. Adapt `financial.ts` while retaining the legacy default adapter. |
| Calculation result | Input/version signature, cost ledger, hours/windows, ordered adjustments, VAT, sell allocation, warnings and rounding ledger | One in-memory contract first. Approved persistence and hosted server parity are separate work if existing storage cannot safely carry it. Never promise a notes-only workaround supplies revision integrity. |
| Output projection | Client allowlist or internal detail, both bound to the same result/version | Reuse publication/document and fresh client-workbook builders. Templates format a projection; they never own pricing rules. |

### Gate1a: money and in-memory result contract

Current `financial.ts` uses GBP numbers; programme costs use integer pence. The target core accepts tagged `MoneyPence` signed integers and explicit fixed-decimal quantity/rate/percentage coefficients with units/scales; adapters are the only GBP↔pence boundary. No unlabelled number crosses that boundary. Retain decimal/rational precision until a stated boundary. Proposed `decimal-pence-v2` rounds half **away from zero** at each cost-line amount, each paid window, each ordered adjustment before it becomes another adjustment's base, and VAT once on the final ex-VAT sum. Sum already-rounded pence and allocate in integer pence; never round that sum again. The rounding/calculation version travels with the result.

`legacy-v1` remains authoritative for existing/default quotes until a deliberate versioned choice is approved. Its adapter reproduces current arithmetic before exposing pence, rather than silently recomputing old quotes with new tie rules. Golden cases include the authorised default £1,161,487.52, negative credits and tie cases, face-value PC/PS, nonzero versus zero prelims overrides, and discounts. A v2 difference must be explicit and reconciled. The target does not claim existing floating-point functions already implement this contract.

### Gate1b: durable revision decision before approved integration/export

Choose a canonical durable calculation snapshot bound to input revision, estimate/programme versions, input/result signatures, calculation/rounding version and output projection policy. Approval/export must bind to that exact stored result; templates cannot silently recalculate a newer or older version. Gate1a previews may be in memory and labelled unapproved. **The new approved-revision/export contract cannot be claimed complete until gate1b is resolved.** Existing storage feasibility and any new persistence/RPC/schema proposal need explicit review and approval; an ad-hoc notes field is not revision integrity.

Both pricing edits and programme-cost application must compare their expected estimate/programme versions against the same canonical state. A competing tab that edits priced work invalidates a pending programme-cost apply, and vice versa. Refuse stale approval/export until review, preserve the user's input, and never restore a stale snapshot over newer work. These are target contracts; this document does not change existing export behaviour or authorise hosted writes.

```mermaid
flowchart LR
    Q[Quote revision] --> B[Bill items]
    B --> C[Cost components and evidence]
    B --> S[Stage assignments]
    S --> P[Crews and calendar windows]
    P --> T[Time-related cost rules]
    C --> R[Calculation result]
    T --> R
    A[Ordered commercial adjustments] --> R
    R --> O[Client and internal projections]
```

## 3. What the contractor and client receive

| Output | Driveway | Extension | Large package |
|---|---|---|---|
| Client quote/proposal | Short scope, lump sum or a few measured lines, exclusions, VAT and indicative sequence | Trade sections, PC/provisional sums, numbered qualifications, programme and payment-stage wording | Original client refs/locked quantities, all-in selling rates or agreed lump sum, numbered qualifications and permitted-window programme |
| Internal build-up | Known costs, missing-cost warnings, expected cost/profit and simple labour check | Components, subcontract inclusions, crew/time-related costs, price cascade and assumptions | Measured L/P/M/S plus derived windows, paid-floor uplift, supervision, hire/logistics, prelims, phased fluctuation, embedded buffers, contingency and profit bases |
| Programme | One bar or a few stages; no forced shift editor | Six-stage cohort summary with detail disclosed when needed | Full-profile detailed plan/windows where authorised; cohort summary must not imply that it proves a detailed airside plan |
| Exports | Client PDF and optional client Excel; internal Excel clearly labelled | Same figures in screen, quote, Excel and PDF | Reviewed client-rate crosswalk and internal cost ledger; every output tied to the approved revision and penny ledger |

### All-in rates without disclosing the contractor's costs

Offer a client lump sum or an itemised sell schedule; that is a presentation choice over the same approved sell. For a locked client BoQ, distribute eligible internal allowances/uplifts across the priced client items using a declared allocation basis, initially pro-rata measured direct cost. Keep face-value allowances and fixed sell commitments outside that pool unless explicitly configured otherwise. A zero-cost or negative item requires a chosen allocation treatment; never divide by zero or silently spread to excluded items.

The default proposed allocation is deterministic; current `client-boq-export.ts` uses its existing multiplier and is **not wired to this target**:

```text
anchors = approved fixed-client-sell amounts + face-value sums + explicit credit sell amounts
eligible = cost_build_up/cost_allowance items with positive direct cost and positive locked quantity
exclude fixed sell, face value, credits, zero/negative cost and UNKNOWN from weighting
resolve every excluded item's client treatment explicitly; do not silently drop an item
weightPool = sum(eligible directCostPence)
if weightPool <= 0: stop this allocation; require confirmed alternative positive weights
                   and rerun with their sum, or use an accepted lump-sum presentation
target = approvedContractSumExVatPence - sum(anchors)
uplift = target - sum(eligible directCostPence)  // signed: discount can make this negative
rawShare[i] = abs(uplift) * weight[i] / weightPool  // exact rational arithmetic
share[i] = floor(rawShare[i]); remainder = abs(uplift) - sum(share)
give one extra penny to each of the largest fractional remainders;
break equal remainders by stable item ID ascending, never duplicate client reference
allocated[i] = sign(uplift) * share[i]
clientAmount[i] = directCostPence[i] + allocated[i]
require sum(clientAmount) + sum(anchors) == approvedContractSumExVatPence exactly
```

Record each signed extra penny and the allocation policy/version in the internal ledger, not as a hidden client charge. If a signed allocation produces an invalid/unagreed negative client amount, return it for contractor-approved treatment rather than changing the target or quantity. Zero pool, missing costs and fixed sell are not solved by inferring a margin. Preserve every locked quantity; rate precision/total-authoritative presentation remains a separate acceptance choice below.

Keep the original client quantities and references. Store the internal cost-to-client-sell crosswalk privately in the calculation result. The client sees quantity, unit, all-in rate and amount, not a factor, OH/risk/profit rows, buffer notes or supplier rates. The contractor may choose separate client prelims only where the client's schedule permits them; absorbed allowances must not also appear as extra client lines.

There may be no two-decimal unit rate that reproduces an allocated penny amount for a locked quantity. Preserve the quantity; use a stated higher rate precision where the schedule permits, or an agreed total-authoritative/lump-sum presentation. Show any residual explicitly for contractor approval. Do not silently alter quantities, invent an unapproved client rounding line or claim a two-decimal-rate schedule ties when it cannot. An issued external schedule can retain its accepted rate-rounding result alongside the model result; the reconciliation explains that difference rather than modifying source inputs.

Build a **fresh** client workbook from allowlisted client fields. Never hide internal sheets inside it. Check cells, hidden sheets, names, comments and properties for margin/resource leakage. Internal Excel is labelled “Internal — not for client” and exposes its bases. Proposal/PDF/client Excel totals, VAT and approved item amounts must agree to the penny; an internal cost total is intentionally different from client sell and must be labelled accordingly.

The client field allowlist is approved business/client presentation details, original client reference, description, quantity/unit, approved all-in rate/amount, VAT, programme and agreed qualifications/terms. Internal cost, margin/mark-up, buffers, component/resource/supplier rates, source quote IDs, private notes and calculation signatures are excluded from client-visible cells and file metadata. The internal result binds the client output to its signature; that does not make the signature a client field.

## 4. Eight logical tasks, with screens combined for small jobs

These are eight logical tasks, **not eight compulsory screens**. A driveway can use one page of compact cards and a client preview, disclosing extra fields only when relevant. Basic crew size, duration and time-related costs belong in the cohort journey; do not gate them away with commercial depth. Client-BoQ intake and deeper full-profile planning retain their existing capability boundaries. No flag change is proposed.

```mermaid
flowchart LR
    A[1 Job] --> B[2 Scope and evidence]
    B --> C[3 Price the work]
    C --> D[4 Plan the work]
    D --> E[5 Review time-related costs]
    E --> F[6 Set the selling price]
    F --> G[7 Check the quote]
    G --> H[8 Preview and export]
    D -. Review proposed cost change .-> E
    G -. Resolve a specific missing input .-> C
```

| Logical task / screen group | Simple default | Depth on demand and acceptance behaviour |
|---|---|---|
| 1 Job | Name, customer/site, job type; one route into a saved job | No obligation to classify contract size. A template suggests activities/questions, never prices. Existing drafts/resume remain visible. |
| 2 Scope and evidence | “What are you doing?” plus measurements and exclusions | Add drawing revision, quotation evidence or a BoQ only in the allowed profile. Review imported rows/totals before accepting them; retain uncertain inputs rather than guessing. |
| 3 Price the work | Amount or quantity × rate, clear cost/sell meaning; use own saved rate | Open a line's build-up, select a verified library match or enter components/quote amount. Show “not split” and “hours missing”. No compulsory resource editor for a driveway. |
| 4 Plan the work | Crew size/productive hours and days, one bar or a few stages | Expand crew/shift assignment, dependencies, calendars and blocked windows. Show calculated versus overridden duration and capacity warnings. Do not use paid gang minimum as planned crew. |
| 5 Time-related costs | A short relevant checklist: hire, supervision, welfare, access/deliveries | Explain changed window counts and resulting cost deltas. Review/apply a derived-cost proposal once. An unchanged simple job can pass through without a new form. |
| 6 Selling price | Contractor-only cost, adjustments, sell, VAT and profit/margin labels | Expand each base/order, phase fluctuation, internal buffers and absorption choice. Existing defaults visible and unchanged until the contractor deliberately chooses an alternative. |
| 7 Check the quote | Plain-language checklist, missing assumptions and stale-save warnings | Click a warning to the input that caused it. Cost/programme sense checks warn, never silently edit figures or block an otherwise valid save. A failed/stale save or unresolved arithmetic/output inconsistency does prevent claiming an approved current export. |
| 8 Preview and export | Client view with scope, price, programme and qualifications | Switch between client and clearly marked internal outputs; show revision and rounding reconciliation before export. Export/download is not permission to publish, email or enable payments. |

**Three walkthroughs:** driveway uses a scope checklist, a handful of priced lines, crew/days, a short hire/prelims check and one client price; the extension expands trade build-ups, PC sums and stage sequencing; the large job starts with intake reconciliation, then cost mapping, crews/windows, commercial bases and a client-rate crosswalk. All return to the same review and export steps. No separate “enterprise calculator”.

**Mobile target:** use a single-column task flow, a compact sticky ex-VAT total/save state, large labelled touch targets and clear keyboard focus. Open one line/build-up at a time. Preserve reference/description text with wrapping; do not require horizontal scrolling to discover an error or total. Use a readable stage/date list at 375px and a Gantt at desktop, with equivalent information. Tables may disclose detail, but no essential action belongs only in hover. Retain unsaved entries and retry state; do not show a successful total before the save is acknowledged. Compare the same 375px and 1440px screens before/after UI changes. A1's specific offline intake proof is 14/14 browser cases at those widths, including the repaired long-reference overflow; it is not proof of this entire future journey.

## Video touchpoints — Phase 1 (D175, 6 December 2026)

Rob is recording the videos before Phase 1 go-live. The slots are launch scope even when some recordings are not ready. This design amendment adds video presentation only; it does not displace D174, tonight's 22:00 cost-split checkpoint or the pricing/programme work already scheduled this week. The original source observations above remain dated design evidence.

### Selling Constructa and guiding the contractor

| Touchpoint | Phase 1 slot and behaviour |
|---|---|
| Homepage | A main explanatory video slot. Keep the existing 40-second story as the hook; the main slot does not replace it. |
| `/apply` | A main video slot beside the application explanation. Preserve the current form and signup holds. |
| Application thank-you state | A video slot explaining what happens next, without changing the actual submission/account outcome. |
| Brief | One “Watch this first” slot: describe the job, scope, assumptions and exclusions. |
| Estimate | One “Watch this first” slot: enter and review prices, with cost/selling-price distinctions kept clear. |
| Programme | One “Watch this first” slot: review dates, duration, working assumptions and programme-cost effects. |
| Proposal | One “Watch this first” slot: review the client view, qualifications and next steps. |

Each step shows its configured introductory card on first open and in its empty state. Watching is optional: Skip/dismiss is immediate, a visible replay control remains available, and no navigation, form, save, calculation or export depends on playback/completion. Opening or dismissing a video preserves typed work and focus. Reuse existing onboarding/dismissal mechanisms; no new database or account-preference contract is assumed.

### Helping the contractor sell the job

The contractor may paste an optional video URL into the proposal editor first, for example an unlisted YouTube, Loom or Vimeo link. The client-facing proposal places the configured video **above price and programme**. Keep the written proposal fully usable when the URL is blank, unsupported, unavailable or skipped. The recording prompt sits beside the contractor's URL field and is not copied into the client proposal:

> Introduce yourself and your company. Explain the work and your approach, walk through the price and programme, highlight the main assumptions or exclusions, and invite the client to ask questions.

Only the contractor-approved video URL and public caption/transcript references join the client presentation allowlist. Internal costs, notes and recording drafts remain private. Bind the chosen link to the reviewed proposal revision when that existing publication flow is authorised; this document does not enable publication. Check existing draft storage before implementation and isolate any genuinely required persistence change for separate approval. Do not use internal notes as a hidden video-field contract.

### Shared design rules

- Store video references as URLs in config; no video files in the repository, new paid hosting, accounts or spending. The proposal field is an optional per-proposal URL, not an upload facility.
- Lazy-load the player; provide captions and an accessible transcript/text alternative, labelled playback controls and keyboard access. No autoplay with sound and no generated avatars. A configured clip must have a usable caption path; missing media must not block the journey.
- An empty/unconfigured slot hides cleanly, with no blank frame, reserved gap or third-party player request. The client sees no empty proposal-video section. The contractor may still see the optional URL field and recording prompt.
- Accept supported HTTPS video links through an explicit provider mapping; never accept pasted executable embed HTML or script URLs. A failed or unsupported link leaves the written journey intact.

**Later phases only:** video uploads, an in-app recorder, in-person presentation/tablet mode and a “client watched it” signal. Phase 1 has no recording/upload pipeline, viewer tracking or generated presenter.

### Two implementation slices, after the scheduled pricing/programme work

1. One small draft PR for the homepage/application/thank-you slots and the four step slots, using shared URL-configured presentation. Review first-open, empty, skip/replay and missing-media behaviour at 375px and desktop with keyboard and captions.
2. A second small draft PR for the optional proposal video URL field, adjacent recording prompt and client placement above price/programme. Review URL validation, empty hiding, revision/storage boundaries and preservation of all written price/programme content.

Use normal independent review and CI on each exact candidate, with synthetic fixtures and no hosted signup/data writes. Start these after the pricing/programme items already scheduled this week, retain the three-draft limit, and make the slots available before Phase 1 go-live. A sequencing conflict goes to CTO; it is not permission to displace D174 or silently move launch. Each PR still needs Rob's exact yes before merge/deploy; settings, live SQL and spending remain gated.

## 5. Keep what exists; close the actual gaps

The earlier full-build architecture is useful design history, not an integration checkout. Its 27 November note described gang/hire/client-export work as missing then. Current source below takes precedence: several of those modules are now on main. Do not rebuild them or copy a stale app. A source function or unit pass is also not evidence that a contractor has completed the live journey.

| Current capability / evidence | Keep | Change or remaining limit |
|---|---|---|
| [Simple price entry](../../src/lib/simple-estimate.ts), [financial cascade](../../src/lib/financial.ts), [cost/component types](../../src/app/dashboard/projects/costs/types.ts) | One amount is already representable as one item; shared financial functions and existing components/library links | Add explicit cost versus fixed sell meaning, imported component/hour mapping, versioned bases and calculation-result contract. Preserve current compounded defaults. |
| [All-tab intake](../../src/lib/boq-workbook.ts) and [import action](../../src/app/dashboard/projects/costs/boq-import-action.ts) | Deterministic parsing, cached values, row ledger, limits and protected saves | Main3991 still allows explicitly selected hidden tabs. A1 draft346 hardens this and reports client totals; not yet released. Persistent source crosswalk and locked-quantity policy still require design/approval. |
| [Launch profiles](../../src/lib/launch-profile.ts) and [simple programme](../../src/lib/simple-programme.ts) | Default cohort, import OFF, six-stage summary; full-profile capability separation | Do not solve large-job depth by changing cohort flags/limits. Full-profile detailed-window usability and capabilities must be evidenced separately. |
| [Planner derivation](../../src/lib/planner-phases.ts), [calendar](../../src/lib/job-working-pattern.ts), [dependencies](../../src/lib/programme-phase-dependencies.ts) | Labour hours, manual durations, regional holidays, timezone/overnight intervals, weekday selection, existing FS/cycle checks | Current derived days assume one operative; no priced hours gives a five-day placeholder. Add crew-capacity duration, explicit unknown-hours status, only missing lag/blocked-date support and calendar-correct reconciliation. |
| [Programme costs](../../src/lib/programme-costs.ts), [crew checks](../../src/lib/programme-crew.ts), [off-hire](../../src/lib/programme-off-hire.ts) | Unique date×shift floor/supervision, separate planned crew feasibility, supplier hire basis and first-apply-only action | Server reapply/atomic replacement is absent, despite the pure replacement-plan test. D176 parks Rank2a after the cohort; #352 preview is the cohort answer and does not close that persistence gap. Prove screens and input-derived costs; add only missing weekly/phase/supervisor rules. |
| [Client workbook](../../src/lib/client-boq-export.ts), [proposal snapshot](../../src/lib/proposal-publication.ts), [document projection](../../src/lib/proposal-document.ts) | Fresh client fields, face-value handling, existing all-in output and rate/rounding safeguards; numbered qualifications/client refs | Current export can show separate prelims and a bounded rounding reconciliation; it is not the large-job locked-quantity pro-rata absorption design. Unify approved output revision and all formats; never reuse the internal workbook as a client file. |
| [Earlier pricing critique](../reviews/d92-d94-contractor-pricing-programme-critique-20261122.md) | Retain the evidenced server/publication parity warning and its dated scope | Held #238/schema work is not released authority. This source-only design cannot establish hosted publication parity or override recovery/live-write holds. |

## 6. Ranked delivery plan replacing the list of isolated features

Size is engineering effort for a bounded slice, not elapsed delivery or release permission: **S** up to one working day; **M** roughly 1–2; **L** roughly 3–5 including focused tests. Dates below are inherited **coordination checkpoints**, to replan with CTO after design review, gate1a/1b decisions and dependency sizing. They do not promise an L slice in a day, implementation before the agreed contract, or a blocked persistence change by a historical deadline. One small item per draft PR, at most three new drafts open, independent author/reviewer tools. No merge without Rob's exact per-PR yes.

| Rank | Deliverable and acceptance evidence | Size / existing work | Order and target |
|---|---|---|---|
| 0 — finish, do not restart | Trustworthy intake: visible tabs/rows, messy structures, client totals and locked-source meaning | S remaining review/integration for A1; draft346 exists | Continue now; original Sun6Dec14:00 draft target. Import stays OFF for cohort. |
| 1a — pure foundation | Money units/rounding version, price-meaning/hours enums, ordered adjustment/result contract, input signature and legacy golden-case adapter; imported mapping retains UNKNOWN | S contract decision, then M bounded source slice, refines A2 | Design review Mon7Dec10:00. Sun6Dec22:00 A2 is a progress checkpoint, not permission to implement unagreed meanings or guessed splits. |
| 1b — durable decision gate | Canonical snapshot/signature and concurrency/storage contract; determine whether existing storage is adequate or separately approved persistence/RPC work is required | S feasibility/decision; implementation separately sized after scope/approval | Must precede new approved-revision/export integration. In-memory previews can continue; notes-only storage cannot pass this gate. Report any blocked dependency to CTO and replan. |
| 2 — make time cost real | Crew-derived duration plus reviewable programme cost delta; union windows, idle£0, no labour part-week top-up, supervision and supplier hire/logistics traced to inputs | L across A4 + A6; reuse existing cost/calendar modules | A4 Mon7Dec20:00, A6 Tue8Dec20:00 draft targets. This removes the biggest gap between measured work and a viable commercial quote. |
| 2a — safely apply a revision | Atomic owned-derived-set replacement plus total/revision update, expected old/new signatures, stale/competing-tab refusal and retry-safe result | M proposed server contract/implementation; database/RPC changes separately approval-gated | D176: POST-COHORT, depends on parked1b and separate database/RPC approval. Existing delete-and-reapply is accepted for cohort with confirm/readback; do not claim it is atomic replacement. |
| 3 — explain the selling price | Explicit ordered bases, cost mark-up/sell-margin, phased fluctuation and preserved defaults | M A3 plus M A9 | A3 pure cascade can proceed in parallel against the agreed input/result contract, Mon7Dec12:00 target; A9 Tue8Dec18:00. Integrate after programme inputs are real, not injected benchmark totals. |
| 4 — one approved answer everywhere | Client/internal projections; locked-quantity all-in rate allocation, explicit rounding and penny parity across screen/Excel/PDF/proposal | L, refines A7 | Wed9Dec12:00 draft target. Prioritise output integrity over adding more pricing controls. |
| 5 — warn about a quote that does not add up | Missing costs/hours/programme, capacity and stale-result warnings, duplicate buffer/risk provenance | M A8 + S A10 | A10 Thu10Dec10:00; A8 Thu10Dec12:00. Warnings only; no automatic financial adjustments or held wastage changes. |
| 6 — extend only the missing planning logic | Optional lag/overlap, blocked dates, readable dependency failures; do not replace existing FS/cycle/calendar functions | M, narrows A5 | Original Tue8Dec12:00 checkpoint should first establish the minimum missing slice. If capacity conflicts, prioritise input/cost/output correctness above additional planner controls and report the moved scope to CTO. |
| 7 — Phase 1 video slots (D175) | Shared homepage, `/apply`, thank-you and four step video slots; preserve the 40-second story, first-open/empty-state help, skip/replay, captions and clean empty hiding | S, one small marketing + step-slots draft PR; URLs only | After this week's already scheduled pricing/programme items, before Phase 1 go-live; no displacement of D174/22:00 cost-split checkpoint. Wait for a free draft slot. |
| 8 — contractor proposal video (D175) | Optional pasted URL and recording-script prompt; client video above price/programme, written proposal preserved; upload/recorder/present mode/watched signal later only | S, second small draft PR after video slots; check existing storage and isolate any separately gated persistence requirement | Same launch requirement, after rank7 and existing pricing/programme work. Normal review/CI; exact per-PR Rob yes for merge/deploy, no settings/live SQL/spending implied. |
| Across these slices | Progressive-disclosure journey and client/internal hierarchy; Claude visual review or authorised independent fallback | M review, fixes sized separately | Mon7Dec08:00 review start uses this journey; Tue8Dec18:00 findings, P0/P1 fixes Wed–Thu. A calculation failure goes to its owning build slice, not a cosmetic patch. |

The dependency chain is **capture meaning → derive hours/time → derive cost → apply explicit commercial rules → allocate client sell → freeze and export**, with durable gate1b and atomic replacement2a reserved for separately approved post-cohort end-to-end revision integration (D176). A3 can be developed as a pure cascade with synthetic ledger inputs alongside A4/A6. Ordinary contractor-entered cost allowances remain valid inputs, clearly labelled; injecting an expected benchmark programme adjustment is not proof that programme costs were derived. A5 is narrower because useful dependency/calendar code already exists. A9/A10 remain needed; buffers and phased fluctuation are general quoting requirements, not constants to hard-code.

### Acceptance means an end-to-end quote, not a chosen test count

1. **Issued commercial benchmark, private status only.** Use the authorised issued Rev0 inputs and actual engine modules through the private offline runner. Explain measured cost, programme-derived labour adjustment/supervision, prelims, phase fluctuation, contingency, mark-up and the locked-rate sell allocation. Each step is Match / Partial / Missing with a private reconciliation and a safe aggregate report. Do not inject the expected result. The £50 overall tolerance is one accepted comparison check; it never waives unexplained step errors or the penny parity required between Constructa's own outputs. Historical Rev04 is a different revision, not a substitute input set.
2. **Domestic synthetic acceptance.** A roughly 12-line extension and six-week programme: confirmed quantities/costs, a subcontract/allowance, crew/hire/prelims, a reviewed commercial cascade and qualifications. Change a duration/crew and a rate, review the proposed deltas, save/refresh and export. Screen/client Excel/PDF/proposal agree to the penny; internal cost/profit remains private. Reopen/retry without duplicate derived costs or silent loss of inputs. In two tabs, a priced-line edit must invalidate the other's pending programme apply/approval; reject stale requests without partial replacement. Inspect the entire client field allowlist and file metadata, not just rendered totals.
3. **Driveway usability check.** A contractor can reach the same trustworthy result with a few questions/lines and a short programme, using lump sum or measured price, without visiting commercial shift/import screens. Missing detail is visible rather than invented. This is a third UX case, not a replacement for the two principal acceptance cases.

Use synthetic fixtures only in CI and screenshot evidence. Required CI on each exact candidate must succeed; hosted write jobs that are skipped remain **SKIPPED**, never “passed”. Independent review includes adversarial prices/quantities/rounding, imported structures, dates/windows, stale/double saves, 375px and keyboard use. Existing unit/browser evidence does not establish a full hosted save-to-proposal journey or publication permission. If an approved persistence/server change is required, isolate that dependency and report it; do not quietly make a schema change to satisfy the source-only plan.

When publication work is separately authorised in future, its server boundary must verify the same approved durable input/result signature and version, refusing stale or substituted results before producing a publication. That is an acceptance requirement, not evidence of current RPC parity, permission for a hosted test, or a lift of #238/publication/live-write holds.

**Review decision sought:** is this one-engine journey and ordering sufficient to let a contractor build a quote of each size, and are the remaining gaps and approval boundaries explicit? Review the product and arithmetic contracts first. The next build decision follows the accepted design, not the convenience of copying a benchmark spreadsheet.
