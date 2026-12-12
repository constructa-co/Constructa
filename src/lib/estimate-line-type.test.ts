import { describe, expect, it } from "vitest";
import { faceValueLineTypeForClientBoQRow, isFaceValueLineType } from "./estimate-line-type";

describe("faceValueLineTypeForClientBoQRow", () => {
    it.each([
        ["Provisional sum for unforeseen ground conditions", "provisional_sum"],
        ["Include the provisional sum of £5,000 for drainage repairs", "provisional_sum"],
        ["PROVISIONAL SUMS: statutory undertaker connections", "provisional_sum"],
        ["Prov. sum for asbestos removal if found", "provisional_sum"],
        ["Prov sum - client changes", "provisional_sum"],
        ["PC sum for supply of kitchen units", "pc_sum"],
        ["P.C. sum for sanitaryware supplied by client's nominated supplier", "pc_sum"],
        ["Prime cost sum for ironmongery", "pc_sum"],
        ["Allow the provisional sum of £1,500 for Building Control fees", "provisional_sum"],
        ["Provisional sum for local authority fees and charges", "provisional_sum"],
        ["(a) PC sum of £2,000 for supply of floor tiles", "pc_sum"],
        ["- Provisional sum: service diversions", "provisional_sum"],
    ] as const)("reads a row that opens as the allowance %j as %s", (description, type) => {
        expect(faceValueLineTypeForClientBoQRow(description, "Substructure")).toBe(type);
    });

    it.each([
        // Rows that only refer to an allowance are the contractor's priced work.
        "Installation of sanitaryware supplied under a PC sum",
        "Contractor fee on provisional sum",
        "Fix kitchen units supplied under the prime cost sum",
        "Builder's work in connection with the provisional sum for services",
        "Remove spoil arising from works covered by provisional sum 1.2",
        // The contractor's own priced items against an allowance stay marked-up work.
        "Add for profit on the above PC sum",
        "General attendance on the above provisional sum",
        "Special attendance on PC sum for lift installation",
        "Overheads and profit on provisional sums: ___%",
        "Allow 10% on the provisional sum for builder's work",
        "Percentage addition on prime cost sum",
        // Not allowances at all.
        "Total of provisional sums carried to summary",
        "Provisional sums collection",
        "Excluding provisional sums",
        "Omit the provisional sum for landscaping",
        "Dayworks: provisional sum for labour",
        // Mentions of "provisional" or "PC" that are not a sum.
        "Excavate in rock (provisional quantity)",
        "Provisional item: temporary fencing",
        "PC kerbs 125 x 255mm laid on concrete bed",
        "Supply and fit precast concrete lintels",
        // Ordinary work and empty rows.
        "Excavate topsoil to reduce levels",
        "",
        "   ",
    ])("keeps %j as ordinary work", (description) => {
        expect(faceValueLineTypeForClientBoQRow(description, "Groundworks")).toBeNull();
    });

    it("refuses a description that names both kinds of sum", () => {
        expect(faceValueLineTypeForClientBoQRow("PC sum and provisional sum for kitchen", "Kitchen")).toBeNull();
        expect(faceValueLineTypeForClientBoQRow("PC sum and provisional sum for kitchen", "Bill 5 - Provisional Sums")).toBeNull();
    });

    it.each([
        ["Provisional Sums", "provisional_sum"],
        ["Bill 5 - Provisional Sums", "provisional_sum"],
        ["Section 7: Prov. Sums", "provisional_sum"],
        ["5 Provisional sums", "provisional_sum"],
        ["Prime Cost Sums", "pc_sum"],
        ["Bill 6 – PC Sums", "pc_sum"],
    ] as const)("uses a bill section titled %j for rows that do not word it themselves", (section, type) => {
        expect(faceValueLineTypeForClientBoQRow("Statutory undertaker connection charges", section)).toBe(type);
    });

    it.each([
        "Dayworks and Provisional Sums",
        "PC and Provisional Sums",
        "Provisional sums and contingencies",
        "Groundworks",
        "",
    ])("does not use the mixed or unrelated section %j", (section) => {
        expect(faceValueLineTypeForClientBoQRow("Statutory undertaker connection charges", section)).toBeNull();
    });

    it.each([
        ["General attendance on the above", "Bill 5 - Provisional Sums"],
        ["Profit on the above", "Prime Cost Sums"],
        ["Contractor fee on the above", "Provisional Sums"],
        ["Installation of sanitaryware supplied under a PC sum", "Prime Cost Sums"],
        ["Contractor fee on provisional sum", "Bill 5 - Provisional Sums"],
    ])("never lets a sum-titled section turn the contractor-priced row %j into an allowance", (description, section) => {
        expect(faceValueLineTypeForClientBoQRow(description, section)).toBeNull();
    });

    it("leaves the row as general whenever wording is uncertain, so the old marked-up behaviour is the fallback", () => {
        expect(faceValueLineTypeForClientBoQRow("Sum for unforeseen works", "Groundworks")).toBeNull();
        expect(faceValueLineTypeForClientBoQRow("Contingency", "Groundworks")).toBeNull();
    });

    it("only ever returns a type the money path carries at face value", () => {
        const type = faceValueLineTypeForClientBoQRow("Provisional sum for drainage", null);
        expect(isFaceValueLineType(type)).toBe(true);
    });
});
