import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
for (const scenario of ["domestic", "commercial"]) for (const width of [375, 1440]) {
    test(`proposal early save ${scenario} ${width}px`, async ({ page, context }, info) => {
        test.skip(info.project.name !== "desktop", "Mouse viewport and one Space submission; not touch/full keyboard or hosted save proof.");
        await page.setViewportSize({ width, height: 900 }); await page.emulateMedia({ reducedMotion: "reduce" });
        const unexpected: string[] = [];
        await context.route("**/*", route => { const request = route.request(); const url = new URL(request.url()); if (url.hostname !== "127.0.0.1" || request.method() !== "GET") { unexpected.push(`${request.method()} ${url.pathname}`); return route.abort(); } if (url.pathname.startsWith("/dashboard/")) return route.abort(); return route.continue(); });
        await page.goto(`/admin-e2e-import-fixture/proposal-optional?scenario=${scenario}`);
        const save = page.locator("[data-save-draft]"); await expect(save).toHaveCount(1);
        const money = page.locator("[data-review-totals] dd"); const initialMoney = await money.allTextContents();
        const geometry = await save.evaluate(button => { const node = button as HTMLButtonElement; const box = node.getBoundingClientRect(); return { top: box.top, bottom: box.bottom, height: box.height, formId: node.form?.id ?? null, formAttribute: node.getAttribute("form"), type: node.type }; });
        await writeFile(info.outputPath(`save-access-${scenario}-${width}-initial.json`), JSON.stringify({ scenario, width, geometry, money: initialMoney }));
        await page.screenshot({ path: info.outputPath(`save-access-${scenario}-${width}-initial.png`) });
        expect(geometry.top).toBeGreaterThanOrEqual(0); expect(geometry.bottom).toBeLessThanOrEqual(900); expect(geometry.height).toBeGreaterThanOrEqual(44);
        expect(geometry.formId).toBeTruthy(); expect(geometry.formAttribute).toBe(geometry.formId); expect(geometry.type).toBe("submit");
        const opening = page.getByRole("textbox", { name: "Opening message", exact: true }); await opening.fill("Synthetic retained opening draft");
        await save.focus(); await save.press("Space");
        const error = page.locator("[data-review-save-error]"); await expect(error).toBeVisible(); await expect(error).toContainText("Nothing you typed has been lost");
        await expect(error).toBeInViewport(); await expect(opening).toHaveValue("Synthetic retained opening draft");
        await expect(save).toHaveText("Try again"); await expect(save).toBeEnabled();
        expect(await money.allTextContents()).toEqual(initialMoney); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true); expect(unexpected).toEqual([]);
        await page.screenshot({ path: info.outputPath(`save-access-${scenario}-${width}-refused.png`) });
        await writeFile(info.outputPath(`save-access-${scenario}-${width}-refused.json`), JSON.stringify({ error: await error.innerText(), retained: await opening.inputValue(), money: await money.allTextContents(), unexpected }));
    });
}
