import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import QuoteSenseCheck from "./quote-sense-check";
import type { Estimate } from "./types";
import { workspaceStyles } from "@/lib/workspace-styles";
import { quoteSenseCheck } from "@/lib/quote-sense-check";
const groups = [["review", "Needs a look"], ["not-checked", "Not checked"], ["checked", "Checked current values"]] as const;
describe("D194 row22: scan existing quote checks by state without changing results", () => {
    it.each([["domestic", 12], ["Shoreline-shaped synthetic", 55]] as const)("groups every %s check once with accurate counts", (_name, count) => {
        const estimate = { id: "synthetic", project_id: "fixture", profit_pct: 12, overhead_pct: 8, risk_pct: 3, prelims_pct: 5, discount_pct: 2, is_client_boq: true,
            estimate_lines: Array.from({ length: count }, (_, n) => ({ id: `line-${n}`, quantity: 1, unit_rate: 100, line_total: 100, trade_section: "General", estimate_line_components: [{ total_manhours: 8 }] })) } as unknown as Estimate;
        const before = JSON.stringify(estimate);
        const checks = quoteSenseCheck({ estimate, programme: null, clarifications: "Unsaved access wording", clarificationsUnsaved: true, clientTotal: "", crewSize: "" });
        const html = renderToStaticMarkup(<QuoteSenseCheck estimate={estimate} programme={null} clarifications="Unsaved access wording" clarificationsUnsaved s={workspaceStyles(false)} />);
        for (const [state, title] of groups) {
            const expected = checks.filter(check => check.state === state);
            const group = html.match(new RegExp(`<section[^>]*data-quote-check-group="${state}"[\\s\\S]*?</section>`))?.[0];
            expect(group, title).toBeDefined();
            expect(group).toContain(`${title} (${expected.length})`);
            expect((group!.match(/data-quote-check-id=/g) ?? []).length).toBe(expected.length);
            for (const check of expected) expect(group).toContain(`data-quote-check-id="${check.id}"`);
        }
        for (const check of checks) expect((html.match(new RegExp(`data-quote-check-id="${check.id}"`, "g")) ?? []).length).toBe(1);
        expect(html).toContain("Unsaved clarifications are being reviewed");
        expect(html).toContain("never block saving or change prices, dates or documents");
        expect(html).not.toContain("Review: Review profit");
        expect(html).not.toContain("<button");
        expect(JSON.stringify(estimate)).toBe(before);
    });
    it("keeps the no-estimate check visible and reports zero rather than implying approval", () => {
        const html = renderToStaticMarkup(<QuoteSenseCheck estimate={null} s={workspaceStyles(false)} />);
        expect(html).toContain("Needs a look (0)");
        expect(html).toContain("Not checked (1)");
        expect(html).toContain("Checked current values (0)");
        expect(html).toContain("Save a price line before checking the quote");
        expect(html).not.toMatch(/quote approved|safe to send/i);
    });
});
