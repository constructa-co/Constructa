import type { Estimate } from "@/app/dashboard/projects/costs/types";
import { computeContractSum, roundMoney, toNumber } from "./financial";
import { programmeStagesForCosts, type ProgrammeCostSource } from "./programme-costs";
import { readProgrammeInclusion } from "./programme-inclusion";

export type QuoteCheck = { id: string; state: "review" | "not-checked" | "checked"; text: string };
export type QuoteCheckInput = {
    estimate: Estimate | null;
    programme?: ProgrammeCostSource | null;
    clarifications?: string | null;
    clarificationsUnsaved?: boolean;
    /** Review-only reference, never a stored price or inferred client total. */
    clientTotal: string;
    crewSize: string;
};

function reviewNumber(text: string): number | null {
    if (!/^\d+(?:\.\d{1,2})?$/.test(text.trim())) return null;
    const n = Number(text.trim());
    return Number.isFinite(n) && n >= 0 && n <= 1e12 ? n : null;
}

/** Read-only warnings about the current estimate values (which may be optimistic). No write, price mutation or save gate. */
export function quoteSenseCheck(input: QuoteCheckInput): QuoteCheck[] {
    const { estimate, programme } = input;
    if (!estimate) return [{ id: "estimate", state: "not-checked", text: "Save a price line before checking the quote. These notes never stop you saving." }];
    const lines = estimate.estimate_lines;
    const checks: QuoteCheck[] = [];
    const client = reviewNumber(input.clientTotal);
    const lineTotal = roundMoney(lines.reduce((sum, line) => sum + toNumber(line.line_total), 0));
    const importCheck = estimate.is_client_boq === true;
    checks.push({ id: "client-total", state: !importCheck || client === null ? "not-checked" : Math.abs(lineTotal - client) > 0.009 ? "review" : "checked",
        text: !importCheck ? "Client total not checked: this estimate is not marked as an imported client BoQ."
            : client === null ? "Client total not checked: enter the client's whole-bill total before VAT and adjustments. Import-preview totals are not retained with the estimate."
            : Math.abs(lineTotal - client) > 0.009 ? `Imported price lines total £${lineTotal.toFixed(2)}; the client reference is £${client.toFixed(2)}. Check the difference before sending. This compares line amounts only, before VAT and adjustments.`
            : "Imported line amounts match your client reference to the penny, before VAT and adjustments. This is not a row-by-row reconciliation." });
    const sum = computeContractSum(estimate, lines);
    const hasPrelims = sum.prelimsTotal > 0;
    checks.push({ id: "prelims", state: hasPrelims ? "checked" : "review", text: hasPrelims ? "A preliminaries allowance or priced preliminaries is present. Check it covers this job." : "No positive preliminaries are priced. Check site setup, supervision, welfare, hire and logistics; they may be bundled into your prices." });
    const hours = lines.reduce((sum, line) => sum + line.estimate_line_components.reduce((total, c) => total + Math.max(0, toNumber(c.total_manhours)), 0), 0);
    checks.push({ id: "hours", state: hours > 0 ? "checked" : "review", text: hours > 0 ? `${hours.toFixed(2)} labour hours are recorded in current build-ups. Check all labour is covered.` : "No labour hours are recorded in current build-ups. One-price lines can include labour without recording its hours; check before relying on the programme." });
    const inclusion = readProgrammeInclusion(programme?.programme_phases);
    const stages = programme ? programmeStagesForCosts(programme) : null;
    const included = inclusion.intent === "include" && inclusion.phases.length > 0;
    checks.push({ id: "programme", state: included && stages?.ok ? "checked" : "review", text: included && stages?.ok ? "A dated programme is saved and included. Check its stages and dates before sending." : inclusion.intent === "omit" ? "The programme is left out of the proposal. Check that this is intentional." : "The programme is missing or cannot be dated reliably. Open Programme and check the start, stages and working pattern." });
    const crew = reviewNumber(input.crewSize);
    if (!stages?.ok || !(hours > 0) || crew === null || !Number.isInteger(crew) || crew < 1 || crew > 10000) {
        checks.push({ id: "capacity", state: "not-checked", text: "Labour capacity not checked: it needs recorded build-up hours, a dated programme and a whole-number crew size (1–10,000). No gang size is assumed." });
    } else {
        const dates = new Set(stages.stages.flatMap(stage => stage.workingDates));
        const capacity = dates.size * stages.hoursPerShift * crew;
        checks.push({ id: "capacity", state: hours > capacity + 0.005 ? "review" : "checked", text: `${hours > capacity + 0.005 ? "The programme is too short for this crew assumption:" : "Whole-job capacity check:"} ${hours.toFixed(2)} recorded hours against ${capacity.toFixed(2)} hours (${dates.size} working days × ${stages.hoursPerShift.toFixed(2)} productive hours × ${crew} people). This assumes that crew works each stage date; it does not check trades, stage overlaps or separate night crews.` });
    }
    const profit = toNumber(estimate.profit_pct);
    checks.push({ id: "profit", state: profit <= 0 || profit > 30 ? "review" : "checked", text: `${profit <= 0 || profit > 30 ? "Review profit:" : "Profit check:"} ${profit}% markup on the configured cost base, not sales margin. The review band is above 0% to 30%; it is a prompt, not a recommended price. Bundled margins in one-price lines are not known.` });
    const margin = sum.contractSum > 0 ? (sum.profitAmount - sum.discountAmount) / sum.contractSum * 100 : null;
    checks.push({ id: "margin", state: margin === null || margin <= 0 || margin > 30 ? "review" : "checked", text: margin === null ? "Sales margin cannot be stated because the current total before VAT is zero or negative. Review the quote." : `Indicative sales margin after discount: ${margin.toFixed(2)}% of the current total before VAT. Review band: above 0% to 30%. This uses recorded profit less the discount; bundled margins and actual supplier costs are not known.` });
    checks.push({ id: "clarifications", state: input.clarificationsUnsaved ? "review" : input.clarifications?.trim() ? "checked" : "review",
        text: input.clarificationsUnsaved
            ? input.clarifications?.trim() ? "Unsaved clarifications are being reviewed. Save price notes explicitly; this wording is not confirmed for the proposal." : "Clarifications are blank in your unsaved edit. Save or cancel price notes to confirm the proposal wording."
            : input.clarifications?.trim() ? "Saved clarifications are present. Check they cover assumptions and qualifications." : "No saved clarifications. Check assumptions, qualifications and exclusions before sending." });
    return checks;
}
