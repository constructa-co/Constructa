import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createHash } from "node:crypto";
import { minimalInput } from "@/lib/__fixtures__/proposal";
import { buildProposalPublicationSnapshot, PROGRAMME_REQUIRED_ERROR } from "@/lib/proposal-publication";
import { buildProposalDocument } from "@/lib/proposal-document";
import ProposalDocumentView from "@/components/proposal/proposal-document-view";
import { renderProposalBrochure } from "@/lib/pdf/proposal-brochure";
import { buildClientBoQWorkbook, serializeClientBoQWorkbook } from "@/lib/client-boq-export";
import { computeProgrammeCosts, readAppliedProgrammeCosts } from "@/lib/programme-costs";
import type { PlannerPhase } from "@/lib/planner-phases";
import { stageDurationDisplay } from "@/lib/stage-duration-display";

type Effect = () => void | (() => void);
type Slot = { value?: unknown; deps?: unknown[]; effect?: Effect; cleanup?: () => void };
const lifecycle = vi.hoisted(() => ({
    slots: [] as Slot[], cursor: 0, pending: [] as Slot[], dirty: false,
    draftWrite: vi.fn(), proposalWrite: vi.fn(), trackingWrite: vi.fn(), draftClear: vi.fn(),
    read: vi.fn(), error: vi.fn(), success: vi.fn(),
}));

// Replay the real component's effect closures and cleanups, not copied save logic.
// This models Strict Mode's setup/cleanup/setup cycle; it is not a browser renderer.
vi.mock("react", async importOriginal => {
    const original = await importOriginal<typeof import("react")>();
    const same = (left?: unknown[], right?: unknown[]) => !!left && !!right && left.length === right.length && left.every((value, i) => Object.is(value, right[i]));
    function slot() {
        const index = lifecycle.cursor++;
        return lifecycle.slots[index] ??= {};
    }
    return {
        ...original,
        useState: (initial: unknown) => {
            const state = slot();
            if (!("value" in state)) state.value = typeof initial === "function" ? initial() : initial;
            return [state.value, (next: unknown) => {
                const value = typeof next === "function" ? next(state.value) : next;
                if (!Object.is(value, state.value)) { state.value = value; lifecycle.dirty = true; }
            }];
        },
        useRef: (initial: unknown) => {
            const ref = slot();
            if (!("value" in ref)) ref.value = { current: initial };
            return ref.value;
        },
        useMemo: (factory: () => unknown, deps: unknown[]) => {
            const memo = slot();
            if (!same(memo.deps, deps)) { memo.value = factory(); memo.deps = deps; }
            return memo.value;
        },
        useCallback: (callback: unknown, deps: unknown[]) => {
            const memo = slot();
            if (!same(memo.deps, deps)) { memo.value = callback; memo.deps = deps; }
            return memo.value;
        },
        useEffect: (effect: Effect, deps?: unknown[]) => {
            const entry = slot();
            if (!same(entry.deps, deps)) lifecycle.pending.push(entry);
            entry.deps = deps; entry.effect = effect;
        },
        useTransition: () => [false, (callback: () => unknown) => callback()],
        useId: () => "programme-start-date-input",
    };
});
vi.mock("./actions", () => ({
    updatePhasesAction: lifecycle.trackingWrite,
    autosaveProgrammePlannerDraftAction: lifecycle.draftWrite,
    clearProgrammePlannerDraftAction: lifecycle.draftClear,
    saveProgrammePhasesAction: lifecycle.proposalWrite,
    getEstimatePhasesAction: lifecycle.read,
}));
vi.mock("./programme-ai-update", () => ({ default: () => null }));
vi.mock("sonner", () => ({ toast: { success: lifecycle.success, error: lifecycle.error } }));

import { programmePlanningChanged, PROGRAMME_TRACKING_ASSOCIATION_ERROR } from "@/lib/programme-planner-draft";
import ClientSchedulePage from "./client-page";
import { computeContractSum } from "@/lib/financial";
import { parseProgrammeCostInputs, programmeCostLineNote, programmeCostSignature } from "@/lib/programme-costs";

const stages: PlannerPhase[] = [{ name: "Demo", startOffset: 0, calculatedDays: 5, manualDays: 5, manhours: 0 }];
const estimate = { id: "example-estimate", version_name: "Example", estimate_lines: [{ trade_section: "Carpentry", quantity: 1, estimate_line_components: [{ component_type: "labour", total_manhours: 40 }] }] };
type Props = Parameters<typeof ClientSchedulePage>[0];
type Node = { type: unknown; props: Record<string, unknown> };

function elements(value: unknown): Node[] {
    if (Array.isArray(value)) return value.flatMap(elements);
    if (!value || typeof value !== "object" || !("props" in value)) return [];
    const node = value as ReactElement<Record<string, unknown>>;
    return [{ type: node.type, props: node.props }, ...elements(node.props.children)];
}

let current: ReturnType<typeof open> | null = null;
function open(
    phases = stages,
    startingEstimate: Props["estimate"] = null,
    replay = true,
    startDate: string | null = "2026-10-19",
    workingPattern?: unknown,
    projectExtra: Partial<Props["project"]> = {},
) {
    const props: Props = { project: { id: "opening-check", name: "Example", start_date: startDate ?? undefined, programme_phases: phases,
        ...projectExtra,
        ...(workingPattern === undefined ? {} : { programme_working_pattern: workingPattern }) },
        projectId: "opening-check", estimate: startingEstimate, plannerDraftViewerScope: "viewer-a" };
    let tree: unknown;
    function render() {
        lifecycle.cursor = 0; lifecycle.pending = []; lifecycle.dirty = false;
        tree = ClientSchedulePage(props);
        for (const entry of lifecycle.pending) { entry.cleanup?.(); entry.cleanup = entry.effect?.() || undefined; }
    }
    function flush() {
        let renders = 0;
        while (lifecycle.dirty) { expect(++renders).toBeLessThan(10); render(); }
    }
    render();
    if (replay) {
        for (const entry of lifecycle.slots) entry.cleanup?.();
        for (const entry of lifecycle.slots) if (entry.effect) entry.cleanup = entry.effect() || undefined;
    }
    flush();
    const result = {
        flush,
        regenerate() {
            const button = elements(tree).find(node => node.type === "button" && node.props.children === "Regenerate from estimate");
            (button!.props.onClick as () => void)(); flush();
        },
        revise(next: Partial<Props>) { Object.assign(props, next); render(); flush(); },
        names: () => elements(tree).filter(node => node.type === "input" && !node.props.type).map(node => node.props.value),
        week(n: number) {
            // An actual saved-project refresh, not the removed browser-only selector.
            props.project = { ...props.project, programme_working_pattern: { version: 1, weekdays: n === 7 ? [0, 1, 2, 3, 4, 5, 6] : Array.from({ length: n }, (_, i) => i + 1) } };
            render(); flush();
        },
        notices: () => elements(tree).filter(node => node.props.role === "status" && !("data-programme-save-state" in node.props)).map(node => node.props.children),
        saveStatus: () => elements(tree).find(node => "data-programme-save-state" in node.props)?.props,
        saveHandler: () => elements(tree).find(node => node.type === "button" && node.props.children === "Save to Proposal")!.props.onClick as () => void,
        startDateInput: () => elements(tree).find(node => node.type === "input" && node.props.type === "date")?.props.value,
        change(predicate: (node: Node) => boolean, value: string) {
            const input = elements(tree).find(predicate);
            expect(input).toBeDefined();
            (input!.props.onChange as (event: { target: { value: string } }) => void)({ target: { value } });
            flush();
        },
        save() {
            const button = elements(tree).find(node => node.type === "button" && node.props.children === "Save to Proposal");
            expect(button).toBeDefined();
            (button!.props.onClick as () => void)(); flush();
        },
        suggestion: () => elements(tree).some(node => "data-planner-suggestion" in node.props),
        nodes: () => elements(tree),
        unmount() { for (const entry of lifecycle.slots) { entry.cleanup?.(); entry.cleanup = undefined; } },
    };
    current = result;
    return result;
}
const nameInput = (name: string) => (node: Node) => node.type === "input" && node.props.value === name;

beforeEach(() => {
    lifecycle.slots = []; lifecycle.cursor = 0; lifecycle.pending = []; lifecycle.dirty = false;
    lifecycle.draftWrite.mockReset().mockResolvedValue({ success: true });
    lifecycle.draftClear.mockReset().mockResolvedValue({ success: true });
    lifecycle.proposalWrite.mockReset().mockResolvedValue(undefined);
    lifecycle.trackingWrite.mockReset().mockResolvedValue({ success: true });
    lifecycle.read.mockReset().mockResolvedValue([]); lifecycle.error.mockClear();
    lifecycle.proposalWrite.mockReset().mockResolvedValue(undefined); lifecycle.success.mockClear();
    vi.useFakeTimers();
    vi.stubGlobal("window", { confirm: vi.fn(() => true) });
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() });
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
    vi.stubGlobal("document", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
});
afterEach(() => { current?.unmount(); current = null; vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("detailed planner initial-open no-write intent", () => {
    it("binds a saved weekend pattern to real autosave/manual retry without writing on open or losing a refusal draft", async () => {
        const pattern = { version: 1, weekdays: [1, 2, 3, 4, 5, 6] };
        lifecycle.draftWrite.mockResolvedValueOnce({ success: false, error: "Refused" });
        const view = open(stages, null, true, "2026-10-16", pattern);
        expect(view.startDateInput()).toBe("2026-10-16");
        expect(lifecycle.draftWrite).not.toHaveBeenCalled();
        view.change(nameInput("Demo"), "Exact weekend draft");
        await vi.advanceTimersByTimeAsync(500); await settle(view);
        expect(lifecycle.draftWrite).toHaveBeenCalledTimes(1);
        expect(lifecycle.draftWrite).toHaveBeenLastCalledWith("opening-check", [{ ...stages[0], name: "Exact weekend draft" }], "2026-10-16", pattern);
        expect(view.names()).toContain("Exact weekend draft");
        expect(view.saveStatus()?.["data-programme-save-state"]).toBe("error");
        view.save(); await settle(view);
        expect(lifecycle.draftWrite).toHaveBeenCalledTimes(1);
        expect(lifecycle.proposalWrite).toHaveBeenCalledTimes(1);
        expect(view.saveStatus()?.["data-programme-save-state"]).toBe("saved");
        expect(view.names()).toContain("Exact weekend draft");
    });

    it("does not save a normal first opening or its unmount", async () => {
        const view = open(stages, null, false);
        await vi.advanceTimersByTimeAsync(1000); view.unmount();
        expect(lifecycle.draftWrite).not.toHaveBeenCalled(); expect(lifecycle.read).not.toHaveBeenCalled();
    });

    it("does not save unchanged saved phases during setup/cleanup/setup replay", async () => {
        const before = JSON.stringify(stages);
        const view = open();
        await vi.advanceTimersByTimeAsync(1000); view.unmount();
        expect(lifecycle.draftWrite).not.toHaveBeenCalled();
        expect(JSON.stringify(stages)).toBe(before);
    });

    it("does not flush an unchanged opening when unmounted before the debounce", async () => {
        const view = open(); view.unmount();
        await vi.advanceTimersByTimeAsync(1000);
        expect(lifecycle.draftWrite).not.toHaveBeenCalled();
    });

    it("keeps estimate suggestions unsaved and labelled after replay", async () => {
        const view = open([], estimate);
        await vi.advanceTimersByTimeAsync(1000); view.flush();
        expect(lifecycle.draftWrite).not.toHaveBeenCalled(); expect(view.suggestion()).toBe(true);
    });

    it("keeps asynchronously loaded suggestions unsaved after replay", async () => {
        lifecycle.read.mockResolvedValue([{ name: "Carpentry", calculatedDays: 5, manualDays: null, manhours: 40 }]);
        const view = open([]);
        await Promise.resolve(); view.flush();
        await vi.advanceTimersByTimeAsync(1000); view.unmount();
        expect(lifecycle.read).toHaveBeenCalledWith("opening-check");
        expect(lifecycle.draftWrite).not.toHaveBeenCalled(); expect(view.suggestion()).toBe(true);
    });

    it("retains the 500ms autosave for a real edit after replay", async () => {
        const view = open(); view.change(nameInput("Demo"), "Removal");
        await vi.advanceTimersByTimeAsync(499); expect(lifecycle.draftWrite).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(lifecycle.draftWrite).toHaveBeenCalledExactlyOnceWith("opening-check", [{ ...stages[0], name: "Removal" }], "2026-10-19");
    });

    it("keeps a rapid later edit rather than saving the older snapshot", async () => {
        const view = open(); view.change(nameInput("Demo"), "First edit");
        await vi.advanceTimersByTimeAsync(200); view.change(nameInput("First edit"), "Latest edit");
        await vi.advanceTimersByTimeAsync(499); expect(lifecycle.draftWrite).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(lifecycle.draftWrite).toHaveBeenCalledExactlyOnceWith("opening-check", [{ ...stages[0], name: "Latest edit" }], "2026-10-19");
    });

    it("still flushes a real pending edit once when leaving", async () => {
        const view = open(); view.change(nameInput("Demo"), "Removal"); view.unmount();
        await Promise.resolve();
        expect(lifecycle.draftWrite).toHaveBeenCalledExactlyOnceWith("opening-check", [{ ...stages[0], name: "Removal" }], "2026-10-19");
        await vi.advanceTimersByTimeAsync(1000); expect(lifecycle.draftWrite).toHaveBeenCalledTimes(1);
    });

    it("saves the local calendar date for an explicit start-date edit", async () => {
        const view = open(); view.change(node => node.type === "input" && node.props.type === "date", "2026-10-26");
        await vi.advanceTimersByTimeAsync(500);
        expect(lifecycle.draftWrite).toHaveBeenCalledExactlyOnceWith("opening-check", stages, "2026-10-26");
    });

    it("still saves a suggestion when the contractor explicitly asks to save", async () => {
        const view = open([], estimate); view.save(); await Promise.resolve();
        expect(lifecycle.proposalWrite).toHaveBeenCalledExactlyOnceWith(
            "opening-check",
            [{ name: "Carpentry", calculatedDays: 5, manualDays: null, manhours: 40, startOffset: 0 }],
            undefined,
            "2026-10-19",
        );
    });

    it("still autosaves when the contractor edits a suggestion", async () => {
        const view = open([], estimate); view.change(nameInput("Carpentry"), "Fit kitchen");
        await vi.advanceTimersByTimeAsync(500); view.flush();
        expect(lifecycle.draftWrite).toHaveBeenCalledExactlyOnceWith("opening-check", [{ name: "Fit kitchen", calculatedDays: 5, manualDays: null, manhours: 40, startOffset: 0 }], "2026-10-19");
        expect(view.suggestion()).toBe(false);
    });

    it("retains failure reporting and an explicit retry", async () => {
        lifecycle.draftWrite.mockResolvedValueOnce({ success: false, error: "Controlled refusal" });
        const view = open(); view.change(nameInput("Demo"), "Removal");
        await vi.advanceTimersByTimeAsync(500); view.flush();
        expect(lifecycle.error).toHaveBeenCalledWith("Controlled refusal");
        view.save(); await Promise.resolve();
        expect(lifecycle.draftWrite).toHaveBeenCalledTimes(1);
        expect(lifecycle.proposalWrite).toHaveBeenCalledTimes(1);
        expect(lifecycle.proposalWrite).toHaveBeenCalledWith(
            "opening-check",
            [{ ...stages[0], name: "Removal" }],
            undefined,
            "2026-10-19",
        );
    });

    it("shows the snapped local Monday without writing over the original saved Sunday", async () => {
        const view = open(stages, null, true, "2026-10-18");
        expect(view.startDateInput()).toBe("2026-10-19");
        await vi.advanceTimersByTimeAsync(1000); view.unmount();
        expect(lifecycle.draftWrite).not.toHaveBeenCalled();
    });

    it("keeps Monday snapping and the local date across a year boundary", async () => {
        const view = open(); view.change(node => node.type === "input" && node.props.type === "date", "2027-01-03");
        expect(view.startDateInput()).toBe("2027-01-04");
        await vi.advanceTimersByTimeAsync(500);
        expect(lifecycle.draftWrite).toHaveBeenCalledExactlyOnceWith("opening-check", stages, "2027-01-04");
    });
});

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}
const regeneratedStages = [{ name: "Reviewed estimate section", calculatedDays: 5, manualDays: null, manhours: 40, startOffset: 0 }];
async function settle(view: ReturnType<typeof open>) {
    for (let i = 0; i < 12; i++) { await Promise.resolve(); view.flush(); }
}

describe("explicit detailed programme regeneration acknowledgement", () => {
    it("atomically regenerates against an edited unsaved date instead of confirming phases against the previous saved date", async () => {
        const pattern = { version: 1, weekdays: [1, 2, 3, 4, 5, 6] };
        lifecycle.read.mockResolvedValue(regeneratedStages);
        const view = open(stages, null, true, "2026-10-16", pattern);
        view.change(node => node.type === "input" && node.props.type === "date", "2026-10-23");
        view.regenerate(); await settle(view);
        expect(lifecycle.proposalWrite).toHaveBeenCalledExactlyOnceWith("opening-check", regeneratedStages, pattern, "2026-10-23");
        expect(view.startDateInput()).toBe("2026-10-23");
        await vi.advanceTimersByTimeAsync(1000); await settle(view);
        expect(lifecycle.draftWrite).not.toHaveBeenCalled();
        expect(view.names()).toContain("Reviewed estimate section");
    });

    it("Cancel reads and writes nothing and retains all stages", async () => {
        vi.mocked(window.confirm).mockReturnValue(false);
        const view = open(); view.regenerate(); await settle(view);
        expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("Your stage names, lengths and order will be lost"));
        expect(lifecycle.read).not.toHaveBeenCalled(); expect(lifecycle.proposalWrite).not.toHaveBeenCalled();
        expect(view.names()).toContain("Demo"); expect(lifecycle.success).not.toHaveBeenCalled();
    });

    it("keeps current stages until the one existing void-return action resolves, without a second autosave", async () => {
        lifecycle.read.mockResolvedValue(regeneratedStages);
        const saved = deferred<void>(); lifecycle.proposalWrite.mockReturnValue(saved.promise);
        const view = open(); view.regenerate(); await settle(view);
        expect(view.names()).toContain("Demo"); expect(lifecycle.success).not.toHaveBeenCalled();
        expect(lifecycle.proposalWrite).toHaveBeenCalledExactlyOnceWith("opening-check", regeneratedStages, undefined, "2026-10-19");
        saved.resolve(); await settle(view);
        expect(view.names()).toContain("Reviewed estimate section"); expect(view.suggestion()).toBe(false);
        expect(lifecycle.success).toHaveBeenCalledExactlyOnceWith("Programme regenerated from estimate and saved");
        await vi.advanceTimersByTimeAsync(1000); view.unmount();
        expect(lifecycle.draftWrite).not.toHaveBeenCalled();
    });

    it.each(["owner/edit-lock refusal", "storage CAS refusal", "lost acknowledgement"])("%s retains old stages and refuses a blind regeneration retry", async message => {
        lifecycle.read.mockResolvedValue(regeneratedStages);
        lifecycle.proposalWrite.mockRejectedValue(new Error(message));
        const view = open(); view.regenerate(); await settle(view);
        expect(view.names()).toContain("Demo"); expect(lifecycle.success).not.toHaveBeenCalled();
        expect(view.notices().join(" ")).toContain("may already have saved");
        expect(lifecycle.error).toHaveBeenCalledTimes(1);
        view.regenerate(); await settle(view); await vi.advanceTimersByTimeAsync(1000);
        expect(lifecycle.proposalWrite).toHaveBeenCalledTimes(1); expect(lifecycle.read).toHaveBeenCalledTimes(1);
        expect(lifecycle.draftWrite).not.toHaveBeenCalled();
    });

    it("a read failure performs no replacement or write and can be deliberately retried", async () => {
        lifecycle.read.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(regeneratedStages);
        const view = open(); view.regenerate(); await settle(view);
        expect(view.names()).toContain("Demo"); expect(lifecycle.proposalWrite).not.toHaveBeenCalled();
        expect(view.notices().join(" ")).toContain("Could not read");
        view.regenerate(); await settle(view);
        expect(lifecycle.proposalWrite).toHaveBeenCalledTimes(1); expect(view.names()).toContain("Reviewed estimate section");
    });

    it("duplicate handlers cannot issue parallel reads or writes", async () => {
        const read = deferred<typeof regeneratedStages>(); lifecycle.read.mockReturnValue(read.promise);
        const view = open(); view.regenerate(); view.regenerate();
        expect(lifecycle.read).toHaveBeenCalledTimes(1);
        read.resolve(regeneratedStages); await settle(view);
        expect(lifecycle.proposalWrite).toHaveBeenCalledTimes(1);
    });

    it("a newer name edit while reading prevents the replacement write", async () => {
        const read = deferred<typeof regeneratedStages>(); lifecycle.read.mockReturnValue(read.promise);
        const view = open(); view.regenerate(); view.change(nameInput("Demo"), "Newer work");
        read.resolve(regeneratedStages); await settle(view);
        expect(lifecycle.proposalWrite).not.toHaveBeenCalled(); expect(view.names()).toContain("Newer work");
        expect(lifecycle.success).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(500);
        expect(lifecycle.draftWrite.mock.calls[0][1][0].name).toBe("Newer work");
    });

    it.each(["estimate", "project", "start", "week"])("changed %s context refuses a late source read", async kind => {
        const read = deferred<typeof regeneratedStages>(); lifecycle.read.mockReturnValue(read.promise);
        const view = open(); view.regenerate();
        if (kind === "estimate") view.revise({ estimate });
        if (kind === "project") view.revise({ projectId: "different-project" });
        if (kind === "start") view.change(node => node.type === "input" && node.props.type === "date", "2026-10-26");
        if (kind === "week") view.week(6);
        read.resolve(regeneratedStages); await settle(view);
        expect(lifecycle.proposalWrite).not.toHaveBeenCalled(); expect(view.names()).toContain("Demo");
        expect(lifecycle.success).not.toHaveBeenCalled();
    });

    it("serializes behind an already in-flight autosave and avoids overwriting a newer subsequent edit", async () => {
        const oldSave = deferred<{ success: true }>(); lifecycle.draftWrite.mockReturnValueOnce(oldSave.promise);
        lifecycle.read.mockResolvedValue(regeneratedStages);
        const view = open(); view.change(nameInput("Demo"), "First edit");
        await vi.advanceTimersByTimeAsync(500); view.regenerate(); await settle(view);
        expect(lifecycle.proposalWrite).not.toHaveBeenCalled();
        view.change(nameInput("First edit"), "Latest edit");
        oldSave.resolve({ success: true }); await settle(view);
        expect(lifecycle.proposalWrite).not.toHaveBeenCalled(); expect(view.names()).toContain("Latest edit");
    });

    it("waits for an earlier autosave before the single confirmed regeneration write", async () => {
        const oldSave = deferred<{ success: true }>(); lifecycle.draftWrite.mockReturnValueOnce(oldSave.promise);
        lifecycle.read.mockResolvedValue(regeneratedStages);
        const view = open(); view.change(nameInput("Demo"), "Reviewed current stage");
        await vi.advanceTimersByTimeAsync(500); view.regenerate(); await settle(view);
        expect(lifecycle.proposalWrite).not.toHaveBeenCalled();
        oldSave.resolve({ success: true }); await settle(view);
        expect(lifecycle.proposalWrite).toHaveBeenCalledTimes(1);
        expect(view.names()).toContain("Reviewed estimate section");
        await vi.advanceTimersByTimeAsync(1000); expect(lifecycle.draftWrite).toHaveBeenCalledTimes(1);
    });

    it("a pending opening read cannot overwrite explicitly regenerated stages", async () => {
        const openingRead = deferred<typeof regeneratedStages>();
        lifecycle.read.mockReturnValueOnce(openingRead.promise).mockResolvedValue(regeneratedStages);
        const view = open([], null, false); view.regenerate(); await settle(view);
        expect(view.names()).toContain("Reviewed estimate section");
        openingRead.resolve([{ ...regeneratedStages[0], name: "Obsolete opening" }]); await settle(view);
        expect(view.names()).toContain("Reviewed estimate section"); expect(view.names()).not.toContain("Obsolete opening");
        await vi.advanceTimersByTimeAsync(1000); expect(lifecycle.draftWrite).not.toHaveBeenCalled();
    });

    it("a response for a departed project cannot publish or report success in the new project", async () => {
        const saved = deferred<void>(); lifecycle.proposalWrite.mockReturnValue(saved.promise);
        lifecycle.read.mockResolvedValue(regeneratedStages);
        const view = open(); view.regenerate(); await settle(view);
        view.revise({ projectId: "different-project" });
        saved.resolve(); await settle(view);
        expect(view.names()).toContain("Demo"); expect(lifecycle.success).not.toHaveBeenCalled();
        expect(view.notices()).toEqual([]);
    });

    it("late successful regeneration never replaces newer edits; their existing autosave writes after it", async () => {
        const saved = deferred<void>(); lifecycle.proposalWrite.mockReturnValue(saved.promise);
        lifecycle.read.mockResolvedValue(regeneratedStages);
        const view = open(); view.regenerate(); await settle(view);
        view.change(nameInput("Demo"), "Newer after request");
        await vi.advanceTimersByTimeAsync(500);
        expect(lifecycle.draftWrite).not.toHaveBeenCalled();
        saved.resolve(); await settle(view);
        expect(view.names()).toContain("Newer after request"); expect(lifecycle.success).not.toHaveBeenCalled();
        expect(view.notices().join(" ")).toContain("does not confirm they are saved");
        expect(lifecycle.draftWrite).toHaveBeenCalledExactlyOnceWith("opening-check", [{ ...stages[0], name: "Newer after request" }], "2026-10-19");
    });

    it("late failed regeneration retains newer edits and uncertainty without retrying", async () => {
        const saved = deferred<void>(); lifecycle.proposalWrite.mockReturnValue(saved.promise);
        lifecycle.read.mockResolvedValue(regeneratedStages);
        const view = open(); view.regenerate(); await settle(view);
        view.change(nameInput("Demo"), "Newer after request");
        saved.reject(new Error("lost response")); await settle(view);
        expect(view.names()).toContain("Newer after request"); expect(view.notices().join(" ")).toContain("may already have saved");
        view.regenerate(); await settle(view); expect(lifecycle.proposalWrite).toHaveBeenCalledTimes(1);
    });

    it.each(["read", "save"])("unmount during %s suppresses late replacement, notices and success", async stage => {
        const read = deferred<typeof regeneratedStages>(); const saved = deferred<void>();
        lifecycle.read.mockReturnValue(read.promise); lifecycle.proposalWrite.mockReturnValue(saved.promise);
        const view = open(); view.regenerate();
        if (stage === "save") { read.resolve(regeneratedStages); await settle(view); }
        view.unmount(); read.resolve(regeneratedStages); saved.resolve(); await settle(view);
        expect(lifecycle.success).not.toHaveBeenCalled(); expect(lifecycle.error).not.toHaveBeenCalled();
        expect(view.names()).toContain("Demo");
        expect(lifecycle.proposalWrite).toHaveBeenCalledTimes(stage === "save" ? 1 : 0);
    });

    it("local fallback keeps its existing autosave, without claiming an acknowledged save", async () => {
        const view = open(stages, estimate); view.regenerate(); await settle(view);
        expect(view.names()).toContain("Carpentry"); expect(lifecycle.proposalWrite).not.toHaveBeenCalled();
        expect(lifecycle.success).toHaveBeenCalledExactlyOnceWith("Estimate stages prepared; existing programme autosave will save them");
        expect(lifecycle.draftWrite).not.toHaveBeenCalled(); await vi.advanceTimersByTimeAsync(500);
        expect(lifecycle.draftWrite).toHaveBeenCalledTimes(1);
    });

    it("empty estimate keeps current stages without any write or success", async () => {
        const view = open(); view.regenerate(); await settle(view);
        expect(view.names()).toContain("Demo"); expect(lifecycle.success).not.toHaveBeenCalled();
        expect(lifecycle.error).toHaveBeenCalledWith(expect.stringContaining("No labour hours found"));
        expect(lifecycle.proposalWrite).not.toHaveBeenCalled(); expect(lifecycle.draftWrite).not.toHaveBeenCalled();
    });
});

describe("programme Save and autosave operation-scoped status", () => {
    it("labels explicit Save separately from autosave and writes once", async () => {
        const saved = deferred<void>(); lifecycle.proposalWrite.mockReturnValue(saved.promise);
        const view = open(); view.save();
        expect(view.saveStatus()).toMatchObject({ "data-programme-save-state": "saving", children: "Saving programme to proposal...", "aria-live": "polite" });
        saved.resolve(); await settle(view);
        expect(view.saveStatus()).toMatchObject({ "data-programme-save-state": "saved", children: expect.stringMatching(/^Programme saved to proposal at \d{1,2}:\d{2}/) });
        expect(lifecycle.success).toHaveBeenCalledExactlyOnceWith("Programme saved to proposal");
        await vi.advanceTimersByTimeAsync(1000); view.unmount();
        expect(lifecycle.proposalWrite).toHaveBeenCalledExactlyOnceWith("opening-check", stages, undefined, "2026-10-19");
        expect(lifecycle.draftWrite).not.toHaveBeenCalled();
    });

    it("retains the 500ms debounce and labels only the acknowledged automatic save", async () => {
        const saved = deferred<{ success: true }>(); lifecycle.draftWrite.mockReturnValue(saved.promise);
        const view = open(); view.change(nameInput("Demo"), "Autosave edit");
        await vi.advanceTimersByTimeAsync(499); expect(lifecycle.draftWrite).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1); view.flush();
        expect(view.saveStatus()).toMatchObject({ children: "Auto-saving changes..." });
        saved.resolve({ success: true }); await settle(view);
        expect(view.saveStatus()).toMatchObject({ children: expect.stringMatching(/^Changes auto-saved at \d{1,2}:\d{2}/) });
        expect(lifecycle.success).not.toHaveBeenCalled();
    });

    it.each(["manual", "auto"])("%s returned refusal keeps stages and does not claim failure of newer work", async kind => {
        const refusal = { success: false as const, error: "Controlled refusal" };
        lifecycle.draftWrite.mockResolvedValue(refusal);
        lifecycle.proposalWrite.mockRejectedValue(new Error(refusal.error));
        const view = open();
        if (kind === "manual") view.save();
        else { view.change(nameInput("Demo"), "Refused draft"); await vi.advanceTimersByTimeAsync(500); }
        await settle(view);
        expect(view.saveStatus()).toMatchObject(
            kind === "manual"
                ? { "data-programme-save-state": "uncertain", children: expect.stringContaining("may already have completed") }
                : { "data-programme-save-state": "error", children: "Save not confirmed. Current stages remain on screen." },
        );
        expect(lifecycle.error).toHaveBeenCalledExactlyOnceWith(
            kind === "manual" ? expect.stringContaining("may already have completed") : "Controlled refusal",
        );
        expect(lifecycle.success).not.toHaveBeenCalled();
        expect(view.names()).toContain(kind === "manual" ? "Demo" : "Refused draft");
        const calls = kind === "manual" ? lifecycle.proposalWrite : lifecycle.draftWrite;
        await vi.advanceTimersByTimeAsync(5000); expect(calls).toHaveBeenCalledTimes(1);
    });

    it.each(["manual", "auto"])("%s rejected response is caught, stays uncertain and does not retry itself", async kind => {
        lifecycle.draftWrite.mockRejectedValue(new Error("connection lost after write"));
        lifecycle.proposalWrite.mockRejectedValue(new Error("connection lost after write"));
        const view = open();
        if (kind === "manual") view.save();
        else { view.change(nameInput("Demo"), "Uncertain draft"); await vi.advanceTimersByTimeAsync(500); }
        await settle(view);
        expect(view.saveStatus()).toMatchObject({ "data-programme-save-state": "uncertain", children: expect.stringContaining("may already have completed") });
        expect(lifecycle.error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("may already have completed"));
        expect(lifecycle.success).not.toHaveBeenCalled();
        const calls = kind === "manual" ? lifecycle.proposalWrite : lifecycle.draftWrite;
        await vi.advanceTimersByTimeAsync(5000); expect(calls).toHaveBeenCalledTimes(1);
    });

    it("a manual acknowledgement cannot call a newer unsent name edit saved", async () => {
        const saved = deferred<void>(); lifecycle.proposalWrite.mockReturnValueOnce(saved.promise);
        const view = open(); view.save(); view.change(nameInput("Demo"), "Newer unsent");
        saved.resolve(); await settle(view);
        expect(view.saveStatus()).toMatchObject({ "data-programme-save-state": "changed" });
        expect(lifecycle.success).not.toHaveBeenCalled(); expect(view.names()).toContain("Newer unsent");
        await vi.advanceTimersByTimeAsync(500); await settle(view);
        expect(view.saveStatus()).toMatchObject({ children: expect.stringMatching(/^Changes auto-saved at \d{1,2}:\d{2}/) });
        expect(lifecycle.proposalWrite).toHaveBeenCalledTimes(1);
        expect(lifecycle.draftWrite).toHaveBeenCalledTimes(1);
    });

    it("a saved label disappears immediately on a new edit rather than waiting for the debounce", async () => {
        const view = open(); view.save(); await settle(view);
        expect(view.saveStatus()).toMatchObject({ children: expect.stringMatching(/^Programme saved to proposal at \d{1,2}:\d{2}/) });
        view.change(nameInput("Demo"), "Not yet sent");
        expect(view.saveStatus()).toMatchObject({ children: "Current changes are not yet confirmed saved." });
        expect(lifecycle.proposalWrite).toHaveBeenCalledTimes(1);
        expect(lifecycle.draftWrite).not.toHaveBeenCalled();
    });

    it.each(["success", "refusal", "rejection"])("late %s from an older autosave cannot relabel a pending newer one", async outcome => {
        const older = deferred<{ success: boolean; error?: string }>();
        const newer = deferred<{ success: true }>();
        lifecycle.draftWrite.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
        const view = open(); view.change(nameInput("Demo"), "First"); await vi.advanceTimersByTimeAsync(500);
        view.change(nameInput("First"), "Second"); await vi.advanceTimersByTimeAsync(500); view.flush();
        if (outcome === "rejection") older.reject(new Error("old rejection"));
        else older.resolve(outcome === "success" ? { success: true } : { success: false, error: "old refusal" });
        await settle(view);
        expect(view.saveStatus()).toMatchObject({ children: "Auto-saving changes..." });
        expect(lifecycle.error).not.toHaveBeenCalled(); expect(lifecycle.success).not.toHaveBeenCalled();
        newer.resolve({ success: true }); await settle(view);
        expect(view.saveStatus()).toMatchObject({ children: expect.stringMatching(/^Changes auto-saved at \d{1,2}:\d{2}/) });
        expect(lifecycle.draftWrite).toHaveBeenCalledTimes(2); expect(lifecycle.draftWrite.mock.calls[1][1][0].name).toBe("Second");
    });

    it("a manual caller sharing the newer automatic queue receipt cannot mislabel it manual Save", async () => {
        const older = deferred<void>(); lifecycle.proposalWrite.mockReturnValueOnce(older.promise);
        const view = open(); view.save(); view.change(nameInput("Demo"), "Newest automatic");
        await vi.advanceTimersByTimeAsync(500); older.resolve(); await settle(view);
        expect(view.saveStatus()).toMatchObject({ children: expect.stringMatching(/^Changes auto-saved at \d{1,2}:\d{2}/) });
        expect(lifecycle.success).not.toHaveBeenCalled();
        expect(lifecycle.proposalWrite).toHaveBeenCalledTimes(1);
        expect(lifecycle.draftWrite).toHaveBeenCalledTimes(1);
    });

    it("keeps a confirmed save time visible and tracks the next save", async () => {
        const newer = deferred<{ success: true }>();
        lifecycle.draftWrite.mockResolvedValueOnce({ success: true }).mockReturnValueOnce(newer.promise);
        const view = open(); view.save(); await settle(view);
        await vi.advanceTimersByTimeAsync(1000); view.change(nameInput("Demo"), "Later edit");
        await vi.advanceTimersByTimeAsync(500); view.flush();
        expect(view.saveStatus()?.children).toMatch(/Auto-saving changes|^Changes auto-saved at/);
        newer.resolve({ success: true }); await settle(view);
        expect(view.saveStatus()).toMatchObject({ children: expect.stringMatching(/^Changes auto-saved at \d{1,2}:\d{2}/) });
        const savedStatus = view.saveStatus();
        await vi.advanceTimersByTimeAsync(3000);
        expect(view.saveStatus()).toEqual(savedStatus);
    });

    it("a changed start date is not confirmed saved by an older response", async () => {
        const saved = deferred<void>(); lifecycle.proposalWrite.mockReturnValueOnce(saved.promise);
        const view = open(); view.save(); view.change(node => node.type === "input" && node.props.type === "date", "2026-10-26");
        saved.resolve(); await settle(view);
        expect(view.saveStatus()).toMatchObject({ "data-programme-save-state": "changed" });
        expect(lifecycle.success).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(500); await settle(view);
        expect(lifecycle.draftWrite.mock.calls[0][2]).toBe("2026-10-26");
    });

    it("old Save handlers and duplicate clicks do not save stale or duplicate snapshots", async () => {
        const saved = deferred<void>(); lifecycle.proposalWrite.mockReturnValueOnce(saved.promise);
        const view = open(); const oldSave = view.saveHandler();
        view.change(nameInput("Demo"), "Current draft"); oldSave(); view.flush();
        expect(lifecycle.proposalWrite).not.toHaveBeenCalled();
        view.save(); view.save(); expect(lifecycle.proposalWrite).toHaveBeenCalledTimes(1);
        saved.resolve(); await settle(view); await vi.advanceTimersByTimeAsync(1000);
        view.unmount(); expect(lifecycle.proposalWrite).toHaveBeenCalledTimes(1);
    });

    it.each(["success", "rejection"])("unmount during manual %s suppresses late notices and preserves the existing one write", async outcome => {
        const saved = deferred<void>(); lifecycle.proposalWrite.mockReturnValue(saved.promise);
        const view = open(); view.save(); view.unmount();
        if (outcome === "success") saved.resolve(); else saved.reject(new Error("late"));
        await settle(view);
        expect(lifecycle.success).not.toHaveBeenCalled(); expect(lifecycle.error).not.toHaveBeenCalled();
        expect(lifecycle.proposalWrite).toHaveBeenCalledTimes(1);
    });

    describe("CON-044 pending draft vs published tracking", () => {
        function openLiveTracking(view: ReturnType<typeof open>) {
            const toggle = view.nodes().find(node => node.type === "button"
                && typeof node.props.children === "string" && node.props.children.includes("Live Tracking"));
            expect(toggle).toBeDefined();
            (toggle!.props.onClick as () => void)();
            view.flush();
            const panel = view.nodes().find(node => typeof node.type === "function" && node.props.onPhasesChange);
            expect(panel).toBeDefined();
            return elements((panel!.type as (props: unknown) => ReactElement)(panel!.props));
        }

        it("opens the draft plan with published tracking instead of stale draft pct", async () => {
            const published = [{ ...stages[0], pct_complete: 60 }];
            const staleDraft = {
                phases: [{ ...stages[0], pct_complete: 5 }],
                start_date: "2026-10-19",
                saved_at: "2026-10-18T08:00:00.000Z",
            };
            const view = open(published, null, true, "2026-10-19", undefined, { programme_planner_draft: staleDraft });
            await settle(view);
            const range = openLiveTracking(view).find(node => node.type === "input" && node.props.type === "range");
            expect(range?.props.value).toBe(60);
        });

        it("writes tracking to programme_phases and planning to draft when a pending draft exists", async () => {
            const published = [{ ...stages[0], pct_complete: 0 }];
            const pending = {
                phases: [{ ...stages[0], startOffset: 7, pct_complete: 99 }],
                start_date: "2026-10-19",
                saved_at: "2026-10-18T08:00:00.000Z",
            };
            const view = open(published, null, true, "2026-10-19", undefined, { programme_planner_draft: pending });
            await settle(view);
            const range = openLiveTracking(view).find(node => node.type === "input" && node.props.type === "range")!;
            (range.props.onChange as (event: { target: { value: string } }) => void)({ target: { value: "35" } });
            view.flush();
            lifecycle.draftWrite.mockClear();
            lifecycle.trackingWrite.mockClear();
            await vi.advanceTimersByTimeAsync(500);
            await settle(view);
            expect(lifecycle.trackingWrite).toHaveBeenCalledTimes(1);
            expect(lifecycle.trackingWrite.mock.calls[0][1][0].pct_complete).toBe(35);
            expect(lifecycle.trackingWrite.mock.calls[0][1][0].name).toBe("Demo");
            expect(lifecycle.draftWrite).toHaveBeenCalledTimes(1);
            expect(lifecycle.draftWrite.mock.calls[0][1][0]).toMatchObject({ name: "Demo", startOffset: 7 });
            expect(lifecycle.draftWrite.mock.calls[0][1][0]).not.toHaveProperty("pct_complete");
        });

        it("still publishes tracking when only the draft start date differs", async () => {
            const published = [{ ...stages[0], pct_complete: 0 }];
            const pending = {
                phases: [{ ...stages[0], startOffset: 7 }],
                start_date: "2026-10-26",
                saved_at: "2026-10-18T08:00:00.000Z",
            };
            const view = open(published, null, true, "2026-10-19", undefined, { programme_planner_draft: pending });
            await settle(view);
            const range = openLiveTracking(view).find(node => node.type === "input" && node.props.type === "range")!;
            (range.props.onChange as (event: { target: { value: string } }) => void)({ target: { value: "35" } });
            view.flush();
            lifecycle.trackingWrite.mockClear();
            lifecycle.draftWrite.mockClear();
            await vi.advanceTimersByTimeAsync(500);
            await settle(view);
            expect(lifecycle.trackingWrite).toHaveBeenCalledTimes(1);
            expect(lifecycle.trackingWrite.mock.calls[0][1][0].pct_complete).toBe(35);
            expect(lifecycle.trackingWrite.mock.calls[0][2]).toBe("2026-10-19");
            expect(lifecycle.draftWrite).toHaveBeenCalledTimes(1);
            expect(lifecycle.draftWrite.mock.calls[0][2]).toBe("2026-10-26");
        });

        it("manual save publishes duplicate stages when none have tracking", async () => {
            const published = [
                { ...stages[0], name: "Snagging" },
                { ...stages[0], name: "Snagging", startOffset: 7 },
            ];
            const view = open(published, null, true, "2026-10-19");
            await settle(view);
            lifecycle.proposalWrite.mockClear();
            view.save();
            await settle(view);
            expect(lifecycle.proposalWrite).toHaveBeenCalledTimes(1);
        });

        it("skips tracking publish but keeps drafting when a tracked stage was renamed or resized", async () => {
            const published = [{ ...stages[0], pct_complete: 60 }];
            const pending = {
                phases: [{ ...stages[0], name: "Renamed demo", startOffset: 0 }],
                start_date: "2026-10-19",
                saved_at: "2026-10-18T08:00:00.000Z",
            };
            const view = open(published, null, true, "2026-10-19", undefined, { programme_planner_draft: pending });
            await settle(view);
            expect(view.notices().some(text => String(text).includes("Live tracking could not be matched"))).toBe(true);
            view.change(nameInput("Renamed demo"), "Renamed demo");
            const range = openLiveTracking(view).find(node => node.type === "input" && node.props.type === "range")!;
            (range.props.onChange as (event: { target: { value: string } }) => void)({ target: { value: "35" } });
            view.flush();
            lifecycle.trackingWrite.mockClear();
            lifecycle.draftWrite.mockClear();
            lifecycle.error.mockClear();
            await vi.advanceTimersByTimeAsync(500);
            await settle(view);
            expect(lifecycle.trackingWrite).not.toHaveBeenCalled();
            expect(lifecycle.draftWrite).toHaveBeenCalledTimes(1);
            expect(lifecycle.draftWrite.mock.calls[0][1][0]).toMatchObject({ name: "Renamed demo" });
            expect(lifecycle.error).toHaveBeenCalledWith(PROGRAMME_TRACKING_ASSOCIATION_ERROR);
            expect(view.saveStatus()?.["data-programme-save-state"]).toBe("error");
            expect(view.names()).toContain("Renamed demo");
        });

        it("does not write an editable draft start into published tracking when the job has no saved start_date", async () => {
            const pattern = { version: 1, weekdays: [1, 2, 3, 4, 5] };
            const published = [{ ...stages[0], pct_complete: 0 }];
            const pending = {
                phases: [{ ...stages[0] }],
                start_date: "2026-12-07",
                saved_at: "2026-10-18T08:00:00.000Z",
            };
            const view = open(published, null, true, null, pattern, { programme_planner_draft: pending });
            await settle(view);
            const range = openLiveTracking(view).find(node => node.type === "input" && node.props.type === "range")!;
            (range.props.onChange as (event: { target: { value: string } }) => void)({ target: { value: "35" } });
            view.flush();
            lifecycle.trackingWrite.mockClear();
            lifecycle.draftWrite.mockClear();
            await vi.advanceTimersByTimeAsync(500);
            await settle(view);
            expect(lifecycle.trackingWrite).toHaveBeenCalledTimes(1);
            expect(lifecycle.trackingWrite.mock.calls[0][2]).toBeUndefined();
            expect(lifecycle.trackingWrite.mock.calls[0][1][0].pct_complete).toBe(35);
        });

        it("autosaves planning together with a visible tracking refusal when progress and planning both change under ambiguous identity", async () => {
            const pattern = { version: 1, weekdays: [1, 2, 3, 4, 5] };
            const snagging = { ...stages[0], name: "Snagging", pct_complete: 10 };
            const published = [snagging, { ...snagging, startOffset: 7, pct_complete: 0 }];
            const view = open(published, null, true, "2026-10-19", pattern);
            await settle(view);
            view.change(nameInput("Snagging"), "Snagging west");
            const range = openLiveTracking(view).find(node => node.type === "input" && node.props.type === "range")!;
            (range.props.onChange as (event: { target: { value: string } }) => void)({ target: { value: "40" } });
            view.flush();
            lifecycle.trackingWrite.mockClear();
            lifecycle.draftWrite.mockClear();
            lifecycle.error.mockClear();
            await vi.advanceTimersByTimeAsync(500);
            await settle(view);
            expect(lifecycle.trackingWrite).not.toHaveBeenCalled();
            expect(lifecycle.draftWrite).toHaveBeenCalledTimes(1);
            expect(lifecycle.draftWrite.mock.calls[0][1][0]).toMatchObject({ name: "Snagging west" });
            expect(lifecycle.error).toHaveBeenCalledWith(PROGRAMME_TRACKING_ASSOCIATION_ERROR);
            expect(view.saveStatus()?.["data-programme-save-state"]).toBe("error");
        });
    });

    it("departing project refuses a late success and a stale handler", async () => {
        const saved = deferred<void>(); lifecycle.proposalWrite.mockReturnValue(saved.promise);
        const view = open(); const oldSave = view.saveHandler(); view.save();
        view.revise({ projectId: "other-project" }); saved.resolve(); await settle(view);
        oldSave(); view.flush();
        expect(lifecycle.success).not.toHaveBeenCalled(); expect(lifecycle.error).not.toHaveBeenCalled();
        expect(lifecycle.proposalWrite).toHaveBeenCalledTimes(1);
    });
});

// D198 ordinary manual reversion: controller + existing serial queue over mock stored drafts.
function revertStages(count:number):PlannerPhase[]{
    return Array.from({length:count},(_,i)=>({name:`Revert stage ${i+1}`,calculatedDays:5,manualDays:5,manhours:40,startOffset:i*7,...(i?{dependsOn:[i-1]}:{})}));
}
for(const count of [6,16])for(const edit of ["name","start date"]){
    it(`${count} stages: manually reverting ${edit} survives fresh reopening after an earlier autosave`,async()=>{
        const original=revertStages(count);let stored:Record<string,unknown>|null=null;
        lifecycle.draftWrite.mockImplementation(async(_id,phases,start)=>{stored={phases,start_date:start,saved_at:"2026-10-19T08:00:00.000Z"};return {success:true};});
        const view=open(original);
        if(edit==="name")view.change(nameInput("Revert stage 1"),"Changed stage");
        else view.change(n=>n.type==="input"&&n.props.type==="date","2026-11-02");
        await vi.advanceTimersByTimeAsync(500);await settle(view);expect(stored).not.toBeNull();
        if(edit==="name")view.change(nameInput("Changed stage"),"Revert stage 1");
        else view.change(n=>n.type==="input"&&n.props.type==="date","2026-10-19");
        await vi.advanceTimersByTimeAsync(500);await settle(view);
        view.unmount();lifecycle.slots=[];lifecycle.cursor=0;lifecycle.pending=[];lifecycle.dirty=false;
        const reopened=open(original,null,true,"2026-10-19",undefined,{programme_planner_draft:stored});
        expect(reopened.names()).toEqual(original.map(p=>p.name));expect(reopened.startDateInput()).toBe("2026-10-19");
        expect(lifecycle.draftWrite.mock.calls.at(-1)?.[1]).toEqual(original);
    });
}
it("a refused ordinary revert write cannot say it was saved",async()=>{
    const view=open(revertStages(6));view.change(nameInput("Revert stage 1"),"Changed stage");
    await vi.advanceTimersByTimeAsync(500);await settle(view);
    lifecycle.draftWrite.mockResolvedValueOnce({success:false,error:"Revert refused"});
    view.change(nameInput("Changed stage"),"Revert stage 1");await vi.advanceTimersByTimeAsync(500);await settle(view);
    expect(view.saveStatus()?.["data-programme-save-state"]).toBe("error");
    expect(view.names()).toContain("Revert stage 1");
});
it("navigation before the revert debounce still flushes the reverted exact phase array",async()=>{
    const original=revertStages(6);const view=open(original);view.change(nameInput("Revert stage 1"),"Changed stage");
    await vi.advanceTimersByTimeAsync(500);await settle(view);
    view.change(nameInput("Changed stage"),"Revert stage 1");view.unmount();
    for(let i=0;i<24;i++)await Promise.resolve();
    expect(lifecycle.draftWrite.mock.calls.at(-1)?.[1]).toEqual(original);
});
it("an older in-flight edit cannot leave its draft behind after a later manual reversion",async()=>{
    const original=revertStages(16);let finish:(v:{success:true})=>void=()=>{throw Error("edit not started");};
    lifecycle.draftWrite.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    const view=open(original);view.change(nameInput("Revert stage 1"),"Changed stage");await vi.advanceTimersByTimeAsync(500);await settle(view);
    expect(lifecycle.draftWrite).toHaveBeenCalledTimes(1);
    view.change(nameInput("Changed stage"),"Revert stage 1");await vi.advanceTimersByTimeAsync(500);await settle(view);
    finish({success:true});await settle(view);await settle(view);
    expect(lifecycle.draftWrite.mock.calls.at(-1)?.[1]).toEqual(original);
});

// D198 tracking plus a real planning reversion, using the actual component queue.
function changeTrackingSnapshot(view:ReturnType<typeof open>,phases:PlannerPhase[]){
    let panel=view.nodes().find(n=>typeof n.type==="function"&&n.props.onPhasesChange);
    if(!panel){
        const toggle=view.nodes().find(n=>n.type==="button"&&typeof n.props.children==="string"&&n.props.children.includes("Live Tracking"));
        expect(toggle).toBeDefined();(toggle!.props.onClick as ()=>void)();view.flush();
        panel=view.nodes().find(n=>typeof n.type==="function"&&n.props.onPhasesChange);
    }
    expect(panel).toBeDefined();(panel!.props.onPhasesChange as (p:PlannerPhase[])=>void)(phases);view.flush();
}
function trackingDraftStore(original:PlannerPhase[],initial:{phases:PlannerPhase[];start_date:string;saved_at:string}|null=null){
    let published=original;let stored=initial;
    lifecycle.draftWrite.mockImplementation(async(_id,phases,start)=>{stored={phases,start_date:start,saved_at:"2026-10-19T08:00:00.000Z"};return {success:true};});
    lifecycle.trackingWrite.mockImplementation(async(_id,phases)=>{published=phases;return {success:true};});
    lifecycle.draftClear.mockImplementation(async(_id,phases,start)=>{
        if(stored&&!programmePlanningChanged(stored.phases,phases,stored.start_date,start))stored=null;
        return {success:true};
    });
    return {published:()=>published,stored:()=>stored};
}
for(const count of [6,16])for(const edit of ["offset","start date"]){
    it(`${count} stages: reverting ${edit} with progress clears the older draft and reopens exact planning plus tracking`,async()=>{
        const original=revertStages(count);const store=trackingDraftStore(original);const view=open(original);
        if(edit==="offset")changeTrackingSnapshot(view,original.map((p,i)=>i? p:{...p,startOffset:3}));
        else view.change(n=>n.type==="input"&&n.props.type==="date","2026-11-02");
        await vi.advanceTimersByTimeAsync(500);await settle(view);expect(store.stored()).not.toBeNull();
        if(edit==="start date")view.change(n=>n.type==="input"&&n.props.type==="date","2026-10-19");
        changeTrackingSnapshot(view,original.map((p,i)=>i?p:{...p,pct_complete:35}));
        await vi.advanceTimersByTimeAsync(500);await settle(view);
        expect(store.stored()).toBeNull();expect(store.published()[0]).toMatchObject({...original[0],pct_complete:35});
        expect(lifecycle.draftWrite).toHaveBeenCalledTimes(2);expect(view.saveStatus()?.["data-programme-save-state"]).toBe("saved");
        view.unmount();lifecycle.slots=[];lifecycle.cursor=0;lifecycle.pending=[];lifecycle.dirty=false;
        const reopened=open(store.published(),null,true,"2026-10-19",undefined,{programme_planner_draft:store.stored()});
        expect(reopened.names()).toEqual(original.map(p=>p.name));expect(reopened.startDateInput()).toBe("2026-10-19");
        expect(lifecycle.trackingWrite.mock.calls.at(-1)?.[1]).toEqual(original.map((p,i)=>i?p:{...p,pct_complete:35}));
    });
}
it("ordinary tracking without an earlier different draft keeps clear-only policy",async()=>{
    const original=revertStages(6);trackingDraftStore(original);const view=open(original);
    changeTrackingSnapshot(view,original.map((p,i)=>i?p:{...p,pct_complete:35}));await vi.advanceTimersByTimeAsync(500);await settle(view);
    expect(lifecycle.draftWrite).not.toHaveBeenCalled();expect(lifecycle.draftClear).toHaveBeenCalledTimes(1);
    expect(view.saveStatus()?.["data-programme-save-state"]).toBe("saved");
});
for(const failure of ["restored draft","clear"]){
    it(`tracking reversion ${failure} refusal never confirms Saved`,async()=>{
        const original=revertStages(6);const store=trackingDraftStore(original);const view=open(original);
        changeTrackingSnapshot(view,original.map((p,i)=>i?p:{...p,startOffset:3}));await vi.advanceTimersByTimeAsync(500);await settle(view);
        if(failure==="restored draft")lifecycle.draftWrite.mockResolvedValueOnce({success:false,error:"Restoration refused"});
        else lifecycle.draftClear.mockResolvedValueOnce({success:false,error:"Clear refused"});
        changeTrackingSnapshot(view,original.map((p,i)=>i?p:{...p,pct_complete:35}));await vi.advanceTimersByTimeAsync(500);await settle(view);
        expect(view.saveStatus()?.["data-programme-save-state"]).toBe("error");expect(view.names()).toEqual(original.map(p=>p.name));
        expect(store.published()[0]).toMatchObject({pct_complete:35});
        if(failure==="restored draft")expect(lifecycle.draftClear).not.toHaveBeenCalled();
    });
}
it("failed tracking cannot overwrite or clear the prior planner draft",async()=>{
    const original=revertStages(16);const store=trackingDraftStore(original);const view=open(original);
    changeTrackingSnapshot(view,original.map((p,i)=>i?p:{...p,startOffset:3}));await vi.advanceTimersByTimeAsync(500);await settle(view);
    lifecycle.trackingWrite.mockResolvedValueOnce({success:false,error:"Tracking refused"});
    changeTrackingSnapshot(view,original.map((p,i)=>i?p:{...p,pct_complete:35}));await vi.advanceTimersByTimeAsync(500);await settle(view);
    expect(lifecycle.draftWrite).toHaveBeenCalledTimes(1);expect(lifecycle.draftClear).not.toHaveBeenCalled();
    expect(store.stored()?.phases[0]).toMatchObject({startOffset:3});expect(view.saveStatus()?.["data-programme-save-state"]).toBe("error");
});

for(const count of [6,16]){
    it(`${count} stages: an opened existing draft reverts with tracking without requiring an earlier write this mount`,async()=>{
        const original=revertStages(count);const pending={phases:original.map((p,i)=>i?p:{...p,startOffset:3}),start_date:"2026-10-19",saved_at:"2026-10-18T08:00:00.000Z"};
        const store=trackingDraftStore(original,pending);const view=open(original,null,true,"2026-10-19",undefined,{programme_planner_draft:pending});
        await settle(view);expect(lifecycle.draftWrite).not.toHaveBeenCalled();
        changeTrackingSnapshot(view,original.map((p,i)=>i?p:{...p,pct_complete:35}));await vi.advanceTimersByTimeAsync(500);await settle(view);
        expect(store.stored()).toBeNull();expect(lifecycle.draftWrite).toHaveBeenCalledTimes(1);
        view.unmount();lifecycle.slots=[];lifecycle.cursor=0;lifecycle.pending=[];lifecycle.dirty=false;
        const reopened=open(store.published(),null,true,"2026-10-19",undefined,{programme_planner_draft:store.stored()});
        expect(reopened.names()).toEqual(original.map(p=>p.name));expect(reopened.startDateInput()).toBe("2026-10-19");
        expect(store.published()).toEqual(original.map((p,i)=>i?p:{...p,pct_complete:35}));
    });
}

// D198: real component state/effects/serial write queue with existing in-memory action mocks.
function removalStages(count:number): PlannerPhase[] {
    return Array.from({length:count},(_,i)=>({name:`Undo stage ${i+1}`,calculatedDays:5,manualDays:5,manhours:40,startOffset:i*7,...(i?{dependsOn:[i-1]}:{})}));
}
function removeSecond(view:ReturnType<typeof open>){
    const remove=view.nodes().find(n=>n.type==="button"&&n.props["aria-label"]==="Remove stage 2: Undo stage 2");
    expect(remove).toBeDefined();(remove!.props.onClick as ()=>void)();view.flush();
}
function undoHandler(view:ReturnType<typeof open>){
    const undo=view.nodes().find(n=>n.type==="button"&&n.props["aria-label"]==="Undo removal of Undo stage 2");
    expect(undo).toBeDefined();return undo!.props.onClick as ()=>void;
}
for(const count of [6,16]){
    it(`${count} stages: Undo restores exact prior names, durations, offsets and dependency indices`,()=>{
        const original=removalStages(count);const view=open(original);removeSecond(view);
        expect(view.names()).not.toContain("Undo stage 2");undoHandler(view)();view.flush();
        expect(view.names()).toEqual(original.map(p=>p.name));
        // A normal autosave later carries the restored exact array; no copied removal logic.
        expect(view.nodes().some(n=>n.props["aria-label"]==="Undo removal of Undo stage 2")).toBe(false);
    });
    it(`${count} stages: ordinary autosave does not expire Undo and restoration uses existing write queue`,async()=>{
        const original=removalStages(count);const view=open(original);removeSecond(view);
        await vi.advanceTimersByTimeAsync(500);await settle(view);
        expect(lifecycle.draftWrite.mock.calls.at(-1)?.[1]).toHaveLength(count-1);
        undoHandler(view)();view.flush();await vi.advanceTimersByTimeAsync(500);await settle(view);
        expect(lifecycle.draftWrite.mock.calls.at(-1)?.[1]).toEqual(original);
    });
}
it.each(["name","date","calendar","viewer","project","manual save","regenerate"])("refuses captured Undo after intervening %s",kind=>{
    const view=open(removalStages(6));removeSecond(view);const stale=undoHandler(view);
    if(kind==="name")view.change(nameInput("Undo stage 1"),"Newer edit");
    if(kind==="date")view.change(n=>n.type==="input"&&n.props.type==="date","2026-11-02");
    if(kind==="calendar")view.week(6);
    if(kind==="viewer")view.revise({plannerDraftViewerScope:"another-viewer"});
    if(kind==="project")view.revise({projectId:"another-project"});
    if(kind==="manual save")view.save();
    if(kind==="regenerate")view.regenerate();
    stale();view.flush();expect(view.names()).not.toContain("Undo stage 2");
});

it.each([6,16])("%i stages: Undo overwrites an already-autosaved removal draft so fresh reopening cannot resurrect the removal",async count=>{
    const original=removalStages(count);
    let stored:Record<string,unknown>|null=null;
    lifecycle.draftWrite.mockImplementation(async(_id,phases,start)=>{stored={phases,start_date:start,saved_at:"2026-10-19T08:00:00.000Z"};return {success:true};});
    const view=open(original);removeSecond(view);await vi.advanceTimersByTimeAsync(500);await settle(view);
    expect(stored).not.toBeNull();
    undoHandler(view)();view.flush();await vi.advanceTimersByTimeAsync(500);await settle(view);
    view.unmount();lifecycle.slots=[];lifecycle.cursor=0;lifecycle.pending=[];lifecycle.dirty=false;
    const reopened=open(original,null,true,"2026-10-19",undefined,{programme_planner_draft:stored});
    expect(reopened.names()).toEqual(original.map(p=>p.name));
});
it("a refused restored-draft write must not claim Undo was saved",async()=>{
    const view=open(removalStages(6));removeSecond(view);await vi.advanceTimersByTimeAsync(500);await settle(view);
    lifecycle.draftWrite.mockResolvedValueOnce({success:false,error:"Restoration refused"});
    undoHandler(view)();view.flush();await vi.advanceTimersByTimeAsync(500);await settle(view);
    expect(view.saveStatus()?.["data-programme-save-state"]).toBe("error");
    expect(view.names()).toContain("Undo stage 2");
});
it("Undo then navigation before debounce flushes the restored planning draft",async()=>{
    const original=removalStages(6);const view=open(original);removeSecond(view);
    await vi.advanceTimersByTimeAsync(500);await settle(view);
    undoHandler(view)();view.flush();view.unmount();
    for(let i=0;i<24;i++)await Promise.resolve();
    expect(lifecycle.draftWrite.mock.calls.at(-1)?.[1]).toEqual(original);
});
it("an older in-flight removal write cannot consume the later Undo restoration",async()=>{
    const original=removalStages(6);let finish:(value:{success:true})=>void=()=>{throw Error("write not started");};
    lifecycle.draftWrite.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    const view=open(original);removeSecond(view);await vi.advanceTimersByTimeAsync(500);await settle(view);
    expect(lifecycle.draftWrite).toHaveBeenCalledTimes(1);
    undoHandler(view)();view.flush();await vi.advanceTimersByTimeAsync(500);await settle(view);
    finish({success:true});await settle(view);await settle(view);
    expect(lifecycle.draftWrite.mock.calls.at(-1)?.[1]).toEqual(original);
});

it("an older confirmed restoration cannot erase a newer Undo token for the same phase array",async()=>{
    const original=removalStages(6);let finish:(v:{success:true})=>void=()=>{throw Error("restore not started");};
    lifecycle.draftWrite.mockResolvedValueOnce({success:true}).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    const view=open(original);removeSecond(view);await vi.advanceTimersByTimeAsync(500);await settle(view);
    undoHandler(view)();view.flush();await vi.advanceTimersByTimeAsync(500);await settle(view);
    expect(lifecycle.draftWrite).toHaveBeenCalledTimes(2);
    removeSecond(view);await vi.advanceTimersByTimeAsync(500);await settle(view);
    undoHandler(view)();view.flush();
    finish({success:true});await settle(view);await settle(view);
    // The queued second removal has now saved; the newer Undo debounce has not fired yet.
    expect(lifecycle.draftWrite.mock.calls.at(-1)?.[1]).toHaveLength(5);
    await vi.advanceTimersByTimeAsync(500);await settle(view);await settle(view);
    expect(lifecycle.draftWrite.mock.calls.at(-1)?.[1]).toEqual(original);
});

it.each([6,16])("%i stages: cancellation creates no Undo; confirmed removal still restores exactly", async count => {
    const original = removalStages(count); const view = open(original);
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    removeSecond(view);
    expect(view.names()).toEqual(original.map(p => p.name));
    expect(view.nodes().some(n => n.props["aria-label"] === "Undo removal of Undo stage 2")).toBe(false);
    await vi.advanceTimersByTimeAsync(500); await settle(view);
    expect(lifecycle.draftWrite).not.toHaveBeenCalled();
    removeSecond(view);
    expect(window.confirm).toHaveBeenLastCalledWith(expect.stringContaining("Remove stage 2: Undo stage 2?"));
    undoHandler(view)(); view.flush();
    await vi.advanceTimersByTimeAsync(500); await settle(view);
    expect(lifecycle.draftWrite.mock.calls.at(-1)?.[1]).toEqual(original);
});

it.each([6,16])("%i stages: Undo plus pending tracking retains restored planning and the guarded clear", async count => {
    const original = removalStages(count); const store = trackingDraftStore(original); const view = open(original);
    const tracked = original.map((phase, index) => index ? phase : { ...phase, pct_complete: 35 });
    // All three editor changes happen before debounce: tracking, confirmed removal, then Undo.
    changeTrackingSnapshot(view, tracked); removeSecond(view); undoHandler(view)(); view.flush();
    await vi.advanceTimersByTimeAsync(500); await settle(view); await settle(view);
    expect(lifecycle.trackingWrite).toHaveBeenCalledTimes(1);
    expect(lifecycle.draftWrite).toHaveBeenCalledTimes(1);
    expect(lifecycle.draftClear).toHaveBeenCalledTimes(1);
    expect(store.stored()).toBeNull();
    expect(store.published()).toEqual(tracked);
    expect(view.saveStatus()?.["data-programme-save-state"]).toBe("saved");
    view.unmount(); lifecycle.slots=[]; lifecycle.cursor=0; lifecycle.pending=[]; lifecycle.dirty=false;
    const reopened = open(store.published(), null, true, "2026-10-19", undefined, { programme_planner_draft: store.stored() });
    expect(reopened.names()).toEqual(original.map(phase => phase.name));
    expect(reopened.startDateInput()).toBe("2026-10-19");
});

// D226: actual planner consumer intent; helper already exists, so baseline fails on missing review UI.
function crewEstimate(count:number,hours:number|null=80,quantity=1):Props['estimate']{
 return {id:'crew-estimate',version_name:'Synthetic',overhead_pct:10,risk_pct:5,profit_pct:15,prelims_pct:10,discount_pct:5,estimate_lines:Array.from({length:count},(_,i)=>({id:`priced-${i}`,trade_section:'Crew stage',quantity,line_total:100,estimate_line_components:hours===null&&i===0?[]:[{component_type:'labour',total_manhours:i===0?hours!:0}]}))} as unknown as Props['estimate'];
}
function crewView(count=12,hours:number|null=80,manualDays:number|null=null,quantity=1){const source=crewEstimate(count,hours,quantity);return Object.assign(open([{name:'Crew stage',calculatedDays:10,manualDays,manhours:hours??0,startOffset:0}],source,true,'2027-01-04'),{source});}
function crewMoney(source:Props['estimate']){const e=source as unknown as Parameters<typeof computeContractSum>[0]&{estimate_lines:Parameters<typeof computeContractSum>[1]};return computeContractSum(e,e.estimate_lines);}
function reviewCrew(view:ReturnType<typeof open>){const button=view.nodes().find(n=>n.props['data-crew-review-open']===true);expect(button,'actual planner exposes explicit crew-duration review').toBeDefined();(button!.props.onClick as()=>void)();view.flush();}
function crewField(view:ReturnType<typeof open>,label:string,value:string){view.change(n=>n.props['aria-label']===label,value);}
function crewResult(view:ReturnType<typeof open>){return view.nodes().find(n=>'data-crew-derived-days'in n.props)?.props.children;}
function crewApply(view:ReturnType<typeof open>){return view.nodes().find(n=>'data-crew-review-apply'in n.props)!;}
for(const count of[12,55])it(`D226 ${count} priced lines:80h crew2×8 gives5days only after Apply`,async()=>{
 const view=crewView(count),money=crewMoney(view.source),sourceBefore=JSON.stringify(view.source),before=JSON.stringify(view.nodes().filter(n=>n.props['aria-label']==='Stage 1 name').map(n=>n.props));reviewCrew(view);crewField(view,'Productive crew size','2');crewField(view,'Productive hours per shift','8');expect(crewResult(view)).toBe(5);expect(lifecycle.draftWrite).not.toHaveBeenCalled();expect(lifecycle.proposalWrite).not.toHaveBeenCalled();expect(before).toBe(JSON.stringify(view.nodes().filter(n=>n.props['aria-label']==='Stage 1 name').map(n=>n.props)));
 (crewApply(view).props.onClick as()=>void)();view.flush();await vi.advanceTimersByTimeAsync(500);await settle(view);expect(lifecycle.draftWrite.mock.calls.at(-1)?.[1][0]).toMatchObject({calculatedDays:5,manualDays:null});expect(lifecycle.proposalWrite).not.toHaveBeenCalled();expect(view.nodes().some(n=>'data-crew-cost-review'in n.props)).toBe(true);expect(crewMoney(view.source)).toEqual(money);expect(JSON.stringify(view.source)).toBe(sourceBefore);
});
it('D226 missing labour hours remain unknown and cannot Apply',()=>{const view=crewView(12,null);reviewCrew(view);crewField(view,'Productive crew size','2');crewField(view,'Productive hours per shift','8');expect(crewResult(view)).toBe('Unknown');expect(crewApply(view).props.disabled).toBe(true);expect(lifecycle.draftWrite).not.toHaveBeenCalled();});
it('D226 explicit zero labour stays0 with honest calendar refusal rather than clamping',()=>{const view=crewView(12,0);reviewCrew(view);crewField(view,'Productive crew size','2');crewField(view,'Productive hours per shift','8');expect(crewResult(view)).toBe(0);expect(crewApply(view).props.disabled).toBe(true);expect(view.nodes().some(n=>'data-crew-duration-refusal'in n.props)).toBe(true);});
it('D226 absent crew and productive hours are blank and refuse until entered',()=>{const view=crewView();reviewCrew(view);expect(view.nodes().find(n=>n.props['aria-label']==='Productive crew size')?.props.value).toBe('');expect(view.nodes().find(n=>n.props['aria-label']==='Productive hours per shift')?.props.value).toBe('');expect(crewApply(view).props.disabled).toBe(true);crewField(view,'Productive crew size','2');expect(crewApply(view).props.disabled).toBe(true);});
it('D226 actual paid-floor programme-cost metadata is not a productive crew',()=>{const estimate=crewEstimate(12)!;const input=parseProgrammeCostInputs({version:2,stages:[{name:'Crew stage',shifts:['day'],costedOperatives:null,crewByShift:{day:null,night:null}}],crews:[],gangFloors:[{shift:'day',minimumPaidGang:20,operativeDayRatePence:10000}],supervision:[],hires:[]});if(!input.ok)throw Error(input.errors.join(';'));const cost={key:'gang:day',description:'Paid minimum gang',quantity:1,unit:'item',unitRatePence:10000,totalPence:10000};const tagged={id:'programme-cost',trade_section:'Preliminaries',description:cost.description,quantity:1,unit:'item',unit_rate:100,line_total:100,notes:programmeCostLineNote(cost,programmeCostSignature([cost]),input.inputs),estimate_line_components:[]};(estimate.estimate_lines as unknown as Array<Record<string,unknown>>).push(tagged);const view=open([{name:'Crew stage',calculatedDays:10,manualDays:null,manhours:80,startOffset:0}],estimate);reviewCrew(view);expect(view.nodes().find(n=>n.props['aria-label']==='Productive crew size')?.props.value).toBe('');expect(crewApply(view).props.disabled).toBe(true);});
it('D226 existing typed manual duration wins only with explicit review-local reason',()=>{const view=crewView(12,80,7);reviewCrew(view);crewField(view,'Productive crew size','2');crewField(view,'Productive hours per shift','8');expect(crewApply(view).props.disabled).toBe(true);crewField(view,'Manual duration reason','Restricted working access');expect(crewResult(view)).toBe(7);expect(crewApply(view).props.disabled).toBe(false);expect(view.nodes().find(n=>n.props['aria-label']==='Manual duration reason')?.props.value).toBe('Restricted working access');});
it('D226 ambiguous parent quantity is unknown instead of guessing a labour basis',()=>{const view=crewView(12,80,null,2);reviewCrew(view);crewField(view,'Productive crew size','2');crewField(view,'Productive hours per shift','8');expect(crewResult(view)).toBe('Unknown');expect(crewApply(view).props.disabled).toBe(true);});
it('D226 opening and typing crew inputs changes no estimate money or saved programme',async()=>{const source=crewEstimate(55),before=JSON.stringify(source);const view=open([{name:'Crew stage',calculatedDays:10,manualDays:null,manhours:80,startOffset:0}],source);reviewCrew(view);crewField(view,'Productive crew size','2');crewField(view,'Productive hours per shift','8');await vi.advanceTimersByTimeAsync(1000);await settle(view);expect(JSON.stringify(source)).toBe(before);expect(lifecycle.draftWrite).not.toHaveBeenCalled();expect(lifecycle.proposalWrite).not.toHaveBeenCalled();});
it('D226 any partial known plus missing labour component makes the stage unknown',()=>{const source=crewEstimate(12)!;source.estimate_lines[0].estimate_line_components.push({component_type:'labour',total_manhours:null} as unknown as NonNullable<Props['estimate']>['estimate_lines'][number]['estimate_line_components'][number]);const view=open([{name:'Crew stage',calculatedDays:10,manualDays:null,manhours:80,startOffset:0}],source);reviewCrew(view);crewField(view,'Productive crew size','2');crewField(view,'Productive hours per shift','8');expect(crewResult(view)).toBe('Unknown');expect(crewApply(view).props.disabled).toBe(true);});
it('D226 prefills only the actual saved single planned crew and its own productive hours',()=>{const source=crewEstimate(55)!;const parsed=parseProgrammeCostInputs({version:2,stages:[{name:'Crew stage',shifts:['day'],costedOperatives:null,crewByShift:{day:'planned',night:null}}],crews:[{id:'planned',name:'Declared pair',shift:'day',operatives:2,productiveHoursPerShift:8}],gangFloors:[{shift:'day',minimumPaidGang:20,operativeDayRatePence:10000}],supervision:[],hires:[]});if(!parsed.ok)throw Error(parsed.errors.join(';'));const cost={key:'gang:day',description:'Paid minimum gang',quantity:1,unit:'item',unitRatePence:10000,totalPence:10000};(source.estimate_lines as unknown as Array<Record<string,unknown>>).push({id:'programme-cost',trade_section:'Preliminaries',description:cost.description,quantity:1,unit:'item',unit_rate:100,line_total:100,notes:programmeCostLineNote(cost,programmeCostSignature([cost]),parsed.inputs),estimate_line_components:[]});const view=open([{name:'Crew stage',calculatedDays:10,manualDays:null,manhours:80,startOffset:0}],source);reviewCrew(view);expect(view.nodes().find(n=>n.props['aria-label']==='Productive crew size')?.props.value).toBe('2');expect(view.nodes().find(n=>n.props['aria-label']==='Productive hours per shift')?.props.value).toBe('8');expect(crewResult(view)).toBe(5);});
it('D226 manual shortfall is visible and the applied review keeps its local reason',()=>{const view=crewView(12,80,3);reviewCrew(view);crewField(view,'Productive crew size','2');crewField(view,'Productive hours per shift','8');crewField(view,'Manual duration reason','Approved additional working arrangement');expect(view.nodes().find(n=>'data-crew-required-hours'in n.props)?.props.children).toBe(80);expect(view.nodes().find(n=>'data-crew-calculated-days'in n.props)?.props.children).toBe(5);expect(view.nodes().find(n=>'data-crew-shortfall-hours'in n.props)?.props.children).toBe(32);expect(crewResult(view)).toBe(3);(crewApply(view).props.onClick as()=>void)();view.flush();expect(view.nodes().find(n=>'data-crew-applied-reason'in n.props)?.props.children).toBe('Approved additional working arrangement');expect(lifecycle.proposalWrite).not.toHaveBeenCalled();});
it('D226 refuses to overwrite an explicit own-start date despite a matching numeric offset',()=>{const phase={name:'Crew stage',calculatedDays:10,manualDays:null,manhours:80,startOffset:0,start_date:'2027-02-01'};const view=open([phase],crewEstimate(12),true,'2027-01-04');reviewCrew(view);crewField(view,'Productive crew size','2');crewField(view,'Productive hours per shift','8');expect(crewApply(view).props.disabled).toBe(true);expect(view.nodes().some(n=>'data-crew-duration-refusal'in n.props)).toBe(true);expect(lifecycle.draftWrite).not.toHaveBeenCalled();});

function placeholderView(count:number,kind:'missing'|'zero'|'partial'='missing',manual:number|null=null){const source=crewEstimate(count,kind==='zero'?0:kind==='partial'?80:null)!;if(kind==='partial')source.estimate_lines[0].estimate_line_components.push({component_type:'labour',total_manhours:null} as unknown as NonNullable<Props['estimate']>['estimate_lines'][number]['estimate_line_components'][number]);return Object.assign(open([{name:'Crew stage',calculatedDays:kind==='partial'?10:5,manualDays:manual,manhours:kind==='partial'?80:0,startOffset:0}],source,true,'2027-01-04'),{source});}
for(const count of[12,55])it(`D228 ${count} missing-hour stage is unknown with a clearly marked unchanged placeholder`,async()=>{const view=placeholderView(count);expect(view.nodes().find(n=>n.props['data-planner-duration-status']===0)?.props.children).toBe('Duration unknown, needs review');expect(view.nodes().find(n=>n.props['data-planner-duration']===0)?.props['data-planner-placeholder']).toBe(true);expect(view.nodes().find(n=>'data-planner-finish-uncertain'in n.props)?.props.children).toBe('Finish not confirmed: programme includes placeholder durations');expect(view.nodes().filter(n=>n.type==='time').map(n=>n.props.dateTime)).toEqual(['2027-01-04','2027-01-08']);await vi.advanceTimersByTimeAsync(1000);await settle(view);expect(lifecycle.draftWrite).not.toHaveBeenCalled();expect(lifecycle.proposalWrite).not.toHaveBeenCalled();});
it('D228 complete explicit labour zero displays known0 without rewriting its legacy calendar span',()=>{const view=placeholderView(12,'zero');expect(view.nodes().find(n=>n.props['data-planner-duration-status']===0)?.props.children).toBe('0 working days (known zero)');expect(view.nodes().find(n=>n.props['data-planner-duration']===0)?.props['data-planner-placeholder']).toBe(true);expect(view.nodes().filter(n=>n.type==='time').map(n=>n.props.dateTime)).toEqual(['2027-01-04','2027-01-08']);expect(lifecycle.draftWrite).not.toHaveBeenCalled();});
it('D228 positive partial subtotal with a missing labour component is not a proved duration',()=>{const view=placeholderView(55,'partial');expect(view.nodes().find(n=>n.props['data-planner-duration-status']===0)?.props.children).toBe('Duration unknown, needs review');expect(view.nodes().some(n=>'data-planner-finish-uncertain'in n.props)).toBe(true);});
it('D228 missing-hour manual choice is retained without inventing a persisted reason',()=>{const view=placeholderView(12,'missing',7);expect(view.nodes().find(n=>n.props['data-planner-duration-status']===0)?.props.children).toBe('Duration unknown, needs review');expect(view.nodes().find(n=>n.props['aria-label']==='Working days for stage 1: Crew stage')?.props.value).toBe(7);expect(view.nodes().find(n=>n.props['data-planner-manual-basis']===0)?.props.children).toBe('Manual chosen: 7 days; reason unavailable in this view.');});
it('D228 known saved positive hours are not relabelled just because parent quantity is not1',()=>{const view=crewView(12,80,null,2);expect(view.nodes().some(n=>'data-planner-finish-uncertain'in n.props)).toBe(false);expect(view.nodes().some(n=>n.props['data-planner-placeholder']===true)).toBe(false);expect(view.nodes().filter(n=>n.type==='time').map(n=>n.props.dateTime)).toEqual(['2027-01-04','2027-01-15']);});
it('D228 reasoned manual duration and its local receipt still win without unknown-finish warning',()=>{const view=crewView(12,80,7);reviewCrew(view);crewField(view,'Productive crew size','2');crewField(view,'Productive hours per shift','8');crewField(view,'Manual duration reason','Agreed access constraint');(crewApply(view).props.onClick as()=>void)();view.flush();expect(view.nodes().find(n=>'data-crew-applied-reason'in n.props)?.props.children).toBe('Agreed access constraint');expect(view.nodes().some(n=>'data-planner-finish-uncertain'in n.props)).toBe(false);});
it('D228 existing crew Apply keeps5days8Jan and estimate money unchanged, with finish warning off',async()=>{const view=crewView(55),before=crewMoney(view.source);reviewCrew(view);crewField(view,'Productive crew size','2');crewField(view,'Productive hours per shift','8');(crewApply(view).props.onClick as()=>void)();view.flush();expect(view.nodes().filter(n=>n.type==='time').map(n=>n.props.dateTime)).toEqual(['2027-01-04','2027-01-08']);expect(view.nodes().some(n=>'data-planner-finish-uncertain'in n.props)).toBe(false);expect(crewMoney(view.source)).toEqual(before);await vi.advanceTimersByTimeAsync(500);await settle(view);expect(lifecycle.proposalWrite).not.toHaveBeenCalled();});
it('D230 supersedes D228 material-only strict calibration beside confirmed positive labour',()=>{const source=crewEstimate(12)!;source.estimate_lines[1].estimate_line_components=[{component_type:'material',total_manhours:0}];const view=open([{name:'Crew stage',calculatedDays:10,manualDays:null,manhours:80,startOffset:0}],source,true,'2027-01-04');expect(view.nodes().find(n=>n.props['data-planner-duration-status']===0)?.props.children).toBeUndefined();expect(view.nodes().some(n=>'data-planner-finish-uncertain'in n.props)).toBe(false);expect(lifecycle.draftWrite).not.toHaveBeenCalled();});
it('D228 a known-stage crew review does not promise a confirmed finish while another stage is unknown',()=>{const source=crewEstimate(12)!;source.estimate_lines.push({trade_section:'Unknown stage',quantity:1,estimate_line_components:[]});const view=open([{name:'Crew stage',calculatedDays:10,manualDays:null,manhours:80,startOffset:0},{name:'Unknown stage',calculatedDays:5,manualDays:null,manhours:0,startOffset:14}],source,true,'2027-01-04');reviewCrew(view);crewField(view,'Productive crew size','2');crewField(view,'Productive hours per shift','8');expect(crewApply(view).props.disabled).toBe(false);expect(view.nodes().find(n=>'data-crew-proposed-uncertain'in n.props)?.props.children).toContain('the programme finish is not confirmed');expect(lifecycle.draftWrite).not.toHaveBeenCalled();});

// D230: existing actual planner consumer, not a duplicate duration calculator.
function calibrationSource(count:number,kind:string){
 const source=crewEstimate(count)!;
 const section=kind.startsWith('applied')?'Preliminaries':'Crew stage';
 for(const line of source.estimate_lines)line.trade_section=section;
 const incidental=source.estimate_lines[1];
 incidental.estimate_line_components=kind==='material'||kind==='plant'||kind==='subcontract'?[{component_type:kind,total_manhours:0}]:[];
 if(kind.startsWith('applied')){
  const parsed=parseProgrammeCostInputs({version:2,stages:[{name:section,shifts:['day'],costedOperatives:null,crewByShift:{day:null,night:null}}],crews:[],gangFloors:[],supervision:[],hires:[]});
  if(!parsed.ok)throw Error(parsed.errors.join(';'));
  const cost={key:'supervision:day',description:'Synthetic applied attendance',quantity:1,unit:'item',unitRatePence:10000,totalPence:10000};
  Object.assign(incidental,{description:cost.description,quantity:1,unit:'item',unit_rate:100,line_total:100,notes:programmeCostLineNote(cost,programmeCostSignature([cost]),parsed.inputs)});
  if(kind==='applied-edited')incidental.line_total=101;
  if(kind==='applied-duplicate')source.estimate_lines[2].id=incidental.id;
 }
 if(kind==='partial')incidental.estimate_line_components=[{component_type:'material',total_manhours:0}];
 if(kind==='partial')source.estimate_lines[0].estimate_line_components.push({component_type:'labour',total_manhours:null} as unknown as NonNullable<Props['estimate']>['estimate_lines'][number]['estimate_line_components'][number]);
 if(kind==='simple')Object.assign(incidental,{pricing_mode:'simple'});
 if(kind==='unknown-type')incidental.estimate_line_components=[{component_type:'mystery',total_manhours:0}];
 return {source,section};
}
for(const count of[12,55])for(const kind of['material','plant','subcontract','applied'])it(`D230 ${count} complete positive labour remains known beside ${kind}`,async()=>{
 const {source,section}=calibrationSource(count,kind),money=crewMoney(source),raw=JSON.stringify(source);
 const view=open([{name:section,calculatedDays:10,manualDays:null,manhours:80,startOffset:0}],source,true,'2027-01-04');
 const unknown=view.nodes().some(n=>n.props['data-planner-duration-status']===0),finish=view.nodes().some(n=>'data-planner-finish-uncertain'in n.props);
 console.log('D230_CLASSIFICATION',JSON.stringify({count,kind,classification:unknown?'unknown':'known',finish,dates:view.nodes().filter(n=>n.type==='time').map(n=>n.props.dateTime)}));
 expect(unknown).toBe(false);expect(finish).toBe(false);
 expect(view.nodes().filter(n=>n.type==='time').map(n=>n.props.dateTime)).toEqual(['2027-01-04','2027-01-15']);
 expect(crewMoney(source)).toEqual(money);expect(JSON.stringify(source)).toBe(raw);
 await vi.advanceTimersByTimeAsync(1000);await settle(view);expect(lifecycle.draftWrite).not.toHaveBeenCalled();expect(lifecycle.proposalWrite).not.toHaveBeenCalled();
});
for(const count of[12,55])for(const kind of['simple','partial','unknown-type','applied-edited','applied-duplicate'])it(`D230 ${count} ${kind} still refuses incidental exemption`,()=>{
 const {source,section}=calibrationSource(count,kind);const view=open([{name:section,calculatedDays:10,manualDays:null,manhours:80,startOffset:0}],source,true,'2027-01-04');
 expect(view.nodes().find(n=>n.props['data-planner-duration-status']===0)?.props.children).toBe('Duration unknown, needs review');expect(view.nodes().some(n=>'data-planner-finish-uncertain'in n.props)).toBe(true);
});

it('D230 complete saved positive labour is not newly refused solely by simple pricing mode',()=>{const source=crewEstimate(12)!;Object.assign(source.estimate_lines[0],{pricing_mode:'simple'});const view=open([{name:'Crew stage',calculatedDays:10,manualDays:null,manhours:80,startOffset:0}],source);expect(view.nodes().some(n=>'data-planner-finish-uncertain'in n.props)).toBe(false);});
it('D230 positive renamed legacy fallback stays unchanged; zero unmapped still unknown',()=>{const source=crewEstimate(55)!;const known=open([{name:'Renamed legacy',calculatedDays:10,manualDays:null,manhours:80,startOffset:0}],source);expect(known.nodes().some(n=>'data-planner-finish-uncertain'in n.props)).toBe(false);known.unmount();lifecycle.slots=[];lifecycle.cursor=0;lifecycle.pending=[];lifecycle.dirty=false;const unknown=open([{name:'Unmapped',calculatedDays:5,manualDays:null,manhours:0,startOffset:0}],source);expect(unknown.nodes().some(n=>'data-planner-finish-uncertain'in n.props)).toBe(true);});

// D232: SAME saved project/estimate through real planner actions; client outputs never use an unpublished draft.
function programmeReviewCase(count:number,kind:string){
 const phases:PlannerPhase[]=[{name:'Crew stage',calculatedDays:10,manualDays:kind==='manual-hidden-noop'?7:null,manhours:80,startOffset:0}];
 const source=crewEstimate(count-4)!;
 source.estimate_lines.forEach((line,i)=>Object.assign(line,{description:`Synthetic priced work ${i+1}`,unit:'item',unit_rate:100,line_type:'general',pricing_mode:'buildup'}));
 const parsed=parseProgrammeCostInputs({version:2,stages:[{name:'Crew stage',shifts:['day'],costedOperatives:null,crewByShift:{day:'productive',night:null}}],crews:[{id:'productive',name:'Productive crew',shift:'day',operatives:2,productiveHoursPerShift:8}],gangFloors:[{shift:'day',minimumPaidGang:3,operativeDayRatePence:20000}],supervision:[{shift:'day',ratePerShiftPence:12000}],hires:[{id:'plant',description:'Synthetic plant',unit:'week',ratePence:12000,chargeableDays:null,partPeriodRule:'whole_period',minimumPeriods:1,onHire:{kind:'stage_start',stage:0,stageName:'Crew stage'},offHire:{kind:'stage_finish',stage:0,stageName:'Crew stage'},offHireRule:'call_date_plus_notice',offHireDays:1,deliveryPence:6500,collectionPence:6500}]});
 if(!parsed.ok)throw Error(parsed.errors.join(';'));
 const costs=computeProgrammeCosts({start_date:'2027-01-04',region:'England',programme_phases:phases},parsed.inputs);if(!costs.ok)throw Error(costs.errors.join(';'));
 expect(costs.result.lines.map(l=>l.key).sort()).toEqual(['gang:day','hire:plant','hire:plant:transport','supervision:day']);
 const applied=costs.result.lines.map((line,i)=>({id:`applied-${i}`,trade_section:'Preliminaries',description:line.description,quantity:line.quantity,unit:line.unit,unit_rate:line.unitRatePence/100,line_total:line.totalPence/100,line_type:'general',pricing_mode:'simple',notes:programmeCostLineNote(line,costs.result.signature,parsed.inputs),estimate_line_components:[]}));
 (source.estimate_lines as unknown as Array<Record<string,unknown>>).push(...applied);
 expect(source.estimate_lines).toHaveLength(count);expect(readAppliedProgrammeCosts(applied)).toMatchObject({consistent:true,edited:false,signature:costs.result.signature});
 return {phases,source,applied};
}
function programmeReviewClientBytes(source:NonNullable<Props['estimate']>,phases:PlannerPhase[],workingPattern?:unknown){
 const now=Date.now();vi.setSystemTime(new Date('2026-12-17T09:00:00Z'));
 // A repeatable sequence, not a constant: jsPDF uses random values as PubSub keys.
 let seed=123456789;const random=vi.spyOn(Math,'random').mockImplementation(()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;});
 const errors=vi.spyOn(console,'error'); // forwards errors; they must not be ignored as valid byte proof.
 try{
  const input=minimalInput();input.project={...input.project,id:'opening-check',name:'Example',start_date:'2027-01-04',programme_phases:phases,...(workingPattern===undefined?{}:{programme_working_pattern:workingPattern})};input.estimate=source as unknown as typeof input.estimate;input.vatRate=20;input.vatTreatment='standard';
  const snapshot=buildProposalPublicationSnapshot(input),doc=buildProposalDocument(snapshot),rendered=renderProposalBrochure(doc);
  const pdf=Buffer.from(rendered.doc.output('arraybuffer')),pdfText=pdf.toString('latin1');
  expect(pdfText.startsWith('%PDF-')).toBe(true);expect(rendered.doc.getNumberOfPages()).toBeGreaterThan(0);expect(pdfText).toContain('/Type /Page');expect(pdfText).toContain('Synthetic priced work 1');
  expect(errors.mock.calls.filter(call=>call.some(value=>String(value).includes('jsPDF PubSub Error')))).toEqual([]);
  const outputs={xlsx:Buffer.from(serializeClientBoQWorkbook(buildClientBoQWorkbook(source as unknown as Parameters<typeof buildClientBoQWorkbook>[0],input.project as unknown as Parameters<typeof buildClientBoQWorkbook>[1]))),pdf,html:Buffer.from(renderToStaticMarkup(createElement(ProposalDocumentView,{doc}))),snapshot:Buffer.from(JSON.stringify(snapshot))};
  return Object.fromEntries(Object.entries(outputs).map(([k,v])=>[k,createHash('sha256').update(v).digest('hex')]));
 }finally{errors.mockRestore();random.mockRestore();vi.setSystemTime(now);}
}
for(const count of[12,55])for(const kind of['crew-date','manual-date','manual-hidden-noop','reopen'])it(`D232 ${count} applied four-cost ${kind} review flag follows effective dates`,async()=>{
 const c=programmeReviewCase(count,kind),sourceRaw=JSON.stringify(c.source),costRaw=JSON.stringify(c.applied),money=crewMoney(c.source),beforeBytes=programmeReviewClientBytes(c.source,c.phases);
 const view=open(c.phases,c.source,true,'2027-01-04');
 const beforeDates=view.nodes().filter(n=>n.type==='time').map(n=>n.props.dateTime);
 if(kind!=='reopen'){
  if(kind==='manual-date'){
   const input=view.nodes().find(n=>n.props['aria-label']==='Working days for stage 1: Crew stage');expect(input).toBeDefined();
   (input!.props.onChange as(event:{currentTarget:{value:string;valueAsNumber:number;validity:{badInput:boolean}}})=>void)({currentTarget:{value:'7',valueAsNumber:7,validity:{badInput:false}}});view.flush();
  }
  reviewCrew(view);crewField(view,'Productive crew size','2');crewField(view,'Productive hours per shift','8');
  if(kind.startsWith('manual'))crewField(view,'Manual duration reason','Agreed access constraint');
  expect(crewApply(view).props.disabled).toBe(false);(crewApply(view).props.onClick as()=>void)();view.flush();
 }
 const afterDates=view.nodes().filter(n=>n.type==='time').map(n=>n.props.dateTime),afterBytes=programmeReviewClientBytes(c.source,c.phases),flag=view.nodes().some(n=>'data-crew-cost-review'in n.props);
 console.log('D232_MATRIX',JSON.stringify({count,kind,beforeDates,afterDates,flag,beforeBytes,afterBytes,applied:c.applied.map(l=>({id:l.id,amount:l.line_total}))}));
 // All proof above is captured even when the final no-op banner assertion fails on unchanged #401.
 expect(afterBytes).toEqual(beforeBytes);expect(JSON.stringify(c.source)).toBe(sourceRaw);expect(JSON.stringify(c.applied)).toBe(costRaw);expect(crewMoney(c.source)).toEqual(money);
 expect(afterDates).toEqual(kind==='crew-date'?['2027-01-04','2027-01-08']:kind==='manual-date'||kind==='manual-hidden-noop'?['2027-01-04','2027-01-12']:beforeDates);
 await vi.advanceTimersByTimeAsync(500);await settle(view);expect(lifecycle.proposalWrite).not.toHaveBeenCalled();
 if(kind==='reopen')expect(lifecycle.draftWrite).not.toHaveBeenCalled();
 expect(flag).toBe(kind==='crew-date'||kind==='manual-date');
});

// D234: null saved plans cannot publish; retain exact refusal and real Excel evidence instead of inventing published PDF bytes.
function nullProgrammeClientEvidence(source:NonNullable<Props['estimate']>,phases:PlannerPhase[]){
 const now=Date.now();vi.setSystemTime(new Date('2026-12-17T09:00:00Z'));
 let seed=123456789;const random=vi.spyOn(Math,'random').mockImplementation(()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;});
 try{
  const input=minimalInput();input.project={...input.project,id:'opening-check',name:'Example',start_date:'2027-01-04',programme_phases:phases};input.estimate=source as unknown as typeof input.estimate;input.vatRate=20;input.vatTreatment='standard';
  let refusal:unknown;try{buildProposalPublicationSnapshot(input);}catch(error){refusal=error;}
  expect(refusal).toBeInstanceOf(Error);expect((refusal as Error).message).toBe(PROGRAMME_REQUIRED_ERROR);
  const xlsx=Buffer.from(serializeClientBoQWorkbook(buildClientBoQWorkbook(source as unknown as Parameters<typeof buildClientBoQWorkbook>[0],input.project as unknown as Parameters<typeof buildClientBoQWorkbook>[1])));
  expect(xlsx.subarray(0,2).toString()).toBe('PK');
  return {publication:'NO_PUBLISHED_PDF_OUTPUT',refusal:(refusal as Error).message,xlsx:createHash('sha256').update(xlsx).digest('hex')};
 }finally{random.mockRestore();vi.setSystemTime(now);}
}
for(const count of[12,55])for(const kind of['unchanged-empty','identical-flagged-zero','changed-invalid'])it(`D234 ${count} applied four-cost ${kind} null-plan review flag`,async()=>{
 // These four cost rows were applied against the prior valid10-day programme, not calculated from null planning.
 const c=programmeReviewCase(count,'reopen'),saved:PlannerPhase[]=kind==='unchanged-empty'?[]:[{name:'Crew stage',calculatedDays:0,manualDays:null,manhours:0,startOffset:0,needsReview:true}];
 const sourceRaw=JSON.stringify(c.source),costRaw=JSON.stringify(c.applied),money=crewMoney(c.source),beforeClient=nullProgrammeClientEvidence(c.source,saved);
 // Empty is the actual estimate-loading refresh path, not a loaded-estimate initial mount (which suggests stages).
 const view=open(saved,kind==='unchanged-empty'?null:c.source,true,'2027-01-04');
 if(kind==='unchanged-empty')view.revise({estimate:c.source});
 const beforeNames=view.names(),beforeStart=view.startDateInput(),beforeDates=view.nodes().filter(n=>n.type==='time').map(n=>n.props.dateTime);
 if(kind==='changed-invalid')view.change(n=>n.type==='input'&&n.props.type==='date','2027-01-11');
 const afterClient=nullProgrammeClientEvidence(c.source,saved),afterStart=view.startDateInput(),afterDates=view.nodes().filter(n=>n.type==='time').map(n=>n.props.dateTime),flag=view.nodes().some(n=>'data-crew-cost-review'in n.props);
 console.log('D234_NULL_MATRIX',JSON.stringify({count,kind,dateEvidence:kind==='unchanged-empty'?'NO_STAGE_DATES':'FALLBACK_UNCONFIRMED_NOT_CANONICAL',beforeNames,beforeStart,afterStart,beforeDates,afterDates,flag,beforeClient,afterClient,applied:c.applied.map(l=>({id:l.id,amount:l.line_total}))}));
 expect(afterClient).toEqual(beforeClient);expect(JSON.stringify(c.source)).toBe(sourceRaw);expect(JSON.stringify(c.applied)).toBe(costRaw);expect(crewMoney(c.source)).toEqual(money);
 expect(view.names()).toEqual(beforeNames);
 expect(beforeDates).toEqual(kind==='unchanged-empty'?[]:['2027-01-04','2027-01-04']);
 expect(afterDates).toEqual(kind==='unchanged-empty'?[]:kind==='changed-invalid'?['2027-01-11','2027-01-11']:['2027-01-04','2027-01-04']);
 expect(afterStart).toBe(kind==='changed-invalid'?'2027-01-11':beforeStart);
 await vi.advanceTimersByTimeAsync(500);await settle(view);expect(lifecycle.proposalWrite).not.toHaveBeenCalled();
 if(kind!=='changed-invalid')expect(lifecycle.draftWrite).not.toHaveBeenCalled();
 expect(flag).toBe(kind==='changed-invalid');
});

// D235: the existing tracking fill and percentage are display data, never recalculated here.
for(const count of[12,55])for(const kind of['placeholder-progress','known-progress','placeholder-no-progress'])it(`D235 ${count} ${kind} bar preserves progress label and client outputs`,async()=>{
 const c=programmeReviewCase(count,'reopen'),unknown=kind!=='known-progress',pct=kind==='placeholder-no-progress'?undefined:40;
 if(unknown)c.source.estimate_lines[0].estimate_line_components=[];
 const phases:PlannerPhase[]=[{name:'Crew stage',calculatedDays:5,manualDays:null,manhours:unknown?0:80,startOffset:0,...(pct===undefined?{}:{pct_complete:pct})}];
 const sourceRaw=JSON.stringify(c.source),phasesRaw=JSON.stringify(phases),costRaw=JSON.stringify(c.applied),money=crewMoney(c.source),beforeBytes=programmeReviewClientBytes(c.source,phases);
 const view=open(phases,c.source,true,'2027-01-04'),bar=view.nodes().find(n=>n.props['data-planner-duration']===0);expect(bar).toBeDefined();
 const children=elements(bar!.props.children),label=children.find(n=>n.type==='span'&&String(n.props.className).includes('absolute inset-0'))?.props.children;
 const fills=children.filter(n=>n.type==='div'&&String(n.props.className).includes('h-1.5')).map(n=>n.props.style);
 const dates=view.nodes().filter(n=>n.type==='time').map(n=>n.props.dateTime),afterBytes=programmeReviewClientBytes(c.source,phases);
 console.log('D235_PROGRESS_MATRIX',JSON.stringify({count,kind,label,pct:pct??null,fills,placeholder:bar!.props['data-planner-placeholder']===true,dates,beforeBytes,afterBytes}));
 expect(afterBytes).toEqual(beforeBytes);expect(JSON.stringify(c.source)).toBe(sourceRaw);expect(JSON.stringify(phases)).toBe(phasesRaw);expect(JSON.stringify(c.applied)).toBe(costRaw);expect(crewMoney(c.source)).toEqual(money);
 expect(dates).toEqual(['2027-01-04','2027-01-08']);expect(bar!.props['data-planner-placeholder']===true).toBe(unknown);expect(fills).toEqual(pct===undefined?[]:[{width:'40%'}]);
 await vi.advanceTimersByTimeAsync(500);await settle(view);expect(lifecycle.draftWrite).not.toHaveBeenCalled();expect(lifecycle.proposalWrite).not.toHaveBeenCalled();
 if(unknown){expect(String(label)).toContain('Placeholder');if(pct!==undefined)expect(String(label)).toContain('40%');else expect(String(label)).not.toContain('%');}
 else expect(label).toBe('40%');
});

function renameWarningPhase(name:string):PlannerPhase{
 const phases=lifecycle.slots.map(slot=>slot.value).find(value=>Array.isArray(value)&&value.length===1&&value[0]?.name===name) as PlannerPhase[]|undefined;
 expect(phases,'actual real planner phase state').toBeDefined();return phases![0];
}
function hasPartialLabourWarning(view:ReturnType<typeof open>){
 return view.nodes().some(n=>(n.props['data-planner-duration-status']===0&&n.props.children==='Duration unknown, needs review')||n.props['data-planner-partial-labour-warning']===0);
}
for(const count of[12,55])for(const kind of['renamed-partial','unrenamed-partial','renamed-complete'])it(`D236 ${count} ${kind} retains only its partial-labour warning`,async()=>{
 const c=programmeReviewCase(count,'reopen'),partial=kind!=='renamed-complete',renamed=kind!=='unrenamed-partial';
 if(partial)c.source.estimate_lines[0].estimate_line_components.push({component_type:'labour',total_manhours:null} as unknown as NonNullable<Props['estimate']>['estimate_lines'][number]['estimate_line_components'][number]);
 const rawSource=JSON.stringify(c.source),costRaw=JSON.stringify(c.applied),money=crewMoney(c.source),beforeBytes=programmeReviewClientBytes(c.source,c.phases);
 const view=open(c.phases,c.source,true,'2027-01-04'),beforePhase=structuredClone(renameWarningPhase('Crew stage')),beforeClassification=stageDurationDisplay(beforePhase,c.source),beforeWarning=hasPartialLabourWarning(view),beforeDates=view.nodes().filter(n=>n.type==='time').map(n=>n.props.dateTime);
 const name=renamed?'Renamed work stage':'Crew stage';if(renamed)view.change(n=>n.props['aria-label']==='Stage 1 name',name);
 const afterPhase=structuredClone(renameWarningPhase(name)),afterClassification=stageDurationDisplay(afterPhase,c.source),afterWarning=hasPartialLabourWarning(view),afterDates=view.nodes().filter(n=>n.type==='time').map(n=>n.props.dateTime),afterBytes=programmeReviewClientBytes(c.source,c.phases);
 console.log('D236_RENAME_MATRIX',JSON.stringify({count,kind,beforePhase,afterPhase,beforeClassification,afterClassification,beforeWarning,afterWarning,beforeDates,afterDates,beforeBytes,afterBytes,resources:c.source.estimate_lines.map(l=>({id:l.id,section:l.trade_section,components:l.estimate_line_components}))}));
 expect(beforeWarning).toBe(partial);expect(afterPhase).toEqual({...beforePhase,name});expect(afterDates).toEqual(beforeDates);expect(beforeDates).toEqual(['2027-01-04','2027-01-15']);
 // Existing classifier/fallback is deliberately pinned; this batch may retain only an independent display warning.
 expect(afterClassification).toEqual(partial&&!renamed?{label:'Duration unknown, needs review',placeholder:true,manualNote:null}:{label:null,placeholder:false,manualNote:null});
 expect(afterBytes).toEqual(beforeBytes);expect(JSON.stringify(c.source)).toBe(rawSource);expect(JSON.stringify(c.applied)).toBe(costRaw);expect(crewMoney(c.source)).toEqual(money);
 await vi.advanceTimersByTimeAsync(500);await settle(view);expect(lifecycle.proposalWrite).not.toHaveBeenCalled();if(!renamed)expect(lifecycle.draftWrite).not.toHaveBeenCalled();
 expect(afterWarning).toBe(partial);
});

it('D236 candidate guard: repeated name keystrokes transfer only the same current-view warning',()=>{const view=placeholderView(12,'partial');view.change(n=>n.props['aria-label']==='Stage 1 name','First rename');expect(hasPartialLabourWarning(view)).toBe(true);view.change(n=>n.props['aria-label']==='Stage 1 name','Second rename');expect(hasPartialLabourWarning(view)).toBe(true);expect(view.nodes().filter(n=>n.props['data-planner-partial-labour-warning']===0)).toHaveLength(1);});
it('D236 candidate guard: changed priced-work source invalidates the rename reminder',()=>{const source=crewEstimate(55)!;source.estimate_lines[0].estimate_line_components.push({component_type:'labour',total_manhours:null} as unknown as NonNullable<Props['estimate']>['estimate_lines'][number]['estimate_line_components'][number]);const view=open([{name:'Crew stage',calculatedDays:10,manualDays:null,manhours:80,startOffset:0}],source);view.change(n=>n.props['aria-label']==='Stage 1 name','Renamed source');expect(hasPartialLabourWarning(view)).toBe(true);const changed=structuredClone(source);changed.estimate_lines[0].estimate_line_components=[{component_type:'labour',total_manhours:80}];view.revise({estimate:changed});expect(hasPartialLabourWarning(view)).toBe(false);});
it('D236 candidate guard: repeated complete-labour renames never create a reminder',()=>{const view=crewView(12);for(const name of['First complete rename','Second complete rename']){view.change(n=>n.props['aria-label']==='Stage 1 name',name);expect(hasPartialLabourWarning(view)).toBe(false);}});

// D238: coverage only; real planner outputs after the existing debounce, not helper predictions.
for (const count of [12, 55]) for (const calendar of ['default', 'saturday'] as const) for (const labour of ['complete', 'zero', 'partial'] as const) {
 it(`D238 ${count} ${calendar} ${labour} reasoned manual records duration partial and finish`, async () => {
  const source = crewEstimate(count, labour === 'zero' ? 0 : 80)!;
  source.estimate_lines.forEach((line, i) => Object.assign(line, {description: `Synthetic priced work ${i + 1}`, unit: 'item', unit_rate: 100, line_type: 'general', pricing_mode: 'buildup'}));
  if (labour === 'partial') source.estimate_lines[0].estimate_line_components.push({component_type: 'labour', total_manhours: null} as unknown as NonNullable<Props['estimate']>['estimate_lines'][number]['estimate_line_components'][number]);
  const phases: PlannerPhase[] = [{name: 'Crew stage', calculatedDays: 10, manualDays: 7, manhours: labour === 'zero' ? 0 : 80, startOffset: 0}];
  const pattern = calendar === 'saturday' ? {version: 1, weekdays: [1, 2, 3, 4, 5, 6]} : undefined;
  const rawSource = JSON.stringify(source), rawSavedPhases = JSON.stringify(phases), money = crewMoney(source);
  const beforeBytes = programmeReviewClientBytes(source, phases, pattern);
  const view = open(phases, source, true, '2027-01-04', pattern);
  const readOutputs = () => {
   const bar = view.nodes().find(n => n.props['data-planner-duration'] === 0); expect(bar).toBeDefined();
   return {durationLabel: view.nodes().find(n => n.props['data-planner-duration-status'] === 0)?.props.children ?? null,
    barLabel: elements(bar!.props.children).find(n => n.type === 'span' && String(n.props.className).includes('truncate'))?.props.children,
    placeholder: bar!.props['data-planner-placeholder'] === true, partialWarning: hasPartialLabourWarning(view),
    finishWarning: view.nodes().find(n => 'data-planner-finish-uncertain' in n.props)?.props.children ?? null,
    dates: view.nodes().filter(n => n.type === 'time').map(n => n.props.dateTime)};
  };
  const before = readOutputs();
  reviewCrew(view); crewField(view, 'Productive crew size', '2'); crewField(view, 'Productive hours per shift', '8');
  crewField(view, 'Manual duration reason', 'Agreed access constraint');
  const refused = crewApply(view).props.disabled === true;
  if (!refused) { (crewApply(view).props.onClick as () => void)(); view.flush(); }
  await vi.advanceTimersByTimeAsync(500); await settle(view);
  const after = readOutputs(), actualPhase = renameWarningPhase('Crew stage'), afterBytes = programmeReviewClientBytes(source, phases, pattern);
  const reason = view.nodes().find(n => 'data-crew-applied-reason' in n.props)?.props.children ?? null;
  console.log('D238_MANUAL_MATRIX', JSON.stringify({count, calendar, labour, reasonEntered: 'Agreed access constraint', refused, reason, before, after, actualPhase, beforeBytes, afterBytes}));
  expect(after.dates).toEqual(['2027-01-04', calendar === 'saturday' ? '2027-01-11' : '2027-01-12']);
  expect(after.dates).toEqual(before.dates); expect(afterBytes).toEqual(beforeBytes);
  expect(JSON.stringify(source)).toBe(rawSource); expect(JSON.stringify(phases)).toBe(rawSavedPhases); expect(crewMoney(source)).toEqual(money);
  expect(lifecycle.proposalWrite).not.toHaveBeenCalled(); expect(lifecycle.trackingWrite).not.toHaveBeenCalled();
  expect(refused).toBe(labour === 'partial');
  if (labour === 'partial') {
   expect(reason).toBeNull(); expect(lifecycle.draftWrite).not.toHaveBeenCalled();
   expect(after.durationLabel).toBe('Duration unknown, needs review'); expect(after.barLabel).toBe('Placeholder');
   expect(after.placeholder).toBe(true); expect(after.partialWarning).toBe(true);
   expect(after.finishWarning).toBe('Finish not confirmed: programme includes placeholder durations'); expect(actualPhase).toEqual(phases[0]);
  } else {
   expect(reason).toBe('Agreed access constraint'); expect(after.durationLabel).toBeNull(); expect(after.barLabel).toBe('7d');
   expect(after.placeholder).toBe(false); expect(after.partialWarning).toBe(false); expect(after.finishWarning).toBeNull();
   expect(actualPhase).toEqual({...phases[0], calculatedDays: labour === 'zero' ? 0 : 5});
   if (labour === 'zero') { expect(before.durationLabel).toBe('0 working days (known zero)'); expect(before.placeholder).toBe(true); expect(before.finishWarning).not.toBeNull(); }
  }
 });
}
