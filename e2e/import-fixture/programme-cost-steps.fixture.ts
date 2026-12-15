import { test, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
for (const count of [6, 16]) for (const width of [375, 1440]) {
    test(`programme cost steps ${count} stages at ${width}px`, async ({ page, context }, info) => {
        test.skip(info.project.name !== "desktop", "Separate mouse viewports with one native Space activation; not full touch/keyboard evidence.");
        await page.setViewportSize({ width, height: 900 });
        const blocked: string[] = [];
        await context.route("**/*", route => { const url = new URL(route.request().url()); if (url.hostname !== "127.0.0.1" || route.request().method() !== "GET") { blocked.push(route.request().method()); return route.abort(); } return route.continue(); });
        await page.goto(`/admin-e2e-import-fixture/programme-cost-steps?count=${count}`);
        const panel = page.locator("[data-programme-costs]");
        await expect(panel.locator("[data-programme-costs-change]")).toBeVisible();
        const money = await panel.locator("[data-programme-costs-change]").innerText();
        const lines = await panel.locator("[data-programme-cost-line]").allTextContents();
        const height = await panel.evaluate(node => node.getBoundingClientRect().height);
        await writeFile(info.outputPath(`cost-steps-${count}-${width}.json`), JSON.stringify({ count, width, money, lines, height }));
        await page.screenshot({ path: info.outputPath(`cost-steps-${count}-${width}-initial.png`), fullPage: true });
        await expect(panel.locator("[data-programme-cost-step]")).toHaveCount(3);
        for (const id of ["labour", "attendance", "hire"]) await expect(panel.locator(`[data-programme-cost-step="${id}"]`)).not.toHaveAttribute("open", "");
        const guidance = panel.locator("#programme-costs-double-charge-guidance");
        await expect(guidance).toBeVisible();
        expect(await guidance.evaluate(node => node.closest("[data-programme-cost-step]") === null)).toBe(true);
        await expect(panel.locator("[data-programme-costs-duplicates]")).toBeVisible();
        const labour = panel.locator('[data-programme-cost-step="labour"]');
        const summary = labour.locator("summary");
        await summary.focus(); await summary.press("Space");
        await expect(labour).toHaveAttribute("open", "");
        await page.getByLabel("Crew name", { exact: true }).fill("Retained crew draft");
        await summary.click(); await expect(labour).not.toHaveAttribute("open", "");
        await summary.click(); await expect(page.getByLabel("Crew name", { exact: true })).toHaveValue("Retained crew draft");
        await summary.click();
        expect(await panel.locator("[data-programme-costs-change]").innerText()).toBe(money);
        expect(await panel.locator("[data-programme-cost-line]").allTextContents()).toEqual(lines);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        await expect(panel.getByRole("button", { name: "Apply programme costs to the estimate", exact: true })).toBeDisabled();
        expect(blocked).toEqual([]);
        await page.screenshot({ path: info.outputPath(`cost-steps-${count}-${width}-retained.png`), fullPage: true });
    });
}
