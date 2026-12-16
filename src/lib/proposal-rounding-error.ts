/** Only these estimate-rounding failures may cross the preview/send boundary. */
export type ProposalRoundingIssue = "gap" | "sign";
export function proposalRoundingMessage(issue: unknown): string | null {
    if (issue === "gap") return "Rounding gap exceeds tolerance. Review the estimate before sending.";
    if (issue === "sign") return "Rounding would reverse a priced item's sign. Review the estimate before sending.";
    return null;
}
export class ProposalRoundingError extends Error {
    constructor(readonly code: ProposalRoundingIssue) {
        super(code === "gap" ? "Contract sum tie-out gap exceeds the rounding tolerance. Review the estimate before sending." : proposalRoundingMessage(code) ?? "The proposal could not be built.");
    }
}
export function proposalRoundingIssue(error: unknown): ProposalRoundingIssue | null {
    if (!(error instanceof ProposalRoundingError)) return null;
    return error.code === "gap" || error.code === "sign" ? error.code : null;
}
