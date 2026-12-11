"use client";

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

const memoryStorage = (): Storage => {
    const values = new Map<string, string>();
    return {
        get length() { return values.size; },
        clear: () => values.clear(),
        key: (index: number) => [...values.keys()][index] ?? null,
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { values.set(String(key), String(value)); },
        removeItem: (key: string) => { values.delete(key); },
    };
};
if (typeof window !== "undefined") {
    Object.defineProperty(window, "localStorage", { value: memoryStorage() });
    Object.defineProperty(window, "sessionStorage", { value: memoryStorage() });
}

export default function EstimateLayoutHost({ scenario }: { scenario: EstimateLayoutScenario }) {
    const built = useMemo(() => buildEstimateLayoutFixture(scenario), [scenario]);
    const callsRef = useRef<string[]>([]);
    const captureRef = useRef<EstimateLayoutCaptureWindow>({
        scenario,
        meta: built.meta,
        simpleServerCalls: callsRef.current,
    });

    const server = useMemo((): EstimatingServer => {
        const refuse = (name: string) => async () => {
            callsRef.current.push(name);
            return { ok: false as const, success: false as const, error: "Import fixture: price saves are outside this offline capture." };
        };
        return {
            saveLine: refuse("saveLine"),
            updateLine: refuse("updateLine"),
            deleteLine: refuse("deleteLine"),
            saveAdjustments: refuse("saveAdjustments"),
        } as unknown as EstimatingServer;
    }, []);

    useEffect(() => {
        callsRef.current = [];
        captureRef.current = { scenario, meta: built.meta, simpleServerCalls: callsRef.current };
        window.__estimateLayoutCapture = captureRef.current;
        (window as unknown as { __buildUpLocal: { answer: (n: string) => Promise<never> } }).__buildUpLocal = {
            async answer(name: string) { throw new Error(`Import fixture does not answer ${name}`); },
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
                        loadAdvancedData={async () => ({
                            ok: true,
                            data: { orgId: "fixture-org", costLibrary: [], rateBuildups: [], labourRates: [], preferredTrades: [] },
                        })}
                    />
                </div>
            </DashboardRouteShell>
        </ThemeProvider>
    );
}