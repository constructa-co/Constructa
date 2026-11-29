export interface EstimateLineComponent {
    id: string;
    estimate_line_id: string;
    component_type: "labour" | "plant" | "material" | "consumable" | "temp_works" | "subcontract" | "consultancy";
    description: string;
    quantity: number;
    unit: string;
    unit_rate: number;
    line_total: number;
    manhours_per_unit: number;
    total_manhours: number;
    sort_order: number;
    /** D134: waste % on a material resource (0 = none). Internal; read as 0 when absent. */
    waste_pct?: number | null;
}

export interface EstimateLine {
    id: string;
    estimate_id: string;
    description: string;
    quantity: number;
    unit: string;
    unit_rate: number;
    line_total: number;
    trade_section: string;
    line_type: string;
    cost_library_item_id?: string | null;
    mom_item_code?: string | null;
    notes?: string | null;
    pricing_mode: "simple" | "buildup";
    /** True when a £0 simple line is deliberately in scope but not charged (CON-068). */
    included?: boolean;
    estimate_line_components: EstimateLineComponent[];
    client_ref?: string | null;
}

export interface Estimate {
    id: string;
    project_id: string;
    version_name: string;
    overhead_pct: number;
    profit_pct: number;
    risk_pct: number;
    prelims_pct: number;
    discount_pct: number;
    discount_reason: string;
    /** Null or absent = predates the choice = compounded. Read via resolveMarkupMethod. */
    markup_method?: string | null;
    total_cost: number;
    is_active: boolean;
    is_client_boq?: boolean;
    client_boq_filename?: string | null;
    estimate_lines: EstimateLine[];
}

export interface CostLibraryItem {
    id: string;
    code: string;
    description: string;
    unit: string;
    base_rate: number;
    category: string;
}

export interface LabourRate {
    id: string;
    trade: string;
    role: string;
    day_rate: number;
    hourly_rate: number;
    region: string;
    organization_id: string | null;
    is_system_default: boolean;
}

export interface RateBuildup {
    id: string;
    name: string;
    unit: string;
    built_up_rate: number;
    trade_section: string;
    components: { type: string; description: string; quantity: number; unit: string; unit_rate: number; manhours_per_unit: number; waste_pct?: number }[];
    total_manhours_per_unit: number;
}
