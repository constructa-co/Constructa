import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ProposalDocumentView from "@/components/proposal/proposal-document-view";
import { minimalInput } from "./__fixtures__/proposal";
import { buildProposalDocument, type ProposalDocument } from "./proposal-document";
import { buildProposalPublicationSnapshot, type ProposalPublicationSnapshot } from "./proposal-publication";
import { renderProposalBrochure } from "./pdf/proposal-brochure";

const quantities=[1.23456,0.0004,3,1,0.5,24];
const units=["m2","m3","day","item","week","kg"];
function scenario(count:number,version:number){
    const input=minimalInput();
    input.versionNumber=7;
    input.project.programme_phases=Array.from({length:count===12?6:16},(_,i)=>({name:`Synthetic stage ${i+1}`,calculatedDays:2,manualDays:2,manhours:0,startOffset:i*2}));
    input.estimate={...input.estimate,is_client_boq:true,estimate_lines:Array.from({length:count},(_,i)=>({
        id:`line-${i+1}`,client_ref:`Q${String(i+1).padStart(2,"0")}`,trade_section:"Measured work",description:`Synthetic quantity ${i+1}`,
        quantity:quantities[i%quantities.length],unit:units[i%units.length],line_total:100+i,
    }))};
    const saved=buildProposalPublicationSnapshot(input);
    // Planned presentation8 remains type-compatible while the baseline still stamps7.
    const snapshot:ProposalPublicationSnapshot={...saved,document_presentation_version:version as NonNullable<ProposalPublicationSnapshot["document_presentation_version"]>};
    return {saved,snapshot};
}
function items(doc:ProposalDocument){
    const block=doc.sections.find(section=>section.id==="price")?.blocks.find(block=>block.type==="price");
    if(!block||block.type!=="price")throw Error("Expected actual price block");
    return block.groups.flatMap(group=>group.items);
}
function expectedLabel(i:number,version:number){
    const quantity=quantities[i%quantities.length],unit=units[i%units.length];
    if(quantity===1&&unit==="item")return "";
    const number=version>=8?String(quantity):String(Number(quantity.toFixed(3)));
    const plural=version>=5&&Number(number)!==1?({day:"days",week:"weeks"} as Record<string,string>)[unit]:undefined;
    return `${number} ${plural??unit}`;
}
function serializedPdfText(doc:ProposalDocument){
    const rendered=renderProposalBrochure(doc);
    const bytes=new Uint8Array(rendered.doc.output("arraybuffer"));
    const serialized=Buffer.from(bytes).toString("latin1");
    expect(serialized.startsWith("%PDF-")).toBe(true);
    const drawn=[...serialized.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map(match=>match[1].replace(/\\([()\\])/g,"$1"));
    expect(drawn.length).toBeGreaterThan(0);
    return drawn.join("\n");
}
for(const count of [12,55]){
    describe(`${count}-line proposal quantity precision`,()=>{
        it("retains actual saved quantities in the shared new-presentation document without changing money, revision or programme",()=>{
            const {snapshot}=scenario(count,8);const before=JSON.stringify(snapshot);const doc=buildProposalDocument(snapshot);
            expect(items(doc).map(row=>[row.reference,row.quantity])).toEqual(snapshot.commercial.fee_items.map((row,i)=>[row.client_ref,expectedLabel(i,8)]));
            expect(snapshot.commercial.fee_items.map(row=>row.quantity)).toEqual(Array.from({length:count},(_,i)=>quantities[i%quantities.length]));
            expect(doc.reference).toContain("-V7");expect(JSON.stringify(snapshot)).toBe(before);
            const old=buildProposalDocument({...snapshot,document_presentation_version:7});
            expect(items(doc).map(row=>row.amount)).toEqual(items(old).map(row=>row.amount));
            expect(doc.sections.find(s=>s.id==="programme")).toEqual(old.sections.find(s=>s.id==="programme"));
        });
        it("renders precise small and fractional quantities in the actual proposal HTML",()=>{
            const {snapshot}=scenario(count,8);const html=renderToStaticMarkup(createElement(ProposalDocumentView,{doc:buildProposalDocument(snapshot)}));
            expect(html).toContain("1.23456 m2");expect(html).toContain("0.0004 m3");
            expect(html).not.toContain(">0 m3<");expect(html).toContain("3 days");expect(html).toContain("0.5 weeks");
            for(let i=1;i<=count;i++)expect(html).toContain(`Q${String(i).padStart(2,"0")}`);
        });
        it("writes precise quantity text into the actual serialized PDF",()=>{
            const {snapshot}=scenario(count,8);const text=serializedPdfText(buildProposalDocument(snapshot));
            expect(text).toContain("1.23456 m2");expect(text).toContain("0.0004 m3");
            expect(text.split("\n")).not.toContain("0 m3");expect(text).toContain("3 days");
            for(let i=1;i<=count;i++)expect(text.replace(/\s+/g," ")).toContain(`Q${String(i).padStart(2,"0")} Synthetic quantity ${i}`);
            expect(text).toContain("-V7");
        });
        for(const version of [1,2,3,4,5,6,7])it(`keeps issued presentation${version} quantity wording unchanged`,()=>{
            const {snapshot}=scenario(count,version);const before=JSON.stringify(snapshot);
            expect(items(buildProposalDocument(snapshot)).map(row=>row.quantity)).toEqual(Array.from({length:count},(_,i)=>expectedLabel(i,version)));
            expect(JSON.stringify(snapshot)).toBe(before);
        });
    });
}
