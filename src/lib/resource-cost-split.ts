/**
 * D174 unused pure per-line mapping API: intentional unmapped-import baseline.
 * Source imports currently have no cost components. No percentages, cost
 * buckets or labour hours are guessed; this baseline does not apply mappings.
 */
import type { EstimateLineComponent } from "@/app/dashboard/projects/costs/types";

export type CostBucket = "labour" | "plant" | "material" | "subcontract";
export type SplitBasis = "per_bill_unit" | "whole_job";
export type SourcePriceMeaning = "cost_build_up" | "cost_allowance" | "fixed_client_sell" | "face_value" | "UNKNOWN";

export interface SplitComponent {
    id: string;
    componentType: EstimateLineComponent["component_type"];
    bucket: CostBucket | null;
    amountPence: number | null;
    amountBasis: SplitBasis;
    sourceRef?: string;
}

export interface ResourceCostSplitInput {
    lineId: string;
    billQuantity: number | null;
    /** Original whole-line amount, never silently interpreted as internal cost. */
    sourcePrice: { amountPence: number | null; meaning: SourcePriceMeaning };
    components: readonly SplitComponent[];
    /** A missing bucket is not zero unless the contractor explicitly confirms absence. */
    confirmedAbsentBuckets: readonly CostBucket[];
    /** Explicit own-labour effort, not inferred from any cost/rate split. */
    labourHours: { hours: number | null; basis: SplitBasis };
}

export interface ResourceCostSplitResult {
    basis: "unmapped_import_baseline" | "confirmed_split";
    status: "not_split" | "partial" | "complete";
    lineId: string;
    sourcePrice: ResourceCostSplitInput["sourcePrice"];
    clientSellPence: number | null;
    confirmedAllowanceCostPence: number | null;
    knownCostsPence: Record<CostBucket, number>;
    completeSplitCostPence: number | null;
    knownLabourHours: number;
    totalLabourHours: number | null;
    allocations: { id: string; componentType: SplitComponent["componentType"]; bucket: CostBucket | null; costPence: number | null; sourceRef?: string }[];
    unallocatedComponentIds: string[];
    warnings: string[];
}

/** Deliberate numerical RED baseline; zeros below describe an empty known ledger, not complete costs. */
export function mapResourceCostSplit(input: ResourceCostSplitInput): ResourceCostSplitResult {
    return {
        basis: "unmapped_import_baseline", status: "not_split", lineId: input.lineId,
        sourcePrice: { ...input.sourcePrice },
        clientSellPence: input.sourcePrice.meaning === "fixed_client_sell" ? input.sourcePrice.amountPence : null,
        confirmedAllowanceCostPence: input.sourcePrice.meaning === "cost_allowance" ? input.sourcePrice.amountPence : null,
        knownCostsPence: { labour: 0, plant: 0, material: 0, subcontract: 0 },
        completeSplitCostPence: null, knownLabourHours: 0, totalLabourHours: null,
        allocations: [], unallocatedComponentIds: input.components.map((component) => component.id), warnings: ["not_split"],
    };
}
