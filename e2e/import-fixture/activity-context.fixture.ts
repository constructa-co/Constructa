import { writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// Existing fail-closed fixture, real manual-price consumers; no client-BoQ/hosted-save claim.
for (const scenario of ["domestic", "commercial"] as const) {
    for (const mode of ["simple", "advanced"] as const) {
        for (const width of [375, 1440] as const) {
            test(`grouped activity context ${scenario} ${mode} ${width}px`, async ({ page, context }, info) => {
                test.skip(info.project.name !== "desktop", "Mouse viewport evidence; separate phone/keyboard projects intentionally excluded.");
                const blocked: string[] = [];
                await context.route("**/*", route => {
                    const request = route.request();
                    if (!["GET", "HEAD"].includes(request.method()) || new URL(request.url()).hostname !== "127.0.0.1") {
                        blocked.push(`${request.method()} ${request.url()}`);
                        return route.abort();
                    }
                    return route.continue();
                });
                await page.setViewportSize({ width, height: 900 });
                await page.goto(`/admin-e2e-import-fixture/estimate-layout?scenario=${scenario}&activity=1`);
                const count = scenario === "domestic" ? 12 : 55;
                const controls = page.locator("[data-line-activity]");
                if (mode === "advanced") {
                    await page.getByRole("button", { name: /^Advanced estimating/ }).click();
                } else {
                    await expect(controls).toHaveCount(count);
                    await expect(controls.first()).toContainText("Activity:");
                    await page.locator("[data-price-activity-view]").click();
                    await expect(page.locator("[data-activity-heading]").first()).toBeVisible();
                }
                await expect(controls).toHaveCount(count);
                const idsBefore = await controls.evaluateAll(elements => elements.map(element => element.getAttribute("data-line-activity")));
                const totalBefore = await page.locator("[data-contract-sum]").textContent();
                await controls.first().scrollIntoViewIfNeeded();
                await controls.first().evaluate(element => element.scrollIntoView({ behavior: "instant", block: "center" }));
                const metrics = await controls.evaluateAll(elements => ({
                    text: elements.map(element => element.textContent),
                    accessibleNames: elements.map(element => element.getAttribute("aria-label")),
                    ids: elements.map(element => element.getAttribute("data-line-activity")),
                    firstRect: elements[0].getBoundingClientRect().toJSON(),
                    pageWidth: document.documentElement.scrollWidth,
                    viewportWidth: innerWidth,
                }));
                // Meaningful immutable BEFORE evidence is captured before the intentionally failing compact-text assertion.
                const stem = `activity-context-${scenario}-${mode}-${width}`;
                await page.screenshot({ path: info.outputPath(`${stem}.png`) });
                writeFileSync(info.outputPath(`${stem}.json`), JSON.stringify({ scenario, mode, width, metrics, totalBefore, blockedRequests: blocked }, null, 2));

                await controls.first().click();
                const editor = page.locator("[data-line-activity-editor]");
                await expect(editor).toHaveCount(1);
                await editor.locator("input").fill("Unsaved activity context");
                if (mode === "simple") {
                    await page.locator("[data-price-activity-view]").click();
                    await page.locator("[data-price-activity-view]").click();
                }
                await expect(editor.locator("input")).toHaveValue("Unsaved activity context");
                await editor.getByRole("button", { name: "Cancel", exact: true }).click();
                await expect(editor).toHaveCount(0);
                expect(await controls.evaluateAll(elements => elements.map(element => element.getAttribute("data-line-activity")))).toEqual(idsBefore);
                expect(await page.locator("[data-contract-sum]").textContent()).toBe(totalBefore);
                expect(metrics.pageWidth).toBeLessThanOrEqual(width + 1);
                expect(blocked).toEqual([]);
                expect(await page.evaluate(() => window.__estimateLayoutCapture?.simpleServerCalls)).toEqual([]);
                // New regression target last: old grouped labels repeat activity on every line.
                await expect(controls).toHaveText(Array(count).fill("Change activity"));
                const names = await controls.evaluateAll(elements => elements.map(element => element.getAttribute("aria-label") ?? ""));
                expect(new Set(names).size).toBe(count);
                expect(names.every(name => /Line \d+: .+\. Current activity: .+/.test(name))).toBe(true);
                expect(names[0]).toContain("Repeated synthetic work");
                expect(names[1]).toContain("Repeated synthetic work");
            });
        }
    }
}
