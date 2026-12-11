// TEST ONLY: actual estimate UI with synthetic values, no account or persistence proof.
import { notFound } from "next/navigation";
import EstimateClient from "@/app/dashboard/projects/costs/estimate-client";
import type { Estimate, EstimateLine } from "@/app/dashboard/projects/costs/types";
export const dynamic = "force-dynamic";
export default async function NeutralTotalFixture(props: { searchParams: Promise<{ scenario?: string }> }) {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    const commercial = (await props.searchParams).scenario === "commercial";
    const id = commercial ? "synthetic-commercial-total" : "synthetic-domestic-total";
    const lines: EstimateLine[] = Array.from({ length: commercial ? 55 : 12 }, (_, i) => ({
        id: `synthetic-total-line-${i}`, estimate_id: id, description: `Sample work item ${i + 1}`,
        quantity: 1, unit: "item", unit_rate: 100, line_total: 100,
        trade_section: commercial ? `Section ${i % 16 + 1}` : "Extension", line_type: "general",
        pricing_mode: "simple", estimate_line_components: [],
    }));
    const estimate: Estimate = { id, project_id: id, version_name: "Sample estimate", is_active: true,
        prelims_pct: 10, overhead_pct: 5, risk_pct: 2, profit_pct: 10, discount_pct: 0, discount_reason: "",
        total_cost: lines.length * 100, estimate_lines: lines };
    return <main className="max-w-7xl mx-auto p-3 sm:p-8">
        <p>TEST DATA — synthetic values. No account, save, database or publication tested.</p>
        <EstimateClient estimates={[estimate]} defaultTabId={id} project={{ id, name: "Sample job", client_name: "Sample client", brief_scope: "Made-up scope for a visual check.", is_vat_reverse_charge: commercial }} />
    </main>;
}
