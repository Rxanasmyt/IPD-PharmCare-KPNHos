/* =====================================================================
 * js/data-service.js — ชั้นข้อมูลกลาง (Repository)
 * สลับระหว่าง Firestore (โหมดจริง) และ demoStore (Demo Mode) อย่างแยกขาด
 *  - ทุก onSnapshot ถูกลงทะเบียนใน listener registry (state.js) เพื่อ teardown ได้ครบ
 *  - การเขียนขณะออฟไลน์: ไม่ await จนค้าง — ใช้ settleWithin() แล้วแจ้ง "รอซิงค์"
 *  - Query ทั้งหมดเป็น single-field (orderBy createdAt / range serviceDate / equality an)
 *    จึงไม่ต้องสร้าง Composite Index
 * ===================================================================== */

import { fb } from "./firebase.js";
import { COLLECTIONS, MASTER_DOC_ID, DEFAULT_MASTER_DATA, HISTORY_PAGE_SIZE, DEFAULT_PERMISSIONS } from "./constants.js";
import {
  state, emit, on, registerListener, unregisterListener, isDemo, demoStore, logDiagnostic,
} from "./state.js";
import { arr, str, bool, obj, settleWithin, normalizeEmail, uniq, shortId, getPeriodRange, cleanDrpDetails } from "./utils.js";
import { toDateSafe } from "./firebase.js";

const WRITE_ACK_TIMEOUT = 2500;

/* ---------- Normalization ---------- */
export function normalizeLog(id, data = {}, pending = false) {
  const d = obj(data);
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
    outcomeStatus: str(d.outcomeStatus) || "Pending",
    severityLevel: [1, 2, 3].includes(Number(d.severityLevel)) ? Number(d.severityLevel) : 1,
    isHighlight: bool(d.isHighlight),
    createdAt: d.createdAt ?? null,
    updatedAt: d.updatedAt ?? null,
    updatedByUid: str(d.updatedByUid),
    updatedByName: str(d.updatedByName),
    _pending: !!pending,
    _createdMs: toDateSafe(d.createdAt)?.getTime() ?? Date.now(),
  };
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
    .map((x) => (typeof x === "string" ? { name: x, isHad: false } : { name: str(x?.name).trim(), isHad: bool(x?.isHad) }))
    .filter((x) => x.name);
  return {
    wards: uniq(arr(d.wards).map(String)),
    pharmacists: uniq(arr(d.pharmacists).map(String)),
    drugs: drugs.filter((x, i) => drugs.findIndex((y) => y.name.toLowerCase() === x.name.toLowerCase()) === i),
  };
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

function updateSyncFromSnapshot(snap, docsPending) {
  state.sync.fromCache = snap.metadata.fromCache;
  state.sync.hasPendingWrites = snap.metadata.hasPendingWrites;
  state.sync.pendingCount = docsPending;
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
      let pending = 0;
      state.logs = snap.docs
        .map((d) => {
          if (d.metadata.hasPendingWrites) pending++;
          return normalizeLog(d.id, d.data({ serverTimestamps: "estimate" }), d.metadata.hasPendingWrites);
        })
        .sort(sortByCreatedDesc);
      state.logsHasMore = !state.historyMonth && snap.size >= state.logsLimit;
      state.logsLoaded = true;
      updateSyncFromSnapshot(snap, pending);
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
export function setHistoryMonth(month) {
  const m = /^\d{4}-\d{2}$/.test(str(month)) ? month : "";
  if (m === state.historyMonth) return;
  state.historyMonth = m;
  state.logsLoaded = false;
  emit("logs");
  subscribeLogs();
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
  // ไม่ส่ง drpDetails ว่าง (บันทึกได้แม้ฐานข้อมูลยังใช้ rules รุ่นก่อน)
  const { drpDetails, ...rest } = input;
  const payload = drpDetails && Object.keys(drpDetails).length ? input : rest;
  if (isDemo()) {
    const now = new Date();
    const doc = { ...payload, id: shortId("demo"), recordedByUid: actor.uid, recordedByEmail: actor.email, createdAt: now, updatedAt: now, updatedByUid: actor.uid, updatedByName: payload.pharmacistName || actor.name };
    demoStore.logs.unshift(doc);
    emit("demo:logs-changed");
    return { id: doc.id, status: "synced" };
  }
  const { doc, setDoc, serverTimestamp } = F();
  const ref = doc(logsCol());
  const data = {
    ...payload,
    recordedByUid: actor.uid,
    recordedByEmail: actor.email,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedByUid: actor.uid,
    updatedByName: payload.pharmacistName || actor.name,
  };
  return trackWrite(setDoc(ref, data), ref.id, "บันทึกเคส");
}

/** แก้ไขบันทึก (changes = ฟิลด์ทางคลินิกที่เปลี่ยน) */
export async function updateLog(id, changes) {
  const actor = actorInfo();
  const stamp = { updatedByUid: actor.uid, updatedByName: actor.name };
  if (isDemo()) {
    const i = demoStore.logs.findIndex((l) => l.id === id);
    if (i < 0) throw Object.assign(new Error("not found"), { code: "not-found" });
    demoStore.logs[i] = { ...demoStore.logs[i], ...changes, ...stamp, updatedAt: new Date() };
    emit("demo:logs-changed");
    return { id, status: "synced" };
  }
  const { doc, updateDoc, serverTimestamp } = F();
  return trackWrite(updateDoc(doc(fb.db, COLLECTIONS.LOGS, id), { ...changes, ...stamp, updatedAt: serverTimestamp() }), id, "แก้ไขเคส");
}
export function resolvePending(id, status) {
  return updateLog(id, { outcomeStatus: status });
}
export async function deleteLog(id) {
  if (isDemo()) {
    demoStore.logs = demoStore.logs.filter((l) => l.id !== id);
    emit("demo:logs-changed");
    return { id, status: "synced" };
  }
  const { doc, deleteDoc } = F();
  return trackWrite(deleteDoc(doc(fb.db, COLLECTIONS.LOGS, id)), id, "ลบเคส");
}

/** รอการยืนยันจากเซิร์ฟเวอร์ไม่เกิน WRITE_ACK_TIMEOUT — ถ้าเกิน แจ้งว่าบันทึกในเครื่อง (รอซิงค์) */
async function trackWrite(promise, id, label) {
  // ถ้าล้มเหลวภายหลัง (เช่น permission-denied เมื่อกลับมาออนไลน์) → แจ้งผ่าน event
  promise.catch((err) => {
    logDiagnostic(`write:${label}`, err);
    emit("write-error", { id, label, err });
  });
  if (!state.network.online) return { id, status: "local" };
  const res = await settleWithin(promise, WRITE_ACK_TIMEOUT);
  if (res.error) throw res.error;
  return { id, status: res.done ? "synced" : "local" };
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
    (snap) => cb(snap.docs.map((d) => normalizeSoap(d.id, d.data({ serverTimestamps: "estimate" }), d.metadata.hasPendingWrites)).sort(sortAsc)),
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
  const local = state.soapNotes.filter((n) => n.an === k);
  if (!fb.db) return local.sort(sortSoapDesc);
  const { query, where, getDocs, limit } = F();
  const res = await settleWithin(getDocs(query(soapCol(), where("an", "==", k), limit(300))), 5000);
  if (res.done) {
    const merged = new Map(local.map((n) => [n.id, n]));
    res.value.docs.forEach((d) => merged.set(d.id, normalizeSoap(d.id, d.data({ serverTimestamps: "estimate" }), d.metadata.hasPendingWrites)));
    return [...merged.values()].sort(sortSoapDesc);
  }
  if (res.error) logDiagnostic("fetchSoapByAn", res.error);
  return local.sort(sortSoapDesc);
}
export async function createSoapNote(payload) {
  const actor = actorInfo();
  if (isDemo()) {
    const now = new Date();
    const doc = { ...payload, id: shortId("soap"), recordedByUid: actor.uid, recordedByEmail: actor.email, createdAt: now, updatedAt: now, updatedByUid: actor.uid, updatedByName: payload.pharmacistName || actor.name };
    demoStore.soaps.unshift(doc);
    emit("demo:soap-changed");
    return { id: doc.id, status: "synced" };
  }
  const { doc, setDoc, serverTimestamp } = F();
  const ref = doc(soapCol());
  return trackWrite(setDoc(ref, {
    ...payload,
    recordedByUid: actor.uid,
    recordedByEmail: actor.email,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedByUid: actor.uid,
    updatedByName: payload.pharmacistName || actor.name,
  }), ref.id, "บันทึก SOAP Note");
}
export async function updateSoapNote(id, changes) {
  const actor = actorInfo();
  const stamp = { updatedByUid: actor.uid, updatedByName: actor.name };
  if (isDemo()) {
    const i = demoStore.soaps.findIndex((n) => n.id === id);
    if (i < 0) throw Object.assign(new Error("not found"), { code: "not-found" });
    demoStore.soaps[i] = { ...demoStore.soaps[i], ...changes, ...stamp, updatedAt: new Date() };
    emit("demo:soap-changed");
    return { id, status: "synced" };
  }
  const { doc, updateDoc, serverTimestamp } = F();
  return trackWrite(updateDoc(doc(fb.db, COLLECTIONS.SOAP, id), { ...changes, ...stamp, updatedAt: serverTimestamp() }), id, "แก้ไข SOAP Note");
}
export async function deleteSoapNote(id) {
  if (isDemo()) {
    demoStore.soaps = demoStore.soaps.filter((n) => n.id !== id);
    emit("demo:soap-changed");
    return { id, status: "synced" };
  }
  const { doc, deleteDoc } = F();
  return trackWrite(deleteDoc(doc(fb.db, COLLECTIONS.SOAP, id)), id, "ลบ SOAP Note");
}
/** ดึง SOAP ทั้งหมดสำหรับ JSON Backup */
export async function fetchAllSoapNotes() {
  if (isDemo()) return demoStore.soaps.map((n) => normalizeSoap(n.id, n));
  const { query, orderBy, getDocs } = F();
  const snap = await getDocs(query(soapCol(), orderBy("createdAt", "desc")));
  return snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
}

/* ---------- AN lookup / AN Thread ---------- */
/** ค้นหาบันทึกทั้งหมดของ AN (ทุกเภสัชกร) — เรียงเก่า → ใหม่ */
export async function fetchLogsByAn(an) {
  const key = str(an);
  if (!key) return [];
  if (isDemo()) {
    return demoStore.logs.filter((l) => l.an === key).map((l) => normalizeLog(l.id, l)).sort((a, b) => a._createdMs - b._createdMs);
  }
  const local = state.logs.filter((l) => l.an === key);
  if (!fb.db) return local.sort((a, b) => a._createdMs - b._createdMs);
  const { query, where, getDocs, limit } = F();
  const res = await settleWithin(getDocs(query(logsCol(), where("an", "==", key), limit(200))), 5000);
  if (res.done) {
    const merged = new Map(local.map((l) => [l.id, l]));
    res.value.docs.forEach((d) => merged.set(d.id, normalizeLog(d.id, d.data({ serverTimestamps: "estimate" }), d.metadata.hasPendingWrites)));
    return [...merged.values()].sort((a, b) => a._createdMs - b._createdMs);
  }
  if (res.error) logDiagnostic("fetchLogsByAn", res.error);
  return local.sort((a, b) => a._createdMs - b._createdMs);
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
    (snap) => cb(snap.docs.map((d) => normalizeLog(d.id, d.data({ serverTimestamps: "estimate" }), d.metadata.hasPendingWrites)).sort((a, b) => a._createdMs - b._createdMs)),
    (err) => { logDiagnostic("listener:anThread", err); onError?.(err); },
  );
  registerListener("anThread", unsub);
  return () => unregisterListener("anThread");
}

/* ---------- Dashboard range ---------- */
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
    query(logsCol(), where("serviceDate", ">=", start), where("serviceDate", "<=", end), orderBy("serviceDate", "desc"), limit(5000)),
    (snap) => cb(snap.docs.map((d) => normalizeLog(d.id, d.data({ serverTimestamps: "estimate" }), d.metadata.hasPendingWrites))),
    (err) => { onListenerError("dashboard", err); onError?.(err); },
  );
  registerListener("dashboard", unsub);
}

/** ดึงข้อมูลทั้งหมดสำหรับ JSON Backup */
export async function fetchAllLogs() {
  if (isDemo()) return demoStore.logs.map((l) => normalizeLog(l.id, l));
  const { query, orderBy, getDocs } = F();
  const snap = await getDocs(query(logsCol(), orderBy("createdAt", "desc")));
  return snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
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
      emit("master");
    },
    (err) => onListenerError("master", err),
  );
  registerListener("master", unsub);
}
export async function saveMasterData(master) {
  const clean = normalizeMaster(master);
  if (isDemo()) {
    demoStore.master = clean;
    emit("demo:master-changed");
    return { status: "synced" };
  }
  const { doc, setDoc, serverTimestamp } = F();
  return trackWrite(
    setDoc(doc(fb.db, COLLECTIONS.SETTINGS, MASTER_DOC_ID), { ...clean, updatedAt: serverTimestamp(), updatedBy: actorInfo().email }, { merge: true }),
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

