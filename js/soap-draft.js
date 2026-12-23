/* =====================================================================
 * js/soap-draft.js — ร่าง SOAP Note จากแบบบันทึกที่กรอก (ฟังก์ชันล้วน ไม่แตะ DOM)
 *  ใช้เฉพาะข้อมูลที่กรอกจริง: ไม่คิดขนาดยา ไม่แต่งคำบอกเล่าของผู้ป่วย — ช่องที่ไม่มีข้อมูลเว้นว่าง
 *  ข้อความแต่ละบรรทัดใช้คำเดียวกับ composeSoapNote เพื่อไม่ให้ซ้ำสองรอบในข้อความ HOSxP
 * ===================================================================== */

import { arr, str, cleanTechChecks, clinicalLines, consultLine, drpDetailParts, formatTechCheckLines, outcomeMeta } from "./utils.js";
import { techVerdict } from "./constants.js";

export const SOAP_BOXES = Object.freeze(["subjective", "objective", "assessment", "plan"]);
const S = "subjective", O = "objective", A = "assessment", P = "plan";
/** ช่องของรายละเอียดแต่ละหัวข้อ ("แบบฟอร์ม.ช่อง" → S/O/A/P) — ที่ไม่ระบุ = A */
const PLACE = {
  "ADR.reaction": S, "ADR.onset": S,
  "OVERDOSE.ordered": O, "SUBDOSE.ordered": O, "ROUTE.current": O, "SELECTION.evidence": O, "MEDERROR.event": O, MEDREC: O, TECH: O,
  "OVERDOSE.recommended": P, "SUBDOSE.recommended": P, "OMISSION.recommended": P, "ROUTE.recommended": P, "INDICATION.recommended": P, "SELECTION.recommended": P,
  "DDI.management": P, "ADR.actions": P, "ADR.alternative": P, "ADHERENCE.plan": P, "MONITOR.detail": P, "MONITOR.result": P, "MEDERROR.prevention": P, "TECH.plan": P, DISCHARGE: P,
};
export const outcomeLine = (l) => (l.outcomeStatus ? `ผลการตอบรับ: ${outcomeMeta(l.outcomeStatus).th ?? outcomeMeta(l.outcomeStatus).label}` : "");
const flat = (t) => str(t).replace(/\s+/g, " ").trim();

/**
 * @param {object} l ค่าจาก form.read()
 * @param {string[]} drugs ยาทั้งหมดของปัญหานี้
 * @param {{outcome?: boolean}} [stated] ผลตอบรับที่ผู้ใช้เลือกเองแล้ว (ค่าเริ่มต้นของฟอร์มไม่ใส่ให้)
 * @returns {{subjective: string[], objective: string[], assessment: string[], plan: string[]}} บรรทัดของแต่ละช่อง
 */
export function draftSoap(l, drugs = [], stated = {}) {
  const out = { [S]: [], [O]: [], [A]: [], [P]: [] };
  const drp = arr(l.drpCategories), tech = cleanTechChecks(l.techChecks), names = drugs.filter(Boolean).join(", ");
  if (!drp.length && !arr(l.interventions).length && !tech.length) return out;
  const { pt, vals } = clinicalLines(l);
  if (pt.length) out[O].push(pt.join(", "));
  if (vals.length) out[O].push(vals.join(", "));
  if (drp.length || tech.length) out[A].push(`${names || "-"} — ${drp.length ? drp.join(", ") : "ประเมินเทคนิคการใช้ยา"}`);
  out[O].push(...formatTechCheckLines(l));
  if (!drp.length) for (const c of tech) { const v = techVerdict(c); if (v.k !== "none") out[A].push(v.label); }
  out[S].push(consultLine(l));
  const groups = drpDetailParts(l).filter((g) => g.key !== "CONSULT");
  for (const g of groups) {
    for (const x of g.parts) out[PLACE[`${g.key}.${x.id}`] ?? PLACE[g.key] ?? A].push(groups.length > 1 ? `${g.name}: ${x.text}` : x.text);
  }
  out[P].push(...str(l.clinicalNote).split("\n"));
  if (arr(l.interventions).length) out[P].push(`การจัดการ: ${arr(l.interventions).join(", ")}`);
  if (stated.outcome) out[P].push(outcomeLine(l));
  for (const k of SOAP_BOXES) out[k] = [...new Set(out[k].map(flat).filter(Boolean))];
  return out;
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
