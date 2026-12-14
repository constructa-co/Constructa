import { expect, test } from "@playwright/test";
for (const width of [375, 900, 1440]) for (const screen of ["home", "preview"]) {
    test(`closed application links ${screen} ${width}`, async ({ page }, info) => {
        test.skip(info.project.name !== "desktop", "Two viewport sizes and native menu focus only; not touch or a full keyboard journey.");
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ reducedMotion: "reduce" });
        const writes: string[] = [];
        await page.route("**/*", async route => {
            const request = route.request();
            if (!["GET", "HEAD"].includes(request.method())) { writes.push(request.method()); await route.abort(); }
            else if (new URL(request.url()).hostname !== "127.0.0.1") await route.abort();
            else await route.continue();
        });
        await page.goto(`/admin-e2e-import-fixture/closed-apply?screen=${screen}`);
        await page.screenshot({ path: info.outputPath(`closed-apply-${screen}-${width}-top.png`) });
        if (width === 375) {
            await page.locator("summary").filter({ hasText: "Menu" }).click();
            await page.screenshot({ path: info.outputPath(`closed-apply-${screen}-${width}-menu.png`) });
            await expect.soft(page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("link", { name: "Applications not open yet" })).toBeVisible();
            await page.keyboard.press("Escape");
        }
        if (screen === "home") {
            const story = page.getByRole("figure", { name: "Constructa story", exact: true });
            await expect(story).toContainText("Applications are not open yet.");
            await expect(story.locator("video, audio, source, img")).toHaveCount(0);
            const geometry = await story.evaluate(el => {
                const card = el.querySelector("div")!;
                const cardBox = card.getBoundingClientRect();
                const figureBox = el.getBoundingClientRect();
                const caption = el.querySelector("figcaption")!.getBoundingClientRect();
                return { width: cardBox.width, figureWidth: figureBox.width, left: cardBox.left, right: cardBox.right, viewport: window.innerWidth, contentFits: card.scrollHeight <= card.clientHeight + 1, captionBelow: caption.top >= cardBox.bottom - 1 };
            });
            expect(geometry.width).toBeLessThanOrEqual(geometry.figureWidth);
            expect(geometry.left).toBeGreaterThanOrEqual(0);
            expect(geometry.right).toBeLessThanOrEqual(geometry.viewport);
            expect(geometry.contentFits).toBe(true);
            expect(geometry.captionBelow).toBe(true);
            await story.screenshot({ path: info.outputPath(`closed-story-${screen}-${width}.png`) });
        }
        const labels = await page.locator('a[href="/apply"]').evaluateAll(links => links.map(el => el.getAttribute("aria-label") || el.textContent || ""));
        expect.soft(labels.length).toBeGreaterThan(0);
        for (const label of labels) expect.soft(label).toContain("Applications not open yet");
        const form = page.getByRole("region", { name: "Closed application form" });
        await expect(form.getByRole("button")).toBeDisabled();
        expect(await form.locator('input:not([type="hidden"]):enabled, textarea:enabled, select:enabled').count()).toBe(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect(writes).toEqual([]);
    });
}
