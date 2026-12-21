import { notFound } from "next/navigation";
import ResourceReviewHost from "./review-host";

export const dynamic = "force-dynamic";

export default async function ResourceReviewFixture(props: { searchParams: Promise<{ scenario?: string }> }) {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    const { scenario } = await props.searchParams;
    if (scenario !== "domestic" && scenario !== "commercial") notFound();
    return <ResourceReviewHost scenario={scenario} />;
}
