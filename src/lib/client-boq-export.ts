import { orderedClientRows } from "./client-row-order";
/**
 * Client-safe priced BoQ export — fresh workbook, all-in rates only.
 * All-in line maths mirror `buildFeeItems` in `proposal-publication.ts` (not
 * duplicated in the UI). Internal margins never appear in cells, names or metadata.
 */
import * as XLSX from "xlsx";
import { clientRoundingTargetIndex } from "./client-rounding-target";
import type { WorkBook, WorkSheet } from "xlsx";
import { computeContractSum, isPricedPreliminariesLine, roundMoney, toNumber } from "@/lib/financial";
import { isFaceValueLineType } from "@/lib/estimate-line-type";
import { vatFor } from "@/lib/proposal-review";
import { orderedEstimateSections } from "@/lib/estimate-batch-sections";
import { clientDisplayRate as clientBoQDisplayRate } from "./client-display-rate";
export { clientBoQDisplayRate };
import type { Estimate, EstimateLine } from "@/app/dashboard/projects/costs/types";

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

const FORBIDDEN_SUMMARY_LABELS = [
    /^Overhead \(/i,
    /^Risk \(/i,
    /^Profit \(/i,
    /^Discount \(/i,
    /^Direct Construction Cost$/i,
    /^Total Construction Cost$/i,
];

const REVERSE_CHARGE_NOTE =
    "The VAT domestic reverse charge applies to these works. The customer accounts for the VAT to HMRC.";

function formatGBP(n: number): string {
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

/** Client-facing summary: contract sum and VAT only (no margin rows). */
export function clientBoQSummaryRows(estimate: Estimate, project?: BoQExportProject): [string, string][] {
    const contractSum = roundMoney(computeContractSum(estimate, estimate.estimate_lines).contractSum);
    const { vatRate, vatTreatment } = vatFor(project ?? {});
    const vat = roundMoney((contractSum * vatRate) / 100);

    const rows: [string, string][] = [["CONTRACT SUM (exc. VAT)", formatGBP(contractSum)]];
    if (vatRate > 0) {
        rows.push([`VAT (${vatRate}%)`, formatGBP(vat)]);
        rows.push(["TOTAL inc. VAT", formatGBP(roundMoney(contractSum + vat))]);
    } else {
        rows.push([
            vatTreatment === "domestic_reverse_charge" ? REVERSE_CHARGE_NOTE : "No VAT is charged.",
            "",
        ]);
    }
    return rows;
}

export type ClientBoQSheetRow = (string | number)[];

export function buildClientBoQSheetRows(estimate: Estimate, project?: BoQExportProject, options: ClientBoQExportOptions = {}): ClientBoQSheetRow[] {
    const { exportLines } = buildClientSafeBoQLines(estimate, estimate.estimate_lines, options);
    const needsBlankRateNote = exportLines.some((l) => l.total_authoritative);
    const rows: ClientBoQSheetRow[] = [
        [options.presentation === "locked_client_rows" ? "Client BoQ — client rows only" : CLIENT_BOQ_EXPORT_TITLE],
        [],
        ["Ref", "Description", "Qty", "Unit", "Rate (£)", "Total (£)"],
        ["", CLIENT_BOQ_RATE_PRECISION_NOTE, "", "", "", ""],
        ["", CLIENT_BOQ_ROUNDING_NOTE, "", "", "", ""],
    ];
    if (needsBlankRateNote) {
        rows.push(["", CLIENT_BOQ_RATE_FOOTNOTE, "", "", "", ""]);
    }

    if (options.presentation === "locked_client_rows") {
        rows.push(["", "All-in client rates; project allowances are included. Face-value allowances are unchanged.", "", "", "", ""]);
        for (const line of exportLines) rows.push([line.client_ref, line.description, line.quantity, line.unit, line.unit_rate ?? "", line.line_total]);
        for (const [label, value] of clientBoQSummaryRows(estimate, project)) rows.push(["", "", "", "", label, value]);
        return rows; // preserve verified prefix / loaded-tail order; never add priced summary/reconciliation rows
    }

    const bySection = new Map<string, ClientBoQExportLine[]>();
    for (const line of exportLines) {
        const list = bySection.get(line.section) ?? [];
        list.push(line);
        bySection.set(line.section, list);
    }
    const sections = orderedEstimateSections(
        exportLines.map((l) => ({
            ...l,
            id: "",
            estimate_id: estimate.id,
            trade_section: l.section,
            line_type: "standard",
            pricing_mode: "simple" as const,
            estimate_line_components: [],
        })),
    );
    const ordered = sections.length ? sections : [...bySection.keys()];

    for (const section of ordered) {
        const sectionLines = bySection.get(section) ?? [];
        if (!sectionLines.length) continue;
        rows.push(["", section.toUpperCase(), "", "", "", ""]);
        let sectionTotal = 0;
        for (const line of sectionLines) {
            sectionTotal += line.line_total;
            rows.push([
                line.client_ref,
                line.description,
                line.quantity,
                line.unit,
                line.unit_rate != null ? line.unit_rate : "",
                line.line_total,
            ]);
        }
        rows.push(["", `${section} — Subtotal`, "", "", "", formatGBP(roundMoney(sectionTotal))]);
        rows.push([]);
    }

    const labelCol = 4;
    const valueCol = 5;
    for (const [label, value] of clientBoQSummaryRows(estimate, project)) {
        const row: ClientBoQSheetRow = Array(6).fill("");
        row[labelCol] = label;
        row[valueCol] = value;
        rows.push(row);
    }
    return rows;
}

/** Fresh single-sheet workbook; no hidden tabs, comments or custom parts. */
export function createClientBoQWorkbook(sheetRows: ClientBoQSheetRow[]): WorkBook {
    const ws: WorkSheet = XLSX.utils.aoa_to_sheet(sheetRows);
    delete (ws as Record<string, unknown>)["!comments"];
    ws["!cols"] = [{ wch: 10 }, { wch: 55 }, { wch: 10 }, { wch: 10 }, { wch: 14 }, { wch: 14 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Client BoQ");
    return wb;
}

function cellText(v: unknown): string {
    if (v == null) return "";
    return String(v);
}

/** Label column index (0-based) for generated summary rows — margin patterns apply here only. */
export const CLIENT_BOQ_SUMMARY_LABEL_COL = 4;

function columnIndexFromCellKey(key: string): number | null {
    const m = /^([A-Z]+)(\d+)$/.exec(key);
    if (!m) return null;
    let c = 0;
    for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
    return c - 1;
}

/** Returns human-readable leak descriptions (empty when clean). */
export function inspectClientBoQWorkbookForLeaks(workbook: WorkBook): string[] {
    const leaks: string[] = [];
    const hiddenMeta = workbook.Workbook?.Sheets;
    for (let i = 0; i < workbook.SheetNames.length; i++) {
        const name = workbook.SheetNames[i];
        const hidden = hiddenMeta?.[i]?.Hidden;
        if (hidden === 1 || hidden === 2) {
            leaks.push(`hidden or very-hidden sheet: ${name}`);
        }
        const ws = workbook.Sheets[name];
        if (!ws) continue;
        if ((ws as Record<string, unknown>)["!comments"]) {
            leaks.push(`cell comments on sheet: ${name}`);
        }
        for (const key of Object.keys(ws)) {
            if (key.startsWith("!")) continue;
            const cell = ws[key];
            if (cell?.c) {
                leaks.push(`cell comment at ${name}!${key}`);
            }
            const col = columnIndexFromCellKey(key);
            if (col !== CLIENT_BOQ_SUMMARY_LABEL_COL) continue;
            const text = cellText(cell?.v);
            for (const pattern of FORBIDDEN_SUMMARY_LABELS) {
                if (pattern.test(text)) {
                    leaks.push(`internal summary label in ${name}!${key}: ${text}`);
                }
            }
        }
    }
    if (workbook.Custprops && Object.keys(workbook.Custprops).length > 0) {
        leaks.push("workbook Custprops metadata present");
    }
    return leaks;
}

/** Strip metadata SheetJS may attach before handing a file to the client. */
export function sanitiseClientBoQWorkbookForWrite(workbook: WorkBook): void {
    delete workbook.Custprops;
    delete workbook.Props;
}

export function buildClientBoQWorkbook(estimate: Estimate, project?: BoQExportProject, options: ClientBoQExportOptions = {}): WorkBook {
    const rows = buildClientBoQSheetRows(estimate, project, options);
    const wb = createClientBoQWorkbook(rows);
    const leaks = inspectClientBoQWorkbookForLeaks(wb);
    if (leaks.length) {
        throw new ClientBoQExportError(`Client BoQ workbook failed confidentiality scan: ${leaks.join("; ")}`);
    }
    sanitiseClientBoQWorkbookForWrite(wb);
    return wb;
}

export function serializeClientBoQWorkbook(workbook: WorkBook): ArrayBuffer {
    const copy = { ...workbook, Sheets: { ...workbook.Sheets }, SheetNames: [...workbook.SheetNames] };
    sanitiseClientBoQWorkbookForWrite(copy);
    return XLSX.write(copy, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

/** Inspect serialized bytes as read from disk — no sanitisation (must reflect actual file content). */
export function inspectSerializedClientBoQFile(buffer: ArrayBuffer): string[] {
    const workbook = XLSX.read(buffer, { type: "array" });
    return inspectClientBoQWorkbookForLeaks(workbook);
}