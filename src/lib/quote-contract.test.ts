import { describe, expect, it } from "vitest";
import { computeContractSumValue, type EstimateInput, type EstimateLineInput } from "./financial";
import {
    confirmedHoursBasis,
    confirmedPriceMeaning,
    gbpDecimalToPence,
    legacyQuoteTotal,
    moneyPence,
    quoteMarkupPolicy,
} from "./quote-contract";

describe("quote boundary: explicit safe pence and v2 decimal conversion", () => {
    it.each([0, -1, 101, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER])("keeps exact integer pence %s", (input) => {
        expect(moneyPence(input)).toBe(input);
    });

    it.each([NaN, Infinity, -Infinity, 0.5, "100", null, undefined, Number.MAX_SAFE_INTEGER + 1])(
        "refuses non-integer, nonfinite, unsafe or untyped pence %s", (input) => {
            expect(() => moneyPence(input)).toThrow(RangeError);
        },
    );

    it.each([
        ["1.005", 101], ["-1.005", -101], ["-12.345", -1235],
        ["0.004999999999", 0], ["0.005", 1], ["-0.004", 0],
        ["10", 1000], ["10.2", 1020], ["90071992547409.91", Number.MAX_SAFE_INTEGER],
    ] as const)("converts decimal GBP %s only under explicit v2", (input, expected) => {
        expect(gbpDecimalToPence(input, "decimal-pence-v2")).toBe(expected);
    });

    it.each(["1e3", "1,000", " 1.00", "1.", ".5", "01.00", "0.0000000000001", 1.005, NaN])(
        "refuses ambiguous or unsupported decimal input %s", (input) => {
            expect(() => gbpDecimalToPence(input, "decimal-pence-v2")).toThrow(TypeError);
        },
    );

    it("refuses safe-range overflow after rounding and cannot silently select a rounding version", () => {
        expect(() => gbpDecimalToPence("90071992547409.915", "decimal-pence-v2")).toThrow(RangeError);
        // Runtime callers can violate the TypeScript contract; fail closed too.
        expect(() => gbpDecimalToPence("1.005", "legacy-v1" as "decimal-pence-v2")).toThrow(TypeError);
        expect(JSON.stringify({ pence: gbpDecimalToPence("12.34", "decimal-pence-v2") })).toBe('{"pence":1234}');
        expect(Object.is(moneyPence(-0), -0)).toBe(false);
    });
});

describe("quote meaning and labour hours never default by guessing", () => {
    it("keeps a new/unconfirmed price UNKNOWN, including when a sell header is supplied as a hint", () => {
        expect(confirmedPriceMeaning()).toBe("UNKNOWN");
        expect(confirmedPriceMeaning(null)).toBe("UNKNOWN");
        expect(quoteMarkupPolicy(confirmedPriceMeaning())).toBe("needs_confirmation");
        expect(() => confirmedPriceMeaning("Client sell rate")).toThrow(TypeError);
    });

    it("derives markup policy from the confirmed meaning without a conflicting editable flag", () => {
        expect(quoteMarkupPolicy(confirmedPriceMeaning("cost_build_up"))).toBe("apply_cost_rules");
        expect(quoteMarkupPolicy(confirmedPriceMeaning("cost_allowance"))).toBe("apply_cost_rules");
        expect(quoteMarkupPolicy(confirmedPriceMeaning("fixed_client_sell"))).toBe("preserve_fixed_sell");
        expect(quoteMarkupPolicy(confirmedPriceMeaning("face_value"))).toBe("preserve_face_value");
        expect(() => confirmedPriceMeaning({ do_not_markup: false })).toThrow(TypeError);
    });

    it("requires an explicit per-unit versus whole-job hours basis", () => {
        expect(confirmedHoursBasis("per_bill_unit")).toBe("per_bill_unit");
        expect(confirmedHoursBasis("whole_job")).toBe("whole_job");
        expect(() => confirmedHoursBasis(undefined)).toThrow(TypeError);
        expect(() => confirmedHoursBasis("day")).toThrow(TypeError);
    });
});

describe("legacy quote adapter preserves existing GBP calculations", () => {
    const defaults: EstimateInput = { prelims_pct: 10, overhead_pct: 10, risk_pct: 5, profit_pct: 15, discount_pct: 0 };
    const cases: { name: string; estimate: EstimateInput; lines: EstimateLineInput[]; expected: number }[] = [
        { name: "authorised aggregate defaults", estimate: defaults, lines: [{ trade_section: "General", line_total: 794954.07 }], expected: 1161487.52 },
        { name: "negative credit", estimate: defaults, lines: [{ line_total: 1200 }, { line_total: -100 }], expected: 1607.18 },
        { name: "face-value PC and provisional sums", estimate: defaults, lines: [{ line_total: 1200 }, { line_total: 200, line_type: "pc_sum" }, { line_total: 300, line_type: "provisional_sum" }], expected: 2253.29 },
        { name: "explicit preliminaries override", estimate: defaults, lines: [{ line_total: 1200 }, { trade_section: "Preliminaries", line_total: 50 }], expected: 1660.31 },
        { name: "zero preliminaries retain percentage", estimate: defaults, lines: [{ line_total: 1200 }, { trade_section: "Preliminaries", line_total: 0 }], expected: 1753.29 },
        { name: "discount", estimate: { ...defaults, discount_pct: 5 }, lines: [{ line_total: 1200 }], expected: 1665.63 },
        { name: "legacy negative tie", estimate: {}, lines: [{ line_total: -12.345 }], expected: -12.34 },
    ];

    it.each(cases)("$name remains the original financial.ts result, not a pence/v2 recomputation", ({ estimate, lines, expected }) => {
        expect(legacyQuoteTotal(estimate, lines)).toEqual({
            calculationVersion: "legacy-v1", unit: "GBP", contractSumExVatGbp: computeContractSumValue(estimate, lines),
        });
        expect(legacyQuoteTotal(estimate, lines).contractSumExVatGbp).toBe(expected);
    });

    it("pins authorised default and legacy negative tie outputs independently of the new converter", () => {
        expect(legacyQuoteTotal(defaults, [{ line_total: 794954.07 }]).contractSumExVatGbp).toBe(1161487.52);
        expect(legacyQuoteTotal({}, [{ line_total: -12.345 }]).contractSumExVatGbp).toBe(-12.34);
        expect(gbpDecimalToPence("-12.345", "decimal-pence-v2")).toBe(-1235);
    });
});
