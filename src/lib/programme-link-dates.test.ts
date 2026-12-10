import { describe, expect, it } from "vitest";
import { editProgrammeLag, resolveProgrammeLinkDates } from "./programme-link-dates";
import { computeProgrammePlan } from "./programme-plan";
import { addJobWorkingDays, countJobWorkingDays, resolveJobWorkingPattern } from "./job-working-pattern";
import { canonicalWorkingPatternComparable, workingPatternsEquivalent } from "./working-pattern-canonical";
import { ProgrammePhaseSchema } from "./validation/schemas";

const phase = (days: number, dependsOn?: number[], lagDays = 0) => ({
    name: "Synthetic stage", startOffset: 0, calculatedDays: days, manualDays: null,
    manhours: days * 8, dependsOn, lagDays,
});
const weekdays = { version: 1, weekdays: [1, 2, 3, 4, 5] };

describe("A5 calendar-aware finish-to-start links", () => {
    it("starts a successor after Friday, skips the blocked Monday and waits a working-day lag", () => {
        const pattern = { ...weekdays, blockedDates: ["2027-01-11"] };
        const phases = [phase(5), phase(1, [0], 1)];
        const linked = resolveProgrammeLinkDates(phases, "2027-01-04", pattern)!;
        expect(linked[1].startOffset).toBe(9); // Wednesday 13 January
        expect(phases[1].startOffset).toBe(0); // input is never mutated
        const plan = computeProgrammePlan("2027-01-04", phases, pattern)!;
        expect(plan.stages.map(stage => stage.start_date)).toEqual(["2027-01-04", "2027-01-13"]);
    });
    it("allows explicit overlap and propagates a dependency whose predecessor is later in the array", () => {
        const linked = resolveProgrammeLinkDates([phase(1, [1], -1), phase(5)], "2027-01-04", weekdays)!;
        expect(linked[0].startOffset).toBe(4); // overlap on Friday, not the next Monday
    });
    it("honours every predecessor and a contractor's later placement", () => {
        const phases = [phase(1), phase(5), { ...phase(1, [0, 1]), startOffset: 14 }];
        expect(resolveProgrammeLinkDates(phases, "2027-01-04", weekdays)![2].startOffset).toBe(14);
    });
    it("rejects self links, rings, out-of-range and noninteger predecessors without hanging", () => {
        for (const phases of [[phase(1, [0])], [phase(1, [1]), phase(1, [0])], [phase(1, [8])], [phase(1, [0.5])]]) {
            expect(resolveProgrammeLinkDates(phases, "2027-01-04", weekdays)).toBeNull();
            expect(computeProgrammePlan("2027-01-04", phases, weekdays)).toBeNull();
        }
    });
    it("rejects impossible dates, oversized lag, fractional lag, and overlap before the job begins", () => {
        expect(resolveProgrammeLinkDates([phase(1)], "2027-02-30", weekdays)).toBeNull();
        for (const lag of [366, -366, 0.5, NaN, -2]) {
            expect(resolveProgrammeLinkDates([phase(1), phase(1, [0], lag)], "2027-01-04", weekdays)).toBeNull();
        }
    });
    it("keeps 1-day and 52-week chains bounded across year end and bank holidays", () => {
        const plan = computeProgrammePlan("2026-12-24", [phase(1), phase(260, [0])], weekdays)!;
        expect(plan.stages[1].start_date).toBe("2026-12-29");
        expect(plan.stages[1].working_days).toBe(260);
        expect(plan.end_date > "2027-12-01").toBe(true);
    });
    it("does not move a deliberately later stage on blank or unchanged keyboard blur", () => {
        const phases = [phase(1), { ...phase(1, [0]), startOffset: 14 }];
        expect(editProgrammeLag(phases, 1, "", "2027-01-04", weekdays)).toEqual(phases);
        expect(editProgrammeLag(phases, 1, "0", "2027-01-04", weekdays)).toEqual(phases);
        expect(editProgrammeLag(phases, 1, "-2", "2027-01-04", weekdays)).toBeNull();
        expect(phases[1].startOffset).toBe(14);
    });
    it("handles zero-length and legacy null-own-date phases without throwing", () => {
        const phases = [{ ...phase(0), start_date: null }, phase(1, [0])];
        expect(resolveProgrammeLinkDates(phases, "2027-01-04", weekdays)![1].startOffset).toBe(0);
        expect(resolveProgrammeLinkDates([{ ...phase(1), dependsOn: "bad" as unknown as number[] }], "2027-01-04", weekdays)).toBeNull();
    });
    it("uses Saturday in a six-day pattern", () => {
        const plan = computeProgrammePlan("2027-01-08", [phase(1), phase(1, [0])], { version: 1, weekdays: [1, 2, 3, 4, 5, 6] })!;
        expect(plan.stages[1].start_date).toBe("2027-01-09");
    });
    it("leaves legacy saved link dates unchanged until timing is explicitly selected", () => {
        const legacy = [{ ...phase(5), lagDays: undefined }, { ...phase(1, [0]), lagDays: undefined }];
        const saved = JSON.parse(JSON.stringify(legacy));
        const plan = computeProgrammePlan("2027-01-04", saved, weekdays)!;
        expect(plan.stages[1].start_date).toBe("2027-01-04");
    });
    it("preserves lag through the real save parser and JSON round trip", () => {
        expect(ProgrammePhaseSchema.parse(JSON.parse(JSON.stringify(phase(2, [0], -1)))).lagDays).toBe(-1);
        expect(ProgrammePhaseSchema.safeParse(phase(2, [0], 366)).success).toBe(false);
    });
});

describe("A5 entered blocked dates", () => {
    it("validates dates, bounds the list and canonicalises duplicate dates", () => {
        expect(resolveJobWorkingPattern({ ...weekdays, blockedDates: ["2027-02-30"] })).toBeNull();
        expect(resolveJobWorkingPattern({ ...weekdays, blockedDates: Array(367).fill("2027-01-05") })).toBeNull();
        expect(resolveJobWorkingPattern({ ...weekdays, blockedDates: ["2027-01-06", "2027-01-05", "2027-01-05"] })?.blockedDates)
            .toEqual(["2027-01-05", "2027-01-06"]);
    });
    it("includes blocked dates in stale-calendar comparisons", () => {
        expect(workingPatternsEquivalent(weekdays, { ...weekdays, blockedDates: ["2027-01-05"] })).toBe(false);
        expect(workingPatternsEquivalent(weekdays, { ...weekdays, blockedDates: [] })).toBe(true);
    });
    it("excludes blocked days from duration and counts without changing the default calendar", () => {
        expect(addJobWorkingDays("2027-01-04", 2, weekdays)).toBe("2027-01-05");
        const blocked = { ...weekdays, blockedDates: ["2027-01-05"] };
        expect(addJobWorkingDays("2027-01-04", 2, blocked)).toBe("2027-01-06");
        expect(countJobWorkingDays("2027-01-04", "2027-01-06", blocked)).toBe(2);
    });
    it("blocks the whole local date, including a night shift's spill", () => {
        const night = { version: 2, timezone: "Europe/London", weekdays: [1, 2, 3, 4, 5, 6],
            intervals: [{ weekday: 1, startMinute: 1320, endMinute: 360 }],
            standardMinutesPerDay: 480, productivityPct: 100, blockedDates: ["2027-01-05"] };
        expect(addJobWorkingDays("2027-01-04", 1, night)).toBe("2027-01-12");
    });
    it("does not count spill from a shift whose start date is blocked", () => {
        const night = { version: 2, timezone: "Europe/London", weekdays: [1, 2],
            intervals: [{ weekday: 1, startMinute: 1320, endMinute: 360 }],
            standardMinutesPerDay: 480, productivityPct: 100, blockedDates: ["2027-01-04"] };
        expect(addJobWorkingDays("2027-01-04", 1, night)).toBe("2027-01-12");
    });
    it("allows a long entered closure on a local-hours calendar", () => {
        const blockedDates = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2027, 0, 4 + i)).toISOString().slice(0, 10));
        const pattern = { version: 2, timezone: "Europe/London", weekdays: [1, 2, 3, 4, 5],
            intervals: [1, 2, 3, 4, 5].map(weekday => ({ weekday, startMinute: 480, endMinute: 960 })),
            standardMinutesPerDay: 480, productivityPct: 100, blockedDates };
        expect(addJobWorkingDays("2027-01-04", 1, pattern)).toBe("2027-02-15");
        expect(() => canonicalWorkingPatternComparable({ ...weekdays, blockedDates: 4 })).not.toThrow();
    });
    it("schedules a domestic six-week and Shoreline-shaped many-stage synthetic case without money edits", () => {
        for (const phases of [Array.from({ length: 6 }, (_, i) => phase(5, i ? [i - 1] : [])),
            Array.from({ length: 16 }, (_, i) => phase(i % 3 + 1, i ? [i - 1] : []))]) {
            const plan = computeProgrammePlan("2027-01-04", phases, weekdays)!;
            expect(plan.stages).toHaveLength(phases.length);
            expect(plan.stages.every(stage => stage.end_date >= stage.start_date)).toBe(true);
        }
    });
});
