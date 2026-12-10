// Two made-up jobs for the programme-costs fixture. TEST ONLY. No real client,
// supplier or tender data.
//
// Stage lengths are working days; startOffset is calendar days from the start
// date. Neither job's dates cross an England bank holiday. The hours on each
// stage stand in for labour build-ups already carried onto the programme.

type Phase = { name: string; calculatedDays: number; manualDays: null; manhours: number; startOffset: number };

const phase = (name: string, startOffset: number, calculatedDays: number, manhours: number): Phase =>
    ({ name, startOffset, calculatedDays, manualDays: null, manhours });

function job(options: {
    key: string;
    name: string;
    client: string;
    startDate: string;
    phases: Phase[];
    pct: { prelims: number; overhead: number; profit: number };
    prices: ReadonlyArray<readonly [string, number]>;
}) {
    const projectId = `d1810000-0000-4000-8000-0000000${options.key}001`;
    const estimateId = `d1810000-0000-4000-8000-0000000${options.key}002`;
    const lines = options.prices.map(([description, price], index) => ({
        id: `d1810000-0000-4000-8000-0000000${options.key}${String(index + 100)}`,
        estimate_id: estimateId,
        trade_section: "General",
        description,
        quantity: 1,
        unit: "sum",
        unit_rate: price,
        line_total: price,
        line_type: "general",
        pricing_mode: "simple",
        notes: null,
    }));
    return {
        project: {
            id: projectId,
            name: options.name,
            client_name: options.client,
            region: "England",
            start_date: options.startDate,
            programme_working_pattern: null,
            programme_phases: options.phases,
        },
        estimate: {
            id: estimateId,
            project_id: projectId,
            version_name: "Estimate v1",
            is_active: true,
            prelims_pct: options.pct.prelims,
            overhead_pct: options.pct.overhead,
            risk_pct: 0,
            profit_pct: options.pct.profit,
            discount_pct: 0,
            discount_reason: "",
            total_cost: lines.reduce((sum, line) => sum + line.line_total, 0),
        },
        lines,
    };
}

export const SCENARIOS = {
    // Twelve priced lines (£18,000), six weeks from Monday 7 June 2027.
    domestic: job({
        key: "10",
        name: "Example kitchen extension",
        client: "Example Homeowner",
        startDate: "2027-06-07",
        phases: [
            phase("Strip out", 0, 5, 80),
            phase("First fix", 7, 10, 160),
            phase("Plaster and second fix", 21, 10, 240),
            phase("Finishes", 35, 5, 40),
        ],
        pct: { prelims: 0, overhead: 10, profit: 10 },
        prices: [
            ["Take out existing kitchen", 900],
            ["Waste removal", 420],
            ["Foundations for rear wall", 1650],
            ["Blockwork and brickwork", 2100],
            ["Roof joists and covering", 1380],
            ["Rear window", 960],
            ["Electrical first and second fix", 2400],
            ["Plumbing and heating", 1850],
            ["Fit new kitchen units", 3200],
            ["Plastering", 1240],
            ["Floor tiling", 780],
            ["Decoration", 1120],
        ],
    }),
    // Day and night working with overlapping stages, from Monday 6 September 2027.
    commercial: job({
        key: "20",
        name: "Example retail unit refit",
        client: "Example Retail Ltd",
        startDate: "2027-09-06",
        phases: [
            phase("Enabling works", 0, 5, 80),
            phase("Night strip-out", 7, 5, 80),
            phase("Fit-out", 14, 10, 640),
            phase("Services second fix", 21, 10, 160),
        ],
        pct: { prelims: 10, overhead: 10, profit: 5 },
        prices: [
            ["Strip-out works", 9000],
            ["Partitions and ceilings", 21000],
            ["Mechanical and electrical", 18000],
            ["Joinery and finishes", 12000],
        ],
    }),
};

// The domestic job as one-price lines leave it: the same programme with no labour hours on any stage.
export const UNPRICED_LABOUR: typeof SCENARIOS.domestic = {
    ...SCENARIOS.domestic,
    project: {
        ...SCENARIOS.domestic.project,
        programme_phases: SCENARIOS.domestic.project.programme_phases.map((stage) => ({ ...stage, manhours: 0 })),
    },
};
