/**
 * theme.js — โหมดมืดสำหรับเวรดึก (html.dark) · สีมาจาก css/dark.css ที่สร้างอัตโนมัติ
 *   ค่า: "auto" = ตามการตั้งค่าเครื่อง (ค่าเริ่มต้น) | "light" | "dark" — เก็บเฉพาะเครื่องนี้
 *   index.html ใส่ class ให้ตั้งแต่ก่อนวาดหน้าแรก (กันจอขาววาบตอนเปิดแอปกลางคืน) — ไฟล์นี้ดูแลการเปลี่ยนภายหลัง
 */
const KEY = "wardrx.theme";
const META = { light: "#0E7C78", dark: "#0b1220" };
const mq = () => { try { return matchMedia("(prefers-color-scheme: dark)"); } catch { return null; } };

export function themePref() {
  try { const v = localStorage.getItem(KEY); return v === "light" || v === "dark" ? v : "auto"; } catch { return "auto"; }
}
export function isDark() { const p = themePref(); return p === "dark" || (p === "auto" && !!mq()?.matches); }
export function setThemePref(v) {
  try { if (v === "light" || v === "dark") localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch { /* โหมดส่วนตัว */ }
  applyTheme({ animate: true });
}
export function applyTheme({ animate = false } = {}) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const dark = isDark();
  if (root.classList.contains("dark") === dark) return syncMeta(dark);
  // สลับธีมแบบค่อย ๆ เปลี่ยนสี (ปิดเองในโหมดลื่น/ลดการเคลื่อนไหว ผ่าน CSS)
  if (animate) { root.classList.add("theme-anim"); setTimeout(() => root.classList.remove("theme-anim"), 450); }
  root.classList.toggle("dark", dark);
  syncMeta(dark);
}
function syncMeta(dark) {
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? META.dark : META.light);
}

if (typeof document !== "undefined") {
  applyTheme();
  mq()?.addEventListener?.("change", () => { if (themePref() === "auto") applyTheme({ animate: true }); });
}
