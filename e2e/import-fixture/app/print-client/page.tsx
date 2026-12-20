// TEST ONLY: real frozen client reader, synthetic document, no token GET/write.
import { notFound } from "next/navigation";
import ProposalDocumentReader from "@/components/proposal/proposal-document-reader";
import { representativeInput } from "@/lib/__fixtures__/proposal";
import { buildProposalPublicationSnapshot } from "@/lib/proposal-publication";
import { buildProposalDocument } from "@/lib/proposal-document";
export default function Page() {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") notFound();
    const doc = buildProposalDocument(buildProposalPublicationSnapshot(representativeInput()));
    return <main><p>TEST DATA — client reader only; no account or token.</p><ProposalDocumentReader doc={doc} /></main>;
}
