// Fixture harness for programme costs on the Estimating screen. TEST ONLY. See ./actions.ts.
import { notFound } from "next/navigation";
import EstimateClient from "@/app/dashboard/projects/costs/estimate-client";
import { fixtureApplyProgrammeCosts, fixtureEstimating } from "./actions";

export const dynamic = "force-dynamic";

export default async function ProgrammeCostsFixturePage(props: { searchParams: Promise<{ run?: string }> }) {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    const run = (await props.searchParams).run ?? "domestic-default";
    const { project, estimate } = await fixtureEstimating(run);
    const text = (value: unknown) => String(value ?? "");
    return (
        <main className="min-h-screen bg-slate-100">
            <div className="max-w-5xl mx-auto p-3 sm:p-8">
                <EstimateClient
                    estimates={[estimate]}
                    defaultTabId={estimate.id}
                    project={{
                        id: text(project.id),
                        name: text(project.name),
                        client_name: text(project.client_name),
                        brief_scope: "",
                        programme_cost_source: {
                            start_date: text(project.start_date),
                            programme_phases: project.programme_phases,
                            programme_working_pattern: project.programme_working_pattern,
                            region: text(project.region),
                        },
                    }}
                    applyProgrammeCosts={fixtureApplyProgrammeCosts.bind(null, run)}
                />
            </div>
        </main>
    );
}
