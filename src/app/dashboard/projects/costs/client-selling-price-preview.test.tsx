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
 const html=render(cases.domestic.saved.estimate as unknown as Estimate,true);expect(html.indexOf('pending or not confirmed')).toBeLessThan(html.indexOf('<details'));expect(html).not.toContain('PRIVATE_RESOURCE_SENTINEL');expect(html).toContain('Open editor fields are excluded');
});
for(const kind of ['gap','sign'] as const)it(`shows safe ${kind} refusal outside the closed disclosure`,()=>{
 const unsafe=roundingInput(12,kind).estimate as unknown as Estimate;const html=render(unsafe);expect(html).toContain('data-client-selling-refusal');expect(html.indexOf('role="alert"')).toBeLessThan(html.indexOf('<details'));expect(html).not.toContain('data-selling-row');expect(html).not.toContain('PRIVATE_RESOURCE_SENTINEL');
});
it('retains standard zero and credit semantics with authoritative amounts',()=>{
 const e=structuredClone(cases.domestic.saved.estimate) as unknown as Estimate;Object.assign(e,{prelims_pct:0,overhead_pct:0,risk_pct:0,profit_pct:0,discount_pct:0});e.estimate_lines=[{...e.estimate_lines[0],line_total:0,description:'ZERO'}, {...e.estimate_lines[1],line_total:-10,description:'CREDIT'}, {...e.estimate_lines[2],line_total:100,description:'WORK'}];const html=render(e);expect(html).not.toContain('ZERO');expect(html).toContain('-£10.00');expect(html).toContain('CREDIT');
});
