import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { representativeInput } from "@/lib/__fixtures__/proposal";
import type { ReviewContext } from "@/lib/proposal-review";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("./actions", () => ({ getProposalPublicationAction: vi.fn(), publishProposalAction: vi.fn(), retryProposalDeliveryAction: vi.fn(), saveProposalDraftAction: vi.fn(), suggestProposalWordingAction: vi.fn(), uploadPhotoAction: vi.fn() }));
import ReviewSendClient from "./review-send-client";
function view(count: number, locked = false) {
    const input = representativeInput(); const context: ReviewContext = { project: input.project, profile: input.profile, estimate: { ...input.estimate, estimate_lines: Array.from({ length: count }, (_, i) => ({ ...input.estimate.estimate_lines[0], id: `line-${i}`, description: `Synthetic work ${i + 1}` })) }, nextVersion: 1 };
    return renderToStaticMarkup(createElement(ReviewSendClient, { context, caseStudies: [], lockReason: locked ? "Read-only test" : null, estimateIssue: null, publications: [], now: "2026-12-15T00:00:00.000Z" }));
}
describe("early access to the existing proposal draft save", () => {
    for (const count of [12, 55]) it(`${count} lines: one save control precedes readiness and targets the same draft form`, () => {
        const html = view(count); const button = html.match(/<button[^>]*data-save-draft[^>]*>/g) ?? [];
        expect(button).toHaveLength(1); expect(html.indexOf("data-save-draft")).toBeLessThan(html.indexOf("data-readiness="));
        const form = html.match(/<form[^>]*id="([^"]+)"/); expect(form).not.toBeNull();
        expect(button[0]).toContain(`form="${form![1]}"`); expect(button[0]).toContain('type="submit"');
    });
    it("does not add a save control to a read-only proposal", () => { expect(view(12, true)).not.toContain("data-save-draft"); });
});

it.each([12,55])("%i lines: compact draft action bar is separate from the title and contains the sole submit",count=>{
    const html=view(count);
    expect(html.match(/data-proposal-draft-save-bar/g)).toHaveLength(1);
    expect(html.indexOf("</header>")).toBeLessThan(html.indexOf("data-proposal-draft-save-bar"));
    expect(html.indexOf("data-proposal-draft-save-bar")).toBeLessThan(html.indexOf("data-save-draft"));
    expect(html.match(/data-save-draft/g)).toHaveLength(1);
});
