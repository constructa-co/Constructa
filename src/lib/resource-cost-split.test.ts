import { describe, expect, it } from "vitest";
import { mapResourceCostSplit, type ResourceCostSplitInput } from "./resource-cost-split";

describe("D174 per-line confirmed resource splits — synthetic data only", () => {
    it("maps a domestic 12-line job without treating its client selling prices as costs", () => {
        const results = Array.from({ length: 12 }, (_, index) => mapResourceCostSplit({
            lineId: `D-${index + 1}`, billQuantity: 1,
            sourcePrice: { meaning: "fixed_client_sell", amountPence: 15_000 },
            components: [
                { id: "l", componentType: "labour", bucket: "labour", amountPence: 5000, amountBasis: "whole_job" },
                { id: "m", componentType: "material", bucket: "material", amountPence: 3000, amountBasis: "whole_job" },
                { id: "s", componentType: "subcontract", bucket: "subcontract", amountPence: 2000, amountBasis: "whole_job", sourceRef: "SYNTH-quote" },
            ],
            confirmedAbsentBuckets: ["plant"], labourHours: { hours: 4, basis: "whole_job" },
        }));
        expect(results.reduce((sum, row) => sum + row.knownCostsPence.labour, 0)).toBe(60_000);
        expect(results.reduce((sum, row) => sum + row.knownLabourHours, 0)).toBe(48);
        expect(results.every((row) => row.completeSplitCostPence === 10_000 && row.clientSellPence === 15_000)).toBe(true);
    });

    it("maps 55 commercial-shaped lines with per-unit and whole-job costs/hours scaled exactly once", () => {
        const results = Array.from({ length: 55 }, (_, index) => mapResourceCostSplit({
            lineId: `C-${index + 1}`, billQuantity: 2,
            sourcePrice: { meaning: "fixed_client_sell", amountPence: 8000 },
            components: [
                { id: "l", componentType: "labour", bucket: "labour", amountPence: 1000, amountBasis: "per_bill_unit" },
                { id: "p", componentType: "plant", bucket: "plant", amountPence: 200, amountBasis: "per_bill_unit" },
                { id: "m", componentType: "material", bucket: "material", amountPence: 500, amountBasis: "per_bill_unit" },
                { id: "s", componentType: "subcontract", bucket: "subcontract", amountPence: 300, amountBasis: "whole_job" },
            ],
            confirmedAbsentBuckets: [], labourHours: { hours: 4, basis: "per_bill_unit" },
        }));
        expect(results.reduce((sum, row) => sum + row.knownCostsPence.labour, 0)).toBe(110_000);
        expect(results.reduce((sum, row) => sum + row.knownLabourHours, 0)).toBe(440);
        expect(results.every((row) => row.completeSplitCostPence === 3700 && row.clientSellPence === 8000)).toBe(true);
    });

    it("keeps an unmapped amount unknown and a confirmed cost allowance distinct from selling price", () => {
        const input: ResourceCostSplitInput = {
            lineId: "unmapped", billQuantity: 2, sourcePrice: { meaning: "UNKNOWN", amountPence: 50_000 },
            components: [], confirmedAbsentBuckets: [], labourHours: { hours: null, basis: "whole_job" },
        };
        expect(mapResourceCostSplit(input)).toMatchObject({ status: "not_split", completeSplitCostPence: null, totalLabourHours: null, clientSellPence: null, confirmedAllowanceCostPence: null });
        expect(mapResourceCostSplit({ ...input, sourcePrice: { meaning: "cost_allowance", amountPence: 50_000 } })).toMatchObject({ confirmedAllowanceCostPence: 50_000, clientSellPence: null, completeSplitCostPence: null });
    });
});

function confirmed(overrides: Partial<ResourceCostSplitInput> = {}): ResourceCostSplitInput {
    return {
        lineId: "explicit", billQuantity: 2,
        sourcePrice: { meaning: "cost_build_up", amountPence: null },
        components: [
            { id: "l", componentType: "labour", bucket: "labour", amountPence: 1000, amountBasis: "per_bill_unit" },
            { id: "m", componentType: "material", bucket: "material", amountPence: 500, amountBasis: "per_bill_unit" },
        ],
        confirmedAbsentBuckets: ["plant", "subcontract"], labourHours: { hours: 4, basis: "per_bill_unit" }, ...overrides,
    };
}

describe("explicit mapping boundaries", () => {
    it("reconciles a stated source cost without changing either amount or confusing sell with cost", () => {
        const result = mapResourceCostSplit(confirmed({ sourcePrice: { meaning: "cost_build_up", amountPence: 9000 } }));
        expect(result).toMatchObject({ completeSplitCostPence: 3000, sourcePrice: { amountPence: 9000 }, selectedCostPence: 3000 });
        expect(result.warnings).toContain("source_cost_differs_from_components");
        const sell = mapResourceCostSplit(confirmed({ sourcePrice: { meaning: "fixed_client_sell", amountPence: 9000 } }));
        expect(sell.clientSellPence).toBe(9000);
        expect(sell.warnings).not.toContain("source_cost_differs_from_components");
        const unknown = mapResourceCostSplit(confirmed({ sourcePrice: { meaning: "UNKNOWN", amountPence: 9000 } }));
        expect(unknown).toMatchObject({ status: "partial", clientSellPence: null, selectedCostPence: 3000 });
        expect(unknown.warnings).toContain("source_price_meaning_unknown");
    });

    it("requires a cost authority for allowance plus components and never adds both", () => {
        const input = confirmed({ sourcePrice: { meaning: "cost_allowance", amountPence: 5000 } });
        expect(mapResourceCostSplit(input)).toMatchObject({ status: "partial", selectedCostPence: null, confirmedAllowanceCostPence: 5000, completeSplitCostPence: 3000 });
        expect(mapResourceCostSplit({ ...input, costAuthority: "components" }).selectedCostPence).toBe(3000);
        expect(mapResourceCostSplit({ ...input, costAuthority: "source_allowance" }).selectedCostPence).toBe(5000);
        expect(() => mapResourceCostSplit(confirmed({ costAuthority: "source_allowance" }))).toThrow();
    });

    it("keeps missing costs and effort unknown while explicit absence can establish zero", () => {
        const input = confirmed();
        expect(mapResourceCostSplit({ ...input, components: [{ ...input.components[0], amountPence: null }, input.components[1]] })).toMatchObject({ status: "partial", completeSplitCostPence: null, totalLabourHours: 8 });
        expect(mapResourceCostSplit(confirmed({ components: [], confirmedAbsentBuckets: ["labour", "plant", "material", "subcontract"], labourHours: { hours: 0, basis: "whole_job" } }))).toMatchObject({ status: "complete", completeSplitCostPence: 0, totalLabourHours: 0 });
        expect(mapResourceCostSplit(confirmed({ labourHours: { hours: null, basis: "whole_job" } })).totalLabourHours).toBeNull();
    });

    it("does not guess quantity and still accepts independent whole-job amounts", () => {
        expect(mapResourceCostSplit(confirmed({ billQuantity: null }))).toMatchObject({ completeSplitCostPence: null, totalLabourHours: null });
        const input = confirmed();
        expect(mapResourceCostSplit({ ...input, billQuantity: null, components: input.components.map((row) => ({ ...row, amountBasis: "whole_job" })), labourHours: { hours: 4, basis: "whole_job" } })).toMatchObject({ completeSplitCostPence: 1500, totalLabourHours: 4 });
    });

    it("retains all extra resource types and requires explicit buckets", () => {
        for (const componentType of ["consumable", "temp_works", "consultancy"] as const) {
            const input = confirmed();
            const extra = { id: "extra", componentType, bucket: null, amountPence: 100, amountBasis: "whole_job" as const };
            expect(mapResourceCostSplit({ ...input, components: [...input.components, extra] })).toMatchObject({ status: "partial", completeSplitCostPence: null, unallocatedComponentIds: ["extra"] });
            const mapped = mapResourceCostSplit({ ...input, components: [...input.components, { ...extra, bucket: "material" }] });
            expect(mapped.completeSplitCostPence).toBe(3100);
            expect(mapped.allocations[2].componentType).toBe(componentType);
        }
    });

    it("preserves identity and warns on shared quote provenance without numeric deduplication", () => {
        const input = confirmed();
        input.components = input.components.map((row) => ({ ...row, sourceRef: "MANUAL-Q/7" }));
        const before = JSON.stringify(input);
        const result = mapResourceCostSplit(input);
        expect(result.completeSplitCostPence).toBe(3000);
        expect(result.allocations.map((row) => row.sourceRef)).toEqual(["MANUAL-Q/7", "MANUAL-Q/7"]);
        expect(result.warnings).toContain("source_reference_overlap_review");
        expect(JSON.stringify(input)).toBe(before);
        expect(() => mapResourceCostSplit({ ...input, components: [input.components[0], input.components[0]] })).toThrow();
    });

    it("rounds signed fractional-unit cost once per component and keeps effort independent", () => {
        const input = confirmed();
        const result = mapResourceCostSplit({ ...input, billQuantity: 0.5, components: [{ ...input.components[0], amountPence: 1 }, { ...input.components[1], amountPence: -1 }], labourHours: { hours: 0.1, basis: "per_bill_unit" } });
        expect(result).toMatchObject({ knownCostsPence: { labour: 1, material: -1 }, completeSplitCostPence: 0, totalLabourHours: 0.05 });
    });

    it("rejects contradictory, unsupported, inherited and incomplete records", () => {
        const input = confirmed();
        const invalid: unknown[] = [
            { ...input, confirmedAbsentBuckets: ["labour"] },
            { ...input, confirmedAbsentBuckets: ["plant", "plant"] },
            { ...input, components: [{ ...input.components[0], bucket: "material" }] },
            { ...input, components: [{ ...input.components[0], componentType: "unknown" }] },
            { ...input, components: [{ ...input.components[0], sourceRef: " " }] },
            { ...input, sourcePrice: { meaning: "guess", amountPence: 0 } },
            { ...input, billQuantity: "2" }, { ...input, billQuantity: undefined },
            { ...input, sourcePrice: Object.create({ meaning: "cost_build_up", amountPence: 0 }) },
            Object.create(input), { ...input, unexpected: true },
        ];
        for (const value of invalid) expect(() => mapResourceCostSplit(value as ResourceCostSplitInput)).toThrow();
    });

    it("rejects nonfinite, negative effort/quantity, unsafe amounts and arithmetic overflow", () => {
        const input = confirmed();
        const invalid: ResourceCostSplitInput[] = [
            { ...input, billQuantity: -1 }, { ...input, billQuantity: Infinity },
            { ...input, labourHours: { hours: NaN, basis: "whole_job" } },
            { ...input, labourHours: { hours: -1, basis: "whole_job" } },
            { ...input, billQuantity: Number.MIN_VALUE, labourHours: { hours: Number.MIN_VALUE, basis: "per_bill_unit" } },
            { ...input, components: [{ ...input.components[0], amountPence: Number.MAX_SAFE_INTEGER }] },
            { ...input, sourcePrice: { meaning: "cost_build_up", amountPence: Number.MAX_SAFE_INTEGER + 1 } },
            { ...input, billQuantity: 1, components: [{ ...input.components[0], amountPence: Number.MAX_SAFE_INTEGER }, { ...input.components[1], amountPence: 1 }] },
        ];
        for (const value of invalid) expect(() => mapResourceCostSplit(value)).toThrow();
    });
});


it("keeps unknown total hours and protected face value explicit for future consumers", () => {
    const result = mapResourceCostSplit(confirmed({
        sourcePrice: { meaning: "face_value", amountPence: 9000 },
        labourHours: { hours: null, basis: "whole_job" },
    }));
    expect(result).toMatchObject({
        status: "partial", knownLabourHours: 0, totalLabourHours: null,
        sourcePrice: { meaning: "face_value", amountPence: 9000 }, clientSellPence: null,
        selectedCostPence: 3000, completeSplitCostPence: 3000,
    });
    expect(result.warnings).toContain("labour_hours_unknown");
});
