/* =====================================================================
 * js/clinical-parse.js — อ่านค่าแล็บและขนาดยาจากข้อความ (ฟังก์ชันล้วน ไม่แตะ DOM)
 *   ใช้ร่วมกันทั้งกฎทางคลินิก · ตรวจความสอดคล้อง · เติมจาก SOAP · แนวโน้มแล็บ เพื่อให้ทุกที่อ่านค่าได้ตรงกัน
 *   หลักสำคัญ: “ขนาดยา” ต้องไม่ถูกอ่านเป็น “ค่าแล็บ” (vitamin K 10 mg ≠ K 10 · digoxin 62.5 mcg ≠ ระดับยา)
 * ===================================================================== */
const str = (x) => String(x ?? "").trim();
const low = (x) => str(x).toLowerCase();
const blank = (m) => " ".repeat(m.length);

const DOSE_UNIT = "(?:mcg|µg|mg|g|ml|cc|units?|iu|amp|tab|cap|เม็ด|แคปซูล)(?![a-z])(?!\\s*[/%])";
/** ชื่อที่เป็นทั้ง “ยา” และ “ค่าแล็บ” — ถ้าตามด้วยจำนวน + หน่วยขนาดยา ถือเป็นขนาดยา */
const DOSE_NOT_LAB = new RegExp(`(?<![a-z])(?:k|potassium|โพแทสเซียม|digoxin|vanco(?:mycin)?|magnesium|sodium|calcium|phenytoin|valproate|lithium|theophylline|aminophylline)\\s*\\d+(?:\\.\\d+)?\\s*${DOSE_UNIT}`, "gi");
const GLUCOSE_FLUID = /(?<![a-z])(?:glucose|dextrose|น้ำตาล)\s*\d+(?:\.\d+)?\s*(?:%|(?:g|ml|cc|amp)(?![a-z])(?!\s*[/%]))/gi;
const VIT_K = /(?:vit(?:amin)?\.?|วิตามิน)\s*k\s*[12]?(?:\s*\d+(?:\.\d+)?)?|(?<![a-z])k[12](?:\s+\d+(?:\.\d+)?\s*mg(?!\s*\/)|(?=\s*hpo|h?po))/gi;
const K_DOSE = /(?<![a-z])(?:k|potassium)\s*\d{2,}(?:\.\d+)?\s*(?:meq|mmol)(?!\s*\/\s*l)/gi;
const COUNT_COMMA = /((?<![a-z])(?:plt|platelets?|wbc|anc|cd4)\s*[:=]?\s*)(\d{1,3}(?:,\d{3})+)(?!\d)/gi;

/** แทนขนาดยาที่ชื่อซ้ำกับแล็บด้วยช่องว่าง (ความยาวเท่าเดิม — ใช้ตำแหน่งในข้อความเดิมต่อได้) */
export const maskDoses = (text) => String(text ?? "").replace(VIT_K, blank).replace(DOSE_NOT_LAB, blank).replace(GLUCOSE_FLUID, blank).replace(K_DOSE, blank);
/** ข้อความสำหรับอ่านค่าแล็บ: ตัดขนาดยาออก และรวมเลขที่มีจุลภาค (Plt 45,000 → 45000) */
export const labText = (text) => maskDoses(text).replace(COUNT_COMMA, (m, a, n) => a + n.replace(/,/g, ""));

/**
 * ค่าแล็บที่พบในข้อความ (ชื่อใดชื่อหนึ่ง) เช่น labValue(t, ["k"]) → 5.8 · ถ้าเขียนเป็นแนวโน้ม "INR 1.2 → 5.6" ใช้ค่าล่าสุด
 * ค่าเป้าหมาย ("target INR 2-3") ไม่นับ
 */
export function labValue(text, names) {
  const t = labText(text);
  for (const n of names) {
    const re = new RegExp(`(target|goal|เป้าหมาย|keep)?\\s*(?<![a-z])${n}\\s*(?:level)?\\s*[:=]?\\s*(\\d+(?:\\.\\d+)?)((?:\\s*(?:[a-z%][a-z/%µ]*)?\\s*(?:→|->|=>)\\s*\\d+(?:\\.\\d+)?)*)`, "gi");
    for (const m of t.matchAll(re)) {
      if (m[1]) continue;
      const trend = [...(m[3] ?? "").matchAll(/(?:→|->|=>)\s*(\d+(?:\.\d+)?)/g)];
      return Number(trend.length ? trend[trend.length - 1][1] : m[2]);
    }
  }
  return null;
}

/* ---------- อายุของทารก ---------- */
// ไม่นับ "หมดอายุ 6 เดือน" · "อายุ 72 วันที่ 5" · "เด็ก 3 วันก่อนมีไข้"
export const INFANT = /(?:(?<!หมด)อายุ|(?<![a-z])age|ทารก|เด็ก)\s*[:=]?\s*(\d{1,3})\s*(เดือน|months?|mo(?![a-z])|สัปดาห์|weeks?|วัน|days?)(?!\s*(?:ที่|นี้|ก่อน|แล้ว|หลัง|ago))/i;
/** "อายุ 8 เดือน" → 0 · "อายุ 18 เดือน" → 1 (ปีเต็ม) · ไม่ได้เขียนเป็นเดือน/สัปดาห์/วัน → null */
export function infantYears(text) {
  const m = INFANT.exec(String(text ?? ""));
  if (!m) return null;
  return Math.floor(Number(m[1]) / (/^(?:เดือน|mo)/i.test(m[2]) ? 12 : /^(?:สัปดาห์|week)/i.test(m[2]) ? 52 : 365));
}

/* ---------- ขนาดยา ---------- */
const N = "\\d+(?:\\.\\d+)?";
const uncomma = (t) => str(t).replace(/μ/g, "µ").replace(/(?<![\d.])\d{1,3}(?:,\d{3})+(?!\d)/g, (x) => x.replace(/,/g, ""));
const toMg = (n, u) => (/^g$/i.test(u) ? n * 1000 : /^mg$/i.test(u) ? n : n / 1000);
const AMOUNT = new RegExp(`(?:(${N})\\s*(?:mcg|µg|mg|g)?\\s*[-–]\\s*)?(${N})\\s*(mcg|µg|mg|g)(?![a-z])(\\s*/\\s*kg)?`, "i");
const PER_DAY = /\/\s*(?:วัน|day|d)(?![a-z])|ต่อวัน|(?:mg|g|mcg)\s*(?:per|a)\s*day/i;

/** ความถี่ทุกค่าที่พบ (ครั้ง/วัน) เช่น "q18–24h" → [1.33, 1] · "bid–tid" → [2, 3] */
function freqs(t) {
  const s = low(t), out = [];
  if (PER_DAY.test(s)) return [1];
  for (const m of s.matchAll(new RegExp(`\\bq\\s*(${N})(?:\\s*[-–]\\s*(${N}))?\\s*(?:h|hr|ชม)`, "g"))) { out.push(24 / Number(m[1])); if (m[2]) out.push(24 / Number(m[2])); }
  for (const m of s.matchAll(/ทุก\s*(\d+)\s*(ชม|ชั่วโมง|วัน)/g)) out.push(m[2] === "วัน" ? 1 / Number(m[1]) : 24 / Number(m[1]));
  for (const m of s.matchAll(/วันละ\s*(\d+)\s*(?:ครั้ง|เวลา)|(\d+)\s*(?:ครั้ง|เวลา)\s*(?:\/|ต่อ)\s*วัน/g)) out.push(Number(m[1] ?? m[2]));
  for (const m of s.matchAll(/(?:(\d+)(?:\s*[-–]\s*(\d+))?\s*ครั้ง\s*(?:\/|ต่อ)\s*สัปดาห์|สัปดาห์ละ\s*(\d+)\s*ครั้ง)/g)) { out.push(Number(m[1] ?? m[3]) / 7); if (m[2]) out.push(Number(m[2]) / 7); }
  if (/\b(?:bid|b\.i\.d)\b|twice (?:a day|daily)/.test(s)) out.push(2);
  if (/\b(?:tid|t\.i\.d)\b|three times (?:a day|daily)/.test(s)) out.push(3);
  if (/\b(?:qid|q\.i\.d)\b|four times (?:a day|daily)/.test(s)) out.push(4);
  if (/\b(?:eod|qod)\b|วันเว้นวัน/.test(s)) out.push(0.5);
  if (/once weekly/.test(s)) out.push(1 / 7);
  const vx = /(?:ml|cc|มล\.?|ช้อนชา|ชช\.?|tsp|ช้อนโต๊ะ|tbsp)\s*[x×*]\s*(\d)(?!\d)/.exec(s); // 5 ml x 3 pc
  if (!out.length && vx) out.push(Number(vx[1]));
  const x = /(?<![\d.])\d+(?:\.\d+)?\s*[x×*]\s*(\d)(?!\d|\s*(?:mg|g|mcg|วัน|day))/.exec(s); // 1x3 pc
  if (!out.length && x) out.push(Number(x[1]));
  if (!out.length && /\b(?:od|qd|once daily|daily|q24|hs)\b|ก่อนนอน|วันละครั้ง/.test(s)) out.push(1);
  return out;
}
/** ครั้งต่อวัน จากความถี่ (q8h = 3, bid = 2, 1x3 = 3 …) — ช่วง "q4–6h" ใช้ค่าห่างสุด · ไม่ทราบ = null */
export function perDay(t) {
  const f = freqs(t);
  return f.length ? Math.min(...f) : null;
}
/** จำนวนเม็ดต่อครั้ง ("500 mg 2 tab q6h", "500 mg 2x4") — ไม่ระบุ = 1 */
function unitsPerDose(t) {
  const m = new RegExp(`(?:mg|mcg|g)(?![a-z]).*?(?<![\\d.])(${N})\\s*(?:tabs?|เม็ด|caps?|แคปซูล|[x×*]\\s*\\d(?!\\d))`, "i").exec(t);
  return m && Number(m[1]) > 0 && Number(m[1]) <= 20 ? Number(m[1]) : 1;
}
/* ยาน้ำ: ความเข้มข้น + ปริมาตรต่อครั้ง เช่น "120 mg/5 ml 10 ml q6h" = 240 mg/ครั้ง (ช้อนชา 5 ml · ช้อนโต๊ะ 15 ml) */
const CONC = new RegExp(`(${N})\\s*(mcg|µg|mg|g)\\s*(?:\\/|ต่อ)\\s*(${N})?\\s*(?:ml|cc|มล\\.?|tsp|ช้อนชา)`, "i");
const VOL = new RegExp(`(${N})\\s*(ml|cc|มล\\.?|tsp|ช้อนชา|ชช\\.?|tbsp|ช้อนโต๊ะ)(?!\\s*\\/)`, "i");
function liquidMg(s) {
  const c = CONC.exec(s);
  if (!c) return null;
  const v = VOL.exec(s.slice(0, c.index) + " " + s.slice(c.index + c[0].length));
  if (!v) return null;
  const per = Number(c[3] ?? 1) * (/tsp|ช้อนชา/i.test(c[0]) ? 5 : 1);
  const ml = Number(v[1]) * (/tsp|ช้อนชา|ชช/i.test(v[2]) ? 5 : /tbsp|ช้อนโต๊ะ/i.test(v[2]) ? 15 : 1);
  return per > 0 ? (toMg(Number(c[1]), c[2]) / per) * ml : null;
}
/** ขนาดที่เขียนเป็นปริมาตรอย่างเดียว ("10 ml q6h") + ความเข้มข้นจากชื่อยา ("Paracetamol syr 120 mg/5 ml") → ข้อความที่คำนวณได้ */
export function withStrength(dose, drugName) {
  const d = str(dose), c = CONC.exec(str(drugName));
  return c && !AMOUNT.test(d) && VOL.test(d) ? `${c[0]} ${d}` : d;
}
/** ช่วงปริมาณยาต่อครั้ง (mg) → [ต่ำ, สูง] · ขนาด mg/kg ต้องมีน้ำหนัก ไม่เช่นนั้น = null (ไม่อ่าน "1 mg/kg" เป็น 1 mg) */
function amountRange(t, weight = null) {
  const s = uncomma(t), liq = liquidMg(s), m = AMOUNT.exec(s);
  if (liq != null) return [liq, liq];
  if (!m) return null;
  let hi = toMg(Number(m[2]), m[3]), lo = m[1] ? toMg(Number(m[1]), m[3]) : hi;
  if (lo > hi) lo = hi; // "100 mcg–1 mg": หน่วยต่างกัน ใช้ค่าหลัง
  if (m[4]) { if (!(Number(weight) > 0)) return null; lo *= Number(weight); hi *= Number(weight); }
  const u = unitsPerDose(s);
  return [lo * u, hi * u];
}
/** ปริมาณยาต่อครั้ง (mg) — ไม่ทราบ = null */
export function amountMg(t, weight = null) {
  const r = amountRange(t, weight);
  return r ? r[1] : null;
}
/** ขนาดต่อวัน (mg) เช่น "1 g q6h" → 4000 · "15 mg/kg q12h" + น้ำหนัก 60 → 1800 · ไม่ทราบความถี่ → null */
export function dailyMg(t, weight = null) {
  const a = amountMg(t, weight), f = perDay(t);
  return a != null && f != null ? a * f : null;
}

const routeOf = (s) => (/\b(?:iv|inj)\b|ฉีด/i.test(s) ? "iv" : /\b(?:po|oral|tab|cap)\b|กิน/i.test(s) ? "po" : "");
/**
 * ขนาดที่เสนอ อยู่ในช่วงที่ตารางอ้างอิงแนะนำหรือไม่
 * @returns {boolean|null} true = อยู่ในช่วง · false = ไม่ตรงทุกสูตรในตาราง · null = เทียบไม่ได้ (ไม่เตือน)
 */
export function doseFits(rec, ref, weight = null) {
  const a = amountRange(rec, weight);
  if (!a) return null;
  const f = perDay(rec), rt = routeOf(rec);
  let compared = false;
  for (const seg of str(ref).replace(/สูตร[^:)]*:/g, " ").split(/[·;()]|\s\/\s|แล้ว|หรือ/)) {
    if (/ครั้งแรก|loading|ไม่ใช้/i.test(seg)) continue;
    const b = amountRange(seg, weight);
    if (!b) { if (AMOUNT.test(seg)) return null; continue; } // mg/kg แต่ไม่ทราบน้ำหนัก
    const sr = routeOf(seg);
    if (rt && sr && rt !== sr) continue;
    const lo = /สูงสุด|≤|ไม่เกิน/.test(seg) ? 0 : b[0], hi = b[1];
    const within = (x, y) => y >= lo * 0.89 && x <= hi * 1.11;
    if (PER_DAY.test(seg)) {
      if (f == null) return null;
      compared = true;
      if (within(a[1] * f, a[1] * f)) return true;
      continue;
    }
    compared = true;
    const sf = freqs(seg);
    const okF = f == null || !sf.length || (f <= Math.max(...sf) * 1.01 && f >= Math.min(...sf) * 0.99);
    if (okF && within(a[0], a[1])) return true;
  }
  return compared ? false : null;
}

/** แปลงขนาด mg/kg ในข้อความอ้างอิงเป็น mg ตามน้ำหนัก → "1 mg/kg ≈ 60 mg" (ช่วยคำนวณ ไม่เติมลงฟอร์ม) */
export function perKgHint(text, weight) {
  const w = Number(weight);
  if (!(w > 0)) return "";
  const out = [];
  const r = (n) => (Math.round(n * 10) / 10).toLocaleString("en-US");
  for (const m of str(text).matchAll(new RegExp(`(?:(${N})\\s*[-–]\\s*)?(${N})\\s*(mcg|mg|g)\\s*/\\s*kg`, "gi"))) {
    const s = `${m[1] ? `${m[1]}–` : ""}${m[2]} ${m[3]}/kg ≈ ${m[1] ? `${r(m[1] * w)}–` : ""}${r(m[2] * w)} ${m[3]}`;
    if (!out.includes(s)) out.push(s);
  }
  return out.join(" · ");
}

/* ---------- รูปแบบยา ---------- */
const TOPICAL = /\beye\b|\bear\b|ophth|\botic\b|cream|ointment|\bpaste\b|\boint\b|\bgel\b|lotion|shampoo|topical|\bnasal\b|หยอดตา|หยอดหู|ป้ายตา|ครีม|ขี้ผึ้ง|ทาผิว|แชมพู/;
/** ยาใช้ภายนอก/เฉพาะที่ (หยอดตา ครีม ฯลฯ) — ไม่ใช้กฎของยาที่ดูดซึมเข้าร่างกาย */
export const isTopical = (name) => TOPICAL.test(low(name));

/** INR ใช้ติดตาม warfarin — ยาต้านการแข็งตัวชนิดอื่น (LMWH/heparin/DOAC) ที่ไม่มี warfarin ร่วม ไม่ต้องทวงค่า INR */
export const inrRelevant = (names) => /warfarin|orfarin/i.test(names) || !/heparin|enoxaparin|clexane|bemiparin|fondaparinux|rivaroxaban|apixaban|dabigatran|edoxaban/i.test(names);
