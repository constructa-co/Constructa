import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";

for (const width of [375, 430]) for (const scenario of ["domestic", "commercial"] as const) {
    test(`phone total clearance ${scenario} ${width}`, async ({ page }, info) => {
        test.skip(info.project.name !== "desktop", "Explicit phone-sized pointer and focus cases; no touch/virtual-keyboard claim.");
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ reducedMotion: "reduce" });
        const blocked: string[] = [];
        await page.route("**/*", async route => {
            const r = route.request();
            if (!["GET", "HEAD"].includes(r.method()) || new URL(r.url()).hostname !== "127.0.0.1") { blocked.push(r.method()); await route.abort(); }
            else await route.continue();
        });
        await page.goto(`/admin-e2e-import-fixture/estimate-layout?scenario=${scenario}`);
        await page.evaluate(() => document.fonts.ready);
        const dock = page.locator("[data-running-total]");
        const disclosure = dock.locator("details");
        await expect(disclosure).toHaveAttribute("open", "");
        const root = dock.locator("..");
        const values = await page.locator("[data-in-view-contract-sum]").allTextContents();
        await page.locator("[data-pricing-opening]").getByRole("button", { name: "Review opening message", exact: true }).click();
        const field = page.locator("#pricing-opening-text");
        await field.fill("TEST DATA retained bottom opening draft; do not save");
        const bottom = root.getByRole("button", { name: /^Advanced estimating/ });
        const records = [];
        for (const open of [true, false]) {
            if (!open) await dock.locator("summary").click();
            for (const [name, target] of [["last-control", bottom], ["focused-field", field]] as const) {
                // Focus without launching a second, native smooth scroll before the explicit end alignment.
                await target.evaluate(el => (el as HTMLElement).focus({ preventScroll: true }));
                await target.evaluate(el => el.scrollIntoView({ block: "end", behavior: "instant" }));
                await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
                const metrics = await target.evaluate(el => {
                    const d = document.querySelector<HTMLElement>("[data-running-total]")!;
                    const r = d.parentElement!; const box = el.getBoundingClientRect(); const db = d.getBoundingClientRect();
                    return { dockHeight: db.height, dockTop: db.top, dockBottom: db.bottom, dockOffset: parseFloat(getComputedStyle(d).bottom), sticky: getComputedStyle(d).position,
                        paddingBottom: parseFloat(getComputedStyle(r).paddingBottom), scrollMarginBottom: parseFloat(getComputedStyle(el).scrollMarginBottom),
                        targetTop: box.top, targetBottom: box.bottom, focused: document.activeElement === el, width: document.documentElement.scrollWidth };
                });
                records.push({ open, target: name, ...metrics });
                await page.screenshot({ path: info.outputPath(`dock-${scenario}-${width}-${open ? "open" : "closed"}-${name}.png`) });
                expect.soft(metrics.sticky).toBe("sticky");
                expect.soft(metrics.paddingBottom).toBeGreaterThanOrEqual(metrics.dockHeight + metrics.dockOffset);
                expect.soft(metrics.scrollMarginBottom).toBeGreaterThanOrEqual(metrics.dockHeight + metrics.dockOffset);
                expect.soft(metrics.targetBottom).toBeLessThanOrEqual(metrics.dockTop - 8);
                expect.soft(metrics.targetTop).toBeGreaterThanOrEqual(0);
                expect.soft(metrics.focused).toBe(true);
                expect.soft(metrics.width).toBeLessThanOrEqual(width);
            }
        }
        await expect(field).toHaveValue("TEST DATA retained bottom opening draft; do not save");
        await expect(page.locator("[data-pricing-opening]")).toContainText("Unsaved opening message.");
        expect(await page.locator("[data-in-view-contract-sum]").allTextContents()).toEqual(values);
        expect(blocked).toEqual([]);
        expect(await page.evaluate(() => window.__estimateLayoutCapture?.simpleServerCalls ?? [])).toEqual([]);
        writeFileSync(info.outputPath(`dock-${scenario}-${width}.json`), JSON.stringify({ scenario, width, records, values, blocked }));
    });
}
