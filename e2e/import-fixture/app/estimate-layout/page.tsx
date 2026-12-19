import { notFound } from "next/navigation";
import EstimateLayoutHost from "./layout-host";
import type { EstimateLayoutScenario } from "./fixture-data";

export const dynamic = "force-dynamic";

export default async function EstimateLayoutFixturePage(props: { searchParams: Promise<{ scenario?: string; money?: string; activity?: string; basis?: string; long?: string; sellingRefusal?: string; sellingEdit?: string }> }) {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    const params = await props.searchParams;
    const scenario = params.scenario;
    if (scenario !== "domestic" && scenario !== "commercial") notFound();
    return <EstimateLayoutHost scenario={scenario as EstimateLayoutScenario} largeMoney={params.money === "large"} activityContext={params.activity === "1"} basis={params.basis === "1"} longDescription={params.long === "1"} sellingRefusal={params.sellingRefusal === "gap" || params.sellingRefusal === "sign" ? params.sellingRefusal : undefined} sellingEdit={params.sellingEdit === "1"} />;
}