// TEST ONLY: existing fail-closed installer, actual marketing components with no account or data writes.
import { notFound } from "next/navigation";
import { MarketingHeader, MarketingFooter, PhaseOneHome, PhaseOnePricing } from "@/components/marketing/phase-one";
import { FoundingCohortApplyForm } from "@/components/marketing/founding-cohort-apply-form";
export const dynamic = "force-dynamic";
export default async function ClosedApplyFixture(props: { searchParams: Promise<{ screen?: string }> }) {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    const screen = (await props.searchParams).screen;
    return <><MarketingHeader /><main>{screen === "home" ? <PhaseOneHome /> : <PhaseOnePricing />}
        <section aria-label="Closed application form"><FoundingCohortApplyForm collectionReady={false} /></section>
    </main><MarketingFooter /></>;
}
