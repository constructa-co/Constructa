import { buildWasteReport, type WasteReportLine } from "@/lib/material-waste";

function formatGBP(n: number): string {
    return "£" + n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * D134 internal waste report for the contractor's Advanced estimating view.
 * It lists each material resource carrying a waste %, its base cost and the
 * allowance in pounds, and whether the line's saved rate already includes it.
 * It is not part of any client document, export or publication.
 */
export default function WasteReport({ lines }: { lines: readonly WasteReportLine[] }) {
    const report = buildWasteReport(lines);
    if (report.rows.length === 0) return null;
    const pending = report.lines.filter(line => !line.inLinePrice);
    return (
        <section aria-label="Internal waste report" data-waste-report className="mt-4 rounded-lg border border-slate-700 bg-slate-900/60 p-4 text-sm text-slate-200">
            <h3 className="text-base font-semibold text-white">Waste report (internal)</h3>
            <p className="mt-1 text-slate-300">
                For your own checking. Waste is added to material costs inside each build-up and reaches a line price only when you Apply rate. It is never shown to the client as its own line.
            </p>
            <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable waste report">
                <table className="w-full min-w-[720px] text-left">
                    <caption className="sr-only">Material waste allowances by line</caption>
                    <thead><tr>
                        <th scope="col">Line</th>
                        <th scope="col">Material</th>
                        <th scope="col" className="text-right">Quantity</th>
                        <th scope="col" className="text-right">Rate</th>
                        <th scope="col" className="text-right">Base material</th>
                        <th scope="col" className="text-right">Waste %</th>
                        <th scope="col" className="text-right">Waste allowance</th>
                    </tr></thead>
                    <tbody>
                        {report.rows.map(row => (
                            <tr key={`${row.lineId}:${row.resourceId}`} data-waste-row={row.resourceId}>
                                <td>{row.lineDescription || "Untitled line"} <span className="text-slate-400">({row.tradeSection})</span></td>
                                <td>{row.material || "Unnamed material"}</td>
                                <td className="text-right">{row.quantity} {row.unit}</td>
                                <td className="text-right">{formatGBP(row.unitRate)}</td>
                                <td className="text-right">{formatGBP(row.baseCost)}</td>
                                <td className="text-right">{row.wastePct}%</td>
                                <td className="text-right">{formatGBP(row.allowance)}</td>
                            </tr>
                        ))}
                    </tbody>
                    <tfoot><tr>
                        <th scope="row" colSpan={4}>Totals</th>
                        <td className="text-right" data-waste-base-total>{formatGBP(report.baseMaterialTotal)}</td>
                        <td />
                        <td className="text-right" data-waste-allowance-total>{formatGBP(report.wasteAllowanceTotal)}</td>
                    </tr></tfoot>
                </table>
            </div>
            {pending.length > 0 && (
                <div role="status" className="mt-3" data-waste-not-applied>
                    <p>These lines&apos; saved rates do not yet match their build-up with waste. Open the resources and Apply rate to price it:</p>
                    <ul className="list-disc pl-5">
                        {pending.map(line => <li key={line.lineId}>{line.lineDescription || "Untitled line"}: saved {formatGBP(line.lineRate)}, build-up {formatGBP(line.builtUpRate)} per unit</li>)}
                    </ul>
                </div>
            )}
        </section>
    );
}
