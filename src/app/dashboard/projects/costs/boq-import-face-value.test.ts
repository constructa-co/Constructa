import { beforeEach, describe, expect, it, vi } from "vitest";
import { computeContractSum } from "@/lib/financial";
import { buildProposalPublicationSnapshot } from "@/lib/proposal-publication";
import { buildProposalDocument } from "@/lib/proposal-document";
import { minimalInput } from "@/lib/__fixtures__/proposal";
import { createBoQEstimateAction, type ParsedClientBoQ } from "./boq-import-action";

const mocks = vi.hoisted(() => ({
    requireEditableProjectAccess: vi.fn(),
    requireLaunchCapability: vi.fn(),
}));

vi.mock("@/lib/supabase/project-resource-access", () => ({
    requireEditableProjectAccess: mocks.requireEditableProjectAccess,
}));
vi.mock("@/lib/launch-profile", () => ({
    requireLaunchCapability: mocks.requireLaunchCapability,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";

/**
 * Records what the import writes; every write succeeds. An awaited
 * estimate_lines insert answers with one saved row id per inserted line, as
 * PostgREST does for `.insert(rows).select("id")`; other awaited writes
 * return no rows.
 */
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

const row = { client_ref: "", unit: "item" };

/** £10,000 of measured work, a £5,000 provisional sum, a £2,000 PC sum and a priced attendance item. */
const boq: ParsedClientBoQ = {
    rate_basis: "cost", filename: "synthetic-client-bill.xlsx",
    sections: ["Groundworks", "Kitchen"],
    totalLines: 4,
    lines: [
        { ...row, client_ref: "1.1", section: "Groundworks", description: "Excavate and cart away", quantity: 100, unit: "m3", unit_rate: 80, line_total: 8000 },
        { ...row, client_ref: "1.2", section: "Groundworks", description: "Provisional sum for unforeseen ground conditions", quantity: null, unit_rate: 0, line_total: 5000 },
        { ...row, client_ref: "2.1", section: "Kitchen", description: "PC sum for supply of kitchen units", quantity: null, unit_rate: 0, line_total: 2000 },
        { ...row, client_ref: "2.2", section: "Kitchen", description: "General attendance on the above PC sum", quantity: 1, unit_rate: 2000, line_total: 2000 },
    ],
};

describe("client BoQ import keeps worded allowances at face value through to the proposal", () => {
    let db: ReturnType<typeof recordingDb>;
    beforeEach(() => {
        db = recordingDb();
        mocks.requireLaunchCapability.mockReset().mockImplementation(() => {});
        mocks.requireEditableProjectAccess.mockReset().mockResolvedValue({ supabase: db.client });
    });

    it("stores provisional and PC sum rows with their face-value type and everything else as general", async () => {
        const result = await createBoQEstimateAction(PROJECT_ID, boq);
        expect(result).toMatchObject({ success: true, estimateId: "estimate-1" });
        expect(db.lines.map((line) => [line.client_ref, line.line_type, line.line_total])).toEqual([
            ["1.1", "general", 8000],
            ["1.2", "provisional_sum", 5000],
            ["2.1", "pc_sum", 2000],
            ["2.2", "general", 2000],
        ]);
        // The import's own mark-up defaults are what the proposal applies to the work.
        expect(db.estimates[0]).toMatchObject({ overhead_pct: 10, profit_pct: 15, risk_pct: 0, prelims_pct: 0, is_client_boq: true });
    });

    it("uses a bill section titled as provisional sums for rows that do not word it themselves", async () => {
        const result = await createBoQEstimateAction(PROJECT_ID, {
            rate_basis: "cost", filename: "sections.xlsx",
            sections: ["Bill 5 - Provisional Sums"],
            totalLines: 2,
            lines: [
                { ...row, client_ref: "5.1", section: "Bill 5 - Provisional Sums", description: "Statutory undertaker connection charges", quantity: null, unit_rate: 0, line_total: 3000 },
                { ...row, client_ref: "5.2", section: "Bill 5 - Provisional Sums", description: "General attendance on the above", quantity: 1, unit_rate: 300, line_total: 300 },
            ],
        });
        expect(result.success).toBe(true);
        expect(db.lines.map((line) => line.line_type)).toEqual(["provisional_sum", "general"]);
    });

    it("imports rows that only refer to an allowance as the contractor's priced work", async () => {
        const result = await createBoQEstimateAction(PROJECT_ID, {
            rate_basis: "cost", filename: "references.xlsx",
            sections: ["Sanitaryware"],
            totalLines: 2,
            lines: [
                { ...row, client_ref: "3.1", section: "Sanitaryware", description: "Installation of sanitaryware supplied under a PC sum", quantity: 4, unit: "nr", unit_rate: 150, line_total: 600 },
                { ...row, client_ref: "3.2", section: "Sanitaryware", description: "Contractor fee on provisional sum", quantity: 1, unit_rate: 250, line_total: 250 },
            ],
        });
        expect(result.success).toBe(true);
        expect(db.lines.map((line) => line.line_type)).toEqual(["general", "general"]);
    });

    it("prices the imported estimate with the allowances unmarked and publishes them in their own blocks", async () => {
        await createBoQEstimateAction(PROJECT_ID, boq);
        const imported = db.estimates[0];
        const estimate = {
            id: "estimate-1",
            overhead_pct: imported.overhead_pct as number,
            profit_pct: imported.profit_pct as number,
            risk_pct: imported.risk_pct as number,
            prelims_pct: imported.prelims_pct as number,
            discount_pct: 0,
            estimate_lines: db.lines.map((line, index) => ({
                id: `line-${index + 1}`,
                trade_section: line.trade_section as string,
                description: line.description as string,
                quantity: line.quantity as number,
                unit: line.unit as string,
                unit_rate: line.unit_rate as number,
                line_total: line.line_total as number,
                line_type: line.line_type as string,
            })),
        };

        // Work £10,000 × 1.10 × 1.15 = £12,650, plus £5,000 + £2,000 at face value.
        const breakdown = computeContractSum(estimate, estimate.estimate_lines);
        expect(breakdown.faceValueTotal).toBe(7000);
        expect(breakdown.contractSum).toBeCloseTo(19650, 2);
        // Before this change every row imported as general: £17,000 × 1.265 = £21,505.
        const allGeneral = estimate.estimate_lines.map((line) => ({ ...line, line_type: "general" }));
        expect(computeContractSum(estimate, allGeneral).contractSum).toBeCloseTo(21505, 2);

        const input = minimalInput();
        const snapshot = buildProposalPublicationSnapshot({ ...input, estimate });
        expect(snapshot.commercial.contract_sum_ex_vat).toBeCloseTo(19650, 2);
        const allowances = snapshot.commercial.fee_items.filter((item) => item.line_type);
        expect(allowances.map((item) => [item.description, item.line_type, item.amount_ex_vat])).toEqual([
            ["Provisional sum for unforeseen ground conditions", "provisional_sum", 5000],
            ["PC sum for supply of kitchen units", "pc_sum", 2000],
        ]);
        // The attendance item is the contractor's priced work and keeps its mark-up.
        expect(snapshot.commercial.fee_items.find((item) => item.description === "General attendance on the above PC sum")?.amount_ex_vat).toBe(2530);

        const price = buildProposalDocument(snapshot).sections.find((section) => section.id === "price");
        const priceBlock = price?.blocks.find((block) => block.type === "price");
        expect(priceBlock && "groups" in priceBlock ? priceBlock.groups.map((group) => group.title) : []).toEqual(
            expect.arrayContaining(["Provisional sums", "Prime cost sums"]),
        );
        expect(price?.blocks).toContainEqual({
            type: "paragraphs",
            paragraphs: ["Prime cost and provisional sum allowances are included at face value. No overhead, risk, profit or discount adjustment is applied to them."],
        });
    });
});
