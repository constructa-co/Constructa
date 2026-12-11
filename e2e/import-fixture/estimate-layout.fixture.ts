import { expect, test, type BrowserContext } from "@playwright/test";

const HARNESS = "/admin-e2e-import-fixture/estimate-layout";

for (const scenario of ["domestic", "commercial"] as const) {
    for (const width of [375, 1440] as const) {
        test(`current-main EstimateClient ${scenario} ${width}px offline capture`, async ({ page, context }, info) => {
            test.skip(info.project.name !== "desktop", "Pointer viewport evidence at 375 and 1440; phone and keyboard projects intentionally skipped.");
            const nonGet: string[] = [];
            await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
            await context.route("**/*", (route) => {
                if (route.request().method() !== "GET") {
                    nonGet.push(`${route.request().method()} ${route.request().url()}`);
                    return route.abort();
                }
                return route.continue();
            });

            await page.setViewportSize({ width, height: 900 });
            await page.goto(`${HARNESS}?scenario=${scenario}`);
            await expect(page.getByRole("heading", { name: "Build the price", level: 1 })).toBeVisible();

            const meta = await page.waitForFunction(() => window.__estimateLayoutCapture?.meta);
            const capture = await meta.jsonValue<{ lineCount: number; sectionCount: number; lineUnitTotal: number; directTotal: number; contractSumLabel: string }>();
            const expectedLines = scenario === "domestic" ? 12 : 55;
            const expectedSections = scenario === "domestic" ? 1 : 16;
            expect(capture.lineCount).toBe(expectedLines);
            expect(capture.sectionCount).toBe(expectedSections);
            expect(capture.lineUnitTotal).toBe(7);
            expect(capture.directTotal).toBe(expectedLines * 7);

            await expect(page.locator("[data-price-line]")).toHaveCount(expectedLines);
            await expect(page.getByText("Saved total before VAT", { exact: false }).first()).toBeVisible();
            await expect(page.getByText(capture.contractSumLabel).first()).toBeVisible();
            await expect(page.getByText("No decorating outside the bathroom", { exact: false })).toBeVisible();
            await expect(page.getByText("Price assumes the floor joists are sound", { exact: false })).toBeVisible();
            await expect(page.getByText("Thank you for showing us round on Tuesday", { exact: false })).toBeVisible();

            await expect(page.locator("[data-new-price-line]")).toHaveCount(0);
            await expect(page.locator("#price-line-finder")).toHaveCount(0);
            await expect(page.getByRole("button", { name: "Find price lines" })).toBeVisible();
            await expect(page.locator('[data-activity-heading]')).toHaveCount(0);
            await expect(page.locator("form").filter({ has: page.getByRole("button", { name: "Save price notes" }) })).toHaveCount(0);

            const metrics = await page.evaluate(() => {
                const first = document.querySelector<HTMLElement>("[data-price-line]");
                const table = document.querySelector<HTMLElement>("#price-line-table, table");
                const row = first?.getBoundingClientRect();
                return {
                    firstLineDocumentY: first ? Math.round(first.getBoundingClientRect().top + window.scrollY) : null,
                    firstLineViewportTop: row ? Math.round(row.top) : null,
                    tableDocumentY: table ? Math.round(table.getBoundingClientRect().top + window.scrollY) : null,
                    rowCount: document.querySelectorAll("[data-price-line]").length,
                    scrollWidth: document.documentElement.scrollWidth,
                    innerWidth: window.innerWidth,
                    helpers: {
                        workList: !!document.querySelector("[data-price-work-list]"),
                        savedReuse: !!document.querySelector("[data-saved-line-reuse]"),
                        assistant: !!document.querySelector("[data-pricing-assistant]"),
                        scopeNotes: !!document.querySelector("[data-pricing-scope-notes]"),
                    },
                };
            });
            expect(metrics.rowCount).toBe(expectedLines);
            expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
            expect(metrics.firstLineDocumentY).not.toBeNull();
            expect(metrics.helpers.workList).toBe(true);
            expect(metrics.helpers.scopeNotes).toBe(true);

            const receipt = {
                scenario,
                viewport: { width, height: 900 },
                capture,
                metrics,
                nonGet,
            };
            await info.attach(`estimate-layout-${scenario}-${width}-metrics.json`, {
                body: JSON.stringify(receipt, null, 2),
                contentType: "application/json",
            });

            const priceTable = page.locator("table").filter({ has: page.locator("[data-price-line]") }).first();
            await page.screenshot({ path: info.outputPath(`estimate-layout-${scenario}-${width}-full.png`), fullPage: true });
            await page.screenshot({ path: info.outputPath(`estimate-layout-${width}-${scenario}-viewport.png`), fullPage: false });
            if (await priceTable.count()) {
                await priceTable.screenshot({ path: info.outputPath(`estimate-layout-${scenario}-${width}-price-table.png`) });
            }
            const firstRow = page.locator("[data-price-line]").first();
            await firstRow.screenshot({ path: info.outputPath(`estimate-layout-${scenario}-${width}-first-line.png`) });

            expect(nonGet, "offline capture must not POST or mutate").toEqual([]);
            expect(await page.evaluate(() => window.__estimateLayoutCapture?.simpleServerCalls ?? [])).toEqual([]);
        });
    }
}