import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
for (const scenario of ["domestic", "commercial"]) for (const width of [375, 1440]) {
    test(`stage removal cancellation ${scenario} ${width}px`, async ({ page, context }, info) => {
        test.skip(info.project.name !== "desktop", "Mouse viewports and native confirmation cancellation; not touch/full keyboard or persistence proof.");
        await page.setViewportSize({ width, height: 900 });
        const unexpected: string[] = [];
        await context.route("**/*", route => {
            const request = route.request(); const url = new URL(request.url());
            if (url.hostname !== "127.0.0.1" || request.method() !== "GET") { unexpected.push(`${request.method()} ${url.pathname}`); return route.abort(); }
            if (url.pathname.startsWith("/dashboard/")) return route.abort();
            return route.continue();
        });
        await page.goto(`/admin-e2e-import-fixture/phone-programme?scenario=${scenario}`);
        const table = page.locator("[data-planner-editing-table-scroll]"); const names = table.locator("input:not([type])");
        const count = scenario === "commercial" ? 16 : 6; await expect(names).toHaveCount(count);
        const values = await table.locator("input, select").evaluateAll(nodes => nodes.map(node => (node as HTMLInputElement).value));
        const dates = await page.locator("[data-planner-phone-phase-dates]").allTextContents();
        const remove = table.getByRole("button", { name: "Remove stage 1: TEST DATA Stage 1", exact: true }); await remove.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath(`removal-${scenario}-${width}-initial.png`), fullPage: true });
        const dialogs: string[] = [];
        page.on("dialog", async dialog => { dialogs.push(dialog.message()); await dialog.dismiss(); });
        await remove.click();
        await writeFile(info.outputPath(`removal-${scenario}-${width}.json`), JSON.stringify({ count, width, dialogs, unexpected, initialValues: values, valuesAfterCancel: await table.locator("input, select").evaluateAll(nodes => nodes.map(node => (node as HTMLInputElement).value)), initialDates: dates, datesAfterCancel: await page.locator("[data-planner-phone-phase-dates]").allTextContents() }));
        await page.screenshot({ path: info.outputPath(`removal-${scenario}-${width}-cancelled.png`), fullPage: true });
        expect(dialogs).toHaveLength(1); expect(dialogs[0]).toContain("stage 1: TEST DATA Stage 1"); expect(dialogs[0]).toContain("auto-save");
        await expect(names).toHaveCount(count);
        expect(await table.locator("input, select").evaluateAll(nodes => nodes.map(node => (node as HTMLInputElement).value))).toEqual(values);
        expect(await page.locator("[data-planner-phone-phase-dates]").allTextContents()).toEqual(dates);
        await expect(remove).toBeFocused();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        expect(unexpected).toEqual([]);
    });
}
