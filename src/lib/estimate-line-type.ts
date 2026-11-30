/**
 * Estimate line types that are carried at face value.
 *
 * A prime-cost (PC) sum or provisional sum is an allowance the client reads
 * as a sum to be spent, not as the contractor's priced work. It is therefore
 * never multiplied by the overhead / risk / profit / discount adjustments:
 * the proposal shows exactly the figure the contractor typed, in its own
 * block, separate from the marked-up work.
 *
 * The stored column is plain TEXT with no CHECK constraint, so these values
 * need no migration; unknown stored values are carried through untouched and
 * keep their existing (fully marked-up) behaviour.
 */

export const FACE_VALUE_LINE_TYPES = ["pc_sum", "provisional_sum"] as const;

export type FaceValueLineType = (typeof FACE_VALUE_LINE_TYPES)[number];

export function isFaceValueLineType(value: string | null | undefined): value is FaceValueLineType {
    return FACE_VALUE_LINE_TYPES.includes(value as FaceValueLineType);
}

// ── Client BoQ import ────────────────────────────────────────────────────────
// A client's bill names its allowances in words ("Provisional sum for…",
// "PC sum for supply of…"). Those rows must keep the face-value type on import,
// or the proposal marks them up as though they were the contractor's priced
// work. A row counts only when its wording names THIS row as the allowance —
// the description opens with the sum — or when the whole bill section is a sum
// heading. A row that merely refers to an allowance ("fixing sanitaryware
// supplied under a PC sum", "fee on provisional sum") is the contractor's
// priced work. Anything uncertain stays "general", exactly as before.

const PROVISIONAL = String.raw`prov(?:isional|\.)?\s+sums?\b`;
const PRIME_COST = String.raw`(?:prime\s+cost|p\.?\s?c\.?)\s+sums?\b`;

/** An optional list marker and an optional "Include the" / "Allow a" lead-in. */
const OPENING = String.raw`^[\s\-–—•*]*(?:\(?[a-z0-9]{1,3}[.)]\s+)?(?:(?:include|allow|provide|insert)\s+(?:for\s+)?(?:the|a|an)\s+)?`;

/** The description opens with the sum's name, so the row IS the allowance. */
const OPENS_AS_SUM = new RegExp(`${OPENING}(?:(${PROVISIONAL})|(${PRIME_COST}))`, "i");

/** Any mention of a sum anywhere in the text. */
const MENTIONS_SUM = new RegExp(String.raw`\b(?:${PROVISIONAL}|${PRIME_COST})`, "i");
const MENTIONS_BOTH = [new RegExp(String.raw`\b${PROVISIONAL}`, "i"), new RegExp(String.raw`\b${PRIME_COST}`, "i")];

/**
 * The standard bill wording for a contractor's own addition to, or carry of,
 * the sums above — which can still open with the sum's name or sit under a sum
 * heading ("Provisional sums: profit ___%", "General attendance on the above").
 */
const ADDITION_OR_CARRY =
    /%|\b(?:profit|overheads?|attendances?|on\s+the\s+(?:above|foregoing)|totals?|carried|collection|summary)\b/i;

/** A bill section whose whole title is a sum heading, e.g. "Bill 5 - Provisional Sums". */
const SUM_SECTION = new RegExp(
    String.raw`^\s*(?:(?:bill|section|part|schedule)\s+)?(?:[\w.]+\s*[-–—:.)]?\s+|[\w.]+\s*[-–—:.)]\s*)?(?:(provisional|prov\.?)|(prime\s+cost|p\.?\s?c\.?))\s+sums?\s*$`,
    "i",
);

/**
 * The face-value type a client BoQ row's own wording gives it, or null when the
 * row should be imported as ordinary (marked-up) work.
 */
export function faceValueLineTypeForClientBoQRow(
    description: string | null | undefined,
    section?: string | null,
): FaceValueLineType | null {
    const text = (description ?? "").trim();
    if (!text || ADDITION_OR_CARRY.test(text)) return null;
    // Naming both kinds of sum leaves the row's own kind uncertain.
    if (MENTIONS_BOTH.every((kind) => kind.test(text))) return null;
    const opening = OPENS_AS_SUM.exec(text);
    if (opening) return opening[1] ? "provisional_sum" : "pc_sum";
    // A later mention refers to an allowance; the row itself is priced work,
    // even under a sum heading.
    if (MENTIONS_SUM.test(text)) return null;
    const heading = SUM_SECTION.exec(section ?? "");
    if (!heading) return null;
    return heading[1] ? "provisional_sum" : "pc_sum";
}
