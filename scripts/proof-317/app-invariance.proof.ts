/**
 * D147 #317 existing-data proof, app half: main's ACTUAL pricing and publication code, and #317's
 * pinned waste module (fixture copy of 34add99c:src/lib/material-waste.ts, blob 82f8ac5c), run over
 * the rows the SQL proof exported from the disposable databases:
 *   rows-baseline.json  source, before the migration (no waste_pct column)
 *   rows-migrated.json  restored copy after the migration (every waste_pct = 0)
 *   rows-waste.json     the same copy after owner A set waste on four materials
 * Run only by scripts/proof-317/vitest.proof.config.mts with PROOF317_ROWS_DIR set. Not part of the unit suite.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { computeContractSum } from "@/lib/financial";
import { buildProposalPublicationSnapshot, hashProposalContent } from "@/lib/proposal-publication";
import { minimalInput } from "@/lib/__fixtures__/proposal";
import { buildUpCost, resourceBaseCost } from "./fixtures/material-waste.from-34add99c";

type Row = Record<string, unknown> & { id: string };
type Rows = { projects: Row[]; estimates: Row[]; lines: Row[]; components: Row[] };

const dir = process.env.PROOF317_ROWS_DIR;
if (!dir) throw new Error("Set PROOF317_ROWS_DIR to the SQL proof's output directory.");
const load = (name: string): Rows => JSON.parse(readFileSync(path.join(dir, name), "utf8")) as Rows;
const states = { baseline: load("rows-baseline.json"), migrated: load("rows-migrated.json"), waste: load("rows-waste.json") };
const PROJECTS = ["Proof317 A1 open job", "Proof317 A2 accepted job", "Proof317 B1 open job"];
const receipt: Record<string, unknown> = {};

function activeEstimate(rows: Rows, projectName: string) {
    const project = rows.projects.find((p) => p.name === projectName)!;
    const estimate = rows.estimates.find((e) => e.project_id === project.id && e.is_active === true)!;
    const lines = rows.lines.filter((l) => l.estimate_id === estimate.id);
    return { project, estimate, lines };
}

/** The proposal snapshot main builds, from these rows: the line columns main's proposal page selects. */
function snapshotFor(rows: Rows, projectName: string) {
    const { project, estimate, lines } = activeEstimate(rows, projectName);
    const base = minimalInput();
    return buildProposalPublicationSnapshot({
        ...base,
        project: { ...base.project, id: project.id as string, name: project.name as string, client_name: project.client_name as string },
        estimate: {
            ...(estimate as Record<string, unknown>),
            estimate_lines: lines.map((l) => ({
                id: l.id, trade_section: l.trade_section as string, description: l.description as string,
                quantity: l.quantity as number, unit: l.unit as string, line_total: l.line_total as number, line_type: l.line_type as string,
            })),
        } as never,
    });
}

const componentsOf = (rows: Rows, lineId: string) =>
    rows.components.filter((c) => c.estimate_line_id === lineId).map((c) => ({
        component_type: c.component_type as string, quantity: c.quantity as number, unit_rate: c.unit_rate as number,
        waste_pct: (c.waste_pct ?? undefined) as number | undefined, description: c.description as string,
    }));

describe("PROOF317 app: prices, VAT and the client snapshot are unchanged by the migration", () => {
    it.each(PROJECTS)("%s: main's contract sum is identical before, after (waste 0) and after waste is set", (name) => {
        const sums = Object.fromEntries(Object.entries(states).map(([state, rows]) => {
            const { estimate, lines } = activeEstimate(rows, name);
            return [state, computeContractSum(estimate as never, lines as never).contractSum];
        }));
        expect(sums.migrated).toBe(sums.baseline);
        expect(sums.waste).toBe(sums.baseline);
        receipt[`contractSum:${name}`] = sums.baseline;
    });

    it.each(PROJECTS)("%s: the publication snapshot, VAT and content hash are identical, and carry no waste", async (name) => {
        const snaps = Object.fromEntries(Object.entries(states).map(([state, rows]) => [state, snapshotFor(rows, name)]));
        const hashes = Object.fromEntries(await Promise.all(Object.entries(snaps).map(async ([state, s]) => [state, await hashProposalContent(s)])));
        expect(hashes.migrated).toBe(hashes.baseline);
        expect(hashes.waste).toBe(hashes.baseline);
        for (const s of Object.values(snaps)) {
            expect(s.commercial.vat_amount).toBe(snaps.baseline.commercial.vat_amount);
            expect(s.commercial.contract_sum_inc_vat).toBe(snaps.baseline.commercial.contract_sum_inc_vat);
            expect(JSON.stringify(s).toLowerCase()).not.toContain("waste");
        }
        receipt[`snapshot:${name}`] = { contentHash: hashes.baseline, exVat: snaps.baseline.commercial.contract_sum_ex_vat, vat: snaps.baseline.commercial.vat_amount };
    });

    it("estimate lines (stored rates and totals) are identical in all three states", () => {
        const pick = (rows: Rows) => rows.lines.map((l) => [l.id, l.quantity, l.unit_rate, l.line_total, l.pricing_mode, l.line_type]);
        expect(pick(states.migrated)).toEqual(pick(states.baseline));
        expect(pick(states.waste)).toEqual(pick(states.baseline));
    });
});

describe("PROOF317 app: #317's waste calculation over the real rows (pinned fixture)", () => {
    it("every resource's stored base cost is unchanged; migrated rows read waste 0; baseline rows have no column", () => {
        const byId = (rows: Rows) => new Map(rows.components.map((c) => [c.id, c]));
        const base = byId(states.baseline), migrated = byId(states.migrated), waste = byId(states.waste);
        expect(migrated.size).toBe(base.size);
        for (const [id, c] of base) {
            expect("waste_pct" in c).toBe(false);
            expect(migrated.get(id)!.waste_pct).toBe(0);
            expect(migrated.get(id)!.line_total).toBe(c.line_total);
            expect(waste.get(id)!.line_total).toBe(c.line_total);
        }
        expect([...waste.values()].filter((c) => (c.waste_pct as number) > 0).map((c) => [c.description, c.waste_pct]).sort())
            .toEqual([["100mm dense blocks", 5], ["C25 concrete", 7.5], ["Mortar", 12.5], ["Wall ties (zero rate)", 10]]);
    });

    it("with waste 0 every build-up costs exactly what it did before the migration", () => {
        for (const line of states.baseline.lines) {
            expect(buildUpCost(componentsOf(states.migrated, line.id))).toBe(buildUpCost(componentsOf(states.baseline, line.id)));
        }
    });

    it("set waste moves only lines holding a wasted material, by exactly base x waste% of those materials", () => {
        const deltas: Record<string, number> = {};
        for (const line of states.baseline.lines) {
            const before = buildUpCost(componentsOf(states.migrated, line.id));
            const after = buildUpCost(componentsOf(states.waste, line.id));
            const expected = componentsOf(states.waste, line.id)
                .filter((c) => c.component_type === "material")
                .reduce((sum, c) => sum + resourceBaseCost(c) * (c.waste_pct ?? 0) / 100, 0);
            expect(after - before).toBeCloseTo(expected, 10);
            deltas[line.description as string] = Number((after - before).toFixed(6));
        }
        expect(deltas).toEqual({
            "Strip foundation, built up": 3.2769,   // C25 concrete 0.33 x 132.40 x 7.5%
            "Blockwork wall, built up": 1.119375,   // blocks 18.70 x 5% + mortar 1.475 x 12.5% + zero-rate ties 0
            "Simple priced line, no resources": 0,
            "Wall tiling, built up": 0,
            "Pitched roof covering, built up": 0,
        });
        receipt.wasteDeltas = deltas;
    });

    it("writes the app receipt", () => {
        console.log(`PROOF317 APP RECEIPT ${JSON.stringify(receipt)}`);
        expect(Object.keys(receipt).length).toBeGreaterThanOrEqual(7);
    });
});
