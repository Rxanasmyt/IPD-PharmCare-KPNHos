/**
 * ui-motion.js — ความรู้สึกตอบสนองของ UI (ไม่ยุ่งกับข้อมูล)
 *   • โหมดลื่นสำหรับเครื่องสเปกต่ำ (html.lite): ปิดเบลอพื้นหลัง เงา และแอนิเมชันหนัก ๆ
 *     อัตโนมัติ = RAM ≤ 2 GB / CPU ≤ 2 คอร์ / เปิดประหยัดอินเทอร์เน็ต — หรือเลือกเองในตั้งค่า
 *   • คลื่นสัมผัส (ripple) เมื่อแตะชิป/ปุ่ม — วาดด้วย CSS ล้วน ลบตัวเองเมื่อจบ
 *   • haptic(): สั่นสั้น ๆ บนมือถือ (เคารพ prefers-reduced-motion และโหมดลื่น)
 */
const KEY = "wardrx.motion"; // "auto" | "lite" | "full"
const RIPPLE_SEL = ".chip, .snippet-chip, .btn, .seg-btn, .tab-btn, .ql-miss-pill, .wiz-opt, .ql-secnav button";

const reduced = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };

/** เครื่องนี้น่าจะช้า (ใช้ตัดสินเมื่อเลือก "อัตโนมัติ") */
export function isLowEndDevice(nav = typeof navigator !== "undefined" ? navigator : {}) {
  const mem = Number(nav.deviceMemory), cpu = Number(nav.hardwareConcurrency);
  return (Number.isFinite(mem) && mem > 0 && mem <= 2) || (Number.isFinite(cpu) && cpu > 0 && cpu <= 2) || !!nav.connection?.saveData;
}
export function motionPref() {
  try { const v = localStorage.getItem(KEY); return v === "lite" || v === "full" ? v : "auto"; } catch { return "auto"; }
}
export function isLite() { const p = motionPref(); return p === "lite" || (p === "auto" && isLowEndDevice()); }
export function setMotionPref(v) {
  try { if (v === "lite" || v === "full") localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch { /* โหมดส่วนตัว */ }
  applyMotion();
}
export function applyMotion() {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("lite", isLite());
}

/** สั่นสั้น ๆ: "tap" | "ok" | "warn" | "error" */
export function haptic(kind = "tap") {
  if (reduced() || isLite()) return;
  const p = { tap: 8, ok: 14, warn: [18, 50, 18], error: [30, 40, 30, 40, 30] }[kind] ?? 8;
  try { navigator.vibrate?.(p); } catch { /* ไม่รองรับการสั่น */ }
}

const lifted = new WeakSet();
function ripple(e) {
  if (e.button > 0 || reduced() || document.documentElement.classList.contains("lite")) return;
  const host = e.target.closest?.(RIPPLE_SEL);
  if (!host || host.disabled || host.getAttribute("aria-disabled") === "true") return;
  const r = host.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const fx = document.createElement("span");
  fx.className = "rpl";
  fx.setAttribute("aria-hidden", "true");
  const size = Math.hypot(r.width, r.height) * 2;
  fx.style.setProperty("--rx", `${e.clientX - r.left}px`);
  fx.style.setProperty("--ry", `${e.clientY - r.top}px`);
  fx.style.setProperty("--rs", `${size}px`);
  // position: relative ชั่วคราวเท่านั้น — ไม่เปลี่ยนตำแหน่งอ้างอิงของป้าย/ไอคอนในปุ่มถาวร (แตะรัว ๆ ก็คืนค่าเมื่อคลื่นสุดท้ายจบ)
  if (lifted.has(host) || getComputedStyle(host).position === "static") { lifted.add(host); host.classList.add("rpl-host"); }
  host.appendChild(fx);
  let gone = false;
  const done = () => {
    if (gone) return; gone = true; fx.remove();
    if (lifted.has(host) && !host.querySelector(".rpl")) { host.classList.remove("rpl-host"); lifted.delete(host); }
  };
  fx.addEventListener("animationend", done, { once: true });
  setTimeout(done, 700); // กันค้างถ้าแอนิเมชันไม่จบ
}

if (typeof document !== "undefined") {
  applyMotion();
  document.addEventListener("pointerdown", ripple, { passive: true });
  try { matchMedia("(prefers-reduced-motion: reduce)").addEventListener?.("change", applyMotion); } catch { /* เบราว์เซอร์เก่า */ }
}
