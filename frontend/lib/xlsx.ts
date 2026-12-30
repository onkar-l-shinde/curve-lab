/** Minimal reader for the first sheet of an .xlsx file. Runs in the browser, so the file is never uploaded. */
const MAX_INFLATED = 8 * 1024 * 1024;

async function unzip(buf: ArrayBuffer): Promise<(name: string) => Promise<string | null>> {
  const v = new DataView(buf), b = new Uint8Array(buf);
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("not a zip file");
  const files = new Map<string, { method: number; size: number; at: number }>();
  for (let i = 0, p = v.getUint32(e + 16, true); i < v.getUint16(e + 10, true); i++) {
    const n = v.getUint16(p + 28, true);
    files.set(new TextDecoder().decode(b.subarray(p + 46, p + 46 + n)), { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) });
    p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  let total = 0;
  return async (name) => {
    const f = files.get(name);
    if (!f) return null;
    const s = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), raw = b.slice(s, s + f.size);
    if (f.method === 0) return new TextDecoder().decode(raw);
    const r = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader(), d = new TextDecoder();
    let out = "";
    for (;;) {
      const { done, value } = await r.read();
      if (done) return out + d.decode();
      if ((total += value.length) > MAX_INFLATED) { await r.cancel(); throw new Error("too large"); }
      out += d.decode(value, { stream: true });
    }
  };
}

const col = (ref: string) => [...ref.replace(/[^A-Z]/g, "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

export async function readXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const get = await unzip(buf);
  const xml = async (n: string) => { const t = await get(n); return t === null ? null : new DOMParser().parseFromString(t, "application/xml"); };
  const all = (x: Document | Element | null, tag: string) => (x ? [...x.getElementsByTagNameNS("*", tag)] : []);
  const book = await xml("xl/workbook.xml"), rels = await xml("xl/_rels/workbook.xml.rels"), styles = await xml("xl/styles.xml");
  const rid = [...(all(book, "sheet")[0]?.attributes ?? [])].find((a) => a.localName === "id" && a.prefix)?.value;
  const target = all(rels, "Relationship").find((r) => r.getAttribute("Id") === rid)?.getAttribute("Target") ?? "worksheets/sheet1.xml";
  const sheet = await xml(target.startsWith("/") ? target.slice(1) : `xl/${target}`);
  if (!sheet) throw new Error("no sheet");
  const text = (x: Element) => all(x, "t").filter((t) => t.parentElement?.localName !== "rPh").map((t) => t.textContent).join("");
  const shared = all(await xml("xl/sharedStrings.xml"), "si").map(text);
  const custom = new Map(all(styles, "numFmt").map((f) => [f.getAttribute("numFmtId"), f.getAttribute("formatCode") ?? ""]));
  // Excel stores dates as day counts and 4.25% as 0.0425; the cell style says which is which.
  const kinds = all(all(styles, "cellXfs")[0] ?? null, "xf").map((x) => {
    const id = Number(x.getAttribute("numFmtId")), code = (custom.get(String(id)) ?? "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
    return id === 9 || id === 10 || code.includes("%") ? "pct" : (id >= 14 && id <= 22) || /[ymd]/i.test(code) ? "date" : "";
  });
  const epoch = /^(1|true)$/.test(all(book, "workbookPr")[0]?.getAttribute("date1904") ?? "") ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const rows: string[][] = [];
  all(sheet, "row").forEach((r, k) => {
    const out: string[] = [], line = Number(r.getAttribute("r") ?? k + 1);
    if (line > 5000) return;
    all(r, "c").forEach((c, i) => {
      const t = c.getAttribute("t"), v = all(c, "v")[0]?.textContent ?? "", n = Number(v), kind = kinds[Number(c.getAttribute("s") ?? 0)];
      const at = c.getAttribute("r") ? col(c.getAttribute("r")!) : i;
      if (at > 200) return;
      out[at] = t === "s" ? shared[n] ?? "" : t === "inlineStr" ? text(c) : (t && t !== "n") || v === "" ? v : kind === "date" ? new Date(epoch + Math.floor(n) * 864e5).toISOString().slice(0, 10) : kind === "pct" ? String(+(n * 100).toPrecision(12)) : v;
    });
    rows[line - 1] = Array.from(out, (x) => x ?? "");
  });
  return Array.from(rows, (r) => r ?? []); // blank rows stay, so error messages can quote Excel's row numbers
}
