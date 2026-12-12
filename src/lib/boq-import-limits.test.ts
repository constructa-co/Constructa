/**
 * D139 — offline import limit and disposition boundary tests (extractor + blockers).
 * Synthetic workbooks only; no hosted services.
 */
import { describe, expect, it } from "vitest";
import {
    BOQ_IMPORT_MAX_LINES,
    BOQ_IMPORT_MAX_SECTIONS,
    boqWorkbookImportBlockers,
    extractBoQWorkbook,
    type BoQCellInput,
} from "./boq-workbook";

const HEADER: BoQCellInput[] = ["Ref", "Description", "Qty", "Unit", "Rate", "Total"];

function billWithLineCount(lineCount: number) {
    const rows: BoQCellInput[][] = [HEADER, ...Array.from({ length: lineCount }, (_, i) => [`${i + 1}`, `Item ${i + 1}`, 1, "nr", 1, 1])];
    return extractBoQWorkbook({ filename: "lines.xlsx", sheets: [{ name: "Bill", rows }] });
}

function billWithSectionCount(sectionCount: number) {
    const rows: BoQCellInput[][] = [HEADER, []];
    for (let i = 0; i < sectionCount; i++) {
        const label = `Section ${String(i + 1).padStart(3, "0")}`;
        rows.push(["", label, null, null, null, null]);
        rows.push([`${i + 1}`, `Work under ${label}`, 1, "nr", 1, 1]);
        rows.push([]);
    }
    return extractBoQWorkbook({ filename: "sections.xlsx", sheets: [{ name: "Bill", rows }] });
}

function simpleSheet(extraRows: BoQCellInput[][]) {
    return extractBoQWorkbook({ filename: "f.xlsx", sheets: [{ name: "Bill", rows: [HEADER, ...extraRows] }] });
}

describe("D139 — import line limits (nothing trimmed)", () => {
    it(`accepts exactly ${BOQ_IMPORT_MAX_LINES} lines with no import blockers`, () => {
        const ex = billWithLineCount(BOQ_IMPORT_MAX_LINES);
        expect(ex.lines).toHaveLength(BOQ_IMPORT_MAX_LINES);
        expect(ex.reconciliation.balanced).toBe(true);
        expect(boqWorkbookImportBlockers(ex)).toEqual([]);
    });

    it(`blocks at ${BOQ_IMPORT_MAX_LINES + 1} lines without cutting the extraction`, () => {
        const ex = billWithLineCount(BOQ_IMPORT_MAX_LINES + 1);
        expect(ex.lines).toHaveLength(BOQ_IMPORT_MAX_LINES + 1);
        expect(ex.reconciliation.balanced).toBe(true);
        const blockers = boqWorkbookImportBlockers(ex);
        expect(blockers).toHaveLength(1);
        expect(blockers[0]).toBe(
            `${BOQ_IMPORT_MAX_LINES + 1} line items exceed the ${BOQ_IMPORT_MAX_LINES}-line import limit. Select fewer tabs; nothing has been cut.`,
        );
    });
});

describe("D139 — import section limits (single-tab headings)", () => {
    it(`accepts exactly ${BOQ_IMPORT_MAX_SECTIONS} sections with no import blockers`, () => {
        const ex = billWithSectionCount(BOQ_IMPORT_MAX_SECTIONS);
        expect(ex.lines).toHaveLength(BOQ_IMPORT_MAX_SECTIONS);
        expect(ex.sections).toHaveLength(BOQ_IMPORT_MAX_SECTIONS);
        expect(ex.reconciliation.balanced).toBe(true);
        expect(boqWorkbookImportBlockers(ex)).toEqual([]);
    });

    it(`blocks at ${BOQ_IMPORT_MAX_SECTIONS + 1} sections without cutting the extraction`, () => {
        const ex = billWithSectionCount(BOQ_IMPORT_MAX_SECTIONS + 1);
        expect(ex.lines).toHaveLength(BOQ_IMPORT_MAX_SECTIONS + 1);
        expect(ex.sections).toHaveLength(BOQ_IMPORT_MAX_SECTIONS + 1);
        const blockers = boqWorkbookImportBlockers(ex);
        expect(blockers).toHaveLength(1);
        expect(blockers[0]).toBe(
            `${BOQ_IMPORT_MAX_SECTIONS + 1} sections exceed the ${BOQ_IMPORT_MAX_SECTIONS}-section import limit. Select fewer tabs; nothing has been cut.`,
        );
    });
});

describe("D139 — formula and error cell warning vs import block contract", () => {
    it("uses cached numeric values from formula cells without evaluating formulas", () => {
        const ex = simpleSheet([
            [
                "D",
                "Formula priced item",
                { v: 3, formula: true },
                "nr",
                { v: 7.5, formula: true },
                { v: 22.5, formula: true },
            ],
        ]);
        const line = ex.lines[0];
        expect(line.quantity).toBe(3);
        expect(line.unit_rate).toBe(7.5);
        expect(line.line_total).toBe(22.5);
        expect(line.parse_warnings).toBeUndefined();
        expect(ex.reconciliation.totals.uncachedFormulaCells).toBe(0);
        expect(boqWorkbookImportBlockers(ex)).toEqual([]);
    });

    it("imports cached formula-only qty (empty cached value) when rate and total are readable", () => {
        const ex = simpleSheet([
            ["A", "Measured area", { v: "", formula: true }, "m2", 5, 50],
        ]);
        const line = ex.lines.find((l) => l.client_ref === "A")!;
        expect(line.parse_warnings).toBeUndefined();
        expect(line.quantity).toBeNull();
        expect(line.line_total).toBe(50);
        expect(ex.reconciliation.totals.uncachedFormulaCells).toBe(0);
        expect(boqWorkbookImportBlockers(ex)).toEqual([]);
    });

    it("warns on uncached formula figures and blocks import via unreadable row blocker", () => {
        const ex = simpleSheet([
            ["B", "Uncached qty", { v: null, formula: true }, "nr", 10, 100],
        ]);
        expect(ex.lines[0].parse_warnings).toEqual(expect.arrayContaining(["quantity"]));
        expect(ex.reconciliation.totals.uncachedFormulaCells).toBe(1);
        expect(ex.reconciliation.totals.warningRows).toBe(1);
        expect(boqWorkbookImportBlockers(ex)).toContain("1 item(s) have unreadable quantities, rates or totals.");
    });

    it("warns on Excel error cells and blocks import; errorCells counted on the sheet", () => {
        const ex = simpleSheet([
            ["C", "Bad rate", 1, "item", { v: null, w: "#REF!", formula: true, error: true }, { v: null, formula: true }],
        ]);
        expect(ex.lines[0].parse_warnings).toEqual(expect.arrayContaining(["unit_rate", "line_total"]));
        expect(ex.reconciliation.totals.errorCells).toBe(1);
        expect(boqWorkbookImportBlockers(ex)).toContain("1 item(s) have unreadable quantities, rates or totals.");
    });
});