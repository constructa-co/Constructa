import { computeContractSum, roundMoney } from "./financial";
import { vatFor } from "./proposal-review";
import { formatGBP, type BoQExportProject } from "./client-boq-pricing";
import type { Estimate } from "@/app/dashboard/projects/costs/types";

const REVERSE_CHARGE_NOTE =
    "The VAT domestic reverse charge applies to these works. The customer accounts for the VAT to HMRC.";

/** Client-facing summary: contract sum and VAT only (no margin rows). */
export function clientBoQSummaryRows(estimate: Estimate, project?: BoQExportProject): [string, string][] {
    const contractSum = roundMoney(computeContractSum(estimate, estimate.estimate_lines).contractSum);
    const { vatRate, vatTreatment } = vatFor(project ?? {});
    const vat = roundMoney((contractSum * vatRate) / 100);

    const rows: [string, string][] = [["CONTRACT SUM (exc. VAT)", formatGBP(contractSum)]];
    if (vatRate > 0) {
        rows.push([`VAT (${vatRate}%)`, formatGBP(vat)]);
        rows.push(["TOTAL inc. VAT", formatGBP(roundMoney(contractSum + vat))]);
    } else {
        rows.push([
            vatTreatment === "domestic_reverse_charge" ? REVERSE_CHARGE_NOTE : "No VAT is charged.",
            "",
        ]);
    }
    return rows;
}

