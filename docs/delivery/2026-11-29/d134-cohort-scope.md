# What the January 2027 founding cohort gets

DRAFT. This is a documentation-only scope statement, written by Claude Sonnet 5.5 for D134 on 29 November 2026 and based on Rob's decisions 1 to 6 of 29 November (09:20 UAE).

D160 (5 December 2026): the founding cohort moved from the original 7 December 2026 plan to January 2027. No exact day is published.

Main baseline: `c7452b06`.

This document does not:
- publish anything, change any setting or approve any merge;
- open the cohort. The opening gates are in `docs/delivery/2026-11-21/d77-founding-cohort-go-live-runbook.md`, and this document passes none of them.

## How to read the labels

- **On main**: the code is merged into main `c7452b06` and switched on in the default `cohort` launch profile (`src/lib/launch-profile.ts`). This is not a claim that it is deployed, or that a hosted database has the schema it needs.
- **Held**: the code exists in a draft pull request that has not been merged. Each merge still needs Rob's own yes for that pull request.
- **Decided, not built**: Rob has settled the behaviour, but no code for it is on main yet.

Nothing that is held, or decided but not built, may be described to a contractor as available.

## 1. What the cohort gets (on main)

These areas are on in the cohort profile:
- **Company profile and case studies.**
- **Pipeline:** the job list.
- **Project setup:** a new project and a quick quote.
- **Brief.**
- **Estimating:**
  - the simple price list;
  - Advanced estimating, opened from the same page, with the rate build-up (labour, plant, materials and other components per line).
- **Programme.**
- **Proposal:** review and send. The printed proposal has:
  - a **"Not included"** list (exclusions);
  - a **"Clarifications"** list. On main this heading is just "Clarifications", and the items are not numbered.

## 2. Decided for the cohort, but not on main yet

Each item below is only in the cohort if its own pull request is merged, with Rob's yes, before release. Until then, none of them is live.

| Area | What Rob decided | Where it is now |
|---|---|---|
| Gang cost floor and crew check | The gang floor is a **cost only** and never changes dates. The crew check is a **warning only**. The costs go in as Preliminaries lines, which replace the Preliminaries % for that estimate, so nothing is counted twice. | Held: #278 and #280 |
| Plant hire pricing and off-hire dates | A part period is charged as a whole period, and this is stated on the output. Off-hire is shown as a **date table**. To change applied hire, delete it and apply again. | Held: #280 |
| Qualifications | A qualification is treated as a clarification. The printed heading becomes **"Clarifications and qualifications"** and the items are numbered. There are no BoQ line references. | Being built separately (Cursor); not on main |
| Material wastage | A waste % on **material components** inside the rate build-up. It is blank by default (which means 0) and entered by the contractor. There is an **internal** waste report. Waste is never printed to the client as its own line. | Being built as a draft (Claude, D134). It needs a database migration first. **Not live.** |

The held schema packages (#176, #185, #222, #223 and #224) and their order are covered in `docs/delivery/2026-11-29/d133-release-order-plan.md`. Whether any hosted database has applied them is **unknown**. Code that needs a column cannot be released before that column exists.

## 3. What the cohort does NOT get

Say these plainly to anyone in the founding cohort:
- **No plant-hire Gantt.** There are no hire bars on the programme. If #280 is merged, its date table is the only hire view.
- **No off-hire reminders.** Live Projects is outside the cohort.
- **No risk register in the client proposal, PDF or link.** A risk register stays internal. It has no link to the risk allowance (the risk %), which stays a hidden margin and is never shown to the client. On main, the only risk register tool is inside Contract Shield, which is off in the cohort, so cohort contractors do not see a risk register at all.
- **No claim that Constructa's output is equivalent to the Rev04 workbook.** The D132 review found that main is not equivalent. Nothing in this cohort changes that.
- **Not included in the decided items either:**
  - pro-rata or day-rate hire for part periods;
  - replacing applied hire in one step;
  - BoQ line references on qualifications;
  - any default waste % per trade or per material.
- **Switched off in the cohort profile** (the code is on main, but the cohort cannot reach it):
  - client BoQ import and the Excel BoQ export;
  - drawing takeoff;
  - video walkthrough;
  - Contract Shield;
  - the benchmark API;
  - the Live Projects modules (billing, variations and Job P&L).

## 4. Wording to use

| Say | Do not say |
|---|---|
| "Brief, estimate, programme and proposal, in one place." | "Does everything your Rev04 workbook does." |
| "Your overhead, risk and profit are not shown as separate figures in the proposal." | "The client sees your risk register." |
| "Hire dates are listed against your programme" (only once #280 is merged). | "Hire Gantt" or "off-hire reminders." |
| "You can add a waste % to materials in a rate build-up" (only once the wastage change and its migration are released). | Anything that suggests wastage is already in the product. |

## 5. Limits of this document

- It reads source at main `c7452b06` and the decisions dated 29 November. It does not check any hosted deployment or database.
- It changes no product code, settings or marketing pages, and it is not for publication as it stands.
- If any held item is merged, or any decision changes, update sections 2 to 4 in the same change.
