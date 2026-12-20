import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROPOSAL_COVER_PHOTO_ENV } from "@/lib/proposal-cover-photo";
import { fakeSupabase } from "@/lib/__fixtures__/fake-supabase";
import { representativeInput } from "@/lib/__fixtures__/proposal";

const mocks = vi.hoisted(() => ({
    requireEditableProjectAccess: vi.fn(),
    requireProjectAccess: vi.fn(),
    createAdminClient: vi.fn(),
    sendProposalEmail: vi.fn(),
    generateStructured: vi.fn(),
}));
vi.mock("@/lib/supabase/project-resource-access", () => ({ requireEditableProjectAccess: mocks.requireEditableProjectAccess }));
vi.mock("@/lib/supabase/auth-utils", () => ({ requireProjectAccess: mocks.requireProjectAccess }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock("@/lib/email", () => ({ sendProposalEmail: mocks.sendProposalEmail }));
// The real budget wrapper runs. Only the provider call itself is replaced, with canned replies.
vi.mock("@/lib/ai", async (original) => ({ ...(await original<typeof import("@/lib/ai")>()), generateStructured: mocks.generateStructured }));
vi.mock("@/lib/storage/public-image", () => ({ validatePublicImage: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { hashProposalAccessToken, hashProposalContent, type ProposalPublicationSnapshot } from "@/lib/proposal-publication";
import {
    AI_ADDED_FIGURES_ERROR,
    AI_UNAVAILABLE_ERROR,
    DELIVERY_ERROR,
    DRAFT_SAVE_ERROR,
    EMAIL_RECIPIENT_CONFIRM_ERROR,
    PUBLISH_ERROR,
    REVIEW_CHANGED_ERROR,
    buildPreviewSnapshot,
    draftFromProject,
    type ProposalDraftPayload,
    type ReviewContext,
} from "@/lib/proposal-review";
import { responseWording, type ProposalResponseKind } from "@/lib/proposal-response";
import { SITE_PHOTO_ELSEWHERE_ERROR } from "@/lib/proposal-site-photos";
import {
    getProposalPublicationAction,
    publishProposalAction,
    retryProposalDeliveryAction,
    saveProposalDraftAction,
    suggestProposalWordingAction,
} from "./actions";

import { fakeAiBudget } from "@/lib/__fixtures__/fake-ai-budget";
import { WORDING_AI_INPUT_MAX, WORDING_TOO_LONG } from "@/lib/cohort-ai/proposal-wording";
import { COHORT_AI_OFF } from "@/lib/cohort-ai/shared";

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROJECT_ID = "22222222-2222-4222-8222-222222222222";
const ESTIMATE_ID = "33333333-3333-4333-8333-333333333333";
const DELIVERY_ID = "55555555-5555-4555-8555-555555555555";

const input = representativeInput();
/** A link shaped like an upload to the photo bucket, on a synthetic host. */
const storedPhoto = (path: string) => `https://storage.example.test/storage/v1/object/public/proposal-photos/${path}`;

let world: ReturnType<typeof fakeSupabase>;

/**
 * The fingerprint the review screen sends with a send: that of the snapshot
 * it previews for the project, estimate and profile as they stand now. It is
 * worked out here the way the screen does it, from the draft, and not by the
 * action under test.
 */
async function reviewedContent(responseKind: ProposalResponseKind): Promise<string> {
    const project = world.tables.projects[0] as unknown as ReviewContext["project"];
    const estimate = (world.tables.estimates.find((row) => row.is_active) ?? null) as unknown as ReviewContext["estimate"];
    const versions = world.tables.proposal_publications.map((row) => Number(row.version_number) || 0);
    const context: ReviewContext = { project, profile: world.tables.profiles[0], estimate, nextVersion: Math.max(0, ...versions) + 1 };
    let key = 0;
    const preview = buildPreviewSnapshot(context, draftFromProject(project, () => `k${key++}`), responseKind, "2026-10-05T09:00:00.000Z");
    return preview ? hashProposalContent(preview) : "0".repeat(64);
}

/** Sends the proposal as the review screen does: with the fingerprint of what is on screen. */
async function publishAsReviewed(responseKind: ProposalResponseKind, deliverByEmail: boolean, emailRecipientConfirmed = deliverByEmail) {
    return publishProposalAction(PROJECT_ID, {
        responseKind,
        deliverByEmail,
        emailRecipientConfirmed: deliverByEmail ? emailRecipientConfirmed : undefined,
        reviewedContent: await reviewedContent(responseKind),
    });
}

function setup(projectPatch: Record<string, unknown> = {}, publications: Record<string, unknown>[] = []) {
    const db = fakeSupabase({
        projects: [{
            ...input.project,
            id: PROJECT_ID,
            user_id: USER_ID,
            status: "Estimating",
            validity_days: 30,
            tc_overrides: null,
            client_email: "alex@example.test",
            is_vat_reverse_charge: false,
            current_proposal_publication_id: null,
            payment_schedule: structuredClone(input.project.payment_schedule),
            programme_phases: structuredClone(input.project.programme_phases),
            site_photos: structuredClone(input.project.site_photos),
            selected_case_study_ids: structuredClone(input.project.selected_case_study_ids),
            ...projectPatch,
        }],
        estimates: [{ ...input.estimate, id: ESTIMATE_ID, project_id: PROJECT_ID, is_active: true }],
        profiles: [{ ...input.profile, id: USER_ID }],
        proposal_publications: publications,
        proposal_delivery_attempts: [],
    });
    db.onRpc((name, args) => name === "publish_proposal_publication"
        ? { data: [{ publication_id: args.p_publication_id, delivery_id: args.p_delivery_email ? DELIVERY_ID : null }], error: null }
        : { data: null, error: null });

    // The delivery ledger is server-only, as the database grants make it:
    // the service role holds it and the contractor's session is refused.
    const admin = fakeSupabase({ proposal_delivery_attempts: [] });
    db.fail("proposal_delivery_attempts", "select", "42501", Number.MAX_SAFE_INTEGER, "permission denied for table proposal_delivery_attempts");
    const access = { user: { id: USER_ID }, supabase: db.client };
    mocks.requireEditableProjectAccess.mockResolvedValue(access);
    mocks.requireProjectAccess.mockResolvedValue(access);
    mocks.createAdminClient.mockReturnValue(admin.client);
    mocks.sendProposalEmail.mockResolvedValue({ data: { id: "provider-1" }, error: null });
    world = db;
    return { db, admin };
}

const payload: ProposalDraftPayload = {
    introduction: "Hello.",
    scope: "Refit the bathroom.",
    exclusions: "Decorating",
    clarifications: "",
    closing: "",
    validityDays: 21,
    coverPhoto: null,
    paymentSchedule: [
        { id: "p1", stage: "Deposit", description: "On booking", percentage: 30 },
        { id: "p2", stage: "Balance", description: "On completion", percentage: 70 },
    ],
    photos: [{ url: "https://images.example.test/a.jpg", caption: "Before" }],
    caseStudyIds: ["cs-1"],
    terms: null,
};

const publishedSnapshot = (db: ReturnType<typeof setup>["db"]) =>
    db.rpcCalls.find((call) => call.name === "publish_proposal_publication")!.args.p_snapshot as ProposalPublicationSnapshot;

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://app.example.test");
});

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("saveProposalDraftAction", () => {
    it("does not write proposal_cover_photo while the rollout gate is off (pre-migration)", async () => {
        vi.stubEnv(PROPOSAL_COVER_PHOTO_ENV, "");
        const { db } = setup();
        await expect(saveProposalDraftAction(PROJECT_ID, {
            ...payload,
            coverPhoto: "illustrative_render",
        })).resolves.toEqual({ success: true });
        expect(db.updates[0].values).not.toHaveProperty("proposal_cover_photo");
    });

    it("persists proposal_cover_photo only after the rollout gate is on", async () => {
        vi.stubEnv(PROPOSAL_COVER_PHOTO_ENV, "1");
        const { db } = setup();
        await expect(saveProposalDraftAction(PROJECT_ID, {
            ...payload,
            coverPhoto: "illustrative_render",
        })).resolves.toEqual({ success: true });
        expect(db.updates[0].values.proposal_cover_photo).toBe("illustrative_render");
    });

    it("saves the contractor's wording and choices in one owner-scoped update", async () => {
        const { db } = setup();
        await expect(saveProposalDraftAction(PROJECT_ID, payload)).resolves.toEqual({ success: true });
        expect(db.updates).toHaveLength(1);
        expect(db.updates[0].filters).toEqual({ id: PROJECT_ID, user_id: USER_ID });
        expect(db.updates[0].values).toEqual({
            proposal_introduction: "Hello.",
            scope_text: "Refit the bathroom.",
            exclusions_text: "Decorating",
            clarifications_text: null,
            closing_statement: null,
            validity_days: 21,
            site_photos: [{ url: "https://images.example.test/a.jpg", caption: "Before" }],
            selected_case_study_ids: ["cs-1"],
            tc_overrides: null,
            payment_schedule: [
                { id: "p1", stage: "Deposit", description: "On booking", percentage: 30 },
                { id: "p2", stage: "Balance", description: "On completion", percentage: 70 },
            ],
        });
    });

    it("leaves fixed-amount payment stages untouched when told to", async () => {
        const { db } = setup();
        await saveProposalDraftAction(PROJECT_ID, { ...payload, paymentSchedule: null });
        expect(db.updates[0].values).not.toHaveProperty("payment_schedule");
    });

    it("persists unrelated draft fields when payment stages are omitted for an in-progress payment draft", async () => {
        const { db } = setup();
        const before = structuredClone(db.tables.projects[0].payment_schedule);
        await expect(saveProposalDraftAction(PROJECT_ID, {
            ...payload,
            scope: "Scope saved while payment percentages are incomplete on screen.",
            paymentSchedule: null,
        })).resolves.toEqual({ success: true });
        expect(db.tables.projects[0].scope_text).toBe("Scope saved while payment percentages are incomplete on screen.");
        expect(db.tables.projects[0].payment_schedule).toEqual(before);
        expect(db.updates[0].values).not.toHaveProperty("payment_schedule");
    });

    it("keeps nothing from a failed save, and the same payload succeeds on retry", async () => {
        const { db } = setup();
        db.fail("projects", "update", "57014");
        await expect(saveProposalDraftAction(PROJECT_ID, payload)).resolves.toEqual({ success: false, error: DRAFT_SAVE_ERROR });
        expect(db.tables.projects[0].scope_text).toBe(input.project.scope_text);
        await expect(saveProposalDraftAction(PROJECT_ID, payload)).resolves.toEqual({ success: true });
        expect(db.tables.projects[0].scope_text).toBe("Refit the bathroom.");
    });

    it("refuses a locked project with the reason, and another user's project without one", async () => {
        const { db } = setup();
        mocks.requireEditableProjectAccess.mockRejectedValueOnce(new Error("This project is archived. Restore it before editing pre-contract information."));
        await expect(saveProposalDraftAction(PROJECT_ID, payload)).resolves.toEqual({
            success: false,
            error: "This project is archived. Restore it before editing pre-contract information.",
        });
        mocks.requireEditableProjectAccess.mockRejectedValueOnce(new Error("Unauthorized project access."));
        await expect(saveProposalDraftAction(PROJECT_ID, payload)).resolves.toEqual({ success: false, error: "You can't change this proposal." });
        expect(db.updates).toEqual([]);
    });

    it.each([
        ["an unsafe photo link", { ...payload, photos: [{ url: "javascript:alert(1)", caption: "" }] }],
        ["payment stages over 100%", { ...payload, paymentSchedule: [{ id: "a", stage: "A", description: "", percentage: 60 }, { id: "b", stage: "B", description: "", percentage: 60 }] }],
        ["payment stages under 100%", { ...payload, paymentSchedule: [{ id: "a", stage: "Deposit", description: "", percentage: 40 }] }],
        ["a validity of zero days", { ...payload, validityDays: 0 }],
        ["an oversized scope", { ...payload, scope: "x".repeat(20_001) }],
    ])("rejects %s without writing", async (_label, bad) => {
        const { db } = setup();
        const result = await saveProposalDraftAction(PROJECT_ID, bad as ProposalDraftPayload);
        expect(result.success).toBe(false);
        expect(db.updates).toEqual([]);
    });

    it("never reads or writes a published version", async () => {
        const { db } = setup();
        await saveProposalDraftAction(PROJECT_ID, payload);
        expect(db.log.some((entry) => entry.includes("proposal_publications") || entry.startsWith("rpc:"))).toBe(false);
    });

    it.each([
        ["another job's photo", `${USER_ID}/proposal/99999999-9999-4999-8999-999999999999/a.jpg`],
        ["another contractor's folder", `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/proposal/${PROJECT_ID}/a.jpg`],
        ["a case-study image", `${USER_ID}/case-study/a.jpg`],
        ["a branding image", `${USER_ID}/branding/a.png`],
    ])("D51 refuses %s as a site photo without writing", async (_label, path) => {
        const { db } = setup();
        const before = structuredClone(db.tables.projects[0]);
        await expect(saveProposalDraftAction(PROJECT_ID, { ...payload, photos: [...payload.photos, { url: storedPhoto(path), caption: "" }] }))
            .resolves.toEqual({ success: false, error: SITE_PHOTO_ELSEWHERE_ERROR });
        expect(db.updates).toEqual([]);
        expect(db.tables.projects[0]).toEqual(before);
    });

    it("D51 saves a photo uploaded for this job, beside one that does not follow the upload layout", async () => {
        const { db } = setup();
        const mine = storedPhoto(`${USER_ID}/proposal/${PROJECT_ID}/a.jpg`);
        await expect(saveProposalDraftAction(PROJECT_ID, { ...payload, photos: [...payload.photos, { url: mine, caption: "After strip out" }] }))
            .resolves.toEqual({ success: true });
        expect(db.updates[0].values.site_photos).toEqual([
            { url: "https://images.example.test/a.jpg", caption: "Before" },
            { url: mine, caption: "After strip out" },
        ]);
    });
});

describe("D51 publishing a job that already holds another job's photo", () => {
    it("sends the proposal without it, and what is sent is what was previewed", async () => {
        const mine = storedPhoto(`${USER_ID}/proposal/${PROJECT_ID}/a.jpg`);
        const { db } = setup({
            site_photos: [
                { url: storedPhoto(`${USER_ID}/proposal/99999999-9999-4999-8999-999999999999/a.jpg`), caption: "Another job" },
                { url: mine, caption: "This job" },
            ],
        });
        const result = await publishAsReviewed("acknowledgement", false);
        expect(result).toMatchObject({ success: true, versionNumber: 1 });
        expect(publishedSnapshot(db).photos).toEqual([{ url: mine, caption: "This job" }]);
        // Publishing never rewrites the saved draft.
        expect(db.updates.some((update) => "site_photos" in update.values)).toBe(false);
    });
});

describe("publishProposalAction", () => {
    it("refuses to issue when saved payment stages do not cover the full price", async () => {
        setup({ payment_schedule: [{ id: "p1", stage: "Deposit", description: "On booking", percentage: 30 }] });
        const reviewed = await reviewedContent("acknowledgement");
        const result = await publishProposalAction(PROJECT_ID, { responseKind: "acknowledgement", deliverByEmail: false, reviewedContent: reviewed });
        expect(result.success).toBe(false);
        if (result.success) return;
        expect(result.error).toMatch(/100%/);
        expect(world.rpcCalls).toEqual([]);
    });

    it("publishes an acknowledgement proposal with the canonical programme in the snapshot", async () => {
        const { db } = setup();
        const result = await publishAsReviewed("acknowledgement", false);
        expect(result).toMatchObject({ success: true, versionNumber: 1, delivery: { status: "not_requested" } });
        if (!result.success) return;
        expect(result.url).toMatch(/^https:\/\/app\.example\.test\/proposal\/[a-f0-9]{64}$/);

        const snapshot = publishedSnapshot(db);
        expect(snapshot.publication.response_mode).toBe("acknowledgement");
        expect(snapshot.response).toEqual({ kind: "acknowledgement", notice: responseWording("acknowledgement").notice });
        expect(snapshot.programme_plan).toMatchObject({ start_date: "2026-11-02", end_date: "2026-11-20", duration_label: "15 working days (3 weeks)" });
        expect(snapshot.commercial).toMatchObject({ contract_sum_ex_vat: 7552.05, vat_rate: 20, vat_treatment: "standard", contract_sum_inc_vat: 9062.46 });
        expect(snapshot.case_studies?.map((study) => study.title)).toEqual(["Shower room, 3 Sample Street"]);
        expect(snapshot.photos).toHaveLength(2);

        const args = db.rpcCalls[0].args;
        expect(args.p_contract_sum_ex_vat).toBe(7552.05);
        expect(args.p_delivery_email).toBeNull();
        // The link's token is stored only as its hash.
        expect(args.p_token_hash).toBe(await hashProposalAccessToken(result.url.split("/").pop()!));
        expect(mocks.sendProposalEmail).not.toHaveBeenCalled();
    });

    it("publishes a priced client bill with the client's item references and nothing else from its lines", async () => {
        const { db } = setup();
        const estimate = db.tables.estimates[0];
        estimate.is_client_boq = true;
        estimate.estimate_lines = (estimate.estimate_lines as Array<Record<string, unknown>>).map((line, index) => ({
            ...line, client_ref: `3.${index + 1}`, unit_rate: 99, pricing_mode: "buildup", estimate_line_components: [{ id: `c${index}`, unit_rate: 55 }],
        }));
        // The screen's fingerprint and the server's rebuild agree, so the send goes through.
        const result = await publishAsReviewed("acknowledgement", false);
        expect(result).toMatchObject({ success: true, versionNumber: 1 });

        expect(db.selects.filter((select) => select.table === "estimates").map((select) => select.columns)).toEqual(["*, estimate_lines(*)"]);
        const snapshot = publishedSnapshot(db);
        expect(snapshot.document_presentation_version).toBe(10);
        expect(snapshot.commercial.contract_sum_ex_vat).toBe(7552.05);
        expect(snapshot.commercial.fee_items.map((item) => [item.client_ref, item.description])).toEqual([
            ["3.1", "Strip out bathroom and dispose"],
            ["3.2", "First and second fix plumbing"],
            ["3.3", "Board and tank shower area"],
            ["3.4", "Wall and floor tiling"],
            ["3.5", "Fit sanitaryware supplied by client"],
        ]);
        // A line's cost build-up never reaches the client.
        expect(JSON.stringify(snapshot)).not.toMatch(/unit_rate|estimate_line_components|pricing_mode/);
    });

    it("publishes a non-binding intention under the acknowledgement mode", async () => {
        const { db } = setup();
        await publishAsReviewed("non_binding_intent", false);
        const snapshot = publishedSnapshot(db);
        expect(snapshot.publication.response_mode).toBe("acknowledgement");
        expect(snapshot.response).toEqual({ kind: "non_binding_intent", notice: responseWording("non_binding_intent").notice });
    });

    it.each(["binding_acceptance", "accepted", "", null, undefined])("refuses to publish asking for %j, before touching the database", async (kind) => {
        const { db } = setup();
        const result = await publishAsReviewed(kind as never, false);
        expect(result).toEqual({ success: false, error: PUBLISH_ERROR });
        expect(db.log).toEqual([]);
        expect(mocks.requireEditableProjectAccess).not.toHaveBeenCalled();
    });

    it("blocks a proposal with no programme, checked again on the server", async () => {
        const { db } = setup({ programme_phases: [] });
        const result = await publishAsReviewed("acknowledgement", true);
        expect(result.success).toBe(false);
        if (!result.success) expect(result.error).toContain("Add the start date and how long the job takes in Programme.");
        expect(db.rpcCalls).toEqual([]);
        expect(mocks.sendProposalEmail).not.toHaveBeenCalled();
    });

    it("blocks a proposal with a duration but no start date", async () => {
        const { db } = setup({ start_date: null });
        const result = await publishAsReviewed("acknowledgement", false);
        expect(result.success).toBe(false);
        expect(db.rpcCalls).toEqual([]);
    });

    it("blocks a proposal with no scope or no payment stages", async () => {
        const { db } = setup({ scope_text: "", payment_schedule: [] });
        const result = await publishAsReviewed("acknowledgement", false);
        expect(result.success).toBe(false);
        expect(db.rpcCalls).toEqual([]);
    });

    it("refuses a locked project and one without exactly one active estimate", async () => {
        const { db } = setup();
        mocks.requireEditableProjectAccess.mockRejectedValueOnce(new Error("This proposal has been accepted. Record later scope or price changes as variations."));
        await expect(publishAsReviewed("acknowledgement", false)).resolves.toMatchObject({
            success: false,
            error: "This proposal has been accepted. Record later scope or price changes as variations.",
        });
        db.tables.estimates[0].is_active = false;
        await expect(publishAsReviewed("acknowledgement", false)).resolves.toMatchObject({
            success: false,
            error: "Exactly one active estimate is required before publishing this proposal.",
        });
        expect(db.rpcCalls).toEqual([]);
    });

    it("reports a publication the database refused as not published, and sends no email", async () => {
        const { db } = setup();
        db.fail("publish_proposal_publication", "rpc", "23514", 1, "Published contract sum does not match the active estimate.");
        const result = await publishAsReviewed("acknowledgement", true);
        expect(result).toEqual({ success: false, error: "Published contract sum does not match the active estimate." });
        expect(mocks.sendProposalEmail).not.toHaveBeenCalled();
    });

    it("sends no email when deliverByEmail is true but the recipient address was not confirmed", async () => {
        const { db } = setup();
        const reviewed = await reviewedContent("acknowledgement");
        const result = await publishProposalAction(PROJECT_ID, {
            responseKind: "acknowledgement",
            deliverByEmail: true,
            emailRecipientConfirmed: false,
            reviewedContent: reviewed,
        });
        expect(result).toEqual({ success: false, error: EMAIL_RECIPIENT_CONFIRM_ERROR });
        expect(db.rpcCalls).toEqual([]);
        expect(mocks.sendProposalEmail).not.toHaveBeenCalled();
    });

    it("emails the client only after the publication commits, worded for the chosen response", async () => {
        const { db, admin } = setup();
        const result = await publishAsReviewed("non_binding_intent", true);
        expect(result).toMatchObject({ success: true, delivery: { status: "sent", email: "alex@example.test" } });
        expect(db.rpcCalls[0].args.p_delivery_email).toBe("alex@example.test");
        expect(mocks.sendProposalEmail).toHaveBeenCalledWith(expect.objectContaining({
            clientEmail: "alex@example.test",
            responseKind: "non_binding_intent",
            idempotencyKey: `proposal-delivery/${DELIVERY_ID}`,
        }));
        expect(admin.rpcCalls).toEqual([{
            name: "record_proposal_delivery_attempt",
            args: { p_delivery_id: DELIVERY_ID, p_succeeded: true, p_provider_message_id: "provider-1", p_error_code: null },
        }]);
    });

    it.each([
        ["the provider rejects it", () => mocks.sendProposalEmail.mockResolvedValue({ data: null, error: { name: "validation_error" } })],
        ["the send throws", () => mocks.sendProposalEmail.mockRejectedValue(new Error("RESEND_API_KEY is required to send email."))],
    ])("still reports the publication as published when %s", async (_label, arrange) => {
        const { admin } = setup();
        arrange();
        const result = await publishAsReviewed("acknowledgement", true);
        expect(result).toMatchObject({ success: true, versionNumber: 1, delivery: { status: "failed", email: "alex@example.test" } });
        expect(admin.rpcCalls[0].args).toMatchObject({ p_delivery_id: DELIVERY_ID, p_succeeded: false });
    });

    it("still reports the publication as published when the email outcome cannot be recorded", async () => {
        const { admin } = setup();
        admin.fail("record_proposal_delivery_attempt", "rpc");
        const result = await publishAsReviewed("acknowledgement", true);
        expect(result).toMatchObject({ success: true, delivery: { status: "sent" } });
    });

    it("sends no email when there is no client email, even if asked", async () => {
        const { db } = setup({ client_email: null });
        const result = await publishAsReviewed("acknowledgement", true);
        expect(result).toMatchObject({ success: true, delivery: { status: "not_requested" } });
        expect(db.rpcCalls[0].args.p_delivery_email).toBeNull();
    });

    it("republishing makes the next version and never updates an earlier publication", async () => {
        const earlier = { id: "pub-1", project_id: PROJECT_ID, version_number: 1, status: "viewed", snapshot: { frozen: true }, snapshot_hash: "h1" };
        const { db } = setup({}, [earlier]);
        await saveProposalDraftAction(PROJECT_ID, { ...payload, scope: "A different scope after sending." });
        const result = await publishAsReviewed("acknowledgement", false);
        expect(result).toMatchObject({ success: true, versionNumber: 2 });
        expect(publishedSnapshot(db).content.scope).toBe("A different scope after sending.");
        // The earlier row is untouched: superseding it is the database's job, inside the publish transaction.
        expect(db.tables.proposal_publications[0]).toEqual(earlier);
        expect(db.updates.every((update) => update.table === "projects")).toBe(true);
    });
});

describe("what is published is what was reviewed", () => {
    it("publishes when the saved proposal is the one on the contractor's screen, and returns its fingerprint", async () => {
        const { db } = setup();
        const reviewed = await reviewedContent("acknowledgement");
        const result = await publishProposalAction(PROJECT_ID, { responseKind: "acknowledgement", deliverByEmail: false, reviewedContent: reviewed });
        expect(result).toMatchObject({ success: true, contentHash: reviewed });
        // The fingerprint of the immutable snapshot is the fingerprint that was reviewed.
        expect(await hashProposalContent(publishedSnapshot(db))).toBe(reviewed);
    });

    it.each([
        ["the price", () => { (world.tables.estimates[0].estimate_lines as Array<{ line_total: number }>)[0].line_total += 100; }],
        ["a programme stage", () => { (world.tables.projects[0].programme_phases as Array<{ name: string }>)[0].name = "Demolition"; }],
        ["the start date", () => { world.tables.projects[0].start_date = "2026-11-09"; }],
        ["a payment stage", () => {
            world.tables.projects[0].payment_schedule = [
                { id: "p1", stage: "Revised deposit", description: "On booking", percentage: 35 },
                { id: "p2", stage: "Balance", description: "On completion", percentage: 65 },
            ];
        }],
        ["the scope", () => { world.tables.projects[0].scope_text = "A different scope."; }],
        ["the terms", () => { world.tables.projects[0].tc_overrides = [{ clause_number: 1, title: "Payment", body: "Paid on the day." }]; }],
        ["the company profile", () => { world.tables.profiles[0].capability_statement = "A different description."; }],
        ["the VAT treatment", () => { world.tables.projects[0].is_vat_reverse_charge = true; }],
    ])("publishes nothing when %s changed after the contractor read the preview", async (_what, change) => {
        const { db } = setup();
        const reviewed = await reviewedContent("acknowledgement");
        change();
        const result = await publishProposalAction(PROJECT_ID, {
            responseKind: "acknowledgement", deliverByEmail: true, emailRecipientConfirmed: true, reviewedContent: reviewed,
        });
        expect(result).toEqual({ success: false, error: REVIEW_CHANGED_ERROR, changed: true });
        expect(db.rpcCalls).toEqual([]);
        expect(mocks.sendProposalEmail).not.toHaveBeenCalled();

        // Read again, it can be sent.
        await expect(publishAsReviewed("acknowledgement", false)).resolves.toMatchObject({ success: true });
    });

    it("publishes nothing when the response asked for is not the one that was previewed", async () => {
        const { db } = setup();
        const reviewed = await reviewedContent("acknowledgement");
        const result = await publishProposalAction(PROJECT_ID, { responseKind: "non_binding_intent", deliverByEmail: false, reviewedContent: reviewed });
        expect(result).toMatchObject({ success: false, changed: true });
        expect(db.rpcCalls).toEqual([]);
    });

    it.each([undefined, null, "", "not-a-fingerprint", "A".repeat(64)])("refuses a send that does not say what was reviewed (%j), before touching the database", async (value) => {
        const { db } = setup();
        const result = await publishProposalAction(PROJECT_ID, { responseKind: "acknowledgement", deliverByEmail: false, reviewedContent: value as never });
        expect(result).toEqual({ success: false, error: REVIEW_CHANGED_ERROR, changed: true });
        expect(db.log).toEqual([]);
    });

    it("is not thrown by when it is sent: the same draft sent a day later has the same fingerprint", async () => {
        setup();
        const context: ReviewContext = {
            project: world.tables.projects[0] as unknown as ReviewContext["project"],
            profile: world.tables.profiles[0],
            estimate: world.tables.estimates[0] as unknown as ReviewContext["estimate"],
            nextVersion: 1,
        };
        const draft = draftFromProject(context.project, () => "k");
        const monday = buildPreviewSnapshot(context, draft, "acknowledgement", "2026-10-05T09:00:00.000Z")!;
        const tuesday = buildPreviewSnapshot(context, draft, "acknowledgement", "2026-10-06T17:30:00.000Z")!;
        expect(tuesday.publication.expires_at).not.toBe(monday.publication.expires_at);
        expect(await hashProposalContent(tuesday)).toBe(await hashProposalContent(monday));
    });
});

describe("retryProposalDeliveryAction", () => {
    const token = "ab".repeat(32);
    const url = `https://app.example.test/proposal/${token}`;
    const PUBLICATION_ID = "66666666-6666-4666-8666-666666666666";

    async function arrange(status = "sent", attemptStatus = "failed") {
        const snapshot = { project: { name: "Job", client_name: "Alex Client", site_address: null }, contractor: { company_name: "Example Building Ltd" }, publication: { response_mode: "acknowledgement" }, response: { kind: "non_binding_intent" } };
        const world = setup({}, [{ id: PUBLICATION_ID, project_id: PROJECT_ID, token_hash: await hashProposalAccessToken(token), status, snapshot }]);
        world.admin.tables.proposal_delivery_attempts.push({ id: DELIVERY_ID, publication_id: PUBLICATION_ID, status: attemptStatus, attempt_count: 1, recipient_email: "alex@example.test" });
        return world;
    }

    it("sends no email on retry without recipient confirmation", async () => {
        await arrange();
        await expect(retryProposalDeliveryAction(PROJECT_ID, { publicationId: PUBLICATION_ID, url })).resolves.toEqual({
            success: false,
            error: EMAIL_RECIPIENT_CONFIRM_ERROR,
        });
        expect(mocks.sendProposalEmail).not.toHaveBeenCalled();
    });

    it("sends the email again for the same publication, worded from its own snapshot", async () => {
        const { db, admin } = await arrange();
        await expect(retryProposalDeliveryAction(PROJECT_ID, { publicationId: PUBLICATION_ID, url, recipientEmailConfirmed: true })).resolves.toEqual({
            success: true,
            delivery: { status: "sent", email: "alex@example.test" },
        });
        expect(mocks.sendProposalEmail).toHaveBeenCalledWith(expect.objectContaining({
            proposalUrl: url,
            responseKind: "non_binding_intent",
            idempotencyKey: `proposal-delivery/${DELIVERY_ID}/retry-1`,
        }));
        expect(admin.rpcCalls[0].args).toMatchObject({ p_delivery_id: DELIVERY_ID, p_succeeded: true });
        // Nothing about the publication changes.
        expect(db.updates).toEqual([]);
        expect(db.rpcCalls).toEqual([]);
    });

    it("reports a second failure as a failed email, not as an error in the publication", async () => {
        await arrange();
        mocks.sendProposalEmail.mockRejectedValue(new Error("provider down"));
        await expect(retryProposalDeliveryAction(PROJECT_ID, { publicationId: PUBLICATION_ID, url, recipientEmailConfirmed: true })).resolves.toEqual({
            success: true,
            delivery: { status: "failed", email: "alex@example.test" },
        });
    });

    it("refuses a link that does not belong to the publication", async () => {
        await arrange();
        await expect(retryProposalDeliveryAction(PROJECT_ID, { publicationId: PUBLICATION_ID, url: `https://evil.example.test/proposal/${"cd".repeat(32)}`, recipientEmailConfirmed: true }))
            .resolves.toEqual({ success: false, error: DELIVERY_ERROR });
        await expect(retryProposalDeliveryAction(PROJECT_ID, { publicationId: PUBLICATION_ID, url: "not a link", recipientEmailConfirmed: true }))
            .resolves.toEqual({ success: false, error: DELIVERY_ERROR });
        expect(mocks.sendProposalEmail).not.toHaveBeenCalled();
    });

    it("does not email a version that is no longer open, or one already delivered", async () => {
        await arrange("revoked");
        const closed = await retryProposalDeliveryAction(PROJECT_ID, { publicationId: PUBLICATION_ID, url, recipientEmailConfirmed: true });
        expect(closed.success).toBe(false);
        await arrange("sent", "sent");
        await expect(retryProposalDeliveryAction(PROJECT_ID, { publicationId: PUBLICATION_ID, url, recipientEmailConfirmed: true })).resolves.toEqual({
            success: true,
            delivery: { status: "sent", email: "alex@example.test" },
        });
        expect(mocks.sendProposalEmail).not.toHaveBeenCalled();
    });

    it("refuses another user's project", async () => {
        await arrange();
        mocks.requireProjectAccess.mockRejectedValue(new Error("Unauthorized project access."));
        await expect(retryProposalDeliveryAction(PROJECT_ID, { publicationId: PUBLICATION_ID, url, recipientEmailConfirmed: true })).resolves.toEqual({ success: false, error: "You can't send this proposal." });
    });
});

describe("suggestProposalWordingAction", () => {
    const canned = (text: string) => mocks.generateStructured.mockResolvedValue({ data: { text }, model: "canned", usage: { promptTokens: 60, completionTokens: 25 } });
    /** The contractor may edit; the server's own client is the synthetic budget. */
    function wording(options: { cohortEnabled?: boolean } = { cohortEnabled: true }) {
        const world = setup();
        const budget = fakeAiBudget(options);
        mocks.createAdminClient.mockReturnValue(budget.admin);
        return { ...world, budget };
    }

    it("returns wording and writes nothing", async () => {
        const { db, budget } = wording();
        canned("  We will refit the bathroom.  ");
        await expect(suggestProposalWordingAction(PROJECT_ID, "scope", "we do the bathroom")).resolves.toEqual({ ok: true, text: "We will refit the bathroom." });
        expect(db.log).toEqual([]);
        const request = mocks.generateStructured.mock.calls[0][0] as { system: string; user: string };
        expect(request.system).toContain("Do not add any fact, figure, price, date, duration");
        expect(request.system).not.toContain("we do the bathroom");
        expect(JSON.parse(request.user)).toEqual({ text: "we do the bathroom" });
        expect(mocks.generateStructured).toHaveBeenCalledTimes(1);
        expect(budget.attempts).toHaveLength(1);
        expect(budget.attempts[0]).toMatchObject({ user_id: USER_ID, feature: "proposal.wording", outcome: "ok", reserved_output_tokens: 2000, completion_tokens: 25, prompt_version: "proposal-wording-v1" });
    });

    it("checks the contractor may edit the project before the privileged client, the budget or the assistant", async () => {
        const { budget } = wording();
        mocks.requireEditableProjectAccess.mockRejectedValue(new Error("Unauthorized project access."));
        await expect(suggestProposalWordingAction(PROJECT_ID, "scope", "text")).resolves.toEqual({ ok: false, error: "You can't change this proposal." });
        expect(mocks.generateStructured).not.toHaveBeenCalled();
        expect(mocks.createAdminClient).not.toHaveBeenCalled();
        expect(budget.rpcCalls).toEqual([]);
    });

    it("fails quietly so the contractor's own wording carries on working", async () => {
        const { budget } = wording();
        mocks.generateStructured.mockRejectedValue(new Error("OPENAI_API_KEY missing"));
        await expect(suggestProposalWordingAction(PROJECT_ID, "closing", "text")).resolves.toEqual({ ok: false, error: AI_UNAVAILABLE_ERROR });
        // Not retried, and charged its whole reservation because nothing is known about what it cost.
        expect(mocks.generateStructured).toHaveBeenCalledTimes(1);
        expect(budget.charged()).toEqual([2000]);
        mocks.createAdminClient.mockImplementation(() => { throw new Error("SUPABASE_SERVICE_ROLE_KEY missing"); });
        await expect(suggestProposalWordingAction(PROJECT_ID, "closing", "text")).resolves.toEqual({ ok: false, error: AI_UNAVAILABLE_ERROR });
        expect(mocks.generateStructured).toHaveBeenCalledTimes(1);
    });

    it("rejects an unknown field, empty or over-long text without the budget or the assistant", async () => {
        const { budget } = wording();
        await expect(suggestProposalWordingAction(PROJECT_ID, "price" as never, "text")).resolves.toMatchObject({ ok: false });
        await expect(suggestProposalWordingAction(PROJECT_ID, "scope", "   ")).resolves.toMatchObject({ ok: false });
        await expect(suggestProposalWordingAction(PROJECT_ID, "scope", "w".repeat(WORDING_AI_INPUT_MAX + 1))).resolves.toEqual({ ok: false, error: WORDING_TOO_LONG });
        await expect(suggestProposalWordingAction(PROJECT_ID, "scope", "\\".repeat(WORDING_AI_INPUT_MAX))).resolves.toEqual({ ok: false, error: WORDING_TOO_LONG });
        expect(mocks.generateStructured).not.toHaveBeenCalled();
        expect(budget.rpcCalls).toEqual([]);
    });

    it("the server drops a reply that adds a figure, and still records what it used", async () => {
        const { budget } = wording();
        canned("We will refit the bathroom in 3 weeks.");
        await expect(suggestProposalWordingAction(PROJECT_ID, "scope", "we do the bathroom")).resolves.toEqual({ ok: false, error: AI_ADDED_FIGURES_ERROR });
        expect(budget.attempts[0]).toMatchObject({ outcome: "rejected:tripwire", completion_tokens: 25 });
    });

    it("as seeded, the feature is off: no call, and it says so", async () => {
        const { budget } = wording({});
        canned("We will refit the bathroom.");
        await expect(suggestProposalWordingAction(PROJECT_ID, "scope", "we do the bathroom")).resolves.toEqual({ ok: false, error: COHORT_AI_OFF });
        expect(mocks.generateStructured).not.toHaveBeenCalled();
        expect(budget.attempts).toEqual([]);
    });
});

describe("getProposalPublicationAction", () => {
    const rows = [
        { id: "pub-1", project_id: PROJECT_ID, snapshot: { v: 1 }, snapshot_hash: "h1" },
        { id: "pub-2", project_id: PROJECT_ID, snapshot: { v: 2 }, snapshot_hash: "h2" },
        { id: "pub-x", project_id: "another-project", snapshot: { v: 9 }, snapshot_hash: "hx" },
    ];

    it("loads the current version from its publication row, not from the draft", async () => {
        setup({ current_proposal_publication_id: "pub-2", scope_text: "Draft text edited after sending." }, rows);
        await expect(getProposalPublicationAction(PROJECT_ID)).resolves.toEqual({ success: true, snapshot: { v: 2 }, snapshotHash: "h2" });
    });

    it("loads an earlier version by id, so its PDF is made from what was sent then", async () => {
        setup({ current_proposal_publication_id: "pub-2" }, rows);
        await expect(getProposalPublicationAction(PROJECT_ID, "pub-1")).resolves.toEqual({ success: true, snapshot: { v: 1 }, snapshotHash: "h1" });
    });

    it("will not load a version belonging to a different project", async () => {
        setup({ current_proposal_publication_id: "pub-2" }, rows);
        await expect(getProposalPublicationAction(PROJECT_ID, "pub-x")).resolves.toMatchObject({ success: false });
    });

    it("says so when nothing has been published", async () => {
        setup();
        await expect(getProposalPublicationAction(PROJECT_ID)).resolves.toEqual({ success: false, error: "Publish the proposal before downloading its PDF." });
    });
});

describe("publishing unreadable saved terms", () => {
    it.each([
        ["object", { clause_number: 1, title: "Saved", body: "Keep this wording" }],
        ["string", "Saved terms"],
        ["empty string", ""],
        ["number", 0],
        ["boolean", false],
        ["null array entry", [null]],
        ["valid clause followed by null", [{ clause_number: 8, title: "Saved", body: "Keep this wording" }, null]],
    ])("returns a refusal for %s without replacing terms or publishing", async (_label, terms) => {
        const { db } = setup({ tc_overrides: terms });
        const before = JSON.stringify(db.tables);
        await expect(publishProposalAction(PROJECT_ID, {
            responseKind: "acknowledgement", deliverByEmail: false, reviewedContent: "0".repeat(64),
        })).resolves.toEqual({
            success: false, error: "The saved proposal terms could not be read. Review and save them before sending.",
        });
        expect(JSON.stringify(db.tables)).toBe(before);
        expect(db.rpcCalls).toEqual([]);
        expect(db.log.some(entry => entry.includes("proposal_publications") || entry.includes("update"))).toBe(false);
        expect(mocks.sendProposalEmail).not.toHaveBeenCalled();
        expect(mocks.createAdminClient).not.toHaveBeenCalled();
    });

    it.each([null, undefined])("keeps the existing default contract for %s", async (terms) => {
        const { db } = setup({ tc_overrides: terms });
        await expect(publishAsReviewed("acknowledgement", false)).resolves.toMatchObject({ success: true });
        expect(publishedSnapshot(db).terms.clauses).toHaveLength(12);
    });

    it.each([{ terms: [] }, { terms: [{ clause_number: 9, title: "Hidden", body: "Keep hidden", hidden: true }] }])(
        "keeps deliberate empty/all-hidden terms blocked rather than restoring defaults: %j", async ({ terms }) => {
            const { db } = setup({ tc_overrides: terms });
            const before = JSON.stringify(db.tables);
            const result = await publishProposalAction(PROJECT_ID, {
                responseKind: "acknowledgement", deliverByEmail: false, reviewedContent: "0".repeat(64),
            });
            expect(result).toMatchObject({ success: false });
            if (!result.success) expect(result.error).toContain("Keep at least one term showing");
            expect(JSON.stringify(db.tables)).toBe(before);
            expect(db.rpcCalls).toEqual([]);
            expect(mocks.sendProposalEmail).not.toHaveBeenCalled();
        },
    );

    it("keeps exact valid custom wording, hidden clauses and source order", async () => {
        const terms = [
            { clause_number: 90, title: "  Later  ", body: "  First line\n  indented second line  ", custom: true },
            { clause_number: 2, title: "Hidden", body: "Do not publish", hidden: true },
            { clause_number: 4, title: "Earlier", body: "Last visible clause", custom: true },
        ];
        const { db } = setup({ tc_overrides: terms });
        await expect(publishAsReviewed("non_binding_intent", false)).resolves.toMatchObject({ success: true });
        expect(db.tables.projects[0].tc_overrides).toEqual(terms);
        expect(publishedSnapshot(db).terms.clauses).toEqual([
            { title: "Later", body: "First line\n  indented second line" },
            { title: "Earlier", body: "Last visible clause" },
        ]);
    });
});
