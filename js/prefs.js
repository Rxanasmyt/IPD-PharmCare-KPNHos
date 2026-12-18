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
