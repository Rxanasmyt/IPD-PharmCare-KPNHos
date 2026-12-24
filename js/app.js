/* =====================================================================
 * js/app.js — จุดเริ่มต้นแอป (entry module)
 *  - Global error / unhandledrejection handlers + diagnostic buffer
 *  - Service Worker + PWA install prompt
 *  - สถานะออนไลน์/ออฟไลน์ + สถานะซิงค์ + ปุ่ม Resync
 *  - วงจรชีวิต session (Firebase จริง / Demo Mode) + teardown listener ครบถ้วน
 *  - การสลับแท็บ, หน้าเข้าสู่ระบบ, เมนูบัญชี
 * ===================================================================== */

import { fb, isFirebaseConfigured, initFirebase } from "./firebase.js";
import {
  state, on, emit, teardownAllListeners, resetSessionState, logDiagnostic, isDemo,
  lsGet, ssGet, ssSet, LS_KEYS, DEMO_PROFILE, loadDemoStore, clearDemoStore,
  getActivePharmacist, setActivePharmacist, storageWritable } from "./state.js";
import { $, $$, toast, openModal, closeAllModals, confirmDialog, setButtonLoading } from "./ui.js";
import "./ui-motion.js"; // โหมดลื่นสำหรับเครื่องสเปกต่ำ + คลื่นสัมผัสเมื่อแตะ
import "./theme.js"; // โหมดมืดสำหรับเวรดึก
import { escapeHtml, mapFirebaseError, isIos, isStandalone, initials, normalizeEmail, uniq, usernameToEmail, emailToUsername, isUsernameAccount, USERNAME_RE, copyTextWithFeedback } from "./utils.js";
import { initAuth, signIn, sendReset, signOutUser, refreshAuthState, isAdmin, consumeLoginNotice, changeOwnPassword, signUp } from "./auth-rbac.js";
import { subscribeLogs, subscribePendingLogs, subscribeMaster, subscribeUsers, unsubscribeUsers, resyncNow, waitingItems, verifyOutbox, resendOutbox } from "./data-service.js";
import * as QuickLog from "./quick-log.js";
import * as History from "./history-handover.js";
import * as Soap from "./soap-notes.js";
import * as Today from "./today.js";
import { rejectedList, outboxDrop } from "./outbox.js";
import { fieldLines } from "./audit-view.js";
import { startIdleWatch, stopIdleWatch, okToSignOut } from "./idle-logout.js";
import * as Dashboard from "./dashboard.js";
import * as Settings from "./settings-admin.js";
import * as Notify from "./notify.js";
import { bindQuickFind } from "./quick-find.js";
import { ico } from "./icons.js";

const TABS = ["log", "today", "history", "soap", "dashboard", "settings"];
/** แท็บที่ผู้ใช้ปัจจุบันเข้าได้ — "ตั้งค่า & บัญชี" เฉพาะ Admin */
const tabAllowed = (t) => t !== "settings" || isAdmin();
const visibleTabs = () => TABS.filter(tabAllowed);
const modules = { log: QuickLog, today: Today, history: History, soap: Soap, dashboard: Dashboard, settings: Settings };

/* =====================================================================
 * 1) Global error handlers — ไม่ปล่อยให้ UI ค้างเงียบ
 * ===================================================================== */
let lastErrorToastAt = 0;
function reportGlobalError(source, err) {
  const msg = String(err?.message ?? err ?? "");
  if (/ResizeObserver loop|^Script error\.?$/i.test(msg)) return;
  logDiagnostic(source, err);
  console.error(`[${source}]`, err);
  const now = Date.now();
  if (now - lastErrorToastAt > 4000) {
    lastErrorToastAt = now;
    toast(err?.code ? mapFirebaseError(err) : "เกิดข้อผิดพลาดที่ไม่คาดคิด — ระบบยังใช้งานต่อได้ (ดูข้อมูลวินิจฉัยที่แท็บตั้งค่า)", "error");
  }
}
window.addEventListener("error", (e) => reportGlobalError("window.error", e.error ?? e.message));
window.addEventListener("unhandledrejection", (e) => reportGlobalError("unhandledrejection", e.reason));

/* =====================================================================
 * 2) Service Worker + Install prompt
 * ===================================================================== */
let updateRequested = false;
function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || !/^https?:$/.test(location.protocol)) return;
  navigator.serviceWorker.register("./sw.js", { scope: "./" }).then((reg) => {
    if (!reg) return;
    let updateToast = null;
    const promptUpdate = (worker) => {
      updateToast?.remove(); // มีเวอร์ชันใหม่ซ้อนกัน → แสดงแจ้งเตือนอันเดียว (ของเวอร์ชันล่าสุด)
      updateToast = toastAction("มีเวอร์ชันใหม่ของแอป", "อัปเดตเลย", () => { updateRequested = true; worker.postMessage({ type: "SKIP_WAITING" }); });
    };
    if (reg.waiting && navigator.serviceWorker.controller) promptUpdate(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const nw = reg.installing;
      nw?.addEventListener("statechange", () => {
        if (nw.state === "installed" && navigator.serviceWorker.controller) promptUpdate(nw);
      });
    });
    // เครื่องที่เปิดแอปค้างไว้หลายวัน (เช่น คอมฯ บนหอผู้ป่วย) — ตรวจเวอร์ชันใหม่เมื่อกลับมาที่แอป (ห่างกัน ≥ 30 นาที) และทุก 1 ชั่วโมง
    let lastCheck = Date.now();
    const checkUpdate = () => {
      if (!navigator.onLine || Date.now() - lastCheck < 30 * 60 * 1000) return;
      lastCheck = Date.now();
      reg.update().catch(() => { /* ออฟไลน์/เครือข่ายสะดุด — ลองใหม่รอบหน้า */ });
    };
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkUpdate(); });
    setInterval(checkUpdate, 60 * 60 * 1000);
  }).catch((err) => logDiagnostic("sw.register", err));
  let reloading = false, controlled = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // รีโหลดเฉพาะเมื่อผู้ใช้กด "อัปเดตเลย" (ไม่รีโหลดตอนติดตั้ง SW ครั้งแรกที่ clients.claim())
    const first = !controlled;
    controlled = true;
    if (reloading || first) return;
    if (!updateRequested) { toastAction("แอปอัปเดตแล้วจากแท็บอื่น", "โหลดหน้านี้ใหม่", () => location.reload()); return; }
    reloading = true;
    location.reload();
  });
}
function toastAction(message, actionLabel, onAction) {
  const c = document.getElementById("toastContainer");
  if (!c) return;
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `<span class="flex-1">${escapeHtml(message)}</span><button type="button" class="!opacity-100 font-bold underline px-2" data-act>${escapeHtml(actionLabel)}</button><button type="button" aria-label="ปิด" data-x>${ico("x")}</button>`;
  el.querySelector("[data-act]").addEventListener("click", () => { onAction(); el.remove(); });
  el.querySelector("[data-x]").addEventListener("click", () => el.remove());
  c.appendChild(el);
  return el;
}

function setupInstall() {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.install.deferredPrompt = e;
    renderInstallButtons();
  });
  window.addEventListener("appinstalled", () => {
    state.install.deferredPrompt = null;
    state.install.installed = true;
    renderInstallButtons();
    toast("ติดตั้งแอป WardRx เรียบร้อย", "success");
  });
  ["installBtn", "loginInstallBtn"].forEach((id) => $(`#${id}`)?.addEventListener("click", handleInstallClick));
  renderInstallButtons();
}
function renderInstallButtons() {
  const show = !isStandalone() && !state.install.installed;
  ["installBtn", "loginInstallBtn"].forEach((id) => { const b = $(`#${id}`); if (b) b.hidden = !show; });
}
async function handleInstallClick() {
  const p = state.install.deferredPrompt;
  if (p) {
    try {
      p.prompt();
      const choice = await p.userChoice;
      if (choice?.outcome === "accepted") toast("กำลังติดตั้งแอป…", "success");
    } catch (err) { logDiagnostic("install", err); }
    state.install.deferredPrompt = null;
    renderInstallButtons();
    return;
  }
  showInstallGuide();
}
export function showInstallGuide() {
  const ios = isIos();
  openModal({
    title: "📲 ติดตั้ง WardRx บนอุปกรณ์",
    body: `
      <div class="space-y-3 text-sm text-slate-700 leading-relaxed">
        <div class="rounded-xl border ${ios ? "border-brand-200 bg-brand-50" : "border-slate-200"} p-3">
          <p class="font-bold mb-1">iPhone / iPad (Safari)</p>
          <ol class="list-decimal pl-5 space-y-0.5"><li>เปิดหน้านี้ด้วย <b>Safari</b></li><li>แตะปุ่ม <b>แชร์</b> (สี่เหลี่ยมมีลูกศรขึ้น)</li><li>เลือก <b>“เพิ่มไปยังหน้าจอโฮม” (Add to Home Screen)</b> → เพิ่ม</li></ol>
        </div>
        <div class="rounded-xl border border-slate-200 p-3">
          <p class="font-bold mb-1">Android (Chrome)</p>
          <p>เมนู ⋮ → <b>ติดตั้งแอป / Add to Home screen</b></p>
        </div>
        <div class="rounded-xl border border-slate-200 p-3">
          <p class="font-bold mb-1">คอมพิวเตอร์ Windows / macOS (Chrome หรือ Edge)</p>
          <p>คลิกไอคอน <b>ติดตั้ง (⊕)</b> ที่ด้านขวาของแถบที่อยู่ หรือเมนู ⋮ → <b>ติดตั้ง WardRx</b></p>
        </div>
        <p class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">${ico("monitor")} เครื่องส่วนกลาง: ติดตั้งได้ แต่ <b>อย่า</b> ติ๊ก “จดจำการเข้าสู่ระบบ” และออกจากระบบทุกครั้งหลังเลิกเวร</p>
        <p class="text-xs text-slate-500">หมายเหตุ: การติดตั้งต้องเปิดผ่าน HTTPS (หรือ http://localhost)</p>
      </div>`,
  });
}

/* =====================================================================
 * 3) Network + Sync status
 * ===================================================================== */
function setupNetwork() {
  const update = () => {
    const was = state.network.online;
    state.network.online = navigator.onLine;
    emit("network");
    renderSyncStatus();
    if (!was && state.network.online && state.mode === "firebase") {
      toast("กลับมาออนไลน์แล้ว — กำลังซิงค์ข้อมูล", "success");
    } else if (was && !state.network.online) {
      toast("ออฟไลน์ — บันทึกได้ตามปกติ ระบบจะซิงค์ให้อัตโนมัติเมื่อกลับมาออนไลน์", "warn");
    }
  };
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  on("network", renderLoginMeta);
  renderLoginMeta();
}
/** หน้าเข้าสู่ระบบ: สถานะออนไลน์ + เลขเวอร์ชัน */
function renderLoginMeta() {
  const online = navigator.onLine;
  const dot = $("#loginNetDot");
  if (dot) dot.classList.toggle("is-off", !online);
  const txt = $("#loginNetText");
  if (txt) txt.textContent = online ? "ออนไลน์" : "ออฟไลน์";
  const v = Settings.getAppVersion();
  ["#loginVersion", "#loginVersionFoot"].forEach((sel) => { const el = $(sel); if (el) el.textContent = v; });
}
function fmtTime(d) {
  try { return d.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" }); } catch { return ""; }
}
/* แจ้ง “ซิงค์ครบแล้ว” เฉพาะเมื่อรายการต้องรอจริง (บันทึกตอนออฟไลน์ หรือค้างนานเกิน SYNC_WAIT_MS)
 * — บันทึกปกติตอนออนไลน์ขึ้นระบบในเสี้ยววินาที ไม่ต้องแจ้งซ้ำ */
const SYNC_WAIT_MS = 4000;
const syncWatch = { since: 0, peak: 0, offline: false, failed: 0 };
function watchSyncDone() {
  if (isDemo() || state.mode !== "firebase") return;
  const n = state.sync.pendingCount || 0;
  const w = syncWatch;
  if (n > 0) {
    if (!w.since) w.since = Date.now();
    w.peak = Math.max(w.peak, n);
    if (!state.network.online) w.offline = true;
    return;
  }
  if (!w.since || !state.network.online || state.sync.fromCache) return;
  const okN = w.peak - w.failed; // รายการที่ระบบไม่รับมีแจ้งแยกแล้ว ไม่นับว่าขึ้นครบ
  if (okN > 0 && (w.offline || Date.now() - w.since > SYNC_WAIT_MS)) {
    toast(`${w.failed ? "ซิงค์ขึ้นระบบแล้ว" : "ซิงค์ขึ้นระบบครบแล้ว"} — ${okN} รายการที่บันทึกไว้ในเครื่อง`, "success", { duration: 4000 });
    // จุดสถานะเด้งเขียวหนึ่งครั้ง (ใส่ที่ปุ่มสถานะ เพราะ renderSyncStatus เขียน class ของจุดใหม่ทุกครั้ง)
    const box = $("#syncStatus");
    box?.classList.remove("sync-done"); void box?.offsetWidth; box?.classList.add("sync-done");
  }
  Object.assign(w, { since: 0, peak: 0, offline: false, failed: 0 });
}
function renderSyncStatus() {
  const dot = $("#syncDot");
  const text = $("#syncText");
  if (!dot || !text) return;
  let cls = "dot-idle", label = "";
  const s = state.sync;
  if (isDemo()) { cls = "dot-demo"; label = "Demo Mode • ข้อมูลตัวอย่าง"; }
  else if (!state.network.online) { cls = "dot-off"; label = s.pendingCount ? `ออฟไลน์ • รอซิงค์ ${s.pendingCount} รายการ` : "ออฟไลน์ • บันทึกในเครื่องได้"; }
  else if (rejectedList().length) { cls = "dot-off"; label = `ระบบไม่รับ ${rejectedList().length} รายการ • แตะดู`; }
  else if (s.error) { cls = "dot-off"; label = `เชื่อมต่อผิดพลาด: ${mapFirebaseError(s.error).slice(0, 48)}`; }
  else if (s.connecting || !state.logsLoaded) { cls = "dot-warn"; label = "กำลังเชื่อมต่อ…"; }
  else if (s.pendingCount || s.hasPendingWrites) { cls = "dot-warn"; label = `กำลังซิงค์ ${s.pendingCount || ""} รายการ…`.replace("  ", " "); }
  else if (s.fromCache) { cls = "dot-warn"; label = "ใช้ข้อมูลในเครื่อง • กำลังซิงค์"; }
  else { cls = "dot-ok"; label = `ซิงค์แล้ว${s.lastSyncedAt ? " • " + fmtTime(s.lastSyncedAt) : ""}`; }
  dot.className = `dot ${cls}`;
  text.textContent = label;
  const pendingBadge = $("#tabPendingCount");
  if (pendingBadge) {
    const n = state.pendingLogs.length;
    pendingBadge.hidden = !n;
    pendingBadge.textContent = String(n);
    pendingBadge.title = `รอติดตามผล ${n} รายการ`;
  }
}

/* =====================================================================
 * 4) Screens
 * ===================================================================== */
let loginCalmTimer = 0;
function showScreen(name) {
  $("#bootScreen").hidden = name !== "boot";
  $("#loginScreen").hidden = name !== "login";
  // หน้าเข้าสู่ระบบ: แอนิเมชันตกแต่งเล่นช่วงแรกแล้วหยุดนิ่ง (เปิดค้างไว้ เช่น หลังออกจากระบบอัตโนมัติ จะไม่วาดจอซ้ำตลอดเวลา)
  clearTimeout(loginCalmTimer);
  $("#loginScreen").classList.remove("lx-calm");
  if (name === "login") loginCalmTimer = setTimeout(() => $("#loginScreen").classList.add("lx-calm"), 9000);
  $("#pendingScreen").hidden = name !== "pending";
  $("#appShell").hidden = name !== "app";
  document.body.classList.toggle("has-actionbar", name === "app" && state.activeTab === "log");
}

function showLogin(notice = "") {
  state.mode = "login";
  showScreen("login");
  const n = $("#loginNotice");
  n.hidden = !notice;
  n.textContent = notice || "";
  const configured = isFirebaseConfigured();
  $("#configNotice").hidden = configured;
  if (configured && !fb.ready && fb.error) {
    $("#configNotice").hidden = false;
    $("#configNotice").innerHTML = `<p class="font-bold mb-1">${ico("alert")} เชื่อมต่อ Firebase ไม่ได้</p><p>${escapeHtml(mapFirebaseError(fb.error))}</p><p class="mt-1">ลองรีเฟรชเมื่อออนไลน์${demoAllowed() ? " หรือใช้ Demo Mode" : ""}</p>`;
  }
  $("#loginRemember").checked = lsGet(LS_KEYS.rememberSession, "0") === "1";
  renderInstallButtons();
}

function bindLogin() {
  const form = $("#loginForm");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("#loginSubmit");
    if (btn.disabled) return;
    const email = usernameToEmail($("#loginEmail").value); // username → username@โดเมนภายใน
    const password = $("#loginPassword").value;
    if (!isFirebaseConfigured()) { toast("ยังไม่ได้ตั้งค่า firebaseConfig — ใช้ Demo Mode ได้", "warn"); return; }
    if (!email || !password) { toast("กรุณากรอกชื่อผู้ใช้และรหัสผ่าน", "warn"); (email ? $("#loginPassword") : $("#loginEmail")).focus(); return; }
    setButtonLoading(btn, true, "กำลังเข้าสู่ระบบ…");
    try {
      await signIn(email, password, $("#loginRemember").checked);
      $("#loginPassword").value = "";
    } catch (err) {
      logDiagnostic("signIn", err);
      toast(mapFirebaseError(err, "เข้าสู่ระบบไม่สำเร็จ"), "error");
    } finally {
      setButtonLoading(btn, false);
    }
  });
  $("#signupBtn").addEventListener("click", openSignupModal);
  $("#togglePassword").addEventListener("click", () => {
    const i = $("#loginPassword");
    i.type = i.type === "password" ? "text" : "password";
  });
  $("#forgotPasswordBtn").addEventListener("click", async () => {
    const email = usernameToEmail($("#loginEmail").value);
    if (!email) { toast("กรอกชื่อผู้ใช้ในช่องด้านบนก่อน แล้วกด “ลืมรหัสผ่าน?” อีกครั้ง", "warn"); $("#loginEmail").focus(); return; }
    if (isUsernameAccount(email)) {
      toast("บัญชีแบบ Username ไม่มีอีเมลรับลิงก์ — กรุณาแจ้งผู้ดูแลระบบ (Admin) ให้ตั้งรหัสผ่านใหม่ให้", "info", { duration: 6000 });
      return;
    }
    if (!isFirebaseConfigured()) { toast("ยังไม่ได้ตั้งค่า firebaseConfig", "warn"); return; }
    try {
      await sendReset(email);
      toast(`ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่ ${email} แล้ว (ตรวจสอบกล่องจดหมาย/สแปม)`, "success", { duration: 6000 });
    } catch (err) {
      toast(mapFirebaseError(err, "ส่งอีเมลรีเซ็ตรหัสผ่านไม่สำเร็จ"), "error");
    }
  });
  $("#loginDemoBtn").addEventListener("click", () => enterDemo());
  renderDemoEntry();
  $("#pendingSignOut").addEventListener("click", () => signOutUser());
}

/* =====================================================================
 * 5) Session lifecycle
 * ===================================================================== */
let modulesInitialized = false;
/** ฟังก์ชันจาก app.js ที่ส่งให้โมดูลแท็บ (เลี่ยง circular import) */
const appCtx = {
  switchTab: (...a) => switchTab(...a),
  enterPresentation: () => enterPresentation(),
  exitPresentation: () => exitPresentation(),
  pharmacistOptions: () => pharmacistOptions(),
  showInstallGuide: () => showInstallGuide(),
};
function initModulesOnce() {
  if (modulesInitialized) return;
  modulesInitialized = true;
  for (const key of TABS) {
    try { modules[key].init?.(appCtx); } catch (err) { reportGlobalError(`init:${key}`, err); }
  }
  try { Notify.init(); } catch (err) { reportGlobalError("init:notify", err); }
}

/** ล้างทุกอย่างของ session ปัจจุบัน (listener, state, modal, chart, form) */
function teardownSession(opts = {}) {
  stopIdleWatch();
  teardownAllListeners(opts.keepProfile ? ["profile"] : []);
  closeAllModals();
  exitPresentation();
  for (const key of TABS) {
    try { modules[key].onSessionEnd?.(); } catch (err) { logDiagnostic(`sessionEnd:${key}`, err); }
  }
  try { Notify.onSessionEnd(); } catch (err) { logDiagnostic("sessionEnd:notify", err); }
  resetSessionState();
  emit("logs");
  emit("master");
  renderSyncStatus();
}

function startSession() {
  initModulesOnce();
  showScreen("app");
  renderHeader();
  subscribeMaster();
  subscribeLogs();
  subscribePendingLogs();
  if (isAdmin()) subscribeUsers();
  for (const key of TABS) {
    try { modules[key].onSessionStart?.(); } catch (err) { reportGlobalError(`sessionStart:${key}`, err); }
  }
  try { Notify.onSessionStart(); } catch (err) { reportGlobalError("sessionStart:notify", err); }
  const fromHash = location.hash.replace("#", "");
  switchTab(TABS.includes(fromHash) ? fromHash : state.activeTab || "log", { focus: false });
  renderSyncStatus();
  verifyOutbox();
  startIdleWatch();
}

function onProfileChanged(profile, prev) {
  // สิทธิ์ admin เปลี่ยนระหว่างใช้งาน → เปิด/ปิด listener ผู้ใช้
  if (isAdmin() && !state.usersLoaded) subscribeUsers();
  if (!isAdmin() && prev?.role === "admin") unsubscribeUsers();
  renderHeader();
  for (const key of TABS) {
    try { modules[key].onProfileChanged?.(); } catch (err) { logDiagnostic(`profileChanged:${key}`, err); }
  }
  toast("สิทธิ์การใช้งานของคุณถูกปรับปรุงแล้ว", "info");
}

/* ---------- Demo Mode ---------- */
// ใช้งานจริง: ซ่อน Demo ไว้ — เปิดได้เฉพาะลิงก์ที่ต่อท้ายด้วย ?demo (จำไว้ในแท็บนี้)
// หรือเมื่อยังไม่ได้ตั้งค่า Firebase
const DEMO_ACCESS_KEY = "ipd_demo_access_v1";
function demoAllowed() {
  if (new URLSearchParams(location.search).has("demo")) ssSet(DEMO_ACCESS_KEY, "1");
  return ssGet(DEMO_ACCESS_KEY) === "1" || ssGet(LS_KEYS.demoMode) === "1" || !isFirebaseConfigured();
}
function renderDemoEntry() {
  $("#loginDemoBtn").hidden = !demoAllowed();
}
async function enterDemo() {
  if (isDemo()) return;
  if (!demoAllowed()) return;
  if (state.mode === "firebase") {
    const ok = await confirmDialog({
      title: "เข้าสู่ Demo Mode?",
      message: "ระบบจะหยุดการเชื่อมต่อข้อมูลจริงชั่วคราว และแสดงข้อมูลตัวอย่างแทน\nข้อมูลใน Demo จะไม่ถูกบันทึกลงฐานข้อมูลจริง\n(บัญชีของคุณยังคงเข้าสู่ระบบอยู่)",
      confirmText: "เข้าสู่ Demo Mode",
    });
    if (!ok) return;
  }
  teardownSession();
  state.mode = "demo";
  ssSet(LS_KEYS.demoMode, "1");
  loadDemoStore();
  state.user = { uid: DEMO_PROFILE.uid, email: DEMO_PROFILE.email };
  state.profile = { ...DEMO_PROFILE, permissions: { ...DEMO_PROFILE.permissions } };
  document.body.classList.add("is-demo");
  startSession();
  toast("เข้าสู่ Demo Mode — ข้อมูลตัวอย่างเท่านั้น", "warn");
}
async function exitDemo() {
  if (!isDemo()) return;
  teardownSession();
  clearDemoStore();
  ssSet(LS_KEYS.demoMode, null);
  document.body.classList.remove("is-demo");
  state.mode = "login";
  renderHeader();
  if (fb.ready) {
    showScreen("boot");
    try { await fb.auth.authStateReady?.(); } catch { /* ignore */ }
    refreshAuthState();
  } else {
    showLogin();
  }
  toast("ออกจาก Demo Mode แล้ว", "info");
}

/* =====================================================================
 * 6) Header, account, tabs
 * ===================================================================== */
function renderHeader() {
  const demo = isDemo();
  $("#demoBanner").hidden = !demo;
  $("#demoBadge").hidden = !demo;
  const toggle = $("#demoToggle");
  toggle.setAttribute("aria-pressed", String(demo));
  $("#demoToggleText").textContent = demo ? "ออกจาก Demo" : "Demo";
  toggle.title = demo ? "ออกจาก Demo Mode" : "เข้าสู่ Demo Mode (ข้อมูลตัวอย่าง)";
  toggle.hidden = !(demo || demoAllowed());
  // แท็บ "ตั้งค่า & บัญชี" แสดงเฉพาะ Admin — ผู้ใช้ทั่วไปเปลี่ยนรหัสผ่าน/ออกจากระบบได้ที่ปุ่มบัญชีมุมขวาบน
  const setBtn = $("#tabbtn-settings");
  if (setBtn) setBtn.hidden = !isAdmin();
  if (!isAdmin() && state.activeTab === "settings" && state.mode !== "login") switchTab("log", { focus: false });
  $("#accountInitials").textContent = initials(state.profile?.fullName || emailToUsername(state.user?.email) || "?");
  renderPharmacistSwitcher();
  renderSyncStatus();
}
/** ตัวเลือกเภสัชกรที่ใช้งาน (localStorage) — ใช้เติมชื่อในฟอร์มอัตโนมัติ */
export function pharmacistOptions() {
  return uniq([state.profile?.fullName, ...state.masterData.pharmacists, getActivePharmacist()]);
}
function renderPharmacistSwitcher() {
  const sel = $("#headerPharmacist");
  if (!sel) return;
  const current = getActivePharmacist();
  sel.innerHTML = pharmacistOptions().map((n) => `<option value="${escapeHtml(n)}" ${n === current ? "selected" : ""}>${escapeHtml(n)}</option>`).join("");
}

function openAccountModal() {
  const p = state.profile ?? {};
  const opts = pharmacistOptions();
  const current = getActivePharmacist();
  const remember = lsGet(LS_KEYS.rememberSession, "0") === "1";
  const m = openModal({
    title: "บัญชีผู้ใช้",
    size: "narrow",
    body: `
      <div class="space-y-4">
        <div class="flex items-center gap-3">
          <div class="w-12 h-12 rounded-full bg-brand-100 text-brand-800 font-bold flex items-center justify-center">${escapeHtml(initials(p.fullName || p.email))}</div>
          <div class="min-w-0">
            <p class="font-bold truncate">${escapeHtml(p.fullName || "-")}</p>
            <p class="text-xs text-slate-500 break-all">${ico("user")} ${escapeHtml(emailToUsername(p.email || state.user?.email || ""))}</p>
            <p class="mt-1 flex gap-1 flex-wrap"><span class="badge ${p.role === "admin" ? "badge-accepted" : "badge-sev1"}">${p.role === "admin" ? "Admin" : "Pharmacist"}</span>${isDemo() ? `<span class="badge badge-demo">DEMO</span>` : ""}</p>
          </div>
        </div>
        <div>
          <label class="field-label" for="acctPharmacist">เภสัชกรที่กำลังใช้งานบนอุปกรณ์นี้</label>
          <select id="acctPharmacist" class="field">${opts.map((n) => `<option value="${escapeHtml(n)}" ${n === current ? "selected" : ""}>${escapeHtml(n)}</option>`).join("")}</select>
          <p class="section-hint mt-1">ใช้เติมชื่อในแบบบันทึกอัตโนมัติ (จดจำใน localStorage ของเครื่องนี้)</p>
        </div>
        <section class="acct-me rounded-xl border border-slate-200 p-3" aria-labelledby="acctMeTitle">
          <h3 id="acctMeTitle" class="text-sm font-bold mb-2">${ico("user")} โปรไฟล์ & การแจ้งเตือน</h3>
          <div id="acctMe"></div>
        </section>
        <div class="rounded-xl ${remember ? "bg-brand-50 border-brand-200" : "bg-amber-50 border-amber-200"} border p-3 text-xs leading-relaxed">
          ${ico(remember ? "lock" : "monitor")} ${remember ? "อุปกรณ์นี้ <b>จดจำการเข้าสู่ระบบ</b> — หากเป็นเครื่องส่วนกลาง กรุณาออกจากระบบหลังเลิกเวร" : "เซสชันนี้จำเฉพาะแท็บนี้ — ปิดเบราว์เซอร์แล้วต้องเข้าสู่ระบบใหม่ และควรกดออกจากระบบหลังเลิกเวร"}
        </div>
        <button type="button" class="btn btn-ghost w-full" data-act="password">${ico("lock")} เปลี่ยนรหัสผ่าน</button>
        <button type="button" class="btn btn-ghost w-full" data-act="install">${ico("phone")} วิธีติดตั้งแอปบนอุปกรณ์</button>
        <a href="./manual.html" target="_blank" rel="noopener" class="btn btn-ghost w-full">${ico("book")} คู่มือการใช้งาน</a>
      </div>`,
    footer: `<button type="button" class="btn btn-danger w-full sm:w-auto" data-act="signout">${isDemo() ? "ออกจาก Demo Mode" : "ออกจากระบบ"}</button>`,
  });
  // แก้ชื่อที่แสดง / เปิดแจ้งเตือนเคสค้าง (ผู้ใช้ทั่วไปเข้าแท็บตั้งค่าไม่ได้ จึงอยู่ที่นี่)
  try { Settings.renderMeInto(m.body.querySelector("#acctMe"), "acct"); } catch (err) { logDiagnostic("acctMe", err); }
  m.body.querySelector("#acctPharmacist").addEventListener("change", (e) => {
    setActivePharmacist(e.target.value);
    renderPharmacistSwitcher();
    toast(`เภสัชกรที่ใช้งาน: ${e.target.value}`, "success");
  });
  m.body.querySelector('[data-act="install"]').addEventListener("click", () => { m.close(); showInstallGuide(); });
  m.body.querySelector('[data-act="password"]').addEventListener("click", () => { m.close(); openChangePasswordModal(); });
  m.footer.querySelector('[data-act="signout"]').addEventListener("click", async () => {
    m.close();
    if (isDemo()) return exitDemo();
    const ok = await confirmDialog({ title: "ออกจากระบบ?", message: "ระบบจะล้างข้อมูลที่ cache ในเครื่องนี้ด้วย\nรายการที่ยังรอซิงค์อาจสูญหายหากออกขณะออฟไลน์", confirmText: "ออกจากระบบ", danger: true });
    if (!ok) return;
    if (!(await okToSignOut())) return;
    signOutUser();
  });
}

function openSignupModal() {
  if (!isFirebaseConfigured()) { toast("ยังไม่ได้ตั้งค่า firebaseConfig — ใช้ Demo Mode ได้", "warn"); return; }
  const m = openModal({
    title: "🆕 สมัครบัญชีเภสัชกร",
    size: "narrow",
    guardDirty: true,
    body: `
      <form id="suForm" class="space-y-3" novalidate>
        <div>
          <label class="field-label" for="suUser">ชื่อผู้ใช้ (Username)<span class="req">*</span></label>
          <input id="suUser" type="text" class="field" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="40" placeholder="เช่น somchai" />
          <p class="section-hint mt-1">ใช้ a-z, 0-9, . _ - ยาว 2–40 ตัว (ถ้าผู้ดูแลระบบแจ้งชื่อผู้ใช้ไว้ให้ ใช้ชื่อนั้น)</p>
        </div>
        <div><label class="field-label" for="suName">ชื่อ-สกุล<span class="req">*</span></label><input id="suName" type="text" class="field" autocomplete="name" maxlength="120" placeholder="เช่น ภก.สมชาย ใจดี" /></div>
        <div><label class="field-label" for="suPass">รหัสผ่าน (อย่างน้อย 6 ตัวอักษร)<span class="req">*</span></label><input id="suPass" type="password" class="field" autocomplete="new-password" /></div>
        <div><label class="field-label" for="suConfirm">ยืนยันรหัสผ่าน<span class="req">*</span></label><input id="suConfirm" type="password" class="field" autocomplete="new-password" /></div>
        <p class="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-600 leading-relaxed">หลังสมัคร ถ้าผู้ดูแลระบบเพิ่มชื่อผู้ใช้นี้ไว้แล้วจะใช้งานได้ทันที ถ้ายังไม่ได้เพิ่ม ต้องรอผู้ดูแลระบบอนุมัติก่อน</p>
      </form>`,
    footer: `<button type="button" class="btn btn-ghost" data-close>ยกเลิก</button><button type="button" class="btn btn-primary" id="suSave">สมัครบัญชี</button>`,
  });
  const q = (id) => m.body.querySelector(id);
  q("#suUser").value = $("#loginEmail").value.trim().toLowerCase().split("@")[0];
  const save = async () => {
    const btn = m.footer.querySelector("#suSave");
    if (btn.disabled) return;
    const username = q("#suUser").value.trim().toLowerCase();
    const fullName = q("#suName").value.trim();
    const pass = q("#suPass").value;
    if (!USERNAME_RE.test(username)) { toast("ชื่อผู้ใช้ใช้ได้เฉพาะ a-z, 0-9, . _ - (2–40 ตัว ขึ้นต้นด้วยตัวอักษร/ตัวเลข)", "warn"); q("#suUser").focus(); return; }
    if (!fullName) { toast("กรุณากรอกชื่อ-สกุล", "warn"); q("#suName").focus(); return; }
    if (pass.length < 6) { toast("รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร", "warn"); q("#suPass").focus(); return; }
    if (pass !== q("#suConfirm").value) { toast("ยืนยันรหัสผ่านไม่ตรงกัน", "warn"); q("#suConfirm").focus(); return; }
    setButtonLoading(btn, true, "กำลังสมัคร…");
    try {
      await signUp(usernameToEmail(username), pass, fullName, $("#loginRemember").checked);
      m.close();
      toast("สมัครบัญชีเรียบร้อย", "success");
    } catch (err) {
      logDiagnostic("signUp", err);
      toast(mapFirebaseError(err, "สมัครบัญชีไม่สำเร็จ"), "error", { duration: 6000 });
    } finally {
      setButtonLoading(btn, false);
    }
  };
  m.footer.querySelector("#suSave").addEventListener("click", save);
  q("#suForm").addEventListener("submit", (e) => { e.preventDefault(); save(); });
}

function openChangePasswordModal() {
  const m = openModal({
    title: "🔒 เปลี่ยนรหัสผ่าน",
    size: "narrow",
    body: `
      <form id="pwForm" class="space-y-3" novalidate>
        <input type="text" name="username" autocomplete="username" value="${escapeHtml(state.user?.email ?? "")}" hidden />
        <div><label class="field-label" for="pwCurrent">รหัสผ่านปัจจุบัน</label><input id="pwCurrent" type="password" class="field" autocomplete="current-password" /></div>
        <div><label class="field-label" for="pwNew">รหัสผ่านใหม่ (อย่างน้อย 6 ตัวอักษร)</label><input id="pwNew" type="password" class="field" autocomplete="new-password" minlength="6" /></div>
        <div><label class="field-label" for="pwConfirm">ยืนยันรหัสผ่านใหม่</label><input id="pwConfirm" type="password" class="field" autocomplete="new-password" /></div>
      </form>`,
    footer: `<button type="button" class="btn btn-ghost" data-close>ยกเลิก</button><button type="button" class="btn btn-primary" id="pwSave">บันทึกรหัสผ่านใหม่</button>`,
  });
  const save = async () => {
    const btn = m.footer.querySelector("#pwSave");
    if (btn.disabled) return;
    const cur = m.body.querySelector("#pwCurrent").value;
    const next = m.body.querySelector("#pwNew").value;
    const confirm = m.body.querySelector("#pwConfirm").value;
    if (!cur || !next) { toast("กรุณากรอกรหัสผ่านให้ครบ", "warn"); return; }
    if (next.length < 6) { toast("รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร", "warn"); return; }
    if (next !== confirm) { toast("ยืนยันรหัสผ่านใหม่ไม่ตรงกัน", "warn"); return; }
    if (isDemo()) { toast("(Demo) จำลองการเปลี่ยนรหัสผ่านสำเร็จ", "info"); m.close(); return; }
    setButtonLoading(btn, true);
    try {
      await changeOwnPassword(cur, next);
      toast("เปลี่ยนรหัสผ่านเรียบร้อย", "success");
      m.close();
    } catch (err) {
      const badCurrent = ["auth/invalid-credential", "auth/wrong-password"].includes(err?.code);
      toast(badCurrent ? "รหัสผ่านปัจจุบันไม่ถูกต้อง" : mapFirebaseError(err, "เปลี่ยนรหัสผ่านไม่สำเร็จ"), "error");
    } finally {
      setButtonLoading(btn, false);
    }
  };
  m.footer.querySelector("#pwSave").addEventListener("click", save);
  m.body.querySelector("#pwForm").addEventListener("submit", (e) => { e.preventDefault(); save(); });
}

export function switchTab(tab, { focus = true } = {}) {
  if (!TABS.includes(tab) || !tabAllowed(tab)) tab = "log";
  const prev = state.activeTab;
  state.activeTab = tab;
  // ทิศทางการเลื่อนหน้าแท็บ: ไปแท็บขวา = เลื่อนเข้าจากขวา / ไปแท็บซ้าย = เลื่อนเข้าจากซ้าย
  if (prev && prev !== tab) document.documentElement.dataset.tabDir = TABS.indexOf(tab) > TABS.indexOf(prev) ? "fwd" : "back";
  for (const t of TABS) {
    const btn = $(`#tabbtn-${t}`);
    const panel = $(`#tab-${t}`);
    const active = t === tab;
    btn?.setAttribute("aria-selected", String(active));
    btn?.setAttribute("tabindex", active ? "0" : "-1");
    if (panel) panel.hidden = !active;
  }
  document.body.classList.toggle("has-actionbar", tab === "log");
  if (location.hash.replace("#", "") !== tab) history.replaceState(history.state, "", `#${tab}`); // คงเครื่องหมายชั้นกันปุ่มย้อนกลับไว้
  try { modules[tab].onShow?.(); } catch (err) { reportGlobalError(`show:${tab}`, err); }
  if (focus && prev !== tab) window.scrollTo({ top: 0, behavior: "auto" });
  toTopUpdate?.();
  // ปุ่มที่กดอยู่ในหน้าเดิม (เช่น "ดูทั้งหมด →") ถูกซ่อนไปพร้อมหน้า → โฟกัสหลุด: ย้ายไปต้นเนื้อหาของแท็บใหม่
  const ae = document.activeElement;
  if (prev !== tab && (!ae || ae === document.body || ae.closest(".tab-panel[hidden]"))) {
    try { $("#mainContent")?.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
  moveTabInk();
}

/* ---------- ปุ่มกลับขึ้นด้านบน (รายการยาว ๆ เช่น ประวัติ / SOAP) ---------- */
let toTopUpdate = null;
function setupToTop() {
  if ($("#toTopBtn")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "toTopBtn";
  btn.className = "to-top no-print no-present";
  btn.setAttribute("aria-label", "กลับขึ้นด้านบน");
  btn.title = "กลับขึ้นด้านบน";
  btn.innerHTML = `<span aria-hidden="true">↑</span>`;
  btn.hidden = true;
  document.body.appendChild(btn);
  let ticking = false;
  const update = () => {
    ticking = false;
    // ไม่แสดงที่แท็บบันทึก (มีแถบบันทึกเคสอยู่แล้ว) และแสดงเมื่อเลื่อนลงเกิน ~1.5 หน้าจอ
    const show = state.mode !== "login" && state.activeTab !== "log" && window.scrollY > window.innerHeight * 1.5;
    if (btn.hidden === !show) return;
    btn.hidden = !show;
  };
  window.addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  btn.addEventListener("click", () => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    try { $("#mainContent")?.focus({ preventScroll: true }); } catch { /* ignore */ }
    btn.hidden = true;
  });
  toTopUpdate = update;
}

/* ---------- แถบไฮไลต์แท็บที่เลือก: เลื่อนไหลจากแท็บเดิมไปแท็บใหม่ ---------- */
function moveTabInk({ instant = false } = {}) {
  const nav = $("#tabNav");
  const btn = $(`#tabbtn-${state.activeTab}`);
  if (!nav || !btn) return;
  let ink = nav.querySelector(".tab-ink");
  if (!ink) {
    ink = document.createElement("span");
    ink.className = "tab-ink";
    ink.setAttribute("aria-hidden", "true");
    nav.prepend(ink);
    nav.classList.add("has-ink");
    instant = true;
    // ขนาดปุ่มเปลี่ยนเมื่อหมุนจอ/ฟอนต์โหลดเสร็จ → วางตำแหน่งใหม่แบบไม่เคลื่อนไหว
    if ("ResizeObserver" in window) new ResizeObserver(() => moveTabInk({ instant: true })).observe(nav);
    document.fonts?.ready?.then(() => moveTabInk({ instant: true }));
  }
  if (!btn.offsetWidth) return; // ยังไม่แสดงผล (เช่น หน้าเข้าสู่ระบบ)
  ink.classList.toggle("no-anim", instant);
  ink.style.setProperty("--ink-x", `${btn.offsetLeft}px`);
  ink.style.setProperty("--ink-y", `${btn.offsetTop}px`);
  ink.style.setProperty("--ink-w", `${btn.offsetWidth}px`);
  ink.style.setProperty("--ink-h", `${btn.offsetHeight}px`);
  if (!instant) { ink.classList.remove("ink-pulse"); void ink.offsetWidth; ink.classList.add("ink-pulse"); }
}

/* ---------- Presentation mode ---------- */
export function enterPresentation() {
  document.body.classList.add("presentation-mode");
  try { document.documentElement.requestFullscreen?.().catch(() => {}); } catch { /* ignore */ }
  window.dispatchEvent(new Event("resize"));
}
export function exitPresentation() {
  if (!document.body.classList.contains("presentation-mode")) return;
  document.body.classList.remove("presentation-mode");
  try { if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); } catch { /* ignore */ }
  window.dispatchEvent(new Event("resize"));
}

function bindShell() {
  $("#tabNav").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-tab]");
    if (btn) switchTab(btn.dataset.tab);
  });
  $("#tabNav").addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
    const tabs = visibleTabs();
    const i = Math.max(0, tabs.indexOf(state.activeTab));
    const next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    switchTab(next);
    $(`#tabbtn-${next}`)?.focus();
  });
  $("#demoToggle").addEventListener("click", () => (isDemo() ? exitDemo() : enterDemo()));
  $("#accountBtn").addEventListener("click", openAccountModal);
  $("#headerPharmacist").addEventListener("change", (e) => {
    setActivePharmacist(e.target.value);
    toast(`เภสัชกรที่ใช้งาน: ${e.target.value}`, "success");
  });
  $("#syncStatus").addEventListener("click", () => showSyncDetails());
  bindQuickFind(appCtx, $("#quickFindBtn"));
  $("#resyncBtn").addEventListener("click", async () => {
    const btn = $("#resyncBtn");
    if (btn.disabled) return;
    btn.disabled = true;
    btn.classList.add("animate-spin");
    try {
      await resyncNow(() => {
        subscribeMaster();
        subscribeLogs();
        subscribePendingLogs();
        if (isAdmin()) subscribeUsers();
        for (const key of TABS) modules[key].onResync?.();
      });
      toast(state.network.online ? "รีเฟรชและซิงค์ข้อมูลใหม่แล้ว" : "ยังออฟไลน์ — จะซิงค์อัตโนมัติเมื่อกลับมาออนไลน์", state.network.online ? "success" : "warn");
    } finally {
      setTimeout(() => { btn.disabled = false; btn.classList.remove("animate-spin"); }, 600);
    }
  });
  $("#exitPresentBtn").addEventListener("click", exitPresentation);
  setupToTop();
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") exitPresentation(); });
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) exitPresentation(); });
  window.addEventListener("hashchange", () => {
    const t = location.hash.replace("#", "");
    if (TABS.includes(t) && t !== state.activeTab && state.mode !== "login") switchTab(t);
  });
}

/** หน้าต่างสถานะซิงค์: อัปเดตสดระหว่างเปิด — รายการที่ขึ้นระบบแล้วหายไปจากรายการเอง */
function showSyncDetails() {
  const view = () => {
    const s = state.sync, net = state.network.online, wait = isDemo() ? [] : waitingItems(), bad = isDemo() ? [] : rejectedList();
    const k = isDemo() ? "demo" : bad.length ? "bad" : s.error ? "err" : wait.length ? (net ? "busy" : "off") : net ? "ok" : "off";
    const [icon, head, sub] = {
      demo: ["flask", "Demo Mode", "ข้อมูลตัวอย่าง ไม่บันทึกลงฐานข้อมูลจริง"],
      err: ["alert", "เชื่อมต่อผิดพลาด", s.error ? mapFirebaseError(s.error) : ""],
      bad: ["alert", `ระบบไม่รับ ${bad.length} รายการ`, "ข้อความยังอยู่ในเครื่องนี้ ส่งใหม่หรือคัดลอกไปบันทึกเอง"],
      busy: ["refresh", `กำลังส่งขึ้นระบบ ${wait.length} รายการ`, "เปิดหน้านี้ทิ้งไว้จนครบ ถ้าค้างนานให้ตรวจอินเทอร์เน็ต"],
      off: ["hourglass", wait.length ? `รอซิงค์ ${wait.length} รายการ` : "ออฟไลน์", wait.length ? "เก็บไว้ในเครื่องนี้แล้ว จะส่งขึ้นระบบเองเมื่อมีอินเทอร์เน็ต" : "บันทึกได้ตามปกติ ไม่มีรายการค้างในเครื่อง"],
      ok: ["check", "ข้อมูลขึ้นระบบครบแล้ว", s.lastSyncedAt ? `ล่าสุด ${s.lastSyncedAt.toLocaleString("th-TH")}` : ""],
    }[k];
    return `<div class="sy-hero" data-k="${k}"><span class="sy-ring">${ico(icon)}</span><div class="min-w-0"><p class="sy-h">${escapeHtml(head)}</p><p class="sy-s">${escapeHtml(sub)}</p></div></div>
    ${bad.map((x) => `<article class="sy-bad" data-k="${escapeHtml(x.k)}">
      <p class="sy-bad-h"><b>AN ${escapeHtml(x.an || "—")}</b><span>${escapeHtml(x.label)} • ${escapeHtml(new Date(x.at).toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" }))}</span></p>
      <p class="sy-bad-r">${escapeHtml(x.reason || "ระบบไม่รับรายการนี้")}</p>
      <p class="sy-bad-t">${escapeHtml(fieldLines(x.data).join("\n"))}</p>
      <div class="sy-acts">${x.act === "create" ? `<button type="button" class="btn btn-primary" data-ob="send">${ico("refresh")} ส่งอีกครั้ง</button>` : ""}<button type="button" class="btn btn-ghost" data-ob="copy">${ico("copy")} คัดลอก</button><button type="button" class="btn btn-ghost" data-ob="drop">${ico("trash")} ทิ้ง</button></div></article>`).join("")}
    ${wait.length ? `<ul class="sy-list" aria-label="รายการที่ยังไม่ขึ้นระบบ">${wait.slice(0, 50).map((w) => `<li><b>${w.an ? `AN ${escapeHtml(w.an)}` : "ข้อมูลระบบ"}</b><span>${escapeHtml(w.label)}</span></li>`).join("")}</ul>
    ${wait.length > 50 ? `<p class="section-hint">และอีก ${wait.length - 50} รายการ</p>` : ""}
    <p class="sy-warn">${ico("alert")} อย่าออกจากระบบหรือล้างข้อมูลเบราว์เซอร์ก่อนรายการนี้หมด</p>` : ""}
    <dl class="sy-dl">
      <dt>เครือข่าย</dt><dd>${net ? `<i class="net-dot is-on"></i>ออนไลน์` : `<i class="net-dot"></i>ออฟไลน์`}</dd>
      <dt>ข้อมูลที่เห็นอยู่</dt><dd>${isDemo() ? "ข้อมูลตัวอย่าง" : s.fromCache ? "จากในเครื่อง" : "จากเซิร์ฟเวอร์"}</dd>
      <dt>เก็บในเครื่อง</dt><dd>${isDemo() ? "-" : fb.cacheMode === "persistent" ? "ได้ (ปิดแอปแล้วไม่หาย)" : fb.cacheMode === "memory" ? "ไม่ได้ (ปิดหน้าแล้วหาย)" : "-"}</dd>
    </dl>`;
  };
  let last = view();
  const m = openModal({
    title: "สถานะการเชื่อมต่อ & ซิงค์",
    size: "narrow",
    body: last,
    onClose: () => offs.forEach((f) => f()),
  });
  const draw = () => { const h = view(); if (h !== last) { last = h; m.body.innerHTML = h; } };
  const offs = ["sync", "network", "logs", "soap", "outbox"].map((k) => on(k, draw));
  m.body.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-ob]"), x = btn && rejectedList().find((r) => r.k === btn.closest("[data-k]").dataset.k);
    if (!x || btn.disabled) return;
    if (btn.dataset.ob === "copy") { copyTextWithFeedback(fieldLines(x.data).join("\n"), btn, toast, "คัดลอกข้อความแล้ว"); return; }
    if (btn.dataset.ob === "drop") {
      if (await confirmDialog({ title: "ทิ้งรายการนี้?", message: `AN ${x.an || "—"} • ${x.label}\nข้อความนี้ไม่มีในระบบ ทิ้งแล้วเรียกคืนไม่ได้`, confirmText: "ทิ้ง", danger: true })) outboxDrop(x.k);
      return;
    }
    setButtonLoading(btn, true, "กำลังส่ง…");
    try {
      const res = await resendOutbox(x);
      toast(res.status === "local" ? "เก็บในเครื่องแล้ว (รอซิงค์)" : `ส่ง AN ${x.an} ขึ้นระบบแล้ว`, res.status === "local" ? "warn" : "success");
    } catch (err) { setButtonLoading(btn, false); toast(mapFirebaseError(err, "ส่งไม่สำเร็จ"), "error"); }
  });
}

/* =====================================================================
 * 7) Boot
 * ===================================================================== */
async function boot() {
  bindShell();
  bindLogin();
  setupNetwork();
  setupInstall();
  registerServiceWorker();
  on("sync", renderSyncStatus);
  on("sync", watchSyncDone);
  on("network", watchSyncDone);
  on("logs", renderSyncStatus);
  on("pending-logs", renderSyncStatus);
  on("master", () => { if (state.mode === "firebase" || isDemo()) renderPharmacistSwitcher(); });
  on("profile", () => { if (state.mode === "firebase" || isDemo()) renderHeader(); });
  on("write-error", ({ label, an, err, kept, counted }) => {
    if (counted) syncWatch.failed++;
    if (kept) toast(`ระบบไม่รับ “${label}”${an ? ` AN ${an}` : ""} — เก็บข้อความไว้ให้แล้ว`, "error", { duration: 12000, action: { label: "ดูรายการ", run: () => showSyncDetails() } });
    else toast(`${label}ไม่สำเร็จ: ${mapFirebaseError(err)}`, "error");
  });
  on("outbox", renderSyncStatus);
  on("network", () => { verifyOutbox(); });
  on("listener-error", ({ key, err }) => {
    if (key === "users" && !isAdmin()) return;
    toast(`โหลดข้อมูลไม่สำเร็จ: ${mapFirebaseError(err)}`, "error");
  });

  if (ssGet(LS_KEYS.demoMode) === "1") {
    // กลับเข้า Demo หลังรีเฟรช (sessionStorage เฉพาะแท็บนี้)
    initFirebase().catch(() => {});
    state.mode = "login";
    await enterDemo();
    if (isFirebaseConfigured()) initAuth(authHandlers).catch((err) => logDiagnostic("initAuth", err));
    return;
  }
  if (!isFirebaseConfigured()) {
    showLogin(consumeLoginNotice());
    return;
  }
  const ok = await initAuth(authHandlers);
  if (!ok) showLogin(consumeLoginNotice());
}

const authHandlers = {
  onTeardown: (opts) => teardownSession(opts),
  onSignedOut: (notice) => { if (!isDemo()) showLogin(notice); },
  onPending: (user) => {
    state.mode = "login";
    $("#pendingEmail").textContent = emailToUsername(user?.email ?? "");
    showScreen("pending");
  },
  onReady: () => {
    state.mode = "firebase";
    startSession();
    toast(`ยินดีต้อนรับ ${state.profile?.fullName ?? ""}`, "success");
    // เก็บลงเครื่องไม่ได้ = บันทึกตอนออฟไลน์จะหายเมื่อปิดหน้า → ต้องบอกให้รู้ก่อนเริ่มงาน
    if (!storageWritable()) toast("เบราว์เซอร์นี้เก็บข้อมูลในเครื่องไม่ได้ (โหมดส่วนตัวหรือพื้นที่เต็ม) — ใช้งานได้ตามปกติเมื่อออนไลน์ แต่อย่าปิดหรือรีเฟรชหน้านี้ก่อนขึ้นว่าซิงค์แล้ว", "warn", { duration: 12000 });
  },
  onProfileChanged,
};

boot().catch((err) => {
  reportGlobalError("boot", err);
  showLogin("เริ่มระบบไม่สำเร็จ กรุณารีเฟรชหน้า");
});
