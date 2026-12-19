import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { programmeCostStepsFixture } from "@/lib/__fixtures__/programme-cost-steps";
import { programmeStagesForCosts } from "@/lib/programme-costs";
import { offHireSchedule } from "@/lib/programme-off-hire";
import { workspaceStyles } from "@/lib/workspace-styles";
import { OffHireReview } from "./programme-off-hire-review";
for (const count of [6, 16]) describe(`${count === 6 ? "domestic" : "Shoreline-shaped"} off-hire phone review`, () => {
    function schedule() {
        const data = programmeCostStepsFixture(count);
        data.inputs.hires[0].minimumPeriods = 100;
        const result = offHireSchedule(programmeStagesForCosts(data.programme), data.inputs);
        if (!result.ok) throw new Error(result.reason);
        return result;
    }
    it.each([0, 1, 2])("uses correct notice wording for %i days without mutating hire dates", days => {
        const data = schedule(); data.rows[0].offHireRule = "call_date_plus_notice"; data.rows[0].offHireDays = days;
        const before = JSON.stringify(data);
        const html = renderToStaticMarkup(<OffHireReview schedule={data} s={workspaceStyles(false)} />).replace(/&#x27;/g, "'");
        expect(html).toContain(days ? `off-hire call, then ${days} ${days === 1 ? "day's" : "days'"} notice` : "off-hire call, no notice");
        expect(JSON.stringify(data)).toBe(before);
    });
    it("renders a mobile card retaining the desktop dates, supplier notice and minimum billing", () => {
        const data = schedule();
        data.rows[0].moved = { onHire: 1, plannedOffHire: 2, chargedTo: 3 };
        const before = JSON.stringify(data);
        const html = renderToStaticMarkup(<OffHireReview schedule={data} s={workspaceStyles(false)} />);
        const card = html.match(/<article[^>]*data-off-hire-mobile-card="plant"[^>]*>[\s\S]*?<\/article>/)?.[0];
        expect(card).toBeDefined();
        for (const [cardKey, tableKey, date] of [["on", "on", data.rows[0].onHireDate], ["off", "off", data.rows[0].plannedOffHireDate], ["charged", "charged", data.rows[0].chargedToDate]]) {
            expect(card).toContain(`data-off-hire-card-${cardKey}="${date}"`);
            expect(html).toContain(`data-off-hire-${tableKey}="${date}"`);
        }
        expect(card).toContain("Planned off-hire");
        expect(card).toContain("Supplier charges to");
        expect(card).toContain("minimum hire of 100 applied");
        expect(card).toContain("1 day");
        expect(card).toContain("moved +2");
        expect(JSON.stringify(data)).toBe(before);
    });
    it("keeps a refused hire reason visible without inventing dates", () => {
        const data = schedule();
        const refused = { ...data, rows: data.rows.map(row => ({ ...row, status: "refused" as const, reason: "Select a valid off-hire stage.", onHireDate: null, plannedOffHireDate: null, chargedToDate: null })) };
        const html = renderToStaticMarkup(<OffHireReview schedule={refused} s={workspaceStyles(false)} />);
        const card = html.match(/<article[^>]*data-off-hire-mobile-card="plant"[^>]*>[\s\S]*?<\/article>/)?.[0];
        expect(card).toBeDefined();
        expect(card).toContain("Not worked out:");
        expect(card).toContain("Select a valid off-hire stage.");
        expect(card).not.toContain("data-off-hire-card-on");
    });
});
