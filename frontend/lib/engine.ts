"use client";
import { create } from "zustand";

// The hosted site has no server. Ready-made answers are plain files; anything else runs in a worker in this browser.

export class EngineError extends Error {}
interface Index { version: string; app: string; sizes: Record<string, number>; files: Record<string, string> }
interface Job { id: number; path: string; body?: string; signal?: AbortSignal; resolve(r: Response): void; reject(e: Error): void }

/** Loading progress in bytes; total 0 means nothing is loading. `wait` is true only while a calculation the visitor asked for needs the engine. */
export const useEngine = create<{ got: number; total: number; starting: boolean; wait: boolean }>(() => ({ got: 0, total: 0, starting: false, wait: false }));
const IDLE = { got: 0, total: 0, starting: false };

const sorted = (o: unknown): unknown => Array.isArray(o) ? o.map(sorted) : o && typeof o === "object" ? Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)])) : o;
export const answerKey = (path: string, body?: unknown) => path + (body === undefined ? "" : JSON.stringify(sorted(body)));

let index: Promise<Index> | null = null;
const getIndex = () => (index ??= fetch("/api/index.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.json() as Promise<Index>; }).catch((e) => { index = null; throw e; }));

const DAY = 864e5, utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
/** Ready-made files are written when data changes; anything counted from "today" is worked out now. */
export function forToday(path: string, d: any, now = Date.now()) {
  if (path === "meta") { const age = Math.floor(now / DAY) - utc(d.last) / DAY; return { ...d, age_days: age, stale: age > 5 }; }
  if (path === "fed") {
    const today = Math.floor((now - 5 * 36e5) / DAY) * DAY; // Washington date, as in backend/datafeed/fed.py
    const next = [d.next, ...d.upcoming.filter((m: any) => m.scheduled)].find((m) => m && utc(m.end) >= today);
    return { ...d, next: next ? { start: next.start, end: next.end, projections: next.projections, days: (utc(next.end) - today) / DAY } : null };
  }
  return d;
}

export async function answer(path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  for (let fresh = false; ; fresh = true) {
    const ix = await getIndex(), f = ix.files[answerKey(path, body)];
    signal?.throwIfAborted();
    if (!f) return run(ix, path, body === undefined ? undefined : JSON.stringify(body), signal);
    const r = await fetch(`/api/${f}`, { signal });
    if (r.status === 404 && !fresh) { index = null; continue; } // the site was republished while this page was open
    if (!r.ok) throw new Error(`${r.status}`);
    return path === "meta" || path === "fed" ? new Response(JSON.stringify(forToday(path, await r.json()))) : r;
  }
}

let worker: Worker | null = null, url = "", current: Job | null = null, seq = 0;
const queue: Job[] = [], loaded = new Set<string>();
const WARM = "core";

const asked = () => useEngine.setState({ wait: [current, ...queue].some((j) => j && j.path !== WARM) });
function stop() { worker?.terminate(); worker = null; URL.revokeObjectURL(url); loaded.clear(); useEngine.setState(IDLE); }
function fail(message: string) { const j = current; current = null; stop(); asked(); j?.reject(new EngineError(message)); void next(); }
const DOWNLOAD = "The calculator could not be downloaded. Check your connection and try again.";
const DEVICE = "This device or browser could not run the calculation. Market pages and unchanged example portfolios still work here. For your own numbers, try an up-to-date browser or a computer.";

function run(ix: Index, path: string, body?: string, signal?: AbortSignal) {
  return new Promise<Response>((resolve, reject) => {
    if (typeof WebAssembly === "undefined" || typeof Worker === "undefined" || typeof TransformStream === "undefined") { reject(new EngineError(DEVICE)); return; }
    queue.push({ id: ++seq, path, body, signal, resolve, reject });
    asked();
    void next(ix);
  });
}
/** Get the engine ready before it is needed, without showing anything. If this fails, the first real calculation tries again and reports it. */
export function warmUp() {
  if (worker || current || queue.length || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  getIndex().then((ix) => run(ix, WARM)).catch(() => {});
}
async function next(ix?: Index) {
  if (current) return;
  let job: Job | undefined;
  while ((job = queue.shift())?.signal?.aborted) job.reject(new DOMException("Cancelled", "AbortError"));
  if (!job) { asked(); return; }
  current = job;
  try { ix ??= await getIndex(); } catch { fail(DOWNLOAD); return; }
  if (!worker) {
    // Starting from a blob makes the worker follow this page's security policy, so it cannot contact other sites either.
    url = URL.createObjectURL(new Blob([`import ${JSON.stringify(`${location.origin}/engine/worker.mjs?v=${ix.version}`)};`], { type: "text/javascript" }));
    worker = new Worker(url, { type: "module" });
    worker.onmessage = onMessage;
    worker.onerror = () => fail(DEVICE);
  }
  const need = [...new Set([WARM, job.path.split("?")[0]])].filter((g) => ix!.sizes[g] && !loaded.has(g));
  need.forEach((g) => loaded.add(g));
  if (need.length) useEngine.setState({ got: 0, starting: false, total: need.reduce((a, g) => a + ix!.sizes[g], 0) });
  worker.postMessage({ id: job.id, app: ix.app, path: job.path, body: job.body });
}
function onMessage({ data: m }: MessageEvent) {
  if (m.got) { useEngine.setState((s) => ({ got: s.got + m.got })); return; }
  if (m.starting) { useEngine.setState({ starting: true }); return; }
  if (m.running) { useEngine.setState(IDLE); return; }
  if (!current || m.id !== current.id) return;
  if (m.failed) { console.log(m.error); fail(m.failed === "load" && /fetch|network|load |engine files|import/i.test(m.error) ? DOWNLOAD : DEVICE); return; }
  const j = current;
  current = null;
  asked();
  j.resolve(new Response(m.bytes, { status: m.status, headers: { "Content-Type": m.type } }));
  void next();
}
