import { writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

for (const width of [375, 1440]) for (const scenario of ["domestic", "commercial"]) {
    test(`current Brief review ${scenario} ${width}`, async ({ page, context }, info) => {
        test.skip(info.project.name !== "desktop", "Viewport and focused keyboard evidence, not full touch/keyboard journey or hosted acceptance.");
        await page.setViewportSize({ width, height: 900 });
        const blocked: string[] = [];
        await context.route("**/*", route => {
            const request = route.request();
            if (!["GET", "HEAD"].includes(request.method()) || new URL(request.url()).hostname !== "127.0.0.1") {
                blocked.push(`${request.method()} ${new URL(request.url()).pathname}`); return route.abort();
            }
            return route.continue();
        });
        await page.goto(`/admin-e2e-import-fixture/brief-review?scenario=${scenario}`);
        const root = page.locator("[data-brief-root]");
        await expect(root.getByRole("heading", { name: "Job brief", exact: true })).toBeVisible();
        const steps = root.getByRole("navigation", { name: "Brief steps" }).getByRole("button");
        await expect(steps).toHaveCount(3);
        const work = page.locator("#brief-work");
        const original = await work.inputValue();
        const draft = `${original} TEST DATA retained draft.`;
        await work.fill(draft);
        const measurements: unknown[] = [];
        for (const [index, stage] of ["client", "work", "site"].entries()) {
            await steps.nth(index).focus(); await page.keyboard.press("Enter");
            await expect(steps.nth(index)).toHaveAttribute("aria-current", "step");
            await expect(page.locator("#brief-stage-title")).toBeFocused();
            const measurement = await root.evaluate(element => ({
                pageWidth: document.documentElement.scrollWidth,
                fields: [...element.querySelectorAll("input,textarea,select")].filter(e => e.getClientRects().length).map(e => {
                    const r = e.getBoundingClientRect(); return { id: e.id, left: r.left, right: r.right, width: r.width };
                }),
                steps: [...element.querySelectorAll('nav[aria-label="Brief steps"] button')].map(e => {
                    const r = e.getBoundingClientRect(); return { text: e.textContent, width: r.width, height: r.height };
                }),
            }));
            measurements.push({ stage, ...measurement });
            await page.screenshot({ path: info.outputPath(`brief-${scenario}-${width}-${stage}.png`), fullPage: true });
            expect(measurement.pageWidth).toBeLessThanOrEqual(width);
            for (const field of measurement.fields) { expect(field.left).toBeGreaterThanOrEqual(0); expect(field.right).toBeLessThanOrEqual(width); }
            for (const step of measurement.steps) expect(step.height).toBeGreaterThanOrEqual(44);
        }
        const notes = "TEST DATA access note retained after refused save.";
        await page.locator("#brief-site-notes").fill(notes);
        const build = root.getByRole("button", { name: "Save and build the price", exact: true });
        await build.focus(); await page.keyboard.press("Enter");
        const alert = root.getByRole("alert").filter({ hasText: "TEST DATA: save refused." });
        await expect(alert).toBeVisible(); await expect(alert).toBeFocused();
        await expect(page.locator("[data-brief-fixture-calls]")).toHaveText("Local refused saves: 1; local AI requests: 0");
        await expect(page.locator("#brief-site-notes")).toHaveValue(notes);
        await page.screenshot({ path: info.outputPath(`brief-${scenario}-${width}-save-refused.png`), fullPage: true });
        await steps.first().focus(); await page.keyboard.press("Enter");
        await expect(work).toHaveValue(draft);
        expect(new URL(page.url()).pathname).toBe("/admin-e2e-import-fixture/brief-review");
        expect(blocked).toEqual([]);
        writeFileSync(info.outputPath(`brief-${scenario}-${width}.json`), JSON.stringify({ scenario, width, measurements, refusedSaves: 1, aiRequests: 0, draftRetained: true, blocked }, null, 2));
    });
}
