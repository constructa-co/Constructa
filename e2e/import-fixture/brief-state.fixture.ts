import { writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
for (const width of [375, 1440]) for (const mode of ["empty", "lock"]) {
    test(`Brief remaining states ${mode} ${width}`, async ({ page, context }, info) => {
        test.skip(info.project.name !== "desktop", "Focused viewport/keyboard checks, not full touch/keyboard or hosted job-lock proof.");
        await page.setViewportSize({ width, height: 900 });
        const blocked: string[] = [];
        await context.route("**/*", route => {
            const r = route.request();
            if (!["GET", "HEAD"].includes(r.method()) || new URL(r.url()).hostname !== "127.0.0.1") {
                blocked.push(r.method()); return route.abort();
            }
            return route.continue();
        });
        await page.goto(`/admin-e2e-import-fixture/brief-state-review?mode=${mode}`);
        const root = page.locator("[data-brief-root]"); const work = page.locator("#brief-work");
        const steps = root.getByRole("navigation", { name: "Brief steps" }).getByRole("button");
        await expect(work).toHaveValue("");
        const capture = async (state: string) => {
            await page.screenshot({ path: info.outputPath(`brief-state-${mode}-${width}-${state}.png`), fullPage: true });
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        };
        if (mode === "empty") {
            await expect(root.getByRole("button", { name: "Tidy this up for me", exact: true })).toBeDisabled();
            await capture("empty-client");
            await steps.nth(1).click(); await capture("empty-activities");
            await steps.nth(2).click();
            await expect(root).toContainText("No site address on this job yet. You can continue this brief without one.");
            await expect(page.locator("#brief-site-notes")).toHaveValue("");
            await capture("empty-site");
            await root.getByRole("button", { name: "Save and build the price", exact: true }).focus(); await page.keyboard.press("Enter");
            await expect(steps.first()).toHaveAttribute("aria-current", "step");
            await expect(root.getByRole("alert")).toBeVisible();
            await expect(work).toHaveValue(""); await capture("description-required");
        } else {
            const draft = "TEST DATA text typed before the job becomes locked.";
            await work.fill(draft);
            await page.getByRole("button", { name: "TEST DATA: simulate job lock", exact: true }).click();
            await expect(page.locator("[data-brief-locked]")).toContainText("This brief is read-only.");
            await expect(page.locator("[data-brief-locked]")).toContainText("Changes typed here before the job was locked are still shown");
            await expect(work).toHaveAttribute("readonly", "");
            await work.focus(); await page.keyboard.type("must not change"); await expect(work).toHaveValue(draft);
            await expect(root.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
            await capture("locked-client");
            await steps.nth(2).focus(); await page.keyboard.press("Enter");
            await expect(page.locator("#brief-site-notes")).toHaveAttribute("readonly", "");
            await expect(root.getByRole("button", { name: /build the price/i })).toHaveCount(0);
            await capture("locked-site");
            await steps.first().click(); await expect(work).toHaveValue(draft);
        }
        await expect(page.locator("[data-brief-state-calls]")).toHaveText("Local save attempts: 0; local AI requests: 0");
        expect(blocked).toEqual([]);
        expect(new URL(page.url()).pathname).toBe("/admin-e2e-import-fixture/brief-state-review");
        writeFileSync(info.outputPath(`brief-state-${mode}-${width}.json`), JSON.stringify({ mode, width, pageWidth: await page.evaluate(() => document.documentElement.scrollWidth), focusedId: await page.evaluate(() => document.activeElement?.id), saves: 0, ai: 0, blocked }, null, 2));
    });
}
