"use client";
// TEST ONLY: every server operation refuses; this is a disclosure/layout check.
import ReviewSendClient, { type ReviewServer } from "@/app/dashboard/projects/proposal/review-send-client";
import type { ReviewContext } from "@/lib/proposal-review";
export default function ReviewHost({ context }: { context: ReviewContext }) {
    const refuse = async () => { throw new Error("This offline layout fixture refuses server operations."); };
    const server: ReviewServer = { save: refuse, ask: refuse, publish: refuse, retry: refuse, upload: refuse, loadPublication: refuse };
    return <ReviewSendClient key={context.project.id} context={context} caseStudies={[]} lockReason={null} estimateIssue={null} publications={[]} server={server} now="2026-12-11T00:00:00.000Z" />;
}
