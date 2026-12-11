# Evidence status — 11 December 2026

This is the requested D164 review document, retained at its requested 8 December filename; actual work and captures are from **11 December**, not backdated. **First pass returned; full journey acceptance remains open.** Claude Sonnet 5.5 High supplied the visual review; Codex independently checked the priority source findings and representative images. No application change is included.

**Package provenance:** draft PR #356, branch `codex/d164-uiux-review-20261211`, based on fetched main `43eaea804735c9d1fd50707b18aec9803fc9c164`. First packaged commit: `813e03607e1b40b9a85785cd74a158a93df1844d`; subsequent corrections are normal commits on that branch. The PR head is the package version. The separate, frozen Claude session checkout quoted below was held A8 `47edf81d`, not this package. There are 27 added screenshots: 22 live-public scaled viewport captures and five held-draft synthetic captures (A6 `df2baf31`, A8 `47edf81d`).

Codex grading: row 16 is a **P0 display-wording risk**, not a wrong calculation: priced preliminaries remain in the price-line sum; the zero row is the additional percentage allowance. The fix must explain inclusion without adding that money twice. Rows 4 and 17 match fetched main `43eaea804735c9d1fd50707b18aec9803fc9c164`. Row 17's delete button has `title="Remove phase"` and visible `×`; the missing item-specific name is established, but its exact computed accessible name has **not** been measured. Do not claim it is wholly unnamed. Removal changes unsaved editor state; this review did not prove permanent deletion or a saved-data loss.

D124 README and manifest source SHAs differ; historical images are not fresh current-main proof. Current main, historical source and held A6/A8 images are separate evidence classes. Source-derived sizes are not browser measurements. Live-page measurements and contrast results are Claude's returned observations, not a reproduced Codex audit; screenshots are scaled and deployed SHA remains unverified. No new account, login, hosted write, form enablement, pricing publication or release approval follows from this review. Addenda below supersede the original suggested launch date and multi-cluster batch.

Repository source links below are repo-relative references; use the cited main SHA for line numbering. Screenshots are in `screens/public`, `screens/held-a6` and `screens/held-a8`; historical D124/D127 references point to existing `docs/evidence` packs. All data in the added app screenshots is synthetic. The 22 live-public captures contain no entered personal data.

---

> **Saved copy, 11 December 2026.** Session `local_17880271-2296-4bae-abd1-54cde309266b`; source reviewed: `origin/main` @ `43eaea804735c9d1fd50707b18aec9803fc9c164`.
> The review below is exactly as returned in chat. The addenda at the end were added afterwards. **Addendum 1 replaces row 3's suggested fix, and Addendum 3 replaces "Productive next step".**
> Repository links in the review are relative to the repository root and will not open from this folder.

---

# D164 Workstream C: visual UI/UX review (first pass, complete)

**Verdict:** one P0, a wording fault in the running total. The P1s cluster around phone layouts and the public journey. This is visual advice only, with no calculation authority.

**Frozen review-session checkout (not this docs package):** `/Users/robertsmith/dev/constructa-fresh-20261025`, branch `codex/d182-quote-sense-check-20261211` @ `47edf81dfef8177dd7ed022e67454e220fa08b78`, local `origin/main` @ `43eaea804735c9d1fd50707b18aec9803fc9c164` (not fetched). Those were the checkout values observed during Claude’s read-only review. They do not identify the documentation branch or current PR head. Claude changed no repo files, index or branches during that review, and did not open the three untracked originals.

## Top P0/P1 clusters

1. **Totals wording (P0 + P1):** "Preliminaries £0.00" when preliminaries are in the price, and "Saved total" followed by "May include changes not yet confirmed".
2. **Programme on a phone (P1):** a sideways-scrolling edit table, 16px delete buttons and 9px error text.
3. **Public first impression (P1):** "Apply" leads to a form that can't be sent, and the product screenshots are cropped or unreadable.
4. **Long pages (P1):** estimate, proposal and the held programme-costs panel bury the main task.

## Evidence key

| Key | Source |
|---|---|
| **LIVE** | constructa-nu.vercel.app, viewed today at 375×812 and 1440×900 in the built-in browser. Deployed commit not verified |
| **D127** | `docs/evidence/d127-quote-programme-layout/after/`: historical offline fixtures on main |
| **D124** | `docs/evidence/d124-brand-review/png/`: historical synthetic component renders |
| **A6, HELD DRAFT** | `screens/held-a6/` |
| **A8, HELD DRAFT** | `screens/held-a8/` |

## A. Observed or measured

| # | Sev | Screen and evidence | Finding | Suggested fix | Effort |
|---|---|---|---|---|---|
| 1 | P1 | Product page, LIVE 1440 `/features` | Programme screenshot is 1853px wide in a 1278px frame, so about 31% is cut off ("Duratior", "7 wor"). Estimate screenshot looks like an unstyled form | New captures of the styled screens, with no CSS zoom | M |
| 2 | P1 | Home, LIVE 375 | Desktop screenshot shrunk until unreadable. It shows "SYNTHETIC LOCAL FIXTURE — not hosted availability proof" | Phone-sized crops without the internal banner | S |
| 3 | P1 | Apply, LIVE 375 and 1440 | Prominent "Apply" buttons lead to a form that cannot send. The page says so, and fields are disabled but look usable. This looks like a deliberate hold | While closed, relabel the button "Opens 2027" and replace the form with the email link | S |
| 4 | P1 | Estimate sticky bar, D127 `estimate_375.png`; A6 `domestic-375-applied.png` | "Saved total before VAT", then "May include changes not yet confirmed". Main's source shows that line whenever there is no draft preview | Drop it, or say "Saved. Open edits are not included" | S |
| 5 | P1 | Estimate, D127 `estimate_375.png` | First price line is about 1,300px down. 64 lines make an 18,500px page, with the activity repeated on every row | Move helpers into one collapsed "Tools" block, show activity once per group, tighten rows | M |
| 6 | P1 | Programme, D127 `programme_375.png` | After the stage cards comes a second editing table: names truncated, "Starts after" off-screen | Edit from the stage card and drop the table on phones | M |
| 7 | P1 | Gantt, D127 `programme-viewport_1440.png` | Names truncate to "TEST DATA - Ground floor st…", so different stages look alike | Wider name column or two-line names | S |
| 8 | P1 | Proposal, D124 `proposal_375.png` | About 8,400px long. Seven optional cards come before section 01, and Save draft sits near the bottom | Collapse optional additions and add a sticky Save | M |
| 9 | P2 | All public pages, LIVE | Reviewer language: "phase-one", "review account", "synthetic journey fixture", "No add-on checkout" | Plain-English pass for a contractor | M |
| 10 | P2 | `/pricing`, LIVE | Nav says "Preview access", tab says "Pricing", no price shown, two Apply links together | One name, one link, state that pricing isn't set | S |
| 11 | P2 | Login, LIVE | Journey list omits Programme. Tab title is just "Constructa". No route for someone without an account. Password placeholder dots look pre-filled | Add the step, title and link; remove the dots | S |
| 12 | P2 | Estimate total, D127 `estimate-total_375.png` | VAT line is very small and grey. "Saved total before VAT" is awkward | Larger VAT line, "Total before VAT" | S |
| 13 | P2 | Phone stage cards, D127 `programme-phone-list_375.png` | Dates have no year, mini bars have no scale, "120h" is unlabelled | Add year, start and end labels, "labour hours" | S |
| 14 | P3 | Guides, LIVE | Eight overlapping guides under two "Short reads" headings | Group by the journey steps | S |
| 15 | P3 | Header, LIVE | Desktop nav links are 21px high; phone logo link is 33px | Pad the hit areas | S |

## B. Source-supported risks on main (not seen rendered from main)

| # | Sev | Where | Risk | Suggested fix | Effort |
|---|---|---|---|---|---|
| 16 | **P0** | Running total, [simple-estimate.ts](../../src/lib/simple-estimate.ts) main:271–279 | When preliminaries are priced as lines, the row shows £0.00, with an explanation only if the percentage is above 0. Seen on A6 `domestic-375-applied.png`: "Preliminaries (0%) £0.00" while £6,805 of them sit inside "Your price lines". The total itself adds up | Display only: "Preliminaries: £X, included in price lines above" | S |
| 17 | P1 | Programme editor, [client-page.tsx](../../src/app/dashboard/projects/schedule/client-page.tsx) main:1100–1155 | Delete "×" has source-derived 16px width, a generic title, no item-specific label and removes from unsaved editor state immediately. Days and "Starts after" controls are 28px high. Error text is 9px | 44px targets, "Remove [stage]" label, undo, 14px errors | S |
| 18 | P2 | Programme and estimate wording | "Weekly move and resize snapping is unchanged", "ticks and grips are controls", "manhours" | Rewrite for the user, or remove | S |
| 19 | P3 | Print | The only `@media print` rule found in `src` is for animations. No print layout for app screens | Add print styles, or direct people to the PDF | M |

## C. Held drafts only (not on main)

| # | Sev | Evidence | Finding | Suggested fix | Effort |
|---|---|---|---|---|---|
| 20 | P1 | A6 `domestic-375-review.png` | Five-column plant hire table wraps dates one word per line | One card per hire on phones | S |
| 21 | P1 | A6 `domestic-375-review.png`, `unpriced-375-warning.png` | Programme costs adds a very long form to the estimate. The "charging labour twice" warning is far below the field it asks you to fill | Warn beside that field; split the form into steps | M |
| 22 | P1 | A8 `quote-check-375.png`, `quote-check-1440.png` | Eight paragraphs of equal weight, hard to scan. One reads "Review: Review profit:" | Group into Needs a look / Not checked / OK with counts, and shorten | S |

## What already works

- **Totals order:** lines, adjustments, before VAT, VAT, then a prominent total including VAT, with consistent £ formatting.
- **Proposal:** a clear "1 thing is needed before you can send" checklist, plain wording that clients never see margin, and non-binding response language.
- **Public pages:** no horizontal overflow on those measured. My automated text-contrast check found no failures on home, product, preview access, apply or guides (it ignores gradients and images; login not checked).
- **Login:** labelled 16px fields, 44px controls, clearly visible keyboard focus.
- **Programme on phone:** the stage cards themselves are a good summary.
- **A6 (held):** shows the total before and after, and requires a tick before applying.
- **Already fixed:** D127 shows "working days" under Manhours; main's source now says "person-days of labour".

## Not verified

| Gap | Evidence missing |
|---|---|
| **Brief screen** | No screenshot viewed. Source shows labels, mostly 44px+ controls and error alerts, but that is not a visual check. Need each step at 375 and 1440 |
| **Current-main estimate, programme, proposal** | Images are historical. Need fresh captures from `43eaea80` |
| **PDF and print** | No render viewed. Need a synthetic proposal PDF |
| **Client proposal link** | Needs a synthetic token page |
| **Signed-in focus, errors, empty states, contrast** | Need harness captures or a keyboard walk-through |
| **First-time contractor, brief to proposal** | Not walked end to end, so I can't say they would finish unaided |
| **Mobile menu and home video** | Not opened |
| **Remaining images** | I viewed a subset of A6; D124 estimate, programme and public images were not opened |

Claude in Chrome wasn't connected, so I used the built-in browser. It logged a service worker (`sw.js`) registration failure on the live home page, which I did not investigate.

## Productive next step

For Codex: package this as the docs draft, then take rows **16, 4, 17 and 3** as one small fix batch (all effort S). Alongside it, capture current-main brief, estimate, programme, proposal and PDF at 375 and 1440 through the CI browser job to close the biggest gaps.

---

# Addenda (11 December 2026)

## Addendum 1: row 3 is a copy-only proposal

This replaces the "Suggested fix" cell in row 3.

- **Forms stay OFF.** No change to form behaviour, submission, storage or email.
- **No new launch date.** The "Opens 2027" label in row 3 is withdrawn.
- **Proposed copy only:** relabel the "Apply" / "Apply to the founding cohort" buttons to **"Applications not open yet"**.
- The earlier idea of replacing the form with an email link is withdrawn.
- The live site already carries its own January 2027 wording. This proposal does not add, repeat or change it.
- Effort: S. Not implemented.

## Addendum 2: main source supporting rows 16, 4 and 17

All line numbers are from `origin/main` @ `43eaea804735c9d1fd50707b18aec9803fc9c164`, read with `git show`. The checked-out branch may number them differently. None of this was seen rendered from main.

### Row 16 (P0): Preliminaries shows £0.00 when priced as lines

`src/lib/simple-estimate.ts`

- **262**: `const prelimsFromLines = lines.some(isPricedPreliminariesLine);`
- **265**: when `prelimsFromLines`, `linesTotal` is `sum.totalConstructionCost`, so preliminaries lines are inside "Your price lines".
- **271-279**: the Preliminaries row is always pushed (overhead, risk, profit and discount use the separate `push` helper, whose line 268 adds their rows only when the percentage is above 0).
- **275**: `amount: prelimsFromLines ? 0 : roundMoney(sum.prelimsTotal),`
- **276-278**: the explanatory note exists only when `prelimsFromLines && prelimsPct > 0`.

`src/app/dashboard/projects/costs/estimate-client.tsx`

- **1699-1703**: each row renders `{a.label} ({a.pct}%)` and the note only if present.

Rendered evidence (HELD DRAFT, not main): `screens/held-a6/domestic-375-applied.png` shows "Preliminaries (0%) £0.00" with £6,805.00 of preliminaries lines (4,500 + 1,800 + 425 + 80) inside "Your price lines £24,805.00".

### Row 4 (P1): "Saved total" followed by "May include changes not yet confirmed"

`src/app/dashboard/projects/costs/estimate-client.tsx`

- **1078-1079**: "Saved total before VAT" with `summary.contractSum`.
- **1080-1084**: when `draftPreview` exists, shows "Not saved yet. With your open edits..."
- **1085-1087**: otherwise always shows `<p>May include changes not yet confirmed.</p>`.
- **900**: the same screen's table caption says "Totals update after a confirmed save."

Rendered evidence: `docs/evidence/d127-quote-programme-layout/after/estimate_375.png` (historical fixture); `screens/held-a6/domestic-375-applied.png` (HELD DRAFT).

### Row 17 (P1): programme editor controls

`src/app/dashboard/projects/schedule/client-page.tsx`

- **1100-1103**: delete button is `shrink-0 w-4 ... text-lg`, content `×`, `title="Remove phase"`, no `aria-label`. The exact computed accessible name was not measured; the button has no stage-specific name.
- **720-730**: `deletePhase` filters the stage out at once, with no confirmation or undo in this function. It changes editor state; persistence happens on save.
- **1130**: working-days input is `w-12 h-7` (28px high), `text-xs`.
- **1139**: validation error (`role="alert"`) is `text-[9px]`.
- **1143**: "Over 120 days" warning is `text-[9px]`.
- **1152**: "Starts after" select is `h-7` (28px high), `text-[11px]`.

Pixel sizes here are derived from the class names, not measured in a browser.

## Addendum 3: one cluster per draft

D164 requires one cluster per draft, so rows 16, 4, 17 and 3 must not be combined into one batch. This replaces "Productive next step".

| Draft | Cluster | Rows | Effort | Order |
|---|---|---|---|---|
| A | Totals wording (display only, no calculation change) | 16, 4 | S | First (contains the P0) |
| B | Programme editor controls | 17 | S | Separate |
| C | Public apply wording (copy only, forms OFF) | 3 | S | Separate |

Row 6 (phone editing table) is related to Draft B but is a larger layout change and is not included in it. Capturing current-main brief, estimate, programme, proposal and PDF renders is still the way to close the largest coverage gaps.

## Addendum 4: public-page screenshot receipts

Folder: `screens/public/`

These are byte-for-byte copies of the 22 screenshots the built-in browser had already saved during the review. No new navigation or capture was done. All show public pages of `https://constructa-nu.vercel.app`; no sign-in and no form submission.

Limits:

- They are viewport captures at the pane's scaled size, not full-page and not full resolution.
- Measurements quoted in the review (overflow, contrast, target sizes, image widths) came from read-only JavaScript in the page. Their output is in the session transcript, not in these images.
- The deployed commit behind the live site was not verified.

| File | Page | Viewport | Saved pixels | Shows | Review rows | SHA-256 (first 16) |
|---|---|---|---|---|---|---|
| `01-home-375-hero__1796960107020-gj9ihr.jpg` | `/` | 375x812 | 636x1378 | Hero and primary buttons | 3 | `8181a74d54636c99` |
| `02-home-375-interface-heading__1796960139244-v1g1c8.jpg` | `/` | 375x812 | 318x689 | Product screenshot with synthetic fixture banner | 2, 9 | `7f8470cf6d2b521e` |
| `03-home-375-estimate-image__1796960139244-7yzorp.jpg` | `/` | 375x812 | 318x689 | Shrunken estimate screenshot | 2 | `5cf041dc69b7d8d2` |
| `04-home-375-footer__1796960139244-1t428y.jpg` | `/` | 375x812 | 318x689 | Updates block and footer | context | `bfa0c7b0ff1f7cf0` |
| `05-features-375-hero__1796960169926-gdjifh.jpg` | `/features` | 375x812 | 318x689 | Product page hero | 9 | `e619156012086ee0` |
| `06-pricing-375__1796960200083-aacvk2.jpg` | `/pricing` | 375x812 | 318x689 | Preview access page | 10 | `e232092836fbccd9` |
| `07-apply-375-top__1796960200083-cqh8xt.jpg` | `/apply` | 375x812 | 318x689 | Applications not collected notice | 3 | `bd358a18e77428d8` |
| `08-apply-375-form__1796960219940-a5ufrj.jpg` | `/apply` | 375x812 | 318x689 | Disabled form and Submission unavailable button | 3 | `48511b88bfaa0746` |
| `09-guides-375__1796960219941-7i1e4c.jpg` | `/guides` | 375x812 | 318x689 | Guides hero | 14 | `0e3b22344d5ed656` |
| `10-guide-estimate-review-375__1796960239025-vuilze.jpg` | `/guides/estimate-review` | 375x812 | 318x689 | Guide page | 9 | `184cd85380a9c9a7` |
| `11-login-375__1796960239025-sy5llb.jpg` | `/login` | 375x812 | 636x1378 | Sign-in form | 11 | `4a1194cb7ece0f33` |
| `12-login-375-focus-email__1796960253381-sxn7f7.jpg` | `/login` | 375x812 | 318x689 | Keyboard focus on email | works: focus | `7ad4e89e02c5ddaf` |
| `13-login-375-focus-signin__1796960253381-mdzefv.jpg` | `/login` | 375x812 | 318x689 | Keyboard focus on Sign in | works: focus | `24fc42ac78217886` |
| `14-home-1440-hero__1796960253381-ygimw7.jpg` | `/` | 1440x900 | 636x398 | Home hero and header | 15 | `3949621de835bbe8` |
| `15-home-1440-focus__1796960253381-vwql4l.jpg` | `/` | 1440x900 | 318x199 | Keyboard focus on header link | works: focus | `bd8a79e183e28403` |
| `16-features-1440-examples-heading__1796960277218-6ln8dl.jpg` | `/features` | 1440x900 | 636x398 | Start of example screens | 1 | `f69f558939acea84` |
| `17-features-1440-example-crop__1796960277220-5sk59t.jpg` | `/features` | 1440x900 | 636x398 | Unstyled estimate image and cropped programme image | 1 | `466017472cd6a968` |
| `18-features-1440-programme-end__1796960314538-qdfwqx.jpg` | `/features` | 1440x900 | 636x398 | End of zoomed programme image | 1 | `7b0eee167d513e3f` |
| `19-pricing-1440__1796960314538-pd40sy.jpg` | `/pricing` | 1440x900 | 636x398 | Preview access with two Apply links | 10 | `d6d160e1a8b9775b` |
| `20-apply-1440__1796960314538-bybvzh.jpg` | `/apply` | 1440x900 | 636x398 | Apply page and notice | 3 | `1a64efb6e7641a9e` |
| `21-guides-1440__1796960314538-f0fw0v.jpg` | `/guides` | 1440x900 | 636x398 | Two Short reads headings | 14 | `67ee52c161f06490` |
| `22-login-1440__1796960314539-ckwyau.jpg` | `/login` | 1440x900 | 636x398 | Sign-in and journey list without Programme | 11 | `bffa208e58d3139e` |

## Limits on this save

No repository, index or branch changes. No tests, build, runtime or install. No commit, push or PR. No private originals were opened or copied.
