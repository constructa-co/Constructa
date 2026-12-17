import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("./actions", () => ({
    getProposalPublicationAction: vi.fn(),
    publishProposalAction: vi.fn(),
    retryProposalDeliveryAction: vi.fn(),
    saveProposalDraftAction: vi.fn(),
    suggestProposalWordingAction: vi.fn(),
    uploadPhotoAction: vi.fn(),
}));
vi.mock("../schedule/simple-actions", () => ({ saveSimpleProgrammeAction: vi.fn() }));

import { representativeInput } from "@/lib/__fixtures__/proposal";
import { isDashboardPathAllowed } from "@/lib/launch-profile";
import { responseWording } from "@/lib/proposal-response";
import { buildPreviewSnapshot, draftFromProject, type ReviewContext } from "@/lib/proposal-review";
import { buildProposalDocument, proposalReference } from "@/lib/proposal-document";
import SimpleProgrammeClient from "../schedule/simple-programme-client";
import PublicationHistoryPanel, {
    publicationResponseKind,
    publicationStatusLabel,
    type ProposalPublicationHistoryRow,
} from "./publication-history-panel";
import ReviewSendClient from "./review-send-client";

const SRC = path.resolve(import.meta.dirname, "../../../..");
const NOW = "2026-10-05T09:00:00.000Z";
const input = representativeInput();

function context(patch: Partial<ReviewContext["project"]> = {}): ReviewContext {
    return {
        project: { ...input.project, validity_days: 30, client_email: "alex@example.test", ...patch },
        profile: input.profile,
        estimate: input.estimate,
        nextVersion: 1,
    };
}

const caseStudies = [
    { id: "cs-1", index: 0, title: "Shower room, 3 Sample Street", projectType: "Bathroom refurbishment" },
    { id: "cs-2", index: 1, title: "Kitchen, 8 Test Lane", projectType: "Kitchen" },
];

function review(props: Partial<Parameters<typeof ReviewSendClient>[0]> = {}) {
    return renderToStaticMarkup(createElement(ReviewSendClient, {
        context: context(),
        caseStudies,
        lockReason: null,
        estimateIssue: null,
        publications: [],
        now: NOW,
        ...props,
    })).replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
}

const history: ProposalPublicationHistoryRow[] = [
    { id: "p3", version_number: 3, status: "viewed", sent_at: "2026-10-05T09:00:00Z", expires_at: "2026-11-04T09:00:00Z", first_viewed_at: "2026-10-05T12:00:00Z", responded_at: null, responded_by: null, superseded_by: null, snapshot_hash: "c".repeat(64), response_kind: "non_binding_intent", response_mode: "acknowledgement" },
    { id: "p2", version_number: 2, status: "acknowledged", sent_at: "2026-09-20T09:00:00Z", expires_at: "2026-10-20T09:00:00Z", first_viewed_at: "2026-09-20T12:00:00Z", responded_at: "2026-09-21T09:00:00Z", responded_by: "Alex Client", superseded_by: null, snapshot_hash: "b".repeat(64), response_kind: null, response_mode: "acknowledgement" },
    { id: "p1", version_number: 1, status: "accepted", sent_at: "2026-09-01T09:00:00Z", expires_at: "2026-10-01T09:00:00Z", first_viewed_at: null, responded_at: "2026-09-02T09:00:00Z", responded_by: "Alex Client", superseded_by: null, snapshot_hash: "a".repeat(64), response_kind: null, response_mode: "binding_acceptance" },
];

describe("independent site address in proposal review", () => {
    it.each([null, "", "SITE ONLY - Plot 9\nNo postal address"])("does not label the client address as the site for %j", (site) => {
        const current = context({ site_address: site, client_address: "CLIENT ONLY - Separate billing office" });
        const before = structuredClone(current);
        const html = review({ context: current });
        const siteRow = html.match(/<dt[^>]*>Site<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/)?.[1];
        expect(siteRow).toBe(site || "Not set");
        expect(current).toEqual(before);
    });
});

describe("Review and Send", () => {
    const html = review();

    it("presents the proposal in the order the client reads it", () => {
        const headings: Array<[string, string]> = [
            ["review-cover-title", "Cover and opening message"],
            ["review-about-title", "About your business"],
            ["review-experience-title", "Relevant experience"],
            ["review-scope-title", "Scope of works"],
            ["review-price-title", "Price"],
            ["review-programme-title", "Programme"],
            ["review-terms-title", "Terms"],
            ["review-closing-title", "Closing message"],
            ["review-preview-title", "What your client will see"],
            ["review-send-title", "Send to your client"],
        ];
        const positions = headings.map(([id, title]) => {
            const match = new RegExp(`id="${id}"[^>]*>${title}<`).exec(html);
            expect(match, title).not.toBeNull();
            return match!.index;
        });
        expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    });

    it("renders emerald accent on native choice radios and checkboxes", () => {
        const nativeInputs = html.match(/<input[^>]*type="(?:radio|checkbox)"[^>]*>/g) ?? [];
        const sized = nativeInputs.filter((tag) => /w-5/.test(tag) && /h-5/.test(tag));
        expect(sized.length).toBeGreaterThanOrEqual(3);
        expect(sized.every((tag) => tag.includes("accent-emerald-600"))).toBe(true);
    });

    it("reuses what the app already holds instead of asking for it again", () => {
        expect(html).toContain("We are a family firm fitting bathrooms and kitchens");
        expect(html).toContain("Shower room, 3 Sample Street");
        expect(html).toContain("£9,062.46");
        expect(html).toContain("Monday 2 November 2026");
        expect(html).toContain("12 terms are shown to the client");
    });

    it("surfaces inconsistent £ figures between the brief and the priced proposal", () => {
        const mismatch = review({
            context: context({ brief_scope: "Client discussed a fixed price of £50,000.00 for the full refurbishment." }),
        });
        expect(mismatch).toContain("data-figure-consistency-warning");
        expect(mismatch).toMatch(/£50,000\.00 appears/);
    });

    it("shows a saved all-week working pattern in the programme section, not the default Monday–Friday finish", () => {
        const weekend = review({
            context: context({
                start_date: "2026-11-13",
                programme_working_pattern: { version: 1, weekdays: [0, 1, 2, 3, 4, 5, 6] },
                programme_phases: [{ name: "Works on site", manualDays: 3, calculatedDays: 3, startOffset: 0 }],
            }),
        });
        const programme = weekend.slice(weekend.indexOf('id="review-programme"'), weekend.indexOf('id="review-terms"'));
        expect(programme).toContain("Sunday 15 November 2026");
        expect(programme).not.toContain("Tuesday 17 November 2026");
        expect(programme).toContain("UK bank holidays for England and Wales are not working days.");
    });

    it("distinguishes project details from the company profile on the cover", () => {
        const cover = html.slice(html.indexOf('id="review-cover"'), html.indexOf('id="review-about"'));
        expect(cover).toContain("Job, client and site come from the project. Your company name comes from your profile.");
        expect(cover).not.toContain("These come from the project.");
        expect(cover).toContain("Change project details");
        expect(cover).toContain(`/dashboard/projects/settings?projectId=${input.project.id}`);
        expect(html).toContain('href="/dashboard/settings/profile"');
    });

    it("does not claim About is omitted when only the company introduction is missing", () => {
        const current = { ...context(), profile: { ...input.profile, capability_statement: "" } };
        let key = 0;
        const snapshot = buildPreviewSnapshot(current, draftFromProject(current.project, () => `about-${key++}`), "acknowledgement", NOW);
        expect(snapshot).not.toBeNull();
        const about = buildProposalDocument(snapshot!).sections.find(section => section.id === "about");
        expect(about).toBeDefined();
        expect(about!.blocks).toContainEqual({
            type: "facts",
            items: [
                { label: "Type of work", value: "Bathroom refurbishment" },
                { label: "Years trading", value: "12" },
                { label: "Specialisms", value: "Bathrooms, Kitchens, Tiling" },
                { label: "Accreditations", value: "Example Trade Register member" },
                { label: "Insurance", value: "Public liability cover, certificate available on request" },
            ],
        });
        const page = review({ context: current });
        const summary = page.slice(page.indexOf('id="review-about"'), page.indexOf('id="review-experience"'));
        expect(summary).toContain("No company introduction is saved. Other company details may still appear in the draft preview below.");
        expect(summary).not.toContain("so this section is left out");
        expect(page).toContain('id="doc-about"');
        expect(page).toContain("Public liability cover, certificate available on request");
    });

    it("groups exclusions and clarifications visibly within scope without changing their controls", () => {
        const group = html.match(/<section[^>]*data-review-scope-notes[\s\S]*?<\/section>/)?.[0];
        expect(group).toBeDefined();
        expect(group).toContain('aria-labelledby="review-scope-notes-title"');
        expect(group).toMatch(/<h3[^>]*id="review-scope-notes-title"[^>]*>Exclusions and clarifications<\/h3>/);
        expect(group).toContain('for="wording-exclusions"');
        expect(group).toContain('for="wording-clarifications"');
        expect(group).toContain("One item per line.");
        expect(group).toContain("One item per line: assumptions, access, anything the price depends on.");
        expect(group).not.toContain('required=""');
        expect(group!.indexOf('id="wording-exclusions"')).toBeLessThan(group!.indexOf('id="wording-clarifications"'));
        expect(html.indexOf("data-review-scope-notes")).toBeGreaterThan(html.indexOf('id="review-photo-file"'));
        expect(html.indexOf("data-review-scope-notes")).toBeLessThan(html.indexOf('id="review-price"'));
    });

    it("offers exactly two responses with acknowledgement chosen, and says neither is acceptance", () => {
        const options = html.match(/data-response-option="[^"]+"/g);
        expect(options).toEqual(['data-response-option="acknowledgement"', 'data-response-option="non_binding_intent"']);
        const radios = html.match(/<input[^>]*type="radio"[^>]*name="response-kind"[^>]*>/g) ?? [];
        expect(radios).toHaveLength(2);
        expect(radios[0]).toContain("checked");
        expect(radios[1]).not.toContain("checked");
        expect(html).toContain(responseWording("acknowledgement").optionHelp);
        expect(html).toContain(responseWording("non_binding_intent").optionHelp);
        expect(html).toContain("Neither option is acceptance.");
    });

    it("has no binding-acceptance option anywhere on the screen", () => {
        expect(html).not.toContain("binding_acceptance");
        expect(html).not.toMatch(/Accept (this |the )?proposal/i);
        expect(html).not.toMatch(/binding agreement/i);
    });

    it("previews the client's document, with the response wording the client will see", () => {
        expect(html).toContain("data-proposal-document");
        expect(html).toContain("Draft preview. This has not been sent to the client.");
        expect(html).toContain(responseWording("acknowledgement").notice);
        expect(html).toContain("Total including VAT");
    });

    it("will not send until the contractor confirms", () => {
        const button = html.match(/<button[^>]*data-send-button[^>]*>/)![0];
        expect(button).toContain("disabled");
        expect(html).toContain('data-send-block="not-confirmed"');
        expect(html).toContain("I have read the preview and it is right. Send version 1 to Alex Client.");
    });

    it("warns about a past programme start without blocking proposal readiness", () => {
        const past = review({ context: context({ start_date: "2026-09-28" }) });
        expect(past).toContain("data-proposal-past-start");
        expect(past).toContain('data-readiness="ready"');
        expect(html).not.toContain("data-proposal-past-start");
    });

    it("separates what is needed from what would improve it", () => {
        const gaps = review({ context: context({ programme_phases: [], scope_text: "", proposal_introduction: "", closing_statement: "" }) });
        expect(gaps).toContain('data-readiness="not-ready"');
        expect(gaps).toContain("2 things are needed before you can send");
        expect(gaps).toMatch(/data-readiness-item="programme" data-ok="false"/);
        expect(gaps).toContain("Add the start date and how long the job takes in Programme.");
        expect(gaps).toContain("Optional additions to consider");
        expect(gaps).toContain('data-recommended-item="closingStatement"');
        expect(gaps).toContain('data-send-block="not-ready"');
        // The confirmation cannot be ticked while a required item is missing.
        expect(gaps.match(/<input[^>]*data-send-confirm[^>]*>/)![0]).toContain("disabled");
    });

    it("says beside the Send controls what is missing and gives the way to fix each thing", () => {
        const gaps = review({ context: context({ programme_phases: [], payment_schedule: [] }) });
        const send = gaps.slice(gaps.indexOf("data-review-send"));
        const blocker = send.slice(send.indexOf('data-send-block="not-ready"'), send.indexOf("data-send-confirm"));

        expect(blocker).toContain("You can't send yet. 2 things are still needed.");
        // Programme: the reason, and a link straight to the programme.
        expect(blocker).toMatch(/data-send-missing="programme"[\s\S]*Add the start date and how long the job takes in Programme\./);
        expect(blocker).toContain('href="/dashboard/projects/schedule?projectId=22222222-2222-4222-8222-222222222222"');
        expect(blocker).toContain(">Open Programme<");
        // Payment: the reason, a link to the choice, and the two presets one press away.
        expect(blocker).toMatch(/data-send-missing="payment"[\s\S]*Choose how you are paid/);
        expect(blocker).toContain('href="#review-payments"');
        expect(blocker).toContain('data-quick-payment="completion"');
        expect(blocker).toContain('data-quick-payment="deposit_balance"');

        // The disabled tick box and the disabled button both point at that explanation.
        const confirm = send.match(/<input[^>]*data-send-confirm[^>]*>/)![0];
        expect(confirm).toContain("disabled");
        expect(confirm).toContain('aria-describedby="send-block-reason"');
        const button = send.match(/<button[^>]*data-send-button[^>]*>/)![0];
        expect(button).toContain("disabled");
        expect(button).toContain('aria-describedby="send-block-reason"');
        expect(send.match(/id="send-block-reason"/g)).toHaveLength(1);
        // Where the links land exists on the page and can take focus.
        expect(gaps).toMatch(/<div id="review-payments" tabindex="-1"/);
    });

    it("explains the tick box once everything needed is there, with nothing left to fix", () => {
        const send = html.slice(html.indexOf("data-review-send"));
        expect(send).not.toContain("data-send-missing");
        expect(send).toContain("Tick the box to confirm this proposal is ready to go to your client.");
        expect(send.match(/<input[^>]*data-send-confirm[^>]*>/)![0]).not.toContain("disabled");
    });

    it("does not opt in to client email by default when a client email is saved", () => {
        const send = html.slice(html.indexOf("data-review-send"));
        const emailOptIn = send.match(/<input[^>]*data-deliver-by-email[^>]*>/)![0];
        expect(emailOptIn).not.toContain("checked");
        expect(send).toContain("Leave unticked to publish a private link only");
        expect(send).not.toContain("data-email-recipient-confirm");
    });

    it("keeps preview confirmation and recipient email confirmation as separate controls", () => {
        const source = readFileSync(path.join(import.meta.dirname, "review-send-client.tsx"), "utf8");
        expect(source).toContain("data-email-recipient-confirm");
        expect(source).toContain("data-retry-email-confirm");
        expect(source).toContain("data-send-confirm");
        expect(source).toMatch(/deliverByEmail && !emailRecipientConfirmed/);
        expect(source).toContain("confirming the preview does not send email by itself");
    });

    it("offers payment on completion, a deposit and balance, or custom stages, and opens on what is saved", () => {
        const presets = (markup: string) => (markup.match(/<input[^>]*name="payment-preset"[^>]*>/g) ?? []).map((radio) => radio.includes("checked"));
        expect(html.match(/data-payment-preset="[^"]+"/g)).toEqual([
            'data-payment-preset="completion"', 'data-payment-preset="deposit_balance"', 'data-payment-preset="custom"',
        ]);
        expect(html).toContain("Payment on completion");
        expect(html).toContain("Deposit and balance");
        expect(html).toContain("Custom stages");
        // The fixture has three stages of its own: custom, with its editor open.
        expect(presets(html)).toEqual([false, false, true]);
        expect(html.match(/data-payment-stage/g)).toHaveLength(3);

        const none = review({ context: context({ payment_schedule: [] }) });
        expect(presets(none)).toEqual([false, false, false]);
        expect(none).not.toContain("data-payment-stage");

        const completion = review({ context: context({ payment_schedule: [{ id: "a", stage: "Payment on completion", description: "When the work is finished", percentage: 100 }] }) });
        expect(presets(completion)).toEqual([true, false, false]);
        expect(completion).not.toContain("data-payment-stage");
        expect(completion).toMatch(/data-payment-summary[\s\S]*Payment on completion[\s\S]*100%[\s\S]*£7,552\.05/);

        const deposit = review({ context: context({ payment_schedule: [
            { id: "a", stage: "Deposit", description: "On booking", percentage: 30 },
            { id: "b", stage: "Balance", description: "On completion", percentage: 70 },
        ] }) });
        expect(presets(deposit)).toEqual([false, true, false]);
        expect(deposit).toMatch(/<input[^>]*id="payment-deposit"[^>]*value="30"/);
        expect(deposit).toContain("The balance is 70%, due on completion. It is worked out for you.");
        // The amounts the client will read, adding up to the price.
        expect(deposit).toMatch(/data-payment-summary[\s\S]*Deposit[\s\S]*£2,265\.61[\s\S]*Balance[\s\S]*£5,286\.44/);
    });

    it("offers the draft PDF before anything is sent", () => {
        const pdf = html.slice(html.indexOf("data-presend-pdf"), html.indexOf('id="review-preview"'));
        const button = pdf.match(/<button[^>]*>/)![0];
        expect(button).not.toContain('disabled=""');
        expect(pdf).toContain("Download this draft as a PDF");
        expect(pdf).toContain("marked as a draft");
        expect(pdf).toContain("sent versions after issue");
        // It sits outside the collapsible preview, so it is there when the preview is closed.
        expect(html.indexOf("data-presend-pdf")).toBeLessThan(html.indexOf('id="review-preview"'));
        // With nothing to price there is nothing to draw, and the button says why.
        const empty = review({ context: { ...context(), estimate: null } });
        expect(empty.slice(empty.indexOf("data-presend-pdf")).match(/<button[^>]*>/)![0]).toContain('disabled=""');
        expect(empty).toContain("The PDF is available once the job has a name and an estimate.");
    });

    it("tells the contractor that a sent version is fixed and edits are a new draft", () => {
        const sent = review({ publications: history, context: { ...context(), nextVersion: 4 } });
        expect(sent).toContain("Version 3 has been sent. Your client sees that version exactly as it was sent.");
        expect(sent).toContain("Anything you change here stays in your draft until you send a new version.");
        expect(sent).toContain("Send version 4");
        expect(sent).toContain("It replaces version 3, which stays in your sent versions.");
        expect(sent).toContain("Sent versions (3)");
    });

    it("is read-only once pre-contract information is locked, and still shows the sent versions", () => {
        const locked = review({ lockReason: "This proposal has been accepted. Record later scope or price changes as variations.", publications: history });
        expect(locked).toContain("data-review-locked");
        expect(locked).not.toContain("data-send-button");
        expect(locked).not.toContain("data-save-draft");
        expect(locked).toMatch(/<fieldset disabled=""/);
        expect(locked).toContain("Sent versions (3)");
    });

    it("gives every control a target of at least 44px", () => {
        const controls = [...html.matchAll(/<(button|select|textarea|input)([^>]*)>/g)]
            .filter(([, tag, attrs]) => !(tag === "input" && /type="(radio|checkbox|file)"/.test(attrs)));
        expect(controls.length).toBeGreaterThan(20);
        controls.forEach(([whole, tag]) => {
            if (tag === "textarea") return;
            expect(whole, whole).toMatch(/\b(min-h-11|min-h-12|min-h-14|h-12)\b/);
        });
        // Radios and tick boxes are reached through a label at least 44px tall.
        expect(html.match(/<label[^>]*min-h-11[^>]*>/g)?.length).toBeGreaterThanOrEqual(3);
    });

    it("shows native photo-input keyboard focus on its visible label", () => {
        expect(html).toMatch(/<input[^>]*id="review-photo-file"[^>]*class="sr-only"/);
        expect(html).toContain('for="review-photo-file"');
        const css = readFileSync(path.join(SRC, "components/proposal-workspace.module.css"), "utf8");
        expect(css).toMatch(/div:has\(> input\[id="review-photo-file"\]\)\s*\{\s*position: relative;/);
        expect(css).toMatch(/input\[id="review-photo-file"\]:focus-visible\s*\+\s*label\[for="review-photo-file"\][^{]*\{\s*outline: 3px solid var\(--review-focus\);\s*outline-offset: 3px;/);
        expect(review({ lockReason: "Read only" })).not.toContain('id="review-photo-file"');
    });
});

describe("sent versions", () => {
    const s = { card: "", body: "", heading: "", muted: "", divider: "", quietButton: "", errorBox: "", noticeBox: "" } as never;

    it("describes each response by what that version asked for", () => {
        expect(history.map(publicationStatusLabel)).toEqual(["Opened by the client", "Receipt confirmed", "Proposal accepted"]);
        expect(history.map(publicationResponseKind)).toEqual(["non_binding_intent", "acknowledgement", "binding_acceptance"]);
        expect(publicationStatusLabel({ ...history[0], status: "acknowledged" })).toBe("Intention to proceed (not binding)");
        expect(publicationStatusLabel({ ...history[0], status: "revoked" })).toBe("Replaced by a newer version");
    });

    it("keeps an acceptance recorded before this change as an acceptance", () => {
        expect(publicationStatusLabel(history[2])).toBe("Proposal accepted");
        expect(publicationStatusLabel({ ...history[2], status: "declined" })).toBe("Proposal declined");
    });

    it("renders closed, with every version behind one disclosure", () => {
        const html = renderToStaticMarkup(createElement(PublicationHistoryPanel, {
            publications: history,
            projectId: input.project.id,
            s,
            loadPublication: vi.fn(),
        }));
        expect(html).toContain("Sent versions (3)");
        expect(html).toContain('aria-expanded="false"');
    });
});

describe("CON-040 issued reference numbering", () => {
    it("formats immutable issued references from the frozen project id and version number", () => {
        expect(proposalReference({
            project: { id: input.project.id },
            publication: { version_number: 3 },
        })).toBe("22222222-V3");
        expect(proposalReference({
            project: { id: input.project.id },
            publication: { version_number: 1 },
        })).toBe("22222222-V1");
    });
});

describe("CON-036 site address readiness", () => {
    it("blocks send when the site address is missing", () => {
        const html = review({ context: context({ site_address: "" }) });
        expect(html).toContain('data-readiness-item="siteAddress"');
        expect(html).toContain('data-ok="false"');
        expect(html).toContain("Add the site address in project details.");
    });
});

describe("CON-037 managing director message empty state", () => {
    it("shows the saved message when present and an explicit empty state when not", () => {
        const withMessage = review();
        expect(withMessage).toContain("data-company-closing-saved");
        expect(withMessage).toContain("Use saved company message");
        const without = review({ context: { ...context(), profile: { ...input.profile, md_message: "" } } });
        expect(without).toContain("data-company-closing-empty");
        expect(without).toContain("No managing director");
    });
});

describe("CON-040 draft versus issued reference", () => {
    it("labels the draft preview separately from the next issued reference", () => {
        const html = review({ publications: history, context: { ...context(), nextVersion: 4 } });
        expect(html).toContain("data-draft-reference-note");
        expect(html).toContain("Draft previews use reference");
        expect(html).toContain('data-next-issued-reference="true">22222222-V4');
        const preview = buildPreviewSnapshot(context(), draftFromProject(context().project, () => "k"), "acknowledgement", NOW);
        expect(buildProposalDocument(preview!, { isDraft: true }).reference).toBe("Draft");
    });
});

describe("programme step", () => {
    const project = { id: "p", name: "14 Example Road bathroom refit", client_name: "Alex Client", start_date: null, programme_phases: [] };
    const render = (props: Partial<Parameters<typeof SimpleProgrammeClient>[0]> = {}) =>
        renderToStaticMarkup(createElement(SimpleProgrammeClient, {
            project, lockReason: null, estimate: null, plannerDraftViewerScope: "review-test-viewer", ...props,
        }));

    it("opens on the simple editor: start date, duration, optional stages", () => {
        const html = render();
        expect(html).toContain("Start on site");
        expect(html).toContain("How long it takes");
        expect(html).toContain("Break the job into stages");
        expect(html).toContain("Next: Proposal");
        expect(html).toContain('data-save-status="empty"');
    });

    it("keeps the detailed planner reachable behind a labelled disclosure, closed by default", () => {
        const html = render();
        expect(html).toContain("Detailed programme planner");
        expect(html).toMatch(/aria-expanded="false"[^>]*aria-controls="detailed-planner"/);
        expect(html).not.toContain("data-wide-workspace");
        expect(readFileSync(path.join(SRC, "app/dashboard/projects/schedule/simple-programme-client.tsx"), "utf8")).toContain('import("./client-page")');
    });

    it("shows a programme built in the detailed planner without offering to overwrite it", () => {
        const html = render({
            project: {
                ...project,
                start_date: "2026-10-12",
                programme_phases: [{ name: "A", calculatedDays: 5, startOffset: 0 }, { name: "B", calculatedDays: 5, startOffset: 2, dependsOn: [0] }],
            } as never,
        });
        expect(html).toContain("data-programme-readonly");
        expect(html).toContain("Open the detailed planner");
        expect(html).not.toContain("Start a simple programme");
        expect(html).not.toContain("Save programme");
        expect(html).toContain("data-programme-timeline");
    });

    it("is read-only once pre-contract information is locked", () => {
        const html = render({ lockReason: "This project is archived. Restore it before editing pre-contract information." });
        expect(html).toContain("This project is archived.");
        expect(html).not.toContain("Save programme");
        expect(html).not.toContain("Detailed programme planner");
    });
});

describe("established routes", () => {
    it("keeps the programme, proposal and public proposal routes where they were", () => {
        for (const route of ["schedule/page.tsx", "schedule/client-page.tsx", "schedule/actions.ts", "programme/page.tsx", "programme/programme-client.tsx", "proposal/page.tsx"]) {
            expect(statSync(path.join(SRC, "app/dashboard/projects", route)).isFile(), route).toBe(true);
        }
        expect(statSync(path.join(SRC, "app/proposal/[token]/page.tsx")).isFile()).toBe(true);
        expect(isDashboardPathAllowed("/dashboard/projects/schedule", "cohort")).toBe(true);
        expect(isDashboardPathAllowed("/dashboard/projects/proposal", "cohort")).toBe(true);
        // The live, as-built programme stays a full-profile surface.
        expect(isDashboardPathAllowed("/dashboard/projects/programme", "cohort")).toBe(false);
        expect(isDashboardPathAllowed("/dashboard/projects/programme", "full")).toBe(true);
    });

    it("leaves the detailed planner's and the live programme's save actions as they were", () => {
        const schedule = readFileSync(path.join(SRC, "app/dashboard/projects/schedule/actions.ts"), "utf8");
        expect(schedule).toContain("export async function updatePhasesAction");
        expect(schedule).toContain("export async function getEstimatePhasesAction");
        const live = readFileSync(path.join(SRC, "app/dashboard/projects/programme/actions.ts"), "utf8");
        expect(live).toContain("export async function saveAsBuiltPhasesAction");
    });
});

describe("binding acceptance is not offered anywhere in the new journey", () => {
    const files: string[] = [];
    const walk = (dir: string) => readdirSync(dir).forEach((name) => {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(full);
    });
    walk(path.join(SRC, "app/dashboard/projects/proposal"));
    walk(path.join(SRC, "app/proposal"));
    walk(path.join(SRC, "components/proposal"));

    it("no screen or action in the proposal journey can ask for or record acceptance", () => {
        expect(files.length).toBeGreaterThan(6);
        for (const file of files) {
            const source = readFileSync(file, "utf8");
            const name = path.relative(SRC, file);
            expect(source, name).not.toMatch(/p_response:\s*"accepted"/);
            expect(source, name).not.toMatch(/responseKind:\s*"binding_acceptance"/);
            expect(source, name).not.toMatch(/response_mode:\s*"binding_acceptance"/);
            expect(source, name).not.toMatch(/Accept (This |the )?Proposal/);
        }
    });

    it("the public action records the one response the database allows for a new publication", () => {
        const source = readFileSync(path.join(SRC, "app/proposal/[token]/actions.ts"), "utf8");
        expect(source.match(/p_response:/g)).toHaveLength(1);
        expect(source).toContain('p_response: "acknowledged"');
    });
});

describe("specific safe rounding refusal guidance",()=>{
 for(const count of [12,55] as const)for(const kind of ["gap","sign"] as const){
  it(`shows ${kind} guidance for synthetic ${count} lines`,async()=>{
   const {roundingInput}=await import("@/lib/__fixtures__/proposal-rounding");const input=roundingInput(count,kind);
   const html=review({context:{project:{...input.project,validity_days:30},profile:input.profile,estimate:input.estimate,nextVersion:1}});
   expect(html).toContain(kind==="gap"?"Rounding gap exceeds tolerance.":"Rounding would reverse a priced item's sign.");
   expect(html).toContain("Review the estimate before sending.");
   expect(html).not.toContain("This draft cannot be previewed. Review the current proposal details and terms.");
  });
 }
});
