/** XLSX workbook adapter; pure pricing API remains backward compatible. */
import * as XLSX from "xlsx";
import type { WorkBook, WorkSheet } from "xlsx";
import { roundMoney } from "./financial";
import { orderedEstimateSections } from "./estimate-batch-sections";
import type { Estimate } from "@/app/dashboard/projects/costs/types";
import { CLIENT_BOQ_EXPORT_TITLE, CLIENT_BOQ_EXPORT_FILENAME, CLIENT_BOQ_LOCKED_ROWS_FILENAME, CLIENT_BOQ_ROUNDING_RECONCILIATION_LABEL, CLIENT_BOQ_RATE_PRECISION_NOTE, CLIENT_BOQ_ROUNDING_NOTE, CLIENT_BOQ_RATE_FOOTNOTE, ClientBoQExportError, formatGBP, buildClientSafeBoQLines, clientBoQDisplayRate } from "./client-boq-pricing";
import type { BoQExportProject, ClientBoQExportOptions, ClientBoQExportLine } from "./client-boq-pricing";
export { CLIENT_BOQ_EXPORT_TITLE, CLIENT_BOQ_EXPORT_FILENAME, CLIENT_BOQ_LOCKED_ROWS_FILENAME, CLIENT_BOQ_ROUNDING_RECONCILIATION_LABEL, CLIENT_BOQ_RATE_PRECISION_NOTE, CLIENT_BOQ_ROUNDING_NOTE, CLIENT_BOQ_RATE_FOOTNOTE, ClientBoQExportError, formatGBP, buildClientSafeBoQLines, clientBoQDisplayRate };
export type { BoQExportProject, ClientBoQExportOptions, ClientBoQExportLine };
import { clientBoQSummaryRows } from "./client-boq-summary";
export { clientBoQSummaryRows };

const FORBIDDEN_SUMMARY_LABELS = [
    /^Overhead \(/i,
    /^Risk \(/i,
    /^Profit \(/i,
    /^Discount \(/i,
    /^Direct Construction Cost$/i,
    /^Total Construction Cost$/i,
];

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