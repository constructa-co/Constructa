import { test, expect } from "@playwright/test";
for (const count of [12, 55]) for (const width of [375, 1440]) {
    test(`quote check groups ${count} lines at ${width}px`, async ({ page, context }, info) => {
        test.skip(info.project.name !== "desktop", "Mouse viewport evidence with specific keyboard controls, not a full touch/keyboard journey.");
        await page.setViewportSize({ width, height: 900 });
        const blocked: string[] = [];
        await context.route("**/*", route => { const url = new URL(route.request().url()); if (url.hostname !== "127.0.0.1" || route.request().method() !== "GET") { blocked.push(route.request().method()); return route.abort(); } return route.continue(); });
        await page.goto(`/admin-e2e-import-fixture/quote-check?count=${count}`);
        const checklist = page.getByRole("region", { name: "Quote sense-check" });
        await expect(checklist).toBeVisible();
        // The failing baseline captures the actual current-main checklist before new grouping assertions.
        await page.screenshot({ path: info.outputPath(`quote-groups-${count}-${width}-initial.png`), fullPage: true });
        await expect(checklist.getByRole("heading", { name: "Needs a look (3)", exact: true })).toBeVisible();
        await expect(checklist.getByRole("heading", { name: "Not checked (2)", exact: true })).toBeVisible();
        await expect(checklist.getByRole("heading", { name: "Checked current values (3)", exact: true })).toBeVisible();
        await expect(checklist.locator("[data-quote-check-id]")).toHaveCount(8);
        await page.getByLabel(/Client whole-bill total/).fill(String(count * 100));
        await expect(checklist.getByRole("heading", { name: "Not checked (1)", exact: true })).toBeVisible();
        await expect(checklist.getByRole("heading", { name: "Checked current values (4)", exact: true })).toBeVisible();
        await page.getByRole("button", { name: "Review price notes", exact: true }).click();
        const editor = page.getByRole("textbox", { name: /^Clarifications/ });
        await editor.fill("Access agreed with client.");
        await expect(checklist.locator('[data-quote-check-group="review"]')).toContainText("Unsaved clarifications are being reviewed");
        await page.getByRole("button", { name: "Save price notes", exact: true }).click();
        await expect(checklist.getByRole("heading", { name: "Needs a look (2)", exact: true })).toBeVisible();
        await expect(checklist.getByRole("heading", { name: "Checked current values (5)", exact: true })).toBeVisible();
        await expect(checklist.locator("[data-quote-check-id]")).toHaveCount(8);
        await expect(checklist.getByRole("button")).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        expect(blocked).toEqual([]);
        await page.screenshot({ path: info.outputPath(`quote-groups-${count}-${width}-confirmed.png`), fullPage: true });
    });
}
