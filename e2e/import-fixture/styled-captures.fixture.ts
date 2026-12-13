import { expect, test } from "@playwright/test";
// Capture real pixels at 3× density, retaining the 375/1440 CSS viewports.
test.use({ deviceScaleFactor: 3 });
for (const width of [375, 1440]) for (const scenario of ["domestic", "commercial"]) {
    test(`styled captures ${scenario} ${width}`, async ({ page }, info) => {
        test.skip(info.project.name !== "desktop", "Synthetic component images at two widths, not touch, save or full journey acceptance.");
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ reducedMotion: "reduce" });
        const writes: string[] = [];
        await page.route("**/*", async route => {
            const request = route.request();
            if (!["GET", "HEAD"].includes(request.method())) { writes.push(request.method()); await route.abort(); }
            else if (new URL(request.url()).hostname !== "127.0.0.1") await route.abort();
            else await route.continue();
        });
        await page.goto(`/admin-e2e-import-fixture/styled-captures?scenario=${scenario}&screen=estimate`);
        const total = page.locator("[data-price-total]");
        const expected = scenario === "domestic" ? ["£1,555.09", "£1,866.11"] : ["£7,127.51", "£7,127.51"];
        await expect(total.locator("[data-contract-sum]")).toHaveText(expected[0]);
        await expect(total.locator("[data-total-inc-vat] dd")).toHaveText(expected[1]);
        expect(await total.locator("h2").evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
        // Centre the real component without hiding UI. A thin page-dock edge remains in the phone PNG.
        await total.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
        await total.screenshot({ path: info.outputPath(`styled-estimate-${scenario}-${width}.png`) });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await page.goto(`/admin-e2e-import-fixture/styled-captures?scenario=${scenario}&screen=programme`);
        const programme = page.locator(width === 375 ? "[data-planner-phone-phase-list]" : "[data-planner-editing-table-scroll]");
        await expect(programme).toBeVisible();
        const count = scenario === "domestic" ? 6 : 16;
        await expect(programme.locator(width === 375 ? "[data-planner-phone-phase]" : "[data-planner-duration]")).toHaveCount(count);
        await programme.screenshot({ path: info.outputPath(`styled-programme-${scenario}-${width}.png`) });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        if (scenario === "domestic") {
            await page.goto("/admin-e2e-import-fixture/styled-captures?screen=public");
            const figures = page.locator("#product-screenshots figure");
            for (const index of [0, 1]) {
                const figure = figures.nth(index);
                await figure.locator("img").scrollIntoViewIfNeeded();
                await expect.poll(() => figure.locator("img").evaluate(el => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0)).toBe(true);
                const bounds = await figure.locator("img").evaluate(el => { const image = el as HTMLImageElement; const r = image.getBoundingClientRect(); return { src: image.currentSrc, left: r.left, right: r.right, width: r.width, height: r.height, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight }; });
                expect(bounds.src).toContain(`domestic-${width === 375 ? 375 : 1440}`);
                expect(bounds.left).toBeGreaterThanOrEqual(0);
                expect(bounds.right).toBeLessThanOrEqual(width);
                // naturalWidth can be density-rounded by responsive srcset. Use the independently PNG-header-verified aspect.
                const aspect = (width === 375 ? [327 / 570, 351 / 522] : [1118 / 506, 1214 / 372])[index];
                expect(Math.abs(bounds.height - bounds.width / aspect)).toBeLessThanOrEqual(1);
                expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
                await figure.screenshot({ path: info.outputPath(`public-example-${index}-${width}.png`) });
            }
            await expect.soft(figures.first()).toContainText("11 December 2026");
            await expect.soft(figures.first()).toContainText("Offline render");
            for (const screen of ["home-before", "home"]) {
                await page.goto(`/admin-e2e-import-fixture/styled-captures?screen=${screen}`);
                const homeFigures = page.locator("#review-captures figure");
                for (const index of [0, 1]) {
                    const figure = homeFigures.nth(index);
                    await figure.locator("img").scrollIntoViewIfNeeded();
                    await expect.poll(() => figure.locator("img").evaluate(el => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0)).toBe(true);
                    const bounds = await figure.locator("img").evaluate(el => { const image = el as HTMLImageElement; const r = image.getBoundingClientRect(); return { src: image.currentSrc, left: r.left, right: r.right }; });
                    if (screen === "home") {
                        expect(bounds.src).toContain(`domestic-${width === 375 ? 375 : 1440}`);
                        expect(bounds.left).toBeGreaterThanOrEqual(0);
                        expect(bounds.right).toBeLessThanOrEqual(width);
                    }
                    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
                    await figure.screenshot({ path: info.outputPath(`${screen}-${index}-${width}.png`) });
                }
                await expect(homeFigures.first()).toContainText(screen === "home-before" ? "15 November 2026" : "11 December 2026");
            }
        }
        expect(writes).toEqual([]);
    });
}
