/* =====================================================================
 * js/soap-draft.js — เรียบเรียงแบบบันทึกเป็นประโยคของ S/O/A/P (ฟังก์ชันล้วน ไม่แตะ DOM)
 *  เล่าตามลำดับ: ปัญหา → สาเหตุ → ข้อเสนอ → สิ่งที่ทำ → ผลตอบรับ
 *  ใช้เฉพาะข้อมูลที่กรอกจริงและคงคำ/ตัวเลขตามที่กรอก: ไม่คิดขนาดยา ไม่แต่งคำบอกเล่าของผู้ป่วย — ไม่มีข้อมูล = เว้นว่าง
 *  ใช้ร่วมกันทั้งช่อง SOAP ในหน้าบันทึกและข้อความ HOSxP (composeSoapNote) จึงไม่ซ้ำกันสองรอบ
 * ===================================================================== */

import { arr, str, cleanDrpDetails, cleanTechChecks, clinicalLines, drpDetailParts, formatTechCheckLines, outcomeMeta } from "./utils.js";
import { DRP_CATEGORIES, techVerdict } from "./constants.js";

export const SOAP_BOXES = Object.freeze(["subjective", "objective", "assessment", "plan"]);
const S = "subjective", O = "objective", A = "assessment", P = "plan";
export const outcomeLine = (l) => (l.outcomeStatus ? `ผลการตอบรับ: ${outcomeMeta(l.outcomeStatus).th ?? outcomeMeta(l.outcomeStatus).label}` : "");
const flat = (t) => str(t).replace(/\s+/g, " ").trim();
/** ก, ข และค */
const list = (v) => (v.length > 1 ? `${v.slice(0, -1).join(", ")} และ${/^[ก-๙]/.test(v[v.length - 1]) ? "" : " "}${v[v.length - 1]}` : v.join(""));
/** ชื่อค่าทางคลินิก: "SCr 2.1" → "scr" */
const valueName = (v) => str(v).replace(/\s*\d.*$/, "").toLowerCase();
/** ข้อความ low (ตัวพิมพ์เล็ก) มีคำนี้อยู่แล้วหรือไม่ — ตัวเลขต้องตรงทั้งตัว ("CrCl 2" ไม่ใช่ "CrCl 25") */
export function hasText(low, t) {
  const u = flat(t).toLowerCase();
  if (!u) return false;
  for (let at = low.indexOf(u); at >= 0; at = low.indexOf(u, at + 1)) {
    const b = low[at - 1] ?? "", e = low.slice(at + u.length, at + u.length + 2);
    if (!(/^[\d.]/.test(u) && /[\d.]/.test(b)) && !(/\d$/.test(u) && /^(?:\d|\.\d)/.test(e)) && !(/^[a-z]/.test(u) && /[a-z]/.test(b))) return true;
  }
  return false;
}

/* ประโยคของแต่ละแบบฟอร์ม: [ช่อง, [[รหัสช่อง, ข้อความเมื่อต่อจากข้อความนำ, ข้อความเมื่อขึ้นประโยคเอง], ...]]
   v = ค่าของช่องนั้น · d = ชื่อยา · r = รายละเอียดทั้งแบบฟอร์ม */
const DOSE = [
  [O, [["ordered", (v, d) => `ได้รับคำสั่งใช้ ${d} ขนาด ${v}`]]],
  [A, [["causes", (v) => `เนื่องจาก${v}`, (v) => `ทั้งนี้ เนื่องจาก${v}`], ["basis", (v) => `เมื่อประเมินจาก ${v}`, (v) => `ประเมินจาก ${v}`]]],
  [P, [["recommended", (v, d) => `เสนอปรับขนาด ${d} เป็น ${v}`]]],
];
const STORY = {
  OVERDOSE: DOSE, SUBDOSE: DOSE,
  DDI: [
    [A, [["pairDrug", (v) => `กับ ${v}`, (v) => `ยาที่เกิดปฏิกิริยาด้วยคือ ${v}`], ["level", (v) => `ระดับ ${v}`, (v) => `ปฏิกิริยาระหว่างยาอยู่ในระดับ ${v}`], ["effect", (v) => `ผลที่อาจเกิดคือ ${v}`]]],
    [P, [["management", (v) => `แนวทางจัดการปฏิกิริยาระหว่างยาคือ ${v}`]]],
  ],
  ADR: [
    [S, [["reaction", (v, d) => `ผู้ป่วยมีอาการ ${v} หลังได้รับ ${d}`], ["onset", (v) => `(ระยะเวลาหลังได้รับยา: ${v})`, (v, d) => `ระยะเวลาหลังได้รับ ${d} จนเกิดอาการ: ${v}`]]],
    [A, [["seriousness", (v) => `ความรุนแรงของอาการ: ${v}`], ["adrOutcome", (v) => `ผลของ ADR ขณะนี้: ${v}`]]],
    [P, [["actions", (v) => `ดำเนินการ${v}`], ["alternative", (v) => `โดยแนะนำใช้ ${v} แทน`, (v, d) => `แนะนำใช้ ${v} แทน ${d}`]]],
  ],
  OMISSION: [
    [A, [["relatedDrug", (v, _d, r) => `${/ซ้ำ/.test(r.kind ?? "") ? "ยาที่ซ้ำซ้อนคือ" : /ลืม/.test(r.kind ?? "") ? "ยาที่ขาดคือ" : "ยาที่เกี่ยวข้องคือ"} ${v}`]]],
    [P, [["recommended", (v) => `ข้อเสนอแนะ: ${v}`]]],
  ],
  ROUTE: [
    [O, [["current", (v, d) => `ปัจจุบันได้รับ ${d} — ${v}`]]],
    [A, [["issues", (v) => `ประเด็นที่พบคือ ${v}`]]],
    [P, [["recommended", (v) => `ข้อเสนอแนะ: ${v}`]]],
  ],
  INDICATION: [
    [A, [["condition", (v) => `ภาวะ/ข้อบ่งใช้ที่เกี่ยวข้องคือ ${v}`]]],
    [P, [["recommended", (v) => `ข้อเสนอแนะ: ${v}`]]],
  ],
  SELECTION: [
    [O, [["evidence", (v, d) => `ข้อมูลประกอบการเลือกใช้ ${d}: ${v}`]]],
    [A, [["reasons", (v) => `เหตุผลคือ ${v}`]]],
    [P, [["recommended", (v) => `แนะนำใช้ ${v}`]]],
  ],
  MONITOR: [
    [A, [["items", (v) => `สิ่งที่ต้องติดตามคือ ${v}`]]],
    [P, [["detail", (v) => `แผนการติดตาม: ${v}`]]],
    [P, [["result", (v) => `ผลที่ได้ / แผนต่อไป: ${v}`]]],
  ],
  ADHERENCE: [
    [A, [["causes", (v) => `ปัญหาที่พบคือ ${v}`], ["relatedDrug", (v) => `ยาที่เกี่ยวข้องคือ ${v}`]]],
    [P, [["plan", (v) => `แก้ไขโดย${v}`]]],
  ],
  MEDERROR: [
    [O, [["event", (v) => `เหตุการณ์ที่พบ: ${v}`]]],
    [A, [["stage", (v) => `ในขั้นตอน${v}`, (v) => `ความคลาดเคลื่อนเกิดในขั้นตอน${v}`], ["types", (v) => `ลักษณะที่พบคือ ${v}`], ["ncc", (v) => `ระดับความรุนแรง NCC MERP ${v}`]]],
    [P, [["prevention", (v) => `แนวทางแก้ไข/ป้องกัน: ${v}`]]],
  ],
  MEDREC: [[O, [["stage", (v) => `ทบทวนยาเดิมช่วง${v}`], ["sources", (v) => `จาก${v}`, (v) => `ทบทวนยาเดิมจาก${v}`], ["homeMeds", (v) => `มียาเดิม ${v} รายการ`], ["discrepancies", (v) => `พบความคลาดเคลื่อน ${v} รายการ`], ["discType", (v) => `ลักษณะความคลาดเคลื่อนคือ ${v}`], ["intent", (v) => `ความคลาดเคลื่อนส่วนใหญ่: ${v}`]]]],
  DISCHARGE: [[P, [["recipient", (v) => `ให้คำปรึกษาก่อนจำหน่ายแก่${v}`], ["dischargeMeds", (v) => `ยากลับบ้าน ${v} รายการ`], ["topics", (v) => `ในหัวข้อ ${v}`, (v) => `ให้คำปรึกษาก่อนจำหน่ายในหัวข้อ ${v}`], ["materials", (v) => `สื่อที่ให้คือ ${v}`]]], [P, [["teachBack", (v) => `ผลการทวนกลับ (Teach-back): ${v}`], ["followUp", (v) => `การส่งต่อ: ${v}`]]]],
  TECH: [[O, [["who", (v) => `ผู้รับการประเมิน/สอนเทคนิคคือ ${v}`], ["barriers", (v) => `ข้อจำกัดที่พบคือ ${v}`]]], [O, [["note", (v) => `บันทึกเพิ่มเติมเรื่องเทคนิค: ${v}`]]], [P, [["plan", (v) => `แผนต่อเรื่องเทคนิคการใช้ยา: ${v}`]]]],
};
/** ข้อความนำของแต่ละปัญหา: ยา + ปัญหา (kind = ประเภทที่เลือกในแบบฟอร์ม ใช้แทนชื่อรวมของ DRP) */
const HEAD = {
  ADR: (d, v) => `ประเมินเป็น ${v} ที่เกี่ยวข้องกับ ${d}`,
  DDI: (d, v) => `${d} มี${v}`,
  OMISSION: (d, v) => `${d} พบปัญหา${v}`,
  INDICATION: (d, v) => (/^ขาด/.test(v) && !/ไม่มี/.test(v) ? `ผู้ป่วย${v} คือ ${d}` : `${d} พบปัญหา${v}`),
  ROUTE: (d, v) => `การใช้ ${d} พบปัญหา${v}`,
  SELECTION: (d, v) => `การใช้ ${d} พบปัญหา${v}`,
  MONITOR: (d, v) => `การใช้ ${d} ${v}`,
  ADHERENCE: (d, v) => `${v} — ยา ${d}`,
  MEDERROR: (d, v) => `พบ${v} ของ ${d}`,
};
const KINDS = ["ADR", "OMISSION", "INDICATION"];

/**
 * แปลงฟอร์มเป็นประโยคของ S/O/A/P พร้อมรหัสของข้อมูลแต่ละข้อ ("drp:…", "int:…", "val:scr", "d:OVERDOSE.recommended")
 * @param {object} l ค่าจาก form.read() หรือบันทึก DRP
 * @param {string[]} drugs ยาทั้งหมดของปัญหานี้
 * @param {{outcome?: boolean, keep?: (id: string, val: string, words: string[]) => boolean}} [o] outcome = ใส่ผลตอบรับ (ค่าเริ่มต้นของฟอร์มไม่ใส่ให้) · keep = เลือกว่าจะใส่ข้อไหน (words = คำที่ใช้ตรวจว่าเขียนไว้แล้ว) · known = ค่าที่เขียนไว้ใน SOAP แล้ว ("CrCl 25")
 * @returns {{items: Record<string, {text: string, els: string[]}[]>, els: Map<string, string>}} els = ทุกข้อที่มีในฟอร์ม (รหัส → ค่า)
 */
export function draftItems(l, drugs = [], { outcome = false, keep = () => true, known = () => false } = {}) {
  const items = { [S]: [], [O]: [], [A]: [], [P]: [] }, els = new Map();
  const drp = arr(l.drpCategories), ints = arr(l.interventions), tech = cleanTechChecks(l.techChecks), d = drugs.filter(Boolean).join(", ") || "ยาที่ใช้";
  if (!drp.length && !ints.length && !tech.length) return { items, els };
  const use = (id, val, words = [val]) => { els.set(id, val); return keep(id, val, words); };
  const put = (box, text, ids) => { const t = flat(text), had = items[box].find((x) => x.text === t); if (!t || !ids.length) return; if (had) had.els.push(...ids); else items[box].push({ text: t, els: [...ids] }); };
  const det = cleanDrpDetails(l.drpDetails);
  const { pt, vals } = clinicalLines(l);
  // O: ผู้ป่วยเป็นใคร ค่าที่เกี่ยวข้อง
  const ptOn = pt.filter((v) => use(`pt:${v.split(" ")[0]}`, v, [v.replace(/\s*(?:mL\/min|kg)$/, "")]));
  put(O, `ผู้ป่วย${/^CrCl/.test(ptOn[0] ?? "") ? "มี " : ""}${ptOn.join(" ")}`, ptOn.map((v) => `pt:${v.split(" ")[0]}`));
  const valOn = vals.filter((v) => use(`val:${valueName(v)}`, v));
  put(O, `ค่าทางคลินิกที่เกี่ยวข้อง: ${valOn.join(", ")}`, valOn.map((v) => `val:${valueName(v)}`));
  // S: เรื่องที่ปรึกษา
  const c = det.CONSULT;
  if (c?.ask) { if (use("consult", `${c.from ?? ""}|${c.ask}`, [c.ask])) put(S, `${c.from || "ทีม"}ปรึกษาเรื่อง ${c.ask}`, ["consult"]); }
  else if (c?.from && use("consult", c.from, [`รับปรึกษาจาก${c.from}`, `${c.from}ปรึกษา`])) put(S, `รับปรึกษาจาก${c.from}`, ["consult"]);
  /** ค่าในแบบฟอร์มที่อยู่ใน O แล้ว ไม่เล่าซ้ำใน A: "CrCl 25 mL/min, BW 50 kg" */
  const inO = (v) => { const m = /^(\S.*?)\s*(\d+(?:\.\d+)?)/.exec(v), low = flat([...ptOn, ...valOn].join(" , ")).toLowerCase(); const t = m && `${/^(?:bw|น้ำหนัก)$/i.test(m[1]) ? "น้ำหนัก" : m[1]} ${m[2]}`; return !!t && (hasText(low, t) || known(t)); };
  const value = (key, id) => {
    const v = det[key]?.[id];
    if (v === undefined || v === "") return null;
    if (Array.isArray(v)) return { val: v.join(", "), text: list(v), words: v };
    const t = String(v), num = typeof v === "number" || t.length < 3;
    if (id === "basis") { const left = t.split(/\s*,\s*/).filter((x) => !inO(x)); return { val: t, text: left.join(", "), words: [t] }; }
    return { val: t, text: t, words: num ? null : [t] };
  };
  /** ประโยคของแบบฟอร์มหนึ่ง (เฉพาะช่อง box) ต่อท้ายข้อความนำ lead */
  const tell = (key, box, lead = "", leadIds = []) => {
    let first = true;
    for (const [bx, parts] of STORY[key] ?? []) {
      if (bx !== box) continue;
      const ids = first ? [...leadIds] : [];
      let text = first ? lead : "";
      for (const [id, more, solo] of parts) {
        const x = value(key, id);
        if (!x) continue;
        const el = `d:${key}.${id}`, say = (text ? more : solo ?? more)(x.text, d, det[key]);
        if (!use(el, x.val, x.words ?? [say])) continue;
        ids.push(el);
        if (x.text) text += `${text ? " " : ""}${say}`;
      }
      first = false;
      if (text) put(box, text, ids);
    }
    if (first && lead) put(box, lead, leadIds);
  };
  const cats = DRP_CATEGORIES.filter((x) => drp.includes(x.value)), keys = Object.keys(det).filter((k) => k !== "CONSULT");
  // แบบฟอร์มของ DRP ที่ไม่ได้เลือกแล้ว/กิจกรรม → ไม่มีข้อความนำ
  const extra = keys.filter((k) => !cats.some((x) => x.key === k));
  for (const x of cats) { tell(x.key, S); tell(x.key, O); }
  for (const k of extra) { tell(k, S); tell(k, O); }
  // ผลประเมินเทคนิคการใช้ยา
  const lines = formatTechCheckLines(l), shown = tech.filter((t, n) => { const id = `tech:${t.device}`, on = use(id, lines[n]); if (on) put(O, lines[n], [id]); return on; });
  // A: แต่ละปัญหา 1 ประโยค
  let told = 0;
  for (const x of cats) {
    const kind = KINDS.includes(x.key) ? det[x.key]?.kind : "", name = kind || x.value, id = `drp:${x.value}`, on = use(id, name, [name]);
    tell(x.key, A, on ? `${told ? "นอกจากนี้ " : ""}${(HEAD[x.key] ?? ((a, b) => `${a} ${b}`))(d, name)}` : "", on ? [id] : []);
    if (on) told++;
    // Naranjo (เมื่อตอบครบ 10 ข้อ) และแบบประเมินแพ้ยา: คงข้อความมาตรฐาน 1 ข้อต่อบรรทัด
    if (x.key === "ADR") adrParts();
  }
  function adrParts() {
    const seen = {};
    for (const g of drpDetailParts({ drpDetails: { ADR: det.ADR } }, { hosxp: true })) for (const y of g.parts) {
      if (y.id !== "naranjo" && y.id !== "assess") continue;
      const n = seen[y.id] = (seen[y.id] ?? -1) + 1, el = `d:ADR.${y.id}${n ? `#${n}` : ""}`;
      if (use(el, y.text)) put(A, y.text, [el]);
    }
  }
  for (const k of extra) { tell(k, A); if (k === "ADR") adrParts(); }
  if (!cats.length && shown.length) {
    const v = shown.map((t) => techVerdict(t)).filter((t) => t.k !== "none").map((t) => t.label);
    put(A, `ประเมินเทคนิคการใช้ยา ${d}${v.length ? `: ${[...new Set(v)].join(", ")}` : ""}`, shown.map((t) => `tech:${t.device}`));
  }
  // P: ข้อเสนอ → สิ่งที่ทำ → ผลตอบรับ
  for (const k of [...cats.map((x) => x.key), ...extra]) tell(k, P);
  str(l.clinicalNote).split("\n").map(flat).filter(Boolean).forEach((t, n) => { if (use(`note:${n}`, t)) put(P, t, [`note:${n}`]); });
  const intOn = ints.filter((v) => use(`int:${v}`, v));
  put(P, `${intOn.length < ints.length ? "นอกจากนี้ " : ""}เภสัชกรได้${list(intOn)}`, intOn.map((v) => `int:${v}`));
  const res = outcome ? outcomeLine(l) : "";
  if (res && use("out", res)) put(P, res, ["out"]);
  return { items, els };
}
/** ร่างเต็มของฟอร์ม → บรรทัดของแต่ละช่อง */
export function draftSoap(l, drugs = [], o = {}) {
  const { items } = draftItems(l, drugs, o);
  return Object.fromEntries(SOAP_BOXES.map((k) => [k, items[k].map((x) => x.text)]));
}

/* ---------- ข้อความที่ผู้ใช้พิมพ์เอง: เติมคำเชื่อมให้อ่านต่อเนื่อง (เฉพาะฉบับเรียบเรียง/HOSxP — ข้อความต้นฉบับไม่ถูกแก้) ----------
   เติมคำเท่านั้น ไม่ตัด ไม่สลับ ไม่เปลี่ยนตัวเลข · ใส่เมื่อเป็นรูปประโยคที่แน่ใจ */
const LINKED = /(?:และ|แต่|โดย|ซึ่ง|แล้ว|ถ้า|หาก|รอ|เมื่อ|ให้|กรณี|หลัง|ก่อน|จน|ว่า|เพราะ|เนื่องจาก|เพื่อ|หรือ|[,:;(\-/•])$/;
const linkWord = (t, re, word) => t.replace(re, (m, a) => (LINKED.test(a.trim()) ? m : `${a.trimEnd()} ${word}`));
export function flowTyped(text, box, drugs = []) {
  return str(text).split("\n").map((raw) => {
    let t = raw;
    if (box === P) {
      t = linkWord(t, /((?:ปรึกษา|แจ้ง|รายงาน)แพทย์(?:เจ้าของไข้)?\s+)(?=(?:เสนอ|แนะนำ)(?!ให้แพทย์))/g, "โดย");
      t = linkWord(t, /(\S+\s+)(?=แพทย์(?:เจ้าของไข้)?(?:ไม่)?(?:ยอมรับ|เห็นด้วย|ปรับตาม)(?!บางส่วน))/g, "ซึ่ง");
    }
    if (box === A) {
      t = linkWord(t, /(ขนาด(?:ยา)?(?:สูง|ต่ำ)(?:เกินไป|เกิน|ไป)\s+)(?=ไม่ได้ปรับ(?:ขนาด(?:ยา)?)?ตาม)/g, "เนื่องจาก");
      t = linkWord(t, /(ขนาด(?:ยา)?(?:สูง|ต่ำ)(?:เกินไป|เกิน|ไป)\s+)(?=(?:crcl|egfr|scr)\s*[:=]?\s*\d)/gi, "เมื่อประเมินจาก ");
    }
    // ชื่อยาของเคสนี้ขึ้นต้นด้วยตัวพิมพ์ใหญ่ตามบัญชียา
    for (const d of drugs) { const w = /^[A-Z][a-z]{3,}/.exec(str(d))?.[0]; if (w) t = t.replace(new RegExp(`(?<![A-Za-z])${w.toLowerCase()}(?![A-Za-z])`, "g"), w); }
    return t;
  }).join("\n");
}

/**
 * ฟอร์มเปลี่ยนหลังร่างแล้ว → ปรับเฉพาะบรรทัดที่ระบบร่าง (บรรทัดที่ผู้ใช้พิมพ์/แก้/ลบเองคงไว้ตามเดิม)
 * @param {string} text ข้อความในช่องตอนนี้ @param {string[]} prev บรรทัดที่ร่างให้ครั้งก่อน @param {string[]} next บรรทัดของร่างใหม่
 */
export function mergeDraft(text, prev, next) {
  if (text.trim() === prev.join("\n")) return next.join("\n");
  const has = new Set(text.split("\n").map(flat)), add = next.filter((x) => !prev.includes(x) && !has.has(x)), out = [];
  let at = -1;
  for (const x of text.split("\n")) {
    const mine = prev.includes(flat(x));
    if (mine && !next.includes(flat(x))) { if (add.length) out.push(add.shift()); else { at = out.length; continue; } } else out.push(x);
    if (mine) at = out.length;
  }
  out.splice(at < 0 ? out.length : at, 0, ...add);
  return out.join("\n");
}
/** แทนบรรทัดที่ระบบร่างด้วยช่องว่างยาวเท่าเดิม (ตำแหน่งตัวอักษรไม่เลื่อน) — ตัวอ่าน SOAP จะเห็นเฉพาะที่ผู้ใช้พิมพ์ */
export function maskDraft(text, lines) {
  if (!lines.size) return text;
  const t = text.split("\n").map((x) => (lines.has(flat(x)) ? " ".repeat(x.length) : x)).join("\n");
  return t.trim() ? t : "";
}
