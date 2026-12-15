/** Recover an explicitly persisted client preview sequence; never guess legacy order. */
export function orderedClientRows<T>(rows: readonly T[]): T[] {
    const ranks = rows.map(row => row && typeof row === "object" && "sort_order" in row ? row.sort_order : undefined);
    if (ranks.some(rank => typeof rank !== "number" || !Number.isInteger(rank) || rank < 0 || rank > 2147483647)
        || new Set(ranks).size !== rows.length) return [...rows];
    return rows.map((row, index) => ({ row, rank: ranks[index] as number }))
        .sort((a, b) => a.rank - b.rank).map(entry => entry.row);
}
