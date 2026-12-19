/** Contractor-only display evidence; never changes a phase, calendar or publication. */
import { suggestedStageName, type PlannerPhase } from "./planner-phases";
import { phaseWorkingDays } from "./programme-plan";
import type { CrewReviewEstimate } from "./stage-crew-review";
import { readAppliedProgrammeCosts } from "./programme-costs";
export interface StageDurationDisplay { label: string | null; placeholder: boolean; manualNote: string | null }
const COMPONENT_TYPES = ["labour", "plant", "material", "consumable", "temp_works", "subcontract", "consultancy"];
export function stageDurationDisplay(phase: PlannerPhase, estimate: CrewReviewEstimate | null, justifiedManual = false): StageDurationDisplay {
    const lines = estimate?.estimate_lines?.filter(line => suggestedStageName(line.trade_section) === phase.name.trim()) ?? [];
    // Only the existing reader's intact applied set can identify a componentless cost line.
    // Names, tags alone and duplicate/missing IDs never confer that exemption.
    const allLines = estimate?.estimate_lines ?? [];
    const applied = readAppliedProgrammeCosts(allLines.map(line => ({ ...line, id: line.id ?? "" })));
    const appliedIds = applied.inputs && applied.consistent && !applied.edited && applied.signature !== null && applied.signature === applied.appliedSignature
        ? new Set(applied.lineIds.filter(id => id.trim() !== "" && allLines.filter(line => line.id === id).length === 1)) : new Set<string>();
    let incidental = false;
    let positiveLabour = false;
    let missing = false;
    let explicitZero = lines.length > 0;
    for (const line of lines) {
        const components = line.estimate_line_components;
        if (!components?.length) {
            explicitZero = false;
            if (line.id && appliedIds.has(line.id)) incidental = true;
            else missing = true;
            continue;
        }
        if (components.some(c => !c || !c.component_type || !COMPONENT_TYPES.includes(c.component_type))) missing = true;
        const labour = components.filter(c => c?.component_type === "labour");
        if (!labour.length) {
            incidental = true;
            const typedNonLabour = line.pricing_mode !== "simple" && components.every(c => ["material", "plant", "subcontract"].includes(c?.component_type ?? ""));
            if (!typedNonLabour && !(line.id && appliedIds.has(line.id))) missing = true;
        }
        if (!labour.length || typeof line.quantity !== "number" || !Number.isFinite(line.quantity) || line.quantity < 0) explicitZero = false;
        for (const component of labour) {
            const hours = component.total_manhours;
            if (typeof hours !== "number" || !Number.isFinite(hours) || hours < 0) { missing = true; explicitZero = false; }
            else if (hours !== 0) { explicitZero = false; positiveLabour = true; }
        }
    }
    // Incidental no-labour records are not themselves proof of productive effort.
    // This exemption needs a complete positive labour witness in the same matched stage.
    if (incidental && !positiveLabour) missing = true;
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
