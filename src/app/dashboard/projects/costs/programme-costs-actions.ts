"use server";

import { z } from "zod";
import {
    requireEditableAccessForVerifiedProject,
    requireEstimateAccess,
} from "@/lib/supabase/project-resource-access";
import { writeProgrammeCosts } from "./programme-costs-write";
import type { EstimateLine } from "./types";

// Like the other estimating actions this never calls revalidatePath: the
// screen updates from the confirmed result.

export type ApplyProgrammeCostsRequest = {
    projectId: string;
    estimateId: string;
    inputs: unknown;
    acknowledgement: { signature: string; beforePence: number; afterPence: number };
};

export type ApplyProgrammeCostsResult =
    | { ok: true; lines: EstimateLine[]; warning?: string }
    | { ok: false; error: string; stale?: boolean; alreadyApplied?: boolean };

const RequestSchema = z.object({
    projectId: z.string().uuid(),
    estimateId: z.string().uuid(),
    inputs: z.unknown(),
    acknowledgement: z.object({
        signature: z.string().regex(/^[0-9a-f]{8}$/),
        beforePence: z.number().int(),
        afterPence: z.number().int(),
    }).strict(),
}).strict();

/**
 * First apply only: adds the programme-cost Preliminaries lines the saved
 * programme and the contractor's settings give, in one insert. This checks
 * the request, the signed-in user and that the job can still be edited;
 * `writeProgrammeCosts` then recomputes and writes.
 */
export async function applyProgrammeCostsAction(request: ApplyProgrammeCostsRequest): Promise<ApplyProgrammeCostsResult> {
    const parsed = RequestSchema.safeParse(request);
    if (!parsed.success) return { ok: false, error: "Check the programme cost settings, then try again." };
    const { projectId, estimateId, inputs, acknowledgement } = parsed.data;

    let supabase: Awaited<ReturnType<typeof requireEstimateAccess>>["supabase"];
    try {
        const access = await requireEstimateAccess(estimateId);
        if (access.projectId !== projectId) return { ok: false, error: "This estimate does not belong to this job." };
        await requireEditableAccessForVerifiedProject(access, projectId);
        supabase = access.supabase;
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : "This estimate cannot be changed." };
    }

    return writeProgrammeCosts(supabase, { projectId, estimateId, inputs, acknowledgement });
}
