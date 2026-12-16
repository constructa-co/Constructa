import { beforeEach, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import type { Estimate } from "./types";
const replay = vi.hoisted(() => ({ write: vi.fn(), guard: vi.fn() }));
vi.mock("xlsx", async original => ({ ...(await original<typeof import("xlsx")>()), writeFile: replay.write }));
vi.mock("@/lib/launch-profile", () => ({ requireLaunchCapability: replay.guard }));
import { exportClientBoQToExcel } from "./boq-excel-export";
const estimate = (): Estimate => ({ id: "e", project_id: "p", version_name: "SYNTH", is_client_boq: true, is_active: true, total_cost: 0, prelims_pct: 10, overhead_pct: 0, risk_pct: 0, profit_pct: 0, discount_pct: 0, discount_reason: "", estimate_lines: [ { id: "l", estimate_id: "e", client_ref: "1", description: "Synthetic work", quantity: 2, unit: "nr", unit_rate: 50, line_total: 100, line_type: "general", trade_section: "Works", pricing_mode: "simple", estimate_line_components: [] } ] });
beforeEach(() => { replay.write.mockReset(); replay.guard.mockReset(); });
it("real download forwards the explicit mode to the serialized workbook and retains the capability gate", async () => {
    await exportClientBoQToExcel(estimate(), undefined, { presentation: "locked_client_rows" }); expect(replay.guard).toHaveBeenCalledExactlyOnceWith("client-boq-import");
    expect(replay.write).toHaveBeenCalledTimes(1); expect(replay.write.mock.calls[0][1]).toBe("ClientRowsOnly_BoQ.xlsx"); const workbook = replay.write.mock.calls[0][0] as XLSX.WorkBook;
    const bytes = XLSX.write(workbook, { type: "array", bookType: "xlsx" }); const read = XLSX.read(bytes, { type: "array" }); const rows = XLSX.utils.sheet_to_json<(string | number)[]>(read.Sheets[read.SheetNames[0]], { header: 1 });
    expect(rows.find(r => r[0] === "1")).toEqual(["1", "Synthetic work", 2, "nr", 55, 110]);
    expect(rows.some(r => r[1] === "Project preliminaries")).toBe(false);
});
it("a launch refusal prevents any workbook download", async () => { replay.guard.mockImplementationOnce(() => { throw new Error("Feature unavailable"); }); await expect(exportClientBoQToExcel(estimate(), undefined, { presentation: "locked_client_rows" })).rejects.toThrow("Feature unavailable"); expect(replay.write).not.toHaveBeenCalled(); });
