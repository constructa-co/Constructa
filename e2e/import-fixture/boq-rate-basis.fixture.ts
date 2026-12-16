import { test, expect } from "@playwright/test";
for (const count of [12, 55]) for (const width of [375, 1440]) {
    test(`client bill basis ${count} items at ${width}px`, async ({ page, context }, info) => {
        test.skip(info.project.name !== "desktop", "Mouse-driven viewport cases; no separate touch/keyboard claim.");
        await page.setViewportSize({ width, height: 900 });
        const blocked: string[] = [];
        await context.route("**/*", route => { const url = new URL(route.request().url()); if (url.hostname !== "127.0.0.1" || route.request().method() !== "GET") { blocked.push(route.request().method()); return route.abort(); } return route.continue(); });
        await page.goto("/admin-e2e-import-fixture/boq-rate-basis");
        const rows = Array.from({ length: count }, (_, i) => `REF-${i + 1},Works,Synthetic work ${i + 1},1,item,${count === 55 ? (i === 54 ? 150000 : 25000) : 1000}`);
        const upload = { name: "SYNTH-basis.csv", mimeType: "text/csv", buffer: Buffer.from("Ref,Section,Description,Qty,Unit,Rate\n" + rows.join("\n")) };
        await page.locator('input[type="file"]').setInputFiles(upload);
        const basis = page.getByRole("combobox", { name: "Imported rate basis" });
        const button = page.getByRole("button", { name: `Import ${count} items`, exact: true });
        await expect(basis).toHaveValue("");
        await expect(button).toBeDisabled();
        await basis.selectOption("cost");
        await expect(page.getByText(/Import keeps the existing 10% overhead then 15% profit/)).toBeVisible();
        await expect(button).toBeEnabled();
        await basis.selectOption("sell");
        await expect(page.getByText(/Import adds 0% overhead and 0% profit/)).toBeVisible();
        await page.getByRole("button", { name: "Upload different file", exact: true }).click();
        await page.locator('input[type="file"]').setInputFiles(upload);
        await expect(basis).toHaveValue("");
        await expect(button).toBeDisabled();
        await basis.selectOption("sell");
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        await page.screenshot({ path: info.outputPath(`boq-basis-${count}-${width}.png`), fullPage: true });
        await button.click();
        await expect(page.getByText("Offline payload recorded; no estimate was saved.")).toBeVisible();
        const record = JSON.parse((await page.locator("[data-boq-fixture-record]").textContent())!);
        expect(record).toEqual({ basis: "sell", count, total: count === 55 ? 1500000 : 12000, refs: Array.from({ length: count }, (_, i) => `REF-${i + 1}`) });
        expect(blocked).toEqual([]);
    });
}
