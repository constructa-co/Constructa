import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

/**
 * Programme costs through the real Estimating screen, at 375px and 1440px:
 * minimum paid gang, day and night shifts, supervision, plant hire and the
 * off-hire date table, delivery and collection as Preliminaries, the crew
 * capacity warning, and the warning when no labour hours are priced. Then the
 * lines the estimate is left with.
 *
 * Expected money and dates are worked out by hand in the comments, never by
 * calling the application's calculation code. The database is in memory (see
 * app/programme-costs/actions.ts), so nothing here proves a real save.
 */

const HARNESS = "/admin-e2e-import-fixture/programme-costs";
const APPLY = "Apply programme costs to the estimate";
const APPLIED = "Applied. The estimate's Preliminaries now carry these programme costs.";

interface Hire {
    item: string; unit: "day" | "week"; rate: string; minimum: string; on: string; off: string;
    rule: "collection_date" | "call_date_plus_notice"; days: string; delivery: string; collection: string;
}

interface Readback {
    applies: number;
    inserts: number;
    totalCost: number;
    lines: Array<{ description: string; trade_section: string; line_total: number }>;
}

test.beforeEach(async ({ context }, testInfo) => {
    // The viewports are set by the tests themselves, so one browser project is enough.
    test.skip(testInfo.project.name !== "desktop", "Runs once, at its own viewports.");
    await context.route("**/*", (route) => (new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort()));
});

async function control(page: Page, run: string, op: { refuseNextSave?: boolean; addLineElsewhere?: boolean } = {}): Promise<Readback> {
    const response = await page.request.post(`${HARNESS}/state?run=${run}`, { data: op });
    expect(response.ok()).toBe(true);
    return (await response.json()) as Readback;
}

async function openPanel(page: Page): Promise<Locator> {
    const panel = page.locator("[data-programme-costs]");
    const toggle = panel.getByRole("button", { name: /^Programme costs/ });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    return panel;
}

async function openJob(page: Page, run: string): Promise<Locator> {
    await page.goto(`${HARNESS}?run=${run}`, { waitUntil: "networkidle" });
    return openPanel(page);
}

async function addCrew(panel: Locator, index: number, name: string, shift: "day" | "night", operatives: string) {
    await panel.locator("[data-programme-add-crew]").click();
    const crew = panel.locator("[data-programme-crew]").nth(index);
    await crew.getByLabel("Crew name").fill(name);
    await crew.locator("select").selectOption(shift);
    await crew.getByLabel("Operatives").fill(operatives);
    await crew.getByLabel("Productive hours per shift").fill("8");
}

async function planCrew(panel: Locator, stage: number, shift: "day" | "night", name: string) {
    await panel.locator("[data-programme-cost-stage]").nth(stage).locator(`select[data-programme-cost-stage-crew="${shift}"]`).selectOption({ label: name });
}

async function addHire(panel: Locator, index: number, hire: Hire) {
    await panel.getByRole("button", { name: "Add a hire" }).click();
    const box = panel.locator("[data-programme-cost-hire]").nth(index);
    await box.locator("[data-programme-cost-hire-item]").fill(hire.item);
    await box.getByLabel("Supplier bills per").selectOption(hire.unit);
    await box.getByLabel(`£ per ${hire.unit}`).fill(hire.rate);
    if (hire.unit === "day") await box.getByLabel(/^Days charged(?! after)/).selectOption("mon_fri_no_bank_holidays");
    else await box.getByLabel("Part period").selectOption("whole_period");
    await box.getByLabel(`Minimum hire (${hire.unit}s)`).fill(hire.minimum);
    await box.getByLabel("On hire").selectOption({ label: `Start of ${hire.on}` });
    await box.getByLabel("Off hire").selectOption({ label: `End of ${hire.off}` });
    await box.getByLabel("Supplier stops charging at").selectOption(hire.rule);
    await box.getByLabel("Days charged after off-hire").fill(hire.days);
    await box.getByLabel("£ delivery").fill(hire.delivery);
    await box.getByLabel("£ collection").fill(hire.collection);
}

/** Domestic: one day crew of 2, paid minimum of 3 at £180, supervision at £60, one weekly hire. */
async function fillDomestic(panel: Locator) {
    await addCrew(panel, 0, "Site crew", "day", "2");
    for (let stage = 0; stage < 4; stage += 1) await planCrew(panel, stage, "day", "Site crew");
    await panel.getByLabel("Day minimum gang").fill("3");
    await panel.getByLabel("£ per operative per shift").nth(0).fill("180");
    await panel.getByLabel("Day supervision, £ per shift").fill("60");
    await addHire(panel, 0, {
        item: "Mobile scaffold tower", unit: "week", rate: "85", minimum: "1",
        on: "First fix", off: "Plaster and second fix", rule: "collection_date", days: "3", delivery: "45", collection: "35",
    });
}

async function expectCostLine(panel: Locator, description: string, ...parts: string[]) {
    const line = panel.locator("[data-programme-cost-line]").filter({ hasText: description });
    await expect(line).toHaveCount(1);
    for (const part of parts) await expect(line).toContainText(part);
}

async function expectHireDates(panel: Locator, item: string, on: string, off: string, chargedTo: string, billed: string) {
    const row = panel.locator("[data-off-hire-row]").filter({ hasText: item });
    await expect(row).toHaveAttribute("data-off-hire-status", "planned");
    await expect(row.locator("[data-off-hire-on]")).toHaveAttribute("data-off-hire-on", on);
    await expect(row.locator("[data-off-hire-off]")).toHaveAttribute("data-off-hire-off", off);
    await expect(row.locator("[data-off-hire-charged]")).toHaveAttribute("data-off-hire-charged", chargedTo);
    await expect(row.locator("[data-off-hire-billed]")).toContainText(billed);
}

async function acknowledgeAndApply(panel: Locator) {
    await panel.locator("[data-programme-costs-ack]").check();
    await panel.getByRole("button", { name: APPLY }).click();
}

async function evidence(page: Page, testInfo: TestInfo, name: string) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name}: no sideways page scroll`).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true });
}

/** The stored rows the apply added: all in Preliminaries, with these exact amounts. */
function expectAddedPreliminaries(stored: Readback, seeded: number, expected: Record<string, number>) {
    const added = stored.lines.slice(seeded);
    expect(added.every((line) => line.trade_section === "Preliminaries")).toBe(true);
    expect(Object.fromEntries(added.map((line) => [line.description, line.line_total]))).toEqual(expected);
    expect(added).toHaveLength(Object.keys(expected).length);
}

for (const viewport of [{ width: 375, height: 812 }, { width: 1440, height: 900 }]) {
    test.describe(`programme costs at ${viewport.width}px`, () => {
        test.use({ viewport });

        test("domestic six-week quote: paid gang, supervision, hire dates, crew warning and the saved lines", async ({ page }, testInfo) => {
            const run = `domestic-${viewport.width}`;
            const panel = await openJob(page, run);
            await expect(page.locator("[data-price-line]")).toHaveCount(12);
            // £18,000 × 1.10 overhead × 1.10 profit.
            await expect(page.locator("[data-contract-sum]")).toHaveText("£21,780.00");

            await fillDomestic(panel);

            // Costed operatives: 2, 2, 3, 1 on 5, 10, 10, 5 days. Gap to 3: 5 + 10 + 0 + 10 = 25 × £180.
            await expectCostLine(panel, "Minimum labour attendance – day shifts", "£4,500.00");
            // 30 working days × £60.
            await expectCostLine(panel, "Site supervision – day shifts", "30 × £60.00 shift", "£1,800.00");
            // 14 June to 12 July is 29 days, so 5 whole weeks × £85. Delivery £45 + collection £35.
            await expectCostLine(panel, "Plant hire – Mobile scaffold tower", "5 × £85.00 week", "£425.00");
            await expectCostLine(panel, "Delivery and collection – Mobile scaffold tower", "£80.00");
            await expect(panel.locator("[data-programme-cost-line]")).toHaveCount(4);

            await expect(panel.locator("[data-off-hire-review]")).toContainText("A planned off-hire is not an off-hire instruction");
            await expectHireDates(panel, "Mobile scaffold tower", "2027-06-14", "2027-07-09", "2027-07-12", "5 × week (29 calendar days)");

            // Only plaster and second fix is short: 24 h a day against 2 × 8 h, for 10 days.
            await expect(panel.locator("[data-crew-check]")).toHaveAttribute("data-crew-check-status", "short");
            await expect(panel.locator("[data-crew-check-headline]")).toContainText("short of the priced labour hours on 10 shifts");
            await expect(panel.locator("[data-crew-short]")).toContainText("short on 10 shifts between 28 Jun 2027 and 9 Jul 2027");
            await expect(panel.locator("[data-crew-short-figures]")).toContainText("needs 240 h; the crew has 160 h (2 operatives × 8 h a shift). Short by 80 h.");
            await expect(panel.locator('[data-crew-paid-gang-note="day"]')).toContainText("On 30 day shifts you plan fewer operatives (as few as 2) than the minimum paid gang of 3.");

            // (£18,000 + £6,805) × 1.10 × 1.10.
            const change = panel.locator("[data-programme-costs-change]");
            await expect(change).toContainText("£30,014.05");
            await expect(change).toContainText("+£8,234.05");
            await expect(panel.locator("[data-programme-costs-unpriced-labour]")).toHaveCount(0);
            await expect(panel.getByRole("button", { name: APPLY })).toBeDisabled();
            await evidence(page, testInfo, `domestic-${viewport.width}-review`);

            await acknowledgeAndApply(panel);
            await expect(panel.getByText(APPLIED)).toBeVisible();
            await expect(panel).toHaveAttribute("data-programme-costs-status", "up_to_date");
            await expect(page.locator("[data-price-line]")).toHaveCount(16);
            await expect(page.locator("[data-price-line]").filter({ hasText: "Delivery and collection – Mobile scaffold tower" })).toContainText("£80.00");
            await expect(page.locator("[data-contract-sum]")).toHaveText("£30,014.05");

            const stored = await control(page, run);
            expect(stored.inserts).toBe(1);
            expect(stored.totalCost).toBe(24805);
            expectAddedPreliminaries(stored, 12, {
                "Minimum labour attendance – day shifts": 4500,
                "Site supervision – day shifts": 1800,
                "Plant hire – Mobile scaffold tower": 425,
                "Delivery and collection – Mobile scaffold tower": 80,
            });

            await page.reload({ waitUntil: "networkidle" });
            await expect(page.locator("[data-contract-sum]")).toHaveText("£30,014.05");
            await expect(page.locator("[data-programme-costs-status-text]")).toHaveText("On the estimate and matching the saved programme.");
            await evidence(page, testInfo, `domestic-${viewport.width}-applied`);
        });

        test("no priced labour hours: warns that the minimum gang may charge labour twice", async ({ page }, testInfo) => {
            const panel = await openJob(page, `unpriced-${viewport.width}`);
            await panel.getByLabel("Day minimum gang").fill("3");
            await panel.getByLabel("£ per operative per shift").nth(0).fill("180");

            // Nobody counted as already costed: 30 shifts × 3 × £180.
            await expectCostLine(panel, "Minimum labour attendance – day shifts", "£16,200.00");
            const warning = panel.locator("[data-programme-costs-unpriced-labour]");
            await expect(warning).toContainText("No labour hours are priced for Strip out, First fix, Plaster and second fix, Finishes");
            await expect(warning).toContainText("It adds £16,200.00 over 30 shifts.");
            await evidence(page, testInfo, `unpriced-${viewport.width}-warning`);

            // The contractor says their prices already pay for 2: 30 × 1 × £180, and the warning goes.
            for (let stage = 0; stage < 4; stage += 1) {
                await panel.locator("[data-programme-cost-stage]").nth(stage).getByLabel("Operatives already costed").fill("2");
            }
            await expectCostLine(panel, "Minimum labour attendance – day shifts", "£5,400.00");
            await expect(warning).toHaveCount(0);
        });

        test("commercial day and night job: overlaps counted once, two hires, shared crew warning", async ({ page }, testInfo) => {
            const run = `commercial-${viewport.width}`;
            const panel = await openJob(page, run);
            // £60,000 + 10% preliminaries, × 1.10 overhead × 1.05 profit.
            await expect(page.locator("[data-contract-sum]")).toHaveText("£76,230.00");

            const stage = (index: number) => panel.locator("[data-programme-cost-stage]").nth(index);
            await stage(1).getByRole("checkbox", { name: "Night", exact: true }).check();
            await stage(1).getByRole("checkbox", { name: "Day", exact: true }).uncheck();
            await stage(2).getByRole("checkbox", { name: "Night", exact: true }).check();

            await addCrew(panel, 0, "Day gang", "day", "4");
            await addCrew(panel, 1, "Night gang", "night", "4");
            await planCrew(panel, 1, "night", "Night gang");
            await planCrew(panel, 2, "day", "Day gang");
            await planCrew(panel, 2, "night", "Night gang");
            await planCrew(panel, 3, "day", "Day gang");

            await panel.getByLabel("Day minimum gang").fill("5");
            await panel.getByLabel("£ per operative per shift").nth(0).fill("200");
            await panel.getByLabel("Night minimum gang").fill("4");
            await panel.getByLabel("£ per operative per shift").nth(1).fill("260");
            await panel.getByLabel("Day supervision, £ per shift").fill("220");
            await panel.getByLabel("Night supervision, £ per shift").fill("280");

            await addHire(panel, 0, {
                item: "Scissor lift", unit: "day", rate: "75", minimum: "1",
                on: "Fit-out", off: "Services second fix", rule: "call_date_plus_notice", days: "3", delivery: "60", collection: "60",
            });
            await addHire(panel, 1, {
                item: "Welfare cabin", unit: "week", rate: "120", minimum: "6",
                on: "Enabling works", off: "Services second fix", rule: "collection_date", days: "0", delivery: "150", collection: "150",
            });

            // Day, gap to 5: 5 days × 3, 5 × 1, 5 overlap days × 0, 5 × 3 = 35 × £200.
            await expectCostLine(panel, "Minimum labour attendance – day shifts", "£7,000.00");
            // Night, gap to 4: strip-out 5 × 2, fit-out 10 × 0 = 10 × £260.
            await expectCostLine(panel, "Minimum labour attendance – night shifts", "£2,600.00");
            // 20 day dates (the 5 overlap days once) and 15 night dates.
            await expectCostLine(panel, "Site supervision – day shifts", "20 × £220.00 shift", "£4,400.00");
            await expectCostLine(panel, "Site supervision – night shifts", "15 × £280.00 shift", "£4,200.00");
            // 20 September to 11 October has 16 weekdays × £75.
            await expectCostLine(panel, "Plant hire – Scissor lift", "16 × £75.00 day", "£1,200.00");
            await expectCostLine(panel, "Delivery and collection – Scissor lift", "£120.00");
            // 33 days is 5 weeks; the 6-week minimum applies.
            await expectCostLine(panel, "Plant hire – Welfare cabin", "6 × £120.00 week", "£720.00");
            await expectCostLine(panel, "Delivery and collection – Welfare cabin", "£300.00");
            await expect(panel.locator("[data-programme-cost-line]")).toHaveCount(8);

            await expectHireDates(panel, "Scissor lift", "2027-09-20", "2027-10-08", "2027-10-11", "16 × day (16 chargeable days)");
            await expectHireDates(panel, "Welfare cabin", "2027-09-06", "2027-10-08", "2027-10-08", "6 × week (33 calendar days; minimum hire of 6 applied)");

            // The day gang is shared: 32 h + 16 h on each of 5 overlap days against 32 h. The night gang fits.
            await expect(panel.locator("[data-crew-short]")).toHaveCount(1);
            await expect(panel.locator("[data-crew-short]")).toContainText("Day gang (day shift) is short on 5 shifts between 27 Sep 2027 and 1 Oct 2027");
            await expect(panel.locator("[data-crew-short-figures]")).toContainText("needs 240 h; the crew has 160 h (4 operatives × 8 h a shift). Short by 80 h.");
            await expect(panel.locator("[data-crew-check-unchecked]")).toContainText("Enabling works, day shift: no crew is planned for this shift.");

            // The 10% preliminaries (£6,000) give way to £20,540 of lines: (£60,000 + £20,540) × 1.10 × 1.05.
            await expect(panel.locator("[data-programme-costs-prelims-switch]")).toContainText("£6,000.00");
            const change = panel.locator("[data-programme-costs-change]");
            await expect(change).toContainText("£93,023.70");
            await expect(change).toContainText("+£16,793.70");
            await evidence(page, testInfo, `commercial-${viewport.width}-review`);

            await acknowledgeAndApply(panel);
            await expect(panel.getByText(APPLIED)).toBeVisible();
            await expect(page.locator("[data-price-line]")).toHaveCount(12);
            await expect(page.locator("[data-contract-sum]")).toHaveText("£93,023.70");

            const stored = await control(page, run);
            expect(stored.totalCost).toBe(80540);
            expectAddedPreliminaries(stored, 4, {
                "Minimum labour attendance – day shifts": 7000,
                "Minimum labour attendance – night shifts": 2600,
                "Site supervision – day shifts": 4400,
                "Site supervision – night shifts": 4200,
                "Plant hire – Scissor lift": 1200,
                "Delivery and collection – Scissor lift": 120,
                "Plant hire – Welfare cabin": 720,
                "Delivery and collection – Welfare cabin": 300,
            });
            await evidence(page, testInfo, `commercial-${viewport.width}-applied`);
        });
    });
}

test("a refused save, a changed estimate, a double click and a second window never add the costs twice", async ({ page, context }) => {
    const run = "domestic-boundaries";
    const panel = await openJob(page, run);
    await fillDomestic(panel);

    // The save is refused: said plainly, nothing stored.
    await control(page, run, { refuseNextSave: true });
    await acknowledgeAndApply(panel);
    await expect(panel.getByRole("alert").filter({ hasText: "were not confirmed as saved" })).toBeVisible();
    await expect(page.locator("[data-price-line]")).toHaveCount(12);
    expect((await control(page, run)).lines).toHaveLength(12);

    // The estimate changes elsewhere after the price was checked: refused as stale.
    await control(page, run, { addLineElsewhere: true });
    await acknowledgeAndApply(panel);
    await expect(panel.getByRole("alert").filter({ hasText: "changed after you checked the price" })).toBeVisible();
    expect((await control(page, run)).inserts).toBe(0);

    // Reload: the typed settings are still here and the price includes the other change (£18,100 + £6,805) × 1.21.
    await page.reload({ waitUntil: "networkidle" });
    const fresh = await openPanel(page);
    await expect(fresh.locator("[data-programme-costs-change]")).toContainText("£30,135.05");

    // A second window opened before anything is applied.
    const second = await context.newPage();
    const other = await openJob(second, run);
    await expect(other.locator("[data-programme-costs-change]")).toContainText("£30,135.05");

    // A double click sends one request.
    const before = (await control(page, run)).applies;
    await fresh.locator("[data-programme-costs-ack]").check();
    await fresh.getByRole("button", { name: APPLY }).dblclick();
    await expect(fresh.getByText(APPLIED)).toBeVisible();
    const once = await control(page, run);
    expect(once.applies).toBe(before + 1);
    expect(once.inserts).toBe(1);
    expect(once.lines).toHaveLength(17);

    // The second window still shows the old estimate; its apply is refused.
    await acknowledgeAndApply(other);
    await expect(other.getByRole("alert").filter({ hasText: "Programme costs are already on this estimate" })).toBeVisible();
    const after = await control(page, run);
    expect(after.inserts).toBe(1);
    expect(after.lines).toHaveLength(17);
});
