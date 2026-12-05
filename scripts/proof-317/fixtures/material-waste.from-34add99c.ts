// D134 (Rob's decision 3, 29 Nov 2026): material wastage inside the rate
// build-up. A waste percentage is entered by the contractor on a MATERIAL
// resource only. It is blank by default (stored as 0), it adds a waste
// allowance to that material's cost, and the allowance reaches the line price
// only through the built-up rate the contractor applies. The measured line
// quantity and every non-material resource are unchanged. The allowance is an
// internal figure: no client document, export or publication carries it.
//
// The stored resource row keeps its base cost (quantity x rate, a generated
// column); the allowance is always derived from the stored percentage, so a
// reload never counts it twice.

import { roundMoney } from "@/lib/financial";

export const WASTE_PERCENTAGE_ERROR = "Enter waste as a percentage between 0 and 100, to no more than two decimal places.";

export type WasteResource = {
    component_type: string;
    quantity: number;
    unit_rate: number;
    waste_pct?: number | null;
};

/**
 * The same 0-100 percentage rule the estimate already uses, plus the stored
 * two-decimal precision: a value that storage would round is refused rather
 * than rounded.
 */
export function isWastePercentage(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100
        && Number(value.toFixed(2)) === value;
}

export function isMaterialResource(resource: Pick<WasteResource, "component_type">): boolean {
    return resource.component_type === "material";
}

/** Waste percentage that prices: material only; blank or missing is 0. */
export function resourceWastePct(resource: WasteResource): number {
    if (!isMaterialResource(resource)) return 0;
    const pct = resource.waste_pct;
    return typeof pct === "number" && Number.isFinite(pct) && pct > 0 ? pct : 0;
}

/** Quantity x rate: what the resource row stores, before any waste. */
export function resourceBaseCost(resource: WasteResource): number {
    return resource.quantity * resource.unit_rate;
}

/** The waste allowance in pounds (unrounded). Zero for every non-material resource. */
export function resourceWasteAllowance(resource: WasteResource): number {
    const pct = resourceWastePct(resource);
    return pct === 0 ? 0 : resourceBaseCost(resource) * pct / 100;
}

export function resourceCostWithWaste(resource: WasteResource): number {
    return resourceBaseCost(resource) + resourceWasteAllowance(resource);
}

/** Total of a build-up, with each material's waste added once. */
export function buildUpCost(resources: readonly WasteResource[]): number {
    return resources.reduce((sum, resource) => sum + resourceCostWithWaste(resource), 0);
}

/** Built-up rate per measured unit. The measured quantity is never changed by waste. */
export function buildUpRatePerUnit(resources: readonly WasteResource[], lineQuantity: number): number {
    return lineQuantity > 0 ? buildUpCost(resources) / lineQuantity : 0;
}

export type WasteReportLine = {
    id: string;
    description: string;
    trade_section: string;
    quantity: number;
    unit: string;
    unit_rate: number;
    pricing_mode?: string | null;
    estimate_line_components?: readonly (WasteResource & { id: string; description: string; unit: string })[] | null;
};

export type WasteReportRow = {
    lineId: string;
    lineDescription: string;
    tradeSection: string;
    resourceId: string;
    material: string;
    quantity: number;
    unit: string;
    unitRate: number;
    /** Pounds, rounded to the penny. */
    baseCost: number;
    wastePct: number;
    /** Pounds, rounded to the penny. */
    allowance: number;
};

export type WasteReportLineStatus = {
    lineId: string;
    lineDescription: string;
    /** Built-up rate including waste, rounded to the penny. */
    builtUpRate: number;
    /** The line's saved rate, rounded to the penny. */
    lineRate: number;
    /** True when the saved line rate already equals the built-up rate with waste. */
    inLinePrice: boolean;
};

export type WasteReport = {
    rows: WasteReportRow[];
    lines: WasteReportLineStatus[];
    /** Sum of the rounded rows shown, so the report adds up as printed. */
    baseMaterialTotal: number;
    wasteAllowanceTotal: number;
};

/**
 * Internal waste report: every material resource carrying a waste percentage,
 * its base cost and its allowance, and whether each line's saved rate already
 * includes it (waste prices only after Apply rate).
 */
export function buildWasteReport(lines: readonly WasteReportLine[]): WasteReport {
    const rows: WasteReportRow[] = [];
    const statuses: WasteReportLineStatus[] = [];
    for (const line of lines) {
        const resources = line.estimate_line_components ?? [];
        const wasted = resources.filter(resource => resourceWastePct(resource) > 0);
        if (wasted.length === 0) continue;
        for (const resource of wasted) {
            rows.push({
                lineId: line.id,
                lineDescription: line.description,
                tradeSection: line.trade_section,
                resourceId: resource.id,
                material: resource.description,
                quantity: resource.quantity,
                unit: resource.unit,
                unitRate: resource.unit_rate,
                baseCost: roundMoney(resourceBaseCost(resource)),
                wastePct: resourceWastePct(resource),
                allowance: roundMoney(resourceWasteAllowance(resource)),
            });
        }
        const builtUpRate = roundMoney(buildUpRatePerUnit(resources, line.quantity));
        const lineRate = roundMoney(line.unit_rate);
        statuses.push({ lineId: line.id, lineDescription: line.description, builtUpRate, lineRate, inLinePrice: builtUpRate === lineRate });
    }
    return {
        rows,
        lines: statuses,
        baseMaterialTotal: roundMoney(rows.reduce((sum, row) => sum + row.baseCost, 0)),
        wasteAllowanceTotal: roundMoney(rows.reduce((sum, row) => sum + row.allowance, 0)),
    };
}
