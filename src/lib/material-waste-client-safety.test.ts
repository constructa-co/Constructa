import { beforeEach, describe, expect, it, vi } from "vitest";
import { representativeInput } from "@/lib/__fixtures__/proposal";
import {
    assertProposalPublicationIsClientSafe,
    buildProposalPublicationSnapshot,
    canonicalProposalPublicationJson,
    type BuildProposalPublicationInput,
} from "@/lib/proposal-publication";
import { buildProposalDocument } from "@/lib/proposal-document";
import type { Estimate, EstimateLine, EstimateLineComponent } from "@/app/dashboard/projects/costs/types";

// D134: the material waste % and its allowance are internal. Saved waste on
// build-up resources must leave every client output exactly as it was:
// the publication snapshot (which the portal and PDF render), the proposal
// document, and the Excel BoQ export.

const sheet = vi.hoisted(() => ({ rows: [] as unknown[][][] }));
vi.mock("xlsx", () => ({
    utils: {
        aoa_to_sheet: (rows: unknown[][]) => { sheet.rows.push(rows); return {}; },
        book_new: () => ({}),
        book_append_sheet: () => undefined,
    },
    writeFile: () => undefined,
}));
vi.mock("@/lib/launch-profile", async original => ({
    ...await original<typeof import("@/lib/launch-profile")>(),
    requireLaunchCapability: () => undefined,
}));
import { exportBoQToExcel } from "@/app/dashboard/projects/costs/boq-excel-export";

const wastedResources = (lineId: string): EstimateLineComponent[] => [
    { id: `${lineId}-m1`, estimate_line_id: lineId, component_type: "material", description: "D134 tile material", quantity: 12.5, unit: "m²", unit_rate: 31.4, line_total: 392.5, manhours_per_unit: 0, total_manhours: 0, sort_order: 0, waste_pct: 12.5 },
    { id: `${lineId}-m2`, estimate_line_id: lineId, component_type: "material", description: "D134 adhesive material", quantity: 4, unit: "nr", unit_rate: 18.99, line_total: 75.96, manhours_per_unit: 0, total_manhours: 0, sort_order: 1, waste_pct: 7.25 },
    { id: `${lineId}-l1`, estimate_line_id: lineId, component_type: "labour", description: "Tiler", quantity: 3, unit: "day", unit_rate: 220, line_total: 660, manhours_per_unit: 8, total_manhours: 24, sort_order: 2, waste_pct: 0 },
];

function withWaste(input: BuildProposalPublicationInput): BuildProposalPublicationInput {
    return {
        ...input,
        estimate: {
            ...input.estimate,
            estimate_lines: input.estimate.estimate_lines.map(line => ({
                ...line,
                estimate_line_components: wastedResources(String((line as { id?: string }).id ?? "line")),
            })) as BuildProposalPublicationInput["estimate"]["estimate_lines"],
        },
    };
}

describe("D134 waste never reaches the client publication or proposal document", () => {
    it("builds an identical snapshot and document whether or not resources carry waste", () => {
        const plain = buildProposalPublicationSnapshot(representativeInput());
        const wasted = buildProposalPublicationSnapshot(withWaste(representativeInput()));
        expect(canonicalProposalPublicationJson(wasted)).toBe(canonicalProposalPublicationJson(plain));
        expect(canonicalProposalPublicationJson(wasted)).not.toMatch(/waste_pct|Waste allowance|D134 tile material|D134 adhesive material/);
        expect(JSON.stringify(buildProposalDocument(wasted))).toBe(JSON.stringify(buildProposalDocument(plain)));
        expect(JSON.stringify(buildProposalDocument(wasted))).not.toMatch(/waste_pct|Waste allowance|Waste %/);
    });

    it("refuses a publication that somehow carries a waste_pct field", () => {
        expect(() => assertProposalPublicationIsClientSafe({ fee: { sections: [{ waste_pct: 5 }] } })).toThrow(/forbidden field: waste_pct/);
    });
});

describe("D134 waste never reaches the Excel BoQ export", () => {
    beforeEach(() => { sheet.rows = []; });

    const estimate = (components: (lineId: string) => EstimateLineComponent[]): Estimate => {
        const line = (id: string, over: Partial<EstimateLine>): EstimateLine => ({
            id, estimate_id: "e", description: "Tile shower walls", quantity: 12.5, unit: "m2", unit_rate: 113.42, line_total: 1417.75,
            trade_section: "Tiling", line_type: "general", pricing_mode: "buildup", estimate_line_components: components(id), ...over,
        });
        return {
            id: "e", project_id: "p", version_name: "Estimate v1", overhead_pct: 10, profit_pct: 15, risk_pct: 5, prelims_pct: 10,
            discount_pct: 0, discount_reason: "", total_cost: 1567.75, is_active: true, is_client_boq: true,
            estimate_lines: [line("a", {}), line("b", { description: "Board walls", quantity: 6, unit_rate: 25, line_total: 150, pricing_mode: "simple" })],
        };
    };

    it("exports exactly the same rows with or without saved waste, and no waste text", async () => {
        await exportBoQToExcel(estimate(() => []), { is_vat_reverse_charge: false });
        await exportBoQToExcel(estimate(wastedResources), { is_vat_reverse_charge: false });
        expect(sheet.rows).toHaveLength(2);
        expect(sheet.rows[1]).toEqual(sheet.rows[0]);
        expect(JSON.stringify(sheet.rows[1])).not.toMatch(/waste|D134 tile material|D134 adhesive material/i);
    });
});
