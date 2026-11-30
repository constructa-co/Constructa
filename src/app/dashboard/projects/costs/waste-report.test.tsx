import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import WasteReport from "./waste-report";
import type { WasteReportLine } from "@/lib/material-waste";

// D134: the internal waste report in Advanced estimating.

const resources = [
    { id: "boards", description: "Boards", component_type: "material", quantity: 20, unit: "nr", unit_rate: 2, waste_pct: 10 },
    { id: "fixings", description: "Fixings", component_type: "material", quantity: 10, unit: "nr", unit_rate: 1, waste_pct: 0 },
    { id: "fitter", description: "Fitter", component_type: "labour", quantity: 2, unit: "day", unit_rate: 100, waste_pct: 0 },
];
const line = (over: Partial<WasteReportLine> = {}): WasteReportLine => ({
    id: "line", description: "Fit cupboards", trade_section: "Carpentry", quantity: 10, unit: "m2", unit_rate: 25, estimate_line_components: resources, ...over,
});

describe("D134 internal waste report", () => {
    it("renders nothing when no material carries waste", () => {
        expect(renderToStaticMarkup(<WasteReport lines={[line({ estimate_line_components: resources.map(r => ({ ...r, waste_pct: 0 })) })]} />)).toBe("");
    });

    it("shows each allowance, the totals and that it is internal", () => {
        const html = renderToStaticMarkup(<WasteReport lines={[line()]} />);
        expect(html).toContain("Waste report (internal)");
        expect(html).toContain("never shown to the client as its own line");
        expect(html).toContain("Boards");
        expect(html).not.toContain("Fixings");
        expect(html).not.toContain("Fitter");
        expect(html).toMatch(/data-waste-base-total="true">£40\.00/);
        expect(html).toMatch(/data-waste-allowance-total="true">£4\.00/);
    });

    it("flags a line whose saved rate does not yet include the waste, and not one that does", () => {
        expect(renderToStaticMarkup(<WasteReport lines={[line({ unit_rate: 25 })]} />)).toContain("saved £25.00, build-up £25.40 per unit");
        expect(renderToStaticMarkup(<WasteReport lines={[line({ unit_rate: 25.4 })]} />)).not.toContain("data-waste-not-applied");
    });
});
