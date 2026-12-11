import { writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const HARNESS = "/admin-e2e-import-fixture/estimate-layout";

/** Pinned main arithmetic: direct 84 / 385 × 1.1 prelims × 1.1 OH × 1.05 risk × 1.15 profit; VAT 20%. */
const PINNED_MONEY = {
    domestic: { contractSum: "£122.73", vat: "£24.55", totalIncVat: "£147.28", directTotal: 84 },
    commercial: { contractSum: "£562.51", vat: "£112.50", totalIncVat: "£675.01", directTotal: 385 },
} as const;

function isCaptureMeta(
    value: unknown,
): value is { lineCount: number; sectionCount: number; directTotal: number } {
    return (
        typeof value === "object" &&
        value !== null &&
        typeof (value as { lineCount: unknown }).lineCount === "number" &&
        typeof (value as { sectionCount: unknown }).sectionCount === "number" &&
        typeof (value as { directTotal: unknown }).directTotal === "number"
    );
}

for (const scenario of ["domestic", "commercial"] as const) {
    for (const width of [375, 1440] as const) {
        test(`current-main EstimateClient ${scenario} ${width}px offline capture`, async ({ page, context }, info) => {
            test.skip(info.project.name !== "desktop", "Pointer viewport evidence at 375 and 1440; phone and keyboard projects intentionally skipped.");
            const blocked: string[] = [];
            await context.route("**/*", (route) => {
                const method = route.request().method();
                if (method !== "GET" && method !== "HEAD") {
                    blocked.push(`${method} ${route.request().url()}`);
                    return route.abort();
                }
                if (new URL(route.request().url()).hostname !== "127.0.0.1") {
                    return route.abort();
                }
                return route.continue();
            });

            await page.setViewportSize({ width, height: 900 });
            await page.goto(`${HARNESS}?scenario=${scenario}`);
            await expect(page.getByRole("heading", { name: "Build the price", level: 1 })).toBeVisible();

            const pinned = PINNED_MONEY[scenario];
            const expectedLines = scenario === "domestic" ? 12 : 55;
            const expectedSections = scenario === "domestic" ? 1 : 16;

            const metaHandle = await page.waitForFunction(() => window.__estimateLayoutCapture?.meta);
            const captureMetaRaw = await metaHandle.jsonValue();
            if (!isCaptureMeta(captureMetaRaw)) {
                throw new Error("estimate-layout harness did not expose numeric capture meta");
            }
            const captureMeta = captureMetaRaw;
            expect(captureMeta.lineCount).toBe(expectedLines);
            expect(captureMeta.sectionCount).toBe(expectedSections);
            expect(captureMeta.directTotal).toBe(pinned.directTotal);

            await expect(page.locator("[data-price-line]")).toHaveCount(expectedLines);
            await expect(page.locator('[data-price-line] [data-label="Price"]')).toHaveText(Array(expectedLines).fill("£7.00"));

            await expect(page.locator("[data-contract-sum]")).toHaveText(pinned.contractSum);
            await expect(page.locator("[data-total-inc-vat] dd")).toHaveText(pinned.totalIncVat);
            await expect(page.locator("[data-price-total]").getByText(pinned.vat, { exact: true })).toBeVisible();
            await expect(page.getByText("Saved total before VAT", { exact: false }).first()).toBeVisible();

            await expect(page.getByText("Decorating outside the bathroom", { exact: false })).toBeVisible();
            await expect(page.getByText("Price assumes the floor joists are sound", { exact: false })).toBeVisible();
            await expect(page.getByText("Thank you for showing us round on Tuesday", { exact: false })).toBeVisible();

            await expect(page.locator("[data-new-price-line]")).toHaveCount(0);
            await expect(page.locator("#price-line-finder")).toHaveCount(0);
            await expect(page.getByRole("button", { name: "Find price lines" })).toBeVisible();
            await expect(page.locator("[data-activity-heading]")).toHaveCount(0);
            await expect(page.locator("form").filter({ has: page.getByRole("button", { name: "Save price notes" }) })).toHaveCount(0);
            await expect(page.locator("details[data-pricing-assistant][open]")).toHaveCount(0);
            await expect(page.locator("details[data-price-work-list][open]")).toHaveCount(0);
            await expect(page.locator("details[data-saved-line-reuse][open]")).toHaveCount(0);

            const metrics = await page.evaluate(() => {
                const first = document.querySelector<HTMLElement>("[data-price-line]");
                const table = document.querySelector<HTMLElement>("#price-line-table");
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
                pinnedMoney: pinned,
                captureMeta,
                metrics,
                blockedRequests: blocked,
            };
            const jsonPath = info.outputPath(`estimate-layout-${scenario}-${width}-metrics.json`);
            writeFileSync(jsonPath, `${JSON.stringify(receipt, null, 2)}\n`);
            await info.attach(`estimate-layout-${scenario}-${width}-metrics.json`, {
                body: JSON.stringify(receipt, null, 2),
                contentType: "application/json",
            });

            const priceTable = page.locator("#price-line-table");
            await page.screenshot({ path: info.outputPath(`estimate-layout-${scenario}-${width}-full.png`), fullPage: true });
            await page.screenshot({ path: info.outputPath(`estimate-layout-${width}-${scenario}-viewport.png`), fullPage: false });
            await priceTable.screenshot({ path: info.outputPath(`estimate-layout-${scenario}-${width}-price-table.png`) });
            await page.locator("[data-price-line]").first().screenshot({ path: info.outputPath(`estimate-layout-${scenario}-${width}-first-line.png`) });

            // Baseline captures are written before this intended regression failure on main.
            const preparation = page.locator("[data-pricing-experience], [data-pricing-full-scope], [data-pricing-opening]");
            await expect(preparation).toHaveCount(3);
            expect(await preparation.evaluateAll(elements => {
                const total = document.querySelector("[data-price-total]")!;
                return elements.every(element => !!(total.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING));
            })).toBe(true);
            const baselineFirstLine = width === 1440 ? 2352 : scenario === "domestic" ? 3282 : 3258;
            expect(metrics.firstLineDocumentY!).toBeLessThan(baselineFirstLine - 500);

            // Real editor state must survive an unrelated parent display update; no saves.
            for (const editor of [
                { section: "[data-pricing-full-scope]", button: "Review full scope", input: "#pricing-full-scope-text" },
                { section: "[data-pricing-opening]", button: "Review opening message", input: "#pricing-opening-text" },
            ]) {
                const section = page.locator(editor.section);
                const review = section.getByRole("button", { name: editor.button, exact: true });
                await review.focus();
                await review.press("Enter");
                await expect(page.locator(editor.section)).toHaveCount(1);
                const draft = section.locator(editor.input);
                await draft.fill("TEST DATA retained unsaved wording");
                await page.getByRole("button", { name: /^(Show|Hide) quantities and rates$/ }).click();
                await expect(draft).toHaveValue("TEST DATA retained unsaved wording");
                await expect(section.getByText(/Unsaved (scope draft|opening message)\./)).toBeVisible();
                await section.getByRole("button", { name: "Cancel", exact: true }).click();
                await expect(draft).toHaveCount(0);
            }

            expect(blocked, "offline capture must not POST or mutate").toEqual([]);
            expect(await page.evaluate(() => window.__estimateLayoutCapture?.simpleServerCalls ?? [])).toEqual([]);
        });
    }
}
