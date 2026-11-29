import { MARKUP_METHOD_NOTE } from "@/lib/financial";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import ProposalDocumentView from "@/components/proposal/proposal-document-view";
import { minimalInput, representativeInput, stressInput } from "./__fixtures__/proposal";
import { formatPlanDate } from "./programme-plan";
import { programmeBasisNote } from "./relative-programme";
import { renderProposalBrochure, type ImageMap } from "./pdf/proposal-brochure";
import {
    buildProposalDocument,
    CLARIFICATIONS_AND_QUALIFICATIONS_HEADING,
    clarificationPrintItems,
    documentImageUrls,
    listItems,
    paymentRows,
    proposalReference,
    publicationClientDisplayName,
    textBlocks,
    vatLines,
    vatNote,
    type DocBlock,
    type ProposalDocument,
} from "./proposal-document";
import { buildProposalPublicationSnapshot, type ProposalPublicationSnapshot } from "./proposal-publication";
import { responseWording } from "./proposal-response";

const snapshot = buildProposalPublicationSnapshot(representativeInput());
const document = buildProposalDocument(snapshot, { snapshotHash: "ab".repeat(32) });

function stubImages(doc: ProposalDocument): ImageMap {
    // A 1x1 PNG, reported at a photograph's proportions.
    const data = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    return new Map(documentImageUrls(doc).map((url) => [url, { data, format: "PNG" as const, width: 1200, height: 900 }]));
}

/** Every string the PDF draws, in order. */
function pdfStrings(doc: ProposalDocument): string {
    const result = renderProposalBrochure(doc, stubImages(doc));
    const drawn: string[] = [];
    const internal = result.doc.internal as unknown as { pages: Array<string[] | undefined> };
    internal.pages.forEach((page) => (page ?? []).forEach((operation) => {
        for (const match of String(operation).matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) {
            drawn.push(match[1].replace(/\\([()\\])/g, "$1"));
        }
    }));
    return drawn.join("\n");
}

function htmlText(doc: ProposalDocument): string {
    return renderToStaticMarkup(createElement(ProposalDocumentView, { doc }))
        .replace(/<[^>]+>/g, " ")
        .replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, '"')
        .replace(/\s+/g, " ");
}

const blocksOf = (doc: ProposalDocument, id: string) => doc.sections.find((section) => section.id === id)?.blocks ?? [];
const blockOf = <T extends DocBlock["type"]>(doc: ProposalDocument, id: string, type: T) =>
    blocksOf(doc, id).find((block): block is Extract<DocBlock, { type: T }> => block.type === type);

describe("publication client identity", () => {
    const base = representativeInput().project;

    it("uses the saved client name and drops only the site when mistyped as client", () => {
        expect(publicationClientDisplayName({ ...base, client_name: "Alex Client" })).toBe("Alex Client");
        expect(publicationClientDisplayName({ ...base, client_name: base.name })).toBe(base.name);
        expect(publicationClientDisplayName({ ...base, client_name: base.site_address! })).toBeNull();
        const doc = buildProposalDocument(buildProposalPublicationSnapshot({
            ...representativeInput(),
            project: { ...base, client_name: base.name },
        }));
        expect(doc.clientName).toBe(base.name);
        expect(pdfStrings(doc)).toContain(`Prepared for ${base.name}`);
    });
});

describe("independent site address in the document", () => {
    it.each([null, "", "SITE ONLY - Plot 9\nNo postal address"])("uses only the saved site value %j, never the client's address", (site) => {
        const current = buildProposalPublicationSnapshot(representativeInput());
        current.project.site_address = site;
        current.project.client_address = "CLIENT ONLY - Separate billing office";
        const before = structuredClone(current);
        const doc = buildProposalDocument(current);
        expect(doc.siteAddress).toBe(site || null);
        expect(htmlText(doc)).not.toContain("CLIENT ONLY - Separate billing office");
        expect(pdfStrings(doc)).not.toContain("CLIENT ONLY - Separate billing office");
        if (site) {
            expect(htmlText(doc)).toContain("SITE ONLY - Plot 9 No postal address");
            expect(pdfStrings(doc)).toContain("SITE ONLY - Plot 9");
        }
        expect(current).toEqual(before);
    });
});

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("A074 cover image on the document", () => {
    it("omits a cover image on legacy snapshots and shows it when explicitly chosen", () => {
        expect(buildProposalDocument(snapshot).coverImage).toBeNull();
        vi.stubEnv("CONSTRUCTA_PROPOSAL_COVER_PHOTO", "1");
        const withCover = buildProposalPublicationSnapshot({
            ...representativeInput(),
            project: {
                ...representativeInput().project,
                proposal_cover_photo: "illustrative_render",
            },
        });
        const doc = buildProposalDocument(withCover);
        expect(doc.coverImage?.caption).toMatch(/not a photograph of completed work\.$/);
        expect(htmlText(doc)).toContain("not a photograph of completed work.");
        expect(pdfStrings(doc)).toContain("not a photograph of completed work.");
    });
});

describe("document order and content", () => {
    it("reads in the order the client receives it", () => {
        expect(document.sections.map((section) => section.id)).toEqual([
            "about", "experience", "scope", "price", "programme", "terms", "closing",
        ]);
        expect(document.title).toBe("14 Example Road bathroom refit");
        expect(document.reference).toBe("22222222-V1");
        expect(document.reference).toBe(proposalReference(snapshot));
        expect(document.issued).toBe("5 October 2026");
        expect(document.validUntil).toBe("4 November 2026");
    });

    it("leaves out every section with nothing saved behind it", () => {
        const minimal = buildProposalDocument(buildProposalPublicationSnapshot(minimalInput()));
        expect(minimal.sections.map((section) => section.id)).toEqual(["scope", "price", "programme", "terms"]);
        expect(minimal.introduction).toEqual([]);
        expect(documentImageUrls(minimal)).toEqual([]);
    });

    it("keeps the contractor's text as written: bullets stay bullets, lines stay lines", () => {
        expect(textBlocks("Intro line\n- one\n* two\n• three\nOutro")).toEqual([
            { type: "paragraphs", paragraphs: ["Intro line"] },
            { type: "bullets", items: ["one", "two", "three"] },
            { type: "paragraphs", paragraphs: ["Outro"] },
        ]);
        expect(listItems("- Planning fees\n\n  Skips  ")).toEqual(["Planning fees", "Skips"]);
        expect(textBlocks("  \n ")).toEqual([]);
    });

    it("prints clarifications under Clarifications and qualifications as a numbered list", () => {
        const scopeBlocks = blocksOf(document, "scope");
        const headingIndex = scopeBlocks.findIndex(
            (block) => block.type === "subheading" && block.text === CLARIFICATIONS_AND_QUALIFICATIONS_HEADING,
        );
        expect(headingIndex).toBeGreaterThanOrEqual(0);
        expect(scopeBlocks[headingIndex + 1]).toEqual({
            type: "numberedList",
            items: clarificationPrintItems(snapshot.content.clarifications),
        });
        expect(scopeBlocks.some((block) => block.type === "subheading" && block.text === "Clarifications")).toBe(false);
        expect(scopeBlocks.filter((block) => block.type === "bullets").every(
            (block) => !block.items.includes("Water will be off for one working day"),
        )).toBe(true);
    });

    it("heads the document with the price, start, finish and duration", () => {
        expect(document.keyFacts).toEqual([
            { label: "Price including VAT", value: "£9,062.46" },
            { label: "Start on site", value: "2 Nov 2026" },
            { label: "Finish", value: "20 Nov 2026" },
            { label: "Duration", value: "15 working days (3 weeks)" },
        ]);
    });
});

describe("price", () => {
    it("states the totals and VAT once, from the snapshot", () => {
        expect(vatLines(snapshot.commercial)).toEqual([
            { label: "Total before VAT", value: "£7,552.05", strong: false },
            { label: "VAT at 20%", value: "£1,510.41", strong: false },
            { label: "Total including VAT", value: "£9,062.46", strong: true },
        ]);
        expect(vatNote(snapshot.commercial)).toBeNull();
        const price = blockOf(document, "price", "price")!;
        expect(price.totals).toEqual(vatLines(snapshot.commercial).slice(0, 2));
        expect(price.groups.map((group) => group.title)).toEqual(["Demolition", "Plumbing", "Finishes"]);
    });

    it("shows client prices that add up to the total, with no cost or margin detail", () => {
        const price = blockOf(document, "price", "price")!;
        const pence = price.groups.flatMap((group) => group.items).reduce((sum, item) => sum + Math.round(Number(item.amount.replace(/[£,]/g, "")) * 100), 0);
        expect(pence).toBe(Math.round(snapshot.commercial.contract_sum_ex_vat * 100));
        const everything = JSON.stringify(document);
        for (const hidden of ["overhead", "profit", "margin", "markup", "10%", "15%"]) expect(everything.replace(MARKUP_METHOD_NOTE.compound, "").toLowerCase()).not.toContain(hidden);
    });

    it("words a reverse charge and a zero rate differently, and never shows a VAT line for either", () => {
        const reverse = buildProposalPublicationSnapshot({ ...representativeInput(), vatRate: 0, vatTreatment: "domestic_reverse_charge" });
        expect(vatLines(reverse.commercial)).toEqual([{ label: "Total", value: "£7,552.05", strong: true }]);
        expect(vatNote(reverse.commercial)).toContain("domestic reverse charge");
        const historic = { ...reverse.commercial, vat_treatment: undefined };
        expect(vatNote(historic)).toBe("No VAT is charged on this proposal.");
        const reverseDoc = buildProposalDocument(reverse);
        expect(reverseDoc.keyFacts.map((fact) => fact.label)).toContain("Price");
        const price = blockOf(reverseDoc, "price", "price")!;
        expect(price.totals).toEqual([]);
    });

    it("re-exports a stored snapshot without presentation version using the legacy price layout", () => {
        const legacy = buildProposalPublicationSnapshot(representativeInput());
        delete legacy.document_presentation_version;
        const doc = buildProposalDocument(legacy);
        expect(doc.keyFacts.some((fact) => fact.label === "Price including VAT")).toBe(true);
        const price = blockOf(doc, "price", "price")!;
        expect(price.totals).toEqual(vatLines(legacy.commercial));
    });

    describe("D51 grouping, order and quantity wording", () => {
        const line = (id: string, trade_section: string, description: string, quantity = 1, unit = "item") =>
            ({ id, trade_section, description, quantity, unit, line_total: 500 });
        const mixed = () => {
            const input = representativeInput();
            input.estimate.estimate_lines = [
                line("a", "Preliminaries", "Skips and welfare"),
                line("b", "Plumbing", "First fix", 3, "day"),
                line("c", "General", "Making good", 2, "item"),
                line("d", "plumbing", "Second fix", 1, "day"),
                line("e", "Finishes", "Tiling", 24, "m2"),
                line("f", "General", "Clean down", 0.5, "week"),
            ];
            return buildProposalPublicationSnapshot(input);
        };
        const groupsOf = (source: ProposalPublicationSnapshot) => blockOf(buildProposalDocument(source), "price", "price")!.groups;

        it("leads with the unheaded general lines, merges a section typed in two cases and closes with preliminaries", () => {
            const groups = groupsOf(mixed());
            expect(groups.map((group) => group.title)).toEqual([null, "Plumbing", "Finishes", "Preliminaries"]);
            expect(groups.map((group) => group.items.map((item) => item.description))).toEqual([
                ["Making good", "Clean down"],
                ["First fix", "Second fix"],
                ["Tiling"],
                ["Skips and welfare"],
            ]);
        });

        it("never prints the General filing label beside percentage preliminaries", () => {
            const input = minimalInput();
            input.estimate.prelims_pct = 10;
            const source = buildProposalPublicationSnapshot(input);
            const groups = groupsOf(source);
            expect(groups.map((group) => group.title)).toEqual([null, "Preliminaries"]);
            expect(groups[1].items.map((item) => item.description)).toEqual(["Project preliminaries"]);
            const doc = buildProposalDocument(source);
            expect(htmlText(doc)).not.toContain("General");
            expect(pdfStrings(doc)).not.toContain("GENERAL");
        });

        it("words counted units in the plural and leaves unit symbols alone", () => {
            const quantities = groupsOf(mixed()).flatMap((group) => group.items.map((item) => item.quantity));
            expect(quantities).toEqual(["2 items", "0.5 weeks", "3 days", "1 day", "24 m2", ""]);
        });

        it("moves no money: the regrouped lines still add up to the price", () => {
            const source = mixed();
            const pence = groupsOf(source).flatMap((group) => group.items)
                .reduce((sum, item) => sum + Math.round(Number(item.amount.replace(/[£,]/g, "")) * 100), 0);
            expect(pence).toBe(Math.round(source.commercial.contract_sum_ex_vat * 100));
        });

        it("stamps new snapshots with the current presentation", () => {
            expect(snapshot.document_presentation_version).toBe(6);
        });

        it.each([2, 3, 4, undefined] as const)("re-exports a snapshot issued under presentation %s with the grouping and wording it was issued with", (version) => {
            const issued = mixed();
            if (version) issued.document_presentation_version = version;
            else delete issued.document_presentation_version;
            const groups = groupsOf(issued);
            expect(groups.map((group) => group.title)).toEqual(["Preliminaries", "Plumbing", "General", "plumbing", "Finishes"]);
            expect(groups.flatMap((group) => group.items.map((item) => item.quantity))).toEqual(["", "3 day", "2 item", "0.5 week", "1 day", "24 m2"]);
            // A stored snapshot is read, never rewritten.
            expect(issued.commercial.fee_items.map((item) => item.trade_section)).toEqual(["Preliminaries", "Plumbing", "General", "plumbing", "Finishes", "General"]);
        });
    });

    it("makes payment stages add up to the price exactly", () => {
        const rows = paymentRows(snapshot.commercial);
        expect(rows.map((row) => [row.stage, row.share, row.amount])).toEqual([
            ["Deposit", "30%", "£2,265.61"],
            ["First fix complete", "40%", "£3,020.82"],
            // The last stage takes the rounding, so the three add up to £7,552.05.
            ["Completion", "30%", "£2,265.62"],
        ]);
        const pence = rows.reduce((sum, row) => sum + Math.round(Number(row.amount.replace(/[£,]/g, "")) * 100), 0);
        expect(pence).toBe(755205);
    });

    it("shows a fixed-amount stage as its amount and a part schedule as the shares given", () => {
        const fixed = paymentRows({ ...snapshot.commercial, payment_schedule: [{ id: null, stage: "Deposit", description: null, percentage: 0, amount: 1500 }] });
        expect(fixed).toEqual([{ stage: "Deposit", when: null, share: "", amount: "£1,500.00" }]);
        const part = paymentRows({ ...snapshot.commercial, payment_schedule: [{ id: null, stage: "Deposit", description: null, percentage: 20, amount: null }] });
        expect(part[0].amount).toBe("£1,510.41");
    });
});

describe("programme", () => {
    it("carries the canonical plan unchanged", () => {
        expect(blockOf(document, "programme", "timeline")!.plan).toBe(snapshot.programme_plan);
    });
});

describe("response wording", () => {
    it.each(["acknowledgement", "non_binding_intent"] as const)("uses one wording for %s on the page and in the PDF", (kind) => {
        const doc = buildProposalDocument(buildProposalPublicationSnapshot({ ...representativeInput(), responseKind: kind }));
        const wording = responseWording(kind);
        expect(doc.response).toEqual({
            kind,
            heading: wording.heading,
            notice: wording.notice,
            actionLabel: wording.actionLabel,
            signatureLabel: wording.pdfSignatureLabel,
        });
        const pdf = pdfStrings(doc).replace(/\n/g, " ");
        for (const sentence of wording.notice.split(/(?<=\.)\s+/)) {
            expect(pdf).toContain(sentence.split(" ").slice(0, 5).join(" "));
        }
        expect(pdf).toContain(wording.pdfSignatureLabel);
    });

    it("says in both that neither response is acceptance", () => {
        for (const kind of ["acknowledgement", "non_binding_intent"] as const) {
            const notice = responseWording(kind).notice;
            expect(notice).toContain("not acceptance");
            expect(notice).toContain("does not create a contract");
        }
        expect(responseWording("non_binding_intent").notice).toContain("not binding");
        expect(responseWording("non_binding_intent").notice).toContain("subject to a final contract and terms");
    });

    it("shows the statement frozen at publication even if the wording is later changed", () => {
        const frozen = { ...snapshot, response: { kind: "acknowledgement" as const, notice: "The statement as it was on the day." } };
        expect(buildProposalDocument(frozen).response.notice).toBe("The statement as it was on the day.");
    });
});

describe("publications made before this change", () => {
    const historic: ProposalPublicationSnapshot = {
        schema_version: 1,
        publication: { ...snapshot.publication, response_mode: "binding_acceptance" },
        project: snapshot.project,
        contractor: { ...snapshot.contractor, md_name: undefined, md_message: undefined },
        content: snapshot.content,
        commercial: { ...snapshot.commercial, vat_treatment: undefined },
        programme: [{ id: "a", name: "Build", duration_days: 28, duration_unit: "Days", start_offset_days: 0, start_date: null }],
        terms: snapshot.terms,
    };

    it("render from what they carry, without recalculating a programme they never stated", () => {
        const doc = buildProposalDocument(historic);
        expect(blocksOf(doc, "programme")).toEqual([{
            type: "stageList",
            start: "Monday 2 November 2026",
            rows: [{ name: "Build", duration: "28 days" }],
        }]);
        expect(doc.keyFacts.map((fact) => fact.label)).toEqual(["Price including VAT", "Start on site"]);
        expect(doc.sections.map((section) => section.id)).not.toContain("experience");
    });

    it("are still described as asking for acceptance, and are not reworded as an acknowledgement", () => {
        const doc = buildProposalDocument(historic);
        expect(doc.response.kind).toBe("binding_acceptance");
        expect(doc.response.heading).toBe("Acceptance");
        expect(doc.response.actionLabel).toBe("");
        expect(() => renderProposalBrochure(doc)).not.toThrow();
    });
});

describe("public page and PDF agree", () => {
    const html = htmlText(document);
    const pdf = pdfStrings(document).replace(/\n/g, " ");

    it("state the same price, VAT and totals", () => {
        const price = blockOf(document, "price", "price")!;
        for (const line of [...document.keyFacts, ...price.totals]) {
            expect(html).toContain(line.label);
            expect(html).toContain(line.value);
            expect(pdf).toContain(line.value);
            expect(pdf.toUpperCase()).toContain(line.label.toUpperCase());
        }
        expect(document.keyFacts.map((fact) => fact.label)).toContain("Price including VAT");
        for (const row of paymentRows(snapshot.commercial)) {
            expect(html).toContain(row.amount);
            expect(pdf).toContain(row.amount);
        }
    });

    it("state the same programme dates, duration and basis", () => {
        const plan = snapshot.programme_plan!;
        for (const text of [formatPlanDate(plan.start_date), formatPlanDate(plan.end_date), plan.duration_label, programmeBasisNote(plan)]) {
            expect(html).toContain(text);
            expect(pdf).toContain(text);
        }
        for (const stage of plan.stages) {
            expect(html).toContain(stage.name);
            expect(pdf).toContain(stage.name);
        }
    });

    it("state the same scope, terms, identity and case study", () => {
        expect(html).toContain(CLARIFICATIONS_AND_QUALIFICATIONS_HEADING);
        expect(pdf).toContain(CLARIFICATIONS_AND_QUALIFICATIONS_HEADING.toUpperCase());
        for (const text of [
            "Example Building Ltd", "Alex Client", "22222222-V1",
            "Strip out the existing bathroom and make good the walls.",
            "Moving the soil stack", "Water will be off for one working day",
            "Shower room, 3 Sample Street", "Example Trade Register member",
            "1. Jurisdiction", "12. Confidentiality",
            "We would be glad to do this job for you.", "Sam Builder",
        ]) {
            expect(html).toContain(text);
            expect(pdf).toContain(text);
        }
    });

    it("show the same photographs and only the captions the contractor wrote", () => {
        const photos = blockOf(document, "scope", "photos")!.photos;
        expect(photos).toEqual([
            { url: "https://images.example.test/bathroom-before.jpg", caption: "The bathroom as it is now" },
            { url: "https://images.example.test/shower-corner.jpg", caption: null },
        ]);
        const result = renderProposalBrochure(document, stubImages(document));
        expect(result.layout.filter((entry) => entry.kind === "photo" && entry.section === "scope")).toHaveLength(2);
        expect(result.layout.filter((entry) => entry.kind === "caption")).toHaveLength(1);
        expect(result.skippedImages).toEqual([]);
        expect(pdf).toContain("The bathroom as it is now");
    });
});

describe("truthful content", () => {
    /** Wording earlier versions printed with no saved fact behind it. */
    const INVENTED = [
        "10+", "50+", "YEARS EXPERIENCE", "PROJECTS DELIVERED", "QUALITY ASSURED", "OUR COMMITMENT",
        "Transparent Pricing", "Clear Communication", "Programme Certainty", "Quality Without Compromise",
        "accredited trades", "snag-free", "Fully insured", "years of experience", "Dedicated project management",
        "no hidden costs", "All works warranted", "We are confident", "outstanding result", "highest standard",
        "on time and within budget", "carefully reviewed your requirements", "We look forward to working with you",
        "Thank you for the opportunity", "Valued Client", "TBC", "To be confirmed", "To be agreed",
    ];

    it.each([["a full proposal", representativeInput()], ["a minimal proposal", minimalInput()], ["an oversized proposal", stressInput()]])(
        "adds no claim, statistic or promise to %s", (_label, input) => {
            const doc = buildProposalDocument(buildProposalPublicationSnapshot(input));
            const everything = `${htmlText(doc)} ${pdfStrings(doc)}`.toLowerCase();
            for (const claim of INVENTED) expect(everything).not.toContain(claim.toLowerCase());
        },
    );

    it("states years trading, accreditations and insurance only as saved", () => {
        const about = blocksOf(document, "about");
        expect(about[0]).toEqual({
            type: "facts",
            items: [
                { label: "Type of work", value: "Bathroom refurbishment" },
                { label: "Years trading", value: "12" },
                { label: "Specialisms", value: "Bathrooms, Kitchens, Tiling" },
                { label: "Accreditations", value: "Example Trade Register member" },
                { label: "Insurance", value: "Public liability cover, certificate available on request" },
            ],
        });
        expect(about).toContainEqual({ type: "quote", paragraphs: ["I visit every job at the start and at the end."], attribution: "Sam Builder" });
        expect(about.some((block) => block.type === "subheading" && block.text === "Accreditations")).toBe(false);
    });

    it("drops an unsafe image link rather than showing it", () => {
        const doc = buildProposalDocument({ ...snapshot, contractor: { ...snapshot.contractor, logo_url: "javascript:alert(1)" }, photos: [{ url: "data:text/html,x", caption: "x" }] });
        expect(doc.company.logoUrl).toBeNull();
        expect(blockOf(doc, "scope", "photos")).toBeUndefined();
    });

    it("CON-040 marks preview snapshots as Draft even without an explicit draft flag", () => {
        const previewSnapshot = structuredClone(snapshot);
        previewSnapshot.publication.id = "00000000-0000-4000-8000-000000000000";
        expect(buildProposalDocument(previewSnapshot).reference).toBe("Draft");
        expect(buildProposalDocument(previewSnapshot).isDraft).toBe(true);
    });

    it("marks a draft preview so it cannot be mistaken for a sent proposal", () => {
        const draft = buildProposalDocument(snapshot, { isDraft: true });
        expect(draft.reference).toBe("Draft");
        expect(htmlText(draft)).toContain("Draft preview. This has not been sent to the client.");
        expect(pdfStrings(draft)).toContain("DRAFT PREVIEW - NOT SENT TO THE CLIENT");
    });
});

describe("D51 director's message is shown once", () => {
    const MESSAGE = "I visit every job at the start and at the end.";
    const usedAsClosing = (closing: string) => buildProposalPublicationSnapshot({
        ...representativeInput(),
        project: { ...representativeInput().project, closing_statement: closing },
    });
    const quoteOf = (doc: ProposalDocument) => blockOf(doc, "about", "quote");
    const count = (text: string) => text.split(MESSAGE).length - 1;

    it("leaves the message out of About when it is the closing wording, on the page and in the PDF", () => {
        const doc = buildProposalDocument(usedAsClosing(MESSAGE));
        expect(quoteOf(doc)).toBeUndefined();
        expect(blocksOf(doc, "closing")[0]).toEqual({ type: "paragraphs", paragraphs: [MESSAGE] });
        expect(count(htmlText(doc))).toBe(1);
        expect(count(pdfStrings(doc).replace(/\n/g, " "))).toBe(1);
        // The rest of About is untouched.
        expect(blocksOf(doc, "about").map((block) => block.type)).toEqual(["facts", "paragraphs"]);
    });

    it("treats the copied message as the same words after edits around it or to its spacing", () => {
        expect(quoteOf(buildProposalDocument(usedAsClosing(`Thank you for your time.\n  ${MESSAGE.replace("every job", "every  job")}\nRing me any time.`)))).toBeUndefined();
    });

    it("keeps the message in About when the closing says something else, or nothing", () => {
        expect(quoteOf(document)).toEqual({ type: "quote", paragraphs: [MESSAGE], attribution: "Sam Builder" });
        const noClosing = buildProposalDocument(usedAsClosing(""));
        expect(quoteOf(noClosing)).toBeDefined();
        expect(noClosing.sections.map((section) => section.id)).not.toContain("closing");
    });

    it.each([2, 3, undefined] as const)("draws a proposal issued at presentation %s as it was issued, with both", (version) => {
        const issued = structuredClone(usedAsClosing(MESSAGE));
        if (version) issued.document_presentation_version = version;
        else delete issued.document_presentation_version;
        const before = structuredClone(issued);
        const doc = buildProposalDocument(issued, { snapshotHash: "cd".repeat(32) });
        expect(quoteOf(doc)).toEqual({ type: "quote", paragraphs: [MESSAGE], attribution: "Sam Builder" });
        expect(count(htmlText(doc))).toBe(2);
        expect(count(pdfStrings(doc).replace(/\n/g, " "))).toBe(2);
        expect(issued).toEqual(before);
    });
});

describe("clarifications and qualifications", () => {
    it("strips typed leading numbers before the document numbers items", () => {
        expect(clarificationPrintItems("1. Assume sound joists\n2) Water off one day\n3- Client supplies tiles")).toEqual([
            "Assume sound joists",
            "Water off one day",
            "Client supplies tiles",
        ]);
    });

    it("uses the exact printed heading and numbered list in html and pdf without BoQ wording", () => {
        const html = renderToStaticMarkup(createElement(ProposalDocumentView, { doc: document }));
        expect(html).toContain(CLARIFICATIONS_AND_QUALIFICATIONS_HEADING);
        expect(html).toContain("data-doc-clarifications");
        const pdf = pdfStrings(document);
        expect(pdf.toLowerCase()).not.toContain("boq");
        expect(pdf).toMatch(/\b1\./);
        expect(pdf).toMatch(/\b2\./);
    });
});

describe("D51 programme stage names in the PDF", () => {
    const LONG_NAME = "First fix plumbing and electrics to the kitchen, utility and downstairs cloakroom including boxing in, pressure testing and sign off ENDMARKER";
    const input = representativeInput();
    const longSnapshot = buildProposalPublicationSnapshot({
        ...input,
        project: {
            ...input.project,
            programme_phases: (input.project.programme_phases ?? []).map((phase, index) => (index === 1 ? { ...(phase as object), name: LONG_NAME } : phase)),
        },
    });
    const programmeRows = (doc: ProposalDocument) => renderProposalBrochure(doc, stubImages(doc)).layout
        .filter((entry) => entry.section === "programme" && entry.kind === "row").slice(1);

    it("prints a long stage name in full and gives its row the room", () => {
        expect(longSnapshot.programme_plan!.stages[1].name).toBe(LONG_NAME);
        const doc = buildProposalDocument(longSnapshot);
        expect(doc.presentationVersion).toBe(6);
        expect(pdfStrings(doc).replace(/\n/g, " ")).toContain(LONG_NAME);
        const rows = programmeRows(doc);
        expect(rows).toHaveLength(4);
        const heights = rows.map((row) => Math.round((row.bottom - row.top) * 100) / 100);
        expect(heights[0]).toBe(13);
        expect(heights[1]).toBeGreaterThan(13);
        expect(heights.slice(2)).toEqual([13, 13]);
        expect(rows.every((row) => row.bottom <= 274.01)).toBe(true);
    });

    it("says the same stage name on the page", () => {
        expect(htmlText(buildProposalDocument(longSnapshot))).toContain(LONG_NAME);
    });

    it.each([2, 3] as const)("draws a proposal issued at presentation %s with the layout it was issued in", (version) => {
        const issued = { ...longSnapshot, document_presentation_version: version };
        const doc = buildProposalDocument(issued);
        const pdf = pdfStrings(doc).replace(/\n/g, " ");
        expect(pdf).toContain("First fix plumbing and electrics");
        expect(pdf).not.toContain("ENDMARKER");
        expect(programmeRows(doc).map((row) => Math.round((row.bottom - row.top) * 100) / 100)).toEqual([13, 13, 13, 13]);
    });
});
