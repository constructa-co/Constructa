/**
 * D283 per-line internal review mapper, reused from351. No percentages, buckets or
 * labour hours are guessed. This does not apply or persist import mappings or drive scheduling.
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
    /** Contractor-confirmed basis: an already extended line amount must use whole_job. */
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
    costAuthority?: "components" | "source_allowance";
}

export interface ResourceCostSplitResult {
    basis: "confirmed_split";
    status: "not_split" | "partial" | "complete";
    lineId: string;
    sourcePrice: ResourceCostSplitInput["sourcePrice"];
    clientSellPence: number | null;
    confirmedAllowanceCostPence: number | null;
    costAuthority: "components" | "source_allowance" | null;
    selectedCostPence: number | null;
    knownCostsPence: Record<CostBucket, number>;
    completeSplitCostPence: number | null;
    /** Known-ledger subtotal only; NEVER use for duration without non-null totalLabourHours. */
    knownLabourHours: number;
    totalLabourHours: number | null;
    allocations: { id: string; componentType: SplitComponent["componentType"]; bucket: CostBucket | null; costPence: number | null; sourceRef?: string }[];
    unallocatedComponentIds: string[];
    warnings: string[];
}

const BUCKETS: readonly CostBucket[] = ["labour", "plant", "material", "subcontract"];
const TYPES = ["labour", "plant", "material", "consumable", "temp_works", "subcontract", "consultancy"];
const MEANINGS = ["cost_build_up", "cost_allowance", "fixed_client_sell", "face_value", "UNKNOWN"];
const MAX = BigInt(Number.MAX_SAFE_INTEGER);
const ZERO = BigInt(0);

function record(value: unknown): value is Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === null || prototype === Object.prototype;
}

function fields(value: object, required: string[], allowed = required): void {
    if (required.some((key) => !Object.prototype.hasOwnProperty.call(value, key)) || Object.keys(value).some((key) => !allowed.includes(key))) throw new TypeError("Use explicit split fields only.");
}

function id(value: unknown): value is string {
    return typeof value === "string" && value.length > 0 && value.trim() === value;
}

function pence(value: number): number {
    if (!Number.isSafeInteger(value)) throw new RangeError("Costs must be safe integer GBP pence.");
    return value === 0 ? 0 : value;
}

function checked(value: bigint): number {
    if (value > MAX || value < -MAX) throw new RangeError("Calculated costs exceed the safe pence range.");
    return Number(value);
}

/** Exact decimal parts of a finite nonnegative number; no new precision guesses. */
function parts(value: number): { coefficient: bigint; scale: number } {
    if (!Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) throw new RangeError("Quantity/hours must be finite nonnegative numbers in range.");
    const [mantissa, exponent = "0"] = value.toString().split("e");
    const [whole, fraction = ""] = mantissa.split(".");
    const scale = fraction.length - Number(exponent);
    const coefficient = BigInt(whole + fraction);
    return scale < 0 ? { coefficient: coefficient * BigInt(10) ** BigInt(-scale), scale: 0 } : { coefficient, scale };
}

function basis(value: unknown): asserts value is SplitBasis {
    if (value !== "per_bill_unit" && value !== "whole_job") throw new TypeError("Confirm per_bill_unit or whole_job basis.");
}

function scaledCost(amount: number | null, unitBasis: SplitBasis, quantity: number | null): number | null {
    if (amount === null || (unitBasis === "per_bill_unit" && quantity === null)) return null;
    if (unitBasis === "whole_job") return pence(amount);
    const q = parts(quantity!);
    const numerator = BigInt(amount) * q.coefficient;
    const denominator = BigInt(10) ** BigInt(q.scale);
    const absolute = numerator < ZERO ? -numerator : numerator;
    const rounded = (absolute + denominator / BigInt(2)) / denominator;
    return checked(numerator < ZERO ? -rounded : rounded);
}

function scaledHours(hours: number | null, unitBasis: SplitBasis, quantity: number | null): number | null {
    if (hours === null || (unitBasis === "per_bill_unit" && quantity === null)) return null;
    if (unitBasis === "whole_job") return hours === 0 ? 0 : hours;
    const h = parts(hours), q = parts(quantity!);
    const coefficient = h.coefficient * q.coefficient, scale = h.scale + q.scale;
    if (coefficient > MAX * BigInt(10) ** BigInt(scale)) throw new RangeError("Labour hours exceed the safe range.");
    const result = Number(`${coefficient}e-${scale}`);
    if (!Number.isFinite(result) || (coefficient > ZERO && result === 0)) throw new RangeError("Positive labour hours cannot be represented safely.");
    return result;
}

export function mapResourceCostSplit(input: ResourceCostSplitInput): ResourceCostSplitResult {
    if (!record(input)) throw new TypeError("A split must be a plain record.");
    fields(input, ["lineId", "billQuantity", "sourcePrice", "components", "confirmedAbsentBuckets", "labourHours"], ["lineId", "billQuantity", "sourcePrice", "components", "confirmedAbsentBuckets", "labourHours", "costAuthority"]);
    if (!id(input.lineId) || !record(input.sourcePrice) || !record(input.labourHours) || !Array.isArray(input.components) || !Array.isArray(input.confirmedAbsentBuckets)) throw new TypeError("Supply explicit line, source, components, absent buckets and hours.");
    fields(input.sourcePrice, ["amountPence", "meaning"]); fields(input.labourHours, ["hours", "basis"]);
    if (!MEANINGS.includes(input.sourcePrice.meaning)) throw new TypeError("Confirm source price meaning; do not infer cost from a selling price.");
    if (input.billQuantity !== null) parts(input.billQuantity);
    if (input.sourcePrice.amountPence !== null) pence(input.sourcePrice.amountPence);
    if (input.labourHours.hours !== null) parts(input.labourHours.hours);
    basis(input.labourHours.basis);
    if (input.costAuthority !== undefined && !Object.prototype.hasOwnProperty.call(input, "costAuthority")) throw new TypeError("Cost authority must be an own field.");
    if (input.costAuthority !== undefined && input.costAuthority !== "components" && input.costAuthority !== "source_allowance") throw new TypeError("Choose components or source_allowance cost authority.");
    if (input.costAuthority === "source_allowance" && input.sourcePrice.meaning !== "cost_allowance") throw new TypeError("Only a confirmed cost allowance can be a source cost authority.");
    const absent = new Set(input.confirmedAbsentBuckets);
    if (absent.size !== input.confirmedAbsentBuckets.length || [...absent].some((bucket) => !BUCKETS.includes(bucket))) throw new TypeError("Absent buckets must be explicit, supported and unique.");
    const knownCostsPence = { labour: 0, plant: 0, material: 0, subcontract: 0 };
    const seen = new Set<string>(), covered = new Set<CostBucket>(absent), sourceRefs = new Set<string>();
    const warnings = new Set<string>();
    const allocations: ResourceCostSplitResult["allocations"] = [];
    const unallocatedComponentIds: string[] = [];
    for (const component of input.components as readonly SplitComponent[]) {
        if (!record(component)) throw new TypeError("Components must be plain records.");
        fields(component, ["id", "componentType", "bucket", "amountPence", "amountBasis"], ["id", "componentType", "bucket", "amountPence", "amountBasis", "sourceRef"]);
        if (!id(component.id) || seen.has(component.id) || !TYPES.includes(component.componentType)) throw new TypeError("Component IDs must be unique and types supported.");
        seen.add(component.id); basis(component.amountBasis);
        if (component.amountPence !== null) pence(component.amountPence);
        if (component.bucket !== null && !BUCKETS.includes(component.bucket)) throw new TypeError("Choose a supported bucket or leave it unallocated.");
        if (component.bucket !== null && absent.has(component.bucket)) throw new TypeError("A bucket cannot be both absent and mapped.");
        if (BUCKETS.includes(component.componentType as CostBucket) && component.bucket !== null && component.bucket !== component.componentType) throw new TypeError("Canonical component types must retain their cost bucket.");
        if (component.sourceRef !== undefined) {
            if (!Object.prototype.hasOwnProperty.call(component, "sourceRef") || !id(component.sourceRef)) throw new TypeError("A source reference must be a nonblank explicit identity.");
            if (sourceRefs.has(component.sourceRef)) warnings.add("source_reference_overlap_review");
            sourceRefs.add(component.sourceRef);
        }
        const costPence = scaledCost(component.amountPence, component.amountBasis, input.billQuantity);
        allocations.push({ id: component.id, componentType: component.componentType, bucket: component.bucket, costPence, ...(component.sourceRef === undefined ? {} : { sourceRef: component.sourceRef }) });
        if (component.bucket === null) { unallocatedComponentIds.push(component.id); warnings.add("unallocated_component"); }
        else {
            covered.add(component.bucket);
            if (costPence === null) warnings.add("component_cost_unknown");
            else knownCostsPence[component.bucket] = checked(BigInt(knownCostsPence[component.bucket]) + BigInt(costPence));
        }
    }
    const hasMapping = input.components.length > 0 || absent.size > 0;
    if (!hasMapping) warnings.add("not_split");
    if (covered.size < BUCKETS.length) warnings.add("bucket_not_confirmed");
    const costComplete = covered.size === BUCKETS.length && unallocatedComponentIds.length === 0 && !warnings.has("component_cost_unknown");
    const completeSplitCostPence = costComplete ? checked(Object.values(knownCostsPence).reduce((sum, value) => sum + BigInt(value), ZERO)) : null;
    const totalLabourHours = scaledHours(input.labourHours.hours, input.labourHours.basis, input.billQuantity);
    if (totalLabourHours === null) warnings.add("labour_hours_unknown");
    if (input.sourcePrice.meaning === "UNKNOWN") warnings.add("source_price_meaning_unknown");
    const allowance = input.sourcePrice.meaning === "cost_allowance" ? input.sourcePrice.amountPence : null;
    const ambiguous = input.sourcePrice.meaning === "cost_allowance" && hasMapping && input.costAuthority === undefined;
    if (ambiguous) warnings.add("cost_authority_required");
    const costAuthority = ambiguous ? null : input.costAuthority ?? (input.sourcePrice.meaning === "cost_allowance" ? "source_allowance" : hasMapping ? "components" : null);
    const selectedCostPence = costAuthority === "source_allowance" ? allowance : costAuthority === "components" ? completeSplitCostPence : null;
    if (allowance !== null && completeSplitCostPence !== null && allowance !== completeSplitCostPence) warnings.add("allowance_differs_from_components");
    if (input.sourcePrice.meaning === "cost_build_up" && input.sourcePrice.amountPence !== null && completeSplitCostPence !== null && input.sourcePrice.amountPence !== completeSplitCostPence) warnings.add("source_cost_differs_from_components");
    const missingSource = ["fixed_client_sell", "cost_allowance", "face_value"].includes(input.sourcePrice.meaning) && input.sourcePrice.amountPence === null;
    if (missingSource) warnings.add("source_amount_unknown");
    return {
        basis: "confirmed_split", status: !hasMapping ? "not_split" : costComplete && totalLabourHours !== null && !ambiguous && !missingSource && input.sourcePrice.meaning !== "UNKNOWN" ? "complete" : "partial", lineId: input.lineId,
        sourcePrice: { ...input.sourcePrice },
        clientSellPence: input.sourcePrice.meaning === "fixed_client_sell" ? input.sourcePrice.amountPence : null,
        confirmedAllowanceCostPence: allowance, costAuthority, selectedCostPence,
        knownCostsPence, completeSplitCostPence, knownLabourHours: totalLabourHours ?? 0, totalLabourHours,
        allocations, unallocatedComponentIds, warnings: [...warnings],
    };
}
