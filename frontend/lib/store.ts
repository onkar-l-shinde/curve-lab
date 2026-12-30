"use client";
import { create } from "zustand";
import type { Holding } from "./types";

const PF = "curvelab.portfolio", UI = "curvelab.ui";
interface S {
  ready: boolean; mode: "standard" | "advanced"; theme: "light" | "dark"; holdings: Holding[]; name: string; demo: string | null; save: boolean;
  target: number; horizon: number;
  init(): void; setMode(m: S["mode"]): void; setTheme(t: S["theme"]): void; setHoldings(h: Holding[], name?: string, demo?: string | null): void; setSave(b: boolean): void; setTarget(n: number): void; setHorizon(n: number): void; wipe(): void;
}
const read = (k: string) => { try { return JSON.parse(localStorage.getItem(k) ?? "null"); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage may be blocked; the app still works */ } };
const drop = (k: string) => { try { localStorage.removeItem(k); } catch { /* as above */ } };

/** Portfolio lives in memory. It is written to this browser only after the user opts in. */
export const useApp = create<S>((set, get) => {
  const keep = () => { const s = get(); if (s.save) write(PF, { holdings: s.holdings, name: s.name, demo: s.demo }); };
  const ui = () => write(UI, { mode: get().mode, theme: get().theme });
  return {
    ready: false, mode: "standard", theme: "light", holdings: [], name: "", demo: null, save: false, target: 10000, horizon: 20,
    init() {
      const u = read(UI), p = read(PF);
      const theme = u?.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
      document.documentElement.dataset.theme = theme;
      set({ ready: true, theme, mode: u?.mode === "advanced" ? "advanced" : "standard", ...(Array.isArray(p?.holdings) ? { holdings: p.holdings, name: p.name ?? "", demo: p.demo ?? null, save: true } : {}) });
    },
    setMode(mode) { set({ mode }); ui(); },
    setTheme(theme) { document.documentElement.dataset.theme = theme; set({ theme }); ui(); },
    setHoldings(holdings, name, demo = null) { set((s) => ({ holdings, name: name ?? (s.demo ? "Edited portfolio" : s.name || "My portfolio"), demo })); keep(); },
    setSave(save) { set({ save }); if (save) keep(); else drop(PF); },
    setTarget(target) { set({ target }); }, setHorizon(horizon) { set({ horizon }); },
    wipe() { drop(PF); drop(UI); set({ holdings: [], name: "", demo: null, save: false, target: 10000 }); },
  };
});
