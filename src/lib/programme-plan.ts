/**
 * The canonical pre-contract programme calculation.
 *
 * One function turns a start date and the project's saved phases into the
 * dates, durations and bar positions shown everywhere a proposal programme
 * appears: the programme editor, the publication snapshot, the public
 * proposal and the PDF. Nothing else works out a programme date.
 *
 * Missing working patterns retain the Monday-Friday basis. A saved pattern
 * selects working weekdays; UK regional bank holidays are excluded from working-day
 * counts. Shift/hour capacity uses version 2 patterns.
 */

import { resolveProgrammeLinkDates, type LinkedProgrammePhase } from "./programme-link-dates";
import { parseIsoDate } from "./programme-date";
import {
    addJobWorkingDays, countJobWorkingDays, describeJobWorkingPattern, isDefaultJobWorkingPattern, isJobWorkingDay, isJobWorkingPatternV2,
    jobCapacityMinutes, jobCapacityStartDay, nextJobWorkingDayAfter, programmeWeekUnitCount, resolveJobWorkingPattern, type JobWorkingPattern,
} from "./job-working-pattern";
import {
    programmeCalendarForProject,
    resolveProgrammeCalendar,
    type ProgrammeCalendar,
} from "./job-working-pattern";
import { programmeBankHolidayBasisNote, resolveUkBankHolidayDivision, type UkBankHolidayDivision } from "./uk-bank-holidays";

export { parseIsoDate } from "./programme-date";

export const WORKING_DAYS_PER_WEEK = 5;
export const PROGRAMME_BASIS = "mon_fri_working_days" as const;
export const PROGRAMME_BASIS_NOTE = programmeBankHolidayBasisNote("england-and-wales");

const DAY_MS = 86_400_000;

export interface ProgrammePlanStage {
    name: string;
    /** First and last working day of the stage, YYYY-MM-DD. */
    start_date: string;
    end_date: string;
    working_days: number;
    /** Calendar days from the programme start to the stage start. */
    offset_days: number;
    /** Calendar days the stage spans, first to last day inclusive. */
    span_days: number;
}

interface ProgrammePlanFields {
    start_date: string;
    end_date: string;
    /** Working days from the start to the finish, both included. */
    working_days: number;
    /** Calendar days from the start to the finish, both included. */
    calendar_days: number;
    duration_label: string;
    stages: ProgrammePlanStage[];
}

export type ProgrammePlan = ProgrammePlanFields & (
    | { basis: typeof PROGRAMME_BASIS; working_pattern?: never; bank_holiday_division: UkBankHolidayDivision }
    | { basis: "job_working_days"; working_pattern: JobWorkingPattern; bank_holiday_division: UkBankHolidayDivision }
);

// ── Dates ────────────────────────────────────────────────────────────────────

function toIso(ms: number): string | null {
    const date = new Date(ms);
    if (!Number.isFinite(date.getTime())) return null;
    const iso = date.toISOString().slice(0, 10);
    return parseIsoDate(iso) === ms ? iso : null;
}

export function isWorkingDay(iso: string, calendar?: ProgrammeCalendar | unknown): boolean {
    return isJobWorkingDay(iso, calendar);
}

/** The date a run of working days finishes, or null for an invalid start. */
export function addWorkingDays(startIso: string, workingDays: number, calendar?: ProgrammeCalendar | unknown): string | null {
    return addJobWorkingDays(startIso, workingDays, calendar);
}

/** The first working day after the given date. */
export function nextWorkingDayAfter(iso: string, calendar?: ProgrammeCalendar | unknown): string | null {
    return nextJobWorkingDayAfter(iso, calendar);
}

/** Working days from one date to another, both included. */
export function countWorkingDays(startIso: string, endIso: string, calendar?: ProgrammeCalendar | unknown): number {
    return countJobWorkingDays(startIso, endIso, calendar);
}

// ── Wording ──────────────────────────────────────────────────────────────────

/** "15 working days (3 weeks)" when whole weeks; otherwise "8 working days". */
export function formatWorkingDuration(workingDays: number, rawPattern?: unknown): string {
    const pattern = resolveJobWorkingPattern(rawPattern);
    if (!pattern || !Number.isFinite(workingDays) || !Number.isSafeInteger(Math.round(workingDays))) return "";
    const days = Math.max(0, Math.round(workingDays));
    const dayLabel = `${days} working ${days === 1 ? "day" : "days"}`;
    const weekUnits = programmeWeekUnitCount(pattern);
    if (days > 0 && days % weekUnits === 0) {
        const weeks = days / weekUnits;
        return `${dayLabel} (${weeks} ${weeks === 1 ? "week" : "weeks"})`;
    }
    return dayLabel;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * "Monday 12 October 2026" or, short, "12 Oct 2026". Empty for an invalid
 * date. Written out here rather than left to the machine's locale data, so
 * the server, the browser and the PDF always print the same words.
 */
export function formatPlanDate(iso: string | null | undefined, style: "long" | "short" | "short-month-long" = "long"): string {
    const ms = parseIsoDate(iso);
    if (ms === null) return "";
    const date = new Date(ms);
    const month = MONTHS[date.getUTCMonth()];
    if (style === "long") return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${month} ${date.getUTCFullYear()}`;
    // "12 Oct 2026", or "12 October 2026" without the weekday.
    return `${date.getUTCDate()} ${style === "short" ? month.slice(0, 3) : month} ${date.getUTCFullYear()}`;
}

/** "12 Oct to 23 Oct 2026". The first year is shown only when it differs. */
export function formatDateRange(startIso: string, endIso: string): string {
    const start = parseIsoDate(startIso);
    const end = parseIsoDate(endIso);
    if (start === null || end === null) return "";
    const last = formatPlanDate(endIso, "short");
    if (start === end) return last;
    const from = new Date(start);
    const sameYear = from.getUTCFullYear() === new Date(end).getUTCFullYear();
    const first = sameYear ? `${from.getUTCDate()} ${MONTHS[from.getUTCMonth()].slice(0, 3)}` : formatPlanDate(startIso, "short");
    return `${first} to ${last}`;
}

// ── Reading saved phases ─────────────────────────────────────────────────────

function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function positive(value: unknown): number {
    if (value === null || value === undefined || value === "") return 0;
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * The working-day length of a Programme-tab phase: the contractor's own
 * figure when they set one, otherwise the calculated one. Zero when the
 * phase carries neither.
 */
export function phaseWorkingDays(phase: unknown): number {
    const p = asRecord(phase);
    const raw = p.manualDays;
    if (raw !== null && raw !== undefined && raw !== "") {
        const manual = typeof raw === "number" ? raw : Number(raw);
        // An explicit zero is the contractor's (or a review flag's) answer; it must not fall back to the calculated length.
        if (Number.isFinite(manual) && manual >= 0) return Math.ceil(manual);
    }
    return Math.round(positive(p.calculatedDays));
}

/**
 * A stage the contractor has flagged for review that still has no length. The
 * dated plan leaves it out; draft storage keeps it, and nothing that sends a
 * proposal may.
 */
export function isFlaggedZeroDayStage(phase: unknown): boolean {
    const p = asRecord(phase);
    return p.needsReview === true && phaseWorkingDays(p) === 0 && Math.ceil(positive(p.duration_days)) <= 0;
}

interface ReadPhase {
    name: string;
    /** The date the stage was placed at, before any roll to a working day. */
    anchorIso: string;
    /** Set when the stage came from calendar days rather than working days. */
    calendarBased: boolean;
    startMs: number;
    endMs: number;
    requestedWorkingDays: number;
}

/**
 * One saved phase as dates. Two shapes exist:
 *  - Programme-tab phases: working days, placed by a calendar-day offset
 *    from the project start;
 *  - the earlier proposal timeline: calendar days from the phase's own
 *    start date.
 */
function readPhase(entry: unknown, index: number, programmeStartMs: number | null, calendar: ProgrammeCalendar): ReadPhase | null {
    const pattern = calendar.pattern;
    const p = asRecord(entry);
    const name = typeof p.name === "string" && p.name.trim() ? p.name.trim().slice(0, 200) : `Stage ${index + 1}`;

    const ownStart = parseIsoDate(p.start_date);
    const offset = p.startOffset === null || p.startOffset === undefined ? 0 : Number(p.startOffset);
    const startMs = ownStart !== null
        ? ownStart
        : programmeStartMs !== null && Number.isFinite(offset) && offset >= 0
            ? programmeStartMs + Math.round(offset) * DAY_MS
            : null;
    if (startMs === null) return null;
    const startIso = toIso(startMs);
    if (startIso === null) return null;

    const workingDays = phaseWorkingDays(p);
    if (workingDays > 0) {
        const firstDay = addJobWorkingDays(startIso, 1, calendar);
        const lastDay = addJobWorkingDays(startIso, workingDays, calendar);
        return firstDay === null || lastDay === null ? null
            : { name, anchorIso: startIso, calendarBased: false, startMs: parseIsoDate(firstDay)!, endMs: parseIsoDate(lastDay)!, requestedWorkingDays: workingDays };
    }

    const calendarDays = Math.ceil(positive(p.duration_days));
    if (calendarDays <= 0 || !Number.isSafeInteger(calendarDays)) return null;
    const endMs = startMs + (calendarDays - 1) * DAY_MS;
    return toIso(endMs) === null ? null : { name, anchorIso: startIso, calendarBased: true, startMs, endMs, requestedWorkingDays: calendarDays };
}

/**
 * Version 2 union measured in productive minutes. Counting civil dates
 * overcounts overnight shifts, which touch two dates for one day of work. Each
 * stage occupies a span of the job's own capacity timeline; spans are merged
 * and the merged length is expressed in standard working days. Null when a
 * date cannot be resolved, so the caller can fall back to the date count.
 */
function countCoveredCapacityDays(stages: readonly ReadPhase[], pattern: JobWorkingPattern): number | null {
    if (!isJobWorkingPatternV2(pattern) || stages.length === 0) return null;
    const starts = stages.map(stage => jobCapacityStartDay(stage.anchorIso, pattern));
    if (starts.some(start => start === null)) return null;
    const base = [...starts as string[]].sort()[0];
    const spans: Array<{ from: number; to: number }> = [];
    for (let index = 0; index < stages.length; index += 1) {
        const stage = stages[index];
        const start = starts[index] as string;
        const through = jobCapacityMinutes(base, start, pattern);
        const own = jobCapacityMinutes(start, start, pattern);
        if (through === null || own === null) return null;
        const from = through - own;
        if (stage.calendarBased) {
            const length = jobCapacityMinutes(start, toIso(stage.endMs)!, pattern);
            if (length === null) return null;
            spans.push({ from, to: from + length });
        } else {
            spans.push({ from, to: from + stage.requestedWorkingDays * pattern.standardMinutesPerDay });
        }
    }
    spans.sort((a, b) => a.from - b.from);
    let total = 0;
    let cursor = -Infinity;
    for (const span of spans) {
        const from = Math.max(span.from, cursor);
        if (span.to > from) total += span.to - from;
        cursor = Math.max(cursor, span.to);
    }
    return Math.ceil(total / pattern.standardMinutesPerDay);
}

/** Exact union: merge the stages' date ranges, then count the pattern's working days in each merged range once. */
function countCoveredWorkingDays(stages: readonly ReadPhase[], calendar: ProgrammeCalendar): number {
    const pattern = calendar.pattern;
    const byCapacity = countCoveredCapacityDays(stages, pattern);
    if (byCapacity !== null) return byCapacity;
    const ranges = stages.map(({ startMs, endMs }) => ({ startMs, endMs })).sort((a, b) => a.startMs - b.startMs);
    const merged: Array<{ startMs: number; endMs: number }> = [];
    for (const range of ranges) {
        const last = merged[merged.length - 1];
        if (last && range.startMs <= last.endMs + DAY_MS) last.endMs = Math.max(last.endMs, range.endMs);
        else merged.push({ ...range });
    }
    return merged.reduce((sum, { startMs, endMs }) => sum + countJobWorkingDays(toIso(startMs)!, toIso(endMs)!, calendar), 0);
}

// ── The plan ─────────────────────────────────────────────────────────────────

/**
 * The programme for a start date and saved phases, or null when there is no
 * dated phase to show. Phases without a usable start or duration are left
 * out rather than guessed.
 */
export function computeProgrammePlan(
    startDate: string | null | undefined,
    phases: unknown[] | null | undefined,
    rawPattern?: unknown,
    bankHolidayDivision?: UkBankHolidayDivision | null,
): ProgrammePlan | null {
    const calendar = resolveProgrammeCalendar(rawPattern, bankHolidayDivision);
    if (!calendar) return null;
    const pattern = calendar.pattern;
    if (!Array.isArray(phases) || phases.length === 0) return null;
    // An explicitly undated programme must never acquire dates from a legacy reader.
    if (phases.some(phase => asRecord(phase).timeBasis != null || asRecord(phase).workingDayOffset != null || Object.hasOwn(asRecord(phase), "programmeIntent"))) return null;
    const programmeStartMs = parseIsoDate(startDate);

    // Existing saved proposals retain their dates until links are explicitly edited.
    const linkTimingSelected = phases.some(phase => Object.hasOwn(asRecord(phase), "lagDays")) || !!pattern.blockedDates?.length;
    const hasLinks = linkTimingSelected && phases.some(phase => Array.isArray(asRecord(phase).dependsOn) && (asRecord(phase).dependsOn as unknown[]).length > 0);
    const linked = hasLinks && typeof startDate === "string"
        ? resolveProgrammeLinkDates(phases as LinkedProgrammePhase[], startDate, calendar) : phases;
    if (!linked) return null;
    const read = linked
        .slice(0, 200)
        .map((entry, index) => readPhase(entry, index, programmeStartMs, calendar))
        .filter((phase): phase is ReadPhase => phase !== null);
    if (read.length === 0) return null;

    const startMs = Math.min(...read.map((phase) => phase.startMs));
    const endMs = Math.max(...read.map((phase) => phase.endMs));
    const startIso = toIso(startMs)!;
    const endIso = toIso(endMs)!;
    // Version 2 counts each working day any stage covers once, so overlaps are not doubled and gaps between stages are not counted.
    const workingDays = isJobWorkingPatternV2(pattern)
        ? countCoveredWorkingDays(read, calendar)
        : countJobWorkingDays(startIso, endIso, calendar);

    return {
        ...(isDefaultJobWorkingPattern(pattern)
            ? { basis: PROGRAMME_BASIS }
            : { basis: "job_working_days" as const, working_pattern: pattern }),
        bank_holiday_division: calendar.bankHolidayDivision,
        start_date: startIso,
        end_date: endIso,
        working_days: workingDays,
        calendar_days: Math.round((endMs - startMs) / DAY_MS) + 1,
        duration_label: formatWorkingDuration(workingDays, pattern),
        stages: read.map((phase) => ({
            name: phase.name,
            start_date: toIso(phase.startMs)!,
            end_date: toIso(phase.endMs)!,
            working_days: isJobWorkingPatternV2(pattern)
                ? phase.requestedWorkingDays
                : countJobWorkingDays(toIso(phase.startMs)!, toIso(phase.endMs)!, calendar),
            offset_days: Math.round((phase.startMs - startMs) / DAY_MS),
            span_days: Math.round((phase.endMs - phase.startMs) / DAY_MS) + 1,
        })),
    };
}

/**
 * True when the plan shows every saved phase: none was left out for want of
 * a start or a length. A proposal is only sent when this holds, so a stage
 * the contractor saved can never silently go missing from it.
 */
export function planCoversEveryPhase(plan: { stages: readonly unknown[] } | null, phases: unknown[] | null | undefined): boolean {
    const saved = Array.isArray(phases) ? Math.min(phases.length, 200) : 0;
    return plan !== null && saved > 0 && plan.stages.length === saved;
}

/**
 * The draft-storage version of the check above: stages flagged for review that
 * still have no length may be kept while the contractor works, but every other
 * saved phase must be shown. Proposal publication and readiness keep using
 * planCoversEveryPhase, so a flagged stage still stops a proposal being sent.
 */
export function draftPlanCoversEveryPhase(plan: { stages: readonly unknown[] } | null, phases: unknown[] | null | undefined): boolean {
    if (!Array.isArray(phases) || phases.length === 0) return false;
    const counted = phases.slice(0, 200).filter(phase => !isFlaggedZeroDayStage(phase));
    return counted.length === 0 ? true : planCoversEveryPhase(plan, counted);
}

/** Where a stage's bar sits on a timeline, as percentages of the whole. */
export function stageBar(plan: Pick<ProgrammePlan, "calendar_days">, stage: Pick<ProgrammePlanStage, "offset_days" | "span_days">, minimumPct = 1) {
    const total = Math.max(1, plan.calendar_days);
    const left = Math.min(100, Math.max(0, (stage.offset_days / total) * 100));
    const width = Math.min(100 - left, Math.max(minimumPct, (stage.span_days / total) * 100));
    return { leftPct: Math.round(left * 100) / 100, widthPct: Math.round(width * 100) / 100 };
}

// ── The earlier proposal timeline ────────────────────────────────────────────

/**
 * The six phases the earlier proposal editor seeded on every project. They
 * are a template, not something the contractor decided, so they never count
 * as a programme until one of them has been changed.
 */
export const LEGACY_STARTER_PHASES: ReadonlyArray<{ name: string; duration_days: number; duration_unit: string }> = [
    { name: "Groundworks", duration_days: 14, duration_unit: "Weeks" },
    { name: "Structure", duration_days: 21, duration_unit: "Weeks" },
    { name: "Roofing", duration_days: 14, duration_unit: "Weeks" },
    { name: "First Fix", duration_days: 14, duration_unit: "Weeks" },
    { name: "Plastering", duration_days: 7, duration_unit: "Weeks" },
    { name: "Second Fix & Finish", duration_days: 14, duration_unit: "Weeks" },
];

export interface StarterPhaseSeed {
    name: string;
    duration_days: number;
    duration_unit: string;
}

/**
 * True when the phases are still a seeded starter list, i.e. nothing the
 * contractor has decided. Ids and colours carry no meaning, so they are
 * ignored. Any change to a name, a duration, a duration unit or a start
 * date, or adding or removing a phase, makes it the contractor's programme.
 *
 * Starter phases are seeded with the project start date, or with no start
 * when the project had none at the time. Both count as the seeded start.
 */
export function isUntouchedStarterProgramme(
    phases: unknown[] | null | undefined,
    seeds: readonly StarterPhaseSeed[],
    projectStartDate?: string | null,
): boolean {
    if (!Array.isArray(phases) || phases.length !== seeds.length) return false;
    const seededStart = typeof projectStartDate === "string" ? projectStartDate.trim() : "";
    return phases.every((phase, index) => {
        const p = asRecord(phase);
        const seed = seeds[index];
        const start = typeof p.start_date === "string" ? p.start_date.trim() : "";
        return p.name === seed.name
            && Number(p.duration_days) === seed.duration_days
            && p.duration_unit === seed.duration_unit
            && (start === "" || start === seededStart);
    });
}

export interface ProgrammeSource {
    /** Where the phases came from: the Programme tab, or the earlier proposal timeline. */
    origin: "programme" | "legacy_timeline" | "none";
    phases: unknown[];
}

/**
 * The phases a new proposal would publish. The Programme tab wins when it
 * has anything saved. Otherwise a timeline the contractor edited in the
 * earlier proposal editor is used; the untouched starter template never is.
 */
export function resolveProgrammeSource(project: {
    start_date?: string | null;
    programme_phases?: unknown[] | null;
    gantt_phases?: unknown[] | null;
}): ProgrammeSource {
    if (Array.isArray(project.programme_phases) && project.programme_phases.length > 0) {
        return { origin: "programme", phases: project.programme_phases };
    }
    if (Array.isArray(project.gantt_phases) && project.gantt_phases.length > 0
        && !isUntouchedStarterProgramme(project.gantt_phases, LEGACY_STARTER_PHASES, project.start_date)) {
        return { origin: "legacy_timeline", phases: project.gantt_phases };
    }
    return { origin: "none", phases: [] };
}

/** The programme a new proposal for this project would publish, if it has one. */
export function programmePlanForProject(project: {
    start_date?: string | null;
    programme_phases?: unknown[] | null;
    gantt_phases?: unknown[] | null;
    programme_working_pattern?: unknown;
    region?: string | null;
}): ProgrammePlan | null {
    const calendar = programmeCalendarForProject(project, project.programme_working_pattern);
    if (!calendar) return null;
    return computeProgrammePlan(
        project.start_date,
        resolveProgrammeSource(project).phases,
        calendar,
        calendar.bankHolidayDivision,
    );
}

export function programmeBasisNoteForPlan(plan: ProgrammePlan): string {
    if (plan.basis === PROGRAMME_BASIS) return programmeBankHolidayBasisNote(plan.bank_holiday_division);
    return describeJobWorkingPattern(plan.working_pattern, plan.bank_holiday_division);
}
