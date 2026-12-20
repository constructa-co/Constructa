import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { PlannerPhase } from "@/lib/planner-phases";

const actions = vi.hoisted(() => ({ write: vi.fn(), read: vi.fn() }));
vi.mock("./actions", () => ({
    updatePhasesAction: actions.write,
    saveProgrammePhasesAction: actions.write,
    getEstimatePhasesAction: actions.read,
}));
vi.mock("./programme-ai-update", () => ({ default: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import ClientSchedulePage from "./client-page";

const phase = (name: string, startOffset: number, days = 5): PlannerPhase => ({
    name, startOffset, calculatedDays: days, manualDays: days, manhours: days * 8,
});
const phases = [phase("Demo", 0), phase("Install", 7), phase("Finishing works", 14)];

function render(stages = phases, start = "2026-10-19") {
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", { getItem: () => "5" });
    return renderToStaticMarkup(<ClientSchedulePage
        project={{ id: "phone-list", name: "Example", start_date: start, programme_phases: stages }}
        projectId="phone-list" estimate={null} plannerDraftViewerScope="viewer-test"
    />);
}

function phoneStageDates(html: string) {
    return [...html.matchAll(/data-planner-phone-phase-dates[^>]*>([^<]+(?:<[^/][^>]*>[^<]*)*)/g)]
        .map(match => match[1].split("<")[0].trim());
}

function desktopInlineDates(html: string) {
    return [...html.matchAll(
        /<time[^>]*>(\d{1,2} \w{3})<\/time>\s*<span aria-hidden="true">–<\/span>\s*<time[^>]*>(\d{1,2} \w{3})<\/time>/g,
    )].map(match => `${match[1]} – ${match[2]}`);
}

afterEach(() => {
    expect(actions.write).not.toHaveBeenCalled();
    expect(actions.read).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
});

describe("CON-043 phone programme phase list", () => {
    it("shows per-editor summaries only below lg and hides the Gantt track until lg", () => {
        const html = render();
        expect(html).not.toContain('data-planner-phone-phase-list');
        expect(html).toContain('data-planner-phone-phase="0"');
        expect(html).toMatch(/data-planner-phone-phase="0"[^>]*class="[^"]*lg:hidden/);
        expect(html).toMatch(/class="hidden lg:block flex-1 relative/);
        expect(html).toMatch(/hidden lg:flex flex-1/);
        expect(html).toMatch(/data-planner-editing-table-scroll[^>]*class="[^"]*overflow-x-auto/);
        expect(html).toMatch(/min-w-\[460px\][^"]*lg:min-w-\[900px\]/);
    });

    it("matches the same canonical stage dates and working durations as the desktop inline labels", () => {
        const html = render();
        expect(phoneStageDates(html)).toEqual(["19 Oct 2026 – 23 Oct 2026", "26 Oct 2026 – 30 Oct 2026", "2 Nov 2026 – 6 Nov 2026"]);
        expect(desktopInlineDates(html)).toEqual(phoneStageDates(html).map(text => text.replace(/ \d{4}/g, "")));
        const hours = [...html.matchAll(/data-planner-phone-phase-dates[^>]*>[^<]*<span[^>]*> · (\d+) labour hours?<\/span>/g)].map(m => m[1]);
        expect(hours).toEqual(["40", "40", "40"]);
        const durations = [...html.matchAll(/data-planner-phone-phase-duration[^>]*>([^<]+)</g)].map(m => m[1].trim());
        expect(durations).toEqual(["5 working days (1 week)", "5 working days (1 week)", "5 working days (1 week)"]);
    });

    it("omits phone summaries when the displayed plan is incomplete", () => {
        const html = render([phase("Valid", 0), phase("Needs duration", 7, 0)]);
        expect(html).not.toContain("data-planner-phone-phase=");
        expect(html).toContain('value="Needs duration"');
    });

    it("uses source breakpoints at 360, 390 and 430 via Tailwind lg (1024px), not new viewport logic", () => {
        const source = readFileSync(path.join(process.cwd(), "src/app/dashboard/projects/schedule/client-page.tsx"), "utf8");
        for (const width of [360, 390, 430]) {
            expect(source).not.toContain(String(width));
        }
        expect(source).toContain("lg:hidden");
        expect(source).toContain("hidden lg:block");
        expect(source).not.toMatch(/matchMedia|innerWidth|useMediaQuery/);
    });
});

describe("programme editor control names", () => {
    it("names editing controls by stage, including repeated stage names", () => {
        const html = render([phase("Demo", 0), phase("Demo", 7)]);
        for (const n of [1, 2]) {
            expect(html).toContain(`aria-label="Stage ${n} name"`);
            expect(html).toContain(`aria-label="Remove stage ${n}: Demo"`);
            expect(html).toContain(`aria-label="Working days for stage ${n}: Demo"`);
            expect(html).toContain(`aria-label="Starts after for stage ${n}: Demo"`);
        }
    });
});

for(const count of [6,16])it(`${count} stages: each editable row owns its corresponding phone summary`,()=>{
    const stages=Array.from({length:count},(_,i)=>({...phase(`Card stage ${i+1}`,i*7),manhours:40,...(i?{dependsOn:[i-1]}:{})}));
    const html=render(stages,"2027-01-04");
    const rows=[...html.matchAll(/<div class="flex border-b[^"]*" style="height:88px">/g)];
    expect(rows).toHaveLength(count);
    for(let i=0;i<count;i++){
        const row=html.slice(rows[i].index,rows[i+1]?.index??html.length);
        expect(row).toContain(`data-planner-phone-phase="${i}"`);
        expect(row).toContain("data-planner-phone-phase-dates");
        expect(row).toContain("data-planner-phone-phase-duration");
        expect(row).toContain("data-planner-phone-phase-span");
        expect(row).toContain(`value="Card stage ${i+1}"`);
        expect(row).toContain(`aria-label="Working days for stage ${i+1}: Card stage ${i+1}"`);
        expect(row).toContain(`aria-label="Starts after for stage ${i+1}: Card stage ${i+1}"`);
        expect(row).toContain("40 labour hours");
    }
});


describe("D260 phone programme context", () => {
    it("labels the existing whole-programme bar scale, not each stage's own bounds", () => {
        const html = render();
        expect(html.match(/data-planner-phone-span-start="2026-10-19"/g)).toHaveLength(3);
        expect(html.match(/data-planner-phone-span-end="2026-11-06"/g)).toHaveLength(3);
        expect(html.match(/>Scale start<\/dt>/g)).toHaveLength(3);
        expect(html.match(/>Scale end<\/dt>/g)).toHaveLength(3);
    });
    it("includes both years when the existing stage dates cross a year boundary without mutating phases", () => {
        const stages = [phase("Cross-year stage", 0, 10)]; const before = JSON.stringify(stages);
        const dates = phoneStageDates(render(stages, "2026-12-28"))[0];
        expect(dates).toContain("2026"); expect(dates).toContain("2027");
        expect(JSON.stringify(stages)).toBe(before);
    });
    it.each([[1, "1 labour hour"], [.4, "0 labour hours"]])("labels existing rounded hours %s without changing their value", (hours, expected) => {
        const stages = [{ ...phase("Hours", 0), manhours: Number(hours) }]; const before = JSON.stringify(stages);
        const html = render(stages);
        expect(html).toContain(expected); expect(html).not.toContain(`${expected}s`);
        expect(JSON.stringify(stages)).toBe(before);
    });
});

describe("D261 plain contractor programme wording", () => {
    for (const count of [6, 16]) it(`${count} stages: explains labour hours and drag controls without changing values`, () => {
        const stages = Array.from({length: count}, (_, i) => phase(`Stage ${i + 1}`, i * 7));
        const before = JSON.stringify(stages); const html = render(stages, "2027-01-04");
        expect(html).toContain(">Labour hours</p>");
        expect(html).toContain("Total labour hours divided by this job&#x27;s productive hours per day");
        expect(html).toContain("Drag the bar to move it or the handle on its right to change its length.");
        expect(html).toContain("Marks and handles do not add days.");
        expect(html).not.toMatch(/Manhours|manhours|Weekly move and resize snapping is unchanged|ticks and grips are controls/);
        if (count === 16) expect(html).toContain("Moving a bar or changing its length still snaps to weeks.");
        expect(JSON.stringify(stages)).toBe(before);
        expect(html).toContain(`${count * 40}h`);
    });
    it("uses the same wording for no recorded labour hours", () => {
        const html = render([{ ...phase("Saved stage", 0), manhours: 0 }]);
        expect(html).toContain("No labour hours"); expect(html).not.toMatch(/Manhours|manhours/);
    });
});
