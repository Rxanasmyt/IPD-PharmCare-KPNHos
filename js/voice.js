/* =====================================================================
 * voice.js — พูดแทนพิมพ์ลงช่อง SOAP
 *  - fixSpeech(): เรียบเรียงข้อความที่เบราว์เซอร์แปลงจากเสียง (ฟังก์ชันล้วน ทดสอบได้)
 *      เปลี่ยนเองเฉพาะที่ตรงตัวและมีความหมายเดียว (วาร์ฟาริน → Warfarin, "500 มิลลิกรัม" → "500 mg")
 *      คำที่แค่ "เสียงคล้ายชื่อยา" หรือจำนวนที่ตีความได้หลายแบบ → ส่งกลับใน unsure ให้ผู้ใช้เลือก ไม่เดาแทน
 *  - attachVoice(): ปุ่มไมค์ + แถบสถานะ (ฟังต่อเนื่องจนกดหยุด ย้ายช่องได้ระหว่างพูด)
 * ===================================================================== */
import { escapeHtml } from "./utils.js";
import { THAI_TO_GENERIC, drugWordsOf } from "./smart-entry.js";
import { typoDistance } from "./soap-check.js";
import { ico } from "./icons.js";

/* ---------- คำที่พูดเป็นตัวอักษร ---------- */
const SPOKEN = [
  ["ไอเอ็นอาร์", "INR"], ["บียูเอ็น", "BUN"], ["อีจีเอฟอาร์", "eGFR"], ["จีเอฟอาร์", "GFR"], ["ซีอาร์ซีแอล", "CrCl"], ["ดีทีเอ็กซ์", "DTX"], ["เอฟบีเอส", "FBS"],
  ["เอชบีเอวันซี", "HbA1c"], ["ฮีโมโกลบินเอวันซี", "HbA1c"], ["แอลดีแอล", "LDL"], ["เอสจีโอที", "SGOT"], ["เอสจีพีที", "SGPT"], ["เอเอสที", "AST"], ["เอแอลที", "ALT"],
  ["เอดีอาร์", "ADR"], ["ดีอาร์พี", "DRP"], ["ดีดีไอ", "DDI"], ["ทีดีเอ็ม", "TDM"], ["นารันโจ", "Naranjo"], ["โทรฟ์", "trough"],
  ["บีไอดี", "bid"], ["ทีไอดี", "tid"], ["คิวไอดี", "qid"], ["ไอวี", "IV"], ["พีโอ", "PO"], ["เอ็นพีโอ", "NPO"], ["เอ็นเอสเอส", "NSS"],
].sort((a, b) => b[0].length - a[0].length);
/** ชื่อค่าแล็บ — เปลี่ยนเฉพาะเมื่อมีตัวเลขตามหลัง ("โพแทสเซียม 5.8" → "K 5.8" แต่ "ให้โพแทสเซียม" คงเดิม) */
const SPOKEN_LAB = [
  [/(?:ซีรั่ม\s*)?(?:ครีเอตินีน|ครีเอทินีน|ครีแอตินีน|ครีอะตินีน|ครีอะทินีน|ครีเอตินิน)/, "SCr"], [/โพแทสเซียม|โปแตสเซียม|โปแทสเซียม/, "K"], [/โซเดียม/, "Na"],
  [/เกล็ดเลือด/, "Plt"], [/ฮีโมโกลบิน/, "Hb"], [/อัลบูมิน/, "Alb"], [/บีพี/, "BP"],
];

/* ---------- จำนวนที่พูดเป็นคำ ---------- */
const DIGIT = { ศูนย์: 0, หนึ่ง: 1, เอ็ด: 1, สอง: 2, ยี่: 2, สาม: 3, สี่: 4, ห้า: 5, หก: 6, เจ็ด: 7, แปด: 8, เก้า: 9 };
const PLACE = { สิบ: 10, ร้อย: 100, พัน: 1000, หมื่น: 10000 };
const NUM_WORD = "ศูนย์|หนึ่ง|เอ็ด|สอง|ยี่|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ|ร้อย|พัน|หมื่น";
const COUNTED = "มิลลิกรัม|ไมโครกรัม|กิโลกรัม|กรัม|มิลลิลิตร|ม(?:ค)?ก(?![ก-๛])\\.?|กก(?![ก-๛])\\.?|ซีซี|ยูนิต|เม็ด|แคปซูล|หลอด|ไวแอล|แอมป์|พัฟ|ช้อนชา|ครั้ง|ชั่วโมง|ชม(?![ก-๛])\\.?|วัน|สัปดาห์|เดือน|ปี|เปอร์เซ็นต์";
/** "หนึ่งพันห้าร้อย" → 1500 · ตีความได้หลายแบบ ("ร้อยห้า" = 105 หรือ 150, "พันสอง" = 1002 หรือ 1200) → null */
export function thaiNumber(words) {
  const [whole, dec, extra] = String(words).replace(/\s+/g, "").split("จุด");
  if (extra !== undefined) return null;
  const toks = (t) => t.match(new RegExp(NUM_WORD, "g")) ?? [];
  const w = toks(whole);
  if (!w.length || w.join("") !== whole) return null;
  let sum = 0, cur = null, last = Infinity;
  for (const t of w) {
    if (t in DIGIT) { if (cur !== null) return null; cur = DIGIT[t]; continue; }
    const p = PLACE[t];
    if (p >= last || (cur === null && p !== 10 && sum > 0)) return null;
    sum += (cur ?? 1) * p; cur = null; last = p;
  }
  if (cur !== null) { if (last > 10 && last !== Infinity) return null; sum += cur; }
  if (dec === undefined) return sum;
  const d = toks(dec);
  return d.length && d.join("") === dec && d.every((t) => t in DIGIT) ? Number(`${sum}.${d.map((t) => DIGIT[t]).join("")}`) : null;
}
const UNITS = [
  ["มิลลิกรัมต่อเดซิลิตร", "mg/dL"], ["มิลลิกรัมต่อกิโลกรัม", "mg/kg"], ["ไมโครกรัมต่อมิลลิลิตร", "mcg/mL"], ["มิลลิลิตรต่อนาที", "ml/min"], ["มิลลิลิตรต่อชั่วโมง", "ml/hr"],
  ["มิลลิกรัม", "mg"], ["ไมโครกรัม", "mcg"], ["กิโลกรัม", "kg"], ["มิลลิลิตร", "ml"], ["ซีซี", "ml"], ["ยูนิต", "units"], ["กรัม", "g"],
  ["มคก(?![ก-๛])\\.?", "mcg"], ["มก(?![ก-๛])\\.?", "mg"], ["กก(?![ก-๛])\\.?", "kg"], ["เปอร์เซ็นต์", "%"],
];

/* ---------- เสียงคล้ายชื่อยา ---------- */
const TH_CON = { ก: "k", ข: "k", ค: "k", ฆ: "k", จ: "s", ฉ: "s", ช: "s", ซ: "s", ศ: "s", ษ: "s", ส: "s", ฌ: "s", ด: "t", ต: "t", ถ: "t", ท: "t", ธ: "t", ฎ: "t", ฏ: "t", ฐ: "t", ฑ: "t", บ: "p", ป: "p", ผ: "p", พ: "p", ภ: "p", ฝ: "f", ฟ: "f", ม: "m", น: "n", ณ: "n", ร: "l", ล: "l", ฬ: "l", ว: "w", ย: "e", ญ: "e", ง: "n" };
const TH_VOW = { า: "a", ะ: "a", "ั": "a", แ: "a", ไ: "a", ใ: "a", "ำ": "am", เ: "e", "ิ": "e", "ี": "e", "ึ": "e", "ื": "e", โ: "o", "ุ": "o", "ู": "o" };
const squash = (s) => s.replace(/(.)\1+/g, "$1");
export function soundTh(t) {
  const s = String(t).replace(/[ก-ฮ][ิุ]?์/g, "").replace(/[็-๎]/g, "").replace(/([เแโไใ])([ก-ฮ])/g, "$2$1");
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "อ") out += /[ะ-ูเแโไใ]/.test(s[i + 1] ?? "") ? "" : "o";
    else out += TH_CON[c] ?? TH_VOW[c] ?? "";
  }
  return squash(out);
}
export function soundEn(w) {
  return squash(String(w).toLowerCase().replace(/[^a-z]/g, "").replace(/ph/g, "f").replace(/th/g, "t").replace(/ch|ck|q/g, "k").replace(/x/g, "ks").replace(/(?:sc|c)(?=[eiy])/g, "s").replace(/c/g, "k")
    .replace(/g(?=[eiy])/g, "s").replace(/g/g, "k").replace(/[jz]/g, "s").replace(/v/g, "w").replace(/b/g, "p").replace(/d/g, "t").replace(/e$/, "").replace(/r(?![aeiouy])/g, "").replace(/r/g, "l").replace(/h/g, "").replace(/[iy]/g, "e").replace(/u/g, "o"));
}
const cons = (s) => squash(s.replace(/[aeo]/g, ""));
const soundCache = new WeakMap();
function drugSounds(drugs) {
  if (soundCache.has(drugs)) return soundCache.get(drugs);
  const by = new Map();
  for (const d of drugs) {
    const name = typeof d === "string" ? d : d?.name;
    if (!name) continue;
    const head = name.trim().split(/[\s(/]/)[0];
    for (const w of [head, ...drugWordsOf(name)]) {
      const s = soundEn(w), c = cons(s);
      if (w.length >= 5 && c.length >= 3 && !by.has(w.toLowerCase())) by.set(w.toLowerCase(), { word: w[0].toUpperCase() + w.slice(1), s, c });
    }
  }
  const out = [...by.values()];
  soundCache.set(drugs, out);
  return out;
}
/** ชื่อยาที่ออกเสียงใกล้ที่สุด → [{ word, score }] (0 = เหมือนกัน) */
export function soundsLike(span, drugs, max = 0.27) {
  const s = /[ก-ฮ]/.test(span) ? soundTh(span) : soundEn(span), c = cons(s);
  if (c.length < 3) return [];
  const out = [];
  for (const d of drugSounds(drugs)) {
    if (Math.abs(d.c.length - c.length) > 1 || (d.s[0] !== s[0] && !(/[aeo]/.test(d.s[0]) && /[aeo]/.test(s[0])))) continue;
    const dc = typoDistance(c, d.c, 1);
    if (dc > 1 || (dc && d.c.length < 5)) continue;
    const score = (2 * dc + typoDistance(s, d.s, 5)) / (d.c.length + d.s.length);
    if (score <= max) out.push({ word: d.word, score });
  }
  return out.sort((a, b) => a.score - b.score);
}
const segmenter = (() => { try { return new Intl.Segmenter("th", { granularity: "word" }); } catch { return null; } })();
/** ช่วงข้อความที่อาจเป็นชื่อยา แต่ยังไม่ตรงกับรายการยา */
function drugGuesses(text, drugs, plain) {
  const found = [];
  const offer = (start, end) => {
    const said = text.slice(start, end), hit = soundsLike(said, drugs);
    if (hit.length) found.push({ start, end, said, score: hit[0].score, options: [...new Set(hit.filter((x) => x.score <= hit[0].score + 0.08).map((x) => x.word))].slice(0, 3) });
  };
  for (const run of text.matchAll(/[ก-๛]{4,}(?: [ก-๛]{2,})?/g)) {
    const seg = segmenter ? [...segmenter.segment(run[0])].map((x) => x.index) : [0];
    const cuts = [...new Set([...seg, run[0].length])].filter((i) => !/[ะ-ฺ็-๎]/.test(run[0][i] ?? ""));
    for (let a = 0; a < cuts.length - 1; a++) for (let z = a + 1; z < Math.min(cuts.length, a + 8); z++) {
      const w = run[0].slice(cuts[a], cuts[z]);
      if (w.length >= 6 && w.length <= 24 && w === w.trim() && !plain.test(w)) offer(run.index + cuts[a], run.index + cuts[z]);
    }
  }
  const known = new Set(drugs.flatMap((d) => { const n = typeof d === "string" ? d : d?.name; return n ? [...drugWordsOf(n), ...n.toLowerCase().match(/[a-z-]+/g) ?? []] : []; }));
  for (const m of text.matchAll(/(?<![A-Za-z])[A-Za-z]{2,}(?: [A-Za-z]{2,}){0,2}(?![A-Za-z])/g)) {
    const words = m[0].split(" ");
    for (let a = 0, at = m.index; a < words.length; at += words[a].length + 1, a++) for (let z = a + 1; z <= words.length; z++) {
      const span = words.slice(a, z);
      if (span.some((w) => known.has(w.toLowerCase())) || (span.length === 1 && span[0].length < 6)) continue;
      offer(at, at + span.join(" ").length);
    }
  }
  const out = [];
  for (const x of found.sort((a, b) => a.score - b.score || b.said.length - a.said.length)) if (!out.some((y) => x.start < y.end && x.end > y.start)) out.push(x);
  return out.sort((a, b) => a.start - b.start);
}
/** คำไทยทั่วไปที่บังเอิญเสียงใกล้ชื่อยา */
const PLAIN_TH = /ผู้ป่วย|แพทย์|พยาบาล|ประทาน|อาการ|ขนาด|ครั้ง|ชั่วโมง|ติดตาม|ปรับ|เปลี่ยน|แนะนำ|ความ|การ|อาหาร|เลือด|หยุด|ระดับ|ยอม|ประเมิน|สังเกต|เสนอ|ทบทวน|ปรึกษา|ร่วมกับ|เนื่องจาก|หายใจ|น้ำ|ตรวจ|รับ|ให้|ได้|ไม่|แล้ว|และ|หรือ|ก่อน|หลัง|ยา|ข้างเคียง|สั่ง|ซ้อน|เจาะ|รักษา|สงสัย|ร่วม/;

const spaced = (t) => t.replace(/([ก-๛])([A-Za-z0-9])/g, "$1 $2").replace(/([A-Za-z0-9%])([ก-๛])/g, "$1 $2").replace(/[ \t]{2,}/g, " ").trim();
/**
 * เรียบเรียงข้อความจากเสียงพูด
 * @param {string|string[]} heard ข้อความ (หรือผลหลายแบบเรียงตามความมั่นใจ — ใช้เทียบตัวเลขที่ได้ยินไม่ตรงกัน)
 * @returns {{ text: string, changes: {from:string,to:string,kind:string}[], unsure: {kind:"drug"|"num", said:string, options:string[], start:number, end:number}[] }}
 */
export function fixSpeech(heard, { drugs = [] } = {}) {
  const alts = (Array.isArray(heard) ? heard : [heard]).map((x) => String(x ?? "").trim()).filter(Boolean);
  let text = alts[0] ?? "";
  const changes = [], unsure = [];
  const swap = (re, to, kind = "") => { text = text.replace(re, (...a) => { const v = typeof to === "function" ? to(...a) : to; if (v === null) return a[0]; if (v !== a[0]) changes.push({ from: a[0].trim(), to: v.trim(), kind }); return v; }); };
  swap(/\s*(?:ขึ้น)?บรรทัดใหม่\s*/g, "\n");
  for (const [th, en] of [...THAI_TO_GENERIC].sort((a, b) => b[0].length - a[0].length)) if (text.includes(th)) swap(new RegExp(th, "g"), ` ${en} `, "drug");
  for (const [th, en] of SPOKEN) if (text.includes(th)) swap(new RegExp(th, "g"), ` ${en} `);
  // จำนวน → หน่วย → ค่าแล็บ → ความดัน → ความถี่ (เรียงตามที่พึ่งพากัน)
  const odd = [];
  swap(new RegExp(`((?:${NUM_WORD})(?:\\s*(?:${NUM_WORD}|จุด))*)(?=\\s*(?:${COUNTED}))`, "g"), (m) => { const n = thaiNumber(m); if (n === null) { odd.push(m.trim()); return null; } return ` ${n} `; });
  swap(/(\d)\s*จุด\s*(\d)/g, (m, a, b) => `${a}.${b}`);
  for (const [th, en] of UNITS) swap(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${th}(?![ก-๛]*ต่อ(?:เดซิ|กิโล|มิลลิ|นาที))`, "g"), (m, d) => `${d}${en === "%" ? "" : " "}${en} `);
  for (const [re, en] of SPOKEN_LAB) swap(new RegExp(`(?:${re.source})\\s*(?:เท่ากับ|=|อยู่ที่)?\\s*(?=\\d)`, "g"), ` ${en} `);
  swap(/(\d{2,3})\s*ทับ\s*(\d{2,3})/g, (m, a, b) => `${a}/${b}`);
  swap(/คิว\s*(\d{1,2})\s*(?:ชั่วโมง|ชม\.?)?/g, (m, h) => ` q${h}h `);
  text = spaced(text);
  for (const w of odd) { const at = text.indexOf(w); if (at >= 0) unsure.push({ kind: "num", said: w, options: [], start: at, end: at + w.length }); }
  // ตัวเลขที่ระบบแปลงเสียงได้ยินหลายแบบ
  const nums = (t) => t.match(/\d+(?:\.\d+)?/g) ?? [];
  const mine = [...(alts[0] ?? "").matchAll(/\d+(?:\.\d+)?/g)].map((x) => x[0]);
  mine.forEach((n, i) => {
    const other = [...new Set(alts.slice(1).map(nums).filter((x) => x.length === mine.length).map((x) => x[i]))].filter((x) => x !== n);
    if (!other.length) return;
    const m = [...text.matchAll(new RegExp(`(?<![\\d.])${n.replace(".", "\\.")}(?![\\d]|\\.\\d)`, "g"))][mine.slice(0, i).filter((x) => x === n).length];
    if (m) unsure.push({ kind: "num", said: n, options: other.slice(0, 2), start: m.index, end: m.index + n.length });
  });
  if (drugs.length) for (const g of drugGuesses(text, drugs, PLAIN_TH)) unsure.push({ kind: "drug", said: g.said, options: g.options, start: g.start, end: g.end });
  return { text, changes, unsure: unsure.sort((a, b) => a.start - b.start) };
}
/** ชื่อยากับตัวเลขที่ฟังได้ — แสดงให้ทวนซ้ำ */
export const heardNumbers = (text) => [...new Set(String(text).match(/q\d+h|\d+(?:\.\d+)?(?:\/\d+)?(?:\s*(?:mg\/dL|mg\/kg|mcg\/mL|ml\/min|ml\/hr|mg|mcg|g|kg|ml|units|%|เม็ด|ครั้ง|ชั่วโมง|วัน))?/g) ?? [])].map((x) => x.trim());

/* ---------- ไมค์ ---------- */
export const speechEngine = () => (typeof window === "undefined" ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null);
const QUIET_LIMIT = 3; // เงียบติดกันกี่รอบแล้วหยุดฟังเอง
/**
 * ต่อปุ่มไมค์กับช่องพิมพ์ — ฟังต่อเนื่องจนกดหยุด แตะช่องอื่นระหว่างฟังเพื่อย้ายช่อง
 * ข้อความที่พูดต่อท้ายข้อความที่มีอยู่เสมอ (ไม่ทับสิ่งที่พิมพ์) และแสดงคำที่ไม่แน่ใจให้เลือกใน panel
 * @returns {{ stop: () => void, clear: () => void, destroy: () => void }}
 */
export function attachVoice({ mic, panel, target, label = () => "", drugs = () => [], onText = () => {}, toast = () => {} }) {
  const SR = speechEngine();
  if (!SR) return { stop() {}, clear() {}, destroy() {} };
  const off = new AbortController(), life = { signal: off.signal };
  mic.hidden = false;
  let cur = null, on = false, rec = null, quiet = 0, live = "", seg = null, doubts = [], note = "";
  const draw = () => {
    const nums = seg ? heardNumbers(seg.text) : [], drug = seg ? [...new Set(seg.changes.filter((c) => c.kind === "drug").map((c) => `${c.from} → ${c.to}`))] : [];
    panel.hidden = !on && !seg && !note;
    panel.innerHTML = `
      ${on ? `<div class="vo-live"><span class="vo-dot" aria-hidden="true"></span><span class="vo-txt"><b>กำลังฟัง ลงช่อง ${escapeHtml(label(target()))}</b> ${live ? escapeHtml(live) : '<span class="vo-hint">พูดได้เลย แตะช่องอื่นเพื่อย้ายช่อง · อย่าพูดชื่อหรือ AN ผู้ป่วย เพราะเบราว์เซอร์อาจส่งเสียงออกไปแปลงนอก รพ.</span>'}</span><button type="button" class="snippet-chip" data-vo="stop">■ หยุด</button></div>` : ""}
      ${note ? `<p class="vo-note">${escapeHtml(note)}</p>` : ""}
      ${seg ? `
        ${doubts.map((d, i) => `<div class="vo-row is-doubt"><span class="vo-txt">${ico("help")} ได้ยิน “<b>${escapeHtml(d.said)}</b>” ${d.kind === "drug" ? (d.options.length ? "หมายถึงยานี้หรือไม่" : "") : d.options.length ? "ตัวเลขไม่แน่ใจ" : "ตีความได้หลายจำนวน พิมพ์ตัวเลขเอง"}</span><span class="vo-act">${d.options.map((o) => `<button type="button" class="snippet-chip is-fix" data-vo-pick="${i}" data-v="${escapeHtml(o)}">${escapeHtml(o)}</button>`).join("")}<button type="button" class="snippet-chip" data-vo-keep="${i}">คงเดิม</button></span></div>`).join("")}
        ${nums.length || drug.length ? `<p class="vo-row"><span class="vo-txt">${ico("search")} ทวนอีกครั้ง: ${[...drug, ...nums].map((x) => `<b class="vo-num">${escapeHtml(x)}</b>`).join(" ")}</span></p>` : ""}
        <div class="vo-row"><button type="button" class="snippet-chip" data-vo="undo">↩ ลบที่เพิ่งพูด</button>${on ? "" : '<button type="button" class="snippet-chip" data-vo="close">✓ ตรวจแล้ว</button>'}</div>` : ""}`;
  };
  const show = () => { mic.classList.toggle("is-rec", on); mic.setAttribute("aria-pressed", String(on)); draw(); };
  const stop = (msg = "") => { on = false; live = ""; note = msg; const r = rec; rec = null; try { r?.stop(); } catch { /* หยุดไปแล้ว */ } show(); };
  const seen = () => { if (!panel.hidden) panel.scrollIntoView({ block: "nearest" }); }; // ไม่ให้แถบล่างบังคำที่ต้องตรวจ
  const put = (el, v) => { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); onText(el); };
  function commit(el, heard) {
    const r = fixSpeech(heard, { drugs: drugs() });
    if (!r.text || !el.isConnected) return;
    const base = el.value.replace(/\s+$/, ""), glue = base ? (r.text.startsWith("\n") || /\n$/.test(el.value) ? "\n" : " ") : "";
    const max = el.maxLength > 0 ? el.maxLength : 3000;
    if (base.length + glue.length + r.text.length > max) { stop(`ช่องนี้เต็ม ${max.toLocaleString()} ตัวอักษร — ยังไม่ได้ใส่: “${r.text}”`); return; }
    const from = base.length + glue.length;
    seg = { el, text: r.text, piece: glue + r.text, from, changes: r.changes };
    doubts = r.unsure.map((d) => ({ ...d, at: from + d.start }));
    put(el, base + glue + r.text);
    if (doubts.length) { draw(); seen(); }
  }
  function listen() {
    const el = target(), r = new SR();
    let alts = [], bad = "";
    r.lang = "th-TH"; r.interimResults = true; r.continuous = false; r.maxAlternatives = 4;
    r.onresult = (ev) => {
      if (rec !== r) return;
      const all = [...ev.results]; // เก็บทั้งชุดทุกครั้ง (Android ส่งผลเดิมซ้ำได้) แล้วใส่ครั้งเดียวตอนจบประโยค
      live = all.map((x) => x[0].transcript).join(" ").trim();
      const n = Math.max(1, ...all.map((x) => x.length));
      alts = Array.from({ length: n }, (_, i) => all.map((x) => (x[i] ?? x[0]).transcript).join(" ").trim());
      quiet = 0; draw();
    };
    r.onerror = (ev) => {
      if (ev.error === "aborted") return;
      if (ev.error === "no-speech") { quiet++; return; }
      // แจ้งสาเหตุให้ตรง: แปลงเสียงต้องใช้อินเทอร์เน็ต / ไม่พบไมโครโฟน / ไม่ได้อนุญาต
      bad = ev.error === "network" || !navigator.onLine ? "พูดแทนพิมพ์ต้องเชื่อมต่ออินเทอร์เน็ต — ตอนนี้พิมพ์แทนได้ก่อน"
        : ev.error === "audio-capture" ? "ไม่พบไมโครโฟนในเครื่องนี้"
        : "ใช้ไมโครโฟนไม่ได้ — ตรวจสอบการอนุญาตไมโครโฟนของเบราว์เซอร์";
    };
    r.onend = () => {
      const mine = rec === r;
      if (mine) { rec = null; live = ""; }
      if (alts.length && !r.drop) commit(el, alts); else if (!bad && mine) quiet++;
      alts = [];
      if (bad) { stop(); toast(bad, "warn"); return; }
      if (!on || !mine) { show(); return; }
      if (!el.isConnected || !el.getClientRects().length || document.visibilityState === "hidden") { stop(); return; }
      if (quiet >= QUIET_LIMIT) { stop("ไม่ได้ยินเสียงพูด หยุดฟังแล้ว — แตะปุ่มไมค์เพื่อพูดต่อ"); return; }
      setTimeout(() => { if (on && !rec) listen(); }, 120);
    };
    rec = r; cur = el;
    try { r.start(); } catch { stop("เริ่มไมโครโฟนไม่ได้ — ลองแตะปุ่มไมค์อีกครั้ง"); return; }
    show();
  }
  mic.addEventListener("pointerdown", (e) => e.preventDefault()); // ไม่ให้ช่องที่พิมพ์อยู่เสียโฟกัส
  mic.addEventListener("click", () => {
    // หยุด: ให้ประโยคสุดท้ายที่กำลังแปลงใส่ลงช่องก่อน (onend)
    if (on) { on = false; try { rec?.stop(); } catch { /* หยุดไปแล้ว */ } if (!rec) stop(); return; }
    on = true; quiet = 0; note = ""; seg = null; doubts = []; listen(); seen();
  });
  panel.addEventListener("click", (e) => {
    const b = e.target.closest("[data-vo],[data-vo-pick],[data-vo-keep]");
    if (!b) return;
    if (b.dataset.vo === "stop") { mic.click(); return; }
    if (b.dataset.vo === "close") { seg = null; doubts = []; note = ""; draw(); return; }
    if (b.dataset.vo === "undo") {
      if (seg.el.value.endsWith(seg.piece)) { const { el, piece } = seg; seg = null; doubts = []; put(el, el.value.slice(0, -piece.length)); }
      else toast("ข้อความถูกแก้ไปแล้ว — ลบในช่องได้เลย", "info");
      draw(); return;
    }
    const i = Number(b.dataset.voPick ?? b.dataset.voKeep), d = doubts[i];
    if (b.dataset.voPick !== undefined) {
      const v = seg.el.value, to = b.dataset.v;
      if (v.slice(d.at, d.at + d.said.length) !== d.said) { toast("ข้อความถูกแก้ไปแล้ว — แก้ในช่องได้เลย", "info"); return; }
      const pre = /[ก-๛]$/.test(v.slice(0, d.at)) && /^[A-Za-z0-9]/.test(to) ? " " : "", post = /^[ก-๛]/.test(v.slice(d.at + d.said.length)) ? " " : "";
      const word = pre + to + post, grow = word.length - d.said.length;
      seg.piece = seg.piece.slice(0, d.at - (seg.from + seg.text.length - seg.piece.length)) + word + seg.piece.slice(d.at - (seg.from + seg.text.length - seg.piece.length) + d.said.length);
      const cut = d.at - seg.from;
      seg.text = seg.text.slice(0, cut) + word + seg.text.slice(cut + d.said.length);
      doubts = doubts.map((x) => (x.at > d.at ? { ...x, at: x.at + grow } : x));
      doubts.splice(i, 1);
      put(seg.el, v.slice(0, d.at) + word + v.slice(d.at + d.said.length));
    } else doubts.splice(i, 1);
    draw();
  });
  // ย้ายช่องระหว่างฟัง → จบประโยคเดิมลงช่องเดิม แล้วเริ่มฟังช่องใหม่
  document.addEventListener("focusin", (e) => { if (!on || !mic.isConnected || e.target.tagName !== "TEXTAREA") return; const t = target(); if (t !== cur && rec) { cur = t; try { rec.stop(); } catch { /* จบไปแล้ว */ } } }, life);
  document.addEventListener("visibilitychange", () => { if (on && document.visibilityState === "hidden") stop(); }, life);
  /** เริ่มเคสใหม่/ปิดหน้าต่าง → ทิ้งประโยคที่ยังแปลงไม่เสร็จ ไม่ให้ไปลงเคสถัดไป */
  const clear = () => { if (rec) rec.drop = true; seg = null; doubts = []; stop(); };
  return { stop: () => { if (on) stop(); }, clear, destroy: () => { clear(); off.abort(); } };
}
