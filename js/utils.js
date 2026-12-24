/* =====================================================================
 * js/utils.js — ฟังก์ชันช่วยทั่วไป: escape HTML, วันที่ท้องถิ่น, normalize,
 * debounce, หารปลอดภัย, คัดลอก, export CSV/JSON, สร้างข้อความสรุป, แปล error ภาษาไทย
 * ===================================================================== */

import {
  DETECTION_SOURCES, OUTCOMES, SEVERITY_LEVELS, RISK, USERNAME_EMAIL_DOMAIN,
  DRP_CATEGORIES, DRP_DETAIL_FORMS, ACTIVITY_FORMS, NARANJO_QUESTIONS, naranjoScore, naranjoLevel,
  TECH_DEVICES, MAX_TECH_CHECKS, techScore, techVerdict, CLINICAL_OUTCOMES, COST_TYPES, PATIENT_LIMITS,
} from "./constants.js";
import { maskDoses, inrRelevant, infantYears } from "./clinical-parse.js";
import { cleanAssess, assessParts } from "./adr-assess.js";
import { draftItems, flowTyped, hasText } from "./soap-draft.js";

/* ---------- ความปลอดภัย (XSS) ---------- */
const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" };
/** escape ทุกค่าที่มาจากผู้ใช้/ฐานข้อมูลก่อนแทรกลง innerHTML */
export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"'`]/g, (c) => HTML_ESCAPES[c]);
}

/* ---------- Safe fallbacks ---------- */
export const str = (v) => (typeof v === "string" ? v : v === null || v === undefined ? "" : String(v));
export const arr = (v) => (Array.isArray(v) ? v.filter((x) => x !== null && x !== undefined) : []);
export const bool = (v) => v === true;
export const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
export const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

/* ---------- วันที่ตามเวลาเครื่อง (ไม่ใช้ toISOString เพื่อเลี่ยงวันเลื่อนช่วง 00:00–06:59 ICT) ---------- */
const pad2 = (n) => String(n).padStart(2, "0");
export function toLocalDateString(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export function getTodayLocalDateString() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export function getCurrentLocalMonthString() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}
/** จำนวนวันในเดือน (month = 1..12) */
export function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}
/** ช่วงวันที่ (YYYY-MM-DD) สำหรับ period: month "2026-12" | quarter "2026-Q4" | year "2026" */
export function getPeriodRange(type, value) {
  const now = new Date();
  try {
    if (type === "month") {
      const [y, m] = String(value || "").split("-").map(Number);
      const yy = y || now.getFullYear();
      const mm = m || now.getMonth() + 1;
      return { start: `${yy}-${pad2(mm)}-01`, end: `${yy}-${pad2(mm)}-${pad2(daysInMonth(yy, mm))}`, label: formatThaiMonth(yy, mm) };
    }
    if (type === "quarter") {
      const match = /^(\d{4})-Q([1-4])$/.exec(String(value || ""));
      const yy = match ? +match[1] : now.getFullYear();
      const q = match ? +match[2] : Math.floor(now.getMonth() / 3) + 1;
      const sm = (q - 1) * 3 + 1;
      const em = sm + 2;
      return { start: `${yy}-${pad2(sm)}-01`, end: `${yy}-${pad2(em)}-${pad2(daysInMonth(yy, em))}`, label: `ไตรมาส ${q}/${yy + 543}` };
    }
    if (type === "fquarter") {
      // ไตรมาสปีงบประมาณ: value = "<ปีงบ ค.ศ.>-Q<n>" (ปีงบ 2027 = ต.ค. 2026 – ก.ย. 2027)
      const match = /^(\d{4})-Q([1-4])$/.exec(String(value || ""));
      const cur = currentFiscalQuarter();
      const fy = match ? +match[1] : cur.fy;
      const q = match ? +match[2] : cur.q;
      const sm = ((q - 1) * 3 + 9) % 12 + 1; // Q1→10, Q2→1, Q3→4, Q4→7
      const yy = q === 1 ? fy - 1 : fy;
      const em = sm + 2;
      return { start: `${yy}-${pad2(sm)}-01`, end: `${yy}-${pad2(em)}-${pad2(daysInMonth(yy, em))}`, label: `ไตรมาส ${q} ปีงบประมาณ ${fy + 543}` };
    }
    if (type === "fyear") {
      const fy = Number(value) || currentFiscalYear();
      return { start: `${fy - 1}-10-01`, end: `${fy}-09-30`, label: `ปีงบประมาณ ${fy + 543}` };
    }
    // year (ปีปฏิทิน)
    const yy = Number(value) || now.getFullYear();
    return { start: `${yy}-01-01`, end: `${yy}-12-31`, label: `ปี ${yy + 543}` };
  } catch {
    const t = getTodayLocalDateString();
    return { start: t, end: t, label: t };
  }
}
/** ปีงบประมาณ (ค.ศ. ของปีที่สิ้นสุด) — ต.ค.–ธ.ค. นับเป็นปีงบถัดไป */
export function currentFiscalYear(date = new Date()) {
  return date.getMonth() >= 9 ? date.getFullYear() + 1 : date.getFullYear();
}
export function currentFiscalQuarter(date = new Date()) {
  return { fy: currentFiscalYear(date), q: Math.floor(((date.getMonth() + 3) % 12) / 3) + 1 };
}
const TH_MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const TH_MONTHS_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
export function formatThaiMonth(y, m) {
  return `${TH_MONTHS[(m - 1 + 12) % 12] ?? ""} ${y + 543}`;
}
/** "2026-12-11" → "11 ธ.ค. 69" */
export function formatServiceDate(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(ymd));
  if (!m) return str(ymd) || "-";
  return `${+m[3]} ${TH_MONTHS_SHORT[+m[2] - 1] ?? ""} ${String(+m[1] + 543).slice(-2)}`;
}
export function isValidYmd(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(v));
  if (!m) return false;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3];
}

/* ---------- Normalization ---------- */
/** AN: ตัดช่องว่างทั้งหมด + ตัวพิมพ์ใหญ่ */
export const AN_DIGITS = 9; // AN ของโรงพยาบาล = ปี พ.ศ. 2 หลัก + ลำดับ 7 หลัก (เช่น 690004948)
export function normalizeAn(v) {
  const a = str(v).replace(/\s+/g, "").toUpperCase().slice(0, 30);
  // พิมพ์ย่อ "ปี/ลำดับ" เช่น 69/4948 (หรือ 69.4948, 69-4948) → 690004948 (เติม 0 ให้ครบ 9 หลัก)
  const m = /^(\d{2})[/.,\-](\d{1,7})$/.exec(a); // , = แป้นตัวเลขบางเครื่องที่ใช้จุลภาคเป็นทศนิยม
  return m ? m[1] + m[2].padStart(AN_DIGITS - 2, "0") : a;
}
/** กำลังพิมพ์ AN แบบย่อ (เช่น "69/49") ยังไม่จบ — ห้ามค้นประวัติจาก AN ที่เติม 0 ระหว่างพิมพ์ (จะได้ AN ของผู้ป่วยคนอื่น) */
export function isAnShorthand(v) { return /^\d{2}[/.,\-]/.test(str(v).replace(/\s+/g, "")); }
/** AN ที่ใช้ค้นย้อนหลังได้ต้องมีตัวเลขอย่างน้อย 1 ตัว → ข้อความแจ้ง หรือ "" */
export const anError = (an) => (!str(an) ? "AN" : /\d/.test(str(an)) ? "" : "AN (ต้องเป็นตัวเลข เช่น 690004948)");
/** AN ช่องที่ยังโฟกัสและพิมพ์แบบย่ออยู่ → "" (รอออกจากช่อง/กด Enter ก่อน) */
export function committedAn(input) { return input && document.activeElement === input && isAnShorthand(input.value) ? "" : normalizeAn(input?.value); }

/** ข้อความทั่วไป: trim + ยุบช่องว่างซ้ำ */
export function normalizeText(v, max = 500) {
  return str(v).replace(/\s+/g, " ").trim().slice(0, max);
}
/** ข้อความหลายบรรทัด: trim ท้าย/หัว แต่คงการขึ้นบรรทัด */
export function normalizeMultiline(v, max = 2000) {
  return str(v).replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").trim().slice(0, max);
}
export function normalizeDrugName(v) {
  return normalizeText(v, 120);
}
export function normalizeEmail(v) {
  return str(v).trim().toLowerCase();
}
/* ---------- Username ↔ Email (ล็อกอินด้วย username) ---------- */
const USERNAME_SUFFIX = `@${USERNAME_EMAIL_DOMAIN}`;
export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{1,39}$/;
/** "Somchai" → "somchai@kpnpharm.local" | อีเมลเต็ม → คืนอีเมลตัวพิมพ์เล็ก */
export function usernameToEmail(input) {
  const v = str(input).trim().toLowerCase();
  if (!v) return "";
  return v.includes("@") ? v : `${v}${USERNAME_SUFFIX}`;
}
/** อีเมลแบบ username → แสดงเป็น username, อีเมลจริง → แสดงอีเมลเต็ม */
export function emailToUsername(email) {
  const e = normalizeEmail(email);
  return e.endsWith(USERNAME_SUFFIX) ? e.slice(0, -USERNAME_SUFFIX.length) : e;
}
/** บัญชีแบบ username (ไม่มีกล่องจดหมายจริง → รีเซ็ตรหัสผ่านทางอีเมลไม่ได้) */
export const isUsernameAccount = (email) => normalizeEmail(email).endsWith(USERNAME_SUFFIX);

export function uniq(list) {
  return [...new Set(arr(list).map((x) => (typeof x === "string" ? x.trim() : x)).filter((x) => x !== ""))];
}

/* ---------- Timing ---------- */
export function debounce(fn, wait = 200) {
  let t = null;
  const debounced = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => { t = null; fn(...args); }, wait);
  };
  debounced.cancel = () => { clearTimeout(t); t = null; };
  return debounced;
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** รอ promise ไม่เกิน ms — คืน {done, value, error, timedOut} (ใช้กับการเขียน Firestore ที่ค้างตอนออฟไลน์) */
export async function settleWithin(promise, ms) {
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve({ timedOut: true }), ms); });
  const wrapped = Promise.resolve(promise).then((value) => ({ done: true, value }), (error) => ({ error }));
  const res = await Promise.race([wrapped, timeout]);
  clearTimeout(timer);
  return res;
}

/* ---------- Math (zero-division safe) ---------- */
export function safeDivide(a, b, fallback = 0) {
  const x = Number(a), y = Number(b);
  if (!Number.isFinite(x) || !Number.isFinite(y) || y === 0) return fallback;
  return x / y;
}
export function safePercent(a, b, digits = 1) {
  const v = safeDivide(a, b, null);
  if (v === null) return null;
  return Math.round(v * 100 * 10 ** digits) / 10 ** digits;
}
export function formatPercent(a, b, digits = 1) {
  const p = safePercent(a, b, digits);
  return p === null ? "–" : `${p.toFixed(digits)}%`;
}
export const fmtInt = (n) => num(n).toLocaleString("th-TH");

/* ---------- Clipboard ---------- */
export async function copyText(text) {
  const value = str(text);
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch { /* ตกไปใช้ fallback */ }
  const prevFocus = document.activeElement; // ช่องคัดลอกชั่วคราวแย่งโฟกัส → คืนให้ปุ่มเดิมหลังคัดลอก
  try {
    const ta = document.createElement("textarea");
    ta.value = value;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:-1000px;left:-1000px;opacity:0;";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, value.length);
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  } finally {
    try { if (prevFocus?.isConnected && prevFocus !== document.body) prevFocus.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
}
/**
 * คัดลอก + feedback บนปุ่ม (เปลี่ยนข้อความเป็น "คัดลอกแล้ว ✓" ชั่วคราว) + toast (ส่ง toastFn เข้ามา)
 */
export async function copyTextWithFeedback(text, button, toastFn, okMsg = "คัดลอกข้อความแล้ว") {
  const ok = await copyText(text);
  if (button && button.isConnected) {
    const original = button.dataset.originalHtml ?? button.innerHTML;
    button.dataset.originalHtml = original;
    button.classList.add("is-done");
    button.innerHTML = ok ? "✓ คัดลอกแล้ว" : "คัดลอกไม่สำเร็จ";
    clearTimeout(button._copyTimer);
    button._copyTimer = setTimeout(() => {
      if (!button.isConnected) return;
      button.classList.remove("is-done");
      button.innerHTML = original;
      delete button.dataset.originalHtml;
    }, 1600);
  }
  if (typeof toastFn === "function") {
    ok ? toastFn(okMsg, "success") : toastFn("คัดลอกไม่สำเร็จ — เบราว์เซอร์ไม่อนุญาต กรุณาเลือกข้อความแล้วคัดลอกเอง", "error");
  }
  return ok;
}

/* ---------- Export ---------- */
function csvCell(v) {
  let s = Array.isArray(v) ? v.join("; ") : str(v);
  // ป้องกัน CSV/Formula injection ใน Excel
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCsv(headers, rows) {
  const head = headers.map((h) => csvCell(h.label)).join(",");
  const body = rows.map((r) => headers.map((h) => csvCell(typeof h.get === "function" ? h.get(r) : r[h.key])).join(","));
  return [head, ...body].join("\r\n");
}
export function downloadFile(filename, content, mime) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
/** CSV แบบ UTF-8 BOM ให้ Excel อ่านภาษาไทยถูกต้อง */
export function downloadCsv(filename, headers, rows) {
  downloadFile(filename, "﻿" + toCsv(headers, rows), "text/csv;charset=utf-8");
}
export function downloadJson(filename, data) {
  downloadFile(filename, JSON.stringify(data, (k, v) => (v && typeof v.toDate === "function" ? v.toDate().toISOString() : v), 2), "application/json;charset=utf-8");
}
export function fileStamp() {
  const d = new Date();
  return `${getTodayLocalDateString()}_${pad2(d.getHours())}${pad2(d.getMinutes())}`;
}

/* ---------- Labels ---------- */
export const outcomeMeta = (v) => OUTCOMES.find((o) => o.value === v) ?? { value: str(v), label: str(v) || "-", short: str(v) || "-", th: str(v) || "-", badge: "badge-sev1" };
export const severityMeta = (v) => SEVERITY_LEVELS.find((s) => s.value === Number(v)) ?? { value: 0, label: "-", short: "-", badge: "badge-sev1" };
export const sourceMeta = (v) => DETECTION_SOURCES.find((s) => s.value === v) ?? { value: str(v), label: str(v) || "-", short: str(v) || "-" };

/* ---------- ข้อมูลผู้ป่วยแบบโครงสร้าง / ผลลัพธ์ทางคลินิก / มูลค่า ---------- */
/** ตัวเลขในช่วงที่กำหนด → number (ปัดทศนิยม) หรือ null ถ้าว่าง/ไม่ถูกต้อง */
export function cleanRangeNum(v, [min, max], dec = 1) {
  if (v === null || v === undefined || str(v).trim() === "") return null;
  const n = Number(str(v).trim().replace(/,/g, ""));
  if (!Number.isFinite(n) || n < min || n > max) return null;
  const k = 10 ** dec;
  return Math.round(n * k) / k;
}
export const clinicalOutcomeMeta = (v) => CLINICAL_OUTCOMES.find((o) => o.value === v) ?? null;
export const costTypeMeta = (v) => COST_TYPES.find((o) => o.value === v) ?? null;
export const fmtBaht = (n) => `${num(n).toLocaleString("th-TH", { maximumFractionDigits: 0 })} บาท`;
const ageYearsText = (a) => (Number(a) === 0 ? "< 1" : a);
/** ข้อความสั้นของข้อมูลผู้ป่วย เช่น "อายุ 72 ปี • 55 kg • CrCl 28" */
export function patientInfoText(l) {
  return [l?.patientAge != null ? `อายุ ${ageYearsText(l.patientAge)} ปี` : "", l?.patientWeight != null ? `${l.patientWeight} kg` : "", l?.crcl != null ? `CrCl ${l.crcl} mL/min` : ""].filter(Boolean).join(" • ");
}
/** ดึง อายุ / น้ำหนัก / CrCl จากข้อความค่าทางคลินิก (ใช้เติมช่องอัตโนมัติ + ข้อมูลเก่า) */
export function patientInfoFromText(text) {
  const t = str(text);
  const pick = (re) => { const m = t.match(re); return m ? m[1] : ""; };
  const infant = infantYears(t); // "อายุ 8 เดือน" ไม่ใช่ 8 ปี
  return {
    patientAge: infant !== null ? infant : cleanRangeNum(pick(/(?:อายุ|age)\s*[:=]?\s*(\d{1,3})(?:\s*(?:ปี|y|yr|yrs|years?)\b)?/i) || pick(/(?:^|[\s,])(\d{1,3})\s*(?:ปี|yr?s?|years?)(?=[\s,]|$)/i), PATIENT_LIMITS.patientAge, 0),
    patientWeight: cleanRangeNum(pick(/(?:น้ำหนัก|นน\.?|BW|wt|weight)\s*[:=]?\s*(\d{1,3}(?:\.\d)?)/i) || pick(/(\d{1,3}(?:\.\d)?)\s*kg\b/i), PATIENT_LIMITS.patientWeight, 1),
    crcl: cleanRangeNum(pick(/CrCl\s*[:=]?\s*(\d{1,3}(?:\.\d)?)/i), PATIENT_LIMITS.crcl, 1),
  };
}

/* ---------- Summary text generators ---------- */
const dash = (v) => (str(v).trim() ? str(v).trim() : "-");
const joinList = (list, sep = ", ") => (arr(list).length ? arr(list).join(sep) : "-");

/* ---------- รายละเอียดตามประเภท DRP ---------- */
const DRP_BY_KEY = Object.fromEntries(DRP_CATEGORIES.map((d) => [d.key, d]));
/**
 * ทำความสะอาด drpDetails ให้อยู่ในรูปแบบเดียวกันเสมอ (ลำดับคีย์คงที่ ตัดค่าว่าง/ค่าที่ไม่รู้จัก)
 * selected = รายการ DRP (value) ที่เลือก — ถ้าให้มา จะเก็บเฉพาะของ DRP ที่เลือก
 */
export function cleanDrpDetails(raw, selected = null, activities = null) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const sel = selected ? new Set(arr(selected)) : null;
  const act = activities ? new Set(arr(activities)) : null;
  const out = {};
  // DRP ตามลำดับหมวด แล้วตามด้วยแบบฟอร์มกิจกรรม (Med Rec / ให้คำปรึกษาก่อนจำหน่าย)
  const keys = [...DRP_CATEGORIES.map((d) => ({ key: d.key, value: d.value })), ...[...Object.keys(ACTIVITY_FORMS), "TECH", "CONSULT"].map((k) => ({ key: k, activity: true }))];
  for (const d of keys) {
    const form = DRP_DETAIL_FORMS[d.key];
    const v = src[d.key];
    if (!form || !v || typeof v !== "object") continue;
    if (d.activity ? (selected && act && !act.has(d.key)) || (selected && !act) : sel && !sel.has(d.value)) continue;
    const rec = {};
    for (const f of form.fields) {
      if (f.type === "number") {
        const raw = str(v[f.id]).trim();
        const n = raw === "" ? NaN : Number(raw.replace(",", "."));
        if (Number.isFinite(n) && n >= (f.min ?? 0) && n <= (f.max ?? 9999)) rec[f.id] = Math.round(n);
      } else if (f.type === "text") {
        const t = str(v[f.id]).replace(/\s+/g, " ").trim().slice(0, f.max ?? 200);
        if (t) rec[f.id] = t;
      } else if (f.type === "seg") {
        if (f.options.includes(v[f.id])) rec[f.id] = v[f.id];
      } else if (f.type === "chips") {
        const list = f.options.filter((o) => arr(v[f.id]).includes(o));
        if (list.length) rec[f.id] = list;
      } else if (f.type === "naranjo") {
        const ans = NARANJO_QUESTIONS.map((_, i) => (["Y", "N", "U"].includes(arr(v.naranjo)[i]) ? arr(v.naranjo)[i] : ""));
        const { score, answered } = naranjoScore(ans);
        if (answered) { rec.naranjo = ans; rec.naranjoScore = score; }
      } else if (f.type === "adr") {
        const a = cleanAssess(v[f.id]);
        if (a) rec[f.id] = a;
      }
    }
    if (Object.keys(rec).length) out[d.key] = rec;
  }
  return out;
}
/** ตอบ Naranjo ยังไม่ครบ 10 ข้อ → บอกจำนวนที่ตอบ (คะแนนยังไม่ใช่ผลสรุป) */
const njPart = (ans) => { const n = naranjoScore(ans).answered; return n && n < NARANJO_QUESTIONS.length ? ` - ตอบ ${n}/${NARANJO_QUESTIONS.length} ข้อ` : ""; };

/** บรรทัดคะแนนจากฟอร์มที่ตอบยังไม่ครบ ซึ่งบันทึกรุ่นก่อนใส่ไว้ในช่อง SOAP ("Naranjo 2 คะแนน = … - ตอบ 1/10 ข้อ") */
const dropPartialNj = (t) => str(t).split("\n").filter((r) => !/^\s*Naranjo -?\d{1,2} คะแนน = .* - ตอบ \d\/10 ข้อ\s*$/.test(r)).join("\n");

/**
 * รายละเอียด DRP แยกเป็นหัวข้อย่อย → [{ key, name, parts: [{ id, text }] }]
 * hosxp = ข้อความที่นำไปวางใน HOSxP: ใส่คะแนน Naranjo เฉพาะเมื่อตอบครบ 10 ข้อ
 */
export function drpDetailParts(log, { hosxp = false } = {}) {
  const details = cleanDrpDetails(log?.drpDetails);
  const lines = [];
  for (const [key, rec] of Object.entries(details)) {
    const form = DRP_DETAIL_FORMS[key];
    const parts = [];
    for (const f of form.fields) {
      if (f.type === "naranjo") {
        if (rec.naranjo && !(hosxp && njPart(rec.naranjo))) {
          const lv = naranjoLevel(rec.naranjoScore);
          parts.push({ id: f.id, text: `Naranjo ${rec.naranjoScore} คะแนน = ${lv.th} (${lv.en})${njPart(rec.naranjo)}` });
        }
      } else if (f.type === "adr") {
        parts.push(...assessParts(rec[f.id], rec.naranjo).map((text) => ({ id: f.id, text })));
      } else if (rec[f.id] !== undefined) {
        parts.push({ id: f.id, text: `${f.label}: ${Array.isArray(rec[f.id]) ? rec[f.id].join(", ") : rec[f.id]}${f.unit ? ` ${f.unit}` : ""}` });
      }
    }
    if (parts.length) lines.push({ key, name: DRP_BY_KEY[key]?.short ?? form.short ?? key, parts });
  }
  return lines;
}
/** ข้อความสรุปรายละเอียด DRP (1 บรรทัดต่อประเภท) */
export const formatDrpDetailLines = (log, opts) => drpDetailParts(log, opts).map((g) => `${g.name} — ${g.parts.map((x) => x.text).join(" • ")}`);
/** ข้อมูลผู้ป่วย (อายุ น้ำหนัก CrCl) และค่าทางคลินิกที่ไม่ซ้ำกับข้อมูลผู้ป่วย */
export function clinicalLines(l) {
  const pt = [l.patientAge != null && `อายุ ${ageYearsText(l.patientAge)} ปี`, l.patientWeight != null && `น้ำหนัก ${l.patientWeight} kg`, l.crcl != null && `CrCl ${l.crcl} mL/min`].filter(Boolean);
  const inPt = (v) => (l.patientAge != null && /^อายุ\s/.test(v) && infantYears(v) === null) || (l.patientWeight != null && /^น้ำหนัก\s/.test(v)) || (l.crcl != null && /^crcl\s/i.test(v));
  return { pt, vals: str(l.clinicalValues).split(/\s*[,;]\s*/).map((v) => v.trim()).filter((v) => v && !inPt(v)) };
}

/* ---------- เช็กลิสต์ประเมินเทคนิคการใช้ยาเทคนิคพิเศษ ---------- */
const TECH_BY_KEY = Object.fromEntries(TECH_DEVICES.map((d) => [d.key, d]));
export const techDevice = (key) => TECH_BY_KEY[key] ?? null;
/**
 * ทำความสะอาด techChecks → [{ device, product?, pre[], post[], preCorrect, postCorrect, steps }]
 * ตัดอุปกรณ์ที่ไม่รู้จัก/ซ้ำ และรายการที่ยังไม่ได้ประเมินเลยออก
 */
export function cleanTechChecks(raw) {
  const out = [];
  const seen = new Set();
  for (const c of arr(raw)) {
    if (!c || typeof c !== "object" || out.length >= MAX_TECH_CHECKS) continue;
    const dev = TECH_BY_KEY[c.device];
    if (!dev || seen.has(dev.key)) continue;
    const n = dev.steps.length;
    const norm = (list) => Array.from({ length: n }, (_, i) => (["Y", "N"].includes(arr(list)[i]) ? arr(list)[i] : ""));
    const pre = norm(c.pre), post = norm(c.post);
    const sp = techScore(pre, n), so = techScore(post, n);
    if (!sp.assessed && !so.assessed) continue;
    seen.add(dev.key);
    const rec = { device: dev.key };
    const product = str(c.product).replace(/\s+/g, " ").trim().slice(0, 120);
    if (product) rec.product = product;
    Object.assign(rec, { pre, post, preCorrect: sp.correct, postCorrect: so.correct, steps: n });
    out.push(rec);
  }
  return out;
}
const scoreText = (s) => (s.assessed ? `${s.correct}/${s.total}${s.assessed < s.total ? ` (ประเมิน ${s.assessed} ข้อ)` : ""}` : "-");
/** ข้อความสรุปผลประเมินเทคนิค (1 บรรทัดต่ออุปกรณ์) */
export function formatTechCheckLines(log) {
  return cleanTechChecks(log?.techChecks).map((c) => {
    const dev = TECH_BY_KEY[c.device];
    const pre = techScore(c.pre, c.steps), post = techScore(c.post, c.steps);
    const wrong = c.pre.map((a, i) => (a === "N" ? i + 1 : 0)).filter(Boolean);
    const stillWrong = c.post.map((a, i) => (a === "N" ? i + 1 : 0)).filter(Boolean);
    const parts = [`ก่อนสอน ${scoreText(pre)}`, `หลังสอน ${scoreText(post)}`];
    if (wrong.length) parts.push(`ข้อที่ทำไม่ถูก (ก่อนสอน): ${wrong.join(", ")}`);
    if (stillWrong.length) parts.push(`ยังไม่ถูก (หลังสอน): ${stillWrong.join(", ")}`);
    const v = techVerdict(c);
    if (v.k !== "none" && v.k !== "partial") parts.push(`แปลผล: ${v.label}${v.crit.length ? ` (ข้อ ${v.crit.join(", ")})` : ""}`);
    return `ประเมินเทคนิค ${dev.label.replace(/\s*\(เช่น[^)]*\)$/, "")}${c.product ? ` (${c.product})` : ""} — ${parts.join(" • ")}`;
  });
}

/**
 * ประวัติแพ้ยา/ADR ของผู้ป่วย จากบันทึกที่เลือก DRP "ADR / แพ้ยา" หรือกรอกแบบฟอร์ม ADR
 * รวมตามชื่อยา (เก็บรายการล่าสุด) → [{ drug, kind, reaction, score, level, date, count, isAllergy }]
 */
export function adrAlerts(logs) {
  const adrValue = DRP_CATEGORIES.find((d) => d.key === "ADR")?.value;
  const map = new Map();
  for (const l of arr(logs)) {
    const det = cleanDrpDetails(l?.drpDetails).ADR;
    if (!det && !arr(l?.drpCategories).includes(adrValue)) continue;
    const drug = str(l.drugName).trim() || "-";
    const key = drug.toLowerCase();
    const rec = {
      drug,
      kind: det?.kind ?? "",
      reaction: det?.reaction ?? "",
      score: det?.naranjo ? det.naranjoScore : null, partial: det?.naranjo ? njPart(det.naranjo) : "",
      level: det?.naranjo ? naranjoLevel(det.naranjoScore) : null,
      date: str(l.serviceDate),
      isAllergy: /Allergy/.test(det?.kind ?? ""),
    };
    const prev = map.get(key);
    if (!prev) map.set(key, { ...rec, count: 1 });
    else {
      const newer = rec.date >= prev.date;
      const merged = newer ? { ...prev, ...Object.fromEntries(Object.entries(rec).filter(([k, v]) => k !== "isAllergy" && v !== "" && v !== null)) } : prev;
      if (newer && rec.score !== null) merged.partial = rec.partial; // จำนวนข้อที่ตอบต้องมาจากบันทึกเดียวกับคะแนน
      map.set(key, { ...merged, isAllergy: /Allergy/.test(merged.kind ?? ""), count: prev.count + 1 });
    }
  }
  return [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
}
/** ชื่อยาตรงกับยาที่เคยแพ้หรือไม่ (ไม่สนตัวพิมพ์/ช่องว่าง; ชื่อบางส่วน ≥ 4 ตัวอักษร เช่น "Amoxicillin" ↔ "Amoxicillin/Clavulanate") */
export function drugMatches(a, b) {
  const n = (x) => str(x).toLowerCase().replace(/\s+/g, " ").trim();
  const x = n(a), y = n(b);
  if (!x || !y || x === "-" || y === "-") return false;
  if (x === y) return true;
  // ยาเดียวกันคนละความแรง ("Amlodipine 5 mg tab" กับ "Amlodipine 10 mg tab") = ยาเดียวกัน (เตือนแพ้ยา/เคสค้าง/บันทึกซ้ำ)
  const base = (v) => v.replace(/\s+\d[\d.,+/]*\s*(?:mcg|mg|g|ml|iu|units?|%|mmol|meq)\b.*$/, "").trim();
  const bx = base(x), by = base(y);
  if (bx.length >= 4 && bx === by && (bx !== x || by !== y)) return true;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  if (s.length < 4) return false;
  // ต้องตรงทั้งคำ (กัน "Ceft" ตรงกับ "Ceftriaxone" ขณะกำลังพิมพ์)
  return new RegExp(`(^|[^a-z0-9])${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`).test(l);
}
/** ข้อความสั้นของ 1 รายการแพ้ยา */
export function adrAlertText(a) {
  return [a.drug, a.kind ? a.kind.replace(/ \(.*\)$/, "") : "", a.reaction, a.level ? `Naranjo ${a.score} ${a.level.th}${a.partial ?? ""}` : ""].filter(Boolean).join(" • ");
}

/** สำหรับ HOSxP: ไม่ใส่คะแนน Naranjo ที่ตอบยังไม่ครบ 10 ข้อ */
const adrAlertHosxp = (a) => adrAlertText(a.partial ? { ...a, level: null } : a);

/** รูปแบบบันทึกทั่วไป (บรรทัดเดียว) */
export function formatGeneralLogText(log) {
  const l = log ?? {};
  return [
    `[WardRx] AN: ${dash(l.an)}`,
    `Ward: ${dash(l.ward)}`,
    `ปัญหา: ${joinList(l.drpCategories)} (ยา: ${dash(l.drugName)})`,
    `การจัดการ: ${joinList(l.interventions)}`,
    `ค่าอ้างอิง: ${dash(l.clinicalValues)}`,
    ...(patientInfoText(l) ? [`ผู้ป่วย: ${patientInfoText(l)}`] : []),
    ...formatDrpDetailLines(l),
    ...formatTechCheckLines(l),
    `รายละเอียด: ${dash(str(l.clinicalNote).replace(/\s*\n\s*/g, " "))}`,
    `ผลลัพธ์: ${outcomeMeta(l.outcomeStatus).label}`,
    ...extraOutcomeLines(l),
  ].join(" | ");
}

/** ผลลัพธ์ทางคลินิก / มูลค่าที่ประหยัดได้ (แสดงเฉพาะเมื่อกรอก) */
export function extraOutcomeLines(l) {
  const out = [];
  const co = clinicalOutcomeMeta(l?.clinicalOutcome);
  if (co) out.push(`ผลทางคลินิก: ${co.label}${str(l.clinicalOutcomeNote).trim() ? ` (${str(l.clinicalOutcomeNote).trim()})` : ""}`);
  else if (str(l?.clinicalOutcomeNote).trim()) out.push(`ผลทางคลินิก: ${str(l.clinicalOutcomeNote).trim()}`);
  if (num(l?.costSaving) > 0) out.push(`มูลค่าที่ประหยัดได้: ${fmtBaht(l.costSaving)}${costTypeMeta(l.costType) ? ` (${costTypeMeta(l.costType).short})` : ""}`);
  return out;
}
/** จุดติดตามต่อ (ใช้ในรูปแบบส่งต่อ) */
function followUpPoints(l) {
  const points = [];
  const risks = arr(l.riskTags);
  if (l.outcomeStatus === "Pending") points.push("รอติดตามการตอบรับคำแนะนำจากแพทย์/ทีม");
  if (l.outcomeStatus === "Rejected") points.push("แพทย์ไม่ยอมรับ — เฝ้าระวังผลลัพธ์ทางคลินิกต่อเนื่อง");
  if (risks.includes(RISK.WARFARIN)) points.push(inrRelevant(`${str(l.drugName)} ${str(l.clinicalValues)}`) ? "ติดตาม INR / อาการเลือดออก" : "ติดตามอาการเลือดออก / CBC / การทำงานของไต");
  if (risks.includes(RISK.RENAL)) points.push("ติดตาม SCr / CrCl และปรับขนาดยาตามค่าไตล่าสุด");
  if (risks.includes(RISK.AMS)) points.push("ทบทวนผลเพาะเชื้อ / ระยะเวลาให้ยาปฏิชีวนะ");
  if (risks.includes(RISK.ADR)) points.push("เฝ้าระวังอาการไม่พึงประสงค์ซ้ำ / บันทึกประวัติแพ้ยา");
  if (risks.includes(RISK.INSULIN)) points.push("ติดตาม DTX / ภาวะน้ำตาลต่ำ");
  if (risks.includes(RISK.HAD)) points.push("ตรวจสอบการบริหารยา HAD ตามแนวทาง");
  if (risks.includes(RISK.DISCHARGE)) points.push("ทบทวนยากลับบ้าน / ให้คำปรึกษาก่อนจำหน่าย");
  if (risks.includes(RISK.REFER)) points.push("ส่งข้อมูลยาให้ รพ.แม่ข่ายครบถ้วน");
  if (risks.includes(RISK.TECH)) points.push(cleanTechChecks(l.techChecks).some((c) => c.post.includes("N")) ? "ประเมินเทคนิคการใช้ยาซ้ำ (ยังมีขั้นตอนที่ทำไม่ถูก)" : "ประเมินเทคนิคการใช้ยาซ้ำก่อนจำหน่าย");
  if (risks.includes(RISK.PEDS)) points.push("ตรวจสอบขนาดยาตามน้ำหนัก (mg/kg) ทุกครั้งที่เปลี่ยนคำสั่ง");
  if (risks.includes(RISK.HEPATIC)) points.push("ติดตามการทำงานของตับ / ปรับยาที่ผ่านตับ");
  if (risks.includes(RISK.POLY)) points.push("ทบทวนความจำเป็นของยาทุกรายการ (Deprescribing)");
  if (risks.includes(RISK.NG)) points.push("ตรวจสอบยาที่ห้ามบด / วิธีให้ยาทางสายยาง");
  return points;
}

/** รูปแบบสรุปส่งต่อ/ปรึกษาทีม (หลายบรรทัด) */
export function formatHandoverLogText(log) {
  const l = log ?? {};
  const sev = severityMeta(l.severityLevel);
  const fu = followUpPoints(l);
  const lines = [
    `📋 สรุปส่งต่อ/ปรึกษาทีม — WardRx`,
    `วันที่: ${formatServiceDate(l.serviceDate)} | AN: ${dash(l.an)} | Ward: ${dash(l.ward)}`,
    `เภสัชกร: ${dash(l.pharmacistName)} | ที่มา: ${sourceMeta(l.detectionSource).short}`,
    `ยา: ${dash(l.drugName)}`,
    `ความเสี่ยง/บริบท: ${joinList(l.riskTags)}`,
    `ค่าทางคลินิก: ${dash(l.clinicalValues)}`,
    `ปัญหา (DRP): ${joinList(l.drpCategories)}`,
    ...formatDrpDetailLines(l).map((t) => `  • ${t}`),
    ...formatTechCheckLines(l).map((t) => `  • ${t}`),
    `การจัดการ: ${joinList(l.interventions)}`,
    `ผลลัพธ์: ${outcomeMeta(l.outcomeStatus).label} | ${sev.label}${isHighlightCase(l) ? " | ⭐ เคสเด่น" : ""}`,
    ...extraOutcomeLines(l),
  ];
  if (patientInfoText(l)) lines.splice(6, 0, `ผู้ป่วย: ${patientInfoText(l)}`);
  if (str(l.clinicalNote).trim()) lines.push(`รายละเอียด: ${str(l.clinicalNote).trim()}`);
  lines.push(`ประเด็นติดตาม: ${fu.length ? "\n" + fu.map((p) => `  • ${p}`).join("\n") : "-"}`);
  return lines.join("\n");
}

/** ข้อความรวมทั้ง AN Thread */
export function formatThreadText(logs, mode = "general") {
  const list = arr(logs);
  if (!list.length) return "";
  if (mode === "general") return list.map(formatGeneralLogText).join("\n");
  const head = `🧵 AN Thread: ${dash(list[0]?.an)} | Ward ล่าสุด: ${dash(list[list.length - 1]?.ward)} | จำนวน ${list.length} รายการ`;
  return [head, ...list.map((l, i) => `\n#${i + 1}\n${formatHandoverLogText(l)}`)].join("\n");
}

/** ข้อความ SOAP Note (หลายบรรทัด) */
export function formatSoapText(n) {
  const x = n ?? {};
  const block = (label, v) => `${label}: ${str(v).trim() ? str(v).trim() : "-"}`;
  const lines = [
    `📝 SOAP Note — WardRx`,
    `วันที่: ${formatServiceDate(x.serviceDate)} | AN: ${dash(x.an)} | Ward: ${dash(x.ward)}`,
    `เภสัชกร: ${dash(x.pharmacistName)}`,
  ];
  if (str(x.problem).trim()) lines.push(`ปัญหา/การวินิจฉัย: ${str(x.problem).trim()}`);
  lines.push(block("S", x.subjective), block("O", x.objective), block("A", x.assessment), block("P", x.plan));
  if (x.followUpDate) lines.push(`นัดติดตาม: ${formatServiceDate(x.followUpDate)}`);
  return lines.join("\n");
}

/** เส้นคั่นหัวบันทึก (ตัวอักษร ASCII — HOSxP แสดงได้ทุกเครื่อง) */
const HOSXP_RULE = "-".repeat(40);
/**
 * เรียบเรียง SOAP Note ให้เป็นระเบียบ อ่านง่าย สำหรับวางใน Progress note ของ HOSxP (สื่อสารทีมสหวิชาชีพ)
 *  S/O/A/P ที่พิมพ์ + ข้อมูลจากแบบบันทึก: ข้อมูลผู้ป่วย/ค่าทางคลินิก (O) · ปัญหา DRP + รายละเอียด (A) · การจัดการ/ผลตอบรับ/นัดติดตาม (P)
 * @param {object} soap { subjective, objective, assessment, plan, followUpDate, serviceDate, an, ward, pharmacistName }
 * @param {{alerts?: object[], omit?: {outcome?: boolean, severity?: boolean}}} [opts] omit = ค่าเริ่มต้นของฟอร์มที่ยังไม่มีใครระบุ ไม่ใส่ในข้อความ
 * @param {object[]} [logs] บันทึก DRP ของเคสนี้ (1 รายการต่อยา) — ไม่มี = SOAP อย่างเดียว
 * @param {{ alerts?: object[] }} [opts]
 */
/** คะแนน Naranjo ที่พิมพ์ไว้ใน SOAP ("Naranjo 6", "Naranjo score = 6 คะแนน") · ไม่ได้พิมพ์ → null */
export function naranjoInText(soap) {
  // ต้องเป็นคะแนน (−4 ถึง 13) บนบรรทัดเดียวกัน — ไม่ใช่จำนวนข้อ ช่วงคะแนน วันที่ หรือระยะเวลา
  const t = ["assessment", "plan", "objective", "subjective"].map((k) => dropPartialNj(soap?.[k])).join("\n");
  const m = /naranjo(?:['’]s)?[ \t]*(?:(?:algorithm|score|scale|probability|คะแนน|ได้|รวม|เท่ากับ|probable|possible|definite|doubtful|[:=(])[ \t]*)*(-?\d{1,2})(?![\d.]|[ \t]*(?:[-–/]|ข้อ|วัน|ชม|ชั่วโมง|นาที|สัปดาห์|เดือน))/i.exec(t);
  const n = m ? Number(m[1]) : null;
  return n !== null && n >= -4 && n <= 13 ? n : null;
}
export function composeSoapNote(soap, logs = [], opts = {}) {
  const x = { ...soap };
  for (const k of ["subjective", "objective", "assessment", "plan"]) if (x[k]) x[k] = dropPartialNj(x[k]);
  const list = arr(logs).filter(Boolean);
  const l = list[0] ?? {};
  const head = { serviceDate: x.serviceDate || l.serviceDate, an: x.an || l.an, ward: x.ward || l.ward, pharm: x.pharmacistName || l.pharmacistName };
  // AN / ชื่อหอผู้ป่วยที่พิมพ์ไว้ใน S/O (เพื่อให้ระบบเติมฟอร์ม) อยู่ในหัวบันทึกแล้ว — ตัดออกไม่ให้ซ้ำ
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const strip = (t) => {
    let u = str(t);
    // เฉพาะเลขที่เป็น AN ของผู้ป่วยนี้จริง — ไม่ตัด "12.5 mg od" หรือ "90/60 mmHg"
    const sameAn = (v) => !!head.an && normalizeAn(v) === normalizeAn(head.an);
    u = u.replace(/(?:^|(?<=\s))an\s*[:#]?\s*(\d{2}[/.,-]?\d{1,8})(?=\s|$|[,;])/gi, (m, v) => (sameAn(v) ? " " : m));
    u = u.replace(/(?:^|(?<=\s))(\d{2}[/.,-]?\d{1,8})(?=\s|$|[,;])/g, (m, v) => (sameAn(v) ? " " : m));
    // ชื่อหอผู้ป่วย: ตัดเฉพาะที่ขึ้นต้นข้อความ — "ย้ายออกจาก ICU" ต้องอยู่ครบ
    if (str(head.ward).trim()) u = u.replace(new RegExp(`^[\\s,;:-]*(?:หอ(?:ผู้ป่วย)?\\s*|ward\\s*)?${esc(str(head.ward).trim())}(?=\\s|$|[,;])`, "i"), " ");
    return u.replace(/[ \t]{2,}/g, " ").replace(/^[\s,;:-]+/, "").trim();
  };
  const one = (t) => strip(t).replace(/\s*\n\s*/g, "\n");
  const lines = [
    `SOAP Note (Pharmacist) ${hosxpDate(head.serviceDate)}`,
    HOSXP_RULE,
    `AN ${dash(head.an)} Ward ${dash(head.ward)}${str(head.pharm).trim() ? ` | เภสัชกร ${str(head.pharm).trim()}` : ""}`,
  ];
  // ข้อที่เขียนไว้ใน S/O/A/P แล้ว (พิมพ์เองหรือเติมจากฟอร์ม) ไม่เล่าซ้ำ
  const low = ["subjective", "objective", "assessment", "plan"].map((k) => str(x[k])).join(" \n ").replace(/\s+/g, " ").toLowerCase();
  const has = (t) => hasText(low, t);
  const drugs = [...new Set(list.flatMap((g) => [g.drugName, ...arr(g.extraDrugs)]).map((d) => str(d).trim()).filter(Boolean))];
  const { pt } = clinicalLines(l);
  if (pt.some((v) => !has(v.replace(/\s*(?:mL\/min|kg)$/, "")))) lines.push(`ข้อมูลผู้ป่วย: ${pt.join(", ")}`);
  // คะแนน Naranjo ที่พิมพ์ใน SOAP เป็นหลัก · ไม่ได้พิมพ์ → ใช้คะแนนจากแบบประเมินเฉพาะเมื่อตอบครบ 10 ข้อ
  const typedNj = naranjoInText(x), formNj = cleanDrpDetails(l.drpDetails).ADR?.naranjoScore;
  const njDiffers = typedNj !== null && formNj !== undefined && typedNj !== formNj;
  const alerts = (opts.alerts ?? (list.length ? adrAlerts(list) : []))
    .map((a) => (typedNj !== null && a.level && a.score === formNj && drugMatches(a.drug, l.drugName) ? { ...a, score: typedNj, level: naranjoLevel(typedNj), partial: "" } : a));
  if (alerts.length) lines.push(`ประวัติแพ้ยา/ADR: ${alerts.map(adrAlertHosxp).join("; ")}`);
  const sec = (label, text, extra = []) => {
    const body = one(text);
    const ex = extra.filter(Boolean);
    if (!body && !ex.length) return;
    // ไม่ได้พิมพ์ช่องนี้แต่มีข้อมูลจากแบบบันทึก → หัวข้อเปล่า ตามด้วยรายการ (ไม่ขึ้น “A: -” ค้างไว้)
    // พิมพ์หลายบรรทัด → ขึ้นบรรทัดใหม่ใต้หัวข้อ ให้ทุกบรรทัดชิดซ้ายเท่ากัน
    // ประโยคชนิดเดียวกันที่มีอยู่แล้ว → ต่อเป็นประโยคเดียว ไม่ขึ้น "เภสัชกรได้…" สองบรรทัด
    const rows = body ? body.split("\n") : [];
    for (const t of ex) {
      const m = /^(?:นอกจากนี้ )?(เภสัชกรได้|ค่าทางคลินิกที่เกี่ยวข้อง: )(.*)$/.exec(t), at = m ? rows.findIndex((r) => r.replace(/^นอกจากนี้ /, "").startsWith(m[1])) : -1;
      if (at >= 0) rows[at] += `${m[1] === "เภสัชกรได้" ? " และ" : ", "}${m[2]}`; else rows.push(t);
    }
    const all = rows.join("\n");
    lines.push("", `${label}:${all.includes("\n") ? "\n" : " "}${all}`);
  };
  lines.push(HOSXP_RULE);
  const secAt = lines.length;
  // ข้อมูลจากฟอร์มที่ยังไม่ได้เขียนไว้ → เรียบเรียงเป็นประโยคต่อท้ายข้อความเดิม
  const oLow = str(x.objective).toLowerCase();
  const info = patientInfoFromText(low);
  const story = list.length ? draftItems(l, drugs, { outcome: !opts.omit?.outcome, known: (t) => has(t) || (t.startsWith("น้ำหนัก") && info.patientWeight != null), keep: (id, val, words) => {
    if (id.startsWith("pt:")) return false; // อยู่ในหัวบันทึกแล้ว
    if (id === "val:อายุ" || id === "val:น้ำหนัก") return info[id === "val:อายุ" ? "patientAge" : "patientWeight"] == null && !has(val);
    if (id.startsWith("val:")) return !oLow.includes(val.split(/\s+/)[0].toLowerCase()) && !has(val);
    if (id === "d:ADR.naranjo" && njDiffers) return false;
    // เขียนด้วยคำอื่นแล้ว ("ขนาดสูงเกิน") → ไม่เล่าซ้ำ ยกเว้นปัญหาที่ยังไม่ได้บอกว่าเป็นยาอะไร
    const said = opts.omit?.said?.(id, val) && (!id.startsWith("drp:") || drugs.some((d) => has(d.split(/[\s/(+]/)[0])));
    return !words.every(has) && !said;
  } }).items : null;
  const add = (k) => (story ? story[k].map((s) => s.text) : []);
  sec("S", flowTyped(x.subjective, "subjective", drugs), add("subjective"));
  sec("O", flowTyped(x.objective, "objective", drugs), add("objective"));
  sec("A", flowTyped(x.assessment, "assessment", drugs), [
    ...add("assessment"),
    // ความรุนแรงของอันตรายที่ป้องกันได้ (ระดับที่เลือกในแบบบันทึก)
    list.length && l.severityLevel && !opts.omit?.severity && !new RegExp(`ความรุนแรง\\s*(?::\\s*)?ระดับ\\s*${Number(l.severityLevel)}(?!\\d)`).test(low) && `ความรุนแรง: ${SEVERITY_LEVELS.find((v) => v.value === Number(l.severityLevel))?.label ?? `ระดับ ${l.severityLevel}`}`,
  ]);
  sec("P", flowTyped(x.plan, "plan", drugs), [...add("plan"), x.followUpDate && `นัดติดตาม: ${hosxpDate(x.followUpDate)}`]);
  if (lines[secAt] === "") lines.splice(secAt, 1); // หัวข้อแรกชิดเส้นคั่น
  return toHosxpText(lines.join("\n"));
}

/* ---------- เคสผลงานเด่น (คำนวณอัตโนมัติ แทนการปักหมุดเอง) ----------
 * ให้คะแนนจากผลกระทบ + ผลลัพธ์ + คุณภาพการบันทึก → คะแนน ≥ HIGHLIGHT_MIN = เหมาะนำเสนอ
 *  ความรุนแรงที่ป้องกันได้: ระดับ 3 = 3, ระดับ 2 = 1 · แพทย์ยอมรับ = 2 (ปรับตามบางส่วน = 1, รอผล = -1)
 *  ผู้ป่วยดีขึ้นจริง = 2 · ประหยัดได้ ≥ 1,000 บาท = 2 (> 0 = 1) · ยาเสี่ยงสูง (HAD/NTI/Warfarin/Insulin) = 1
 *  ADR รุนแรง / Naranjo ≥ 5 = 1 · DDI ระดับ Contraindicated/Major = 1 · บันทึกครบ (รายละเอียด DRP + คำอธิบาย) = 1
 *  เคสที่เคยปักหมุด ⭐ ไว้ (ข้อมูลเดิม) = 3
 */
export const HIGHLIGHT_MIN = 6;
export function highlightCase(l) {
  const x = l ?? {};
  const reasons = [];
  let score = 0;
  const add = (n, why) => { score += n; if (why && n > 0) reasons.push(why); };
  if (x.severityLevel === 3) add(3, "ป้องกันอันตรายรุนแรง (ระดับ 3)"); else if (x.severityLevel === 2) add(1, "ป้องกันอันตรายปานกลาง (ระดับ 2)");
  if (x.outcomeStatus === "Accepted") add(2, "แพทย์ยอมรับ"); else if (x.outcomeStatus === "Modified") add(1, "แพทย์ปรับตามบางส่วน"); else if (x.outcomeStatus === "Pending") add(-1);
  if (x.clinicalOutcome === "Improved") add(2, "ผู้ป่วยดีขึ้นจริง");
  const cost = Number(x.costSaving) || 0;
  if (cost >= 1000) add(2, `ประหยัด ${cost.toLocaleString("th-TH")} บาท`); else if (cost > 0) add(1, `ประหยัด ${cost.toLocaleString("th-TH")} บาท`);
  const tags = arr(x.riskTags);
  const hi = [[RISK.HAD, "HAD"], [RISK.NTI, "NTI"], [RISK.WARFARIN, "Warfarin"], [RISK.INSULIN, "Insulin"]].filter(([t]) => tags.includes(t)).map(([, n]) => n);
  if (hi.length) add(1, `ยาเสี่ยงสูง (${hi.join(", ")})`);
  const det = x.drpDetails ?? {};
  const adrSerious = det.ADR && (det.ADR.seriousness === "รุนแรง (Serious)" || naranjoScore(det.ADR.naranjo).score >= 5);
  if (adrSerious) add(1, "ADR รุนแรง / Naranjo ≥ 5");
  if (["Contraindicated", "Major"].includes(det.DDI?.level)) add(1, `DDI ระดับ ${det.DDI.level}`);
  if (Object.keys(det).length && str(x.clinicalNote).trim().length >= 20) add(1, "บันทึกรายละเอียดครบ");
  if (x.isHighlight === true) add(3, "เคยปักหมุดเป็นเคสเด่น");
  return { score, reasons, ok: score >= HIGHLIGHT_MIN };
}
export const isHighlightCase = (l) => highlightCase(l).ok;

/* ---------- ข้อความสำหรับวางใน HOSxP ----------
 * HOSxP เก็บภาษาไทยแบบ TIS-620 — อีโมจิและสัญลักษณ์ Unicode (→ • ✓ — ≥) จะกลายเป็น "?" เมื่อบันทึก
 * จึงแปลงสัญลักษณ์ที่ใช้บ่อยเป็นตัวอักษรธรรมดา แล้วตัดอักขระที่อยู่นอก ASCII + ภาษาไทยทิ้ง
 */
const HOSXP_MAP = [
  [/[→⇒➜]/g, "->"], [/[←⇐]/g, "<-"], [/[•·▪●◦]/g, "-"], [/[–—―]/g, "-"], [/≥/g, ">="], [/≤/g, "<="],
  [/[✓✔]/g, "/"], [/[✗✘✕]/g, "x"], [/×/g, "x"], [/±/g, "+/-"], [/µ/g, "u"], [/°/g, " องศา"],
  [/[“”„]/g, '"'], [/[‘’‚]/g, "'"], [/…/g, "..."],
  // ตัวอักษรที่ HOSxP เก็บไม่ได้แต่เปลี่ยนความหมายถ้าหายไป: μ (Greek) "50 μg" ห้ามเหลือ "50 g"
  [/μ/g, "u"], [/(\d)\s*½/g, "$1 1/2"], [/½/g, "1/2"], [/¼/g, "1/4"], [/¾/g, "3/4"], [/²/g, "2"], [/³/g, "3"], [/℃/g, " องศา C"], [/[↑⬆]/g, "เพิ่ม"], [/[↓⬇]/g, "ลด"], [/≠/g, "ไม่เท่ากับ"], [/≈/g, "ประมาณ "], [/\u00a0/g, " "],
];
export function toHosxpText(text) {
  let s = str(text);
  for (const [re, to] of HOSXP_MAP) s = s.replace(re, to);
  return s
    .replace(/[^\t\n\r\x20-\x7Eก-ฺ฿-๛]/g, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/ {2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
/** วันที่แบบเวชระเบียน: 13/12/2569 */
function hosxpDate(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(ymd));
  return m ? `${+m[3]}/${+m[2]}/${+m[1] + 543}` : dash(ymd);
}
/**
 * บันทึกเภสัชกร (Pharmacist note) ของผู้ป่วย 1 ราย สำหรับวางใน HOSxP เพื่อสื่อสารกับทีมสหวิชาชีพ
 * @param {object[]} logs บันทึก DRP ของ AN เดียวกัน (กี่รายการก็ได้)
 * @param {{ alerts?: object[] }} [opts] ประวัติแพ้ยา/ADR (จาก adrAlerts) — ไม่ส่งมา = คำนวณจาก logs
 */
export function formatHosxpNote(logs, opts = {}) {
  const list = arr(logs).filter(Boolean).slice().sort((a, b) => str(a.serviceDate).localeCompare(str(b.serviceDate)) || (a._createdMs ?? 0) - (b._createdMs ?? 0));
  if (!list.length) return "";
  const dates = [...new Set(list.map((l) => str(l.serviceDate)).filter(Boolean))];
  const multiDate = dates.length > 1;
  const last = list[list.length - 1];
  const wards = [...new Set(list.map((l) => str(l.ward).trim()).filter(Boolean))];
  const alerts = opts.alerts ?? adrAlerts(list);
  const lines = [
    `Pharmacist note ${multiDate ? `${hosxpDate(dates[0])} - ${hosxpDate(dates[dates.length - 1])}` : hosxpDate(dates[0])}`,
    `AN ${dash(last.an)} Ward ${wards.length ? wards.join(", ") : "-"}`,
  ];
  if (alerts.length) lines.push(`ประวัติแพ้ยา/ADR: ${alerts.map(adrAlertHosxp).join("; ")}`);
  // หลายยาที่ปัญหา/การจัดการ/ผลเหมือนกันทุกอย่าง (บันทึกแบบ "หลายยา ปัญหาเดียวกัน") → รวมเป็นปัญหาเดียว
  const sig = (l) => arr(l.techChecks).length ? null : JSON.stringify([str(l.serviceDate), arr(l.drpCategories), str(l.clinicalValues).trim(), str(l.clinicalNote).trim(), l.drpDetails ?? {}, arr(l.interventions), str(l.outcomeStatus)]);
  const probs = [];
  for (const l of list) {
    const k = sig(l);
    const prev = probs[probs.length - 1];
    if (k && prev && prev.k === k) prev.drugs.push(dash(l.drugName));
    else probs.push({ k, l, drugs: [dash(l.drugName)] });
  }
  probs.forEach(({ l, drugs }, i) => {
    const drp = arr(l.drpCategories);
    const tech = formatTechCheckLines(l);
    lines.push("", `${probs.length > 1 ? `ปัญหาที่ ${i + 1}: ` : "ปัญหา: "}${[...new Set(drugs)].join(", ")}${multiDate ? ` (${hosxpDate(l.serviceDate)})` : ""}`);
    lines.push(`- DRP: ${drp.length ? drp.join(", ") : tech.length ? "ประเมินเทคนิคการใช้ยา (ไม่พบปัญหา)" : "-"}`);
    if (str(l.clinicalValues).trim()) lines.push(`- ข้อมูลทางคลินิก: ${str(l.clinicalValues).trim()}`);
    formatDrpDetailLines(l, { hosxp: true }).forEach((t) => lines.push(`- ${t}`));
    tech.forEach((t) => lines.push(`- ${t}`));
    if (str(l.clinicalNote).trim()) lines.push(`- รายละเอียด/การประเมิน: ${str(l.clinicalNote).trim().replace(/\s*\n\s*/g, " ")}`);
    lines.push(`- ข้อเสนอแนะ/การจัดการ: ${joinList(l.interventions)}`);
    const om = outcomeMeta(l.outcomeStatus);
    lines.push(`- ผลการตอบรับ: ${om.th ?? om.label} (${om.short})`);
  });
  const fu = [...new Set(list.flatMap((l) => followUpPoints(l)))];
  if (fu.length) lines.push("", "ประเด็นติดตาม:", ...fu.map((p) => `- ${p}`));
  const pharms = [...new Set(list.map((l) => str(l.pharmacistName).trim()).filter(Boolean))];
  lines.push("", `เภสัชกร: ${pharms.length ? pharms.join(", ") : "-"}`);
  return toHosxpText(lines.join("\n"));
}

/* ---------- Thai error mapper ---------- */
const AUTH_ERRORS = {
  "auth/invalid-email": "รูปแบบชื่อผู้ใช้ไม่ถูกต้อง",
  "auth/missing-email": "กรุณากรอกอีเมล",
  "auth/missing-password": "กรุณากรอกรหัสผ่าน",
  "auth/user-disabled": "บัญชีนี้ถูกปิดใช้งานใน Firebase Authentication — ติดต่อผู้ดูแลระบบ",
  "auth/user-not-found": "ไม่พบบัญชีผู้ใช้นี้",
  "auth/wrong-password": "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง",
  "auth/invalid-credential": "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง",
  "auth/invalid-login-credentials": "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง",
  "auth/too-many-requests": "พยายามเข้าสู่ระบบหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่",
  "auth/network-request-failed": "เชื่อมต่อเครือข่ายไม่ได้ — ตรวจสอบ Wi-Fi/อินเทอร์เน็ต",
  "auth/operation-not-allowed": "ยังไม่ได้เปิดใช้ Email/Password ใน Firebase Authentication",
  "auth/unauthorized-domain": "โดเมนนี้ยังไม่ได้รับอนุญาตใน Firebase Authentication → Settings → Authorized domains",
  "auth/api-key-not-valid.-please-pass-a-valid-api-key.": "API Key ใน firebaseConfig ไม่ถูกต้อง",
  "auth/invalid-api-key": "API Key ใน firebaseConfig ไม่ถูกต้อง",
  "auth/internal-error": "เกิดข้อผิดพลาดภายในระบบยืนยันตัวตน กรุณาลองใหม่",
  "auth/web-storage-unsupported": "เบราว์เซอร์ปิดการใช้งาน storage (เช่น โหมดส่วนตัว) — ไม่สามารถจดจำการเข้าสู่ระบบได้",
  "auth/user-token-expired": "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่",
  "auth/quota-exceeded": "มีการเข้าสู่ระบบมากเกินไปในขณะนี้ กรุณารอสักครู่แล้วลองใหม่",
  "auth/requires-recent-login": "กรุณาออกจากระบบแล้วเข้าสู่ระบบใหม่",
  "auth/weak-password": "รหัสผ่านสั้นเกินไป (อย่างน้อย 6 ตัวอักษร)",
  "auth/email-already-in-use": "ชื่อผู้ใช้นี้ถูกใช้แล้ว — เลือกชื่ออื่น หรือกด “เข้าสู่ระบบ” ถ้าเป็นบัญชีของคุณ",
  "auth/admin-restricted-operation": "ระบบปิดการสมัครบัญชีเองอยู่ — กรุณาแจ้งผู้ดูแลระบบ (Admin)",
};
const FIRESTORE_ERRORS = {
  "permission-denied": "ไม่มีสิทธิ์ดำเนินการนี้ (ตรวจสอบสถานะบัญชี/สิทธิ์ หรือ Security Rules)",
  "unauthenticated": "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่",
  "unavailable": "เชื่อมต่อฐานข้อมูลไม่ได้ชั่วคราว — ข้อมูลจะซิงค์อัตโนมัติเมื่อกลับมาออนไลน์",
  "deadline-exceeded": "การเชื่อมต่อช้าเกินไป กรุณาลองใหม่",
  "not-found": "ไม่พบข้อมูล (อาจถูกลบไปแล้ว)",
  "already-exists": "มีข้อมูลนี้อยู่แล้ว",
  "failed-precondition": "ต้องสร้าง Index ใน Firestore หรือเปิดหลายแท็บพร้อมกัน — ดูรายละเอียดในข้อมูลวินิจฉัย",
  "resource-exhausted": "ใช้งานเกินโควตาของ Firestore ชั่วคราว",
  "invalid-argument": "ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง",
  "aborted": "การบันทึกถูกยกเลิกเนื่องจากข้อมูลชนกัน กรุณาลองใหม่",
  "cancelled": "การดำเนินการถูกยกเลิก",
  "internal": "เกิดข้อผิดพลาดภายในฐานข้อมูล กรุณาลองใหม่",
  "unknown": "เกิดข้อผิดพลาดที่ฐานข้อมูล กรุณาลองใหม่ ถ้ายังไม่ได้ให้แจ้งผู้ดูแลระบบ",
  "data-loss": "ฐานข้อมูลอ่านข้อมูลไม่ครบ กรุณาลองใหม่ ถ้ายังไม่ได้ให้แจ้งผู้ดูแลระบบ",
  "out-of-range": "ค่าที่ส่งอยู่นอกช่วงที่กำหนด กรุณาตรวจสอบอีกครั้ง",
};
export function mapFirebaseError(err, fallback = "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง") {
  const code = str(err?.code).toLowerCase();
  if (["already-resolved", "note-full", "master-not-ready", "need-online", "already-restored", "restore-invalid", "not-owner"].includes(code)) return str(err?.message) || fallback;
  if (!code) {
    const msg = str(err?.message);
    if (/firebase-not-configured/.test(msg)) return "ยังไม่ได้ตั้งค่า firebaseConfig ใน js/firebase.js";
    if (/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(msg)) {
      return "โหลด Firebase SDK ไม่ได้ (ออฟไลน์หรือเครือข่ายบล็อก gstatic.com)";
    }
    return msg ? `${fallback} (${msg.slice(0, 140)})` : fallback;
  }
  if (AUTH_ERRORS[code]) return AUTH_ERRORS[code];
  const short = code.replace(/^firestore\//, "");
  if (FIRESTORE_ERRORS[short]) return FIRESTORE_ERRORS[short];
  if (code.startsWith("auth/")) return `${fallback} (${code})`;
  return `${fallback} (${code})`;
}

/* ---------- misc ---------- */
export function isIos() {
  const ua = navigator.userAgent || "";
  return /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
export function isStandalone() {
  return window.matchMedia?.("(display-mode: standalone)")?.matches || window.navigator.standalone === true;
}
export function initials(name) {
  const s = str(name).replace(/^(ภก\.|ภญ\.|นาย|นาง(สาว)?)\s*/u, "").trim();
  return s ? s.slice(0, 2).toUpperCase() : "?";
}
/** สร้าง id สั้น ๆ (ใช้ใน Demo) */
export function shortId(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/* ---------- คุณภาพข้อมูล ---------- */
/** ช่วงค่าที่เป็นไปได้ของค่าแล็บ/ค่าทางคลินิกที่พบบ่อย — ใช้จับทศนิยมผิด/หน่วยผิด (ไม่ใช่ค่าปกติ) */
const VALUE_RANGES = [
  { label: "INR", re: /(?<![a-z])inr\s*[:=]?\s*(\d+(?:\.\d+)?)/gi, min: 0.5, max: 15 },
  { label: "CrCl", re: /(?<![a-z])(?:crcl|clcr)\s*[:=]?\s*(\d+(?:\.\d+)?)/gi, min: 1, max: 250 },
  { label: "eGFR", re: /(?<![a-z])egfr\s*[:=]?\s*(\d+(?:\.\d+)?)/gi, min: 1, max: 200 },
  { label: "SCr", re: /(?<![a-z])(?:scr|s\.cr|creatinine)\s*[:=]?\s*(\d+(?:\.\d+)?)/gi, min: 0.1, max: 20, hint: "ถ้าเป็น µmol/L ให้หาร 88.4 เป็น mg/dL" },
  { label: "K", re: /(?<![a-z])k\+?\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(?:meq|mmol)?/gi, min: 1.5, max: 9 },
  { label: "Na", re: /(?<![a-z])na\+?\s*[:=]?\s*(\d+(?:\.\d+)?)/gi, min: 100, max: 185 },
  { label: "DTX/FBS", re: /(?<![a-z])(?:dtx|fbs|cbg)\s*[:=]?\s*(\d+(?:\.\d+)?)/gi, min: 10, max: 1500 },
  { label: "น้ำหนัก", re: /(?:น้ำหนัก|นน\.?|(?<![a-z])bw)\s*[:=]?\s*(\d+(?:\.\d+)?)/gi, min: 0.5, max: 300 },
  { label: "Hb", re: /(?<![a-z])(?:hb|hemoglobin)\s*[:=]?\s*(\d+(?:\.\d+)?)(?!\s*\/)/gi, min: 2, max: 25, hint: "ถ้าเป็น g/L ให้หาร 10" },
  { label: "Alb", re: /(?<![a-z])(?:alb|albumin)\s*[:=]?\s*(\d+(?:\.\d+)?)(?![\d.]*\d|\s*(?:%|g(?![a-z])(?!\s*\/)|ml|mg))/gi, min: 0.5, max: 6.5, hint: "ถ้าเป็น g/L ให้หาร 10" },
  { label: "HbA1c", re: /(?<![a-z])hba1c\s*[:=]?\s*(\d+(?:\.\d+)?)/gi, min: 3, max: 20 },
  { label: "BT", re: /(?<![a-z])(?:bt|temp)\s*[:=]?\s*(\d+(?:\.\d+)?)/gi, min: 30, max: 43 },
  { label: "SpO2", re: /(?<![a-z])(?:spo2|o2\s*sat)\s*[:=]?\s*(\d+(?:\.\d+)?)/gi, min: 40, max: 100 },
  { label: "ชีพจร", re: /(?<![a-z])(?:hr|pulse|ชีพจร)\s*[:=]?\s*(\d+(?:\.\d+)?)(?!\s*(?:h|ชม))/gi, min: 20, max: 300 },
  { label: "BP ตัวบน", re: /(?<![a-z])(?:bp|ความดัน)\s*[:=]?\s*(\d+)\s*\/\s*\d+/gi, min: 40, max: 300 },
  { label: "BP ตัวล่าง", re: /(?<![a-z])(?:bp|ความดัน)\s*[:=]?\s*\d+\s*\/\s*(\d+)/gi, min: 10, max: 200 },
  { label: "อายุ", re: /อายุ\s*[:=]?\s*(\d+(?:\.\d+)?)\s*ปี/g, min: 0, max: 120 },
];
/** หาค่าที่อยู่นอกช่วงที่เป็นไปได้ในข้อความค่าทางคลินิก → [{ label, value, min, max, hint, index, length }] (index/length = ตำแหน่งในข้อความ) */
export function implausibleValues(text) {
  const t = maskDoses(text); // ขนาดยา (vitamin K 10 mg) ไม่ใช่ค่าแล็บ
  const out = [];
  for (const r of VALUE_RANGES) {
    for (const m of t.matchAll(r.re)) {
      const v = Number(m[1]);
      if (Number.isFinite(v) && (v < r.min || v > r.max)) out.push({ label: r.label, value: m[1], min: r.min, max: r.max, hint: r.hint ?? "", index: m.index, length: m[0].trimEnd().length });
    }
  }
  return out;
}
const UNFILLED_RE = /\.\.\.|…/;
/** ปัญหาคุณภาพข้อมูลของบันทึกที่บันทึกแล้ว (ใช้กรอง "ข้อมูลไม่ครบ" ในประวัติ) → ข้อความสั้น ๆ */
export function logQualityIssues(l) {
  const out = [];
  const note = str(l?.clinicalNote).trim();
  const det = l?.drpDetails ?? {};
  const drps = arr(l?.drpCategories);
  const dk = (k) => DRP_CATEGORIES.find((d) => d.key === k)?.value;
  const detTxt = Object.values(det).flatMap((r) => Object.values(r ?? {})).filter((x) => typeof x === "string");
  if ([l?.clinicalValues, note, ...detTxt].some((x) => UNFILLED_RE.test(str(x)))) out.push("มีช่อง “...” ที่ยังไม่ได้กรอก");
  if (l?.outcomeStatus === "Rejected" && !note) out.push("ไม่ยอมรับ แต่ไม่ระบุเหตุผล");
  if (l?.outcomeStatus === "Modified" && !note) out.push("ยอมรับบางส่วน แต่ไม่ระบุว่าปรับอย่างไร");
  if (Number(l?.severityLevel) === 3 && !note) out.push("ระดับ 3 แต่ไม่มีรายละเอียด");
  const bare = !note && !str(l?.clinicalValues).trim();
  if ((drps.includes(dk("OVERDOSE")) && !str(det.OVERDOSE?.recommended).trim() && bare) || (drps.includes(dk("SUBDOSE")) && !str(det.SUBDOSE?.recommended).trim() && bare)) out.push("DRP ขนาดยา แต่ไม่ระบุขนาดยาที่แนะนำ");
  if (drps.includes(dk("DDI")) && !str(det.DDI?.pairDrug).trim() && !note) out.push("DDI แต่ไม่ระบุยาคู่");
  if (drps.includes(dk("ADR")) && !str(det.ADR?.reaction).trim() && !note) out.push("ADR แต่ไม่ระบุอาการ");
  const bad = implausibleValues(l?.clinicalValues);
  if (bad.length) out.push(`ค่าผิดปกติ: ${bad.map((b) => `${b.label} ${b.value}`).join(", ")}`);
  return out;
}

/* ---------- ตรวจ AN พิมพ์ผิด ----------
 * AN ผิดทำให้ประวัติผู้ป่วยแตกเป็นหลายคน (หาประวัติแพ้ยา/เคสรอติดตามไม่เจอ, นับผู้ป่วยเกิน)
 * เรียนรู้รูปแบบ AN ของโรงพยาบาลจากบันทึกที่มีอยู่ (ไม่ fix รูปแบบตายตัว) */
/** รูปแบบ AN ที่ต่างจาก AN ส่วนใหญ่ในระบบ → ข้อความ หรือ "" (ต้องมี AN อ้างอิงอย่างน้อย 10 ราย และ ≥80% เหมือนกัน) */
export function anFormatIssue(an, knownAns = []) {
  const a = normalizeAn(an);
  const known = [...new Set(arr(knownAns).map(normalizeAn).filter(Boolean))].filter((x) => x !== a);
  if (!a || known.length < 10) return "";
  const digits = known.filter((x) => /^\d+$/.test(x));
  if (digits.length / known.length < 0.8) return "";
  if (!/^\d+$/.test(a)) return `AN “${a}” มีตัวอักษร/สัญลักษณ์ แต่ AN ในระบบเป็นตัวเลขล้วน`;
  const byLen = new Map();
  digits.forEach((x) => byLen.set(x.length, (byLen.get(x.length) || 0) + 1));
  const [len, n] = [...byLen.entries()].sort((p, q) => q[1] - p[1])[0];
  if (n / digits.length >= 0.8 && a.length !== len) return `AN “${a}” มี ${a.length} หลัก แต่ AN ในระบบส่วนใหญ่มี ${len} หลัก`;
  return "";
}
/** AN ที่ต่างกันแค่สลับตัวเลข 2 ตัวที่ติดกัน (เช่น 6910243 ↔ 6910234) → AN นั้น หรือ "" */
export function anTransposeMatch(an, candidates = []) {
  const a = normalizeAn(an);
  if (a.length < 4) return "";
  for (const c0 of arr(candidates)) {
    const c = normalizeAn(c0);
    if (c.length !== a.length || c === a) continue;
    const diff = [];
    for (let i = 0; i < a.length && diff.length <= 2; i++) if (a[i] !== c[i]) diff.push(i);
    if (diff.length === 2 && diff[1] === diff[0] + 1 && a[diff[0]] === c[diff[1]] && a[diff[1]] === c[diff[0]]) return c;
  }
  return "";
}
