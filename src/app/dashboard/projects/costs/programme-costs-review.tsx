/** Presentation only: no Apply action, draft storage or calculation engine. */
import { AlertTriangle } from "lucide-react";
import type { WorkspaceStyles } from "@/lib/workspace-styles";
import { formatGBP } from "@/lib/simple-estimate";
import { formatPlanDate } from "@/lib/programme-plan";
import { poundsFromPence, type computeProgrammeCosts, type planProgrammeCostApplication } from "@/lib/programme-costs";
const SHIFT_NAME = { day: "Day", night: "Night" };

export default function ProgrammeCostsReview({ priced, plan, s, previewOnly = false }: {
    priced: ReturnType<typeof computeProgrammeCosts> | { ok: false; errors: string[] } | null;
    plan: ReturnType<typeof planProgrammeCostApplication> | null;
    s: WorkspaceStyles;
    previewOnly?: boolean;
}) {
    if (!priced) return null;
    if (!priced.ok) {
        return (
            <div role="alert" className={`${s.errorBox} flex items-start gap-3 text-sm`} data-programme-costs-errors>
                <AlertTriangle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                <ul className="space-y-1">{priced.errors.map((error) => <li key={error}>{error}</li>)}</ul>
            </div>
        );
    }
    const { result } = priced;
    return (
        <div className="space-y-3" data-programme-costs-review>
            <h3 className={`text-base font-semibold ${s.heading}`}>Preliminaries these settings give</h3>
            {!previewOnly && result.lines.length > 0 && (
                <p className={`text-sm ${s.muted}`} data-programme-costs-client-wording-note>
                    Each description below is exactly what the client sees on the proposal and the client BoQ. Rates and settings stay internal.
                </p>
            )}
            {result.lines.length === 0 ? (
                <p className={`text-sm ${s.muted}`}>{previewOnly ? "No programme costs are calculated with these settings." : "No programme costs: nothing is charged with these settings."}</p>
            ) : (
                <dl className="space-y-1">
                    {result.lines.map((line) => (
                        <div key={line.key} className="flex items-baseline justify-between gap-3" data-programme-cost-line={line.key}>
                            <dt className={`text-sm ${s.body}`}>{line.description} <span className={s.muted}>({line.quantity} × {formatGBP(poundsFromPence(line.unitRatePence))} {line.unit})</span></dt>
                            <dd className={`text-sm font-semibold ${s.heading}`} style={{ flexShrink: 0 }}>{formatGBP(poundsFromPence(line.totalPence))}</dd>
                        </div>
                    ))}
                </dl>
            )}
            {result.gangFloors.some((floor) => floor.totalPence > 0) && (
                <details className="text-sm">
                    <summary className={`cursor-pointer ${s.body}`}>Minimum paid gang, date by date</summary>
                    <div className="overflow-x-auto" style={{ maxWidth: "100%" }}><table className="mt-2 w-full text-left text-sm">
                        <thead><tr className={s.muted}><th>Date</th><th>Shift</th><th>Already costed</th><th>Added</th><th className="text-right">Cost</th></tr></thead>
                        <tbody>
                            {result.gangFloors.flatMap((floor) => floor.windows.filter((window) => window.upliftPence > 0).map((window) => (
                                <tr key={`${window.date}-${window.shift}`} className={s.body}>
                                    <td>{formatPlanDate(window.date, "short")}</td><td>{SHIFT_NAME[window.shift]}</td>
                                    <td>{window.costedOperatives.toFixed(2)}</td><td>{window.additionalOperatives.toFixed(2)}</td>
                                    <td className="text-right">{formatGBP(poundsFromPence(window.upliftPence))}</td>
                                </tr>
                            )))}
                        </tbody>
                    </table></div>
                </details>
            )}
            {!previewOnly && plan && (
                <div className={`${s.inset} p-3 space-y-1 text-sm`} data-programme-costs-change>
                    <p className={s.body}>Total before VAT now: <strong>{formatGBP(poundsFromPence(plan.beforePence))}</strong></p>
                    <p className={s.body}>After applying: <strong>{formatGBP(poundsFromPence(plan.afterPence))}</strong> ({plan.changePence >= 0 ? "+" : "−"}{formatGBP(poundsFromPence(Math.abs(plan.changePence)))})</p>
                    <p className={s.muted}>Adds Preliminaries lines. Your other lines are kept.</p>
                    {plan.prelimsBasisChange === "pct_to_lines" && (
                        <p className={s.errorText} data-programme-costs-prelims-switch>
                            Your preliminaries percentage ({formatGBP(poundsFromPence(plan.prelimsPctPenceDropped))} now) stops applying once Preliminaries are priced as lines. Add any other preliminaries as lines too.
                        </p>
                    )}
                    {plan.prelimsBasisChange === "lines_to_pct" && (
                        <p className={s.errorText} data-programme-costs-prelims-switch>No Preliminaries lines would be left, so your preliminaries percentage applies again.</p>
                    )}
                    {plan.possibleDuplicates.length > 0 && (
                        <p className={s.errorText} data-programme-costs-duplicates>
                            Check these Preliminaries lines do not already pay for the same thing: {plan.possibleDuplicates.join(", ")}.
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}
