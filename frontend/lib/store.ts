"use client";
import { create } from "zustand";
import { START, type Loss } from "./loss";
import { MAX_ROWS } from "./lots";
import type { Holding } from "./types";

const PF = "curvelab.portfolio", UI = "curvelab.ui";
/** Settings of the reverse stress test, shared by its page and the PDF report. */
export interface Stress { win: string; max: number; neg: boolean; from: string }
const STRESS: Stress = { win: "5", max: 1000, neg: true, from: "" };
/** One request body for the Overview, the Reverse Stress Test and the report, so the three always agree. `target` is in dollars. */
export const stressBody = (s: { holdings: Holding[]; horizon: number; stress: Stress }, target: number) => ({ holdings: s.holdings, target_loss: target, horizon: s.horizon, window_years: s.stress.win === "all" ? null : Number(s.stress.win), max_move: s.stress.max, allow_negative: s.stress.neg, hist_start: s.stress.from || null });
export const stressText = (b: ReturnType<typeof stressBody>) => `Target loss $${b.target_loss} over ${b.horizon} trading days; yield behaviour from ${b.window_years === null ? "all available data" : `the last ${b.window_years} year${b.window_years === 1 ? "" : "s"}`}; largest move ${b.max_move} bp at any maturity; negative yields ${b.allow_negative ? "allowed" : "not allowed"}${b.hist_start ? `; history from ${b.hist_start}` : ""}`;
interface S {
  ready: boolean; mode: "standard" | "advanced"; theme: "light" | "dark"; holdings: Holding[]; name: string; demo: string | null; save: boolean;
  loss: Loss; horizon: number; stress: Stress;
  init(): void; setMode(m: S["mode"]): void; setTheme(t: S["theme"]): void; setHoldings(h: Holding[], name?: string, demo?: string | null): boolean; setSave(b: boolean): void; setLoss(l: Loss): void; setHorizon(n: number): void; setStress(p: Partial<Stress>): void; wipe(): void;
}
const read = (k: string) => { try { return JSON.parse(localStorage.getItem(k) ?? "null"); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage may be blocked; the app still works */ } };
const drop = (k: string) => { try { localStorage.removeItem(k); } catch { /* as above */ } };

/** Portfolio lives in memory. It is written to this browser only after the user opts in. */
export const useApp = create<S>((set, get) => {
  const keep = () => { const s = get(); if (s.save) write(PF, { holdings: s.holdings, name: s.name, demo: s.demo }); };
  const ui = () => write(UI, { mode: get().mode, theme: get().theme });
  return {
    ready: false, mode: "standard", theme: "light", holdings: [], name: "", demo: null, save: false, loss: START, horizon: 20, stress: STRESS,
    init() {
      const u = read(UI), p = read(PF);
      const theme = u?.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
      document.documentElement.dataset.theme = theme;
      set({ ready: true, theme, mode: u?.mode === "advanced" ? "advanced" : "standard", ...(Array.isArray(p?.holdings) ? { holdings: p.holdings, name: p.name ?? "", demo: p.demo ?? null, save: true } : {}) });
    },
    setMode(mode) { set({ mode }); ui(); },
    setTheme(theme) { document.documentElement.dataset.theme = theme; set({ theme }); ui(); },
    /** False, and no change, if the result would be too large to calculate. Deleting is always allowed. */
    setHoldings(holdings, name, demo = null) { if (holdings.length > MAX_ROWS && holdings.length >= get().holdings.length) return false; set((s) => ({ holdings, name: name ?? (s.demo ? "Edited portfolio" : s.name || "My portfolio"), demo })); keep(); return true; },
    setSave(save) { set({ save }); if (save) keep(); else drop(PF); },
    setLoss(loss) { set({ loss }); }, setHorizon(horizon) { set({ horizon }); }, setStress(p) { set((s) => ({ stress: { ...s.stress, ...p } })); },
    wipe() { drop(PF); drop(UI); set({ holdings: [], name: "", demo: null, save: false, loss: START, horizon: 20, stress: STRESS }); },
  };
});
