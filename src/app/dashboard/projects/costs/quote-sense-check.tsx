"use client";

import { useState } from "react";
import type { Estimate } from "./types";
import type { ProgrammeCostSource } from "@/lib/programme-costs";
import { quoteSenseCheck } from "@/lib/quote-sense-check";
import type { WorkspaceStyles } from "@/lib/workspace-styles";

export default function QuoteSenseCheck({ estimate, programme, clarifications, clarificationsUnsaved, s }: {
    estimate: Estimate | null; programme?: ProgrammeCostSource | null; clarifications?: string | null; clarificationsUnsaved?: boolean; s: WorkspaceStyles;
}) {
    const [clientTotal, setClientTotal] = useState("");
    const [crewSize, setCrewSize] = useState("");
    const checks = quoteSenseCheck({ estimate, programme, clarifications, clarificationsUnsaved, clientTotal, crewSize });
    return <section className={`${s.card} p-4 sm:p-5`} aria-labelledby="quote-sense-check-title">
        <h2 id="quote-sense-check-title" className={`font-semibold ${s.heading}`}>Quote sense-check</h2>
        <p className={`mt-2 text-sm ${s.muted}`}>Review the estimate values currently shown before sending. They may include unconfirmed Advanced edits and are not proof of a successful save. Separate price-line and adjustment drafts are not included. Clarification edits are shown below as unsaved until confirmed. These notes never block saving or change prices, dates or documents. They are not a quote approval.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className={`text-sm ${s.body}`}>Client whole-bill total (£, before VAT and adjustments)
                <input inputMode="decimal" value={clientTotal} onChange={e => setClientTotal(e.target.value)} maxLength={20} className={`${s.input} mt-1 w-full`} aria-describedby="quote-review-only" />
            </label>
            <label className={`text-sm ${s.body}`}>Crew size for this check (people)
                <input inputMode="numeric" value={crewSize} onChange={e => setCrewSize(e.target.value)} maxLength={5} className={`${s.input} mt-1 w-full`} aria-describedby="quote-review-only" />
            </label>
        </div>
        <p id="quote-review-only" className={`mt-2 text-sm ${s.muted}`}>Optional review references only. They are not saved, sent or used in your price or programme. Enter plain numbers without commas. Re-enter them after changing estimate.</p>
        <ul className={`mt-3 space-y-3 text-sm ${s.body}`}>
            {checks.map(check => <li key={check.id} className="break-words"><strong>{check.state === "review" ? "Review" : check.state === "not-checked" ? "Not checked" : "Checked current value"}: </strong>{check.text}</li>)}
        </ul>
    </section>;
}
