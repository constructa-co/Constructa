"use client";
import { useState } from "react";
import QuoteSenseCheck from "@/app/dashboard/projects/costs/quote-sense-check";
import PricingScopeNotesEditor from "@/app/dashboard/projects/costs/scope-notes";
import { workspaceStyles } from "@/lib/workspace-styles";
import type { PricingScopeNotesSource } from "@/lib/pricing-scope-notes";
import type { Estimate } from "@/app/dashboard/projects/costs/types";
const empty: PricingScopeNotesSource = { exclusions_text: null, clarifications_text: null, contract_exclusions: null, contract_clarifications: null };
/** Synthetic in-memory editor acknowledgement only; no provider/database writes. */
export default function ReviewHost({ estimate }: { estimate: Estimate }) {
    const [clarifications, setClarifications] = useState({ text: "", unsaved: false });
    const s = workspaceStyles(false);
    return <>
        <PricingScopeNotesEditor projectId="synthetic" source={empty} lockReason={null} styles={s} onWorkChange={() => {}}
            onClarificationsChange={(text, unsaved) => setClarifications({ text, unsaved })}
            save={async (_project, source, draft) => ({ success: true, source: { ...source, exclusions_text: draft.exclusions, clarifications_text: draft.clarifications } })} />
        <QuoteSenseCheck estimate={estimate} programme={null} clarifications={clarifications.text} clarificationsUnsaved={clarifications.unsaved} s={s} />
    </>;
}
