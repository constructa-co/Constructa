import { notFound } from "next/navigation";
import ReviewHost from "./review-host";
import type { Estimate } from "@/app/dashboard/projects/costs/types";
export const dynamic = "force-dynamic";
export default async function QuoteCheckFixture({ searchParams }: { searchParams: Promise<{ count?: string }> }) {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    const query = await searchParams;
    const count = query.count === "12" ? 12 : query.count === "55" ? 55 : 1;
    const estimate: Estimate = { id: "synthetic", project_id: "synthetic", version_name: "Synthetic", overhead_pct: 0, profit_pct: 0, risk_pct: 0, prelims_pct: 0, discount_pct: 0, discount_reason: "", total_cost: 100, is_active: true, is_client_boq: true, estimate_lines: [{ id: "line", estimate_id: "synthetic", description: "Synthetic work", quantity: 1, unit: "item", unit_rate: 100, line_total: 100, trade_section: "General", line_type: "general", pricing_mode: "simple", estimate_line_components: [] }] };
    if (count > 1) {
        estimate.profit_pct = 15;
        estimate.prelims_pct = 5;
        estimate.estimate_lines = Array.from({ length: count }, (_, index) => ({ ...estimate.estimate_lines[0], id: `synthetic-${index}`, description: `Synthetic work ${index + 1}` }));
        estimate.total_cost = count * 100;
    }
    return <main className="mx-auto max-w-3xl p-4"><ReviewHost estimate={estimate} /></main>;
}
