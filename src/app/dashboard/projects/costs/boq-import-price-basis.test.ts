import { beforeEach, describe, expect, it, vi } from "vitest";
import { computeContractSum } from "@/lib/financial";
import { createBoQEstimateAction, type ParsedClientBoQ } from "./boq-import-action";
const mocks = vi.hoisted(() => ({ requireEditableProjectAccess: vi.fn(), requireLaunchCapability: vi.fn() }));
vi.mock("@/lib/supabase/project-resource-access", () => ({ requireEditableProjectAccess: mocks.requireEditableProjectAccess }));
vi.mock("@/lib/launch-profile", () => ({ requireLaunchCapability: mocks.requireLaunchCapability }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const PROJECT = "11111111-1111-4111-8111-111111111111";
function recordingDb() {
    const estimates: Record<string, unknown>[] = [];
    const lines: Record<string, unknown>[] = [];
    const from = (table: string) => {
        let savedIds: { id: string }[] | null = null;
        const builder: Record<string, unknown> = {
            insert: (rows: unknown) => {
                if (table === "estimates") estimates.push(rows as Record<string, unknown>);
                if (table === "estimate_lines") {
                    const inserted = rows as Record<string, unknown>[];
                    savedIds = inserted.map((_, index) => ({ id: `saved-line-${lines.length + index + 1}` }));
                    lines.push(...inserted);
                }
                return builder;
            },
            update: () => builder,
            select: () => builder,
            eq: () => builder,
            neq: () => builder,
            single: async () => ({ data: table === "estimates" ? { id: "estimate-1" } : { status: "Estimating" }, error: null }),
            then: (resolve: (v: unknown) => unknown) => Promise.resolve(resolve({ data: savedIds, error: null })),
        };
        return builder;
    };
    return { client: { from }, estimates, lines };
}

function bill(count: number, rateBasis?: string): ParsedClientBoQ {
    const lines = Array.from({ length: count }, (_, i) => {
        const rate = count === 55 ? (i === 54 ? 150000 : 25000) : 1000;
        return { client_ref: `REF-${i + 1}`, section: "Synthetic works", description: `Work item ${i + 1}`, quantity: 1, unit: "item", unit_rate: rate, line_total: rate };
    });
    // Cast models an untrusted posted payload; runtime validation must reject unsupported or missing choices.
    return { filename: "synthetic.xlsx", sections: ["Synthetic works"], totalLines: count, lines, rate_basis: rateBasis } as unknown as ParsedClientBoQ;
}
for (const count of [12, 55]) describe(`${count === 12 ? "domestic" : "Shoreline-shaped"} import basis`, () => {
    let db: ReturnType<typeof recordingDb>;
    beforeEach(() => {
        db = recordingDb();
        mocks.requireEditableProjectAccess.mockReset().mockResolvedValue({ supabase: db.client });
        mocks.requireLaunchCapability.mockReset().mockImplementation(() => {});
    });
    it("does not mark up explicitly declared sell rates again", async () => {
        const input = bill(count, "sell");
        const before = structuredClone(input);
        expect(await createBoQEstimateAction(PROJECT, input)).toMatchObject({ success: true, importedLines: count });
        expect(db.estimates[0]).toMatchObject({ overhead_pct: 0, profit_pct: 0, risk_pct: 0, prelims_pct: 0 });
        expect(db.lines.map(l => [l.client_ref, l.quantity, l.unit_rate, l.line_total])).toEqual(input.lines.map(l => [l.client_ref, l.quantity, l.unit_rate, l.line_total]));
        const settings = db.estimates[0] as unknown as Parameters<typeof computeContractSum>[0];
        expect(computeContractSum(settings, db.lines as unknown as Parameters<typeof computeContractSum>[1]).contractSum).toBe(count === 55 ? 1500000 : 12000);
        expect(input).toEqual(before);
    });
    it("retains the existing cost-rate percentages when the contractor chooses cost", async () => {
        expect(await createBoQEstimateAction(PROJECT, bill(count, "cost"))).toMatchObject({ success: true });
        expect(db.estimates[0]).toMatchObject({ overhead_pct: 10, profit_pct: 15, risk_pct: 0, prelims_pct: 0 });
        const settings = db.estimates[0] as unknown as Parameters<typeof computeContractSum>[0];
        expect(computeContractSum(settings, db.lines as unknown as Parameters<typeof computeContractSum>[1]).contractSum).toBe(count === 55 ? 1897500 : 15180);
    });
    for (const basis of [undefined, "unknown", "unexpected"]) it(`refuses ${String(basis)} basis before creating any estimate or line`, async () => {
        expect(await createBoQEstimateAction(PROJECT, bill(count, basis))).toMatchObject({ success: false });
        expect(mocks.requireEditableProjectAccess).not.toHaveBeenCalled();
        expect(db.estimates).toEqual([]);
        expect(db.lines).toEqual([]);
    });
});
