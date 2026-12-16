import type { ComponentProps } from "react";
import { representativeInput } from "@/lib/__fixtures__/proposal";
import { summarisePrice, formatGBP } from "@/lib/simple-estimate";
import { roundMoney } from "@/lib/financial";
import { pricingExperienceSource } from "@/lib/pricing-experience";
import type { Estimate, EstimateLine } from "@/app/dashboard/projects/costs/types";
import EstimateClient from "@/app/dashboard/projects/costs/estimate-client";

export type EstimateLayoutScenario = "domestic" | "commercial";

const DEFAULT_PCTS = {
    prelims_pct: 10,
    overhead_pct: 10,
    risk_pct: 5,
    profit_pct: 15,
    discount_pct: 0,
    discount_reason: "",
} as const;

function requireCanonicalScope(scope: string | null | undefined): string {
    if (typeof scope !== "string" || scope.trim().length === 0) {
        throw new Error(
            "estimate-layout fixture requires representativeInput project.scope_text to be a non-empty string",
        );
    }
    return scope;
}

/** Matches D164/D167 synthetic BoQ robustness workbooks: 12 lines or 55 lines in 16 sections. */
function syntheticLines(scenario: EstimateLayoutScenario): EstimateLine[] {
    const estimateId = `fixture-estimate-${scenario}`;
    const unitCycle = ["m2", "m²", "nr", "no"] as const;
    const lines: EstimateLine[] = [];
    let next = 0;
    if (scenario === "domestic") {
        const section = "Domestic bill";
        for (let line = 0; line < 12; line++) {
            next += 1;
            lines.push(lineRow(estimateId, next, section, `Synthetic domestic activity ${next}`, unitCycle[(next - 1) % 4]));
        }
        return lines;
    }
    for (let tab = 0; tab < 16; tab++) {
        const section = `Visible ${String(tab + 1).padStart(2, "0")}`;
        const count = tab < 7 ? 4 : 3;
        for (let line = 0; line < count; line++) {
            next += 1;
            lines.push(lineRow(estimateId, next, section, `Synthetic commercial activity ${next}`, unitCycle[(next - 1) % 4]));
        }
    }
    return lines;
}

function lineRow(
    estimateId: string,
    index: number,
    trade_section: string,
    description: string,
    unit: string,
): EstimateLine {
    const quantity = 2;
    const unit_rate = 3.5;
    const line_total = roundMoney(quantity * unit_rate);
    return {
        id: `fixture-line-${index}`,
        estimate_id: estimateId,
        description,
        quantity,
        unit,
        unit_rate,
        line_total,
        trade_section,
        line_type: "general",
        pricing_mode: "simple",
        estimate_line_components: [],
    };
}

export type EstimateLayoutFixture = {
    scenario: EstimateLayoutScenario;
    estimates: Estimate[];
    project: ComponentProps<typeof EstimateClient>["project"];
    meta: {
        lineCount: number;
        sectionCount: number;
        lineUnitTotal: number;
        directTotal: number;
        contractSum: number;
        contractSumLabel: string;
        vatInclusiveLabel: string;
    };
};

export function buildEstimateLayoutFixture(scenario: EstimateLayoutScenario, options: { largeMoney?: boolean } = {}): EstimateLayoutFixture {
    const rep = representativeInput();
    const canonicalScope = requireCanonicalScope(rep.project.scope_text);
    const briefScopeLead = canonicalScope.split("\n")[0] ?? canonicalScope;
    const projectId = `fixture-project-${scenario}`;
    const estimateId = `fixture-estimate-${scenario}`;
    const lines = syntheticLines(scenario);
    if (options.largeMoney) {
        lines[0].unit_rate = 12_345_678.9;
        lines[0].line_total = roundMoney(lines[0].quantity * lines[0].unit_rate);
    }
    const directTotal = roundMoney(lines.reduce((sum, line) => sum + line.line_total, 0));
    const estimate: Estimate = {
        id: estimateId,
        project_id: projectId,
        version_name: "Estimate v1",
        ...DEFAULT_PCTS,
        total_cost: directTotal,
        is_active: true,
        estimate_lines: lines,
    };
    const summary = summarisePrice(estimate, lines);
    const experience = pricingExperienceSource(
        `fixture-estimate-layout-${scenario}`,
        rep.profile.case_studies as unknown[] | null,
        rep.project.selected_case_study_ids as string[] | null,
        undefined,
    );
    const sections = new Set(lines.map((line) => line.trade_section));
    return {
        scenario,
        estimates: [estimate],
        project: {
            id: projectId,
            name: scenario === "domestic" ? "TEST DATA — synthetic domestic bathroom" : "TEST DATA — synthetic commercial fit-out",
            client_name: "TEST DATA — Synthetic client",
            brief_scope: briefScopeLead,
            brief_trade_sections: [...sections],
            payment_schedule: rep.project.payment_schedule ?? null,
            proposal_introduction: rep.project.proposal_introduction ?? null,
            is_vat_reverse_charge: false,
            programme_duration: null,
            experience,
            full_scope: { scope_text: canonicalScope, brief_scope: briefScopeLead },
            scope_notes: {
                exclusions_text: rep.project.exclusions_text ?? null,
                clarifications_text: rep.project.clarifications_text ?? null,
                contract_exclusions: null,
                contract_clarifications: null,
            },
        },
        meta: {
            lineCount: lines.length,
            sectionCount: sections.size,
            lineUnitTotal: 7,
            directTotal,
            contractSum: summary.contractSum,
            contractSumLabel: formatGBP(summary.contractSum),
            vatInclusiveLabel: formatGBP(summary.totalIncVat),
        },
    };
}