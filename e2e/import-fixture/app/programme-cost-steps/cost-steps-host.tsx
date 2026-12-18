"use client";
import ProgrammeCostsPanel from "@/app/dashboard/projects/costs/programme-costs-panel";
import { programmeCostStepsFixture } from "@/lib/__fixtures__/programme-cost-steps";
import { computeProgrammeCosts, programmeCostLineNote, hireDatesForNote } from "@/lib/programme-costs";
import { workspaceStyles } from "@/lib/workspace-styles";
export default function CostStepsHost({ count, missingHours = false, applied, lineCount = 12 }: { count: number; missingHours?: boolean; applied?: "same" | "changed" | "partial_changed" | "partial_same" | "hire_warning_hidden"; lineCount?: number }) {
    const data = programmeCostStepsFixture(count, { missingHours });
    if (applied) {
        const priced = computeProgrammeCosts(data.programme, data.inputs);
        if (!priced.ok) throw new Error(priced.errors.join("; "));
        const base = data.lines[0];
        data.lines = Array.from({ length: lineCount }, (_, i) => ({ ...base, id: `synthetic-work-${i}`, description: `Synthetic work ${i + 1}`, unit_rate: 100, line_total: 100 }));
        data.lines.push(...priced.result.lines.map((line, i) => {
            const hire = priced.result.hires.find(entry => line.key.startsWith(`hire:${entry.id}`));
            return { ...base, id: `synthetic-applied-${i}`, description: line.description, trade_section: "Preliminaries", quantity: line.quantity, unit: line.unit, unit_rate: line.unitRatePence / 100, line_total: line.totalPence / 100, notes: programmeCostLineNote(line, priced.result.signature, data.inputs, hire ? hireDatesForNote(hire) : undefined) };
        }));
        if (applied === "hire_warning_hidden") data.lines = data.lines.map(line => {
            if (!line.notes) return line;
            const note = JSON.parse(line.notes); if (note.hire) note.hire.onHire = "2027-02-28";
            return { ...line, notes: JSON.stringify(note) };
        });
        if (applied === "partial_changed" || applied === "partial_same") data.lines = data.lines.filter(line => line.id !== "synthetic-applied-0");
        data.estimate = { ...data.estimate, estimate_lines: data.lines };
        if ((applied === "changed" || applied === "partial_changed") && Array.isArray(data.programme.programme_phases)) data.programme = { ...data.programme, programme_phases: data.programme.programme_phases.map((phase, i) => i === count - 1 ? { ...phase, manualDays: 3 } : phase) };
    }
    return <ProgrammeCostsPanel projectId={`synthetic-steps-${count}`} estimate={data.estimate} lines={data.lines} programme={data.programme} s={workspaceStyles(false)} initialInputs={data.inputs} defaultOpen
        onApplied={() => { throw new Error("No apply permitted in this offline review."); }}
        apply={async () => ({ ok: false, error: "Offline apply refused; no estimate changed." })} />;
}
