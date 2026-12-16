import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import type { Estimate, EstimateLine } from "@/app/dashboard/projects/costs/types";
import { buildClientSafeBoQLines, buildClientBoQWorkbook, serializeClientBoQWorkbook, inspectSerializedClientBoQFile } from "./client-boq-export";
import { buildProposalPublicationSnapshot } from "./proposal-publication";
import { buildProposalDocument } from "./proposal-document";
import { minimalInput } from "./__fixtures__/proposal";
import { roundMoney } from "./financial";

function data(count: number) {
    const lines: EstimateLine[] = Array.from({length: count}, (_, i) => ({
        id: `row-${i}`, estimate_id: "synthetic", client_ref: `REF-${i + 1}`, description: `SYNTH work ${i + 1}`, quantity: 3, unit: "m2", unit_rate: 333.33666667, line_total: 1000.01, trade_section: "General", line_type: "general", pricing_mode: "simple", estimate_line_components: [],
    }));
    lines[count - 1] = {...lines[count - 1], description: "SYNTH face-value allowance", quantity: 1, unit_rate: 123.45, line_total: 123.45, line_type: "pc_sum"};
    const estimate: Estimate = {id:"synthetic",project_id:"job",version_name:"PRIVATE_VERSION",is_active:true,is_client_boq:true,overhead_pct:10,risk_pct:0,profit_pct:15,prelims_pct:0,discount_pct:0,discount_reason:"",total_cost:0,estimate_lines:lines};
    const before = JSON.stringify(estimate);
    const input = minimalInput();
    input.estimate = estimate;
    const snapshot = buildProposalPublicationSnapshot(input);
    const exported = buildClientSafeBoQLines(estimate, lines);
    const bytes = serializeClientBoQWorkbook(buildClientBoQWorkbook(estimate));
    const wb = XLSX.read(bytes,{type:"array"});
    const rows = XLSX.utils.sheet_to_json<Array<string|number>>(wb.Sheets[wb.SheetNames[0]],{header:1,defval:""});
    return {estimate,before,snapshot,exported,bytes,rows};
}
for (const [name,count] of [["domestic",12],["Shoreline-shaped synthetic",55]] as const) {
    describe(`${name} client row parity`, () => {
        it("retains the priced reference count without an extra rounding row", () => {
            const d=data(count);
            expect(d.exported.exportLines).toHaveLength(count);
            expect(d.exported.exportLines.some(line=>line.is_rounding_reconciliation)).toBe(false);
            expect(d.exported.exportLines.map(line=>line.client_ref)).toEqual(d.estimate.estimate_lines.map(line=>line.client_ref));
            expect(JSON.stringify(d.estimate)).toBe(d.before);
        });
        it("matches every serialized Excel amount to the publication and PDF document row", () => {
            const d=data(count);
            const excel=new Map(d.rows.filter(row=>String(row[0]).startsWith("REF-")).map(row=>[String(row[0]),Number(row[5])]));
            const doc=buildProposalDocument(JSON.parse(JSON.stringify(d.snapshot)));
            const pdfRows=doc.sections.flatMap(section=>section.blocks.flatMap(block=>block.type==="price" ? block.groups.flatMap(group=>group.items) : []));
            for (const item of d.snapshot.commercial.fee_items) {
                const ref=item.client_ref!;
                expect(excel.get(ref),ref).toBe(item.amount_ex_vat);
                const pdf=pdfRows.find(row=>row.reference===ref);
                expect(pdf,ref).toBeDefined();
                expect(Number(pdf!.amount.replace(/[£,]/g,"")),ref).toBe(item.amount_ex_vat);
                const source=d.estimate.estimate_lines.find(line=>line.client_ref===ref)!;
                const output=d.exported.exportLines.find(line=>line.client_ref===ref)!;
                expect(output.quantity).toBe(source.quantity);
                if(output.unit_rate!==null) expect(roundMoney(output.quantity*output.unit_rate)).toBe(output.line_total);
            }
            expect(excel.size).toBe(count);
            expect(excel.get(`REF-${count}`)).toBe(123.45);
            expect(roundMoney([...excel.values()].reduce((sum,n)=>sum+n,0))).toBe(d.snapshot.commercial.contract_sum_ex_vat);
            expect(inspectSerializedClientBoQFile(d.bytes)).toEqual([]);
            expect(d.rows.flat().join(" ")).not.toContain("PRIVATE_VERSION");
            expect(JSON.stringify(d.estimate)).toBe(d.before);
        });
    });
}


for (const count of [12,55]) {
    it(`keeps row pennies stable when publication loads the same ${count} lines in reverse`, () => {
        const d=data(count);
        const input=minimalInput();
        input.estimate={...d.estimate,estimate_lines:[...d.estimate.estimate_lines].reverse()};
        const reordered=buildProposalPublicationSnapshot(input);
        const excel=new Map(d.exported.exportLines.map(line=>[line.client_ref,line.line_total]));
        for(const item of reordered.commercial.fee_items) expect(excel.get(item.client_ref!),item.client_ref!).toBe(item.amount_ex_vat);
        expect(JSON.stringify(d.estimate)).toBe(d.before);
    });
}
