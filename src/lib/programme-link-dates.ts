import { addJobWorkingDays, isJobWorkingDay, jobCalendarOffset, nextJobWorkingDayAfter } from "./job-working-pattern";
import { parseIsoDate } from "./programme-date";

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Existing phase JSON carries links. Positive lag waits working days; negative lag overlaps. */
export interface LinkedProgrammePhase {
    startOffset: number;
    calculatedDays: number;
    manualDays: number | null;
    dependsOn?: number[];
    lagDays?: number;
    start_date?: string | null;
}

/** Resolve all predecessors before successors; fail closed on cycles, invalid links or impossible dates. */
export function resolveProgrammeLinkDates<T extends LinkedProgrammePhase>(
    phases: readonly T[], startDate: string, calendar?: unknown,
): T[] | null {
    const parsedBase = parseIsoDate(startDate);
    if (parsedBase === null || phases.length > 200) return null;
    const base: number = parsedBase;
    const next = phases.map(phase => ({ ...phase }));
    const state = new Uint8Array(phases.length);
    function visit(index: number): boolean {
        if (state[index] === 1) return false;
        if (state[index] === 2) return true;
        state[index] = 1;
        const phase = next[index];
        const lag = phase.lagDays ?? 0;
        if (!Number.isInteger(lag) || Math.abs(lag) > 365) return false;
        const rawOffset = phase.startOffset ?? 0;
        if (!Number.isInteger(rawOffset) || rawOffset < 0 || rawOffset > 3650) return false;
        let earliest = base + rawOffset * DAY;
        if (phase.start_date != null) {
            const own = parseIsoDate(phase.start_date);
            if (own === null) return false;
            earliest = own;
        }
        if (phase.dependsOn !== undefined && !Array.isArray(phase.dependsOn)) return false;
        for (const predecessor of phase.dependsOn ?? []) {
            if (!Number.isInteger(predecessor) || predecessor < 0 || predecessor >= phases.length || !visit(predecessor)) return false;
            const pred = next[predecessor];
            const rawDays = pred.manualDays ?? pred.calculatedDays;
            if (!Number.isFinite(rawDays) || rawDays < 0 || rawDays > 3650) return false;
            const days = pred.manualDays != null ? Math.ceil(rawDays) : Math.round(rawDays);
            const finish = addJobWorkingDays(iso(base + pred.startOffset * DAY), Math.max(1, Math.ceil(days)), calendar);
            if (!finish) return false;
            let cursor = days === 0 ? finish : nextJobWorkingDayAfter(finish, calendar);
            if (!cursor) return false;
            if (lag >= 0) {
                for (let step = 0; step < lag && cursor; step++) cursor = nextJobWorkingDayAfter(cursor, calendar);
            } else {
                let remaining = -lag;
                let ms = parseIsoDate(cursor)!;
                for (let guard = 0; remaining > 0 && guard < 5000; guard++) {
                    ms -= DAY;
                    if (ms < base) return false;
                    if (isJobWorkingDay(iso(ms), calendar)) remaining--;
                }
                if (remaining) return false;
                cursor = iso(ms);
            }
            if (!cursor) return false;
            earliest = Math.max(earliest, parseIsoDate(cursor)!);
        }
        if (earliest < base) return false;
        const start = addJobWorkingDays(iso(earliest), 1, calendar);
        const offset = start ? jobCalendarOffset(startDate, start) : null;
        if (offset === null || offset > 3650) return false;
        next[index] = { ...phase, startOffset: offset, ...(phase.start_date !== undefined ? { start_date: start! } : {}) };
        state[index] = 2;
        return true;
    }
    for (let index = 0; index < phases.length; index++) if (!visit(index)) return null;
    return next;
}

/** A blank/unchanged blur is not an instruction to move or save a stage. */
export function editProgrammeLag<T extends LinkedProgrammePhase>(
    phases: readonly T[], index: number, text: string, startDate: string, calendar?: unknown,
): T[] | null {
    if (!phases[index]) return null;
    if (!text.trim()) return [...phases];
    const lagDays = Number(text);
    if (!Number.isInteger(lagDays) || Math.abs(lagDays) > 365) return null;
    if (lagDays === (phases[index].lagDays ?? 0)) return [...phases];
    const next = phases.map((phase, i) => i === index
        ? { ...phase, lagDays, startOffset: 0, ...(phase.start_date != null ? { start_date: startDate } : {}) } : phase);
    return resolveProgrammeLinkDates(next, startDate, calendar);
}

/** Duration and drag edits must not leave an existing overlap impossible. */
export function editLinkedProgrammePhase<T extends LinkedProgrammePhase>(
    phases: readonly T[], index: number, patch: Partial<T>, startDate: string, calendar?: unknown,
): T[] | null {
    if (!phases[index]) return null;
    const next = phases.map((phase, i) => i === index ? { ...phase, ...patch } : phase);
    // Legacy edits retain their existing reconciliation path until link timing is selected.
    return phases.some(phase => phase.lagDays !== undefined)
        ? resolveProgrammeLinkDates(next, startDate, calendar) : next;
}
