// TEST ONLY: existing fail-closed fixture installer, no real proposal token.
import { notFound } from "next/navigation";
import ProposalDocumentView from "@/components/proposal/proposal-document-view";
import PublicPdfButton from "@/app/proposal/[token]/public-pdf-button";
import { representativeInput } from "@/lib/__fixtures__/proposal";
import { buildProposalPublicationSnapshot } from "@/lib/proposal-publication";
import { buildProposalDocument, documentImageUrls } from "@/lib/proposal-document";
export const dynamic = "force-dynamic";
export default async function ClientDocumentFixture({ searchParams }: { searchParams: Promise<{ scenario?: string }> }) {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    const { scenario } = await searchParams;
    if (scenario !== "domestic" && scenario !== "commercial") notFound();
    const commercial = scenario === "commercial";
    const input = representativeInput();
    input.sentAt = "2027-01-04T09:00:00.000Z";
    input.project = { ...input.project,
        name: commercial ? "TEST DATA commercial fit-out" : "TEST DATA domestic extension",
        client_name: "TEST DATA client", client_address: "TEST DATA address", site_address: "TEST DATA site",
        project_type: commercial ? "Commercial fit-out" : "Domestic extension", start_date: "2027-01-04",
        scope_text: "TEST DATA: carry out the synthetic work listed in this proposal.",
        exclusions_text: "TEST DATA: work outside the listed scope", clarifications_text: "TEST DATA: access agreed before work starts",
        site_photos: [], selected_case_study_ids: [],
        programme_phases: Array.from({ length: commercial ? 16 : 6 }, (_, i) => ({ name: `TEST DATA Stage ${i + 1}`, calculatedDays: 5, manualDays: 5, manhours: 40, startOffset: i * 7 })),
    };
    input.profile = { company_name: "TEST DATA contractor", capability_statement: "TEST DATA synthetic contractor, no real company.", pdf_theme: "navy" };
    input.estimate = { ...input.estimate, prelims_pct: 0, overhead_pct: 10, risk_pct: 0, profit_pct: 15, discount_pct: 0,
        estimate_lines: Array.from({ length: commercial ? 55 : 12 }, (_, i) => ({ id: `synthetic-line-${i}`, trade_section: `TEST DATA Section ${1 + i % (commercial ? 16 : 3)}`, description: `TEST DATA item ${i + 1}`, quantity: 1, unit: "item", line_total: 7 })),
    };
    const snapshot = buildProposalPublicationSnapshot(input);
    const doc = buildProposalDocument(snapshot);
    if (documentImageUrls(doc).length) throw new Error("This offline fixture must not load images.");
    return <main className="bg-stone-100 p-3 sm:p-8">
        <p>TEST DATA — real client document and PDF from a synthetic snapshot. No token resolution, viewed-status write, response, account, email or database.</p>
        <ProposalDocumentView doc={doc}>
            <h2 id="doc-response" className="text-xl font-semibold">Response not tested</h2>
            <p>No client response control is mounted in this offline fixture.</p>
            <PublicPdfButton snapshot={snapshot} />
        </ProposalDocumentView>
    </main>;
}
