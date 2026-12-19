/** Review provenance only. Existing deriveCrewDuration owns all capacity arithmetic. */
import { deriveCrewDuration, type CrewWorkHours } from "./crew-derived-duration";
import { suggestedStageName, type PlannerPhase } from "./planner-phases";
import { readAppliedProgrammeCosts, type AppliedLineInput } from "./programme-costs";
export interface CrewReviewLine extends Omit<AppliedLineInput, "id"> {
    id?: string; pricing_mode?: string;
    estimate_line_components?: Array<{ component_type?: string; total_manhours?: number | null }> | null;
}
export interface CrewReviewEstimate { estimate_lines?: CrewReviewLine[] | null }
export function stageCrewWork(phases: readonly PlannerPhase[], index: number, estimate: CrewReviewEstimate | null) {
    const stage = phases[index];
    const unknown = (reason: string) => ({ known: false as const, work: [{ hoursBasis: "whole_job" as const, hours: null }], reason });
    if (!stage || phases.filter(p => p.name.trim() === stage.name.trim()).length !== 1) return unknown("The stage name is missing or duplicated. Its priced labour cannot be matched safely.");
    const lines = estimate?.estimate_lines?.filter(line => suggestedStageName(line.trade_section) === stage.name.trim()) ?? [];
    if (!lines.length || new Set(lines.map(line => line.trade_section ?? "General")).size !== 1) return unknown("This stage cannot be matched to one priced-work section.");
    const work: CrewWorkHours[] = [];
    for (const line of lines) {
        // With one parent unit, the existing component total is also the whole-line total.
        // Legacy data carries no durable whole-job/per-parent-unit basis tag for other quantities.
        if (line.quantity !== 1 || line.pricing_mode === "simple") return unknown("The labour-hour basis is not confirmed for every priced line. Review is limited to complete one-parent-unit build-ups.");
        const components = line.estimate_line_components;
        if (!components?.length || components.some(c => !c.component_type || !["labour", "plant", "material", "consumable", "temp_works", "subcontract", "consultancy"].includes(c.component_type))) return unknown("Some priced work has no complete labour-hour record.");
        const labour = components.filter(c => c.component_type === "labour");
        if (!labour.length) return unknown("Some priced work has no recorded labour hours; missing effort is not zero.");
        for (const component of labour) {
            const hours = component.total_manhours;
            if (typeof hours !== "number" || !Number.isFinite(hours) || hours < 0) return unknown("A labour component has missing or invalid hours. A partial subtotal is not a stage total.");
            work.push({ hoursBasis: "whole_job", hours });
        }
    }
    try {
        const total = deriveCrewDuration({ work, crewSize: null, productiveHoursPerShift: null }).requiredManhours;
        if (total !== stage.manhours) return unknown("The stage's recorded hours differ from its current priced-work total. Reconcile the stage before calculating.");
    } catch { return unknown("The priced labour hours cannot be represented safely."); }
    return { known: true as const, work, reason: "Complete priced labour totals from one-parent-unit build-ups; each contribution is whole-job hours. One crew shift per working day." };
}
export function stagePlannedCrew(phases: readonly PlannerPhase[], index: number, estimate: CrewReviewEstimate | null): { size: string; hours: string } {
    const blank = { size: "", hours: "" };
    const applied = readAppliedProgrammeCosts((estimate?.estimate_lines ?? []).map((line, i) => ({ ...line, id: line.id ?? `unidentified-${i}` })));
    const inputs = applied.inputs;
    if (!applied.consistent || applied.edited || !inputs || inputs.stages.length !== phases.length || inputs.stages.some((s, i) => s.name !== phases[i].name)) return blank;
    const stage = inputs.stages[index];
    if (!stage || inputs.stages.filter(s => s.name === stage.name).length !== 1 || stage.shifts.length !== 1) return blank;
    const shift = stage.shifts[0], id = stage.crewByShift[shift];
    const matches = inputs.crews.filter(c => c.id === id && c.shift === shift);
    if (matches.length !== 1 || matches[0].operatives === null || matches[0].productiveHoursPerShift === null) return blank;
    return { size: String(matches[0].operatives), hours: String(matches[0].productiveHoursPerShift) };
}
export function crewReviewSourceKey(estimate: CrewReviewEstimate | null) {
    return JSON.stringify(estimate?.estimate_lines?.map(l => [l.id, l.trade_section, l.quantity, l.pricing_mode, l.estimate_line_components, l.notes]) ?? null);
}
