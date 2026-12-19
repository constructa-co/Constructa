import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import type { Estimate } from "@/app/dashboard/projects/costs/types";
import { initialEstimatingState, type EstimatingState } from "./simple-estimate";
import { minimalInput } from "./__fixtures__/proposal";
import { buildProposalPublicationSnapshot } from "./proposal-publication";
import { buildProposalDocument } from "./proposal-document";
import { renderProposalBrochure } from "./pdf/proposal-brochure";
import ProposalDocumentView from "@/components/proposal/proposal-document-view";
import { buildClientBoQWorkbook, serializeClientBoQWorkbook, inspectSerializedClientBoQFile } from "./client-boq-export";
import { exportBoQToExcel } from "@/app/dashboard/projects/costs/boq-excel-export";

const capture = vi.hoisted(() => ({ state: null as EstimatingState | null, writeFile: vi.fn() }));
// Replace transport/download boundaries only: actual screen, financial functions,
// workbook builders, publication document and PDF renderer remain production code.
vi.mock("xlsx", async original => ({ ...await original<typeof import("xlsx")>(), writeFile: capture.writeFile }));
vi.mock("@/lib/use-reducer-store", () => ({ useReducerStore: () => [capture.state, { getState: () => capture.state, dispatch: vi.fn() }] }));
vi.mock("@/lib/theme-context", () => ({ useTheme: () => ({ theme: "dark" }) }));
vi.mock("@/app/dashboard/projects/costs/simple-actions", () => ({
    saveSimplePriceLineAction: vi.fn(), updateSimplePriceLineAction: vi.fn(),
    deleteSimplePriceLineAction: vi.fn(), savePriceAdjustmentsAction: vi.fn(), loadAdvancedEstimatingDataAction: vi.fn(),
}));
vi.mock("@/lib/launch-profile", async original => ({ ...await original<typeof import("@/lib/launch-profile")>(), requireLaunchCapability: vi.fn() }));
import EstimateClient from "@/app/dashboard/projects/costs/estimate-client";

const plainHtml = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const pence = (text: string | undefined) => {
    expect(text, "expected an emitted money value").toBeDefined();
    expect(text).toMatch(/^£?[\d,]+\.\d{2}$/);
    return Math.round(Number(text!.replace(/[£,]/g, "")) * 100);
};
function workbookRows(bytes: ArrayBuffer) {
    const workbook = XLSX.read(bytes, { type: "array" });
    expect(workbook.SheetNames).toHaveLength(1);
    return XLSX.utils.sheet_to_json<Array<string | number>>(workbook.Sheets[workbook.SheetNames[0]], { header: 1, defval: "" });
}
function totals(rows: Array<Array<string | number>>) {
    const value = (label: string) => {
        const row = rows.find(row => row.includes(label));
        expect(row, label).toBeDefined();
        return pence(String(row![row!.indexOf(label) + 1]));
    };
    return { ex: value("CONTRACT SUM (exc. VAT)"), inc: value("TOTAL inc. VAT") };
}

it("round-trips one synthetic price through screen, both Excel copies, client PDF and proposal without leaking margins", async () => {
    const estimate: Estimate = {
        id: "synthetic-estimate", project_id: "synthetic-job", is_active: true, is_client_boq: true,
        version_name: "PRIVATE_MARGIN_WORKING_VERSION", client_boq_filename: "PRIVATE_SOURCE.xlsx",
        overhead_pct: 10, profit_pct: 15, risk_pct: 0, prelims_pct: 10,
        discount_pct: 0, discount_reason: "", total_cost: 1123.46,
        estimate_lines: [
            { id: "line-1", estimate_id: "synthetic-estimate", description: "SYNTH measured work", quantity: 3,
                unit: "m2", unit_rate: 333.33666667, line_total: 1000.01, trade_section: "General",
                line_type: "general", pricing_mode: "simple", estimate_line_components: [], notes: "PRIVATE_SUPPLIER_MARGIN_NOTE" },
            { id: "line-2", estimate_id: "synthetic-estimate", description: "SYNTH prime cost allowance", quantity: 1,
                unit: "item", unit_rate: 123.45, line_total: 123.45, trade_section: "General",
                line_type: "pc_sum", pricing_mode: "simple", estimate_line_components: [] },
        ],
    };
    // Independent penny oracle: 1000.01 × 1.10 prelims × 1.10 overhead
    // × 1.15 profit + 123.45 face-value PC = 1514.96; VAT 302.99.
    const expected = { ex: 151496, inc: 181795 };
    const before = structuredClone(estimate);
    capture.state = initialEstimatingState([estimate], { pendingEstimateId: "pending" });
    const screen = renderToStaticMarkup(createElement(EstimateClient, {
        estimates: [estimate], project: { id: estimate.project_id, name: "SYNTH export check", client_name: "", brief_scope: "", is_vat_reverse_charge: false },
    }));
    expect({
        ex: pence(screen.match(/data-contract-sum[^>]*>([^<]+)/)?.[1]),
        inc: pence(screen.match(/Total including VAT<\/dt><dd[^>]*>([^<]+)/)?.[1]),
    }).toEqual(expected);

    const clientBytes = serializeClientBoQWorkbook(buildClientBoQWorkbook(estimate, { is_vat_reverse_charge: false }));
    expect(inspectSerializedClientBoQFile(clientBytes)).toEqual([]);
    const clientRows = workbookRows(clientBytes);
    expect(totals(clientRows)).toEqual(expected);
    capture.writeFile.mockClear();
    await exportBoQToExcel(estimate, { is_vat_reverse_charge: false });
    expect(capture.writeFile).toHaveBeenCalledTimes(1);
    const internalWorkbook = capture.writeFile.mock.calls[0][0] as XLSX.WorkBook;
    const internalRows = workbookRows(XLSX.write(internalWorkbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
    expect(totals(internalRows)).toEqual(expected);
    expect(internalRows[0]).toContain("INTERNAL ESTIMATE — NOT FOR CLIENT ISSUE");
    expect(internalRows.flat().join(" ")).toContain("Profit (15%)");

    // JSON serialization models the stored proposal snapshot boundary; no publish,
    // database, network, consent or download operation is performed.
    const input = minimalInput();
    const snapshot = JSON.parse(JSON.stringify(buildProposalPublicationSnapshot({ ...input, estimate, vatRate: 20, vatTreatment: "standard" })));
    const document = buildProposalDocument(snapshot);
    const proposal = plainHtml(renderToStaticMarkup(createElement(ProposalDocumentView, { doc: document })));
    const pdf = renderProposalBrochure(document).doc;
    // Read strings from the serialized PDF bytes (not just the document model).
    const pdfBytes = new Uint8Array(pdf.output("arraybuffer"));
    const pdfSource = Buffer.from(pdfBytes).toString("latin1");
    expect(pdfSource.startsWith("%PDF-")).toBe(true);
    const clientPdf = [...pdfSource.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)]
        .map(match => match[1].replace(/\\([()\\])/g, "$1")).join(" ").replace(/\s+/g, " ");
    for (const output of [proposal, clientPdf]) {
        expect(pence(output.match(/Total before VAT\s+(£[\d,]+\.\d{2})/i)?.[1])).toBe(expected.ex);
        expect(pence(output.match(/(?:Total|Price) including VAT\s+(£[\d,]+\.\d{2})/i)?.[1])).toBe(expected.inc);
    }
    for (const clientOutput of [clientRows.flat().join(" "), proposal, clientPdf]) {
        // The existing face-value allowance explanation names adjustments but
        // discloses no internal percentages/amounts. Exempt only that exact
        // public sentence; every other margin label remains forbidden.
        const disclosure = clientOutput.replace("No overhead, risk, profit or discount adjustment is applied to them.", "");
        expect(disclosure).not.toMatch(/\b(?:overhead|profit|risk|margin)\b/i);
        expect(clientOutput).not.toContain("PRIVATE_");
    }
    expect(estimate).toEqual(before);
});
