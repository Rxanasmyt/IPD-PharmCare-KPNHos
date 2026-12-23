/* =====================================================================
 * icons.js — เรียกใช้ไอคอนเส้นสองโทนของ WardRx
 *  ico(ชื่อ) = ไอคอนจากชุด · emo(อีโมจิหรือชื่อ) = แปลงไอคอนของข้อมูลมาตรฐาน (แท็ก/อุปกรณ์/Preset) เป็นไอคอนเส้น
 *  icoText(ข้อความ) = ข้อความที่ขึ้นต้นด้วยอีโมจิ → ไอคอน + ข้อความที่ escape แล้ว (หัวหน้าต่าง แท็บย่อย)
 *  ใช้กับหน้าจอเท่านั้น — ข้อความที่คัดลอก/ส่งออก/พิมพ์ยังเป็นตัวอักษรเดิม
 * ===================================================================== */
import { SYMBOLS } from "./icon-sprite.js";
import { escapeHtml } from "./utils.js";

const EMOJI = {
  "📋": "clip", "🖨": "printer", "🖥": "monitor", "👤": "user", "🙋": "user", "👥": "users", "🔒": "lock", "📲": "phone", "📘": "book", "📖": "book", "📚": "book",
  "🗑": "trash", "📄": "file", "💾": "save", "🏥": "ward", "🧭": "compass", "📌": "pin", "🔗": "link", "🏷": "tag", "🎯": "target", "🔎": "search", "🔍": "search",
  "📈": "up", "📉": "down", "➖": "minus", "❓": "help", "❔": "help", "🔁": "swap", "📦": "box", "⭐": "star", "🔬": "scope", "📨": "send", "⬇": "download", "📅": "cal", "🕘": "history",
  "⏳": "hourglass", "⏱": "clock", "💰": "coin", "🧵": "timeline", "✏": "edit", "🧹": "brush", "🧮": "calc", "🫘": "kidney", "👶": "baby", "⚡": "bolt", "🚫": "ban", "🧾": "receipt",
  "🎤": "mic", "📊": "chart", "🪜": "steps", "👁": "eye", "🤔": "help", "🗂": "folder", "📂": "folder", "🌱": "sprout", "♻": "restore", "🛠": "wrench", "💡": "bulb", "✉": "mail",
  "🔑": "key", "⛔": "stop", "🎞": "film", "🌗": "contrast", "🔔": "bell", "☀": "sun", "🌙": "moon", "✨": "sparkles", "⚙": "sliders", "⚠": "alert", "✅": "check", "➕": "plus", "✕": "x",
  "🤝": "handshake", "💉": "syringe", "🩸": "drop", "🦠": "germ", "🚑": "ambulance", "👴": "cane", "🤰": "pregnant", "🟤": "liver", "🥄": "utensils", "🧪": "tube", "🚨": "siren",
  "🖊": "penj", "🫁": "lungs", "🫧": "bubbles", "💿": "disc", "🌀": "turbu", "🟦": "ellipta", "🌫": "spray", "💨": "wind", "🧴": "ointment", "👂": "ear", "👅": "tablets", "🔻": "suppo",
  "🌸": "flower", "🎉": "party", "📭": "inbox", "🆕": "badge", "💊": "pill", "📝": "note", "🧑": "patient", "🩺": "soap",
};
export const ico = (name) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;
export const emo = (e) => {
  const s = String(e ?? "").replace(/\uFE0F/g, ""), name = EMOJI[s] ?? (Object.hasOwn(SYMBOLS, s) ? s : "");
  return name ? ico(name) : escapeHtml(e);
};
export const icoText = (text) => {
  const s = String(text ?? ""), m = /^(\p{Extended_Pictographic}\uFE0F?)\s+/u.exec(s), k = m && m[1].replace(/\uFE0F/g, "");
  return k && EMOJI[k] ? `${ico(EMOJI[k])} <span>${escapeHtml(s.slice(m[0].length))}</span>` : escapeHtml(s);
};
