import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Estimate } from "./types";
import { EMPTY_PRICE_LINE_DRAFT, NEW_LINE_KEY, draftFromLine, estimatingReducer, initialEstimatingState, type EstimatingState } from "@/lib/simple-estimate";

const current = vi.hoisted(() => ({ state: null as EstimatingState | null }));
vi.mock("@/lib/use-reducer-store", () => ({ useReducerStore: () => [current.state, { getState: () => current.state, dispatch: vi.fn() }] }));
vi.mock("@/lib/theme-context", () => ({ useTheme: () => ({ theme: "dark" }) }));
vi.mock("./simple-actions", () => ({
    saveSimplePriceLineAction: vi.fn(), updateSimplePriceLineAction: vi.fn(),
    deleteSimplePriceLineAction: vi.fn(), savePriceAdjustmentsAction: vi.fn(), loadAdvancedEstimatingDataAction: vi.fn(),
}));

import EstimateClient from "./estimate-client";

function savedState() {
    const estimate: Estimate = {
        id: "estimate", project_id: "job", version_name: "Estimate", is_active: true,
        overhead_pct: 0, profit_pct: 0, risk_pct: 0, prelims_pct: 0, discount_pct: 0,
        discount_reason: "", total_cost: 0,
        estimate_lines: [{ id: "line", estimate_id: "estimate", description: "Example work", quantity: 1,
            unit: "item", unit_rate: 1100, line_total: 1100, trade_section: "General", line_type: "general",
            pricing_mode: "simple", estimate_line_components: [] }],
    };
    return initialEstimatingState([estimate], { pendingEstimateId: "pending" });
}
function markup(state: EstimatingState, vat: { is_vat_reverse_charge?: boolean | null; programme_duration?: string | null } = {}) {
    current.state = state;
    return renderToStaticMarkup(<EstimateClient estimates={[]} project={{ id: "job", name: "Example job", client_name: "", brief_scope: "", ...vat }} />);
}

describe("estimate screen VAT follows the job's reverse-charge setting (D96 S1)", () => {
    const vatRows = (html: string) => ({
        label: html.match(/<dt[^>]*>(VAT \([^<]*\))<\/dt>/)?.[1],
        vat: html.match(/VAT \([^<]*\)<\/dt><dd[^>]*>([^<]+)/)?.[1],
        total: html.match(/Total including VAT<\/dt><dd[^>]*>([^<]+)/)?.[1],
        beforeVat: html.match(/data-contract-sum[^>]*>([^<]+)/)?.[1],
    });

    it("adds 20% VAT when the setting is off, null or absent", () => {
        for (const vat of [{}, { is_vat_reverse_charge: null }, { is_vat_reverse_charge: false }]) {
            expect(vatRows(markup(savedState(), vat))).toEqual({ label: "VAT (20%)", vat: "£220.00", total: "£1,320.00", beforeVat: "£1,100.00" });
        }
    });

    it("adds no VAT when the job is domestic reverse charge, with the same total before VAT", () => {
        expect(vatRows(markup(savedState(), { is_vat_reverse_charge: true }))).toEqual({
            label: "VAT (domestic reverse charge, 0%)", vat: "£0.00", total: "£1,100.00", beforeVat: "£1,100.00",
        });
    });
});

describe("programme and preliminaries hint (D96 S6)", () => {
    const hint = (html: string) => html.match(/<p[^>]*data-programme-prelims-hint[^>]*>([\s\S]*?)<\/p>/)?.[1]?.replace(/<!-- -->/g, "");

    it("shows the saved programme length beside a clear note that prices do not follow it", () => {
        const text = hint(markup(savedState(), { programme_duration: "15 working days (3 weeks)" }));
        expect(text).toContain("Your saved programme is 15 working days (3 weeks).");
        expect(text).toContain("Changing the programme does not change your preliminaries or any price here.");
        expect(text).toContain("check time-related preliminaries");
    });

    it("explains manual review without an invented length when none is saved or reliable", () => {
        for (const vat of [{}, { programme_duration: null }]) {
            const text = hint(markup(savedState(), vat));
            expect(text).toContain("Changing the programme does not change your preliminaries");
            expect(text).not.toMatch(/saved programme is|working day/);
        }
    });

    it("changes no price and leaves the VAT treatment alone", () => {
        const withHint = markup(savedState(), { programme_duration: "5 working days (1 week)", is_vat_reverse_charge: true });
        expect(withHint.match(/data-contract-sum[^>]*>([^<]+)/)?.[1]).toBe("£1,100.00");
        expect(withHint).toContain("VAT (domestic reverse charge, 0%)");
    });
});

describe("in-view estimate total", () => {
    it("repeats the existing summary figure with an honest uncertainty note and no save control", () => {
        const html = markup(savedState());
        const dock = html.match(/<aside[^>]*data-running-total[\s\S]*?<\/aside>/)?.[0];
        expect(dock).toBeDefined();
        const cardValue = html.match(/data-contract-sum[^>]*>([^<]+)/)?.[1];
        expect(cardValue).toBe("£1,100.00");
        expect(dock?.match(/data-in-view-contract-sum[^>]*>([^<]+)/)?.[1]).toBe(cardValue);
        expect(dock).toContain("Total before VAT");
        expect(html).not.toContain("Saved total before VAT");
        expect(html).toContain("Change a line to edit it. Check the save message for each change before using this total.");
        expect(dock).toContain("Check the save message for each change before using this total.");
        expect(dock).not.toContain("data-in-view-draft-contract-sum");
        expect(dock).toMatch(/<details[^>]*open[^>]*data-running-total-disclosure/);
        expect(dock).toMatch(/<summary[^>]*>[\s\S]*Estimate total[\s\S]*data-in-view-contract-sum[^>]*>£1,100\.00[\s\S]*<\/summary>/);
        expect(dock).toMatch(/<div[^>]*data-running-total-values[\s\S]*Total before VAT[\s\S]*Check the save message for each change before using this total\.[\s\S]*<\/div>\s*<\/details>/);
        expect(dock).not.toMatch(/<button|<input|<a /);
    });

    it("keeps the same contract sum on the summary and in the expanded panel", () => {
        const html = markup(savedState());
        const dock = html.match(/<aside[^>]*data-running-total[\s\S]*?<\/aside>/)?.[0] ?? "";
        const amounts = [...dock.matchAll(/data-in-view-contract-sum[^>]*>([^<]+)/g)].map((m) => m[1]);
        expect(amounts).toEqual(["£1,100.00", "£1,100.00"]);
    });

    it("labels a valid unsaved add draft separately without changing saved contract sums", () => {
        const state = estimatingReducer(savedState(), { type: "op/open", key: NEW_LINE_KEY,
            kind: "add", lineId: "unsent", draft: { ...EMPTY_PRICE_LINE_DRAFT, description: "Unsent", amount: "9000" } });
        const html = markup(state);
        expect(html.match(/data-in-view-contract-sum[^>]*>([^<]+)/)?.[1]).toBe("£1,100.00");
        expect(html.match(/data-contract-sum[^>]*>([^<]+)/)?.[1]).toBe("£1,100.00");
        expect(html.match(/data-in-view-draft-contract-sum[^>]*>([^<]+)/)?.[1]).toBe("£10,100.00");
        expect(html).toContain("data-running-total-draft-preview");
        expect(state.ops[NEW_LINE_KEY].draft.amount).toBe("9000");
    });

    it("shows saved and draft figures while a mounted line edit is open", () => {
        const base = savedState();
        const line = base.estimates[0].estimate_lines[0];
        let state = estimatingReducer(base, { type: "op/open", key: line.id, kind: "edit", lineId: line.id, draft: draftFromLine(line) });
        state = estimatingReducer(state, { type: "op/change", key: line.id, patch: { amount: "200" } });
        const html = markup(state);
        expect(html.match(/data-in-view-contract-sum[^>]*>([^<]+)/)?.[1]).toBe("£1,100.00");
        expect(html.match(/data-in-view-draft-contract-sum[^>]*>([^<]+)/)?.[1]).toBe("£200.00");
        expect(html.match(/data-contract-sum[^>]*>([^<]+)/)?.[1]).toBe("£1,100.00");
    });

    it("withholds a draft preview while the open draft is invalid", () => {
        const base = savedState();
        const line = base.estimates[0].estimate_lines[0];
        let state = estimatingReducer(base, { type: "op/open", key: line.id, kind: "edit", lineId: line.id, draft: draftFromLine(line) });
        state = estimatingReducer(state, { type: "op/change", key: line.id, patch: { amount: "0" } });
        const html = markup(state);
        expect(html.match(/data-in-view-contract-sum[^>]*>([^<]+)/)?.[1]).toBe("£1,100.00");
        expect(html).not.toContain("data-in-view-draft-contract-sum");
        expect(html).toContain("Check the save message for each change before using this total.");
    });

    it("labels a valid unsaved adjustment draft in the dock without changing saved contract sums", () => {
        let state = savedState();
        state = estimatingReducer(state, { type: "adjustments/change", patch: { overhead: "10", profit: "15" } });
        const html = markup(state);
        expect(html.match(/data-in-view-contract-sum[^>]*>([^<]+)/)?.[1]).toBe("£1,100.00");
        expect(html.match(/data-contract-sum[^>]*>([^<]+)/)?.[1]).toBe("£1,100.00");
        expect(html.match(/data-in-view-draft-contract-sum[^>]*>([^<]+)/)?.[1]).toBe("£1,391.50");
        expect(html).toContain("data-running-total-draft-preview");
    });
});
