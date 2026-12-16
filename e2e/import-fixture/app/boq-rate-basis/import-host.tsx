"use client";
import { useState } from "react";
import BoQImport from "@/app/dashboard/projects/costs/boq-import";
import { CreateBoQEstimateSchema } from "@/lib/validation/schemas";
import { isBoQImportRateBasis } from "@/lib/boq-import-price-basis";
export default function ImportHost() {
    const [open, setOpen] = useState(true);
    const [record, setRecord] = useState<{ basis: string; count: number; total: number; refs: string[] } | null>(null);
    return <>
        <button type="button" onClick={() => setOpen(true)}>Open import</button>
        {record && <output data-boq-fixture-record>{JSON.stringify(record)}</output>}
        {open && <BoQImport projectId="11111111-1111-4111-8111-111111111111" onClose={() => setOpen(false)} onImported={() => { throw new Error("Offline fixture must never confirm a save."); }}
            createEstimate={async (projectId, boq) => {
                if (!CreateBoQEstimateSchema.safeParse({ projectId, boq }).success || !isBoQImportRateBasis(boq.rate_basis)) return { success: false, error: "Offline invalid payload refused." };
                setRecord({ basis: boq.rate_basis, count: boq.lines.length, total: boq.lines.reduce((sum, line) => sum + line.line_total, 0), refs: boq.lines.map(line => line.client_ref) });
                return { success: false, error: "Offline payload recorded; no estimate was saved." };
            }} />}
    </>;
}
