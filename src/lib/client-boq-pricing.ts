// Pure standard/locked client mapping and publication mapping retain separate contracts.
import { orderedClientRows } from "./client-row-order";
import { clientRoundingTargetIndex } from "./client-rounding-target";
import { computeContractSum, isPricedPreliminariesLine, roundMoney, toNumber } from "./financial";
import { isFaceValueLineType, type FaceValueLineType } from "./estimate-line-type";
import { clientDisplayRate as clientBoQDisplayRate } from "./client-display-rate";
import { ProposalRoundingError } from "./proposal-rounding-error";
import type { Estimate, EstimateLine } from "@/app/dashboard/projects/costs/types";
import type { ProposalPublicationEstimateInput, ProposalPublicationSnapshot } from "./proposal-publication";
export { clientBoQDisplayRate };

/** The one job setting the export needs: how VAT is charged on this job. */
export type BoQExportProject = { is_vat_reverse_charge?: boolean | null };

/** Explicit output presentation only; never changes the estimate or contract sum. */
export type ClientBoQExportOptions = { presentation?: "standard" | "locked_client_rows" };

/** Fixed client-facing workbook title (no internal version labels). */
export const CLIENT_BOQ_EXPORT_TITLE = "Client BoQ";

/** Fixed download name — never embeds `version_name` or source filename. */
export const CLIENT_BOQ_EXPORT_FILENAME = "ClientCopy_BoQ.xlsx";
export const CLIENT_BOQ_LOCKED_ROWS_FILENAME = "ClientRowsOnly_BoQ.xlsx";

export const CLIENT_BOQ_ROUNDING_RECONCILIATION_LABEL =
    "Rounding reconciliation (contract sum tie-out)";

export const CLIENT_BOQ_RATE_PRECISION_NOTE =
    "Rates shown to up to 8 decimal places; line totals are rounded to pennies.";

export const CLIENT_BOQ_ROUNDING_NOTE =
    "Any rounding pennies are included in one priced item where available, otherwise shown separately. Allowances stay as stated.";

export const CLIENT_BOQ_RATE_FOOTNOTE =
    "Note: Where Rate (£) is blank, Total (£) is the contract line amount (Qty × Rate may differ after rounding).";

export class ClientBoQExportError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "ClientBoQExportError";
    }
}

export type ClientBoQExportLine = {
    client_ref: string;
    section: string;
    description: string;
    quantity: number;
    unit: string;
    /** Shown rate when Qty × Rate ties to Total; otherwise null and Total is authoritative. */
    unit_rate: number | null;
    line_total: number;
    is_rounding_reconciliation?: boolean;
    total_authoritative?: boolean;
};

export function formatGBP(n: number): string {
    return n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Export-only apportionment. Source rows and the canonical contract sum are never changed. */
function lockedClientRows(estimate: Estimate, lines: EstimateLine[]): { exportLines: ClientBoQExportLine[]; contractSum: number } {
    const refuse = (reason: string): never => { throw new ClientBoQExportError(`Client rows export: ${reason} Use the standard client copy for review.`); };
    if (!estimate.is_client_boq || lines.length === 0) refuse("a populated client bill is required.");
    for (const key of ["prelims_pct", "overhead_pct", "risk_pct", "profit_pct", "discount_pct"] as const) {
        const value = estimate[key];
        if (value == null || String(value).trim() === "" || !Number.isFinite(Number(value)) || Number(value) < 0 || (key === "discount_pct" && Number(value) > 100)) refuse("adjustment percentages must be known and non-negative (discount at most 100%).");
    }
    const pence = (value: number): bigint => {
        const n = Math.round(roundMoney(value) * 100);
        if (!Number.isSafeInteger(n) || n < 0) refuse("amounts must be non-negative and within safe penny precision.");
        return BigInt(n);
    };
    const seen = new Set<string>();
    const client: { line: EstimateLine; ref: string; quantity: number; weight: bigint; face: boolean; amount: bigint }[] = [];
    for (const line of orderedClientRows(lines)) {
        if (line.line_total == null || String(line.line_total).trim() === "" || !Number.isFinite(Number(line.line_total)) || Number(line.line_total) < 0) refuse("unknown amounts and credit rows need separate review.");
        // Match the canonical engine: only PC/provisional labels are face value.
        // Imported general and all other stored measured-work labels keep their existing meaning.
        const amount = pence(Number(line.line_total));
        const ref = (line.client_ref ?? "").trim();
        if (!ref) {
            if (line.trade_section !== "Preliminaries" || isFaceValueLineType(line.line_type)) refuse("every non-preliminary row needs a client reference.");
            continue; // only explicitly classified internal preliminaries may be absorbed
        }
        if (!(line.description ?? "").trim()) refuse("every client row needs its original description.");
        if (seen.has(ref)) refuse("client references must be unique.");
        seen.add(ref);
        const quantity = Number(line.quantity);
        if (line.quantity == null || !Number.isFinite(quantity) || quantity <= 0 || !(line.unit ?? "").trim()) refuse("every client row needs a positive quantity and a unit.");
        const face = isFaceValueLineType(line.line_type);
        client.push({ line, ref, quantity, weight: face ? BigInt(0) : amount, face, amount: face ? amount : BigInt(0) });
    }
    if (!client.length) refuse("no referenced client rows were found.");
    const contractSum = roundMoney(computeContractSum(estimate, lines).contractSum);
    const total = pence(contractSum);
    const faceTotal = client.reduce((sum, row) => sum + (row.face ? row.amount : BigInt(0)), BigInt(0));
    const target = total - faceTotal;
    if (target < BigInt(0)) refuse("the contract sum is below its face-value allowances.");
    const weightTotal = client.reduce((sum, row) => sum + row.weight, BigInt(0));
    if (weightTotal === BigInt(0) && target !== BigInt(0)) refuse("there are no positive measured rows to receive the adjustments.");
    if (weightTotal > BigInt(0)) {
        const recipients = client.filter(row => row.weight > BigInt(0));
        const ranked = recipients.map((row, index) => {
            const numerator = target * row.weight;
            row.amount = numerator / weightTotal;
            return { row, index, remainder: numerator % weightTotal };
        }).sort((a, b) => a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1);
        let remaining = target - recipients.reduce((sum, row) => sum + row.amount, BigInt(0));
        for (const entry of ranked) { if (remaining === BigInt(0)) break; entry.row.amount += BigInt(1); remaining -= BigInt(1); }
        if (remaining !== BigInt(0)) refuse("the penny allocation could not be reconciled.");
    }
    const exportLines = client.map(({ line, ref, quantity, amount }) => {
        const line_total = Number(amount) / 100;
        const rate = clientBoQDisplayRate(quantity, line_total);
        if (rate.total_authoritative) refuse(`row ${ref} has no representable all-in rate at the supported precision.`);
        return { client_ref: ref, section: (line.trade_section ?? "General").trim() || "General", description: (line.description ?? "Works").trim() || "Works", quantity, unit: (line.unit ?? "").trim(), unit_rate: rate.unit_rate, line_total };
    });
    if (exportLines.reduce((sum, row) => sum + pence(row.line_total), BigInt(0)) !== total) refuse("the client row amounts do not match the contract sum.");
    return { exportLines, contractSum };
}


/**
 * Marked-up client lines with penny tie-out to `computeContractSum` (same rules
 * as proposal publication fee items).
 */
export function buildClientSafeBoQLines(
    estimate: Estimate,
    lines: EstimateLine[],
    options: ClientBoQExportOptions = {},
): { exportLines: ClientBoQExportLine[]; contractSum: number } {
    if (options.presentation === "locked_client_rows") return lockedClientRows(estimate, lines);
    if (options.presentation !== undefined && options.presentation !== "standard") throw new ClientBoQExportError("Unknown client output presentation.");
    const breakdown = computeContractSum(estimate, lines);
    const multiplier = breakdown.ohRiskProfitMultiplier;
    const contractSum = roundMoney(breakdown.contractSum);

    type Item = {
        id: string;
        client_ref: string;
        section: string;
        description: string;
        quantity: number;
        unit: string;
        amount_ex_vat: number;
        line_type?: string;
        roundingReconciliation?: boolean;
    };

    const items: Item[] = (estimate.is_client_boq === true ? orderedClientRows(lines) : lines)
        .filter((line) => toNumber(line.line_total) !== 0)
        .map((line) => {
            const faceValue = isFaceValueLineType(line.line_type);
            return {
                id: line.id,
                client_ref: (line.client_ref ?? "").trim(),
                section: (line.trade_section ?? "General").trim() || "General",
                description: (line.description ?? "Works").trim() || "Works",
                quantity: toNumber(line.quantity),
                unit: (line.unit ?? "item").trim() || "item",
                amount_ex_vat: faceValue
                    ? roundMoney(toNumber(line.line_total))
                    : roundMoney(toNumber(line.line_total) * multiplier),
                ...(faceValue ? { line_type: line.line_type } : {}),
            };
        });

    const hasExplicitPrelims = lines.some(isPricedPreliminariesLine);
    if (!hasExplicitPrelims && breakdown.prelimsTotal > 0) {
        items.push({
            id: `preliminaries-${estimate.id}`,
            client_ref: "",
            section: "Preliminaries",
            description: "Project preliminaries",
            quantity: 1,
            unit: "sum",
            amount_ex_vat: roundMoney(breakdown.prelimsTotal * multiplier),
        });
    }

    if (items.length > 0) {
        const itemTotal = roundMoney(items.reduce((sum, line) => sum + line.amount_ex_vat, 0));
        const residual = roundMoney(contractSum - itemTotal);
        if (residual !== 0) {
            const markedUpCount = items.filter((line) => !line.line_type).length || 1;
            const maxRounding = roundMoney(Math.min(1, markedUpCount * 0.02));
            if (Math.abs(residual) > maxRounding) {
                throw new ClientBoQExportError(
                    `Contract sum tie-out gap of £${formatGBP(residual)} exceeds the rounding tolerance (£${formatGBP(maxRounding)}). Use internal export for review.`,
                );
            }
            // Match publication fee items: stable saved-line identity selects
            // the penny target, never a face-value PC/provisional allowance. This
            // changes only client presentation, not the stored estimate.
            const residualIndex = clientRoundingTargetIndex(items);
            if (residualIndex >= 0) {
                const target = items[residualIndex];
                const adjusted = roundMoney(target.amount_ex_vat + residual);
                if ((target.amount_ex_vat > 0 && adjusted < 0) || (target.amount_ex_vat < 0 && adjusted > 0)) {
                    throw new ClientBoQExportError("Rounding would reverse a priced item's sign. Use internal export for review.");
                }
                target.amount_ex_vat = adjusted;
            } else {
                // No adjustable work line: retain an explicit reconciliation,
                // rather than changing any allowance's typed face value.
                items.push({
                    id: `price-adjustment-${estimate.id}`,
                    client_ref: "",
                    section: "General",
                    description: CLIENT_BOQ_ROUNDING_RECONCILIATION_LABEL,
                    quantity: 1,
                    unit: "sum",
                    amount_ex_vat: residual,
                    roundingReconciliation: true,
                });
            }
        }
    }

    const exportLines: ClientBoQExportLine[] = items.map((item) => {
        const qty = item.quantity;
        const line_total = item.amount_ex_vat;
        const { unit_rate, total_authoritative } = clientBoQDisplayRate(qty, line_total);
        return {
            client_ref: item.client_ref,
            section: item.section,
            description: item.description,
            quantity: qty,
            unit: item.unit,
            unit_rate,
            line_total,
            ...(item.roundingReconciliation ? { is_rounding_reconciliation: true } : {}),
            ...(total_authoritative ? { total_authoritative: true } : {}),
        };
    });

    const linesSum = roundMoney(exportLines.reduce((s, l) => s + l.line_total, 0));
    if (linesSum !== contractSum) {
        throw new ClientBoQExportError(
            `Client BoQ tie-out failed: Σ line totals ${linesSum} ≠ contract sum ${contractSum}.`,
        );
    }

    return { exportLines, contractSum };
}

export function optionalText(value: string | null | undefined, maxLength: number): string | null {
    if (value == null) return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (trimmed.length > maxLength) throw new Error(`Publication text exceeds ${maxLength} characters.`);
    return trimmed;
}

/** The import's limit on a client item reference. A longer value is not published as one. */
export const CLIENT_ITEM_REFERENCE_MAX_LENGTH = 50;

/**
 * The client's item reference for a line of their own bill, as the client
 * wrote it (trimmed). Null on an ordinary estimate, on a blank reference and
 * on anything that is not a short piece of text, so the reference can only
 * ever be one the client's bill supplied.
 */
export function clientItemReference(estimate: Pick<ProposalPublicationEstimateInput, "is_client_boq">, value: unknown): string | null {
    if (estimate.is_client_boq !== true || typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed && trimmed.length <= CLIENT_ITEM_REFERENCE_MAX_LENGTH ? trimmed : null;
}

export function buildFeeItems(
    estimate: ProposalPublicationEstimateInput,
    contractSum: number,
): ProposalPublicationSnapshot["commercial"]["fee_items"] {
    const breakdown = computeContractSum(estimate, estimate.estimate_lines);
    const multiplier = breakdown.ohRiskProfitMultiplier;
    const sourceItems = estimate.estimate_lines
        // A zero-value placeholder is never published — not even a typed
        // allowance, which computeContractSum also leaves out of the price.
        // A negative (credit) line is priced by computeContractSum, so it is
        // published as its own marked-up negative item rather than being
        // dropped and silently netted into another line by the residual.
        .filter((line) => toNumber(line.line_total) !== 0)
        .map((line) => {
            // Prime-cost and provisional sums go to the client at exactly the
            // typed figure — never multiplied by the mark-up.
            const faceValue = isFaceValueLineType(line.line_type);
            const clientRef = clientItemReference(estimate, line.client_ref);
            return {
                id: line.id,
                trade_section: optionalText(line.trade_section, 200) ?? "General",
                description: optionalText(line.description, 1000) ?? "Works",
                quantity: toNumber(line.quantity),
                unit: optionalText(line.unit, 50) ?? "item",
                amount_ex_vat: faceValue
                    ? roundMoney(toNumber(line.line_total))
                    : roundMoney(toNumber(line.line_total) * multiplier),
                ...(faceValue ? { line_type: line.line_type as FaceValueLineType } : {}),
                ...(clientRef ? { client_ref: clientRef } : {}),
            };
        });

    // A face-value line is governed by its type, so it never counts as an
    // explicit prelims line either.
    const hasExplicitPrelims = estimate.estimate_lines.some(isPricedPreliminariesLine);
    if (!hasExplicitPrelims && breakdown.prelimsTotal > 0) {
        sourceItems.push({
            id: `preliminaries-${estimate.id}`,
            trade_section: "Preliminaries",
            description: "Project preliminaries",
            quantity: 1,
            unit: "sum",
            amount_ex_vat: roundMoney(breakdown.prelimsTotal * multiplier),
        });
    }

    if (sourceItems.length > 0) {
        const itemTotal = roundMoney(sourceItems.reduce((sum, line) => sum + line.amount_ex_vat, 0));
        const residual = roundMoney(contractSum - itemTotal);
        // Match standard client Excel's safety boundary before allocating a
        // penny: unexplained gaps and sign reversals must not be published.
        if (residual !== 0) {
            const markedUpCount = sourceItems.filter((line) => !line.line_type).length || 1;
            const maxRounding = roundMoney(Math.min(1, markedUpCount * 0.02));
            if (Math.abs(residual) > maxRounding) {
                throw new ProposalRoundingError("gap");
            }
        }
        // Use the same stable saved-line target as client Excel, regardless of
        // database/browser load order. Face-value allowances are never changed.
        const residualIndex = clientRoundingTargetIndex(sourceItems);
        if (residualIndex >= 0) {
            const target = sourceItems[residualIndex];
            const adjusted = roundMoney(target.amount_ex_vat + residual);
            if ((target.amount_ex_vat > 0 && adjusted < 0) || (target.amount_ex_vat < 0 && adjusted > 0)) {
                throw new ProposalRoundingError("sign");
            }
            target.amount_ex_vat = adjusted;
        } else if (residual !== 0) {
            sourceItems.push({
                id: `price-adjustment-${estimate.id}`,
                trade_section: "General",
                description: "Price adjustment",
                quantity: 1,
                unit: "sum",
                amount_ex_vat: residual,
            });
        }
    }

    return sourceItems;
}

