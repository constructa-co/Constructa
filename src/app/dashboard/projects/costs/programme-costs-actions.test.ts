import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    computeProgrammeCosts,
    planProgrammeCostApplication,
    programmeCostLineNote,
    type ProgrammeCostInputs,
} from "@/lib/programme-costs";

const PROJECT = "11111111-1111-4111-8111-111111111111";
const ESTIMATE = "22222222-2222-4222-8222-222222222222";

const mocks = vi.hoisted(() => ({
    access: vi.fn(), editable: vi.fn(), recalc: vi.fn(),
    project: null as Record<string, unknown> | null,
    estimate: null as Record<string, unknown> | null,
    lines: [] as Record<string, unknown>[],
    deleted: [] as string[][],
    inserted: [] as Record<string, unknown>[][],
    insertError: null as { message: string; code?: string } | null,
    persistMutations: false,
}));
vi.mock("@/lib/supabase/project-resource-access", () => ({
    requireEstimateAccess: mocks.access,
    requireEditableAccessForVerifiedProject: mocks.editable,
}));
vi.mock("./estimate-total", () => ({ recalcEstimateTotal: mocks.recalc }));

import { applyProgrammeCostsAction } from "./programme-costs-actions";
import { deleteSimplePriceLineAction } from "./simple-actions";
import { readAppliedProgrammeCosts } from "@/lib/programme-costs";
vi.mock("@/lib/supabase/auth-utils", () => ({ requireAuth: vi.fn(), getActiveOrganizationId: vi.fn() }));
const replay = vi.hoisted(() => ({ enabled: false, cursor: 0, dirty: false,
 slots: [] as Array<{ value?: unknown; deps?: unknown[]; cleanup?: () => void }>, pending: [] as Array<() => void> }));
vi.mock("react", async importOriginal => {
 const original = await importOriginal<typeof import("react")>();
 const slot = () => replay.slots[replay.cursor++] ??= {};
 return { ...original,
  useState: (initial: unknown) => { if(!replay.enabled)return original.useState(initial);const cell=slot();if(!('value'in cell))cell.value=typeof initial==='function'?initial():initial;return [cell.value,(next:unknown)=>{const value=typeof next==='function'?next(cell.value):next;if(!Object.is(value,cell.value)){cell.value=value;replay.dirty=true;}}]; },
  useRef: (initial: unknown) => { if(!replay.enabled)return original.useRef(initial);const cell=slot();if(!('value'in cell))cell.value={current:initial};return cell.value; },
  useMemo: (factory:()=>unknown,deps:unknown[]) => replay.enabled ? factory() : original.useMemo(factory,deps),
  useEffect: (effect:()=>void|(()=>void),deps?:unknown[]) => { if(!replay.enabled)return original.useEffect(effect,deps);const cell=slot();if(!deps||!cell.deps||deps.length!==cell.deps.length||deps.some((v,i)=>!Object.is(v,cell.deps![i])))replay.pending.push(()=>{cell.cleanup?.();cell.cleanup=effect()||undefined;});cell.deps=deps; },
 };
});


// Synthetic programme: Mon 1 – Fri 5 March 2027 and Wed 3 – Tue 9 March 2027.
const SOURCE = {
    id: PROJECT, start_date: "2027-03-01", region: "England",
    programme_phases: [
        { name: "Groundworks", calculatedDays: 5, manualDays: null, manhours: 40, startOffset: 0 },
        { name: "Drainage", calculatedDays: 5, manualDays: null, manhours: 80, startOffset: 2 },
    ],
};
const INPUTS: ProgrammeCostInputs = {
    version: 2,
    stages: [{ name: "Groundworks", shifts: ["day"], costedOperatives: null, crewByShift: { day: null, night: null } }, { name: "Drainage", shifts: ["day"], costedOperatives: null, crewByShift: { day: null, night: null } }],
    gangFloors: [], supervision: [{ shift: "day", ratePerShiftPence: 18_000 }], hires: [], crews: [],
};
const LABOUR = { id: "labour", estimate_id: ESTIMATE, trade_section: "Groundworks", description: "Excavate trench", quantity: 1, unit_rate: 1000, line_total: 1000, notes: null };

function supabase() {
    return {
        from(table: string) {
            const filters: Record<string, unknown> = {};
            const query: Record<string, unknown> = {
                select: () => query,
                eq: (key: string, value: unknown) => { filters[key] = value; return query; },
                single: async () => ({ data: table === "projects" ? mocks.project : mocks.estimate, error: null }),
                then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: mocks.lines, error: null }).then(resolve),
                delete: () => {
                    const del: Record<string, unknown> = {
                        eq: (key: string, value: unknown) => { filters[key] = value; return del; },
                        then: (resolve: (value: unknown) => unknown) => {
                            if (!mocks.persistMutations || table !== "estimate_lines" || typeof filters.id !== "string" || filters.estimate_id !== ESTIMATE) throw Error("Unexpected synthetic delete target");
                            const removed = mocks.lines.filter(line => line.id === filters.id && line.estimate_id === filters.estimate_id);
                            mocks.deleted.push(removed.map(line => String(line.id)));
                            mocks.lines = mocks.lines.filter(line => !(line.id === filters.id && line.estimate_id === filters.estimate_id));
                            return Promise.resolve({ error: null }).then(resolve);
                        },
                        in: (_key: string, ids: string[]) => { mocks.deleted.push(ids); return del; },
                        select: async () => ({ data: (mocks.deleted.at(-1) ?? []).map((id) => ({ id })), error: null }),
                    };
                    return del;
                },
                insert: (rows: Record<string, unknown>[]) => ({
                    select: async () => {
                        mocks.inserted.push(rows);
                        if (mocks.persistMutations && !mocks.insertError) {
                            if (rows.some(row => mocks.lines.some(line => line.id === row.id))) return { data: null, error: { code: "23505", message: "Synthetic duplicate id" } };
                            mocks.lines.push(...rows.map(row => ({ ...row })));
                        }
                        return mocks.insertError ? { data: null, error: mocks.insertError } : { data: rows.map((row, index) => ({ id: `new-${index}`, ...row })), error: null };
                    },
                }),
            };
            return query;
        },
    };
}

function reviewed(lines: Record<string, unknown>[] = mocks.lines) {
    const outcome = computeProgrammeCosts(SOURCE, INPUTS);
    if (!outcome.ok) throw new Error(outcome.errors.join());
    const plan = planProgrammeCostApplication(mocks.estimate!, lines as never, outcome.result.lines);
    return { outcome, plan, acknowledgement: { signature: outcome.result.signature, beforePence: plan.beforePence, afterPence: plan.afterPence } };
}

beforeEach(() => {
    mocks.project = { ...SOURCE };
    mocks.estimate = { id: ESTIMATE, project_id: PROJECT, prelims_pct: 10, overhead_pct: 0, risk_pct: 0, profit_pct: 0, discount_pct: 0 };
    mocks.lines = [LABOUR];
    mocks.deleted = []; mocks.inserted = []; mocks.insertError = null; mocks.persistMutations = false;
    const access = { estimateId: ESTIMATE, projectId: PROJECT, supabase: supabase(), user: { id: "user" } };
    mocks.access.mockReset().mockResolvedValue(access);
    mocks.editable.mockReset().mockResolvedValue(access);
    mocks.recalc.mockReset().mockResolvedValue(undefined);
});

describe("applying programme costs to the estimate (first apply only, insert only)", () => {
    it("writes the reviewed set as Preliminaries lines with an internal note, and keeps the labour line", async () => {
        const { acknowledgement, outcome } = reviewed();
        const result = await applyProgrammeCostsAction({ projectId: PROJECT, estimateId: ESTIMATE, inputs: INPUTS, acknowledgement });
        expect(result).toMatchObject({ ok: true });
        expect(mocks.deleted).toEqual([]);
        expect(mocks.inserted).toHaveLength(1);
        const [row] = mocks.inserted[0];
        expect(row).toMatchObject({ estimate_id: ESTIMATE, trade_section: "Preliminaries", description: "Site supervision – day shifts", quantity: 7, unit: "shift", unit_rate: 180, line_total: 1260 });
        expect(row.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        expect(JSON.parse(row.notes as string)).toEqual({ constructaProgrammeCost: 1, key: "supervision:day", sig: outcome.result.signature, inputs: INPUTS });
        expect(mocks.recalc).toHaveBeenCalledOnce();
    });

    it("records the planned hire dates in each hire line's internal note", async () => {
        const inputs = { ...INPUTS, hires: [{ id: "h1", description: "3 t dumper", unit: "week" as const, ratePence: 12_000, chargeableDays: null, partPeriodRule: "whole_period" as const, minimumPeriods: 1, onHire: { kind: "stage_start" as const, stage: 0, stageName: "Groundworks" }, offHire: { kind: "stage_finish" as const, stage: 1, stageName: "Drainage" }, offHireRule: "collection_date" as const, offHireDays: 2, deliveryPence: 5_000, collectionPence: 0 }] };
        const outcome = computeProgrammeCosts(SOURCE, inputs);
        if (!outcome.ok) throw new Error(outcome.errors.join());
        const plan = planProgrammeCostApplication(mocks.estimate!, mocks.lines as never, outcome.result.lines);
        const result = await applyProgrammeCostsAction({ projectId: PROJECT, estimateId: ESTIMATE, inputs, acknowledgement: { signature: outcome.result.signature, beforePence: plan.beforePence, afterPence: plan.afterPence } });
        expect(result).toMatchObject({ ok: true });
        const notes = Object.fromEntries(mocks.inserted[0].map((row) => { const note = JSON.parse(row.notes as string); return [note.key, note]; }));
        const dates = { onHire: "2027-03-01", offHire: "2027-03-09", chargedTo: "2027-03-11" };
        expect(notes["hire:h1"].hire).toEqual(dates);
        expect(notes["hire:h1:transport"].hire).toEqual(dates);
        expect(notes["supervision:day"].hire).toBeUndefined();
    });

    it("gives a repeated request for the same reviewed set the same line ids, so the database rejects a second copy", async () => {
        const { acknowledgement } = reviewed();
        await applyProgrammeCostsAction({ projectId: PROJECT, estimateId: ESTIMATE, inputs: INPUTS, acknowledgement });
        mocks.insertError = { message: "duplicate key", code: "23505" } as never;
        const second = await applyProgrammeCostsAction({ projectId: PROJECT, estimateId: ESTIMATE, inputs: INPUTS, acknowledgement });
        expect(mocks.inserted[1].map((row) => row.id)).toEqual(mocks.inserted[0].map((row) => row.id));
        expect(second).toMatchObject({ ok: false, alreadyApplied: true });
        expect(mocks.recalc).toHaveBeenCalledOnce();
    });

    it("refuses to replace a set already on the estimate and deletes nothing", async () => {
        const { outcome } = reviewed();
        const earlier = { id: "earlier", estimate_id: ESTIMATE, trade_section: "Preliminaries", description: "Site supervision – day shifts", quantity: 5, unit_rate: 180, line_total: 900, notes: programmeCostLineNote(outcome.result.lines[0], "0badc0de", INPUTS) };
        mocks.lines = [LABOUR, earlier];
        const { acknowledgement } = reviewed();
        const result = await applyProgrammeCostsAction({ projectId: PROJECT, estimateId: ESTIMATE, inputs: INPUTS, acknowledgement });
        expect(result).toMatchObject({ ok: false, alreadyApplied: true });
        expect(result.ok ? "" : result.error).toBe("Programme costs are already on this estimate. This version adds programme costs once and cannot update or replace them. The lines on the estimate stay unchanged.");
        expect(result.ok ? "" : result.error).not.toMatch(/delete|apply again|apply the new figures|first, then/i);
        expect(mocks.deleted).toEqual([]);
        expect(mocks.inserted).toEqual([]);
        expect(mocks.recalc).not.toHaveBeenCalled();
    });

    it("never replaces an applied set the contractor edited: the edited price stays and nothing is written", async () => {
        const { outcome } = reviewed();
        const line = outcome.result.lines[0];
        mocks.lines = [LABOUR, { id: "edited", estimate_id: ESTIMATE, trade_section: "Preliminaries", description: line.description, quantity: 5, unit: line.unit, unit_rate: 180, line_total: 900, notes: programmeCostLineNote(line, outcome.result.signature, INPUTS) }];
        const { acknowledgement } = reviewed();
        expect(await applyProgrammeCostsAction({ projectId: PROJECT, estimateId: ESTIMATE, inputs: INPUTS, acknowledgement })).toMatchObject({ ok: false, alreadyApplied: true });
        expect(mocks.deleted).toEqual([]);
        expect(mocks.inserted).toEqual([]);
    });

    it("refuses when the programme changed after the contractor checked the price", async () => {
        const { acknowledgement } = reviewed();
        mocks.project = { ...SOURCE, programme_phases: [SOURCE.programme_phases[0], { ...SOURCE.programme_phases[1], calculatedDays: 8 }] };
        const result = await applyProgrammeCostsAction({ projectId: PROJECT, estimateId: ESTIMATE, inputs: INPUTS, acknowledgement });
        expect(result).toMatchObject({ ok: false, stale: true });
        expect(mocks.inserted).toEqual([]);
    });

    it("refuses when the estimate total moved after review, e.g. a line edited in another tab", async () => {
        const { acknowledgement } = reviewed();
        mocks.lines = [{ ...LABOUR, line_total: 1200, unit_rate: 1200 }];
        expect(await applyProgrammeCostsAction({ projectId: PROJECT, estimateId: ESTIMATE, inputs: INPUTS, acknowledgement })).toMatchObject({ ok: false, stale: true });
        expect(mocks.inserted).toEqual([]);
    });

    it("refuses an unsupported hire basis instead of pricing it", async () => {
        const inputs = { ...INPUTS, hires: [{ id: "h1", description: "Welfare unit", unit: "week", ratePence: 9000, chargeableDays: null, partPeriodRule: null, minimumPeriods: 1, onHire: { kind: "stage_start", stage: 0, stageName: "Groundworks" }, offHire: { kind: "stage_finish", stage: 1, stageName: "Drainage" }, offHireRule: "collection_date", offHireDays: 0, deliveryPence: 0, collectionPence: 0 }] };
        const { acknowledgement } = reviewed();
        const result = await applyProgrammeCostsAction({ projectId: PROJECT, estimateId: ESTIMATE, inputs, acknowledgement });
        expect(result.ok).toBe(false);
        expect(result.ok ? "" : result.error).toMatch(/Welfare unit/);
        expect(mocks.inserted).toEqual([]);
    });

    it("refuses a hire stage anchor sent without its stage name, and never matches it to today's stages", async () => {
        // The programme was reordered (Drainage now first). A hand-built request aligned to today's order, with unnamed
        // anchors, would otherwise price the on-hire from Drainage's start.
        mocks.project = { ...SOURCE, programme_phases: [SOURCE.programme_phases[1], SOURCE.programme_phases[0]] };
        const dumper = { id: "h1", description: "3 t dumper", unit: "week" as const, ratePence: 12_000, chargeableDays: null, partPeriodRule: "whole_period" as const, minimumPeriods: 1, offHireRule: "collection_date" as const, offHireDays: 2, deliveryPence: 0, collectionPence: 0 };
        const unnamed = {
            ...INPUTS,
            stages: [{ ...INPUTS.stages[1] }, { ...INPUTS.stages[0] }],
            hires: [{ ...dumper, onHire: { kind: "stage_start" as const, stage: 0 }, offHire: { kind: "stage_finish" as const, stage: 1 } }],
        };
        const priced = computeProgrammeCosts(mocks.project, unnamed);
        if (!priced.ok) throw new Error(priced.errors.join());
        const plan = planProgrammeCostApplication(mocks.estimate!, mocks.lines as never, priced.result.lines);
        const acknowledgement = { signature: priced.result.signature, beforePence: plan.beforePence, afterPence: plan.afterPence };
        const result = await applyProgrammeCostsAction({ projectId: PROJECT, estimateId: ESTIMATE, inputs: unnamed, acknowledgement });
        expect(result).toEqual({ ok: false, stale: true, error: '"3 t dumper": its hire stages were set without the stage name. Choose its on-hire and off-hire stages again, then review the costs.' });
        expect(mocks.inserted).toEqual([]);
        expect(mocks.deleted).toEqual([]);

        // The same hire named against the stages it was set on is refused for the moved stage, never silently re-dated.
        const named = { ...unnamed, hires: [{ ...dumper, onHire: { kind: "stage_start" as const, stage: 0, stageName: "Groundworks" }, offHire: { kind: "stage_finish" as const, stage: 1, stageName: "Drainage" } }] };
        const namedResult = await applyProgrammeCostsAction({ projectId: PROJECT, estimateId: ESTIMATE, inputs: named, acknowledgement });
        expect(namedResult).toMatchObject({ ok: false, stale: true });
        expect(mocks.inserted).toEqual([]);
    });

    it("refuses D121 (version 1) settings sent to be applied, without writing", async () => {
        const { acknowledgement } = reviewed();
        const v1 = { version: 1, stages: INPUTS.stages.map(({ name, shifts, costedOperatives }) => ({ name, shifts, costedOperatives })), gangFloors: [], supervision: INPUTS.supervision, hires: [] };
        const result = await applyProgrammeCostsAction({ projectId: PROJECT, estimateId: ESTIMATE, inputs: v1, acknowledgement });
        expect(result).toEqual({ ok: false, stale: true, error: "These programme cost settings are from an earlier version of this page. Reload the estimate and review the programme costs again." });
        expect(mocks.inserted).toEqual([]);
    });

    it("refuses an estimate from another job and a locked job before writing anything", async () => {
        const { acknowledgement } = reviewed();
        mocks.access.mockResolvedValueOnce({ estimateId: ESTIMATE, projectId: "33333333-3333-4333-8333-333333333333", supabase: supabase() });
        expect(await applyProgrammeCostsAction({ projectId: PROJECT, estimateId: ESTIMATE, inputs: INPUTS, acknowledgement })).toMatchObject({ ok: false });
        mocks.editable.mockRejectedValueOnce(new Error("This job is under contract."));
        expect(await applyProgrammeCostsAction({ projectId: PROJECT, estimateId: ESTIMATE, inputs: INPUTS, acknowledgement })).toEqual({ ok: false, error: "This job is under contract." });
        expect(mocks.inserted).toEqual([]);
    });

    it("leaves the estimate as it was when the insert fails", async () => {
        mocks.insertError = { message: "insert failed" };
        const { acknowledgement } = reviewed();
        const result = await applyProgrammeCostsAction({ projectId: PROJECT, estimateId: ESTIMATE, inputs: INPUTS, acknowledgement });
        expect(result).toMatchObject({ ok: false });
        expect(mocks.deleted).toEqual([]);
        expect(mocks.recalc).not.toHaveBeenCalled();
    });
});


// D240: same-case integration using the existing action's in-memory authorised DB seam.
// No real DB, provider, router, planner Apply or supplier instruction is exercised.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as XLSX from 'xlsx';
import ProgrammeCostsPanel from './programme-costs-panel';
import ClientSellingPricePreview from './client-selling-price-preview';
import ProposalDocumentView from '@/components/proposal/proposal-document-view';
import { workspaceStyles } from '@/lib/workspace-styles';
import { programmeCostStepsFixture } from '@/lib/__fixtures__/programme-cost-steps';
import { minimalInput } from '@/lib/__fixtures__/proposal';
import { computeContractSum, roundMoney } from '@/lib/financial';
import { buildClientSafeBoQLines, buildClientBoQWorkbook, serializeClientBoQWorkbook } from '@/lib/client-boq-export';
import { buildProposalPublicationSnapshot } from '@/lib/proposal-publication';
import { buildProposalDocument } from '@/lib/proposal-document';
import { renderProposalBrochure } from '@/lib/pdf/proposal-brochure';
import type { Estimate, EstimateLine } from './types';

type ReplayNode = { type: unknown; props: Record<string, unknown> };
function replayNodes(value: unknown): ReplayNode[] {
 if(Array.isArray(value))return value.flatMap(replayNodes);
 if(!value||typeof value!=='object'||!('props'in value))return [];
 const node=value as ReplayNode;return [node,...replayNodes(node.props.children)];
}
function mountedCostPanel(props: Parameters<typeof ProgrammeCostsPanel>[0]) {
 replay.slots=[];replay.cursor=0;replay.dirty=false;replay.pending=[];let tree:ReturnType<typeof ProgrammeCostsPanel>;
 const render=()=>{replay.cursor=0;replay.dirty=false;replay.pending=[];replay.enabled=true;try{tree=ProgrammeCostsPanel(props);}finally{replay.enabled=false;}for(const effect of replay.pending)effect();};
 const flush=()=>{let n=0;while(replay.dirty){expect(++n).toBeLessThan(10);render();}};
 render();flush();return {flush,nodes:()=>replayNodes(tree),html:()=>renderToStaticMarkup(tree),update:(next:Partial<typeof props>)=>{Object.assign(props,next);render();flush();}};
}

// Independent Jan/Feb2027 oracle: no holidays; inclusive weekdays. No production calendar helper.
function cascadeOracle(source: { start_date: string; programme_phases: Array<{name:string;startOffset:number;calculatedDays:number;manualDays:number|null}> }, saturday: boolean) {
 const day = 86400000, origin = Date.parse(source.start_date + 'T00:00:00Z');
 const stages = source.programme_phases.map(p => {
  const dates:string[]=[];let ms=origin+p.startOffset*day;
  while(dates.length<(p.manualDays??p.calculatedDays)){const w=new Date(ms).getUTCDay();if(w>=1&&w<=(saturday?6:5))dates.push(new Date(ms).toISOString().slice(0,10));ms+=day;}
  return {name:p.name,dates,start:dates[0],finish:dates[dates.length-1]};
 });
 const windows=[...new Set(stages.flatMap(p=>p.dates))].sort();
 const on=stages[0].start,off=stages.at(-1)!.finish,charged=new Date(Date.parse(off+'T00:00:00Z')+day).toISOString().slice(0,10);
 const periods=Math.max(1,Math.ceil(((Date.parse(charged)-Date.parse(on))/day+1)/7));
 return {stages,windows,on,off,charged,amounts:{'gang:day':windows.length*3*20000,'supervision:day':windows.length*12000,'hire:plant':periods*12000,'hire:plant:transport':13000}};
}
const UPDATE_GUIDANCE = 'Keep this panel open, delete all listed programme-cost lines in Preliminaries, then review and apply the new costs and check the quote total before sending. The percentage allowance may apply until then, and reloading may lose your settings.';
const D244_STATUS = 'The saved programme has changed since these costs were added. The costs saved on the estimate stay unchanged until you delete all the listed programme-cost lines and apply the new costs.';
const D244_NOTICE = 'These programme costs were added once and are not replaced automatically. To use the new figures, delete all the listed programme-cost lines in Preliminaries, then review and apply the new costs.';
const D245_OFF_HIRE = 'The programme has moved hire dates since these hire costs were added. The hire costs saved on the estimate stay unchanged until you delete all the listed programme-cost lines and apply the new costs.';
function cascadeClientOutputs(estimate: Estimate, project: NonNullable<ReturnType<typeof programmeCostStepsFixture>['programme']>, capture?: string, expectedProgramme?: ReturnType<typeof cascadeOracle>) {
 if(!Array.isArray(project.programme_phases))throw Error('Synthetic programme must be an array');
 const input=minimalInput();input.project={...input.project,...project,programme_phases:project.programme_phases,id:PROJECT};input.estimate=estimate;input.vatRate=20;input.vatTreatment='standard';
 const snapshot=buildProposalPublicationSnapshot(input),doc=buildProposalDocument(snapshot);
 const html=renderToStaticMarkup(createElement(ProposalDocumentView,{doc}));
 const screen=renderToStaticMarkup(createElement(ClientSellingPricePreview,{estimate,lines:estimate.estimate_lines,project:{is_vat_reverse_charge:false},openEditsExcluded:false,confirmationUncertain:false,styles:workspaceStyles(true)}));
 const bytes=serializeClientBoQWorkbook(buildClientBoQWorkbook(estimate));const wb=XLSX.read(bytes,{type:'array'});
 const rows=XLSX.utils.sheet_to_json<Array<string|number>>(wb.Sheets[wb.SheetNames[0]],{header:1,defval:''});
 const pdf=Buffer.from(renderProposalBrochure(doc).doc.output('arraybuffer')).toString('latin1');
 expect(pdf.startsWith('%PDF-')).toBe(true);expect(pdf).toContain('/Type /Page');
 const pdfText=[...pdf.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map(m=>m[1].replace(/\\([()\\])/g,'$1')).join('\n');
 const items=doc.sections.flatMap(section=>section.blocks.flatMap(block=>block.type==='price'?block.groups.flatMap(g=>g.items):[]));
 const selling=buildClientSafeBoQLines(estimate,estimate.estimate_lines).exportLines;
 const screenRows=[...screen.matchAll(/<li[^>]*data-selling-row[^>]*>([\s\S]*?)<\/li>/g)].map(m=>m[1]);
 expect(screenRows).toHaveLength(selling.length);expect(snapshot.commercial.fee_items).toHaveLength(selling.length);
 for(const line of selling){
  const x=rows.find(row=>row[1]===line.description);expect(x,line.description).toBeDefined();expect(Number(x![5])).toBe(line.line_total);expect(Number(x![2])).toBe(line.quantity);expect(x![3]).toBe(line.unit);
  const item=items.find(row=>row.description===line.description);expect(item,line.description).toBeDefined();expect(Number(item!.amount.replace(/[£,]/g,''))).toBe(line.line_total);
  const price=line.line_total.toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});
  const screenRow=screenRows.find(row=>row.includes(line.description+'</p>'));expect(screenRow,line.description).toBeDefined();expect(screenRow).toContain('£'+price);
  expect(html).toContain(price);expect(pdfText).toContain(price);
 }
 for(const fragment of [UPDATE_GUIDANCE,D244_STATUS,D244_NOTICE,D245_OFF_HIRE,'data-programme-costs-update-guidance','Keep this panel open, delete all listed'])expect(JSON.stringify(rows)+JSON.stringify(doc)+pdfText+screen+html).not.toContain(fragment);
 const financial=computeContractSum(estimate,estimate.estimate_lines),ex=roundMoney(financial.contractSum),vat=roundMoney(ex*.2),inc=roundMoney(ex+vat);
 expect([snapshot.commercial.contract_sum_ex_vat,snapshot.commercial.vat_amount,snapshot.commercial.contract_sum_inc_vat]).toEqual([ex,vat,inc]);
 for(const value of [ex,vat,inc]){const price=value.toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});expect(screen).toContain(price);expect(html).toContain(price);expect(pdfText).toContain(price);expect(rows.flat().map(String)).toContain(price);}
 expect(items.some(item=>/^(margin|overhead|risk|profit)\b/i.test(item.description))).toBe(false);
 for(const internal of ['PRIVATE_RESOURCE_SENTINEL','constructaProgrammeCost','operativeDayRatePence','offHireRule','minimumPaidGang'])expect(JSON.stringify(rows)+JSON.stringify(doc)+pdfText+screen+html).not.toContain(internal);
 if(capture){
  const normal = (s: string) => s.replace(/[–—]/g,'-').replace(/&amp;/g,'&').replace(/&#x27;/g,"'").replace(/&quot;/g,'"');
  const tokens = pdfText.split('\n').map(normal);
  const money = (n: number) => '£'+n.toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});
  const assertQuantities = (markup: string, workbook: typeof rows, proposal: typeof items) => {
   const rendered = [...markup.matchAll(/<li[^>]*data-selling-row[^>]*>([\s\S]*?)<\/li>/g)].map(m=>m[1]);
   expect(rendered).toHaveLength(selling.length);expect(proposal).toHaveLength(selling.length);
   selling.forEach((line,i)=>{
    expect(rendered[i]).toContain(line.description+'</p>');
    const cells=[...rendered[i].matchAll(/<dd[^>]*>([\s\S]*?)<\/dd>/g)].map(m=>m[1]);
    const x=workbook.filter(row=>row[1]===line.description);expect(x).toHaveLength(1);
    expect(cells[0]).toBe(String(line.quantity));expect(cells[1]).toBe(line.unit);
    expect(Number(x[0][2])).toBe(line.quantity);expect(x[0][3]).toBe(line.unit);
    expect(proposal[i].description).toBe(line.description);
    const implicit=line.quantity===1&&['item','sum',''].includes(line.unit.trim().toLowerCase());
    expect(proposal[i].quantity).toBe(implicit?'':`${line.quantity} ${line.quantity!==1&&['week','shift'].includes(line.unit)?`${line.unit}s`:line.unit}`);
   });
  };
  const plan=snapshot.programme_plan;if(!plan)throw Error('D250 needs committed programme');
  const shortDate=(iso:string)=>{const [,m,d]=iso.split('-').map(Number);return `${d} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m-1]}`;};
  if(!expectedProgramme)throw Error('D250 needs independent saved-programme oracle');
  expect(plan.stages.map(st=>({name:st.name,start:st.start_date,finish:st.end_date,days:st.working_days}))).toEqual(expectedProgramme.stages.map(st=>({name:st.name,start:st.start,finish:st.finish,days:st.dates.length})));
  expect(plan.start_date).toBe(expectedProgramme.windows[0]);expect(plan.end_date).toBe(expectedProgramme.windows.at(-1));expect(plan.working_days).toBe(expectedProgramme.windows.length);
  const assertProgramme=(decoded: string[])=>{
   const names=decoded.filter(t=>/^Synthetic stage \d+$/.test(t));expect(names).toEqual(plan.stages.map(st=>st.name));
   for(const st of plan.stages){const at=decoded.indexOf(st.name);expect(at).toBeGreaterThanOrEqual(0);
    if(!st.start_date||!st.end_date)throw Error('D250 requires explicit stage dates');
    const label=decoded[at+1];const range=`${shortDate(st.start_date)} to ${shortDate(st.end_date)} ${st.end_date.slice(0,4)} - ${st.working_days} working days`;
    expect(label===range||label===range+' (1 week)').toBe(true);
   }
   for(const [label,iso] of [['START ON SITE',plan.start_date],['FINISH',plan.end_date]] as const){if(!iso)throw Error('D250 needs headline dates');const short=`${shortDate(iso)} ${iso.slice(0,4)}`;const long=new Date(iso+'T12:00:00Z').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).replace(',','');const positions=decoded.flatMap((t,i)=>t===label?[i]:[]);expect(positions).toHaveLength(2);for(const i of positions)expect([short,long]).toContain(decoded[i+1]);}
  };
  const assertAmounts=(decoded:string[])=>{
   for(let i=0;i<selling.length;i++){
    const line=selling[i],description=normal(line.description);expect(decoded.filter(t=>t===description)).toHaveLength(1);
    const begin=decoded.indexOf(description),next=i+1<selling.length?decoded.indexOf(normal(selling[i+1].description),begin+1):decoded.indexOf('Total before VAT',begin+1);
    expect(next).toBeGreaterThan(begin);const own=decoded.slice(begin+1,next);
    expect(own.filter(t=>/^£[\d,.]+$/.test(t))).toEqual([money(line.line_total)]);
   }
   for(const [label,value] of [['Total before VAT',ex],['VAT at 20%',vat]] as const){const at=decoded.indexOf(label);expect(at).toBeGreaterThanOrEqual(0);expect(decoded[at+1]).toBe(money(value));}
   const cover=decoded.indexOf('PRICE INCLUDING VAT');expect(cover).toBeGreaterThanOrEqual(0);expect(decoded[cover+1]).toBe(money(inc));
  };
  // Each validator rejects a deliberately corrupted decoded output; then accepts real outputs.
  let rejectedControls=0;
  const mutation=(name:string,run:()=>void)=>{expect(run,name).toThrow();rejectedControls++;};
  mutation('screen quantity RED',()=>assertQuantities(screen.replace(/(<dd[^>]*>)1(<\/dd>)/,'$1999$2'),rows,items));
  const wrongWorkbook=rows.map(row=>row[1]===selling[0].description?row.map((v,i)=>i===3?'WRONG_UNIT':v):row);
  mutation('Excel unit RED',()=>assertQuantities(screen,wrongWorkbook,items));
  mutation('proposal quantity RED',()=>assertQuantities(screen,rows,items.map((item,i)=>i===0?{...item,quantity:'999 item'}:item)));
  const stageAt=tokens.indexOf(plan.stages[0].name);
  mutation('PDF stage name RED',()=>assertProgramme(tokens.map((t,i)=>i===stageAt?'WRONG STAGE':t)));
  const secondAt=tokens.indexOf(plan.stages[1].name);
  const reordered=[...tokens];[reordered[stageAt],reordered[secondAt]]=[reordered[secondAt],reordered[stageAt]];
  mutation('PDF stage order RED',()=>assertProgramme(reordered));
  mutation('PDF stage date RED',()=>assertProgramme(tokens.map((t,i)=>i===stageAt+1?t.replace('Jan','Dec'):t)));
  mutation('PDF duration RED',()=>assertProgramme(tokens.map((t,i)=>i===stageAt+1?t.replace('5 working','999 working'):t)));
  const firstAt=tokens.indexOf(normal(selling[0].description));const amountAt=tokens.findIndex((t,i)=>i>firstAt&&/^£[\d,.]+$/.test(t));
  mutation('PDF own row amount RED',()=>assertAmounts(tokens.map((t,i)=>i===amountAt?'£0.01':t)));
  const totalAt=tokens.indexOf('Total before VAT');mutation('PDF total RED',()=>assertAmounts(tokens.map((t,i)=>i===totalAt+1?'£0.01':t)));
  const headlineAt=tokens.indexOf('FINISH');mutation('PDF headline finish RED',()=>assertProgramme(tokens.map((t,i)=>i===headlineAt+1?'WRONG FINISH':t)));
  assertQuantities(screen,rows,items);assertProgramme(tokens);assertAmounts(tokens);
  console.log('D250_ASSERTIONS',JSON.stringify({case:capture,negativeControlsRejected:rejectedControls,realOutput:'GREEN',rows:selling.length,stages:plan.stages.length}));
  // Evidence only: retain the actual generated document bytes, never a reconstructed PDF.
  // Negative control proves the same quantity assertion rejects a deliberately wrong expectation.
  expect(()=>expect(Number(rows.find(row=>row[1]===selling[0].description)![2])).toBe(selling[0].quantity+1)).toThrow();
  console.log('D249_RENDERED_PDF',JSON.stringify({case:capture,pdfBase64:Buffer.from(pdf,'latin1').toString('base64'),selling,rows,snapshotProgramme:snapshot.programme_plan,document:doc,screen,html,totals:[ex,vat,inc]}));
 }
 return {amounts:[ex,vat,inc],clientRows:selling.map(line=>({description:line.description,amount:line.line_total})),pdfPages:(pdf.match(/\/Type \/Page\b/g)||[]).length};
}
for(const stageCount of [6,16])for(const count of [12,55])for(const saturday of [false,true])it(`D240 ${stageCount} stages ${count} lines ${saturday?'Saturday':'default'} first apply then saved manual change`,async()=>{
 const fixture=programmeCostStepsFixture(stageCount);
 const source={...fixture.programme,id:PROJECT,start_date:'2027-01-04',programme_phases:fixture.programme.programme_phases as Array<{name:string;calculatedDays:number;manualDays:number|null;manhours:number;startOffset:number}>,...(saturday?{programme_working_pattern:{version:1,weekdays:[1,2,3,4,5,6]}}:{})};
 source.programme_phases=source.programme_phases.map((p,i)=>({...p,manualDays:i===stageCount-1?7:null}));
 const inputs={...fixture.inputs,stages:fixture.inputs.stages.map(p=>({...p,costedOperatives:0}))}; // explicit priced operatives, never a guessed productive crew
 const base=Array.from({length:count},(_,i)=>({id:`work-${i}`,estimate_id:ESTIMATE,description:`SYNTH work ${i+1}`,quantity:1,unit:'item',unit_rate:100,line_total:100,trade_section:'Works',line_type:'general',pricing_mode:'simple',notes:'PRIVATE_RESOURCE_SENTINEL',estimate_line_components:[]}));
 mocks.project=source;mocks.estimate={id:ESTIMATE,project_id:PROJECT,version_name:'Synthetic',is_active:true,total_cost:count*100,prelims_pct:10,overhead_pct:10,risk_pct:5,profit_pct:15,discount_pct:5};mocks.lines=base;
 const initial=computeProgrammeCosts(source,inputs);if(!initial.ok)throw Error(initial.errors.join(';'));
 const beforeOracle=cascadeOracle(source,saturday),beforePreview=Object.fromEntries(initial.result.lines.map(line=>[line.key,line.totalPence]));expect(beforePreview).toEqual(beforeOracle.amounts);
 const trace=(outcome:Extract<ReturnType<typeof computeProgrammeCosts>,{ok:true}>)=>({stages:outcome.stages.map(p=>({name:p.name,dates:p.workingDates,start:p.startDate,finish:p.endDate})),windows:outcome.result.windows.map(w=>w.date),hire:outcome.result.hires.map(h=>({on:h.onHireDate,off:h.offHireDate,charged:h.billingEndDate}))});
 const beforeTrace=trace(initial);expect(beforeTrace.stages).toEqual(beforeOracle.stages);expect(beforeTrace.windows).toEqual(beforeOracle.windows);expect(beforeTrace.hire).toEqual([{on:beforeOracle.on,off:beforeOracle.off,charged:beforeOracle.charged}]);
 const plan=planProgrammeCostApplication(mocks.estimate,base as never,initial.result.lines);expect(plan.prelimsBasisChange).toBe('pct_to_lines');expect(plan.prelimsPctPenceDropped).toBe(count*100*10);
 const first=await applyProgrammeCostsAction({projectId:PROJECT,estimateId:ESTIMATE,inputs,acknowledgement:{signature:initial.result.signature,beforePence:plan.beforePence,afterPence:plan.afterPence}});expect(first.ok).toBe(true);if(!first.ok)throw Error(first.error);
 expect(mocks.inserted).toHaveLength(1);expect(mocks.deleted).toEqual([]);expect(mocks.recalc).toHaveBeenCalledOnce();
 mocks.lines=[...base,...first.lines.map(line=>({...line}))];const appliedBefore=JSON.stringify(first.lines),appliedPricesBefore=first.lines.map(line=>({description:line.description,amount:line.line_total})),estimate={...mocks.estimate,estimate_lines:mocks.lines} as unknown as Estimate;
 const beforeClient=cascadeClientOutputs(estimate,source);
 const appliedAmounts:Record<string,number>=Object.fromEntries(first.lines.map(line=>{if(typeof line.notes!=='string')throw Error('Missing applied settings');const note=JSON.parse(line.notes);if(String(note.key).startsWith('hire:'))expect(note.hire).toEqual({onHire:beforeOracle.on,offHire:beforeOracle.off,chargedTo:beforeOracle.charged});return [note.key,Math.round(line.line_total*100)];}));expect(appliedAmounts).toEqual(beforeOracle.amounts);
 const expectedExPence=Math.floor((count*10000+Object.values(beforeOracle.amounts).reduce((sum,n)=>sum+n,0))*12618375/10000000+.5),expectedVatPence=Math.floor(expectedExPence*20/100+.5);expect(beforeClient.amounts.map(n=>Math.round(n*100))).toEqual([expectedExPence,expectedVatPence,expectedExPence+expectedVatPence]);
 const panelBefore=renderToStaticMarkup(createElement(ProgrammeCostsPanel,{projectId:PROJECT,estimate,lines:estimate.estimate_lines,programme:source,s:workspaceStyles(true),defaultOpen:true,onApplied:()=>{throw Error('not a UI apply test');}}));expect(panelBefore).toContain('data-programme-costs-status="up_to_date"');
 const changed={...source,programme_phases:source.programme_phases.map((p,i)=>i===stageCount-1?{...p,manualDays:3}:p)};mocks.project=changed;
 const repriced=computeProgrammeCosts(changed,inputs);if(!repriced.ok)throw Error(repriced.errors.join(';'));
 const afterOracle=cascadeOracle(changed,saturday),afterPreview=Object.fromEntries(repriced.result.lines.map(line=>[line.key,line.totalPence]));expect(afterPreview).toEqual(afterOracle.amounts);
 const afterTrace=trace(repriced);expect(afterTrace.stages).toEqual(afterOracle.stages);expect(afterTrace.windows).toEqual(afterOracle.windows);expect(afterTrace.hire).toEqual([{on:afterOracle.on,off:afterOracle.off,charged:afterOracle.charged}]);
 expect(afterPreview['supervision:day']).toBeLessThan(beforePreview['supervision:day']);expect(afterPreview['hire:plant:transport']).toBe(13000);
 const nextPlan=planProgrammeCostApplication(mocks.estimate,mocks.lines as never,repriced.result.lines);
 const second=await applyProgrammeCostsAction({projectId:PROJECT,estimateId:ESTIMATE,inputs,acknowledgement:{signature:repriced.result.signature,beforePence:nextPlan.beforePence,afterPence:nextPlan.afterPence}});
 expect(second).toMatchObject({ok:false,alreadyApplied:true});expect(mocks.inserted).toHaveLength(1);expect(mocks.deleted).toEqual([]);expect(mocks.recalc).toHaveBeenCalledOnce();
 expect(JSON.stringify(first.lines)).toBe(appliedBefore);expect(JSON.stringify(mocks.lines.slice(count))).toBe(appliedBefore);
 const panel=renderToStaticMarkup(createElement(ProgrammeCostsPanel,{projectId:PROJECT,estimate,lines:estimate.estimate_lines,programme:changed,s:workspaceStyles(true),defaultOpen:true,onApplied:()=>{throw Error('not a UI apply test');}}));
 expect(panel).toContain('data-off-hire-on="'+afterOracle.on+'"');expect(panel).toContain('data-off-hire-off="'+afterOracle.off+'"');expect(panel).toContain('data-off-hire-charged="'+afterOracle.charged+'"');
 expect(panel).toContain('data-programme-costs-status="review"');expect(panel).not.toContain('data-programme-costs-apply');
 for(const line of repriced.result.lines)expect(panel).toContain((line.totalPence/100).toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2}));
 const afterClient=cascadeClientOutputs(estimate,changed);expect(afterClient.amounts).toEqual(beforeClient.amounts);expect(afterClient.clientRows).toEqual(beforeClient.clientRows);
 console.log('D240_CASCADE_MATRIX',JSON.stringify({stageCount,count,saturday,manualBefore:7,manualAfter:3,manualReasonScope:'saved fixture manual duration; real reason receipt separately D238, no planner Apply here',beforeDates:beforeTrace.stages,afterDates:afterTrace.stages,beforeTrace,afterTrace,beforePreview,afterPreview,appliedAmounts,preliminaries:{percentageDroppedPence:plan.prelimsPctPenceDropped,appliedPence:Object.values(appliedAmounts).reduce((sum,n)=>sum+n,0)},expectedClientPence:[expectedExPence,expectedVatPence,expectedExPence+expectedVatPence],appliedBefore:appliedPricesBefore,appliedAfter:mocks.lines.slice(count).map(line=>({description:line.description,amount:line.line_total})),secondApply:second,beforeClient,afterClient}));
 // D241 extends this same case: confirmed deletes update the retained panel props, never re-seed its draft.
 mocks.persistMutations=true;
 let viewLines=estimate.estimate_lines;
 const applyRequests:Array<ReturnType<typeof applyProgrammeCostsAction>>=[];
 const view:ReturnType<typeof mountedCostPanel>=mountedCostPanel({projectId:PROJECT,estimate,lines:viewLines,programme:changed,s:workspaceStyles(true),defaultOpen:true,
  apply:request=>{const promise=applyProgrammeCostsAction(request);applyRequests.push(promise);return promise;},
  onApplied:({lines:added})=>{const ids=new Set(added.map(line=>line.id));viewLines=[...viewLines.filter(line=>!ids.has(line.id)),...added];view.update({estimate:{...estimate,estimate_lines:viewLines},lines:viewLines});}});
 const oldIds=first.lines.map(line=>line.id),oldTaggedCount=readAppliedProgrammeCosts(mocks.lines as never).lineIds.length;expect(oldTaggedCount).toBe(4);
 const deleteConfirmed=async(id:string)=>{const result=await deleteSimplePriceLineAction(ESTIMATE,id);expect(result).toEqual({ok:true});viewLines=viewLines.filter(line=>line.id!==id);view.update({estimate:{...estimate,estimate_lines:viewLines},lines:viewLines});};
 await deleteConfirmed(oldIds[0]);
 const partial=readAppliedProgrammeCosts(mocks.lines as never),partialHtml=view.html();
 expect(partial.lineIds).toHaveLength(3);expect(partial.edited).toBe(true);expect(partialHtml).toContain('data-programme-costs-status="review"');expect(partialHtml).not.toContain('data-programme-costs-apply');
 const partialPlan=planProgrammeCostApplication(mocks.estimate!,mocks.lines as never,repriced.result.lines);
 const partialAttempt=await applyProgrammeCostsAction({projectId:PROJECT,estimateId:ESTIMATE,inputs,acknowledgement:{signature:repriced.result.signature,beforePence:partialPlan.beforePence,afterPence:partialPlan.afterPence}});
 expect(partialAttempt).toMatchObject({ok:false,alreadyApplied:true});expect(mocks.inserted).toHaveLength(1);expect(mocks.recalc).toHaveBeenCalledTimes(2);
 for(const id of oldIds.slice(1))await deleteConfirmed(id);
 const removed=readAppliedProgrammeCosts(mocks.lines as never),removedHtml=view.html();expect(removed.lineIds).toEqual([]);expect(mocks.lines.map(line=>line.id)).toEqual(base.map(line=>line.id));
 expect(removedHtml).toContain('data-programme-costs-status="not_applied"');expect(removedHtml).toContain('data-programme-costs-apply');
 const ack=view.nodes().find(node=>'data-programme-costs-ack'in node.props);expect(ack).toBeDefined();(ack!.props.onChange as (event:{target:{checked:boolean}})=>void)({target:{checked:true}});view.flush();
 const button=view.nodes().find(node=>node.type==='button'&&node.props.children==='Apply programme costs to the estimate');expect(button).toBeDefined();expect(button!.props.disabled).toBe(false);
 (button!.props.onClick as()=>void)();view.flush();expect(applyRequests).toHaveLength(1);const reapplied=await applyRequests[0];for(let tick=0;tick<12;tick++)await Promise.resolve();view.flush();
 expect(reapplied.ok).toBe(true);if(!reapplied.ok)throw Error(reapplied.error);
 const refreshed=readAppliedProgrammeCosts(mocks.lines as never);expect(refreshed.lineIds).toHaveLength(4);expect(refreshed.consistent).toBe(true);expect(refreshed.edited).toBe(false);expect(new Set(refreshed.lineIds).size).toBe(4);expect(refreshed.lineIds.some(id=>oldIds.includes(id))).toBe(false);
 const refreshedAmounts:Record<string,number>=Object.fromEntries(mocks.lines.filter(line=>refreshed.lineIds.includes(String(line.id))).map(line=>[JSON.parse(String(line.notes)).key,Math.round(Number(line.line_total)*100)]));expect(refreshedAmounts).toEqual(afterOracle.amounts);
 expect(mocks.lines).toHaveLength(count+4);expect(mocks.inserted).toHaveLength(2);expect(mocks.deleted.flat()).toEqual(oldIds);expect(mocks.recalc).toHaveBeenCalledTimes(6);expect(view.html()).toContain('data-programme-costs-status="up_to_date"');
 const refreshedEstimate={...estimate,estimate_lines:viewLines};const refreshedClient=cascadeClientOutputs(refreshedEstimate,changed,`stages${stageCount}-lines${count}-${saturday?"Saturday":"default"}`,afterOracle);
 const freshEx=Math.floor((count*10000+Object.values(afterOracle.amounts).reduce((sum,n)=>sum+n,0))*12618375/10000000+.5),freshVat=Math.floor(freshEx*20/100+.5);
 expect(refreshedClient.amounts.map(n=>Math.round(n*100))).toEqual([freshEx,freshVat,freshEx+freshVat]);expect(refreshedClient.amounts[0]).toBeLessThan(beforeClient.amounts[0]);
 console.log('D241_DELETE_REAPPLY_MATRIX',JSON.stringify({stageCount,count,saturday,oldIds,partial:{remaining:partial.lineIds,edited:partial.edited,consistent:partial.consistent,status:'review',apply:partialAttempt},allDeleted:{tagged:removed.lineIds,status:'not_applied',applyOffered:true},newIds:refreshed.lineIds,refreshedAmounts,expected:afterOracle.amounts,recalcCount:mocks.recalc.mock.calls.length,deleteCalls:mocks.deleted,insertCount:mocks.inserted.length,refreshedClient,expectedClientPence:[freshEx,freshVat,freshEx+freshVat],limits:'in-memory DB + retained real panel hook replay; confirmed parent prop updates stand in for EstimateClient reducer, not live DB/UI/persistence proof'}));
 console.log('D242_GUIDANCE_IDENTITY',JSON.stringify({stageCount,count,saturday,beforeClient,afterClient,refreshedClient,expectedClientPence:[freshEx,freshVat,freshEx+freshVat]}));
 expect(panelBefore).not.toContain('data-programme-costs-update-guidance');
 const notApplied=renderToStaticMarkup(createElement(ProgrammeCostsPanel,{projectId:PROJECT,estimate:{...estimate,estimate_lines:base as unknown as EstimateLine[]},lines:base as unknown as EstimateLine[],programme:changed,s:workspaceStyles(true),defaultOpen:true,initialInputs:inputs,onApplied:()=>{throw Error('No apply');}}));
 expect(notApplied).not.toContain('data-programme-costs-update-guidance');
 expect(removedHtml).not.toContain('data-programme-costs-update-guidance');expect(view.html()).not.toContain('data-programme-costs-update-guidance');
 expect(panel).toContain('data-programme-costs-update-guidance');expect(panel).toContain(UPDATE_GUIDANCE);
 expect(panel).toContain(D244_STATUS);expect(panel).toContain(D244_NOTICE);expect(panel).not.toContain('This version adds programme costs once and cannot update or replace them. These lines stay on the estimate as they are:');
 expect(partialHtml).toContain(UPDATE_GUIDANCE);expect(partialHtml).toContain('A programme cost line on the estimate was edited or deleted after it was applied, so it no longer matches the programme. The estimate keeps the price it has now.');expect(partialHtml).not.toContain(D244_STATUS);expect(partialHtml).toContain(D244_NOTICE);expect(partialHtml).not.toContain('This version adds programme costs once and cannot update or replace them. These lines stay on the estimate as they are:');
 expect(panel).toContain('data-off-hire-moved');expect(panel).toContain(D245_OFF_HIRE);expect(panel).not.toContain('The programme has moved hire dates since these hire costs were added. The hire costs saved on the estimate stay unchanged: this version adds programme costs once and cannot update them.');
 expect(partialHtml).toContain('data-off-hire-moved');expect(partialHtml).toContain(D245_OFF_HIRE);expect(partialHtml).not.toContain('The programme has moved hire dates since these hire costs were added. The hire costs saved on the estimate stay unchanged: this version adds programme costs once and cannot update them.');expect(view.html()).not.toContain('data-off-hire-moved');
 expect(panelBefore).toContain('This version adds programme costs once and cannot update or replace them. These lines stay on the estimate as they are:');for(const hidden of [panelBefore,notApplied,removedHtml,view.html()]){expect(hidden).not.toContain(D244_STATUS);expect(hidden).not.toContain(D244_NOTICE);}



});
