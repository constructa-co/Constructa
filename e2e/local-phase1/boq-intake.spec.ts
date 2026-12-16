import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import type { BoqIntakeFixture } from "./boq-intake-entry";

// D139: the ACTUAL all-tab client BoQ dialog (src/app/dashboard/projects/costs/boq-import.tsx)
// in an offline browser. A synthetic .xlsx is uploaded through the dialog's own file input and
// read by the installed SheetJS and the real all-tab extractor. Tabs are ticked and unticked,
// excluded and unresolved rows are opened with their reasons, the acknowledgement gate is used,
// the dialog is cancelled with nothing saved, then saved through a MOCK action into an in-memory
// store. The MOCK is not hosted persistence: no Auth, database, server action or network runs.
// Build: node e2e/local-phase1/build-brief-price.mjs <abs-out> boq-intake
const output = process.env.CONSTRUCTA_LOCAL_PHASE1_OUTPUT!;
const bundle = readFileSync(path.join(output, "components.js"), "utf8");
const css = readFileSync(path.join(output, "components.css"), "utf8");
let requests: string[] = [];
let pageErrors: string[] = [];

const scope = {
    dialog: "REAL BoQImport component, compiled Tailwind",
    workbookReader: "REAL installed SheetJS + src/lib/boq-workbook.ts extractor/reconciliation/blockers",
    workbook: "SYNTHETIC xlsx built in this spec (TEST DATA)",
    saveAction: "MOCK createBoQEstimateAction: real CreateBoQEstimateSchema, then in-memory store only",
    hostedPersistence: "NOT_RUN (no Auth, Supabase/PostgREST, insert/activation, all-or-nothing)",
    host: "STAND-IN for AdvancedEstimate: records onImported/onClose, never navigates",
    pdf: "REFUSED, not exercised",
    network: "context offline + abort-all route + CSP connect-src none; zero requests asserted",
};

const FILE = "synthetic-client-boq.xlsx";
const LONG = "Provisional allowance for breaking out and removing unforeseen buried obstructions to be measured and valued on site if encountered during the works";

/** Five tabs: a cover, two bills, a build-up repeating bill items, and a summary. */
function syntheticWorkbook(): Buffer {
    const wb = XLSX.utils.book_new();
    const tab = (name: string, rows: (string | number)[][]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
    const header = ["Ref", "Description", "Qty", "Unit", "Rate", "Total"];
    tab("Cover", [["Synthetic Test Client — tender bill of quantities"], ["TEST DATA ONLY — not a real project"]]);
    tab("Bill 1 Groundworks", [
        ["Bill 1 — Groundworks (synthetic test data)"],
        header,
        ["", "Excavation"],
        ["1.1", "Excavate topsoil to reduce levels", 120, "m2", 4.5, 540],
        ["1.2", "Cart away excavated spoil", 36, "m3", 28, 1008],
        ["1.3", LONG],
        ["1.4", "Hardcore sub-base 150mm thick", 80, "m2", 12, 960],
        [],
        ["", "", 5, "m2", 10, 50],
        ["", "Carried to summary", "", "", "", 2508],
    ]);
    tab("Bill 2 Drainage", [
        header,
        ["2.1", "100mm uPVC drain run in trench", 25, "m", 32, 800],
        ["2.2", "Precast inspection chamber", 2, "nr", 450, 900],
    ]);
    tab("Build-up", [
        header,
        ["BU1", "Excavate topsoil to reduce levels", 120, "m2", 4.5, 540],
        ["BU2", "Cart away excavated spoil", 36, "m3", 28, 1008],
    ]);
    tab("Summary", [["Description", "Total"], ["Bill 1 Groundworks", 2508], ["Bill 2 Drainage", 1700]]);
    return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

/** D164/D167: wholly synthetic multi-tab commercial shape; no real tender data. */
function robustnessWorkbook(kind: "commercial" | "domestic", totalMode: "match" | "mismatch" | "ambiguous" = "match"): Buffer {
    const wb = XLSX.utils.book_new();
    const header = ["Ref", "Description", "Qty", "Unit", "Rate", "Total"];
    const visible = kind === "commercial" ? 16 : 1;
    let next = 1;
    for (let tab = 0; tab < visible; tab++) {
        const count = kind === "commercial" ? (tab < 7 ? 4 : 3) : 12;
        const rows: (string | number)[][] = [["TEST DATA ONLY — synthetic bill"], header, ["", "Synthetic section"]];
        for (let line = 0; line < count; line++, next++) {
            const duplicateRef = kind === "commercial" && next <= 2;
            rows.push([duplicateRef ? "DUPLICATE" : `S${next}`, `Synthetic ${kind} activity ${next}`, "2", ["m2", "m²", "nr", "no"][(next - 1) % 4], "£3.50", 7]);
        }
        rows.push([], ["", "Grand total", "", "", "", tab === 0 && totalMode === "mismatch" ? count * 7 + 74 : count * 7]);
        if (tab === 0 && totalMode === "ambiguous") rows.push(["", "Grand total", "", "", "", count * 7 + 74]);
        const sheet = XLSX.utils.aoa_to_sheet(rows);
        sheet["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 5 } }];
        // A real cached formula, not a formula string mistaken for a quantity.
        sheet.F4 = { t: "n", f: "C4*3.5", v: 7 };
        XLSX.utils.book_append_sheet(wb, sheet, kind === "commercial" ? `Visible ${String(tab + 1).padStart(2, "0")}` : "Domestic bill");
    }
    if (kind === "commercial") {
        for (let tab = 0; tab < 19; tab++) {
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([header, [`H${tab}`, "HIDDEN TEST ROW — must never import", 1, "item", 74, 74]]), `Hidden ${String(tab + 1).padStart(2, "0")}`);
        }
        wb.Workbook = { Sheets: wb.SheetNames.map((name, index) => ({ name, Hidden: index < 16 ? 0 : index === 34 ? 2 : 1 })) };
    }
    return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

async function uploadRobustnessWorkbook(page: Page, kind: "commercial" | "domestic", totalMode: "match" | "mismatch" | "ambiguous" = "match") {
    await openButton(page).focus();
    await page.keyboard.press("Enter");
    await assertDialogA11yShell(page);
    await page.locator('input[type="file"]').setInputFiles({
        name: `synthetic-${kind}-${totalMode}.xlsx`,
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: robustnessWorkbook(kind, totalMode),
    });
    await expect(page.locator("[data-boq-reconciliation]")).toBeVisible();
}

/** Exactly what the save must receive once Build-up is unticked: Bill 1 and Bill 2 items only. */
const EXPECTED_LINES = [
    { client_ref: "1.1", section: "Bill 1 Groundworks", description: "Excavate topsoil to reduce levels", quantity: 120, unit: "m2", unit_rate: 4.5, line_total: 540 },
    { client_ref: "1.2", section: "Bill 1 Groundworks", description: "Cart away excavated spoil", quantity: 36, unit: "m3", unit_rate: 28, line_total: 1008 },
    { client_ref: "1.4", section: "Bill 1 Groundworks", description: "Hardcore sub-base 150mm thick", quantity: 80, unit: "m2", unit_rate: 12, line_total: 960 },
    { client_ref: "2.1", section: "Bill 2 Drainage", description: "100mm uPVC drain run in trench", quantity: 25, unit: "m", unit_rate: 32, line_total: 800 },
    { client_ref: "2.2", section: "Bill 2 Drainage", description: "Precast inspection chamber", quantity: 2, unit: "nr", unit_rate: 450, line_total: 900 },
];

type Snapshot = Pick<BoqIntakeFixture, "hostEvents" | "actionCalls" | "refusedCalls" | "store">;
const snapshot = (page: Page): Promise<Snapshot> => page.evaluate(() => {
    const f = window.__boqIntakeLocal;
    return structuredClone({ hostEvents: f.hostEvents, actionCalls: f.actionCalls, refusedCalls: f.refusedCalls, store: f.store });
});

const openButton = (page: Page) => page.getByRole("button", { name: "Open client BoQ import" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Import Client BoQ" });
const dialogTitle = (page: Page) => page.getByRole("heading", { level: 2, name: "Import Client BoQ" });
const closeButton = (page: Page) => page.getByRole("button", { name: "Close client BoQ import" });
const tabBox = (page: Page, tab: string) => page.getByRole("checkbox", { name: `Import tab ${tab}` });
const totals = (page: Page) => page.locator("[data-boq-reconciliation-totals]");
const importButton = (page: Page) => page.getByRole("button", { name: /^Import \d+ items$/ });
const ack = (page: Page) => page.locator("[data-boq-unresolved-ack] input[type=checkbox]");
const listRow = (page: Page, list: "excluded" | "unresolved", at: string) =>
    page.locator(`[data-boq-row-list="${list}"] > div`).filter({ has: page.getByText(at, { exact: true }) });

/** Every descendant of the dialog panel must fit horizontally (no clipped sideways scroll). */
async function assertZeroDialogHorizontalOverflow(page: Page) {
    const offenders = await dialog(page).evaluate((root) => {
        const exclude = (node: HTMLElement) => {
            const style = getComputedStyle(node);
            if (style.display === "none" || style.visibility === "hidden") return true;
            if (style.position === "absolute") {
                const w = parseFloat(style.width);
                const h = parseFloat(style.height);
                const onePx = w <= 1 && h <= 1;
                const clip = style.clip ?? "";
                const clipped =
                    /rect\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)/.test(clip) ||
                    style.clipPath === "inset(50%)" ||
                    /inset\(50%\)/.test(style.clipPath);
                if (onePx && (style.overflow === "hidden" || clipped)) return true;
            }
            return false;
        };
        const hits: string[] = [];
        const walk = (el: Element) => {
            const node = el as HTMLElement;
            if (!exclude(node) && node.scrollWidth > node.clientWidth + 1) {
                hits.push(`${node.tagName}${node.dataset.boqRowList ? `[data-boq-row-list=${node.dataset.boqRowList}]` : ""} scroll=${node.scrollWidth} client=${node.clientWidth}`);
            }
            for (const child of el.children) walk(child);
        };
        walk(root);
        return hits;
    });
    expect(offenders, offenders.join("; ")).toEqual([]);
}

async function assertDialogA11yShell(page: Page) {
    const panel = dialog(page);
    await expect(panel).toBeVisible();
    await expect(panel).toHaveAttribute("aria-modal", "true");
    await expect(panel).toHaveAttribute("aria-labelledby", /.+/);
    await expect(dialogTitle(page)).toBeVisible();
}

/** Tab-table right columns and list reasons stay inside the panel; sticky header is opaque. */
async function assertDialogLayoutAtNarrowWidth(page: Page, viewportWidth: number) {
    await assertZeroDialogHorizontalOverflow(page);
    const metrics = await dialog(page).evaluate((root) => {
        const rootRect = root.getBoundingClientRect();
        const lastTh = root.querySelector("thead th:last-child") as HTMLElement | null;
        const lastTd = root.querySelector("tbody tr:first-child td:last-child") as HTMLElement | null;
        const thead = root.querySelector("thead") as HTMLElement | null;
        const theadStyle = thead ? getComputedStyle(thead) : null;
        const theadBg = theadStyle?.backgroundColor ?? "";
        const theadZ = theadStyle?.zIndex ?? "";
        const parseBgAlpha = (bg: string): number | null => {
            if (!bg || bg === "transparent") return 0;
            const m = bg.match(/^rgba?\(([^)]+)\)$/);
            if (!m) return null;
            const parts = m[1].split(",").map((p) => p.trim());
            if (parts.length === 4) return Number.parseFloat(parts[3]);
            if (parts.length === 3) return 1;
            return null;
        };
        const theadBgAlpha = parseBgAlpha(theadBg);
        const reasons: { text: string; clip: boolean; w: number; sw: number }[] = [];
        for (const row of root.querySelectorAll("[data-boq-row-list] > div")) {
            const reason = row.querySelectorAll("span")[1] as HTMLElement | undefined;
            if (!reason) continue;
            reasons.push({
                text: reason.textContent ?? "",
                clip: reason.scrollWidth > reason.clientWidth + 1,
                w: reason.clientWidth,
                sw: reason.scrollWidth,
            });
        }
        return {
            rootRight: rootRect.right,
            lastThRight: lastTh?.getBoundingClientRect().right ?? null,
            lastTdRight: lastTd?.getBoundingClientRect().right ?? null,
            theadBg,
            theadBgAlpha,
            theadZ,
            reasons,
        };
    });
    expect(metrics.lastThRight).not.toBeNull();
    expect(metrics.lastTdRight).not.toBeNull();
    expect(metrics.lastThRight!).toBeLessThanOrEqual(viewportWidth + 0.5);
    expect(metrics.lastTdRight!).toBeLessThanOrEqual(viewportWidth + 0.5);
    expect(metrics.lastThRight!).toBeLessThanOrEqual(metrics.rootRight + 0.5);
    expect(metrics.lastTdRight!).toBeLessThanOrEqual(metrics.rootRight + 0.5);
    expect(metrics.theadBgAlpha).toBe(1);
    expect(Number.parseInt(metrics.theadZ, 10)).toBeGreaterThan(0);
    for (const reason of metrics.reasons) {
        expect(reason.clip, `reason truncated: ${reason.text}`).toBe(false);
        expect(reason.text.length).toBeGreaterThan(0);
    }
}

async function openAndUpload(page: Page) {
    await openButton(page).click();
    await assertDialogA11yShell(page);
    await expect(dialogTitle(page)).toBeVisible();
    await page.locator('input[type="file"]').setInputFiles({
        name: FILE,
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: syntheticWorkbook(),
    });
    await expect(page.locator("[data-boq-reconciliation]")).toBeVisible();
}

/** Default read, tab choice, row reasons and the acknowledgement gate; ends with Build-up unticked and acknowledged. */
async function reviewAndChoose(page: Page, viewport: string, viewportWidth: number) {
    // Every tab is read and every row is accounted for.
    await expect(page.getByText("Read 5 tabs · 21 rows")).toBeVisible();
    await expect(totals(page)).toHaveText("7 items to import (from 7 rows) · 1 headings · 10 excluded · 2 unresolved · 1 blank — every row accounted for");
    await expect(page.locator("[data-boq-reconciliation]")).toHaveAttribute("data-boq-balanced", "true");
    await expect(page.locator("[data-boq-sheet]")).toHaveCount(5);
    await expect(page.locator('[data-boq-sheet="Cover"]')).toHaveAttribute("data-boq-sheet-status", "non_boq");
    await expect(page.locator('[data-boq-sheet="Summary"]')).toHaveAttribute("data-boq-sheet-status", "summary");
    await expect(tabBox(page, "Cover")).toBeDisabled();
    await expect(tabBox(page, "Summary")).not.toBeChecked();
    for (const t of ["Bill 1 Groundworks", "Bill 2 Drainage", "Build-up"]) await expect(tabBox(page, t)).toBeChecked();
    await expect(page.getByText(/Items come from 3 tabs/)).toBeVisible();
    await expect(importButton(page)).toHaveText("Import 7 items");

    // Unticking the build-up tab drops its repeated items; its rows become "not selected".
    await tabBox(page, "Build-up").uncheck();
    await expect(totals(page)).toHaveText("5 items to import (from 5 rows) · 1 headings · 12 excluded · 2 unresolved · 1 blank — every row accounted for");
    await expect(importButton(page)).toHaveText("Import 5 items");

    // Excluded rows, each with its tab, row number and reason.
    await page.getByRole("button", { name: "12 excluded" }).click();
    await expect(page.locator('[data-boq-row-list="excluded"] > div')).toHaveCount(12);
    for (const [at, reason] of [
        ["Cover!1", "Cover, notes or contents tab"],
        ["Bill 1 Groundworks!1", "Title rows above the column header"],
        ["Bill 1 Groundworks!2", "Column header row"],
        ["Bill 1 Groundworks!10", "Total / carried / brought-forward row"],
        ["Build-up!2", "Tab not selected for import"],
        ["Build-up!3", "Tab not selected for import"],
        ["Summary!2", "Tab not selected for import"],
    ]) await expect(listRow(page, "excluded", at)).toContainText(reason);
    await assertDialogLayoutAtNarrowWidth(page, viewportWidth);
    await page.screenshot({ path: path.join(output, `boq-intake-${viewport}-excluded.png`), fullPage: true });

    // Unresolved rows, with reasons; they block import until acknowledged.
    await page.getByRole("button", { name: "2 unresolved" }).click();
    await expect(page.locator('[data-boq-row-list="unresolved"] > div')).toHaveCount(2);
    await expect(listRow(page, "unresolved", "Bill 1 Groundworks!6")).toContainText("Referenced item with no quantity, unit, rate or total");
    await expect(listRow(page, "unresolved", "Bill 1 Groundworks!9")).toContainText("Figures with no description");
    await assertDialogLayoutAtNarrowWidth(page, viewportWidth);
    await expect(page.locator("[data-boq-unresolved-ack]")).toContainText("I have reviewed the 2 unresolved row(s). They will not be imported.");
    await expect(importButton(page)).toBeDisabled();
    await ack(page).check();
    await page.getByRole("combobox", { name: "Imported rate basis" }).selectOption("cost");
    await expect(importButton(page)).toBeEnabled();

    // Changing the tab choice clears the acknowledgement; changing it back restores the count, not the tick.
    await tabBox(page, "Summary").check();
    await expect(totals(page)).toContainText("7 items to import (from 7 rows)");
    await expect(ack(page)).not.toBeChecked();
    await expect(importButton(page)).toBeDisabled();
    await tabBox(page, "Summary").uncheck();
    await expect(totals(page)).toContainText("5 items to import (from 5 rows)");
    await expect(importButton(page)).toBeDisabled();
    await ack(page).check();
    await page.getByRole("combobox", { name: "Imported rate basis" }).selectOption("cost");
    await expect(importButton(page)).toBeEnabled();
    expect(await page.locator("[data-boq-import-blockers]").count()).toBe(0);
    await page.screenshot({ path: path.join(output, `boq-intake-${viewport}-ready.png`), fullPage: true });
}

test.beforeEach(async ({ page, context }) => {
    requests = []; pageErrors = [];
    page.on("request", (request) => requests.push(request.url()));
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await context.setOffline(true);
    await context.route("**/*", (route) => route.abort());
    await page.setContent('<!doctype html><html lang="en"><head><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; script-src &#39;unsafe-inline&#39;; style-src &#39;unsafe-inline&#39;; img-src data:; connect-src &#39;none&#39;; form-action &#39;none&#39;"><title>Local client BoQ intake fixture</title></head><body><div id="app"></div></body></html>');
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: bundle });
});

test.afterEach(async ({ page }, info) => {
    expect(requests).toEqual([]);
    expect(pageErrors).toEqual([]);
    await info.attach("scope", { body: JSON.stringify({ ...scope, ...await snapshot(page), requests, pageErrors }), contentType: "application/json" });
});

for (const [viewport, size] of [["desktop", { width: 1440, height: 900 }], ["phone375", { width: 375, height: 812 }]] as const) {
    test.describe(viewport, () => {
        test.use({ viewport: size });

        test(`${viewport}: real all-tab dialog — pick and untick tabs, row reasons, acknowledgement, cancel saves nothing`, async ({ page }) => {
            await openAndUpload(page);
            await reviewAndChoose(page, viewport, size.width);
            const box = await dialog(page).boundingBox();
            expect(box).not.toBeNull();
            expect(box!.x).toBeGreaterThanOrEqual(0);
            expect(box!.x + box!.width).toBeLessThanOrEqual(size.width);
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
            await assertZeroDialogHorizontalOverflow(page);

            await closeButton(page).click();
            await expect(dialog(page)).toHaveCount(0);
            const after = await snapshot(page);
            expect(after.hostEvents).toEqual(["opened", "closed"]);
            expect(after.actionCalls).toEqual([]);
            expect(after.refusedCalls).toEqual([]);
            expect(after.store).toEqual({ estimates: [], estimateLines: [] });
            await expect(openButton(page)).toBeFocused();
        });

        test(`${viewport}: Escape closes dialog with nothing saved and restores opener focus`, async ({ page }) => {
            await openButton(page).focus();
            await openAndUpload(page);
            await reviewAndChoose(page, viewport, size.width);
            expect((await snapshot(page)).actionCalls).toEqual([]);

            await page.keyboard.press("Escape");
            await expect(dialog(page)).toHaveCount(0);
            const after = await snapshot(page);
            expect(after.hostEvents).toEqual(["opened", "closed"]);
            expect(after.actionCalls).toEqual([]);
            expect(after.refusedCalls).toEqual([]);
            expect(after.store).toEqual({ estimates: [], estimateLines: [] });
            await expect(openButton(page)).toBeFocused();
        });

        test(`${viewport}: real all-tab dialog — save sends exactly the selected tabs' lines to the MOCK store`, async ({ page }) => {
            await openAndUpload(page);
            await reviewAndChoose(page, viewport, size.width);
            expect((await snapshot(page)).actionCalls).toEqual([]);

            await page.getByRole("combobox", { name: "Imported rate basis" }).selectOption("cost");
            await importButton(page).click();
            await expect(page.locator("[data-boq-imported-count]")).toHaveText("BoQ imported successfully — 5 of 5 lines saved");
            await page.screenshot({ path: path.join(output, `boq-intake-${viewport}-saved.png`), fullPage: true });

            const saved = await snapshot(page);
            expect(saved.actionCalls).toHaveLength(1);
            const call = saved.actionCalls[0];
            expect(call.projectId).toBe("3f0c9a52-7d1e-4b6a-9c4e-0d1a2b3c4d5e");
            expect(call.boq).toEqual({ rate_basis: "cost", filename: FILE, sections: ["Bill 1 Groundworks", "Bill 2 Drainage"], lines: EXPECTED_LINES, totalLines: 5 });
            // No build-up, summary, cover, unresolved or total row reached the save.
            expect(call.boq.lines.map((l) => l.client_ref)).toEqual(["1.1", "1.2", "1.4", "2.1", "2.2"]);
            expect(saved.store.estimates).toEqual([{ id: "mock-estimate-1", project_id: call.projectId, version_name: `Client BoQ — ${FILE}`, is_active: true }]);
            expect(saved.store.estimateLines).toEqual(EXPECTED_LINES.map((l) => ({ ...l, estimate_id: "mock-estimate-1" })));
            expect(saved.hostEvents).toEqual(["opened", `imported:mock-estimate-1:${FILE}`]);
            expect(saved.refusedCalls).toEqual([]);

            await page.getByRole("button", { name: "Go to Estimate" }).click();
            await expect(dialogTitle(page)).toHaveCount(0);
            expect((await snapshot(page)).hostEvents).toEqual(["opened", `imported:mock-estimate-1:${FILE}`, "closed"]);
        });
    });
}


for (const [viewport, size] of [["desktop1440", { width: 1440, height: 900 }], ["phone375", { width: 375, height: 812 }]] as const) {
    test.describe(`D164 A1 ${viewport}`, () => {
        test.use({ viewport: size });

        test("35 synthetic tabs: 19 hidden cannot be selected, 55 visible lines save exactly once with keyboard access", async ({ page }) => {
            await uploadRobustnessWorkbook(page, "commercial");
            await expect(page.locator("[data-boq-sheet]")).toHaveCount(35);
            await expect(page.locator("[data-boq-hidden-tabs-notice]")).toHaveText("19 hidden tab(s) skipped. Only visible tabs can be imported.");
            await expect(importButton(page)).toHaveText("Import 55 items");
            for (let n = 1; n <= 19; n++) {
                const hidden = tabBox(page, `Hidden ${String(n).padStart(2, "0")}`);
                await expect(hidden).toBeDisabled();
                await expect(hidden).not.toBeChecked();
            }
            // Native Space toggles a visible tab; the skipped hidden rows never return.
            const first = tabBox(page, "Visible 01");
            await first.focus();
            await page.keyboard.press("Space");
            await expect(importButton(page)).toHaveText("Import 51 items");
            await page.keyboard.press("Space");
            await expect(importButton(page)).toHaveText("Import 55 items");
            await page.keyboard.press("Tab");
            await expect(tabBox(page, "Visible 02")).toBeFocused();
            // Capture before the geometry assertion as well, so a regression leaves visible evidence.
            await page.screenshot({ path: path.join(output, `a1-commercial-${viewport}-hidden-skipped.png`), fullPage: true });
            await assertZeroDialogHorizontalOverflow(page);
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
            await page.getByRole("combobox", { name: "Imported rate basis" }).selectOption("cost");
            await importButton(page).click();
            await expect(page.locator("[data-boq-imported-count]")).toHaveText("BoQ imported successfully — 55 of 55 lines saved");
            const saved = await snapshot(page);
            expect(saved.actionCalls).toHaveLength(1);
            expect(saved.refusedCalls).toEqual([]);
            expect(saved.store.estimateLines).toHaveLength(55);
            expect(saved.store.estimateLines.reduce((sum, line) => sum + line.line_total, 0)).toBe(385);
            expect(saved.store.estimateLines.filter((line) => line.client_ref === "DUPLICATE")).toHaveLength(2);
            expect(saved.store.estimateLines.every((line) => line.quantity === 2 && line.unit_rate === 3.5 && line.line_total === 7)).toBe(true);
            expect(saved.store.estimateLines.some((line) => line.description.includes("HIDDEN") || line.client_ref?.startsWith("H") || line.line_total === 74)).toBe(false);
            expect(saved.store.estimateLines.map((line) => line.description)).toEqual(Array.from({ length: 55 }, (_, i) => `Synthetic commercial activity ${i + 1}`));
            await page.screenshot({ path: path.join(output, `a1-commercial-${viewport}-saved.png`), fullPage: true });
        });

        test("a mismatching client grand total is visible and never replaces the 12 computed line totals", async ({ page }) => {
            await uploadRobustnessWorkbook(page, "domestic", "mismatch");
            const comparison = page.locator('[data-boq-client-total-comparison="mismatch"][data-boq-client-total-sheet="Domestic bill"]');
            await expect(comparison).toContainText("file £158.00 differs from line sum £84.00");
            await expect(comparison).toContainText("Total rows are not imported.");
            await expect(page.locator('[data-boq-client-total-comparison="match"]')).toHaveCount(0);
            await page.getByRole("combobox", { name: "Imported rate basis" }).selectOption("cost");
            await expect(importButton(page)).toBeEnabled();
            await comparison.scrollIntoViewIfNeeded();
            await assertZeroDialogHorizontalOverflow(page);
            await page.screenshot({ path: path.join(output, `a1-grand-total-mismatch-${viewport}.png`), fullPage: true });
            await page.getByRole("combobox", { name: "Imported rate basis" }).selectOption("cost");
            await importButton(page).click();
            await expect(page.locator("[data-boq-imported-count]")).toHaveText("BoQ imported successfully — 12 of 12 lines saved");
            const saved = await snapshot(page);
            expect(saved.actionCalls).toHaveLength(1);
            expect(saved.store.estimateLines).toHaveLength(12);
            expect(saved.store.estimateLines.reduce((sum, line) => sum + line.line_total, 0)).toBe(84);
            expect(saved.store.estimateLines.every((line) => line.line_total === 7)).toBe(true);
            expect(saved.actionCalls[0].boq).not.toHaveProperty("clientTotalComparisons");
            expect(saved.store.estimateLines.some((line) => /grand total/i.test(line.description))).toBe(false);
        });

        test("duplicate grand totals stay explicitly unreconciled rather than displaying a false match", async ({ page }) => {
            await uploadRobustnessWorkbook(page, "domestic", "ambiguous");
            const unknown = page.locator('[data-boq-client-total-comparison="unreconciled"][data-boq-client-total-sheet="Domestic bill"]');
            await expect(unknown).toHaveCount(2);
            for (const row of await unknown.all()) await expect(row).toContainText("not reconciled");
            await expect(page.locator('[data-boq-client-total-comparison="match"]')).toHaveCount(0);
            await expect(page.locator('[data-boq-client-total-comparison="mismatch"]')).toHaveCount(0);
            await expect(importButton(page)).toHaveText("Import 12 items");
            await assertZeroDialogHorizontalOverflow(page);
            await unknown.first().scrollIntoViewIfNeeded();
            await page.screenshot({ path: path.join(output, `a1-grand-total-ambiguous-${viewport}.png`), fullPage: true });
            expect((await snapshot(page)).actionCalls).toEqual([]);
        });

        test("domestic 12-line bill preserves quantities and rates in the mock save", async ({ page }) => {
            await uploadRobustnessWorkbook(page, "domestic");
            await expect(importButton(page)).toHaveText("Import 12 items");
            await expect(page.locator('[data-boq-client-total-comparison="match"][data-boq-client-total-sheet="Domestic bill"]')).toHaveCount(1);
            await page.getByRole("combobox", { name: "Imported rate basis" }).selectOption("cost");
            await expect(importButton(page)).toBeEnabled();
            await assertZeroDialogHorizontalOverflow(page);
            await page.screenshot({ path: path.join(output, `a1-domestic-${viewport}-ready.png`), fullPage: true });
            await page.getByRole("combobox", { name: "Imported rate basis" }).selectOption("cost");
            await importButton(page).click();
            await expect(page.locator("[data-boq-imported-count]")).toHaveText("BoQ imported successfully — 12 of 12 lines saved");
            const saved = await snapshot(page);
            expect(saved.actionCalls).toHaveLength(1);
            expect(saved.store.estimateLines).toHaveLength(12);
            expect(saved.store.estimateLines.reduce((sum, line) => sum + line.line_total, 0)).toBe(84);
            expect(saved.store.estimateLines.every((line) => line.quantity === 2 && line.unit_rate === 3.5)).toBe(true);
        });
    });
}
