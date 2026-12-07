/** Read-only scenario review. Never applies lines, saves settings or reprices a quote. */
import ProgrammeCostsReview from "../costs/programme-costs-review";
import { buildProgrammePhases, buildSimpleProgramme, type ProgrammeDraft } from "@/lib/simple-programme";
import { computeProgrammeCosts, parseProgrammeCostInputs, poundsFromPence, programmeStagesForCosts, readAppliedProgrammeCosts, type ProgrammeCostOutcome, type ProgrammeCostSource } from "@/lib/programme-costs";
import { formatGBP } from "@/lib/simple-estimate";
import type { WorkspaceStyles } from "@/lib/workspace-styles";
import type { Estimate } from "../costs/types";

export default function ProgrammeCostPreview({ project, draft, estimate, s }: {
    project: ProgrammeCostSource & { id: string }; draft: ProgrammeDraft; estimate: unknown; s: WorkspaceStyles;
}) {
    let reason: string | null = null;
    let saved: ProgrammeCostOutcome | null = null, proposed: ProgrammeCostOutcome | null = null;
    const selected = estimate as Estimate | null;
    try {
        if (!selected || selected.project_id !== project.id || !Array.isArray(selected.estimate_lines)) throw new Error("Select this job's saved estimate to review programme costs.");
        const applied = readAppliedProgrammeCosts(selected.estimate_lines);
        if (!applied.inputs || applied.lineIds.length === 0) throw new Error("Cannot calculate: no confirmed applied programme-cost settings. Set and review them in Estimating first.");
        if (!applied.consistent || applied.edited) throw new Error("Cannot calculate: applied programme-cost lines changed or are inconsistent. Reconcile the saved settings and lines first.");
        // readAppliedProgrammeCosts reads one settings copy. Require every tagged
        // row to carry the same parsed settings before calling them shared inputs.
        for (const line of selected.estimate_lines.filter(line => applied.lineIds.includes(line.id))) {
            const note: unknown = JSON.parse(line.notes!);
            const parsed = note && typeof note === "object" && "inputs" in note ? parseProgrammeCostInputs(note.inputs) : null;
            if (!parsed?.ok || JSON.stringify(parsed.inputs) !== JSON.stringify(applied.inputs)) throw new Error("Cannot calculate: applied cost lines do not share one confirmed settings set.");
        }
        const built = buildSimpleProgramme(draft);
        if (!built.ok) throw new Error("Cannot calculate: complete valid programme dates, durations and working days first.");
        if (built.input.timeBasis === "relative") throw new Error("Cannot calculate date-based costs for an undated programme.");
        const original = programmeStagesForCosts(project);
        if (!original.ok) throw new Error(original.reason);
        const stages = built.input.stages;
        if (stages.length !== original.stages.length || stages.length !== applied.inputs.stages.length ||
            new Set(stages.map(stage => stage.name)).size !== stages.length ||
            stages.some((stage, index) => stage.source !== index || stage.name !== original.stages[index].name || stage.name !== applied.inputs!.stages[index].name)) {
            throw new Error("Cannot calculate: stage names, order or source bindings changed. Review settings against the new stages first.");
        }
        if (applied.inputs.stages.some(stage => stage.costedOperatives === null && stage.shifts.some(shift => applied.inputs!.gangFloors.some(floor => floor.shift === shift && floor.minimumPaidGang > 0)))) {
            throw new Error("Cannot calculate: already-costed labour basis is unconfirmed. Review an explicit costed-operative count; stored stage hours are not treated as verified estimate hours here.");
        }
        const phases = buildProgrammePhases(built.input, Array.isArray(project.programme_phases) ? project.programme_phases : []);
        saved = computeProgrammeCosts(project, applied.inputs);
        proposed = computeProgrammeCosts({ ...project, start_date: built.input.startDate, programme_phases: phases, programme_working_pattern: built.input.workingPattern ?? project.programme_working_pattern }, applied.inputs);
        if (!saved.ok || !proposed.ok) throw new Error([...(!saved.ok ? saved.errors : []), ...(!proposed.ok ? proposed.errors : [])].join(" "));
    } catch (error) {
        reason = error instanceof Error ? error.message : "Cannot calculate: saved inputs need review.";
    }
    const before = saved?.ok ? saved.result.totalPence : null;
    const after = proposed?.ok ? proposed.result.totalPence : null;
    const delta = before !== null && after !== null ? after - before : null;
    return <div className={`${s.card} p-4 sm:p-6 space-y-3`} style={{ overflowWrap: "anywhere", minWidth: 0 }}>
        <h2 className={`text-lg font-bold ${s.heading}`}>What this programme change costs</h2>
        <p className={s.muted}>Preview only. Saved programme cost is recomputed from the current saved dates and stored settings, not the amount previously applied. Uses the same saved programme-cost settings for both programmes. Nothing is applied, saved or repriced here. Review those settings against the current estimate before using this scenario.</p>
        {reason ? <p role="status" className={s.noticeBox}>{reason}</p> : <>
            <p>Saved programme cost: {formatGBP(poundsFromPence(before!))}</p>
            <p>Draft programme cost: {formatGBP(poundsFromPence(after!))}</p>
            <p>Programme cost change: {delta! >= 0 ? "+" : "−"}{formatGBP(poundsFromPence(Math.abs(delta!)))}</p>
            <p className={s.muted}>Programme-related internal costs only, not a client quote total or an approved price. Minimum paid gang is a cost floor, not crew capacity. This does not verify programme labour-hours compatibility.</p>
            <details><summary>Review draft cost breakdown</summary><ProgrammeCostsReview priced={proposed} plan={null} s={s} previewOnly /></details>
        </>}
    </div>;
}
