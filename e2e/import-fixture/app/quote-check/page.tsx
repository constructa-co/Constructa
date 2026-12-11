import { notFound } from "next/navigation";
import ReviewHost from "./review-host";
import type { Estimate } from "@/app/dashboard/projects/costs/types";
export const dynamic = "force-dynamic";
export default function QuoteCheckFixture() {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    const estimate: Estimate = { id: "synthetic", project_id: "synthetic", version_name: "Synthetic", overhead_pct: 0, profit_pct: 0, risk_pct: 0, prelims_pct: 0, discount_pct: 0, discount_reason: "", total_cost: 100, is_active: true, is_client_boq: true, estimate_lines: [{ id: "line", estimate_id: "synthetic", description: "Synthetic work", quantity: 1, unit: "item", unit_rate: 100, line_total: 100, trade_section: "General", line_type: "general", pricing_mode: "simple", estimate_line_components: [] }] };
    return <main className="mx-auto max-w-3xl p-4"><ReviewHost estimate={estimate} /></main>;
}
