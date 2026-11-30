import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import BoQImport from "@/app/dashboard/projects/costs/boq-import";
import type { ClientBoQLine, ParsedClientBoQ } from "@/app/dashboard/projects/costs/boq-import-action";
import { CreateBoQEstimateSchema, parseInput } from "@/lib/validation/schemas";

/**
 * D139 offline browser leg for the all-tab client BoQ import dialog.
 *
 * REAL: the BoQImport dialog, the installed SheetJS reader, the all-tab
 * extractor/reconciliation in src/lib/boq-workbook.ts and the real
 * CreateBoQEstimateSchema the server action validates with.
 *
 * MOCK (labelled): createBoQEstimateAction. The payload the dialog submits is
 * validated with the real schema and written to an in-memory store below. It
 * is NOT the real server action: no Auth, Supabase/PostgREST, insert,
 * activation or all-or-nothing behaviour runs here. PDF reading is refused.
 *
 * STAND-IN: the host. The real host is AdvancedEstimate (capability
 * "client-boq-import"), which records the new estimate id and navigates on
 * close. This host records the same two callbacks and never navigates.
 */

export const BOQ_INTAKE_PROJECT_ID = "3f0c9a52-7d1e-4b6a-9c4e-0d1a2b3c4d5e";

export interface BoqIntakeFixture {
    projectId: string;
    hostEvents: string[];
    actionCalls: { name: "createBoQEstimateAction"; projectId: string; boq: ParsedClientBoQ }[];
    refusedCalls: string[];
    /** MOCK in-memory store, written only from the payload the dialog submitted. */
    store: {
        estimates: { id: string; project_id: string; version_name: string; is_active: boolean }[];
        estimateLines: (ClientBoQLine & { estimate_id: string })[];
    };
    createBoQEstimate: (projectId: string, boq: ParsedClientBoQ) => Promise<{ success: boolean; estimateId?: string; importedLines?: number; error?: string }>;
}

declare global {
    interface Window {
        __boqIntakeLocal: BoqIntakeFixture;
    }
}

const fixture: BoqIntakeFixture = {
    projectId: BOQ_INTAKE_PROJECT_ID,
    hostEvents: [],
    actionCalls: [],
    refusedCalls: [],
    store: { estimates: [], estimateLines: [] },
    async createBoQEstimate(projectId, boq) {
        const payload = JSON.parse(JSON.stringify({ projectId, boq })) as { projectId: string; boq: ParsedClientBoQ };
        fixture.actionCalls.push({ name: "createBoQEstimateAction", ...payload });
        // The real input schema, unchanged. A payload it rejects is never stored.
        try {
            parseInput(CreateBoQEstimateSchema, payload, "client BoQ import");
        } catch (err) {
            return { success: false, error: err instanceof Error ? err.message : "Invalid BoQ payload" };
        }
        const id = `mock-estimate-${fixture.store.estimates.length + 1}`;
        for (const e of fixture.store.estimates) e.is_active = false;
        fixture.store.estimates.push({ id, project_id: payload.projectId, version_name: `Client BoQ — ${payload.boq.filename}`, is_active: true });
        for (const line of payload.boq.lines) fixture.store.estimateLines.push({ ...line, estimate_id: id });
        return { success: true, estimateId: id, importedLines: payload.boq.lines.length };
    },
};
window.__boqIntakeLocal = fixture;

function Host() {
    const [open, setOpen] = useState(false);
    return (
        <main className="min-h-screen bg-slate-950 text-slate-200 p-6">
            <p className="text-xs text-amber-300">LOCAL FIXTURE — synthetic test data. The save is a MOCK; nothing leaves this page.</p>
            <button
                type="button"
                className="mt-4 px-4 py-2 rounded-lg bg-slate-800 border border-slate-700"
                onClick={() => { fixture.hostEvents.push("opened"); setOpen(true); }}
            >
                Open client BoQ import
            </button>
            {open && (
                <BoQImport
                    projectId={fixture.projectId}
                    onImported={(estimateId, filename) => { fixture.hostEvents.push(`imported:${estimateId}:${filename}`); }}
                    onClose={() => { fixture.hostEvents.push("closed"); setOpen(false); }}
                />
            )}
        </main>
    );
}

createRoot(document.getElementById("app")!).render(<Host />);
