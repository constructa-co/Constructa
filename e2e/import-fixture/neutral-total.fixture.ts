import { expect, test } from "@playwright/test";
for (const width of [375, 1440]) for (const scenario of ["domestic", "commercial"]) {
    test(`neutral total ${scenario} ${width}`, async ({ page }, info) => {
        test.skip(info.project.name !== "desktop", "Display wording at two widths; no touch, save or full journey acceptance.");
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ reducedMotion: "reduce" });
        const writes: string[] = [];
        await page.route("**/*", async route => {
            const request = route.request();
            if (!["GET", "HEAD"].includes(request.method())) { writes.push(request.method()); await route.abort(); }
            else if (new URL(request.url()).hostname !== "127.0.0.1") await route.abort();
            else await route.continue();
        });
        await page.goto(`/admin-e2e-import-fixture/neutral-total?scenario=${scenario}`);
        const total = page.locator("[data-price-total]");
        const dock = page.locator("[data-running-total]");
        const expected = scenario === "domestic" ? ["£1,555.09", "£1,866.11"] : ["£7,127.51", "£7,127.51"];
        await expect(total.locator("[data-contract-sum]")).toHaveText(expected[0]);
        await expect(total.locator("[data-total-inc-vat] dd")).toHaveText(expected[1]);
        await expect(dock.locator("[data-in-view-contract-sum]")).toHaveText([expected[0], expected[0]]);
        await total.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
        await total.screenshot({ path: info.outputPath(`neutral-card-${scenario}-${width}.png`) });
        await dock.screenshot({ path: info.outputPath(`neutral-dock-${scenario}-${width}.png`) });
        await expect.soft(total).not.toContainText("Saved total before VAT");
        await expect.soft(dock).not.toContainText("Saved total before VAT");
        await expect.soft(dock).toContainText("Check the save message for each change before using this total.");
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect(writes).toEqual([]);
    });
}
