/* =====================================================================
 * idle-logout.js — ออกจากระบบอัตโนมัติเมื่อไม่มีการใช้งาน (เครื่องส่วนกลาง)
 *  - ทำงานเฉพาะเมื่อ "ไม่ได้" ติ๊กจดจำการเข้าสู่ระบบ และไม่ใช่ Demo Mode
 *  - ไม่มีการใช้งาน 25 นาที → เตือนพร้อมนับถอยหลัง 60 วินาที → ออกจากระบบ
 *  - ถ้ายังมีรายการรอซิงค์ขณะออฟไลน์ จะเลื่อนการออกจากระบบไปก่อน (กันข้อมูลหาย)
 * ===================================================================== */
import { state, lsGet, LS_KEYS, isDemo } from "./state.js";
import { openModal } from "./ui.js";
import { signOutUser } from "./auth-rbac.js";

export const IDLE_WARN_MS = 25 * 60 * 1000;
export const IDLE_GRACE_MS = 60 * 1000;
const EVENTS = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"];

let lastActive = Date.now();
let timer = null;
let warnModal = null;
let countdown = null;
let running = false;

const onActivity = () => {
  if (warnModal) return; // ระหว่างเตือนต้องกด "ใช้งานต่อ" เท่านั้น
  lastActive = Date.now();
};

function closeWarn() {
  clearInterval(countdown); countdown = null;
  const m = warnModal; warnModal = null;
  m?.close("idle");
}

function doLogout() {
  closeWarn();
  stopIdleWatch();
  signOutUser({ notice: "ออกจากระบบอัตโนมัติ เนื่องจากไม่มีการใช้งานนานเกิน 25 นาที (เครื่องที่ไม่ได้จดจำการเข้าสู่ระบบ)" });
}

function showWarn() {
  const deadline = lastActive + IDLE_WARN_MS + IDLE_GRACE_MS;
  warnModal = openModal({
    title: "⏳ ไม่มีการใช้งานมาระยะหนึ่ง",
    size: "narrow",
    dismissible: false,
    body: `<p class="text-sm text-slate-600 text-center">ระบบจะออกจากระบบอัตโนมัติเพื่อความปลอดภัยของข้อมูลผู้ป่วยในอีก</p>
      <p class="idle-count my-2" data-idle-count>60</p>
      <p class="text-xs text-slate-500 text-center">วินาที</p>`,
    footer: `<button type="button" class="btn btn-ghost" data-idle="out">ออกจากระบบเลย</button>
      <button type="button" class="btn btn-primary" data-idle="stay" autofocus>ใช้งานต่อ</button>`,
  });
  const countEl = warnModal.body.querySelector("[data-idle-count]");
  warnModal.footer.querySelector('[data-idle="stay"]').addEventListener("click", () => { closeWarn(); lastActive = Date.now(); });
  warnModal.footer.querySelector('[data-idle="out"]').addEventListener("click", doLogout);
  const tick = () => {
    const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    if (countEl) countEl.textContent = String(left);
    if (left <= 0) {
      if (state.sync?.pendingCount > 0 && !state.network?.online) return; // รอซิงค์ก่อน
      doLogout();
    }
  };
  tick();
  countdown = setInterval(tick, 1000);
}

function check() {
  if (!running || warnModal) return;
  const idle = Date.now() - lastActive;
  if (idle >= IDLE_WARN_MS + IDLE_GRACE_MS) {
    // แท็บถูกพักไว้นาน (เช่น เครื่องหลับ) → ออกจากระบบทันที เว้นแต่มีรายการรอซิงค์ขณะออฟไลน์
    if (state.sync?.pendingCount > 0 && !state.network?.online) { showWarn(); return; }
    doLogout();
  } else if (idle >= IDLE_WARN_MS) showWarn();
}

/** เริ่มจับเวลา (เรียกตอนเริ่ม session) — ไม่ทำงานถ้าจดจำการเข้าสู่ระบบ หรือ Demo Mode */
export function startIdleWatch() {
  stopIdleWatch();
  if (isDemo() || lsGet(LS_KEYS.rememberSession, "0") === "1") return;
  running = true;
  lastActive = Date.now();
  EVENTS.forEach((ev) => window.addEventListener(ev, onActivity, { passive: true, capture: true }));
  document.addEventListener("visibilitychange", check);
  timer = setInterval(check, 15000);
}
export function stopIdleWatch() {
  running = false;
  clearInterval(timer); timer = null;
  EVENTS.forEach((ev) => window.removeEventListener(ev, onActivity, { capture: true }));
  document.removeEventListener("visibilitychange", check);
  if (warnModal) closeWarn();
}
/** สำหรับทดสอบ: จำลองว่าไม่มีการใช้งานมา ms มิลลิวินาที */
export function _simulateIdle(ms) { lastActive = Date.now() - ms; check(); }
