import {it,expect} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import cases from '../../../../../e2e/import-fixture/app/estimate-layout/basis-cases.json';
import {roundingInput} from '@/lib/__fixtures__/proposal-rounding';
import {workspaceStyles} from '@/lib/workspace-styles';
import type {Estimate} from './types';
import ClientSellingPricePreview from './client-selling-price-preview';
const render=(estimate:Estimate,uncertain=false)=>renderToStaticMarkup(createElement(ClientSellingPricePreview,{estimate,lines:estimate.estimate_lines,project:{is_vat_reverse_charge:false},openEditsExcluded:true,confirmationUncertain:uncertain,styles:workspaceStyles(false)}));
it('shows a confirmation warning before the closed disclosure without leaking internal components',()=>{
 const html=render(cases.domestic.saved.estimate as unknown as Estimate,true);expect(html.indexOf('Changes may be pending or not confirmed')).toBeLessThan(html.indexOf('<details'));expect(html).not.toContain('PRIVATE_RESOURCE_SENTINEL');expect(html).toContain('Fields not yet reflected in current values are excluded');
});
for(const kind of ['gap','sign'] as const)it(`shows safe ${kind} refusal outside the closed disclosure`,()=>{
 const unsafe=roundingInput(12,kind).estimate as unknown as Estimate;const html=render(unsafe);expect(html).toContain('data-client-selling-refusal');expect(html.indexOf('role="alert"')).toBeLessThan(html.indexOf('<details'));expect(html).not.toContain('data-selling-row');expect(html).not.toContain('PRIVATE_RESOURCE_SENTINEL');
});
it('retains standard zero and credit semantics with authoritative amounts',()=>{
 const e=structuredClone(cases.domestic.saved.estimate) as unknown as Estimate;Object.assign(e,{prelims_pct:0,overhead_pct:0,risk_pct:0,profit_pct:0,discount_pct:0});e.estimate_lines=[{...e.estimate_lines[0],line_total:0,description:'ZERO'}, {...e.estimate_lines[1],line_total:-10,description:'CREDIT'}, {...e.estimate_lines[2],line_total:100,description:'WORK'}];const html=render(e);expect(html).not.toContain('ZERO');expect(html).toContain('-£10.00');expect(html).toContain('CREDIT');
});

const cleanRender=(e:Estimate,open=false,uncertain=false)=>renderToStaticMarkup(createElement(ClientSellingPricePreview,{estimate:e,lines:e.estimate_lines,project:{is_vat_reverse_charge:false},openEditsExcluded:open,confirmationUncertain:uncertain,styles:workspaceStyles(false)}));
for(const scenario of ['domestic','commercial'] as const)it(`pins clean notices and exact saved ${scenario} row count/order`,()=>{
 const c=cases[scenario];const html=cleanRender(c.saved.estimate as unknown as Estimate);
 expect(html).not.toContain('data-selling-open-edits');expect(html).not.toContain('data-selling-uncertain');
 expect((html.match(/data-selling-row="true"/g)||[])).toHaveLength(c.expected.standardRows.length);
 const descriptions=[...html.matchAll(/data-selling-row="true"[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/g)].map(m=>m[1].replace(/<[^>]+>/g,'').replace(/&amp;/g,'&'));
 expect(descriptions).toEqual(c.expected.standardRows.map(row=>`${row.ref||''}${row.description}`));
});
for(const kind of ['priced','zero'] as const)it(`qualifies preliminaries copy for ${kind} preliminaries`,()=>{
 const e=structuredClone(cases.domestic.saved.estimate) as unknown as Estimate;if(kind==='zero')e.prelims_pct=0;else e.estimate_lines[0]={...e.estimate_lines[0],trade_section:'Preliminaries',line_type:'general'};
 const html=cleanRender(e);expect(html).not.toContain('Project preliminaries are separate.');expect(html).toContain('Percentage preliminaries, when charged, appear as a separate all-in row. Priced preliminaries stay in the priced lines.');
});
it('labels an unrepresentable rate as Line total applies rather than the Excel blank-rate convention',()=>{
 const e=structuredClone(cases.domestic.saved.estimate) as unknown as Estimate;Object.assign(e,{prelims_pct:0,overhead_pct:0,risk_pct:0,profit_pct:0,discount_pct:0});e.estimate_lines=[{...e.estimate_lines[0],quantity:99999999.9999,line_total:.01}];const html=cleanRender(e);expect(html).toContain('>Line total applies</dd>');expect(html).not.toContain('Where Rate (£) is blank');expect(html).toContain('Where a rate cannot represent the line amount, “Line total applies” is shown.');
});
it('refuses a 55-line unsafe mapping without showing stale rows',()=>{const html=cleanRender(roundingInput(55,'sign').estimate as unknown as Estimate);expect(html).toContain('data-client-selling-refusal');expect(html).not.toContain('data-selling-row');});
it('qualifies open edits and uncertainty without claiming reflected Advanced values are excluded',()=>{const html=cleanRender(cases.domestic.saved.estimate as unknown as Estimate,true,true);expect(html).toContain('data-selling-open-edits');expect(html).toContain('data-selling-uncertain');expect(html).toContain('Fields not yet reflected in current values are excluded; already-reflected edits may be unconfirmed.');expect(html).toContain('Changes may be pending or not confirmed.');});
