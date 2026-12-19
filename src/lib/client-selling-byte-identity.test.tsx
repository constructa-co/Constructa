import {it,expect,vi} from 'vitest';
import {mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import cases from '../../e2e/import-fixture/app/estimate-layout/basis-cases.json';
import {minimalInput} from './__fixtures__/proposal';
import {buildProposalPublicationSnapshot} from './proposal-publication';
import {buildProposalDocument} from './proposal-document';
import ProposalDocumentView from '@/components/proposal/proposal-document-view';
import {renderProposalBrochure} from './pdf/proposal-brochure';
import {buildClientBoQWorkbook,serializeClientBoQWorkbook} from './client-boq-export';
import type {Estimate} from '@/app/dashboard/projects/costs/types';
for(const scenario of ['domestic','commercial'] as const)it(`retains frozen-clock ${scenario} standard client bytes`,()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-17T09:00:00Z'));const random=vi.spyOn(Math,'random').mockReturnValue(.123456789);
 try{const c=cases[scenario],input=minimalInput();input.project=c.saved.project;input.estimate=c.saved.estimate;input.vatRate=20;input.vatTreatment='standard';const snapshot=buildProposalPublicationSnapshot(input),doc=buildProposalDocument(snapshot);
 expect(snapshot.commercial.fee_items).toEqual(c.expected.clientRows);
 const outputs={xlsx:Buffer.from(serializeClientBoQWorkbook(buildClientBoQWorkbook(c.saved.estimate as unknown as Estimate,c.saved.project))),pdf:Buffer.from(renderProposalBrochure(doc).doc.output('arraybuffer')),html:Buffer.from(renderToStaticMarkup(createElement(ProposalDocumentView,{doc}))),snapshot:Buffer.from(JSON.stringify(snapshot))};
 if(process.env.D220_CAPTURE_DIR){mkdirSync(process.env.D220_CAPTURE_DIR,{recursive:true});for(const [kind,bytes]of Object.entries(outputs))writeFileSync(`${process.env.D220_CAPTURE_DIR}/${scenario}.${kind}`,bytes);writeFileSync(`${process.env.D220_CAPTURE_DIR}/${scenario}-hashes.json`,JSON.stringify(Object.fromEntries(Object.entries(outputs).map(([k,v])=>[k,createHash('sha256').update(v).digest('hex')])),null,2));}
 }finally{random.mockRestore();vi.useRealTimers();}
});
for(const scenario of ['domestic','commercial'] as const)it(`D228 retains unknown-stage client bytes ${scenario}`,()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-17T09:00:00Z'));const random=vi.spyOn(Math,'random').mockReturnValue(.123456789);
 try{const c=cases[scenario],input=minimalInput();input.project=structuredClone(c.saved.project);input.project.programme_phases=[{name:'Unknown labour stage',calculatedDays:5,manualDays:null,manhours:0,startOffset:0}];input.estimate=c.saved.estimate;input.vatRate=20;input.vatTreatment='standard';const snapshot=buildProposalPublicationSnapshot(input),doc=buildProposalDocument(snapshot);expect([snapshot.commercial.contract_sum_ex_vat,snapshot.commercial.vat_amount,snapshot.commercial.contract_sum_inc_vat]).toEqual(c.expected.amounts);const bytes={xlsx:Buffer.from(serializeClientBoQWorkbook(buildClientBoQWorkbook(c.saved.estimate as unknown as Estimate,input.project as unknown as Parameters<typeof buildClientBoQWorkbook>[1]))),pdf:Buffer.from(renderProposalBrochure(doc).doc.output('arraybuffer')),html:Buffer.from(renderToStaticMarkup(createElement(ProposalDocumentView,{doc}))),snapshot:Buffer.from(JSON.stringify(snapshot))};console.info('D228_CLIENT_BYTES',scenario,JSON.stringify(Object.fromEntries(Object.entries(bytes).map(([k,v])=>[k,createHash('sha256').update(v).digest('hex')]))));
 }finally{random.mockRestore();vi.useRealTimers();}
});
