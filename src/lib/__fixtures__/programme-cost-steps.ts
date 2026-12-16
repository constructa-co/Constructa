/** Synthetic fixture only; not private benchmark inputs or a programme derivation. */
import type { ProgrammeCostInputs, ProgrammeCostSource } from "../programme-costs";
import type { Estimate, EstimateLine } from "@/app/dashboard/projects/costs/types";
export function programmeCostStepsFixture(count: number, options: { missingHours?: boolean } = {}) {
    const phases = Array.from({ length: count }, (_, i) => ({ name: `Synthetic stage ${i + 1}`, calculatedDays: 5, manualDays: null, manhours: options.missingHours && i === 0 ? 0 : 40, startOffset: i * 2 }));
    const programme: ProgrammeCostSource = { start_date: "2027-03-01", region: "England", programme_phases: phases };
    const inputs: ProgrammeCostInputs = { version: 2, stages: phases.map(p => ({ name: p.name, shifts: ["day"], costedOperatives: null, crewByShift: { day: null, night: null } })),
        crews: [{ id: "site-crew", name: "Site crew", shift: "day", operatives: 2, productiveHoursPerShift: 8 }],
        gangFloors: [{ shift: "day", minimumPaidGang: 3, operativeDayRatePence: 20000 }], supervision: [{ shift: "day", ratePerShiftPence: 12000 }],
        hires: [{ id: "plant", description: "Synthetic plant", unit: "week", ratePence: 12000, chargeableDays: null, partPeriodRule: "whole_period", minimumPeriods: 1,
            onHire: { kind: "stage_start", stage: 0, stageName: phases[0].name }, offHire: { kind: "stage_finish", stage: count - 1, stageName: phases[count - 1].name }, offHireRule: "call_date_plus_notice", offHireDays: 1, deliveryPence: 6500, collectionPence: 6500 }] };
    const base: EstimateLine = { id: "work", estimate_id: "estimate", description: "Synthetic work", quantity: 1, unit: "item", unit_rate: 1000, line_total: 1000, trade_section: "Works", line_type: "general", pricing_mode: "simple", estimate_line_components: [] };
    const lines: EstimateLine[] = [base, { ...base, id: "existing-prelim", description: "Site supervision", trade_section: "Preliminaries", unit_rate: 100, line_total: 100 }];
    const estimate: Estimate = { id: "estimate", project_id: "synthetic", version_name: "Synthetic", is_active: true, overhead_pct: 0, profit_pct: 0, risk_pct: 0, prelims_pct: 10, discount_pct: 0, discount_reason: "", total_cost: 1100, estimate_lines: lines };
    return { programme, inputs, lines, estimate };
}
