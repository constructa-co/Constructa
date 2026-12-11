"use client";
import { useState } from "react";
import BriefClient from "@/app/dashboard/projects/brief/brief-client";
export default function BriefStateHost({ mode }: { mode: "empty" | "lock" }) {
    const [locked, setLocked] = useState(false);
    const [saves, setSaves] = useState(0);
    const [asks, setAsks] = useState(0);
    const project = { id: `synthetic-brief-state-${mode}`, name: "TEST DATA unpriced job", client_name: "",
        site_address: "", postcode: "", brief_scope: "", brief_trade_sections: [], client_type: "domestic",
        potential_value: null, start_date: "", lat: null, lng: null, region: "", brief_completed: false };
    return <>
        <p data-brief-state-calls>Local save attempts: {saves}; local AI requests: {asks}</p>
        {mode === "lock" && <button type="button" onClick={() => setLocked(true)} disabled={locked} className="min-h-11 px-4 border border-stone-600">TEST DATA: simulate job lock</button>}
        <BriefClient project={project} lockReason={locked ? "TEST DATA job is locked." : null} briefAssistantEnabled={false}
            save={async () => { setSaves(n => n + 1); return { success: false, error: "TEST DATA: saves refused." }; }}
            ask={async () => { setAsks(n => n + 1); return { ok: false, error: "TEST DATA: AI refused." }; }} />
    </>;
}
