/**
 * A client Bill of Quantities keeps the client's reference, description,
 * quantity and unit exactly as written. The one commercial choice the
 * contractor makes about each row is whether it is their own priced work or a
 * client allowance carried at face value: a prime cost or provisional sum (see
 * `isFaceValueLineType`). The other line types describe how a contractor builds
 * up their own work, so they are not offered on client rows.
 */
export const CLIENT_BOQ_PRICE_AS_OPTIONS = [
    { value: "general", label: "Priced work" },
    { value: "pc_sum", label: "PC sum" },
    { value: "provisional_sum", label: "Provisional sum" },
] as const;

export type ClientBoQPriceAs = (typeof CLIENT_BOQ_PRICE_AS_OPTIONS)[number]["value"];

function isClientBoQPriceAs(value: unknown): value is ClientBoQPriceAs {
    return CLIENT_BOQ_PRICE_AS_OPTIONS.some((option) => option.value === value);
}

/**
 * The option a saved line type shows as. A missing type is priced work, as it
 * is in the contract sum. Any other saved type returns null so the control can
 * show it as saved rather than silently relabelling it.
 */
export function clientBoQPriceAs(lineType: unknown): ClientBoQPriceAs | null {
    if (lineType === null || lineType === undefined || lineType === "") return "general";
    return isClientBoQPriceAs(lineType) ? lineType : null;
}

/**
 * The line update for a contractor's choice, or null when the choice is not one
 * of the offered options or would not change how the row is priced.
 */
export function clientBoQPriceAsChange(current: unknown, chosen: unknown): { line_type: ClientBoQPriceAs } | null {
    if (!isClientBoQPriceAs(chosen)) return null;
    if (clientBoQPriceAs(current) === chosen) return null;
    return { line_type: chosen };
}
