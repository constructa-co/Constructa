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
    return [...ranked.sort((a, b) => a.rank - b.rank).map(entry => entry.row), ...unranked];
}
