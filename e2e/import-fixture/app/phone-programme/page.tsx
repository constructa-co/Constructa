// TEST ONLY: copied by the existing fail-closed import-fixture installer.
// Real planner over static synthetic phases; no save/auth/DB proof.
import { notFound } from "next/navigation";
import ClientSchedulePage from "@/app/dashboard/projects/schedule/client-page";
import type { PlannerPhase } from "@/lib/planner-phases";
export const dynamic = "force-dynamic";
export default async function PhoneProgrammeFixture(props: { searchParams: Promise<{ scenario?: string; longNames?: string; printReview?: string }> }) {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    const params = await props.searchParams;
    const commercial = params.scenario === "commercial";
    const id = commercial ? "synthetic-commercial-phone-fields" : "synthetic-domestic-phone-fields";
    const phases: PlannerPhase[] = Array.from({ length: commercial ? 16 : 6 }, (_, i) => ({
        name: params.longNames === "1" && i === 0 ? "TEST DATA Stage 1 — shared long activity prefix with waterproofing and careful finishing" : `TEST DATA Stage ${i + 1}`, startOffset: i * 7, manualDays: 5, calculatedDays: 5,
        manhours: 40, ...(i > 0 ? { dependsOn: [i - 1] } : {}),
    }));
    if (params.printReview === "1") phases[0] = { ...phases[0], name: "TEST DATA Stage 1 — long name retained when the dated plan needs review", calculatedDays: 0, manualDays: null, needsReview: true };
    return <main className="max-w-7xl mx-auto p-3 sm:p-8">
        <p>TEST DATA — real detailed planner, static synthetic phases. No account, save, provider or database tested.</p>
        <ClientSchedulePage project={{ id, name: commercial ? "Synthetic commercial fit-out" : "Synthetic domestic extension",
            start_date: "2027-01-04", programme_phases: phases,
            programme_working_pattern: { version: 1, weekdays: [1, 2, 3, 4, 5] } }}
            projectId={id} estimate={null} plannerDraftViewerScope="synthetic-controls-viewer" />
    </main>;
}
