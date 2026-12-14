import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import QuoteSenseCheck from "./quote-sense-check";
import type { Estimate } from "./types";
import { workspaceStyles } from "@/lib/workspace-styles";
import { quoteSenseCheck } from "@/lib/quote-sense-check";

describe("advisory current-state wording", () => {
  it.each([["domestic", 12, 175], ["Shoreline-shaped synthetic", 55, 10000]] as const)("does not certify unconfirmed %s values as saved", (_name, count, rate) => {
    const estimate = { id: "synthetic", project_id: "fixture", profit_pct: 12, overhead_pct: 8, risk_pct: 3, prelims_pct: 5, discount_pct: 2, is_client_boq: true, estimate_lines: Array.from({length: count}, (_, n) => ({ id: String(n), quantity: 1, unit_rate: rate, line_total: rate, trade_section: "General", estimate_line_components: [{ total_manhours: 8 }] })) } as unknown as Estimate;
    const before = JSON.stringify(estimate);
    const html = renderToStaticMarkup(<QuoteSenseCheck estimate={estimate} clarifications="Confirmed access wording" s={workspaceStyles(false)} />);
    expect(html).toContain("Review the estimate values currently shown");
    expect(html).toContain("may include unconfirmed Advanced edits");
    expect(html).not.toMatch(/Checked saved fact|Review the saved estimate|Open price edits are not included/);
    const checks = quoteSenseCheck({ estimate, clarifications: "Confirmed access wording", clientTotal: String(count * rate), crewSize: "2" });
    for (const id of ["hours", "margin"]) expect(checks.find(c => c.id === id)?.text).not.toMatch(/saved build-ups|saved total/);
    expect(checks.find(c => c.id === "client-total")?.state).toBe("checked");
    expect(JSON.stringify(estimate)).toBe(before);
  });
});
