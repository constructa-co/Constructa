import { describe, expect, it } from "vitest";
import { clientRoundingTargetIndex } from "./client-rounding-target";

describe("shared client penny target", () => {
    it("selects the same saved item under reversed database order without reordering inputs", () => {
        const items=Object.freeze([Object.freeze({id:"a"}),Object.freeze({id:"z"}),Object.freeze({id:"m"})]);
        expect(items[clientRoundingTargetIndex(items)].id).toBe("z");
        const reversed=[...items].reverse();
        expect(reversed[clientRoundingTargetIndex(reversed)].id).toBe("z");
        expect(items.map(i=>i.id)).toEqual(["a","z","m"]);
    });
    it("never allocates to a higher-id PC or provisional allowance", () => {
        expect(clientRoundingTargetIndex([{id:"a"},{id:"z",line_type:"pc_sum"},{id:"zz",line_type:"provisional_sum"}])).toBe(0);
    });
    it("keeps the legacy last-work rule when identity is unavailable or duplicated", () => {
        expect(clientRoundingTargetIndex([{},{}])).toBe(1);
        expect(clientRoundingTargetIndex([{id:"same"},{id:"same"}])).toBe(1);
    });
    it("returns no target for an empty or all-allowance bill", () => {
        expect(clientRoundingTargetIndex([])).toBe(-1);
        expect(clientRoundingTargetIndex([{id:"a",line_type:"pc_sum"}])).toBe(-1);
    });
});
