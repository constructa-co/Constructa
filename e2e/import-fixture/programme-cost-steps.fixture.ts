import { test, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
for (const count of [6, 16]) for (const width of [375, 1440]) {
    test(`programme cost steps ${count} stages at ${width}px`, async ({ page, context }, info) => {
        test.skip(info.project.name !== "desktop", "Separate mouse viewports with one native Space activation; not full touch/keyboard evidence.");
        await page.setViewportSize({ width, height: 900 });
        const blocked: string[] = [];
        const refusedNavigation: string[] = [];
        await context.route("**/*", route => { const url = new URL(route.request().url()); if (url.hostname !== "127.0.0.1" || route.request().method() !== "GET") { blocked.push(route.request().method()); return route.abort(); } if (url.pathname.startsWith("/dashboard/")) { refusedNavigation.push(url.pathname); return route.abort(); } return route.continue(); });
        await page.goto(`/admin-e2e-import-fixture/programme-cost-steps?count=${count}`);
        const panel = page.locator("[data-programme-costs]");
        await expect(panel.locator("[data-programme-costs-change]")).toBeVisible();
        const money = await panel.locator("[data-programme-costs-change]").innerText();
        const lines = await panel.locator("[data-programme-cost-line]").allTextContents();
        const height = await panel.evaluate(node => node.getBoundingClientRect().height);
        await writeFile(info.outputPath(`cost-steps-${count}-${width}.json`), JSON.stringify({ count, width, money, lines, height }));
        await page.screenshot({ path: info.outputPath(`cost-steps-${count}-${width}-initial.png`), fullPage: true });
        const mobileHire = panel.locator("[data-off-hire-mobile-card]");
        const desktopHire = panel.locator("[data-off-hire-desktop]");
        if (width === 375) { await expect(mobileHire).toBeVisible(); await expect(desktopHire).not.toBeVisible(); }
        else { await expect(mobileHire).not.toBeVisible(); await expect(desktopHire).toBeVisible(); }
        for (const key of ["on", "off", "charged"]) {
            const date = await panel.locator(`[data-off-hire-${key}]`).getAttribute(`data-off-hire-${key}`);
            expect(date).toMatch(/^2027-/);
            await expect(panel.locator(`[data-off-hire-card-${key}]`)).toHaveAttribute(`data-off-hire-card-${key}`, date!);
        }
        await expect(panel.locator("[data-programme-cost-step]")).toHaveCount(3);
        for (const id of ["labour", "attendance", "hire"]) await expect(panel.locator(`[data-programme-cost-step="${id}"]`)).not.toHaveAttribute("open", "");
        const guidance = panel.locator("#programme-costs-double-charge-guidance");
        await expect(guidance).toBeVisible();
        expect(await guidance.evaluate(node => node.closest("[data-programme-cost-step]") === null)).toBe(true);
        await expect(panel.locator("[data-programme-costs-duplicates]")).toBeVisible();
        const labour = panel.locator('[data-programme-cost-step="labour"]');
        const summary = labour.locator("summary");
        await summary.focus(); await summary.press("Space");
        await expect(labour).toHaveAttribute("open", "");
        await page.getByLabel("Crew name", { exact: true }).fill("Retained crew draft");
        await page.getByLabel("Productive hours per shift", { exact: true }).fill("30");
        await summary.click(); await expect(labour).not.toHaveAttribute("open", "");
        const crewIssue = panel.locator("[data-programme-crew-issues]");
        await expect(crewIssue).toBeVisible();
        await expect(crewIssue).toContainText("productive hours per shift must be more than 0 and no more than 24");
        expect(await crewIssue.evaluate(node => node.closest("[data-programme-cost-step]") === null)).toBe(true);
        await summary.click(); await expect(page.getByLabel("Crew name", { exact: true })).toHaveValue("Retained crew draft");
        await expect(page.getByLabel("Productive hours per shift", { exact: true })).toHaveValue("30");
        await page.getByLabel("Productive hours per shift", { exact: true }).fill("8");
        await expect(crewIssue).toHaveCount(0);
        await summary.click();
        expect(await panel.locator("[data-programme-costs-change]").innerText()).toBe(money);
        expect(await panel.locator("[data-programme-cost-line]").allTextContents()).toEqual(lines);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        await expect(panel.getByRole("button", { name: "Apply programme costs to the estimate", exact: true })).toBeDisabled();
        expect(blocked).toEqual([]);
        expect(refusedNavigation.every(path => path.startsWith("/dashboard/"))).toBe(true);
        await writeFile(info.outputPath(`cost-steps-network-${count}-${width}.json`), JSON.stringify({ unexpected: blocked, refusedLocalNavigation: refusedNavigation }));
        await page.screenshot({ path: info.outputPath(`cost-steps-${count}-${width}-retained.png`), fullPage: true });
    });
}

for (const count of [6, 16]) {
    test(`merged labour provenance stays visible with ${count} stages at 375px`, async ({ page, context }, info) => {
        test.skip(info.project.name !== "desktop", "375px mouse fixture, not hosted save or full keyboard/touch proof.");
        await page.setViewportSize({ width: 375, height: 900 });
        const blocked: string[] = [];
        const refusedNavigation: string[] = [];
        await context.route("**/*", route => { const url = new URL(route.request().url()); if (url.hostname !== "127.0.0.1" || route.request().method() !== "GET") { blocked.push(route.request().method()); return route.abort(); } if (url.pathname.startsWith("/dashboard/")) { refusedNavigation.push(url.pathname); return route.abort(); } return route.continue(); });
        await page.goto(`/admin-e2e-import-fixture/programme-cost-steps?count=${count}&basis=missing`);
        const panel = page.locator("[data-programme-costs]");
        const money = await panel.locator("[data-programme-costs-change]").innerText();
        const lines = await panel.locator("[data-programme-cost-line]").allTextContents();
        for (const id of ["labour", "attendance", "hire"]) await expect(panel.locator(`[data-programme-cost-step="${id}"]`)).not.toHaveAttribute("open", "");
        const warning = panel.locator("[data-programme-labour-basis-warning]");
        await expect(warning).toHaveCount(1); await expect(warning).toBeVisible();
        await expect(warning).toContainText("Synthetic stage 1:");
        await expect(warning).toContainText("a full minimum gang on top of bundled labour");
        expect(await warning.evaluate(node => node.closest("[data-programme-cost-step]") === null)).toBe(true);
        const partial = panel.getByText(/^Positive stage hours may cover only built-up lines/);
        await expect(partial).toBeVisible();
        await expect(partial).toContainText("Newly built-up hours are not automatically copied to a saved programme");
        expect(await partial.evaluate(node => node.closest("[data-programme-cost-step]") === null)).toBe(true);
        await page.screenshot({ path: info.outputPath(`cost-steps-missing-${count}-375.png`), fullPage: true });
        const labour = panel.locator('[data-programme-cost-step="labour"]');
        await labour.locator("summary").click();
        const override = panel.getByPlaceholder("Confirm number", { exact: true });
        await expect(override).toHaveCount(1);
        await expect(override).toHaveAttribute("aria-describedby", "programme-costs-double-charge-guidance");
        await page.getByLabel("Crew name", { exact: true }).fill("Retained combined provenance draft");
        await labour.locator("summary").click();
        await expect(labour).not.toHaveAttribute("open", ""); await expect(warning).toBeVisible();
        await labour.locator("summary").click();
        await expect(page.getByLabel("Crew name", { exact: true })).toHaveValue("Retained combined provenance draft");
        await labour.locator("summary").click();
        expect(await panel.locator("[data-programme-costs-change]").innerText()).toBe(money);
        expect(await panel.locator("[data-programme-cost-line]").allTextContents()).toEqual(lines);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        await expect(panel.getByRole("button", { name: "Apply programme costs to the estimate", exact: true })).toBeDisabled();
        expect(blocked).toEqual([]);
        expect(refusedNavigation.every(path => path.startsWith("/dashboard/"))).toBe(true);
        await writeFile(info.outputPath(`cost-steps-missing-${count}-375.json`), JSON.stringify({ count, width: 375, money, lines, warning: await warning.innerText(), partial: await partial.innerText(), closed: await labour.getAttribute("open") === null, unexpected: blocked, refusedLocalNavigation: refusedNavigation }));
    });
}


for (const lines of [12, 55]) for (const width of [375, 1440]) {
    test(`D242 changed programme guidance ${lines} lines at ${width}px`, async ({ page, context }, info) => {
        test.skip(info.project.name !== "desktop", "Explicit mouse viewports; not touch or full keyboard proof.");
        await page.setViewportSize({ width, height: 900 });
        const blocked: string[] = [];
        await context.route("**/*", route => { const url = new URL(route.request().url()); if (url.hostname !== "127.0.0.1" || route.request().method() !== "GET") { blocked.push(route.request().method() + " " + url.pathname); return route.abort(); } return route.continue(); });
        const count = lines === 55 ? 16 : 6;
        await page.goto(`/admin-e2e-import-fixture/programme-cost-steps?count=${count}&lines=${lines}&applied=changed`);
        const panel = page.locator("[data-programme-costs]");
        await expect(panel).toHaveAttribute("data-programme-costs-status", "review");
        const money = await panel.locator("[data-programme-cost-line]").allTextContents();
        await page.screenshot({ path: info.outputPath(`d245-copy-${lines}-${width}.png`), fullPage: true });
        const guidance = panel.locator("[data-programme-costs-update-guidance]");
        await expect(guidance).toBeVisible();
        await expect(guidance).toHaveText("Keep this panel open, delete all listed programme-cost lines in Preliminaries, then review and apply the new costs and check the quote total before sending. The percentage allowance may apply until then, and reloading may lose your settings.");
        const text = await guidance.innerText();
        await expect(panel.locator("[data-off-hire-moved]")).toHaveText('The programme has moved hire dates since these hire costs were added. The hire costs saved on the estimate stay unchanged until you delete all the listed programme-cost lines and apply the new costs.');
        await expect(panel.locator("[data-programme-costs-status-text]")).toHaveText('The saved programme has changed since these costs were added. The costs saved on the estimate stay unchanged until you delete all the listed programme-cost lines and apply the new costs.');
        await expect(panel.locator("[data-programme-costs-first-apply-only]")).toContainText('These programme costs were added once and are not replaced automatically. To use the new figures, delete all the listed programme-cost lines in Preliminaries, then review and apply the new costs.');
        await panel.locator('button[aria-controls="programme-costs-body"]').click();
        await expect(guidance).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        await page.goto(`/admin-e2e-import-fixture/programme-cost-steps?count=${count}&lines=${lines}&applied=partial_changed`);
        await expect(guidance).toBeVisible();
        await expect(panel.locator("[data-programme-costs-status-text]")).toHaveText('A programme cost line on the estimate was edited or deleted after it was applied, so it no longer matches the programme. The estimate keeps the price it has now.');
        await expect(panel.locator("[data-programme-costs-first-apply-only]")).toContainText('These programme costs were added once and are not replaced automatically. To use the new figures, delete all the listed programme-cost lines in Preliminaries, then review and apply the new costs.');
        await expect(panel.locator("[data-programme-costs-apply]")).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        await page.screenshot({ path: info.outputPath(`d245-partial-${lines}-${width}.png`), fullPage: true });
        await expect(panel.locator("[data-off-hire-moved]")).toHaveText('The programme has moved hire dates since these hire costs were added. The hire costs saved on the estimate stay unchanged until you delete all the listed programme-cost lines and apply the new costs.');
        const partial = { status: await panel.locator("[data-programme-costs-status-text]").innerText(), notice: await panel.locator("[data-programme-costs-first-apply-only]").innerText(), guidance: await guidance.innerText() };
        await page.goto(`/admin-e2e-import-fixture/programme-cost-steps?count=${count}&lines=${lines}&applied=partial_same`);
        await expect(guidance).toHaveCount(0);
        await expect(panel.locator("[data-programme-costs-status-text]")).toHaveText('A programme cost line on the estimate was edited or deleted after it was applied, so it no longer matches the programme. The estimate keeps the price it has now.');
        await expect(panel.locator("[data-programme-costs-first-apply-only]")).toContainText('This version adds programme costs once and cannot update or replace them. These lines stay on the estimate as they are:');
        await page.goto(`/admin-e2e-import-fixture/programme-cost-steps?count=${count}&lines=${lines}&applied=hire_warning_hidden`);
        await expect(guidance).toHaveCount(0);await expect(panel.locator("[data-off-hire-moved]")).toHaveText('The programme has moved hire dates since these hire costs were added. The hire costs saved on the estimate stay unchanged: this version adds programme costs once and cannot update them.');
        const hiddenWarning = await panel.locator("[data-off-hire-moved]").innerText();
        await writeFile(info.outputPath(`d245-copy-${lines}-${width}.json`), JSON.stringify({ lines, width, text, money, partial, hiddenWarning, blocked }));
        await page.goto(`/admin-e2e-import-fixture/programme-cost-steps?count=${count}&lines=${lines}&applied=same`);
        await expect(panel).toHaveAttribute("data-programme-costs-status", "up_to_date");
        await expect(panel.locator("[data-off-hire-moved]")).toHaveCount(0);
        await expect(panel.locator("[data-programme-costs-first-apply-only]")).toContainText('This version adds programme costs once and cannot update or replace them. These lines stay on the estimate as they are:');
        await expect(panel.locator("[data-programme-costs-update-guidance]")).toHaveCount(0);
        await page.goto(`/admin-e2e-import-fixture/programme-cost-steps?count=${count}`);
        await expect(panel).toHaveAttribute("data-programme-costs-status", "not_applied");
        await expect(panel.locator("[data-programme-costs-update-guidance]")).toHaveCount(0);
        expect(blocked).toEqual([]);
    });
}
