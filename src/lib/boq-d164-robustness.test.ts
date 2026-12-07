import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { computeContractSumValue } from "./financial";
import {
    BOQ_SHEETJS_READ_OPTIONS,
    extractBoQWorkbook,
    workbookInputFromSheetJS,
    type BoQWorkbookInput,
} from "./boq-workbook";

// Entirely synthetic: the structure exercises a commercial workbook, not a real tender.
const HEADER = ["Ref", "Description", "Qty", "Unit", "Rate", "Total"];
const UNITS = ["m2", "m²", "nr", "no"];

function commercialWorkbook(splitHeaders = false): BoQWorkbookInput {
    const workbook = XLSX.utils.book_new();
    for (let tab = 0; tab < 35; tab++) {
        const hidden = tab >= 16;
        const count = hidden ? 1 : tab < 7 ? 4 : 3;
        const rows: unknown[][] = [
            [`SYNTH bill ${tab + 1}`],
            HEADER,
            ["", "Synthetic section"],
            ...Array.from({ length: count }, (_, line) => [
                "SYNTH-DUP", // Duplicate client references must not collapse different source rows.
                `Synthetic item ${tab + 1}-${line + 1}`,
                "2.00",
                UNITS[(tab + line) % UNITS.length],
                "10.25",
                tab === 0 && line === 0 ? 999 : 20.5,
            ]),
            [],
            ["", "Subtotal carried forward", "", "", "", count * 20.5],
        ];
        if (splitHeaders && tab >= 7 && !hidden) {
            // The description/ref headings span two rows; value headings are below them.
            rows.splice(1, 1, ["Ref", "Description"], ["", "", "Qty", "Unit", "Rate", "Total"]);
        }
        const sheet = XLSX.utils.aoa_to_sheet(rows);
        sheet["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 5 } }];
        if (splitHeaders && tab >= 7 && !hidden) {
            sheet["!merges"].push(
                { s: { r: 1, c: 0 }, e: { r: 2, c: 0 } },
                { s: { r: 1, c: 1 }, e: { r: 2, c: 1 } },
            );
        }
        if (tab === 0) sheet.F5 = { t: "n", v: 20.5, f: "C5*E5" };
        XLSX.utils.book_append_sheet(workbook, sheet, `SYNTH Bill ${tab + 1}`);
    }
    workbook.Workbook = {
        Sheets: workbook.SheetNames.map((name, index) => ({ name, Hidden: index < 16 ? 0 : index % 2 ? 1 : 2 })),
    };
    const bytes = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
    const reread = XLSX.read(bytes, { type: "buffer", ...BOQ_SHEETJS_READ_OPTIONS });
    return workbookInputFromSheetJS("SYNTH-commercial-35-tabs.xlsx", reread);
}

describe("D164 A1 commercial and domestic importer boundaries", () => {
    it("reads every visible bill when later tabs use vertically merged two-row column headers", () => {
        const input = commercialWorkbook(true);
        const extraction = extractBoQWorkbook(input);
        expect(input.sheets).toHaveLength(35);
        expect(input.sheets.filter((sheet) => sheet.hidden)).toHaveLength(19);
        expect(extraction.reconciliation.contributingSheets).toBe(16);
        expect(extraction.lines).toHaveLength(55);
        expect(extraction.lines.reduce((sum, line) => sum + Math.round(line.line_total * 100), 0)).toBe(112750);
        expect(extraction.lines.some((line) => input.sheets.find((sheet) => sheet.name === line.source_sheet)?.hidden)).toBe(false);
        expect(extraction.reconciliation.sheets.slice(7, 16).every((sheet) => sheet.selected && sheet.status === "mapped")).toBe(true);
        expect(extraction.reconciliation.balanced).toBe(true);
    });

    it("reads a domestic 12-line bill's split header at B3 without changing source coordinates or penny amounts", () => {
        const workbook = XLSX.utils.book_new();
        const sheet = XLSX.utils.aoa_to_sheet([]);
        XLSX.utils.sheet_add_aoa(sheet, [
            ["Ref", "Description"],
            ["", "", "Qty", "Unit", "Rate", "Total"],
            ...Array.from({ length: 12 }, (_, index) => [
                `D-${index + 1}`, `Synthetic domestic item ${index + 1}`, 3, "nr", 0.17, 0.51,
            ]),
            ["", "Grand total", "", "", "", 6.12],
        ], { origin: "B3" });
        sheet["!merges"] = [
            { s: { r: 2, c: 1 }, e: { r: 3, c: 1 } },
            { s: { r: 2, c: 2 }, e: { r: 3, c: 2 } },
        ];
        XLSX.utils.book_append_sheet(workbook, sheet, "Domestic bill");
        const bytes = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
        const reread = XLSX.read(bytes, { type: "buffer", ...BOQ_SHEETJS_READ_OPTIONS });
        const extraction = extractBoQWorkbook(workbookInputFromSheetJS("SYNTH-domestic-split-header.xlsx", reread));
        expect(extraction.lines).toHaveLength(12);
        expect(extraction.lines[0]).toMatchObject({ client_ref: "D-1", source_row: 5, quantity: 3, unit_rate: 0.17, line_total: 0.51 });
        expect(extraction.lines.at(-1)).toMatchObject({ client_ref: "D-12", source_row: 16 });
        expect(extraction.lines.reduce((sum, line) => sum + Math.round(line.line_total * 100), 0)).toBe(612);
        expect(extraction.reconciliation.sheets[0]).toMatchObject({
            headerRow: 4, selected: true,
            columns: { ref: "B", description: "C", quantity: "D", unit: "E", rate: "F", total: "G" },
        });
        expect(extraction.reconciliation.balanced).toBe(true);
    });

    it("reports a client's grand-total disagreement without importing that amount or guessing a subtotal's scope", () => {
        const extraction = extractBoQWorkbook({
            filename: "SYNTH-total-disagreement.xlsx",
            sheets: [{ name: "Bill", rows: [
                HEADER,
                ["A", "Synthetic measured work", 2, "nr", 10.25, 20.5],
                ["", "Section subtotal", null, null, null, 10],
                ["", "Grand total", null, null, null, 999],
            ] }],
        });
        expect(extraction.lines).toHaveLength(1);
        expect(extraction.lines[0].line_total).toBe(20.5);
        expect(extraction.reconciliation).toMatchObject({ clientTotalComparisons: [
            { sheet: "Bill", row: 3, label: "Section subtotal", stated: 10, computed: null, status: "unreconciled" },
            { sheet: "Bill", row: 4, label: "Grand total", stated: 999, computed: 20.5, status: "mismatch" },
        ] });
    });

    it("compares an unambiguous bill total in pennies, while VAT and summary totals remain explicitly unreconciled", () => {
        const extraction = extractBoQWorkbook({
            filename: "SYNTH-total-scopes.xlsx",
            sheets: [
                { name: "Bill", rows: [HEADER, ["A", "Synthetic penny item", 3, "nr", 0.17, 0.51], ["TOTAL", "Bill total", null, null, null, "0.51"]] },
                { name: "Main Summary", rows: [HEADER, ["", "Grand total", null, null, null, 0.51]] },
                { name: "Taxed bill", rows: [HEADER, ["B", "Synthetic work", 1, "nr", 10, 10], ["", "Grand total including VAT", null, null, null, 12]] },
            ],
        });
        expect(extraction.reconciliation).toMatchObject({ clientTotalComparisons: [
            { sheet: "Bill", stated: 0.51, computed: 0.51, status: "match" },
            { sheet: "Main Summary", stated: 0.51, computed: null, status: "unreconciled" },
            { sheet: "Taxed bill", stated: 12, computed: null, status: "unreconciled" },
        ] });
    });

    it("leaves the explicitly authorised aggregate's existing default markups unchanged", () => {
        // Approved aggregate only; not extracted from, or proof of, any private workbook.
        expect(computeContractSumValue(
            { prelims_pct: 10, overhead_pct: 10, risk_pct: 5, profit_pct: 15, discount_pct: 0 },
            [{ trade_section: "Synthetic aggregate", line_total: 794954.07 }],
        )).toBe(1161487.52);
    });

    it("reads all 16 visible tabs of a real XLSX round-trip without losing or duplicating its 55 source items", () => {
        const input = commercialWorkbook();
        const extraction = extractBoQWorkbook(input);
        expect(input.sheets).toHaveLength(35);
        expect(input.sheets.filter((sheet) => sheet.hidden)).toHaveLength(19);
        expect(extraction.reconciliation.sheetCount).toBe(35);
        expect(extraction.reconciliation.contributingSheets).toBe(16);
        expect(extraction.reconciliation.balanced).toBe(true);
        expect(extraction.lines).toHaveLength(55);
        expect(new Set(extraction.lines.map((line) => `${line.source_sheet}:${line.source_row}`)).size).toBe(55);
        expect(new Set(extraction.lines.map((line) => line.source_sheet)).size).toBe(16);
        expect(extraction.lines.every((line) => line.client_ref === "SYNTH-DUP")).toBe(true);
        expect(new Set(extraction.lines.map((line) => line.unit))).toEqual(new Set(UNITS));
        expect(extraction.lines.every((line) => line.quantity === 2 && line.unit_rate === 10.25)).toBe(true);
        expect(extraction.lines.reduce((sum, line) => sum + line.line_total, 0)).toBe(1127.5);
        // A client-stated disagreement is surfaced, never used as the estimate line's amount.
        expect(extraction.lines[0].total_mismatch).toMatchObject({ stated: 999, computed: 20.5 });
        expect(extraction.lines[0].line_total).toBe(20.5);
        expect(extraction.reconciliation.totals.mismatchRows).toBe(1);
        expect(extraction.reconciliation.totals.uncachedFormulaCells).toBe(0);
        expect(extraction.rows.some((row) => row.reason === "total_row")).toBe(true);
        expect(extraction.rows.some((row) => row.kind === "blank")).toBe(true);
    });

    it("cannot import hidden or very-hidden source rows by explicitly selecting all tab names", () => {
        const input = commercialWorkbook();
        const extraction = extractBoQWorkbook(input, { includeSheets: input.sheets.map((sheet) => sheet.name) });
        expect(extraction.lines).toHaveLength(55);
        expect(extraction.reconciliation.sheets.filter((sheet) => sheet.hidden).every((sheet) => !sheet.selected)).toBe(true);
        const hiddenNames = new Set(input.sheets.filter((sheet) => sheet.hidden).map((sheet) => sheet.name));
        expect(extraction.lines.some((line) => hiddenNames.has(line.source_sheet))).toBe(false);
    });

    it("keeps a domestic 12-line bill's quantities, penny rates and totals without absorbing its subtotal", () => {
        const extraction = extractBoQWorkbook({
            filename: "SYNTH-domestic-extension.xlsx",
            sheets: [{
                name: "Domestic works",
                rows: [
                    HEADER,
                    ...Array.from({ length: 12 }, (_, index) => [
                        `D-${index + 1}`, `Synthetic domestic item ${index + 1}`, "3", "nr", "0.17", "0.51",
                    ]),
                    ["", "Grand total", "", "", "", 6.12],
                ],
            }],
        });
        expect(extraction.lines).toHaveLength(12);
        expect(extraction.lines.every((line) => line.quantity === 3 && line.unit_rate === 0.17 && line.line_total === 0.51)).toBe(true);
        expect(extraction.lines.reduce((sum, line) => sum + Math.round(line.line_total * 100), 0)).toBe(612);
        expect(extraction.reconciliation.totals.mismatchRows).toBe(0);
        expect(extraction.rows.at(-1)).toMatchObject({ kind: "excluded", reason: "total_row" });
    });
});
