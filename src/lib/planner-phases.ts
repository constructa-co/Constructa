/**
 * What the detailed programme planner starts from.
 *
 * The saved programme is the contractor's. The planner opens on it exactly
 * as it was saved and never swaps it for stages worked out from the
 * estimate. Only when nothing is saved does it offer a starting point, and
 * that is a suggestion: it is not saved, and no proposal uses it, until the
 * contractor changes it or saves it.
 *
 * An estimate priced on the simple screen keeps every line in one section
 * called "General". That is a filing label, not a stage of the job, so it
 * is never offered as a stage name.
 */

import { SIMPLE_LINE_SECTION } from "./simple-estimate";
import { WHOLE_JOB_NAME } from "./simple-programme";
import { computeProgrammePlan, phaseWorkingDays, WORKING_DAYS_PER_WEEK, type ProgrammePlan } from "./programme-plan";
import { addJobWorkingDays, jobCalendarOffset, jobProductiveMinutesPerDay, nextJobWorkingDayAfter } from "./job-working-pattern";
import type { UkBankHolidayDivision } from "./uk-bank-holidays";

export interface PlannerPhase {
    name: string;
    /** Working days worked out from man-hours. */
    calculatedDays: number;
    /** Working days the contractor set, when they set them. */
    manualDays: number | null;
    manhours: number;
    /** Calendar days from the project start. */
    startOffset: number;
    color?: string;
    dependsOn?: number[];
    pct_complete?: number;
    /** Set when the length could not be worked out (e.g. a quantity of 0) and the contractor should check it. */
    needsReview?: boolean;
    actual_start_date?: string;
    actual_finish_date?: string;
}

export interface PlannerEstimate {
    estimate_lines?: Array<{
        trade_section?: string | null;
        quantity?: number | null;
        estimate_line_components?: Array<{ total_manhours?: number | null }> | null;
    }> | null;
}

/** Working days as the calendar days the planner's weekly grid gives them. */
export function plannerCalendarDays(workingDays: number, daysPerWeek: number): number {
    if (daysPerWeek >= 7) return workingDays;
    return Math.ceil(workingDays / daysPerWeek) * 7;
}

/** Display-only dates; never show a partial plan that silently leaves stages out. */
export function plannerDisplayPlan(
    startDate: string,
    phases: PlannerPhase[],
    daysPerWeek: number,
    workingPattern?: unknown,
    bankHolidayDivision?: UkBankHolidayDivision | null,
): ProgrammePlan | null {
    if (workingPattern === undefined && daysPerWeek !== WORKING_DAYS_PER_WEEK) return null;
    const plan = computeProgrammePlan(startDate, phases, workingPattern, bankHolidayDivision);
    return plan && plan.stages.length === phases.length ? plan : null;
}

/**
 * Indexes of stages flagged for review that still have no working days. The
 * dated plan drops such a stage, so the planner shows the flag until the
 * contractor gives it a length.
 */
export function plannerReviewStageIndexes(phases: readonly PlannerPhase[]): number[] {
    return phases.flatMap((phase, index) => (phase.needsReview && phaseWorkingDays(phase) === 0 ? [index] : []));
}

/** Exact geometry from the same inclusive calendar used by proposals. */
export function plannerPhaseSpan(
    startDate: string,
    phase: PlannerPhase,
    workingPattern: unknown,
    bankHolidayDivision?: UkBankHolidayDivision | null,
): { startOffset: number; calendarDays: number } | null {
    const stage = computeProgrammePlan(startDate, [phase], workingPattern, bankHolidayDivision)?.stages[0];
    const offset = stage ? jobCalendarOffset(startDate, stage.start_date) : null;
    return stage && offset !== null ? { startOffset: offset, calendarDays: stage.span_days } : null;
}

/** Deliberate sequence placement preserves lengths and other phase metadata. */
export function sequencePlannerPhases<T extends Pick<PlannerPhase, "name" | "calculatedDays" | "manualDays">>(phases: readonly T[], startDate: string, workingPattern: unknown): Array<T & { startOffset: number }> | null {
    let cursor = addJobWorkingDays(startDate, 1, workingPattern);
    const placed: Array<T & { startOffset: number }> = [];
    for (const phase of phases) {
        if (!cursor) return null;
        const startOffset = jobCalendarOffset(startDate, cursor);
        const days = phaseWorkingDays(phase);
        // A zero-length stage takes no time: it sits at the cursor and the next stage starts there too.
        const finish = days > 0 ? addJobWorkingDays(cursor, days, workingPattern) : cursor;
        if (startOffset === null || !finish) return null;
        placed.push({ ...phase, startOffset, ...("start_date" in phase ? { start_date: cursor } : {}) });
        if (days > 0) cursor = nextJobWorkingDayAfter(finish, workingPattern);
    }
    return placed;
}

/**
 * The phases saved on the project, as the planner can draw them. The column
 * is JSON, so anything that is not an object with a name is left out rather
 * than allowed to break the chart.
 */
export function savedPlannerPhases(raw: unknown): PlannerPhase[] {
    if (!Array.isArray(raw)) return [];
    return raw.filter(
        (phase): phase is PlannerPhase =>
            phase !== null && typeof phase === "object" && typeof (phase as { name?: unknown }).name === "string",
    );
}

/** The name a suggested stage is given for an estimate section. */
export function suggestedStageName(section: string | null | undefined): string {
    const name = (section ?? "").trim();
    return !name || name === SIMPLE_LINE_SECTION ? WHOLE_JOB_NAME : name;
}

/** Suggested stages placed one after another, with stage names in place of filing labels. */
export function sequenceSuggestedPhases<T extends Pick<PlannerPhase, "name" | "calculatedDays" | "manualDays">>(
    phases: readonly T[],
    daysPerWeek: number,
    startDate?: string,
    workingPattern?: unknown,
): Array<T & { startOffset: number }> {
    const named = phases.map(phase => ({ ...phase, name: suggestedStageName(phase.name) }));
    if (startDate && workingPattern !== undefined) {
        const placed = sequencePlannerPhases(named, startDate, workingPattern);
        if (placed && placed.length === phases.length) return placed;
    }
    let offset = 0;
    return named.map((phase) => {
        const placed = { ...phase, startOffset: offset };
        offset += plannerCalendarDays(phase.manualDays ?? phase.calculatedDays, daysPerWeek);
        return placed;
    });
}

type EstimateSectionRollup = {
    totalManhours: number;
    linesWithWork: number;
    zeroQuantityLines: number;
    unusableInputs: boolean;
};

/**
 * Unsequenced stages from estimate lines: labour durations, named placeholders
 * when lines have no hours, and review flags for explicit zero-quantity work.
 */
export function estimateSectionsFromWork(
    estimate: PlannerEstimate | null | undefined,
    workingPattern?: unknown,
): Omit<PlannerPhase, "startOffset">[] {
    const hoursPerDay = jobProductiveMinutesPerDay(workingPattern) / 60;
    const sections = new Map<string, EstimateSectionRollup>();
    for (const line of estimate?.estimate_lines ?? []) {
        // A credit or corrupt numeric value is not negative productive work.
        // Missing hours retain the legacy placeholder policy; explicit bad values
        // invalidate this section instead of cancelling known labour or becoming 0.
        const usable = (value: unknown): value is number => typeof value === "number"
            && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
        let hours = 0;
        let unusableInputs = false;
        for (const component of line.estimate_line_components ?? []) {
            const value = component.total_manhours ?? 0;
            if (!usable(value) || !usable(hours + value)) unusableInputs = true;
            else hours += value;
        }
        const section = line.trade_section || SIMPLE_LINE_SECTION;
        const entry = sections.get(section) ?? { totalManhours: 0, linesWithWork: 0, zeroQuantityLines: 0, unusableInputs: false };
        const quantity = line.quantity ?? 1;
        const work = hours * quantity;
        if (!usable(quantity) || !usable(work) || !usable(entry.totalManhours + work)) unusableInputs = true;
        entry.unusableInputs ||= unusableInputs;
        if (quantity === 0) {
            entry.zeroQuantityLines += 1;
        } else {
            entry.linesWithWork += 1;
            if (!unusableInputs) entry.totalManhours += work;
        }
        sections.set(section, entry);
    }
    return [...sections.entries()]
        .filter(([, rollup]) => rollup.unusableInputs || rollup.totalManhours > 0 || rollup.linesWithWork > 0 || rollup.zeroQuantityLines > 0)
        .map(([name, rollup]) => {
            const stageName = suggestedStageName(name);
            const calculatedDays = Math.ceil(rollup.totalManhours / hoursPerDay);
            if (rollup.unusableInputs || (rollup.totalManhours > 0 && (!Number.isSafeInteger(calculatedDays) || calculatedDays < 1))) {
                return { name: stageName, calculatedDays: 0, manualDays: null, manhours: 0, needsReview: true };
            }
            if (rollup.totalManhours > 0) {
                return {
                    name: stageName,
                    calculatedDays,
                    manualDays: null,
                    manhours: rollup.totalManhours,
                };
            }
            if (rollup.linesWithWork > 0) {
                return {
                    name: stageName,
                    calculatedDays: WORKING_DAYS_PER_WEEK,
                    manualDays: null,
                    manhours: 0,
                };
            }
            return {
                name: stageName,
                calculatedDays: 0,
                manualDays: null,
                manhours: 0,
                needsReview: true,
            };
        });
}

/** Stages worked out from estimate work: labour hours per section, or named placeholders when hours are missing. */
export function estimateSuggestedPhases(estimate: PlannerEstimate | null | undefined, daysPerWeek: number, startDate?: string, workingPattern?: unknown): PlannerPhase[] {
    return sequenceSuggestedPhases(
        estimateSectionsFromWork(estimate, workingPattern), daysPerWeek, startDate, workingPattern,
    );
}

export interface PlannerOpening {
    phases: PlannerPhase[];
    /**
     * "saved": the contractor's programme, untouched.
     * "suggested": a starting point from the estimate that has not been saved.
     * "empty": nothing saved and nothing to suggest yet.
     */
    origin: "saved" | "suggested" | "empty";
}

/**
 * The phases the planner shows when it opens. Saved phases always win and
 * are returned as they are: same stages, same order, same lengths.
 */
export function plannerPhasesOnOpen(saved: PlannerPhase[], estimate: PlannerEstimate | null | undefined, daysPerWeek: number, startDate?: string, workingPattern?: unknown): PlannerOpening {
    if (saved.length > 0) return { phases: saved, origin: "saved" };
    const suggested = estimateSuggestedPhases(estimate, daysPerWeek, startDate, workingPattern);
    return suggested.length > 0 ? { phases: suggested, origin: "suggested" } : { phases: [], origin: "empty" };
}
