/**
 * theme.js — โหมดมืดสำหรับเวรดึก (html.dark) · สีมาจาก css/dark.css ที่สร้างอัตโนมัติ
 *   ค่า: "auto" = ตามการตั้งค่าเครื่อง (ค่าเริ่มต้น) | "light" | "dark" — เก็บเฉพาะเครื่องนี้
 *   ขนาดตัวอักษร (html[data-text]) ใช้หลักเดียวกัน: "" ปกติ | "lg" | "xl" — ทั้งแอปใช้หน่วย rem จึงขยายพร้อมกัน
 *   index.html ใส่ class ให้ตั้งแต่ก่อนวาดหน้าแรก (กันจอขาววาบตอนเปิดแอปกลางคืน) — ไฟล์นี้ดูแลการเปลี่ยนภายหลัง
 */
const KEY = "wardrx.theme";
const META = { light: "#0E7C78", dark: "#0a1214" };
const mq = () => { try { return matchMedia("(prefers-color-scheme: dark)"); } catch { return null; } };

export function themePref() {
  try { const v = localStorage.getItem(KEY); return v === "light" || v === "dark" ? v : "auto"; } catch { return "auto"; }
}
export function isDark() { const p = themePref(); return p === "dark" || (p === "auto" && !!mq()?.matches); }
/** from = จุดที่แตะ { x, y } → ธีมใหม่แผ่ออกเป็นวงกลมจากจุดนั้น (เบราว์เซอร์ที่รองรับ) */
export function setThemePref(v, from) {
  try { if (v === "light" || v === "dark") localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch { /* โหมดส่วนตัว */ }
  applyTheme({ animate: true, from });
}
export function applyTheme({ animate = false, from = null } = {}) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const dark = isDark();
  if (root.classList.contains("dark") === dark) return syncMeta(dark);
  const flip = () => { root.classList.toggle("dark", dark); syncMeta(dark); document.dispatchEvent(new Event("themechange")); }; // กราฟวาดสีใหม่ตามธีม
  const calm = root.classList.contains("lite") || matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (animate && from && !calm && document.startViewTransition && !document.hidden) {
    const r = Math.hypot(Math.max(from.x, innerWidth - from.x), Math.max(from.y, innerHeight - from.y));
    const t = document.startViewTransition(flip);
    t.ready.then(() => root.animate({ clipPath: [`circle(0 at ${from.x}px ${from.y}px)`, `circle(${r}px at ${from.x}px ${from.y}px)`] }, { duration: 420, easing: "cubic-bezier(.16, 1, .3, 1)", pseudoElement: "::view-transition-new(root)" })).catch(() => { /* ถูกข้าม: ธีมเปลี่ยนแล้วโดยไม่มีภาพเคลื่อนไหว */ });
    return;
  }
  // สลับธีมแบบค่อย ๆ เปลี่ยนสี (ปิดเองในโหมดลื่น/ลดการเคลื่อนไหว ผ่าน CSS)
  if (animate) { root.classList.add("theme-anim"); setTimeout(() => root.classList.remove("theme-anim"), 450); }
  flip();
}
function syncMeta(dark) {
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? META.dark : META.light);
}

const TEXT_KEY = "wardrx.text";
export function textPref() {
  try { const v = localStorage.getItem(TEXT_KEY); return v === "lg" || v === "xl" ? v : ""; } catch { return ""; }
}
export function applyText(v = textPref()) {
  const root = document.documentElement;
  if ((root.dataset.text || "") === v) return;
  if (v) root.dataset.text = v; else delete root.dataset.text;
  document.dispatchEvent(new Event("themechange")); // กราฟวาดตัวอักษรใหม่ตามขนาด
}
export function setTextPref(v) {
  const ok = v === "lg" || v === "xl" ? v : "";
  try { if (ok) localStorage.setItem(TEXT_KEY, ok); else localStorage.removeItem(TEXT_KEY); } catch { /* โหมดส่วนตัว: ใช้ได้จนปิดแอป */ }
  applyText(ok);
}
/** ตัวคูณสำหรับสิ่งที่ไม่ได้ใช้ rem (กราฟ) */
export const textScale = () => ({ lg: 1.125, xl: 1.25 })[document.documentElement.dataset.text] ?? 1;

if (typeof document !== "undefined") {
  addEventListener("storage", (e) => { if (e.key === TEXT_KEY) applyText(); }); // แท็บอื่นของเครื่องนี้เปลี่ยนตาม
  applyTheme();
  mq()?.addEventListener?.("change", () => { if (themePref() === "auto") applyTheme({ animate: true }); });
}
