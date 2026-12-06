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
