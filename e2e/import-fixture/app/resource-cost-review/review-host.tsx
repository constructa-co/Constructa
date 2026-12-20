"use client";

import { useState } from "react";
import AdvancedEstimate from "@/app/dashboard/projects/costs/advanced-estimate";
import { ThemeProvider } from "@/lib/theme-context";
import { buildEstimateLayoutFixture, type EstimateLayoutScenario } from "../estimate-layout/fixture-data";
import type { Estimate, EstimateLineComponent } from "@/app/dashboard/projects/costs/types";

export default function ResourceReviewHost({ scenario }: { scenario: EstimateLayoutScenario }) {
    const [estimates, setEstimates] = useState<Estimate[]>(() => {
        const fixture = buildEstimateLayoutFixture(scenario);
        const estimate = fixture.estimates[0];
        const first = estimate.estimate_lines[0];
        const resource = (id: string, component_type: EstimateLineComponent["component_type"], quantity: number, unit_rate: number, hours: number): EstimateLineComponent => ({
            id, estimate_line_id: first.id, component_type, description: `SYNTH ${component_type} review resource`, quantity, unit: "item", unit_rate,
            line_total: quantity * unit_rate, manhours_per_unit: hours, total_manhours: quantity * hours, sort_order: 0,
        });
        return [{ ...estimate, is_client_boq: true, estimate_lines: estimate.estimate_lines.map((line, i) => i ? line : {
            ...line, estimate_line_components: [resource("review-labour", "labour", 2, 100, 8), resource("review-material", "material", 1, 50, 0), resource("review-extra", "consumable", 1, 10, 0)],
        }) }];
    });
    const [activeTab, setActiveTab] = useState(estimates[0].id);
    const prices = estimates.map(e => ({ id: e.id, total_cost: e.total_cost, lines: e.estimate_lines.map(({ id, quantity, unit_rate, line_total, pricing_mode }) => ({ id, quantity, unit_rate, line_total, pricing_mode })) }));
    return <ThemeProvider initialTheme="system-c"><main className="mx-auto max-w-7xl p-3">
        <p>TEST DATA — real AdvancedEstimate and resource panel; synthetic {scenario === "domestic" ? 12 : 55}-line client bill. Review is local only; browser aborts writes. No account or database.</p>
        <pre data-resource-review-prices className="sr-only">{JSON.stringify(prices)}</pre>
        <AdvancedEstimate estimates={estimates} setEstimates={setEstimates} activeTab={activeTab} setActiveTab={setActiveTab}
            projectId={estimates[0].project_id} orgId="synthetic-review-org" costLibrary={[]} labourRates={[]} rateBuildups={[]} preferredTrades={[]} />
    </main></ThemeProvider>;
}
