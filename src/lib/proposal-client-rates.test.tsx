import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ProposalDocumentView from "@/components/proposal/proposal-document-view";
import { minimalInput } from "./__fixtures__/proposal";
import { buildProposalDocument, type ProposalDocument } from "./proposal-document";
import { buildProposalPublicationSnapshot, type ProposalPublicationSnapshot } from "./proposal-publication";
import { PAGE, renderProposalBrochure } from "./pdf/proposal-brochure";
import { clientBoQDisplayRate } from "./client-boq-export"; // Test-only import; document must not import XLSX.
import { roundMoney } from "./financial";
import { jsPDF } from "jspdf";

const LONG_UNIT="synthetic measurement unit with long public label";
const RATE_BASIS="Rates are before VAT and calculated from each line total.";
const GOLDENS=["All-in rate £3.33333333 per m2","All-in rate £6,250.00 per m3","All-in rate £20.00 per m2","All-in rate -£5.00 per m2","All-in rate £100.00 per sum","All-in rate £1.42857143 per day"];
function scenario(count:number,version=9){
    const input=minimalInput();input.versionNumber=7;
    input.project.programme_phases=Array.from({length:count===12?6:16},(_,i)=>({name:`Synthetic stage ${i+1}`,calculatedDays:2,manualDays:2,manhours:0,startOffset:i*2}));
    const q=[3,0.0004,1.2345,2,1,7],totals=[10,2.50,24.69,-10,100,10],units=["m2","m3","m2","m2","sum","day"];
    input.estimate={...input.estimate,is_client_boq:true,overhead_pct:0,profit_pct:0,risk_pct:0,prelims_pct:0,discount_pct:0,
        estimate_lines:Array.from({length:count},(_,i)=>({id:`rate-${i+1}`,client_ref:`R${String(i+1).padStart(2,"0")}`,trade_section:"Measured work",description:`Synthetic rate ${i+1}`,
            quantity:i<6?q[i]:i===count-2?3:i+1,unit:i<6?units[i]:i===6?LONG_UNIT:"item",line_total:i<6?totals[i]:i===count-2?50.01:i===count-1?75.01:100+i,
            line_type:i===count-2?"pc_sum":i===count-1?"provisional_sum":"general",
            unit_rate:999999.1234,estimate_line_components:[{description:"RESOURCE_COST_SENTINEL",unit_rate:888888.4321}],
        }))};
    const snapshot=buildProposalPublicationSnapshot(input);
    expect(snapshot.commercial.fee_items.find(row=>row.client_ref==="R07")?.unit).toBe(LONG_UNIT);
    // Planned9 must compile while the dependency still stamps8.
    snapshot.document_presentation_version=version as NonNullable<ProposalPublicationSnapshot["document_presentation_version"]>;
    return {input,snapshot};
}
function priceItems(doc:ProposalDocument){
    const block=doc.sections.find(s=>s.id==="price")?.blocks.find(b=>b.type==="price");
    if(!block||block.type!=="price")throw Error("Expected actual price block");
    return block.groups.flatMap(g=>g.items) as Array<{reference?:string;quantity:string;amount:string;rate?:string}>;
}
function pdfResult(doc:ProposalDocument){
    const rendered=renderProposalBrochure(doc);const serialized=Buffer.from(rendered.doc.output("arraybuffer")).toString("latin1");
    expect(serialized.startsWith("%PDF-")).toBe(true);
    const text=[...serialized.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map(m=>m[1].replace(/\\([()\\])/g,"$1")).join("\n");
    return {rendered,text};
}
function safePublicOutput(value:string){expect(value).not.toMatch(/999999|888888|RESOURCE_COST_SENTINEL|unit_rate|estimate_line_components/);}
for(const count of [12,55])describe(`${count}-line public derived rates`,()=>{
    it("adds pinned all-in client rates to the actual shared document without changing public pennies or snapshots",()=>{
        const {snapshot}=scenario(count);const before=JSON.stringify(snapshot);const doc=buildProposalDocument(snapshot);const rows=priceItems(doc);
        expect(rows.slice(0,6).map(row=>row.rate)).toEqual(GOLDENS);
        expect(JSON.stringify(doc)).toContain(RATE_BASIS);
        for(const row of rows){
            const item=snapshot.commercial.fee_items.find(item=>item.client_ref===row.reference)!;
            const parsed=row.rate?.match(/^All-in rate (-?£[\d,]+(?:\.\d+)?) per /);
            expect(parsed).not.toBeNull();const rate=Number(parsed![1].replace(/[£,]/g,""));
            expect(roundMoney(item.quantity*rate)).toBe(item.amount_ex_vat);
        }
        expect(rows.find(row=>row.reference===`R${String(count-1).padStart(2,"0")}`)?.rate).toBe("All-in rate £16.67 per item");
        expect(roundMoney(snapshot.commercial.fee_items.reduce((sum,row)=>sum+row.amount_ex_vat,0))).toBe(snapshot.commercial.contract_sum_ex_vat);
        expect(doc.reference).toContain("-V7");expect(JSON.stringify(snapshot)).toBe(before);safePublicOutput(JSON.stringify(doc));
        const old=buildProposalDocument({...snapshot,document_presentation_version:8});
        expect(rows.map(row=>[row.reference,row.quantity,row.amount])).toEqual(priceItems(old).map(row=>[row.reference,row.quantity,row.amount]));
        expect(doc.sections.find(s=>s.id==="programme")).toEqual(old.sections.find(s=>s.id==="programme"));
    });
    it("renders client rates in real proposal HTML, not internal stored rates",()=>{
        const {snapshot}=scenario(count);const html=renderToStaticMarkup(createElement(ProposalDocumentView,{doc:buildProposalDocument(snapshot)}));
        for(const rate of GOLDENS)expect(html).toContain(rate);expect(html).toContain(RATE_BASIS);safePublicOutput(html);
        expect(html).toContain("0.0004 m3");expect(html).toContain("1.2345 m2");
    });
    it("writes client rates into serialized PDF text with wrapped-rate row space and sound page bounds",()=>{
        const {snapshot}=scenario(count);const doc=buildProposalDocument(snapshot);const {rendered,text}=pdfResult(doc);
        for(const rate of GOLDENS)expect(text).toContain(rate);expect(text.replace(/\s+/g," ")).toContain(RATE_BASIS);safePublicOutput(text);
        for(let i=1;i<=count;i++)expect(text.replace(/\s+/g," ")).toContain(`R${String(i).padStart(2,"0")} Synthetic rate ${i}`);
        const legacy=pdfResult(buildProposalDocument({...snapshot,document_presentation_version:8})).rendered;
        const rows=rendered.layout.filter(e=>e.section==="price"&&e.kind==="row");
        const oldRows=legacy.layout.filter(e=>e.section==="price"&&e.kind==="row");
        const measure=new jsPDF({unit:"mm",format:"a4"});measure.setFont("helvetica","normal");measure.setFontSize(9);
        const rateLines=measure.splitTextToSize(`All-in rate £15.14285714 per ${LONG_UNIT}`,PAGE.contentWidth-42) as string[];
        for(const line of rateLines)expect(text).toContain(line);
        expect(rows[6].bottom-rows[6].top-(oldRows[6].bottom-oldRows[6].top)).toBeGreaterThanOrEqual(4.4*rateLines.length-0.011);
        for(const entry of rendered.layout){expect(entry.top).toBeGreaterThanOrEqual(PAGE.contentTop-4.01);expect(entry.bottom).toBeLessThanOrEqual(PAGE.contentBottom+0.01);}
    });
    for(const version of [1,2,3,4,5,6,7,8])it(`keeps issued presentation${version} free of the new rate field and text`,()=>{
        const {snapshot}=scenario(count,version);const before=JSON.stringify(snapshot);const doc=buildProposalDocument(snapshot);
        for(const row of priceItems(doc))expect(Object.hasOwn(row,"rate")).toBe(false);
        expect(renderToStaticMarkup(createElement(ProposalDocumentView,{doc}))).not.toContain("All-in rate");
        expect(pdfResult(doc).text).not.toContain("All-in rate");expect(JSON.stringify(snapshot)).toBe(before);
    });
});
for(const quantity of [0,-2,NaN,Infinity,99_999_999.9999])it(`planned9 does not invent a rate for quantity ${quantity}`,()=>{
    const {snapshot}=scenario(12);snapshot.commercial.fee_items[0]={...snapshot.commercial.fee_items[0],quantity,amount_ex_vat:quantity===99_999_999.9999?0.01:10};
    expect(priceItems(buildProposalDocument(snapshot))[0].rate).toBe("Line total applies");
});
it("derives PC/provisional client rates from public face values without applying the work markup again",()=>{
    const {input}=scenario(12);input.estimate.overhead_pct=10;input.estimate.profit_pct=15;
    const snapshot=buildProposalPublicationSnapshot(input);snapshot.document_presentation_version=9 as NonNullable<ProposalPublicationSnapshot["document_presentation_version"]>;
    const rows=priceItems(buildProposalDocument(snapshot));
    expect(rows.find(row=>row.reference==="R11")?.rate).toBe("All-in rate £16.67 per item");
    expect(snapshot.commercial.fee_items.find(row=>row.client_ref==="R11")?.amount_ex_vat).toBe(50.01);
    expect(rows[0].rate).toBe("All-in rate £4.21666667 per m2");
});
it.each([
    [3,10,3.33333333],[0.0004,2.50,6250],[3,50.01,16.67],[2,-10,-5],[2,0,0],
    [0,10,null],[-2,10,null],[NaN,10,null],[Infinity,10,null],[99_999_999.9999,0.01,null],[2,NaN,null],[2,Infinity,null],[2,-Infinity,null],
])("shared client rate policy quantity%s amount%s has pinned display rate%s",(quantity,amount,rate)=>{
    expect(clientBoQDisplayRate(quantity!,amount!)).toEqual({unit_rate:rate,total_authoritative:rate===null});
});
