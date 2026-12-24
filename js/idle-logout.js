/* =====================================================================
 * idle-logout.js — ออกจากระบบอัตโนมัติเมื่อไม่มีการใช้งาน (เครื่องส่วนกลาง)
 *  - ทำงานเฉพาะเมื่อ "ไม่ได้" ติ๊กจดจำการเข้าสู่ระบบ และไม่ใช่ Demo Mode
 *  - ไม่มีการใช้งาน 25 นาที → เตือนพร้อมนับถอยหลัง 60 วินาที → ออกจากระบบ
 *  - ถ้ายังมีรายการที่ไม่ขึ้นระบบ จะเลื่อนการออกจากระบบไปก่อน (กันข้อมูลหาย)
 * ===================================================================== */
import { state, lsGet, LS_KEYS, isDemo } from "./state.js";
import { openModal, confirmDialog } from "./ui.js";
import { hasUnsynced } from "./data-service.js";
import { rejectedList } from "./outbox.js";
import { signOutUser } from "./auth-rbac.js";

export const IDLE_WARN_MS = 25 * 60 * 1000;
export const IDLE_GRACE_MS = 60 * 1000;
const EVENTS = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"];

let lastActive = Date.now();
let timer = null;
let warnModal = null;
let countdown = null;
let running = false;
let checking = false;

/** ก่อนออกจากระบบเอง: ยังมีรายการไม่ขึ้นระบบ → ถามก่อน เพราะการออกจากระบบล้างข้อมูลในเครื่อง */
export async function okToSignOut() {
  const bad = rejectedList().length;
  if (!(await hasUnsynced())) {
    return !bad || confirmDialog({
      title: "ยังมีรายการที่ระบบไม่รับ",
      message: `มี ${bad} รายการที่ยังไม่ได้คัดลอกหรือส่งใหม่ ถ้าออกตอนนี้ข้อความนั้นจะหายถาวร\nดูได้โดยแตะจุดสถานะใต้ชื่อแอป`,
      confirmText: "ออกและทิ้งรายการ", cancelText: "ยังไม่ออก", danger: true,
    });
  }
  const n = state.sync.pendingCount;
  return confirmDialog({
    title: "ยังมีรายการรอซิงค์",
    message: `มี${n ? ` ${n} ` : ""}รายการที่ยังไม่ขึ้นระบบ ถ้าออกตอนนี้รายการนั้นจะหายถาวร\nแนะนำให้ต่ออินเทอร์เน็ตแล้วรอจนขึ้นว่า “ซิงค์แล้ว”`,
    confirmText: "ออกและทิ้งรายการ", cancelText: "ยังไม่ออก", danger: true,
  });
}

const onActivity = () => {
  if (warnModal) return; // ระหว่างเตือนต้องกด "ใช้งานต่อ" เท่านั้น
  lastActive = Date.now();
};

function closeWarn() {
  clearInterval(countdown); countdown = null;
  const m = warnModal; warnModal = null;
  m?.close("idle");
}

function doLogout(auto = false) {
  closeWarn();
  stopIdleWatch();
  // ออกเองโดยผู้ใช้ไม่อยู่ → เก็บรายการที่ระบบไม่รับไว้ให้ดูเมื่อกลับเข้ามา
  signOutUser({ keepOutbox: auto, ...(auto && { notice: "ออกจากระบบอัตโนมัติ เนื่องจากไม่มีการใช้งานนานเกิน 25 นาที (เครื่องที่ไม่ได้จดจำการเข้าสู่ระบบ)" }) });
}

function showWarn() {
  const deadline = lastActive + IDLE_WARN_MS + IDLE_GRACE_MS;
  warnModal = openModal({
    title: "⏳ ไม่มีการใช้งานมาระยะหนึ่ง",
    size: "narrow",
    dismissible: false,
    body: `<p class="text-sm text-slate-600 text-center">ระบบจะออกจากระบบอัตโนมัติเพื่อความปลอดภัยของข้อมูลผู้ป่วยในอีก</p>
      <p class="idle-count my-2" data-idle-count>60</p>
      <p class="text-xs text-slate-500 text-center">วินาที</p>
      <p class="idle-wait mt-3" data-idle-wait role="status" hidden>ยังส่งข้อมูลไม่ครบ ระบบจะออกให้เองเมื่อซิงค์เสร็จ</p>`,
    footer: `<button type="button" class="btn btn-ghost" data-idle="out">ออกจากระบบเลย</button>
      <button type="button" class="btn btn-primary" data-idle="stay" autofocus>ใช้งานต่อ</button>`,
  });
  const countEl = warnModal.body.querySelector("[data-idle-count]");
  warnModal.footer.querySelector('[data-idle="stay"]').addEventListener("click", () => { closeWarn(); lastActive = Date.now(); });
  warnModal.footer.querySelector('[data-idle="out"]').addEventListener("click", async () => { if (await okToSignOut()) doLogout(); });
  const mine = warnModal;
  const tick = async () => {
    const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    if (countEl) countEl.textContent = String(left);
    if (left > 0 || checking) return;
    checking = true;
    const wait = await hasUnsynced();
    checking = false;
    if (warnModal !== mine) return; // กด “ใช้งานต่อ” ระหว่างตรวจ
    if (!wait) { doLogout(true); return; }
    const note = mine.body.querySelector("[data-idle-wait]");
    if (note.hidden) note.hidden = false;
  };
  tick();
  countdown = setInterval(tick, 1000);
}

function check() {
  if (!running || warnModal) return;
  const idle = Date.now() - lastActive;
  // แท็บถูกพักไว้นาน (เช่น เครื่องหลับ) → หน้าต่างเตือนบังข้อมูลไว้ แล้วออกทันทีที่ตรวจว่าไม่มีรายการค้าง
  if (idle >= IDLE_WARN_MS) showWarn();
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
