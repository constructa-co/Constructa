import { test, expect } from "@playwright/test";
import { writeFileSync } from "node:fs";

for (const scenario of ["domestic", "commercial"] as const) for (const width of [375, 1440]) {
    test(`temporary resource cost review ${scenario} ${width}`, async ({ page, context }, info) => {
        test.skip(info.project.name !== "desktop", "Pointer viewports and native disclosure keyboard only; no hosted CRUD or full touch journey.");
        await page.setViewportSize({ width, height: 1000 });
        const blocked: string[] = [];
        await context.route("**/*", route => {
            const req = route.request();
            if (!["GET", "HEAD"].includes(req.method()) || new URL(req.url()).hostname !== "127.0.0.1") {
                blocked.push(req.method()); return route.abort();
            }
            return route.continue();
        });
        await page.goto(`/admin-e2e-import-fixture/resource-cost-review?scenario=${scenario}`);
        const before = await page.locator("[data-resource-review-prices]").textContent();
        expect(JSON.parse(before!)[0].lines).toHaveLength(scenario === "domestic" ? 12 : 55);
        const disclosure = page.locator("[data-resource-disclosure]").first();
        await disclosure.click();
        const review = page.getByRole("region", { name: "Internal cost split review" });
        await expect(review).toBeVisible();
        await expect(review).toContainText("Source price meaning unknown");
        await expect(review).toContainText("Labour hours basis unconfirmed");
        await expect(review.locator("[data-resource-programme-warning]")).toContainText("count the quantity twice");
        await expect(review.locator("[data-resource-programme-warning]")).toContainText("Check the hours basis and stage lengths before regenerating");
        await expect(review.locator("dl")).toContainText("£200.00");
        await expect(review.locator("dl")).toContainText("£50.00");
        await expect(page.getByRole("button", { name: "Apply resource rate", exact: true })).toHaveCount(0);
        await review.locator("summary").focus(); await review.locator("summary").press("Space");
        await review.getByRole("checkbox", { name: "Confirm no plant cost for this review", exact: true }).check();
        await review.getByRole("checkbox", { name: "Confirm whole-line labour hours for this review", exact: true }).check();
        await review.getByLabel("Review cost bucket: SYNTH consumable review resource", { exact: true }).selectOption("subcontract");
        await expect(review).toContainText("Temporarily reviewed whole-line labour hours: 16h");
        await expect(review.locator("dl")).toContainText("£0.00");
        await expect(review.locator("dl")).toContainText("£10.00");
        await expect(review).toContainText("temporary, are not saved");
        await review.scrollIntoViewIfNeeded();
        const geometry = await review.evaluate(node => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, viewport: innerWidth }; });
        expect(geometry.width).toBeLessThanOrEqual(width);
        await review.screenshot({ path: info.outputPath(`resource-review-${scenario}-${width}-confirmed.png`) });
        expect(await page.locator("[data-resource-review-prices]").textContent()).toBe(before);
        // Existing add/cancel opens only an unsaved local draft; no server save is attempted.
        await page.getByRole("button", { name: "+ material", exact: true }).click();
        await expect(review.getByRole("checkbox", { name: "Confirm whole-line labour hours for this review", exact: true })).toBeDisabled();
        await expect(review).toContainText("Resource values are unverified");
        await page.getByRole("button", { name: "Cancel new resource", exact: true }).click();
        await expect(review).toContainText("Labour hours basis unconfirmed");
        await disclosure.click(); await disclosure.click();
        await expect(review).toContainText("Labour hours basis unconfirmed");
        // Remount closes the native disclosure; reopen it before checking reset choices.
        await review.locator("summary").focus(); await review.locator("summary").press("Space");
        await expect(review.getByRole("checkbox", { name: "Confirm no plant cost for this review", exact: true })).not.toBeChecked();
        expect(await page.locator("[data-resource-review-prices]").textContent()).toBe(before);
        expect(blocked).toEqual([]);
        await review.screenshot({ path: info.outputPath(`resource-review-${scenario}-${width}-reset.png`) });
        writeFileSync(info.outputPath(`resource-review-${scenario}-${width}.json`), JSON.stringify({ scenario, width, geometry, before: JSON.parse(before!), after: JSON.parse((await page.locator("[data-resource-review-prices]").textContent())!), blocked }));
    });
}
