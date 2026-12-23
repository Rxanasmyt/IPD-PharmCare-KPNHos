/* =====================================================================
 * js/lab-trend.js — แนวโน้มค่าแล็บของ AN เดียวกัน (จากบันทึกเดิม + ค่าที่กำลังกรอก)
 *   ฟังก์ชันล้วน (ไม่แตะ DOM)
 * ===================================================================== */
import { labsOf } from "./detail-prefill.js";

/** ชื่อมาตรฐานของค่าแล็บ (รวม Cr/SCr, trough/Vanco trough) */
const CANON = { cr: "SCr", scr: "SCr", crcl: "CrCl", egfr: "eGFR", inr: "INR", k: "K", na: "Na", mg: "Mg", bun: "BUN", alt: "ALT", ast: "AST", tb: "TB", alb: "Alb", plt: "Plt", wbc: "WBC", anc: "ANC", hb: "Hb", dtx: "DTX", fbs: "FBS", hba1c: "HbA1c", trough: "Vanco trough", "vanco trough": "Vanco trough", "vanco level": "Vanco trough", vanco: "Vanco trough", peak: "Peak" };
const canon = (name) => { const k = String(name).toLowerCase().replace(/\s+/g, " ").trim(); return CANON[k] ?? String(name).trim(); };
/** "SCr 2.5 mg/dL" → { name: "SCr", v: 2.5, unit: "mg/dL" } */
function parseLab(s) {
  const m = /^(.*?)\s+(\d+(?:\.\d+)?)(?:\s+(.+))?$/.exec(String(s));
  return m ? { name: canon(m[1]), v: Number(m[2]), unit: m[3] ?? "" } : null;
}
function labsFromLog(l) {
  const out = labsOf(l?.clinicalValues).map(parseLab).filter(Boolean);
  if (Number.isFinite(Number(l?.crcl)) && l?.crcl !== null && l?.crcl !== "" && !out.some((x) => x.name === "CrCl")) out.push({ name: "CrCl", v: Number(l.crcl), unit: "mL/min" });
  return out;
}

const daysBetween = (a, b) => { const d = (Date.parse(b) - Date.parse(a)) / 864e5; return Number.isFinite(d) ? d : Infinity; };
/** เกณฑ์ AKI ของ KDIGO มีกรอบเวลา: เพิ่ม ≥ 0.3 mg/dL ใน 48 ชม. หรือ ≥ 1.5 เท่าใน 7 วัน — นอกกรอบเวลาให้ตรวจซ้ำก่อนสรุป */
function scrFlag(all) {
  if (all.length < 2) return "";
  const last = all[all.length - 1], prev = all.slice(0, -1), eps = 1e-9;
  const up = (p) => last.v - p.v >= 0.3 - eps, ratio = (p) => last.v >= 1.5 * p.v - eps;
  if (prev.some((p) => { const d = daysBetween(p.date, last.date); return (d <= 2 && up(p)) || (d <= 7 && ratio(p)); })) return "SCr เพิ่มเข้าเกณฑ์ AKI (≥0.3 mg/dL ใน 48 ชม. หรือ ≥1.5 เท่าใน 7 วัน) — ทบทวนขนาดยาที่ขับทางไตและยาที่เป็นพิษต่อไต";
  if (prev.some((p) => up(p) || ratio(p))) return "SCr เพิ่มขึ้นจากค่าเดิม (นอกกรอบเวลา 48 ชม./7 วัน) — ตรวจซ้ำเพื่อประเมิน AKI และทบทวนขนาดยาที่ขับทางไต";
  return "";
}

/**
 * @param {object[]} history บันทึกเดิมของ AN นี้ (serviceDate, clinicalValues, crcl, _createdMs)
 * @param {{values?: string, crcl?: number|null, date?: string}} now ค่าที่กำลังกรอก (date = วันที่ให้บริการ)
 * @returns {{name: string, points: {v: number, date: string}[], now: number|null, unit: string, dir: "up"|"down"|"same"|"", flag: string}[]}
 */
export function labTrend(history, now = {}, limit = 6) {
  const series = new Map();
  const logs = [...(history ?? [])].sort((a, b) => String(a.serviceDate ?? "").localeCompare(String(b.serviceDate ?? "")) || (a._createdMs ?? 0) - (b._createdMs ?? 0));
  for (const l of logs) {
    for (const x of labsFromLog(l)) {
      const s = series.get(x.name) ?? { name: x.name, points: [], unit: "" };
      const last = s.points[s.points.length - 1];
      if (last && last.v === x.v && last.date === String(l.serviceDate ?? "")) continue; // ค่าเดิมซ้ำในวันเดียวกัน
      s.points.push({ v: x.v, date: String(l.serviceDate ?? "") });
      if (x.unit) s.unit = x.unit;
      series.set(x.name, s);
    }
  }
  const cur = new Map(labsFromLog({ clinicalValues: now.values, crcl: now.crcl }).map((x) => [x.name, x]));
  const out = [];
  for (const s of series.values()) {
    const c = cur.get(s.name);
    const pts = s.points.slice(-4);
    const base = pts[pts.length - 1].v;
    const nowV = c ? c.v : null;
    const cmp = nowV ?? (pts.length > 1 ? base : null);
    const ref = nowV !== null ? base : pts.length > 1 ? pts[pts.length - 2].v : null;
    const dir = cmp === null || ref === null ? "" : cmp > ref ? "up" : cmp < ref ? "down" : "same";
    let flag = "";
    if (s.name === "SCr") {
      const all = [...s.points, ...(nowV !== null ? [{ v: nowV, date: String(now.date ?? "") }] : [])];
      flag = scrFlag(all);
    }
    if (s.name === "CrCl" && dir === "down" && ref && cmp <= ref * 0.75) flag = "CrCl ลดลง ≥25% — ทบทวนขนาดยาที่ขับทางไต";
    if (s.name === "INR" && (nowV ?? base) > 3) flag = "INR > 3 — เสี่ยงเลือดออก";
    if (s.name === "K" && ((nowV ?? base) >= 5.5 || (nowV ?? base) < 3)) flag = (nowV ?? base) >= 5.5 ? "K สูง (≥5.5)" : "K ต่ำ (<3.0)";
    out.push({ name: s.name, points: pts, now: nowV, unit: c?.unit || s.unit, dir, flag });
  }
  const order = ["SCr", "CrCl", "eGFR", "K", "INR", "Vanco trough"];
  out.sort((a, b) => (!!b.flag - !!a.flag) || ((order.indexOf(a.name) + 1 || 99) - (order.indexOf(b.name) + 1 || 99)));
  return out.slice(0, limit);
}
