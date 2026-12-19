import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import ProposalDocumentView from "@/components/proposal/proposal-document-view";
import { minimalInput } from "./__fixtures__/proposal";
import { buildProposalDocument, documentImageUrls, type ProposalDocument } from "./proposal-document";
import { renderProposalBrochure, type ImageMap } from "./pdf/proposal-brochure";
import {
    buildProposalPublicationSnapshot,
    clientItemReference,
    hashProposalContent,
    PROPOSAL_ESTIMATE_SELECT,
    proposalEstimateFromRow,
    type BuildProposalPublicationInput,
    type ProposalPublicationEstimateInput,
    type ProposalPublicationSnapshot,
} from "./proposal-publication";

/**
 * A client's own bill, imported and priced: two measured items and the
 * client's contingency carried as a provisional sum, each with the client's
 * item reference as the bill wrote it.
 */
function clientBill(overrides: Partial<ProposalPublicationEstimateInput> = {}): BuildProposalPublicationInput {
    const base = minimalInput();
    return {
        ...base,
        estimate: {
            ...base.estimate,
            overhead_pct: 10,
            profit_pct: 15,
            is_client_boq: true,
            estimate_lines: [
                { id: "l1", trade_section: "Groundworks", description: "Excavate and cart away", quantity: 125, unit: "m3", line_total: 10_000, line_type: "general", client_ref: " 1.1 " },
                { id: "l2", trade_section: "Groundworks", description: "Hardcore bed 150mm", quantity: 80, unit: "m2", line_total: 2_000, line_type: "general", client_ref: "1.2" },
                { id: "l3", trade_section: "Groundworks", description: "Contingency", quantity: 1, unit: "item", line_total: 5_000, line_type: "provisional_sum", client_ref: "1.3" },
            ],
            ...overrides,
        },
    };
}

/** A copy without the client reference. */
function dropRef<T extends { client_ref?: unknown }>(value: T): T {
    const copy = { ...value };
    delete copy.client_ref;
    return copy;
}

const withoutRefs = (input: BuildProposalPublicationInput): BuildProposalPublicationInput => ({
    ...input,
    estimate: { ...input.estimate, estimate_lines: input.estimate.estimate_lines.map(dropRef) },
});

const issuedAt = (snapshot: ProposalPublicationSnapshot, version: ProposalPublicationSnapshot["document_presentation_version"]) =>
    ({ ...snapshot, document_presentation_version: version });

function priceItems(doc: ProposalDocument) {
    const block = doc.sections.find((section) => section.id === "price")!.blocks.find((candidate) => candidate.type === "price");
    if (!block || block.type !== "price") throw Error("Expected a price block");
    return block.groups.map((group) => ({ title: group.title, items: group.items }));
}

function stubImages(doc: ProposalDocument): ImageMap {
    const data = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    return new Map(documentImageUrls(doc).map((url) => [url, { data, format: "PNG" as const, width: 1200, height: 900 }]));
}

/** Every string the PDF draws, in order. */
function pdfStrings(doc: ProposalDocument): string {
    const result = renderProposalBrochure(doc, stubImages(doc));
    const drawn: string[] = [];
    const internal = result.doc.internal as unknown as { pages: Array<string[] | undefined> };
    internal.pages.forEach((page) => (page ?? []).forEach((operation) => {
        for (const match of String(operation).matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) drawn.push(match[1].replace(/\\([()\\])/g, "$1"));
    }));
    return drawn.join("\n");
}

describe("a proposal priced from the client's own bill keeps the client's item references", () => {
    it("publishes each line's client reference, trimmed, without changing a single figure", () => {
        const snapshot = buildProposalPublicationSnapshot(clientBill());
        expect(snapshot.document_presentation_version).toBe(10);
        expect(snapshot.commercial.fee_items.map((item) => [item.client_ref, item.description, item.amount_ex_vat, item.line_type])).toEqual([
            ["1.1", "Excavate and cart away", 12_650, undefined],
            ["1.2", "Hardcore bed 150mm", 2_530, undefined],
            ["1.3", "Contingency", 5_000, "provisional_sum"],
        ]);
        // The same bill with no references prices to the same pence, line by line.
        const plain = buildProposalPublicationSnapshot(withoutRefs(clientBill()));
        expect(snapshot.commercial.contract_sum_ex_vat).toBe(plain.commercial.contract_sum_ex_vat);
        expect(snapshot.commercial.contract_sum_ex_vat).toBe(20_180);
        expect(snapshot.commercial.fee_items.map(dropRef)).toEqual(plain.commercial.fee_items);
    });

    it("gives no reference to a contractor's own estimate, nor to the preliminaries the proposal adds", () => {
        const ordinary = buildProposalPublicationSnapshot(clientBill({ is_client_boq: false }));
        expect(ordinary.commercial.fee_items.some((item) => "client_ref" in item)).toBe(false);
        const unknown = buildProposalPublicationSnapshot(clientBill({ is_client_boq: undefined }));
        expect(unknown.commercial.fee_items.some((item) => "client_ref" in item)).toBe(false);

        const withPrelims = buildProposalPublicationSnapshot(clientBill({ prelims_pct: 10 }));
        const prelims = withPrelims.commercial.fee_items.find((item) => item.trade_section === "Preliminaries")!;
        expect(prelims.description).toBe("Project preliminaries");
        expect("client_ref" in prelims).toBe(false);
    });

    it.each([
        ["", null],
        ["   ", null],
        [null, null],
        [undefined, null],
        [12, null],
        ["A".repeat(51), null],
        ["A".repeat(50), "A".repeat(50)],
        ["  B/2.3 (a) ", "B/2.3 (a)"],
    ])("reads client reference %j as %j", (value, expected) => {
        expect(clientItemReference({ is_client_boq: true }, value)).toBe(expected);
        expect(clientItemReference({ is_client_boq: false }, value)).toBeNull();
    });

    it("shows the reference before each line's description, provisional sums included, from presentation 7", () => {
        const doc = buildProposalDocument(buildProposalPublicationSnapshot(clientBill()));
        expect(doc.presentationVersion).toBe(10);
        expect(priceItems(doc)).toEqual([
            { title: "Groundworks", items: [
                { reference: "1.1", description: "Excavate and cart away", quantity: "125 m3", amount: "£12,650.00", rate: "All-in rate £101.20 per m3" },
                { reference: "1.2", description: "Hardcore bed 150mm", quantity: "80 m2", amount: "£2,530.00", rate: "All-in rate £31.625 per m2" },
            ] },
            { title: "Provisional sums", items: [{ reference: "1.3", description: "Contingency", quantity: "", amount: "£5,000.00", rate: "All-in rate £5,000.00 per item" }] },
        ]);
    });

    it("re-exports a proposal issued before presentation 7 exactly as it was sent", () => {
        const current = buildProposalPublicationSnapshot(clientBill());
        const plain = buildProposalPublicationSnapshot(withoutRefs(clientBill()));
        for (const version of [6, 5, undefined] as const) {
            const issued = buildProposalDocument(issuedAt(current, version));
            expect(priceItems(issued)).toEqual(priceItems(buildProposalDocument(issuedAt(plain, version))));
            expect(priceItems(issued).flatMap((group) => group.items).some((item) => "reference" in item)).toBe(false);
        }
    });

    it("draws the reference on the client portal and the contractor's preview", () => {
        const html = renderToStaticMarkup(createElement(ProposalDocumentView, { doc: buildProposalDocument(buildProposalPublicationSnapshot(clientBill())) }));
        const refs = [...html.matchAll(/<span[^>]*data-doc-item-ref[^>]*>([^<]*)<\/span>([^<]*)/g)].map((match) => [match[1], match[2].trim()]);
        expect(refs).toEqual([["1.1", "Excavate and cart away"], ["1.2", "Hardcore bed 150mm"], ["1.3", "Contingency"]]);
        // The line's own text keeps a space between reference and description, so a copied line or a
        // screen reader gives "1.1 Excavate…", not "1.1Excavate…" (D144 browser check of 72529c15).
        const lineText = [...html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)]
            .map((match) => match[1].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&"))
            .filter((line) => /^1\.\d/.test(line));
        expect(lineText).toEqual([
            "1.1 Excavate and cart away125 m3All-in rate £101.20 per m3£12,650.00",
            "1.2 Hardcore bed 150mm80 m2All-in rate £31.625 per m2£2,530.00",
            "1.3 ContingencyAll-in rate £5,000.00 per item£5,000.00",
        ]);

        const older = renderToStaticMarkup(createElement(ProposalDocumentView, {
            doc: buildProposalDocument(issuedAt(buildProposalPublicationSnapshot(clientBill()), 6)),
        }));
        expect(older).not.toContain("data-doc-item-ref");
        expect(older).toContain("Excavate and cart away");
    });

    it("prints the reference at the start of each price line in the PDF", () => {
        const printed = pdfStrings(buildProposalDocument(buildProposalPublicationSnapshot(clientBill())));
        expect(printed).toContain("1.1  Excavate and cart away");
        expect(printed).toContain("1.2  Hardcore bed 150mm");
        expect(printed).toContain("1.3  Contingency");

        const older = pdfStrings(buildProposalDocument(issuedAt(buildProposalPublicationSnapshot(clientBill()), 6)));
        expect(older).toContain("Excavate and cart away");
        expect(older).not.toContain("1.1  Excavate");
    });

    it("counts the references in the content fingerprint the contractor checks before sending", async () => {
        const reviewed = buildProposalPublicationSnapshot(clientBill());
        const sent = buildProposalPublicationSnapshot({ ...clientBill(), publicationId: "99999999-9999-4999-8999-999999999999", sentAt: "2026-12-01T10:00:00.000Z" });
        expect(await hashProposalContent(sent)).toBe(await hashProposalContent(reviewed));
        expect(await hashProposalContent(buildProposalPublicationSnapshot(withoutRefs(clientBill())))).not.toBe(await hashProposalContent(reviewed));
    });
});

describe("the proposal's estimate read", () => {
    it("asks for whole lines, so a database without the client-bill columns still loads", () => {
        expect(PROPOSAL_ESTIMATE_SELECT).toBe("*, estimate_lines(*)");
        expect(PROPOSAL_ESTIMATE_SELECT).not.toContain("client_ref");
    });

    it("keeps only what a proposal publishes from each line", () => {
        const estimate = proposalEstimateFromRow({
            id: "e1", project_id: "job", is_active: true, is_client_boq: true, overhead_pct: 10,
            estimate_lines: [{
                id: "l1", estimate_id: "e1", trade_section: "Groundworks", description: "Excavate", quantity: 125, unit: "m3",
                unit_rate: 80, line_total: 10_000, line_type: "general", pricing_mode: "buildup", client_ref: "1.1",
                estimate_line_components: [{ id: "c1", unit_rate: 55 }],
            }],
        });
        expect(estimate).toMatchObject({ id: "e1", project_id: "job", is_active: true, is_client_boq: true, overhead_pct: 10 });
        expect(estimate.estimate_lines).toEqual([{
            id: "l1", trade_section: "Groundworks", description: "Excavate", quantity: 125, unit: "m3", line_total: 10_000, line_type: "general", client_ref: "1.1",
        }]);
    });

    it("leaves out a column the database does not have, and reads no lines as none", () => {
        const older = proposalEstimateFromRow({ id: "e1", estimate_lines: [{ id: "l1", description: "Gate", line_total: 480 }] });
        expect(older.estimate_lines).toEqual([{ id: "l1", description: "Gate", line_total: 480 }]);
        expect(proposalEstimateFromRow({ id: "e2" }).estimate_lines).toEqual([]);
        expect(proposalEstimateFromRow({ id: "e3", estimate_lines: null }).estimate_lines).toEqual([]);
    });
});
