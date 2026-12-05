import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import ProposalDocumentView from "./proposal-document-view";
import { representativeInput } from "@/lib/__fixtures__/proposal";
import { buildProposalDocument, clarificationPrintItems } from "@/lib/proposal-document";
import { buildProposalPublicationSnapshot } from "@/lib/proposal-publication";

function clarificationListItems(html: string): string[] {
    const list = html.match(/<ol[^>]*data-doc-clarifications[^>]*>([\s\S]*?)<\/ol>/);
    expect(list).toBeTruthy();
    return [...list![1].matchAll(/<span class="min-w-0">([^<]*)<\/span>/g)].map((match) => match[1]);
}

describe("ProposalDocumentView clarifications numbering", () => {
    it("renders stripped qualification lines in an ordered list without typed ordinals in item text", () => {
        const input = structuredClone(representativeInput());
        input.project.clarifications_text = "1. Assume sound joists\n2) Water off one day\n3- Client supplies tiles";
        const snapshot = buildProposalPublicationSnapshot(input);
        expect(clarificationPrintItems(snapshot.content.clarifications)).toEqual([
            "Assume sound joists",
            "Water off one day",
            "Client supplies tiles",
        ]);

        const doc = buildProposalDocument(snapshot, { snapshotHash: "ab".repeat(32) });
        const html = renderToStaticMarkup(createElement(ProposalDocumentView, { doc }));
        expect(html).toContain("data-doc-clarifications");
        expect(html).toContain('class="list-decimal');

        const items = clarificationListItems(html);
        expect(items).toEqual([
            "Assume sound joists",
            "Water off one day",
            "Client supplies tiles",
        ]);
        for (const item of items) {
            expect(item).not.toMatch(/^\s*\d+[\.\)\-]/);
        }
    });
});