"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, ChevronDown, Circle, FileDown, Loader2, Plus, Send, Sparkles, Trash2 } from "lucide-react";
import { localIsoDateFromUtc } from "@/lib/job-working-local";
import { hasRelativeProgramme } from "@/lib/relative-programme";
import { startDateInPastWarning } from "@/lib/simple-programme";
import ProgrammeTimeline from "@/components/programme-timeline";
import ProposalDocumentView from "@/components/proposal/proposal-document-view";
import ProposalDocumentDialog from "@/components/proposal/proposal-document-dialog";
import CompanyCredentialsSummary from "@/components/proposal/company-credentials-summary";
import ProposalDocumentReader from "@/components/proposal/proposal-document-reader";
import ProposalStageSwitcher from "@/components/proposal/proposal-stage-switcher";
import CurrentTermsReview from "@/components/proposal/current-terms-review";
import SaveStatus from "@/components/save-status";
import ProposalWorkspaceHeading from "@/components/proposal-workspace-heading";
import ui from "@/components/proposal-workspace.module.css";
import { newClientId } from "@/lib/client-id";
import { copyTextWithFallback } from "@/lib/clipboard-copy";
import { programmePlanForProject } from "@/lib/programme-plan";
import { proposalPaymentSave } from "@/lib/proposal-payment-save";
import {
    buildProposalDocument,
    DRAFT_PROPOSAL_REFERENCE,
    paymentRows,
    proposalReference,
    publicationProjectTypeDisplay,
    vatLines,
    vatNote,
} from "@/lib/proposal-document";
import {
    COVER_PHOTO_CHOICE_LABELS,
    COVER_RENDER_CAPTION,
    coverForIllustrativeRender,
    type ProposalCoverPhotoChoice,
} from "@/lib/proposal-cover-photo";
import { contentCheckCode, hashProposalContent, type ProposalPublicationSnapshot } from "@/lib/proposal-publication";
import { sitePhotoOrigin, sitePhotosAfterUpload } from "@/lib/proposal-site-photos";
import type { ReadinessKey, RecommendedKey } from "@/lib/proposal-readiness";
import { RESPONSE_KINDS, responseWording } from "@/lib/proposal-response";
import {
    DELIVERY_ERROR,
    MAX_PAYMENT_STAGES,
    MAX_PHOTOS,
    PAYMENT_PRESETS,
    REVIEW_STATUS_LABEL,
    EMAIL_RECIPIENT_CONFIRM_ERROR,
    SEND_BLOCK_MESSAGE,
    TEXT_LIMITS,
    applyCompanyClosingMessage,
    balanceFor,
    buildPreviewSnapshot,
    buildProposalPayload,
    depositBalancePayments,
    draftFromProject,
    initialReviewState,
    isSuggestionStale,
    paymentPresetOf,
    paymentShareField,
    paymentStageField,
    presetPayments,
    requestWording,
    retryDelivery,
    reviewReadiness,
    reviewReducer,
    reviewSaveStatus,
    saveDraft,
    savedDraftFromProject,
    sendBlock,
    sendProposal,
    standardTermDrafts,
    termField,
    type AskWording,
    type PaymentPreset,
    type ProposalDraft,
    type PublishProposal,
    type RetryDelivery,
    type ReviewContext,
    type SaveProposalDraft,
    type WordingField,
} from "@/lib/proposal-review";
import { useTheme } from "@/lib/theme-context";
import { useReducerStore } from "@/lib/use-reducer-store";
import { useUnsavedGuard } from "@/lib/use-unsaved-guard";
import { BEFORE_PROJECT_NAVIGATION } from "@/lib/project-navigation";
import { coreFocusVisibleRing, coreFormAccent, coreSelectedChoiceBorder } from "@/lib/core-editing-palette";
import { workspaceStyles, type WorkspaceStyles } from "@/lib/workspace-styles";
import {
    getProposalPublicationAction,
    publishProposalAction,
    retryProposalDeliveryAction,
    saveProposalDraftAction,
    suggestProposalWordingAction,
    uploadPhotoAction,
} from "./actions";
import PublicationHistoryPanel, { type ProposalPublicationHistoryRow } from "./publication-history-panel";
import PastJobsExtras from "./past-jobs-extras";
import { buildPastJobs } from "@/lib/case-library/past-jobs";
import { roundMoney } from "@/lib/financial";
import { evaluateProposalFigureConsistency } from "@/lib/proposal-figure-consistency";

export interface CaseStudyOption {
    /** The case study's own id, or its position when it has none. */
    id: string;
    index: number;
    title: string;
    projectType: string;
}

export interface ReviewServer {
    save: SaveProposalDraft;
    ask: AskWording;
    publish: PublishProposal;
    retry: RetryDelivery;
    upload: (file: File) => Promise<{ url?: string; error?: string }>;
    loadPublication: (publicationId?: string) => Promise<
        { success: true; snapshot: ProposalPublicationSnapshot; snapshotHash: string } | { success: false; error: string }
    >;
}

interface Props {
    context: ReviewContext;
    caseStudies: CaseStudyOption[];
    /** Why pre-contract information can no longer be changed, if it cannot. */
    lockReason: string | null;
    /** Why there is no single estimate to price from, if there is not. */
    estimateIssue: string | null;
    publications: ProposalPublicationHistoryRow[];
    /** Defaults to the real server actions; replaced only by tests and evidence capture. */
    server?: ReviewServer;
    /** The time shown on the preview. Fixed only for evidence capture. */
    now?: string;
    /** Off until the cover-photo column migration is live (D27 deploy safety). */
    coverPhotoEnabled?: boolean;
}

function realServer(projectId: string, paymentSource: unknown[] | null): ReviewServer {
    return {
        save: proposalPaymentSave(paymentSource, (payload, expected) => saveProposalDraftAction(projectId, payload, expected)),
        ask: (field, text) => suggestProposalWordingAction(projectId, field, text),
        publish: (input) => publishProposalAction(projectId, input),
        retry: (input) => retryProposalDeliveryAction(projectId, input),
        upload: (file) => {
            const form = new FormData();
            form.set("file", file);
            form.set("projectId", projectId);
            return uploadPhotoAction(form);
        },
        loadPublication: (publicationId) => getProposalPublicationAction(projectId, publicationId),
    };
}

const FIELD_LABEL: Record<WordingField, string> = {
    introduction: "Opening message",
    scope: "The work included",
    exclusions: "What's not included",
    clarifications: "Clarifications",
    closing: "Closing message",
};

const PROPOSAL_LEAVE_WARNING =
    "Your proposal has changes that are not saved yet.\n\nPress Cancel to stay here and save them, or OK to leave without saving.";

export default function ReviewSendClient({ context, caseStudies, lockReason, estimateIssue, publications, server, now, coverPhotoEnabled = false }: Props) {
    const { theme } = useTheme();
    const isDark = theme === "dark";
    const s = workspaceStyles(isDark);
    const router = useRouter();
    const { project } = context;
    const [paymentSource] = useState(() => structuredClone(project.payment_schedule ?? null));
    const api = useMemo(() => server ?? realServer(project.id, paymentSource), [server, project.id, paymentSource]);

    const [state, store] = useReducerStore(reviewReducer, () => {
        // Keys for saved rows are positional so the first render matches on
        // the server and in the browser.
        const positional = () => {
            let n = 0;
            return () => `saved-${n++}`;
        };
        return initialReviewState(draftFromProject(project, positional()), savedDraftFromProject(project, positional()));
    });
    const { draft, fieldErrors } = state;
    const status = reviewSaveStatus(state);
    const saving = state.save.status === "saving";
    const locked = lockReason !== null;
    const busy = saving || state.send.status === "publishing" || locked;

    const [previewTime] = useState(() => now ?? new Date().toISOString());
    const [previewOpen, setPreviewOpen] = useState(true);
    const [proposalStage, setProposalStage] = useState<"prepare" | "review">("prepare");
    const [documentView, setDocumentView] = useState({ open: false, projectId: project.id, lockReason });
    if (documentView.projectId !== project.id || documentView.lockReason !== lockReason) {
        setDocumentView({ open: false, projectId: project.id, lockReason });
        setProposalStage("prepare");
    }
    const setDocumentViewOpen = (open: boolean) => setDocumentView({ open, projectId: project.id, lockReason });
    const [termsOpen, setTermsOpen] = useState(false);
    const [deliverByEmail, setDeliverByEmail] = useState(false);
    const [emailRecipientConfirmed, setEmailRecipientConfirmed] = useState(false);
    const [retryEmailConfirmed, setRetryEmailConfirmed] = useState(false);
    const [upload, setUpload] = useState<{ busy: boolean; error: string }>({ busy: false, error: "" });
    const [copy, setCopy] = useState("");
    const [companyClosingNote, setCompanyClosingNote] = useState("");
    const companyMessage = context.profile.md_message ?? "";
    const companyClosingBlocked = busy || state.ai.status === "loading" || state.suggestion !== null
        || !!draft.closing.trim() || !!state.saved.closing.trim() || companyMessage.length > TEXT_LIMITS.closing;
    const [pdfNote, setPdfNote] = useState<{ busy: boolean; text: string; failed: boolean }>({ busy: false, text: "", failed: false });
    const [draftPdf, setDraftPdf] = useState<{ busy: boolean; text: string; failed: boolean }>({ busy: false, text: "", failed: false });
    // How the contractor chose to be paid. It opens on what is saved.
    const [paymentMode, setPaymentMode] = useState<PaymentPreset | null>(() => paymentPresetOf(draft));
    const [contentCheck, setContentCheck] = useState<{ of: ProposalPublicationSnapshot; code: string } | null>(null);
    const confirmRef = useRef<HTMLInputElement>(null);
    const sendBlockRef = useRef<HTMLDivElement>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const coverFileRef = useRef<HTMLInputElement>(null);
    const linkRef = useRef<HTMLInputElement>(null);
    const saveAlertRef = useRef<HTMLDivElement>(null);
    const resultRef = useRef<HTMLDivElement>(null);

    const readiness = useMemo(() => reviewReadiness(context, draft), [context, draft]);
    const plan = useMemo(() => programmePlanForProject(project), [project]);
    const programmeTimeZone = plan?.working_pattern?.version === 2 ? plan.working_pattern.timezone : "Europe/London";
    const programmeStartWarning = hasRelativeProgramme(project.programme_phases) ? null : startDateInPastWarning(
        plan?.start_date ?? project.start_date,
        localIsoDateFromUtc(Date.parse(previewTime), programmeTimeZone),
    );
    const preview = useMemo(
        () => buildPreviewSnapshot(context, draft, state.responseKind, previewTime),
        [context, draft, state.responseKind, previewTime],
    );
    const figureWarnings = useMemo(() => {
        if (!preview) return [];
        const commercial = preview.commercial;
        const paymentAmounts = (commercial.payment_schedule ?? []).map((row) =>
            row.amount ?? roundMoney((commercial.contract_sum_ex_vat * row.percentage) / 100),
        );
        return evaluateProposalFigureConsistency({
            wordingFields: [
                draft.introduction,
                draft.scope,
                draft.exclusions,
                draft.clarifications,
                draft.closing,
            ],
            briefText: context.project.brief_scope,
            contractSumExVat: commercial.contract_sum_ex_vat,
            contractSumIncVat: commercial.contract_sum_inc_vat,
            paymentAmounts,
        });
    }, [preview, draft, context.project.brief_scope]);
    const previewDocument = useMemo(() => (preview ? buildProposalDocument(preview, { isDraft: true }) : null), [preview]);
    const nextIssuedReference = preview
        ? proposalReference({
            project: preview.project,
            publication: { version_number: context.nextVersion },
        })
        : null;
    const previewValidation = !preview ? buildProposalPayload(draft) : null;
    const previewTermIssues = previewValidation && !previewValidation.ok
        ? (draft.terms ?? []).flatMap((clause, index) => {
            const message = previewValidation.fieldErrors[termField(clause.clause_number)];
            return message ? [`Term ${index + 1}: ${message}`] : [];
        })
        : [];
    const previewProblem = !preview && context.estimate && project.name.trim()
        ? ["This draft cannot be previewed. Review the current proposal details and terms.", ...previewTermIssues].join(" ")
        : null;
    const emailRecipientPending = Boolean(project.client_email && deliverByEmail && !emailRecipientConfirmed);
    type ReviewSendBlock = ReturnType<typeof sendBlock> | "email-not-confirmed";
    const block: ReviewSendBlock = sendBlock(state, readiness) ?? (emailRecipientPending ? "email-not-confirmed" : null);
    const current = publications[0] ?? null;

    // The check code of the draft on screen: a short fingerprint of everything
    // the client would read. The same code is printed on the draft PDF and
    // shown again when the proposal is sent, and the server sends only the
    // content it belongs to.
    useEffect(() => {
        if (!preview) return;
        let live = true;
        void hashProposalContent(preview)
            .then((hash) => { if (live) setContentCheck({ of: preview, code: contentCheckCode(hash) }); })
            .catch(() => undefined);
        return () => { live = false; };
    }, [preview]);
    const checkCode = preview && contentCheck?.of === preview ? contentCheck.code : null;

    const unsaved = !locked && (status === "unsaved" || status === "failed" || status === "saving");
    useUnsavedGuard(unsaved, PROPOSAL_LEAVE_WARNING);
    useEffect(() => {
        if (!unsaved) return;
        const confirmProjectChange = (event: Event) => {
            if (!window.confirm(PROPOSAL_LEAVE_WARNING)) event.preventDefault();
        };
        window.addEventListener(BEFORE_PROJECT_NAVIGATION, confirmProjectChange);
        return () => window.removeEventListener(BEFORE_PROJECT_NAVIGATION, confirmProjectChange);
    }, [unsaved]);

    // A save or a send can be started from the bottom of a long page. Bring
    // the outcome into view. "nearest" moves the page's own scroller only as
    // far as it needs to; centring would drag the whole app shell with it.
    // Each target keeps a margin above it so it clears the phone's top bar.
    const saveFailed = state.save.status === "failed";
    useEffect(() => {
        if (saveFailed) saveAlertRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, [saveFailed]);
    const sendStatus = state.send.status;
    const sendChanged = state.send.changed === true;
    useEffect(() => {
        if (sendStatus === "published" || sendStatus === "failed" || sendStatus === "unknown") {
            resultRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }
        // A new version, or an outcome we could not confirm: reload the sent versions.
        // A proposal that changed under the contractor: reload what it now says.
        if (sendStatus === "published" || sendStatus === "unknown" || (sendStatus === "failed" && sendChanged)) router.refresh();
    }, [sendStatus, sendChanged, router]);
    useEffect(() => {
        if (state.published?.delivery.status !== "failed") setRetryEmailConfirmed(false);
    }, [state.published?.delivery.status]);

    const edit = (patch: Partial<ProposalDraft>) => store.dispatch({ type: "draft/change", patch });
    // What the chosen past jobs really come to, by the same resolver publication uses.
    const pastJobs = buildPastJobs({ olderStored: context.profile.case_studies, selected: draft.caseStudyIds, library: context.caseStudyLibrary });
    const handleSave = () => void saveDraft(store, api.save);
    const willEmailClient = deliverByEmail && emailRecipientConfirmed && Boolean(project.client_email);
    const handleSend = () => {
        if (deliverByEmail && !emailRecipientConfirmed) return;
        void sendProposal(store, {
            save: api.save,
            publish: api.publish,
            readiness: () => reviewReadiness(context, store.getState().draft),
            deliverByEmail: willEmailClient,
            emailRecipientConfirmed: willEmailClient || undefined,
            reviewedContent: async () => {
                const { draft: confirmedDraft, responseKind } = store.getState();
                const confirmed = buildPreviewSnapshot(context, confirmedDraft, responseKind, previewTime);
                return confirmed ? hashProposalContent(confirmed) : null;
            },
        });
    };
    const handleRetryEmail = () => {
        if (!retryEmailConfirmed || !state.published) return;
        void retryDelivery(store, (input) => api.retry({ ...input, recipientEmailConfirmed: true }));
        setRetryEmailConfirmed(false);
    };

    // ── Payment stages ───────────────────────────────────────────────────────

    const choosePayment = (preset: PaymentPreset) => {
        setPaymentMode(preset);
        edit({ payments: presetPayments(preset, newClientId, store.getState().draft.payments) });
    };
    /**
     * A preset chosen from beside the Send button. The button that was
     * pressed goes away with the blocker it fixed, so focus moves on to the
     * next thing to do rather than being dropped.
     */
    const choosePaymentFromSend = (preset: PaymentPreset) => {
        choosePayment(preset);
        requestAnimationFrame(() => {
            const confirm = confirmRef.current;
            (confirm && !confirm.disabled ? confirm : sendBlockRef.current)?.focus();
        });
    };

    const href = (path: string) => `/dashboard/projects/${path}?projectId=${encodeURIComponent(project.id)}`;
    const requiredFix: Partial<Record<ReadinessKey, { href: string; label: string }>> = {
        identity: { href: href("settings"), label: "Open project details" },
        siteAddress: { href: href("settings"), label: "Open project details" },
        scope: { href: "#review-scope", label: "Go to the scope" },
        contractValue: { href: href("costs"), label: "Open Estimating" },
        programme: { href: href("schedule"), label: "Open Programme" },
        payment: { href: "#review-payments", label: "Choose how you are paid" },
        terms: { href: "#review-terms", label: "Go to the terms" },
        caseStudySelection: { href: "#review-experience", label: "Go to past jobs" },
    };
    const recommendedFix: Partial<Record<RecommendedKey, { href: string; label: string }>> = {
        introduction: { href: "#review-cover", label: "Go to the opening message" },
        about: { href: "/dashboard/settings/profile", label: "Open company profile" },
        photos: { href: "#review-scope", label: "Go to photos" },
        caseStudies: { href: "#review-experience", label: "Go to past jobs" },
        exclusions: { href: "#review-scope", label: "Go to the scope" },
        clarifications: { href: "#review-scope", label: "Go to the scope" },
        closingStatement: { href: "#review-closing", label: "Go to the closing message" },
        paymentCoverage: { href: "#review-payments", label: "Go to payment stages" },
    };

    // ── Wording field with a pending AI suggestion ───────────────────────────

    const wordingField = (field: WordingField, options: { rows: number; help?: string; placeholder?: string }) => {
        const suggestion = state.suggestion?.field === field ? state.suggestion : null;
        const stale = suggestion ? isSuggestionStale(suggestion, draft) : false;
        const asking = state.ai.status === "loading" && state.ai.field === field;
        const aiFailed = state.ai.status === "failed" && state.ai.field === field;
        const id = `wording-${field}`;
        return (
            <div>
                <label htmlFor={id} className={s.label}>{FIELD_LABEL[field]}</label>
                {options.help && <p id={`${id}-help`} className={`mt-0.5 text-sm ${s.muted}`}>{options.help}</p>}
                <textarea
                    id={id}
                    rows={options.rows}
                    value={draft[field]}
                    disabled={busy}
                    placeholder={options.placeholder}
                    aria-describedby={[options.help ? `${id}-help` : "", fieldErrors[field] ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined}
                    aria-invalid={fieldErrors[field] ? true : undefined}
                    onChange={(e) => edit({ [field]: e.target.value })}
                    className={`${s.textarea} mt-1.5`}
                />
                {fieldErrors[field] && <p id={`${id}-error`} className={`mt-1.5 text-sm ${s.errorText}`}>{fieldErrors[field]}</p>}

                {!locked && !suggestion && (
                    <button
                        type="button"
                        onClick={() => void requestWording(store, api.ask, field, newClientId())}
                        disabled={busy || !draft[field].trim() || state.ai.status === "loading" || state.suggestion !== null}
                        className={`${s.quietButton} -ml-3 mt-1`}
                    >
                        {asking
                            ? <><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Asking the assistant…</>
                            : <><Sparkles className="w-4 h-4" aria-hidden="true" /> Suggest clearer wording</>}
                    </button>
                )}
                {aiFailed && (
                    <div role="alert" className={`mt-2 ${s.noticeBox} flex flex-wrap items-center gap-3 text-sm`}>
                        <p className="flex-1 min-w-[12rem]">{state.ai.error}</p>
                        <button type="button" onClick={() => store.dispatch({ type: "ai/dismiss" })} className="underline font-semibold min-h-11 min-w-11 px-2">Dismiss</button>
                    </div>
                )}
                {suggestion && (
                    <section className={`mt-3 ${s.suggestionBox} p-4 space-y-3`} aria-label={`Suggested wording for ${FIELD_LABEL[field]}`} data-suggestion="pending">
                        <p className={`text-sm font-bold ${s.heading}`}>Suggested wording. Nothing has changed yet.</p>
                        <p className={`text-base whitespace-pre-wrap break-words ${s.body}`}>{suggestion.text}</p>
                        <p className={`text-sm ${s.muted}`}>
                            {stale
                                ? "You have changed your text since asking, so this suggestion no longer matches it. Discard it and ask again."
                                : "Check it says only what is true. Apply puts it in your draft; you still need to save."}
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2">
                            <button type="button" disabled={stale || busy} onClick={() => store.dispatch({ type: "suggestion/apply" })} className={`${s.primaryButton} min-h-11 text-sm`}>
                                Apply
                            </button>
                            <button type="button" onClick={() => store.dispatch({ type: "suggestion/discard" })} className={`${s.secondaryButton} min-h-11 text-sm`}>
                                Discard
                            </button>
                        </div>
                    </section>
                )}
            </div>
        );
    };

    // ── Photos ───────────────────────────────────────────────────────────────

    const addPhoto = async (file: File | undefined, opts?: { selectSiteCover?: boolean }) => {
        if (!file || draft.photos.length >= MAX_PHOTOS) return;
        setUpload({ busy: true, error: "" });
        try {
            const result = await api.upload(file);
            if (result.url) {
                const photos = sitePhotosAfterUpload(
                    store.getState().draft.photos,
                    result.url,
                    opts?.selectSiteCover ? "cover" : "scope",
                );
                edit({
                    photos,
                    ...(opts?.selectSiteCover && coverPhotoEnabled ? { coverPhoto: "site" as const } : {}),
                });
                setUpload({ busy: false, error: "" });
            } else {
                setUpload({ busy: false, error: result.error || "The photo could not be uploaded. Try again." });
            }
        } catch {
            setUpload({ busy: false, error: "The photo could not be uploaded. Check your connection and try again." });
        }
        if (fileRef.current) fileRef.current.value = "";
        if (coverFileRef.current) coverFileRef.current.value = "";
    };

    // ── After publishing ─────────────────────────────────────────────────────

    const copyLink = async () => {
        if (!state.published) return;
        const outcome = await copyTextWithFallback(state.published.url);
        if (outcome === "copied") {
            setCopy("Link copied.");
        } else {
            linkRef.current?.focus();
            linkRef.current?.select();
            setCopy("Copying isn't available here. The link is selected: copy it by hand.");
        }
    };

    const downloadCurrentPdf = async () => {
        setPdfNote({ busy: true, text: "", failed: false });
        try {
            const publication = await api.loadPublication(state.published?.publicationId);
            if (!publication.success) {
                setPdfNote({ busy: false, text: publication.error, failed: true });
                return;
            }
            const { downloadProposalPdf } = await import("@/lib/pdf/proposal-brochure");
            const result = await downloadProposalPdf(publication.snapshot, publication.snapshotHash);
            setPdfNote({
                busy: false,
                failed: false,
                text: result.skippedImages > 0
                    ? `The PDF was made without ${result.skippedImages} ${result.skippedImages === 1 ? "image" : "images"} that could not be loaded.`
                    : "",
            });
        } catch {
            setPdfNote({ busy: false, text: "The PDF could not be made. Try again.", failed: true });
        }
    };

    /**
     * The PDF of the draft on screen, before anything is sent. It is built
     * from the same snapshot as the preview by the code that draws the PDF of
     * a sent version, and marked as a draft on every page.
     */
    const downloadDraftPdf = async () => {
        const { draft: shownDraft, responseKind } = store.getState();
        const snapshot = buildPreviewSnapshot(context, shownDraft, responseKind, now ?? new Date().toISOString());
        if (!snapshot) return;
        setDraftPdf({ busy: true, text: "", failed: false });
        try {
            const code = contentCheckCode(await hashProposalContent(snapshot));
            const { downloadProposalPdf } = await import("@/lib/pdf/proposal-brochure");
            const result = await downloadProposalPdf(snapshot, null, { checkCode: code });
            setDraftPdf({
                busy: false,
                failed: false,
                text: `Draft PDF downloaded. Check code ${code}. Nothing has been sent.${
                    result.skippedImages > 0
                        ? ` It was made without ${result.skippedImages} ${result.skippedImages === 1 ? "image" : "images"} that could not be loaded.`
                        : ""
                }`,
            });
        } catch {
            setDraftPdf({ busy: false, text: "The draft PDF could not be made. Try again.", failed: true });
        }
    };


    const estimateTotals = preview && preview.commercial.contract_sum_ex_vat > 0 ? vatLines(preview.commercial) : null;
    // The stages as the client will read them, with what each comes to.
    const paymentSummary = preview && estimateTotals ? paymentRows(preview.commercial) : [];
    const depositRow = paymentMode === "deposit_balance" ? draft.payments[0] : undefined;
    const depositError = depositRow ? fieldErrors[paymentShareField(depositRow.key)] : undefined;
    const terms = draft.terms ?? standardTermDrafts();
    const shownTerms = terms.filter((clause) => !clause.hidden);
    const sectionCard = `${s.card} p-4 sm:p-6 space-y-5 scroll-mt-4`;
    const sectionTitle = (id: string, step: number, title: string, note: string) => (
        <div>
            <p className={`text-xs font-bold tracking-widest ${s.muted}`} aria-hidden="true">{String(step).padStart(2, "0")}</p>
            <h2 id={`${id}-title`} className={`text-lg font-bold ${s.heading}`}>{title}</h2>
            <p className={`mt-1 text-sm ${s.muted}`}>{note}</p>
        </div>
    );
    // Links out are full-height targets on their own line, not words inside a sentence.
    const elsewhere = (text: string, to: string, label: string) => (
        <div>
            <p className={`text-sm ${s.muted}`}>{text}</p>
            <Link href={to} className={`${s.quietButton} -ml-3`}>{label}</Link>
        </div>
    );

    const preparing = proposalStage === "prepare";
    const showingDocument = !preparing && documentView.open && documentView.projectId === project.id && !locked && previewDocument !== null;
    const signatureLine = (label: string, key: string) => (
        <div key={key} className="break-inside-avoid space-y-1" data-signature-field>
            <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{label}</p>
            <div className="mt-5 border-b border-stone-400" aria-hidden="true" />
        </div>
    );
    const signatureColumn = (heading: string, prefix: string) => (
        <div className="break-inside-avoid min-w-0 space-y-4" data-signature-column>
            <p className="text-xs font-semibold uppercase tracking-wide text-stone-900">{heading}</p>
            {["Signature", "Name", "Date"].map((line) => signatureLine(line, `${prefix}-${line}`))}
        </div>
    );
    const documentResponse = previewDocument ? (
        <>
            <h2 id="doc-response" className="font-serif text-3xl leading-tight text-stone-900">{previewDocument.response.heading}</h2>
            <p className="mt-4 border-l-2 border-[var(--doc-accent)] bg-[var(--doc-accent-soft)] px-4 py-3 text-base leading-relaxed text-stone-800">
                {previewDocument.response.notice}
            </p>
            <p className="mt-4 min-h-14 flex items-center justify-center bg-[var(--doc-accent)] px-5 text-base font-semibold text-white opacity-80" aria-hidden="true">
                {previewDocument.response.actionLabel}
            </p>
            <p className="mt-2 text-sm text-stone-600">Your client fills in their name and presses this button. It does nothing in the preview.</p>
            <div className="mt-8 grid grid-cols-1 gap-8 sm:grid-cols-2" data-doc-signature-preview>
                {signatureColumn(`For ${previewDocument.company.name}`, "contractor")}
                {signatureColumn(previewDocument.response.signatureLabel, "client")}
            </div>
        </>
    ) : null;
    const documentContent = previewDocument ? (
        <ProposalDocumentView doc={previewDocument}>{documentResponse}</ProposalDocumentView>
    ) : (
        <p className="bg-white p-6 text-base text-stone-700">
            {previewProblem ?? "The preview appears once the job has a name and an estimate."}
        </p>
    );

    return (
        <div className={`${ui.workspace} space-y-5`} data-dark={isDark ? "true" : undefined} onClickCapture={(event) => {
            // Existing in-page fixes still reveal their mounted preparation fields.
            const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
            const hash = anchor?.getAttribute("href");
            const target = hash?.startsWith("#") ? document.getElementById(hash.slice(1)) : null;
            if (target && event.currentTarget.contains(target) && target.closest("#proposal-preparation")) {
                setProposalStage("prepare");
            }
        }}>
            {/* Title and save state */}
            <ProposalWorkspaceHeading
                projectName={project.name}
                clientName={project.client_name}
                locked={locked}
                isDark={isDark}
                classes={{ header: ui.header, eyebrow: ui.eyebrow, title: ui.title, project: ui.project, guide: ui.guide }}
            >
                {!locked && <SaveStatus status={status} label={REVIEW_STATUS_LABEL[status]} isDark={isDark} />}
            </ProposalWorkspaceHeading>

            {locked && <p role="status" className={`${s.noticeBox} text-sm`} data-review-locked>{lockReason}</p>}

            {current && (
                <p role="status" className={`${s.successBox} text-sm`} data-current-version>
                    Version {current.version_number} has been sent. Your client sees that version exactly as it was sent.
                    {locked ? "" : " Anything you change here stays in your draft until you send a new version."}
                </p>
            )}

            {!locked && <ProposalStageSwitcher stage={proposalStage} onStageChange={setProposalStage} disabled={saving || state.send.status === "publishing"} />}

            {/* Readiness */}
            {!locked && (
                <section className={`${s.card} p-4 sm:p-6`} aria-labelledby="readiness-title" data-readiness={readiness.ready ? "ready" : "not-ready"}>
                    <h2 id="readiness-title" className={`text-lg font-bold ${s.heading}`}>
                        {readiness.ready ? "Everything needed is in place" : `${readiness.missing.length} ${readiness.missing.length === 1 ? "thing is" : "things are"} needed before you can send`}
                    </h2>
                    {estimateIssue && <p role="alert" className={`mt-3 ${s.errorBox} text-sm`}>{estimateIssue}</p>}
                    {programmeStartWarning && (
                        <p className={`mt-3 text-sm ${s.body}`} data-proposal-past-start>
                            {programmeStartWarning}
                        </p>
                    )}

                    {figureWarnings.length > 0 && (
                        <div
                            role="alert"
                            className={`mt-3 ${s.noticeBox} text-sm space-y-2`}
                            data-figure-consistency-warning
                        >
                            <p className={`font-semibold ${s.body}`}>Check prices in your wording</p>
                            <ul className="list-disc pl-5 space-y-1">
                                {figureWarnings.map((warning) => (
                                    <li key={warning.id}>{warning.message}</li>
                                ))}
                            </ul>
                        </div>
                    )}

                    <h3 className={`mt-4 text-sm font-semibold ${s.body}`}>Needed</h3>
                    <ul className="mt-2 space-y-2">
                        {readiness.mandatory.map((item) => (
                            <li key={item.key} className="flex items-start gap-2.5 text-sm" data-readiness-item={item.key} data-ok={item.ok}>
                                {item.ok
                                    ? <Check className="w-5 h-5 flex-shrink-0 text-emerald-500" aria-hidden="true" />
                                    : <AlertTriangle className={`w-5 h-5 flex-shrink-0 ${s.errorText}`} aria-hidden="true" />}
                                <span className="min-w-0">
                                    <span className={`font-semibold ${s.body}`}>{item.label}</span>
                                    <span className={s.muted}> {item.ok ? "Done" : "Missing"}</span>
                                    {!item.ok && (
                                        <span className={`block ${s.body}`}>
                                            {item.fix}
                                            {requiredFix[item.key] && (
                                                <span className="block">
                                                    <a href={requiredFix[item.key]!.href} className={`${s.quietButton} -ml-3`}>
                                                        {requiredFix[item.key]!.label}
                                                    </a>
                                                </span>
                                            )}
                                        </span>
                                    )}
                                </span>
                            </li>
                        ))}
                    </ul>

                    {readiness.recommended.some((item) => !item.ok) && (
                        <>
                            <h3 className={`mt-5 text-sm font-semibold ${s.body}`}>Optional additions to consider</h3>
                            <p className={`mt-1 text-sm ${s.muted}`} data-recommended-note>
                                None of these is needed to send. Add the ones that suit this job: site photos and a relevant past job can help your client picture the work. Anything you have already chosen, such as a past job, still has to pass the Needed checks above.
                            </p>
                            <ul className="mt-2 space-y-2">
                                {readiness.recommended.filter((item) => !item.ok).map((item) => (
                                    <li key={item.key} className="flex items-start gap-2.5 text-sm" data-recommended-item={item.key}>
                                        <Circle className={`w-5 h-5 flex-shrink-0 ${s.muted}`} aria-hidden="true" />
                                        <span className="min-w-0">
                                            <span className={`font-semibold ${s.body}`}>{item.label}</span>
                                            <span className={`block ${s.muted}`}>
                                                {item.fix}
                                                {recommendedFix[item.key] && (
                                                    <span className="block">
                                                        <a href={recommendedFix[item.key]!.href} className={`${s.quietButton} -ml-3`}>
                                                            {recommendedFix[item.key]!.label}
                                                        </a>
                                                    </span>
                                                )}
                                            </span>
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </>
                    )}
                </section>
            )}

            {saveFailed && (
                <div ref={saveAlertRef} role="alert" className={`${s.errorBox} flex flex-wrap items-center gap-3 text-sm scroll-mt-20`} data-review-save-error>
                    <AlertTriangle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                    <p className="flex-1 min-w-[12rem]">{state.save.error}</p>
                    <button type="button" onClick={handleSave} className={`${s.secondaryButton} min-h-11 text-sm`}>Try again</button>
                </div>
            )}

            <div id="proposal-preparation" role="region" aria-label="Proposal preparation" hidden={!preparing} className="space-y-5">
            <form noValidate onSubmit={(e) => { e.preventDefault(); handleSave(); }} className="space-y-5">
                <fieldset disabled={locked} className="space-y-5 min-w-0">
                    <legend className="sr-only">The proposal, in the order your client reads it</legend>

                    {/* 1. Cover and opening */}
                    <section id="review-cover" className={sectionCard} aria-labelledby="review-cover-title">
                        {sectionTitle("review-cover", 1, "Cover and opening message", "The first thing your client reads.")}
                        <dl className={`grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm ${s.inset} p-3 sm:p-4`}>
                            {([
                                ["Job", project.name],
                                ["Client", project.client_name || "Not set"],
                                ["Site", project.site_address || "Not set"],
                                ["From", context.profile.company_name || "Not set"],
                            ] as Array<[string, string]>)
                                .concat((() => {
                                    const jobType = publicationProjectTypeDisplay(project.project_type);
                                    return jobType ? [["Type of work", jobType] as [string, string]] : [];
                                })())
                            .map(([label, value]) => (
                                <div key={label} className="min-w-0">
                                    <dt className={`font-semibold ${s.muted}`}>{label}</dt>
                                    <dd className={`break-words ${s.body}`}>{value}</dd>
                                </div>
                            ))}
                        </dl>
                        {elsewhere("Job, client and site come from the project. Your company name comes from your profile.", href("settings"), "Change project details")}
                        {coverPhotoEnabled && <fieldset className="space-y-3" data-review-cover-photo>
                            <legend className={`text-sm font-semibold ${s.heading}`}>Cover image</legend>
                            <p className={`text-sm ${s.muted}`}>Optional. Leave unset for no cover image, as in earlier proposals.</p>
                            {([
                                [null, "No cover image"] as const,
                                ["site", COVER_PHOTO_CHOICE_LABELS.site] as const,
                                ["illustrative_render", COVER_PHOTO_CHOICE_LABELS.illustrative_render] as const,
                            ]).map(([value, label]) => {
                                const choice = value as ProposalCoverPhotoChoice | null;
                                const id = value === null ? "review-cover-photo-none" : `review-cover-photo-${value}`;
                                return (
                                    <label key={id} htmlFor={id} className={`flex items-start gap-3 min-h-11 py-1 text-base ${s.body}`}>
                                        <input
                                            id={id}
                                            type="radio"
                                            name="review-cover-photo"
                                            className={`mt-1 w-5 h-5 flex-shrink-0 ${coreFormAccent}`}
                                            checked={draft.coverPhoto === choice}
                                            disabled={busy}
                                            onChange={() => edit({ coverPhoto: choice })}
                                        />
                                        <span className="min-w-0">
                                            <span className="font-semibold">{label}</span>
                                            {choice === "site" && (
                                                <span className={`block text-sm ${s.muted}`}>Uses your first site photo. You can upload one here or in Scope of works.</span>
                                            )}
                                            {choice === "illustrative_render" && (
                                                <span className={`block text-sm ${s.muted}`}>{COVER_RENDER_CAPTION}</span>
                                            )}
                                        </span>
                                    </label>
                                );
                            })}
                            {draft.coverPhoto === "site" && draft.photos[0]?.url && (
                                <figure className={`${s.inset} p-3 space-y-2`} data-review-cover-site-preview>
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={draft.photos[0].url}
                                        alt={draft.photos[0].caption || "Site cover photo"}
                                        className="w-full max-w-md aspect-[4/3] object-cover rounded-lg"
                                    />
                                </figure>
                            )}
                            {draft.coverPhoto === "illustrative_render" && (
                                <figure className={`${s.inset} p-3 space-y-2`}>
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={coverForIllustrativeRender().url}
                                        alt={coverForIllustrativeRender().alt}
                                        className="w-full max-w-md aspect-[4/3] object-cover rounded-lg"
                                    />
                                    <figcaption className={`text-xs ${s.muted}`}>{coverForIllustrativeRender().caption}</figcaption>
                                </figure>
                            )}
                            {!locked && draft.photos.length < MAX_PHOTOS && (
                                <div data-review-cover-upload>
                                    <input
                                        ref={coverFileRef}
                                        id="review-cover-photo-file"
                                        type="file"
                                        accept="image/jpeg,image/png,image/webp"
                                        className="sr-only"
                                        onChange={(e) => void addPhoto(e.target.files?.[0], { selectSiteCover: true })}
                                    />
                                    <label
                                        htmlFor="review-cover-photo-file"
                                        className={`${s.secondaryButton} min-h-11 text-sm cursor-pointer inline-flex ${upload.busy ? "opacity-60 pointer-events-none" : ""}`}
                                    >
                                        {upload.busy
                                            ? <><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Uploading…</>
                                            : <><Plus className="w-4 h-4" aria-hidden="true" /> Upload a site cover photo</>}
                                    </label>
                                </div>
                            )}
                            {fieldErrors.coverPhoto && <p role="alert" className={`text-sm ${s.errorText}`}>{fieldErrors.coverPhoto}</p>}
                        </fieldset>}
                        {wordingField("introduction", {
                            rows: 4,
                            help: "A few lines in your own words: why you want the job and what matters about it.",
                        })}
                    </section>

                    {/* 2. About */}
                    <section id="review-about" className={sectionCard} aria-labelledby="review-about-title">
                        {sectionTitle("review-about", 2, "About your business", "Shown as you wrote it in your company profile. Nothing is added.")}
                        {context.profile.capability_statement?.trim()
                            ? <p className={`text-base whitespace-pre-wrap break-words ${s.body}`}>{context.profile.capability_statement}</p>
                            : <p className={`text-base ${s.muted}`}>No company introduction is saved. Other company details may still appear in the draft preview below.</p>}
                        <CompanyCredentialsSummary
                            yearsTrading={context.profile.years_trading}
                            specialisms={context.profile.specialisms}
                            accreditations={context.profile.accreditations}
                            insuranceDetails={context.profile.insurance_details}
                            styles={{ body: s.body, muted: s.muted }}
                        />
                        {elsewhere("Your logo also comes from the profile.", "/dashboard/settings/profile", "Change company profile")}
                    </section>

                    {/* 3. Experience */}
                    <section id="review-experience" className={sectionCard} aria-labelledby="review-experience-title">
                        {sectionTitle("review-experience", 3, "Relevant experience", "Choose the past jobs to show. Only the ones you tick are included.")}
                        {caseStudies.length === 0 ? (
                            pastJobs.library.length === 0 && <p className={`text-base ${s.muted}`}>You have no past jobs saved, so this section is left out.</p>
                        ) : (
                            <ul className="space-y-1">
                                {caseStudies.map((study) => {
                                    const checked = draft.caseStudyIds.includes(study.id) || draft.caseStudyIds.includes(String(study.index));
                                    return (
                                        <li key={study.id}>
                                            <label className={`flex items-start gap-3 min-h-11 py-2 text-base ${s.body}`}>
                                                <input
                                                    type="checkbox"
                                                    className={`mt-1 w-5 h-5 flex-shrink-0 ${coreFormAccent}`}
                                                    checked={checked}
                                                    disabled={busy}
                                                    onChange={() => edit({
                                                        caseStudyIds: checked
                                                            ? draft.caseStudyIds.filter((id) => id !== study.id && id !== String(study.index))
                                                            : [...draft.caseStudyIds, study.id],
                                                    })}
                                                />
                                                <span className="min-w-0 break-words">
                                                    <span className="font-semibold">{study.title}</span>
                                                    {study.projectType && <span className={s.muted}> · {study.projectType}</span>}
                                                </span>
                                            </label>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                        <PastJobsExtras
                            jobs={pastJobs}
                            unapproved={context.caseStudyLibrary?.unapproved ?? 0}
                            busy={busy}
                            onToggle={(tick) => edit({ caseStudyIds: draft.caseStudyIds.includes(tick) ? draft.caseStudyIds.filter((id) => id !== tick) : [...draft.caseStudyIds, tick] })}
                            classes={{ body: s.body, muted: s.muted, notice: s.noticeBox, button: s.secondaryButton }}
                        />
                        {elsewhere("Past jobs are written once and reused.", "/dashboard/settings/case-studies", "Add or change past jobs")}
                    </section>

                    {/* 4. Scope */}
                    <section id="review-scope" className={sectionCard} aria-labelledby="review-scope-title">
                        {sectionTitle("review-scope", 4, "Scope of works", "What the price covers, and what it does not.")}
                        {wordingField("scope", { rows: 7, help: "Start a line with a dash to make it a bullet point." })}

                        <div>
                            <p className={s.label}>Site photos</p>
                            <p className={`mt-0.5 text-sm ${s.muted}`}>Optional. Up to {MAX_PHOTOS}. A caption is shown only if you write one.</p>
                            {draft.photos.length > 0 && (
                                <ul className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    {draft.photos.map((photo, index) => (
                                        <li key={photo.url} className={`${s.inset} p-3 space-y-2`} data-review-photo>
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img src={photo.url} alt={photo.caption || `Site photo ${index + 1}`} className="w-full aspect-[4/3] object-cover rounded-lg" />
                                            {sitePhotoOrigin(photo.url, { projectId: project.id }) === "elsewhere" && (
                                                <p role="alert" className={`text-sm ${s.errorText}`} data-review-photo-elsewhere>
                                                    Photo {index + 1} was not uploaded for this job, so it is left out of the proposal. Remove it and add the photo again.
                                                </p>
                                            )}
                                            <label htmlFor={`photo-caption-${index}`} className="sr-only">Caption for photo {index + 1}</label>
                                            <input
                                                id={`photo-caption-${index}`}
                                                value={photo.caption}
                                                maxLength={300}
                                                disabled={busy}
                                                placeholder="Caption (optional)"
                                                onChange={(e) => edit({ photos: draft.photos.map((p, i) => (i === index ? { ...p, caption: e.target.value } : p)) })}
                                                className={s.input}
                                            />
                                            <button
                                                type="button"
                                                disabled={busy}
                                                onClick={() => {
                                                    const next = draft.photos.filter((_, i) => i !== index);
                                                    edit({
                                                        photos: next,
                                                        coverPhoto: next.length === 0 && draft.coverPhoto === "site" ? null : draft.coverPhoto,
                                                    });
                                                }}
                                                className={`${s.quietButton} -ml-3`}
                                            >
                                                <Trash2 className="w-4 h-4" aria-hidden="true" /> Remove photo {index + 1}
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {!locked && draft.photos.length < MAX_PHOTOS && (
                                <div className="mt-3">
                                    <input
                                        ref={fileRef}
                                        id="review-photo-file"
                                        type="file"
                                        accept="image/jpeg,image/png,image/webp"
                                        className="sr-only"
                                        onChange={(e) => void addPhoto(e.target.files?.[0])}
                                    />
                                    <label htmlFor="review-photo-file" className={`${s.secondaryButton} min-h-11 text-sm cursor-pointer ${upload.busy ? "opacity-60 pointer-events-none" : ""}`}>
                                        {upload.busy
                                            ? <><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Uploading…</>
                                            : <><Plus className="w-4 h-4" aria-hidden="true" /> Add a photo</>}
                                    </label>
                                    {upload.error && <p role="alert" className={`mt-2 text-sm ${s.errorText}`}>{upload.error}</p>}
                                </div>
                            )}
                        </div>

                        <section aria-labelledby="review-scope-notes-title" data-review-scope-notes className={`${s.inset} p-4 sm:p-5 space-y-5`}>
                            <h3 id="review-scope-notes-title" className={`text-lg font-bold ${s.heading}`}>Exclusions and clarifications</h3>
                            {wordingField("exclusions", { rows: 4, help: "One item per line." })}
                            {wordingField("clarifications", { rows: 4, help: "One item per line: assumptions, access, anything the price depends on." })}
                        </section>
                    </section>

                    {/* 5. Price */}
                    <section id="review-price" className={sectionCard} aria-labelledby="review-price-title">
                        {sectionTitle("review-price", 5, "Price", "The total comes from your estimate. Your client sees prices, never your overhead, risk or profit.")}
                        {estimateTotals ? (
                            <dl className={`${s.inset} p-3 sm:p-4 space-y-1.5`} data-review-totals>
                                {estimateTotals.map((line) => (
                                    <div key={line.label} className="flex items-baseline justify-between gap-3">
                                        <dt className={`text-base ${line.strong ? `font-bold ${s.heading}` : s.body}`}>{line.label}</dt>
                                        <dd className={`whitespace-nowrap ${line.strong ? `text-xl font-bold ${s.heading}` : `text-base ${s.body}`}`}>{line.value}</dd>
                                    </div>
                                ))}
                                {preview && vatNote(preview.commercial) && <p className={`pt-1 text-sm ${s.muted}`}>{vatNote(preview.commercial)}</p>}
                            </dl>
                        ) : (
                            <p className={`text-base ${s.muted}`}>There is no price yet.</p>
                        )}
                        {elsewhere("Lines and totals are changed in the estimate.", href("costs"), "Open Estimating")}

                        <div id="review-payments" tabIndex={-1} className="scroll-mt-20 focus:outline-none" data-review-payments>
                            <p className={s.label}>Payment stages</p>
                            <p className={`mt-0.5 text-sm ${s.muted}`}>How and when you get paid. Your client sees each stage with the amount it comes to.</p>

                            {draft.fixedPayments ? (
                                <div className={`mt-3 ${s.noticeBox} text-sm space-y-3`} data-fixed-payments>
                                    <p>
                                        These stages use fixed amounts set in the earlier proposal editor. They are sent as they are:
                                        {" "}{draft.fixedPayments.map((row) => String((row as { stage?: unknown }).stage ?? "")).filter(Boolean).join(", ")}.
                                    </p>
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => { setPaymentMode(null); edit({ fixedPayments: null, payments: [] }); }}
                                        className={`${s.secondaryButton} min-h-11 text-sm`}
                                    >
                                        Replace them with percentage stages
                                    </button>
                                </div>
                            ) : (
                                <>
                                    <fieldset className="mt-3 space-y-2 min-w-0" disabled={busy}>
                                        <legend className={`text-sm font-semibold ${s.body}`}>Choose how you are paid</legend>
                                        {PAYMENT_PRESETS.map((preset) => {
                                            const chosen = paymentMode === preset.kind;
                                            return (
                                                <label
                                                    key={preset.kind}
                                                    data-payment-preset={preset.kind}
                                                    className={`flex items-start gap-3 rounded-xl border p-3 sm:p-4 cursor-pointer ${coreSelectedChoiceBorder(isDark, chosen)}`}
                                                >
                                                    <input
                                                        type="radio"
                                                        name="payment-preset"
                                                        className={`mt-1 w-5 h-5 flex-shrink-0 ${coreFormAccent}`}
                                                        checked={chosen}
                                                        onChange={() => choosePayment(preset.kind)}
                                                    />
                                                    <span className="min-w-0">
                                                        <span className={`block text-base font-semibold ${s.heading}`}>{preset.label}</span>
                                                        <span className={`block text-sm ${s.muted}`}>{preset.help}</span>
                                                    </span>
                                                </label>
                                            );
                                        })}
                                    </fieldset>

                                    {depositRow && (
                                        <div className={`mt-3 ${s.inset} p-3 sm:p-4`} data-payment-deposit>
                                            <label htmlFor="payment-deposit" className={s.label}>Deposit (%)</label>
                                            <input
                                                id="payment-deposit"
                                                inputMode="decimal"
                                                autoComplete="off"
                                                value={depositRow.percentage}
                                                disabled={busy}
                                                aria-invalid={depositError ? true : undefined}
                                                aria-describedby="payment-deposit-help"
                                                onChange={(e) => edit({ payments: depositBalancePayments(e.target.value, newClientId, draft.payments) })}
                                                className={`${s.input} mt-1.5 max-w-[10rem]`}
                                            />
                                            <p id="payment-deposit-help" className={`mt-1.5 text-sm ${depositError ? s.errorText : s.muted}`}>
                                                {balanceFor(depositRow.percentage)
                                                    ? `The balance is ${balanceFor(depositRow.percentage)}%, due on completion. It is worked out for you.`
                                                    : "Enter a deposit between 1 and 99. The balance is worked out for you."}
                                            </p>
                                        </div>
                                    )}

                                    {paymentMode === "custom" && (
                                        <>
                                            <ol className="mt-3 space-y-3">
                                                {draft.payments.map((row, index) => {
                                                    const stageError = fieldErrors[paymentStageField(row.key)];
                                                    const shareError = fieldErrors[paymentShareField(row.key)];
                                                    const change = (patch: Partial<typeof row>) =>
                                                        edit({ payments: draft.payments.map((p) => (p.key === row.key ? { ...p, ...patch } : p)) });
                                                    return (
                                                        <li key={row.key} className={`${s.inset} p-3 sm:p-4`} data-payment-stage>
                                                            <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-3">
                                                                <div>
                                                                    <label htmlFor={`payment-${index}-stage`} className={s.label}>Stage {index + 1}</label>
                                                                    <input
                                                                        id={`payment-${index}-stage`}
                                                                        value={row.stage}
                                                                        disabled={busy}
                                                                        maxLength={200}
                                                                        autoComplete="off"
                                                                        placeholder="e.g. Deposit"
                                                                        aria-invalid={stageError ? true : undefined}
                                                                        onChange={(e) => change({ stage: e.target.value })}
                                                                        className={`${s.input} mt-1.5`}
                                                                    />
                                                                </div>
                                                                <div>
                                                                    <label htmlFor={`payment-${index}-share`} className={s.label}>Share (%)</label>
                                                                    <input
                                                                        id={`payment-${index}-share`}
                                                                        inputMode="decimal"
                                                                        autoComplete="off"
                                                                        value={row.percentage}
                                                                        disabled={busy}
                                                                        aria-invalid={shareError ? true : undefined}
                                                                        onChange={(e) => change({ percentage: e.target.value })}
                                                                        className={`${s.input} mt-1.5`}
                                                                    />
                                                                </div>
                                                            </div>
                                                            <label htmlFor={`payment-${index}-when`} className={`${s.label} mt-3`}>When it is due (optional)</label>
                                                            <input
                                                                id={`payment-${index}-when`}
                                                                value={row.when}
                                                                disabled={busy}
                                                                maxLength={1000}
                                                                autoComplete="off"
                                                                placeholder="e.g. On booking"
                                                                onChange={(e) => change({ when: e.target.value })}
                                                                className={`${s.input} mt-1.5`}
                                                            />
                                                            {(stageError || shareError) && (
                                                                <p role="alert" className={`mt-1.5 text-sm ${s.errorText}`}>{[stageError, shareError].filter(Boolean).join(" ")}</p>
                                                            )}
                                                            <button
                                                                type="button"
                                                                disabled={busy}
                                                                onClick={() => edit({ payments: draft.payments.filter((p) => p.key !== row.key) })}
                                                                className={`${s.quietButton} -ml-3 mt-1`}
                                                            >
                                                                <Trash2 className="w-4 h-4" aria-hidden="true" /> Remove stage {index + 1}
                                                            </button>
                                                        </li>
                                                    );
                                                })}
                                            </ol>
                                            {fieldErrors.payments && <p role="alert" className={`mt-2 text-sm ${s.errorText}`}>{fieldErrors.payments}</p>}
                                            {!locked && draft.payments.length < MAX_PAYMENT_STAGES && (
                                                <button
                                                    type="button"
                                                    disabled={busy}
                                                    onClick={() => edit({ payments: [...draft.payments, { key: newClientId(), stage: "", when: "", percentage: "" }] })}
                                                    className={`${s.secondaryButton} min-h-11 text-sm mt-3`}
                                                >
                                                    <Plus className="w-4 h-4" aria-hidden="true" /> Add a payment stage
                                                </button>
                                            )}
                                        </>
                                    )}
                                    {paymentMode !== "custom" && fieldErrors.payments && <p role="alert" className={`mt-2 text-sm ${s.errorText}`}>{fieldErrors.payments}</p>}

                                    {paymentSummary.length > 0 && (
                                        <div className="mt-3" data-payment-summary>
                                            <p className={`text-sm font-semibold ${s.body}`}>Your client will see</p>
                                            <ul className={`mt-1 space-y-1 text-sm ${s.body}`}>
                                                {paymentSummary.map((row, index) => (
                                                    <li key={index} className="flex flex-wrap items-baseline justify-between gap-x-3">
                                                        <span className="min-w-0 break-words">
                                                            <span className="font-semibold">{row.stage}</span>
                                                            {row.when ? ` · ${row.when}` : ""}{row.share ? ` · ${row.share}` : ""}
                                                        </span>
                                                        <span className="whitespace-nowrap">{row.amount}</span>
                                                    </li>
                                                ))}
                                            </ul>
                                            {preview && preview.commercial.vat_rate > 0 && <p className={`mt-1 text-sm ${s.muted}`}>Stage amounts are before VAT.</p>}
                                        </div>
                                    )}
                                </>
                            )}
                        </div>

                        <div>
                            <label htmlFor="review-validity" className={s.label}>How many days the price is valid for</label>
                            <input
                                id="review-validity"
                                inputMode="numeric"
                                autoComplete="off"
                                value={draft.validityDays}
                                disabled={busy}
                                aria-invalid={fieldErrors.validityDays ? true : undefined}
                                onChange={(e) => edit({ validityDays: e.target.value })}
                                className={`${s.input} mt-1.5 max-w-[10rem]`}
                            />
                            {fieldErrors.validityDays && <p className={`mt-1.5 text-sm ${s.errorText}`}>{fieldErrors.validityDays}</p>}
                        </div>
                    </section>

                    {/* 6. Programme */}
                    <section id="review-programme" className={sectionCard} aria-labelledby="review-programme-title">
                        {sectionTitle("review-programme", 6, "Programme", "Every proposal shows when the job starts, how long it takes and when it finishes.")}
                        {plan
                            ? <ProgrammeTimeline plan={plan} tone={isDark ? "dark" : "light"} />
                            : <p className={`text-base ${s.muted}`}>There is no programme yet.</p>}
                        {elsewhere("Dates and stages are changed in the programme.", href("schedule"), "Open Programme")}
                    </section>

                    {/* 7. Terms */}
                    <section id="review-terms" className={sectionCard} aria-labelledby="review-terms-title">
                        {sectionTitle("review-terms", 7, "Terms", draft.terms ? "Your own version of the terms is sent." : "The standard terms are sent unless you change them.")}
                        <p className={`text-sm ${s.body}`}>
                            {shownTerms.length} {shownTerms.length === 1 ? "term is" : "terms are"} shown to the client: {shownTerms.map((clause) => clause.title).join(", ") || "none"}.
                        </p>
                        <CurrentTermsReview terms={shownTerms} styles={s} />
                        {!locked && (
                            <button type="button" onClick={() => setTermsOpen((open) => !open)} aria-expanded={termsOpen} aria-controls="review-terms-editor" className={`${s.secondaryButton} min-h-11 text-sm`}>
                                {termsOpen ? "Close the terms" : "Change the terms"}
                            </button>
                        )}
                        {termsOpen && !locked && (
                            <div id="review-terms-editor" className="space-y-3">
                                {fieldErrors.terms && <p role="alert" className={`text-sm ${s.errorText}`}>{fieldErrors.terms}</p>}
                                {terms.map((clause, index) => {
                                    const change = (patch: Partial<typeof clause>) =>
                                        edit({ terms: terms.map((c, i) => (i === index ? { ...c, ...patch } : c)) });
                                    const error = fieldErrors[termField(clause.clause_number)];
                                    return (
                                        <div key={clause.clause_number} className={`${s.inset} p-3 sm:p-4 space-y-2`} data-term>
                                            <label htmlFor={`term-${index}-title`} className={s.label}>Term {index + 1}{clause.hidden ? " (hidden from the client)" : ""}</label>
                                            <input id={`term-${index}-title`} value={clause.title} disabled={busy} maxLength={500} onChange={(e) => change({ title: e.target.value })} className={s.input} />
                                            <label htmlFor={`term-${index}-body`} className="sr-only">Wording of term {index + 1}</label>
                                            <textarea id={`term-${index}-body`} rows={3} value={clause.body} disabled={busy} onChange={(e) => change({ body: e.target.value })} className={s.textarea} />
                                            {error && <p role="alert" className={`text-sm ${s.errorText}`}>{error}</p>}
                                            <div className="flex flex-wrap gap-1 -ml-3">
                                                <button type="button" disabled={busy} onClick={() => change({ hidden: !clause.hidden })} className={s.quietButton}>
                                                    {clause.hidden ? "Show this term" : "Hide this term"}
                                                </button>
                                                {clause.custom && (
                                                    <button type="button" disabled={busy} onClick={() => edit({ terms: terms.filter((_, i) => i !== index) })} className={s.quietButton}>
                                                        <Trash2 className="w-4 h-4" aria-hidden="true" /> Remove
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                                <div className="flex flex-col sm:flex-row gap-2">
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => edit({
                                            terms: [...terms, { clause_number: Math.max(0, ...terms.map((c) => c.clause_number)) + 1, title: "", body: "", hidden: false, custom: true }],
                                        })}
                                        className={`${s.secondaryButton} min-h-11 text-sm`}
                                    >
                                        <Plus className="w-4 h-4" aria-hidden="true" /> Add a term
                                    </button>
                                    {draft.terms && (
                                        <button type="button" disabled={busy} onClick={() => edit({ terms: null })} className={s.quietButton}>
                                            Go back to the standard terms
                                        </button>
                                    )}
                                </div>
                            </div>
                        )}
                    </section>

                    {/* 8. Closing */}
                    <section id="review-closing" className={sectionCard} aria-labelledby="review-closing-title">
                        {sectionTitle("review-closing", 8, "Closing message", "The last thing your client reads before they respond.")}
                        {wordingField("closing", { rows: 4, help: "In your own words. Leave it empty and this section is left out." })}
                        <details className={`${s.inset} mt-4 p-4`} data-company-closing-source>
                            <summary className={`cursor-pointer text-sm font-semibold ${s.heading}`}>Use your managing director&apos;s message</summary>
                            {companyMessage.trim() ? (
                                <>
                                    <p className={`mt-3 text-sm ${s.muted}`}>From your saved company profile. No new text is generated here. Used here, it is shown once, as your closing message, and is left out of About your business. Review it for this proposal before saving.</p>
                                    <blockquote className={`mt-3 max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-sm ${s.body}`} data-company-closing-saved>{companyMessage}</blockquote>
                                    <button type="button" data-use-company-closing disabled={companyClosingBlocked} className={`${s.secondaryButton} mt-3`}
                                        onClick={() => {
                                            const result = applyCompanyClosingMessage(store, companyMessage, !locked);
                                            setCompanyClosingNote(result.ok ? "Company message copied to this unsaved draft. Review and save it when ready." : result.error);
                                        }}>Use saved company message</button>
                                    <p className={`mt-2 text-sm ${s.muted}`}>{companyMessage.length > TEXT_LIMITS.closing
                                        ? "This message exceeds the closing field's 20,000-character limit. Nothing will be copied or shortened."
                                        : draft.closing.trim() || state.saved.closing.trim()
                                            ? "Your proposal's existing wording is kept. Edit the closing field directly; using company text will not replace it."
                                            : "This fills only an empty draft. It does not save the proposal or change your company profile."}</p>
                                </>
                            ) : (
                                <p className={`mt-3 text-sm ${s.muted}`} data-company-closing-empty>
                                    No managing director&apos;s message is saved in your company profile yet. Add one in{" "}
                                    <a href="/dashboard/settings/profile" className={s.quietButton}>company profile</a> if you want to copy it here later.
                                </p>
                            )}
                            {companyClosingNote && <p role="status" className={`mt-2 text-sm ${s.body}`}>{companyClosingNote}</p>}
                        </details>
                    </section>
                </fieldset>

                {!locked && (
                    <div className="flex flex-col sm:flex-row sm:justify-end gap-2">
                        <button type="submit" disabled={saving || state.send.status === "publishing"} className={s.secondaryButton} data-save-draft>
                            {saving
                                ? <><Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> Saving…</>
                                : saveFailed ? "Try again" : status === "saved" ? "Saved" : "Save draft"}
                        </button>
                    </div>
                )}
            </form>

            {/* Client response: chosen while preparing, before the preview */}
            {!locked && (
                <section className={`${s.card} p-4 sm:p-6 space-y-5`} data-review-response>
                    <fieldset className="space-y-2" disabled={state.send.status === "publishing"}>
                        <legend className={s.label}>What do you want your client to do?</legend>
                        {RESPONSE_KINDS.map((kind) => {
                            const wording = responseWording(kind);
                            const chosen = state.responseKind === kind;
                            return (
                                <label
                                    key={kind}
                                    data-response-option={kind}
                                    className={`flex items-start gap-3 rounded-xl border p-3 sm:p-4 cursor-pointer ${coreSelectedChoiceBorder(isDark, chosen)}`}
                                >
                                    <input
                                        type="radio"
                                        name="response-kind"
                                        className={`mt-1 w-5 h-5 flex-shrink-0 ${coreFormAccent}`}
                                        checked={chosen}
                                        onChange={() => store.dispatch({ type: "response/choose", kind })}
                                    />
                                    <span className="min-w-0">
                                        <span className={`block text-base font-semibold ${s.heading}`}>{wording.optionLabel}</span>
                                        <span className={`block text-sm ${s.muted}`}>{wording.optionHelp}</span>
                                    </span>
                                </label>
                            );
                        })}
                        <p className={`text-sm ${s.muted}`}>
                            Neither option is acceptance. A proposal sent here cannot be accepted as a binding contract online.
                        </p>
                    </fieldset>
                </section>
            )}

            </div>

            <div id="proposal-final-review" role="region" aria-label="Document review" hidden={preparing} className="space-y-5">
            {/* Preview */}
            {!locked && (
                <section className={s.card} aria-labelledby="review-preview-title" data-review-preview>
                    <button
                        type="button"
                        onClick={() => setPreviewOpen((open) => !open)}
                        aria-expanded={previewOpen}
                        aria-controls="review-preview"
                        className={`w-full min-h-14 px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left ${s.body}`}
                    >
                        <span>
                            <span id="review-preview-title" className={`block text-lg font-bold ${s.heading}`}>What your client will see</span>
                            <span className={`block text-sm ${s.muted}`}>
                                The web page and the PDF are both made from this.{status !== "saved" ? " It includes your unsaved changes." : ""}
                            </span>
                        </span>
                        <ChevronDown className={`w-5 h-5 flex-shrink-0 transition-transform ${previewOpen ? "rotate-180" : ""}`} aria-hidden="true" />
                    </button>

                    {/* The exact PDF, before anything is sent */}
                    <div className="px-4 sm:px-5 pb-4 space-y-2" data-presend-pdf>
                        <button
                            type="button"
                            aria-haspopup="dialog"
                            onClick={() => setDocumentViewOpen(true)}
                            disabled={!previewDocument}
                            className={`${s.secondaryButton} min-h-11 text-sm w-full sm:w-auto`}
                        >
                            Open document view
                        </button>
                        <button
                            type="button"
                            onClick={() => void downloadDraftPdf()}
                            disabled={!preview || draftPdf.busy}
                            aria-describedby="presend-pdf-note"
                            className={`${s.secondaryButton} min-h-11 text-sm w-full sm:w-auto`}
                        >
                            {draftPdf.busy
                                ? <><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Making the PDF…</>
                                : <><FileDown className="w-4 h-4" aria-hidden="true" /> Download this draft as a PDF</>}
                        </button>
                        <p id="presend-pdf-note" role={previewProblem ? "alert" : undefined} className={`text-sm ${s.muted}`}>
                            {preview
                                ? "The PDF your client will get, marked as a draft. Downloading it sends nothing. A clean copy without markings is available from sent versions after issue."
                                : previewProblem ?? "The PDF is available once the job has a name and an estimate."}
                            {previewProblem && previewTermIssues.length > 0 && <> <a href="#review-terms" className={s.quietButton}>Review the current terms</a>.</>}
                            {checkCode && <> Check code <span className="font-mono font-semibold" data-check-code>{checkCode}</span>.</>}
                        </p>
                        {preview && (
                            <p className={`text-sm ${s.muted}`} data-draft-reference-note>
                                Draft previews use reference <span className="font-mono font-semibold">{DRAFT_PROPOSAL_REFERENCE}</span>, not an issued number.
                                {nextIssuedReference
                                    ? <> Sending version {context.nextVersion} will issue reference <span className="font-mono font-semibold" data-next-issued-reference>{nextIssuedReference}</span>, which stays fixed on that sent copy.</>
                                    : null}
                            </p>
                        )}
                        {draftPdf.text && <p role={draftPdf.failed ? "alert" : "status"} className={`text-sm ${draftPdf.failed ? s.errorText : s.body}`} data-presend-pdf-result>{draftPdf.text}</p>}
                    </div>

                    {previewOpen && !showingDocument && (
                        <div id="review-preview" className="bg-stone-200 p-2 sm:p-6 rounded-b-2xl">
                            {documentContent}
                        </div>
                    )}
                </section>
            )}

            {/* Send */}
            {!locked && (
                <section className={`${s.card} p-4 sm:p-6 space-y-5`} aria-labelledby="review-send-title" data-review-send>
                    <div>
                        <h2 id="review-send-title" className={`text-lg font-bold ${s.heading}`}>Send to your client</h2>
                        <p className={`mt-1 text-sm ${s.muted}`}>
                            Sending makes version {context.nextVersion}: a fixed copy your client can open from a private link.
                            {current ? ` It replaces version ${current.version_number}, which stays in your sent versions.` : ""}
                        </p>
                    </div>

                    <div>
                        {project.client_email ? (
                            <label className={`flex items-start gap-3 min-h-11 py-1 text-base ${s.body}`}>
                                <input
                                    type="checkbox"
                                    className={`mt-1 w-5 h-5 flex-shrink-0 ${coreFormAccent}`}
                                    checked={deliverByEmail}
                                    disabled={state.send.status === "publishing"}
                                    onChange={(e) => {
                                        const next = e.target.checked;
                                        setDeliverByEmail(next);
                                        setEmailRecipientConfirmed(false);
                                    }}
                                    data-deliver-by-email
                                />
                                <span className="min-w-0 break-words">
                                    Email the link to <strong>{project.client_email}</strong>
                                    <span className={`block text-sm ${s.muted} font-normal`}>
                                        Optional. Leave unticked to publish a private link only; nothing is emailed unless you tick this.
                                    </span>
                                </span>
                            </label>
                        ) : (
                            <div>
                                <p className={`text-sm ${s.muted}`}>No client email is saved, so you will get a link to share yourself.</p>
                                <Link href={href("settings")} className={`${s.quietButton} -ml-3`}>Add the client&apos;s email</Link>
                            </div>
                        )}
                    </div>

                    {deliverByEmail && project.client_email && (
                        <div>
                            <label className={`flex items-start gap-3 min-h-11 py-1 text-base ${s.body}`}>
                                <input
                                    type="checkbox"
                                    className={`mt-1 w-5 h-5 flex-shrink-0 ${coreFormAccent}`}
                                    checked={emailRecipientConfirmed}
                                    disabled={state.send.status === "publishing"}
                                    onChange={(e) => setEmailRecipientConfirmed(e.target.checked)}
                                    data-email-recipient-confirm
                                />
                                <span className="min-w-0 break-words">
                                    I confirm Constructa should email the proposal link to{" "}
                                    <strong>{project.client_email}</strong>.
                                    <span className={`block text-sm ${s.muted} font-normal`}>
                                        Separate from the preview check below — confirming the preview does not send email by itself.
                                    </span>
                                </span>
                            </label>
                        </div>
                    )}

                    {/* Why sending is not available yet, with the way to fix each thing, right where the controls are. */}
                    {block === "not-ready" && (
                        <div
                            id="send-block-reason"
                            ref={sendBlockRef}
                            tabIndex={-1}
                            className={`${s.noticeBox} text-sm space-y-3 ${coreFocusVisibleRing}`}
                            data-send-block="not-ready"
                        >
                            <p className="text-base font-bold">
                                You can&apos;t send yet. {readiness.missing.length} {readiness.missing.length === 1 ? "thing is" : "things are"} still needed.
                            </p>
                            <ul className="space-y-3">
                                {readiness.missing.map((item) => (
                                    <li key={item.key} data-send-missing={item.key}>
                                        <p><span className="font-semibold">{item.label}:</span> {item.fix}</p>
                                        <div className="mt-1 flex flex-col sm:flex-row sm:flex-wrap gap-2">
                                            {item.key === "payment" && !draft.fixedPayments && draft.payments.length === 0 && (
                                                <>
                                                    <button type="button" onClick={() => choosePaymentFromSend("completion")} className={`${s.secondaryButton} min-h-11 text-sm`} data-quick-payment="completion">
                                                        Use payment on completion
                                                    </button>
                                                    <button type="button" onClick={() => choosePaymentFromSend("deposit_balance")} className={`${s.secondaryButton} min-h-11 text-sm`} data-quick-payment="deposit_balance">
                                                        Use a deposit and balance
                                                    </button>
                                                </>
                                            )}
                                            {requiredFix[item.key] && (
                                                <a href={requiredFix[item.key]!.href} className={s.quietButton}>{requiredFix[item.key]!.label}</a>
                                            )}
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    <div>
                        <label className={`flex items-start gap-3 min-h-11 py-1 text-base ${s.body}`}>
                            <input
                                ref={confirmRef}
                                type="checkbox"
                                className={`mt-1 w-5 h-5 flex-shrink-0 ${coreFormAccent}`}
                                checked={state.confirmed}
                                disabled={!readiness.ready || state.send.status === "publishing"}
                                aria-describedby={block && block !== "publishing" ? "send-block-reason" : undefined}
                                onChange={(e) => store.dispatch({ type: "confirm/set", confirmed: e.target.checked })}
                                data-send-confirm
                            />
                            <span className="min-w-0">
                                I have read the preview and it is right. Send version {context.nextVersion} to {project.client_name || "the client"}.
                            </span>
                        </label>
                        {readiness.ready && checkCode && (
                            <p className={`mt-1 text-sm ${s.muted}`}>
                                Check code for what will be sent: <span className="font-mono font-semibold">{checkCode}</span>. A draft PDF downloaded now carries the same code.
                            </p>
                        )}
                    </div>

                    {block && block !== "publishing" && block !== "not-ready" && (
                        <div id="send-block-reason" className={`text-sm ${s.muted}`} data-send-block={block}>
                            <p>{block === "email-not-confirmed" ? EMAIL_RECIPIENT_CONFIRM_ERROR : SEND_BLOCK_MESSAGE[block]}</p>
                            {block === "save-failed" && (
                                <button type="button" onClick={handleSave} className={`${s.quietButton} -ml-3`}>Save now</button>
                            )}
                            {block === "suggestion-pending" && state.suggestion && (
                                <a href={`#wording-${state.suggestion.field}`} className={`${s.quietButton} -ml-3`}>Go to the suggested wording</a>
                            )}
                        </div>
                    )}

                    <button
                        type="button"
                        onClick={handleSend}
                        disabled={block !== null}
                        aria-describedby={block && block !== "publishing" ? "send-block-reason" : undefined}
                        className={`${s.primaryButton} w-full sm:w-auto`}
                        data-send-button
                    >
                        {state.send.status === "publishing"
                            ? <><Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> Sending…</>
                            : <><Send className="w-5 h-5" aria-hidden="true" /> {state.send.status === "failed" ? "Try sending again" : `Send version ${context.nextVersion}`}</>}
                    </button>

                    <div ref={resultRef} className="scroll-mt-20 scroll-mb-4">
                        {state.send.status === "failed" && (
                            <div role="alert" className={`${s.errorBox} flex items-start gap-3 text-sm`} data-send-result="failed">
                                <AlertTriangle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                                <p>{state.send.error} Nothing was sent and your draft is unchanged.</p>
                            </div>
                        )}
                        {state.send.status === "unknown" && (
                            <div role="alert" className={`${s.noticeBox} flex items-start gap-3 text-sm`} data-send-result="unknown">
                                <AlertTriangle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                                <p>{state.send.error}</p>
                            </div>
                        )}
                        {state.published && (
                            <div role="status" className={`${s.successBox} space-y-3 text-sm`} data-send-result="published">
                                <p className="text-base font-bold">Version {state.published.versionNumber} is published.</p>
                                <p data-published-check>
                                    It is the proposal you checked: check code{" "}
                                    <span className="font-mono font-semibold">{contentCheckCode(state.published.contentHash)}</span>, the same as the draft.
                                </p>
                                <p>{responseWording(state.published.responseKind).optionHelp}</p>

                                {state.published.delivery.status === "sent" && (
                                    <p data-delivery="sent">The link was emailed to {state.published.delivery.email}.</p>
                                )}
                                {state.published.delivery.status === "not_requested" && (
                                    <p data-delivery="not_requested">No email was sent. Share the link below with your client.</p>
                                )}
                                {state.published.delivery.status === "failed" && (
                                    <div role="alert" className={`${s.errorBox} space-y-2`} data-delivery="failed">
                                        <p>
                                            The proposal is published, but the email to {state.published.delivery.email} could not be sent.
                                            Share the link below yourself, or try the email again.
                                        </p>
                                        <label className={`flex items-start gap-3 min-h-11 py-1 text-base ${s.body}`}>
                                            <input
                                                type="checkbox"
                                                className={`mt-1 w-5 h-5 flex-shrink-0 ${coreFormAccent}`}
                                                checked={retryEmailConfirmed}
                                                disabled={state.delivery.status === "sending"}
                                                onChange={(e) => setRetryEmailConfirmed(e.target.checked)}
                                                data-retry-email-confirm
                                            />
                                            <span className="min-w-0 break-words">
                                                I confirm resending the proposal link to{" "}
                                                <strong>{state.published.delivery.email}</strong>.
                                            </span>
                                        </label>
                                        <button
                                            type="button"
                                            onClick={handleRetryEmail}
                                            disabled={state.delivery.status === "sending" || !retryEmailConfirmed}
                                            className={`${s.secondaryButton} min-h-11 text-sm`}
                                        >
                                            {state.delivery.status === "sending"
                                                ? <><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Sending the email…</>
                                                : "Try the email again"}
                                        </button>
                                        {/* Why a retry was refused, when it was not simply another failed send. */}
                                        {state.delivery.status === "idle" && state.delivery.error && state.delivery.error !== DELIVERY_ERROR && (
                                            <p data-delivery-refused>{state.delivery.error}</p>
                                        )}
                                    </div>
                                )}

                                <div>
                                    <label htmlFor="published-link" className="font-semibold">Private link for your client</label>
                                    <input id="published-link" ref={linkRef} readOnly value={state.published.url} onFocus={(e) => e.currentTarget.select()} className={`${s.input} mt-1.5`} />
                                </div>
                                <div className="flex flex-col sm:flex-row gap-2">
                                    <button type="button" onClick={() => void copyLink()} className={`${s.secondaryButton} min-h-11 text-sm`}>Copy the link</button>
                                    <button type="button" onClick={() => void downloadCurrentPdf()} disabled={pdfNote.busy} className={`${s.secondaryButton} min-h-11 text-sm`}>
                                        {pdfNote.busy ? <><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Making the PDF…</> : "Download the PDF"}
                                    </button>
                                </div>
                                {copy && <p aria-live="polite">{copy}</p>}
                                {pdfNote.text && <p role={pdfNote.failed ? "alert" : "status"}>{pdfNote.text}</p>}
                            </div>
                        )}
                    </div>
                </section>
            )}

            </div>

            {publications.length > 0 && (
                <PublicationHistoryPanel
                    publications={publications}
                    projectId={project.id}
                    s={s as WorkspaceStyles}
                    loadPublication={(publicationId) => api.loadPublication(publicationId)}
                />
            )}
            {showingDocument && previewDocument && (
                <ProposalDocumentDialog title={project.name} onClose={() => setDocumentViewOpen(false)}>
                    <ProposalDocumentReader doc={previewDocument}>{documentResponse}</ProposalDocumentReader>
                </ProposalDocumentDialog>
            )}
        </div>
    );
}
