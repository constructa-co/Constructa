import { roundMoney } from "./financial";

/** Public all-in rate only: Qty × Rate must reproduce the public line total to pennies. */
export function clientDisplayRate(quantity: number, lineTotal: number): { unit_rate: number | null; total_authoritative: boolean } {
    if (!Number.isFinite(quantity) || !Number.isFinite(lineTotal) || quantity <= 0) {
        return { unit_rate: null, total_authoritative: true };
    }
    for (let dp = 8; dp >= 2; dp--) {
        const candidate = Number((lineTotal / quantity).toFixed(dp));
        if (Number.isFinite(candidate) && roundMoney(quantity * candidate) === lineTotal) {
            return { unit_rate: candidate, total_authoritative: false };
        }
    }
    return { unit_rate: null, total_authoritative: true };
}
