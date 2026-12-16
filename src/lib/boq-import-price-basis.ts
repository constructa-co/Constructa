/** Import-time choice only: not durable resource cost/sell provenance or a price lock. */
export const BOQ_IMPORT_RATE_BASES = ["cost", "sell"] as const;
export type BoQImportRateBasis = (typeof BOQ_IMPORT_RATE_BASES)[number];
export function isBoQImportRateBasis(value: unknown): value is BoQImportRateBasis {
    return value === "cost" || value === "sell";
}
export function boqImportMarkups(basis: BoQImportRateBasis) {
    return { overhead_pct: basis === "cost" ? 10 : 0, profit_pct: basis === "cost" ? 15 : 0, risk_pct: 0, prelims_pct: 0 };
}
