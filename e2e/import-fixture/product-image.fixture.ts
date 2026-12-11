import { expect, test } from "@playwright/test";
for (const width of [375, 1440]) for (const [index, kind] of ["estimate", "programme"].entries()) {
    test(`product image ${kind} ${width}`, async ({ page }, info) => {
        test.skip(info.project.name !== "desktop", "Two viewport image-framing checks; not touch or keyboard acceptance.");
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ reducedMotion: "reduce" });
        const writes: string[] = [];
        await page.route("**/*", async route => {
            const request = route.request();
            if (!["GET", "HEAD"].includes(request.method())) { writes.push(request.method()); await route.abort(); }
            else if (new URL(request.url()).hostname !== "127.0.0.1") await route.abort();
            else await route.continue();
        });
        await page.goto("/admin-e2e-import-fixture/product-image");
        const figure = page.locator("#product-screenshots figure").nth(index);
        const image = figure.locator("img");
        await figure.evaluate(el => el.scrollIntoView({ block: "start", behavior: "instant" }));
        await expect(image).toBeVisible();
        await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0)).toBe(true);
        await figure.screenshot({ path: info.outputPath(`product-image-${kind}-${width}.png`) });
        const fit = await image.evaluate(el => {
            const image = el.getBoundingClientRect();
            const frame = el.parentElement!.parentElement!.getBoundingClientRect();
            return image.left >= frame.left - 1 && image.top >= frame.top - 1 && image.right <= frame.right + 1 && image.bottom <= frame.bottom + 1;
        });
        expect.soft(fit).toBe(true);
        await expect.soft(figure).toContainText("The full capture is shown at every screen size, without zooming or cropping.");
        await expect(figure).toContainText("15 November 2026");
        await expect(figure).toContainText("Sample data");
        await expect(figure).toContainText("Simulated saving");
        const selectedAsset = await image.evaluate(el => decodeURIComponent((el as HTMLImageElement).currentSrc));
        expect(selectedAsset).toContain(width === 375 ? "390x844" : "1440x900");
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect(writes).toEqual([]);
    });
}
