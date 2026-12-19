"use client";

import { roundingInput } from "@/lib/__fixtures__/proposal-rounding";
import basisCases from "./basis-cases.json";
import { useEffect, useMemo, useRef } from "react";
import { Toaster } from "sonner";
import { ThemeProvider } from "@/lib/theme-context";
import DashboardRouteShell from "@/components/dashboard-route-shell";
import ProjectNavBar from "@/components/project-navbar";
import EstimateClient from "@/app/dashboard/projects/costs/estimate-client";
import type { EstimatingServer } from "@/lib/simple-estimate";
import { buildEstimateLayoutFixture, type EstimateLayoutScenario } from "./fixture-data";

export type EstimateLayoutCaptureWindow = {
    scenario: EstimateLayoutScenario;
    meta: ReturnType<typeof buildEstimateLayoutFixture>["meta"];
    simpleServerCalls: string[];
};

declare global {
    interface Window {
        __estimateLayoutCapture?: EstimateLayoutCaptureWindow;
    }
}

const REFUSE_ERROR = "Import fixture: price saves are outside this offline capture.";
const ADVANCED_REFUSE = "Import fixture: advanced estimating data is outside this offline capture.";

export default function EstimateLayoutHost({ scenario, largeMoney = false, activityContext = false, basis = false, longDescription = false, sellingRefusal, sellingEdit = false }: { scenario: EstimateLayoutScenario; largeMoney?: boolean; activityContext?: boolean; basis?: boolean; longDescription?: boolean; sellingRefusal?: "gap" | "sign"; sellingEdit?: boolean }) {
    const built = useMemo(() => {
        const fixture = buildEstimateLayoutFixture(scenario, { largeMoney });
        if (basis) {
            const saved = JSON.parse(JSON.stringify(basisCases[scenario].saved));
            fixture.estimates = [saved.estimate]; fixture.project = saved.project;
            if (longDescription) fixture.estimates[0].estimate_lines[0].description += " — long synthetic description for phone wrapping with surface preparation, protection and careful finishing around existing fittings";
        }
        if (sellingRefusal) {
            const unsafe = roundingInput(scenario === "commercial" ? 55 : 12, sellingRefusal).estimate;
            const old = fixture.estimates[0];
            fixture.estimates = [{ ...old, ...unsafe, estimate_lines: unsafe.estimate_lines.map((line,index)=>({ ...old.estimate_lines[index], ...line })) } as typeof old];
        }
        if (sellingEdit) fixture.estimates = fixture.estimates.map(estimate=>({ ...estimate, is_client_boq: false, estimate_lines: estimate.estimate_lines.map(line=>({ ...line, pricing_mode: "simple", estimate_line_components: [] })) }));
        if (activityContext) for (const estimate of fixture.estimates) {
            estimate.estimate_lines.slice(0, 2).forEach(line => { line.description = "Repeated synthetic work"; });
        }
        return fixture;
    }, [scenario, largeMoney, activityContext, basis, longDescription, sellingRefusal, sellingEdit]);
    const callsRef = useRef<string[]>([]);

    const server = useMemo((): EstimatingServer => ({
        saveLine: async () => {
            callsRef.current.push("saveLine");
            return { ok: false, error: REFUSE_ERROR };
        },
        updateLine: async () => {
            callsRef.current.push("updateLine");
            return { ok: false, error: REFUSE_ERROR };
        },
        deleteLine: async () => {
            callsRef.current.push("deleteLine");
            return { ok: false, error: REFUSE_ERROR };
        },
        saveAdjustments: async () => {
            callsRef.current.push("saveAdjustments");
            return { ok: false, error: REFUSE_ERROR };
        },
    }), []);

    useEffect(() => {
        window.__estimateLayoutCapture = {
            scenario,
            meta: built.meta,
            simpleServerCalls: callsRef.current,
        };
    }, [scenario, built.meta]);

    return (
        <ThemeProvider initialTheme="system-c">
            <Toaster richColors position="bottom-right" />
            <DashboardRouteShell header={<ProjectNavBar projectId={built.project.id} projectName={built.project.name} activeTab="estimating" />}>
                <div className="p-4 sm:p-6 max-w-[120rem] mx-auto" data-estimate-layout-fixture>
                    <p className="text-sm text-slate-400 mb-4">
                        OFFLINE IMPORT FIXTURE — actual EstimateClient on current main logic. Synthetic saved lines only; all saves refused. No account, provider or database.
                    </p>
                    <EstimateClient
                        key={built.project.id}
                        estimates={built.estimates}
                        project={built.project}
                        server={server}
                        pricingAssistantEnabled={false}
                        pricingAssistantOffReason="not_approved"
                        loadAdvancedData={async () => activityContext
                            ? { ok: true, data: { orgId: "synthetic-activity-org", costLibrary: [], rateBuildups: [], labourRates: [], preferredTrades: [] } }
                            : { ok: false, error: ADVANCED_REFUSE }}
                    />
                </div>
            </DashboardRouteShell>
        </ThemeProvider>
    );
}