import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
for (const width of [375, 1440]) for (const scenario of ["domestic", "commercial"]) {
    test(`proposal optional ${scenario} ${width}`, async ({ page }, info) => {
        test.skip(info.project.name !== "desktop", "Two viewport layout checks with native keyboard disclosure; no touch, save or whole journey acceptance.");
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ reducedMotion: "reduce" });
        const writes: string[] = [];
        await page.route("**/*", async route => {
            const request = route.request();
            if (!["GET", "HEAD"].includes(request.method())) { writes.push(request.method()); await route.abort(); }
            else if (new URL(request.url()).hostname !== "127.0.0.1") await route.abort();
            else await route.continue();
        });
        await page.goto(`/admin-e2e-import-fixture/proposal-optional?scenario=${scenario}`);
        const readiness = page.locator("[data-readiness]");
        await expect(readiness).toHaveAttribute("data-readiness", "not-ready");
        const needed = page.locator("[data-readiness-item]");
        const required = await needed.evaluateAll(nodes => nodes.map(el => [el.getAttribute("data-readiness-item"), el.getAttribute("data-ok")]));
        for (const item of await needed.all()) await expect(item).toBeVisible();
        await expect(page.locator("[data-send-confirm]")).toBeDisabled();
        const money = page.locator("[data-review-totals] dd");
        const expected = scenario === "domestic" ? ["£1,555.09", "£311.02", "£1,866.11"] : ["£7,127.51"];
        await expect(money).toHaveText(expected);
        await readiness.screenshot({ path: info.outputPath(`optional-readiness-${scenario}-${width}.png`) });
        writeFileSync(info.outputPath(`optional-layout-${scenario}-${width}.json`), JSON.stringify({ scenario, width,
            panel: await readiness.boundingBox(), cover: await page.locator("#review-cover").boundingBox(), required, totals: await money.allTextContents() }));
        const disclosure = page.locator("[data-proposal-optional]");
        expect(await disclosure.count()).toBe(1);
        await expect(disclosure).not.toHaveAttribute("open");
        await expect(disclosure.locator("[data-recommended-item]").first()).not.toBeVisible();
        const summary = disclosure.locator("summary");
        expect((await summary.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await summary.focus(); await summary.press("Space");
        await expect(disclosure).toHaveAttribute("open", "");
        for (const item of await disclosure.locator("[data-recommended-item]").all()) await expect(item).toBeVisible();
        await expect(disclosure.locator("[data-recommended-item]").first()).toHaveCSS("border-top-width", "1px");
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await readiness.screenshot({ path: info.outputPath(`optional-open-${scenario}-${width}.png`) });
        await summary.press("Space");
        await expect(disclosure).not.toHaveAttribute("open");
        expect(await needed.evaluateAll(nodes => nodes.map(el => [el.getAttribute("data-readiness-item"), el.getAttribute("data-ok")]))).toEqual(required);
        await expect(money).toHaveText(expected);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect(writes).toEqual([]);
    });
}
