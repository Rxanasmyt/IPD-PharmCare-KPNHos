/* =====================================================================
 * js/roles.js — บทบาทงานเภสัชกรบริบาลผู้ป่วยใน (ฟังก์ชันล้วน ไม่แตะ DOM)
 *  เชิงรุก: ประเมินเทคนิคยาพิเศษ · ประเมินแพ้ยา/ADR · ตรวจ DRP ของยาที่ผู้ป่วยได้รับ
 *  รับปรึกษา: Consult จากแพทย์ พยาบาล และทีมสหวิชาชีพ
 *  ใช้ร่วมกันใน Dashboard · รายงาน · ประวัติ · งานวันนี้ เพื่อให้นับตรงกันทุกที่
 * ===================================================================== */

import { DRP_CATEGORIES, DRP_DETAIL_FORMS, techScore, techVerdict } from "./constants.js";
import { hpvcOf } from "./adr-assess.js";
import { arr, str, techDevice } from "./utils.js";

const drpValue = (key) => DRP_CATEGORIES.find((d) => d.key === key).value;
const ADR = drpValue("ADR"), ADHERENCE = drpValue("ADHERENCE");

export const ROLES = Object.freeze([
  { k: "tech", icon: "🫁", kind: "เชิงรุก", label: "ประเมินเทคนิคยาพิเศษ", short: "เทคนิคยาพิเศษ", color: "#7C3AED" },
  { k: "adr", icon: "allergy", kind: "เชิงรุก", label: "ประเมินแพ้ยา / ADR", short: "แพ้ยา / ADR", color: "#BE123C" },
  { k: "drp", icon: "review", kind: "เชิงรุก", label: "ตรวจ DRP ของยาที่ได้รับ", short: "ตรวจ DRP", color: "#0E7C78" },
  { k: "consult", icon: "🤝", kind: "รับปรึกษา", label: "รับ Consult จากทีม", short: "รับ Consult", color: "#0369A1" },
]);

/** DRP ที่นับเป็นการตรวจยา — ไม่รวม ADR และ Adherence ที่มาจากการประเมินเทคนิค (นับในบทบาทของตัวเองแล้ว) */
const reviewDrps = (l) => arr(l?.drpCategories).filter((d) => d !== ADR && !(arr(l.techChecks).length && d === ADHERENCE));
/** บทบาทของบันทึก 1 รายการ (มีได้มากกว่า 1 เช่น แพทย์ปรึกษาเรื่องแพ้ยา) */
export function rolesOf(l) {
  const out = [], drps = arr(l?.drpCategories), tech = arr(l?.techChecks).length > 0, consult = l?.detectionSource === "Consult";
  if (tech) out.push("tech");
  if (drps.includes(ADR)) out.push("adr");
  if (!consult && reviewDrps(l).length) out.push("drp");
  if (consult) out.push("consult");
  return out;
}

const RECHECK = DRP_DETAIL_FORMS.TECH.fields.find((f) => f.id === "plan").options[0]; // ประเมินซ้ำก่อนจำหน่าย
const when = (l) => `${str(l.serviceDate)}|${String(l._createdMs ?? 0).padStart(15, "0")}`;
/** งานที่ต้องตามต่อของบันทึกชุดหนึ่ง: เทคนิคที่ยังต้องประเมินซ้ำ (ดูครั้งล่าสุดของ AN + อุปกรณ์) และ ADR ที่ยังไม่รายงาน HPVC */
export function openTasks(logs) {
  const last = new Map(), out = [];
  for (const l of logs) for (const c of arr(l.techChecks)) {
    const k = `${l.an}|${c.device}`, p = last.get(k);
    if (!p || when(l) > when(p.log)) last.set(k, { log: l, c });
  }
  for (const { log, c } of last.values()) {
    const v = techVerdict(c), name = str(c.product) || techDevice(c.device)?.label || "";
    if (v.k === "repeat") out.push({ type: "tech", log, text: `${name} — ${v.label} (★ ข้อ ${v.crit.join(", ")})` });
    else if (arr(log.drpDetails?.TECH?.plan).includes(RECHECK)) out.push({ type: "tech", log, text: `${name} — แผน: ${RECHECK}` });
  }
  for (const l of logs) {
    const a = l.drpDetails?.ADR?.assess;
    if (a && hpvcOf(a).k === "pending") out.push({ type: "hpvc", log: l, text: `${l.drugName} — รอรายงาน HPVC` });
  }
  return out.sort((a, b) => when(a.log).localeCompare(when(b.log)));
}
export const TASK_ICON = Object.freeze({ tech: "🫁", hpvc: "allergy" }); // บนจอ (emo())
export const TASK_EMOJI = Object.freeze({ tech: "🫁", hpvc: "🩺" }); // ในข้อความที่คัดลอกไปไลน์/ส่งเวร

const respond = (list) => {
  const drp = list.filter((l) => arr(l.drpCategories).length), done = drp.filter((l) => l.outcomeStatus !== "Pending");
  return { pending: drp.length - done.length, responded: done.length, accepted: done.filter((l) => l.outcomeStatus !== "Rejected").length };
};
/** ตัวเลขของแต่ละบทบาท สำหรับ Dashboard และรายงาน */
export function roleStats(list) {
  const by = Object.fromEntries(ROLES.map((r) => [r.k, []]));
  for (const l of list) for (const k of rolesOf(l)) by[k].push(l);
  const base = (k) => ({ n: by[k].length, an: new Set(by[k].map((l) => l.an)).size, ...respond(by[k]), improved: by[k].filter((l) => l.clinicalOutcome === "Improved").length });
  const t = { checks: 0, preN: 0, preOk: 0, postN: 0, postOk: 0 };
  for (const l of by.tech) for (const c of l.techChecks) {
    const pre = techScore(c.pre, c.steps), post = techScore(c.post, c.steps);
    t.checks++;
    if (pre.assessed) { t.preN++; if (pre.correct === c.steps) t.preOk++; }
    if (post.assessed) { t.postN++; if (post.correct === c.steps) t.postOk++; }
  }
  const adr = by.adr.map((l) => l.drpDetails?.ADR ?? {}), hv = adr.map((d) => (d.assess ? hpvcOf(d.assess).k : arr(d.actions).includes("รายงาน ADR (HPVC)") ? "sent" : ""));
  const from = Object.fromEntries(DRP_DETAIL_FORMS.CONSULT.fields.find((f) => f.id === "from").options.map((o) => [o, by.consult.filter((l) => l.drpDetails?.CONSULT?.from === o).length]));
  return {
    tech: { ...base("tech"), ...t },
    adr: { ...base("adr"), naranjo: adr.filter((d) => arr(d.naranjo).length).length, probable: adr.filter((d) => arr(d.naranjo).length && d.naranjoScore >= 5).length,
      serious: adr.filter((d) => arr(d.assess?.serious).length || /Serious/.test(str(d.seriousness))).length, card: adr.filter((d) => arr(d.actions).includes("ออกบัตรแพ้ยา")).length,
      sent: hv.filter((k) => k === "sent").length, wait: hv.filter((k) => k === "pending").length },
    drp: { ...base("drp"), drps: by.drp.reduce((a, l) => a + reviewDrps(l).length, 0), harm: by.drp.filter((l) => l.severityLevel >= 2).length },
    consult: { ...base("consult"), from },
    tasks: openTasks(list),
  };
}
/** ตารางบทบาท × กลุ่ม (เดือน / หอผู้ป่วย / เภสัชกร) → [[ชื่อกลุ่ม, {tech, adr, drp, consult}]] */
export function roleMatrix(list, keyOf, order = []) {
  const m = new Map(order.map((k) => [k, null]));
  const zero = () => Object.fromEntries(ROLES.map((r) => [r.k, 0]));
  for (const l of list) {
    const k = keyOf(l) || "ไม่ระบุ", row = m.get(k) ?? zero();
    rolesOf(l).forEach((r) => { row[r]++; });
    m.set(k, row);
  }
  return [...m].map(([k, row]) => [k, row ?? zero()]);
}
/** สรุปเป็นข้อความ (คัดลอกสรุป / รายงาน) */
export function roleLines(r) {
  const p = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : "–");
  const from = Object.entries(r.consult.from).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(", ");
  return [
    `• เชิงรุก — ประเมินเทคนิคยาพิเศษ: ${r.tech.n} ครั้ง (${r.tech.an} AN) ทำถูกครบทุกขั้น ก่อนสอน ${p(r.tech.preOk, r.tech.preN)} → หลังสอน ${p(r.tech.postOk, r.tech.postN)}`,
    `• เชิงรุก — ประเมินแพ้ยา/ADR: ${r.adr.n} ครั้ง (${r.adr.an} AN) ใช้ Naranjo ${r.adr.naranjo}, Serious ${r.adr.serious}, ออกบัตรแพ้ยา ${r.adr.card}, รายงาน HPVC ${r.adr.sent} (รอรายงาน ${r.adr.wait})`,
    `• เชิงรุก — ตรวจ DRP ของยาที่ได้รับ: ${r.drp.n} ครั้ง (${r.drp.an} AN) พบ ${r.drp.drps} DRP, ยอมรับ ${p(r.drp.accepted, r.drp.responded)}, รอผล ${r.drp.pending}`,
    `• รับ Consult: ${r.consult.n} ครั้ง (${r.consult.an} AN)${from ? ` จาก ${from}` : ""}, ยอมรับ ${p(r.consult.accepted, r.consult.responded)}, รอผล ${r.consult.pending}`,
  ];
}
