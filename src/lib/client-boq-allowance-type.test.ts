import { describe, expect, it } from "vitest";
import { CLIENT_BOQ_PRICE_AS_OPTIONS, clientBoQPriceAs, clientBoQPriceAsChange } from "./client-boq-allowance-type";
import { isFaceValueLineType } from "./estimate-line-type";

describe("client BoQ price-as choice", () => {
    it("offers priced work and the two face-value allowance types only", () => {
        expect(CLIENT_BOQ_PRICE_AS_OPTIONS.map((option) => [option.value, option.label])).toEqual([
            ["general", "Priced work"],
            ["pc_sum", "PC sum"],
            ["provisional_sum", "Provisional sum"],
        ]);
        expect(CLIENT_BOQ_PRICE_AS_OPTIONS.map((option) => isFaceValueLineType(option.value))).toEqual([false, true, true]);
    });

    it.each([
        ["general", "general"],
        [null, "general"],
        [undefined, "general"],
        ["", "general"],
        ["pc_sum", "pc_sum"],
        ["provisional_sum", "provisional_sum"],
    ])("shows saved type %j as %s", (saved, shown) => {
        expect(clientBoQPriceAs(saved)).toBe(shown);
    });

    it.each(["labour", "subcontract", "PC sum", "Provisional_Sum", 3, {}])("does not relabel another saved value %j", (saved) => {
        expect(clientBoQPriceAs(saved)).toBeNull();
    });

    it("returns the line update for a real change of pricing", () => {
        expect(clientBoQPriceAsChange("general", "provisional_sum")).toEqual({ line_type: "provisional_sum" });
        expect(clientBoQPriceAsChange(null, "pc_sum")).toEqual({ line_type: "pc_sum" });
        expect(clientBoQPriceAsChange("pc_sum", "general")).toEqual({ line_type: "general" });
        expect(clientBoQPriceAsChange("provisional_sum", "pc_sum")).toEqual({ line_type: "pc_sum" });
        expect(clientBoQPriceAsChange("labour", "general")).toEqual({ line_type: "general" });
    });

    it("refuses choices that are not offered or change nothing", () => {
        expect(clientBoQPriceAsChange("general", "general")).toBeNull();
        expect(clientBoQPriceAsChange(null, "general")).toBeNull();
        expect(clientBoQPriceAsChange("pc_sum", "pc_sum")).toBeNull();
        for (const chosen of ["labour", "material", "", "Provisional sum", undefined, null, 1]) {
            expect(clientBoQPriceAsChange("general", chosen)).toBeNull();
        }
    });
});
