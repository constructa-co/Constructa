"use client";
import type { Estimate, EstimateLine } from "./types";
import type { WorkspaceStyles } from "@/lib/workspace-styles";
import { buildClientSafeBoQLines, ClientBoQExportError, CLIENT_BOQ_RATE_PRECISION_NOTE, CLIENT_BOQ_ROUNDING_NOTE } from "@/lib/client-boq-pricing";
import { clientBoQSummaryRows } from "@/lib/client-boq-summary";

function safeRefusal(error: unknown): string {
    if (error instanceof ClientBoQExportError) {
        if (/rounding tolerance/.test(error.message)) return "Rounding gap exceeds tolerance. Review the estimate before using these prices.";
        if (/reverse.*sign/.test(error.message)) return "Rounding would reverse a priced item's sign. Review the estimate before using these prices.";
        return "The standard client amounts do not reconcile. Review the estimate before using these prices.";
    }
    return "Client selling prices are unavailable. Review the estimate before using these prices.";
}
export default function ClientSellingPricePreview({ estimate, lines, project, openEditsExcluded, confirmationUncertain, styles }: {
    estimate: Estimate | null; lines: EstimateLine[]; project: { is_vat_reverse_charge?: boolean | null };
    openEditsExcluded: boolean; confirmationUncertain: boolean; styles: WorkspaceStyles;
}) {
    if (!estimate || lines.length === 0) return null;
    let priced: ReturnType<typeof buildClientSafeBoQLines> | null = null;
    let summary: [string,string][] = [];
    let refusal: string | null = null;
    try {
        priced = buildClientSafeBoQLines(estimate, lines, { presentation: "standard" });
        summary = clientBoQSummaryRows({ ...estimate, estimate_lines: lines }, project);
    } catch (error) { refusal = safeRefusal(error); }
    return <section className={`${styles.card} p-4 sm:p-6`}>
        {refusal && <p role="alert" data-client-selling-refusal className={`${styles.errorBox} p-3 mb-3`}>{refusal}</p>}
        {openEditsExcluded && <p role="status" data-selling-open-edits className={`mb-3 text-sm ${styles.muted}`}>Fields not yet reflected in current values are excluded; already-reflected edits may be unconfirmed.</p>}
        {confirmationUncertain && <p role="alert" data-selling-uncertain className={`${styles.noticeBox} p-3 mb-3`}>Changes may be pending or not confirmed. Reload to reconcile them before relying on this preview.</p>}
        <details data-client-selling-preview>
            <summary className={`min-h-11 cursor-pointer py-3 font-semibold ${styles.heading}`}>Client selling prices — preview{refusal ? " (unavailable)" : ""}</summary>
            <p className={`mt-3 text-sm ${styles.muted}`}>Current in-memory values, not an issued or saved client copy. Fields not yet reflected in current values are excluded; already-reflected edits may be unconfirmed. This view does not save, reprice or send anything. Refresh after changes elsewhere.</p>
            {priced && !refusal ? <>
                <p className={`mt-2 text-sm ${styles.muted}`}>Standard client presentation. Percentage preliminaries, when charged, appear as a separate all-in row. Priced preliminaries stay in the priced lines. Prime cost and provisional sums stay at face value.</p>
                <p className={`mt-2 text-sm ${styles.muted}`}>{CLIENT_BOQ_RATE_PRECISION_NOTE} {CLIENT_BOQ_ROUNDING_NOTE} Where a rate cannot represent the line amount, “Line total applies” is shown.</p>
                <ol className="mt-4 space-y-3">
                    {priced.exportLines.map((line,index)=><li key={`${index}:${line.client_ref}`} data-selling-row className={`min-w-0 rounded-lg border ${styles.divider} p-3`}>
                        <p className={`break-words font-semibold ${styles.heading}`}>{line.client_ref && <span className="mr-2">{line.client_ref}</span>}{line.description}</p>
                        <dl className="mt-2 grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-4">
                            <div className="min-w-0"><dt className={`text-sm ${styles.muted}`}>Quantity</dt><dd className={`break-words ${styles.body}`}>{line.quantity}</dd></div>
                            <div className="min-w-0"><dt className={`text-sm ${styles.muted}`}>Unit</dt><dd className={`break-words ${styles.body}`}>{line.unit}</dd></div>
                            <div className="min-w-0 col-span-2 sm:col-span-1"><dt className={`text-sm ${styles.muted}`}>All-in rate</dt><dd data-selling-rate className={`${line.unit_rate === null ? "break-words" : "overflow-x-auto whitespace-nowrap"} ${styles.body}`}>{line.unit_rate === null ? "Line total applies" : line.unit_rate.toLocaleString("en-GB",{style:"currency",currency:"GBP",minimumFractionDigits:2,maximumFractionDigits:8})}</dd></div>
                            <div className="min-w-0"><dt className={`text-sm ${styles.muted}`}>Line total</dt><dd data-selling-amount className={`break-words font-semibold ${styles.heading}`}>{line.line_total.toLocaleString("en-GB",{style:"currency",currency:"GBP"})}</dd></div>
                        </dl>
                    </li>)}
                </ol>
                <dl className={`mt-4 space-y-2 ${styles.body}`}>{summary.map(([label,value])=><div key={label} className="flex flex-wrap justify-between gap-2"><dt>{label}</dt><dd className="font-semibold">{value ? `£${value}` : ""}</dd></div>)}</dl>
            </> : <p className={`mt-3 ${styles.muted}`}>No client prices are shown while the standard mapping refuses this estimate.</p>}
        </details>
    </section>;
}
