import { describe, expect, it } from "vitest";
import { computeContractSumValue } from "./financial";
import { calculateExplicitMarkup, type ExplicitMarkupInput, type MarkupAdjustment } from "./explicit-markup-bases";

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

describe("explicit cascade validation and penny arithmetic", () => {
    const adjustment = (overrides: Record<string, unknown> = {}): MarkupAdjustment => ({
        id: "oh", kind: "overhead", order: 10, base: { kind: "direct" }, rateBps: 1000, ...overrides,
    }) as MarkupAdjustment;

    it("calculates a synthetic £1.5M package in pence without changing legacy defaults", () => {
        const result = calculateExplicitMarkup(ledger({
            directPence: 100_000_000, programmePence: 15_000_000, prelimsPence: 5_000_000,
            adjustments: [{ id: "profit", kind: "profit", order: 10, base: { kind: "construction" }, rateBps: 2500, profitMode: "cost_markup" }],
        }));
        expect(result.adjustments[0]).toMatchObject({ basePence: 120_000_000, amountPence: 30_000_000 });
        expect(result.contractSumExVatPence).toBe(150_000_000);
        expect(JSON.parse(JSON.stringify(result))).toEqual(result);
    });

    it("rejects a runtime request for another calculation version", () => {
        expect(() => calculateExplicitMarkup(ledger({ calculationVersion: "legacy-v1" as "decimal-pence-v2" }))).toThrow(TypeError);
    });

    it("uses the validated own fixed amount even when an inherited rate is present", () => {
        const fixed = Object.assign(Object.create({ rateBps: 5000 }), {
            id: "fixed", kind: "overhead", order: 10, base: { kind: "direct" }, fixedPence: 123,
        }) as MarkupAdjustment;
        expect(calculateExplicitMarkup(ledger({ prelimsPence: 0, adjustments: [fixed] })).contractSumExVatPence).toBe(100_123);
    });

    it("uses declared order and named prior subtotals, adds face value once and leaves input untouched", () => {
        const input = ledger({ prelimsPence: 0, faceValuePence: 5000, adjustments: [
            { id: "profit", kind: "profit", order: 30, base: { kind: "subtotal_after", adjustmentId: "fixed" }, rateBps: 1000, profitMode: "cost_markup" },
            { id: "risk", kind: "risk", order: 20, base: { kind: "running" }, rateBps: 1000 },
            { id: "fixed", kind: "overhead", order: 10, base: { kind: "construction" }, fixedPence: 10_000 },
        ] });
        const before = JSON.stringify(input);
        const result = calculateExplicitMarkup(input);
        expect(result.adjustments.map((entry) => entry.id)).toEqual(["fixed", "risk", "profit"]);
        expect(result.adjustments[2]).toMatchObject({ basePence: 110_000, amountPence: 11_000 });
        expect(result.contractSumExVatPence).toBe(137_000);
        expect(JSON.stringify(input)).toBe(before);
    });

    it("distinguishes cost mark-up from sell-margin and permits an explicitly selected mark-up above 100%", () => {
        const profit = (profitMode: "cost_markup" | "sell_margin", rateBps = 2500) => calculateExplicitMarkup(ledger({
            prelimsPence: 0, adjustments: [adjustment({ kind: "profit", profitMode, rateBps })],
        })).contractSumExVatPence;
        expect(profit("cost_markup")).toBe(125_000);
        expect(profit("sell_margin")).toBe(133_333);
        expect(profit("cost_markup", 15_000)).toBe(250_000);
    });

    it.each([[1, 2], [-1, -2], [0, 0]] as const)("rounds signed half-penny adjustments away from zero: %s", (directPence, expected) => {
        const result = calculateExplicitMarkup(ledger({ directPence, prelimsPence: 0, adjustments: [adjustment({ rateBps: 5000 })] }));
        expect(result.contractSumExVatPence).toBe(expected);
        expect(Number.isSafeInteger(result.adjustments[0].amountPence)).toBe(true);
    });

    it("multiplies a phase share and rate before the single rounding boundary", () => {
        const phase = adjustment({ kind: "fluctuation", rateBps: 5000, phaseShare: { phaseId: "window-b", shareBps: 5000 } });
        const result = calculateExplicitMarkup(ledger({ directPence: 1, prelimsPence: 0, phaseIds: ["window-b"], adjustments: [phase] }));
        expect(result.adjustments[0]).toMatchObject({ basePence: 1, phaseShare: { phaseId: "window-b", shareBps: 5000 }, amountPence: 0 });
        expect(result.contractSumExVatPence).toBe(1); // 1p × 50% × 50% = 0.25p, not a rounded 1p base.
        expect(calculateExplicitMarkup(ledger({ prelimsPence: 0, phaseIds: ["window-b"], adjustments: [
            adjustment({ kind: "fluctuation", rateBps: 500, phaseShare: { phaseId: "window-b", shareBps: 2500 } }),
        ] })).contractSumExVatPence).toBe(101_250);
    });

    it("subtracts positive discounts and preserves the algebra of negative-credit bases", () => {
        expect(calculateExplicitMarkup(ledger({ prelimsPence: 0, adjustments: [
            { id: "discount", kind: "discount", order: 10, base: { kind: "direct" }, fixedPence: 1234 },
        ] })).contractSumExVatPence).toBe(98_766);
        expect(calculateExplicitMarkup(ledger({ directPence: -100_000, prelimsPence: 0, adjustments: [
            adjustment({ kind: "discount", rateBps: 500 }),
        ] })).contractSumExVatPence).toBe(-95_000);
        expect(calculateExplicitMarkup(ledger({ directPence: 0, programmePence: 0, prelimsPence: 0, faceValuePence: 25_000 })).contractSumExVatPence).toBe(25_000);
    });

    it.each([
        ["unknown kind", { kind: "mystery" }], ["missing base", { base: undefined }],
        ["unknown base", { base: { kind: "guessed" } }], ["irrelevant reference", { base: { kind: "direct", adjustmentId: "later" } }],
        ["missing rate", { rateBps: undefined }], ["rate and fixed amount", { fixedPence: 20 }],
        ["negative rate", { rateBps: -1 }], ["fractional rate", { rateBps: 0.5 }], ["nonfinite rate", { rateBps: Infinity }],
        ["negative order", { order: -1 }], ["fractional order", { order: 0.5 }],
        ["missing profit interpretation", { kind: "profit" }],
        ["100% sell-margin", { kind: "profit", profitMode: "sell_margin", rateBps: 10_000 }],
        ["irrelevant margin mode", { profitMode: "sell_margin" }],
    ])("refuses %s instead of guessing", (_name, overrides) => {
        expect(() => calculateExplicitMarkup(ledger({ adjustments: [adjustment(overrides as Record<string, unknown>)] }))).toThrow();
    });

    it("refuses duplicate IDs/orders and forward, self or circular references", () => {
        for (const entries of [
            [adjustment(), adjustment({ order: 20 })],
            [adjustment(), adjustment({ id: "second" })],
            [adjustment({ base: { kind: "subtotal_after", adjustmentId: "oh" } })],
            [adjustment({ base: { kind: "subtotal_after", adjustmentId: "later" } }), adjustment({ id: "later", order: 20 })],
            [adjustment({ base: { kind: "subtotal_after", adjustmentId: "later" } }), adjustment({ id: "later", order: 20, base: { kind: "subtotal_after", adjustmentId: "oh" } })],
        ]) expect(() => calculateExplicitMarkup(ledger({ adjustments: entries }))).toThrow();
    });

    it("refuses unknown, duplicate or out-of-range phase shares and invalid phase use", () => {
        const phase = adjustment({ kind: "fluctuation", phaseShare: { phaseId: "window-b", shareBps: 5000 } });
        for (const input of [
            ledger({ adjustments: [phase] }),
            ledger({ phaseIds: ["window-b", "window-b"], adjustments: [phase] }),
            ledger({ phaseIds: ["window-b"], adjustments: [phase, { ...phase, id: "again", order: 20 }] }),
            ...[-1, 10_001, 0.5].map((shareBps) => ledger({ phaseIds: ["window-b"], adjustments: [adjustment({ kind: "fluctuation", phaseShare: { phaseId: "window-b", shareBps } })] })),
            ledger({ phaseIds: ["window-b"], adjustments: [adjustment({ phaseShare: { phaseId: "window-b", shareBps: 5000 } })] }),
        ]) expect(() => calculateExplicitMarkup(input)).toThrow();
    });

    it("refuses nonfinite, fractional and unsafe ledger values, intermediate totals and results", () => {
        for (const directPence of [NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
            expect(() => calculateExplicitMarkup(ledger({ directPence }))).toThrow();
        }
        expect(() => calculateExplicitMarkup(ledger({ directPence: Number.MAX_SAFE_INTEGER, programmePence: 1, prelimsPence: 0 }))).toThrow(RangeError);
        expect(() => calculateExplicitMarkup(ledger({ directPence: Number.MAX_SAFE_INTEGER, prelimsPence: 0, adjustments: [adjustment()] }))).toThrow(RangeError);
        expect(() => calculateExplicitMarkup(ledger({ directPence: Number.MAX_SAFE_INTEGER, prelimsPence: 0, faceValuePence: 1 }))).toThrow(RangeError);
        expect(() => calculateExplicitMarkup(ledger({ adjustments: [
            { id: "discount", kind: "discount", order: 10, base: { kind: "direct" }, fixedPence: -1 },
        ] }))).toThrow(RangeError);
    });
});
