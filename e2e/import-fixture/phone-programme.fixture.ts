import { writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

for (const width of [375, 1440]) for (const scenario of ["domestic", "commercial"]) {
    test(`phone programme fields ${scenario} ${width}`, async ({ page, context }, info) => {
        test.skip(info.project.name !== "desktop", "Pointer viewport and focused Tab checks; not touch/full keyboard or hosted saves.");
        await page.setViewportSize({ width, height: 900 });
        const blocked: string[] = [];
        await context.route("**/*", route => {
            const request = route.request();
            if (!["GET", "HEAD"].includes(request.method())) {
                blocked.push(request.method()); return route.abort();
            }
            if (new URL(request.url()).hostname !== "127.0.0.1") return route.abort();
            return route.continue();
        });
        await page.goto(`/admin-e2e-import-fixture/phone-programme?scenario=${scenario}&longNames=1`);
        const table = page.locator("[data-planner-editing-table-scroll]");
        const names = table.locator("input:not([type])");
        const count = scenario === "commercial" ? 16 : 6;
        await expect(names).toHaveCount(count);
        await page.screenshot({ path: info.outputPath(`programme-wording-${scenario}-${width}-top.png`) });
        const help = page.locator("p").filter({ hasText: /Days (?:=|are) working days/ });
        await help.scrollIntoViewIfNeeded();
        await help.screenshot({ path: info.outputPath(`programme-wording-${scenario}-${width}-help.png`) });
        if (width === 1440 && scenario === "commercial") {
            await page.getByText(/Grid columns group up to/).screenshot({ path: info.outputPath(`programme-wording-${scenario}-${width}-grid.png`) });
        }
        const wording = { labourLabel: await page.getByText(/^(?:Manhours|Labour hours)$/).textContent(), help: await help.textContent(),
            grid: scenario === "commercial" ? await page.getByText(/Grid columns group up to/).textContent() : null,
            pageWidth: await page.evaluate(() => document.documentElement.scrollWidth) };
        writeFileSync(info.outputPath(`programme-wording-${scenario}-${width}.json`), JSON.stringify(wording, null, 2));
        const dates = await page.locator("[data-planner-phone-phase-dates]").allTextContents();
        const values = await table.locator("input, select").evaluateAll(elements => elements.map(element => (element as HTMLInputElement).value));
        const first = names.first();
        if (width === 375) await page.locator("[data-planner-phone-phase]").first().scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath(`phone-fields-${scenario}-${width}-viewport.png`) });
        await first.scrollIntoViewIfNeeded();
        const metrics = await table.evaluate(root => {
            const bounds = root.getBoundingClientRect();
            const fields = [...root.querySelectorAll("input, select")].map(element => {
                const box = element.getBoundingClientRect();
                return { left: box.left, right: box.right, width: box.width };
            });
            const rows = [...root.querySelectorAll("input:not([type])")].map(element => {
                const row = element.closest('div[style*="height"]')!.getBoundingClientRect();
                return { top: row.top, height: row.height };
            });
            const bars = [...root.querySelectorAll("[data-planner-duration]")].map(element => {
                const wrapper = element.parentElement!.getBoundingClientRect();
                const fill = element.getBoundingClientRect();
                return { top: wrapper.top, height: wrapper.height, fillHeight: fill.height };
            });
            const associations = [...root.querySelectorAll("input:not([type])")].map((element, index) => {
                const row = element.closest('div[style*="height"]')!;
                const summary = row.querySelector("[data-planner-phone-phase]");
                return { index, name: (element as HTMLInputElement).value,
                    summaryIndex: summary?.getAttribute("data-planner-phone-phase") ?? null,
                    dates: summary?.querySelector("[data-planner-phone-phase-dates]")?.textContent ?? null,
                    duration: summary?.querySelector("[data-planner-phone-phase-duration]")?.textContent ?? null,
                    span: !!summary?.querySelector("[data-planner-phone-phase-span]") };
            });
            return { associations, clientWidth: root.clientWidth, scrollWidth: root.scrollWidth, left: bounds.left, right: bounds.right, fields, rows, bars };
        });
        const canonicalDates = await page.locator("time").evaluateAll(nodes => nodes.map(node => node.getAttribute("datetime")));
        const barStyles = await page.locator("[data-planner-phone-phase-span] > div").evaluateAll(nodes => nodes.map(node => node.getAttribute("style")));
        const cards = await page.locator("[data-planner-phone-phase]").evaluateAll(nodes => nodes.map(node => ({
            dates: node.querySelector("[data-planner-phone-phase-dates]")?.textContent,
            scaleStart: node.querySelector("[data-planner-phone-span-start]")?.getAttribute("data-planner-phone-span-start"),
            scaleEnd: node.querySelector("[data-planner-phone-span-end]")?.getAttribute("data-planner-phone-span-end"),
            scaleLabels: node.querySelector("[data-planner-phone-span-labels]")?.textContent,
        })));
        writeFileSync(info.outputPath(`phone-fields-${scenario}-${width}.json`), JSON.stringify({ width, scenario, dates, values, metrics, canonicalDates, barStyles, cards }, null, 2));
        await table.screenshot({ path: info.outputPath(`phone-fields-${scenario}-${width}-editor.png`) });
        if (width === 375) {
            expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
            metrics.fields.forEach(field => {
                expect(field.left).toBeGreaterThanOrEqual(metrics.left - 1);
                expect(field.right).toBeLessThanOrEqual(metrics.right + 1);
                expect(field.width).toBeGreaterThan(0);
            });
        } else {
            // #358 deliberately uses 88px rows for 44px controls plus readable feedback.
            // Keep the exact approved geometry, not #367's older 52px-main snapshot.
            expect(metrics.bars).toHaveLength(count);
            metrics.rows.forEach((row, index) => {
                expect(row.height).toBe(88);
                const bar = metrics.bars[index];
                expect(bar.height).toBe(30);
                expect(bar.fillHeight).toBe(30);
                expect(Math.abs(row.top + row.height / 2 - bar.top - bar.height / 2)).toBeLessThanOrEqual(1);
            });
        }
        const duration = table.locator('input[type="number"]').first();
        await duration.fill("0"); // Existing invalid path never changes phases or saves.
        await expect(page.locator("#phase-duration-feedback-0")).toBeVisible();
        await first.focus();
        await page.keyboard.press("Tab");
        await expect(table.locator('button[title="Remove phase"]').first()).toBeFocused();
        await page.keyboard.press("Tab"); await expect(duration).toBeFocused();
        await page.keyboard.press("Tab"); await expect(table.locator("select").first()).toBeFocused();
        expect(await table.locator("input, select").evaluateAll(elements => elements.map(element => (element as HTMLInputElement).value))).toEqual(values);
        expect(await page.locator("[data-planner-phone-phase-dates]").allTextContents()).toEqual(dates);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect(blocked).toEqual([]);
        for (const card of cards) {
            expect(card.dates?.match(/\b2027\b/g)).toHaveLength(2);
            expect(card.dates).toContain("40 labour hours");
            expect(card.scaleStart).toBe(canonicalDates[0]);
            expect(card.scaleEnd).toBe(canonicalDates[canonicalDates.length - 1]);
            expect(card.scaleLabels).toContain("Scale start"); expect(card.scaleLabels).toContain("Scale end");
        }
        expect(wording.labourLabel).toBe("Labour hours");
        expect(wording.help).toContain("Drag the bar to move it or the handle on its right to change its length.");
        expect(wording.help).toContain("Marks and handles do not add days.");
        // Check displayed wording, excluding Next serialized props and unchanged manhours data keys.
        expect(await page.locator("body").innerText()).not.toMatch(/Manhours|manhours|Weekly move and resize snapping is unchanged|ticks and grips are controls/);
        if (scenario === "commercial") expect(wording.grid).toContain("Moving a bar or changing its length still snaps to weeks.");
        expect(wording.pageWidth).toBeLessThanOrEqual(width);
        if (width === 375) {
            await expect(page.locator("[data-planner-phone-phase]").first()).toContainText("shared long activity prefix with waterproofing and careful finishing");
            expect(metrics.associations.map(row => row.summaryIndex)).toEqual(Array.from({ length: count }, (_, i) => String(i)));
            expect(metrics.associations.map(row => row.dates)).toEqual(dates);
            for (const row of metrics.associations) {
                expect(row.duration).toContain("5 working days");expect(row.dates).toContain("40 labour hours");expect(row.span).toBe(true);
            }
        }
    });
}
