"use client";
import ProgrammeCostsPanel from "@/app/dashboard/projects/costs/programme-costs-panel";
import { programmeCostStepsFixture } from "@/lib/__fixtures__/programme-cost-steps";
import { workspaceStyles } from "@/lib/workspace-styles";
export default function CostStepsHost({ count, missingHours = false }: { count: number; missingHours?: boolean }) {
    const data = programmeCostStepsFixture(count, { missingHours });
    return <ProgrammeCostsPanel projectId={`synthetic-steps-${count}`} estimate={data.estimate} lines={data.lines} programme={data.programme} s={workspaceStyles(false)} initialInputs={data.inputs} defaultOpen
        onApplied={() => { throw new Error("No apply permitted in this offline review."); }}
        apply={async () => ({ ok: false, error: "Offline apply refused; no estimate changed." })} />;
}
