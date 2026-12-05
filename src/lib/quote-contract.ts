/**
 * Rank1a foundation only: explicit units/meaning at a future quote boundary.
 * No production consumer imports this module. It does not implement a new
 * quote calculator, persistence, approval signature, or default migration.
 */
import { computeContractSumValue, type EstimateInput, type EstimateLineInput } from "./financial";

export const QUOTE_CALCULATION_VERSIONS = ["legacy-v1", "decimal-pence-v2"] as const;
export type QuoteCalculationVersion = (typeof QUOTE_CALCULATION_VERSIONS)[number];

declare const moneyPenceBrand: unique symbol;
/** GBP whole pence, JSON-safe, within JavaScript's exact signed integer range. */
export type MoneyPence = number & { readonly [moneyPenceBrand]: "GBP_pence" };

export function moneyPence(value: unknown): MoneyPence {
    if (typeof value !== "number" || !Number.isSafeInteger(value)) {
        throw new RangeError("GBP pence must be a finite safe integer; no coercion or rounding is allowed.");
    }
    return (value === 0 ? 0 : value) as MoneyPence;
}

/**
 * An explicit v2 conversion, not legacy quote rounding. Canonical decimal GBP
 * text only (no commas, exponent or whitespace); at most 12 decimal places.
 * Half ties round away from zero. BigInt is internal only; the result is a
 * validated number, so normal JSON never receives an unserialisable BigInt.
 */
export function gbpDecimalToPence(value: unknown, version: "decimal-pence-v2"): MoneyPence {
    if (version !== "decimal-pence-v2") throw new TypeError("Select decimal-pence-v2 explicitly for this conversion.");
    if (typeof value !== "string" || value.length > 64 || !/^-?(?:0|[1-9]\d*)(?:\.\d{1,12})?$/.test(value)) {
        throw new TypeError("Enter canonical decimal GBP text with at most 12 decimal places.");
    }
    const negative = value.startsWith("-");
    const [whole, fraction = ""] = (negative ? value.slice(1) : value).split(".");
    let absolute = BigInt(whole) * BigInt(100) + BigInt((fraction + "00").slice(0, 2));
    if (fraction.length > 2 && fraction[2] >= "5") absolute += BigInt(1);
    if (absolute > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError("GBP amount exceeds the safe pence range.");
    return moneyPence(Number(negative ? -absolute : absolute));
}

export const PRICE_MEANINGS = ["cost_build_up", "cost_allowance", "fixed_client_sell", "face_value", "UNKNOWN"] as const;
export type PriceMeaning = (typeof PRICE_MEANINGS)[number];

/** Missing confirmation is UNKNOWN. A rate/header hint cannot choose a cost meaning. */
export function confirmedPriceMeaning(value?: unknown): PriceMeaning {
    if (value === undefined || value === null) return "UNKNOWN";
    if (typeof value !== "string" || !PRICE_MEANINGS.some((meaning) => meaning === value)) {
        throw new TypeError("Confirm a supported price meaning; do not infer it from a rate or header.");
    }
    return value as PriceMeaning;
}

/** Derived policy, never a separately editable do_not_markup flag. */
export function quoteMarkupPolicy(meaning: PriceMeaning):
    "apply_cost_rules" | "preserve_fixed_sell" | "preserve_face_value" | "needs_confirmation" {
    switch (confirmedPriceMeaning(meaning)) {
        case "cost_build_up":
        case "cost_allowance": return "apply_cost_rules";
        case "fixed_client_sell": return "preserve_fixed_sell";
        case "face_value": return "preserve_face_value";
        case "UNKNOWN": return "needs_confirmation";
    }
}

export const HOURS_BASES = ["per_bill_unit", "whole_job"] as const;
export type HoursBasis = (typeof HOURS_BASES)[number];

export function confirmedHoursBasis(value: unknown): HoursBasis {
    if (typeof value !== "string" || !HOURS_BASES.some((basis) => basis === value)) {
        throw new TypeError("Confirm per_bill_unit or whole_job; hours have no inferred basis.");
    }
    return value as HoursBasis;
}

export interface LegacyQuoteTotal {
    readonly calculationVersion: "legacy-v1";
    readonly unit: "GBP";
    readonly contractSumExVatGbp: number;
}

/**
 * Preserve the existing calculator's GBP output exactly, including its tie
 * behaviour. No pence conversion, extra rounding or new price meaning is
 * applied. New imports must not use this as an implicit cost classification.
 */
export function legacyQuoteTotal(estimate: EstimateInput, lines: EstimateLineInput[]): LegacyQuoteTotal {
    return { calculationVersion: "legacy-v1", unit: "GBP", contractSumExVatGbp: computeContractSumValue(estimate, lines) };
}
