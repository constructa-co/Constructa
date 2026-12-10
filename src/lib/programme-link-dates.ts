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
    start_date?: string;
}

/** Resolve all predecessors before successors; fail closed on cycles, invalid links or impossible dates. */
export function resolveProgrammeLinkDates<T extends LinkedProgrammePhase>(
    phases: readonly T[], startDate: string, calendar?: unknown,
): T[] | null {
    const base = parseIsoDate(startDate);
    if (base === null || phases.length > 200) return null;
    const next = phases.map(phase => ({ ...phase }));
    const state = new Uint8Array(phases.length);
    function visit(index: number): boolean {
        if (state[index] === 1) return false;
        if (state[index] === 2) return true;
        state[index] = 1;
        const phase = next[index];
        const lag = phase.lagDays ?? 0;
        if (!Number.isInteger(lag) || Math.abs(lag) > 365) return false;
        if (!Number.isInteger(phase.startOffset) || phase.startOffset < 0 || phase.startOffset > 3650) return false;
        let earliest = base + phase.startOffset * DAY;
        if (phase.start_date !== undefined) {
            const own = parseIsoDate(phase.start_date);
            if (own === null) return false;
            earliest = own;
        }
        for (const predecessor of phase.dependsOn ?? []) {
            if (!Number.isInteger(predecessor) || predecessor < 0 || predecessor >= phases.length || !visit(predecessor)) return false;
            const pred = next[predecessor];
            const days = pred.manualDays ?? pred.calculatedDays;
            if (!Number.isInteger(days) || days < 1 || days > 3650) return false;
            const finish = addJobWorkingDays(iso(base + pred.startOffset * DAY), days, calendar);
            if (!finish) return false;
            let cursor = nextJobWorkingDayAfter(finish, calendar);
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
