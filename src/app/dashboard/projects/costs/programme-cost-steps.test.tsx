import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { workspaceStyles } from "@/lib/workspace-styles";
import { programmeCostStepsFixture } from "@/lib/__fixtures__/programme-cost-steps";
import { computeProgrammeCosts } from "@/lib/programme-costs";
vi.mock("./programme-costs-actions", () => ({ applyProgrammeCostsAction: vi.fn() }));
import ProgrammeCostsPanel from "./programme-costs-panel";
for (const count of [6, 16]) describe(`${count === 6 ? "domestic" : "Shoreline-shaped"} cost-entry steps`, () => {
    it("keeps planned-crew advisories outside the closed labour section", () => {
        const data = programmeCostStepsFixture(count);
        data.inputs.crews[0].productiveHoursPerShift = 30;
        const html = renderToStaticMarkup(<ProgrammeCostsPanel projectId="synthetic" estimate={data.estimate} lines={data.lines} programme={data.programme} s={workspaceStyles(false)} initialInputs={data.inputs} defaultOpen onApplied={() => {}} />);
        const section = html.indexOf('data-programme-cost-step="labour"');
        const close = html.indexOf("</details>", section);
        const advisory = html.indexOf("data-programme-crew-issues");
        expect(section).toBeGreaterThanOrEqual(0);
        expect(advisory).toBeGreaterThan(close);
        expect(html).toContain("productive hours per shift must be more than 0 and no more than 24");
    });
    it("collapses data entry while retaining the review, duplicate warning and unchanged inputs", () => {
        const data = programmeCostStepsFixture(count);
        const before = JSON.stringify(data);
        const priced = computeProgrammeCosts(data.programme, data.inputs);
        const html = renderToStaticMarkup(<ProgrammeCostsPanel projectId="synthetic" estimate={data.estimate} lines={data.lines} programme={data.programme} s={workspaceStyles(false)} initialInputs={data.inputs} defaultOpen onApplied={() => {}} />);
        for (const id of ["labour", "attendance", "hire"]) {
            const opening = html.match(new RegExp(`<details[^>]*data-programme-cost-step="${id}"[^>]*>`))?.[0];
            expect(opening, id).toBeDefined();
            expect(opening).not.toMatch(/\bopen(?:=|[ >])/);
        }
        expect(html).toContain("1. Labour and planned crews");
        expect(html).toContain("2. Paid attendance and supervision");
        expect(html).toContain("3. Plant and supplier hire");
        expect(html).toContain('data-programme-costs-review');
        expect(html).toContain('data-programme-costs-duplicates');
        expect(html).toContain("Site supervision");
        expect(html).toContain('aria-describedby="programme-costs-double-charge-guidance"');
        expect(html).toContain('id="programme-costs-double-charge-guidance"');
        expect(html).toContain("the same labour or hire twice");
        expect(html).toContain("Apply programme costs to the estimate");
        expect(JSON.stringify(data)).toBe(before);
        expect(computeProgrammeCosts(data.programme, data.inputs)).toEqual(priced);
    });
});
