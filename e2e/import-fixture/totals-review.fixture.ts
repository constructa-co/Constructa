import { expect, test } from "@playwright/test";

for (const width of [375, 1440]) for (const scenario of ["domestic", "commercial"]) {
    test(`totals wording ${scenario} at ${width}`, async ({ page }, info) => {
        test.skip(info.project.name !== "desktop", "Explicit 375/1440 mouse visual cases; no touch or keyboard claim.");
        await page.setViewportSize({ width, height: 900 });
        const outside: string[] = [];
        await page.route("**/*", async route => {
            const url = new URL(route.request().url());
            if (url.hostname !== "127.0.0.1") { outside.push(url.origin); await route.abort(); }
            else await route.continue();
        });
        await page.goto(`/admin-e2e-import-fixture/totals-review?scenario=${scenario}`);
        const total = page.locator("[data-price-total]");
        await total.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath(`totals-${scenario}-${width}.png`) });
        const saved = scenario === "commercial" ? "£12,305.00" : "£1,320.55";
        const included = scenario === "commercial" ? "£6,805.00" : "£120.55";
        await expect.soft(total).toContainText("Additional preliminaries (0%)");
        await expect.soft(total).toContainText(`${included} of preliminaries is already included in Your price lines above.`);
        await expect.soft(total.locator("[data-contract-sum]")).toHaveText(saved);
        await expect.soft(total).toContainText(scenario === "commercial" ? "£12,305.00" : "£1,584.66");
        const dock = page.locator("[data-running-total]");
        await expect.soft(dock).toContainText("Open edits are not included in the saved total.");
        await expect.soft(dock.locator("[data-in-view-contract-sum]").first()).toHaveText(saved);
        expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect(outside).toEqual([]);
    });
}
