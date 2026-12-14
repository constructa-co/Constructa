import { expect, test } from "@playwright/test";

for (const width of [375, 1440]) for (const scenario of ["domestic", "commercial"]) {
    test(`programme controls ${scenario} ${width}`, async ({ page }, info) => {
        test.skip(info.project.name !== "desktop", "375/1440 mouse plus focus checks; no touch activation or hosted save proof.");
        await page.setViewportSize({ width, height: 900 });
        const refused: string[] = [];
        await page.route("**/*", async route => {
            const request = route.request();
            if (new URL(request.url()).hostname !== "127.0.0.1" || !["GET", "HEAD"].includes(request.method())) {
                refused.push(`${request.method()} ${new URL(request.url()).pathname}`); await route.abort();
            } else await route.continue();
        });
        await page.goto(`/admin-e2e-import-fixture/programme-controls?scenario=${scenario}`);
        const table = page.locator("[data-planner-editing-table-scroll]");
        const name = table.locator("input:not([type])").first();
        const remove = table.locator('button[title="Remove phase"]').first();
        const duration = table.locator('input[type="number"]').first();
        const dependency = table.locator("select").first();
        const dates = await page.locator("[data-planner-phone-phase-dates]").allTextContents();
        const originalDays = await duration.inputValue();
        await duration.evaluate(el => el.scrollIntoView({ block: "center", inline: "nearest" }));
        await expect(duration).toBeInViewport();
        await duration.fill("0"); // Invalid: existing handler reports an error, never changes phases.
        const error = page.locator("#phase-duration-feedback-0");
        await expect(error).toBeVisible();
        await expect(error).toBeInViewport();
        await page.screenshot({ path: info.outputPath(`programme-${scenario}-${width}-error.png`) });
        for (const control of [name, remove, duration, dependency]) {
            const box = await control.boundingBox();
            expect.soft(box?.width).toBeGreaterThanOrEqual(44);
            expect.soft(box?.height).toBeGreaterThanOrEqual(44);
        }
        expect.soft(await name.getAttribute("aria-label")).toBe("Stage 1 name");
        expect.soft(await remove.getAttribute("aria-label")).toBe("Remove stage 1: TEST DATA Stage 1");
        expect.soft(await duration.getAttribute("aria-label")).toBe("Working days for stage 1: TEST DATA Stage 1");
        expect.soft(await dependency.getAttribute("aria-label")).toBe("Starts after for stage 1: TEST DATA Stage 1");
        expect.soft(await error.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(14);
        // Read both rectangles in one frame: global smooth scrolling can move the page between protocol calls.
        const feedbackFitsRow = await error.evaluate(el => {
            const row = el.parentElement!.parentElement!;
            return el.getBoundingClientRect().bottom <= row.getBoundingClientRect().bottom + 1;
        });
        expect.soft(feedbackFitsRow).toBe(true);
        if (width === 1440) {
            const geometry = await table.evaluate(root => {
                const box = (el: Element) => { const r = el.getBoundingClientRect(); return { y: r.y, height: r.height }; };
                return {
                    rows: [...root.querySelectorAll("input:not([type])")].map(el => box(el.closest('div[style*="height"]')!)),
                    bars: [...root.querySelectorAll("[data-planner-duration]")].map(el => box(el.parentElement!)),
                };
            });
            expect(geometry.rows).toHaveLength(scenario === "commercial" ? 16 : 6);
            expect(geometry.bars).toHaveLength(geometry.rows.length);
            geometry.rows.forEach((row, index) => {
                const bar = geometry.bars[index];
                expect(Math.abs(row.y + row.height / 2 - bar.y - bar.height / 2)).toBeLessThanOrEqual(1);
                expect(bar.height).toBe(30);
            });
        }
        await name.focus(); await page.keyboard.press("Tab"); await expect(remove).toBeFocused();
        await remove.evaluate(el => el.scrollIntoView({ block: "center", inline: "nearest" }));
        await expect(remove).toBeInViewport();
        await page.screenshot({ path: info.outputPath(`programme-${scenario}-${width}-focus.png`) });
        await page.keyboard.press("Tab"); await expect(duration).toBeFocused();
        await page.keyboard.press("Tab"); await expect(dependency).toBeFocused();
        await expect(duration).toHaveValue(originalDays);
        expect(await page.locator("[data-planner-phone-phase-dates]").allTextContents()).toEqual(dates);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect(refused).toEqual([]);
    });
}
