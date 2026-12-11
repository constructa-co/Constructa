// TEST ONLY: current-main UI over deterministic synthetic data. No account or save proof.
import { notFound } from "next/navigation";
import EstimateClient from "@/app/dashboard/projects/costs/estimate-client";
import ClientSchedulePage from "@/app/dashboard/projects/schedule/client-page";
import { HomeReviewCaptures } from "@/components/marketing/home-review-captures";
import { HomeReviewCaptures as FrozenHomeReviewCaptures } from "./frozen-home-review-captures";
import ui from "@/components/marketing/phase-one.module.css";
import { PhaseOneFeatures } from "@/components/marketing/phase-one";
import type { Estimate, EstimateLine } from "@/app/dashboard/projects/costs/types";
import type { PlannerPhase } from "@/lib/planner-phases";
export const dynamic = "force-dynamic";
export default async function StyledCaptureFixture(props: { searchParams: Promise<{ scenario?: string; screen?: string }> }) {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    const { scenario, screen } = await props.searchParams;
    if (screen === "public") return <main><PhaseOneFeatures /></main>;
    if (screen === "home" || screen === "home-before") return <main className={`${ui.theme} ${ui.root}`}>
        {screen === "home-before" ? <FrozenHomeReviewCaptures /> : <HomeReviewCaptures />}
    </main>;
    const commercial = scenario === "commercial";
    const id = commercial ? "synthetic-commercial-capture" : "synthetic-domestic-capture";
    const lines: EstimateLine[] = Array.from({ length: commercial ? 55 : 12 }, (_, i) => ({
        id: `synthetic-capture-line-${i}`, estimate_id: id, description: `Sample work item ${i + 1}`,
        quantity: 1, unit: "item", unit_rate: 100, line_total: 100,
        trade_section: commercial ? `Section ${i % 16 + 1}` : "Extension", line_type: "general",
        pricing_mode: "simple", estimate_line_components: [],
    }));
    const estimate: Estimate = { id, project_id: id, version_name: "Sample estimate", is_active: true,
        prelims_pct: 10, overhead_pct: 5, risk_pct: 2, profit_pct: 10, discount_pct: 0, discount_reason: "",
        total_cost: lines.length * 100, estimate_lines: lines };
    const domesticNames = ["Prepare site", "Groundworks", "Build structure", "Roof and windows", "First fix", "Finishes"];
    const phases: PlannerPhase[] = Array.from({ length: commercial ? 16 : 6 }, (_, i) => ({
        name: commercial ? `Sample stage ${i + 1}` : domesticNames[i], startOffset: i * 7,
        manualDays: 5, calculatedDays: 5, manhours: 40, ...(i ? { dependsOn: [i - 1] } : {}),
    }));
    const project = { id, name: commercial ? "Sample commercial fit-out" : "Sample rear extension",
        client_name: "Sample client", brief_scope: "Made-up scope and prices for a visual example only.",
        is_vat_reverse_charge: commercial, start_date: "2027-01-04", programme_phases: phases,
        programme_working_pattern: { version: 1 as const, weekdays: [1, 2, 3, 4, 5] } };
    return <main className="max-w-7xl mx-auto p-3 sm:p-8">
        <p>TEST DATA — current UI, synthetic amounts and dates. No account, save, database or publication tested.</p>
        {screen === "programme" ? <ClientSchedulePage project={project} projectId={id} estimate={null} plannerDraftViewerScope="synthetic-marketing-viewer" />
            : <EstimateClient estimates={[estimate]} defaultTabId={id} project={project} />}
    </main>;
}
