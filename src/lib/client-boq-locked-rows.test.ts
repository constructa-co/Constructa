import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildClientSafeBoQLines, buildClientBoQWorkbook, inspectSerializedClientBoQFile, serializeClientBoQWorkbook } from "./client-boq-export";
import { computeContractSumValue, roundMoney } from "./financial";
import type { Estimate, EstimateLine } from "@/app/dashboard/projects/costs/types";

const locked = { presentation: "locked_client_rows" } as const;
function line(index: number, over: Partial<EstimateLine> = {}): EstimateLine {
    return { id: `row-${index}`, estimate_id: "estimate", client_ref: String(index), description: `Synthetic client work ${index}`, quantity: 2, unit: "m2", unit_rate: 50, line_total: 100, trade_section: index % 2 ? "A" : "B", line_type: "standard", pricing_mode: "simple", estimate_line_components: [], ...over };
}
function estimate(lines: EstimateLine[]): Estimate {
    return { id: "estimate", project_id: "project", version_name: "PRIVATE_VERSION_SENTINEL", client_boq_filename: "PRIVATE_SOURCE_SENTINEL.xlsx", is_active: true, is_client_boq: true, total_cost: 0, overhead_pct: 7, risk_pct: 3, profit_pct: 17.5, prelims_pct: 10, discount_pct: 2, discount_reason: "", estimate_lines: lines };
}
function scenario(count: number) {
    const client = Array.from({ length: count }, (_, i) => line(i + 1, i === count - 1 ? { line_type: "pc_sum", quantity: 3, unit_rate: 16.67, line_total: 50.01 } : {}));
    return { client, e: estimate([...client, line(999, { client_ref: "", trade_section: "Preliminaries", description: "PRIVATE_PRELIM_SENTINEL", quantity: 1, unit: "sum", unit_rate: 123.45, line_total: 123.45 })]) };
}

describe("explicit locked client-row Excel presentation", () => {
    for (const count of [12, 55]) {
        it(`${count} rows retain identities and quantities, absorb declared preliminaries and tie exactly`, () => {
            const { client, e } = scenario(count); const before = JSON.stringify(e);
            const result = buildClientSafeBoQLines(e, e.estimate_lines, locked);
            expect(result.exportLines).toHaveLength(count);
            expect(result.exportLines.map(l => [l.client_ref, l.quantity, l.unit])).toEqual(client.map(l => [l.client_ref, l.quantity, l.unit]));
            expect(result.exportLines.at(-1)?.line_total).toBe(50.01);
            expect(roundMoney(result.exportLines.reduce((s, l) => s + l.line_total, 0))).toBe(computeContractSumValue(e, e.estimate_lines));
            expect(result.exportLines.some(l => l.is_rounding_reconciliation || l.description.includes("PRIVATE_PRELIM"))).toBe(false);
            for (const row of result.exportLines) { expect(row.unit_rate).not.toBeNull(); expect(roundMoney(row.quantity * row.unit_rate!)).toBe(row.line_total); }
            expect(JSON.stringify(e)).toBe(before);
        });
        it(`${count} serialized workbook rows round-trip in original client order without private rows`, () => {
            const { client, e } = scenario(count); const bytes = serializeClientBoQWorkbook(buildClientBoQWorkbook(e, undefined, locked));
            expect(inspectSerializedClientBoQFile(bytes)).toEqual([]);
            const book = XLSX.read(bytes, { type: "array" }); const rows = XLSX.utils.sheet_to_json<(string | number)[]>(book.Sheets[book.SheetNames[0]], { header: 1 });
            const priced = rows.filter(r => typeof r[0] === "string" && /^\d+$/.test(r[0]));
            expect(priced).toHaveLength(count); expect(priced.map(r => [r[0], r[2], r[3]])).toEqual(client.map(l => [l.client_ref, l.quantity, l.unit]));
            for (const row of priced) expect(roundMoney(Number(row[2]) * Number(row[4]))).toBe(row[5]);
            expect(JSON.stringify(rows)).not.toMatch(/PRIVATE_|rounding reconciliation|Overhead|Profit|Risk/);
        });
    }
    it("allocates a one-penny residual deterministically onto existing measured rows", () => {
        const e = estimate([1, 2, 3].map(i => line(i, { quantity: 1, unit_rate: 0.01, line_total: 0.01 }))); Object.assign(e, { overhead_pct: 0, risk_pct: 0, profit_pct: 0, discount_pct: 0, prelims_pct: 33.33333333333333 });
        const first = buildClientSafeBoQLines(e, e.estimate_lines, locked);
        expect(first.exportLines.map(l => l.line_total)).toEqual([0.02, 0.01, 0.01]);
        expect(buildClientSafeBoQLines(e, e.estimate_lines, locked)).toEqual(first);
    });
    for (const [name, patch] of [
        ["duplicate reference", (e: Estimate) => { e.estimate_lines[1].client_ref = "1"; }],
        ["unreferenced non-preliminary", (e: Estimate) => { e.estimate_lines[0].client_ref = ""; }],
        ["zero quantity", (e: Estimate) => { e.estimate_lines[0].quantity = 0; }],
        ["negative credit", (e: Estimate) => { e.estimate_lines[0].line_total = -100; }],
        ["not a client bill", (e: Estimate) => { e.is_client_boq = false; }],
    ] as const) it(`refuses ${name} rather than guessing a distribution`, () => { const { e } = scenario(12); patch(e); expect(() => buildClientSafeBoQLines(e, e.estimate_lines, locked)).toThrow(); });
    it("refuses allowance-only recipients when an added prelim amount cannot be allocated", () => {
        const e = estimate([line(1, { line_type: "pc_sum" }), line(2, { client_ref: "", trade_section: "Preliminaries" })]);
        expect(() => buildClientSafeBoQLines(e, e.estimate_lines, locked)).toThrow();
    });
    it("keeps legacy export behaviour unless this output mode is explicitly selected", () => {
        const { e } = scenario(12); expect(buildClientSafeBoQLines(e, e.estimate_lines).exportLines.length).toBeGreaterThan(12);
    });
});

describe("real imported and measured row vocabulary (independent review F1)", () => {
    for (const count of [12, 55]) it(`${count} importer-shaped general/mixed resource rows and general prelims can export`, () => {
        const { e, client } = scenario(count);
        const measuredTypes = ["general", "labour", "plant", "material", "subcontract", "consultancy"];
        e.estimate_lines = e.estimate_lines.map((row, i) => ({ ...row, line_type: row.line_type === "standard" ? measuredTypes[i % measuredTypes.length] : row.line_type }));
        const output = buildClientSafeBoQLines(e, e.estimate_lines, locked);
        expect(output.exportLines).toHaveLength(count);
        expect(output.exportLines.map(row => row.client_ref)).toEqual(client.map(row => row.client_ref));
        expect(output.exportLines.at(-1)?.line_total).toBe(50.01);
        expect(roundMoney(output.exportLines.reduce((sum, row) => sum + row.line_total, 0))).toBe(computeContractSumValue(e, e.estimate_lines));
    });
});

describe("additional financial boundaries from the independent attacks", () => {
    it("keeps zero rows and several PC/provisional sums at face value, including a 100% measured-work discount", () => {
        const e = estimate([line(1, { line_type: "general" }), line(2, { line_total: 0, unit_rate: 0, line_type: "general" }), line(3, { line_type: "pc_sum" }), line(4, { line_type: "provisional_sum" })]);
        e.discount_pct = 100;
        expect(buildClientSafeBoQLines(e, e.estimate_lines, locked).exportLines.map(r => r.line_total)).toEqual([0, 0, 100, 100]);
    });
    it("preserves arbitrary loaded array order and uses the engine's measured treatment for legacy labels", () => {
        const e = estimate([line(9, { line_type: "legacy_custom" }), line(2, { line_type: "general" }), line(7, { line_type: "plant" })]);
        expect(buildClientSafeBoQLines(e, e.estimate_lines, locked).exportLines.map(r => r.client_ref)).toEqual(["9", "2", "7"]);
    });
    it("refuses a real-shaped duplicate for the actual duplicate reason", () => {
        const e = estimate([line(1, { line_type: "general" }), line(1, { line_type: "labour" })]);
        expect(() => buildClientSafeBoQLines(e, e.estimate_lines, locked)).toThrow(/references must be unique/);
    });
    it("refuses invalid percentages, unsafe penny values and non-representable rates explicitly", () => {
        const invalid = estimate([line(1, { line_type: "general" })]); invalid.profit_pct = NaN;
        expect(() => buildClientSafeBoQLines(invalid, invalid.estimate_lines, locked)).toThrow(/percentages/);
        const huge = estimate([line(1, { line_type: "general", line_total: 1e16 })]);
        expect(() => buildClientSafeBoQLines(huge, huge.estimate_lines, locked)).toThrow(/safe penny precision/);
        const rate = estimate([line(1, { line_type: "general", quantity: 1e12, line_total: 1 })]);
        expect(() => buildClientSafeBoQLines(rate, rate.estimate_lines, locked)).toThrow(/representable all-in rate/);
    });
    it("serializes reverse-charge summary without adding a VAT charge", () => {
        const { e } = scenario(12); const bytes = serializeClientBoQWorkbook(buildClientBoQWorkbook(e, { is_vat_reverse_charge: true }, locked));
        const book = XLSX.read(bytes, { type: "array" }); const rows = XLSX.utils.sheet_to_json<(string | number)[]>(book.Sheets[book.SheetNames[0]], { header: 1 });
        expect(JSON.stringify(rows)).toContain("customer accounts for the VAT"); expect(JSON.stringify(rows)).not.toContain("TOTAL inc. VAT");
    });
});

// D198 actual serialized locked-mode consumer: ranks are evidence, never inferred refs.
type OrderedTestLine = EstimateLine & { sort_order?: number | null };
function rankedLockedScenario(count:number){
    const prefix:OrderedTestLine[]=Array.from({length:count-3},(_,i)=>line(i+1,{
        quantity:i+1,unit_rate:103.17,line_total:roundMoney((i+1)*103.17),
        ...(i===count-5?{line_type:"pc_sum"}:i===count-4?{line_type:"provisional_sum"}:{}),
    })).map((row,i)=>({...row,sort_order:i}));
    const tail:OrderedTestLine[]=[0,1,2].map((i)=>({...line(count-2+i,{quantity:count-2+i,unit_rate:103.17,line_total:roundMoney((count-2+i)*103.17)}),sort_order:null}));
    const loaded:OrderedTestLine[]=[tail[1],...prefix.slice().reverse().slice(0,3),tail[0],...prefix.slice().reverse().slice(3),tail[2]];
    const internal=line(999,{client_ref:"",trade_section:"Preliminaries",description:"PRIVATE_PRELIM_SENTINEL",quantity:1,unit:"sum",unit_rate:123.45,line_total:123.45});
    return {expected:[...prefix,tail[1],tail[0],tail[2]],e:estimate([...loaded,internal])};
}
function serializedLockedRows(e:Estimate){
    const bytes=serializeClientBoQWorkbook(buildClientBoQWorkbook(e,undefined,locked));
    expect(inspectSerializedClientBoQFile(bytes)).toEqual([]);
    const book=XLSX.read(bytes,{type:"array"});
    const rows=XLSX.utils.sheet_to_json<(string|number)[]>(book.Sheets[book.SheetNames[0]],{header:1});
    expect(JSON.stringify(rows)).not.toMatch(/PRIVATE_|rounding reconciliation|Overhead|Profit|Risk/);
    return rows.filter(row=>typeof row[0]==="string"&&/^\d+$/.test(row[0]));
}
for(const count of [12,55]){
    it(`${count} locked serialized rows restore ranked prefix then loaded unranked tail across interleaved sections`,()=>{
        const {expected,e}=rankedLockedScenario(count);const before=JSON.stringify(e);
        const rows=serializedLockedRows(e);
        expect(rows).toHaveLength(count);expect(rows.map(row=>[row[0],row[2],row[3]])).toEqual(expected.map(row=>[row.client_ref,row.quantity,row.unit]));
        const result=buildClientSafeBoQLines(e,e.estimate_lines,locked);
        expect(result.exportLines.map(row=>[row.client_ref,row.quantity,row.unit])).toEqual(expected.map(row=>[row.client_ref,row.quantity,row.unit]));
        expect(rows.map(row=>[row[0],row[4],row[5]])).toEqual(result.exportLines.map(row=>[row.client_ref,row.unit_rate,row.line_total]));
        for(const row of rows){expect(Number(row[5])).toBeGreaterThan(0);expect(roundMoney(Number(row[2])*Number(row[4]))).toBe(row[5]);}
        for(const face of expected.filter(row=>row.line_type==="pc_sum"||row.line_type==="provisional_sum"))expect(rows.find(row=>row[0]===face.client_ref)?.[5]).toBe(face.line_total);
        expect(roundMoney(rows.reduce((sum,row)=>sum+Number(row[5]),0))).toBe(computeContractSumValue(e,e.estimate_lines));
        expect(result.contractSum).toBe(computeContractSumValue(e,e.estimate_lines));expect(JSON.stringify(e)).toBe(before);
    });
}
for(const ambiguity of ["duplicate","invalid","missing zero","all unranked"]){
    it(`locked serialization retains loaded order for ${ambiguity} rank evidence`,()=>{
        const {e}=rankedLockedScenario(12);
        e.estimate_lines=e.estimate_lines.map((row,i)=>{
            if(!row.client_ref)return row;
            if(ambiguity==="all unranked")return {...row,sort_order:null};
            if(ambiguity==="duplicate")return {...row,sort_order:i<3?2:null};
            if(ambiguity==="invalid")return {...row,sort_order:i===2?-1:i===1?0:null};
            return {...row,sort_order:i<3?i+4:null};
        });
        expect(serializedLockedRows(e).map(row=>[row[0],row[2]])).toEqual(e.estimate_lines.filter(row=>row.client_ref).map(row=>[row.client_ref,row.quantity]));
    });
}
