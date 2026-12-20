"use client";
import { useContractorPrint } from "@/components/use-contractor-print";

import { stageDurationDisplay, type StageDurationDisplay } from "@/lib/stage-duration-display";

import { deriveCrewDuration } from "@/lib/crew-derived-duration";
import { stageCrewWork, stagePlannedCrew, crewReviewSourceKey, type CrewReviewLine } from "@/lib/stage-crew-review";

import { useState, useTransition, useMemo, useEffect, useRef, useId } from "react";
import { MAX_WORKING_DAYS, startDateInPastWarning } from "@/lib/simple-programme";
import {
    autosaveProgrammePlannerDraftAction,
    clearProgrammePlannerDraftAction,
    getEstimatePhasesAction,
    saveProgrammePhasesAction,
    updatePhasesAction,
} from "./actions";
import {
    clearLocalPlannerDraft,
    mergeTrackingOntoPublishedPlanning,
    overlayPublishedTrackingOnDraftPhases,
    parseProgrammePlannerDraft,
    phasesWithoutTrackingFields,
    programmePlanningChanged,
    programmeTrackingAssociationError,
    programmeTrackingFieldsChanged,
    PROGRAMME_PLANNER_DRAFT_UNAVAILABLE,
    readLocalPlannerDraft,
    writeLocalPlannerDraft,
} from "@/lib/programme-planner-draft";
import ProgrammeAiUpdate from "./programme-ai-update";
import phoneEditor from "./phone-editor.module.css";
import { toast } from "sonner";
import { createLatestWriteQueue } from "@/lib/latest-write-queue";
import {
    estimateSuggestedPhases,
    plannerCalendarDays as toCalendarDays,
    plannerDisplayPlan,
    plannerPhaseSpan,
    plannerPhasesOnOpen,
    plannerReviewStageIndexes,
    savedPlannerPhases,
    suggestedStageName,
    sequenceSuggestedPhases,
    sequencePlannerPhases,
    type PlannerPhase,
} from "@/lib/planner-phases";
import { addJobWorkingDays, jobCalendarOffset, jobProductiveMinutesPerDay, nextJobWorkingDayAfter, resolveJobWorkingPattern, resolveProgrammeCalendar } from "@/lib/job-working-pattern";
import { resolveUkBankHolidayDivision } from "@/lib/uk-bank-holidays";
import { programmeBasisNote } from "@/lib/relative-programme";
import {
    PROGRAMME_CIRCULAR_DEPENDENCY_ERROR,
    reconcileDependenciesAfterMove,
    wouldCreateCircularDependency,
} from "@/lib/programme-phase-dependencies";
import { formatWorkingDuration, phaseWorkingDays } from "@/lib/programme-plan";

// ─── Types ──────────────────────────────────────────────────────────────────
// Working days for lengths, calendar days from the project start for offsets.
type Phase = PlannerPhase;
type ProgrammeWrite = {
    phases: Phase[];
    startDate: string;
    kind: "manual" | "auto";
    operation: symbol;
    context: string;
    workingPattern?: unknown;
    /** Internal queue intent only; never included in a server action payload. */
    undoDraftRestore?: { owner: string; token: symbol };
};
// `warning` marks a committed write whose page refresh failed; it is not a failure.
type ProgrammeWriteResult = { success: true; warning?: string } | { success: false; error: string };
type ProgrammeSaveStatus = {
    state: "idle" | "saving" | "saved" | "error" | "uncertain";
    savedAt?: string;
    warning?: string;
    kind: ProgrammeWrite["kind"];
    operation: symbol | null;
    context: string;
};

interface EstimateLineComponent {
    component_type: string;
    total_manhours: number;
}

interface EstimateLine extends CrewReviewLine {
    trade_section: string;
    quantity: number;
    estimate_line_components: EstimateLineComponent[];
}

interface Estimate {
    id: string;
    version_name: string;
    estimate_lines: EstimateLine[];
}

interface Props {
    project: {
        id: string;
        user_id?: string;
        name: string;
        start_date?: string;
        region?: string | null;
        timeline_phases?: Phase[];
        programme_phases?: Phase[];
        programme_planner_draft?: unknown;
        programme_working_pattern?: unknown;
    };
    estimate: Estimate | null;
    projectId: string;
    /** Authenticated viewer id — scopes browser draft fallback per signed-in account. */
    plannerDraftViewerScope: string;
}

// ─── Constants ──────────────────────────────────────────────────────────────
// Colour says something about a stage, not which row it sits on. Tones reuse
// facts the planner already shows (saved % complete, the "Check days" flag) and
// add no new status rule; the final-week star marker is separate (not CPM). The hex values are
// the programme sage tokens (--overview-bar dark/light, --overview-bar-ink in
// programme.module.css), written as literal classes so Tailwind generates them.
type ActivityTone = "planned" | "complete" | "check";
const ACTIVITY_TONES: Record<ActivityTone, { label: string; dot: string; bar: string; tick: string; grip: string; progress: string }> = {
    planned:  { label: "Planned",       dot: "bg-[#83b89a]", bar: "bg-[#83b89a] text-[#10291b]",                                          tick: "border-[#10291b]/70", grip: "bg-[#10291b]/50", progress: "bg-[#10291b]/45" },
    complete: { label: "Complete",      dot: "bg-[#315c49]", bar: "bg-[#315c49] border border-[#83b89a]/40 text-white",                   tick: "border-white/80",     grip: "bg-white/50",     progress: "bg-white/40" },
    check:    { label: "Days to check", dot: "bg-amber-400", bar: "bg-amber-500/20 border border-dashed border-amber-400 text-amber-100", tick: "border-amber-200/80", grip: "bg-amber-200/60", progress: "bg-amber-200/60" },
};
const TONE_ORDER: ActivityTone[] = ["planned", "complete", "check"];

function activityTone(phase: Phase, needsCheck: boolean): ActivityTone {
    if (needsCheck) return "check";
    return (phase.pct_complete ?? 0) >= 100 ? "complete" : "planned";
}

// Space for a 44px editor and two 20px feedback lines; chart geometry shares this height.
const ROW_H  = 88;
const BAR_H  = 30;
const BAR_PAD = (ROW_H - BAR_H) / 2;

// ─── Helpers ────────────────────────────────────────────────────────────────

/** The calendar axis starts Monday; the saved job date does not move. */
function axisMonday(date: Date): Date {
    const d = new Date(date);
    const day = d.getDay(); // 0=Sun, 1=Mon, …6=Sat
    if (day === 1) return d;
    d.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
    return d;
}

function addDays(date: Date, days: number): Date {
    const d = new Date(date);
    d.setDate(d.getDate() + days);
    return d;
}

function fmtDate(date: Date): string {
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function fmtPhoneDate(date: Date): string {
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function fmtDateFull(date: Date): string {
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit" });
}

function toInputDate(date: Date): string {
    if (Number.isNaN(date.getTime())) throw new RangeError("Invalid time value");
    // A date-only field uses the local calendar day, not its UTC timestamp day.
    const year = String(date.getFullYear()).padStart(4, "0");
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

// ─── Drag types ──────────────────────────────────────────────────────────────
type DragType = "move" | "resize";
interface DragState {
    type: DragType;
    phaseIndex: number;
    startClientX: number;
    originalValue: number;
    /** The stage as it was when the drag began. */
    originalPhase: Phase;
    ownDateOffset: number | null;
    trackWidth: number;
    capturedTotalDays: number;
}

// ─── Main Component ──────────────────────────────────────────────────────────
export default function ClientSchedulePage({ project, estimate, projectId, plannerDraftViewerScope }: Props) {
    const workingPattern = resolveJobWorkingPattern(project.programme_working_pattern);
    const bankHolidayDivision = resolveUkBankHolidayDivision(project.region);
    const programmeCalendar = resolveProgrammeCalendar(project.programme_working_pattern, bankHolidayDivision);
    const usesSavedCalendar = project.programme_working_pattern != null;
    const daysPerWeek = workingPattern?.weekdays.length ?? 5;
    const expectedWorkingPattern = project.programme_working_pattern == null ? undefined : workingPattern;
    const plannerDraftStorageScope = plannerDraftViewerScope;
    const [isPending, startTransition] = useTransition();
    const programmeStartDateInputId = useId();
    const [isDragging, setIsDragging] = useState(false);
    const [showLiveTracking, setShowLiveTracking] = useState(false);

    const ganttRef           = useRef<HTMLDivElement>(null);
    const dragStateRef       = useRef<DragState | null>(null);
    const lastAutoSaveInputs = useRef<{ phases: Phase[]; programmeStart: Date } | null>(null);
    // Set just before a suggestion is put on screen, so showing it is not a save.
    const skipNextAutoSave   = useRef(false);
    const autoSaveTimer      = useRef<NodeJS.Timeout | null>(null);
    const programmeStartRef  = useRef<Date | null>(null);
    const undoDraftOwner = JSON.stringify([projectId, project.id, plannerDraftViewerScope]);
    const pendingUndoDraft = useRef<{ phases: Phase[]; startDate: string; owner: string; pattern: string | undefined; token: symbol } | null>(null);
    const undoDraftRestoreFor = (snapshot: Phase[], startDate: string) => {
        const pending = pendingUndoDraft.current;
        return pending?.phases === snapshot && pending.startDate === startDate && pending.owner === undoDraftOwner
            && pending.pattern === JSON.stringify(expectedWorkingPattern) ? { owner: undoDraftOwner, token: pending.token } : undefined;
    };

    // Regeneration and the existing coalesced autosave must not race each other.
    const [serializeProgrammeWrite] = useState(() => {
        let tail: Promise<unknown> | null = null;
        return <T,>(write: () => Promise<T>): Promise<T> => {
            const result = tail ? tail.then(write, write) : write();
            const settled = result.then(() => undefined, () => undefined);
            tail = settled;
            void settled.then(() => { if (tail === settled) tail = null; });
            return result;
        };
    });
    const proposalPhasesRef = useRef<Phase[]>([]);
    const proposalStartRef = useRef<string>("");
    // Knowledge belongs to this opened planner/queue, not to a global draft revision.
    const knownPlannerDraft = useRef<{ context: string; record: { context: string; basisPhases: unknown[]; basisStart: string; phases: unknown[]; start: string } | null } | null>(null);
    useEffect(() => {
        const context = JSON.stringify([projectId, project.id, plannerDraftStorageScope]);
        if (!knownPlannerDraft.current) {
            const draft = parseProgrammePlannerDraft(project.programme_planner_draft)
                ?? readLocalPlannerDraft(project.id, plannerDraftStorageScope);
            knownPlannerDraft.current = { context, record: draft ? {
                context,
                basisPhases: savedPlannerPhases((project.programme_phases ?? project.timeline_phases) as unknown), basisStart: project.start_date ?? "",
                phases: savedPlannerPhases(draft.phases), start: draft.start_date,
            } : null };
        } else {
            knownPlannerDraft.current.context = context;
        }
    }, [projectId, project.id, plannerDraftStorageScope, project.programme_planner_draft, project.programme_phases, project.timeline_phases, project.start_date]);
    const [persistProgrammeWrite] = useState(() => createLatestWriteQueue(
        (input: ProgrammeWrite) => serializeProgrammeWrite(async (): Promise<{ input: ProgrammeWrite; result: ProgrammeWriteResult }> => {
            if (input.undoDraftRestore && input.undoDraftRestore.owner !== undoDraftOwner)
                return { input, result: { success: false, error: "Programme context changed. Review this job before saving restored stages." } };
            if (input.kind === "manual") {
                const associationError = programmeTrackingAssociationError(
                    proposalPhasesRef.current, input.phases,
                );
                if (associationError) {
                    return { input, result: { success: false, error: associationError } };
                }
                const saved = await saveProgrammePhasesAction(
                    project.id,
                    input.phases,
                    input.workingPattern,
                    input.startDate,
                );
                clearLocalPlannerDraft(project.id, plannerDraftStorageScope);
                if (pendingUndoDraft.current?.owner === undoDraftOwner) pendingUndoDraft.current = null;
                proposalPhasesRef.current = input.phases;
                proposalStartRef.current = input.startDate;
                if (knownPlannerDraft.current) knownPlannerDraft.current.record = null;
                return { input, result: { success: true as const, ...(saved?.warning ? { warning: saved.warning } : {}) } };
            }
            const published = proposalPhasesRef.current;
            const publishedStart = proposalStartRef.current;
            const publishedStartForWrite = publishedStart || undefined;
            const draftContext = JSON.stringify([projectId, project.id, plannerDraftStorageScope]);
            if (knownPlannerDraft.current?.record && (knownPlannerDraft.current.context !== draftContext
                || knownPlannerDraft.current.record.context !== draftContext
                || programmePlanningChanged(knownPlannerDraft.current.record.basisPhases, published, knownPlannerDraft.current.record.basisStart, publishedStart))) knownPlannerDraft.current.record = null;
            const planningDelta = programmePlanningChanged(
                published, input.phases, publishedStart, input.startDate,
            );
            const trackingDelta = programmeTrackingFieldsChanged(
                published, input.phases, publishedStart, input.startDate,
            );
            const draftPlanning = phasesWithoutTrackingFields(input.phases);

            async function savePlannerDraft() {
                const finish = (result: ProgrammeWriteResult) => {
                    const pending = pendingUndoDraft.current;
                    if (result.success && input.undoDraftRestore && pending?.phases === input.phases &&
                        pending.startDate === input.startDate && pending.owner === input.undoDraftRestore.owner && pending.token === input.undoDraftRestore.token &&
                        pending.pattern === JSON.stringify(input.workingPattern)) pendingUndoDraft.current = null;
                    return result;
                };
                const remember = () => { if (knownPlannerDraft.current) knownPlannerDraft.current.record = {
                    context: draftContext, basisPhases: published, basisStart: publishedStart,
                    phases: draftPlanning, start: input.startDate,
                }; };
                const draftResult = await autosaveProgrammePlannerDraftAction(
                    project.id, draftPlanning as Phase[], input.startDate,
                    ...(input.workingPattern === undefined ? [] : [input.workingPattern]),
                );
                if (!draftResult.success && draftResult.error === PROGRAMME_PLANNER_DRAFT_UNAVAILABLE) {
                    const stored = writeLocalPlannerDraft(
                        project.id, draftPlanning, input.startDate, plannerDraftStorageScope,
                    );
                    if (stored) remember();
                    return finish(stored
                        ? { success: true as const }
                        : { success: false as const, error: "Planner draft could not be stored in this browser session." });
                }
                if (draftResult.success) remember();
                return finish(draftResult);
            }

            if (trackingDelta) {
                const associationError = programmeTrackingAssociationError(published, input.phases);
                if (associationError) {
                    if (planningDelta) {
                        const draftResult = await savePlannerDraft();
                        if (!draftResult.success) {
                            return { input, result: draftResult };
                        }
                        return { input, result: { success: false, error: associationError } };
                    }
                    return { input, result: { success: false, error: associationError } };
                }
                const phasesForPublished = mergeTrackingOntoPublishedPlanning(
                    published, input.phases,
                ) as Phase[];
                const trackResult = await updatePhasesAction(
                    project.id, phasesForPublished, publishedStartForWrite,
                    ...(input.workingPattern === undefined ? [] : [input.workingPattern]),
                );
                if (!trackResult.success) return { input, result: trackResult };
                proposalPhasesRef.current = phasesForPublished;

                if (planningDelta) {
                    return { input, result: await savePlannerDraft() };
                }
                // A known older plan must first become equal to the restored baseline;
                // the existing guarded clear deliberately refuses a different draft.
                if (input.undoDraftRestore || (knownPlannerDraft.current?.record && programmePlanningChanged(knownPlannerDraft.current.record.phases, published, knownPlannerDraft.current.record.start, publishedStart))) {
                    const restored = await savePlannerDraft();
                    if (!restored.success) return { input, result: restored };
                }
                clearLocalPlannerDraft(project.id, plannerDraftStorageScope);
                const cleared = await clearProgrammePlannerDraftAction(
                    project.id, phasesForPublished, publishedStart,
                );
                if (cleared.success && knownPlannerDraft.current) knownPlannerDraft.current.record = null;
                return { input, result: cleared.success ? trackResult : cleared };
            }

            // This queue receives actual edits, never an unchanged opening. A manual
            // reversion still has to overwrite an earlier autosaved planner draft,
            // even when the current planning now equals the published programme.
            return { input, result: await savePlannerDraft() };
        }),
    ));

    const storedPlannerDraft = useMemo(() => {
        const fromServer = parseProgrammePlannerDraft(project.programme_planner_draft);
        return fromServer ?? readLocalPlannerDraft(project.id, plannerDraftStorageScope);
    }, [project.id, project.programme_planner_draft, plannerDraftStorageScope]);

    // Working days come from the saved job, never a browser-only override.
    const [programmeStart, setProgrammeStart] = useState<Date>(() => {
        const draftStart = storedPlannerDraft?.start_date ?? project.start_date;
        const base = draftStart ? new Date(draftStart + "T00:00:00") : new Date();
        // Retain the legacy opening convention until a job explicitly saves its calendar.
        return usesSavedCalendar ? base : addDays(axisMonday(base), base.getDay() === 1 ? 0 : 7);
    });

    const handleStartDateChange = (value: string) => {
        if (!value) return;
        if (!workingPattern) return;
        const first = addJobWorkingDays(value, 1, workingPattern);
        if (first) setProgrammeStart(new Date(first + "T00:00:00"));
    };

    // ── Phases ────────────────────────────────────────────────────────────
    // E2E-P0-3 — defensive shape-guard. programme_phases is JSONB so it
    // could be null, an empty array, a proper Phase[], or (from legacy
    // migration data or a hand-edited row) malformed. Filter to only
    // objects that at minimum have a `name` field. Everything downstream
    // assumes Phase shape so a malformed entry previously crashed the
    // entire Gantt render. (timeline_phases is a ghost column — no such
    // column exists on projects. Kept in the fallback chain so legacy
    // selects elsewhere don't regress silently.)
    const existingPhases = savedPlannerPhases((project.programme_phases ?? project.timeline_phases) as unknown);
    const publishedProgrammeFingerprint = useMemo(
        () => JSON.stringify({ phases: existingPhases, start: project.start_date ?? "" }),
        [existingPhases, project.start_date],
    );
    useEffect(() => {
        proposalPhasesRef.current = savedPlannerPhases(
            (project.programme_phases ?? project.timeline_phases) as unknown,
        );
        proposalStartRef.current = project.start_date ?? "";
    }, [publishedProgrammeFingerprint, project.programme_phases, project.timeline_phases, project.start_date]);

    const rawDraftPhases = storedPlannerDraft ? savedPlannerPhases(storedPlannerDraft.phases) : null;
    const trackingOverlayError = rawDraftPhases?.length
        ? programmeTrackingAssociationError(existingPhases, rawDraftPhases)
        : null;
    const draftPhases = rawDraftPhases?.length
        ? savedPlannerPhases(trackingOverlayError
            ? rawDraftPhases
            : overlayPublishedTrackingOnDraftPhases(existingPhases, rawDraftPhases))
        : null;

    // The saved programme opens exactly as it was saved. Stages worked out
    // from the estimate are only ever a starting point for a job that has
    // no programme, and are not saved by being shown.
    const opening = useMemo(
        () => {
            if (draftPhases?.length) return { phases: draftPhases, origin: "saved" as const };
            return plannerPhasesOnOpen(existingPhases, estimate, daysPerWeek, toInputDate(programmeStart), workingPattern);
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [],
    );
    const [phases, setPhases] = useState<Phase[]>(opening.phases);
    const [isSuggestion, setIsSuggestion] = useState(opening.origin === "suggested");
    const phasesRef = useRef<Phase[]>(phases);
    useEffect(() => { phasesRef.current = phases; }, [phases]);

    // Keep programmeStartRef current so unmount flush can read it
    useEffect(() => { programmeStartRef.current = programmeStart; }, [programmeStart]);

    const regenerationContext = JSON.stringify([projectId, project, estimate, daysPerWeek, programmeStart, phases]);
    const regenerationContextRef = useRef(regenerationContext);
    const regenerationRequest = useRef<symbol | null>(null);
    const regenerationMounted = useRef(false);
    const regenerationProject = useRef(projectId);
    const confirmedRegeneration = useRef<{ phases: Phase[]; programmeStart: Date } | null>(null);
    const regenerationUncertain = useRef(false);
    const [regenerationNotice, setRegenerationNotice] = useState("");
    const [regenerationBlocked, setRegenerationBlocked] = useState(false);
    useEffect(() => { regenerationContextRef.current = regenerationContext; }, [regenerationContext]);
    useEffect(() => {
        regenerationMounted.current = true;
        regenerationProject.current = projectId;
        return () => { regenerationMounted.current = false; regenerationRequest.current = null; };
    }, [projectId]);

    const saveContext = JSON.stringify([projectId, project.id, phases, toInputDate(programmeStart), workingPattern]);
    const saveContextRef = useRef(saveContext);
    const latestSaveOperation = useRef<symbol | null>(null);
    const manualSaveRequest = useRef<symbol | null>(null);
    const [saveStatus, setSaveStatus] = useState<ProgrammeSaveStatus>(() => ({
        state: "idle", kind: "auto", operation: null, context: saveContext,
    }));
    useEffect(() => { saveContextRef.current = saveContext; }, [saveContext]);
    // A delayed confirmation must not act for an unmounted/different project or viewer.
    const removalScope = JSON.stringify([projectId, project.id, plannerDraftViewerScope]);
    const removalScopeRef = useRef<string | null>(removalScope);
    useEffect(() => {
        removalScopeRef.current = removalScope;
        return () => { removalScopeRef.current = null; };
    }, [removalScope]);

    type RemovalUndo = { before: Phase[]; after: Phase[]; index: number; name: string; context: string };
    const removalContext = JSON.stringify([projectId, project.id, plannerDraftViewerScope, toInputDate(programmeStart),
        workingPattern, project.start_date, project.region, project.programme_phases, project.timeline_phases]);
    const removalContextRef = useRef(removalContext);
    const [removalUndo, setRemovalUndo] = useState<RemovalUndo | null>(null);
    const removalUndoRef = useRef<RemovalUndo | null>(null);
    const removalFocus = useRef<{ phases: Phase[]; index: number } | null>(null);
    const clearRemovalUndo = () => { removalUndoRef.current = null; setRemovalUndo(null); };
    useEffect(() => {
        removalContextRef.current = removalContext;
        const snapshot = removalUndoRef.current;
        if (snapshot && (snapshot.context !== removalContext || snapshot.after !== phases)) {
            removalUndoRef.current = null;
            setRemovalUndo(null);
        }
        const focus = removalFocus.current;
        if (focus?.phases === phases) {
            removalFocus.current = null;
            if (typeof document !== "undefined" && typeof document.querySelector === "function")
                document.querySelector<HTMLButtonElement>(focus.index < 0 ? "[data-programme-undo-button]" : `[data-planner-remove-stage="${focus.index}"]`)?.focus();
        }
    }, [phases, removalContext]);
    useEffect(() => () => { removalUndoRef.current = null; removalFocus.current = null; }, []);
    const undoRemoval = () => {
        const snapshot = removalUndoRef.current;
        if (!snapshot || !regenerationMounted.current || project.id !== projectId || isPending ||
            manualSaveRequest.current || regenerationRequest.current ||
            snapshot.context !== removalContextRef.current || snapshot.after !== phasesRef.current) return;
        pendingUndoDraft.current = { phases: snapshot.before, startDate: toInputDate(programmeStart), owner: undoDraftOwner,
            pattern: JSON.stringify(expectedWorkingPattern), token: Symbol("Undo restoration") };
        clearRemovalUndo();
        removalFocus.current = { phases: snapshot.before, index: snapshot.index };
        phasesRef.current = snapshot.before;
        setPhases(snapshot.before);
    };


    const saveProgramme = async (kind: ProgrammeWrite["kind"], snapshot: Phase[], startDate: string) => {
        if (!workingPattern) return;
        const input: ProgrammeWrite = {
            phases: snapshot, startDate, kind, operation: Symbol(kind),
            workingPattern: expectedWorkingPattern,
            undoDraftRestore: kind === "auto" ? undoDraftRestoreFor(snapshot, startDate) : undefined,
            context: JSON.stringify([projectId, project.id, snapshot, startDate, workingPattern]),
        };
        latestSaveOperation.current = input.operation;
        setSaveStatus({ ...input, state: "saving" });
        const isCurrent = () => regenerationMounted.current && regenerationProject.current === projectId &&
            latestSaveOperation.current === input.operation && saveContextRef.current === input.context;
        try {
            const receipt = await persistProgrammeWrite(input);
            // Coalesced callers receive the last attempted write, not necessarily their own.
            if (!isCurrent() || receipt.input.operation !== input.operation) return;
            if (!receipt.result.success) {
                setSaveStatus({ ...input, state: "error" });
                toast.error(receipt.result.error);
                return;
            }
            const savedAt = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            const warning = receipt.result.warning;
            setSaveStatus({ ...input, state: "saved", savedAt, warning });
            if (kind === "manual") toast.success("Programme saved to proposal");
            if (warning) toast.warning(warning);
        } catch {
            if (!isCurrent()) return;
            setSaveStatus({ ...input, state: "uncertain" });
            toast.error("Programme save was not confirmed and may already have completed. Your current stages remain on screen; review before retrying.");
        }
    };
    const currentSaveState = saveStatus.context === saveContext ? saveStatus.state : "changed";
    const saveMessage = currentSaveState === "saving"
        ? (saveStatus.kind === "manual" ? "Saving programme to proposal..." : "Auto-saving changes...")
        : currentSaveState === "saved"
            ? (saveStatus.kind === "manual"
                ? `Programme saved to proposal at ${saveStatus.savedAt}${saveStatus.warning ? `. ${saveStatus.warning}` : ""}`
                : `Changes auto-saved at ${saveStatus.savedAt}`)
            : currentSaveState === "error" ? "Save not confirmed. Current stages remain on screen."
                : currentSaveState === "uncertain" ? "Save uncertain: it may already have completed. Review before retrying."
                    : currentSaveState === "changed" ? "Current changes are not yet confirmed saved." : "";

    const pastStartWarning = startDateInPastWarning(toInputDate(programmeStart), toInputDate(new Date()));

    // ── Auto-save phases whenever they change (debounced 500ms) ──────────
    // 500ms is fast enough that normal navigation won't lose changes.
    // Only changed inputs save; mount-effect replay is still just opening the planner.
    useEffect(() => {
        const previous = lastAutoSaveInputs.current;
        lastAutoSaveInputs.current = { phases, programmeStart };
        if (!previous || (previous.phases === phases && previous.programmeStart === programmeStart)) {
            return;
        }
        if (skipNextAutoSave.current) {
            skipNextAutoSave.current = false;
            return;
        }
        const confirmed = confirmedRegeneration.current;
        confirmedRegeneration.current = null;
        if (confirmed?.phases === phases && confirmed.programmeStart === programmeStart) {
            return;
        }
        // From here the contractor has changed something, so it is theirs.
        setIsSuggestion(false);
        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
        autoSaveTimer.current = setTimeout(() => {
            autoSaveTimer.current = null;
            const startDateStr = toInputDate(programmeStartRef.current || programmeStart);
            void saveProgramme("auto", phasesRef.current, startDateStr);
        }, 500);
        return () => { if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phases, programmeStart]);

    // ── Flush unsaved changes immediately when navigating away ────────────
    useEffect(() => {
        return () => {
            if (autoSaveTimer.current) {
                clearTimeout(autoSaveTimer.current);
                autoSaveTimer.current = null;
                const startDateStr = toInputDate(programmeStartRef.current || new Date());
                // Fire-and-forget — best-effort save on unmount
                persistProgrammeWrite({
                    phases: phasesRef.current, startDate: startDateStr, kind: "auto",
                    operation: Symbol("unmount"), context: "unmount",
                    workingPattern: expectedWorkingPattern,
                    undoDraftRestore: undoDraftRestoreFor(phasesRef.current, startDateStr),
                }).catch(console.error);
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (workingPattern && phases.length === 0) {
            getEstimatePhasesAction(projectId).then((serverPhases) => {
                if (!regenerationMounted.current || regenerationRequest.current ||
                    regenerationContextRef.current !== regenerationContext || confirmedRegeneration.current) return;
                if (serverPhases.length > 0) {
                    // A starting point only. It is shown, not saved: the
                    // proposal has no programme until the contractor makes one.
                    skipNextAutoSave.current = true;
                    setIsSuggestion(true);
                    setPhases(sequenceSuggestedPhases(serverPhases, daysPerWeek, toInputDate(programmeStart), workingPattern));
                }
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // ── Computed values ───────────────────────────────────────────────────
    const gridStart = axisMonday(programmeStart);
    const axisLead = jobCalendarOffset(toInputDate(gridStart), toInputDate(programmeStart)) ?? 0;
    const phaseSpan = (phase: Phase) => (usesSavedCalendar ? plannerPhaseSpan(toInputDate(programmeStart), phase, workingPattern, bankHolidayDivision) : null)
        ?? { startOffset: phase.startOffset, calendarDays: toCalendarDays(phase.manualDays ?? phase.calculatedDays, daysPerWeek) };
    const nextOffset = (phase: Phase) => {
        const plan = plannerDisplayPlan(toInputDate(programmeStart), [phase], daysPerWeek, workingPattern, bankHolidayDivision);
        const next = plan && nextJobWorkingDayAfter(plan.end_date, programmeCalendar ?? workingPattern);
        return next ? jobCalendarOffset(toInputDate(programmeStart), next) ?? 0
            : phase.startOffset + toCalendarDays(phase.manualDays ?? phase.calculatedDays, daysPerWeek);
    };
    const totalDays = (() => {
        const max = phases.reduce((m, p) => {
            const span = phaseSpan(p);
            return Math.max(m, axisLead + span.startOffset + span.calendarDays);
        }, 0);
        return Math.max(max, 7);
    })();

    const totalWeeks    = Math.max(Math.ceil(totalDays / 7), 4);
    // Bars, headers, arrows and pointer input share the displayed calendar span.
    const axisDays = totalWeeks * 7;
    const axisDaysRef = useRef(axisDays);
    useEffect(() => { axisDaysRef.current = axisDays; }, [axisDays]);

    const totalManhours = phases.reduce((s, p) => s + p.manhours, 0);
    const productiveHoursPerDay = jobProductiveMinutesPerDay(workingPattern) / 60;
    const personDaysOfLabour =
        totalManhours > 0 && productiveHoursPerDay > 0
            ? Math.round(totalManhours / productiveHoursPerDay)
            : 0;
    const displayPlan = plannerDisplayPlan(toInputDate(programmeStart), phases, daysPerWeek, workingPattern, bankHolidayDivision);
    const reviewStages = plannerReviewStageIndexes(phases);
    // Stage offsets are relative to the plan's first activity, not the weekly axis.
    const planAxisOffset = displayPlan
        ? jobCalendarOffset(toInputDate(gridStart), displayPlan.start_date) ?? 0
        : 0;
    const datedSpans = displayPlan?.stages.map(stage => ({
        startOffset: planAxisOffset + stage.offset_days,
        calendarDays: stage.span_days,
    }));
    // Legacy dates outside this axis keep the existing geometry rather than being clipped or rewritten.
    const useDatedSpans = datedSpans?.every(span => span.startOffset >= 0 && span.startOffset + span.calendarDays <= axisDays);
    const barSpans = phases.map((phase, index) => useDatedSpans ? datedSpans![index] : {
        startOffset: axisLead + phaseSpan(phase).startOffset,
        calendarDays: phaseSpan(phase).calendarDays,
    });
    const displayedStart = displayPlan ? new Date(displayPlan.start_date + "T00:00:00") : programmeStart;
    const projectEnd    = displayPlan ? new Date(displayPlan.end_date + "T00:00:00") : addDays(gridStart, totalDays);
    const totalHeight   = phases.length * ROW_H;

    // Final-week marker heuristic (not critical-path method): any phase whose calendar end is in the last 7 days of the axis.
    const finalWeekMarkerSet = (() => {
        const s = new Set<number>();
        phases.forEach((p, i) => {
            const span = phaseSpan(p);
            const end = axisLead + span.startOffset + span.calendarDays;
            if (end >= totalDays - 6) s.add(i);
        });
        return s;
    })();

    const toneOf = (phase: Phase, index: number) => ACTIVITY_TONES[activityTone(phase, reviewStages.includes(index))];
    const tonesInUse = new Set(phases.map((phase, index) => activityTone(phase, reviewStages.includes(index))));

    // Label the whole axis with bounded calendar-week groups, always starting Monday.
    const weekHeaders = useMemo(
        () => {
            const weeksPerHeader = Math.max(1, Math.ceil(totalWeeks / 12));
            return Array.from({ length: Math.ceil(totalWeeks / weeksPerHeader) }, (_, i) => {
                const weekIndex = i * weeksPerHeader;
                const weeks = Math.min(weeksPerHeader, totalWeeks - weekIndex);
                const weekMon = addDays(axisMonday(programmeStart), weekIndex * 7);
                const label = weeks === 1 ? `W${weekIndex + 1}` : `W${weekIndex + 1}-W${weekIndex + weeks}`;
                return {
                    weekIndex, weeks, label, date: fmtDate(weekMon),
                    range: `${label}: ${toInputDate(weekMon)} to ${toInputDate(addDays(weekMon, weeks * 7 - 1))}`,
                };
            });
        },
        [totalWeeks, programmeStart]
    );

    // ── Drag system ───────────────────────────────────────────────────────
    const handleBarMouseDown = (e: React.MouseEvent, idx: number, type: DragType) => {
        e.preventDefault();
        e.stopPropagation();
        const track = ganttRef.current;
        if (!track) return;
        const rect = track.getBoundingClientRect();
        const phase = phasesRef.current[idx];
        dragStateRef.current = {
            type,
            phaseIndex: idx,
            startClientX: e.clientX,
            originalValue: type === "move"
                ? phase.startOffset
                : (phase.manualDays ?? phase.calculatedDays),
            originalPhase: phase,
            ownDateOffset: type === "move" && usesSavedCalendar && "start_date" in phase && typeof phase.start_date === "string"
                ? plannerPhaseSpan(toInputDate(programmeStart), phase, expectedWorkingPattern, bankHolidayDivision)?.startOffset ?? null : null,
            trackWidth: rect.width,
            capturedTotalDays: axisDaysRef.current,
        };
        setIsDragging(true);
    };

    useEffect(() => {
        const onMouseMove = (e: MouseEvent) => {
            const drag = dragStateRef.current;
            if (!drag) return;
            const deltaX   = e.clientX - drag.startClientX;
            // No horizontal movement: the stage stays exactly as it was when the drag began, not snapped.
            if (deltaX === 0) {
                setPhases((prev) => prev[drag.phaseIndex] === drag.originalPhase ? prev
                    : prev.map((p, i) => i === drag.phaseIndex ? drag.originalPhase : p));
                return;
            }
            const pxPerDay = drag.trackWidth / drag.capturedTotalDays;
            const deltaDays = deltaX / pxPerDay;

            if (drag.type === "move") {
                // Move: snap to 7-day (calendar week) grid
                const ownDateDelta = Math.round(deltaDays / 7) * 7;
                if (drag.ownDateOffset !== null && ownDateDelta === 0) {
                    setPhases(prev => prev[drag.phaseIndex] === drag.originalPhase ? prev
                        : prev.map((p, i) => i === drag.phaseIndex ? drag.originalPhase : p));
                    return;
                }
                const snapped = Math.max(0, drag.ownDateOffset !== null ? drag.ownDateOffset + ownDateDelta
                    : Math.round((drag.originalValue + deltaDays) / 7) * 7);
                setPhases((prev) => {
                    const u = [...prev];
                    u[drag.phaseIndex] = { ...u[drag.phaseIndex], startOffset: snapped,
                        ...("start_date" in u[drag.phaseIndex] ? { start_date: toInputDate(addDays(programmeStart, snapped)) } : {}) };
                    return u;
                });
            } else {
                // Resize: snap to 1 working-week increments
                const dpw = daysPerWeek; // closed over
                const rawWorking = drag.originalValue + (deltaDays / (7 / dpw));
                const snappedWorking = Math.max(dpw, Math.round(rawWorking / dpw) * dpw);
                setPhases((prev) => {
                    const u = [...prev];
                    u[drag.phaseIndex] = { ...u[drag.phaseIndex], manualDays: snappedWorking };
                    return u;
                });
            }
        };

        const onMouseUp = () => {
            const drag = dragStateRef.current;
            if (!drag) return;
            dragStateRef.current = null;
            setIsDragging(false);
            if (drag.type !== "move") return;
            const currentOffset = phasesRef.current[drag.phaseIndex]?.startOffset;
            if (currentOffset === undefined || currentOffset === drag.originalValue) return;
            const before = phasesRef.current;
            setPhases(() => {
                const reconciled = reconcileDependenciesAfterMove(before, drag.phaseIndex, daysPerWeek);
                return reconciled.map((p, i) => {
                    if (p.startOffset === before[i].startOffset) return p;
                    return ("start_date" in p
                        ? { ...p, start_date: toInputDate(addDays(programmeStart, p.startOffset)) }
                        : p);
                });
            });
        };

        document.addEventListener("mousemove", onMouseMove);
        document.addEventListener("mouseup", onMouseUp);
        return () => {
            document.removeEventListener("mousemove", onMouseMove);
            document.removeEventListener("mouseup", onMouseUp);
        };
    }, [daysPerWeek, programmeStart]);

    // ── Phase mutations ───────────────────────────────────────────────────
    // Reminder only: exact current-view phase identity, never a stored section mapping or classification.
    type RenamedLabourReminder = { phase: Phase; context: string; originalName: string };
    const [renamedLabourReminders, setRenamedLabourReminders] = useState<RenamedLabourReminder[]>([]);
    const renameReminderContext = JSON.stringify([removalScope, crewReviewSourceKey(estimate)]);
    const updatePhaseName = (idx: number, name: string) => {
        const currentPhases = phasesRef.current, before = currentPhases[idx];
        if (!before || before.name === name) return;
        const prior = renamedLabourReminders.find(reminder => reminder.phase === before && reminder.context === renameReminderContext);
        const uniqueSourceName = currentPhases.filter(phase => phase.name.trim() === before.name.trim()).length === 1 &&
            estimate?.estimate_lines?.some(line => suggestedStageName(line.trade_section) === before.name.trim());
        const wasWarned = phases[idx] === before && uniqueSourceName && durationDisplays[idx]?.label === "Duration unknown, needs review";
        const renamed = { ...before, name };
        setRenamedLabourReminders(reminders => {
            const retained = reminders.filter(reminder => reminder.phase !== before && reminder.context === renameReminderContext && currentPhases.includes(reminder.phase));
            return prior || wasWarned ? [...retained, { phase: renamed, context: renameReminderContext, originalName: prior?.originalName ?? before.name }] : retained;
        });
        // A queued stale edit cannot attach the reminder to a different stage at this index.
        setPhases(prev => { if (prev[idx] !== before) return prev; const next = [...prev]; next[idx] = renamed; return next; });
    };

    const [durationError, setDurationError] = useState<{ phase: Phase; message: string } | null>(null);

    const handleManualDuration = (idx: number, input: HTMLInputElement) => {
        const days = input.validity.badInput ? NaN : input.value === "" ? null : input.valueAsNumber;
        if (days !== null && (!Number.isInteger(days) || days < 1)) {
            setDurationError({ phase: phases[idx], message: "Whole days ≥1" });
            input.scrollIntoView?.({ behavior: "instant", block: "center", inline: "nearest" });
            return;
        }
        if (days !== null && days > MAX_WORKING_DAYS) {
            setDurationError({ phase: phases[idx], message: `Max ${MAX_WORKING_DAYS} days` });
            input.scrollIntoView?.({ behavior: "instant", block: "center", inline: "nearest" });
            return;
        }
        setDurationError(null);
        setPhases((prev) => { const u = [...prev]; u[idx] = { ...u[idx], manualDays: days }; return u; });
    };

    const handleSetDependency = (idx: number, val: string) => {
        const depIdx = val === "" ? -1 : parseInt(val, 10);
        if (depIdx >= 0 && wouldCreateCircularDependency(phases, idx, depIdx)) {
            toast.error(PROGRAMME_CIRCULAR_DEPENDENCY_ERROR);
            return;
        }
        setPhases((prev) => {
            const u = [...prev];
            u[idx] = { ...u[idx], dependsOn: depIdx >= 0 ? [depIdx] : [] };
            // Snap successor to start exactly when predecessor finishes
            if (depIdx >= 0 && depIdx < prev.length) {
                const pred = u[depIdx];
                const predEnd = nextOffset(pred);
                u[idx] = { ...u[idx], startOffset: predEnd,
                    ...("start_date" in u[idx] ? { start_date: toInputDate(addDays(programmeStart, predEnd)) } : {}) };
            }
            return u;
        });
    };

    const deletePhase = (idx: number) => {
        const phase = phases[idx];
        const current = () => removalScopeRef.current === removalScope && project.id === projectId &&
            saveContextRef.current === saveContext && !isPending && !manualSaveRequest.current && !regenerationRequest.current &&
            regenerationMounted.current && phasesRef.current === phases && removalContextRef.current === removalContext;
        const pending = removalUndoRef.current;
        if (pending?.before === phases && pending.after !== phases) return;
        if (!Number.isInteger(idx) || !phase || !current() || typeof window === "undefined" || typeof window.confirm !== "function") return;
        const sourceSnapshot = JSON.stringify(phases);
        const remaining = phases.filter((_, i) => i !== idx).map((p) => ({
            ...p,
            dependsOn: (p.dependsOn || []).filter((d) => d !== idx).map((d) => d > idx ? d - 1 : d),
        }));
        const trackingWarning = programmeTrackingAssociationError(proposalPhasesRef.current, remaining)
            ? "\n\nLive tracking cannot be matched after this removal. Saving the programme may be refused; review live tracking before removing this stage."
            : "";
        const name = phase.name.trim() || "Unnamed stage";
        if (!window.confirm(`Remove stage ${idx + 1}: ${name}?\n\nThis changes your editing draft, which auto-saves. Existing live tracking can save separately. Starts-after links to this stage are removed; other stage dates are kept.${trackingWarning}`)) return;
        if (!current() || JSON.stringify(phasesRef.current) !== sourceSnapshot) return;
        const snapshot = { before: phases, after: remaining, index: idx, name, context: removalContext };
        removalUndoRef.current = snapshot;
        removalFocus.current = { phases: remaining, index: -1 };
        setRemovalUndo(snapshot);
        setPhases((prev) => {
            // Preserve confirmation's queued/reused-handler guard. Undo appears only for this accepted array.
            return JSON.stringify(prev) === sourceSnapshot ? remaining : prev;
        });
    };

    const addPhase = () => {
        const maxEnd = phases.reduce(
            (m, p) => Math.max(m, nextOffset(p)), 0
        );
        setPhases((prev) => [
            ...prev,
            { name: "New Phase", calculatedDays: daysPerWeek, manualDays: daysPerWeek, manhours: 0, startOffset: maxEnd },
        ]);
    };

    const sequencePhases = () => {
        const sequenced = sequencePlannerPhases(phases, toInputDate(programmeStart), workingPattern);
        if (!sequenced) { toast.error("Check every stage's duration before sequencing. Nothing changed."); return; }
        setPhases(sequenced);
        toast.success("Phases sequenced with no gaps");
    };

    // Review-only inputs never enter Phase JSON. Applying uses the existing draft queue.
    type CrewReview = { index: number; phases: Phase[]; context: string; token: symbol; size: string; hours: string; reason: string };
    const [crewReview, setCrewReview] = useState<CrewReview | null>(null);
    const [crewAppliedReceipt, setCrewAppliedReceipt] = useState<{ scope: string; phase: Phase; sourceContext: string; stage: string; hours: number | null; size: string; productive: string; calculated: number | null; chosen: number; reason: string; shortfall: number | null } | null>(null);
    const crewSourceContext = JSON.stringify([removalContext, crewReviewSourceKey(estimate)]);
    const durationDisplays = phases.map(phase => stageDurationDisplay(phase, estimate,
        !!crewAppliedReceipt && crewAppliedReceipt.scope === removalScope && crewAppliedReceipt.phase === phase &&
        crewAppliedReceipt.sourceContext === crewSourceContext && !!crewAppliedReceipt.reason.trim() &&
        crewAppliedReceipt.chosen === phase.manualDays && phases.filter(p => p.name === phase.name).length === 1));
    const hasDurationPlaceholder = durationDisplays.some(status => status.placeholder);
    const placeholderHatch = "repeating-linear-gradient(135deg, transparent 0px, transparent 5px, rgba(0,0,0,.5) 5px, rgba(0,0,0,.5) 8px)";
    const crewReviewGuard = useRef<{ context: string; token: symbol | null }>({ context: crewSourceContext, token: null });
    useEffect(() => { crewReviewGuard.current.context = crewSourceContext; return () => { crewReviewGuard.current.token = null; }; }, [crewSourceContext]);
    const openCrewReview = () => {
        if (!phases.length) return;
        const declared = stagePlannedCrew(phases, 0, estimate), token = Symbol("crew-review");
        crewReviewGuard.current.token = token;
        setCrewReview({ index: 0, phases, context: crewSourceContext, token, size: declared.size, hours: declared.hours, reason: "" });
    };
    const changeCrewReview = (patch: Partial<Pick<CrewReview, "size" | "hours" | "reason">>) => {
        if (!crewReview) return;
        const token = Symbol("crew-review-edit"); crewReviewGuard.current.token = token;
        setCrewReview({ ...crewReview, ...patch, token });
    };
    const crewPhase = crewReview ? phases[crewReview.index] : null;
    const crewWork = crewReview ? stageCrewWork(phases, crewReview.index, estimate) : null;
    let crewResult: ReturnType<typeof deriveCrewDuration> | null = null;
    let crewRefusal = "";
    if (crewReview && crewPhase && crewWork) {
        const stale = crewReview.phases !== phases || crewReview.context !== crewSourceContext;
        const size = crewReview.size.trim() === "" ? null : Number(crewReview.size);
        const hours = crewReview.hours.trim() === "" ? null : Number(crewReview.hours);
        try {
            crewResult = deriveCrewDuration({ work: crewWork.work, crewSize: size, productiveHoursPerShift: hours,
                ...(crewPhase.manualDays != null && crewReview.reason.trim() ? { manual: { workingDays: crewPhase.manualDays, reason: crewReview.reason } } : {}) });
        } catch { crewRefusal = "Enter a whole productive crew size from 1 to 1000 and productive hours above 0 and at most 24."; }
        if (stale) crewRefusal = "The programme or priced work changed. Close this review and open it again.";
        else if (!crewWork.known) crewRefusal = crewWork.reason;
        else if (size === null || hours === null) crewRefusal = "Enter the productive crew size and that crew's productive hours per shift. Nothing is defaulted.";
        else if (crewPhase.manualDays != null && !crewReview.reason.trim()) crewRefusal = "Your manual duration wins. Enter its reason for this review before applying.";
        else if (crewResult && ((crewResult.workingDays ?? 0) > MAX_WORKING_DAYS || (crewResult.calculatedWorkingDays ?? 0) > MAX_WORKING_DAYS)) crewRefusal = `This duration exceeds the planner limit of ${MAX_WORKING_DAYS} working days. Nothing is applied.`;
        else if (crewResult?.workingDays === 0) crewRefusal = "Known effort is zero. This planner cannot retain a dated zero-length stage; Apply is unavailable, and no one-day or five-day substitute is inserted.";
    }
    let crewProposed: Phase[] | null = null;
    if (crewReview && crewPhase && crewResult && !crewRefusal && crewResult.workingDays !== null) {
        const originalSequence = sequencePlannerPhases(phases, toInputDate(programmeStart), workingPattern);
        const originalPlan = plannerDisplayPlan(toInputDate(programmeStart), phases, daysPerWeek, workingPattern, bankHolidayDivision);
        const sequencedPlan = originalSequence ? plannerDisplayPlan(toInputDate(programmeStart), originalSequence, daysPerWeek, workingPattern, bankHolidayDivision) : null;
        const dateKey = (plan: typeof originalPlan) => JSON.stringify(plan?.stages.map(stage => [stage.start_date, stage.end_date]));
        const complex = !originalPlan || !sequencedPlan || dateKey(originalPlan) !== dateKey(sequencedPlan) || phases.some((p, i) => (p.dependsOn?.length ?? 0) > 0 || originalSequence?.[i]?.startOffset !== p.startOffset);
        if (complex || !originalSequence) crewRefusal = "This programme has gaps, overlaps, dependencies or unplaceable stages. Review its sequence separately; this action will not overwrite that intent.";
        else {
            const changed = phases.map((p, i) => i === crewReview.index ? { ...p, calculatedDays: crewResult!.calculatedWorkingDays!, manualDays: p.manualDays } : p);
            crewProposed = sequencePlannerPhases(changed, toInputDate(programmeStart), workingPattern);
            if (!crewProposed || !plannerDisplayPlan(toInputDate(programmeStart), crewProposed, daysPerWeek, workingPattern, bankHolidayDivision)) crewRefusal = "The existing programme calendar cannot represent this change safely. Nothing is applied.";
        }
    }
    const crewProposedPlan = crewProposed ? plannerDisplayPlan(toInputDate(programmeStart), crewProposed, daysPerWeek, workingPattern, bankHolidayDivision) : null;
    const applyCrewReview = () => {
        if (!crewReview || !crewProposed || crewRefusal || crewReviewGuard.current.token !== crewReview.token ||
            crewReviewGuard.current.context !== crewReview.context || phasesRef.current !== crewReview.phases ||
            removalScopeRef.current !== removalScope || isPending || manualSaveRequest.current || regenerationRequest.current) return;
        crewReviewGuard.current.token = null;
        const proposed = crewProposed;
        setCrewAppliedReceipt({ scope: removalScope, phase: proposed[crewReview.index], sourceContext: crewSourceContext, stage: crewPhase!.name, hours: crewResult!.requiredManhours, size: crewReview.size, productive: crewReview.hours, calculated: crewResult!.calculatedWorkingDays, chosen: crewResult!.workingDays!, reason: crewReview.reason, shortfall: crewResult!.shortfallManhours });
        clearRemovalUndo(); setPhases(current => current === crewReview.phases ? proposed : current); setCrewReview(null);
    };
    // Cost review follows effective dated work, not a calculated duration hidden by a manual choice.
    // The shared raw-planning comparison still governs draft persistence above.
    const savedCostReviewPlan = plannerDisplayPlan(project.start_date ?? "", existingPhases, daysPerWeek, workingPattern, bankHolidayDivision);
    const effectiveCostReviewKey = (plan: NonNullable<typeof displayPlan>) => JSON.stringify({
        start: plan.start_date, finish: plan.end_date, workingDays: plan.working_days, calendarDays: plan.calendar_days,
        basis: plan.basis, pattern: plan.working_pattern ?? null, division: plan.bank_holiday_division,
        stages: plan.stages.map(stage => [stage.start_date, stage.end_date, stage.working_days]),
    });
    // Identical empty or flagged-zero planning is not a change; differing invalid planning still needs review.
    const crewCostsNeedReview = !displayPlan && !savedCostReviewPlan
        ? programmePlanningChanged(phases, existingPhases, toInputDate(programmeStart), project.start_date ?? "")
        : !displayPlan || !savedCostReviewPlan || effectiveCostReviewKey(displayPlan) !== effectiveCostReviewKey(savedCostReviewPlan);
    const crewReviewPanel = crewReview && crewPhase ? <section data-crew-duration-review className="rounded-xl border border-slate-700 bg-slate-900 p-4 space-y-3">
        <h2 className="font-semibold">Review one stage's productive crew duration</h2>
        <label className="block">Stage for crew review<select aria-label="Stage for crew review" className="block min-h-11 w-full bg-slate-950 border border-slate-600 p-2" value={crewReview.index} onChange={e => {
            const index = Number(e.target.value), declared = stagePlannedCrew(phases, index, estimate), token = Symbol("crew-review-stage");
            crewReviewGuard.current.token = token; setCrewReview({ index, phases, context: crewSourceContext, token, size: declared.size, hours: declared.hours, reason: "" });
        }}>{phases.map((p, i) => <option key={i} value={i}>{i + 1}. {p.name}</option>)}</select></label>
        <p>Current working days: <strong>{durationDisplays[crewReview.index].label ?? crewPhase.manualDays ?? crewPhase.calculatedDays}</strong>. {durationDisplays[crewReview.index].placeholder && <>Calendar placeholder span: {phaseWorkingDays(crewPhase)} working days; stored dates are unchanged. </>}{crewWork?.reason}</p>
        <div className="grid sm:grid-cols-2 gap-3">
            <label>Productive crew size<input aria-label="Productive crew size" type="number" min={1} max={1000} step={1} value={crewReview.size} onChange={e => changeCrewReview({ size: e.target.value })} className="block w-full min-h-11 bg-slate-950 border border-slate-600 p-2" /></label>
            <label>Productive hours per shift<input aria-label="Productive hours per shift" type="number" min={0} max={24} step="any" value={crewReview.hours} onChange={e => changeCrewReview({ hours: e.target.value })} className="block w-full min-h-11 bg-slate-950 border border-slate-600 p-2" /></label>
        </div>
        <p>Planned productive crew only: the minimum paid gang and costed operatives are not capacity. One crew shift per working day; no shared-crew or multi-shift availability is proved.</p>
        <p>Confirmed stage person-hours: <strong data-crew-required-hours>{crewResult?.requiredManhours ?? "Unknown"}</strong>.</p>
        <p>Crew-derived working days: <strong data-crew-calculated-days>{crewResult?.calculatedWorkingDays ?? "Unknown"}</strong>. Chosen review duration: <strong data-crew-derived-days>{crewWork?.known ? crewResult?.workingDays ?? "Unknown" : "Unknown"}</strong>.</p>
        {crewResult?.needsReview && (crewResult.shortfallManhours ?? 0) > 0 && <p role="alert" data-crew-capacity-review className="text-amber-200">The manual duration has a productive-capacity shortfall of <strong data-crew-shortfall-hours>{crewResult.shortfallManhours}</strong> person-hours. Review is required; the reasoned manual duration remains your choice.</p>}
        {crewPhase.manualDays != null && <label className="block">Manual duration reason<textarea aria-label="Manual duration reason" value={crewReview.reason} onChange={e => changeCrewReview({ reason: e.target.value })} className="block w-full min-h-11 bg-slate-950 border border-slate-600 p-2" /></label>}
        <p>Inputs and manual reason are review-only and are not persisted; reloading cannot recover the reason. Saved programmes are not rewritten on open.</p>
        {crewProposedPlan && !crewRefusal && <p>After Apply, this stage ends {crewProposedPlan.stages[crewReview.index]?.end_date}; {hasDurationPlaceholder ? <span data-crew-proposed-uncertain>{`the programme finish is not confirmed: placeholder durations remain (calendar placeholder finish ${crewProposedPlan.end_date})`}</span> : <>the programme finishes {crewProposedPlan.end_date}</>}. The existing calendar places the remaining stages.</p>}
        {crewRefusal && <p role="alert" data-crew-duration-refusal className="text-amber-200">{crewRefusal}</p>}
        <p>Only Apply changes the editing draft, which uses the existing draft autosave. It does not Save to Proposal, apply programme costs or reprice the estimate.</p>
        <div className="flex flex-wrap gap-3"><button type="button" data-crew-review-apply disabled={!!crewRefusal || !crewProposed || isPending} onClick={applyCrewReview} className="min-h-11 px-4 rounded bg-emerald-800 disabled:opacity-50">Apply to draft</button><button type="button" onClick={() => { crewReviewGuard.current.token = null; setCrewReview(null); }} className="min-h-11 px-4 rounded border border-slate-600">Close crew review</button></div>
    </section> : null;

    // ── Save / Regenerate ─────────────────────────────────────────────────
    const handleSave = () => {
        clearRemovalUndo();
        if (isPending || manualSaveRequest.current || regenerationRequest.current ||
            !regenerationMounted.current || project.id !== projectId || saveContextRef.current !== saveContext) return;
        // Cancel any pending auto-save so we don't double-fire
        if (autoSaveTimer.current) {
            clearTimeout(autoSaveTimer.current);
            autoSaveTimer.current = null;
        }
        setIsSuggestion(false);
        const request = Symbol("manual save");
        manualSaveRequest.current = request;
        startTransition(async () => {
            try {
                await saveProgramme("manual", phases, toInputDate(programmeStart));
            } finally {
                if (manualSaveRequest.current === request) manualSaveRequest.current = null;
            }
        });
    };

    const handleRegenerate = () => {
        clearRemovalUndo();
        if (isPending || regenerationRequest.current || regenerationUncertain.current ||
            !regenerationMounted.current || regenerationContextRef.current !== regenerationContext) return;
        // This replaces the programme, so the contractor's own stages are
        // never swapped for estimate sections without them saying so.
        if (phases.length > 0 && !isSuggestion && !window.confirm(
            `Replace your ${phases.length} saved ${phases.length === 1 ? "stage" : "stages"} with stages worked out from the estimate?\n\nYour stage names, lengths and order will be lost.`,
        )) return;
        const request = Symbol("regenerate");
        regenerationRequest.current = request;
        setRegenerationNotice("");
        const isCurrent = () => regenerationMounted.current && regenerationRequest.current === request &&
            regenerationContextRef.current === regenerationContext;
        startTransition(async () => {
            let attemptedSave = false;
            try {
                const serverPhases = await getEstimatePhasesAction(projectId);
                if (!isCurrent()) return;
                if (serverPhases.length > 0) {
                    const resequenced = sequenceSuggestedPhases(serverPhases, daysPerWeek, toInputDate(programmeStart), workingPattern);
                    let refreshWarning: string | undefined;
                    const saved = await serializeProgrammeWrite(async () => {
                        if (!isCurrent()) return false;
                        attemptedSave = true;
                        // This existing action resolves only after its guarded write; refusals throw.
                        const outcome = await saveProgrammePhasesAction(projectId, resequenced, expectedWorkingPattern, toInputDate(programmeStart));
                        if (knownPlannerDraft.current) knownPlannerDraft.current.record = null;
                        refreshWarning = outcome?.warning;
                        return true;
                    });
                    if (!saved) return;
                    if (!isCurrent()) {
                        if (regenerationMounted.current && regenerationProject.current === projectId) {
                            setRegenerationNotice("The earlier regeneration save completed, but the programme changed meanwhile. Your newer stages remain on screen; this does not confirm they are saved.");
                        }
                        return;
                    }
                    confirmedRegeneration.current = { phases: resequenced, programmeStart };
                    setSaveStatus({
                        state: "idle", kind: "manual", operation: null,
                        context: JSON.stringify([projectId, project.id, resequenced, toInputDate(programmeStart), workingPattern]),
                    });
                    setPhases(previous => previous === phases ? resequenced : previous);
                    setIsSuggestion(false);
                    toast.success("Programme regenerated from estimate and saved");
                    if (refreshWarning) toast.warning(refreshWarning);
                } else {
                    const regenerated = estimateSuggestedPhases(estimate, daysPerWeek, toInputDate(programmeStart), workingPattern);
                    if (regenerated.length > 0) {
                        setPhases(previous => previous === phases ? regenerated : previous);
                        toast.success("Estimate stages prepared; existing programme autosave will save them");
                    } else {
                        toast.error("No labour hours found — add labour components to the estimate first");
                    }
                }
            } catch {
                if (!regenerationMounted.current || regenerationProject.current !== projectId) return;
                if (attemptedSave) {
                    regenerationUncertain.current = true;
                    setRegenerationBlocked(true);
                }
                const message = attemptedSave
                    ? "Regeneration save was not confirmed and may already have saved. Your current stages remain on screen. Reload Programme before regenerating again."
                    : "Could not read estimate stages. Your current programme is unchanged.";
                setRegenerationNotice(message);
                toast.error(message);
            } finally {
                if (regenerationRequest.current === request) regenerationRequest.current = null;
            }
        });
    };

    const phonePhaseSummaries = displayPlan ? plannerPhonePhaseSummaries({
        phases, displayPlan, reviewStages, finalWeekMarkerSet, toneOf, durationDisplays,
    }) : [];

    // ── Render ────────────────────────────────────────────────────────────
    const printRef = useContractorPrint();
    if (!workingPattern) return <p role="alert">Check this job&apos;s saved working days before editing its programme.</p>;
    return (
        <div ref={printRef} data-contractor-print="programme" className="space-y-6">

            {/* ── Header ── */}
            <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center shrink-0">
                        <svg className="h-5 w-5 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                        </svg>
                    </div>
                    <div>
                        <h1 className="text-xl font-bold text-white">Programme</h1>
                        <p className="text-xs text-slate-400 mt-0.5">
                            {project.name}{estimate ? ` · ${estimate.version_name}` : " · No active estimate"}
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    {saveMessage && <span role="status" aria-live="polite" data-programme-save-state={currentSaveState}
                        className={currentSaveState === "saved" ? "text-xs text-emerald-400" : "text-xs text-slate-400"}>
                        {saveMessage}
                    </span>}
                    {phases.length > 1 && (
                        <button type="button" onClick={sequencePhases}
                            className="px-3 py-2 rounded-lg text-xs font-medium bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700 hover:text-white transition-colors">
                            Auto-sequence
                        </button>
                    )}
                    <button type="button" onClick={handleRegenerate} disabled={isPending || regenerationBlocked}
                        className="px-3 py-2 rounded-lg text-xs font-medium bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700 hover:text-white transition-colors disabled:opacity-50">
                        Regenerate from estimate
                    </button>
                    <button type="button" onClick={handleSave} disabled={isPending} aria-label="Save programme to proposal"
                        title="Copy this programme into the proposal. Edits are auto-saved as a draft until you press this."
                        className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#a5e8b8] text-[#10291b] disabled:opacity-50 transition-colors">
                        Save to Proposal
                    </button>
                </div>
            </div>

            {removalUndo && removalUndo.after === phases && removalUndo.context === removalContext && (
                <div data-programme-removal-undo aria-live="polite" className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                    <p className="min-w-0 flex-1 text-sm text-amber-100 break-words">
                        Removed {removalUndo.name}. Undo is another programme edit using the existing save rules.
                        Auto-save and live tracking may already have saved changes; this does not roll back a publication.
                    </p>
                    <button type="button" data-programme-undo-button onClick={undoRemoval} disabled={isPending}
                        aria-label={`Undo removal of ${removalUndo.name}`}
                        className="min-h-11 px-4 py-2 rounded-lg bg-[#a5e8b8] text-[#10291b] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-50">
                        Undo removal
                    </button>
                </div>
            )}
            {regenerationNotice && <p role="status" className="text-sm text-amber-400">{regenerationNotice}</p>}
            {trackingOverlayError && (
                <p role="status" className="text-sm text-amber-400">{trackingOverlayError}</p>
            )}

            {/* ── Programme settings (start date + working week) ── */}
            <div className="flex items-center gap-4 flex-wrap bg-slate-800/40 border border-slate-700/50 rounded-xl px-4 py-3">
                {/* Start date */}
                <div className="flex items-center gap-2.5">
                    <label
                        htmlFor={programmeStartDateInputId}
                        className="text-xs font-semibold uppercase tracking-wider text-slate-400"
                    >
                        Start date
                    </label>
                    <div className="relative">
                        <input
                            id={programmeStartDateInputId}
                            type="date"
                            className="h-8 pl-3 pr-2 text-xs border border-slate-700 rounded-lg bg-slate-900/60 text-slate-200 focus:outline-none focus:border-emerald-500/60 cursor-pointer"
                            value={toInputDate(programmeStart)}
                            onChange={(e) => handleStartDateChange(e.target.value)}
                        />
                    </div>
                    <span className="text-[10px] text-slate-400">
                        {fmtDate(programmeStart)}
                    </span>
                </div>

                <div className="h-4 border-l border-slate-700/60 hidden sm:block" />

                {/* Working week */}
                <div className="flex items-center gap-2.5">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">Working week</span>
                    <span className="text-xs text-slate-300" data-planner-saved-working-days>
                        {workingPattern?.weekdays.map(day => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day]).join(", ")}
                    </span>
                    <span className="text-xs text-slate-400">Change working days in the timing editor above, save, then reopen this planner.</span>
                </div>
            </div>

            {pastStartWarning && <p role="note" className="text-xs text-amber-300" data-planner-past-start>{pastStartWarning}</p>}
            {displayPlan && <p className="text-xs text-slate-400" data-planner-calendar-basis>{programmeBasisNote(displayPlan)}</p>}
            {phases.length > 0 && <button type="button" data-crew-review-open onClick={openCrewReview} className="min-h-11 px-4 py-2 rounded-lg border border-slate-600 text-left">Review stage crew duration</button>}
            {crewReviewPanel}
            {durationDisplays.map((status, index) => status.manualNote && <p key={index} className="text-sm text-amber-200"><strong>{phases[index].name}: </strong><span data-planner-manual-basis={index}>{status.manualNote}</span></p>)}
            {renamedLabourReminders.map((reminder, key) => {
                const index = phases.indexOf(reminder.phase);
                if (index < 0 || reminder.context !== renameReminderContext || durationDisplays[index]?.label === "Duration unknown, needs review") return null;
                return <p key={key} role="status" className="text-sm text-amber-200"><strong>Stage {index + 1}: {reminder.phase.name}. </strong><span data-planner-partial-labour-warning={index}>Labour basis needed review before rename; unchanged priced-work source. This reminder is only for this view.</span></p>;
            })}
            {crewAppliedReceipt?.scope === removalScope && <section data-crew-applied-receipt className="rounded-xl border border-slate-700 p-4 text-sm space-y-2">
                <p>Last explicit crew review result: {crewAppliedReceipt.stage}. Confirmed hours {crewAppliedReceipt.hours ?? "Unknown"}; productive crew {crewAppliedReceipt.size} × {crewAppliedReceipt.productive} hours per shift; crew-derived {crewAppliedReceipt.calculated ?? "Unknown"} days; chosen {crewAppliedReceipt.chosen} days.</p>
                {crewAppliedReceipt.reason && <p>Manual reason: <span data-crew-applied-reason>{crewAppliedReceipt.reason}</span></p>}
                {(crewAppliedReceipt.shortfall ?? 0) > 0 && <p>Capacity shortfall at that review: {crewAppliedReceipt.shortfall} person-hours.</p>}
                <p>This basis and reason are review-local, not saved with the programme. Reloading loses this receipt; later edits may change the draft.</p>
                <button type="button" className="min-h-11 px-3 border border-slate-600 rounded" onClick={() => setCrewAppliedReceipt(null)}>Close review receipt</button>
            </section>}
            {crewCostsNeedReview && <p role="status" data-crew-cost-review className="text-sm text-amber-200">This draft differs from the saved proposal programme. Review programme-cost results before using them. No costs have been recalculated.</p>}
            {/* ── Summary strip ── */}
            {phases.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                        { label: "Duration", value: hasDurationPlaceholder ? "Duration not confirmed" : displayPlan?.duration_label ?? `${totalDays}d`, sub: hasDurationPlaceholder ? `Calendar placeholder span: ${displayPlan?.duration_label ?? `${totalDays}d`}; stored dates unchanged` : displayPlan ? `${displayPlan.working_days} working days / ${displayPlan.calendar_days} calendar days` : `${totalWeeks} calendar weeks` },
                        { label: "Start",       value: fmtDateFull(displayedStart), sub: displayPlan ? "First working day" : "Monday WC" },
                        { label: "Completion",  value: fmtDateFull(projectEnd), sub: "Estimated" },
                        {
                            label: "Labour hours",
                            value: totalManhours > 0 ? `${Math.round(totalManhours)}h` : "—",
                            sub: totalManhours > 0 ? `${personDaysOfLabour} person-days of labour` : "No labour hours",
                            subTitle:
                                totalManhours > 0
                                    ? "Total labour hours divided by this job's productive hours per day — one person's effort, not how long the programme runs with your crew."
                                    : undefined,
                        },
                    ].map(({ label, value, sub, subTitle }) => (
                        <div key={label} className="bg-slate-800/50 border border-slate-700/50 rounded-xl px-4 py-3">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">{label}</p>
                            <p className="text-base font-bold text-white">{value}</p>
                            <p {...(label === "Completion" && hasDurationPlaceholder ? { "data-planner-finish-uncertain": true } : {})} className="text-[10px] text-slate-400 mt-0.5" title={subTitle}>{label === "Completion" && hasDurationPlaceholder ? "Finish not confirmed: programme includes placeholder durations" : sub}</p>
                        </div>
                    ))}
                </div>
            )}

            {/* ── Drag hint ── */}
            {phases.length > 0 && (
                <div className="hidden lg:flex items-center gap-4 text-xs text-slate-400 flex-wrap">
                    <span>Drag bar to move · Drag right edge to resize · Snaps to week</span>
                    {weekHeaders[0].weeks > 1 && (
                        <span>Grid columns group up to {weekHeaders[0].weeks} calendar weeks; the last column may be shorter. Moving a bar or changing its length still snaps to weeks.</span>
                    )}
                    {tonesInUse.size > 1 && (
                        <span data-planner-legend className="flex items-center gap-3">
                            {TONE_ORDER.filter(tone => tonesInUse.has(tone)).map(tone => (
                                <span key={tone} className="flex items-center gap-1.5">
                                    <span className={`h-2 w-2 rounded-full ${ACTIVITY_TONES[tone].dot}`} />
                                    {ACTIVITY_TONES[tone].label}
                                </span>
                            ))}
                        </span>
                    )}
                    {finalWeekMarkerSet.size > 0 && <span className="text-yellow-500/80">★ Finishing in the final week</span>}
                    {phases.some((p) => (p.dependsOn || []).length > 0) && (
                        <span className="text-amber-500/70">⟶ Dependencies shown</span>
                    )}
                </div>
            )}

            {/* ── A starting point that is not yet the programme ── */}
            {isSuggestion && phases.length > 0 && (
                <p role="note" data-planner-suggestion className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
                    These stages are a starting point taken from your estimate. They are not saved, and your proposal does not
                    use them, until you change one or press Save to Proposal.
                </p>
            )}

            {/* ── Stages with no length: the dated plan leaves them out until they are checked ── */}
            {reviewStages.length > 0 && (
                <p role="alert" data-planner-review-notice className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
                    {reviewStages.length === 1 ? "1 stage has" : `${reviewStages.length} stages have`} no working days
                    ({reviewStages.map(index => phases[index].name || `Stage ${index + 1}`).join(", ")}). The estimate
                    did not provide a usable labour quantity or hours for these stages. Check the estimate inputs and set the days, or remove the stage, before the dated programme
                    can include {reviewStages.length === 1 ? "it" : "them"}.
                </p>
            )}

            {/* ── Empty state ── */}
            {phases.length === 0 && (
                <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl px-5 py-16 text-center">
                    <div className="flex flex-col items-center gap-3">
                        <div className="h-12 w-12 rounded-xl bg-slate-700/50 flex items-center justify-center">
                            <svg className="h-6 w-6 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                            </svg>
                        </div>
                        <p className="text-sm font-medium text-slate-300">No programme phases yet</p>
                        <p className="text-xs text-slate-400 max-w-xs">
                            {estimate
                                ? "Add labour hours to the estimate’s labour components, then click Regenerate."
                                : "Set an estimate as active to auto-generate the programme."}
                        </p>
                        <button type="button" onClick={addPhase}
                            className="mt-2 px-4 py-2 rounded-lg text-sm font-medium bg-[#a5e8b8] border border-emerald-500/30 text-[#10291b] transition-colors">
                            + Add phase manually
                        </button>
                    </div>
                </div>
            )}

            {/* ── Gantt ── */}
            {phases.length > 0 && (
                // Desktop (lg+): a long programme scrolls inside the card under a fixed header, and the
                // stage columns stay in view while the timeline scrolls sideways. Below lg, stages edit
                // here without the chart; each editor contains its canonical phone summary.
                <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl lg:overflow-x-auto lg:max-h-[75vh]">
                    <div data-planner-editing-table-scroll className={`overflow-x-auto lg:overflow-x-visible ${phoneEditor.editorScroll}`}>
                    {/* Column headers */}
                    <div data-contractor-print-controls className={`flex min-w-[460px] lg:min-w-[900px] border-b border-slate-700/50 bg-slate-900/40 lg:sticky lg:top-0 lg:z-40 lg:bg-slate-900 ${phoneEditor.columnHeader}`}>
                        <div className="flex shrink-0 w-full lg:w-auto lg:sticky lg:left-0 lg:z-10 lg:bg-slate-900">
                            <div className="w-[216px] lg:w-[264px] shrink-0 border-r border-slate-700/50 px-3 py-2.5">
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">Phase / Trade</span>
                            </div>
                            <div className="w-14 shrink-0 border-r border-slate-700/50 text-center py-2 leading-tight">
                                <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-300">Calc</span>
                                <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-300">days</span>
                            </div>
                            <div className="w-20 shrink-0 border-r border-slate-700/50 text-center py-2 leading-tight">
                                <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-300">Working</span>
                                <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-300">days</span>
                            </div>
                            <div className="w-[108px] shrink-0 border-r border-slate-700/50 text-center py-2.5">
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">Starts After</span>
                            </div>
                        </div>
                        <div className="hidden lg:flex flex-1">
                            {weekHeaders.map(wk => (
                                <div key={wk.weekIndex} data-planner-week-start={wk.weekIndex + 1} data-planner-week-span={wk.weeks}
                                    title={wk.range} aria-label={wk.range}
                                    className="shrink-0 min-w-0 text-center py-1.5 border-r border-slate-700/20 last:border-0" style={{ width: `${wk.weeks / totalWeeks * 100}%` }}>
                                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-200 leading-tight truncate">{wk.label}</div>
                                    <div className="text-[11px] text-slate-300 leading-tight truncate hidden md:block">{wk.date}</div>
                                    {wk.weeks === 1 && <div className="grid grid-cols-7 mt-1" aria-label="Calendar days Monday to Sunday">
                                        {[1, 2, 3, 4, 5, 6, 0].map(day => <span key={day} data-planner-calendar-day={day}
                                            data-working-day={workingPattern?.weekdays.includes(day) ? "true" : "false"}
                                            className={workingPattern?.weekdays.includes(day) ? "text-[10px] text-slate-300" : "text-[10px] text-slate-500"}
                                        >{["S", "M", "T", "W", "T", "F", "S"][day]}</span>)}
                                    </div>}
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Body */}
                    <div className={`flex min-w-[460px] lg:min-w-[900px] ${phoneEditor.editorBody}`}>

                        {/* Left panel */}
                        <div className="shrink-0 w-full lg:w-auto border-slate-700/50 lg:border-r lg:sticky lg:left-0 lg:z-30 lg:bg-slate-900">
                            {phases.map((phase, idx) => {
                                const workingDur = phase.manualDays ?? phase.calculatedDays;
                                const calculatedDays = phase.manhours > 0 ? phase.calculatedDays : null;
                                const showDurationWarning = workingDur > 120;
                                const calDur     = toCalendarDays(workingDur, daysPerWeek);
                                const displayStage = displayPlan?.stages[idx];
                                const phaseStart = displayStage ? new Date(displayStage.start_date + "T00:00:00") : addDays(programmeStart, phase.startOffset);
                                const phaseEnd   = displayStage ? new Date(displayStage.end_date + "T00:00:00") : addDays(programmeStart, phase.startOffset + calDur);
                                const isFinalWeek = finalWeekMarkerSet.has(idx);
                                const tone       = toneOf(phase, idx);
                                const predIdx    = phase.dependsOn?.[0];

                                return (
                                    <div key={idx} className={`flex border-b border-slate-700/30 last:border-0 hover:bg-slate-700/10 transition-colors ${phoneEditor.editorRow}`} style={{ height: ROW_H }}>

                                        {/* Name + dates */}
                                        <div data-contractor-print-stage-name-editor className={`w-[216px] lg:w-[264px] px-3 flex flex-col justify-center border-r border-slate-700/30 ${phoneEditor.identityField}`}>
                                            <span className="lg:hidden mb-1 text-xs text-slate-300" aria-hidden="true">Phase / trade</span>
                                            <div className="flex items-center gap-1.5">
                                                <div className={`w-2 h-2 rounded-full shrink-0 ${tone.dot}${isFinalWeek ? " ring-1 ring-offset-1 ring-offset-slate-900 ring-yellow-400" : ""}`} />
                                                <div className={`flex-1 min-w-0 ${phoneEditor.nameSlot}`} data-planner-name-slot>
                                                    <input
                                                        aria-label={`Stage ${idx + 1} name`}
                                                        className={`w-full min-w-0 h-11 font-medium text-base text-slate-100 bg-transparent border-b border-transparent hover:border-slate-600 focus:border-slate-500 outline-none truncate ${phoneEditor.nameInput}`}
                                                        value={phase.name}
                                                        onChange={(e) => updatePhaseName(idx, e.target.value)}
                                                    />
                                                    <span className={phoneEditor.namePreview} data-planner-closed-name aria-hidden="true">{phase.name}</span>
                                                </div>
                                                <button type="button" onClick={() => deletePhase(idx)}
                                                    data-planner-remove-stage={idx} aria-label={`Remove stage ${idx + 1}: ${phase.name || "Unnamed stage"}`}
                                                    className="shrink-0 w-11 h-11 inline-flex items-center justify-center rounded text-slate-400 hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 transition-colors text-lg leading-none" title="Remove phase">
                                                    ×
                                                </button>
                                            </div>
                                            <div className="hidden lg:flex text-[10px] tabular-nums text-slate-300 pl-[14px] mt-0.5 items-center gap-1.5">
                                                <time dateTime={displayStage?.start_date ?? toInputDate(phaseStart)}>{fmtDate(phaseStart)}</time>
                                                <span aria-hidden="true">–</span>
                                                <time dateTime={displayStage?.end_date ?? toInputDate(phaseEnd)}>{fmtDate(phaseEnd)}</time>
                                                {phase.manhours > 0 && <span>· {Math.round(phase.manhours)}h</span>}
                                                {isFinalWeek && <span className="text-yellow-500">★</span>}
                                                {reviewStages.includes(idx) && <span data-planner-review-flag className="text-amber-400 font-semibold">Check days</span>}
                                            </div>
                                        </div>

                                        {phonePhaseSummaries[idx]}

                                        {/* Calc days (working): only a length worked out from the stage's own labour hours is a calculation */}
                                        <div data-planner-calculated={idx} className={`w-14 flex items-center justify-center border-r border-slate-700/30 text-xs text-slate-400 ${phoneEditor.calculatedField}`}
                                            title={calculatedDays === null ? "No recorded labour hours for a calculation" : undefined}>
                                            <span className="lg:hidden text-xs text-slate-300">Calculated days</span>
                                            {durationDisplays[idx].label ? <span data-planner-duration-status={idx} className="whitespace-normal text-center">{durationDisplays[idx].label}</span> : calculatedDays === null ? "—" : `${calculatedDays}d`}
                                        </div>

                                        {/* Manual override (working days) */}
                                        <div className={`w-20 flex flex-col items-center justify-center border-r border-slate-700/30 ${phoneEditor.manualField}`}>
                                            <span className="lg:hidden mb-1 text-xs text-slate-300" aria-hidden="true">Working days</span>
                                            <input
                                                type="number"
                                                aria-label={`Working days for stage ${idx + 1}: ${phase.name || "Unnamed stage"}`}
                                                min={1}
                                                max={MAX_WORKING_DAYS}
                                                aria-invalid={durationError?.phase === phase || undefined}
                                                aria-describedby={durationError?.phase === phase || showDurationWarning
                                                    ? `phase-duration-feedback-${idx}` : undefined}
                                                className="w-12 h-11 px-1 text-center text-base border border-slate-700 rounded bg-slate-900/50 text-slate-100 focus:outline-none focus:border-emerald-500/50"
                                                value={phase.manualDays ?? ""}
                                                onChange={(e) => handleManualDuration(idx, e.currentTarget)}
                                                onBlur={() => setDurationError(null)}
                                                placeholder={durationDisplays[idx].label ? "—" : workingDur > 0 ? String(workingDur) : "—"}
                                                title={durationDisplays[idx].label ? `${durationDisplays[idx].label}. ${durationDisplays[idx].manualNote ?? (durationDisplays[idx].placeholder ? "Calendar placeholder only; not a proved working duration." : "Known zero labour effort; stored stage data unchanged.")}` : calculatedDays === null && phase.manualDays == null && workingDur > 0 ? "Duration from the saved programme" : undefined}
                                            />
                                            {durationError?.phase === phase ? (
                                                <span id={`phase-duration-feedback-${idx}`} role="alert" className="whitespace-normal break-words text-sm leading-5 text-red-300">
                                                    {durationError.message}
                                                </span>
                                            ) : showDurationWarning && (
                                                <span id={`phase-duration-feedback-${idx}`} className="whitespace-normal break-words text-sm leading-5 text-amber-300">
                                                    Over 120 days
                                                </span>
                                            )}
                                        </div>

                                        {/* Starts After */}
                                        <div className={`w-[108px] flex items-center justify-center border-r border-slate-700/30 px-1.5 ${phoneEditor.dependencyField}`}>
                                            <span className="lg:hidden text-xs text-slate-300" aria-hidden="true">Starts after</span>
                                            <select
                                                aria-label={`Starts after for stage ${idx + 1}: ${phase.name || "Unnamed stage"}`}
                                                className="w-full h-11 px-1 text-base border border-slate-700 rounded bg-slate-900/50 text-slate-300 focus:outline-none focus:border-emerald-500/50"
                                                value={predIdx !== undefined && predIdx >= 0 ? predIdx : ""}
                                                onChange={(e) => handleSetDependency(idx, e.target.value)}
                                            >
                                                <option value="">None</option>
                                                {phases.map((p, i) =>
                                                    i !== idx ? (
                                                        <option key={i} value={i}>
                                                            {i + 1}. {p.name}
                                                        </option>
                                                    ) : null
                                                )}
                                            </select>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        {/* ── Gantt track ── */}
                        <div
                            ref={ganttRef} data-contractor-print-controls
                            className={`hidden lg:block flex-1 relative overflow-hidden select-none${isDragging ? " cursor-grabbing" : ""}`}
                            style={{ height: totalHeight }}
                        >
                            {/* Alternating row stripes */}
                            {phases.map((_, idx) => (
                                <div key={idx}
                                    className={`absolute left-0 right-0 border-b border-slate-700/30${idx % 2 === 1 ? " bg-slate-900/20" : ""}`}
                                    style={{ top: idx * ROW_H, height: ROW_H }}
                                />
                            ))}

                            {/* Vertical week grid lines */}
                            {weekHeaders.map(wk => (
                                <div key={wk.weekIndex} data-planner-grid-week={wk.weekIndex + 1}
                                    className="absolute top-0 bottom-0 border-l border-slate-700/20"
                                    style={{ left: `${(wk.weekIndex / totalWeeks) * 100}%` }}
                                />
                            ))}

                            {/* SVG dependency arrows */}
                            {phases.some((p) => (p.dependsOn || []).length > 0) && (
                                <svg className="absolute inset-0 pointer-events-none"
                                    viewBox={`0 0 1000 ${totalHeight}`}
                                    preserveAspectRatio="none"
                                    style={{ width: "100%", height: "100%" }}>
                                    <defs>
                                        <marker id="dep-arrow" markerWidth="7" markerHeight="7"
                                            refX="6" refY="3.5" orient="auto" markerUnits="userSpaceOnUse">
                                            <path d="M 0 1 L 6 3.5 L 0 6 Z" fill="#f59e0b" opacity="0.85" />
                                        </marker>
                                    </defs>
                                    {phases.map((phase, sIdx) =>
                                        (phase.dependsOn || []).map((pIdx) => {
                                            if (pIdx < 0 || pIdx >= phases.length || pIdx === sIdx) return null;
                                            const predSpan = barSpans[pIdx];
                                            const x1 = ((predSpan.startOffset + predSpan.calendarDays) / axisDays) * 1000;
                                            const y1 = (pIdx + 0.5) * ROW_H;
                                            const x2 = (barSpans[sIdx].startOffset / axisDays) * 1000;
                                            const y2 = (sIdx + 0.5) * ROW_H;
                                            const cx = (x1 + x2) / 2;
                                            return (
                                                <path key={`${pIdx}-${sIdx}`}
                                                    d={`M ${x1} ${y1} C ${cx} ${y1} ${cx} ${y2} ${x2} ${y2}`}
                                                    stroke="#f59e0b" strokeWidth="1.5" fill="none"
                                                    opacity="0.7" strokeDasharray="4 3"
                                                    markerEnd="url(#dep-arrow)"
                                                />
                                            );
                                        })
                                    )}
                                </svg>
                            )}

                            {/* Phase bars */}
                            {phases.map((phase, idx) => {
                                const workingDur  = phase.manualDays ?? phase.calculatedDays;
                                const barLeftPct  = (barSpans[idx].startOffset / axisDays) * 100;
                                const barWidthPct = (barSpans[idx].calendarDays / axisDays) * 100;
                                const tone        = toneOf(phase, idx);
                                const isFinalWeek  = finalWeekMarkerSet.has(idx);
                                const isActive    = isDragging && dragStateRef.current?.phaseIndex === idx;

                                return (
                                    <div key={idx}
                                        className={`absolute flex items-center${isActive ? " cursor-grabbing z-20" : " cursor-grab z-10"}`}
                                        style={{
                                            top: idx * ROW_H + BAR_PAD,
                                            height: BAR_H,
                                            left: `${barLeftPct}%`,
                                            width: `${barWidthPct}%`,
                                        }}
                                        onMouseDown={(e) => handleBarMouseDown(e, idx, "move")}
                                    >
                                        <div data-planner-duration={idx} data-planner-placeholder={durationDisplays[idx].placeholder || undefined} aria-label={durationDisplays[idx].label ? `${phase.name}: ${durationDisplays[idx].label}${durationDisplays[idx].placeholder ? "; calendar placeholder, stored dates retained" : ""}` : undefined} style={durationDisplays[idx].placeholder ? { backgroundImage: placeholderHatch } : undefined} className={[
                                            "relative h-full w-full min-w-0 rounded-md overflow-hidden",
                                            tone.bar,
                                            isFinalWeek ? "ring-2 ring-yellow-400 ring-offset-1 ring-offset-slate-900" : "",
                                            isActive ? "opacity-80 shadow-xl" : "opacity-90 hover:opacity-100 shadow-sm",
                                        ].join(" ")}>
                                            {/* % complete overlay */}
                                            {(phase.pct_complete ?? 0) > 0 && (
                                                <div
                                                    className={`absolute bottom-0 left-0 h-1.5 rounded-b-md ${tone.progress}`}
                                                    style={{ width: `${phase.pct_complete}%` }}
                                                />
                                            )}
                                            <span className="absolute inset-0 flex items-center pl-2 pr-4 text-[10px] font-semibold truncate select-none pointer-events-none">
                                                {durationDisplays[idx].placeholder ? `${durationDisplays[idx].label?.startsWith("0 ") ? "0d • placeholder" : "Placeholder"}${(phase.pct_complete ?? 0) > 0 ? ` • ${phase.pct_complete}%` : ""}` : (phase.pct_complete ?? 0) > 0 ? `${phase.pct_complete}%` : `${workingDur}d`}
                                            </span>
                                        </div>
                                        {/* Interaction area and start tick never stretch the duration fill. */}
                                        <div data-planner-start-marker={idx} aria-hidden="true"
                                            className={`absolute left-0 top-0 bottom-0 border-l pointer-events-none ${tone.tick}`} />
                                        <div data-planner-move-target={idx}
                                            className="absolute inset-0 z-10"
                                            style={{ minWidth: 24 }}
                                            title={durationDisplays[idx].placeholder ? `${phase.name}: ${durationDisplays[idx].label}. Calendar placeholder only; stored dates retained.` : `${phase.name}: ${workingDur} working days. Drag to move; this target is not extra duration.`}
                                        />
                                        <div data-planner-resize-target={idx}
                                            className="absolute right-0 top-0 bottom-0 z-20 w-3 cursor-ew-resize flex items-center justify-center gap-px hover:outline hover:outline-1 hover:outline-slate-300 rounded-r-md"
                                            title={`Resize ${phase.name}; grip width is not duration`}
                                            onMouseDown={(e) => {
                                                e.stopPropagation();
                                                handleBarMouseDown(e as unknown as React.MouseEvent, idx, "resize");
                                            }}
                                        >
                                            <div className={`w-px h-3 rounded-full ${tone.grip}`} />
                                            <div className={`w-px h-3 rounded-full ${tone.grip}`} />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                    </div>
                </div>
            )}

            {/* ── Add Phase / Note ── */}
            {phases.length > 0 && (
                <div className="flex items-center justify-between flex-wrap gap-3">
                    <button type="button" onClick={addPhase}
                        className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-800/50 border border-dashed border-slate-600 text-slate-400 hover:border-slate-500 hover:text-slate-200 hover:bg-slate-700/50 transition-colors">
                        + Add Phase
                    </button>
                    <div className="flex items-center gap-3">
                        <p className="text-[11px] text-slate-400">
                            Days are working days ({daysPerWeek} per week). The coloured bar shows calendar time. Drag the bar to move it or the handle on its right to change its length. Marks and handles do not add days. ★ marks stages finishing in the final week.
                        </p>
                        <button
                            type="button"
                            onClick={() => setShowLiveTracking(v => !v)}
                            className={`px-4 py-2 rounded-lg text-sm font-semibold border transition-colors ${showLiveTracking ? "bg-emerald-600/20 border-emerald-500/40 text-emerald-400" : "bg-slate-800/50 border-slate-600 text-slate-400 hover:text-slate-200 hover:border-slate-500"}`}
                        >
                            {showLiveTracking ? "▲ Hide Live Tracking" : "▼ Live Tracking"}
                        </button>
                    </div>
                </div>
            )}

            {phases.length > 0 && (
                <details className="hidden lg:block" data-planner-full-names>
                    <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-slate-100 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">Full stage names</summary>
                    <ol className="list-decimal pl-6 space-y-2 text-sm text-slate-200">
                        {phases.map((phase, idx) => <li key={idx} className="min-w-0 break-words">{phase.name}</li>)}
                    </ol>
                </details>
            )}

            {/* ── Live Tracking Panel (Sprint 31) ── */}
            {showLiveTracking && phases.length > 0 && (
                <LiveTrackingPanel
                    phases={phases}
                    durationDisplays={durationDisplays}
                    displayPlan={displayPlan}
                    programmeStart={programmeStart}
                    daysPerWeek={daysPerWeek}
                    projectId={projectId}
                    project={project}
                    onPhasesChange={setPhases}
                />
            )}
        </div>
    );
}

// ─── Per-editor phone summaries (same canonical dates; chart is lg+ only) ───
function plannerPhonePhaseSummaries({
    phases,
    displayPlan,
    reviewStages,
    finalWeekMarkerSet,
    toneOf,
    durationDisplays,
}: {
    phases: Phase[];
    durationDisplays: StageDurationDisplay[];
    displayPlan: NonNullable<ReturnType<typeof plannerDisplayPlan>>;
    reviewStages: number[];
    finalWeekMarkerSet: Set<number>;
    toneOf: (phase: Phase, index: number) => (typeof ACTIVITY_TONES)[ActivityTone];
}) {
    // Position bars use the same saved stage dates as the text, against the whole programme span.
    const DAY_MS = 86_400_000;
    const stageTimes = displayPlan.stages.map(stage => ({
        start: new Date(stage.start_date + "T00:00:00").getTime(),
        end: new Date(stage.end_date + "T00:00:00").getTime() + DAY_MS,
    }));
    const spanStart = Math.min(...stageTimes.map(t => t.start));
    const spanMs = Math.max(...stageTimes.map(t => t.end)) - spanStart;
    // Labels describe the existing whole-programme scale; bar positions are unchanged.
    const scaleStartDate = displayPlan.stages.reduce((date, stage) => stage.start_date < date ? stage.start_date : date, displayPlan.stages[0]?.start_date ?? "");
    const scaleEndDate = displayPlan.stages.reduce((date, stage) => stage.end_date > date ? stage.end_date : date, displayPlan.stages[0]?.end_date ?? "");
    return phases.map((phase, idx) => {
        const stage = displayPlan.stages[idx];
        if (!stage) return null;
        const tone = toneOf(phase, idx);
        const start = new Date(stage.start_date + "T00:00:00");
        const end = new Date(stage.end_date + "T00:00:00");
        const pattern = displayPlan.basis === "job_working_days" ? displayPlan.working_pattern : undefined;
        const time = stageTimes[idx];
        const left = spanMs > 0 ? ((time.start - spanStart) / spanMs) * 100 : 0;
        const width = spanMs > 0 ? Math.min(Math.max(((time.end - time.start) / spanMs) * 100, 2), 100 - left) : 100;
        return (
            <div key={idx} data-planner-phone-phase={idx} className="col-span-2 lg:hidden min-w-0 rounded-lg border border-slate-700/40 bg-slate-900/60 px-3 py-2.5">
                <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2 min-w-0">
                        <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${tone.dot}`} aria-hidden="true" />
                        <span className="text-sm font-semibold text-slate-100 break-words">{phase.name}</span>
                        {finalWeekMarkerSet.has(idx) && <span className="text-yellow-500 text-xs" aria-hidden="true">★</span>}
                        {reviewStages.includes(idx) && (
                            <span data-planner-review-flag className="text-amber-400 text-xs font-semibold">Check days</span>
                        )}
                    </div>
                    <span className="text-xs text-slate-300 shrink-0 text-right" data-planner-phone-phase-duration>
                        {durationDisplays[idx].label ?? formatWorkingDuration(stage.working_days, pattern)}
                    </span>
                </div>
                <p className="mt-1 text-xs text-slate-400 pl-4" data-planner-phone-phase-dates>
                    {durationDisplays[idx].placeholder && "Placeholder dates: "}{fmtPhoneDate(start)} – {fmtPhoneDate(end)}
                    {phase.manhours > 0 && <span> · {Math.round(phase.manhours)} labour {Math.round(phase.manhours) === 1 ? "hour" : "hours"}</span>}
                </p>
                <div className="relative mt-2 ml-4 h-1.5 rounded-full bg-slate-700/50" aria-hidden="true" data-planner-phone-phase-span>
                    <div className={`absolute inset-y-0 rounded-full ${tone.dot}`} style={{ left: `${left}%`, width: `${width}%`, ...(durationDisplays[idx].placeholder ? { backgroundImage: "repeating-linear-gradient(135deg, transparent 0px, transparent 4px, rgba(0,0,0,.5) 4px, rgba(0,0,0,.5) 7px)" } : {}) }} />
                </div>
                <dl aria-label="Whole programme bar scale" data-planner-phone-span-labels className="mt-1 ml-4 grid grid-cols-2 gap-2 text-xs text-slate-300">
                    <div className="min-w-0"><dt>Scale start</dt><dd className="break-words" data-planner-phone-span-start={scaleStartDate}>{fmtPhoneDate(new Date(scaleStartDate + "T00:00:00"))}</dd></div>
                    <div className="min-w-0 text-right"><dt>Scale end</dt><dd className="break-words" data-planner-phone-span-end={scaleEndDate}>{fmtPhoneDate(new Date(scaleEndDate + "T00:00:00"))}</dd></div>
                </dl>
            </div>
        );
    });
}

// ─── Live Tracking Panel ──────────────────────────────────────────────────────
function LiveTrackingPanel({
    phases, displayPlan, durationDisplays, programmeStart, daysPerWeek, projectId, project, onPhasesChange,
}: {
    phases: Phase[];
    displayPlan: ReturnType<typeof plannerDisplayPlan>;
    durationDisplays: StageDurationDisplay[];
    programmeStart: Date;
    daysPerWeek: number;
    projectId: string;
    project: Props["project"];
    onPhasesChange: (phases: Phase[]) => void;
}) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const overallPct = phases.length > 0
        ? Math.round(phases.reduce((s, p) => s + (p.pct_complete ?? 0), 0) / phases.length)
        : 0;
    const reviewStages = plannerReviewStageIndexes(phases);
    const complete = phases.filter(p => (p.pct_complete ?? 0) === 100).length;
    const inProgress = phases.filter(p => (p.pct_complete ?? 0) > 0 && (p.pct_complete ?? 0) < 100).length;
    // The chart and tracking share the saved calendar and inclusive finish.
    const plannedDates = phases.map((phase, index) => {
        const stage = displayPlan?.stages[index];
        if (stage) return { start: new Date(stage.start_date + "T00:00:00"), end: new Date(stage.end_date + "T00:00:00") };
        const calDur = toCalendarDays(phase.manualDays ?? phase.calculatedDays, daysPerWeek);
        const plannedStart = new Date(programmeStart);
        plannedStart.setDate(plannedStart.getDate() + phase.startOffset);
        const plannedEnd = new Date(plannedStart);
        plannedEnd.setDate(plannedEnd.getDate() + calDur);
        return { start: plannedStart, end: plannedEnd };
    });
    const delayed = phases.filter((p, index) => {
        const plannedEnd = displayPlan ? plannedDates[index].end : new Date(programmeStart);
        if (!displayPlan) {
            const calDur = toCalendarDays(p.manualDays ?? p.calculatedDays, daysPerWeek);
            plannedEnd.setDate(plannedEnd.getDate() + p.startOffset + calDur);
        }
        return plannedEnd < today && (p.pct_complete ?? 0) < 100;
    }).length;

    const handlePctChange = (idx: number, pct: number) => {
        onPhasesChange(phases.map((p, i) => i === idx ? { ...p, pct_complete: pct } : p));
    };
    const handleActualDate = (idx: number, field: "actual_start_date" | "actual_finish_date", val: string) => {
        onPhasesChange(phases.map((p, i) => i === idx ? { ...p, [field]: val || undefined } : p));
    };

    return (
        <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl overflow-hidden">
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-700/50">
                <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                    <div>
                        <h2 className="text-sm font-semibold text-white">Live Programme Tracking</h2>
                        <p className="text-xs text-slate-400 mt-0.5">Update % complete and actual dates — saves automatically with the Gantt</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                        <div className="text-right">
                            <p className="text-[11px] text-slate-400 uppercase tracking-wider">Overall</p>
                            <p className={`text-xl font-bold ${overallPct === 100 ? "text-emerald-400" : overallPct > 0 ? "text-blue-400" : "text-slate-400"}`}>{overallPct}%</p>
                        </div>
                        <div className="text-right">
                            <p className="text-[11px] text-slate-400 uppercase tracking-wider">Complete</p>
                            <p className="text-xl font-bold text-emerald-400">{complete}</p>
                        </div>
                        {inProgress > 0 && (
                            <div className="text-right">
                                <p className="text-[11px] text-slate-400 uppercase tracking-wider">In Progress</p>
                                <p className="text-xl font-bold text-blue-400">{inProgress}</p>
                            </div>
                        )}
                        {delayed > 0 && (
                            <div className="text-right">
                                <p className="text-[11px] text-slate-400 uppercase tracking-wider">Delayed</p>
                                <p className="text-xl font-bold text-red-400">{delayed}</p>
                            </div>
                        )}
                    </div>
                </div>
                {/* Overall progress bar */}
                <div className="mt-3 h-2 bg-slate-700/50 rounded-full overflow-hidden">
                    <div
                        className={`h-full rounded-full transition-all duration-300 ${overallPct === 100 ? "bg-emerald-500" : "bg-blue-500"}`}
                        style={{ width: `${overallPct}%` }}
                    />
                </div>
            </div>

            {/* Phase table: scrolls sideways inside the card on a narrow screen */}
            <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
                <thead>
                    <tr className="border-b border-slate-700/50">
                        {["Phase", "Planned Dates", "% Complete", "Actual Start", "Actual Finish", "Status"].map(h => (
                            <th key={h} className={`px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400 ${h === "% Complete" ? "text-center" : "text-left"}`}>{h}</th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {phases.map((phase, idx) => {
                        const { start: plannedStart, end: plannedEnd } = plannedDates[idx];
                        const pct = phase.pct_complete ?? 0;
                        const isDelayed = plannedEnd < today && pct < 100;
                        const isComplete = pct === 100;
                        const isInProgress = pct > 0 && pct < 100;
                        const notStarted = pct === 0;

                        const statusLabel = isComplete ? "Complete" : isDelayed ? "Delayed" : isInProgress ? "In Progress" : "Not Started";
                        const statusClass = isComplete
                            ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                            : isDelayed
                                ? "bg-red-500/10 border-red-500/20 text-red-400"
                                : isInProgress
                                    ? "bg-blue-500/10 border-blue-500/20 text-blue-400"
                                    : "bg-slate-700/30 border-slate-600/30 text-slate-500";

                        // The same tone as this stage's bar on the chart.
                        const tone = ACTIVITY_TONES[activityTone(phase, reviewStages.includes(idx))];

                        return (
                            <tr key={idx} className={`border-b border-slate-700/30 hover:bg-slate-700/10 transition-colors ${idx === phases.length - 1 ? "border-0" : ""}`}>
                                <td className="px-4 py-3">
                                    <div className="flex items-center gap-2">
                                        <div className={`h-2.5 w-2.5 rounded-full flex-shrink-0 ${tone.dot}`} />
                                        <span className="text-sm font-semibold text-slate-100">{phase.name}</span>
                                    </div>
                                </td>
                                <td className="px-4 py-3">
                                    <p className="text-xs text-slate-400">
                                        {plannedStart.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                                        {" → "}
                                        {plannedEnd.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                                    </p>
                                    <p className="text-[10px] text-slate-400 mt-0.5">{durationDisplays[idx].label ?? `${phase.manualDays ?? phase.calculatedDays}d working`}</p>
                                </td>
                                <td className="px-4 py-3">
                                    <div className="flex items-center gap-2">
                                        <input
                                            type="range"
                                            min={0}
                                            max={100}
                                            step={5}
                                            value={pct}
                                            onChange={e => handlePctChange(idx, parseInt(e.target.value))}
                                            className="w-24 h-1.5 accent-blue-500"
                                        />
                                        <span className={`text-xs font-bold w-8 ${isComplete ? "text-emerald-400" : isDelayed ? "text-red-400" : "text-slate-300"}`}>{pct}%</span>
                                    </div>
                                </td>
                                <td className="px-4 py-3">
                                    <input
                                        type="date"
                                        value={phase.actual_start_date ?? ""}
                                        onChange={e => handleActualDate(idx, "actual_start_date", e.target.value)}
                                        className="h-7 px-2 text-xs bg-slate-900/50 border border-slate-700 rounded text-slate-300 focus:outline-none focus:border-emerald-500/50"
                                    />
                                </td>
                                <td className="px-4 py-3">
                                    <input
                                        type="date"
                                        value={phase.actual_finish_date ?? ""}
                                        onChange={e => handleActualDate(idx, "actual_finish_date", e.target.value)}
                                        className="h-7 px-2 text-xs bg-slate-900/50 border border-slate-700 rounded text-slate-300 focus:outline-none focus:border-emerald-500/50"
                                    />
                                </td>
                                <td className="px-4 py-3">
                                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${statusClass}`}>
                                        {statusLabel}
                                    </span>
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
            </div>

            {/* AI Update section */}
            <div className="border-t border-slate-700/50 p-5">
                <ProgrammeAiUpdate projectId={projectId} projectName={project.name} />
            </div>
        </div>
    );
}
