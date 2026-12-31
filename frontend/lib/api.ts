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
/** Fetch when `path` and `body` are ready (null = wait). Keeps the previous result visible while loading. */
export function useApi<T>(path: string | null, body?: unknown, delay = 0) {
  const key = path === null || body === null ? null : path + (body === undefined ? "" : JSON.stringify(body));
  const [s, set] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: key !== null });
  const [n, retry] = useState(0);
  const b = useRef(body);
  b.current = body;
  useEffect(() => {
    if (key === null) { set({ loading: false }); return; }
    if (cache.has(key)) { set({ data: cache.get(key) as T, loading: false }); return; }
    const ac = new AbortController();
    set((p) => ({ data: p.data, loading: true }));
    const id = setTimeout(() => {
      call<T>(path!, b.current, ac.signal).then(
        (data) => { if (cache.size > 80) cache.clear(); cache.set(key, data); set({ data, loading: false }); },
        (e) => { if (e.name !== "AbortError") set({ error: e.message, loading: false }); });
    }, delay);
    return () => { clearTimeout(id); ac.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, n]);
  return { ...s, retry: () => retry((x) => x + 1) };
}
