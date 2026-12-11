import { describe, expect, it } from "vitest";
import type { Estimate } from "@/app/dashboard/projects/costs/types";
import { quoteSenseCheck, type QuoteCheckInput } from "./quote-sense-check";

const estimate: Estimate = { id: "e", project_id: "p", version_name: "v", overhead_pct: 10, profit_pct: 10, risk_pct: 0, prelims_pct: 10, discount_pct: 0, discount_reason: "", total_cost: 100, is_active: true, is_client_boq: true, estimate_lines: [{ id: "l", estimate_id: "e", description: "Synthetic work", quantity: 1, unit: "item", unit_rate: 100, line_total: 100, trade_section: "General", line_type: "general", pricing_mode: "buildup", estimate_line_components: [{ id: "c", estimate_line_id: "l", component_type: "labour", description: "Synthetic labour", quantity: 1, unit: "hour", unit_rate: 10, line_total: 100, manhours_per_unit: 80, total_manhours: 80, sort_order: 0 }] }] };
const programme = { start_date: "2027-06-07", programme_phases: [{ name: "Work", duration_days: 5, working_days: 5, start_offset_days: 0, manhours: 80 }] };
const input = (): QuoteCheckInput => ({ estimate: structuredClone(estimate), programme, clarifications: "Access agreed", clientTotal: "100", crewSize: "1" });
const check = (i: QuoteCheckInput, id: string) => quoteSenseCheck(i).find(c => c.id === id)!;

describe("quote sense-check is advisory about saved facts", () => {
    it("warns about line mismatch before VAT or adjustments", () => { const i = input(); i.clientTotal = "120"; expect(check(i, "client-total").state).toBe("review"); expect(check(i, "client-total").text).toContain("£100.00"); });
    it("matches pennies rather than VAT-inclusive quote totals", () => expect(check(input(), "client-total").state).toBe("checked"));
    it.each(["", " ", "1,000", "-1", "Infinity", "1e2", "100.001"])("does not invent a reference from %s", value => { const i=input();i.clientTotal=value;expect(check(i,"client-total").state).toBe("not-checked"); });
    it("does not call an ordinary estimate imported", () => { const i=input();i.estimate!.is_client_boq=false;expect(check(i,"client-total").state).toBe("not-checked"); });
    it("accepts an explicit zero client reference", () => { const i=input();i.clientTotal="0";expect(check(i,"client-total").state).toBe("review"); });
    it("warns about no prelims and no build-up hours", () => { const i=input();i.estimate!.prelims_pct=0;i.estimate!.estimate_lines[0].estimate_line_components=[];expect(check(i,"prelims").state).toBe("review");expect(check(i,"hours").state).toBe("review"); });
    it("does not use a percentage suppressed by a priced credit prelim", () => { const i=input();i.estimate!.estimate_lines[0].trade_section="Preliminaries";i.estimate!.estimate_lines[0].line_total=-100;expect(check(i,"prelims").state).toBe("review"); });
    it("warns 80h exceeds one person's five 8h days", () => { const c=check(input(),"capacity");expect(c.state).toBe("review");expect(c.text).toContain("40.00 hours"); });
    it("accepts the stated whole-job capacity at two people without claiming stage proof", () => { const i=input();i.crewSize="2";expect(check(i,"capacity").state).toBe("checked");expect(check(i,"capacity").text).toContain("does not check trades"); });
    it.each(["", "0", "-2", "1.5", "10001"])("does not assume crew for %s", value=>{const i=input();i.crewSize=value;expect(check(i,"capacity").state).toBe("not-checked");});
    it("warns when programme is omitted even if stages remain",()=>{const i=input();i.programme={...programme,programme_phases:[...programme.programme_phases,{programmeIntent:"omit",intent_version:1}]};expect(check(i,"programme").state).toBe("review");});
    it("warns absent programme and clarifications",()=>{const i=input();i.programme=null;i.clarifications=" ";expect(check(i,"programme").state).toBe("review");expect(check(i,"clarifications").state).toBe("review");});
    it.each([0, -1, 31])("flags %s percent as review, not a forbidden price",profit=>{const i=input();i.estimate!.profit_pct=profit;expect(check(i,"profit").state).toBe("review");expect(check(i,"profit").text).toContain("not sales margin");});
    it("checks net preliminaries rather than positive lines alone",()=>{const i=input();const line=i.estimate!.estimate_lines[0];line.trade_section="Preliminaries";i.estimate!.estimate_lines.push({...line,id:"credit",line_total:-100});expect(check(i,"prelims").state).toBe("review");});
    it("warns when discount removes the profit despite normal markup",()=>{const i=input();i.estimate!.discount_pct=20;expect(check(i,"profit").state).toBe("checked");expect(check(i,"margin").state).toBe("review");});
    it("does not report a margin for zero sales",()=>{const i=input();i.estimate!.discount_pct=100;expect(check(i,"margin").state).toBe("review");expect(check(i,"margin").text).toContain("zero or negative");});
    it("labels typed clarification text unsaved rather than checked",()=>{const i={...input(),clarifications:"Draft",clarificationsUnsaved:true};expect(check(i,"clarifications").state).toBe("review");expect(check(i,"clarifications").text).toContain("Unsaved clarifications");});
    it("labels cleared unsaved clarifications without pretending saved wording is gone",()=>{const i={...input(),clarifications:"",clarificationsUnsaved:true};expect(check(i,"clarifications").text).toContain("blank in your unsaved edit");});
    it("never mutates money, programme, notes or inputs",()=>{const i=input();const before=JSON.stringify(i);quoteSenseCheck(i);expect(JSON.stringify(i)).toBe(before);});
    it("has no all-clear for a blank estimate",()=>expect(quoteSenseCheck({...input(),estimate:null})[0].state).toBe("not-checked"));
});
