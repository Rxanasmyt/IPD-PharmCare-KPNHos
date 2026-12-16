/* =====================================================================
 * js/notify.js — แจ้งเตือนเคสค้างติดตาม (Pending) บนมือถือ/คอมพิวเตอร์
 *  - ตัวเลขบนไอคอนแอป (App Badge) = จำนวนเคส Pending ในหอผู้ป่วยที่มีสิทธิ์ (แอปที่ติดตั้งแล้ว)
 *  - การแจ้งเตือนของระบบ (Notification) เมื่อมีเคส Pending ค้างเกิน 24 ชั่วโมง
 *    ตรวจตอนเข้าสู่ระบบ, ตอนกลับมาเปิดแอป และทุก 30 นาทีระหว่างที่แอปเปิดอยู่ (รวมถึงเมื่อย่อแอปไว้)
 *    แจ้งซ้ำไม่เกินทุก 4 ชั่วโมง เว้นแต่มีเคสค้างเพิ่มขึ้น
 *  - ไม่มีเซิร์ฟเวอร์ Push: เมื่อปิดแอปสนิท ระบบจะแจ้งอีกครั้งเมื่อเปิดแอปครั้งถัดไป
 *  - เปิด/ปิดได้ที่ ตั้งค่า → โปรไฟล์ของฉัน (จำแยกตามผู้ใช้ในเครื่องนี้)
 * ===================================================================== */

import { PENDING_OVERDUE_HOURS } from "./constants.js";
import { state, on, lsGet, lsSet, isDemo } from "./state.js";
import { isWardAllowed } from "./auth-rbac.js";

const CHECK_EVERY = 30 * 60 * 1000;
const RENOTIFY_AFTER = 4 * 60 * 60 * 1000;
const OVERDUE_H = PENDING_OVERDUE_HOURS[0];
let timer = 0;
let active = false;
let loaded = false; // ได้ข้อมูลเคส Pending ชุดแรกของ session แล้ว
const key = () => `wardrx_notify_v1:${state.user?.uid ?? "anon"}`;

export const notifySupported = () => typeof window !== "undefined" && "Notification" in window;
export const badgeSupported = () => typeof navigator !== "undefined" && "setAppBadge" in navigator;
function prefs() {
  try { const v = JSON.parse(lsGet(key(), "null")); if (v && typeof v === "object") return v; } catch { /* ค่าเสีย → ค่าเริ่มต้น */ }
  return { on: false, lastAt: 0, lastCount: 0 };
}
function savePrefs(p) { lsSet(key(), JSON.stringify(p)); }
export function isNotifyOn() { return !!prefs().on && notifySupported() && Notification.permission === "granted"; }
export function notifyPermission() { return notifySupported() ? Notification.permission : "unsupported"; }

/** เคส Pending ที่ผู้ใช้เห็น (ตามสิทธิ์หอผู้ป่วย) + ที่ค้างเกิน 24 ชม. */
export function pendingSummary(now = Date.now()) {
  const list = (state.pendingLogs ?? []).filter((l) => l.outcomeStatus === "Pending" && isWardAllowed(l.ward));
  const overdue = list.filter((l) => !l._pending && now - (l._createdMs ?? now) > OVERDUE_H * 3600000);
  const mine = overdue.filter((l) => l.recordedByUid && l.recordedByUid === state.user?.uid);
  return { total: list.length, overdue: overdue.length, mine: mine.length, oldest: overdue.reduce((a, l) => Math.min(a, l._createdMs ?? now), now) };
}

function updateBadge() {
  if (!badgeSupported()) return;
  try {
    const n = active && prefs().on ? pendingSummary().total : 0;
    (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
  } catch { /* ไม่รองรับ */ }
}

async function showNotice(title, body) {
  const opts = { body, tag: "wardrx-pending", renotify: true, icon: "./icons/icon-192.png", badge: "./icons/icon-192.png", data: { url: "./#today" } };
  try {
    const reg = await navigator.serviceWorker?.getRegistration?.();
    if (reg?.showNotification) { await reg.showNotification(title, opts); return true; }
  } catch { /* ใช้ Notification ตรง ๆ */ }
  try { new Notification(title, opts); return true; } catch { return false; }
}

/** ตรวจแล้วแจ้งเตือนถ้ามีเคสค้างเกิน 24 ชม. (force = ทดสอบจากปุ่มในตั้งค่า) */
export async function checkNow({ force = false } = {}) {
  if (!active || !isNotifyOn() || (!loaded && !force)) return false;
  const s = pendingSummary();
  const p = prefs();
  if (!force) {
    if (!s.overdue) { if (p.lastCount) savePrefs({ ...p, lastCount: 0 }); return false; }
    if (Date.now() - (p.lastAt || 0) < RENOTIFY_AFTER && s.overdue <= (p.lastCount || 0)) return false;
  }
  const hours = s.overdue ? Math.floor((Date.now() - s.oldest) / 3600000) : 0;
  const ok = await showNotice(
    s.overdue ? `⏳ มีเคสรอติดตามค้างเกิน ${OVERDUE_H} ชม. ${s.overdue} เคส` : "🔔 การแจ้งเตือนพร้อมใช้งาน",
    s.overdue
      ? `${s.mine ? `เป็นเคสของคุณ ${s.mine} เคส • ` : ""}นานสุด ${hours >= 48 ? `${Math.floor(hours / 24)} วัน` : `${hours} ชม.`} — แตะเพื่อเปิด “งานวันนี้” แล้วอัปเดตผล${isDemo() ? " (Demo)" : ""}`
      : `ตอนนี้ไม่มีเคสค้างเกิน ${OVERDUE_H} ชม. (Pending ทั้งหมด ${s.total} เคส) — ระบบจะแจ้งเมื่อมีเคสค้าง`,
  );
  if (ok && s.overdue) savePrefs({ ...prefs(), lastAt: Date.now(), lastCount: s.overdue });
  return ok;
}

/** เปิด/ปิดการแจ้งเตือน — เปิดครั้งแรกจะขออนุญาตจากเบราว์เซอร์ → คืนสถานะสุดท้าย (true = เปิด) */
export async function setNotify(onFlag) {
  const p = prefs();
  if (!onFlag) { savePrefs({ ...p, on: false }); updateBadge(); return false; }
  if (!notifySupported()) return false;
  let perm = Notification.permission;
  // ขออนุญาตทุกครั้งที่ยังไม่ได้รับอนุญาต (ถ้าเคยถูกบล็อก เบราว์เซอร์จะตอบ "denied" ทันทีโดยไม่ถามซ้ำ)
  if (perm !== "granted") { try { perm = await Notification.requestPermission(); } catch { perm = "denied"; } }
  savePrefs({ ...p, on: perm === "granted", lastAt: 0, lastCount: 0 });
  updateBadge();
  if (perm === "granted") checkNow({ force: true });
  return perm === "granted";
}

export function init() {
  on("pending-logs", () => { loaded = true; updateBadge(); if (active) checkNow(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && active) checkNow(); });
}
export function onSessionStart() {
  active = true;
  clearInterval(timer);
  timer = setInterval(() => checkNow(), CHECK_EVERY);
  updateBadge();
}
export function onSessionEnd() {
  active = false;
  loaded = false;
  clearInterval(timer);
  timer = 0;
  if (badgeSupported()) { try { navigator.clearAppBadge().catch(() => {}); } catch { /* ignore */ } }
}
