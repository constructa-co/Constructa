import { writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

for (const scenario of ["domestic", "commercial"] as const) {
    for (const largeMoney of [false, true]) {
        for (const width of [375, 1440] as const) {
            test(`closed price density ${scenario} ${largeMoney ? "large" : "normal"} ${width}px`, async ({ page, context }, info) => {
                test.skip(info.project.name !== "desktop", "Mouse geometry evidence at two viewport widths, not touch/whole-keyboard acceptance.");
                const blocked: string[] = [];
                await context.route("**/*", route => {
                    const request = route.request();
                    if (!["GET", "HEAD"].includes(request.method()) || new URL(request.url()).hostname !== "127.0.0.1") {
                        blocked.push(`${request.method()} ${request.url()}`); return route.abort();
                    }
                    return route.continue();
                });
                await page.setViewportSize({ width, height: 900 });
                await page.goto(`/admin-e2e-import-fixture/estimate-layout?scenario=${scenario}${largeMoney ? "&money=large" : ""}`);
                const rows = page.locator("[data-price-line]");
                await expect(rows).toHaveCount(scenario === "domestic" ? 12 : 55);
                const row = rows.first();
                const ids = await rows.evaluateAll(elements => elements.map(element => element.getAttribute("data-price-line")));
                const money = await page.locator("[data-contract-sum]").innerText();
                const priceText = await row.locator('[data-label="Price"]').innerText();
                if (largeMoney) expect(priceText).toBe("£24,691,357.80");
                else expect(priceText).toBe("£7.00");
                const change = row.getByRole("button", { name: /^Change Synthetic/ });
                const remove = row.getByRole("button", { name: /^Remove Synthetic/ });
                await expect(change).toHaveText("Change"); await expect(remove).toHaveText("Remove");
                await change.focus(); await expect(change).toBeFocused();
                await change.press("Tab"); await expect(remove).toBeFocused();
                await change.click();
                const description = row.getByLabel("What is this price for?", { exact: true });
                await expect(description).toBeVisible();
                await description.fill("TEST DATA unsaved edit");
                await row.getByRole("button", { name: "Cancel", exact: true }).click();
                await expect(description).toHaveCount(0);
                await remove.click();
                await expect(page.getByText(/^Remove this line\?/)).toBeVisible();
                await page.getByRole("button", { name: "Keep it", exact: true }).click();
                await expect(page.getByText(/^Remove this line\?/)).toHaveCount(0);
                await page.getByRole("button", { name: /^(Show|Hide) quantities and rates$/ }).click();
                await expect(row.locator('[data-label="Quantity"]')).toHaveText("2");
                await expect(row.locator('[data-label="Rate"]')).toHaveText(largeMoney ? "£12,345,678.90" : "£3.50");
                await page.getByRole("button", { name: /^(Show|Hide) quantities and rates$/ }).click();
                await row.evaluate(element => element.scrollIntoView({ behavior: "instant", block: "center" }));
                const metrics = await row.evaluate(element => {
                    const price = element.querySelector<HTMLElement>('[data-label="Price"]')!;
                    const actions = element.lastElementChild as HTMLElement;
                    const buttons = Array.from(actions.querySelectorAll("button"));
                    const range = document.createRange(); range.selectNodeContents(price);
                    return { row: element.getBoundingClientRect().toJSON(), price: price.getBoundingClientRect().toJSON(), actions: actions.getBoundingClientRect().toJSON(),
                        textRects: Array.from(range.getClientRects()).filter(rect => rect.width > 0 && rect.height > 0).map(rect => rect.toJSON()),
                        buttons: buttons.map(button => ({ text: button.textContent?.trim(), name: button.getAttribute("aria-label"), rect: button.getBoundingClientRect().toJSON(), disabled: button.disabled })),
                        pageWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth };
                });
                // BEFORE evidence must exist even when the intended shared-row assertion fails.
                const stem = `price-density-${scenario}-${largeMoney ? "large" : "normal"}-${width}`;
                await page.screenshot({ path: info.outputPath(`${stem}.png`) });
                writeFileSync(info.outputPath(`${stem}.json`), JSON.stringify({ scenario, largeMoney, width, ids, money, priceText, metrics, blockedRequests: blocked }, null, 2));
                expect(await rows.evaluateAll(elements => elements.map(element => element.getAttribute("data-price-line")))).toEqual(ids);
                await expect(page.locator("[data-contract-sum]")).toHaveText(money);
                await expect(row.locator('[data-label="Price"]')).toHaveText(priceText);
                expect(blocked).toEqual([]); expect(await page.evaluate(() => window.__estimateLayoutCapture?.simpleServerCalls)).toEqual([]);
                expect(metrics.pageWidth).toBeLessThanOrEqual(width + 1);
                for (const button of metrics.buttons) {
                    expect(button.rect.width).toBeGreaterThanOrEqual(44); expect(button.rect.height).toBeGreaterThanOrEqual(44);
                    expect(button.disabled).toBe(false);
                    for (const rect of metrics.textRects) {
                        const overlapX = Math.min(rect.right, button.rect.right) - Math.max(rect.left, button.rect.left);
                        const overlapY = Math.min(rect.bottom, button.rect.bottom) - Math.max(rect.top, button.rect.top);
                        expect(overlapX > 0 && overlapY > 0).toBe(false);
                    }
                }
                if (largeMoney) {
                    // Keep financial digits on one line; an intrinsic action wrap is safer than forced co-location.
                    expect(metrics.textRects).toHaveLength(1);
                    expect(metrics.textRects[0].left).toBeGreaterThanOrEqual(metrics.price.left - 1);
                    expect(metrics.textRects[0].right).toBeLessThanOrEqual(metrics.price.right + 1);
                } else {
                    // Actual density contract: price and its actions occupy the same grid row, not an arbitrary pixel-height gate.
                    expect(Math.min(metrics.price.bottom, metrics.actions.bottom) - Math.max(metrics.price.top, metrics.actions.top)).toBeGreaterThan(0);
                }
            });
        }
    }
}
