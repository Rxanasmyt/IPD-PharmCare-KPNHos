/* =====================================================================
 * js/auth-rbac.js — Firebase Auth (Email/Password) + RBAC
 *  - จดจำการเข้าสู่ระบบ (browserLocalPersistence) / เฉพาะแท็บนี้ (browserSessionPersistence)
 *  - ลืมรหัสผ่าน (sendPasswordResetEmail)
 *  - โปรไฟล์ ipd_pharm_users: ค้นด้วย uid → fallback ค้นคำเชิญด้วยอีเมล (doc ID = อีเมลตัวเล็ก)
 *    แล้ว "ผูก uid" อัตโนมัติด้วย writeBatch (สร้าง users/{uid} + ลบคำเชิญ)
 *  - INITIAL_ADMIN_EMAILS → สร้างโปรไฟล์ admin ครั้งแรก
 *  - ไม่มีคำเชิญ → สร้างโปรไฟล์ status "pending" (รอผู้ดูแลอนุมัติ) โดยไม่มีสิทธิ์ใด ๆ
 *  - status "suspended" → แจ้งเตือน + ออกจากระบบอัตโนมัติ
 *  - เริ่ม onSnapshot หลังยืนยันตัวตน + โปรไฟล์ active เท่านั้น (ผ่าน handlers จาก app.js)
 * ===================================================================== */

import { fb, initFirebase } from "./firebase.js";
import { COLLECTIONS, INITIAL_ADMIN_EMAILS } from "./constants.js";
import { state, emit, registerListener, unregisterListener, logDiagnostic, lsSet, ssSet, LS_KEYS, isDemo, storageWritable } from "./state.js";
import { normalizeEmail, mapFirebaseError, str, settleWithin } from "./utils.js";
import { normalizeUser } from "./data-service.js";
import { clearSessionDraft } from "./prefs.js";
import { outboxClear } from "./outbox.js";

export const LOGIN_NOTICE_KEY = "ipd_login_notice_v1";

/* ---------- Permission helpers ---------- */
export const isActive = () => state.profile?.status === "active";
export const isAdmin = () => isActive() && state.profile?.role === "admin";
const perm = (k) => isActive() && state.profile?.permissions?.[k] === true;
export const isOwnLog = (log) => !!log && !!state.user?.uid && log.recordedByUid === state.user.uid;

/** แก้ไขเต็มรูปแบบ: admin / เจ้าของบันทึก / มีสิทธิ์ canEditOthers */
export function canEditLog(log) {
  if (!log || !isActive()) return false;
  return isAdmin() || isOwnLog(log) || perm("canEditOthers");
}
/** อัปเดตสถานะ Pending แบบแตะเดียว: ผู้ใช้ active ทุกคน (เพื่อความต่อเนื่องในการส่งเวร) */
export function canQuickResolve(log) {
  return !!log && isActive() && log.outcomeStatus === "Pending";
}
/** ลบ: admin / เจ้าของบันทึก / มีสิทธิ์ canDeleteLogs */
export function canDeleteLog(log) {
  if (!log || !isActive()) return false;
  return isAdmin() || isOwnLog(log) || perm("canDeleteLogs");
}
export const canExport = () => isAdmin() || perm("canExportData");
export const canManageMaster = () => isAdmin();
/** วอร์ดที่ผู้ใช้บันทึกได้ (ว่าง = ทุกวอร์ด) */
export function getAllowedWards(allWards) {
  const allowed = state.profile?.allowedWards ?? [];
  if (isAdmin() || !allowed.length) return [...allWards];
  const set = new Set(allowed);
  return allWards.filter((w) => set.has(w));
}
export function isWardAllowed(ward) {
  const allowed = state.profile?.allowedWards ?? [];
  return isAdmin() || !allowed.length || allowed.includes(ward);
}

/* ---------- Auth lifecycle ---------- */
let authEpoch = 0;
let reloadPending = false; // กำลังออกจากระบบแล้วรีโหลดหน้า → ไม่ต้องแสดงหน้า login ซ้ำ (เก็บข้อความแจ้งเตือนไว้หลังรีโหลด)
let handlers = { onSignedOut: () => {}, onReady: () => {}, onPending: () => {}, onProfileChanged: () => {}, onTeardown: () => {} };

/**
 * initAuth(h) — ผูก onAuthStateChanged
 * h.onReady(user, profile)   : โปรไฟล์ active → เริ่ม session (subscribe ข้อมูล)
 * h.onPending(user, profile) : รออนุมัติ
 * h.onSignedOut(notice)      : แสดงหน้าเข้าสู่ระบบ
 * h.onProfileChanged(profile): role/permissions เปลี่ยนระหว่างใช้งาน
 * h.onTeardown()             : ล้าง listener/สถานะทั้งหมด
 */
export async function initAuth(h) {
  handlers = { ...handlers, ...h };
  await initFirebase();
  if (!fb.ready) return false;
  fb.A.onAuthStateChanged(fb.auth, (user) => handleAuthChange(user), (err) => logDiagnostic("auth", err));
  return true;
}

async function handleAuthChange(user) {
  const epoch = ++authEpoch;
  if (isDemo() || reloadPending) return; // Demo Mode แยกขาด — app.js จะเรียก refreshAuthState() เมื่อออกจาก Demo
  handlers.onTeardown();
  if (!user) {
    handlers.onSignedOut(consumeLoginNotice());
    return;
  }
  state.user = { uid: user.uid, email: normalizeEmail(user.email) };
  emit("session", { phase: "resolving" });
  try {
    const profile = await resolveProfile(user);
    if (epoch !== authEpoch || isDemo()) return; // ผู้ใช้สลับบัญชี/เข้า Demo ระหว่างรอ
    applyProfile(user, profile, true);
    watchOwnProfile(user, epoch);
  } catch (err) {
    if (epoch !== authEpoch) return;
    logDiagnostic("resolveProfile", err);
    await signOutUser({ notice: `ไม่สามารถโหลดโปรไฟล์ผู้ใช้: ${mapFirebaseError(err)}`, clearCache: false });
  }
}

/** เรียกเมื่อออกจาก Demo Mode เพื่อกลับสู่สถานะ Auth จริง */
export function refreshAuthState() {
  if (!fb.ready) { handlers.onSignedOut(consumeLoginNotice()); return; }
  handleAuthChange(fb.auth.currentUser);
}

function applyProfile(user, profile, initial = false) {
  const prev = state.profile;
  state.profile = profile;
  if (profile.status === "suspended") {
    signOutUser({ notice: "บัญชีของคุณถูกระงับการใช้งาน (Suspended) — กรุณาติดต่อผู้ดูแลระบบ" });
    return;
  }
  if (profile.status !== "active") {
    handlers.onTeardown({ keepProfile: true });
    state.user = { uid: user.uid, email: normalizeEmail(user.email) };
    state.profile = profile;
    handlers.onPending(user, profile);
    return;
  }
  if (initial || !prev || prev.status !== "active") {
    handlers.onReady(user, profile);
  } else {
    handlers.onProfileChanged(profile, prev);
  }
  emit("profile");
}

/** ฟังการเปลี่ยนแปลงโปรไฟล์ตัวเองแบบ realtime (ระงับ/เปลี่ยนสิทธิ์ระหว่างใช้งาน) */
function watchOwnProfile(user, epoch) {
  const { doc, onSnapshot } = fb.F;
  const unsub = onSnapshot(
    doc(fb.db, COLLECTIONS.USERS, user.uid),
    (snap) => {
      if (epoch !== authEpoch) return;
      // ไม่เชื่อสถานะที่ยังไม่ได้รับการยืนยันจากเซิร์ฟเวอร์ (latency compensation ของการเขียนในเครื่อง
      // ที่อาจถูก Rules ปฏิเสธภายหลัง) — ป้องกัน UI เปิดสิทธิ์ชั่วคราวจากการแก้ไขโปรไฟล์ตัวเอง
      if (snap.metadata.hasPendingWrites) return;
      if (!snap.exists()) {
        if (snap.metadata.fromCache) return; // ยังไม่ยืนยันจากเซิร์ฟเวอร์
        signOutUser({ notice: "ไม่พบโปรไฟล์ผู้ใช้ของคุณในระบบ (อาจถูกลบ) — กรุณาติดต่อผู้ดูแลระบบ" });
        return;
      }
      const next = normalizeUser(snap.id, snap.data({ serverTimestamps: "estimate" }));
      const prev = state.profile;
      if (prev && JSON.stringify(stripVolatile(prev)) === JSON.stringify(stripVolatile(next))) return;
      applyProfile(user, next, false);
    },
    (err) => {
      logDiagnostic("listener:profile", err);
      if (err?.code === "permission-denied") {
        signOutUser({ notice: "สิทธิ์การเข้าถึงของบัญชีถูกเปลี่ยนแปลง กรุณาเข้าสู่ระบบใหม่" });
      }
    },
  );
  registerListener("profile", unsub);
}
const stripVolatile = (p) => ({ ...p, updatedAt: null });

/** อ่าน doc แบบทนออฟไลน์: server → cache */
async function getDocResilient(ref) {
  const { getDoc, getDocFromCache } = fb.F;
  const res = await settleWithin(getDoc(ref), 8000);
  if (res.done) return res.value;
  try {
    return await getDocFromCache(ref);
  } catch {
    if (res.error) throw res.error;
    throw Object.assign(new Error("offline-no-cache"), { code: "unavailable" });
  }
}

/** หา/สร้างโปรไฟล์ของผู้ใช้ที่ล็อกอิน */
/** ชื่อ-สกุลที่ผู้ใช้กรอกตอนสมัคร — ใช้ตอนสร้างโปรไฟล์ครั้งแรก (onAuthStateChanged อาจมาก่อน updateProfile) */
let signupFullName = "";

async function resolveProfile(user) {
  const { doc, writeBatch, setDoc, serverTimestamp } = fb.F;
  const email = normalizeEmail(user.email);
  const uidRef = doc(fb.db, COLLECTIONS.USERS, user.uid);
  const snap = await getDocResilient(uidRef);
  if (snap.exists()) return normalizeUser(snap.id, snap.data());

  // 1) คำเชิญที่ Admin สร้างไว้ด้วยอีเมล → ผูก uid (Rules ตรวจว่าค่า role/status/permissions/allowedWards ต้องตรงคำเชิญ)
  if (email) {
    const invRef = doc(fb.db, COLLECTIONS.USERS, email);
    let inv = null;
    try { inv = await getDocResilient(invRef); } catch (err) { logDiagnostic("inviteLookup", err); }
    if (inv?.exists()) {
      const raw = inv.data();
      const bound = {
        uid: user.uid,
        email,
        fullName: str(raw.fullName) || signupFullName || user.displayName || email,
        role: raw.role,
        status: raw.status,
        permissions: raw.permissions,
        allowedWards: raw.allowedWards,
        updatedAt: serverTimestamp(),
        updatedBy: email,
      };
      const batch = writeBatch(fb.db);
      batch.set(uidRef, bound);
      batch.delete(invRef);
      await batch.commit();
      return normalizeUser(user.uid, bound);
    }
  }

  // 2) ผู้ดูแลระบบเริ่มต้น
  const isInitialAdmin = INITIAL_ADMIN_EMAILS.map(normalizeEmail).includes(email);
  const fresh = {
    uid: user.uid,
    email,
    fullName: signupFullName || user.displayName || email.split("@")[0] || "ผู้ใช้ใหม่",
    role: isInitialAdmin ? "admin" : "pharmacist",
    status: isInitialAdmin ? "active" : "pending",
    permissions: isInitialAdmin
      ? { canEditOthers: true, canDeleteLogs: true, canExportData: true }
      : { canEditOthers: false, canDeleteLogs: false, canExportData: false },
    allowedWards: [],
    updatedAt: serverTimestamp(),
    updatedBy: email,
  };
  await setDoc(uidRef, fresh);
  return normalizeUser(user.uid, fresh);
}

/* ---------- Actions ---------- */
/** ที่เก็บการเข้าสู่ระบบ — เบราว์เซอร์ห้ามเก็บข้อมูล → จำไว้ในหน่วยความจำ (เข้าใช้ได้จนกว่าจะปิด/รีเฟรชหน้า) */
const sessionStore = (remember) => (!storageWritable() ? fb.A.inMemoryPersistence : remember ? fb.A.browserLocalPersistence : fb.A.browserSessionPersistence);
export async function signIn(email, password, remember) {
  await initFirebase();
  if (!fb.ready) throw fb.error ?? new Error("firebase-not-configured");
  const { setPersistence, signInWithEmailAndPassword } = fb.A;
  lsSet(LS_KEYS.rememberSession, remember ? "1" : "0");
  try {
    await setPersistence(fb.auth, sessionStore(remember));
  } catch (err) {
    logDiagnostic("setPersistence", err);
  }
  return signInWithEmailAndPassword(fb.auth, normalizeEmail(email), String(password ?? ""));
}

/**
 * สมัครบัญชีเอง: ถ้า Admin สร้างคำเชิญด้วย username นี้ไว้แล้ว → ผูกและใช้งานได้ทันที
 * ถ้าไม่มีคำเชิญ → ได้โปรไฟล์ pending (ไม่มีสิทธิ์ใด ๆ) รอ Admin อนุมัติ
 */
export async function signUp(email, password, fullName, remember) {
  await initFirebase();
  if (!fb.ready) throw fb.error ?? new Error("firebase-not-configured");
  const { setPersistence, createUserWithEmailAndPassword, updateProfile } = fb.A;
  lsSet(LS_KEYS.rememberSession, remember ? "1" : "0");
  try {
    await setPersistence(fb.auth, sessionStore(remember));
  } catch (err) {
    logDiagnostic("setPersistence", err);
  }
  signupFullName = str(fullName).trim().slice(0, 120);
  let cred;
  try {
    cred = await createUserWithEmailAndPassword(fb.auth, normalizeEmail(email), String(password ?? ""));
  } catch (err) {
    signupFullName = "";
    throw err;
  }
  try { await updateProfile(cred.user, { displayName: signupFullName }); } catch (err) { logDiagnostic("updateProfile", err); }
  return cred;
}

/** เปลี่ยนรหัสผ่านของตัวเอง (ยืนยันรหัสเดิมก่อน) */
export async function changeOwnPassword(currentPassword, newPassword) {
  if (!fb.ready || !fb.auth.currentUser) throw Object.assign(new Error("no user"), { code: "auth/requires-recent-login" });
  const { EmailAuthProvider, reauthenticateWithCredential, updatePassword } = fb.A;
  const user = fb.auth.currentUser;
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, String(currentPassword ?? "")));
  await updatePassword(user, String(newPassword ?? ""));
}

export async function sendReset(email) {
  await initFirebase();
  if (!fb.ready) throw fb.error ?? new Error("firebase-not-configured");
  const target = normalizeEmail(email);
  if (!target) throw Object.assign(new Error("missing email"), { code: "auth/missing-email" });
  return fb.A.sendPasswordResetEmail(fb.auth, target);
}

/**
 * ออกจากระบบ: teardown listeners → signOut → ล้าง Firestore cache ในเครื่อง (ป้องกันข้อมูลค้างบน PC ส่วนกลาง) → รีโหลด
 */
export async function signOutUser({ notice = "", clearCache = true, keepOutbox = false } = {}) {
  const uidBefore = state.user?.uid || fb.auth?.currentUser?.uid;
  authEpoch++;
  if (clearCache && !keepOutbox) outboxClear(uidBefore);
  if (clearCache) clearSessionDraft(uidBefore); // ร่างบนคอมพิวเตอร์ส่วนกลางไม่ค้างหลังออกจากระบบ
  handlers.onTeardown();
  unregisterListener("profile");
  if (notice) ssSet(LOGIN_NOTICE_KEY, notice);
  const willReload = clearCache && fb.ready && !!fb.db;
  if (willReload) reloadPending = true;
  let listenerWillFire = false;
  try {
    if (fb.ready && fb.auth.currentUser) { await fb.A.signOut(fb.auth); listenerWillFire = true; }
  } catch (err) {
    logDiagnostic("signOut", err);
  }
  if (clearCache && fb.ready && fb.db) {
    try {
      await fb.F.terminate(fb.db);
      await fb.F.clearIndexedDbPersistence(fb.db);
    } catch (err) {
      // แท็บอื่นยังเปิดอยู่ → ล้างไม่ได้ (ไม่เป็นไร ข้อมูลยังถูกคุมด้วย Rules)
      logDiagnostic("clearPersistence", err);
    }
    location.reload();
    return;
  }
  // ถ้า signOut สำเร็จ onAuthStateChanged(null) จะเรียก onSignedOut ให้เอง (เลี่ยงการทับข้อความแจ้งเตือน)
  if (!listenerWillFire) handlers.onSignedOut(consumeLoginNotice());
}

export function consumeLoginNotice() {
  let msg = "";
  try { msg = sessionStorage.getItem(LOGIN_NOTICE_KEY) || ""; sessionStorage.removeItem(LOGIN_NOTICE_KEY); } catch { /* ignore */ }
  return msg;
}
export const currentAuthUser = () => (fb.ready ? fb.auth.currentUser : null);
