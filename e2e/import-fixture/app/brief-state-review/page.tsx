// TEST ONLY: existing fail-closed offline harness, never a hosted Brief.
import { notFound } from "next/navigation";
import BriefStateHost from "./state-host";
export const dynamic = "force-dynamic";
export default async function BriefStatePage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    const { mode } = await searchParams;
    if (mode !== "empty" && mode !== "lock") notFound();
    return <main className="max-w-7xl mx-auto p-3 sm:p-8 text-stone-900 bg-stone-100">
        <p>TEST DATA — empty Brief and simulated job lock only. No real account, save, AI or database.</p>
        <BriefStateHost mode={mode} />
    </main>;
}
