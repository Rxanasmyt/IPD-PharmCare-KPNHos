/* =====================================================================
 * js/data-service.js — ชั้นข้อมูลกลาง (Repository)
 * สลับระหว่าง Firestore (โหมดจริง) และ demoStore (Demo Mode) อย่างแยกขาด
 *  - ทุก onSnapshot ถูกลงทะเบียนใน listener registry (state.js) เพื่อ teardown ได้ครบ
 *  - การเขียนขณะออฟไลน์: ไม่ await จนค้าง — ใช้ settleWithin() แล้วแจ้ง "รอซิงค์"
 *  - Query ทั้งหมดเป็น single-field (orderBy createdAt / range serviceDate / equality an)
 *    จึงไม่ต้องสร้าง Composite Index
 * ===================================================================== */

import { fb } from "./firebase.js";
import { COLLECTIONS, MASTER_DOC_ID, DEFAULT_MASTER_DATA, HISTORY_PAGE_SIZE, DEFAULT_PERMISSIONS, DRP_CATEGORIES, CLINICAL_OUTCOMES, COST_TYPES, COST_MAX, PATIENT_LIMITS } from "./constants.js";
import {
  state, emit, on, registerListener, unregisterListener, isDemo, demoStore, logDiagnostic,
} from "./state.js";
import { toLocalDateString, arr, str, bool, obj, settleWithin, mapFirebaseError, normalizeEmail, uniq, shortId, getPeriodRange, cleanDrpDetails, cleanTechChecks, cleanRangeNum } from "./utils.js";
import { toDateSafe } from "./firebase.js";
import { outboxList, outboxAdd, outboxDrop, outboxReject } from "./outbox.js";

const WRITE_ACK_TIMEOUT = 2500;

/* ---------- Normalization ---------- */
const wideTech = new Set(); // เคสรุ่นก่อนที่เก็บผลเทคนิคหลายอุปกรณ์ใน techChecks (ยังไม่ได้แยกแบบ packTech)
export function normalizeLog(id, data = {}, pending = false) {
  const d = obj(data);
  if (arr(d.techChecks).length > 1) wideTech.add(str(id)); else wideTech.delete(str(id));
  return {
    id: str(id),
    serviceDate: str(d.serviceDate),
    an: str(d.an),
    ward: str(d.ward),
    pharmacistName: str(d.pharmacistName),
    recordedByUid: str(d.recordedByUid),
    recordedByEmail: str(d.recordedByEmail),
    detectionSource: str(d.detectionSource),
    drugName: str(d.drugName),
    riskTags: arr(d.riskTags).map(String),
    drpCategories: arr(d.drpCategories).map(String),
    interventions: arr(d.interventions).map(String),
    clinicalValues: str(d.clinicalValues),
    clinicalNote: str(d.clinicalNote),
    drpDetails: cleanDrpDetails(d.drpDetails),
    techChecks: cleanTechChecks([...arr(d.techChecks), ...arr(d.drpDetails?.TECH?.more)]), // more = อุปกรณ์ที่เหลือ (ดู packTech)
    outcomeStatus: str(d.outcomeStatus) || "Pending",
    severityLevel: [1, 2, 3].includes(Number(d.severityLevel)) ? Number(d.severityLevel) : 1,
    isHighlight: bool(d.isHighlight),
    // ตัวชี้วัดเพิ่มเติม (ไม่บังคับ — ข้อมูลเก่าไม่มีฟิลด์เหล่านี้)
    patientAge: cleanRangeNum(d.patientAge, PATIENT_LIMITS.patientAge, 0),
    patientWeight: cleanRangeNum(d.patientWeight, PATIENT_LIMITS.patientWeight, 1),
    crcl: cleanRangeNum(d.crcl, PATIENT_LIMITS.crcl, 1),
    clinicalOutcome: CLINICAL_OUTCOMES.some((o) => o.value === d.clinicalOutcome) ? d.clinicalOutcome : "",
    clinicalOutcomeNote: str(d.clinicalOutcomeNote),
    costSaving: cleanRangeNum(d.costSaving, [0, COST_MAX], 0),
    costType: COST_TYPES.some((o) => o.value === d.costType) ? d.costType : "",
    resolvedAt: d.resolvedAt ?? null,
    createdAt: d.createdAt ?? null,
    updatedAt: d.updatedAt ?? null,
    updatedByUid: str(d.updatedByUid),
    updatedByName: str(d.updatedByName),
    _pending: !!pending,
    _createdMs: toDateSafe(d.createdAt)?.getTime() ?? Date.now(),
    _resolvedMs: toDateSafe(d.resolvedAt)?.getTime() ?? null,
  };
}
/**
 * Firestore ตรวจกฎได้ไม่เกิน 1,000 นิพจน์ต่อการเขียน — เคสที่ประเมิน 3–4 อุปกรณ์จึงถูกปฏิเสธทั้งที่ข้อมูลถูกต้อง
 * → เก็บอุปกรณ์แรกใน techChecks ที่เหลือใน drpDetails.TECH.more (normalizeLog รวมกลับให้ ผู้เรียกไม่ต้องรู้)
 * inline = 0 ตอนกู้คืนข้อมูล (กฎตรวจเอกสารซ้ำ 2 รอบ เพดานจึงถึงเร็วกว่า)
 */
function packTech(data, inline = 1) {
  const all = arr(data.techChecks);
  if (all.length <= inline) return data;
  const det = obj(data.drpDetails);
  return { ...data, techChecks: all.slice(0, inline), drpDetails: { ...det, TECH: { ...obj(det.TECH), more: all.slice(inline) } } };
}
/** ฟิลด์เสริมที่ว่าง/null ไม่ต้องส่ง (บันทึกได้แม้ฐานข้อมูลยังใช้ rules รุ่นก่อน) */
const OPTIONAL_LOG_FIELDS = ["patientAge", "patientWeight", "crcl", "clinicalOutcome", "clinicalOutcomeNote", "costSaving", "costType", "resolvedAt"];
function stripEmptyOptional(payload) {
  for (const k of OPTIONAL_LOG_FIELDS) if (payload[k] === null || payload[k] === undefined || payload[k] === "") delete payload[k];
  return payload;
}
export function normalizeSoap(id, data = {}, pending = false) {
  const d = obj(data);
  return {
    id: str(id),
    serviceDate: str(d.serviceDate),
    an: str(d.an),
    ward: str(d.ward),
    pharmacistName: str(d.pharmacistName),
    recordedByUid: str(d.recordedByUid),
    recordedByEmail: str(d.recordedByEmail),
    problem: str(d.problem),
    subjective: str(d.subjective),
    objective: str(d.objective),
    assessment: str(d.assessment),
    plan: str(d.plan),
    followUpDate: str(d.followUpDate),
    createdAt: d.createdAt ?? null,
    updatedAt: d.updatedAt ?? null,
    updatedByUid: str(d.updatedByUid),
    updatedByName: str(d.updatedByName),
    _pending: !!pending,
    _createdMs: toDateSafe(d.createdAt)?.getTime() ?? Date.now(),
  };
}
export function normalizeMaster(data) {
  const d = obj(data);
  const drugs = arr(d.drugs)
    .map((x) => {
      if (typeof x === "string") return { name: x, isHad: false };
      const note = str(x?.note).replace(/\s+/g, " ").trim().slice(0, 300); // หมายเหตุข้อมูลยาของ รพ. (แสดงในหน้าบันทึก)
      return { name: str(x?.name).trim(), isHad: bool(x?.isHad), ...(note ? { note } : {}) };
    })
    .filter((x) => x.name);
  return {
    wards: uniq(arr(d.wards).map(String)),
    pharmacists: uniq(arr(d.pharmacists).map(String)),
    drugs: drugs.filter((x, i) => drugs.findIndex((y) => y.name.toLowerCase() === x.name.toLowerCase()) === i),
    admissions: cleanAdmissions(d.admissions),
  };
}
/** ยอดผู้ป่วยรับใหม่รายเดือน { "YYYY-MM": จำนวน } (ใช้คำนวณความครอบคลุม) */
export function cleanAdmissions(raw) {
  const out = {};
  for (const [k, v] of Object.entries(obj(raw))) {
    const n = Number(v);
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(k) && Number.isInteger(n) && n >= 0 && n <= 100000) out[k] = n;
  }
  return Object.fromEntries(Object.keys(out).sort().map((k) => [k, out[k]]));
}
export function normalizeUser(id, data = {}) {
  const d = obj(data);
  const p = obj(d.permissions);
  return {
    id: str(id),
    uid: str(d.uid),
    email: normalizeEmail(d.email),
    fullName: str(d.fullName),
    role: d.role === "admin" ? "admin" : "pharmacist",
    status: ["active", "suspended", "pending"].includes(d.status) ? d.status : "pending",
    permissions: {
      canEditOthers: bool(p.canEditOthers),
      canDeleteLogs: bool(p.canDeleteLogs),
      canExportData: bool(p.canExportData),
    },
    allowedWards: arr(d.allowedWards).map(String),
    updatedAt: d.updatedAt ?? null,
    updatedBy: str(d.updatedBy),
    _invite: str(id).includes("@"),
  };
}

const sortByCreatedDesc = (a, b) => (b._createdMs ?? 0) - (a._createdMs ?? 0);
const F = () => fb.F;
const logsCol = () => F().collection(fb.db, COLLECTIONS.LOGS);
const soapCol = () => F().collection(fb.db, COLLECTIONS.SOAP);

/** ทุกอย่างที่ยังไม่ขึ้นระบบ: การเขียนที่รอคำตอบในรอบนี้ + เอกสารที่ค้างจากการเปิดครั้งก่อน (นับ SOAP และเคสเก่าด้วย) */
export function waitingItems() {
  const out = new Map(), s = state.sync;
  for (const q of s.queue) out.set(q.id, q);
  const add = (list, soap) => { for (const d of list) if (d._pending && !out.has(d.id)) out.set(d.id, { id: d.id, an: d.an, label: soap ? "SOAP Note" : "บันทึกการบริบาล" }); };
  add(state.logs); add(state.pendingLogs); add(state.workLogs); add(state.soapNotes, true); add(state.soapRecent, true);
  return [...out.values()];
}
function refreshWaiting() {
  const n = waitingItems().length;
  if (n === state.sync.pendingCount) return;
  state.sync.pendingCount = n;
  emit("sync");
}
/**
 * ถามฐานข้อมูลในเครื่องว่ายังมีรายการที่เซิร์ฟเวอร์ไม่ได้รับไหม (รวมทุกแท็บและการเปิดครั้งก่อน)
 * ไม่ดูแค่ navigator.onLine: ต่อ Wi-Fi ที่ไม่มีอินเทอร์เน็ตก็ขึ้นว่าออนไลน์
 */
export async function hasUnsynced(ms = state.network.online ? 4000 : 1000) {
  if (isDemo() || !fb.db) return false;
  const res = await settleWithin(F().waitForPendingWrites(fb.db), ms);
  return !!res.timedOut;
}

function updateSyncFromSnapshot(snap) {
  state.sync.fromCache = snap.metadata.fromCache;
  state.sync.hasPendingWrites = snap.metadata.hasPendingWrites;
  state.sync.pendingCount = waitingItems().length;
  state.sync.error = null;
  state.sync.connecting = false;
  if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) state.sync.lastSyncedAt = new Date();
  emit("sync");
}
function onListenerError(key, err) {
  logDiagnostic(`listener:${key}`, err);
  state.sync.error = err;
  emit("sync");
  emit("listener-error", { key, err });
  unregisterListener(key);
}

/* =====================================================================
 * LOGS (History source)
 * ===================================================================== */
export function subscribeLogs() {
  if (isDemo()) {
    const refresh = () => {
      let list = demoStore.logs.map((l) => normalizeLog(l.id, l, false));
      if (state.historyMonth) {
        const r = getPeriodRange("month", state.historyMonth);
        list = list.filter((l) => l.serviceDate >= r.start && l.serviceDate <= r.end);
        state.logsHasMore = false;
      } else {
        state.logsHasMore = list.length > state.logsLimit;
        list = list.slice(0, state.logsLimit);
      }
      state.logs = list.sort(sortByCreatedDesc);
      state.logsLoaded = true;
      emit("logs");
    };
    registerListener("logs", on("demo:logs-changed", refresh));
    refresh();
    return;
  }
  if (!fb.db) return;
  const { query, orderBy, limit, where, onSnapshot } = F();
  let q;
  if (state.historyMonth) {
    const r = getPeriodRange("month", state.historyMonth);
    q = query(logsCol(), where("serviceDate", ">=", r.start), where("serviceDate", "<=", r.end), orderBy("serviceDate", "desc"), limit(2000));
  } else {
    q = query(logsCol(), orderBy("createdAt", "desc"), limit(state.logsLimit));
  }
  state.sync.connecting = true;
  emit("sync");
  const unsub = onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      state.logs = snap.docs
        .map((d) => normalizeLog(d.id, d.data({ serverTimestamps: "estimate" }), d.metadata.hasPendingWrites))
        .sort(sortByCreatedDesc);
      state.logsHasMore = !state.historyMonth && snap.size >= state.logsLimit;
      state.logsLoaded = true;
      updateSyncFromSnapshot(snap);
      emit("logs");
    },
    (err) => onListenerError("logs", err),
  );
  registerListener("logs", unsub);
}
/**
 * เคส Pending ทั้งหมดแบบ realtime (แยกจากหน้า "ล่าสุด" ที่จำกัดจำนวน)
 * เพื่อให้ตัวเลข/ตัวกรอง "รอติดตามผล" ครบ แม้เคสค้างจะเก่ากว่ารายการล่าสุด
 */
export function subscribePendingLogs() {
  if (isDemo()) {
    const refresh = () => {
      state.pendingLogs = demoStore.logs.filter((l) => l.outcomeStatus === "Pending").map((l) => normalizeLog(l.id, l, false)).sort(sortByCreatedDesc);
      emit("pending-logs");
    };
    registerListener("pendingLogs", on("demo:logs-changed", refresh));
    refresh();
    return;
  }
  if (!fb.db) return;
  const { query, where, limit, onSnapshot } = F();
  const unsub = onSnapshot(
    query(logsCol(), where("outcomeStatus", "==", "Pending"), limit(1000)),
    { includeMetadataChanges: true },
    (snap) => {
      state.pendingLogs = snap.docs
        .map((d) => normalizeLog(d.id, d.data({ serverTimestamps: "estimate" }), d.metadata.hasPendingWrites))
        .sort(sortByCreatedDesc);
      refreshWaiting();
      emit("pending-logs");
    },
    (err) => { logDiagnostic("listener:pendingLogs", err); unregisterListener("pendingLogs"); },
  );
  registerListener("pendingLogs", unsub);
}
export function loadMoreLogs() {
  state.logsLimit += HISTORY_PAGE_SIZE;
  subscribeLogs();
}
/** โหลดบันทึกย้อนหลังทั้งหมด (ใช้ตอนค้นด้วยชื่อยา/เภสัชกร ซึ่งค้นได้เฉพาะรายการที่โหลดไว้) */
export const LOGS_ALL_MAX = 5000;
export function loadAllLogs() {
  state.logsLimit = LOGS_ALL_MAX;
  subscribeLogs();
}
export function setHistoryMonth(month) {
  const m = /^\d{4}-\d{2}$/.test(str(month)) ? month : "";
  if (m === state.historyMonth) return;
  state.historyMonth = m;
  state.logsLoaded = false;
  emit("logs");
  subscribeLogs();
}

/** บันทึก 14 วันล่าสุดตามวันที่ให้บริการ (realtime) — แยกจากรายการของหน้าประวัติ ซึ่งเปลี่ยนตามเดือนที่เลือก */
export function subscribeWorkLogs(days = 14) {
  const d = new Date();
  const since = toLocalDateString(new Date(d.getFullYear(), d.getMonth(), d.getDate() - days));
  if (isDemo()) {
    const run = () => { state.workLogs = demoStore.logs.filter((l) => l.serviceDate >= since).map((l) => normalizeLog(l.id, l, false)).sort(sortByCreatedDesc); emit("work-logs"); };
    registerListener("workLogs", on("demo:logs-changed", run));
    run();
    return;
  }
  if (!fb.db) return;
  const { query, where, orderBy, limit, onSnapshot } = F();
  registerListener("workLogs", onSnapshot(
    query(logsCol(), where("serviceDate", ">=", since), orderBy("serviceDate", "desc"), limit(2000)),
    { includeMetadataChanges: true },
    (snap) => { state.workLogs = snap.docs.map((x) => normalizeLog(x.id, x.data({ serverTimestamps: "estimate" }), x.metadata.hasPendingWrites)).sort(sortByCreatedDesc); refreshWaiting(); emit("work-logs"); },
    (err) => { logDiagnostic("listener:workLogs", err); unregisterListener("workLogs"); state.workLogs = []; emit("work-logs"); },
  ));
}
/** บันทึกที่เป็น ADR / แพ้ยา ทั้งหมด (realtime) — ใช้แสดงประวัติแพ้ยาในหน้างานวันนี้ */
export function subscribeAdrLogs() {
  const adrValue = DRP_CATEGORIES.find((d) => d.key === "ADR")?.value;
  if (isDemo()) {
    const run = () => { state.adrLogs = demoStore.logs.filter((l) => arr(l.drpCategories).includes(adrValue)).map((l) => normalizeLog(l.id, l)); emit("adr-logs"); };
    registerListener("adrLogs", on("demo:logs-changed", run));
    run();
    return;
  }
  if (!fb.db) return;
  const { query, where, limit, onSnapshot } = F();
  const unsub = onSnapshot(
    query(logsCol(), where("drpCategories", "array-contains", adrValue), limit(3000)),
    (snap) => { state.adrLogs = snap.docs.map((x) => normalizeLog(x.id, x.data({ serverTimestamps: "estimate" }))); emit("adr-logs"); },
    (err) => { logDiagnostic("listener:adrLogs", err); unregisterListener("adrLogs"); },
  );
  registerListener("adrLogs", unsub);
}

/* =====================================================================
 * AUDIT TRAIL — ประวัติการแก้ไข (append-only: แก้/ลบไม่ได้ตาม rules)
 * เขียนพร้อมการบันทึกหลักในคำสั่งเดียว (writeWithAudit) — เคสกับประวัติสำเร็จหรือไม่สำเร็จพร้อมกัน ทั้งออนไลน์และออฟไลน์
 * ถ้าฐานข้อมูลยังใช้ rules รุ่นก่อนที่ไม่รับประวัติ → บันทึกเคสอย่างเดียว (การบันทึกหลักต้องไม่ล้ม)
 * ===================================================================== */
const AUDIT_SKIP = new Set(["createdAt", "updatedAt", "updatedByUid", "updatedByName", "recordedByUid", "recordedByEmail", "id", "_pending", "_createdMs", "_resolvedMs"]);
const plain = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v ?? null)));
function auditChanges(changes, prev) {
  const out = {};
  for (const [k, v] of Object.entries(changes ?? {})) {
    if (AUDIT_SKIP.has(k)) continue;
    const from = plain(prev?.[k]), to = plain(v);
    if (JSON.stringify(from) !== JSON.stringify(to)) out[k] = { from, to };
  }
  return out;
}
/** ข้อมูลก่อนลบ — _owner ใช้ตอนกู้คืน (เจ้าของและเวลาบันทึกเดิม) */
function auditSnapshot(rec) {
  return {
    ...Object.fromEntries(Object.entries(rec ?? {}).filter(([k]) => !AUDIT_SKIP.has(k)).map(([k, v]) => [k, plain(v)])),
    _owner: { uid: str(rec?.recordedByUid), email: str(rec?.recordedByEmail), at: toDateSafe(rec?.createdAt)?.getTime() ?? null },
  };
}
function auditEntry(col, targetId, an, action, extra = {}) {
  const actor = actorInfo();
  return { col, targetId: str(targetId), an: str(an).slice(0, 30), action, byUid: actor.uid, byName: str(actor.name).slice(0, 200), ...extra };
}
function demoAudit(...args) {
  demoStore.audit.unshift({ ...auditEntry(...args), id: shortId("audit"), at: new Date() });
  emit("demo:audit-changed");
}
/**
 * เขียนรายการหลัก + ประวัติ ใน batch เดียว
 * @param {(w: {set: Function, update: Function, delete: Function}) => any} apply เรียกคำสั่งเขียนรายการหลัก 1 คำสั่ง
 */
function writeWithAudit(apply, ...args) {
  const { writeBatch, doc, collection, serverTimestamp, setDoc, updateDoc, deleteDoc } = F();
  const alone = () => apply({ set: setDoc, update: updateDoc, delete: deleteDoc });
  let batch;
  try {
    batch = writeBatch(fb.db);
    apply(batch);
    batch.set(doc(collection(fb.db, COLLECTIONS.AUDIT)), { ...auditEntry(...args), at: serverTimestamp() });
  } catch (err) { logDiagnostic("audit", err); return alone(); }
  return batch.commit().catch(async (err) => {
    if (err?.code !== "permission-denied") throw err;
    await alone(); // ไม่มีสิทธิ์จริง → คำสั่งนี้ถูกปฏิเสธและแจ้งผู้ใช้ตามปกติ
    logDiagnostic("audit", err);
  });
}
/** รายการของ AN นี้ที่ถูกลบไปแล้ว (จากประวัติ) — ใหม่ → เก่า */
export async function fetchDeletedByAn(an) {
  const key = str(an);
  if (!key) return [];
  const norm = (raw) => {
    const all = raw.map((a) => ({ ...a, _ms: toDateSafe(a.at)?.getTime() ?? 0 })).sort((a, b) => b._ms - a._ms);
    // ลบแล้วกู้คืน (รหัสเดิมถูกสร้างอีกครั้ง) → ไม่ให้กู้ซ้ำ · รายการเก่าที่ไม่ได้เก็บเจ้าของ → ดูจากประวัติตอนสร้าง
    return all.filter((a) => a.action === "delete").map((a) => {
      const same = all.filter((x) => x.targetId === a.targetId && x.action === "create");
      const made = same.filter((x) => x._ms <= a._ms).at(-1);
      return { ...a, restored: same.some((x) => x._ms > a._ms), owner: a.snapshot?._owner ?? { uid: str(made?.byUid), email: "", at: made?._ms ?? null } };
    });
  };
  if (isDemo()) return norm(demoStore.audit.filter((a) => a.an === key));
  if (!fb.db) return [];
  const { query, where, getDocs, limit, collection } = F();
  const snap = await getDocs(query(collection(fb.db, COLLECTIONS.AUDIT), where("an", "==", key), limit(1000)));
  if (snap.metadata.fromCache && snap.empty) throw needOnline("ดูรายการที่ถูกลบ");
  return norm(snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) })));
}
/** กู้คืนได้: เจ้าของรายการ หรือ Admin (ตรงกับกฎฐานข้อมูล) */
export const canRestore = (owner) => state.profile?.status === "active" && (state.profile.role === "admin" || (!!owner?.uid && owner.uid === state.user?.uid));
/**
 * กู้คืนรายการที่ลบด้วยรหัสเดิม (ประวัติการแก้ไขต่อเนื่อง) — ไม่เขียนทับถ้ามีผู้กู้คืนไปแล้ว
 * Admin: คงผู้บันทึกและเวลาเดิม · เจ้าของ: เวลาบันทึกเป็นเวลาที่กู้คืน (กฎฐานข้อมูลบังคับ) จึงไม่เก็บเวลาได้ผลตอบรับเดิม
 */
export async function restoreDeleted(col, id, snapshot, owner) {
  if (!canRestore(owner)) throw Object.assign(new Error("กู้คืนได้เฉพาะเจ้าของรายการหรือ Admin"), { code: "not-owner" });
  const { _owner, ...clean } = obj(snapshot);
  const actor = actorInfo(), keep = state.profile.role === "admin", kind = col === "soap" ? "soap" : "logs";
  const rec = restoreRecord(kind, { ...clean, id, createdAt: owner?.at ? new Date(owner.at) : null });
  if (!rec) throw Object.assign(new Error("ข้อมูลก่อนลบไม่ครบ กู้คืนไม่ได้"), { code: "restore-invalid" });
  const taken = () => Object.assign(new Error("รายการนี้ถูกกู้คืนไปแล้ว"), { code: "already-restored" });
  const data = { ...rec.data, recordedByUid: owner?.uid || actor.uid, recordedByEmail: owner?.uid ? str(owner.email) : actor.email, updatedByUid: actor.uid, updatedByName: actor.name };
  if (!keep) delete data.resolvedAt;
  const audit = [kind, id, data.an, "create", { changes: { restored: { from: null, to: true } } }];
  if (isDemo()) {
    const store = kind === "soap" ? demoStore.soaps : demoStore.logs, now = new Date();
    if (store.some((x) => x.id === id)) throw taken();
    store.unshift({ ...data, id, updatedAt: now });
    emit(kind === "soap" ? "demo:soap-changed" : "demo:logs-changed");
    demoAudit(...audit);
    return { id, status: "synced" };
  }
  if (!state.network.online) throw needOnline("กู้คืนรายการ");
  const { doc, getDocFromServer, serverTimestamp, Timestamp } = F();
  const ref = doc(fb.db, kind === "soap" ? COLLECTIONS.SOAP : COLLECTIONS.LOGS, id);
  const now = await settleWithin(getDocFromServer(ref), 8000);
  if (now.error) throw now.error;
  if (!now.done) throw needOnline("กู้คืนรายการ");
  if (now.value.exists()) throw taken();
  const out = { ...(kind === "logs" ? packTech(data, keep ? 0 : 1) : data), createdAt: keep ? Timestamp.fromDate(data.createdAt) : serverTimestamp(), updatedAt: serverTimestamp() };
  if (data.resolvedAt) out.resolvedAt = Timestamp.fromDate(data.resolvedAt);
  return trackWrite(writeWithAudit((w) => w.set(ref, out), ...audit), id, "กู้คืนรายการ", data.an);
}
/** ประวัติการแก้ไขของรายการ (ใหม่ → เก่า) */
export async function fetchAudit(targetId) {
  const id = str(targetId);
  if (isDemo()) return demoStore.audit.filter((a) => a.targetId === id).map((a) => ({ ...a, _ms: toDateSafe(a.at)?.getTime() ?? 0 })).sort((a, b) => b._ms - a._ms);
  if (!fb.db) return [];
  const { query, where, getDocs, limit, collection } = F();
  const snap = await getDocs(query(collection(fb.db, COLLECTIONS.AUDIT), where("targetId", "==", id), limit(200)));
  if (snap.metadata.fromCache && snap.empty) throw needOnline("ดูประวัติการแก้ไข");
  const list = snap.docs.map((d) => { const x = d.data({ serverTimestamps: "estimate" }); return { id: d.id, ...x, _ms: toDateSafe(x.at)?.getTime() ?? 0 }; }).sort((a, b) => b._ms - a._ms);
  list.partial = snap.metadata.fromCache;
  return list;
}

/* ---------- Writes ---------- */
function actorInfo() {
  const p = state.profile ?? {};
  return { uid: state.user?.uid ?? "", email: normalizeEmail(state.user?.email ?? p.email), name: p.fullName || state.user?.email || "" };
}

/**
 * สร้างบันทึกใหม่ → { id, status: "synced" | "local" }
 * payload: ฟิลด์ทางคลินิก (ไม่ต้องมี timestamps/recordedBy*)
 */
export async function createLog(input) {
  const actor = actorInfo();
  // ไม่ส่ง drpDetails / techChecks ว่าง (บันทึกได้แม้ฐานข้อมูลยังใช้ rules รุ่นก่อน)
  const payload = { ...input };
  if (!Object.keys(payload.drpDetails ?? {}).length) delete payload.drpDetails;
  if (!arr(payload.techChecks).length) delete payload.techChecks;
  delete payload.resolvedAt; // เวลาได้ผลตอบรับนับเฉพาะเคสที่เริ่มจาก Pending
  stripEmptyOptional(payload);
  if (isDemo()) {
    const now = new Date();
    const doc = { ...payload, id: shortId("demo"), recordedByUid: actor.uid, recordedByEmail: actor.email, createdAt: now, updatedAt: now, updatedByUid: actor.uid, updatedByName: payload.pharmacistName || actor.name };
    demoStore.logs.unshift(doc);
    emit("demo:logs-changed");
    demoAudit("logs", doc.id, payload.an, "create");
    return { id: doc.id, status: "synced" };
  }
  const { doc, serverTimestamp } = F();
  const ref = doc(logsCol());
  const data = {
    ...packTech(payload),
    recordedByUid: actor.uid,
    recordedByEmail: actor.email,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedByUid: actor.uid,
    updatedByName: payload.pharmacistName || actor.name,
  };
  return trackWrite(writeWithAudit((w) => w.set(ref, data), "logs", ref.id, payload.an, "create"), ref.id, "บันทึกเคส", payload.an, { col: "logs", act: "create", data: input, was: null });
}

/** แก้ไขบันทึก (changes = ฟิลด์ทางคลินิกที่เปลี่ยน, prev = ค่าเดิมสำหรับประวัติการแก้ไข) */
export async function updateLog(id, changes, prev = null, action = "update", { reopen = false } = {}) {
  const actor = actorInfo();
  const stamp = { updatedByUid: actor.uid, updatedByName: actor.name };
  const before = prev ?? state.logs.find((l) => l.id === id) ?? state.pendingLogs.find((l) => l.id === id);
  // ระยะเวลาติดตามผล: บันทึกเวลาที่เคส Pending ได้ผลตอบรับ (ครั้งแรกเท่านั้น)
  const resolving = before?.outcomeStatus === "Pending" && changes.outcomeStatus && changes.outcomeStatus !== "Pending" && !before?.resolvedAt;
  changes = { ...changes };
  delete changes.resolvedAt;
  // ช่องเสริมที่ถูกล้างในการแก้ไข → ลบออกจากเอกสาร (ไม่ต้องแตะถ้าเดิมก็ไม่มี)
  const cleared = OPTIONAL_LOG_FIELDS.filter((k) => k !== "resolvedAt" && k in changes && (changes[k] === null || changes[k] === "") );
  cleared.forEach((k) => { if (before?.[k] === null || before?.[k] === "" || before?.[k] === undefined) delete changes[k]; });
  const audit = ["logs", id, before?.an ?? changes.an, action, { changes: auditChanges(changes, before) }];
  if (isDemo()) {
    const i = demoStore.logs.findIndex((l) => l.id === id);
    if (i < 0) throw Object.assign(new Error("not found"), { code: "not-found" });
    demoStore.logs[i] = { ...demoStore.logs[i], ...changes, ...stamp, updatedAt: new Date(), ...(resolving ? { resolvedAt: new Date() } : reopen ? { resolvedAt: null } : {}) };
    emit("demo:logs-changed");
    demoAudit(...audit);
    return { id, status: "synced" };
  }
  const { doc, serverTimestamp, deleteField } = F();
  let fsChanges = { ...changes };
  // แก้ผลเทคนิคหรือรายละเอียด DRP → เขียนสองช่องนี้คู่กัน (อุปกรณ์ที่เหลืออยู่ใน drpDetails)
  // แก้ช่องอื่น → ไม่ส่งไปด้วย: กฎให้เพื่อนร่วมทีมแก้ได้เฉพาะผลตอบรับ/ผลลัพธ์ ถ้ามีช่องอื่นติดไปจะถูกปฏิเสธ
  const touchesTech = "techChecks" in changes || "drpDetails" in changes || wideTech.has(id);
  if (touchesTech && (arr(before?.techChecks).length || arr(changes.techChecks).length)) {
    fsChanges = packTech({ ...fsChanges, techChecks: arr(changes.techChecks ?? before?.techChecks), drpDetails: obj(changes.drpDetails ?? before?.drpDetails) });
  }
  for (const k of Object.keys(fsChanges)) if (OPTIONAL_LOG_FIELDS.includes(k) && (fsChanges[k] === null || fsChanges[k] === "")) fsChanges[k] = deleteField();
  const data = { ...fsChanges, ...stamp, updatedAt: serverTimestamp(), ...(resolving ? { resolvedAt: serverTimestamp() } : reopen ? { resolvedAt: deleteField() } : {}) };
  return trackWrite(writeWithAudit((w) => w.update(doc(fb.db, COLLECTIONS.LOGS, id), data), ...audit), id, "แก้ไขเคส", before?.an, { col: "logs", act: "update", data: changes, was: stampOf(before) });
}
/** อัปเดตผลเคส Pending แบบแตะเดียว — reason (ถ้ามี) ต่อท้ายรายละเอียดเดิม (ไม่แก้ข้อความเดิม ตามกฎฐานข้อมูล) */
export async function resolvePending(id, status, prev = null, reason = "") {
  const changes = { outcomeStatus: status };
  // ใช้ข้อมูลล่าสุด (realtime) ก่อนข้อมูลตอนเปิดหน้าต่าง — กันต่อท้ายรายละเอียดฉบับเก่า / อัปเดตซ้ำเคสที่ผู้อื่นปิดไปแล้ว
  const fresh = prev ? await latestOf("log", prev) : state.pendingLogs.find((l) => l.id === id) ?? state.logs.find((l) => l.id === id);
  if (fresh === "deleted") throw Object.assign(new Error("เคสนี้ถูกลบไปแล้ว"), { code: "already-resolved" });
  if (fresh && fresh.outcomeStatus && fresh.outcomeStatus !== "Pending") {
    return Promise.reject(Object.assign(new Error(`เคสนี้มีผู้อัปเดตผลเป็น “${fresh.outcomeStatus}” ไปแล้ว${fresh.updatedByName ? ` (โดย ${fresh.updatedByName})` : ""}`), { code: "already-resolved" }));
  }
  const r = str(reason).replace(/\s+/g, " ").trim();
  if (r) {
    const before = fresh ?? prev;
    const note = str(before?.clinicalNote);
    const d = new Date();
    const head = `${note ? "\n" : ""}[ติดตามผล ${d.getDate()}/${d.getMonth() + 1}: ${status === "Rejected" ? "ไม่ยอมรับ" : "ยอมรับบางส่วน"}] `;
    const room = RESOLVE_NOTE_MAX - note.length - head.length;
    // รายละเอียดเดิมเกือบเต็ม → แจ้งผู้ใช้ (เดิมเหตุผลถูกตัด/ทิ้งเงียบ ๆ แต่สถานะยังถูกอัปเดต)
    if (room < r.length) {
      return Promise.reject(Object.assign(new Error(room > 0
        ? `รายละเอียดของเคสนี้เหลือที่ว่างอีก ${room} ตัวอักษร — กรุณาย่อเหตุผล (ยังไม่ได้อัปเดตผล)`
        : `รายละเอียดของเคสนี้เต็ม ${RESOLVE_NOTE_MAX.toLocaleString()} ตัวอักษรแล้ว — กด ✏️ แก้ไข เพื่อย่อรายละเอียดก่อน หรืออัปเดตผลโดยไม่ระบุเหตุผล (ยังไม่ได้อัปเดตผล)`), { code: "note-full" }));
    }
    changes.clinicalNote = note + head + r;
  }
  return updateLog(id, changes, fresh ?? prev, "resolve");
}
const RESOLVE_NOTE_MAX = 1500;
/** เลิกทำการอัปเดตผล (แตะพลาด): กลับเป็น Pending พร้อมรายละเอียดเดิม และล้างเวลาได้ผลตอบรับ — ไม่ทับถ้ามีผู้แก้ต่อแล้ว */
export function undoResolve(before, status) {
  const now = state.logs.find((l) => l.id === before.id) ?? state.pendingLogs.find((l) => l.id === before.id);
  if (now && (now.outcomeStatus !== status || (now.updatedByUid && now.updatedByUid !== actorInfo().uid))) {
    return Promise.reject(Object.assign(new Error("เคสนี้ถูกแก้ไขต่อแล้ว — เปิดดูในประวัติก่อนแก้"), { code: "already-resolved" }));
  }
  return updateLog(before.id, { outcomeStatus: "Pending", clinicalNote: str(before.clinicalNote) }, now ?? { ...before, outcomeStatus: status }, "update", { reopen: !before.resolvedAt });
}
export async function deleteLog(id, prev = null) {
  const before = prev ?? state.logs.find((l) => l.id === id);
  const audit = ["logs", id, before?.an, "delete", before ? { snapshot: auditSnapshot(before) } : {}];
  if (isDemo()) {
    demoStore.logs = demoStore.logs.filter((l) => l.id !== id);
    emit("demo:logs-changed");
    demoAudit(...audit);
    return { id, status: "synced" };
  }
  const { doc } = F();
  return trackWrite(writeWithAudit((w) => w.delete(doc(fb.db, COLLECTIONS.LOGS, id)), ...audit), id, "ลบเคส", before?.an);
}

/** รอการยืนยันจากเซิร์ฟเวอร์ไม่เกิน WRITE_ACK_TIMEOUT — ถ้าเกิน แจ้งว่าบันทึกในเครื่อง (รอซิงค์) */
/** ของเดิมถูกแก้ล่าสุดเมื่อไร — ใช้ดูภายหลังว่าการแก้ไขของเราไปถึงเซิร์ฟเวอร์หรือไม่ */
const stampOf = (d) => toDateSafe(d?.updatedAt)?.getTime() ?? null;
const liveOutbox = new Set(); // สำเนาที่ยังรอคำตอบอยู่ในหน้านี้
/** keep = { col, act, data, was }: เก็บสำเนาไว้จนกว่าเซิร์ฟเวอร์จะรับ (เฉพาะเมื่อฟอร์มถูกล้างไปแล้ว) */
async function trackWrite(promise, id, label, an = "", keep = null) {
  let boxKey = "", failure = null, settled = false;
  const stayLocal = () => {
    if (failure) throw failure;
    if (keep && !settled) { boxKey = outboxAdd({ ...keep, id, an: str(an), label }); liveOutbox.add(boxKey); }
    return { id, status: settled ? "synced" : "local" };
  };
  const item = { id, label, an: str(an) }, queue = state.sync.queue;
  queue.push(item);
  refreshWaiting();
  // ถ้าล้มเหลวภายหลัง (เช่น permission-denied เมื่อกลับมาออนไลน์) → แจ้งผ่าน event
  promise.then(() => { settled = true; if (boxKey) outboxDrop(boxKey); }, (err) => {
    failure = err;
    logDiagnostic(`write:${label}`, err);
    if (boxKey) outboxReject(boxKey, mapFirebaseError(err));
    emit("write-error", { id, label, an: str(an), err, kept: !!boxKey, counted: true });
  }).finally(() => {
    liveOutbox.delete(boxKey);
    const i = queue.indexOf(item);
    if (i >= 0) queue.splice(i, 1);
    if (queue === state.sync.queue) refreshWaiting(); // ออกจากระบบ/เปลี่ยนบัญชีไปแล้ว → ไม่แตะตัวเลขของรอบใหม่
  });
  if (!state.network.online) return stayLocal();
  const res = await settleWithin(promise, WRITE_ACK_TIMEOUT);
  if (res.error) throw res.error;
  return res.done ? { id, status: "synced" } : stayLocal();
}
/**
 * รายการที่ค้างจากการเปิดแอปครั้งก่อน: พอส่งครบแล้ว ตรวจกับเซิร์ฟเวอร์ว่ารับจริงไหม
 * (ปิดแอปไปแล้วฐานข้อมูลในเครื่องไม่บอกว่ารายการไหนถูกปฏิเสธ)
 */
let verifying = "", verifyWait = 10000;
export async function verifyOutbox() {
  const uid = state.user?.uid;
  if (isDemo() || !fb.db || !uid || verifying === uid || !state.network.online) return;
  const mine = () => outboxList().filter((x) => x.state === "wait" && !liveOutbox.has(x.k));
  if (!mine().length) return;
  verifying = uid;
  try {
    await F().waitForPendingWrites(fb.db);
    for (const x of mine()) {
      if (state.user?.uid !== uid) return;
      const col = x.col === "soap" ? COLLECTIONS.SOAP : COLLECTIONS.LOGS;
      const snap = await F().getDocFromServer(F().doc(fb.db, col, x.id));
      const ok = snap.exists() && (x.act === "create" || x.was === null || stampOf(snap.data()) !== x.was);
      if (ok) { outboxDrop(x.k); continue; }
      const reason = snap.exists() ? "การแก้ไขนี้ไม่ถึงระบบ — ข้อมูลในระบบยังเป็นของเดิม" : x.act === "create" ? "ไม่พบรายการนี้ในระบบ (ระบบไม่รับ หรือถูกลบไปแล้ว)" : "รายการเดิมถูกลบไปแล้ว";
      outboxReject(x.k, reason);
      emit("write-error", { id: x.id, label: x.label, an: x.an, err: new Error(reason), kept: true });
    }
    verifyWait = 10000;
  } catch (err) {
    logDiagnostic("outbox", err);
    setTimeout(verifyOutbox, verifyWait); // เน็ตเพิ่งกลับ คำขอแรกอาจพลาด — ยังพลาดอีก เว้นช่วงนานขึ้นจนถึง 10 นาที
    verifyWait = Math.min(verifyWait * 2, 600000);
  } finally { verifying = ""; }
}
/** ส่งรายการที่ระบบไม่รับอีกครั้ง (เฉพาะรายการสร้างใหม่) */
export async function resendOutbox(x) {
  const res = await (x.col === "soap" ? createSoapNote(x.data) : createLog(x.data));
  outboxDrop(x.k);
  return res;
}

/* =====================================================================
 * SOAP NOTES (บันทึกของเภสัชกรต่อผู้ป่วย แยกจากบันทึก DRP)
 * ===================================================================== */
const SOAP_PAGE = 150;
const sortSoapDesc = (a, b) => (b.serviceDate === a.serviceDate ? b._createdMs - a._createdMs : b.serviceDate.localeCompare(a.serviceDate));
/** รายการ SOAP ล่าสุด (หรือทั้งเดือนเมื่อ state.soapMonth มีค่า) แบบ realtime */
export function subscribeSoapNotes() {
  if (isDemo()) {
    const refresh = () => {
      let list = demoStore.soaps.map((n) => normalizeSoap(n.id, n));
      if (state.soapMonth) {
        const r = getPeriodRange("month", state.soapMonth);
        list = list.filter((n) => n.serviceDate >= r.start && n.serviceDate <= r.end);
        state.soapHasMore = false;
      } else {
        list.sort((a, b) => b._createdMs - a._createdMs);
        state.soapHasMore = list.length > state.soapLimit;
        list = list.slice(0, state.soapLimit);
      }
      state.soapNotes = list.sort(sortSoapDesc);
      state.soapLoaded = true;
      state.soapError = null;
      emit("soap");
    };
    registerListener("soap", on("demo:soap-changed", refresh));
    refresh();
    return;
  }
  if (!fb.db) return;
  const { query, orderBy, limit, where, onSnapshot } = F();
  const q = state.soapMonth
    ? (() => { const r = getPeriodRange("month", state.soapMonth); return query(soapCol(), where("serviceDate", ">=", r.start), where("serviceDate", "<=", r.end), orderBy("serviceDate", "desc"), limit(2000)); })()
    : query(soapCol(), orderBy("createdAt", "desc"), limit(state.soapLimit));
  const unsub = onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      state.soapNotes = snap.docs.map((d) => normalizeSoap(d.id, d.data({ serverTimestamps: "estimate" }), d.metadata.hasPendingWrites)).sort(sortSoapDesc);
      state.soapHasMore = !state.soapMonth && snap.size >= state.soapLimit;
      state.soapLoaded = true;
      state.soapError = null;
      emit("soap");
    },
    (err) => {
      logDiagnostic("listener:soap", err);
      unregisterListener("soap");
      state.soapLoaded = true;
      state.soapError = err;
      emit("soap");
    },
  );
  registerListener("soap", unsub);
}
/** SOAP ย้อนหลัง 90 วัน (ใช้คำนวณ "ถึงกำหนดติดตาม" ให้ครบ ไม่จำกัดแค่รายการล่าสุด) */
export function subscribeSoapRecent(days = 90) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const since = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (isDemo()) {
    const run = () => { state.soapRecent = demoStore.soaps.filter((n) => n.serviceDate >= since).map((n) => normalizeSoap(n.id, n)).sort(sortSoapDesc); emit("soap-recent"); };
    registerListener("soapRecent", on("demo:soap-changed", run));
    run();
    return;
  }
  if (!fb.db) return;
  const { query, where, orderBy, limit, onSnapshot } = F();
  const unsub = onSnapshot(
    query(soapCol(), where("serviceDate", ">=", since), orderBy("serviceDate", "desc"), limit(3000)),
    { includeMetadataChanges: true },
    (snap) => { state.soapRecent = snap.docs.map((x) => normalizeSoap(x.id, x.data({ serverTimestamps: "estimate" }), x.metadata.hasPendingWrites)).sort(sortSoapDesc); refreshWaiting(); emit("soap-recent"); },
    (err) => { logDiagnostic("listener:soapRecent", err); unregisterListener("soapRecent"); state.soapRecent = []; emit("soap-recent"); },
  );
  registerListener("soapRecent", unsub);
}
export function loadMoreSoap() {
  state.soapLimit += SOAP_PAGE;
  subscribeSoapNotes();
}
export function setSoapMonth(month) {
  const m = /^\d{4}-\d{2}$/.test(str(month)) ? month : "";
  if (m === state.soapMonth) return;
  state.soapMonth = m;
  state.soapLoaded = false;
  emit("soap");
  subscribeSoapNotes();
}
/** SOAP ทั้งหมดของ AN แบบ realtime (เรียง เก่า → ใหม่) → คืน unsubscribe */
export function watchSoapByAn(an, cb, onError, key = "soapThread") {
  const k = str(an);
  const sortAsc = (a, b) => -sortSoapDesc(a, b);
  if (isDemo()) {
    const run = () => cb(demoStore.soaps.filter((n) => n.an === k).map((n) => normalizeSoap(n.id, n)).sort(sortAsc));
    registerListener(key, on("demo:soap-changed", run));
    run();
    return () => unregisterListener(key);
  }
  if (!fb.db) { cb([]); return () => {}; }
  const { query, where, onSnapshot, limit } = F();
  const unsub = onSnapshot(
    query(soapCol(), where("an", "==", k), limit(300)),
    { includeMetadataChanges: true },
    (snap) => {
      const partial = snap.metadata.fromCache;
      const rows = new Map((partial ? localByAn(k, state.soapRecent, state.soapNotes) : []).map((n) => [n.id, n]));
      snap.docs.forEach((d) => rows.set(d.id, normalizeSoap(d.id, d.data({ serverTimestamps: "estimate" }), d.metadata.hasPendingWrites)));
      cb(Object.assign([...rows.values()].sort(sortAsc), { partial }));
    },
    (err) => { logDiagnostic(`listener:${key}`, err); onError?.(err); },
  );
  registerListener(key, unsub);
  return () => unregisterListener(key);
}
/** ดึง SOAP ทั้งหมดของ AN ครั้งเดียว (เรียง ใหม่ → เก่า) */
export async function fetchSoapByAn(an) {
  const k = str(an);
  if (!k) return [];
  if (isDemo()) return demoStore.soaps.filter((n) => n.an === k).map((n) => normalizeSoap(n.id, n)).sort(sortSoapDesc);
  const local = localByAn(k, state.soapRecent, state.soapNotes);
  const { query, where, limit } = fb.db ? F() : {};
  const { list, partial } = fb.db ? await byAnMerged(query(soapCol(), where("an", "==", k), limit(300)), local, normalizeSoap, "fetchSoapByAn") : { list: local, partial: true };
  list.sort(sortSoapDesc);
  list.partial = partial;
  return list;
}
export async function createSoapNote(payload) {
  const actor = actorInfo();
  if (isDemo()) {
    const now = new Date();
    const doc = { ...payload, id: shortId("soap"), recordedByUid: actor.uid, recordedByEmail: actor.email, createdAt: now, updatedAt: now, updatedByUid: actor.uid, updatedByName: payload.pharmacistName || actor.name };
    demoStore.soaps.unshift(doc);
    emit("demo:soap-changed");
    demoAudit("soap", doc.id, payload.an, "create");
    return { id: doc.id, status: "synced" };
  }
  const { doc, serverTimestamp } = F();
  const ref = doc(soapCol());
  const data = {
    ...payload,
    recordedByUid: actor.uid,
    recordedByEmail: actor.email,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedByUid: actor.uid,
    updatedByName: payload.pharmacistName || actor.name,
  };
  return trackWrite(writeWithAudit((w) => w.set(ref, data), "soap", ref.id, payload.an, "create"), ref.id, "บันทึก SOAP Note", payload.an, { col: "soap", act: "create", data: payload, was: null });
}
export async function updateSoapNote(id, changes, prev = null) {
  const actor = actorInfo();
  const stamp = { updatedByUid: actor.uid, updatedByName: actor.name };
  const before = prev ?? state.soapNotes.find((n) => n.id === id);
  const audit = ["soap", id, before?.an ?? changes.an, "update", { changes: auditChanges(changes, before) }];
  if (isDemo()) {
    const i = demoStore.soaps.findIndex((n) => n.id === id);
    if (i < 0) throw Object.assign(new Error("not found"), { code: "not-found" });
    demoStore.soaps[i] = { ...demoStore.soaps[i], ...changes, ...stamp, updatedAt: new Date() };
    emit("demo:soap-changed");
    demoAudit(...audit);
    return { id, status: "synced" };
  }
  const { doc, serverTimestamp } = F();
  const data = { ...changes, ...stamp, updatedAt: serverTimestamp() };
  return trackWrite(writeWithAudit((w) => w.update(doc(fb.db, COLLECTIONS.SOAP, id), data), ...audit), id, "แก้ไข SOAP Note", before?.an, { col: "soap", act: "update", data: changes, was: stampOf(before) });
}
export async function deleteSoapNote(id, prev = null) {
  const before = prev ?? state.soapNotes.find((n) => n.id === id);
  const audit = ["soap", id, before?.an, "delete", before ? { snapshot: auditSnapshot(before) } : {}];
  if (isDemo()) {
    demoStore.soaps = demoStore.soaps.filter((n) => n.id !== id);
    emit("demo:soap-changed");
    demoAudit(...audit);
    return { id, status: "synced" };
  }
  const { doc } = F();
  return trackWrite(writeWithAudit((w) => w.delete(doc(fb.db, COLLECTIONS.SOAP, id)), ...audit), id, "ลบ SOAP Note", before?.an);
}
/** ดึง SOAP ทั้งหมดสำหรับ JSON Backup */
export async function fetchAllSoapNotes() {
  if (isDemo()) return demoStore.soaps.map((n) => normalizeSoap(n.id, n));
  const { query, orderBy } = F();
  const snap = await getAllFromServer(query(soapCol(), orderBy("createdAt", "desc")), "สำรองข้อมูล");
  return snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
}

/* ---------- AN lookup / AN Thread ---------- */
/** ค้นหาบันทึกทั้งหมดของ AN (ทุกเภสัชกร) — เรียงเก่า → ใหม่ */
/** ข้อมูลล่าสุดของรายการที่กำลังแก้ (ก่อนบันทึกทับ) — kind: "log" | "soap"
 *  อยู่ในรายการ realtime → ใช้ได้เลย · ไม่อยู่ (เคสเก่า/ถูกลบ) → ถามฐานข้อมูล · คืน "deleted" ถ้าถูกลบแล้ว · ออฟไลน์/ช้า → คืน fallback */
export async function latestOf(kind, fallback) {
  const { id } = fallback, soap = kind === "soap";
  const live = (soap ? [state.soapNotes, state.soapRecent] : [state.logs, state.pendingLogs, state.workLogs]).map((l) => arr(l).find((x) => x.id === id)).find(Boolean);
  if (live) return live;
  if (isDemo()) {
    const d = (soap ? demoStore.soaps : demoStore.logs).find((x) => x.id === id);
    return d ? (soap ? normalizeSoap : normalizeLog)(id, d) : "deleted";
  }
  if (!fb.db || !navigator.onLine) return fallback;
  const res = await settleWithin(F().getDocFromServer(F().doc(fb.db, soap ? COLLECTIONS.SOAP : COLLECTIONS.LOGS, id)), 4000);
  if (!res.done) return fallback;
  if (!res.value.exists()) return "deleted";
  return (soap ? normalizeSoap : normalizeLog)(id, res.value.data({ serverTimestamps: "estimate" }), res.value.metadata.hasPendingWrites);
}
/** ผลค้นของ AN = ที่มีในเครื่อง + จากฐานข้อมูล · .partial = ดึงจากระบบไม่สำเร็จ/ออฟไลน์ ข้อมูลอาจไม่ครบ (ผู้เรียกต้องบอกผู้ใช้ ห้ามสรุปว่า "ไม่มีประวัติ") */
async function byAnMerged(q, local, norm, what) {
  const { getDocs, getDocsFromCache } = F();
  const merged = new Map(local.map((x) => [x.id, x]));
  const put = (snap) => snap.docs.forEach((d) => merged.set(d.id, norm(d.id, d.data({ serverTimestamps: "estimate" }), d.metadata.hasPendingWrites)));
  const res = await settleWithin(getDocs(q), 5000);
  let partial = true;
  if (res.done) { put(res.value); partial = !!res.value.metadata.fromCache; }
  else {
    if (res.error) logDiagnostic(what, res.error);
    const cached = getDocsFromCache ? await settleWithin(getDocsFromCache(q), 1500) : {};
    if (cached.done) put(cached.value);
  }
  return { list: [...merged.values()], partial };
}
const localByAn = (an, ...lists) => [...new Map(lists.flat().filter((x) => x.an === an).map((x) => [x.id, x])).values()];
export async function fetchLogsByAn(an) {
  const key = str(an);
  if (!key) return [];
  if (isDemo()) {
    return demoStore.logs.filter((l) => l.an === key).map((l) => normalizeLog(l.id, l)).sort((a, b) => a._createdMs - b._createdMs);
  }
  // adrLogs = ADR/แพ้ยาทั้งหมด: ประวัติแพ้ยายังขึ้นได้แม้ดึงจากระบบไม่สำเร็จ
  const local = localByAn(key, state.adrLogs, state.workLogs, state.pendingLogs, state.logs);
  const { query, where, limit } = fb.db ? F() : {};
  const { list, partial } = fb.db ? await byAnMerged(query(logsCol(), where("an", "==", key), limit(200)), local, normalizeLog, "fetchLogsByAn") : { list: local, partial: true };
  list.sort((a, b) => a._createdMs - b._createdMs);
  list.partial = partial;
  return list;
}
/** ติดตาม AN แบบ realtime (ใช้ตอนเปิด AN Thread) → คืน unsubscribe */
export function watchAnThread(an, cb, onError) {
  const key = str(an);
  if (isDemo()) {
    const run = () => cb(demoStore.logs.filter((l) => l.an === key).map((l) => normalizeLog(l.id, l)).sort((a, b) => a._createdMs - b._createdMs));
    const off = on("demo:logs-changed", run);
    run();
    registerListener("anThread", off);
    return () => unregisterListener("anThread");
  }
  if (!fb.db) { cb([]); return () => {}; }
  const { query, where, onSnapshot, limit } = F();
  const unsub = onSnapshot(
    query(logsCol(), where("an", "==", key), limit(200)),
    { includeMetadataChanges: true },
    (snap) => {
      const partial = snap.metadata.fromCache; // ยังไม่ได้คำตอบจากระบบ → รวมที่มีในเครื่อง (รวม ADR ทั้งหมด) และบอกผู้เรียกว่าอาจไม่ครบ
      const rows = new Map((partial ? localByAn(key, state.adrLogs, state.workLogs, state.pendingLogs, state.logs) : []).map((l) => [l.id, l]));
      snap.docs.forEach((d) => rows.set(d.id, normalizeLog(d.id, d.data({ serverTimestamps: "estimate" }), d.metadata.hasPendingWrites)));
      cb(Object.assign([...rows.values()].sort((a, b) => a._createdMs - b._createdMs), { partial }));
    },
    (err) => { logDiagnostic("listener:anThread", err); onError?.(err); },
  );
  registerListener("anThread", unsub);
  return () => unregisterListener("anThread");
}

/* ---------- Dashboard range ---------- */
export const RANGE_LIMIT = 5000;
/** snapshot → cb(list, { partial, same }) · partial = ยังไม่ได้คำตอบจากระบบ (นับจากสำเนาในเครื่อง อาจไม่ครบ) · same = ข้อมูลเดิม เปลี่ยนแค่สถานะ */
function rangeSnap(cb, norm) {
  let was = null;
  return (snap) => {
    const partial = snap.metadata.fromCache, same = was !== null && !snap.docChanges().length;
    if (same && partial === was) return;
    was = partial;
    cb(snap.docs.map((d) => norm(d.id, d.data({ serverTimestamps: "estimate" }), d.metadata.hasPendingWrites)), { partial, same });
  };
}
export function watchRange(start, end, cb, onError) {
  if (isDemo()) {
    const run = () => cb(demoStore.logs.filter((l) => l.serviceDate >= start && l.serviceDate <= end).map((l) => normalizeLog(l.id, l)));
    registerListener("dashboard", on("demo:logs-changed", run));
    run();
    return;
  }
  if (!fb.db) { cb([]); return; }
  const { query, where, orderBy, onSnapshot, limit } = F();
  const unsub = onSnapshot(
    query(logsCol(), where("serviceDate", ">=", start), where("serviceDate", "<=", end), orderBy("serviceDate", "desc"), limit(RANGE_LIMIT)),
    { includeMetadataChanges: true },
    rangeSnap(cb, normalizeLog),
    (err) => { onListenerError("dashboard", err); onError?.(err); },
  );
  registerListener("dashboard", unsub);
}

/** SOAP ตามช่วงวันที่ (Dashboard) — ถ้าอ่านไม่ได้ คืนรายการว่างพร้อม partial */
export function watchSoapRange(start, end, cb) {
  if (isDemo()) {
    const run = () => cb(demoStore.soaps.filter((n) => n.serviceDate >= start && n.serviceDate <= end).map((n) => normalizeSoap(n.id, n)));
    registerListener("dashboardSoap", on("demo:soap-changed", run));
    run();
    return;
  }
  if (!fb.db) { cb([]); return; }
  const { query, where, orderBy, onSnapshot, limit } = F();
  const unsub = onSnapshot(
    query(soapCol(), where("serviceDate", ">=", start), where("serviceDate", "<=", end), orderBy("serviceDate", "desc"), limit(RANGE_LIMIT)),
    { includeMetadataChanges: true },
    rangeSnap(cb, normalizeSoap),
    (err) => { logDiagnostic("listener:dashboardSoap", err); unregisterListener("dashboardSoap"); cb([], { partial: true }); },
  );
  registerListener("dashboardSoap", unsub);
}

/**
 * อ่านจากฐานข้อมูลจริงเท่านั้น — getDocs ธรรมดาตอนออฟไลน์จะคืนสำเนาในเครื่องที่อาจไม่ครบโดยไม่บอก
 * ใช้กับงานที่ข้อมูลขาดไม่ได้ (สำรอง · กู้คืน · เทียบช่วงเวลา)
 */
const needOnline = (what) => Object.assign(new Error(`ต้องเชื่อมต่ออินเทอร์เน็ตเพื่อ${what} — ข้อมูลในเครื่องอาจไม่ครบ`), { code: "need-online" });
async function getAllFromServer(q, what) {
  try { return await F().getDocsFromServer(q); }
  catch (err) { throw err?.code === "unavailable" ? needOnline(what) : err; }
}
/** บันทึก + SOAP ในช่วงวันที่ ดึงครั้งเดียว (Dashboard: เทียบกับช่วงก่อนหน้า) */
export async function fetchRange(start, end) {
  const inRange = (x) => x.serviceDate >= start && x.serviceDate <= end;
  if (isDemo()) return { logs: demoStore.logs.filter(inRange).map((l) => normalizeLog(l.id, l)), soaps: demoStore.soaps.filter(inRange).map((n) => normalizeSoap(n.id, n)) };
  const { query, where, orderBy, limit } = F();
  const q = (col) => query(col, where("serviceDate", ">=", start), where("serviceDate", "<=", end), orderBy("serviceDate", "desc"), limit(RANGE_LIMIT));
  const [a, b] = await Promise.all([getAllFromServer(q(logsCol()), "เทียบกับช่วงก่อนหน้า"), getAllFromServer(q(soapCol()), "เทียบกับช่วงก่อนหน้า")]);
  return { logs: a.docs.map((d) => normalizeLog(d.id, d.data())), soaps: b.docs.map((d) => normalizeSoap(d.id, d.data())) };
}

/** ดึงข้อมูลทั้งหมดสำหรับ JSON Backup */
export async function fetchAllLogs() {
  if (isDemo()) return demoStore.logs.map((l) => normalizeLog(l.id, l));
  const { query, orderBy } = F();
  const snap = await getAllFromServer(query(logsCol(), orderBy("createdAt", "desc")), "สำรองข้อมูล");
  return snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
}

/* =====================================================================
 * RESTORE — กู้คืนจากไฟล์สำรอง JSON (Admin) — เพิ่มเฉพาะรายการที่ยังไม่มี ไม่เขียนทับ
 * ===================================================================== */
const RESTORE_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function restoreRecord(kind, raw) {
  if (!raw || typeof raw !== "object" || !str(raw.id) || str(raw.id).includes("/") || str(raw.id).length > 128) return null;
  const n = kind === "logs" ? normalizeLog(raw.id, raw) : normalizeSoap(raw.id, raw);
  const { id, _pending, _createdMs, createdAt, updatedAt, ...rest } = n;
  if (!RESTORE_DATE_RE.test(rest.serviceDate) || !rest.an || !rest.ward || !rest.pharmacistName) return null;
  if (kind === "logs") {
    if (!rest.drugName || !["Proactive", "Consult", "MedRec"].includes(rest.detectionSource)) return null;
    if (!["Accepted", "Modified", "Rejected", "Pending"].includes(rest.outcomeStatus)) return null;
    if (!Object.keys(rest.drpDetails ?? {}).length) delete rest.drpDetails;
    if (!rest.techChecks.length) delete rest.techChecks;
    const ra = toDateSafe(rest.resolvedAt);
    delete rest._resolvedMs;
    stripEmptyOptional(rest);
    if (ra) rest.resolvedAt = ra; else delete rest.resolvedAt;
  } else if (rest.followUpDate && !RESTORE_DATE_RE.test(rest.followUpDate)) return null;
  const c = toDateSafe(createdAt) ?? new Date(`${rest.serviceDate}T12:00:00`);
  const u = toDateSafe(updatedAt) ?? c;
  return { id, data: { ...rest, createdAt: c, updatedAt: u } };
}
/**
 * กู้คืนข้อมูลจาก object ของไฟล์สำรอง → { logs: {added, exists, invalid, failed}, soap: {...} }
 */
export async function restoreFromBackup(backup, onProgress) {
  const result = {};
  const sets = [["logs", backup?.logs], ["soap", backup?.soapNotes]];
  for (const [kind, list] of sets) {
    const r = { added: 0, exists: 0, invalid: 0, failed: 0 };
    result[kind] = r;
    if (!Array.isArray(list) || !list.length) continue;
    const recs = [];
    for (const raw of list) { const x = restoreRecord(kind, raw); x ? recs.push(x) : r.invalid++; }
    if (isDemo()) {
      const store = kind === "logs" ? demoStore.logs : demoStore.soaps;
      const have = new Set(store.map((x) => x.id));
      for (const x of recs) {
        if (have.has(x.id)) { r.exists++; continue; }
        store.push({ ...x.data, id: x.id }); have.add(x.id); r.added++;
      }
      emit(kind === "logs" ? "demo:logs-changed" : "demo:soap-changed");
      continue;
    }
    if (!fb.db) throw new Error("ยังไม่ได้เชื่อมต่อฐานข้อมูล");
    const { writeBatch, doc, Timestamp, collection } = F();
    const colName = kind === "logs" ? COLLECTIONS.LOGS : COLLECTIONS.SOAP;
    const existing = new Set((await getAllFromServer(collection(fb.db, colName), "กู้คืนข้อมูล")).docs.map((d) => d.id));
    const todo = recs.filter((x) => (existing.has(x.id) ? (r.exists++, false) : true));
    const toFs = (x) => ({ ...(kind === "logs" ? packTech(x.data, 0) : x.data), createdAt: Timestamp.fromDate(x.data.createdAt), updatedAt: Timestamp.fromDate(x.data.updatedAt), ...(x.data.resolvedAt ? { resolvedAt: Timestamp.fromDate(x.data.resolvedAt) } : {}) });
    for (let i = 0; i < todo.length; i += 400) {
      const chunk = todo.slice(i, i + 400);
      const batch = writeBatch(fb.db);
      chunk.forEach((x) => batch.set(doc(fb.db, colName, x.id), toFs(x)));
      try {
        const res = await settleWithin(batch.commit(), 30000);
        if (res.error) throw res.error;
        if (!res.done) throw Object.assign(new Error("อินเทอร์เน็ตหลุดระหว่างกู้คืน — เมื่อเชื่อมต่อได้แล้ว กู้คืนด้วยไฟล์เดิมอีกครั้ง (รายการที่เข้าไปแล้วจะไม่ซ้ำ)"), { code: "need-online" });
        r.added += chunk.length;
      } catch (err) {
        logDiagnostic(`restore:${kind}`, err);
        if (err?.code !== "permission-denied") throw err;
        // บางรายการไม่ผ่าน rules → เขียนทีละรายการเพื่อแยกรายการที่ผิดออก
        for (const x of chunk) {
          try { const b = writeBatch(fb.db); b.set(doc(fb.db, colName, x.id), toFs(x)); await b.commit(); r.added++; }
          catch (e) { if (e?.code !== "permission-denied") throw e; r.failed++; }
        }
      }
      onProgress?.(kind, r.added, todo.length);
    }
  }
  return result;
}

/* =====================================================================
 * MASTER DATA
 * ===================================================================== */
export function subscribeMaster() {
  if (isDemo()) {
    const run = () => { state.masterData = normalizeMaster(demoStore.master); state.masterLoaded = true; emit("master"); };
    registerListener("master", on("demo:master-changed", run));
    run();
    return;
  }
  if (!fb.db) return;
  const { doc, onSnapshot } = F();
  const unsub = onSnapshot(
    doc(fb.db, COLLECTIONS.SETTINGS, MASTER_DOC_ID),
    (snap) => {
      state.masterData = normalizeMaster(snap.exists() ? snap.data() : {});
      state.masterLoaded = true;
      state.masterSure = snap.exists() || !snap.metadata.fromCache;
      emit("master");
    },
    (err) => onListenerError("master", err),
  );
  registerListener("master", unsub);
}
export async function saveMasterData(master) {
  const clean = normalizeMaster(master);
  // ยอดรับใหม่ว่างและเดิมก็ไม่มี → ไม่ส่งฟิลด์ (บันทึกได้แม้ฐานข้อมูลยังใช้ rules รุ่นก่อน)
  if (!Object.keys(clean.admissions).length && !Object.keys(state.masterData?.admissions ?? {}).length) delete clean.admissions;
  if (isDemo()) {
    demoStore.master = clean;
    emit("demo:master-changed");
    return { status: "synced" };
  }
  // ยังไม่รู้รายการเดิม (ออฟไลน์ครั้งแรก) → บันทึกตอนนี้จะแทนที่หอผู้ป่วย/ยาทั้งชุด จึงไม่ให้บันทึก
  if (!state.masterSure) throw Object.assign(new Error("ยังโหลดรายการเดิมไม่ได้ — เชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่ (ป้องกันรายการเดิมถูกแทนที่)"), { code: "master-not-ready" });
  // ส่งเฉพาะรายการที่เปลี่ยน — ผู้ดูแลอีกคนที่แก้รายการอื่นอยู่จะไม่ถูกทับ
  const was = normalizeMaster(state.masterData);
  for (const k of Object.keys(clean)) if (JSON.stringify(clean[k]) === JSON.stringify(was[k])) delete clean[k];
  if (!Object.keys(clean).length) return { status: "synced" };
  const { doc, setDoc, serverTimestamp } = F();
  return trackWrite(
    // mergeFields: แทนที่ทั้งฟิลด์ (ลบเดือนออกจากยอดรับใหม่ได้ — merge ธรรมดาจะรวม map ซ้อน)
    setDoc(doc(fb.db, COLLECTIONS.SETTINGS, MASTER_DOC_ID), { ...clean, updatedAt: serverTimestamp(), updatedBy: actorInfo().email }, { mergeFields: [...Object.keys(clean), "updatedAt", "updatedBy"] }),
    MASTER_DOC_ID, "บันทึกข้อมูลมาตรฐาน",
  );
}
/**
 * Seed ข้อมูลมาตรฐานเริ่มต้น — เติมเฉพาะรายการที่ "ยังไม่มี/ว่าง" ไม่เขียนทับของเดิม
 * คืน { seeded: string[] } ชื่อฟิลด์ที่ถูกเติม
 */
export async function seedMasterData() {
  const compute = (current) => {
    const cur = normalizeMaster(current);
    const next = {};
    const seeded = [];
    if (!cur.wards.length) { next.wards = [...DEFAULT_MASTER_DATA.wards]; seeded.push("wards"); }
    if (!cur.drugs.length) { next.drugs = DEFAULT_MASTER_DATA.drugs.map((d) => ({ ...d })); seeded.push("drugs"); }
    if (!cur.pharmacists.length) {
      const names = uniq([state.profile?.fullName, ...state.users.filter((u) => u.status === "active").map((u) => u.fullName)]);
      if (names.length) { next.pharmacists = names; seeded.push("pharmacists"); }
    }
    return { next, seeded };
  };
  if (isDemo()) {
    const { next, seeded } = compute(demoStore.master);
    demoStore.master = { ...normalizeMaster(demoStore.master), ...next };
    emit("demo:master-changed");
    return { seeded };
  }
  const { doc, runTransaction, serverTimestamp } = F();
  const ref = doc(fb.db, COLLECTIONS.SETTINGS, MASTER_DOC_ID);
  return runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    const { next, seeded } = compute(snap.exists() ? snap.data() : {});
    if (seeded.length) {
      tx.set(ref, { ...next, updatedAt: serverTimestamp(), updatedBy: actorInfo().email }, { merge: true });
    }
    return { seeded };
  });
}

/* =====================================================================
 * USERS (Admin)
 * ===================================================================== */
export function subscribeUsers() {
  if (isDemo()) {
    const run = () => { state.users = demoStore.users.map((u) => normalizeUser(u.id, u)); state.usersLoaded = true; emit("users"); };
    registerListener("users", on("demo:users-changed", run));
    run();
    return;
  }
  if (!fb.db) return;
  const { collection, onSnapshot } = F();
  const unsub = onSnapshot(
    collection(fb.db, COLLECTIONS.USERS),
    (snap) => {
      state.users = snap.docs.map((d) => normalizeUser(d.id, d.data({ serverTimestamps: "estimate" })))
        .sort((a, b) => (a.status === b.status ? a.fullName.localeCompare(b.fullName, "th") : a.status === "active" ? -1 : 1));
      state.usersLoaded = true;
      emit("users");
    },
    (err) => onListenerError("users", err),
  );
  registerListener("users", unsub);
}
export function unsubscribeUsers() {
  unregisterListener("users");
  state.users = [];
  state.usersLoaded = false;
}

/** สร้าง/แก้ไขโปรไฟล์ผู้ใช้ (Admin) — docId = uid หรืออีเมล (ตัวพิมพ์เล็ก) สำหรับคำเชิญที่รอผูก uid */
export async function saveUserProfile(docId, data, { isNew = false } = {}) {
  const clean = {
    uid: str(data.uid).trim(),
    email: normalizeEmail(data.email),
    fullName: str(data.fullName).trim().slice(0, 120),
    role: data.role === "admin" ? "admin" : "pharmacist",
    status: ["active", "suspended", "pending"].includes(data.status) ? data.status : "active",
    permissions: { ...DEFAULT_PERMISSIONS, ...obj(data.permissions) },
    allowedWards: uniq(arr(data.allowedWards).map(String)),
  };
  clean.permissions = { canEditOthers: bool(clean.permissions.canEditOthers), canDeleteLogs: bool(clean.permissions.canDeleteLogs), canExportData: bool(clean.permissions.canExportData) };
  if (isDemo()) {
    const i = demoStore.users.findIndex((u) => u.id === docId);
    if (isNew && i >= 0) throw Object.assign(new Error("exists"), { code: "already-exists" });
    const rec = { ...clean, id: docId };
    i >= 0 ? (demoStore.users[i] = rec) : demoStore.users.push(rec);
    emit("demo:users-changed");
    return { status: "synced" };
  }
  const { doc, getDoc, setDoc, serverTimestamp } = F();
  const ref = doc(fb.db, COLLECTIONS.USERS, docId);
  if (isNew) {
    const res = await settleWithin(getDoc(ref), 5000);
    if (res.done && res.value.exists()) throw Object.assign(new Error("exists"), { code: "already-exists" });
  }
  return trackWrite(setDoc(ref, { ...clean, updatedAt: serverTimestamp(), updatedBy: actorInfo().email }, { merge: !isNew }), docId, "บันทึกผู้ใช้");
}
export async function deleteUserDoc(docId) {
  if (isDemo()) {
    demoStore.users = demoStore.users.filter((u) => u.id !== docId);
    emit("demo:users-changed");
    return { status: "synced" };
  }
  const { doc, deleteDoc } = F();
  return trackWrite(deleteDoc(doc(fb.db, COLLECTIONS.USERS, docId)), docId, "ลบผู้ใช้");
}
/** ผู้ใช้แก้ชื่อตัวเอง (Rules อนุญาตเฉพาะ fullName/updatedAt/updatedBy) */
export async function updateOwnName(fullName) {
  const name = str(fullName).trim().slice(0, 120);
  if (isDemo()) {
    state.profile = { ...state.profile, fullName: name };
    emit("profile");
    return { status: "synced" };
  }
  const { doc, updateDoc, serverTimestamp } = F();
  return trackWrite(updateDoc(doc(fb.db, COLLECTIONS.USERS, state.user.uid), { fullName: name, updatedAt: serverTimestamp(), updatedBy: actorInfo().email }), state.user.uid, "แก้ไขชื่อ");
}

/* ---------- Resync ---------- */
/** ตัดแล้วต่อเครือข่าย Firestore ใหม่ + subscribe ใหม่ (ปลอดภัย ไม่ลบข้อมูลที่รอซิงค์) */
export async function resyncNow(resubscribe) {
  if (isDemo()) { emit("demo:logs-changed"); emit("demo:master-changed"); emit("demo:soap-changed"); return; }
  if (!fb.db) return;
  state.sync.connecting = true;
  emit("sync");
  try {
    await F().disableNetwork(fb.db);
    await F().enableNetwork(fb.db);
  } catch (err) {
    logDiagnostic("resync", err);
  }
  resubscribe?.();
}

