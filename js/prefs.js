/* =====================================================================
 * js/prefs.js — ค่าส่วนตัวของผู้ใช้ที่เก็บในเครื่อง (แยกตาม uid)
 *  - ฉบับร่างแบบบันทึก (draft): มือถือ/อุปกรณ์ส่วนตัว (“จดจำการเข้าสู่ระบบ”) → localStorage
 *    คอมพิวเตอร์ส่วนกลาง → sessionStorage (หายเมื่อปิดแท็บ) และล้างทุกครั้งที่ออกจากระบบ
 *  - สถิติยาที่ใช้บ่อย และ Preset ส่วนตัว → localStorage (ไม่มีข้อมูลผู้ป่วย)
 * ===================================================================== */

import { state, lsGet, lsSet, ssGet, ssSet, LS_KEYS, isDemo } from "./state.js";
import { str, arr } from "./utils.js";

const KEYS = Object.freeze({
  draft: "ipd_draft_v1",
  soapDraft: "ipd_soap_draft_v1",
  drugUsage: "ipd_drug_usage_v1",
  presets: "ipd_my_presets_v1",
  detailMemo: "ipd_detail_memo_v1",
  soapLearn: "ipd_soap_learn_v1",
});
export const MAX_MY_PRESETS = 12;
const MAX_DRUG_ENTRIES = 80;

const uidKey = (base, uid = state.user?.uid) => `${base}:${uid ?? "anon"}`;
const readJson = (getter, key, fallback) => {
  try { const v = getter(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
};
const draftInLocal = () => !isDemo() && lsGet(LS_KEYS.rememberSession, "0") === "1";

/* ---------- Draft ---------- */
export function loadDraft() {
  if (!state.user) return null;
  const d = readJson(draftInLocal() ? lsGet : ssGet, uidKey(KEYS.draft), null);
  return d && typeof d === "object" ? d : null;
}
export function saveDraft(values) {
  if (!state.user) return;
  (draftInLocal() ? lsSet : ssSet)(uidKey(KEYS.draft), JSON.stringify({ ...values, savedAt: Date.now() }));
}
export function clearDraft(uid = state.user?.uid) {
  if (!uid) return;
  const k = uidKey(KEYS.draft, uid);
  lsSet(k, null);
  ssSet(k, null);
}
/** ล้างร่างใน sessionStorage (คอมพิวเตอร์ส่วนกลาง) — เรียกตอนออกจากระบบ */
export function clearSessionDraft(uid = state.user?.uid) {
  if (!uid) return;
  ssSet(uidKey(KEYS.draft, uid), null);
  ssSet(uidKey(KEYS.soapDraft, uid), null);
  if (!draftInLocal()) lsSet(uidKey(KEYS.soapDraft, uid), null); // ร่าง SOAP จากเวอร์ชันก่อนที่เคยเก็บใน localStorage
}

/* ---------- SOAP Draft (นโยบายที่เก็บเดียวกับฉบับร่างแบบบันทึก) ---------- */
export function loadSoapDraft() {
  if (!state.user) return null;
  const k = uidKey(KEYS.soapDraft);
  let d = readJson(draftInLocal() ? lsGet : ssGet, k, null);
  if (!draftInLocal()) {
    // ย้ายร่างเก่าที่ค้างใน localStorage ของเครื่องส่วนกลางไปไว้เฉพาะแท็บนี้
    const legacy = readJson(lsGet, k, null);
    if (legacy) { lsSet(k, null); if (!d) { d = legacy; ssSet(k, JSON.stringify(legacy)); } }
  }
  return d && typeof d === "object" ? d : null;
}
export function saveSoapDraft(values) {
  if (!state.user) return;
  const k = uidKey(KEYS.soapDraft);
  if (!values) { lsSet(k, null); ssSet(k, null); return; }
  (draftInLocal() ? lsSet : ssSet)(k, JSON.stringify(values));
}
/** ฉบับร่างที่มีเนื้อหาจริง (ไม่ใช่แค่วันที่/AN/Ward/ชื่อเภสัชกรที่เติมอัตโนมัติ) */
export function isMeaningfulDraft(v) {
  if (!v) return false;
  return !!(str(v.drugName) || arr(v.extraDrugs).length || arr(v.drpCategories).length || arr(v.interventions).length || arr(v.riskTags).length || arr(v.techChecks).length || str(v.clinicalValues) || str(v.clinicalNote)
    || (v.soap && typeof v.soap === "object" && Object.values(v.soap).some((x) => str(x).trim())));
}

/* ---------- Drug usage (ยาที่ใช้บ่อยของฉัน) ---------- */
function loadUsage() {
  const u = readJson(lsGet, uidKey(KEYS.drugUsage), {});
  return u && typeof u === "object" ? u : {};
}
export function recordDrugUse(name) {
  const n = str(name).trim();
  if (!n || !state.user) return;
  const usage = loadUsage();
  const key = n.toLowerCase();
  const cur = usage[key] ?? { name: n, n: 0, t: 0 };
  usage[key] = { name: n, n: cur.n + 1, t: Date.now() };
  const entries = Object.entries(usage);
  if (entries.length > MAX_DRUG_ENTRIES) {
    entries.sort((a, b) => score(b[1]) - score(a[1]));
    lsSet(uidKey(KEYS.drugUsage), JSON.stringify(Object.fromEntries(entries.slice(0, MAX_DRUG_ENTRIES))));
    return;
  }
  lsSet(uidKey(KEYS.drugUsage), JSON.stringify(usage));
}
/** คะแนน = จำนวนครั้ง ลดลงครึ่งหนึ่งทุก 30 วันที่ไม่ได้ใช้ → ยาที่ใช้บ่อยช่วงนี้ขึ้นก่อน */
const score = (e, now = Date.now()) => e.n * Math.pow(0.5, Math.max(0, now - e.t) / (30 * 864e5));

export function topDrugs(limit = 8) {
  let entries = Object.values(loadUsage());
  if (!entries.length && state.user) {
    // ยังไม่มีสถิติในเครื่องนี้ → เริ่มจากประวัติที่ตัวเองบันทึก (ที่โหลดไว้แล้ว)
    const tmp = new Map();
    for (const l of state.logs) {
      if (l.recordedByUid !== state.user.uid || !l.drugName) continue;
      const k = l.drugName.toLowerCase();
      const cur = tmp.get(k) ?? { name: l.drugName, n: 0, t: 0 };
      cur.n += 1;
      cur.t = Math.max(cur.t, l._createdMs || 0);
      tmp.set(k, cur);
    }
    entries = [...tmp.values()];
  }
  return entries.sort((a, b) => score(b) - score(a)).slice(0, limit).map((e) => e.name);
}

/* ---------- My presets (Preset ส่วนตัว) ---------- */
export function loadMyPresets() {
  const list = readJson(lsGet, uidKey(KEYS.presets), []);
  return Array.isArray(list) ? list.filter((p) => p && p.id && p.label) : [];
}
export function saveMyPresets(list) {
  lsSet(uidKey(KEYS.presets), JSON.stringify(list.slice(0, MAX_MY_PRESETS)));
}

/* ---------- ขนาดยา/ข้อเสนอแนะที่ใช้บ่อยของฉัน (ต่อยา ต่อช่องในแบบฟอร์มรายละเอียด DRP) ---------- */
/** ช่องที่จำค่า — เฉพาะขนาดยา/ข้อเสนอแนะ (ไม่จำค่าประเมินเฉพาะผู้ป่วย เช่น CrCl, อาการ) */
export const MEMO_FIELDS = Object.freeze([
  "OVERDOSE.ordered", "OVERDOSE.recommended", "SUBDOSE.ordered", "SUBDOSE.recommended",
  "SELECTION.recommended", "INDICATION.recommended", "OMISSION.recommended", "ROUTE.recommended",
  "ADR.alternative", "MONITOR.detail",
]);
const MAX_MEMO_SLOTS = 200, MAX_MEMO_VALUES = 6;
/** ชื่อยาไม่รวมความแรง: "Meropenem 1 g inj" → "meropenem" */
const drugBase = (name) => str(name).replace(/\s+\d.*$/, "").trim().toLowerCase();
function loadMemo() {
  const m = readJson(lsGet, uidKey(KEYS.detailMemo), null);
  if (m && typeof m === "object") return m;
  // ยังไม่มีในเครื่องนี้ → เริ่มจากประวัติที่ตัวเองบันทึก (ที่โหลดไว้แล้ว)
  const out = {};
  if (state.user) for (const l of state.logs ?? []) if (l.recordedByUid === state.user.uid) addMemo(out, l.drugName, l.drpDetails, l._createdMs || 0);
  return out;
}
function addMemo(memo, drug, details, t) {
  const d = drugBase(drug);
  if (!d || !details || typeof details !== "object") return;
  for (const slot of MEMO_FIELDS) {
    const [key, field] = slot.split(".");
    const v = str(details[key]?.[field]).replace(/\s+/g, " ").trim();
    if (!v || v.length > 120 || /\.\.\.|…/.test(v)) continue;
    const k = `${d}|${slot}`;
    const vals = memo[k] ?? (memo[k] = {});
    const cur = vals[v] ?? { n: 0, t: 0 };
    vals[v] = { n: cur.n + 1, t: Math.max(cur.t, t) };
    const es = Object.entries(vals);
    if (es.length > MAX_MEMO_VALUES) memo[k] = Object.fromEntries(es.sort((a, b) => score(b[1]) - score(a[1])).slice(0, MAX_MEMO_VALUES));
  }
}
/** จำค่าที่บันทึก (เรียกหลังบันทึกสำเร็จ) */
export function recordDetailUse(drug, details) {
  if (!state.user) return;
  const memo = loadMemo();
  addMemo(memo, drug, details, Date.now());
  let es = Object.entries(memo);
  if (es.length > MAX_MEMO_SLOTS) {
    const best = (vals) => Math.max(0, ...Object.values(vals).map((e) => score(e)));
    es = es.sort((a, b) => best(b[1]) - best(a[1])).slice(0, MAX_MEMO_SLOTS);
  }
  lsSet(uidKey(KEYS.detailMemo), JSON.stringify(Object.fromEntries(es)));
}
/** ค่าที่ฉันใช้บ่อยกับยานี้ในช่องนี้ (ใช้บ่อย/ล่าสุดก่อน) */
export function detailSuggestions(drug, key, field, limit = 3) {
  const d = drugBase(drug);
  if (!d || !state.user || !MEMO_FIELDS.includes(`${key}.${field}`)) return [];
  const vals = loadMemo()[`${d}|${key}.${field}`] ?? {};
  return Object.entries(vals).sort((a, b) => score(b[1]) - score(a[1])).slice(0, limit).map(([v]) => v);
}

/* ---------- เรียนรู้จากการ "✕ เอาออก (อ่านผิด)" ของการอ่าน SOAP (ต่อผู้ใช้ ในเครื่องนี้) ---------- */
const MAX_LEARN_ITEMS = 150;
const learnId = (key, phrase) => `${key}|${str(phrase).toLowerCase().replace(/\s+/g, " ").trim().slice(0, 80)}`;
function loadLearn() {
  const d = readJson(lsGet, uidKey(KEYS.soapLearn), null);
  return d && typeof d === "object" && d.items ? d : { auto: 0, removed: 0, items: {} };
}
/**
 * บันทึกผลตอนกดบันทึก: ข้อที่ระบบเติมจาก SOAP แล้วผู้ใช้ "คงไว้" หรือ "เอาออก"
 * @param {{key: string, label?: string, phrase?: string, kept: boolean}[]} items
 */
export function recordSoapFeedback(items) {
  if (!state.user || !items?.length) return;
  const d = loadLearn();
  for (const x of items) {
    const id = learnId(x.key, x.phrase);
    const cur = d.items[id] ?? { key: x.key, label: x.label ?? x.key, phrase: str(x.phrase).slice(0, 80), r: 0, k: 0, t: 0 };
    if (x.kept) cur.k++; else { cur.r++; d.removed++; }
    d.auto++;
    cur.t = Date.now();
    if (x.label) cur.label = x.label;
    d.items[id] = cur;
  }
  const es = Object.entries(d.items);
  if (es.length > MAX_LEARN_ITEMS) d.items = Object.fromEntries(es.sort((a, b) => (b[1].r - a[1].r) || (b[1].t - a[1].t)).slice(0, MAX_LEARN_ITEMS));
  lsSet(uidKey(KEYS.soapLearn), JSON.stringify(d));
}
/** วลีนี้ → ข้อนี้ ถูกเอาออก ≥ 2 ครั้ง และบ่อยกว่าที่คงไว้ (×2) → ไม่เติมให้อีก (ยังแสดงชิปให้ "↺ ใส่กลับ" ได้) */
export function soapLearnBlocked(key, phrase) {
  if (!state.user) return 0;
  const e = loadLearn().items[learnId(key, phrase)];
  return e && e.r >= 2 && e.r > e.k * 2 ? e.r : 0;
}
/** รายงานความแม่นยำ: เติมให้ทั้งหมด / ถูกเอาออก / ข้อที่ถูกเอาออกบ่อย */
export function soapLearnReport(limit = 8) {
  const d = loadLearn();
  const items = Object.entries(d.items).map(([id, e]) => ({ id, ...e, blocked: e.r >= 2 && e.r > e.k * 2 }))
    .filter((e) => e.r > 0).sort((a, b) => (b.r - a.r) || (b.t - a.t)).slice(0, limit);
  return { auto: d.auto, removed: d.removed, accuracy: d.auto ? Math.round(((d.auto - d.removed) / d.auto) * 100) : null, items };
}
/** ล้างการเรียนรู้ (ทั้งหมด หรือเฉพาะข้อเดียว) */
export function resetSoapLearn(id) {
  if (!id) { lsSet(uidKey(KEYS.soapLearn), null); return; }
  const d = loadLearn();
  delete d.items[id];
  lsSet(uidKey(KEYS.soapLearn), JSON.stringify(d));
}
