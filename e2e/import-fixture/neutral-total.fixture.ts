import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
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
        await expect.soft(dock).toContainText("May include changes not yet confirmed.");
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        const vat = total.locator("dt").filter({ hasText: /^VAT \(/ }).locator("..");
        const metrics = await vat.locator("dt,dd").evaluateAll(elements => elements.map(element => {
            const style = getComputedStyle(element);
            const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
            const luminance = (channels: number[]) => channels.map(v => { const n = v / 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; }).reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], 0);
            let parent: Element | null = element;
            while (parent && getComputedStyle(parent).backgroundColor === "rgba(0, 0, 0, 0)") parent = parent.parentElement;
            const background = parent ? getComputedStyle(parent).backgroundColor : "rgb(255, 255, 255)";
            const a = luminance(rgb(style.color)), b = luminance(rgb(background));
            return { text: element.textContent, size: parseFloat(style.fontSize), weight: Number(style.fontWeight), color: style.color, background, contrast: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) };
        }));
        writeFileSync(info.outputPath(`vat-readability-${scenario}-${width}.json`), JSON.stringify({ scenario, width, metrics }));
        expect(metrics).toHaveLength(2);
        for (const metric of metrics) {
            expect(metric.size, metric.text ?? "VAT").toBeGreaterThanOrEqual(16);
            expect(metric.weight, metric.text ?? "VAT").toBeGreaterThanOrEqual(500);
            expect(metric.contrast, metric.text ?? "VAT").toBeGreaterThanOrEqual(4.5);
        }
        expect(writes).toEqual([]);
    });
}
