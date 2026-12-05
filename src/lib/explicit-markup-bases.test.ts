import { describe, expect, it } from "vitest";
import { computeContractSumValue } from "./financial";
import { calculateExplicitMarkup, type ExplicitMarkupInput } from "./explicit-markup-bases";

/** Synthetic ledgers only. Programme totals below are inputs, not programme proof. */
function ledger(overrides: Partial<ExplicitMarkupInput> = {}): ExplicitMarkupInput {
    return {
        calculationVersion: "decimal-pence-v2", directPence: 100_000,
        programmePence: 0, prelimsPence: 10_000, faceValuePence: 0,
        adjustments: [], ...overrides,
    };
}

describe("D170 explicitly selected markup bases", () => {
    it("a domestic quote can choose measured direct as each base instead of the legacy running cascade", () => {
        const result = calculateExplicitMarkup(ledger({ adjustments: [
            { id: "oh", kind: "overhead", order: 10, base: { kind: "direct" }, rateBps: 1000 },
            { id: "risk", kind: "risk", order: 20, base: { kind: "direct" }, rateBps: 500 },
            { id: "profit", kind: "profit", order: 30, base: { kind: "direct" }, rateBps: 1500, profitMode: "cost_markup" },
        ] }));
        expect(result.adjustments[0]).toMatchObject({ basePence: 100_000, amountPence: 10_000 });
        expect(result.adjustments[1]).toMatchObject({ basePence: 100_000, amountPence: 5000 });
        expect(result.adjustments[2]).toMatchObject({ basePence: 100_000, amountPence: 15_000 });
        expect(result.contractSumExVatPence).toBe(140_000);
    });

    it("a commercial-shaped quote can keep time costs in construction but exclude prior OH from risk/profit bases", () => {
        const result = calculateExplicitMarkup(ledger({
            directPence: 1_000_000, programmePence: 150_000, prelimsPence: 50_000,
            adjustments: [
                { id: "oh", kind: "overhead", order: 10, base: { kind: "construction" }, rateBps: 1000 },
                { id: "risk", kind: "risk", order: 20, base: { kind: "construction" }, rateBps: 300 },
                { id: "profit", kind: "profit", order: 30, base: { kind: "construction" }, rateBps: 2500, profitMode: "cost_markup" },
            ],
        }));
        expect(result.adjustments[1]).toMatchObject({ basePence: 1_200_000, amountPence: 36_000 });
        expect(result.adjustments[2]).toMatchObject({ basePence: 1_200_000, amountPence: 300_000 });
        expect(result.contractSumExVatPence).toBe(1_656_000);
    });

    it("does not change the legacy calculator or its existing authorised default total", () => {
        expect(computeContractSumValue(
            { prelims_pct: 10, overhead_pct: 10, risk_pct: 5, profit_pct: 15, discount_pct: 0 },
            [{ line_total: 794954.07 }],
        )).toBe(1161487.52);
        expect(computeContractSumValue({}, [{ line_total: -12.345 }])).toBe(-12.34);
    });
});
