import { describe, expect, it } from "vitest";
import { deriveCrewDuration, type CrewDurationInput } from "./crew-derived-duration";

describe("D172 crew-derived working days, synthetic inputs only", () => {
    it("a domestic 12-line job uses two planned operatives instead of the legacy one-operative duration", () => {
        const result = deriveCrewDuration({
            work: Array.from({ length: 12 }, () => ({ hoursBasis: "whole_job" as const, hours: 8 })),
            crewSize: 2, productiveHoursPerShift: 8,
        });
        expect(result.requiredManhours).toBe(96);
        expect(result.workingDays).toBe(6);
    });

    it("a commercial-shaped 55-line build-up scales per-bill-unit hours once and uses an eight-person crew", () => {
        const result = deriveCrewDuration({
            work: Array.from({ length: 55 }, () => ({ hoursBasis: "per_bill_unit" as const, quantity: 2, hours: 4 })),
            crewSize: 8, productiveHoursPerShift: 8,
        });
        expect(result.requiredManhours).toBe(440);
        expect(result.workingDays).toBe(7); // Ceiling of 440 / (8 × 8).
    });

    it("retains the original one-operative 80-person-hour reference", () => {
        expect(deriveCrewDuration({
            work: [{ hoursBasis: "whole_job", hours: 80 }], crewSize: 1, productiveHoursPerShift: 8,
        }).workingDays).toBe(10);
    });

    it("keeps missing hours unknown instead of treating the old five-day placeholder as authority", () => {
        const input: CrewDurationInput = {
            work: [{ hoursBasis: "per_bill_unit", quantity: 2, hours: null }], crewSize: 2, productiveHoursPerShift: 8,
        };
        expect(deriveCrewDuration(input)).toMatchObject({ requiredManhours: null, workingDays: null, needsReview: true });
    });

    it("distinguishes explicitly known zero effort from missing hours", () => {
        expect(deriveCrewDuration({
            work: [{ hoursBasis: "whole_job", hours: 0 }], crewSize: 2, productiveHoursPerShift: 8,
        })).toMatchObject({ requiredManhours: 0, workingDays: 0 });
    });
});

describe("crew capacity boundaries without a calendar or paid-floor engine", () => {
    const reference = (overrides: Partial<CrewDurationInput> = {}): CrewDurationInput => ({
        work: [{ hoursBasis: "whole_job", hours: 80 }], crewSize: 2, productiveHoursPerShift: 8, ...overrides,
    });

    it.each([[2, 5], [4, 3]])("80 person-hours with crew %s gives %s working days", (crewSize, expected) => {
        expect(deriveCrewDuration(reference({ crewSize })).calculatedWorkingDays).toBe(expected);
    });

    it("uses explicit productive hours without an invented eight-hour or paid-gang capacity", () => {
        expect(deriveCrewDuration(reference({ productiveHoursPerShift: 4 })).workingDays).toBe(10);
        expect(deriveCrewDuration(reference()).capacityScope).toBe("single_stage_single_crew");
        expect(() => deriveCrewDuration({ ...reference(), minimumPaidGang: 8 } as CrewDurationInput)).toThrow(TypeError);
    });

    it("multiplies per-unit effort once, while whole-job effort is already the total", () => {
        expect(deriveCrewDuration(reference({ work: [{ hoursBasis: "per_bill_unit", quantity: 10, hours: 8 }] })).requiredManhours).toBe(80);
        expect(deriveCrewDuration(reference({ work: [{ hoursBasis: "whole_job", hours: 80 }] })).requiredManhours).toBe(80);
        expect(() => deriveCrewDuration(reference({ work: [{ hoursBasis: "whole_job", quantity: 10, hours: 8 }] as unknown as CrewDurationInput["work"] }))).toThrow(TypeError);
    });

    it("adds and multiplies source decimals exactly before ceiling, without an epsilon that erases real work", () => {
        expect(deriveCrewDuration(reference({
            work: [{ hoursBasis: "whole_job", hours: 0.1 }, { hoursBasis: "whole_job", hours: 0.2 }],
            crewSize: 1, productiveHoursPerShift: 0.3,
        }))).toMatchObject({ requiredManhours: 0.3, workingDays: 1 });
        expect(deriveCrewDuration(reference({
            work: [{ hoursBasis: "per_bill_unit", quantity: 0.1, hours: 0.2 }],
            crewSize: 1, productiveHoursPerShift: 0.02,
        })).workingDays).toBe(1);
        expect(deriveCrewDuration(reference({
            work: [{ hoursBasis: "whole_job", hours: 0.1 + 0.2 }], crewSize: 1, productiveHoursPerShift: 0.3,
        })).workingDays).toBe(2); // This supplied number is explicitly 0.30000000000000004.
        expect(deriveCrewDuration(reference({
            work: [{ hoursBasis: "per_bill_unit", quantity: 1000, hours: 1e-7 }],
            crewSize: 1, productiveHoursPerShift: 0.0001,
        })).workingDays).toBe(1);
    });

    it("preserves reasoned manual duration and reports the exact implied capacity shortfall", () => {
        expect(deriveCrewDuration(reference({ manual: { workingDays: 3, reason: "Agreed access window" } }))).toMatchObject({
            durationSource: "manual", calculatedWorkingDays: 5, workingDays: 3,
            shortfallManhours: 32, needsReview: true, manualReason: "Agreed access window",
        });
        expect(deriveCrewDuration(reference({ manual: { workingDays: 7, reason: "Curing and sequencing" } }))).toMatchObject({
            calculatedWorkingDays: 5, workingDays: 7, shortfallManhours: 0, needsReview: false,
        });
    });

    it("retains unknowns while allowing an explicitly reasoned manual duration", () => {
        for (const input of [reference({ crewSize: null }), reference({ productiveHoursPerShift: null }), reference({
            work: [{ hoursBasis: "per_bill_unit", quantity: null, hours: 8 }],
        })]) expect(deriveCrewDuration(input)).toMatchObject({ workingDays: null, shortfallManhours: null, needsReview: true });
        expect(deriveCrewDuration(reference({
            work: [{ hoursBasis: "whole_job", hours: null }], manual: { workingDays: 5, reason: "Supplier-led duration" },
        }))).toMatchObject({ requiredManhours: null, workingDays: 5, shortfallManhours: null, needsReview: true });
        expect(deriveCrewDuration(reference({ work: [] })).workingDays).toBe(0);
        expect(deriveCrewDuration(reference({ work: [{ hoursBasis: "per_bill_unit", quantity: 0, hours: 8 }] })).workingDays).toBe(0);
    });

    it("refuses numeric strings, missing fields, invalid bases and inherited/prototype inputs", () => {
        const invalid: unknown[] = [
            { ...reference(), crewSize: "2" }, { ...reference(), productiveHoursPerShift: "8" },
            { ...reference(), crewSize: undefined }, { ...reference(), work: [{ hoursBasis: "whole_job", hours: "80" }] },
            { ...reference(), work: [{ hoursBasis: "whole_job", hours: undefined }] },
            { ...reference(), work: [{ hoursBasis: "per_bill_unit", quantity: "1", hours: 8 }] },
            { ...reference(), work: [{ hoursBasis: "day", hours: 8 }] },
            Object.create(reference()), { ...reference(), work: [Object.create({ hoursBasis: "whole_job", hours: 8 })] },
        ];
        for (const input of invalid) expect(() => deriveCrewDuration(input as CrewDurationInput)).toThrow();
    });

    it("refuses nonfinite, negative and unsafe work/capacity, including overflow and positive underflow", () => {
        for (const value of [-1, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
            expect(() => deriveCrewDuration(reference({ work: [{ hoursBasis: "whole_job", hours: value }] }))).toThrow();
        }
        for (const crewSize of [0, -1, 1.5, 1001, Infinity]) expect(() => deriveCrewDuration(reference({ crewSize }))).toThrow();
        for (const productiveHoursPerShift of [0, -1, 25, Infinity]) expect(() => deriveCrewDuration(reference({ productiveHoursPerShift }))).toThrow();
        expect(() => deriveCrewDuration(reference({ work: [{ hoursBasis: "per_bill_unit", quantity: Number.MAX_SAFE_INTEGER, hours: 2 }] }))).toThrow(RangeError);
        expect(() => deriveCrewDuration(reference({ work: [{ hoursBasis: "whole_job", hours: Number.MAX_SAFE_INTEGER }, { hoursBasis: "whole_job", hours: 1 }] }))).toThrow(RangeError);
        expect(() => deriveCrewDuration(reference({ productiveHoursPerShift: Number.MIN_VALUE }))).toThrow(RangeError);
        expect(() => deriveCrewDuration(reference({ work: [{ hoursBasis: "per_bill_unit", quantity: Number.MIN_VALUE, hours: Number.MIN_VALUE }] }))).toThrow(RangeError);
    });

    it("requires a valid manual reason and integer duration rather than silently restoring a placeholder", () => {
        for (const manual of [
            { workingDays: 5, reason: " " }, { workingDays: -1, reason: "Bad duration" },
            { workingDays: 1.5, reason: "Bad duration" }, { workingDays: Infinity, reason: "Bad duration" },
        ]) expect(() => deriveCrewDuration(reference({ manual }))).toThrow(TypeError);
    });
});
