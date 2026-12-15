import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Estimate } from "./types";
const replay = vi.hoisted(() => ({ slots: [] as unknown[], cursor: 0, download: vi.fn() }));
vi.mock("react", async original => ({ ...(await original<typeof import("react")>()), useState: (initial: unknown) => { const i = replay.cursor++; if (!(i in replay.slots)) replay.slots[i] = initial; return [replay.slots[i], (value: unknown) => { replay.slots[i] = value; }]; }, useRef: (initial: unknown) => { const i = replay.cursor++; if (!(i in replay.slots)) replay.slots[i] = { current: initial }; return replay.slots[i]; } }));
vi.mock("./boq-excel-export", () => ({ exportClientBoQToExcel: replay.download }));
import { ClientRowExport } from "./client-row-export";
type Element = ReactElement<Record<string, unknown>>;
function nodes(value: unknown): Element[] { if (Array.isArray(value)) return value.flatMap(nodes); if (!value || typeof value !== "object" || !("props" in value)) return []; const node = value as Element; return [node, ...nodes(node.props.children)]; }
function view(e: Estimate) { replay.cursor = 0; return ClientRowExport({ estimate: e, project: { is_vat_reverse_charge: true } }); }
function click(e: Estimate) { return (nodes(view(e)).find(n => n.type === "button")!.props.onClick as () => Promise<void>)(); }
const estimate = (count: number) => ({ id: "e", estimate_lines: Array.from({ length: count }, (_, i) => ({ id: String(i) })) } as Estimate);
beforeEach(() => { replay.slots = []; replay.cursor = 0; replay.download.mockReset(); });
describe("explicit client-row download choice", () => {
    for (const count of [12, 55]) it(`${count}-line choice passes the current estimate and explicit mode, without saving`, async () => {
        const e = estimate(count); const html = renderToStaticMarkup(view(e));
        expect(html).toContain("Client rows only (Excel)"); expect(html).toContain("Individual rates can differ"); expect(html).toContain("valid saved row ranks"); expect(html).toContain("unranked additions in loaded order"); expect(html).toContain("Ambiguous ranks retain loaded order"); expect(html).toContain("including unconfirmed edits"); expect(html).toContain("Nothing is saved or repriced");
        expect(replay.download).not.toHaveBeenCalled(); await click(e);
        expect(replay.download).toHaveBeenCalledExactlyOnceWith(e, { is_vat_reverse_charge: true }, { presentation: "locked_client_rows" });
    });
    it("shows export refusal without losing the selected estimate or mutating it", async () => {
        const e = estimate(12); const before = JSON.stringify(e); replay.download.mockRejectedValueOnce(new Error("Duplicate client reference")); await click(e);
        expect(renderToStaticMarkup(view(e))).toContain('role="alert"'); expect(renderToStaticMarkup(view(e))).toContain("Duplicate client reference"); expect(JSON.stringify(e)).toBe(before);
    });
    it("refuses a second in-flight download and permits retry after settlement", async () => {
        const e = estimate(55); let settle!: () => void; replay.download.mockReturnValueOnce(new Promise<void>(resolve => { settle = resolve; }));
        const first = click(e); await click(e); expect(replay.download).toHaveBeenCalledTimes(1);
        settle(); await first; await click(e); expect(replay.download).toHaveBeenCalledTimes(2);
    });
});
