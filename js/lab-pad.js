/* =====================================================================
 * js/lab-pad.js — แป้นค่าแล็บ: ค่าที่ควรดูของยานี้ · ใส่ค่าโดยแตะชิป · ค่าที่คำนวณได้ (CrCl / Ca / phenytoin)
 *   ฟังก์ชันล้วน (ไม่แตะ DOM) — ช่องข้อความ "ค่าอ้างอิง" ยังเป็นแหล่งข้อมูลเดียว
 *   สูง/ต่ำ = เกณฑ์ทั่วไปของผู้ใหญ่ ใช้ดึงสายตาเท่านั้น (ยึดช่วงอ้างอิงของห้องแล็บ รพ.)
 * ===================================================================== */
import { labText, labValue, isTopical } from "./clinical-parse.js";
import { renalDoseFor } from "./renal-dose.js";

/** out = ข้อความที่เขียนลงช่อง · names = คำที่ใช้อ่านค่า (regex) · min/max = ช่วงที่เป็นไปได้ · lo/hi = เกณฑ์ทั่วไปผู้ใหญ่ */
export const LABS = Object.freeze([
  { key: "scr", label: "SCr", unit: "mg/dL", names: ["scr", "s\\.?cr", "cr", "creatinine"], min: 0.1, max: 20, hint: "ถ้าเป็น µmol/L ให้หาร 88.4" },
  { key: "k", label: "K", unit: "mEq/L", names: ["k\\+?", "potassium"], min: 1.5, max: 9, lo: 3.5, hi: 5 },
  { key: "na", label: "Na", unit: "mEq/L", names: ["na\\+?", "sodium"], min: 100, max: 185, lo: 135, hi: 145 },
  { key: "inr", label: "INR", unit: "", names: ["inr"], min: 0.5, max: 15 },
  { key: "dtx", label: "DTX", unit: "mg/dL", names: ["dtx", "fbs", "glucose"], min: 10, max: 1500, lo: 70, hi: 180 },
  { key: "plt", label: "Plt", unit: "×10³/µL", bare: true, names: ["plt", "platelets?"], min: 1, max: 2000, lo: 150, hi: 450 },
  { key: "hb", label: "Hb", unit: "g/dL", names: ["hb", "hemoglobin"], min: 2, max: 25 },
  { key: "wbc", label: "WBC", unit: "", names: ["wbc"], min: 0.1, max: 200000 },
  { key: "anc", label: "ANC", unit: "", names: ["anc"], min: 0, max: 100000 },
  { key: "alt", label: "ALT", unit: "U/L", names: ["alt", "sgpt"], min: 1, max: 10000, hi: 40 },
  { key: "ast", label: "AST", unit: "U/L", names: ["ast", "sgot"], min: 1, max: 10000, hi: 40 },
  { key: "alb", label: "Alb", unit: "g/dL", names: ["alb", "albumin"], min: 0.5, max: 6.5, lo: 3.5 },
  { key: "mg", label: "Mg", unit: "mg/dL", names: ["(?<!\\d\\s*)mg(?!\\s*/)", "magnesium"], min: 0.3, max: 12 },
  { key: "ca", label: "Ca", unit: "mg/dL", names: ["ca", "calcium"], min: 3, max: 20, lo: 8.5, hi: 10.5 },
  { key: "vanco", label: "Vanco trough", unit: "mcg/mL", names: ["vanco(?:mycin)?\\s*trough", "trough"], min: 0.1, max: 100 },
  { key: "digoxin", label: "Digoxin level", unit: "ng/mL", names: ["digoxin"], min: 0.1, max: 15, hi: 2 },
  { key: "phenytoin", label: "Phenytoin level", unit: "mcg/mL", names: ["phenytoin", "dph", "dilantin"], min: 0.1, max: 80, lo: 10, hi: 20 },
  { key: "valproate", label: "Valproate level", unit: "mcg/mL", names: ["valproate"], min: 1, max: 300, lo: 50, hi: 100 },
  { key: "lithium", label: "Lithium level", unit: "mEq/L", names: ["lithium"], min: 0.1, max: 8, hi: 1.2 },
  { key: "theo", label: "Theophylline level", unit: "mcg/mL", names: ["theophylline"], min: 0.5, max: 80, hi: 20 },
  { key: "egfr", label: "eGFR", unit: "ml/min/1.73m²", names: ["egfr"], min: 1, max: 200 },
]);
const BY = Object.fromEntries(LABS.map((l) => [l.key, l]));
export const labDef = (k) => BY[k] ?? null;

/** ค่าที่ควรดูตามยา (เรียงตามความสำคัญ) */
const DRUG_LABS = [
  [/warfarin|orfarin/, ["inr", "hb", "alb"]],
  [/heparin|enoxaparin|clexane|bemiparin|fondaparinux/, ["plt", "scr", "hb"]],
  [/rivaroxaban|apixaban|dabigatran|edoxaban/, ["scr", "hb", "plt"]],
  [/digoxin/, ["digoxin", "k", "scr", "mg"]],
  [/vancomycin/, ["vanco", "scr"]],
  [/amikacin|gentamicin|streptomycin|kanamycin/, ["scr", "k"]],
  [/colistin|polymyxin/, ["scr"]],
  [/amphotericin/, ["k", "mg", "scr"]],
  [/phenytoin|dilantin/, ["phenytoin", "alb", "alt"]],
  [/valpro/, ["valproate", "alt", "plt"]],
  [/carbamazepine|oxcarbazepine/, ["na", "wbc", "alt"]],
  [/lithium/, ["lithium", "scr", "na"]],
  [/theophylline|aminophylline/, ["theo", "k"]],
  [/insulin|glipizide|glibenclamide|gliclazide|glimepiride/, ["dtx", "scr", "k"]],
  [/metformin|gliptin|gliflozin/, ["scr", "dtx"]],
  [/[a-z]pril\b|sartan|spironolactone|eplerenone|co-?trimoxazole|sulfamethoxazole/, ["k", "scr"]],
  [/potassium|\bkcl\b/, ["k", "scr"]],
  [/furosemide|hydrochlorothiazide|\bhctz\b|chlorthalidone|indapamide/, ["k", "na", "scr"]],
  [/calcium gluconate|calcium chloride|calcitriol|zoledron|pamidron|alendron/, ["ca", "alb", "scr"]],
  [/magnesium sul/, ["mg", "scr"]],
  [/isoniazid|rifampicin|rifampin|rifapentine|pyrazinamide|ketoconazole|statin\b|nevirapine/, ["alt", "ast"]],
  [/amiodarone/, ["alt", "k"]],
  [/methotrexate/, ["wbc", "plt", "alt", "scr"]],
  [/azathioprine|mercaptopurine|clozapine|methimazole|propylthiouracil|\bptu\b/, ["wbc", "anc", "alt"]],
  [/linezolid/, ["plt", "hb"]],
  [/steroid|prednisolone|dexamethasone|methylprednisolone|hydrocortisone/, ["dtx", "k"]],
  [/haloperidol|ondansetron|domperidone|azithromycin/, ["k", "mg"]],
];
const uniq = (a) => [...new Set(a)];
/** @returns {string[]} key ของค่าแล็บที่ควรดูสำหรับยาเหล่านี้ (ยาใช้ภายนอกไม่นับ) — ยาแรกมาก่อน */
export function labsForDrugs(names = [], max = 5) {
  const out = [];
  for (const n0 of names) {
    if (!n0 || isTopical(n0)) continue;
    const n = String(n0).toLowerCase();
    for (const [re, ks] of DRUG_LABS) if (re.test(n) && !(re.source.includes("statin") && /nystatin/.test(n))) out.push(...ks);
    if (renalDoseFor([n0], 5).length) out.push("scr"); // ยาที่ต้องปรับตามไต → ต้องรู้ SCr
  }
  return uniq(out).slice(0, max);
}

const NUMV = "(?:\\d+(?:,\\d{3})*(?:\\.\\d+)?|\\.\\.\\.|…)";
const nameRe = (d, tail = "") => new RegExp(`${tail ? "^" : "(?<![a-z])"}(?:${d.names.join("|")})\\s*(?:level)?\\s*[:=]?\\s*${NUMV}(?:\\s*(?:[a-z%][a-z/%µ]*)?\\s*(?:→|->|=>)\\s*${NUMV})*${tail}`, "i");
/** รายละเอียดของเครื่องคำนวณเดิม "(CG: อายุ …, SCr …)" ไม่ใช่ค่าแล็บปัจจุบัน */
const noCalc = (t) => String(t ?? "").replace(/\(CG:[^)]*\)/gi, "");
/** ค่าปัจจุบันในข้อความ (Plt ที่พิมพ์เต็มจำนวน → ×10³) */
export function labNow(text, key) {
  const d = BY[key];
  if (!d) return null;
  const v = labValue(noCalc(text), d.names) ?? labValue(text, d.names);
  return key === "plt" && v != null && v >= 2000 ? v / 1000 : v;
}
/** "low" | "high" | "" — เฉพาะผู้ใหญ่ (อายุ < 18 ไม่ตัดสิน) */
export function labFlag(key, v, age = null) {
  const d = BY[key];
  if (!d || v == null || (age != null && age < 18)) return "";
  return d.lo != null && v < d.lo ? "low" : d.hi != null && v > d.hi ? "high" : "";
}
export function labOut(key, v) {
  const d = BY[key];
  return `${d.label} ${v}${d.unit && !d.bare ? ` ${d.unit}` : ""}`;
}
/** ใส่ค่าลงข้อความ: มีอยู่แล้ว → แทนที่เฉพาะส่วนนั้น (รวมแนวโน้ม/หน่วยเดิม) · ยังไม่มี → ต่อท้าย */
export function setLab(text, key, value) {
  const d = BY[key], out = labOut(key, value), stale = { ca: /^corrected ca/i, phenytoin: /^corrected phenytoin/i, alb: /^corrected (?:ca|phenytoin)/i }[key]; // ค่าที่ปรับไว้จากค่าเดิม → เอาออก
  const parts = String(text ?? "").split(/,(?!\d{3}(?!\d))(?![^(]*\))\s*/).map((x) => x.trim()).filter((x) => x && !stale?.test(x));
  const re = nameRe(d);
  const only = nameRe(d, "\\s*[a-z%µ×/³²\\d.]*$"); // ทั้งส่วนเป็นค่านี้ค่าเดียว
  const i = parts.findIndex((x) => only.test(x));
  if (i >= 0) parts[i] = out;
  else {
    const j = parts.findIndex((x) => re.test(noCalc(labText(x))) && re.exec(x)?.index === re.exec(labText(x))?.index); // อยู่ปนกับข้อความอื่น → แทนเฉพาะชื่อ+ตัวเลข
    if (j >= 0) parts[j] = parts[j].replace(re, `${d.label} ${value}`);
    else parts.push(out);
  }
  return parts.join(", ");
}
/** พิมพ์เลขที่เป็นไปไม่ได้ → ข้อความเตือน (ไม่บล็อก) */
export function labIssue(key, v) {
  const d = BY[key];
  if (!d || v == null || !Number.isFinite(v)) return "";
  return v < d.min || v > d.max ? `อยู่นอกช่วงที่เป็นไปได้ (${d.min}–${d.max}) — ตรวจจุดทศนิยม/หน่วย${d.hint ? ` · ${d.hint}` : ""}` : "";
}

/* ---------- ค่าที่คำนวณได้ ---------- */
/** Cockcroft–Gault (น้ำหนักจริง) */
export function crclCG({ age, weight, scr, female }) {
  if (!(age > 0 && weight > 0 && scr > 0)) return null;
  return ((140 - age) * weight) / (72 * scr) * (female ? 0.85 : 1);
}
/**
 * น้ำหนักที่ใช้ใน Cockcroft–Gault เมื่อทราบส่วนสูง (Winter 2012): น้ำหนักน้อย → จริง · ปกติ → IBW · BMI ≥ 25 → AdjBW 0.4
 * IBW = Devine (ชาย 50 / หญิง 45.5 + 2.3 kg ต่อนิ้วที่เกิน 5 ฟุต)
 */
export function cgWeight({ weight, height, female }) {
  if (!(height >= 120 && height <= 220)) return { kg: weight, kind: "" };
  const ibw = (female ? 45.5 : 50) + 2.3 * (height / 2.54 - 60), bmi = weight / (height / 100) ** 2;
  if (bmi < 18.5 || weight <= ibw) return { kg: weight, kind: "น้ำหนักจริง" };
  return bmi >= 25 ? { kg: ibw + 0.4 * (weight - ibw), kind: "AdjBW" } : { kg: ibw, kind: "IBW" };
}
/** Bedside Schwartz (CKiD 2009) เด็ก 1–17 ปี → mL/min/1.73 m² หรือ null */
export const schwartz = ({ age, height, scr }) => (age >= 1 && age < 18 && height >= 45 && height <= 210 && scr >= 0.1 && scr <= 20 ? Math.round((0.413 * height) / scr) : null);
/** CrCl จากอายุ/น้ำหนัก/SCr ที่กรอกไว้ — ไม่ทราบเพศจึงคืนทั้งสองค่า · null = ข้อมูลไม่พอ หรืออายุ < 18 */
export function crclPair({ age, weight, scr, height = null }) {
  if (!(age >= 18 && age <= 120 && weight >= 20 && weight <= 300 && scr >= 0.1 && scr <= 20)) return null;
  const wm = cgWeight({ weight, height }), wf = cgWeight({ weight, height, female: true });
  const out = { m: Math.round(crclCG({ age, weight: wm.kg, scr })), f: Math.round(crclCG({ age, weight: wf.kg, scr, female: true })) };
  return wm.kind ? { ...out, use: { m: wm, f: wf } } : out;
}
/** CrCl ที่กรอกต่างจากที่คำนวณได้ทั้งสองเพศเกิน 25% (อาจเป็นค่าเก่า หรือพิมพ์ผิด) · น้ำหนัก ≥ 70 kg เผื่อการใช้ IBW/AdjBW */
export const crclMismatch = (crcl, pair, weight = null) => !!pair && crcl != null && (crcl < pair.f * (weight >= 70 ? 0.55 : 0.75) - 1 || crcl > pair.m * 1.25 + 1);

const r1 = (x) => Math.round(x * 10) / 10;
/** ค่าที่ปรับตาม albumin → [{ key, text, note }] */
export function albuminAdjusted(text, crcl = null, age = null) {
  const alb = labNow(text, "alb"), out = [];
  if (alb == null || alb >= 4 || alb < 0.5 || (age != null && age < 18)) return out;
  const ca = /corrected ca/i.test(text) ? null : labNow(text, "ca"), ph = /corrected phenytoin/i.test(text) ? null : labNow(text, "phenytoin");
  if (ca != null && !labIssue("ca", ca)) out.push({ key: "ca", text: `Corrected Ca ${r1(ca + 0.8 * (4 - alb))} mg/dL`, note: "Ca + 0.8 × (4 − Alb) · ผู้ป่วยวิกฤตควรใช้ ionized Ca" });
  if (ph != null && !labIssue("phenytoin", ph)) {
    if (crcl != null && crcl < 10) out.push({ key: "phenytoin", text: "", note: "Alb ต่ำและ CrCl < 10: ระดับ phenytoin รวมแปลผลไม่ได้ตรง — ควรวัด free phenytoin" });
    else out.push({ key: "phenytoin", text: `Corrected phenytoin ${r1(ph / (0.2 * alb + 0.1))} mcg/mL`, note: "Sheiner–Tozer: ค่าที่วัด ÷ (0.2 × Alb + 0.1) · อาจสูงกว่าจริง ถ้าทำได้ให้วัด free phenytoin" });
  }
  return out;
}
