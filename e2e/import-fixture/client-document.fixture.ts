import { writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

for (const width of [375, 1440]) for (const scenario of ["domestic", "commercial"]) {
    test(`current client proposal and PDF ${scenario} ${width}`, async ({ page, context }, info) => {
        test.skip(info.project.name !== "desktop", "Viewport/one keyboard download check, not full touch/keyboard or hosted-token acceptance.");
        await page.setViewportSize({ width, height: 900 });
        const blocked: string[] = [];
        await context.route("**/*", route => {
            const r = route.request();
            if (!["GET", "HEAD"].includes(r.method()) || new URL(r.url()).hostname !== "127.0.0.1") {
                blocked.push(`${r.method()} ${new URL(r.url()).pathname}`); return route.abort();
            }
            return route.continue();
        });
        await page.goto(`/admin-e2e-import-fixture/client-document?scenario=${scenario}`);
        const doc = page.locator("[data-proposal-document]");
        await expect(doc.getByRole("heading", { level: 1 })).toContainText(`TEST DATA ${scenario}`);
        const totals = page.locator("[data-doc-totals]");
        const expected = scenario === "commercial" ? ["£487.03", "£97.41", "£584.44"] : ["£106.26", "£21.25", "£127.51"];
        for (const amount of expected.slice(0, 2)) await expect(totals).toContainText(amount);
        await expect(page.locator("[data-key-fact]").filter({ hasText: "Price including VAT" })).toContainText(expected[2]);
        await expect(page.locator("[data-doc-price]")).toContainText(`TEST DATA item ${scenario === "commercial" ? 55 : 12}`);
        await page.screenshot({ path: info.outputPath(`client-document-${scenario}-${width}-full.png`), fullPage: true });
        for (const section of ["price", "programme"]) {
            const target = page.locator(`[data-doc-section="${section}"]`);
            await target.scrollIntoViewIfNeeded();
            await page.screenshot({ path: info.outputPath(`client-document-${scenario}-${width}-${section}.png`) });
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        // The real client PDF button calls the real browser exporter; no custom renderer.
        if (width === 1440) {
            const button = page.getByRole("button", { name: "Download this proposal as a PDF", exact: true });
            await button.focus();
            const pending = page.waitForEvent("download"); await page.keyboard.press("Enter");
            const download = await pending; const stream = await download.createReadStream(); const chunks: Buffer[] = [];
            for await (const chunk of stream) chunks.push(chunk as Buffer);
            const bytes = Buffer.concat(chunks);
            expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
            expect(bytes.length).toBeGreaterThan(1000);
            writeFileSync(info.outputPath(`client-document-${scenario}-pdf.json`), JSON.stringify({ scenario, filename: download.suggestedFilename(), base64: bytes.toString("base64") }));
        }
        expect(blocked).toEqual([]);
        writeFileSync(info.outputPath(`client-document-${scenario}-${width}.json`), JSON.stringify({ scenario, width, expected, pageWidth: await page.evaluate(() => document.documentElement.scrollWidth), totals: await totals.innerText(), blocked }, null, 2));
    });
}
