"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp, ChevronDown, Loader2, Plus, Trash2 } from "lucide-react";
import ProgrammeOverview from "@/components/programme-overview";
import ProgrammeStageFocus from "@/components/programme-stage-focus";
import ProgrammeInclusionChoice from "@/components/programme-inclusion-choice";
import ProgrammeEstimateActivity from "@/components/programme-estimate-activity";
import PlanningConversationPanel from "@/components/planning-conversation-panel";
import { copyProgrammeActivityName, programmeEstimateActivities } from "@/lib/programme-estimate-activities";
import { readProgrammeInclusion } from "@/lib/programme-inclusion";
import SaveStatus from "@/components/save-status";
import ui from "@/components/programme.module.css";
import { newClientId } from "@/lib/client-id";
import { isCapabilityEnabled } from "@/lib/launch-profile";
import { createPlanningConversation, type PlanningGenerator } from "@/lib/planning-conversation";
import { addPlanningItemToProgramme, planningAddBlockReason, type AddPlanningItemResult, type PlanningProgrammeItem } from "@/lib/planning-programme-item";
import { createPlanningRequestGenerator } from "@/lib/job-assistant-client";
import { bindProgrammeSave } from "@/lib/programme-save-binding";
import type { JobAssistantOffReason } from "@/lib/job-assistant-readiness";
import { planningAssistantTurnAction } from "./assistant-actions";
import { formatPlanDate, formatWorkingDuration } from "@/lib/programme-plan";
import { programmeBankHolidayBasisNote, resolveUkBankHolidayDivision } from "@/lib/uk-bank-holidays";
import { hasRelativeProgramme, programmeBasisNote, RELATIVE_PROGRAMME_BASIS, RELATIVE_PROGRAMME_NOTE } from "@/lib/relative-programme";
import { resolveJobWorkingPattern, type JobWorkingInterval } from "@/lib/job-working-pattern";
import {
    createWorkingPatternV2Draft, draftWeekdays, isWorkingPatternV2Draft, type JobWorkingPatternV2Draft,
} from "@/lib/working-pattern-draft";
import {
    MAX_STAGES,
    MIN_STAGES,
    PROGRAMME_NAVIGATION_ERROR,
    PROGRAMME_SAVE_STALE_ERROR,
    PROGRAMME_STATUS_LABEL,
    continueToProposal,
    draftPlan,
    emptyProgrammeDraft,
    expectedProgrammeFor,
    initialProgrammeState,
    programmeReducer,
    programmeSaveStatus,
    proposalPathForProject,
    saveProgramme,
    stageDurationField,
    stageNameField,
    startDateInPastWarning,
    viewForProject,
    type DurationUnit,
    type ExpectedProgramme,
    type ProgrammeDraft,
    type ProgrammeProjectFields,
    type SaveProgramme,
    type SimpleProgrammeView,
} from "@/lib/simple-programme";
import { useTheme } from "@/lib/theme-context";
import { useReducerStore } from "@/lib/use-reducer-store";
import { useUnsavedGuard } from "@/lib/use-unsaved-guard";
import { BEFORE_PROJECT_NAVIGATION } from "@/lib/project-navigation";
import { workspaceStyles, type WorkspaceStyles } from "@/lib/workspace-styles";
import { saveSimpleProgrammeAction } from "./simple-actions";
import { saveProgrammeInclusionAction, type SaveProgrammeInclusion } from "./inclusion-actions";

const PROGRAMME_LEAVE_WARNING =
    "Your programme has changes that are not saved yet.\n\nPress Cancel to stay here and save them, or OK to leave without saving.";

// The drag-and-drop planner is only downloaded when it is opened.
const DetailedPlanner = dynamic(() => import("./client-page"), {
    ssr: false,
    loading: () => <p className="p-4 text-sm text-slate-300">Loading the detailed planner…</p>,
});

interface ProgrammeProject {
    programme_working_pattern?: unknown;
    id: string;
    name: string;
    client_name?: string | null;
    region?: string | null;
    start_date?: string | null;
    programme_phases?: unknown[] | null;
    gantt_phases?: unknown[] | null;
    updated_at?: string | null;
}

interface Props {
    project: ProgrammeProject;
    /** Why pre-contract information can no longer be changed, if it cannot. */
    lockReason: string | null;
    /** The selected estimate with saved lines; simple entry reuses names only. */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    estimate: any;
    /** Defaults to the real server action; replaced only by tests and evidence capture. */
    save?: SaveProgramme;
    saveInclusion?: SaveProgrammeInclusion;
    /** Test seam only. The page uses the real request path when the server says it is switched on. */
    planningGenerator?: PlanningGenerator;
    /** Set by the server from its approved activation point (A055). Off until a feature is approved. */
    planningAssistantEnabled?: boolean;
    /** Why it is off, for this job's owner only. */
    planningAssistantOffReason?: JobAssistantOffReason | null;
    /** Authenticated viewer id passed from the server route. */
    plannerDraftViewerScope: string;
}

export default function SimpleProgrammeClient({ project: incomingProject, lockReason, estimate, save, saveInclusion, planningGenerator, planningAssistantEnabled = false, planningAssistantOffReason = null, plannerDraftViewerScope }: Props) {
    const { theme } = useTheme();
    const isDark = theme === "dark";
    const s = workspaceStyles(isDark);
    const router = useRouter();
    const [refreshing, startRefresh] = useTransition();

    const [detailedOpen, setDetailedOpen] = useState(false);
    const [startedSimple, setStartedSimple] = useState(false);
    // The planner replaces the simple editor on screen, which would drop
    // anything typed there and not yet saved. It is not opened over that.
    const [unsavedSimple, setUnsavedSimple] = useState(false);
    const [plannerRefused, setPlannerRefused] = useState(false);
    const [relativeSimple, setRelativeSimple] = useState(hasRelativeProgramme(incomingProject.programme_phases));
    const [override, setOverride] = useState<{ base: ProgrammeProject; value: ProgrammeProject } | null>(null);
    const [inclusionBusy, setInclusionBusy] = useState(false);
    const unsavedCheckRef = useRef<(() => boolean) | null>(null);
    const project = override?.base === incomingProject ? override.value : incomingProject;
    const inclusion = readProgrammeInclusion(project.programme_phases);
    const relativePlannerBlocked = relativeSimple || hasRelativeProgramme(inclusion.phases);
    const jobPattern = resolveJobWorkingPattern(project.programme_working_pattern);
    const calendarPlannerBlocked = jobPattern === null;

    // Keys for saved stages are positional so the first render matches on the
    // server and in the browser.
    const view = useMemo(() => {
        let n = 0;
        return viewForProject({ ...project, programme_phases: readProgrammeInclusion(project.programme_phases).phases }, () => `saved-${n++}`);
    }, [project]);
    const showExtended = isCapabilityEnabled("extended-modules");

    // Discussion only, in this page's memory: it reads the saved project and
    // never writes. Unsaved or in-progress programme work blocks a new turn.
    const [planningAdding, setPlanningAdding] = useState(false);
    const planningOpenWork = unsavedSimple || inclusionBusy || detailedOpen || refreshing || planningAdding;
    // A055: the real request path. The server rebuilds the saved programme,
    // compares the fingerprint and chooses the generator.
    const planningTransport = useMemo(() => planningGenerator ?? (planningAssistantEnabled
        ? createPlanningRequestGenerator(planningAssistantTurnAction) : undefined), [planningGenerator, planningAssistantEnabled]);
    const planning = useMemo(() => {
        const source = { project: incomingProject as ProgrammeProject, hasOpenWork: false };
        return { source, session: createPlanningConversation(() => source, planningTransport) };
        // A different job remounts this page; the session is per job and generator.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [incomingProject.id, planningTransport]);
    useEffect(() => {
        Object.assign(planning.source, { project, hasOpenWork: planningOpenWork });
        planning.session.refresh();
    }, [planning, project, planningOpenWork]);
    useEffect(() => () => planning.session.detach(), [planning]);

    // A confirmed planning item is saved through the programme's own save, so
    // the server's checks apply. Offered only for a saved simple programme.
    const planningAddBlocked = lockReason !== null || inclusion.intent !== "include" || planningAddBlockReason(project) !== null;
    // Synchronous guards. State updates land on the next render, so two quick
    // clicks, or a Save pressed while an add is being sent, could both pass a
    // check made on state alone.
    const addingRef = useRef(false);
    const savingRef = useRef(false);
    const latestProjectRef = useRef(project);
    latestProjectRef.current = project;
    // The stored programme moved on under an ordinary Save; nothing was written.
    const [staleSaveFor, setStaleSaveFor] = useState<ProgrammeProject | null>(null);
    // Bumped when the editor must be rebuilt from the stored programme (after an add).
    // Until then the open editor keeps the snapshot it was opened from, so a Save
    // worked out before the add is refused by the server instead of replacing it.
    const [editorRevision, setEditorRevision] = useState(0);
    const sendSave: SaveProgramme = input => save ? save(input) : saveSimpleProgrammeAction(project.id, input);
    const adoptConfirmed = (confirmed: ProgrammeProjectFields) => {
        const next = { ...latestProjectRef.current, ...confirmed };
        latestProjectRef.current = next;
        setOverride({ base: incomingProject, value: next });
    };
    const addPlanningItem = async (item: PlanningProgrammeItem): Promise<AddPlanningItemResult> => {
        if (addingRef.current || savingRef.current || planningAdding || planningAddBlocked || unsavedCheckRef.current?.()) {
            return { ok: false, error: "The programme can't take a new stage right now. Nothing has been changed." };
        }
        addingRef.current = true;
        setPlanningAdding(true);
        try {
            const result = await addPlanningItemToProgramme({
                project: latestProjectRef.current, item, makeKey: newClientId,
                save: async input => {
                    const saved = await sendSave(input);
                    if (saved.success && saved.confirmedProject) {
                        // Bind whatever is saved next to the programme that is stored now, and
                        // rebuild the editor's draft and saved baseline from the stored phases.
                        adoptConfirmed(saved.confirmedProject);
                        setEditorRevision(revision => revision + 1);
                    }
                    return saved;
                },
            });
            // The saved programme changed: reload it so the editor and the conversation start from what is stored.
            if (result.ok) startRefresh(() => router.refresh());
            return result;
        } finally { addingRef.current = false; setPlanningAdding(false); }
    };

    // The editor's own Save carries the snapshot its draft was opened from (see
    // `saveProgramme`), so a stage list worked out before an add is refused by the
    // server and can never replace the add. This only guards the in-flight window.
    const saveOrdinary = bindProgrammeSave({
        send: sendSave,
        adopt: adoptConfirmed,
        isBusy: () => addingRef.current || savingRef.current,
        setSaving: saving => { savingRef.current = saving; },
        onStale: () => setStaleSaveFor(incomingProject),
    });

    // The detailed planner saves as it goes. Closing it reloads the project so
    // the simple view shows what the planner left behind.
    const toggleDetailed = () => {
        if (inclusionBusy || planningAdding || addingRef.current) return;
        if (!detailedOpen && (relativePlannerBlocked || calendarPlannerBlocked)) return;
        if (!detailedOpen && unsavedSimple) {
            setPlannerRefused(true);
            return;
        }
        setPlannerRefused(false);
        if (detailedOpen) startRefresh(() => router.refresh());
        setDetailedOpen((open) => !open);
    };

    const detailedSection = relativePlannerBlocked ? (
        <section className={`${s.card} p-4 sm:p-5`} role="note" data-relative-planner-note>
            <p className={`text-sm ${s.muted}`}>The detailed planner needs a known start date. To use it, choose a target start date, save the dated programme and reopen Programme. Your relative activities stay here until you explicitly save a change.</p>
        </section>
    ) : calendarPlannerBlocked ? (
        <section className={`${s.card} p-4 sm:p-5`} role="note" data-calendar-planner-note>
            <p role="alert" className={`text-sm ${s.muted}`}>Check this job&apos;s saved working days before editing its programme. The detailed planner cannot replace an invalid saved pattern.</p>
        </section>
    ) : (
        <section className={s.card} aria-labelledby="detailed-planner-title">
            <button
                type="button"
                disabled={inclusionBusy || planningAdding}
                onClick={toggleDetailed}
                aria-expanded={detailedOpen}
                aria-controls="detailed-planner"
                aria-describedby={plannerRefused && unsavedSimple ? "detailed-planner-refused" : undefined}
                className={`w-full min-h-14 px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left ${s.body}`}
            >
                <span>
                    <span id="detailed-planner-title" className={`block text-base font-bold ${s.heading}`}>Detailed programme planner</span>
                    <span className={`block text-sm ${s.muted}`}>
                        Optional. Overlapping stages, dependencies, working week and progress tracking.
                    </span>
                </span>
                <ChevronDown className={`w-5 h-5 flex-shrink-0 transition-transform ${detailedOpen ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>

            {plannerRefused && unsavedSimple && !detailedOpen && (
                <p id="detailed-planner-refused" role="alert" className={`mx-4 sm:mx-5 mb-4 text-sm ${s.noticeBox}`} data-planner-refused>
                    Save your programme first. Opening the planner now would lose the changes above that are not saved yet.
                </p>
            )}

            {detailedOpen && (
                <div id="detailed-planner" className="px-3 sm:px-5 pb-5 space-y-4">
                    <p className={`text-sm ${s.muted}`}>
                        The simple programme is hidden while this is open. Changes here save as you make them. Close the planner to go back.
                        This workspace is laid out for a wide screen.
                    </p>
                    <p className={`text-sm ${s.muted}`}>
                        Stages are positioned on a grid of whole weeks. For a complete five-day programme, dates use the proposal&apos;s Monday-to-Friday calculation.
                        Other working-week choices remain planner-only; the proposal&apos;s calendar does not change.
                    </p>
                    {view.kind === "simple" && !view.hasSaved && (
                        <p role="note" className={`text-sm ${s.noticeBox}`}>
                            This job has no programme yet. The planner offers a starting point from your estimate, with a
                            placeholder length for anything it cannot work out. Nothing is saved, and your proposal has no
                            programme, until you change it or press Save to Proposal.
                        </p>
                    )}
                    <div data-wide-workspace className="rounded-xl bg-[#0d0d0d] p-3 sm:p-4 overflow-x-auto">
                        {/* The chart and tracking table scroll sideways on their own, so the planner's
                            title, Save and settings stay within a phone's width. */}
                        <div className="min-w-0">
                            <DetailedPlanner
                                project={project as never}
                                estimate={estimate}
                                projectId={project.id}
                                plannerDraftViewerScope={plannerDraftViewerScope}
                            />
                        </div>
                    </div>
                    {showExtended && (
                        <div>
                            <p className={`text-sm ${s.muted}`}>Once the job is running, record what actually happened against this programme.</p>
                            <Link href={`/dashboard/projects/programme?projectId=${encodeURIComponent(project.id)}`} className={`${s.quietButton} -ml-3`}>
                                Open the live programme
                            </Link>
                        </div>
                    )}
                </div>
            )}
        </section>
    );

    return (
        <div className={`${ui.root} space-y-5`} data-dark={isDark ? "true" : "false"}>
            {detailedOpen ? (
                <>
                    <Heading project={project} s={s} />
                    {detailedSection}
                </>
            ) : refreshing ? (
                <>
                    <Heading project={project} s={s} />
                    <p role="status" className={`text-sm flex items-center gap-2 ${s.body}`}>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading the programme…
                    </p>
                </>
            ) : (
                <>
                    {inclusion.intent === "invalid" ? (
                        <p role="alert" className={s.errorBox}>Check the saved programme inclusion choice before editing it.</p>
                    ) : inclusion.intent === "omit" ? (
                        <>
                            <Heading project={project} s={s} />
                            <p role="status" className={s.noticeBox}>Programme deliberately omitted from the proposal. Your saved activities have not been deleted.</p>
                            {lockReason && <p className={s.noticeBox}>{lockReason}</p>}
                            <Link href={proposalPathForProject(project.id)} className={s.primaryButton}>Next: Proposal</Link>
                        </>
                    ) : lockReason ? (
                        <ReadOnlyProgramme project={project} view={view} note={lockReason} s={s} isDark={isDark} />
                    ) : view.kind === "simple" || startedSimple ? (
                        <>
                        {staleSaveFor === incomingProject && (
                            <div role="alert" className={`${s.errorBox} flex flex-wrap items-center gap-3 text-sm`} data-programme-stale>
                                <AlertTriangle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                                <p className="flex-1 min-w-[12rem]">{PROGRAMME_SAVE_STALE_ERROR}</p>
                                <button type="button" onClick={() => startRefresh(() => router.refresh())} className={`${s.secondaryButton} min-h-11 text-sm`}>Reload the programme</button>
                            </div>
                        )}
                        <fieldset disabled={inclusionBusy || planningAdding} className="min-w-0 space-y-5 border-0 m-0 p-0">
                        <ProgrammeEditor
                            key={`${project.id}:${editorRevision}`}
                            project={project}
                            opened={expectedProgrammeFor(project)}
                            estimate={estimate}
                            initial={view.kind === "simple" ? view : { kind: "simple", draft: emptyProgrammeDraft(view.startDate, project.programme_working_pattern == null ? undefined : jobPattern ?? undefined), hasSaved: false }}
                            save={saveOrdinary}
                            onUnsavedChange={setUnsavedSimple}
                            onRelativeChange={setRelativeSimple}
                            unsavedCheckRef={unsavedCheckRef}
                            s={s}
                            isDark={isDark}
                        />
                        </fieldset>
                        </>
                    ) : (
                        <ReadOnlyProgramme
                            project={project}
                            view={view}
                            note={view.reason}
                            s={s}
                            isDark={isDark}
                            onStartSimple={view.canStartSimple ? () => { if (!inclusionBusy && !addingRef.current) setStartedSimple(true); } : undefined}
                            onOpenDetailed={view.origin === "programme" ? toggleDetailed : undefined}
                        />
                    )}
                    {!lockReason && inclusion.intent !== "invalid" && <ProgrammeInclusionChoice
                        included={inclusion.intent !== "omit"} disabled={inclusionBusy || planningAdding}
                        canChange={() => !unsavedCheckRef.current?.()}
                        save={saveInclusion ?? (include => saveProgrammeInclusionAction(project.id, include))}
                        onPending={setInclusionBusy}
                        onConfirmed={phases => {
                            setOverride({ base: incomingProject, value: { ...project, programme_phases: phases } });
                            setRelativeSimple(hasRelativeProgramme(readProgrammeInclusion(phases).phases));
                            setStartedSimple(false); setUnsavedSimple(false); unsavedCheckRef.current = null;
                        }} s={s}
                    />}
                    {!lockReason && inclusion.intent === "include" && detailedSection}
                    {inclusion.intent !== "invalid" && <PlanningConversationPanel session={planning.session} blocked={planningOpenWork || !!lockReason} offReason={planningAssistantOffReason}
                        onAdd={planningAddBlocked ? undefined : addPlanningItem}
                        onReload={() => startRefresh(() => router.refresh())}
                        blockedNote={lockReason ? `${lockReason} The planning conversation is not available for this job.` : undefined} s={s} />}
                </>
            )}
        </div>
    );
}

function Heading({ project, s, children }: { project: ProgrammeProject; s: WorkspaceStyles; children?: React.ReactNode }) {
    return (
        <div className={`${ui.header} flex flex-wrap items-start justify-between gap-3`}>
            <div className="min-w-0">
                <p className={ui.eyebrow}>From your activities to a clear plan</p>
                <h1 className={`${ui.title} text-2xl sm:text-3xl font-bold break-words ${s.heading}`}>Programme</h1>
                <p className={`mt-1 text-base break-words ${s.muted}`}>
                    {project.name}{project.client_name ? ` for ${project.client_name}` : ""}
                </p>
                <p className={ui.guide}>Use a target start date or relative working days, then add optional stages. Check the preview before saving or moving to the proposal.</p>
            </div>
            {children}
        </div>
    );
}

// ─── Read-only: locked, or built in the detailed planner ─────────────────────

function ReadOnlyProgramme({
    project, view, note, s, isDark, onStartSimple, onOpenDetailed,
}: {
    project: ProgrammeProject;
    view: SimpleProgrammeView;
    note: string;
    s: WorkspaceStyles;
    isDark: boolean;
    onStartSimple?: () => void;
    onOpenDetailed?: () => void;
}) {
    const plan = view.kind === "detailed" ? view.plan : draftPlan(view.draft);
    return (
        <>
            <Heading project={project} s={s} />
            <div role="status" className={`${s.noticeBox} text-sm space-y-3`} data-programme-readonly>
                <p>{note}</p>
                {(onStartSimple || onOpenDetailed) && (
                    <div className="flex flex-col sm:flex-row gap-2">
                        {onOpenDetailed && (
                            <button type="button" onClick={onOpenDetailed} className={`${s.secondaryButton} min-h-11 text-sm`}>Open the detailed planner</button>
                        )}
                        {onStartSimple && (
                            <button type="button" onClick={onStartSimple} className={`${s.secondaryButton} min-h-11 text-sm`}>Start a simple programme</button>
                        )}
                    </div>
                )}
            </div>
            <section className={`${s.card} p-4 sm:p-6`} aria-labelledby="programme-summary-title">
                <h2 id="programme-summary-title" className={`text-lg font-bold ${s.heading}`}>Programme on the proposal</h2>
                <div className="mt-4">
                    {plan
                        ? <ProgrammeOverview plan={plan} isDark={isDark} />
                        : <p className={`text-base ${s.muted}`}>No dated programme has been saved for this project.</p>}
                </div>
            </section>
            <div className="flex justify-end">
                <Link href={proposalPathForProject(project.id)} className={`${s.primaryButton} w-full sm:w-auto`}>
                    Next: Proposal <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
            </div>
        </>
    );
}

// ─── The simple editor ───────────────────────────────────────────────────────

function ProgrammeEditor({
    project, opened, estimate, initial, save, onUnsavedChange, onRelativeChange, unsavedCheckRef, s, isDark,
}: {
    project: ProgrammeProject;
    /** The stored programme `initial` was built from; every save from this editor is bound to it. */
    opened: ExpectedProgramme;
    estimate: unknown;
    initial: { kind: "simple"; draft: ProgrammeDraft; hasSaved: boolean };
    save: SaveProgramme;
    /** Told whenever there is, or is no longer, anything typed here that the server does not hold. */
    onUnsavedChange?: (unsaved: boolean) => void;
    onRelativeChange?: (relative: boolean) => void;
    unsavedCheckRef?: React.RefObject<(() => boolean) | null>;
    s: WorkspaceStyles;
    isDark: boolean;
}) {
    const router = useRouter();
    const [state, store] = useReducerStore(programmeReducer, () => initialProgrammeState(initial.draft, initial.hasSaved, opened));
    const [leaving, setLeaving] = useState(false);
    const [leaveError, setLeaveError] = useState<string | null>(null);
    // The reader's own calendar day, read after mount so the server and first browser render agree.
    const [today, setToday] = useState<string | null>(null);
    useEffect(() => {
        const now = new Date();
        setToday(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`);
    }, []);
    const { draft, fieldErrors } = state;
    // A note only: a past start still saves. Not shown over a start-date error.
    const pastStart = draft.timeBasis === "relative" || fieldErrors.startDate ? null : startDateInPastWarning(draft.startDate, today);
    const estimateActivities = programmeEstimateActivities(project.id, estimate);
    const status = programmeSaveStatus(state);
    useEffect(() => {
        if (!unsavedCheckRef) return;
        const check = () => ["unsaved", "failed", "saving"].includes(programmeSaveStatus(store.getState()));
        unsavedCheckRef.current = check;
        return () => { if (unsavedCheckRef.current === check) unsavedCheckRef.current = null; };
    }, [store, unsavedCheckRef]);
    const saving = state.save.status === "saving";
    const staged = draft.stages.length > 0;
    const relative = draft.timeBasis === "relative";
    const plan = useMemo(() => draftPlan(draft), [draft]);
    const alertRef = useRef<HTMLDivElement>(null);

    const unsaved = status === "unsaved" || status === "failed" || status === "saving";
    useUnsavedGuard(!leaving && unsaved, PROGRAMME_LEAVE_WARNING);
    useEffect(() => {
        if (leaving || !unsaved) return;
        const confirmProjectChange = (event: Event) => {
            if (!window.confirm(PROGRAMME_LEAVE_WARNING)) event.preventDefault();
        };
        window.addEventListener(BEFORE_PROJECT_NAVIGATION, confirmProjectChange);
        return () => window.removeEventListener(BEFORE_PROJECT_NAVIGATION, confirmProjectChange);
    }, [leaving, unsaved]);
    useEffect(() => {
        onUnsavedChange?.(unsaved);
        return () => onUnsavedChange?.(false);
    }, [unsaved, onUnsavedChange]);

    // A save can be started from the bottom of the page. Bring a failure and
    // its retry into view rather than leaving them off screen. The alert keeps
    // a margin above it so it clears the phone's fixed top bar.
    const failed = state.save.status === "failed";
    useEffect(() => {
        if (failed) alertRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, [failed]);

    const handleSave = () => void saveProgramme(store, save);
    const handleNext = () => {
        setLeaveError(null);
        void continueToProposal(store, save, () => {
            setLeaving(true);
            router.push(proposalPathForProject(project.id));
            router.refresh();
        }).then((outcome) => {
            if (outcome === "navigation-failed") {
                setLeaving(false);
                setLeaveError(PROGRAMME_NAVIGATION_ERROR);
            }
        });
    };

    const unitSelect = (id: string, value: DurationUnit, onChange: (unit: DurationUnit) => void, label: string) => (
        <select
            id={id}
            aria-label={label}
            value={value}
            disabled={saving}
            onChange={(e) => onChange(e.target.value as DurationUnit)}
            className={`${s.input} px-2`}
        >
            <option value="weeks">weeks</option>
            <option value="days">working days</option>
        </select>
    );
    const errorText = (id: string, message: string | undefined) =>
        message ? <p id={id} className={`mt-1.5 text-sm ${s.errorText}`}>{message}</p> : null;

    const iconButton = `min-h-11 min-w-11 rounded-lg inline-flex items-center justify-center transition-colors disabled:opacity-40 ${
        isDark ? "text-slate-300 hover:bg-white/10" : "text-gray-700 hover:bg-gray-100"
    }`;

    return (
        <>
            <ProgrammeStageFocus revision={state} />
            <Heading project={project} s={s}>
                <SaveStatus status={status} label={PROGRAMME_STATUS_LABEL[status]} isDark={isDark} />
            </Heading>

            {state.save.status === "failed" && (
                <div ref={alertRef} role="alert" className={`${s.errorBox} flex flex-wrap items-center gap-3 text-sm scroll-mt-20`} data-programme-save-error>
                    <AlertTriangle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                    <p className="flex-1 min-w-[12rem]">{state.save.error}</p>
                    <button type="button" onClick={handleSave} className={`${s.secondaryButton} min-h-11 text-sm`}>Try again</button>
                </div>
            )}

            {leaveError && (
                <div role="alert" className={`${s.errorBox} flex flex-wrap items-center gap-3 text-sm scroll-mt-20`} data-programme-leave-error>
                    <AlertTriangle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                    <p className="flex-1 min-w-[12rem]">{leaveError}</p>
                    <button type="button" onClick={handleNext} className={`${s.secondaryButton} min-h-11 text-sm`}>Try again</button>
                </div>
            )}

            <form noValidate onSubmit={(e) => { e.preventDefault(); handleSave(); }} className="space-y-5">
                <section className={`${s.card} p-4 sm:p-6`} aria-labelledby="programme-preview-title" data-programme-preview>
                    <div className={ui.overviewHeader}>
                        <div>
                            <h2 id="programme-preview-title" className={`text-lg font-bold ${s.heading}`}>Programme at a glance</h2>
                            <p className={`mt-1 text-sm ${s.muted}`}>Your activities, dates and duration. Edit the details below, then save.</p>
                        </div>
                        <button type="submit" disabled={saving} className={s.secondaryButton}>
                            {saving ? "Saving…" : state.save.status === "failed" ? "Try again" : "Save programme"}
                        </button>
                    </div>
                    <div className="mt-4">
                        {plan
                            ? <ProgrammeOverview plan={plan} isDark={isDark} />
                            : <p className={`text-base ${s.muted}`} data-programme-empty>
                                {relative ? "Add how long the job takes to see a Day 1 onwards timeline." : "Add a weekday start date and how long the job takes to see the timeline."}
                            </p>}
                    </div>
                    {status === "unsaved" && plan && (
                        <p role="status" className={`mt-4 text-sm ${s.noticeBox}`}>Not saved yet. The proposal uses the programme you last saved.</p>
                    )}
                </section>

                {/* Start and length */}
                <section className={`${s.card} p-4 sm:p-6 space-y-5`} aria-labelledby="programme-when-title">
                    <div>
                        <h2 id="programme-when-title" className={`text-lg font-bold ${s.heading}`}>When does the job run?</h2>
                        <p className={`mt-1 text-sm ${s.muted}`}>
                            Use a target date when known, or show working days from Day 1 without agreeing a start date.
                        </p>
                    </div>

                    <div>
                        <label htmlFor="programme-time-basis" className={s.label}>Programme timing</label>
                        <select id="programme-time-basis" value={relative ? "relative" : "dated"} disabled={saving}
                            onChange={event => {
                                const chosenRelative = event.target.value === "relative";
                                store.dispatch({ type: "field/change", patch: { timeBasis: chosenRelative ? "relative" : undefined } });
                                onRelativeChange?.(chosenRelative);
                            }}
                            className={`${s.input} mt-1.5`}>
                            <option value="dated">Target start date known</option>
                            <option value="relative">Start date not known - Day 1 onwards</option>
                        </select>
                    </div>

                    <fieldset disabled={saving} className="min-w-0 border-0 m-0 p-0 space-y-2" aria-describedby="programme-working-days-note">
                        <legend className={s.label}>Working days for this job</legend>
                        <p id="programme-working-days-note" className={`text-sm ${s.muted}`}>Monday to Friday is the default. Include weekends only when this job works them. A week uses the selected working days. Review the dates, then save the programme; these choices are not saved just in this browser.</p>
                        {([6, 0] as const).map(day => (
                            <label key={day} className={`flex items-center gap-3 min-h-11 text-sm ${s.body}`}>
                                <input type="checkbox" id={`programme-weekend-${day}`} className="w-5 h-5 flex-shrink-0"
                                    checked={draftWeekdays(draft.workingPattern).includes(day)}
                                    onChange={event => {
                                        const weekdays = event.target.checked
                                            ? [...new Set([...draftWeekdays(draft.workingPattern), day])].sort()
                                            : draftWeekdays(draft.workingPattern).filter(value => value !== day);
                                        if (isWorkingPatternV2Draft(draft.workingPattern)) {
                                            store.dispatch({ type: "field/change", patch: { workingPattern: { ...draft.workingPattern, weekdays } } });
                                        } else {
                                            store.dispatch({ type: "field/change", patch: { workingPattern: { version: 1, weekdays, blockedDates: resolveJobWorkingPattern(draft.workingPattern)?.blockedDates } } });
                                        }
                                    }} />
                                {day === 6 ? "Work on Saturdays" : "Work on Sundays"}
                            </label>
                        ))}
                        <label htmlFor="programme-blocked-dates" className={`block text-sm ${s.body}`}>
                            Blocked dates — no work, including overnight spill (YYYY-MM-DD, comma separated)
                            <input id="programme-blocked-dates" type="text"
                                defaultValue={resolveJobWorkingPattern(draft.workingPattern)?.blockedDates?.join(", ") ?? ""}
                                onBlur={event => {
                                    const blockedDates = event.target.value.split(/[,\s]+/).filter(Boolean);
                                    const current = draft.workingPattern ?? { version: 1 as const, weekdays: [1, 2, 3, 4, 5] };
                                    store.dispatch({ type: "field/change", patch: { workingPattern: { ...current, blockedDates } } });
                                }} className={`${s.input} mt-1.5 w-full min-h-11`} />
                        </label>
                        {errorText("programme-working-days-error", fieldErrors.workingPattern)}
                        <label className={`flex items-center gap-3 min-h-11 text-sm ${s.body}`}>
                            <input type="checkbox" id="programme-local-hours" className="w-5 h-5 flex-shrink-0"
                                checked={isWorkingPatternV2Draft(draft.workingPattern)}
                                onChange={event => {
                                    if (event.target.checked) {
                                        store.dispatch({ type: "field/change", patch: {
                                            workingPattern: { ...createWorkingPatternV2Draft(draftWeekdays(draft.workingPattern)), blockedDates: [...(resolveJobWorkingPattern(draft.workingPattern)?.blockedDates ?? [])] },
                                        } });
                                    } else if (isWorkingPatternV2Draft(draft.workingPattern)) {
                                        store.dispatch({ type: "field/change", patch: {
                                            workingPattern: { version: 1, weekdays: [...draft.workingPattern.weekdays], blockedDates: draft.workingPattern.blockedDates },
                                        } });
                                    }
                                }} />
                            Set local timezone and working hours (all fields required before save)
                        </label>
                        {isWorkingPatternV2Draft(draft.workingPattern) && (() => {
                            const local = draft.workingPattern as JobWorkingPatternV2Draft;
                            const patchInterval = (index: number, next: Partial<JobWorkingInterval>) => {
                                const intervals = local.intervals.map((row, i) => i === index ? { ...row, ...next } : row);
                                store.dispatch({ type: "field/change", patch: { workingPattern: { ...local, intervals } } });
                            };
                            const patchLocal = (patch: Partial<JobWorkingPatternV2Draft>) => {
                                store.dispatch({ type: "field/change", patch: { workingPattern: { ...local, ...patch } } });
                            };
                            const minuteInput = (label: string, id: string, value: number, onChange: (minute: number) => void) => (
                                <div>
                                    <label htmlFor={id} className={s.label}>{label}</label>
                                    <input id={id} type="time" disabled={saving} className={`${s.input} mt-1.5`}
                                        value={`${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`}
                                        onChange={e => {
                                            const [h, m] = e.target.value.split(":").map(Number);
                                            if (Number.isInteger(h) && Number.isInteger(m)) onChange(h * 60 + m);
                                        }} />
                                </div>
                            );
                            return (
                                <div className="space-y-3 rounded-lg border border-slate-700/80 p-3" data-programme-local-hours>
                                    <div>
                                        <label htmlFor="programme-timezone" className={s.label}>Job timezone (IANA)</label>
                                        <input id="programme-timezone" type="text" disabled={saving} placeholder="e.g. Europe/London"
                                            value={local.timezone}
                                            onChange={e => patchLocal({ timezone: e.target.value })}
                                            className={`${s.input} mt-1.5`} />
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div>
                                            <label htmlFor="programme-standard-minutes" className={s.label}>Productive minutes per programme day</label>
                                            <input id="programme-standard-minutes" inputMode="numeric" disabled={saving}
                                                value={local.standardMinutesPerDay || ""}
                                                onChange={e => patchLocal({ standardMinutesPerDay: Number(e.target.value) || 0 })}
                                                className={`${s.input} mt-1.5`} />
                                        </div>
                                        <div>
                                            <label htmlFor="programme-productivity" className={s.label}>Productivity (%)</label>
                                            <input id="programme-productivity" inputMode="numeric" disabled={saving}
                                                value={local.productivityPct || ""}
                                                onChange={e => patchLocal({ productivityPct: Number(e.target.value) || 0 })}
                                                className={`${s.input} mt-1.5`} />
                                        </div>
                                    </div>
                                    {local.intervals.map((interval, index) => (
                                        <div key={index} className="space-y-2 rounded border border-slate-700/60 p-2">
                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                                <div>
                                                    <label className={s.label} htmlFor={`programme-interval-weekday-${index}`}>Interval day</label>
                                                    <select id={`programme-interval-weekday-${index}`} disabled={saving} className={`${s.input} mt-1.5`}
                                                        value={interval.weekday}
                                                        onChange={e => patchInterval(index, { weekday: Number(e.target.value) })}>
                                                        {["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((name, day) => (
                                                            <option key={name} value={day}>{name}</option>
                                                        ))}
                                                    </select>
                                                </div>
                                                {minuteInput("Start (local)", `programme-interval-start-${index}`, interval.startMinute, minute => patchInterval(index, { startMinute: minute }))}
                                                {minuteInput("End (local, overnight if earlier)", `programme-interval-end-${index}`, interval.endMinute, minute => patchInterval(index, { endMinute: minute }))}
                                            </div>
                                            {local.intervals.length > 1 && (
                                                <button type="button" disabled={saving} className={s.secondaryButton}
                                                    onClick={() => patchLocal({ intervals: local.intervals.filter((_, i) => i !== index) })}>
                                                    Remove interval
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                    {local.intervals.length < 21 && (
                                        <button type="button" disabled={saving} className={s.secondaryButton}
                                            onClick={() => patchLocal({ intervals: [...local.intervals, {
                                                weekday: local.weekdays[0] ?? 1, startMinute: 0, endMinute: 0,
                                            }] })}>
                                            Add interval
                                        </button>
                                    )}
                                </div>
                            );
                        })()}
                    </fieldset>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4" data-programme-timing>
                        {!relative && <div>
                            <label htmlFor="programme-start" className={s.label}>Start on site</label>
                            <input
                                id="programme-start"
                                type="date"
                                value={draft.startDate}
                                disabled={saving}
                                aria-invalid={fieldErrors.startDate ? true : undefined}
                                aria-describedby={fieldErrors.startDate ? "programme-start-error" : pastStart ? "programme-start-past" : undefined}
                                onChange={(e) => store.dispatch({ type: "field/change", patch: { startDate: e.target.value } })}
                                className={`${s.input} mt-1.5`}
                            />
                            {errorText("programme-start-error", fieldErrors.startDate)}
                            {pastStart && <p id="programme-start-past" role="status" className={`mt-2 text-sm ${s.noticeBox}`} data-programme-past-start>{pastStart}</p>}
                        </div>}

                        {staged ? (
                            <div>
                                <p className={s.label}>How long it takes</p>
                                <p className={`mt-1.5 min-h-12 flex items-center text-base ${s.body}`} data-programme-total>
                                    {plan ? `${plan.duration_label}, from your stages` : "Worked out from your stages"}
                                </p>
                            </div>
                        ) : (
                            <div>
                                <label htmlFor="programme-duration" className={s.label}>How long it takes</label>
                                <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-2" data-programme-duration>
                                    <input
                                        id="programme-duration"
                                        inputMode="numeric"
                                        autoComplete="off"
                                        value={draft.duration}
                                        disabled={saving}
                                        aria-invalid={fieldErrors.duration ? true : undefined}
                                        aria-describedby={fieldErrors.duration ? "programme-duration-error" : undefined}
                                        onChange={(e) => store.dispatch({ type: "field/change", patch: { duration: e.target.value } })}
                                        placeholder="e.g. 3"
                                        className={s.input}
                                    />
                                    {unitSelect("programme-unit", draft.unit, (unit) => store.dispatch({ type: "field/change", patch: { unit } }), "Days or weeks")}
                                </div>
                                {errorText("programme-duration-error", fieldErrors.duration)}
                            </div>
                        )}
                    </div>

                    <p className={`text-base ${s.body}`} aria-live="polite" data-programme-finish>
                        {plan
                            ? <>Finishes <strong className={s.heading}>{plan.basis === RELATIVE_PROGRAMME_BASIS ? `Day ${plan.working_days}` : formatPlanDate(plan.end_date)}</strong> ({formatWorkingDuration(plan.working_days, draft.workingPattern)}).</>
                            : <span className={s.muted}>{relative ? "The finish day appears here once there is a valid length." : "The finish date appears here once there is a start date and a length."}</span>}
                    </p>
                    <p className={`text-sm ${s.muted}`}>{plan ? programmeBasisNote(plan) : relative ? RELATIVE_PROGRAMME_NOTE : programmeBankHolidayBasisNote(resolveUkBankHolidayDivision(project.region))}</p>
                </section>

                {/* Stages */}
                <section className={`${s.card} p-4 sm:p-6 space-y-4`} aria-labelledby="programme-stages-title">
                    <div>
                        <h2 id="programme-stages-title" className={`text-lg font-bold ${s.heading}`}>Stages</h2>
                        <p className={`mt-1 text-sm ${s.muted}`}>
                            Optional. Add only the stages this job needs, up to {MAX_STAGES}, in your own words. They run one after another.
                        </p>
                    </div>

                    {!staged ? (
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() => store.dispatch({ type: "stages/enable", keys: Array.from({ length: MIN_STAGES }, newClientId) })}
                            className={`${s.secondaryButton} w-full sm:w-auto`}
                        >
                            <Plus className="w-5 h-5" aria-hidden="true" /> Break the job into stages
                        </button>
                    ) : (
                        <>
                            <ol className="space-y-3">
                                {draft.stages.map((stage, index) => {
                                    const nameError = fieldErrors[stageNameField(stage.key)];
                                    const durationError = fieldErrors[stageDurationField(stage.key)];
                                    const label = stage.name.trim() || `stage ${index + 1}`;
                                    return (
                                        <li key={stage.key} className={`${s.inset} p-3 sm:p-4`} data-programme-stage>
                                            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-3" data-programme-stage-fields>
                                                <div>
                                                    <label htmlFor={`stage-${stage.key}-name`} className={s.label}>Stage {index + 1}</label>
                                                    <input
                                                        id={`stage-${stage.key}-name`}
                                                        value={stage.name}
                                                        disabled={saving}
                                                        maxLength={80}
                                                        autoComplete="off"
                                                        aria-invalid={nameError ? true : undefined}
                                                        aria-describedby={nameError ? `stage-${stage.key}-name-error` : undefined}
                                                        onChange={(e) => store.dispatch({ type: "stage/change", key: stage.key, patch: { name: e.target.value } })}
                                                        placeholder="e.g. Strip out"
                                                        className={`${s.input} mt-1.5`}
                                                    />
                                                    {errorText(`stage-${stage.key}-name-error`, nameError)}
                                                    {stage.name === "" && estimateActivities.names.length > 0 && <ProgrammeEstimateActivity
                                                        key={estimateActivities.revision}
                                                        id={`stage-${stage.key}`}
                                                        names={estimateActivities.names}
                                                        disabled={state.save.status !== "idle"}
                                                        copy={name => copyProgrammeActivityName(store, state, stage.key, name, estimateActivities.names)}
                                                        s={s}
                                                    />}
                                                </div>
                                                <div>
                                                    <label htmlFor={`stage-${stage.key}-duration`} className={s.label}>How long</label>
                                                    <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-2" data-programme-duration>
                                                        <input
                                                            id={`stage-${stage.key}-duration`}
                                                            inputMode="numeric"
                                                            autoComplete="off"
                                                            value={stage.duration}
                                                            disabled={saving}
                                                            aria-invalid={durationError ? true : undefined}
                                                            aria-describedby={durationError ? `stage-${stage.key}-duration-error` : undefined}
                                                            onChange={(e) => store.dispatch({ type: "stage/change", key: stage.key, patch: { duration: e.target.value } })}
                                                            className={s.input}
                                                        />
                                                        {unitSelect(
                                                            `stage-${stage.key}-unit`,
                                                            stage.unit,
                                                            (unit) => store.dispatch({ type: "stage/change", key: stage.key, patch: { unit } }),
                                                            `Days or weeks for ${label}`,
                                                        )}
                                                    </div>
                                                    {errorText(`stage-${stage.key}-duration-error`, durationError)}
                                                </div>
                                            </div>
                                            <div className="mt-1 -ml-2 flex flex-wrap gap-1">
                                                <button
                                                    type="button"
                                                    disabled={saving || index === 0}
                                                    onClick={() => store.dispatch({ type: "stage/move", key: stage.key, direction: -1 })}
                                                    aria-label={`Move ${label} earlier`}
                                                    className={iconButton}
                                                >
                                                    <ArrowUp className="w-4 h-4" aria-hidden="true" />
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={saving || index === draft.stages.length - 1}
                                                    onClick={() => store.dispatch({ type: "stage/move", key: stage.key, direction: 1 })}
                                                    aria-label={`Move ${label} later`}
                                                    className={iconButton}
                                                >
                                                    <ArrowDown className="w-4 h-4" aria-hidden="true" />
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={saving}
                                                    onClick={() => store.dispatch({ type: "stage/remove", key: stage.key })}
                                                    aria-label={`Remove ${label}`}
                                                    className={`${iconButton} px-2 gap-1.5 text-sm font-semibold`}
                                                >
                                                    <Trash2 className="w-4 h-4" aria-hidden="true" /> Remove
                                                </button>
                                            </div>
                                        </li>
                                    );
                                })}
                            </ol>

                            <div className="flex flex-col sm:flex-row gap-2">
                                {draft.stages.length < MAX_STAGES && (
                                    <button
                                        type="button"
                                        disabled={saving}
                                        onClick={() => store.dispatch({ type: "stage/add", key: newClientId() })}
                                        className={`${s.secondaryButton} min-h-11 text-sm`}
                                    >
                                        <Plus className="w-4 h-4" aria-hidden="true" /> Add a stage
                                    </button>
                                )}
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => store.dispatch({ type: "stages/disable" })}
                                    className={s.quietButton}
                                >
                                    Show the job as one bar instead
                                </button>
                            </div>
                        </>
                    )}
                    {fieldErrors.stages && <p role="alert" className={`text-sm ${s.errorText}`}>{fieldErrors.stages}</p>}
                </section>

                <div className="flex flex-col sm:flex-row sm:justify-end gap-2">
                    <button type="submit" disabled={saving} className={s.secondaryButton}>
                        {saving
                            ? <><Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> Saving…</>
                            : state.save.status === "failed" ? "Try again" : "Save programme"}
                    </button>
                    <button type="button" onClick={handleNext} disabled={saving} className={s.primaryButton}>
                        Next: Proposal <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                </div>
            </form>
        </>
    );
}
