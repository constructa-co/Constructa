import { afterEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
vi.mock("./actions", () => ({ updatePhasesAction: vi.fn(), saveProgrammePhasesAction: vi.fn(), getEstimatePhasesAction: vi.fn(), autosaveProgrammePlannerDraftAction: vi.fn(), clearProgrammePlannerDraftAction: vi.fn() }));
vi.mock("./programme-ai-update", () => ({ default: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import ClientSchedulePage from "./client-page";
afterEach(() => vi.unstubAllGlobals());
it.each([6,16])("keeps complete distinguishable stage labels with %i stages", count => {
    vi.stubGlobal("window", {}); vi.stubGlobal("localStorage", { getItem: () => null });
    const phases = Array.from({length:count}, (_,i) => ({name:`Shared long activity prefix - distinct stage ${i+1}`, startOffset:i*7, calculatedDays:5, manualDays:5, manhours:40}));
    const html=renderToStaticMarkup(<ClientSchedulePage project={{id:"names",name:"Sample",start_date:"2027-01-04",programme_phases:phases}} projectId="names" estimate={null} plannerDraftViewerScope="test"/>);
    const options=[...html.matchAll(/<option value="(\d+)">([\s\S]*?)<\/option>/g)].filter(m => m[2].includes("Shared"));
    expect(options).toHaveLength(count*(count-1));
    for (const option of options) expect(option[2].replace(/<!-- -->/g, "")).toBe(`${Number(option[1])+1}. ${phases[Number(option[1])].name}`);
    const list=html.match(/<details[^>]*data-planner-full-names[^>]*>[\s\S]*?<\/details>/)?.[0];
    expect(list).toBeDefined(); expect(list?.match(/^<details[^>]*>/)?.[0]).not.toMatch(/\sopen(?:=|\s|>)/);
    expect(list).toContain("hidden lg:block"); expect(list).toContain("min-h-11");
    for (const p of phases) expect(list).toContain(p.name);
});
