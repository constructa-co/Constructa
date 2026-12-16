/**
 * D144 — Client BoQ import dialog shell: labelled modal + Escape close semantics (offline).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";
import * as XLSX from "xlsx";

type KeyHandler = (event: { key: string; preventDefault: () => void; shiftKey?: boolean }) => void;

const replay = vi.hoisted(() => ({
    slots: [] as unknown[],
    cursor: 0,
    id: 0,
    refs: [] as Array<{ current: unknown }>,
    effects: [] as Array<() => void>,
    cleanups: [] as Array<() => void>,
    keydown: [] as KeyHandler[],
}));

function installDocumentStub() {
    const doc = {
        activeElement: null as EventTarget | null,
        addEventListener: (type: string, handler: KeyHandler) => {
            if (type === "keydown") replay.keydown.push(handler);
        },
        removeEventListener: (type: string, handler: KeyHandler) => {
            if (type === "keydown") {
                replay.keydown = replay.keydown.filter((h) => h !== handler);
            }
        },
    };
    vi.stubGlobal("document", doc);
    return doc;
}

vi.mock("react", async (importOriginal) => {
    const actual = await importOriginal<typeof import("react")>();
    return {
        ...actual,
        useState: (initial: unknown) => {
            const index = replay.cursor++;
            if (!(index in replay.slots)) replay.slots[index] = typeof initial === "function" ? (initial as () => unknown)() : initial;
            return [
                replay.slots[index],
                (value: unknown) => {
                    replay.slots[index] = typeof value === "function" ? (value as (prev: unknown) => unknown)(replay.slots[index]) : value;
                },
            ];
        },
        useRef: (initial: unknown) => {
            const ref = replay.refs[replay.cursor++] ?? { current: initial };
            if (!replay.refs.includes(ref as { current: unknown })) replay.refs.push(ref as { current: unknown });
            return ref;
        },
        useId: () => `boq-dialog-id-${replay.id++}`,
        useMemo: (factory: () => unknown) => factory(),
        useCallback: (callback: unknown) => callback,
        useEffect: (effect: () => void | (() => void)) => {
            replay.cursor++;
            replay.effects.push(() => {
                const cleanup = effect();
                if (typeof cleanup === "function") replay.cleanups.push(cleanup);
            });
        },
    };
});

vi.mock("./boq-import-action", () => ({
    parseBoQFromPdfAction: vi.fn(),
    createBoQEstimateAction: vi.fn(),
}));

import BoQImport from "./boq-import";
import { createBoQEstimateAction } from "./boq-import-action";

type Element = ReactElement<Record<string, unknown>>;

function nodes(value: ReactNode): Element[] {
    if (Array.isArray(value)) return value.flatMap(nodes);
    if (!value || typeof value !== "object" || !("props" in value)) return [];
    const node = value as Element;
    return [node, ...nodes(node.props.children as ReactNode)];
}

function mockDialog(): HTMLDivElement {
    return {
        focus: vi.fn(),
        querySelectorAll: () => [],
        contains: () => true,
        offsetParent: {},
    } as unknown as HTMLDivElement;
}

function renderImport(onClose = vi.fn(), onImported = vi.fn()) {
    replay.slots = [];
    replay.cursor = 0;
    replay.id = 0;
    replay.refs = [];
    replay.effects = [];
    replay.cleanups = [];
    replay.keydown = [];
    const tree = BoQImport({ projectId: "11111111-1111-4111-8111-111111111111", onClose, onImported });
  const dialogRef = replay.refs[1];
    dialogRef.current = mockDialog();
    for (const run of replay.effects) run();
    return { tree, onClose, dialogRef };
}

function dispatchEscape() {
    const preventDefault = vi.fn();
    expect(replay.keydown).toHaveLength(1);
    replay.keydown[0]({ key: "Escape", preventDefault });
    return preventDefault;
}

/** state slot index: 0 dragging, 1 dialog state machine */
function setDialogState(value: string) {
    replay.slots[1] = value;
    const stateRef = replay.refs[2];
    stateRef.current = value;
}

beforeAll(() => {
    class HTMLElement {}
    vi.stubGlobal("HTMLElement", HTMLElement);
});

beforeEach(() => {
    installDocumentStub();
    vi.clearAllMocks();
});

describe("BoQ import dialog accessibility and Escape handling", () => {
    it("requires an explicit rate basis and sends the selected basis without changing file prices", async () => {
        const { tree } = renderImport();
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["Ref", "Description", "Qty", "Unit", "Rate", "Total"], ["A", "Synthetic priced work", 2, "nr", 10, 20]]), "Bill");
        const file = new File([XLSX.write(workbook, { type: "buffer", bookType: "xlsx" })], "SYNTH-basis.xlsx");
        await (nodes(tree).find(n => typeof n.props.onDrop === "function")!.props.onDrop as (e: unknown) => Promise<void>)({ preventDefault: vi.fn(), dataTransfer: { files: [file] } });
        const rerender = () => { replay.cursor = 0; return BoQImport({ projectId: "11111111-1111-4111-8111-111111111111", onClose: vi.fn(), onImported: vi.fn() }); };
        let preview: ReactNode;
        await vi.waitFor(() => { preview = rerender(); expect(nodes(preview).some(n => n.props["aria-label"] === "Imported rate basis")).toBe(true); });
        const importButton = (view: ReactNode) => nodes(view).find(n => n.type === "button" && String(n.props.children).includes("Import "))!;
        expect(importButton(preview).props.disabled).toBe(true);
        await (importButton(preview).props.onClick as () => Promise<void>)();
        expect(createBoQEstimateAction).not.toHaveBeenCalled();
        const select = nodes(preview).find(n => n.props["aria-label"] === "Imported rate basis")!;
        expect(select.props.value).toBe("");
        (select.props.onChange as (e: unknown) => void)({ target: { value: "sell" } });
        preview = rerender();
        expect(importButton(preview).props.disabled).toBe(false);
        vi.mocked(createBoQEstimateAction).mockResolvedValueOnce({ success: false, error: "Synthetic refusal" });
        await (importButton(preview).props.onClick as () => Promise<void>)();
        expect(createBoQEstimateAction).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ rate_basis: "sell", lines: [expect.objectContaining({ client_ref: "A", quantity: 2, unit_rate: 10, line_total: 20 })] }));
    });

    it("shows a visible hidden-tab skip notice and disables its import checkbox after reading a workbook", async () => {
        const { tree } = renderImport();
        const workbook = XLSX.utils.book_new();
        const rows = [
            ["Ref", "Description", "Qty", "Unit", "Rate", "Total"],
            ["A", "Synthetic item", 1, "nr", 10, 10],
            ["", "Section subtotal", "", "", "", 5],
            ["", "Grand total", "", "", "", 999],
        ];
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "Visible");
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "Hidden");
        workbook.Workbook = { Sheets: [{ name: "Visible", Hidden: 0 }, { name: "Hidden", Hidden: 2 }] };
        const bytes = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
        const file = new File([bytes], "SYNTH-hidden.xlsx");
        const dropZone = nodes(tree).find((node) => typeof node.props.onDrop === "function")!;
        await (dropZone.props.onDrop as (event: unknown) => Promise<void>)({
            preventDefault: vi.fn(), dataTransfer: { files: [file] },
        });
        let preview: ReactNode;
        await vi.waitFor(() => {
            replay.cursor = 0;
            preview = BoQImport({ projectId: "11111111-1111-4111-8111-111111111111", onClose: vi.fn(), onImported: vi.fn() });
            expect(nodes(preview).some((node) => "data-boq-hidden-tabs-notice" in node.props)).toBe(true);
        });
        const notice = nodes(preview).find((node) => "data-boq-hidden-tabs-notice" in node.props);
        expect(notice).toBeDefined();
        expect(notice!.props.role).toBe("status");
        expect(String(notice!.props.children)).toContain("hidden tab(s) skipped. Only visible tabs can be imported.");
        expect(nodes(preview).find((node) => node.props["aria-label"] === "Import tab Hidden")?.props).toMatchObject({ disabled: true, checked: false });
        expect(nodes(preview).find((node) => node.props["aria-label"] === "Import tab Visible")?.props).toMatchObject({ disabled: false, checked: true });
        const totals = nodes(preview).filter((node) => "data-boq-client-total-comparison" in node.props);
        expect(totals.map((node) => node.props["data-boq-client-total-comparison"])).toEqual(["unreconciled", "mismatch"]);
        expect(String(totals[0].props.children)).toContain("not reconciled");
        expect(String(totals[1].props.children)).toContain("file £999.00 differs from line sum £10.00");
    });

    it("names visible tabs with unmapped split headers and explains how to prepare a copy", async () => {
        const { tree } = renderImport();
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
            ["Ref", "Description", "Qty", "Unit", "Rate", "Total"],
            ["A", "Synthetic mapped item", 1, "nr", 10, 10],
        ]), "Mapped bill");
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
            ["", "Description"],
            ["Ref", "", "Qty", "Unit", "Rate", "Total"],
            ["B", "Synthetic split-header item", 1, "nr", 20, 20],
        ]), "Split headings");
        const file = new File([XLSX.write(workbook, { type: "buffer", bookType: "xlsx" })], "SYNTH-split.xlsx");
        const dropZone = nodes(tree).find((node) => typeof node.props.onDrop === "function")!;
        await (dropZone.props.onDrop as (event: unknown) => Promise<void>)({
            preventDefault: vi.fn(), dataTransfer: { files: [file] },
        });
        let preview: ReactNode;
        await vi.waitFor(() => {
            replay.cursor = 0;
            preview = BoQImport({ projectId: "11111111-1111-4111-8111-111111111111", onClose: vi.fn(), onImported: vi.fn() });
            expect(nodes(preview).some((node) => "data-boq-unmapped-tabs-notice" in node.props)).toBe(true);
        });
        const notice = nodes(preview).find((node) => "data-boq-unmapped-tabs-notice" in node.props)!;
        expect(notice.props.role).toBe("status");
        const text = String(notice.props.children);
        expect(text).toContain("Split headings");
        expect(text).toContain("Items from these tabs are not included.");
        expect(text).toContain("one row in a copy of the file");
        expect(nodes(preview).find((node) => node.props["aria-label"] === "Import tab Split headings")?.props).toMatchObject({ disabled: true, checked: false });
        expect(nodes(preview).find((node) => node.props["aria-label"] === "Import tab Mapped bill")?.props).toMatchObject({ disabled: false, checked: true });
    });

    it("exposes modal dialog semantics with labelled title and description", () => {
        const { tree } = renderImport();
        const dialog = nodes(tree).find((n) => n.props.role === "dialog");
        expect(dialog).toBeDefined();
        expect(dialog!.props["aria-modal"]).toBe("true");
        const titleId = dialog!.props["aria-labelledby"] as string;
        const descriptionId = dialog!.props["aria-describedby"] as string;
        expect(titleId).toMatch(/^boq-dialog-id-/);
        expect(descriptionId).toMatch(/^boq-dialog-id-/);
        expect(titleId).not.toBe(descriptionId);
        expect(nodes(tree).some((n) => n.props.id === titleId && String(n.props.children).includes("Import Client BoQ"))).toBe(true);
        expect(nodes(tree).some((n) => n.props.id === descriptionId && String(n.props.children).includes("Bill of Quantities"))).toBe(true);
        const close = nodes(tree).find((n) => n.props["aria-label"] === "Close client BoQ import");
        expect(close).toBeDefined();
    });

    it("closes on Escape when no import is in flight", () => {
        const onClose = vi.fn();
        renderImport(onClose);
        setDialogState("idle");
        const preventDefault = dispatchEscape();
        expect(onClose).toHaveBeenCalledOnce();
        expect(preventDefault).toHaveBeenCalled();
    });

    it("ignores Escape while createBoQEstimateAction is in flight", () => {
        const onClose = vi.fn();
        renderImport(onClose);
        setDialogState("importing");
        dispatchEscape();
        expect(onClose).not.toHaveBeenCalled();
    });
});
