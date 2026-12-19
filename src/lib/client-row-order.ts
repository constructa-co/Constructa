/** Keep verified client preview ranks; unknown later additions retain loaded tail order. */
export function orderedClientRows<T>(rows: readonly T[]): T[] {
    const ranked: { row: T; rank: number }[] = [];
    const unranked: T[] = [];
    const seen = new Set<number>();
    for (const row of rows) {
        const rank = row && typeof row === "object" && "sort_order" in row ? row.sort_order : undefined;
        if (rank === null || rank === undefined) {
            unranked.push(row);
            continue;
        }
        // Explicit but ambiguous rank evidence must not be silently repaired.
        if (typeof rank !== "number" || !Number.isInteger(rank) || rank < 0 || rank > 2147483647 || seen.has(rank)) return [...rows];
        seen.add(rank);
        ranked.push({ row, rank });
    }
    // Mixed historical count-ranked drawing rows are not proof of an import prefix.
    // If ordinal zero was deleted, provenance is likewise ambiguous: retain loaded order.
    if (unranked.length > 0 && ranked.length > 0 && !seen.has(0)) return [...rows];
    return [...ranked.sort((a, b) => a.rank - b.rank).map(entry => entry.row), ...unranked];
}
