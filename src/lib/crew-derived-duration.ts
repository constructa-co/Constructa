/**
 * D172 unused pure API, intentional one-operative baseline for cloud RED.
 * Selected crew capacity is not used for derived days yet. Existing planner,
 * calendar, feasibility warnings, UI and persisted programmes are unchanged.
 */
import { estimateSectionsFromWork, type PlannerEstimate } from "./planner-phases";

export type CrewWorkHours =
    | { hoursBasis: "per_bill_unit"; quantity: number | null; hours: number | null }
    | { hoursBasis: "whole_job"; hours: number | null };

export interface CrewDurationInput {
    work: readonly CrewWorkHours[];
    crewSize: number | null;
    productiveHoursPerShift: number | null;
    manual?: { workingDays: number; reason: string };
}

export interface CrewDurationResult {
    basis: "one_operative_baseline" | "crew_capacity" | "incomplete";
    durationSource: "calculated" | "manual" | "incomplete";
    requiredManhours: number | null;
    calculatedWorkingDays: number | null;
    workingDays: number | null;
    shortfallManhours: number | null;
    needsReview: boolean;
    manualReason?: string;
    capacityScope: "single_stage_single_crew";
}

function nonnegative(value: number): number {
    if (!Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) throw new RangeError("Work quantities/hours must be finite nonnegative values in range.");
    return value;
}

/** Deliberate RED baseline: known positive hours retain the old one-operative rule. */
export function deriveCrewDuration(input: CrewDurationInput): CrewDurationResult {
    if (!Array.isArray(input.work)) throw new TypeError("Supply explicit work-hour inputs.");
    if (input.crewSize !== null && (!Number.isInteger(input.crewSize) || input.crewSize < 1 || input.crewSize > 1000)) throw new RangeError("Planned crew size must be 1–1000, or unknown.");
    if (input.productiveHoursPerShift !== null && (!Number.isFinite(input.productiveHoursPerShift) || input.productiveHoursPerShift <= 0 || input.productiveHoursPerShift > 24)) throw new RangeError("Productive hours per crew shift must be above 0 and at most 24, or unknown.");
    if (input.manual && (!Number.isSafeInteger(input.manual.workingDays) || input.manual.workingDays < 0 || !input.manual.reason?.trim())) throw new TypeError("A manual duration needs nonnegative integer days and an explicit reason.");
    let unknown = false;
    let total = 0;
    const estimate_lines: NonNullable<PlannerEstimate["estimate_lines"]> = input.work.map((item) => {
        if (item.hoursBasis !== "per_bill_unit" && item.hoursBasis !== "whole_job") throw new TypeError("Confirm per_bill_unit or whole_job hours.");
        const quantity = item.hoursBasis === "per_bill_unit" ? item.quantity : 1;
        if (quantity === null || item.hours === null) unknown = true;
        if (quantity !== null) nonnegative(quantity);
        if (item.hours !== null) nonnegative(item.hours);
        total = nonnegative(total + (quantity ?? 0) * (item.hours ?? 0));
        return { trade_section: "Work", quantity: quantity ?? 0, estimate_line_components: [{ total_manhours: item.hours ?? 0 }] };
    });
    const requiredManhours = unknown ? null : total;
    const hasCrew = input.crewSize !== null && input.productiveHoursPerShift !== null;
    const calculatedWorkingDays = requiredManhours === 0 ? 0 : requiredManhours !== null && hasCrew
        ? estimateSectionsFromWork({ estimate_lines })[0]?.calculatedDays ?? null : null;
    const workingDays = input.manual?.workingDays ?? calculatedWorkingDays;
    const shortfallManhours = requiredManhours !== null && hasCrew && workingDays !== null
        ? Math.max(0, requiredManhours - input.crewSize! * input.productiveHoursPerShift! * workingDays) : null;
    return {
        basis: calculatedWorkingDays === null ? "incomplete" : "one_operative_baseline",
        durationSource: input.manual ? "manual" : calculatedWorkingDays === null ? "incomplete" : "calculated",
        requiredManhours, calculatedWorkingDays, workingDays, shortfallManhours,
        needsReview: requiredManhours === null || !hasCrew || (shortfallManhours ?? 0) > 0,
        ...(input.manual ? { manualReason: input.manual.reason } : {}),
        capacityScope: "single_stage_single_crew",
    };
}
