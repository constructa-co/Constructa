import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { PlannerPhase } from "@/lib/planner-phases";
const hooks = vi.hoisted(() => ({ effects: [] as Array<() => void | (() => void)>, cleanups: [] as Array<() => void>, published: null as { current: unknown } | null, remove: [] as Array<() => void>, refs: [] as Array<{ current: unknown }>, pending: false, updates: [] as PlannerPhase[][], phases: [] as PlannerPhase[], transform: null as null | ((phases: PlannerPhase[]) => PlannerPhase[]), confirm: vi.fn(), write: vi.fn() }));
vi.mock("react", async original => {
    const react = await original<typeof import("react")>();
    return { ...react, useEffect: (effect: () => void | (() => void)) => { hooks.effects.push(effect); }, useRef: (initial: unknown) => { const ref = react.useRef(initial); hooks.refs.push(ref); return ref; }, useTransition: () => [hooks.pending, (work: () => void) => work()], useState: (initial: unknown) => { const [value] = react.useState(initial); const isPhases = Array.isArray(value) && value.length > 0 && typeof value[0] === "object" && "calculatedDays" in value[0]; if (isPhases) hooks.phases = value as PlannerPhase[]; return [value, (next: unknown) => { if (!isPhases) return; const current = hooks.transform ? hooks.transform(value as PlannerPhase[]) : value; const result = typeof next === "function" ? (next as (before: unknown) => unknown)(current) : next; hooks.updates.push(result as PlannerPhase[]); }]; } };
});
vi.mock("react/jsx-dev-runtime", async original => { const runtime = await original<typeof import("react/jsx-dev-runtime")>(); return { ...runtime, jsxDEV: (...args: Parameters<typeof runtime.jsxDEV>) => { const props = args[1] as { title?: string; onClick?: () => void }; if (props?.title === "Remove phase") hooks.remove.push(props.onClick!); return runtime.jsxDEV(...args); } }; });
vi.mock("./actions", () => ({ updatePhasesAction: hooks.write, saveProgrammePhasesAction: hooks.write, autosaveProgrammePlannerDraftAction: hooks.write, getEstimatePhasesAction: vi.fn() }));
vi.mock("./programme-ai-update", () => ({ default: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
import ClientSchedulePage from "./client-page";
function render(count: number) {
    const phases: PlannerPhase[] = Array.from({ length: count }, (_, i) => ({ name: `Synthetic stage ${i + 1}`, calculatedDays: 5, manualDays: 5, startOffset: i * 7, manhours: 40, ...(i ? { dependsOn: [i - 1] } : {}) }));
    renderToStaticMarkup(<ClientSchedulePage project={{ id: "project", name: "Synthetic", start_date: "2027-01-04", programme_phases: phases }} projectId="project" estimate={null} plannerDraftViewerScope="viewer" />);
    // Capture the published-array role before mounted effects populate it; no numeric hook slots.
    hooks.published = hooks.refs.find(ref => Array.isArray(ref.current) && ref.current.length === 0) ?? null;
    for (const effect of hooks.effects) { const cleanup = effect(); if (cleanup) hooks.cleanups.push(cleanup); }
    expect(hooks.remove).toHaveLength(count); return hooks.phases;
}
beforeEach(() => { hooks.effects = []; hooks.cleanups = []; hooks.published = null; hooks.remove = []; hooks.refs = []; hooks.pending = false; hooks.updates = []; hooks.phases = []; hooks.transform = null; hooks.confirm.mockReset(); hooks.write.mockReset(); vi.stubGlobal("window", { confirm: hooks.confirm }); vi.stubGlobal("localStorage", { getItem: () => null }); vi.stubGlobal("document", { addEventListener: vi.fn(), removeEventListener: vi.fn() }); });
afterEach(() => { hooks.cleanups.splice(0).forEach(cleanup => cleanup()); expect(hooks.write).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });
describe("named confirmation before detailed programme stage removal", () => {
    for (const count of [6, 16]) {
        it(`${count} stages: Cancel keeps every stage/date/dependency and makes no change`, () => {
            const before = render(count); const snapshot = JSON.stringify(before); hooks.confirm.mockReturnValue(false); hooks.remove[0]();
            expect(hooks.confirm).toHaveBeenCalledOnce(); expect(hooks.confirm.mock.calls[0][0]).toContain("stage 1: Synthetic stage 1"); expect(hooks.confirm.mock.calls[0][0]).toContain("auto-save"); expect(hooks.updates).toEqual([]); expect(JSON.stringify(before)).toBe(snapshot);
        });
        it(`${count} stages: explicit confirmation retains the existing removal/dependency rules`, () => {
            const before = render(count); const snapshot = JSON.stringify(before); hooks.confirm.mockReturnValue(true); hooks.remove[0]();
            expect(hooks.confirm).toHaveBeenCalledOnce(); expect(hooks.updates).toHaveLength(1); expect(hooks.updates[0]).toEqual(before.slice(1).map(p => ({ ...p, dependsOn: (p.dependsOn ?? []).filter(d => d !== 0).map(d => d - 1) }))); expect(JSON.stringify(before)).toBe(snapshot);
        });
        it(`${count} stages: an intervening edit cannot make an old confirmation delete a different snapshot`, () => {
            const before = render(count); const edited = before.map((phase, i) => i === 1 ? { ...phase, name: "Newer edited stage" } : phase);
            hooks.confirm.mockImplementation(() => { hooks.transform = () => edited; return true; }); hooks.remove[0]();
            expect(hooks.confirm).toHaveBeenCalledOnce(); expect(hooks.updates).toEqual([edited]);
        });
    }
});


describe("stale removal scope and pending-save guards", () => {
    for (const [label, scope] of [["project", JSON.stringify(["other", "other", "viewer"])], ["viewer", JSON.stringify(["project", "project", "other-viewer"])], ["unmounted", null]] as const) {
        it(`does not act after the ${label} token changes during confirmation`, () => {
            render(6); const token = hooks.refs.find(ref => ref.current === JSON.stringify(["project", "project", "viewer"])); expect(token).toBeDefined();
            hooks.confirm.mockImplementation(() => { token!.current = scope; return true; }); hooks.remove[0]();
            expect(hooks.confirm).toHaveBeenCalledOnce(); expect(hooks.updates).toEqual([]);
        });
    }
    it("does not request removal while an existing transition is pending", () => { hooks.pending = true; render(16); hooks.remove[0](); expect(hooks.confirm).not.toHaveBeenCalled(); expect(hooks.updates).toEqual([]); });
});


it("warns before removal when existing saved tracking would no longer match", () => {
    render(6); const published = hooks.published; expect(published).not.toBeNull();
    published!.current = hooks.phases.map((phase, i) => i === 0 ? { ...phase, pct_complete: 25 } : phase);
    hooks.confirm.mockReturnValue(false); hooks.remove[0]();
    const message = hooks.confirm.mock.calls[0][0] as string;
    expect(message).toContain("Live tracking cannot be matched"); expect(message).toContain("may be refused");
    expect(message).toContain("live tracking can save separately"); expect(message).not.toContain("proposal only changes");
    expect(hooks.updates).toEqual([]);
});
