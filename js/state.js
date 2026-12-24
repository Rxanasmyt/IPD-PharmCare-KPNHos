/* =====================================================================
 * js/state.js — สถานะกลางของแอป, event bus, ทะเบียน listener (unsubscribe),
 * ล็อกกันกดซ้ำ, เภสัชกรที่ใช้งาน (localStorage), สถานะออนไลน์/ซิงค์,
 * บัฟเฟอร์ข้อมูลวินิจฉัย, สถานะติดตั้ง PWA และ Demo Mode (แยกขาดจาก Firestore)
 * ===================================================================== */

import { DEFAULT_MASTER_DATA, RISK, DRP, INT, HISTORY_PAGE_SIZE } from "./constants.js";
import { getTodayLocalDateString, toLocalDateString } from "./utils.js";

export const LS_KEYS = Object.freeze({
  activePharmacist: "ipd_active_pharmacist_v1",   // + ":" + uid
  lastWard: "ipd_last_ward_v1",                   // + ":" + uid
  rememberSession: "ipd_remember_session_v1",
  lastBackup: "ipd_last_backup_v1",               // เวลาที่เครื่องนี้ดาวน์โหลดไฟล์สำรองล่าสุด (ms)
  demoMode: "ipd_demo_mode_v1",                   // sessionStorage
  sharedPcNoticeDismissed: "ipd_shared_pc_notice_v1",
});

/** สถานะหลัก (in-memory) — ล้างทั้งหมดเมื่อออกจากระบบ/สลับบัญชี/สลับ Demo */
export const state = {
  mode: "booting",         // "booting" | "login" | "firebase" | "demo"
  user: null,              // { uid, email } (Firebase user หรือ demo)
  profile: null,           // เอกสาร ipd_pharm_users
  logs: [],                // ประวัติล่าสุด (เรียงใหม่ → เก่า)
  logsLimit: HISTORY_PAGE_SIZE,
  logsHasMore: false,
  logsLoaded: false,
  historyMonth: "",        // ถ้ามีค่า (YYYY-MM) → ประวัติจะดึงตามเดือนแทน "ล่าสุด"
  pendingLogs: [],         // เคส Pending ทั้งหมด (ไม่จำกัดช่วง "ล่าสุด") — ใช้นับ/ติดตามเคสค้าง
  workLogs: [],            // บันทึกตามวันที่ให้บริการ 14 วันล่าสุด — ไม่เปลี่ยนตามตัวกรองเดือนของหน้าประวัติ (งานวันนี้ใช้ชุดนี้)
  soapNotes: [],           // SOAP Note ล่าสุด (หรือทั้งเดือนเมื่อ soapMonth มีค่า)
  soapLimit: HISTORY_PAGE_SIZE,
  soapHasMore: false,
  soapLoaded: false,
  soapMonth: "",
  soapError: null,
  soapRecent: [],          // SOAP ย้อนหลัง 90 วัน (คำนวณนัดติดตาม)
  adrLogs: [],             // บันทึก ADR / แพ้ยา ทั้งหมด (ประวัติแพ้ยา)
  masterData: { wards: [], pharmacists: [], drugs: [] },
  masterLoaded: false,
  masterSure: false, // ข้อมูลมาตรฐานมาจากฐานข้อมูลจริง (ไม่ใช่ "ว่าง" เพราะออฟไลน์และไม่มีสำเนาในเครื่อง)
  users: [],               // Admin เท่านั้น
  usersLoaded: false,
  activeTab: "log",
  network: { online: typeof navigator !== "undefined" ? navigator.onLine : true },
  sync: { fromCache: false, hasPendingWrites: false, pendingCount: 0, lastSyncedAt: null, error: null, connecting: false, queue: [] },
  isSubmitting: Object.create(null),
  diagnostics: [],
  install: { deferredPrompt: null, installed: false },
};

/* ---------- Event bus ---------- */
const bus = new Map();
/** subscribe(topic, fn) → คืนฟังก์ชันยกเลิก */
export function on(topic, fn) {
  if (!bus.has(topic)) bus.set(topic, new Set());
  bus.get(topic).add(fn);
  return () => bus.get(topic)?.delete(fn);
}
export function emit(topic, payload) {
  const set = bus.get(topic);
  if (!set) return;
  for (const fn of [...set]) {
    try { fn(payload); } catch (err) { logDiagnostic("event:" + topic, err); }
  }
}
// topics: "logs" | "master" | "users" | "profile" | "sync" | "network" | "session" | "install"

/* ---------- Listener registry (Firestore onSnapshot) ---------- */
const listeners = new Map();
export function registerListener(key, unsubscribe) {
  if (listeners.has(key)) {
    try { listeners.get(key)(); } catch { /* ignore */ }
  }
  if (typeof unsubscribe === "function") listeners.set(key, unsubscribe);
}
export function unregisterListener(key) {
  const fn = listeners.get(key);
  if (fn) {
    try { fn(); } catch { /* ignore */ }
    listeners.delete(key);
  }
}
/** ยกเลิกทุก listener (ยกเว้น key ใน except เช่น "profile" ขณะรออนุมัติ) */
export function teardownAllListeners(except = []) {
  for (const [key, fn] of [...listeners]) {
    if (except.includes(key)) continue;
    try { fn(); } catch (err) { console.warn("[listener] unsubscribe failed", key, err); }
    listeners.delete(key);
  }
}
export const activeListenerKeys = () => [...listeners.keys()];

/** ล้างข้อมูลทั้งหมดในหน่วยความจำ (เรียกหลัง teardownAllListeners) */
export function resetSessionState() {
  state.user = null;
  state.profile = null;
  state.logs = [];
  state.logsLimit = HISTORY_PAGE_SIZE;
  state.logsHasMore = false;
  state.logsLoaded = false;
  state.historyMonth = "";
  state.pendingLogs = [];
  state.workLogs = [];
  state.soapNotes = [];
  state.soapLimit = HISTORY_PAGE_SIZE;
  state.soapHasMore = false;
  state.soapLoaded = false;
  state.soapMonth = "";
  state.soapError = null;
  state.soapRecent = [];
  state.adrLogs = [];
  state.masterData = { wards: [], pharmacists: [], drugs: [] };
  state.masterLoaded = false;
  state.masterSure = false;
  state.users = [];
  state.usersLoaded = false;
  state.sync = { fromCache: false, hasPendingWrites: false, pendingCount: 0, lastSyncedAt: null, error: null, connecting: false, queue: [] };
  state.isSubmitting = Object.create(null);
}

/* ---------- Submit locks (กันกดซ้ำ) ---------- */
export function lock(key) {
  if (state.isSubmitting[key]) return false;
  state.isSubmitting[key] = true;
  return true;
}
export function unlock(key) {
  delete state.isSubmitting[key];
}
export const isLocked = (key) => !!state.isSubmitting[key];

/* ---------- Storage helpers (ปลอดภัยเมื่อ storage ถูกปิด) ---------- */
/** เบราว์เซอร์ยอมให้เขียนที่เก็บข้อมูลหรือไม่ (โหมดส่วนตัว / นโยบายเครื่อง / พื้นที่เต็ม) */
export function storageWritable() {
  try {
    for (const s of [localStorage, sessionStorage]) { s.setItem("wardrx.probe", "1"); s.removeItem("wardrx.probe"); }
    return true;
  } catch { return false; }
}
export function lsGet(key, fallback = null) {
  try { const v = localStorage.getItem(key); return v === null ? fallback : v; } catch { return fallback; }
}
export function lsSet(key, value) {
  try { value === null || value === undefined ? localStorage.removeItem(key) : localStorage.setItem(key, String(value)); } catch { /* ignore */ }
}
export function ssGet(key, fallback = null) {
  try { const v = sessionStorage.getItem(key); return v === null ? fallback : v; } catch { return fallback; }
}
export function ssSet(key, value) {
  try { value === null || value === undefined ? sessionStorage.removeItem(key) : sessionStorage.setItem(key, String(value)); } catch { /* ignore */ }
}

/* ---------- Active pharmacist / last ward ---------- */
const scoped = (base) => `${base}:${state.user?.uid ?? "anon"}`;
export function getActivePharmacist() {
  return lsGet(scoped(LS_KEYS.activePharmacist), "") || state.profile?.fullName || "";
}
export function setActivePharmacist(name) {
  lsSet(scoped(LS_KEYS.activePharmacist), name || null);
  emit("profile");
}
export const getLastWard = () => lsGet(scoped(LS_KEYS.lastWard), "");
export const setLastWard = (ward) => lsSet(scoped(LS_KEYS.lastWard), ward || null);

/* ---------- Diagnostics buffer ---------- */
// เก็บในเครื่องนี้ข้ามการรีเฟรช (ข้อความข้อผิดพลาดของระบบเท่านั้น ไม่มีข้อมูลที่กรอก) เพื่อย้อนหาปัญหาได้
const MAX_DIAG = 100;
const DIAG_KEY = "ipd_diagnostics_v1";
const saveDiag = () => lsSet(DIAG_KEY, state.diagnostics.length ? JSON.stringify(state.diagnostics) : null);
try { const d = JSON.parse(lsGet(DIAG_KEY, "[]")); if (Array.isArray(d)) state.diagnostics.push(...d.filter((x) => x?.at).slice(0, MAX_DIAG)); } catch { /* ข้อมูลเสีย → เริ่มใหม่ */ }
export function clearDiagnostics() { state.diagnostics.length = 0; saveDiag(); emit("diagnostics"); }
export function logDiagnostic(source, err) {
  const message = err?.message ?? (typeof err === "string" ? err : JSON.stringify(err ?? "")).slice(0, 400);
  const entry = {
    at: new Date().toISOString(),
    source: String(source ?? "app"),
    code: err?.code ?? "",
    message: String(message ?? "").slice(0, 400),
    stack: String(err?.stack ?? "").split("\n").slice(0, 4).join("\n"),
  };
  state.diagnostics.unshift(entry);
  if (state.diagnostics.length > MAX_DIAG) state.diagnostics.length = MAX_DIAG;
  saveDiag();
  emit("diagnostics");
  return entry;
}

/* ---------- Mode helpers ---------- */
export const isDemo = () => state.mode === "demo";
export const isFirebaseMode = () => state.mode === "firebase";

/* =====================================================================
 * DEMO MODE — ชุดข้อมูลตัวอย่างในหน่วยความจำเท่านั้น
 * ไม่มีการเรียก Firestore ใด ๆ และถูกล้างทิ้งทันทีเมื่อออกจาก Demo
 * ===================================================================== */
export const DEMO_PROFILE = Object.freeze({
  uid: "demo-admin",
  email: "demo@ipd-pharmcare.local",
  fullName: "ภก.ทดลอง ระบบ (Demo)",
  role: "admin",
  status: "active",
  permissions: { canEditOthers: true, canDeleteLogs: true, canExportData: true },
  allowedWards: [],
});

/** สุ่มแบบกำหนด seed ได้ — ข้อมูล demo เหมือนเดิมทุกครั้ง */
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

export function buildDemoDataset() {
  const rnd = seeded(20261211);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const pickSome = (list, min, max) => {
    const n = min + Math.floor(rnd() * (max - min + 1));
    const copy = [...list];
    const out = [];
    while (out.length < n && copy.length) out.push(copy.splice(Math.floor(rnd() * copy.length), 1)[0]);
    return out;
  };
  const pharmacists = ["ภก.สมชาย ใจดี", "ภญ.วรรณา ศรีสุข", "ภญ.ปิยะนุช แก้วมณี", "ภก.ธีรวัฒน์ บุญมา"];
  const wards = DEFAULT_MASTER_DATA.wards.slice(0, 6);
  const drugs = DEFAULT_MASTER_DATA.drugs.map((d) => ({ ...d }));
  const scenarios = [
    { drug: "Enoxaparin", risks: [RISK.HAD, RISK.RENAL, RISK.GERI], drps: [DRP.OVERDOSE], ints: [INT.DOSE_CALC, INT.CONSULT_MD], values: "CrCl 24 ml/min, น้ำหนัก 52 kg", note: "ขอปรับขนาดยาตาม CrCl เป็น 1 mg/kg OD", sev: 3 },
    { drug: "Warfarin", risks: [RISK.WARFARIN, RISK.NTI, RISK.HAD], drps: [DRP.OVERDOSE, DRP.DDI], ints: [INT.CONSULT_MD, INT.COUNSEL], values: "INR 4.8", note: "ได้ร่วมกับ Co-trimoxazole เสนอ hold 1 dose", sev: 3 },
    { drug: "Ceftriaxone", risks: [RISK.AMS], drps: [DRP.ROUTE], ints: [INT.CONSULT_MD], values: "", note: "ครบ 7 วัน ไข้ลง เสนอหยุดยา", sev: 1 },
    { drug: "Vancomycin", risks: [RISK.AMS, RISK.RENAL, RISK.NTI], drps: [DRP.OVERDOSE], ints: [INT.DOSE_CALC, INT.CONSULT_MD], values: "CrCl 38 ml/min, Vanco trough 22 mcg/mL", note: "เสนอปรับ interval เป็น q24h", sev: 2 },
    { drug: "Insulin RI (Regular)", risks: [RISK.INSULIN, RISK.HAD], drps: [DRP.ROUTE], ints: [INT.NURSE], values: "DTX 62 mg/dL", note: "ประสานพยาบาลปรับเวลาให้ยาตามมื้ออาหาร", sev: 2 },
    { drug: "Metformin", risks: [RISK.RENAL], drps: [DRP.INDICATION], ints: [INT.DOSE_CALC, INT.CONSULT_MD], values: "eGFR 25 ml/min/1.73m²", note: "เสนอหยุด Metformin", sev: 2 },
    { drug: "Amoxicillin/Clavulanate", risks: [RISK.ADR], drps: [DRP.ADR], ints: [INT.NARANJO, INT.CONSULT_MD], values: "", note: "ผื่น MP rash, Naranjo 6 (probable)", sev: 2,
      details: { ADR: { kind: "แพ้ยา (Allergy)", reaction: "ผื่นแดงคันทั่วตัว (MP rash)", onset: "2 วัน", seriousness: "ปานกลาง", naranjo: ["Y", "Y", "Y", "", "N", "", "", "", "", ""], naranjoScore: 6, actions: ["หยุดยาที่สงสัย", "ออกบัตรแพ้ยา"] } } },
    { drug: "Enalapril", risks: [RISK.DISCHARGE, RISK.GERI], drps: [DRP.OMISSION], ints: [INT.CONSULT_MD, INT.COUNSEL], values: "", note: "ยาเดิมไม่ได้สั่งต่อ (Med Rec)", sev: 1, source: "MedRec" },
    { drug: "Potassium chloride inj.", risks: [RISK.HAD], drps: [DRP.ROUTE], ints: [INT.NURSE, INT.CONSULT_MD], values: "K 2.9 mEq/L", note: "อัตราเร็วการให้ยาสูงเกิน แนะนำเจือจาง", sev: 3 },
    { drug: "Digoxin", risks: [RISK.HAD, RISK.NTI, RISK.GERI], drps: [DRP.OVERDOSE], ints: [INT.CONSULT_MD], values: "CrCl 30 ml/min", note: "HR 52 เสนอ hold", sev: 3 },
    { drug: "Phenytoin", risks: [RISK.NTI, RISK.REFER], drps: [DRP.SUBDOSE], ints: [INT.DOSE_CALC, INT.CONSULT_MD], values: "", note: "ชักซ้ำ ส่งต่อ รพ.แม่ข่าย พร้อมสรุปรายการยา", sev: 2 },
    { drug: "Simvastatin", risks: [], drps: [DRP.DDI], ints: [INT.CONSULT_MD], values: "", note: "ใช้ร่วมกับ Clarithromycin", sev: 2 },
    { drug: "Salbutamol nebule", risks: [RISK.DISCHARGE], drps: [], ints: [INT.COUNSEL], values: "", note: "สอนการใช้ MDI + spacer ก่อนกลับบ้าน", sev: 1 },
    { drug: "Gentamicin", risks: [RISK.AMS, RISK.RENAL, RISK.PREG], drps: [DRP.OVERDOSE], ints: [INT.DOSE_CALC], values: "CrCl 45 ml/min", note: "", sev: 2 },
    { drug: "Ceftazidime", risks: [RISK.AMS], drps: [DRP.SELECTION], ints: [INT.CONSULT_MD, INT.SWITCH], values: "H/C: E. coli ESBL", note: "เชื้อดื้อยา เสนอเปลี่ยนเป็น Meropenem", sev: 3 },
    { drug: "Vancomycin", risks: [RISK.AMS, RISK.NTI], drps: [DRP.MONITOR], ints: [INT.LAB], values: "", note: "ยังไม่ได้เจาะ trough เสนอเจาะก่อนเข็มที่ 4", sev: 2 },
    { drug: "Seretide Accuhaler", risks: [RISK.DISCHARGE], drps: [DRP.ADHERENCE], ints: [INT.COUNSEL, INT.MEDREC], values: "", note: "เทคนิคการสูดยาไม่ถูกต้อง สอนและให้สาธิตกลับ", sev: 1 },
    { drug: "Anoro Ellipta", risks: [RISK.TECH, RISK.GERI], drps: [DRP.ADHERENCE], ints: [INT.TECH_TEACH], values: "", note: "COPD สูดยาไม่แรงพอ สอนและให้สาธิตกลับจนถูกต้อง", sev: 1,
      tech: [{ device: "ELLIPTA", product: "Anoro Ellipta", pre: ["Y", "N", "N", "Y", "N", "N", "Y", "Y"], post: ["Y", "Y", "Y", "Y", "Y", "Y", "Y", "Y"] }] },
    { drug: "Mixtard 30 FlexPen", risks: [RISK.TECH, RISK.INSULIN, RISK.HAD], drps: [DRP.ADHERENCE], ints: [INT.TECH_TEACH, INT.NURSE], values: "DTX 62 mg/dL", note: "ไม่คลึงยาก่อนฉีดและถอนเข็มเร็ว สอนการฉีดอินซูลินปากกา", sev: 2,
      tech: [{ device: "INSULIN_PEN", product: "Mixtard 30 FlexPen", pre: ["Y", "N", "Y", "N", "Y", "Y", "Y", "Y", "N", "Y", "N", "Y"], post: ["Y", "Y", "Y", "Y", "Y", "Y", "Y", "Y", "Y", "Y", "Y", "Y"] }] },
    { drug: "Glipizide", risks: [RISK.GERI], drps: [DRP.MEDERROR], ints: [INT.ME_REPORT, INT.CONSULT_MD], values: "", note: "จ่ายยาชื่อคล้าย แก้ไขก่อนถึงผู้ป่วย", sev: 2,
      details: { MEDERROR: { stage: "จ่ายยา (Dispensing)", types: ["ผิดชนิดยา"], ncc: "B: เกิดแต่ไม่ถึงผู้ป่วย", event: "จ่าย Glipizide แทน Glibenclamide", prevention: "แยกชั้นวางยาชื่อคล้าย (LASA)" } } },
  ];
  const outcomes = ["Accepted", "Accepted", "Accepted", "Accepted", "Modified", "Modified", "Rejected", "Pending", "Pending"];
  const sources = ["Proactive", "Proactive", "Consult", "MedRec"];
  const logs = [];
  const now = Date.now();
  const count = 72;
  for (let i = 0; i < count; i++) {
    const daysAgo = Math.floor(Math.pow(rnd(), 1.6) * 120);
    const sc = pick(scenarios);
    const created = new Date(now - daysAgo * 86400000 - Math.floor(rnd() * 8) * 3600000);
    const ward = pick(wards);
    const pharmacistName = pick(pharmacists);
    const an = `69${String(10000 + Math.floor(rnd() * 900)).padStart(5, "0")}`;
    const outcome = daysAgo > 20 && rnd() > 0.3 ? pick(outcomes.filter((o) => o !== "Pending")) : pick(outcomes);
    logs.push({
      id: `demo_${i}`,
      serviceDate: toLocalDateString(created),
      an,
      ward,
      pharmacistName,
      recordedByUid: pharmacistName === pharmacists[0] ? DEMO_PROFILE.uid : `demo-user-${pharmacists.indexOf(pharmacistName)}`,
      recordedByEmail: "demo@ipd-pharmcare.local",
      detectionSource: sc.source ?? pick(sources),
      drugName: sc.drug,
      riskTags: [...sc.risks],
      drpCategories: sc.drps.length ? [...sc.drps] : [pick([DRP.INDICATION, DRP.ROUTE])],
      interventions: [...sc.ints],
      clinicalValues: sc.values,
      clinicalNote: sc.note,
      ...(sc.details ? { drpDetails: sc.details } : {}),
      ...(sc.tech ? { techChecks: sc.tech } : {}),
      outcomeStatus: outcome,
      severityLevel: sc.sev,
      isHighlight: sc.sev === 3 && rnd() > 0.45,
      createdAt: created,
      updatedAt: created,
      updatedByUid: "",
      updatedByName: pharmacistName,
    });
  }
  // AN ที่มีหลายรายการ (สาธิต AN Thread)
  const threadAn = "6910234";
  const base = now - 2 * 86400000;
  [
    { d: 0, drug: "Warfarin", risks: [RISK.WARFARIN, RISK.HAD, RISK.GERI], drps: [DRP.OVERDOSE], ints: [INT.CONSULT_MD], values: "INR 5.2", note: "เสนอ hold warfarin 2 วัน", outcome: "Accepted", sev: 3, ph: pharmacists[1], hl: true },
    { d: 1, drug: "Enoxaparin", risks: [RISK.HAD, RISK.RENAL, RISK.GERI], drps: [DRP.DDI], ints: [INT.CONSULT_MD], values: "CrCl 28 ml/min", note: "ซ้ำซ้อนกับ warfarin ช่วง bridging", outcome: "Pending", sev: 2, ph: pharmacists[0],
      details: { DDI: { pairDrug: "Warfarin", level: "Major", effect: "เพิ่มความเสี่ยงเลือดออก", management: ["ติดตามอาการ/ค่าแล็บ"] } } },
    { d: 2, drug: "Warfarin", risks: [RISK.WARFARIN, RISK.DISCHARGE], drps: [DRP.INDICATION], ints: [INT.COUNSEL], values: "INR 2.6", note: "สอนการใช้ยาและอาการเลือดออก ก่อนจำหน่าย", outcome: "Pending", sev: 1, ph: pharmacists[2] },
  ].forEach((t, idx) => {
    const created = new Date(base + t.d * 86400000 * 0.9);
    logs.push({
      id: `demo_thread_${idx}`, serviceDate: toLocalDateString(created), an: threadAn, ward: wards[0], pharmacistName: t.ph,
      recordedByUid: t.ph === pharmacists[0] ? DEMO_PROFILE.uid : "demo-user-x", recordedByEmail: "demo@ipd-pharmcare.local",
      detectionSource: idx === 0 ? "Consult" : "Proactive", drugName: t.drug, riskTags: t.risks, drpCategories: t.drps,
      interventions: t.ints, clinicalValues: t.values, clinicalNote: t.note, ...(t.details ? { drpDetails: t.details } : {}), outcomeStatus: t.outcome, severityLevel: t.sev,
      isHighlight: !!t.hl, createdAt: created, updatedAt: created, updatedByUid: "", updatedByName: t.ph,
    });
  });
  // วันนี้ 1 รายการ (ตรวจสอบ serviceDate ท้องถิ่น)
  logs.push({
    id: "demo_today", serviceDate: getTodayLocalDateString(), an: "6910999", ward: wards[1], pharmacistName: pharmacists[3],
    recordedByUid: "demo-user-3", recordedByEmail: "demo@ipd-pharmcare.local", detectionSource: "Consult", drugName: "Meropenem",
    riskTags: [RISK.AMS, RISK.RENAL], drpCategories: [DRP.OVERDOSE], interventions: [INT.DOSE_CALC, INT.CONSULT_MD],
    clinicalValues: "CrCl 30 ml/min", clinicalNote: "ขอปรับขนาดยาตาม CrCl เป็น 1 g q12h", outcomeStatus: "Pending", severityLevel: 2,
    isHighlight: false, createdAt: new Date(now - 3600000), updatedAt: new Date(now - 3600000), updatedByUid: "", updatedByName: pharmacists[3],
  });
  // ตัวชี้วัดเพิ่มเติม (ชุดสุ่มแยก — ไม่เปลี่ยนข้อมูลตัวอย่างเดิม): ข้อมูลผู้ป่วย / เวลาได้ผลตอบรับ / ผลลัพธ์ทางคลินิก / มูลค่า / Med Rec
  const rnd2 = seeded(20261216);
  const ageByAn = new Map();
  logs.forEach((l) => {
    if (!ageByAn.has(l.an)) ageByAn.set(l.an, { age: l.riskTags.includes(RISK.GERI) ? 62 + Math.floor(rnd2() * 28) : l.riskTags.includes(RISK.PEDS) ? 3 + Math.floor(rnd2() * 10) : 22 + Math.floor(rnd2() * 50), wt: 42 + Math.floor(rnd2() * 38) });
    const pt = ageByAn.get(l.an);
    if (rnd2() < 0.8) { l.patientAge = pt.age; l.patientWeight = pt.wt; }
    const cr = /CrCl\s*(\d+)/i.exec(l.clinicalValues);
    if (cr) l.crcl = Number(cr[1]);
    if (l.outcomeStatus !== "Pending" && rnd2() < 0.75) l.resolvedAt = new Date(l.createdAt.getTime() + (1 + Math.floor(rnd2() * 40)) * 3600000);
    if (l.outcomeStatus === "Accepted" || l.outcomeStatus === "Modified") {
      const r = rnd2();
      if (r < 0.45) l.clinicalOutcome = "Improved"; else if (r < 0.58) l.clinicalOutcome = "Unchanged"; else if (r < 0.62) l.clinicalOutcome = "Worsened"; else if (r < 0.68) l.clinicalOutcome = "Unknown";
      if (l.clinicalOutcome === "Improved" && /INR/.test(l.clinicalValues)) l.clinicalOutcomeNote = "INR 2.4 เข้าเป้าหมาย";
      if (rnd2() < 0.3) { l.costSaving = [150, 320, 480, 900, 1500, 2400, 4800][Math.floor(rnd2() * 7)]; l.costType = rnd2() < 0.55 ? "Direct" : "Avoidance"; }
    }
    if (l.detectionSource === "Consult") l.drpDetails = { ...(l.drpDetails ?? {}), CONSULT: { from: ["แพทย์", "แพทย์", "พยาบาล", "ทีมสหวิชาชีพอื่น"][Number(l.an) % 4], ask: "ขอคำแนะนำเรื่องยา " + l.drugName } };
    if (l.detectionSource === "MedRec") l.drpDetails = { ...(l.drpDetails ?? {}), MEDREC: { stage: "แรกรับ (Admission)", sources: ["สัมภาษณ์ผู้ป่วย", "ยาที่นำมาด้วย"], homeMeds: 3 + Math.floor(rnd2() * 7), discrepancies: Math.floor(rnd2() * 3), intent: "ไม่ตั้งใจ (Unintentional)" } };
    if (l.riskTags.includes(RISK.DISCHARGE)) l.drpDetails = { ...(l.drpDetails ?? {}), DISCHARGE: { recipient: ["ผู้ป่วย", "ญาติ/ผู้ดูแล"], dischargeMeds: 2 + Math.floor(rnd2() * 6), topics: ["วิธีใช้/เวลาให้ยา", "อาการไม่พึงประสงค์ที่ต้องสังเกต"], teachBack: rnd2() < 0.8 ? "อธิบายกลับได้ถูกต้อง" : "ถูกบางส่วน (สอนซ้ำแล้ว)" } };
  });
  logs.sort((a, b) => b.createdAt - a.createdAt);
  const admissions = {};
  for (let i = 0; i < 12; i++) {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i);
    admissions[`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`] = 95 + Math.floor(rnd2() * 50);
  }

  // SOAP Note ตัวอย่าง (AN Thread เดียวกัน)
  const soaps = [
    { d: 0, ph: pharmacists[1], problem: "AF on Warfarin, INR สูง", s: "ผู้ป่วยมีเลือดออกตามไรฟัน ไม่มีถ่ายดำ", o: "INR 5.2, Hb 11.8 g/dL, BP 128/76 mmHg", a: "Warfarin overdose (INR สูงกว่าเป้าหมาย 2–3) ยังไม่มีเลือดออกรุนแรง", p: "เสนอ hold Warfarin 2 วัน, ติดตาม INR ซ้ำ", fu: 2 },
    { d: 2, ph: pharmacists[2], problem: "AF on Warfarin, INR สูง", s: "เลือดออกตามไรฟันหายแล้ว", o: "INR 2.6", a: "INR อยู่ในช่วงเป้าหมาย พร้อมจำหน่าย", p: "เริ่ม Warfarin 3 mg/วัน, สอนการใช้ยาและอาการเลือดออกก่อนกลับบ้าน", fu: 0 },
  ].map((n, idx) => {
    const created = new Date(base + n.d * 86400000 * 0.9 + 1800000);
    const sd = toLocalDateString(created);
    return {
      id: `demo_soap_${idx}`, serviceDate: sd, an: threadAn, ward: wards[0], pharmacistName: n.ph,
      recordedByUid: n.ph === pharmacists[0] ? DEMO_PROFILE.uid : "demo-user-x", recordedByEmail: "demo@ipd-pharmcare.local",
      problem: n.problem, subjective: n.s, objective: n.o, assessment: n.a, plan: n.p,
      followUpDate: n.fu ? toLocalDateString(new Date(created.getTime() + n.fu * 86400000)) : "",
      createdAt: created, updatedAt: created, updatedByUid: "", updatedByName: n.ph,
    };
  });

  const users = [
    { ...DEMO_PROFILE, id: DEMO_PROFILE.uid },
    { id: "demo-user-1", uid: "demo-user-1", email: "wanna@demo.local", fullName: pharmacists[1], role: "pharmacist", status: "active", permissions: { canEditOthers: true, canDeleteLogs: false, canExportData: true }, allowedWards: [] },
    { id: "demo-user-2", uid: "demo-user-2", email: "piyanuch@demo.local", fullName: pharmacists[2], role: "pharmacist", status: "active", permissions: { canEditOthers: false, canDeleteLogs: false, canExportData: false }, allowedWards: [wards[0], wards[1]] },
    { id: "newpharm@demo.local", uid: "", email: "newpharm@demo.local", fullName: "ภญ.ผู้ใช้ใหม่ (รอผูก uid)", role: "pharmacist", status: "active", permissions: { canEditOthers: false, canDeleteLogs: false, canExportData: false }, allowedWards: [], _invite: true },
    { id: "demo-user-9", uid: "demo-user-9", email: "former@demo.local", fullName: "ภก.ย้ายงานแล้ว", role: "pharmacist", status: "suspended", permissions: { canEditOthers: false, canDeleteLogs: false, canExportData: false }, allowedWards: [] },
  ];
  return {
    logs,
    soaps,
    master: { wards: [...DEFAULT_MASTER_DATA.wards], pharmacists: [...pharmacists], drugs, admissions },
    users,
  };
}

/** ที่เก็บข้อมูล demo (in-memory) — ถูกสร้างใหม่/ทิ้งเมื่อเข้า/ออก Demo */
export const demoStore = { logs: [], soaps: [], audit: [], master: null, users: [] };
export function loadDemoStore() {
  const ds = buildDemoDataset();
  demoStore.logs = ds.logs;
  demoStore.soaps = ds.soaps;
  demoStore.audit = [];
  demoStore.master = ds.master;
  demoStore.users = ds.users;
}
export function clearDemoStore() {
  demoStore.logs = [];
  demoStore.soaps = [];
  demoStore.audit = [];
  demoStore.master = null;
  demoStore.users = [];
}
