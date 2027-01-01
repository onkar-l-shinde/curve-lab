"use client";
import { useEffect, useRef, useState } from "react";
import { answer, EngineError } from "./engine";
import { BROWSER } from "./mode";

export class ApiError extends Error {}
export async function call<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const r = await raw(path, body, signal);
  return r.json();
}
export async function raw(path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  let r: Response;
  try {
    r = BROWSER ? await answer(path, body, signal) : await fetch(`/api/${path}`, body === undefined ? { signal } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    if (e instanceof EngineError) throw new ApiError(e.message);
    throw new ApiError(`${BROWSER ? "The site" : "The calculation server"} could not be reached. Check your connection and try again.`);
  }
  if (!r.ok) {
    let msg = `The calculation returned an error (${r.status}).`;
    try {
      const d = (await r.json()).detail;
      msg = typeof d === "string" ? d : Array.isArray(d) ? d.map((x) => `${x.loc.slice(1).join(" ")}: ${x.msg}`).join("; ") : msg;
    } catch { /* keep the generic message */ }
    throw new ApiError(msg);
  }
  return r;
}

const cache = new Map<string, unknown>();
/** Fetch when `path` and `body` are ready (null = wait). While loading, the previous result stays available:
 * `loading` is true from the very first render after a change, and `other` says that result is for a different portfolio. */
export function useApi<T>(path: string | null, body?: unknown, delay = 0) {
  const key = path === null || body === null ? null : path + (body === undefined ? "" : JSON.stringify(body));
  const owner = JSON.stringify((body as { holdings?: unknown } | null | undefined)?.holdings) ?? "";
  const [s, set] = useState<{ data?: T; error?: string; key?: string; owner?: string }>({});
  const [n, retry] = useState(0);
  const b = useRef(body), o = useRef(owner);
  b.current = body; o.current = owner;
  useEffect(() => {
    if (key === null) { set({}); return; }
    if (cache.has(key)) { set({ data: cache.get(key) as T, key, owner: o.current }); return; }
    const ac = new AbortController(), mine = o.current;
    set((p) => ({ data: p.data, owner: p.owner }));
    const id = setTimeout(() => {
      call<T>(path!, b.current, ac.signal).then(
        (data) => { if (cache.size > 80) cache.clear(); cache.set(key, data); set({ data, key, owner: mine }); },
        (e) => { if (e.name !== "AbortError") set({ error: e.message, key }); });
    }, delay);
    return () => { clearTimeout(id); ac.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, n]);
  const loading = key !== null && s.key !== key;
  return { data: key === null ? undefined : s.data, error: loading ? undefined : s.error, loading, other: loading && s.data !== undefined && s.owner !== owner, retry: () => { set((p) => ({ data: p.data, owner: p.owner })); retry((x) => x + 1); } };
}

/** Labels that belong to a result (such as the portfolio name) change together with it, never before. */
export function useSettled<T>(busy: boolean, value: T): T {
  const r = useRef(value);
  if (!busy) r.current = value;
  return r.current;
}
