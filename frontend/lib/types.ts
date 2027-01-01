export interface Holding {
  id: string; lot?: string; description: string; face: number; coupon: number; maturity: string; issue?: string | null; freq: number;
  purchase_date?: string | null; purchase_price?: number | null; market_price?: number | null; zspread: number;
}
export interface Demo { key: string; name: string; summary: string; holdings: Holding[] }
export interface Meta {
  model: string;
  first: string; last: string; age_days: number; stale: boolean; refresh_error: boolean; n: number; retrieved_at: string | null; tenors: string[];
  sources: Record<string, { source: string; url: string; retrieved_at: string; first: string; last: string; rows: number; units: string }>;
  coverage: Record<string, { first: string; last: string; n: number }>;
  events: { key: string; name: string; start: string; end: string }[]; strategies: Record<string, string>; objectives: Record<string, string>;
}
export interface CurveRow { tenor: string; t: number; par: number; zero: number; forward: number; from: number; df: number; chg_day: number | null; chg_week: number | null; chg_month: number | null }
export interface CurveRes {
  date: string; exact: boolean; rows: CurveRow[]; missing: string[]; max_t: number; min_t: number;
  dense: { t: number[]; par: number[]; zero: number[]; forward: number[]; df: number[] }; spreads: { s2s10: number | null; s3m10: number | null };
}
export interface Attr { id: string; description: string; pnl: number }
export interface Scenario {
  key: string; name: string; definition: string; feasible: boolean; size_bp?: number; shock_bp?: number[]; pnl?: number; loss?: number; loss_pct?: number; remaining_value?: number;
  distance?: number; by_security?: Attr[]; by_tenor?: { tenor: string; pnl: number }[]; target_error?: number; verified?: boolean; max_loss_in_limits?: number; gaussian_tail?: number;
  solver?: { start: string; distance: number; ok: boolean; iterations: number; used?: boolean; scale?: number }[];
}
export interface ReverseRes {
  value: number; target_loss: number; target_pct: number; horizon: number; tenors: string[]; scenarios: Scenario[]; asof: string; base_par: number[];
  historical: {
    n_windows: number; n_breaches: number; frequency: number; n_independent: number; k_independent: number; wilson95: [number, number]; excluded: number; excluded_why: string; first: string; last: string; n_episodes: number;
    worst: { loss: number; loss_pct: number; start: string; end: string; shock_bp: number[] }; hist: { counts: number[]; edges: number[] };
    episodes: { from: string; to: string; windows: number; worst_loss: number; worst_start: string; worst_end: string }[];
  };
  nearest: { start: string; end: string; distance: number; similarity: number; loss: number; breached: boolean; shock_bp: number[] }[];
  calibration: { n_days: number; from: string; to: string; shrinkage: number; condition_number: number; scaling: string };
  heatmap: { level: number[]; slope: number[]; pnl_pct: number[][] }; limits: { max_move_bp: number; allow_negative: boolean };
}
export interface HoldingRes {
  id: string; description: string; face: number; coupon: number; maturity: string; years: number; value: number; accrued: number; clean_price: number; ytm: number; modified: number;
  eff_duration: number; convexity: number; dv01: number; weight: number; risk_share: number; zspread: number; priced_from: string; gain: number | null; krdv01: number[];
}
export interface VarRes { var95: number; var99: number; es95: number; es99: number; n: number; n_independent: number; excluded: number; excluded_why: string; from: string; to: string; counts: number[]; edges: number[] }
export interface PortfolioRes {
  asof: string; value: number; principal: number; accrued: number; coupon_total: number; coupon_12m: number; cost: number | null; cost_coverage: number; gain: number | null; irr: number; wam: number;
  modified: number; eff_duration: number; convexity: number; dv01: number; krdv01: { tenor: string; v: number }[]; holdings: HoldingRes[]; buckets: { bucket: string; value: number; dv01: number }[];
  calendar: { year: number; coupon: number; principal: number }[]; schedule: { date: string; id: string; coupon: number; principal: number }[]; concentration: { year: number; share: number };
  sensitivity: { bp: number[]; pnl: number[] }; var: Record<string, VarRes>;
}
