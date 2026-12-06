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
