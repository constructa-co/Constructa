import { describe, expect, it } from "vitest";
import { computeContractSum, roundMoney } from "@/lib/financial";
import {
    buildUpCost,
    buildUpRatePerUnit,
    buildWasteReport,
    isWastePercentage,
    resourceBaseCost,
    resourceWasteAllowance,
    resourceWastePct,
    type WasteReportLine,
} from "./material-waste";

type Resource = NonNullable<WasteReportLine["estimate_line_components"]>[number];
const resource = (over: Partial<Resource>): Resource => ({
    id: "r", description: "Item", unit: "nr", component_type: "material", quantity: 1, unit_rate: 0, ...over,
});

const boards = resource({ id: "boards", description: "Boards", quantity: 20, unit_rate: 2 });
const fixings = resource({ id: "fixings", description: "Fixings", quantity: 10, unit_rate: 1 });
const fitter = resource({ id: "fitter", description: "Fitter", component_type: "labour", quantity: 2, unit: "day", unit_rate: 100 });

describe("D134 waste percentage validation (existing 0-100 percentage rule, stored precision)", () => {
    it.each([0, 5, 7.25, 12.5, 100])("accepts %s", value => expect(isWastePercentage(value)).toBe(true));
    it.each([-1, -0.01, 100.01, 1.234, Number.NaN, Number.POSITIVE_INFINITY, "5", null, undefined])("refuses %s", value => {
        expect(isWastePercentage(value)).toBe(false);
    });
});

describe("D134 waste inside the rate build-up", () => {
    it("blank or 0 waste leaves the built-up rate exactly as before", () => {
        const before = [boards, fixings, fitter].reduce((sum, c) => sum + c.quantity * c.unit_rate, 0) / 10;
        for (const waste of [undefined, null, 0]) {
            const rows = [{ ...boards, waste_pct: waste }, { ...fixings, waste_pct: waste }, fitter];
            expect(buildUpRatePerUnit(rows, 10)).toBe(before);
            expect(buildUpRatePerUnit(rows, 10)).toBe(25);
        }
    });

    it("adds each material's own waste once and keeps labour, plant and subcontract unchanged", () => {
        const plant = resource({ id: "plant", component_type: "plant", quantity: 1, unit_rate: 50, waste_pct: 10 });
        const sub = resource({ id: "sub", component_type: "subcontract", quantity: 1, unit_rate: 300, waste_pct: 10 });
        const labour = { ...fitter, waste_pct: 10 };
        const rows = [{ ...boards, waste_pct: 10 }, { ...fixings, waste_pct: 5 }, labour, plant, sub];
        // 40 + 4, 10 + 0.5, then 200 + 50 + 300 with no waste.
        expect(buildUpCost(rows)).toBe(604.5);
        expect(buildUpRatePerUnit(rows, 10)).toBe(60.45);
        for (const nonMaterial of [labour, plant, sub]) {
            expect(resourceWastePct(nonMaterial)).toBe(0);
            expect(resourceWasteAllowance(nonMaterial)).toBe(0);
        }
    });

    it("never changes the measured line quantity or the stored base cost", () => {
        const wasted = { ...boards, waste_pct: 10 };
        expect(resourceBaseCost(wasted)).toBe(40);
        expect(wasted.quantity).toBe(20);
        // Doubling the measured quantity halves the rate; waste does not rescale anything.
        expect(buildUpRatePerUnit([wasted], 10)).toBe(4.4);
        expect(buildUpRatePerUnit([wasted], 20)).toBe(2.2);
        expect(buildUpRatePerUnit([wasted], 0)).toBe(0);
    });

    it("keeps unrounded rates for Apply and rounds report figures to the penny", () => {
        const decimal = resource({ id: "d", quantity: 3.1234, unit_rate: 10.12, waste_pct: 7.5 });
        expect(resourceWasteAllowance(decimal)).toBeCloseTo(2.37066, 5);
        const report = buildWasteReport([{ id: "l", description: "Line", trade_section: "General", quantity: 1, unit: "item", unit_rate: 0, estimate_line_components: [decimal] }]);
        expect(report.rows[0].baseCost).toBe(31.61);
        expect(report.rows[0].allowance).toBe(2.37);
    });

    it("totals the report as the rounded rows read, so it adds up as printed", () => {
        const thirds = [1, 2, 3].map(i => resource({ id: `m${i}`, description: `M${i}`, quantity: 1, unit_rate: 1, waste_pct: 33.33 }));
        const report = buildWasteReport([{ id: "l", description: "Line", trade_section: "General", quantity: 1, unit: "item", unit_rate: 0, estimate_line_components: thirds }]);
        expect(report.rows.map(row => row.allowance)).toEqual([0.33, 0.33, 0.33]);
        expect(report.wasteAllowanceTotal).toBe(0.99);
        expect(report.baseMaterialTotal).toBe(3);
    });

    it("does not double count on reload: the allowance is derived, and stored totals are ignored", () => {
        // A reloaded row carries its generated base line_total; recomputing never adds waste to it twice.
        const stored = { ...boards, waste_pct: 10, line_total: 40 };
        const first = buildUpRatePerUnit([stored, fixings, fitter], 10);
        const reloaded = JSON.parse(JSON.stringify([stored, fixings, fitter]));
        expect(buildUpRatePerUnit(reloaded, 10)).toBe(first);
        expect(buildUpRatePerUnit(reloaded, 10)).toBe(25.4);
        // Even a stale stored line_total has no effect on the derived cost.
        expect(buildUpCost([{ ...stored, line_total: 999 } as Resource])).toBe(44);
    });
});

describe("D134 existing contract-sum semantics", () => {
    const estimate = (unitRate: number) => {
        const lines = [{
            id: "l", trade_section: "Carpentry", line_type: "general", quantity: 10, unit_rate: unitRate, line_total: 10 * unitRate,
            estimate_line_components: [{ ...boards, waste_pct: 10 }, fixings, fitter],
        }];
        return { estimate: { overhead_pct: 10, profit_pct: 15, risk_pct: 5, prelims_pct: 10, discount_pct: 0 }, lines };
    };

    it("prices waste only through the applied line rate, once, under the unchanged mark-up chain", () => {
        const before = estimate(25);
        const applied = estimate(buildUpRatePerUnit(before.lines[0].estimate_line_components, 10));
        const sumBefore = computeContractSum(before.estimate, before.lines);
        const sumApplied = computeContractSum(applied.estimate, applied.lines);
        // Saved components with waste do not move the contract sum until Apply rate changes the line.
        expect(sumBefore.directCost).toBe(250);
        expect(sumApplied.directCost).toBe(254);
        // Prelims, overhead, risk and profit apply to the new direct cost exactly as before.
        expect(sumApplied.contractSum).toBeCloseTo(sumBefore.contractSum * 254 / 250, 9);
        expect(roundMoney(sumApplied.prelimsTotal)).toBe(25.4);
    });
});

describe("D134 internal waste report", () => {
    const line = (over: Partial<WasteReportLine>): WasteReportLine => ({
        id: "line", description: "Fit cupboards", trade_section: "Carpentry", quantity: 10, unit: "m2", unit_rate: 25, pricing_mode: "buildup",
        estimate_line_components: [{ ...boards, waste_pct: 10 }, { ...fixings, waste_pct: 5 }, fitter], ...over,
    });

    it("lists only material resources that carry waste, with base cost and allowance", () => {
        const report = buildWasteReport([line({}), line({ id: "plain", estimate_line_components: [boards, fitter] })]);
        expect(report.rows).toEqual([
            expect.objectContaining({ lineId: "line", resourceId: "boards", material: "Boards", baseCost: 40, wastePct: 10, allowance: 4 }),
            expect.objectContaining({ lineId: "line", resourceId: "fixings", material: "Fixings", baseCost: 10, wastePct: 5, allowance: 0.5 }),
        ]);
        expect(report.baseMaterialTotal).toBe(50);
        expect(report.wasteAllowanceTotal).toBe(4.5);
        expect(report.lines.map(status => status.lineId)).toEqual(["line"]);
    });

    it("says whether the saved line rate already includes the waste", () => {
        expect(buildWasteReport([line({ unit_rate: 25 })]).lines[0]).toEqual(expect.objectContaining({ builtUpRate: 25.45, lineRate: 25, inLinePrice: false }));
        expect(buildWasteReport([line({ unit_rate: 25.45 })]).lines[0].inLinePrice).toBe(true);
    });

    it("is empty when no material carries waste", () => {
        expect(buildWasteReport([line({ estimate_line_components: [boards, fixings, fitter] }), line({ estimate_line_components: null })])).toEqual({
            rows: [], lines: [], baseMaterialTotal: 0, wasteAllowanceTotal: 0,
        });
    });
});
