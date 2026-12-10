"use server";

/**
 * Fixture harness for programme costs on the Estimating screen. TEST ONLY.
 * See ../actions.ts for how these files are installed and removed.
 *
 * The real Estimating screen and the application's own write step
 * (`writeProgrammeCosts`) run against an in-memory database holding a made-up
 * job. Sign-in, ownership, the job lock and row security are not
 * exercised, and the insert below is a stand-in: this is NOT evidence of an
 * authenticated or database write.
 */

import { notFound } from "next/navigation";
import type { ApplyProgrammeCostsRequest, ApplyProgrammeCostsResult } from "@/app/dashboard/projects/costs/programme-costs-actions";
import { writeProgrammeCosts } from "@/app/dashboard/projects/costs/programme-costs-write";
import { toEstimate } from "@/app/dashboard/projects/costs/estimate-mapping";
import { fakeSupabase, type Row } from "@/lib/__fixtures__/fake-supabase";
import { SCENARIOS, UNPRICED_LABOUR } from "./scenarios";

type State = { db: ReturnType<typeof fakeSupabase>; applies: number; inserts: number; refuseNextInsert: boolean };
const store = globalThis as unknown as { __constructaProgrammeCostsFixture?: Record<string, State> };

function guard() {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
}

/** Each run has its own database. The start of its name picks the job; domestic unless it says otherwise. */
function stateFor(run: string): State {
    store.__constructaProgrammeCostsFixture ??= {};
    const scenario = run.startsWith("commercial") ? SCENARIOS.commercial : run.startsWith("unpriced") ? UNPRICED_LABOUR : SCENARIOS.domestic;
    return (store.__constructaProgrammeCostsFixture[run] ??= {
        db: fakeSupabase({ projects: [scenario.project], estimates: [scenario.estimate], estimate_lines: scenario.lines }),
        applies: 0,
        inserts: 0,
        refuseNextInsert: false,
    });
}

/** The shared fake has no insert; this adds one for estimate lines, whole or not at all, with unique ids. */
function client(state: State) {
    return {
        from(table: string) {
            const builder = state.db.client.from(table);
            if (table !== "estimate_lines") return builder;
            return Object.assign(builder, {
                insert: (rows: Row[]) => ({
                    select: async () => {
                        if (state.refuseNextInsert) {
                            state.refuseNextInsert = false;
                            return { data: null, error: { code: "XX000", message: "refused by the fixture" } };
                        }
                        const saved = state.db.tables.estimate_lines;
                        if (rows.some((row) => saved.some((line) => line.id === row.id))) {
                            return { data: null, error: { code: "23505", message: "duplicate key" } };
                        }
                        saved.push(...rows.map((row) => ({ ...row })));
                        state.inserts += 1;
                        return { data: rows.map((row) => ({ ...row })), error: null };
                    },
                }),
            });
        },
    };
}

export async function fixtureEstimating(run: string) {
    guard();
    const { tables } = stateFor(run).db;
    return {
        project: { ...tables.projects[0] },
        estimate: toEstimate({ ...tables.estimates[0], estimate_lines: tables.estimate_lines.map((line) => ({ ...line })) }),
    };
}

export async function fixtureApplyProgrammeCosts(run: string, request: ApplyProgrammeCostsRequest): Promise<ApplyProgrammeCostsResult> {
    guard();
    const state = stateFor(run);
    state.applies += 1;
    // Long enough for a second click to arrive while the first is still in flight.
    await new Promise((resolve) => setTimeout(resolve, 750));
    return writeProgrammeCosts(client(state) as never, request);
}

/** Lets the spec refuse the next save, change the estimate "in another window", and read back what is stored. */
export async function fixtureProgrammeCostsControl(run: string, op: { refuseNextSave?: boolean; addLineElsewhere?: boolean }) {
    guard();
    const state = stateFor(run);
    const { tables } = state.db;
    if (op.refuseNextSave) state.refuseNextInsert = true;
    if (op.addLineElsewhere) {
        tables.estimate_lines.push({ ...tables.estimate_lines[0], id: "d1810000-0000-4000-8000-000000009999", description: "Added in another window", unit_rate: 100, line_total: 100 });
    }
    return {
        applies: state.applies,
        inserts: state.inserts,
        lines: tables.estimate_lines.map((line) => ({ ...line })),
        totalCost: tables.estimates[0].total_cost,
    };
}
