// TEST ONLY: existing fail-closed installer; existing public sample assets only.
import { notFound } from "next/navigation";
import { PhaseOneFeatures } from "@/components/marketing/phase-one";
export const dynamic = "force-dynamic";
export default function ProductImageFixture() {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    return <main><PhaseOneFeatures /></main>;
}
