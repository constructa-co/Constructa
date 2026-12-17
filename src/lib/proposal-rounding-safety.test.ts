import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import type { Estimate, EstimateLine } from "@/app/dashboard/projects/costs/types";
import { minimalInput } from "./__fixtures__/proposal";
import { buildProposalPublicationSnapshot } from "./proposal-publication";
import { buildProposalDocument } from "./proposal-document";
import { buildClientSafeBoQLines, buildClientBoQWorkbook, serializeClientBoQWorkbook } from "./client-boq-export";
import { roundMoney } from "./financial";

function line(i:number, amount:number, face=false):EstimateLine {
 return {id:`line-${String(i).padStart(3,"0")}`,estimate_id:"synthetic",client_ref:`REF-${i+1}`,description:`Synthetic item ${i+1}`,quantity:i+1,unit:"m2",unit_rate:amount/(i+1),line_total:amount,trade_section:"General",line_type:face?"pc_sum":"general",pricing_mode:"simple",estimate_line_components:[]};
}
function estimate(lines:EstimateLine[],discount=0):Estimate {
 return {id:"synthetic",project_id:"job",version_name:"PRIVATE_MARGIN_SENTINEL",is_active:true,is_client_boq:true,overhead_pct:0,risk_pct:0,profit_pct:0,prelims_pct:0,discount_pct:discount,discount_reason:"Synthetic adjustment",total_cost:0,estimate_lines:lines};
}
function publication(e:Estimate){const input=minimalInput();input.estimate=e;return buildProposalPublicationSnapshot(input);}
for(const [name,count] of [["domestic",12],["Shoreline-shaped synthetic",55]] as const){
 describe(`${name} publication rounding safety`,()=>{
  it("refuses the same sign-reversing residual as standard Excel",()=>{
   const e=estimate([...Array.from({length:count-3},(_,i)=>line(i,0.01)),...Array.from({length:3},(_,i)=>line(count-3+i,1.006,true))],50);
   const before=JSON.stringify(e);expect(e.estimate_lines).toHaveLength(count);
   expect(()=>buildClientSafeBoQLines(e,e.estimate_lines)).toThrow(/reverse.*sign/);
   expect(()=>publication(e)).toThrow(/reverse.*sign/);
   expect(JSON.stringify(e)).toBe(before);
  });
  it("refuses the same excessive rounding gap as standard Excel",()=>{
   const e=estimate([line(0,0.01),...Array.from({length:count-1},(_,i)=>line(i+1,1.006,true))]);
   const before=JSON.stringify(e);expect(e.estimate_lines).toHaveLength(count);
   expect(()=>buildClientSafeBoQLines(e,e.estimate_lines)).toThrow(/rounding tolerance/);
   expect(()=>publication(e)).toThrow(/rounding tolerance/);
   expect(JSON.stringify(e)).toBe(before);
  });
  it("keeps valid serialized Excel and publication pennies, quantities and PC face values equal",()=>{
   const e=estimate(Array.from({length:count},(_,i)=>line(i,i===count-1?123.45:1000.01,i===count-1)));e.overhead_pct=10;e.profit_pct=15;
   const before=JSON.stringify(e),snapshot=publication(e),exported=buildClientSafeBoQLines(e,e.estimate_lines);
   const wb=XLSX.read(serializeClientBoQWorkbook(buildClientBoQWorkbook(e)),{type:"array"});
   const rows=XLSX.utils.sheet_to_json<Array<string|number>>(wb.Sheets[wb.SheetNames[0]],{header:1,defval:""});
   for(const item of snapshot.commercial.fee_items){const row=rows.find(r=>r[0]===item.client_ref)!;expect(row).toBeDefined();expect(row[2]).toBe(item.quantity);expect(row[5]).toBe(item.amount_ex_vat);}
   expect(snapshot.commercial.fee_items).toHaveLength(count);expect(snapshot.commercial.fee_items.at(-1)?.amount_ex_vat).toBe(123.45);
   expect(roundMoney(snapshot.commercial.fee_items.reduce((sum,x)=>sum+x.amount_ex_vat,0))).toBe(exported.contractSum);
   expect(snapshot.commercial.estimate_version_name).toBe("PRIVATE_MARGIN_SENTINEL");
   expect(JSON.stringify(buildProposalDocument(snapshot))).not.toContain("PRIVATE_MARGIN_SENTINEL");expect(JSON.stringify(rows)).not.toContain("PRIVATE_MARGIN_SENTINEL");expect(JSON.stringify(e)).toBe(before);
   const issued=JSON.parse(JSON.stringify(snapshot));const frozen=JSON.stringify(issued);buildProposalDocument(issued);expect(JSON.stringify(issued)).toBe(frozen);
  });
 });
}
