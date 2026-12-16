import { notFound } from "next/navigation";
import ImportHost from "./import-host";
export const dynamic = "force-dynamic";
export default function BoQRateBasisFixture() {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    return <main className="p-4"><h1>Offline client bill import</h1><p>Synthetic files; in-memory callback refuses persistence. No account, AI or database.</p><ImportHost /></main>;
}
