import { isFaceValueLineType } from "./estimate-line-type";

/** Choose the same work item regardless of database/browser load order.
 * Persisted estimate lines have unique stable ids. Legacy synthetic/malformed
 * arrays without unique ids retain their former last-work-item behaviour.
 * Never reorders the displayed bill or changes a face-value allowance.
 */
export function clientRoundingTargetIndex(items: readonly { id?: string | null; line_type?: string | null }[]): number {
    const candidates = items.flatMap((item, index) => isFaceValueLineType(item.line_type) ? [] : [{index, key:item.id?.trim() ?? ""}]);
    if (!candidates.length) return -1;
    if (candidates.some(item => !item.key) || new Set(candidates.map(item => item.key)).size !== candidates.length) return candidates[candidates.length - 1].index;
    return candidates.reduce((chosen, item) => item.key > chosen.key ? item : chosen).index;
}
