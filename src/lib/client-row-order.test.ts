import { describe, expect, it } from "vitest";
import { toEstimate } from "@/app/dashboard/projects/costs/estimate-mapping";
import { proposalEstimateFromRow } from "./proposal-publication";

describe("saved client bill row order", () => {
    for (const count of [12, 55]) {
        it(`${count} rows recover preview order from existing persisted ordinals, not references or database return order`, () => {
            const original = Array.from({ length: count }, (_, i) => ({ id: `line-${i}`, sort_order: i, client_ref: `Z-${count-i}`, description: `Work ${i}`, quantity: i + 1, unit: "m", line_total: (i+1)*3, unit_rate: 3 }));
            const returned = [...original].reverse();
            const row = { id: "estimate", is_client_boq: true, estimate_lines: returned };
            expect(toEstimate(row).estimate_lines.map(l => l.id)).toEqual(original.map(l => l.id));
            expect(proposalEstimateFromRow(row).estimate_lines.map(l => l.id)).toEqual(original.map(l => l.id));
            expect(returned).toEqual([...original].reverse());
            expect(toEstimate(row).estimate_lines.map(l => [l.client_ref,l.quantity,l.line_total])).toEqual(original.map(l => [l.client_ref,l.quantity,l.line_total]));
        });
    }
    it("does not invent order for legacy unranked rows", () => {
        const lines = [{ id:"b",sort_order:null },{id:"a"}];
        expect(toEstimate({estimate_lines:lines}).estimate_lines.map(l=>l.id)).toEqual(["b","a"]);
    });
});
