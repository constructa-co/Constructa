// TEST ONLY: installed only by the existing fail-closed offline harness.
import { notFound } from "next/navigation";
import BriefReviewHost from "./review-host";
export const dynamic = "force-dynamic";
export default async function BriefReviewPage({ searchParams }: { searchParams: Promise<{ scenario?: string }> }) {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    const { scenario } = await searchParams;
    if (scenario !== "domestic" && scenario !== "commercial") notFound();
    return <main className="max-w-7xl mx-auto p-3 sm:p-8">
        <p>TEST DATA — current Brief screen. Local refused saves only; no account, database, AI, pricing or whole-journey proof.</p>
        <BriefReviewHost scenario={scenario} />
    </main>;
}
