
## 2026-11-30 — D146 bundle1 merge PR #328 (changelog conflict)

| File | Change | Intent |
| --- | --- | --- |
| `docs/cursor-change-log.md` | Kept D145 bundle receipts; appended D143 A085 guide link entry | Changelog-only conflict |

## 2026-11-30 — D145 bundle1 merge PR #323 (conflict resolution)

| File | Change | Intent |
| --- | --- | --- |
| `docs/cursor-change-log.md` | Kept D144 top entry + inserted D141 after D135 block | Changelog-only conflict |

## 2026-11-30 — D145 bundle1 merge PR #318 (conflict resolution)

| File | Change | Intent |
| --- | --- | --- |
| `docs/cursor-change-log.md` | Inserted D135 cohort copy entry after D142 block | Changelog-only conflict |

## 2026-11-30 — D145 bundle1 merge PR #326 (conflict resolution)

| File | Change | Intent |
| --- | --- | --- |
| `docs/cursor-change-log.md` | Kept D142 A085 entry below prior bundle entries | Changelog-only conflict |

## 2026-11-30 — D145 bundle1 merge PR #302 (conflict resolution)

| File | Change | Intent |
| --- | --- | --- |
| `docs/cursor-change-log.md` | Combined D133 #165 and D115 spacing entries | Both intended changelog receipts preserved |

## 2026-11-29 — D133 refresh of #165 on main c7452b06 (codex/d133-refresh-165-20261129)

| File | Change | Intent |
|------|--------|--------|
| all #165 files | Re-applied from original head `049dd03c` onto current main | Same intended story-film change; original branch and PR untouched |
| `src/components/marketing/phase-one.tsx` | Keeps main's `HomeReviewCaptures` and `MarketingMobileMenu` imports, adds `StoryFilmHero`; hero `ProposalIllustration` → `StoryFilmHero` | Conflict resolved without dropping main's later home work |
| `src/components/marketing/home-business-visual.test.tsx` | Keeps main's story-section-only `about-hero`/`<img` check (#191), adds the film poster assertion | Main's captures add images elsewhere on the page |
| `docs/cursor-change-log.md` | Re-added the two original #165 entries below | Change-log rule |

## 2026-11-15 — Story film #165 audio + LCP evidence (codex/story-film-storyboard-20261115)

| File | Lines (approx.) | Change | Intent |
|------|-----------------|--------|--------|
| `marketing/story-film/scripts/compose-story-film-audio.mjs` | (new) | Original restrained 38s AAC score | Sound track for unmuted playback |
| `marketing/story-film/scripts/mux-story-film-audio.mjs` | (new) | Mux audio into 1080p/720p; codec report | h264+aac under 6 MB |
| `marketing/story-film/scripts/measure-home-lighthouse-lcp.mjs` | (new) | Matched mobile Lighthouse vs ae6a53d baseline | Real Next pages, guarded e2e env |
| `marketing/story-film/scripts/verify-story-film-playback.mjs` | (new) | Playwright Apply/reduced-motion/keyboard checks | Cloud browser evidence |
| `src/components/marketing/story-film-hero.tsx` | watchWithSound | Restart at 0 when enabling sound | Align sound control with full story |
| `package-lock.json` | restore | Reverted to ae6a53d lockfile | Scripts-only package.json delta |
| `public/marketing/story-film/*.mp4` | replace | Re-muxed with AAC | Audible story when user unmutes |

## 2026-11-15 — Story film #165 first cut (cloud / codex/story-film-storyboard-20261115)

| File | Lines (approx.) | Change | Intent |
|------|-----------------|--------|--------|
| `marketing/story-film/source/scenes.ts`, `story-film-frame.css`, `preview/index.html` | (new) | Editable 38s scene copy + CSS timeline | Original film source per storyboard |
| `marketing/story-film/scripts/render-story-film.mjs` | (new) | Playwright + ffmpeg cloud render | 1080p/720p MP4 under 6 MB + poster |
| `marketing/story-film/scripts/measure-story-film-lcp.mjs` | (new) | Synthetic mobile LCP delta | ≤0.3s regression evidence |
| `public/marketing/story-film/*` | (new) | Rendered MP4s + poster | Committed marketing artifacts |
| `src/components/marketing/story-film-hero.tsx`, `story-film-hero.module.css` | (new) | Muted hero, sound control, optional intro | Homepage playback per storyboard |
| `src/components/marketing/phase-one.tsx` | hero | `ProposalIllustration` → `StoryFilmHero` | Cohort home hero film slot |
| `package.json` | scripts | `story-film:render`, `story-film:lcp` | Regenerate film + evidence |
| `src/components/marketing/*.test.tsx` | expectations | Poster/film hero assertions | Test alignment |

## 2026-11-29 — D133 refresh PR #269 onto main c745 (`codex/d133-refresh-269-20261129`)

| File | Change | Intent |
| --- | --- | --- |
| Product spacing CSS/components + evidence README | from PR #269; PNG binaries excluded (not restaged) | D115 polish without new uploads |
| `docs/cursor-change-log.md` | D115 receipt | D133 bounded rebase |

**Checks:** pending R1.

## 2026-11-26 — D115 product page vertical spacing (blank-band polish)

| File | Change | Intent |
| --- | --- | --- |
| `src/components/marketing/product-page-spacing.module.css` | NEW `productFlow`, `pageIntroTight`; **repair** `:global(#product-review-guide)` / `:global(#product-screenshots)` | CSS modules hashed raw `#id` selectors on commit `a92b2c44` — spacing rules never matched DOM |
| `src/components/marketing/product-screenshots.module.css` | Viewport ratio 56%, transform tweaks, mobile gaps / hide `zoomNote` | Less letterbox blank on desktop; shorter mobile tail |
| `src/components/marketing/product-screenshots.tsx` | `introTight` class | Smaller intro margin under screenshots heading |
| `src/components/marketing/phase-one.tsx` | `productFlow` + `pageIntroTight` on `PhaseOneFeatures` | Scope spacing fix to product route bundle |
| `src/components/marketing/product-screenshots.test.tsx` | Updated transform assertions | Match CSS |

**Checks:** `npm run build`, `npx tsc --noEmit`, vitest product-screenshots + phase-one; Playwright before/after metrics (hosted vs local synthetic).

**Evidence (PR269 review):** `docs/evidence/d115-product-spacing/` — lossless before/after PNG comparisons at 375 and 1440, metrics JSON, `README.md`.

## D142 — 30 Nov 2026: home journey links to product review guide (A085)

| File | Area | Change | Intent |
| --- | --- | --- | --- |
| `src/components/marketing/phase-one.tsx` | `Journey` section | textLink to `/features#product-review-guide` after the four steps | Truthful marketing path to proposal workflow detail without duplicating the guide on home |
| `src/components/marketing/phase-one.test.tsx` | home journey test | Expect anchor link; guide section id still absent | A085 navigation regression |
| `src/components/marketing/product-review-guide.test.tsx` | home isolation test | Home may link to guide; embedded guide markup still forbidden | Preserve single guide instance on product |

## 2026-11-29 — D135 cohort copy against the #315 scope statement

Copy only. Two cohort-visible lines referred to features the cohort profile switches off.

| File | Change | Intent |
| --- | --- | --- |
| `src/lib/marketing-guides.ts` | "entered or imported yourself" → "entered yourself" | Client BoQ import is off in the cohort profile |
| `src/app/dashboard/settings/profile/profile-form.tsx` | Financial-year help no longer cites Job P&L reports | Job P&L (Live Projects) is off in the cohort profile |

## D141 — 30 Nov 2026: cohort newsletter submit uses approved primary (A001)

| File | Area | Change | Intent |
| --- | --- | --- | --- |
| `src/components/marketing/newsletter-signup.tsx` | enabled ConvertKit branch | `founding-cohort-apply.module.css` `.input` / `.submit` + phase-one section shell | Same charcoal/green primary as apply when list is explicitly enabled |
| `src/components/marketing/landing-apply-intake.test.tsx` | enabled env case | Assert `submit` / `input` module classes on gated form | Bounded A001 regression; no gate or endpoint change |

## D143 — 30 Nov 2026: guide articles link to product review checklist (A085)

| File | Area | Change | Intent |
| --- | --- | --- | --- |
| `src/components/marketing/guide-article-view.tsx` | article footer nav | Link to `/features#product-review-guide` | Guides referenced the checklist but offered no route to it (unlike held PR #326 home journey link) |
| `src/lib/marketing-guides.ts` | `review-brief-and-price` intro | Point readers at the footer link | Align copy with Product nav destination without duplicating guide markup |
| `src/app/guides/guides-routes.test.tsx` | article render test | Expect product-review anchor on every article | Bounded A085 navigation regression |
