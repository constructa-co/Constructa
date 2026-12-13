// TEST ONLY: installed by the existing fail-closed import-fixture harness.
// Saved synthetic rows, real EstimateClient and CSS. No save/action/auth/DB proof.
import { notFound } from "next/navigation";
import EstimateClient from "@/app/dashboard/projects/costs/estimate-client";
import type { Estimate, EstimateLine } from "@/app/dashboard/projects/costs/types";

export const dynamic = "force-dynamic";
export default async function TotalsReviewPage(props: { searchParams: Promise<{ scenario?: string }> }) {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    const commercial = (await props.searchParams).scenario === "commercial";
    const id = "synthetic-totals-estimate";
    const line = (index: number, description: string, amount: number, section: string): EstimateLine => ({
        id: `synthetic-line-${index}`, estimate_id: id, description, quantity: 1, unit: "item",
        unit_rate: amount, line_total: amount, trade_section: section, line_type: "general",
        pricing_mode: "simple", estimate_line_components: [],
    });
    const lines = Array.from({ length: commercial ? 55 : 12 }, (_, i) =>
        line(i, `TEST DATA Work item ${i + 1}`, 100, commercial ? `Section ${i % 16 + 1}` : "Extension"));
    const prelims = commercial ? [["Minimum paid gang", 4500], ["Supervision", 1800], ["Plant hire", 425], ["Delivery and collection", 80]] as const
        : [["Site setup", 120.55]] as const;
    prelims.forEach(([description, amount], i) => lines.push(line(100 + i, `TEST DATA ${description}`, amount, "Preliminaries")));
    const estimate: Estimate = {
        id, project_id: "synthetic-totals-job", version_name: "Synthetic estimate", is_active: true,
        prelims_pct: 0, overhead_pct: 0, risk_pct: 0, profit_pct: 0, discount_pct: 0, discount_reason: "",
        total_cost: lines.reduce((sum, row) => sum + (row.line_total ?? 0), 0), estimate_lines: lines,
    };
    return <main className="max-w-5xl mx-auto p-3 sm:p-8">
        <p>TEST DATA — real estimate screen; synthetic saved rows. No account, database, save or publication tested.</p>
        <EstimateClient estimates={[estimate]} defaultTabId={id} project={{ id: estimate.project_id,
            name: commercial ? "Synthetic commercial fit-out" : "Synthetic domestic extension",
            client_name: "Synthetic client", brief_scope: "Synthetic scope for totals wording review.",
            is_vat_reverse_charge: commercial }} />
    </main>;
}
