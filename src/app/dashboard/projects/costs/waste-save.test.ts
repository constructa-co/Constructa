import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EstimateLineComponent } from "./types";

// D134: waste % is saved through the existing owner/edit-lock resource
// actions, on material resources only, as a 0-100 percentage at stored
// precision, and only an exact stored acknowledgement is confirmed.

const mocks = vi.hoisted(() => ({ access: vi.fn(), editable: vi.fn(), from: vi.fn(), result: null as unknown, error: null as { message: string } | null, calls: [] as unknown[][] }));
vi.mock("@/lib/supabase/auth-utils", () => ({ getActiveOrganizationId: vi.fn(), requireAuth: vi.fn() }));
vi.mock("@/lib/supabase/project-resource-access", () => ({ requireEditableAccessForVerifiedProject: mocks.editable, requireEditableProjectAccess: vi.fn(), requireEstimateAccess: vi.fn(), requireEstimateComponentAccess: mocks.access, requireEstimateLineAccess: mocks.access }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("./estimate-total", () => ({ recalcEstimateTotal: vi.fn() }));
import { addComponentAction, updateComponentAction } from "./actions";

const row: EstimateLineComponent = { id: "resource", estimate_line_id: "line", component_type: "material", description: "Boards", quantity: 20, unit: "nr", unit_rate: 2, line_total: 40, manhours_per_unit: 0, total_manhours: 0, sort_order: 0, waste_pct: 10 };
beforeEach(() => {
    mocks.calls = []; mocks.result = row; mocks.error = null;
    mocks.from.mockReset().mockImplementation((table: string) => {
        expect(table).toBe("estimate_line_components");
        const query = {
            insert: (data: unknown) => { mocks.calls.push(["insert", data]); return query; },
            update: (data: unknown) => { mocks.calls.push(["update", data]); return query; },
            eq: (field: string, value: unknown) => { mocks.calls.push(["eq", field, value]); return query; },
            select: (fields: string) => { mocks.calls.push(["select", fields]); return query; },
            single: async () => ({ data: mocks.result, error: mocks.error }),
        };
        return query;
    });
    const access = { estimateId: "estimate", projectId: "project", lineId: "line", supabase: { from: mocks.from } };
    mocks.access.mockReset().mockResolvedValue(access);
    mocks.editable.mockReset().mockResolvedValue(access);
});

describe("D134 waste % save", () => {
    it("saves waste through the existing lock and filters, with no new query filter", async () => {
        await expect(updateComponentAction("resource", { waste_pct: 10 })).resolves.toEqual(row);
        expect(mocks.editable).toHaveBeenCalled();
        expect(mocks.calls).toEqual([["update", { waste_pct: 10 }], ["eq", "id", "resource"], ["eq", "estimate_line_id", "line"], ["select", "*"]]);
    });

    it.each([-1, 100.01, 7.125, Number.NaN, Number.POSITIVE_INFINITY])("refuses %s before any database request", async value => {
        await expect(updateComponentAction("resource", { waste_pct: value })).rejects.toThrow(/between 0 and 100/);
        expect(mocks.access).not.toHaveBeenCalled(); expect(mocks.from).not.toHaveBeenCalled();
    });

    it.each([
        { ...row, waste_pct: 9.99 },
        { ...row, component_type: "labour" },
        { ...row, waste_pct: undefined },
        { ...row, waste_pct: 150 },
    ])("does not confirm a stored row that differs from the requested waste: %j", async result => {
        mocks.result = result;
        await expect(updateComponentAction("resource", { waste_pct: 10 })).rejects.toThrow(/not confirmed.*may already/i);
    });

    it("leaves ordinary resource updates unchanged", async () => {
        await updateComponentAction("resource", { quantity: 21 });
        expect(mocks.calls).toEqual([["update", { quantity: 21 }], ["eq", "id", "resource"], ["eq", "estimate_line_id", "line"], ["select", "*"]]);
    });

    it("keeps the existing edit lock for a waste edit", async () => {
        mocks.editable.mockRejectedValueOnce(new Error("Estimate is locked"));
        await expect(updateComponentAction("resource", { waste_pct: 5 })).rejects.toThrow("Estimate is locked");
        expect(mocks.from).not.toHaveBeenCalled();
    });

    it("adds a library material with its stored waste, and refuses waste on a non-material resource", async () => {
        const material = { component_type: "material", description: "Boards", quantity: 20, unit: "nr", unit_rate: 2, manhours_per_unit: 0, sort_order: 0, waste_pct: 10 };
        await expect(addComponentAction("line", material)).resolves.toEqual(row);
        expect(mocks.calls[0]).toEqual(["insert", { estimate_line_id: "line", ...material }]);
        mocks.calls = [];
        await expect(addComponentAction("line", { ...material, component_type: "labour" })).resolves.toBeNull();
        await expect(addComponentAction("line", { ...material, waste_pct: 101 })).resolves.toBeNull();
        expect(mocks.calls).toEqual([]);
    });
});
