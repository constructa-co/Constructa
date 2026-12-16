import { describe, expect, it } from "vitest";
import { estimateSectionsFromWork, estimateSuggestedPhases, plannerPhasesOnOpen, plannerReviewStageIndexes } from "./planner-phases";

const line = (quantity: number, hours: number, section = "Measured works") => ({ trade_section: section, quantity, estimate_line_components: [{ total_manhours: hours }] });
const invalid = [
    ["negative hours cancel valid work", 1, -32],
    ["negative quantity", -2, 4],
    ["not-a-number hours", 1, Number.NaN],
    ["infinite hours", 1, Number.POSITIVE_INFINITY],
    ["not-a-number quantity", Number.NaN, 4],
    ["infinite quantity", Number.POSITIVE_INFINITY, 4],
    ["unsafe multiplication", Number.MAX_SAFE_INTEGER, 8],
] as const;

describe("programme suggestions reject unusable labour inputs, not price credits as negative work", () => {
    for (const count of [12, 55]) {
        it.each(invalid)(`${count}-row sample: %s flags the affected section instead of giving it plausible days`, (_name, quantity, hours) => {
            const rows = Array.from({ length: count }, () => line(2, 4));
            rows[0] = line(quantity, hours);
            rows.push(line(1, 24, "Unaffected finish"));
            const before = rows.map(row => ({ ...row, estimate_line_components: row.estimate_line_components.map(c => ({ ...c })) }));
            const phases = estimateSuggestedPhases({ estimate_lines: rows }, 5);
            expect(phases[0]).toMatchObject({ name: "Measured works", calculatedDays: 0, manualDays: null, manhours: 0, needsReview: true });
            expect(phases[1]).toMatchObject({ name: "Unaffected finish", calculatedDays: 3, manhours: 24 });
            expect(plannerReviewStageIndexes(phases)).toEqual([0]);
            expect(rows).toEqual(before);
            expect(phases.every(p => Number.isFinite(p.calculatedDays) && Number.isFinite(p.manhours))).toBe(true);
        });
        it(`${count}-row valid quantities and labour retain their exact existing suggestion`, () => {
            const [stage] = estimateSectionsFromWork({ estimate_lines: Array.from({ length: count }, () => line(2, 4)) });
            expect(stage).toEqual({ name: "Measured works", calculatedDays: count, manualDays: null, manhours: count * 8 });
        });
    }
    it("does not replace a saved programme even when the estimate has unusable inputs", () => {
        const saved = [{ name: "Contractor dates", calculatedDays: 8, manualDays: 9, manhours: 72, startOffset: 4 }];
        expect(plannerPhasesOnOpen(saved, { estimate_lines: [line(1, -1)] }, 5)).toEqual({ origin: "saved", phases: saved });
    });
    it("retains existing explicit zero-quantity review and missing-hours placeholder behaviour", () => {
        expect(estimateSectionsFromWork({ estimate_lines: [line(0, 4)] })[0]).toMatchObject({ calculatedDays: 0, needsReview: true });
        expect(estimateSectionsFromWork({ estimate_lines: [line(1, 0)] })[0]).toMatchObject({ calculatedDays: 5, manhours: 0 });
    });
});
