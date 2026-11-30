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
// work. Only explicit wording counts: anything less certain stays "general",
// which is exactly the behaviour before this classification existed.

const PROVISIONAL_SUM = /\bprov(?:isional|\.)?\s+sums?\b/i;
const PRIME_COST_SUM = /\b(?:prime\s+cost|p\.?\s?c\.?)\s+sums?\b/i;

/**
 * Rows that mention a sum but are the contractor's own priced items against it
 * (profit, overheads, attendance, percentage additions, dayworks) or are not an
 * allowance at all (totals, collections, exclusions, omissions).
 */
const PRICED_AGAINST_OR_ABOUT_A_SUM =
    /%|\b(?:profit|overheads?|attendances?|percentage|dayworks?|additions?\s+for|add\s+for|totals?|carried|collection|summary|brought\s+forward|excluding|exclusive|excluded|except|omit|omission|deduct)\b/i;

/** A bill section whose whole title is a sum heading, e.g. "Bill 5 - Provisional Sums". */
const SUM_SECTION =
    /^\s*(?:(?:bill|section|part|schedule)\s+)?(?:[\w.]+\s*[-–—:.)]?\s+|[\w.]+\s*[-–—:.)]\s*)?(?:(provisional|prov\.?)|(prime\s+cost|p\.?\s?c\.?))\s+sums?\s*$/i;

function typeFromWording(text: string): FaceValueLineType | null {
    const provisional = PROVISIONAL_SUM.test(text);
    const primeCost = PRIME_COST_SUM.test(text);
    if (provisional === primeCost) return null; // neither, or ambiguous
    return provisional ? "provisional_sum" : "pc_sum";
}

/**
 * The face-value type a client BoQ row's own wording gives it, or null when the
 * row should be imported as ordinary (marked-up) work.
 */
export function faceValueLineTypeForClientBoQRow(
    description: string | null | undefined,
    section?: string | null,
): FaceValueLineType | null {
    const text = (description ?? "").trim();
    if (!text || PRICED_AGAINST_OR_ABOUT_A_SUM.test(text)) return null;
    const fromDescription = typeFromWording(text);
    if (fromDescription) return fromDescription;
    if (PROVISIONAL_SUM.test(text) || PRIME_COST_SUM.test(text)) return null; // ambiguous description
    const heading = SUM_SECTION.exec(section ?? "");
    if (!heading) return null;
    return heading[1] ? "provisional_sum" : "pc_sum";
}
