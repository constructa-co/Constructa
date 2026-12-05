/**
 * D170 unused pure API: RED baseline delegates the unchanged legacy cascade.
 * Selected bases are NOT implemented yet; result.basis says so explicitly.
 * No runtime consumer, UI, storage or existing default imports this module.
 */
import { computeContractSum, computeContractSumValue, type EstimateInput } from "./financial";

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
    calculationVersion: "legacy-v1" | "decimal-pence-v2";
    basis: "legacy_baseline" | "explicit";
    unit: "GBP_pence";
    adjustments: { id: string; basePence: number; amountPence: number; subtotalPence: number }[];
    contractSumExVatPence: number;
}

function safePence(value: number): number {
    if (!Number.isSafeInteger(value)) throw new RangeError("Cost ledger amounts must be finite safe integer GBP pence.");
    return value === 0 ? 0 : value;
}

/**
 * Intentional TDD baseline for cloud RED: same API/tests will select explicit
 * bases after the bounded implementation. This is not a defect in legacy-v1,
 * whose current documented purpose is a fixed compounded order.
 */
export function calculateExplicitMarkup(input: ExplicitMarkupInput): ExplicitMarkupResult {
    if (input.calculationVersion !== "decimal-pence-v2") throw new TypeError("Select the calculation version explicitly.");
    for (const value of [input.directPence, input.programmePence, input.prelimsPence, input.faceValuePence]) safePence(value);
    const rate = (kind: MarkupKind) => (input.adjustments.find((entry) => entry.kind === kind)?.rateBps ?? 0) / 100;
    const estimate: EstimateInput = {
        prelims_pct: 0, overhead_pct: rate("overhead"), risk_pct: rate("risk"),
        profit_pct: rate("profit"), discount_pct: rate("discount"),
    };
    const lines = [
        { trade_section: "General", line_total: input.directPence / 100 },
        { trade_section: "Preliminaries", line_total: (input.programmePence + input.prelimsPence) / 100 },
        { trade_section: "General", line_type: "pc_sum", line_total: input.faceValuePence / 100 },
    ];
    const legacy = computeContractSum(estimate, lines);
    const pence = (gbp: number) => safePence(Math.round(gbp * 100));
    const running = {
        overhead: legacy.totalConstructionCost,
        risk: legacy.totalConstructionCost + legacy.overheadAmount,
        profit: legacy.totalConstructionCost + legacy.overheadAmount + legacy.riskAmount,
        discount: legacy.totalConstructionCost + legacy.overheadAmount + legacy.riskAmount + legacy.profitAmount,
        fluctuation: 0,
    };
    const amounts = {
        overhead: legacy.overheadAmount, risk: legacy.riskAmount, profit: legacy.profitAmount,
        discount: -legacy.discountAmount, fluctuation: 0,
    };
    return {
        calculationVersion: "legacy-v1", basis: "legacy_baseline", unit: "GBP_pence",
        adjustments: input.adjustments.map((entry) => ({
            id: entry.id, basePence: pence(running[entry.kind]), amountPence: pence(amounts[entry.kind]),
            subtotalPence: pence(running[entry.kind] + amounts[entry.kind]),
        })),
        contractSumExVatPence: pence(computeContractSumValue(estimate, lines)),
    };
}
