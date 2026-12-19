import { notFound } from "next/navigation";
import CostStepsHost from "./cost-steps-host";
export const dynamic = "force-dynamic";
export default async function ProgrammeCostStepsPage({ searchParams }: { searchParams: Promise<{ count?: string; basis?: string; applied?: string; lines?: string }> }) {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    const query = await searchParams;
    return <main className="mx-auto max-w-5xl p-4"><h1>Offline programme-cost entry</h1><p>Synthetic saved stages and settings; apply always refused in memory.</p><CostStepsHost count={query.count === "16" ? 16 : 6} missingHours={query.basis === "missing"} applied={query.applied === "changed" || query.applied === "same" || query.applied === "partial_changed" || query.applied === "partial_same" || query.applied === "hire_warning_hidden" ? query.applied : undefined} lineCount={query.lines === "55" ? 55 : 12} /></main>;
}
