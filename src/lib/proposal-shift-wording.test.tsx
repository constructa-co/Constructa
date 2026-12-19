import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ProposalDocumentView from "@/components/proposal/proposal-document-view";
import { minimalInput } from "./__fixtures__/proposal";
import { buildProposalDocument, type ProposalDocument } from "./proposal-document";
import { buildProposalPublicationSnapshot, type ProposalPublicationSnapshot } from "./proposal-publication";
import { renderProposalBrochure } from "./pdf/proposal-brochure";

function pdfText(doc: ProposalDocument) {
    const pdf = renderProposalBrochure(doc, new Map()).doc;
    const pages = (pdf.internal as unknown as { pages: string[][] }).pages;
    return pages.flatMap(page => (page ?? []).flatMap(operation => [...operation.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map(match => match[1].replace(/\\([()\\])/g, "$1")))).join("\n");
}
function sample(count: number) {
    const snapshot = buildProposalPublicationSnapshot(minimalInput());
    snapshot.commercial.fee_items = Array.from({ length: count }, (_, i) => ({ id: `synthetic-${i}`, trade_section: "Work", description: `Unique synthetic work ${i + 1}`, quantity: i === 0 ? 1 : i === 1 ? 0.5 : i + 1, unit: "shift", amount_ex_vat: 100 + i }));
    return snapshot;
}
function outputs(snapshot: ProposalPublicationSnapshot) {
    const doc = buildProposalDocument(snapshot);
    return { doc, html: renderToStaticMarkup(createElement(ProposalDocumentView, { doc })), pdf: pdfText(doc) };
}
for (const count of [12, 55]) describe(`${count} synthetic client rows shift wording`, () => {
    it("uses singular and plural in newly prepared proposal and actual PDF text", () => {
        const snapshot = sample(count), before = JSON.stringify(snapshot);
        const { doc, html, pdf } = outputs(snapshot);
        const items = doc.sections.flatMap(section => section.blocks.flatMap(block => block.type === "price" ? block.groups.flatMap(group => group.items) : []));
        expect(items.find(item => item.description === "Unique synthetic work 1")?.quantity).toBe("1 shift");
        expect(html).toMatch(/>1 shift</);
        expect(pdf.split("\n")).toContain("1 shift");
        for (const text of [html, pdf]) {
            expect(text).toContain("1 shift");
            expect(text).toContain("0.5 shifts");
            expect(text).toContain(`${count} shifts`);
        }
        expect(JSON.stringify(snapshot)).toBe(before);
    });
    it.each([1, 2, 3, 4, 5, 6, 7, 8, 9] as const)("keeps issued presentation %i wording frozen", version => {
        const snapshot = sample(count); snapshot.document_presentation_version = version;
        const before = JSON.stringify(snapshot), { html, pdf } = outputs(snapshot);
        for (const text of [html, pdf]) {
            expect(text).toContain("1 shift");
            expect(text).toContain(`${count} shift`);
            expect(text).not.toContain(`${count} shifts`);
        }
        expect(JSON.stringify(snapshot)).toBe(before);
    });
    it("changes only shift wording and the declared presentation, not any document figures or dates", () => {
        const current = sample(count), issued = structuredClone(current); issued.document_presentation_version = 9;
        const next = outputs(current), old = outputs(issued);
        const normalize = (text: string) => text.replace(/shifts/g, "shift");
        expect(normalize(next.html)).toBe(old.html);
        expect(normalize(next.pdf)).toBe(old.pdf);
        expect({ ...next.doc, presentationVersion: old.doc.presentationVersion, sections: JSON.parse(normalize(JSON.stringify(next.doc.sections))) }).toEqual(old.doc);
    });
});
