/**
 * ui-motion.js — ความรู้สึกตอบสนองของ UI (ไม่ยุ่งกับข้อมูล)
 *   • โหมดลื่นสำหรับเครื่องสเปกต่ำ (html.lite): ปิดเบลอพื้นหลัง เงา และแอนิเมชันหนัก ๆ
 *     อัตโนมัติ = RAM ≤ 2 GB / CPU ≤ 2 คอร์ / เปิดประหยัดอินเทอร์เน็ต — หรือเลือกเองในตั้งค่า
 *   • คลื่นสัมผัส (ripple) เมื่อแตะชิป/ปุ่ม — วาดด้วย CSS ล้วน ลบตัวเองเมื่อจบ
 *   • haptic(): สั่นสั้น ๆ บนมือถือ (เคารพ prefers-reduced-motion และโหมดลื่น)
 */
import { ico } from "./icons.js";

const KEY = "wardrx.motion"; // "auto" | "lite" | "full"
const RIPPLE_SEL = ".chip, .snippet-chip, .btn, .seg-btn, .tab-btn, .ql-miss-pill, .wiz-opt, .ql-secnav button";

const EASE = "cubic-bezier(.2, .8, .2, 1)";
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

/** งดเคลื่อนไหว: เครื่องตั้งลดการเคลื่อนไหว / โหมดลื่น / แท็บอยู่เบื้องหลัง */
export const calm = () => reduced() || document.documentElement.classList.contains("lite") || document.hidden;

/**
 * วาดรายการใหม่โดยไม่กระพริบ: เนื้อหาเหมือนเดิม = ไม่แตะหน้าจอ · รายการที่ยังอยู่เลื่อนไปตำแหน่งใหม่ · รายการใหม่ค่อย ๆ ปรากฏ
 * @param {HTMLElement} box @param {string} html @param {{ item?: string, after?: Function }} opts item = ตัวเลือกของการ์ดที่มี data-id
 */
const drawn = new WeakMap();
export function swapList(box, html, { item = "[data-id]", after } = {}) {
  const was = drawn.get(box);
  if (html && was?.html === html && was.first === box.firstElementChild && !box.querySelector('[aria-busy="true"]')) return; // มีปุ่มค้างสถานะโหลด → วาดใหม่
  const still = calm() || !box.offsetParent, ids = new Set(), at = new Map();
  if (!still) for (const n of box.querySelectorAll(item)) {
    ids.add(n.dataset.id);
    const r = n.getBoundingClientRect();
    if (r.bottom > 0 && r.top < window.innerHeight) at.set(n.dataset.id, r.top);
  }
  box.innerHTML = html;
  drawn.set(box, { html, first: box.firstElementChild });
  after?.();
  if (still || !ids.size) return;
  const move = [];
  for (const n of box.querySelectorAll(item)) {
    const y = at.get(n.dataset.id);
    if (y === undefined) { if (ids.has(n.dataset.id)) n.style.animation = "none"; continue; }
    n.style.animation = "none"; // เคยเห็นแล้ว ไม่ต้องเล่นแอนิเมชันเข้าซ้ำ
    const d = y - n.getBoundingClientRect().top;
    if (Math.abs(d) > 2 && Math.abs(d) < window.innerHeight * 1.5) move.push([n, d]);
  }
  move.slice(0, 30).forEach(([n, d]) => n.animate?.([{ transform: `translateY(${d}px)` }, { transform: "none" }], { duration: 340, easing: EASE }));
}

/** ตราประทับสั้น ๆ ตรงการ์ดที่เพิ่งอัปเดตผล (การ์ดอาจย้าย/หายไปแล้ว จึงวาดลอยตามตำแหน่งเดิม) */
const STAMP = { Accepted: ["ok", "tick"], Modified: ["info", "approx"], Rejected: ["no", "x"] };
export function stamp(rect, status) {
  const [tone, icon] = STAMP[status] ?? STAMP.Accepted;
  haptic(status === "Rejected" ? "tap" : "ok");
  if (!rect || calm() || rect.bottom < 0 || rect.top > window.innerHeight) return;
  const n = document.createElement("div");
  n.className = `stamp is-${tone}`;
  n.setAttribute("aria-hidden", "true");
  n.style.left = `${rect.left + rect.width / 2}px`;
  n.style.top = `${Math.min(window.innerHeight - 80, Math.max(80, rect.top + rect.height / 2))}px`;
  n.innerHTML = `<span>${ico(icon)}</span>`;
  document.body.appendChild(n);
  setTimeout(() => n.remove(), 900);
}

/** จุดที่แตะล่าสุด — หน้าต่างย่อยขยายออกจากจุดนั้น */
let tapAt = null;
export const lastTap = () => (tapAt && performance.now() - tapAt.t < 1200 ? tapAt : null);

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
  document.addEventListener("pointerdown", (e) => { tapAt = { x: e.clientX, y: e.clientY, t: performance.now() }; }, { passive: true, capture: true });
  document.addEventListener("keydown", () => { tapAt = null; }, { passive: true, capture: true });
  try { matchMedia("(prefers-reduced-motion: reduce)").addEventListener?.("change", applyMotion); } catch { /* เบราว์เซอร์เก่า */ }
}
