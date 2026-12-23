/* =====================================================================
 * js/adr-assess.js — แบบประเมินแพ้ยา / ADR: ตรรกะ (ฟังก์ชันล้วน ไม่แตะ DOM)
 *   ลำดับเวลา · Naranjo อัตโนมัติพร้อมเหตุผล · WHO-UMC · เกณฑ์ SJS/DRESS/Anaphylaxis · การป้องกันได้ · ไทม์ไลน์
 *   ต้นแบบ: CLINICAL-DECISION-SUPPORT-PharmaKPNHospital (src/logic/causality.ts)
 *   ทุกคำตอบที่ระบบเสนอเป็นค่าแนะนำ — เภสัชกรแก้ทับได้เสมอ และข้อมูลไม่พอ = ไม่สรุปให้
 *   วันที่เก็บเป็น "YYYY-MM-DD" หรือ "YYYY-MM-DDTHH:MM" (ทราบเวลา)
 * ===================================================================== */
import { ico } from "./icons.js";

const str = (v) => (v === null || v === undefined ? "" : String(v));
const arr = (v) => (Array.isArray(v) ? v : []);
const esc = (s) => str(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clip = (s, n) => str(s).replace(/\s+/g, " ").trim().slice(0, n);
const H = 36e5, DAY = 864e5;

/** ชนิดปฏิกิริยา (Rawlins–Thompson A/B และ Gell–Coombs I–IV) */
export const ADR_RX = [
  { k: "A", label: "Type A: จากฤทธิ์ยา คาดการณ์ได้" }, { k: "B", label: "Type B: ไม่เกี่ยวกับฤทธิ์ยา" },
  { k: "B1", label: "Type B · I (IgE-mediated)" }, { k: "B2", label: "Type B · II (cytotoxic)" }, { k: "B3", label: "Type B · III (immune complex)" }, { k: "B4", label: "Type B · IV (T-cell, delayed)" },
];
/** เกณฑ์ Serious ADR */
export const SERIOUS = ["เสียชีวิต", "อันตรายถึงชีวิต", "ต้องนอนโรงพยาบาลหรือนอนนานขึ้น", "พิการหรือไร้ความสามารถถาวร", "ความผิดปกติแต่กำเนิด", "ต้องรักษาเพื่อป้องกันความเสียหายถาวร"];
export const HPVC = [{ k: "sent", label: "รายงานแล้ว" }, { k: "pending", label: "รอรายงาน" }, { k: "notreq", label: "ไม่ต้องรายงาน" }];
const TRIG_IDS = ["vitk", "nalox", "fluma", "protam", "antih", "adren", "dextr", "antidiar", "inr", "glu", "k", "cr", "lft", "plt", "stop", "rash", "fall", "bleed", "admit"];
export const ADR_SEV = ["ไม่รุนแรง", "ปานกลาง", "รุนแรง (Serious)"];
const PREV_N = 7, ALT_IDS = ["infect", "disease", "otherdrug", "food", "contrast", "organ", "none"];
const CRIT_N = { sjs: 6, dress: 6, ana: 5 };
export const CRIT_NAME = { sjs: "SJS / TEN", dress: "DRESS", ana: "Anaphylaxis" };

/* ---------- วันที่ ---------- */
const DT = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;
/** → { t (ms), timed, day } หรือ null ถ้าไม่ใช่วันที่จริง (ไม่ทราบเวลา = 08:00 สำหรับวางตำแหน่งเท่านั้น) */
export function parseDT(s) {
  const m = DT.exec(str(s));
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map((x) => (x === undefined ? null : Number(x)));
  const dt = new Date(y, mo - 1, d, h ?? 8, mi ?? 0);
  if (dt.getMonth() !== mo - 1 || dt.getDate() !== d || (h ?? 0) > 23 || (mi ?? 0) > 59) return null;
  return { t: dt.getTime(), timed: h !== null, day: Math.round(Date.UTC(y, mo - 1, d) / DAY) };
}
const p2 = (n) => String(n).padStart(2, "0");
export function fmtDT(s, short = false) {
  const p = parseDT(s);
  if (!p) return "";
  const d = new Date(p.t);
  return `${d.getDate()}/${d.getMonth() + 1}${short ? "" : `/${String(d.getFullYear() + 543).slice(2)}`}${p.timed ? ` ${p2(d.getHours())}:${p2(d.getMinutes())}` : ""}`;
}
/** a ก่อน b หรือไม่: -1 ก่อน · 0 เท่ากัน/วันเดียวกันแต่ไม่ทราบเวลา · 1 หลัง */
function cmp(a, b) {
  if (a.timed && b.timed) return Math.sign(a.t - b.t);
  return Math.sign(a.day - b.day);
}
/** ระยะเวลาจากเริ่มยาถึงเกิดอาการ → { txt, neg, unsure, h } หรือ null */
export function latency(drug, ev) {
  const a = parseDT(drug?.start), b = parseDT(ev?.onset);
  if (!a || !b) return null;
  const timed = a.timed && b.timed, c = cmp(a, b);
  if (c > 0) return { txt: "เริ่มยาหลังเกิดอาการ", short: "", neg: true, unsure: false, h: (b.t - a.t) / H };
  if (timed) {
    const mins = Math.round((b.t - a.t) / 6e4), h = mins / 60;
    const short = mins < 60 ? `${mins} นาที` : h < 48 ? `${Math.round(h * 10) / 10} ชั่วโมง` : `${Math.round(h / 24)} วัน`;
    return { txt: `${short}หลังเริ่มยา`, short, neg: false, unsure: false, h };
  }
  if (c === 0) return { txt: "วันเดียวกับที่เริ่มยา (ไม่ทราบเวลา)", short: "ภายในวันเดียวกัน", neg: false, unsure: true, h: null };
  return { txt: `${b.day - a.day} วันหลังเริ่มยา`, short: `${b.day - a.day} วัน`, neg: false, unsure: false, h: (b.day - a.day) * 24 };
}

/* ---------- ทำความสะอาดก่อนบันทึก ---------- */
const dateOr = (v) => (parseDT(v) ? str(v) : "");
export function cleanAssess(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const keep = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== "" && v !== false));
  const out = {};
  const drugs = arr(raw.drugs).map((d) => ({ name: clip(d?.name, 120), dose: clip(d?.dose, 80), start: dateOr(d?.start), stop: dateOr(d?.stop), suspect: !!d?.suspect })).filter((d) => d.name).slice(0, 12).map(keep);
  const events = arr(raw.events).map((e) => ({ desc: clip(e?.desc, 160), onset: dateOr(e?.onset), better: dateOr(e?.better), sev: ADR_SEV.includes(e?.sev) ? e.sev : "" })).filter((e) => e.desc || e.onset).slice(0, 6).map(keep);
  const labs = arr(raw.labs).map((l) => ({ name: clip(l?.name, 40), date: dateOr(l?.date), value: clip(l?.value, 40) })).filter((l) => l.name && l.value).slice(0, 15).map(keep);
  if (drugs.length) out.drugs = drugs;
  if (events.length) out.events = events;
  if (labs.length) out.labs = labs;
  let alt = ALT_IDS.filter((id) => arr(raw.alt).includes(id));
  if (alt.length > 1) alt = alt.filter((x) => x !== "none");
  if (alt.length) out.alt = alt;
  const altNote = clip(raw.altNote, 200), hx = clip(raw.hx, 200);
  if (altNote) out.altNote = altNote;
  if (hx) out.hx = hx;
  const crit = {};
  for (const [k, n] of Object.entries(CRIT_N)) {
    const on = [...new Set(arr(raw.crit?.[k]).map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < n).sort((a, b) => a - b);
    if (on.length) crit[k] = on;
  }
  if (Object.keys(crit).length) out.crit = crit;
  const prev = Array.from({ length: PREV_N }, (_, i) => (["Y", "N"].includes(arr(raw.prev)[i]) ? raw.prev[i] : ""));
  if (prev.some(Boolean)) out.prev = prev;
  if (ADR_RX.some((x) => x.k === raw.rx)) out.rx = raw.rx;
  const serious = [...new Set(arr(raw.serious).map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < SERIOUS.length).sort((x, y) => x - y);
  if (serious.length) out.serious = serious;
  const trig = TRIG_IDS.filter((id) => arr(raw.trig).includes(id));
  if (trig.length) out.trig = trig;
  if (HPVC.some((x) => x.k === raw.hpvc)) out.hpvc = raw.hpvc;
  if (out.hpvc === "sent" && dateOr(raw.hpvcDate)) out.hpvcDate = dateOr(raw.hpvcDate);
  const note = clip(raw.note, 400);
  if (note) out.note = note;
  return Object.keys(out).length ? out : null;
}

/* ---------- ความรู้ตามกลุ่มยา ---------- */
const ruleOf = (name, rules) => arr(rules).find((r) => r.re.test(name)) ?? null;
/** คำแนะนำของยาที่สงสัย (กลุ่มยาละ 1 รายการ) */
export function refAdvice(a, rules) {
  const seen = new Set(), out = [];
  for (const d of arr(a?.drugs)) {
    if (!d.suspect || !d.name || /triferdine/i.test(d.name)) continue; // ไอโอดีนในวิตามิน ไม่ใช่ยาฆ่าเชื้อ
    // ยาสูตรผสม: ดูทีละตัวยา
    for (const part of [d.name, ...d.name.split(/[/+]/)]) {
      const r = ruleOf(part, rules);
      if (!r || seen.has(r.key)) continue;
      seen.add(r.key);
      out.push({ drug: d.name, key: r.key, cls: r.cls, struct: r.struct, avoid: r.avoid, use: r.use, cite: r.cite });
    }
  }
  return out;
}

/* ---------- Naranjo อัตโนมัติ ---------- */
/** อาการที่ผู้ตรวจเห็น/วัดได้ (หลักฐานรูปธรรม) — ไม่รวมอาการที่ผู้ป่วยบอกอย่างเดียว เช่น คัน คลื่นไส้ */
const OBJECTIVE = /ผื่น|ลมพิษ|urticaria|rash|บวม|edema|ตุ่มน้ำ|หลุดลอก|แผล|เยื่อบุ|ความดัน\S*(?:ต่ำ|ตก|สูง)|ไข้|เหลือง|wheez|stridor|ต่ำ|สูง|ลดลง|เลือดออก|ไตวาย|ตับอักเสบ|ชัก|sjs|dress|anaphyla/i;
const NO_ALLERGY = /^\s*(?:ไม่มี|ปฏิเสธ|ไม่เคย|ไม่แพ้|-+\s*$|(?:no|none|nka|nkda|nil)(?![a-z]))/i;
const key5 = (n) => str(n).trim().toLowerCase().replace(/[\s/(].*$/, "");
export function autoNaranjo(a, rules = []) {
  const out = {}, set = (n, v, why) => { out[n] ??= { v, why }; };
  const drugs = arr(a?.drugs).filter((d) => d.name), sus = drugs.filter((d) => d.suspect), timed = sus.filter((d) => parseDT(d.start));
  const events = arr(a?.events), ev = events.find((e) => parseDT(e.onset)) ?? null;
  if (!sus.length && !events.length) return out;

  const adv = refAdvice(a, rules);
  if (adv.length && events.some((e) => e.desc)) set(1, "Y", `${[...new Set(adv.map((x) => x.drug))].join(", ")} มีข้อมูลปฏิกิริยาในฐานความรู้ (${adv[0].cls}) — ยืนยันว่าตรงกับอาการนี้`);

  if (ev && timed.length) {
    const lat = timed.map((d) => ({ d, l: latency(d, ev) }));
    const hit = lat.find((x) => !x.l.neg && !x.l.unsure), same = lat.find((x) => x.l.unsure);
    if (hit) set(2, "Y", `อาการเกิด ${hit.l.txt} (${hit.d.name})`);
    else if (same) set(2, "", `เริ่ม ${same.d.name} วันเดียวกับที่เกิดอาการ — ใส่เวลา หรือเลือกคำตอบเอง`);
    else set(2, "N", "อาการเกิดก่อนเริ่มยาที่สงสัย");

    const on = parseDT(ev.onset), better = parseDT(ev.better);
    const stopped = timed.map((d) => ({ d, s: parseDT(d.stop) })).filter((x) => x.s).sort((x, y) => x.s.t - y.s.t)[0];
    if (stopped && better) {
      if (cmp(stopped.s, better) <= 0) set(3, "Y", `อาการดีขึ้น ${fmtDT(ev.better)} หลังหยุด ${stopped.d.name} ${fmtDT(stopped.d.stop)}`);
      else set(3, "U", "อาการดีขึ้นก่อนหยุดยา จึงสรุปผลการหยุดยาไม่ได้");
    }

    // ให้ยาซ้ำ = ยาเดิมที่หยุดไปแล้วหลังเกิดอาการ แล้วเริ่มใหม่ (ปรับขนาดต่อเนื่องไม่นับ)
    const names = [...new Set(timed.map((d) => d.name.trim().toLowerCase()))];
    let re = false;
    for (const k of names) {
      const rows = drugs.filter((d) => d.name.trim().toLowerCase() === k && parseDT(d.start)).sort((x, y) => parseDT(x.start).t - parseDT(y.start).t);
      const i = rows.findIndex((d, j) => j > 0 && parseDT(rows[j - 1].stop) && cmp(parseDT(rows[j - 1].stop), parseDT(d.start)) < 0 && cmp(on, parseDT(d.start)) < 0);
      if (i < 0) continue;
      re = true;
      const st = parseDT(rows[i].start), again = events.some((e) => { const o = parseDT(e.onset); return o && cmp(st, o) <= 0; });
      set(4, again ? "Y" : "N", again ? `ให้ ${rows[i].name} ซ้ำ ${fmtDT(rows[i].start)} แล้วเกิดอาการอีก` : `ให้ ${rows[i].name} ซ้ำ ${fmtDT(rows[i].start)} ไม่มีอาการซ้ำที่บันทึกไว้ — ยืนยันว่าเฝ้าดูนานพอ`);
    }
    if (!re) set(4, "U", "ไม่ได้ให้ยาที่สงสัยซ้ำ");
  }

  const alt = arr(a?.alt);
  if (alt.length) {
    const none = alt.length === 1 && alt[0] === "none";
    set(5, none ? "N" : "Y", none ? "พิจารณาแล้วไม่พบสาเหตุอื่น" : `มีสาเหตุอื่นที่เป็นไปได้ ${alt.filter((x) => x !== "none").length} ข้อ`);
  } else set(5, "", "เลือก “สาเหตุอื่น” ด้านบนก่อน (มีผลต่อคะแนนมาก)");
  set(6, "U", "ไม่มีการให้ยาหลอกในเวชปฏิบัติ");
  const labs = arr(a?.labs).filter((l) => l.name && l.value);
  if (labs.some((l) => /level|ระดับยา|trough|peak|conc/i.test(l.name))) set(7, "", "มีผลระดับยา — เทียบกับช่วงเป็นพิษแล้วเลือกเอง");
  else set(7, "U", "ไม่มีผลตรวจระดับยาในเลือด");
  const dose = new Map();
  for (const d of sus) if (d.dose) dose.set(key5(d.name), new Set([...(dose.get(key5(d.name)) ?? []), d.dose.toLowerCase().replace(/\s+/g, "")]));
  if ([...dose.values()].some((x) => x.size > 1)) set(8, "", "มีการปรับขนาดยา — อาการเปลี่ยนตามขนาดยาหรือไม่");
  else set(8, "U", "ไม่มีการปรับขนาดยาที่บันทึกไว้");

  const hx = str(a?.hx).trim();
  if (hx) {
    if (NO_ALLERGY.test(hx)) set(9, "N", "ประวัติระบุว่าไม่เคยแพ้ยา");
    else {
      const low = hx.toLowerCase(), same = sus.find((d) => key5(d.name).length > 3 && low.includes(key5(d.name)));
      const words = hx.split(/[^A-Za-z-]+/).filter((w) => w.length > 3), keys = new Set(adv.map((x) => x.key));
      const cls = same ? null : words.find((w) => { const r = ruleOf(w, rules); return r && keys.has(r.key); });
      if (same) set(9, "Y", `เคยมีประวัติแพ้ ${same.name}`);
      else if (cls) set(9, "Y", `เคยแพ้ ${cls} ซึ่งเป็นยากลุ่มเดียวกัน — ยืนยันว่าอาการคล้ายกัน`);
      else set(9, "", "มีประวัติแพ้ยาอื่น — เป็นยาคล้ายกันหรือไม่");
    }
  } else set(9, "", "ยังไม่ระบุประวัติแพ้ยา");

  const obj = events.find((e) => OBJECTIVE.test(noNeg(e.desc)));
  if (obj) set(10, "Y", `พบ/วัดได้จากการตรวจ: ${obj.desc}${labs.length ? ` · แล็บ ${[...new Set(labs.map((l) => l.name))].join(", ")}` : ""}`);
  else if (events.some((e) => e.desc)) set(10, "", labs.length ? "มีผลแล็บ — ผลนี้ยืนยันอาการหรือไม่" : "เป็นอาการที่ผู้ป่วยบอก — มีผลตรวจยืนยันหรือไม่");
  return out;
}
/** คำตอบที่ใช้จริง: ที่เภสัชกรเลือก มาก่อนที่ระบบเสนอ → ["Y","N","U",""] 10 ข้อ */
export function naranjoAnswers(auto, manual) {
  return Array.from({ length: 10 }, (_, i) => arr(manual)[i] || auto?.[i + 1]?.v || "");
}

/* ---------- WHO-UMC ---------- */
export function whoUmc(a, naranjo) {
  const A = (n) => arr(naranjo)[n - 1] || "";
  if (!arr(a?.drugs).some((d) => d.suspect && d.name) || !arr(a?.events).some((e) => e.desc)) return { k: "unclass", en: "Unclassifiable", th: "ยังจำแนกไม่ได้", why: "ยังไม่มีข้อมูลยาที่สงสัยหรืออาการ" };
  if (A(2) === "N") return { k: "unlikely", en: "Unlikely", th: "ไม่น่าใช่", why: "ลำดับเวลาไม่สอดคล้อง — อาการเกิดก่อนได้รับยา" };
  if (A(2) !== "Y") return { k: "cond", en: "Conditional", th: "รอข้อมูลเพิ่ม", why: "ยังไม่มีลำดับเวลาที่ชัดเจน" };
  if (A(5) === "N" && A(3) === "Y" && A(4) === "Y") return { k: "certain", en: "Certain", th: "ใช่แน่นอน", why: "ลำดับเวลาสอดคล้อง · ไม่มีสาเหตุอื่น · ดีขึ้นเมื่อหยุดยา · เกิดซ้ำเมื่อให้ยาใหม่" };
  if (A(5) === "N" && A(3) === "Y") return { k: "probable", en: "Probable / Likely", th: "น่าจะใช่", why: "ลำดับเวลาสอดคล้อง · ไม่น่าเกิดจากสาเหตุอื่น · ดีขึ้นเมื่อหยุดยา" };
  return { k: "possible", en: "Possible", th: "อาจจะใช่", why: "ลำดับเวลาสอดคล้อง แต่อาจอธิบายได้จากสาเหตุอื่น หรือยังไม่มีผลของการหยุดยา" };
}

/* ---------- เกณฑ์คัดกรองปฏิกิริยารุนแรง ---------- */
const noNeg = (t) => str(t).replace(/(?:ไม่มี|ไม่พบ|ปฏิเสธ|ไม่)\s*(?:อาการ)?\s*[^\s,;]+/g, " ");
/** ข้อที่ข้อมูลในฟอร์มรองรับแล้ว → { sjs:[..], dress:[..], ana:[..] } */
export function critAuto(a) {
  const t = noNeg(arr(a?.events).map((e) => e.desc).join(" , ")).toLowerCase();
  const sus = arr(a?.drugs).filter((d) => d.suspect);
  const lat = arr(a?.events).flatMap((e) => sus.map((d) => latency(d, e))).filter((l) => l && !l.neg && l.h !== null);
  const eos = arr(a?.labs).some((l) => /^eos/i.test(str(l.name).trim()) && Number(str(l.value).replace(/,/g, "").match(/\d+(?:\.\d+)?/)?.[0]) > 700);
  const pick = (list) => list.flatMap((ok, i) => (ok ? [i] : []));
  return {
    sjs: pick([/ตุ่มน้ำ|ผื่นพอง|หลุดลอก|bulla|blister|\bsjs\b|\bten\b/.test(t), /ปากและตา|เยื่อบุ.*(?:ตา.*ปาก|ปาก.*ตา)/.test(t), /nikolsky/.test(t), false, /target/.test(t), /แสบตา|เจ็บผิว/.test(t)]),
    dress: pick([/ผื่น|rash/.test(t) && lat.some((l) => l.h >= 14 * 24 && l.h <= 56 * 24), false, /ต่อมน้ำเหลือง/.test(t), eos, /ตับอักเสบ|ไตวาย/.test(t), false]),
    ana: pick([lat.some((l) => l.h <= 2), /ลมพิษ|urticaria|คัน|บวม|angioedema|ผื่น/.test(t), /หายใจ(?:ลำบาก|ไม่ออก)|แน่นหน้าอก|หอบ|wheez|stridor/.test(t), /ความดัน\S*(?:ต่ำ|ตก)|ช็อก|shock|หมดสติ|hypotension/.test(t), /ปวดบิด|อาเจียนซ้ำ/.test(t)]),
  };
}
/** Anaphylaxis: เฉียบพลัน + ≥ 2 ระบบ หรือเฉียบพลัน + ความดันตก (NIAID/FAAN) — ลมพิษเฉียบพลันอย่างเดียวไม่เข้าเกณฑ์ */
export function critFlags(crit) {
  const on = (k) => arr(crit?.[k]);
  const ana = on("ana"), sys = ana.filter((i) => i > 0).length;
  return [
    { k: "sjs", hits: on("sjs").length, total: 6, met: on("sjs").length >= 3 || (on("sjs").includes(0) && on("sjs").includes(1)) },
    { k: "dress", hits: on("dress").length, total: 6, met: on("dress").length >= 4 },
    { k: "ana", hits: ana.length, total: 5, met: ana.includes(0) && (sys >= 2 || ana.includes(3)) },
  ].map((x) => ({ ...x, name: CRIT_NAME[x.k] }));
}

/* ---------- การป้องกันได้ (Schumock–Thornton) ---------- */
/** เกณฑ์ Serious ที่เสนอจากเกณฑ์คัดกรองที่เข้า → { ข้อ: เหตุผล } */
export function seriousAuto(crit) {
  const met = critFlags(crit).filter((f) => f.met).map((f) => f.name);
  return met.length ? { 1: `เข้าเกณฑ์ ${met.join(", ")}` } : {};
}
/** สถานะรายงาน HPVC: เลือกเองมาก่อน · Type B หรือ Serious ที่ยังไม่เลือก = "รอรายงาน" */
export function hpvcOf(a) {
  if (a?.hpvc) return { k: a.hpvc, auto: false };
  return str(a?.rx).startsWith("B") || arr(a?.serious).length ? { k: "pending", auto: true } : { k: "", auto: false };
}
export const rxLabel = (a) => ADR_RX.find((x) => x.k === a?.rx)?.label ?? "";
export function preventability(prev, auto = {}) {
  const ans = Array.from({ length: PREV_N }, (_, i) => arr(prev)[i] || auto[i + 1] || "");
  const yes = ans.filter((x) => x === "Y").length, n = ans.filter(Boolean).length;
  if (yes) return { ans, k: "prev", th: "ป้องกันได้", en: "Preventable" };
  if (n === PREV_N) return { ans, k: "not", th: "ป้องกันไม่ได้", en: "Not preventable" };
  return { ans, k: "pending", th: "ยังประเมินไม่ครบ", en: "" };
}

/* ---------- ตรวจวันที่ผิด ---------- */
export function assessIssues(a, today = "") {
  const out = [], T = parseDT(today);
  const late = (s, what) => { const p = parseDT(s); if (p && T && p.day > T.day) out.push(`${what} ${fmtDT(s)} อยู่หลังวันที่บันทึก`); };
  for (const d of arr(a?.drugs)) {
    const n = d.name || "ยา", s = parseDT(d.start), e = parseDT(d.stop);
    if (s && e && cmp(s, e) > 0) out.push(`${n}: วันหยุดยาอยู่ก่อนวันเริ่มยา`);
    late(d.start, `${n}: วันเริ่มยา`);
  }
  for (const x of arr(a?.events)) {
    const n = x.desc || "อาการ", s = parseDT(x.onset), e = parseDT(x.better);
    if (s && e && cmp(s, e) > 0) out.push(`${n}: วันที่ดีขึ้นอยู่ก่อนวันที่เกิดอาการ`);
    late(x.onset, `${n}: วันที่เกิดอาการ`); late(x.better, `${n}: วันที่ดีขึ้น`);
  }
  return out;
}

/* ---------- ไทม์ไลน์ ---------- */
/** ช่วงเวลา + ตำแหน่ง (%) ของยา/อาการ/แล็บ — null ถ้ายังไม่มีวันที่ */
export function timelineModel(a, today = "") {
  const drugs = arr(a?.drugs).filter((d) => d.name && parseDT(d.start)), events = arr(a?.events).filter((e) => parseDT(e.onset)), labs = arr(a?.labs).filter((l) => l.name && l.value && parseDT(l.date));
  const pts = [...drugs.flatMap((d) => [d.start, d.stop]), ...events.flatMap((e) => [e.onset, e.better]), ...labs.map((l) => l.date)].map(parseDT).filter(Boolean);
  if (!drugs.length && !events.length) return null;
  const T = parseDT(today), ongoing = drugs.some((d) => !parseDT(d.stop));
  let lo = Math.min(...pts.map((p) => p.t)), hi = Math.max(...pts.map((p) => p.t));
  // ยาที่ยังใช้อยู่ลากถึงวันที่บันทึก — ถ้าบันทึกย้อนหลังนานมากไม่ยืดจนอ่านไม่ออก
  if (ongoing && T && T.t > hi) hi = Math.min(T.t, hi + Math.max((hi - lo) * 0.6, 2 * DAY));
  const hour = hi - lo <= 2.5 * DAY && pts.some((p) => p.timed);
  const pad = Math.max((hi - lo) * 0.06, hour ? H : 12 * H);
  lo -= pad; hi += pad;
  const pos = (t) => Math.max(0, Math.min(100, ((t - lo) / (hi - lo)) * 100));
  const bar = (s, e) => { const l = pos(s), r = e === null ? 100 : pos(e); return { left: l, width: Math.max(r - l, 1.6) }; };
  const first = events[0] ?? null;
  const rows = drugs.map((d) => ({ type: d.suspect ? "suspect" : "other", name: d.name, dose: d.dose ?? "", from: d.start, to: d.stop ?? "", open: !parseDT(d.stop), lat: d.suspect && first ? latency(d, first) : null, ...bar(parseDT(d.start).t, parseDT(d.stop)?.t ?? null) }))
    .sort((x, y) => (x.type === y.type ? parseDT(x.from).t - parseDT(y.from).t : x.type === "suspect" ? -1 : 1));
  const evs = events.map((e) => ({ name: e.desc || "อาการ", from: e.onset, to: e.better ?? "", open: !parseDT(e.better), sev: e.sev ?? "", ...bar(parseDT(e.onset).t, parseDT(e.better)?.t ?? null) }));
  const byLab = new Map();
  for (const l of labs) byLab.set(l.name, [...(byLab.get(l.name) ?? []), { x: pos(parseDT(l.date).t), date: l.date, value: l.value }]);
  // ขีดบอกเวลา: ไม่เกิน 6 ขีด เพื่อให้อ่านได้บนมือถือ
  const ticks = [], unit = hour ? H : DAY, span = (hi - lo) / unit;
  const step = (hour ? [1, 2, 3, 6, 12, 24] : [1, 2, 3, 5, 7, 14, 30, 60, 90, 180, 365]).find((s) => span / s <= 6) ?? Math.ceil(span / 6);
  const d0 = new Date(Math.min(...pts.map((p) => p.t))); d0.setHours(hour ? 0 : 8, 0, 0, 0);
  for (let i = 0; i < 400; i++) {
    const t = new Date(d0); hour ? t.setHours(i * step) : t.setDate(d0.getDate() + (i * step));
    if (t.getTime() > hi) break;
    if (t.getTime() < lo) continue;
    ticks.push({ x: pos(t.getTime()), label: hour ? `${p2(t.getHours())}:00` : `${t.getDate()}/${t.getMonth() + 1}`, sub: hour && (t.getHours() === 0 || !ticks.length) ? `${t.getDate()}/${t.getMonth() + 1}` : "" });
  }
  return { rows, events: evs, labs: [...byLab].map(([name, pts2]) => ({ name, pts: pts2.sort((x, y) => x.x - y.x) })), ticks, hour, lo, hi, onset: evs[0]?.left ?? null, better: evs[0] && !evs[0].open ? evs[0].left + evs[0].width : null };
}

const pc = (n) => `${Math.round(n * 100) / 100}%`;
/** ภาพไทม์ไลน์ (HTML) — ใช้ในแบบประเมิน การ์ดประวัติ และใบพิมพ์ */
export function timelineHtml(a, today = "") {
  const m = timelineModel(a, today);
  if (!m) return "";
  const range = (r) => `${fmtDT(r.from)}${r.open ? "" : ` – ${fmtDT(r.to)}`}`;
  const drug = (r, i) => `<li class="atl-row is-${r.type}" style="--i:${i}"><p class="atl-lab"><b>${esc(r.name)}</b>${r.dose ? ` <span>${esc(r.dose)}</span>` : ""} <span>${range(r)}${r.open ? " · ยังใช้อยู่" : ""}</span>${r.lat ? ` <em class="${r.lat.neg ? "is-neg" : ""}">${esc(r.lat.neg ? r.lat.txt : `เกิดอาการ ${r.lat.txt}`)}</em>` : ""}</p>
    <div class="atl-track"><i class="atl-bar${r.open ? " is-open" : ""}" style="left:${pc(r.left)};width:${pc(r.width)}"></i></div></li>`;
  const ev = (r, i) => `<li class="atl-row is-event" style="--i:${i}"><p class="atl-lab"><b>${ico("alert")} ${esc(r.name)}</b> <span>เริ่ม ${fmtDT(r.from)}${r.open ? " · ยังไม่ระบุวันที่ดีขึ้น" : ` · ดีขึ้น ${fmtDT(r.to)}`}</span></p>
    <div class="atl-track"><i class="atl-bar${r.open ? " is-open" : ""}" style="left:${pc(r.left)};width:${pc(r.width)}"></i><i class="atl-dot is-onset" style="left:${pc(r.left)}"></i>${r.open ? "" : `<i class="atl-dot is-better" style="left:${pc(r.left + r.width)}"></i>`}</div></li>`;
  const lab = (l, i) => `<li class="atl-row is-lab" style="--i:${i}"><p class="atl-lab"><b>${ico("flask")} ${esc(l.name)}</b> <span>${l.pts.map((p) => `${esc(p.value)} (${fmtDT(p.date, true)})`).join(" · ")}</span></p>
    <div class="atl-track">${l.pts.map((p) => `<i class="atl-dot is-lab" style="left:${pc(p.x)}"></i>`).join("")}</div></li>`;
  // เส้นบอกวัน/วันเกิดอาการอยู่ในช่องกราฟเท่านั้น (ไม่ทับตัวหนังสือ)
  const guide = `${m.ticks.map((t) => `<s style="left:${pc(t.x)}"></s>`).join("")}${m.onset !== null ? `<s class="is-onset" style="left:${pc(m.onset)}"></s>` : ""}${m.better !== null ? `<s class="is-better" style="left:${pc(m.better)}"></s>` : ""}`;
  const list = [...m.rows.map(drug), ...m.events.map((r, i) => ev(r, m.rows.length + i)), ...m.labs.map((l, i) => lab(l, m.rows.length + m.events.length + i))];
  const kinds = [m.rows.some((r) => r.type === "suspect") && ["suspect", "ยาที่สงสัย"], m.rows.some((r) => r.type === "other") && ["other", "ยาอื่นที่ใช้ร่วม"], m.events.length && ["event", "ช่วงที่มีอาการ"], m.events.some((e) => !e.open) && ["better", "ดีขึ้น"], m.labs.length && ["lab", "แล็บ"]].filter(Boolean);
  return `<figure class="atl" aria-label="ไทม์ไลน์การได้รับยาและอาการ">
    <figcaption class="atl-legend">${kinds.map(([k, t]) => `<span><i class="atl-key is-${k}"></i>${t}</span>`).join("")}</figcaption>
    <div class="atl-plot">
      <ul class="atl-rows">${list.join("").replaceAll('<div class="atl-track">', `<div class="atl-track">${guide}`)}</ul>
      <div class="atl-axis" aria-hidden="true">${m.ticks.map((t) => `<span style="left:${pc(t.x)}">${t.label}${t.sub ? `<small>${t.sub}</small>` : ""}</span>`).join("")}</div>
    </div></figure>`;
}

/** ไทม์ไลน์แบบตัวอักษรสำหรับ HOSxP: = ใช้ยา · X เริ่มมีอาการ · o ดีขึ้น · + แล็บ (ชื่อไว้ท้ายแถว จึงไม่เยื้องเพราะชื่อยาวไม่เท่ากัน) */
export function asciiTimeline(a, today = "") {
  const m = timelineModel(a, today), W = 34;
  if (!m) return [];
  const col = (x) => Math.max(0, Math.min(W - 1, Math.round((x / 100) * (W - 1))));
  const row = (fn, tail) => `|${Array.from({ length: W }, (_, i) => fn(i)).join("")}| ${tail}`;
  const L = m.rows.map((r) => { const s = col(r.left), e = r.open ? W - 1 : col(r.left + r.width); return row((i) => (i >= s && i <= e ? "=" : "."), `${r.type === "suspect" ? "* " : ""}${r.name} ${fmtDT(r.from)} - ${r.open ? "ยังใช้อยู่" : fmtDT(r.to)}`); });
  m.events.forEach((r) => { const s = col(r.left), e = r.open ? -1 : Math.max(col(r.left + r.width), s + 1); L.push(row((i) => (i === s ? "X" : i === e ? "o" : "."), `${r.name} เริ่ม ${fmtDT(r.from)}${r.open ? "" : ` ดีขึ้น ${fmtDT(r.to)}`}`)); });
  m.labs.forEach((l) => { const at = new Set(l.pts.map((p) => col(p.x))); L.push(row((i) => (at.has(i) ? "+" : "."), `${l.name} ${l.pts.map((p) => `${p.value} (${fmtDT(p.date, true)})`).join(", ")}`)); });
  L.push("(สัญลักษณ์: * ยาที่สงสัย, [=] ใช้ยา, [X] เริ่มมีอาการ, [o] ดีขึ้น, [+] แล็บ)");
  return L;
}

/** สรุปสั้นสำหรับการ์ด/ข้อความ HOSxP → ข้อความเป็นท่อน ๆ */
export function assessParts(a, naranjo) {
  const x = cleanAssess(a);
  if (!x) return [];
  const out = [], sus = arr(x.drugs).filter((d) => d.suspect), con = arr(x.drugs).filter((d) => !d.suspect);
  const dr = (d) => `${d.name}${d.start ? ` เริ่ม ${fmtDT(d.start)}` : ""}${d.stop ? ` หยุด ${fmtDT(d.stop)}` : ""}`;
  if (sus.some((d) => d.start)) out.push(`ได้รับยา: ${sus.map(dr).join(", ")}`);
  const evs = arr(x.events).filter((e) => e.onset);
  if (evs.length) out.push(`เกิดอาการ: ${evs.map((e) => { const l = sus.map((d) => latency(d, e)).find((y) => y && !y.neg); return `${evs.length > 1 ? `${e.desc ?? "อาการ"} ` : ""}${fmtDT(e.onset)}${l ? ` (${l.txt})` : ""}${e.better ? ` ดีขึ้น ${fmtDT(e.better)}` : ""}`; }).join(", ")}`);
  if (con.length) out.push(`ยาที่ใช้ร่วม: ${con.map((d) => d.name).join(", ")}`);
  const w = whoUmc(x, naranjo);
  if (w.k !== "unclass") out.push(`WHO-UMC: ${w.en} (${w.th})`);
  const met = critFlags(x.crit).filter((f) => f.met);
  if (met.length) out.push(`เข้าเกณฑ์คัดกรอง ${met.map((f) => f.name).join(", ")}`);
  const pv = preventability(x.prev);
  if (pv.k !== "pending") out.push(`การป้องกันได้: ${pv.th}`);
  if (x.rx) out.push(rxLabel(x));
  if (arr(x.serious).length) out.push(`Serious ADR: ${x.serious.map((i) => SERIOUS[i]).join(", ")}`);
  const hv = hpvcOf(x);
  if (hv.k) out.push(`HPVC: ${HPVC.find((h) => h.k === hv.k).label}${x.hpvcDate ? ` ${fmtDT(x.hpvcDate)}` : ""}`);
  if (x.note) out.push(`สรุป: ${x.note}`);
  return out;
}

/* =====================================================================
 *  เติมอัตโนมัติจาก SOAP
 * ===================================================================== */
const TH_MONTH = ["มค", "กพ", "มีค", "เมย", "พค", "มิย", "กค", "สค", "กย", "ตค", "พย", "ธค"];
const TH_FULL = ["มกรา", "กุมภา", "มีนา", "เมษา", "พฤษภา", "มิถุนา", "กรกฎา", "สิงหา", "กันยา", "ตุลา", "พฤศจิกา", "ธันวา"];
const MON = "(ม\\.?ค\\.?|ก\\.?พ\\.?|มี\\.?ค\\.?|เม\\.?ย\\.?|พ\\.?ค\\.?|มิ\\.?ย\\.?|ก\\.?ค\\.?|ส\\.?ค\\.?|ก\\.?ย\\.?|ต\\.?ค\\.?|พ\\.?ย\\.?|ธ\\.?ค\\.?|(?:มกรา|กุมภา|มีนา|เมษา|พฤษภา|มิถุนา|กรกฎา|สิงหา|กันยา|ตุลา|พฤศจิกา|ธันวา)(?:คม|ยน|พันธ์)?)";
const TIME = "(?:\\s*(?:เวลา|เวลาประมาณ|@)?\\s*([01]?\\d|2[0-3])[:.]([0-5]\\d)(?!\\d)(?:\\s*น\\.?)?)?";
const DATE_RE = () => new RegExp(`(?<![\\d/.])(?:(\\d{1,2})\\/(\\d{1,2})(?:\\/(\\d{4}|\\d{2}))?(?![\\d/])|(\\d{1,2})\\s*${MON}\\s*(\\d{4}|\\d{2})?(?!\\d)|(วันนี้|เมื่อวาน(?:นี้)?|เมื่อเช้า|เช้านี้))${TIME}`, "g");
const NOT_DATE_POST = /^\s*(?:tabs?|เม็ด|mg|g\b|ml|ซีก|mmhg|ครั้ง|%|เท่า|ช้อน)/i;
const DATE_PRE = /(?:วันที่|เมื่อ|ตั้งแต่|เริ่ม(?:ยา)?|หยุด(?:ยา)?|วัน|date|on|off|start|ถึง|[-–])\s*$/i;

/** วันที่ทั้งหมดในข้อความ → [{ i, end, v }] — ปีที่ไม่ได้พิมพ์ = ครั้งล่าสุดที่ไม่เกินวันที่บันทึก */
export function datesIn(text, ref) {
  const R = parseDT(str(ref).slice(0, 10)), out = [];
  if (!R) return out;
  const rd = new Date(R.t);
  for (const m of str(text).matchAll(DATE_RE())) {
    const i = m.index, end = i + m[0].length;
    let d, mo, y = m[3] ?? m[6];
    if (m[7]) { const x = new Date(R.t); if (/เมื่อวาน/.test(m[7])) x.setDate(x.getDate() - 1); d = x.getDate(); mo = x.getMonth() + 1; y = String(x.getFullYear()); }
    else if (m[1]) {
      d = Number(m[1]); mo = Number(m[2]);
      if (y === undefined && (!DATE_PRE.test(text.slice(Math.max(0, i - 14), i)) || NOT_DATE_POST.test(text.slice(end)))) continue; // "1/2 เม็ด" · "120/80"
    } else {
      const k = m[5].replace(/\./g, "");
      d = Number(m[4]); mo = TH_MONTH.indexOf(k) + 1 || TH_FULL.findIndex((f) => k.startsWith(f)) + 1;
    }
    let yr;
    if (y === undefined) {
      yr = rd.getFullYear();
      const p = parseDT(`${yr}-${p2(mo)}-${p2(d)}`);
      if (p && p.day > R.day) yr--;
    } else { yr = Number(y); if (y.length === 2) yr = yr >= 43 ? 2500 + yr : 2000 + yr; if (yr > 2400) yr -= 543; }
    const v = `${yr}-${p2(mo)}-${p2(d)}${m[8] !== undefined ? `T${p2(m[8])}:${m[9]}` : ""}`;
    const p = parseDT(v);
    if (!p || p.day > R.day || R.day - p.day > 3 * 366) continue; // วันที่ไม่มีจริง / หลังวันที่บันทึก / ปีผิด
    out.push({ i, end, v });
  }
  return out;
}

const SX = /ผื่น\S*|ลมพิษ|urticaria|rash|คัน(?:ตาม\S*|ทั่ว\S*)?|(?:ปาก|หน้า|ตา|ลิ้น|เปลือกตา)\s*บวม|บวม(?:ที่)?(?:ริมฝีปาก|ปาก|หน้า|ตา)\S*|angioedema|anaphylaxis|ตุ่มน้ำ\S*|ผิวหนังหลุดลอก|หายใจ(?:ลำบาก|ไม่ออก)|แน่นหน้าอก|ตัวเหลือง\S*|\bSJS\b|\bDRESS\b/i;
const K_BETTER = /ดีขึ้น|ยุบ|หาย(?!ใจ)|จางลง|ทุเลา|improv|resolv/gi;
const K_STOP = /หยุด(?!หายใจ)|งด(?:ยา)?|\boff\b|\bd\/c\b|\bstop(?:ped)?\b|\bhold\b/gi;
const K_START = /เริ่ม(?!มี|เกิด|คัน|ผื่น|บวม|เป็น|ดี)|ได้รับ|ได้ยา|ให้ยา|กินยา|ฉีด|infus|\bdrip\b|\bload\b|\bday\s*1\b|\bd1\b|\bstart(?:ed)?\b/gi;
const K_ONSET = new RegExp(`${SX.source}|(?:มี|เกิด)อาการ(?:แพ้|ผิดปกติ)|แพ้ยา`, "gi");
const K_SKIP = /นัด|ติดตาม|follow|f\/u|เสนอ|แนะนำ|พิจารณา|ขอให้|admit|รับไว้|เคย|ประวัติ/i;
const OTHER_SX = /ไข้|ไอ(?!ค)|เหนื่อย|ปวด|ท้องเสีย|แผล/;
/** ยาที่ใช้รักษาอาการแพ้ — ไม่ใช่ยาที่ได้รับก่อนเกิดอาการ */
const RESCUE = /chlorphen|\bcpm\b|cetirizine|loratadine|hydroxyzine|diphenhydramine|dexameth|hydrocort|prednis|adrenaline|epinephrine|calamine|triamcinolone|betameth/i;
const LINK = /^[\s,.\-–:()]*(?:(?:ต่อมา|และ|แล้ว|จึง|เช้า|บ่าย|เย็น|คืน|วันที่|เมื่อ|พอ|หลังจากนั้น|จากนั้น|ก็)[\s,.\-–:()]*)*$/;
const TOOK = /(?:ได้|กิน|ใช้|ให้|รับ|ทาน|(?<![a-z])on|start)\s*(?:ยา)?\s*$/i;
/** "ใช้ enalapril มา 2 ปี" · "ครบ 7 วัน" — วันที่ที่ตามมาไม่ใช่วันเริ่มยา */
const FOR_LONG = /(?:มา|ครบ|นาน|ได้)\s*(?:แล้ว)?\s*\d+\s*(?:ปี|เดือน|สัปดาห์|วัน)/;
/** "หลังฉีด 5 นาที คัน" — วันที่/เวลาหน้าประโยคเป็นของการได้ยา ไม่ใช่ของอาการ */
const AFTER_N = /หลัง(?:จาก)?\s*(?:ได้รับ|ได้|เริ่ม|ให้|กิน|ฉีด)(?:ยา)?[^\d]{0,24}\d{1,3}\s*(?:วัน|ชม|ชั่วโมง|นาที|min|hr)/i;
/** "ผื่นลมพิษขึ้นวันที่" → "ผื่นลมพิษ" */
const sxText = (t) => { const m = SX.exec(t); return m ? clip(m[0].replace(/(?<=\S{3})(?:ยุบ|จางลง|ดีขึ้น|วันที่|แล้ว|เมื่อ).*$/, "").replace(/(?<=\S{3})ขึ้น(?=$|ทั้ง|ที่|ตาม)/, ""), 160) : ""; };
const DOSE_TXT = /^\s*(\d[\d.,]*\s*(?:mg|mcg|µg|g|iu|units?|ml|meq|กรัม|มก\.?)(?![a-z])(?:\/(?:kg|day|dose|ml|hr?|วัน)(?![a-z]))*(?:\s*(?:iv|im|sc|po|od|bid|tid|qid|hs|ac|pc|prn|stat|drip|infusion|push|q\s*\d{1,2}\s*(?:hr?s?|ชม\.?))(?![a-z]))*)/i;
const lastHit = (re, t) => { let k = -1; for (const m of t.matchAll(re)) k = m.index; return k; };
const strip = (t) => t.replace(/ให้ประวัติ/g, (x) => " ".repeat(x.length)).replace(/(?:ไม่มี|ไม่พบ|ปฏิเสธ|ไม่)\s*(?:อาการ)?\s*(?:ผื่น\S*|คัน\S*|ลมพิษ|บวม\S*|\S*บวม|หายใจลำบาก|ดีขึ้น|หาย|ยุบ|ได้หยุด|หยุด|แพ้ยา)/g, (x) => " ".repeat(x.length));

/**
 * อ่านลำดับเวลาจาก SOAP: วันเริ่ม/หยุดยา · วันที่เกิดอาการ/ดีขึ้น · ประวัติแพ้ยา · ยาที่ใช้ร่วม
 * คำไม่ชัดว่าวันที่เป็นของอะไร = ไม่เติม
 * @param {{S?:string,O?:string,A?:string,P?:string}} soap
 * @param {{date:string, suspects?:string[], mentions?:(t:string)=>{name:string,start:number,end:number}[], reaction?:string}} ctx
 */
export function assessFromSoap({ S = "", O = "", A = "", P = "" } = {}, { date, suspects = [], mentions = () => [], reaction = "" } = {}) {
  const sus = suspects.filter(Boolean), drugs = sus.map((name) => ({ name, suspect: true })), events = [];
  const same = (x, y) => key5(x) === key5(y);
  const drugRow = (name) => { let d = drugs.find((x) => same(x.name, name)); if (!d) { d = { name, suspect: !sus.length }; drugs.push(d); } return d; };
  const setDate = (o, k, v) => { if (!o[k]) o[k] = v; };
  const text = [S, O, A].join("\n");
  const last = { d: null };

  // "ได้ naproxen 18/12" = วันได้รับยา แม้ต้นประโยคมีคำว่าแพ้ยา/ผื่น
  const tookAt = (t) => mentions(t).filter((h) => !RESCUE.test(h.name) && TOOK.test(t.slice(0, h.start)) && !FOR_LONG.test(t.slice(h.end))).pop()?.start ?? -1;

  for (const [sec, raw] of [["S", S], ["O", O], ["A", A], ["P", P]]) for (const line0 of str(raw).split(/\n|;/)) {
    const line = strip(line0), ds = datesIn(line, date);
    if (!ds.length) continue;
    const has = (t) => [K_BETTER, K_STOP, K_START, K_ONSET].some((re) => lastHit(re, t) >= 0);
    const head = line.slice(0, ds[0].i);
    // "12/12 เริ่มยา 14/12 ผื่นขึ้น" (วันที่นำหน้า) หรือ "เริ่มยา 12/12 ผื่นขึ้น 14/12" (วันที่ตามหลัง)
    const dateFirst = !has(head) && tookAt(head) < 0 && !OTHER_SX.test(head) && !K_SKIP.test(head.replace(/^\s*[^\s:]*\s*:/, "")) && has(line.slice(ds[ds.length - 1].end));
    const isRange = (n) => n + 1 < ds.length && /^\s*(?:-|–|ถึง|to)\s*(?:วันที่\s*)?$/i.test(line.slice(ds[n].end, ds[n + 1].i));
    ds.forEach((x, n) => {
      // ช่วงวันที่ "12/12/69 - 14/12/69" = เริ่ม–หยุดของยาตัวเดียวกัน
      if (n && isRange(n - 1)) { if (last.d) setDate(last.d, "stop", x.v); return; }
      let seg = dateFirst ? line.slice(isRange(n) ? ds[n + 1].end : x.end, ds[n + (isRange(n) ? 2 : 1)]?.i ?? line.length) : line.slice(n ? ds[n - 1].end : 0, x.i);
      // "ต่อมาวันที่ 12/12 มีผื่น" ในบรรทัดที่เขียนคำก่อนวันที่ → ดูคำแรกหลังวันที่
      const after = !dateFirst && LINK.test(seg) && !isRange(n);
      if (after) seg = line.slice(x.end, ds[n + 1]?.i ?? line.length);
      seg = seg.split(/ครั้งนี้|รอบนี้/).pop(); // "เคยแพ้ … ครั้งนี้ได้ …" → เฉพาะเหตุการณ์ครั้งนี้
      last.d = null;
      let took = -1;
      if (K_SKIP.test(seg) || (sec === "P" && !/แล้ว/.test(seg))) return; // แผน/นัด/ประวัติเดิม
      const at = { better: lastHit(K_BETTER, seg), stop: lastHit(K_STOP, seg), start: lastHit(K_START, seg), onset: lastHit(K_ONSET, seg) };
      if (!dateFirst && !after) {
        const k = tookAt(seg);
        // "มีผื่นหลังได้ ceftriaxone 12/12" — ไม่ชัดว่าเป็นวันได้ยาหรือวันเกิดอาการ → ไม่เติม
        if (k > at.onset && at.onset >= 0 && /หลัง(?:จาก)?\s*(?:ได้|กิน|ใช้|ให้|รับ|ทาน)\s*(?:ยา)?\s*$/.test(seg.slice(0, k)) && Math.max(at.start, at.stop, at.better) < at.onset) return;
        if (k > at.start) { at.start = k; took = k; }
      }
      const kinds = dateFirst ? Object.keys(at).filter((k) => at[k] >= 0) : Object.entries(at).filter(([, v]) => v >= 0).sort((p, q) => (after ? p[1] - q[1] : q[1] - p[1])).slice(0, 1).map(([k]) => k);
      const ms = mentions(seg).filter((h) => !RESCUE.test(h.name) && (took < 0 || kinds[0] !== "start" || h.start >= took));
      if (kinds.includes("start") && kinds.includes("onset") && AFTER_N.test(seg.slice(0, at.onset))) {
        kinds.splice(kinds.indexOf("onset"), 1);
        if (!events.length) events.push({ desc: sxText(seg) });
      }
      if (!kinds.length && ms.length === 1 && (isRange(n) || (TOOK.test(seg.slice(0, ms[0].start)) && !FOR_LONG.test(seg.slice(ms[0].end))))) kinds.push("start");
      const better = kinds.includes("better");
      for (const k of kinds) {
        if (k === "start" || k === "stop") {
          const list = ms.length ? ms.map((h) => h.name) : sus.length === 1 && !RESCUE.test(seg) ? [sus[0]] : [];
          list.forEach((name) => { const d = drugRow(name); setDate(d, k, x.v); if (k === "start") last.d = d; });
        } else if (k === "onset" && !better) {
          const desc = sxText(seg);
          const e = events.find((y) => !y.onset || y.desc === desc);
          if (e) setDate(e, "onset", x.v); else events.push({ desc, onset: x.v });
        } else if (k === "better" && (SX.test(seg) || !OTHER_SX.test(seg))) {
          const e = events.find((y) => !y.better && (!SX.test(seg) || y.desc.slice(0, 4) === sxText(seg).slice(0, 4))) ?? events.find((y) => !y.better);
          if (e) e.better = x.v; else events.push({ desc: sxText(seg), better: x.v });
        }
      }
    });
  }
  if (!reaction && !events.length) { const m = SX.exec(strip(text.split("\n").filter((l) => !/เคย|ประวัติ/.test(l)).join("\n"))); if (m) events.push({ desc: sxText(m[0]) }); }
  if (reaction) { if (events.length === 1) events[0].desc = reaction; else if (!events.length) events.push({ desc: reaction }); }

  // "3 วันหลังได้ยา" + รู้วันใดวันหนึ่ง → คำนวณอีกวัน (เฉพาะหน่วยวัน หรือชั่วโมงเมื่อรู้เวลา)
  const rel = /(\d{1,3})\s*(วัน|days?|ชม\.?|ชั่วโมง|hrs?|นาที|min)\s*(?:หลัง|after)\s*(?:จาก)?\s*(?:ได้|เริ่ม|ให้|กิน|ฉีด|รับ|start)/i.exec(text) ?? /หลัง(?:จาก)?(?:ได้รับ|ได้|เริ่ม|ให้|กิน|ฉีด)(?:ยา)?[^\n,;\d]{0,24}?(\d{1,3})\s*(วัน|days?|ชม\.?|ชั่วโมง|hrs?|นาที|min)(?![ก-๛])/i.exec(text);
  const d0 = drugs.filter((d) => d.suspect), e0 = events[0];
  if (rel && d0.length === 1 && e0) {
    const n = Number(rel[1]), day = /วัน|day/i.test(rel[2]), ms = day ? n * DAY : /นาที|min/i.test(rel[2]) ? n * 6e4 : n * H;
    const shift = (s, sg) => { const p = parseDT(s); if (!p || (!day && !p.timed)) return ""; const t = new Date(p.t); day ? t.setDate(t.getDate() + sg * n) : t.setTime(p.t + sg * ms); const ymd = `${t.getFullYear()}-${p2(t.getMonth() + 1)}-${p2(t.getDate())}`; return day ? ymd : `${ymd}T${p2(t.getHours())}:${p2(t.getMinutes())}`; };
    if (d0[0].start && !e0.onset) { const v = shift(d0[0].start, 1), R = parseDT(date); if (v && (!R || parseDT(v).day <= R.day)) e0.onset = v; }
    else if (!d0[0].start && e0.onset) { const v = shift(e0.onset, -1); if (v) d0[0].start = v; }
  }

  // ยาอื่นที่กล่าวถึงใน S/O = ยาที่ใช้ร่วม (ไม่รวมยาแก้แพ้ และยาที่เขียนเป็นประวัติแพ้)
  const so = `${S}\n${O}`, HX = /(?:ประวัติ(?:การ)?แพ้ยา|เคยแพ้(?:ยา)?|drug allergy)\s*[:=]?\s*([^\n;,]{2,80})/i.exec(so);
  for (const h of mentions(so)) {
    if (RESCUE.test(h.name) || drugs.some((d) => same(d.name, h.name)) || /แพ้\s*(?:ยา)?\s*$/.test(so.slice(Math.max(0, h.start - 12), h.start)) || (HX && h.start >= HX.index && h.start < HX.index + HX[0].length)) continue;
    drugs.push({ name: h.name, suspect: false });
  }
  // ขนาด/วิธีใช้ = คัดตามที่เขียนต่อท้ายชื่อยาใน S/O เท่านั้น · เขียนไว้หลายขนาด = ไม่เติม
  const doses = new Map();
  for (const h of mentions(so)) {
    if (HX && h.start >= HX.index && h.start < HX.index + HX[0].length) continue;
    // mentions คืนชื่อละ 1 ตำแหน่ง → หาคำเดียวกันที่เขียนซ้ำด้วย
    const word = so.slice(h.start, h.end), low = so.toLowerCase(), k = key5(h.name);
    for (let i = word ? low.indexOf(word.toLowerCase()) : -1; i >= 0; i = low.indexOf(word.toLowerCase(), i + word.length)) {
      const m = DOSE_TXT.exec(so.slice(i + word.length));
      if (m) doses.set(k, [...(doses.get(k) ?? []), m[1].trim().replace(/\s+/g, " ")]);
    }
  }
  for (const d of drugs) { const l = doses.get(key5(d.name)); if (l && new Set(l.map((x) => x.toLowerCase().replace(/\s/g, ""))).size === 1) d.dose = l[0]; }
  const pos = HX?.[1]?.trim() ?? "";
  const neg = /ปฏิเสธ(?:ประวัติ)?(?:การ)?แพ้ยา|ไม่(?:มีประวัติ|เคย)(?:การ)?แพ้ยา|\bnkda\b|\bnka\b|no known (?:drug )?allerg/i.test(so) || /^(?:ไม่มี|ปฏิเสธ|-|no\b|none\b)/i.test(pos);
  const hx = neg ? "ปฏิเสธการแพ้ยา" : pos;
  return { drugs: drugs.slice(0, 12), events: events.slice(0, 6), hx: clip(hx, 200) };
}
