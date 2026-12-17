/** Contractor-only display evidence; never changes a phase, calendar or publication. */
import { suggestedStageName, type PlannerPhase } from "./planner-phases";
import { phaseWorkingDays } from "./programme-plan";
import type { CrewReviewEstimate } from "./stage-crew-review";
export interface StageDurationDisplay { label: string | null; placeholder: boolean; manualNote: string | null }
const COMPONENT_TYPES = ["labour", "plant", "material", "consumable", "temp_works", "subcontract", "consultancy"];
export function stageDurationDisplay(phase: PlannerPhase, estimate: CrewReviewEstimate | null, justifiedManual = false): StageDurationDisplay {
    const lines = estimate?.estimate_lines?.filter(line => suggestedStageName(line.trade_section) === phase.name.trim()) ?? [];
    let missing = false;
    let explicitZero = lines.length > 0;
    for (const line of lines) {
        const components = line.estimate_line_components;
        if (!components?.length) { missing = true; explicitZero = false; continue; }
        if (components.some(c => !c || !c.component_type || !COMPONENT_TYPES.includes(c.component_type))) missing = true;
        const labour = components.filter(c => c?.component_type === "labour");
        if (!labour.length) missing = true;
        if (!labour.length || typeof line.quantity !== "number" || !Number.isFinite(line.quantity) || line.quantity < 0) explicitZero = false;
        for (const component of labour) {
            const hours = component.total_manhours;
            if (typeof hours !== "number" || !Number.isFinite(hours) || hours < 0) { missing = true; explicitZero = false; }
            else if (hours !== 0) explicitZero = false;
        }
    }
    // A positive saved stage total remains known regardless of the stricter crew-review eligibility.
    // Only actual matched missing/partial source evidence overrides that saved positive total.
    const knownPositive = Number.isFinite(phase.manhours) && phase.manhours > 0 && !missing;
    if (justifiedManual && typeof phase.manualDays === "number" && phase.manualDays > 0) return { label: null, placeholder: false, manualNote: null };
    const manualNote = typeof phase.manualDays === "number" && Number.isFinite(phase.manualDays) && phase.manualDays >= 0
        ? `Manual chosen: ${phase.manualDays} days; reason unavailable in this view.` : null;
    if (explicitZero && !missing) return { label: "0 working days (known zero)", placeholder: phaseWorkingDays(phase) > 0, manualNote };
    if (knownPositive) return { label: null, placeholder: false, manualNote: null };
    return { label: "Duration unknown, needs review", placeholder: true, manualNote };
}
