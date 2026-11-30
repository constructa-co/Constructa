import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import type { EstimateLine, EstimateLineComponent } from "./types";

// D134: the material waste % inside the build-up panel. Same hook-replay
// harness as build-up-panel.test.tsx.

const replay = vi.hoisted(() => ({ slots: [] as unknown[], cursor: 0, pending: false, tasks: [] as Promise<unknown>[], thrown: [] as unknown[], update: vi.fn(), add: vi.fn(), remove: vi.fn(), apply: vi.fn(), library: vi.fn() }));
vi.mock("react", async original => ({
    ...await original<typeof import("react")>(),
    useEffect: () => undefined,
    useState: (initial: unknown) => {
        const slot = replay.cursor++;
        if (!(slot in replay.slots)) replay.slots[slot] = typeof initial === "function" ? initial() : initial;
        return [replay.slots[slot], (value: unknown) => { replay.slots[slot] = typeof value === "function" ? value(replay.slots[slot]) : value; }];
    },
    useRef: (initial: unknown) => {
        const slot = replay.cursor++;
        if (!(slot in replay.slots)) replay.slots[slot] = { current: initial };
        return replay.slots[slot];
    },
    useTransition: () => [replay.pending, (callback: () => unknown) => {
        const task = callback();
        if (task instanceof Promise) replay.tasks.push(task.catch(error => { replay.thrown.push(error); }));
    }],
}));
vi.mock("./actions", () => ({ addComponentAction: replay.add, updateComponentAction: replay.update, deleteComponentAction: replay.remove, updateLineBuiltUpRateAction: replay.apply, saveRateBuildupAction: replay.library }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
import BuildUpPanel from "./build-up-panel";

const components: EstimateLineComponent[] = [
    { id: "boards", estimate_line_id: "line", component_type: "material", description: "Boards", quantity: 20, unit: "nr", unit_rate: 2, line_total: 40, manhours_per_unit: 0, total_manhours: 0, sort_order: 0, waste_pct: 0 },
    { id: "fixings", estimate_line_id: "line", component_type: "material", description: "Fixings", quantity: 10, unit: "nr", unit_rate: 1, line_total: 10, manhours_per_unit: 0, total_manhours: 0, sort_order: 1, waste_pct: 0 },
    { id: "fitter", estimate_line_id: "line", component_type: "labour", description: "Fitter", quantity: 2, unit: "day", unit_rate: 100, line_total: 200, manhours_per_unit: 8, total_manhours: 16, sort_order: 2, waste_pct: 0 },
];
const line: EstimateLine = { id: "line", estimate_id: "estimate", description: "Fit cupboards", quantity: 10, unit: "m2", unit_rate: 25, line_total: 250, trade_section: "Carpentry", line_type: "general", pricing_mode: "buildup", estimate_line_components: components };
const wastedLine: EstimateLine = { ...line, estimate_line_components: components.map(c => c.id === "boards" ? { ...c, waste_pct: 10 } : c) };

type Element = ReactElement<Record<string, unknown>>;
function nodes(value: unknown): Element[] {
    if (Array.isArray(value)) return value.flatMap(nodes);
    if (!value || typeof value !== "object" || !("props" in value)) return [];
    const element = value as Element;
    return [element, ...nodes(element.props.children)];
}
const changed = vi.fn();
const applied = vi.fn();
function view(parent = line) {
    replay.cursor = 0;
    return BuildUpPanel({ line: parent, orgId: "org", labourRates: [], rateBuildups: [], materialLibrary: [], preferredTrades: [], onComponentsChanged: changed, onRateApplied: applied });
}
function find(tree: unknown, label: string) {
    return nodes(tree).find(e => e.props["aria-label"] === label);
}
function control(tree: unknown, label: string) {
    const node = find(tree, label);
    expect(node, label).toBeDefined();
    return node!.props;
}
function confirmBasis(parent = line) {
    (control(view(parent), "Confirm total resources for this priced quantity").onChange as (event: unknown) => void)({ target: { checked: true } });
}

beforeEach(() => {
    replay.slots = []; replay.cursor = 0; replay.pending = false; replay.tasks = []; replay.thrown = [];
    for (const mock of [replay.update, replay.add, replay.remove, replay.apply, replay.library, changed, applied]) mock.mockReset();
    const stored = new Map(components.map(component => [component.id, { ...component }]));
    replay.update.mockImplementation(async (id, patch) => {
        const saved = { ...stored.get(id)!, ...patch };
        saved.line_total = saved.quantity * saved.unit_rate;
        saved.total_manhours = saved.quantity * saved.manhours_per_unit;
        stored.set(id, saved);
        return saved;
    });
    replay.apply.mockImplementation(async (_id, rate, quantity) => ({ unitRate: rate, quantity, lineTotal: rate * quantity }));
});

describe("D134 waste % in the build-up panel", () => {
    it("offers a waste % only on material resources, blank by default", () => {
        const tree = view();
        expect(renderToStaticMarkup(tree)).toContain("Waste % (materials)");
        expect(control(tree, "Waste percentage: Boards").value).toBe("");
        expect(control(tree, "Waste percentage: Boards").placeholder).toBe("0");
        expect(control(tree, "Waste percentage: Fixings").value).toBe("");
        expect(find(tree, "Waste percentage: Fitter")).toBeUndefined();
        expect(renderToStaticMarkup(tree)).toContain("the client never sees it as its own line");
        expect(replay.update).not.toHaveBeenCalled();
    });

    it("blank waste applies the same rate as before", async () => {
        confirmBasis(); (control(view(), "Apply resource rate").onClick as () => void)(); await Promise.all(replay.tasks);
        expect(replay.apply).toHaveBeenCalledExactlyOnceWith("line", 25, 10);
    });

    it("folds a saved material waste % into the applied rate once, leaving quantity and labour unchanged", async () => {
        const html = renderToStaticMarkup(view(wastedLine));
        expect(html).toContain("+ £4.00 waste");
        expect(html).toContain("(£25.40/unit)");
        confirmBasis(wastedLine); (control(view(wastedLine), "Apply resource rate").onClick as () => void)(); await Promise.all(replay.tasks);
        // (40 x 1.10 + 10 + 200) / 10: the measured quantity stays 10.
        expect(replay.apply).toHaveBeenCalledExactlyOnceWith("line", 25.4, 10);
        expect(applied).toHaveBeenCalledExactlyOnceWith("line", 25.4, 10, 254);
    });

    it("saves an entered waste % only on explicit Save, then previews the new rate", async () => {
        (control(view(), "Waste percentage: Boards").onChange as (e: unknown) => void)({ target: { value: "10" } });
        expect(replay.update).not.toHaveBeenCalled();
        expect(control(view(), "Waste percentage: Boards").value).toBe("10");
        (control(view(), "Save resource waste %: Boards").onClick as () => void)();
        await Promise.all(replay.tasks);
        expect(replay.update).toHaveBeenCalledExactlyOnceWith("boards", { waste_pct: 10 });
        expect(changed.mock.lastCall?.[2]).toBe(25.4);
        expect(changed.mock.lastCall?.[1]).toEqual(expect.arrayContaining([expect.objectContaining({ id: "boards", quantity: 20, unit_rate: 2, waste_pct: 10 })]));
        expect(replay.apply).not.toHaveBeenCalled();
    });

    it.each(["150", "-5", "7.125"])("refuses %s without saving", value => {
        (control(view(), "Waste percentage: Boards").onChange as (e: unknown) => void)({ target: { value } });
        const tree = view();
        expect(control(tree, "Save resource waste %: Boards").disabled).toBe(true);
        expect(control(tree, "Waste percentage: Boards")["aria-invalid"]).toBe(true);
        (control(tree, "Save resource waste %: Boards").onClick as () => void)();
        expect(replay.update).not.toHaveBeenCalled();
    });

    it("requires a fresh resource review after a waste change", async () => {
        confirmBasis();
        expect(control(view(), "Confirm total resources for this priced quantity").checked).toBe(true);
        (control(view(), "Waste percentage: Boards").onChange as (e: unknown) => void)({ target: { value: "10" } });
        expect(control(view(), "Confirm total resources for this priced quantity").checked).toBe(false);
        (control(view(), "Save resource waste %: Boards").onClick as () => void)();
        await Promise.all(replay.tasks);
        expect(control(view(), "Confirm total resources for this priced quantity").checked).toBe(false);
        expect(control(view(), "Apply resource rate").disabled).toBe(true);
        expect(replay.apply).not.toHaveBeenCalled();
    });
});

describe("D134 waste in a rate library copy", () => {
    beforeEach(() => { vi.stubGlobal("window", { prompt: vi.fn().mockReturnValue("Cupboards") }); });
    afterEach(() => { vi.unstubAllGlobals(); });

    it("keeps the material's waste % with the copy and prices the copy with it", async () => {
        replay.library.mockResolvedValueOnce({ id: "copy", name: "Cupboards" });
        const button = nodes(view(wastedLine)).find(e => e.type === "button" && e.props["aria-label"] === "Save build-up copy to rate library")!;
        (button.props.onClick as () => void)(); await Promise.all(replay.tasks);
        const submitted = wastedLine.estimate_line_components.map(c => ({
            type: c.component_type, description: c.description, quantity: c.quantity, unit: c.unit, unit_rate: c.unit_rate, manhours_per_unit: c.manhours_per_unit,
            ...(c.id === "boards" ? { waste_pct: 10 } : {}),
        }));
        expect(replay.library).toHaveBeenCalledExactlyOnceWith("org", "Cupboards", "m2", "Carpentry", submitted, 25.4, 8);
    });
});
