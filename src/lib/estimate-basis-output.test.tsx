import {it,expect} from 'vitest';
import * as XLSX from 'xlsx';
import cases from '../../e2e/import-fixture/app/estimate-layout/basis-cases.json';
import {minimalInput} from './__fixtures__/proposal';
import {buildProposalPublicationSnapshot} from './proposal-publication';
import {buildProposalDocument} from './proposal-document';
import {renderProposalBrochure} from './pdf/proposal-brochure';
import {buildClientBoQWorkbook,serializeClientBoQWorkbook} from './client-boq-export';
import type {Estimate} from '@/app/dashboard/projects/costs/types';
for(const scenario of ['domestic','commercial'] as const)it(`retains D217 ${scenario} saved-input client amounts`,()=>{
 const c=cases[scenario],before=JSON.stringify(c.saved),input=minimalInput();input.project=c.saved.project;input.estimate=c.saved.estimate;input.vatRate=20;input.vatTreatment='standard';
 const snapshot=buildProposalPublicationSnapshot(input),doc=buildProposalDocument(snapshot);expect(snapshot.commercial.fee_items).toEqual(c.expected.clientRows);
 expect([snapshot.commercial.contract_sum_ex_vat,snapshot.commercial.vat_amount,snapshot.commercial.contract_sum_inc_vat]).toEqual(c.expected.amounts);
 const wb=XLSX.read(serializeClientBoQWorkbook(buildClientBoQWorkbook(c.saved.estimate as unknown as Estimate,c.saved.project)),{type:'array'}),rows=XLSX.utils.sheet_to_json<Array<string|number>>(wb.Sheets[wb.SheetNames[0]],{header:1,defval:''});
 const items=doc.sections.flatMap(s=>s.blocks.flatMap(b=>b.type==='price'?b.groups.flatMap(g=>g.items):[]));const pdf=Buffer.from(renderProposalBrochure(doc).doc.output('arraybuffer')).toString('latin1');
 const text=[...pdf.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map(m=>m[1].replace(/\\([()\\])/g,'$1')).join('\n');
 for(const l of c.expected.clientRows as Array<{client_ref?:string;description:string;amount_ex_vat:number}>){const x=rows.find(r=>l.client_ref?r[0]===l.client_ref:r[1]===l.description)!;expect(x).toBeDefined();expect(x[5]).toBe(l.amount_ex_vat);const d=items.find(x=>l.client_ref?x.reference===l.client_ref:x.description===l.description)!;expect(Number(d.amount.replace(/[£,]/g,''))).toBe(l.amount_ex_vat);expect(text).toContain(l.amount_ex_vat.toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2}));}
 for(const amount of c.expected.amounts)expect(text).toContain(amount.toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2}));
 expect(items.some(x=>/^(margin|overhead|risk|profit)(\b|\s)/i.test(x.description))).toBe(false);expect(JSON.stringify(rows)+JSON.stringify(doc)+text).not.toContain('PRIVATE_RESOURCE_SENTINEL');expect(JSON.stringify(c.saved)).toBe(before);
});
