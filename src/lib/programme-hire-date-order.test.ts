import { describe, expect, it } from "vitest";
import { computeProgrammeCosts, hireCost, programmeStagesForCosts, type HireInput, type HireUnit, type OffHireRule, type ProgrammeCostSource } from "./programme-costs";

// Synthetic programme shapes, not private benchmark data or a 55-line derivation.
const scenarios = [{ name: "domestic", count: 6 }, { name: "Shoreline-shaped", count: 16 }];
function context(count: number) {
    const source: ProgrammeCostSource = {
        start_date: "2027-03-01", region: "England",
        programme_phases: Array.from({ length: count }, (_, i) => ({ name: `Stage ${i + 1}`, calculatedDays: 5, manualDays: null, manhours: 40, startOffset: i * 2 })),
    };
    const plan = programmeStagesForCosts(source);
    if (!plan.ok) throw new Error(plan.reason);
    return { source, ...plan };
}
function hire(unit: HireUnit, rule: OffHireRule, patch: Partial<HireInput> = {}): HireInput {
    return { id: "plant", description: "Synthetic plant", unit, ratePence: 12000,
        chargeableDays: unit === "day" ? "calendar" : null,
        partPeriodRule: unit === "week" || unit === "four_week" || unit === "month" ? "whole_period" : null,
        minimumPeriods: 1, onHire: { kind: "date", date: "2027-03-02" }, offHire: { kind: "date", date: "2027-03-01" },
        offHireRule: rule, offHireDays: 2, deliveryPence: 6500, collectionPence: 6500, ...patch };
}
for (const scenario of scenarios) describe(`${scenario.name}: hire event chronology`, () => {
    const { source, stages, calendar } = context(scenario.count);
    for (const rule of ["call_date_plus_notice", "collection_date"] as const) {
        for (const unit of ["day", "week", "four_week", "month", "per_hire"] as const) {
            it(`refuses reversed off-hire with ${rule}, even when extra days produce a positive ${unit} charge`, () => {
                const item = hire(unit, rule);
                const before = structuredClone(item);
                expect(hireCost(item, stages, calendar)).toMatchObject({ ok: false, error: expect.stringContaining("off-hire date is before") });
                expect(item).toEqual(before);
            });
        }
    }
    it("refuses reversed stage anchors through the real programme-cost entry point", () => {
        const item = hire("week", "call_date_plus_notice", { onHire: { kind: "stage_start", stage: 1, stageName: "Stage 2" }, offHire: { kind: "stage_start", stage: 0, stageName: "Stage 1" }, offHireDays: 7 });
        const settings = { version: 2, stages: stages.map(stage => ({ name: stage.name, shifts: ["day"], costedOperatives: null, crewByShift: { day: null, night: null } })), crews: [], gangFloors: [], supervision: [], hires: [item] };
        const before = structuredClone({ source, settings });
        const result = computeProgrammeCosts(source, settings);
        expect(result).toMatchObject({ ok: false, errors: [expect.stringContaining("off-hire date is before")] });
        expect("result" in result).toBe(false);
        expect({ source, settings }).toEqual(before);
    });
    it("refuses reversed events even when accepted on-hire text is padded", () => {
        expect(hireCost(hire("day", "call_date_plus_notice", { onHire: { kind: "date", date: " 2027-03-05" }, offHireDays: 7 }), stages, calendar)).toMatchObject({ ok: false, error: expect.stringContaining("off-hire date is before") });
    });
    it("normalises a valid padded off-hire date before chronology and billing", () => {
        expect(hireCost(hire("day", "collection_date", { onHire: { kind: "date", date: "2027-03-01" }, offHire: { kind: "date", date: " 2027-03-03 " }, offHireDays: 0 }), stages, calendar)).toMatchObject({ ok: true, result: { onHireDate: "2027-03-01", offHireDate: "2027-03-03", billingEndDate: "2027-03-03", periods: 3, totalPence: 49000 } });
    });
    it("compares accepted timestamp text as its existing parsed calendar date", () => {
        expect(hireCost(hire("day", "call_date_plus_notice", { onHire: { kind: "date", date: "2027-03-02T15:00:00Z" }, offHire: { kind: "date", date: "2027-03-02" }, offHireDays: 1 }), stages, calendar)).toMatchObject({ ok: true, result: { onHireDate: "2027-03-02", offHireDate: "2027-03-02", periods: 2, totalPence: 37000 } });
    });
    it("normalises dates before calendar-month period arithmetic", () => {
        expect(hireCost(hire("month", "collection_date", { onHire: { kind: "date", date: " 2027-03-02 " }, offHire: { kind: "date", date: "2027-04-01" }, offHireDays: 0 }), stages, calendar)).toMatchObject({ ok: true, result: { onHireDate: "2027-03-02", periods: 1, totalPence: 25000 } });
    });
    it("retains valid same-day hire plus notice and transport arithmetic", () => {
        expect(hireCost(hire("day", "call_date_plus_notice", { offHire: { kind: "date", date: "2027-03-02" } }), stages, calendar)).toMatchObject({ ok: true, result: { onHireDate: "2027-03-02", offHireDate: "2027-03-02", billingEndDate: "2027-03-04", periods: 3, hirePence: 36000, totalPence: 49000 } });
    });
});
