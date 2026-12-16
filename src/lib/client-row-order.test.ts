import { describe, expect, it } from "vitest";
import { toEstimate } from "@/app/dashboard/projects/costs/estimate-mapping";
import { proposalEstimateFromRow } from "./proposal-publication";

describe("saved client bill row order", () => {
    for (const count of [12, 55]) {
        it(`${count} rows recover preview order from existing persisted ordinals, not references or database return order`, () => {
            const original = Array.from({ length: count }, (_, i) => ({ id: `line-${i}`, sort_order: i, client_ref: `Z-${count-i}`, description: `Work ${i}`, quantity: i + 1, unit: "m", line_total: (i+1)*3, unit_rate: 3 }));
            const returned = [...original].reverse();
            const row = { id: "estimate", is_client_boq: true, estimate_lines: returned };
            expect(toEstimate(row).estimate_lines.map(l => l.id)).toEqual(original.map(l => l.id));
            expect(proposalEstimateFromRow(row).estimate_lines.map(l => l.id)).toEqual(original.map(l => l.id));
            expect(returned).toEqual([...original].reverse());
            expect(toEstimate(row).estimate_lines.map(l => [l.client_ref,l.quantity,l.line_total])).toEqual(original.map(l => [l.client_ref,l.quantity,l.line_total]));
        });
    }
    it("does not invent order for legacy unranked rows", () => {
        const lines = [{ id:"b",sort_order:null },{id:"a"}];
        expect(toEstimate({estimate_lines:lines}).estimate_lines.map(l=>l.id)).toEqual(["b","a"]);
    });
});

it.each([[0,0],[0,-1],[0,1.5],[0,Number.NaN],[0,2147483648]])("retains entire loaded order when explicit ordinal evidence is ambiguous %j", (first,second) => {
    const rows=[{id:"b",sort_order:first},{id:"a",sort_order:second}];
    expect(toEstimate({is_client_boq:true,estimate_lines:rows}).estimate_lines.map(l=>l.id)).toEqual(["b","a"]);
    expect(proposalEstimateFromRow({is_client_boq:true,estimate_lines:rows}).estimate_lines.map(l=>l.id)).toEqual(["b","a"]);
});
it("does not reorder ordinary non-client estimates",()=>{
    const rows=[{id:"b",sort_order:1},{id:"a",sort_order:0}];
    expect(toEstimate({is_client_boq:false,estimate_lines:rows}).estimate_lines.map(l=>l.id)).toEqual(["b","a"]);
});

// Actual serialized output consumers, not a copied sorting implementation.
it.each([12,55])("%i-row reloaded client bill keeps ordered references and penny totals in Excel and future proposal", async count => {
    const XLSX = await import("xlsx");
    const { buildClientSafeBoQLines, buildClientBoQWorkbook, serializeClientBoQWorkbook } = await import("./client-boq-export");
    const { buildProposalPublicationSnapshot } = await import("./proposal-publication");
    const { minimalInput } = await import("./__fixtures__/proposal");
    const { roundMoney } = await import("./financial");
    const original = Array.from({length:count},(_,i)=>({id:`line-${i}`,estimate_id:"e",sort_order:i,client_ref:`Z-${count-i}`,description:`Work ${i}`,trade_section:"Measured works",quantity:i+1,unit:"m",unit_rate:103.17,line_total:Math.round((i+1)*103.17*100)/100,line_type:"general",pricing_mode:"simple" as const,estimate_line_components:[]}));
    const raw = {id:"e",project_id:"p",version_name:"Sample",is_active:true,is_client_boq:true,overhead_pct:10,profit_pct:15,risk_pct:0,prelims_pct:0,discount_pct:0,discount_reason:"",total_cost:0,estimate_lines:[...original].reverse()};
    const estimate = toEstimate(raw);
    const exported = buildClientSafeBoQLines(estimate,estimate.estimate_lines);
    const base = minimalInput();
    const proposal = buildProposalPublicationSnapshot({...base,estimate:proposalEstimateFromRow(raw)});
    const items = proposal.commercial.fee_items;
    expect(items.map(row=>row.client_ref)).toEqual(original.map(row=>row.client_ref));
    expect(items.map(row=>[row.client_ref,row.quantity])).toEqual(original.map(row=>[row.client_ref,row.quantity]));
    expect(items.every(row=>row.amount_ex_vat>0)).toBe(true);
    const marked = original.map(row=>roundMoney(row.line_total*1.265));
    const residual = roundMoney(exported.contractSum-marked.reduce((sum,value)=>sum+value,0));
    // #374 selects the highest binary stable id, not the last displayed ordinal.
    const target = original.findIndex(row => row.id === "line-9");
    expect(target).toBe(9);
    expect(items.map(row=>row.amount_ex_vat)).toEqual(marked.map((amount,index)=>roundMoney(amount+(index===target?residual:0))));
    expect(exported.exportLines.filter(row=>row.client_ref).map(row=>row.client_ref)).toEqual(original.map(row=>row.client_ref));
    expect(roundMoney(items.reduce((sum,row)=>sum+row.amount_ex_vat,0))).toBe(exported.contractSum);
    expect(roundMoney(exported.exportLines.reduce((sum,row)=>sum+row.line_total,0))).toBe(exported.contractSum);
    const workbook = XLSX.read(serializeClientBoQWorkbook(buildClientBoQWorkbook(estimate)),{type:"array"});
    const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[workbook.SheetNames[0]],{header:1});
    const priced = rows.filter(row=>typeof row[0]==="string" && row[0].startsWith("Z-"));
    expect(priced.map(row=>row[0])).toEqual(original.map(row=>row.client_ref));
    expect(priced.map(row=>[row[0],row[2]])).toEqual(original.map(row=>[row.client_ref,row.quantity]));
    expect(priced.map(row=>Number(row[5]))).toEqual(items.map(row=>row.amount_ex_vat));
    expect(priced.every(row=>Number(row[5])>0)).toBe(true);
    expect(roundMoney(rows.filter(row=>typeof row[5]==="number").reduce((sum,row)=>sum+Number(row[5]),0))).toBe(exported.contractSum);
});

// D198 explicitly supersedes D197 mixed-null whole-array fallback, not invalid-rank fallback.
it.each([12,55])("%i ranked rows retain their verified prefix after later unranked inserts", async count => {
    const ranked = Array.from({length:count},(_,i)=>({id:`ranked-${i}`,sort_order:i,client_ref:`R-${count-i}`,description:`Work ${i}`,trade_section:"Measured",quantity:i+1,unit:"m",unit_rate:103.17,line_total:Math.round((i+1)*103.17*100)/100,line_type:"general"}));
    const tail = [
        {id:"manual",sort_order:null,client_ref:"MAN",description:"Manual addition",trade_section:"Measured",quantity:2,unit:"nr",unit_rate:123,line_total:246,line_type:"general"},
        {id:"programme",client_ref:"PROG",description:"Programme addition",trade_section:"Measured",quantity:1,unit:"sum",unit_rate:312,line_total:312,line_type:"general"},
        {id:"drawing",sort_order:undefined,client_ref:"DRAW",description:"Drawing addition",trade_section:"Measured",quantity:4,unit:"m",unit_rate:54,line_total:216,line_type:"general"},
    ];
    const loaded = [tail[1],...ranked.slice().reverse(),tail[0],tail[2]];
    const expected = [...ranked,tail[1],tail[0],tail[2]];
    const raw = {id:"e",project_id:"p",version_name:"Sample",is_active:true,is_client_boq:true,overhead_pct:10,profit_pct:15,risk_pct:0,prelims_pct:0,discount_pct:0,discount_reason:"",total_cost:0,estimate_lines:loaded};
    const estimate=toEstimate(raw);
    expect(estimate.estimate_lines.map(l=>[l.id,l.client_ref,l.quantity,l.line_total])).toEqual(expected.map(l=>[l.id,l.client_ref,l.quantity,l.line_total]));
    expect(proposalEstimateFromRow(raw).estimate_lines.map(l=>l.id)).toEqual(expected.map(l=>l.id));
    const {buildClientBoQWorkbook,serializeClientBoQWorkbook,buildClientSafeBoQLines}=await import("./client-boq-export");
    const XLSX=await import("xlsx");
    const {minimalInput}=await import("./__fixtures__/proposal");
    const {buildProposalPublicationSnapshot}=await import("./proposal-publication");
    const {roundMoney}=await import("./financial");
    const proposal=buildProposalPublicationSnapshot({...minimalInput(),estimate:proposalEstimateFromRow(raw)});
    expect(proposal.commercial.fee_items.map(l=>[l.client_ref,l.quantity])).toEqual(expected.map(l=>[l.client_ref,l.quantity]));
    const exported=buildClientSafeBoQLines(estimate,estimate.estimate_lines);
    const wb=XLSX.read(serializeClientBoQWorkbook(buildClientBoQWorkbook(estimate)),{type:"array"});
    const cells=XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]],{header:1});
    const refs=new Set(expected.map(l=>l.client_ref));
    expect(cells.filter(r=>refs.has(String(r[0]))).map(r=>[r[0],r[2]])).toEqual(expected.map(l=>[l.client_ref,l.quantity]));
    expect(roundMoney(proposal.commercial.fee_items.reduce((sum,l)=>sum+l.amount_ex_vat,0))).toBe(exported.contractSum);
    expect(roundMoney(exported.exportLines.reduce((sum,l)=>sum+l.line_total,0))).toBe(exported.contractSum);
    expect(loaded[0].id).toBe("programme");
});
it("keeps an entirely unranked client legacy array in loaded order",()=>{
    const lines=[{id:"b",sort_order:null},{id:"a"},{id:"c",sort_order:undefined}];
    expect(toEstimate({is_client_boq:true,estimate_lines:lines}).estimate_lines.map(l=>l.id)).toEqual(["b","a","c"]);
});

it.each([12,55])("%i legacy unranked bill rows are not displaced by historic count-ranked additions without rank-zero evidence",count=>{
    const legacy=Array.from({length:count},(_,i)=>({id:`legacy-${i}`,sort_order:null as number|null}));
    const loaded=[legacy[0],{id:"historic-measure-A",sort_order:count},...legacy.slice(1),{id:"historic-measure-B",sort_order:count+1}];
    expect(toEstimate({is_client_boq:true,estimate_lines:loaded}).estimate_lines.map(l=>l.id)).toEqual(loaded.map(l=>l.id));
    expect(proposalEstimateFromRow({is_client_boq:true,estimate_lines:loaded}).estimate_lines.map(l=>l.id)).toEqual(loaded.map(l=>l.id));
});
