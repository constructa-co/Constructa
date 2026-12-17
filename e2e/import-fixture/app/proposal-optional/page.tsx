// TEST ONLY: actual main proposal UI, synthetic input, no hosted save or publication.
import { notFound } from "next/navigation";
import { roundingInput } from "@/lib/__fixtures__/proposal-rounding";
import { representativeInput } from "@/lib/__fixtures__/proposal";
import type { ReviewContext } from "@/lib/proposal-review";
import ReviewHost from "./review-host";
import DashboardShell from "@/components/dashboard-shell";
import DashboardRouteShell from "@/components/dashboard-route-shell";
import ProjectNavBar from "@/components/project-navbar";
export const dynamic = "force-dynamic";
export default async function ProposalOptionalFixture(props: { searchParams: Promise<{ scenario?: string; shell?: string; rounding?: string }> }) {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    const commercial = (await props.searchParams).scenario === "commercial";
    const base = representativeInput();
    const count = commercial ? 55 : 12;
    const context: ReviewContext = {
        project: { ...base.project, name: commercial ? "Sample commercial fit-out" : "Sample rear extension",
            client_name: "Sample client", client_email: "sample@example.test", validity_days: 30,
            start_date: "2027-01-04", is_vat_reverse_charge: commercial,
            proposal_introduction: "", scope_text: "", closing_statement: "", exclusions_text: "", clarifications_text: "",
            site_photos: [], selected_case_study_ids: [],
            programme_phases: Array.from({ length: commercial ? 16 : 6 }, (_, i) => ({
                name: `Sample stage ${i + 1}`, manualDays: 5, calculatedDays: 5, manhours: 40, startOffset: i * 7,
            })),
        },
        profile: { ...base.profile, capability_statement: "", md_message: "", case_studies: [] },
        estimate: { ...base.estimate, total_cost: count * 100, prelims_pct: 10, overhead_pct: 5, risk_pct: 2, profit_pct: 10, discount_pct: 0,
            estimate_lines: Array.from({ length: count }, (_, i) => ({
                id: `sample-line-${i}`, description: `Sample work item ${i + 1}`, quantity: 1, unit: "item", unit_rate: 100,
                line_total: 100, trade_section: commercial ? `Section ${i % 16 + 1}` : "Extension",
            })),
        },
        nextVersion: 1,
    };
    const rounding=(await props.searchParams).rounding;
    if(rounding==="gap"||rounding==="sign") context.estimate=roundingInput(commercial?55:12,rounding).estimate;
    if ((await props.searchParams).shell === "dashboard") return <DashboardShell user={{ email: "sample@example.test" }} projects={[]}>
        <DashboardRouteShell header={<ProjectNavBar projectId={context.project.id} projectName={context.project.name || "Sample"} activeTab="proposal" />}>
            <p>TEST DATA — real dashboard scroll shell, synthetic proposal, all operations refuse.</p>
            <ReviewHost context={context} />
        </DashboardRouteShell>
    </DashboardShell>;
    return <main className="max-w-7xl mx-auto p-3 sm:p-8">
        <p>TEST DATA — synthetic proposal. No account, save, email or publication tested.</p>
        <ReviewHost context={context} />
    </main>;
}
