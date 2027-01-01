// Runs the Python calculation engine inside the visitor's browser, off the page's own thread.
import { loadPyodide } from "./py/pyodide.mjs";

const PY = new URL("./py/", import.meta.url).href, APP = "/home/pyodide/app";
const GROUPS = { core: ["numpy", "pandas", "scipy", "pydantic"], optimise: ["cvxpy-base", "clarabel"], "report.pdf": ["matplotlib", "pillow", "charset-normalizer", PY + "REPORTLAB"] };

// Try a dropped download again, and count bytes so the page can show honest progress.
const real = self.fetch.bind(self);
async function retry(...a) {
  for (let n = 0; ; n++) {
    try { return await real(...a); } catch (e) { if (n === 2) throw e; await new Promise((ok) => setTimeout(ok, 500 * 3 ** n)); }
  }
}
self.fetch = async (...a) => {
  const r = await retry(...a);
  if (!r.ok || !r.body) return r;
  const count = new TransformStream({ transform(chunk, c) { self.postMessage({ got: chunk.byteLength }); c.enqueue(chunk); } });
  return new Response(r.body.pipeThrough(count), { status: r.status, headers: r.headers });
};

let engine;
const extra = {};
const quiet = { messageCallback() {}, errorCallback(m) { console.log(m); } };
async function load(py, names) {
  await py.loadPackage(names, quiet);
  const got = new Set(Object.keys(py.loadedPackages).map((n) => n.toLowerCase()));
  // loadPackage only logs a failed download, so check that each package arrived.
  for (const n of names) if (!n.startsWith("http") && !got.has(n)) throw new Error(`could not load ${n}`);
}
async function start(app) {
  const files = self.fetch(new URL(app, import.meta.url)).then((r) => { if (!r.ok) throw new Error(`engine files: ${r.status}`); return r.arrayBuffer(); });
  files.catch(() => {});
  const py = await loadPyodide({ indexURL: PY });
  await load(py, GROUPS.core);
  const code = await files;
  self.postMessage({ starting: true });
  py.unpackArchive(code, "zip", { extractDir: APP });
  py.runPython(`import sys\nsys.path.insert(0, "${APP}")\nfrom backend.api.calc import dispatch`);
  return { py, dispatch: py.globals.get("dispatch") };
}

let turn = Promise.resolve();
self.onmessage = ({ data }) => { turn = turn.then(() => answer(data)); };
async function answer({ id, app, path, body }) {
  let stage = "load";
  try {
    const { py, dispatch } = await (engine ??= start(app));
    const need = path.split("?")[0];
    if (need !== "core" && GROUPS[need]) await (extra[need] ??= load(py, GROUPS[need]));
    stage = "run";
    self.postMessage({ id, running: true });
    const r = dispatch(path, body), [status, type, bytes] = r.toJs();
    r.destroy();
    self.postMessage({ id, status, type, bytes }, [bytes.buffer]);
  } catch (e) {
    self.postMessage({ id, failed: stage, error: String(e?.message ?? e).slice(-2000) });
  }
}
