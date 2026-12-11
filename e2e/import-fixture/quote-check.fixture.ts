import { test, expect } from "@playwright/test";
for (const width of [375, 1440]) {
    test(`quote checklist is advisory at ${width}px`, async ({ page, context }, info) => {
        test.skip(info.project.name !== "desktop", "Separate pointer viewport evidence; no keyboard/touch claim.");
        await page.setViewportSize({ width, height: 900 });
        await context.route(url => url.hostname !== "127.0.0.1", route => route.abort());
        await page.goto("/admin-e2e-import-fixture/quote-check");
        await expect(page.getByRole("heading", { name: "Quote sense-check" })).toBeVisible();
        await expect(page.getByText(/No positive preliminaries/)).toBeVisible();
        await expect(page.getByText(/No labour hours are recorded/)).toBeVisible();
        await expect(page.getByText(/No saved clarifications/)).toBeVisible();
        await page.getByLabel(/Client whole-bill total/).fill("120");
        await expect(page.getByText(/Imported price lines total £100.00; the client reference is £120.00/)).toBeVisible();
        await page.getByLabel(/Client whole-bill total/).fill("100");
        await expect(page.getByText(/Imported line amounts match/)).toBeVisible();
        await expect(page.getByRole("region", { name: "Quote sense-check" }).getByRole("button")).toHaveCount(0);
        await expect(page.getByText(/never block saving or change prices/)).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
        const checklist = page.getByRole("region", { name: "Quote sense-check" });
        await page.getByRole("button", { name: "Review price notes" }).click();
        await page.getByRole("textbox", { name: /^Clarifications/ }).fill("Access agreed with client.");
        await expect(checklist).toContainText("Unsaved clarifications are being reviewed");
        await expect(checklist).not.toContainText("Saved clarifications are present");
        await page.getByRole("button", { name: "Save price notes", exact: true }).click();
        await expect(checklist).toContainText("Saved clarifications are present");
        await expect(checklist).not.toContainText("No saved clarifications");
        await expect(page.getByLabel(/Client whole-bill total/)).toHaveValue("100");
        await page.getByRole("button", { name: "Review price notes" }).click();
        await page.getByRole("textbox", { name: /^Clarifications/ }).fill("");
        await expect(checklist).toContainText("blank in your unsaved edit");
        await page.getByRole("button", { name: "Cancel", exact: true }).click();
        await expect(checklist).toContainText("Saved clarifications are present");
        await page.screenshot({ path: info.outputPath(`quote-check-${width}.png`), fullPage: true });
        await page.reload();
        await expect(page.getByLabel(/Client whole-bill total/)).toHaveValue("");
        await expect(page.getByText(/Client total not checked: enter/)).toBeVisible();
    });
}
