/**
 * D172 unused pure API for a single stage's planned crew-derived days.
 * Existing planner,
 * calendar, feasibility warnings, UI and persisted programmes are unchanged.
 */

export type CrewWorkHours =
    | { hoursBasis: "per_bill_unit"; quantity: number | null; hours: number | null }
    | { hoursBasis: "whole_job"; hours: number | null };

export interface CrewDurationInput {
    work: readonly CrewWorkHours[];
    crewSize: number | null;
    productiveHoursPerShift: number | null;
    manual?: { workingDays: number; reason: string };
}

export interface CrewDurationResult {
    basis: "one_operative_baseline" | "crew_capacity" | "incomplete";
    durationSource: "calculated" | "manual" | "incomplete";
    requiredManhours: number | null;
    calculatedWorkingDays: number | null;
    workingDays: number | null;
    shortfallManhours: number | null;
    needsReview: boolean;
    manualReason?: string;
    capacityScope: "single_stage_single_crew";
}

function nonnegative(value: number): number {
    if (!Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) throw new RangeError("Work quantities/hours must be finite nonnegative values in range.");
    return value;
}

type Decimal = { coefficient: bigint; scale: number };
const ZERO = BigInt(0);
const MAX = BigInt(Number.MAX_SAFE_INTEGER);
const power = (scale: number) => BigInt(10) ** BigInt(scale);

/** Exact decimal interpretation of each supplied number, before multiplication/addition. */
function decimal(value: number): Decimal {
    const [mantissa, exponent = "0"] = value.toString().split("e");
    const [whole, fraction = ""] = mantissa.split(".");
    const coefficient = BigInt(whole + fraction);
    const scale = fraction.length - Number(exponent);
    return scale < 0 ? { coefficient: coefficient * power(-scale), scale: 0 } : { coefficient, scale };
}

function add(a: Decimal, b: Decimal): Decimal {
    const scale = Math.max(a.scale, b.scale);
    return { coefficient: a.coefficient * power(scale - a.scale) + b.coefficient * power(scale - b.scale), scale };
}

function multiply(a: Decimal, b: Decimal): Decimal {
    return { coefficient: a.coefficient * b.coefficient, scale: a.scale + b.scale };
}

function hours(value: Decimal): number {
    if (value.coefficient > MAX * power(value.scale)) throw new RangeError("Person-hours exceed the safe range.");
    const result = Number(`${value.coefficient}e-${value.scale}`);
    if (!Number.isFinite(result) || (value.coefficient > ZERO && result === 0)) throw new RangeError("Positive person-hours cannot be represented safely.");
    return result;
}

function ceiling(work: Decimal, capacity: Decimal): number {
    const numerator = work.coefficient * power(capacity.scale);
    const denominator = capacity.coefficient * power(work.scale);
    const days = (numerator + denominator - BigInt(1)) / denominator;
    if (days > MAX) throw new RangeError("Working days exceed the safe integer range.");
    return Number(days);
}

function plain(value: unknown): value is Record<string, unknown> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

function fields(value: object, required: string[], allowed = required): void {
    if (required.some((key) => !Object.prototype.hasOwnProperty.call(value, key)) || Object.keys(value).some((key) => !allowed.includes(key))) {
        throw new TypeError("Supply only explicit duration inputs with their declared basis.");
    }
}

/** Productive hours are per operative per shift; paid minimum gang is not capacity. */
export function deriveCrewDuration(input: CrewDurationInput): CrewDurationResult {
    if (!plain(input)) throw new TypeError("Duration inputs must be a plain record.");
    fields(input, ["work", "crewSize", "productiveHoursPerShift"], ["work", "crewSize", "productiveHoursPerShift", "manual"]);
    if (!Array.isArray(input.work)) throw new TypeError("Supply explicit work-hour inputs.");
    // Match the existing programme-cost CrewSchema's 1–1000 operative domain.
    if (input.crewSize !== null && (!Number.isInteger(input.crewSize) || input.crewSize < 1 || input.crewSize > 1000)) throw new RangeError("Planned crew size must be 1–1000, or unknown.");
    if (input.productiveHoursPerShift !== null && (!Number.isFinite(input.productiveHoursPerShift) || input.productiveHoursPerShift <= 0 || input.productiveHoursPerShift > 24)) throw new RangeError("Productive hours per crew shift must be above 0 and at most 24, or unknown.");
    if (input.manual !== undefined) {
        if (!plain(input.manual)) throw new TypeError("A manual duration must be a plain record.");
        fields(input.manual, ["workingDays", "reason"]);
        if (!Number.isSafeInteger(input.manual.workingDays) || input.manual.workingDays < 0
            || typeof input.manual.reason !== "string" || !input.manual.reason.trim()) throw new TypeError("A manual duration needs nonnegative integer days and an explicit reason.");
    }
    let unknown = false;
    let total: Decimal = { coefficient: ZERO, scale: 0 };
    for (const item of input.work as readonly CrewWorkHours[]) {
        if (!plain(item)) throw new TypeError("Work-hour inputs must be plain records.");
        if (item.hoursBasis !== "per_bill_unit" && item.hoursBasis !== "whole_job") throw new TypeError("Confirm per_bill_unit or whole_job hours.");
        fields(item, item.hoursBasis === "per_bill_unit" ? ["hoursBasis", "quantity", "hours"] : ["hoursBasis", "hours"]);
        const quantity = item.hoursBasis === "per_bill_unit" ? item.quantity : 1;
        if (quantity === null || item.hours === null) unknown = true;
        if (quantity !== null) nonnegative(quantity);
        if (item.hours !== null) nonnegative(item.hours);
        if (quantity !== null && item.hours !== null) total = add(total, multiply(decimal(quantity), decimal(item.hours)));
    }
    const totalHours = hours(total); // Validate even a known part of an incomplete workload.
    const requiredManhours = unknown ? null : totalHours;
    const hasCrew = input.crewSize !== null && input.productiveHoursPerShift !== null;
    const capacity = hasCrew ? multiply(decimal(input.crewSize!), decimal(input.productiveHoursPerShift!)) : null;
    const calculatedWorkingDays = requiredManhours === 0 ? 0 : requiredManhours !== null && hasCrew
        ? ceiling(total, capacity!) : null;
    const chosenWorkingDays = input.manual?.workingDays ?? calculatedWorkingDays;
    const workingDays = chosenWorkingDays === 0 ? 0 : chosenWorkingDays;
    let shortfallManhours: number | null = null;
    if (requiredManhours !== null && capacity && workingDays !== null) {
        const available = multiply(capacity, decimal(workingDays));
        const scale = Math.max(total.scale, available.scale);
        const shortfall = total.coefficient * power(scale - total.scale) - available.coefficient * power(scale - available.scale);
        shortfallManhours = shortfall > ZERO ? hours({ coefficient: shortfall, scale }) : 0;
    }
    return {
        basis: requiredManhours === null || !hasCrew ? "incomplete" : "crew_capacity",
        durationSource: input.manual ? "manual" : calculatedWorkingDays === null ? "incomplete" : "calculated",
        requiredManhours, calculatedWorkingDays, workingDays, shortfallManhours,
        needsReview: requiredManhours === null || !hasCrew || (shortfallManhours ?? 0) > 0,
        ...(input.manual ? { manualReason: input.manual.reason } : {}),
        capacityScope: "single_stage_single_crew",
    };
}
