"use client";

import { useRef, useState } from "react";
import type { Estimate } from "./types";
import { exportClientBoQToExcel, type BoQExportProject } from "./boq-excel-export";

/** Deliberate output choice, not a change to stored prices or the proposal. */
export function ClientRowExport({ estimate, project }: { estimate: Estimate; project?: BoQExportProject }) {
    const inFlight = useRef(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    return <aside className="rounded-lg border border-slate-600 p-3 text-sm" data-client-row-export>
        <p id={`client-row-export-note-${estimate.id}`}>
            Optional client rows only: spreads project preliminaries and adjustments across positive measured client rows in proportion to their amounts. PC and provisional sums stay at face value. References, quantities and the contract total stay unchanged. A flat list uses valid saved row ranks, followed by unranked additions in loaded order. Ambiguous ranks retain loaded order; original workbook order is not inferred and section formatting is not recreated. Individual rates can differ from the standard client copy and proposal. Compare before sending.</p>
        <p className="mt-2 text-xs">Download: ClientRowsOnly_BoQ.xlsx. Do not confuse it with the standard client copy.</p>
        <p className="mt-2 text-xs">Uses current estimate values, including unconfirmed edits. Nothing is saved or repriced. Missing or duplicate references, credits and bills with no eligible measured rows need separate review.</p>
        <button type="button" disabled={busy} aria-describedby={`client-row-export-note-${estimate.id}`} className="mt-3 min-h-11 rounded-lg border border-slate-500 px-3 py-2 font-medium" onClick={async () => {
            if (inFlight.current) return;
            inFlight.current = true;
            setBusy(true); setError(null);
            try { await exportClientBoQToExcel(estimate, project, { presentation: "locked_client_rows" }); }
            catch (reason) { setError(reason instanceof Error ? reason.message : "Client rows export could not complete."); }
            finally { inFlight.current = false; setBusy(false); }
        }}>{busy ? "Preparing client rows…" : "Client rows only (Excel)"}</button>
        {error && <p role="alert" className="mt-2 text-red-400">{error}</p>}
    </aside>;
}
