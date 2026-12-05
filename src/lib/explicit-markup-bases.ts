/**
 * D170 unused pure API for explicitly selected bases and ordered adjustments.
 * No runtime consumer, UI, storage or existing default imports this module.
 */

export type MarkupBase =
    | { kind: "direct" | "construction" | "running" }
    | { kind: "subtotal_after"; adjustmentId: string };

export type MarkupKind = "overhead" | "risk" | "profit" | "fluctuation" | "discount";

export type MarkupAdjustment = {
    id: string;
    order: number;
    kind: MarkupKind;
    base: MarkupBase;
    profitMode?: "cost_markup" | "sell_margin";
    phaseShare?: { phaseId: string; shareBps: number };
} & (
    | { rateBps: number; fixedPence?: never }
    | { fixedPence: number; rateBps?: never }
);

/** Cost ledger inputs are supplied aggregates, NOT proof of programme derivation. */
export interface ExplicitMarkupInput {
    calculationVersion: "decimal-pence-v2";
    directPence: number;
    programmePence: number;
    prelimsPence: number;
    faceValuePence: number;
    phaseIds?: readonly string[];
    adjustments: readonly MarkupAdjustment[];
}

export interface ExplicitMarkupResult {
    calculationVersion: "decimal-pence-v2";
    basis: "explicit";
    unit: "GBP_pence";
    adjustments: {
        id: string; kind: MarkupKind; base: MarkupBase;
        basePence: number; amountPence: number; subtotalPence: number;
        profitMode?: "cost_markup" | "sell_margin";
        phaseShare?: { phaseId: string; shareBps: number };
    }[];
    contractSumExVatPence: number;
}

function safePence(value: number): number {
    if (!Number.isSafeInteger(value)) throw new RangeError("Cost ledger amounts must be finite safe integer GBP pence.");
    return value === 0 ? 0 : value;
}

const ZERO = BigInt(0);
const BPS = BigInt(10_000);
const MAX = BigInt(Number.MAX_SAFE_INTEGER);

function fromInteger(value: bigint): number {
    if (value > MAX || value < -MAX) throw new RangeError("The calculated GBP pence exceed the safe integer range.");
    return Number(value);
}

function sumPence(...values: number[]): number {
    return fromInteger(values.reduce((sum, value) => sum + BigInt(safePence(value)), ZERO));
}

/** One rounding boundary per adjustment, including a phase share in the ratio. */
function roundedRatio(numerator: bigint, denominator: bigint): number {
    const absolute = numerator < ZERO ? -numerator : numerator;
    const rounded = (absolute + denominator / BigInt(2)) / denominator;
    return fromInteger(numerator < ZERO ? -rounded : rounded);
}

function validId(value: unknown): value is string {
    return typeof value === "string" && value.length > 0 && value.length <= 100 && value.trim() === value;
}

function validateAdjustments(input: ExplicitMarkupInput): MarkupAdjustment[] {
    if (!Array.isArray(input.adjustments) || (input.phaseIds !== undefined && !Array.isArray(input.phaseIds))) {
        throw new TypeError("Adjustments and declared phase IDs must be arrays.");
    }
    const phases = input.phaseIds ?? [];
    if (phases.some((id) => !validId(id)) || new Set(phases).size !== phases.length) throw new TypeError("Phase IDs must be unique and nonblank.");
    const ids = new Set<string>();
    const orders = new Set<number>();
    const usedPhases = new Set<string>();
    for (const entry of input.adjustments) {
        if (!entry || !validId(entry.id) || ids.has(entry.id)
            || !Number.isSafeInteger(entry.order) || entry.order < 0 || orders.has(entry.order)) {
            throw new TypeError("Each adjustment needs a unique ID and nonnegative integer order.");
        }
        ids.add(entry.id); orders.add(entry.order);
        if (!["overhead", "risk", "profit", "fluctuation", "discount"].includes(entry.kind)) throw new TypeError("Unknown adjustment kind.");
        if (!entry.base || !["direct", "construction", "running", "subtotal_after"].includes(entry.base.kind)) throw new TypeError("Choose a valid base.");
        const baseKeys = entry.base.kind === "subtotal_after" ? ["kind", "adjustmentId"] : ["kind"];
        if (Object.keys(entry.base).some((key) => !baseKeys.includes(key))) throw new TypeError("The base contains an unsupported field.");
        if (entry.base.kind === "subtotal_after" && !validId(entry.base.adjustmentId)) throw new TypeError("A named subtotal needs an adjustment ID.");
        const hasRate = Object.prototype.hasOwnProperty.call(entry, "rateBps");
        const hasFixed = Object.prototype.hasOwnProperty.call(entry, "fixedPence");
        if (hasRate === hasFixed) throw new TypeError("Choose exactly one percentage or fixed amount.");
        if (hasRate && (!Number.isSafeInteger(entry.rateBps) || entry.rateBps! < 0)) throw new RangeError("The rate must be nonnegative integer basis points.");
        if (hasFixed) {
            safePence(entry.fixedPence!);
            if (entry.kind === "discount" && entry.fixedPence! < 0) throw new RangeError("Enter a discount as a positive amount.");
        }
        if (entry.kind === "profit" && hasRate) {
            if (entry.profitMode !== "cost_markup" && entry.profitMode !== "sell_margin") throw new TypeError("Choose cost mark-up or sell-margin explicitly.");
            if (entry.profitMode === "sell_margin" && entry.rateBps! >= 10_000) throw new RangeError("Sell-margin must be below 100%.");
        } else if (entry.profitMode !== undefined) throw new TypeError("Profit mode belongs only to percentage profit.");
        if (entry.phaseShare !== undefined) {
            const share = entry.phaseShare;
            if (entry.kind !== "fluctuation" || !hasRate || !share || !phases.includes(share.phaseId)
                || usedPhases.has(share.phaseId) || !Number.isSafeInteger(share.shareBps)
                || share.shareBps < 0 || share.shareBps > 10_000) throw new TypeError("A phased percentage needs a declared, unused phase and a 0–100% share.");
            usedPhases.add(share.phaseId);
        }
    }
    return [...input.adjustments].sort((a, b) => a.order - b.order);
}

/** Supplied programme/phase aggregates remain inputs, never proof of derivation. */
export function calculateExplicitMarkup(input: ExplicitMarkupInput): ExplicitMarkupResult {
    if (input.calculationVersion !== "decimal-pence-v2") throw new TypeError("Select the calculation version explicitly.");
    for (const value of [input.directPence, input.programmePence, input.prelimsPence, input.faceValuePence]) safePence(value);
    const ordered = validateAdjustments(input);
    const construction = sumPence(input.directPence, input.programmePence, input.prelimsPence);
    let subtotal = construction;
    const after = new Map<string, number>();
    const adjustments: ExplicitMarkupResult["adjustments"] = [];
    for (const entry of ordered) {
        let basePence: number;
        switch (entry.base.kind) {
            case "direct": basePence = safePence(input.directPence); break;
            case "construction": basePence = construction; break;
            case "running": basePence = subtotal; break;
            case "subtotal_after": {
                const previous = after.get(entry.base.adjustmentId);
                if (previous === undefined) throw new TypeError("A named subtotal must refer to an earlier adjustment; forward/self/circular references are invalid.");
                basePence = previous; break;
            }
        }
        let amountPence: number;
        if (Object.prototype.hasOwnProperty.call(entry, "rateBps") && entry.rateBps !== undefined) {
            const denominator = entry.profitMode === "sell_margin" ? BPS - BigInt(entry.rateBps) : BPS;
            const share = BigInt(entry.phaseShare?.shareBps ?? 10_000);
            amountPence = roundedRatio(BigInt(basePence) * BigInt(entry.rateBps) * share, denominator * BPS);
        } else amountPence = safePence(entry.fixedPence!);
        amountPence = safePence(entry.kind === "discount" ? -amountPence : amountPence);
        subtotal = sumPence(subtotal, amountPence);
        after.set(entry.id, subtotal);
        adjustments.push({
            id: entry.id, kind: entry.kind, base: { ...entry.base }, basePence, amountPence, subtotalPence: subtotal,
            ...(entry.profitMode ? { profitMode: entry.profitMode } : {}),
            ...(entry.phaseShare ? { phaseShare: { ...entry.phaseShare } } : {}),
        });
    }
    return {
        calculationVersion: "decimal-pence-v2", basis: "explicit", unit: "GBP_pence",
        adjustments, contractSumExVatPence: sumPence(subtotal, input.faceValuePence),
    };
}
