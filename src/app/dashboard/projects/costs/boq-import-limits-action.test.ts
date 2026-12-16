/**
 * D139 — createBoQEstimateAction failure boundaries (fake Supabase only).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBoQEstimateAction, type ClientBoQLine } from "./boq-import-action";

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

function line(overrides: Partial<ClientBoQLine> = {}): ClientBoQLine {
    return {
        client_ref: "1",
        section: "General",
        description: "Test line",
        quantity: 1,
        unit: "nr",
        unit_rate: 1,
        line_total: 1,
        ...overrides,
    };
}

type EstimateRow = { id: string; project_id: string; is_active: boolean };
type UpdateLogEntry = { table: string; values: Record<string, unknown>; filters: Record<string, unknown> };

/** Any estimates row update that touches is_active (activation or deactivation). */
function estimateIsActiveUpdates(log: UpdateLogEntry[]) {
    return log.filter((u) => u.table === "estimates" && Object.prototype.hasOwnProperty.call(u.values, "is_active"));
}

function buildSupabase(options: {
    lineInsertError?: string;
    returnedLineCount?: number;
}) {
    const estimates: EstimateRow[] = [{ id: "est-previous", project_id: PROJECT_ID, is_active: true }];
    const updateLog: UpdateLogEntry[] = [];
    const insertedLines: Record<string, unknown>[] = [];

    const from = (table: string) => {
        const builder: Record<string, unknown> = {
            insert: (payload: unknown) => {
                if (table === "estimate_lines") insertedLines.push(...payload as Record<string, unknown>[]);
                if (table === "estimates") {
                    const row = payload as Record<string, unknown>;
                    estimates.push({
                        id: "est-new",
                        project_id: String(row.project_id),
                        is_active: Boolean(row.is_active),
                    });
                }
                return builder;
            },
            update: (values: Record<string, unknown>) => {
                updateLog.push({ table, values, filters: {} });
                return builder;
            },
            select: () => builder,
            eq: (column: string, value: unknown) => {
                const last = updateLog[updateLog.length - 1];
                if (last) last.filters[column] = value;
                return builder;
            },
            neq: (column: string, value: unknown) => {
                const last = updateLog[updateLog.length - 1];
                if (last) last.filters[column] = value;
                return builder;
            },
            single: async () => {
                if (table === "estimates") return { data: { id: "est-new" }, error: null };
                if (table === "projects") return { data: { status: "Estimating" }, error: null };
                return { data: null, error: null };
            },
            then: (resolve: (v: unknown) => unknown) => {
                if (table === "estimate_lines" && options.lineInsertError) {
                    return Promise.resolve(resolve({ data: null, error: { message: options.lineInsertError } }));
                }
                if (table === "estimate_lines") {
                    const want = options.returnedLineCount ?? 2;
                    const data = Array.from({ length: want }, (_, i) => ({ id: `line-${i}` }));
                    return Promise.resolve(resolve({ data, error: null }));
                }
                return Promise.resolve(resolve({ data: null, error: null }));
            },
        };
        return builder;
    };

    return { from, estimates, updateLog, insertedLines };
}

describe("D139 — createBoQEstimateAction activation boundaries", () => {
    beforeEach(() => {
        mocks.requireLaunchCapability.mockImplementation(() => {});
    });

    it("rejects when totalLines does not match lines.length and does not touch Supabase", () => {
        mocks.requireEditableProjectAccess.mockResolvedValue({ supabase: { from: vi.fn() } });
        return createBoQEstimateAction(PROJECT_ID, {
            rate_basis: "cost", filename: "mismatch.xlsx",
            sections: ["General"],
            totalLines: 3,
            lines: [line(), line({ client_ref: "2", description: "Second" })],
        }).then((result) => {
            expect(result).toMatchObject({
                success: false,
                error: "The preview listed 3 line(s) but 2 were sent. Nothing was imported.",
            });
            expect(mocks.requireEditableProjectAccess).not.toHaveBeenCalled();
        });
    });

    it("leaves the previous estimate active when line insert fails", async () => {
        const db = buildSupabase({ lineInsertError: "estimate_lines offline" });
        mocks.requireEditableProjectAccess.mockResolvedValue({ supabase: { from: db.from } });

        const result = await createBoQEstimateAction(PROJECT_ID, {
            rate_basis: "cost", filename: "fail.xlsx",
            sections: ["General"],
            totalLines: 2,
            lines: [line(), line({ client_ref: "2", description: "Row 2" })],
        });

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/Lines were not saved: estimate_lines offline/);
        expect(db.estimates.find((e) => e.id === "est-previous")?.is_active).toBe(true);
        expect(db.estimates.find((e) => e.id === "est-new")?.is_active).toBe(false);
        expect(estimateIsActiveUpdates(db.updateLog)).toEqual([]);
    });

    it("leaves the previous estimate active when inserted row count mismatches preview", async () => {
        const db = buildSupabase({ returnedLineCount: 1 });
        mocks.requireEditableProjectAccess.mockResolvedValue({ supabase: { from: db.from } });

        const result = await createBoQEstimateAction(PROJECT_ID, {
            rate_basis: "cost", filename: "partial.xlsx",
            sections: ["General"],
            totalLines: 2,
            lines: [line(), line({ client_ref: "2", description: "Row 2" })],
        });

        expect(result.success).toBe(false);
        expect(result.error).toBe("Only 1 of 2 lines were saved. The previous estimate is still active.");
        expect(db.estimates.find((e) => e.id === "est-previous")?.is_active).toBe(true);
        expect(db.estimates.find((e) => e.id === "est-new")?.is_active).toBe(false);
        expect(estimateIsActiveUpdates(db.updateLog)).toEqual([]);
    });
});
it.each([12,55])("persists all %i preview row ordinals before any database return ordering", async count => {
    const db = buildSupabase({returnedLineCount:count});
    mocks.requireEditableProjectAccess.mockResolvedValue({supabase:{from:db.from}});
    const rows = Array.from({length:count},(_,i)=>line({client_ref:`Z-${count-i}`,description:`Work ${i}`,quantity:i+1,unit_rate:3,line_total:(i+1)*3}));
    const result = await createBoQEstimateAction(PROJECT_ID,{rate_basis:"cost",filename:"synthetic.xlsx",sections:["General"],totalLines:count,lines:rows});
    expect(result.success).toBe(true);
    expect(db.insertedLines.map(row=>row.sort_order)).toEqual(rows.map((_,i)=>i));
    expect(db.insertedLines.map(row=>row.client_ref)).toEqual(rows.map(row=>row.client_ref));
});
