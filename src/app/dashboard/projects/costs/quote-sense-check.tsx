"use client";

import { useState } from "react";
import type { Estimate } from "./types";
import type { ProgrammeCostSource } from "@/lib/programme-costs";
import { quoteSenseCheck } from "@/lib/quote-sense-check";
import type { WorkspaceStyles } from "@/lib/workspace-styles";

const CHECK_GROUPS = [["review", "Needs a look"], ["not-checked", "Not checked"], ["checked", "Checked current values"]] as const;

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
        <div className="mt-3 space-y-3">
            {CHECK_GROUPS.map(([state, title]) => {
                const group = checks.filter(check => check.state === state);
                const headingId = `quote-check-group-${state}`;
                return <section key={state} className="rounded-lg border border-slate-500/30 p-3" data-quote-check-group={state} aria-labelledby={headingId}>
                    <h3 id={headingId} className={`text-sm font-semibold ${state === "review" ? s.errorText : s.heading}`}>{title} ({group.length})</h3>
                    {group.length ? <ul className={`mt-2 space-y-2 text-sm ${s.body}`}>
                        {group.map(check => <li key={check.id} data-quote-check-id={check.id} className="break-words">{check.text}</li>)}
                    </ul> : <p className={`mt-2 text-sm ${s.muted}`}>No checks in this group.</p>}
                </section>;
            })}
        </div>
    </section>;
}
