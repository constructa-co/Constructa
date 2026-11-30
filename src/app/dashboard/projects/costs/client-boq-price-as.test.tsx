import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ReactElement } from "react";
import type { Estimate, EstimateLine } from "./types";
import { computeContractSum } from "@/lib/financial";
import { buildProposalPublicationSnapshot } from "@/lib/proposal-publication";
import { buildProposalDocument } from "@/lib/proposal-document";
import { minimalInput } from "@/lib/__fixtures__/proposal";

const replay = vi.hoisted(() => ({
    slots: [] as unknown[],
    cursor: 0,
    other: vi.fn(),
    update: vi.fn(),
    estimates: [] as unknown[],
}));
vi.mock("react", async (original) => ({
    ...(await original<typeof import("react")>()),
    useState: (initial: unknown) => {
        const i = replay.cursor++;
        if (!(i in replay.slots)) replay.slots[i] = typeof initial === "function" ? (initial as () => unknown)() : initial;
        return [replay.slots[i], (value: unknown) => {
            replay.slots[i] = typeof value === "function" ? (value as (prev: unknown) => unknown)(replay.slots[i]) : value;
        }];
    },
    useRef: (initial: unknown) => {
        const i = replay.cursor++;
        if (!(i in replay.slots)) replay.slots[i] = { current: initial };
        return replay.slots[i];
    },
    useId: () => "client-boq-price-as",
    useCallback: (callback: unknown) => callback,
    useEffect: () => undefined,
    useTransition: () => [false, (callback: () => unknown) => { void callback(); }],
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./actions", () => ({
    createEstimateAction: replay.other,
    updateEstimateMarginsAction: replay.other,
    updateEstimateNameAction: replay.other,
    addLineItemAction: replay.other,
    updateLineItemAction: replay.update,
    deleteLineItemAction: replay.other,
    setActiveEstimateAction: replay.other,
    deleteEstimateAction: replay.other,
    setPricingModeAction: replay.other,
    saveDiscountAction: replay.other,
}));
vi.mock("./build-up-panel", () => ({ default: () => null }));
vi.mock("./boq-import", () => ({ default: () => null }));
vi.mock("./boq-excel-export", () => ({ exportBoQToExcel: replay.other }));
vi.mock("@/app/dashboard/foundations/vision-takeoff", () => ({ default: () => null }));
vi.mock("@/lib/launch-profile", () => ({ isCapabilityEnabled: () => false }));
vi.mock("sonner", () => ({ toast: { error: replay.other, success: replay.other } }));
import AdvancedEstimate from "./advanced-estimate";

type Element = ReactElement<Record<string, unknown>>;
function nodes(value: unknown): Element[] {
    if (Array.isArray(value)) return value.flatMap(nodes);
    if (!value || typeof value !== "object" || !("props" in value)) return [];
    const element = value as Element;
    return [element, ...nodes(element.props.children)];
}
function text(value: unknown): string {
    if (Array.isArray(value)) return value.map(text).join("");
    if (typeof value === "string" || typeof value === "number") return String(value);
    return value && typeof value === "object" && "props" in value ? text((value as Element).props.children) : "";
}
function view() {
    replay.cursor = 0;
    return nodes(AdvancedEstimate({
        estimates: replay.estimates as Estimate[],
        setEstimates: (update) => { replay.estimates = update(replay.estimates as Estimate[]); },
        activeTab: "a",
        setActiveTab: replay.other,
        costLibrary: [],
        projectId: "job",
        orgId: "org",
        rateBuildups: [],
        labourRates: [],
        preferredTrades: [],
    }));
}
/** A row is its own component: render it with its own hook slots. */
function row(id: string) {
    const element = view().find((e) => (e.props.line as EstimateLine | undefined)?.id === id && typeof e.type === "function")!;
    expect(element, `row ${id}`).toBeDefined();
    replay.cursor = 10_000 + Number(id.replace(/\D/g, "")) * 1_000;
    return nodes((element.type as (props: unknown) => unknown)(element.props));
}
const priceAs = (tree: Element[], id: string) => tree.find((e) => e.type === "select" && e.props["data-client-boq-price-as"] === id);
const choose = (id: string, value: string) =>
    (priceAs(row(id), id)!.props.onChange as (event: { target: { value: string } }) => void)({ target: { value } });
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

const clientLine = (id: string, client_ref: string, description: string, line_total: number, extra: Partial<EstimateLine> = {}): EstimateLine => ({
    id, estimate_id: "a", client_ref, description, quantity: null as unknown as number, unit: "item", unit_rate: 0, line_total,
    trade_section: "Groundworks", line_type: "general", pricing_mode: "simple", estimate_line_components: [], ...extra,
});
/** £10,000 of priced client work and a £5,000 client contingency no wording rule recognises. */
const clientBoQ = (): Estimate => ({
    id: "a", project_id: "job", version_name: "Client BoQ", overhead_pct: 10, profit_pct: 15, risk_pct: 0, prelims_pct: 0,
    discount_pct: 0, discount_reason: "", total_cost: 15_000, is_active: true, is_client_boq: true, client_boq_filename: "client-bill.xlsx",
    estimate_lines: [
        clientLine("l1", "1.1", "Excavate and cart away", 10_000, { quantity: 125, unit: "m3", unit_rate: 80 }),
        clientLine("l2", "1.2", "Contingency", 5_000),
    ],
});

beforeEach(() => {
    replay.slots = [];
    replay.cursor = 0;
    replay.other.mockReset();
    replay.update.mockReset().mockImplementation(async (id: string, data: Partial<EstimateLine>) => ({ success: true, line: { id, ...data } }));
    replay.estimates = [clientBoQ()];
});

describe("client BoQ rows let the contractor price a client allowance at face value", () => {
    it("shows the client reference and a price-as choice of priced work, PC sum or provisional sum", () => {
        const tree = row("l2");
        expect(tree.some((e) => e.type === "span" && e.props.title === "1.2" && text(e.props.children) === "1.2")).toBe(true);
        const select = priceAs(tree, "l2")!;
        expect(select.props["aria-label"]).toBe("Price as: 1.2");
        expect(select.props.value).toBe("general");
        expect(select.props.disabled).toBe(false);
        const options = nodes(select.props.children).filter((e) => e.type === "option");
        expect(options.map((o) => [o.props.value, text(o.props.children)])).toEqual([
            ["general", "Priced work"],
            ["pc_sum", "PC sum"],
            ["provisional_sum", "Provisional sum"],
        ]);
        // The contractor's full line-type list (labour, plant, …) is still not offered on a client row.
        expect(tree.some((e) => e.type === "select" && e.props["aria-label"] === "Line type")).toBe(false);
        // The header names the column and the banner says what the choice does.
        const page = view();
        expect(page.some((e) => e.type === "div" && text(e.props.children) === "Ref / price as")).toBe(true);
        expect(page.some((e) => e.type === "p" && /carry a client allowance at face value/.test(text(e.props.children)))).toBe(true);
    });

    it("saves a provisional sum through the existing line update and shows it once confirmed", async () => {
        choose("l2", "provisional_sum");
        expect(replay.update).toHaveBeenCalledTimes(1);
        expect(replay.update).toHaveBeenCalledWith("l2", { line_type: "provisional_sum" });
        // While the save is pending the row's choice is locked.
        expect(priceAs(row("l2"), "l2")!.props.disabled).toBe(true);
        await flush();
        const saved = priceAs(row("l2"), "l2")!;
        expect(saved.props.value).toBe("provisional_sum");
        expect(saved.props.disabled).toBe(false);
        const lines = (replay.estimates[0] as Estimate).estimate_lines;
        expect(lines.map((l) => [l.id, l.line_type, l.line_total])).toEqual([["l1", "general", 10_000], ["l2", "provisional_sum", 5_000]]);
    });

    it("sets a row back to priced work, and ignores choices that are not offered or change nothing", async () => {
        replay.estimates = [{ ...clientBoQ(), estimate_lines: clientBoQ().estimate_lines.map((l) => l.id === "l2" ? { ...l, line_type: "pc_sum" } : l) }];
        choose("l2", "pc_sum");
        choose("l2", "labour");
        choose("l2", "");
        expect(replay.update).not.toHaveBeenCalled();
        choose("l2", "general");
        await flush();
        expect(replay.update).toHaveBeenCalledExactlyOnceWith("l2", { line_type: "general" });
        expect((replay.estimates[0] as Estimate).estimate_lines[1].line_type).toBe("general");
    });

    it("shows another saved type as saved rather than relabelling it", () => {
        replay.estimates = [{ ...clientBoQ(), estimate_lines: clientBoQ().estimate_lines.map((l) => l.id === "l2" ? { ...l, line_type: "labour" } : l) }];
        const select = priceAs(row("l2"), "l2")!;
        expect(select.props.value).toBe("labour");
        const options = nodes(select.props.children).filter((e) => e.type === "option");
        expect([options[0].props.value, text(options[0].props.children), options[0].props.disabled]).toEqual(["labour", "Saved: Labour", true]);
        expect(replay.update).not.toHaveBeenCalled();
    });

    it("sizes the reference column for the longest choice at the 16px the estimating page forces", () => {
        // The estimating root makes every form control 16px (phone zoom and readability), so a
        // smaller text class on the select never applies. D144 browser check (Edge 158): at 16px
        // "Provisional sum" measures 113px and was clipped to "Provisional" in the 104px column.
        // 144px leaves room for that text, the native arrow and the 2px padding and border.
        const css = readFileSync(path.join(process.cwd(), "src/components/estimating.module.css"), "utf8");
        expect(css).toContain(".root :is(input, textarea, select) { font-size: 16px; }");
        const firstColumn = (className: unknown) => Number(/grid-cols-\[(\d+)px_/.exec(String(className))?.[1] ?? 0);
        const page = view();
        const header = page.find((e) => e.type === "div" && text(e.props.children) === "Ref / price as");
        const headerRow = page.find((e) => e.type === "div" && nodes(e.props.children).includes(header!) && /grid-cols-\[/.test(String(e.props.className)));
        expect(firstColumn(headerRow?.props.className)).toBeGreaterThanOrEqual(144);
        const tree = row("l2");
        const rowGrid = tree.find((e) => typeof e.props.className === "string" && /grid-cols-\[/.test(e.props.className as string));
        expect(firstColumn(rowGrid?.props.className)).toBeGreaterThanOrEqual(144);
        expect(String(priceAs(tree, "l2")!.props.className)).not.toMatch(/\btext-\[\d+px\]/);
    });

    it("leaves ordinary estimates with their existing line type control", () => {
        replay.estimates = [{ ...clientBoQ(), is_client_boq: false, client_boq_filename: null }];
        const tree = row("l1");
        expect(priceAs(tree, "l1")).toBeUndefined();
        expect(tree.some((e) => e.type === "select" && e.props["aria-label"] === "Line type")).toBe(true);
        expect(view().some((e) => e.type === "div" && text(e.props.children) === "Ref / price as")).toBe(false);
    });

    it("carries the chosen allowance at face value into the contract sum and the proposal", async () => {
        const before = clientBoQ();
        // Before: the contingency is marked up with the work. 15,000 × 1.10 × 1.15 = £18,975.
        expect(computeContractSum(before, before.estimate_lines).contractSum).toBeCloseTo(18_975, 2);

        choose("l2", "provisional_sum");
        await flush();
        const after = replay.estimates[0] as Estimate;
        const breakdown = computeContractSum(after, after.estimate_lines);
        // After: 10,000 × 1.265 + 5,000 = £17,650.
        expect(breakdown.faceValueTotal).toBe(5_000);
        expect(breakdown.contractSum).toBeCloseTo(17_650, 2);

        const estimate = {
            id: after.id, overhead_pct: after.overhead_pct, profit_pct: after.profit_pct, risk_pct: after.risk_pct,
            prelims_pct: after.prelims_pct, discount_pct: after.discount_pct ?? 0,
            estimate_lines: after.estimate_lines.map((l) => ({
                id: l.id, trade_section: l.trade_section, description: l.description, quantity: l.quantity, unit: l.unit,
                unit_rate: l.unit_rate, line_total: l.line_total, line_type: l.line_type,
            })),
        };
        const snapshot = buildProposalPublicationSnapshot({ ...minimalInput(), estimate });
        expect(snapshot.commercial.contract_sum_ex_vat).toBeCloseTo(17_650, 2);
        expect(snapshot.commercial.fee_items.filter((item) => item.line_type).map((item) => [item.description, item.line_type, item.amount_ex_vat]))
            .toEqual([["Contingency", "provisional_sum", 5_000]]);
        const price = buildProposalDocument(snapshot).sections.find((section) => section.id === "price");
        const priceBlock = price?.blocks.find((block) => block.type === "price");
        expect(priceBlock && "groups" in priceBlock ? priceBlock.groups.map((group) => group.title) : []).toContain("Provisional sums");
        expect(price?.blocks).toContainEqual({
            type: "paragraphs",
            paragraphs: ["Prime cost and provisional sum allowances are included at face value. No overhead, risk, profit or discount adjustment is applied to them."],
        });
    });
});
