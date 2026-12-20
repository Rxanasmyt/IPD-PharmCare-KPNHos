/* =====================================================================
 * js/consistency.js — ตรวจความสอดคล้องของข้อมูลในบันทึก (ข้อมูลที่ขัดกันเอง)
 *   ฟังก์ชันล้วน (ไม่แตะ DOM) — ใช้แสดงใต้กล่อง SOAP ระหว่างกรอก และในหน้าต่าง "ตรวจสอบก่อนบันทึก"
 *   เป็นคำเตือนเท่านั้น ไม่บล็อกการบันทึก
 * ===================================================================== */
import { DRP, INT, RISK } from "./constants.js";
import { findDdiPairs } from "./ddi.js";
import { renalDoseFor } from "./renal-dose.js";

const str = (x) => String(x ?? "").trim();
const low = (x) => str(x).toLowerCase();
const LEVEL_RANK = { Contraindicated: 4, Major: 3, Moderate: 2, Minor: 1 };

/** ครั้งต่อวัน จากความถี่ (q8h = 3, bid = 2 …) — ไม่ทราบ = null */
export function perDay(t) {
  const s = low(t);
  const q = /\bq\s*(\d+(?:\.\d+)?)\s*(?:h|hr|ชม)/.exec(s);
  if (q) return 24 / Number(q[1]);
  if (/\b(?:od|qd|once daily|วันละ\s*1\s*ครั้ง|q24)\b/.test(s)) return 1;
  if (/\b(?:bid|b\.i\.d)\b|วันละ\s*2\s*ครั้ง/.test(s)) return 2;
  if (/\b(?:tid|t\.i\.d)\b|วันละ\s*3\s*ครั้ง/.test(s)) return 3;
  if (/\b(?:qid|q\.i\.d)\b|วันละ\s*4\s*ครั้ง/.test(s)) return 4;
  if (/\bhs\b|ก่อนนอน/.test(s)) return 1;
  return null;
}
/** ปริมาณยาต่อครั้ง (mg) — ไม่ทราบ = null */
export function amountMg(t) {
  const m = /(\d+(?:\.\d+)?)\s*(mcg|µg|mg|g)(?![a-z])/i.exec(str(t));
  if (!m) return null;
  const n = Number(m[1]), u = m[2].toLowerCase();
  return u === "g" ? n * 1000 : u === "mg" ? n : n / 1000;
}
/** ขนาดต่อวัน (mg) ถ้าทราบความถี่ · ไม่ทราบความถี่ทั้งคู่ → เทียบต่อครั้ง */
function compareDose(a, b) {
  const x = amountMg(a), y = amountMg(b);
  if (x == null || y == null) return null;
  const fa = perDay(a), fb = perDay(b);
  if (fa != null && fb != null) return x * fa - y * fb;
  if (fa == null && fb == null) return x - y;
  return null;
}
const amounts = (t) => (low(t).match(/\d+(?:\.\d+)?\s*(?:mg|g|mcg|units?)(?![a-z])/g) ?? []).map((x) => x.replace(/\s+/g, " "));

/**
 * @param {object} v ข้อมูลจากฟอร์ม (form.read())
 * @returns {{msg: string, at: string, detail?: [string, string]}[]} at = ส่วนที่ควรไปแก้ (drp | int | risk | values | detail)
 */
export function consistencyIssues(v = {}) {
  const out = [];
  const drps = v.drpCategories ?? [], ints = v.interventions ?? [], risks = v.riskTags ?? [];
  const det = v.drpDetails ?? {};
  const drug = str(v.drugName);
  const has = (list, x) => list.includes(x);
  const crcl = Number.isFinite(Number(v.crcl)) && v.crcl !== null && v.crcl !== "" ? Number(v.crcl) : null;
  const age = Number.isFinite(Number(v.patientAge)) && v.patientAge !== null && v.patientAge !== "" ? Number(v.patientAge) : null;

  if (has(drps, DRP.OVERDOSE) && has(drps, DRP.SUBDOSE)) out.push({ msg: "เลือกทั้ง “ขนาดยาสูงเกินไป” และ “ขนาดยาต่ำเกินไป” — ตรวจว่าเป็นยาคนละตัวหรือเลือกผิด", at: "drp" });

  for (const [k, label, dir] of [["OVERDOSE", "ขนาดยาสูงเกินไป", 1], ["SUBDOSE", "ขนาดยาต่ำเกินไป", -1]]) {
    if (!has(drps, DRP[k])) continue;
    const doseInt = [INT.DOSE_ADJ, INT.DOSE_CALC, INT.STOP, INT.SWITCH, INT.LAB, INT.CONSULT_MD].some((x) => has(ints, x));
    if (!doseInt) out.push({ msg: `DRP ${label} แต่การจัดการยังไม่มีการปรับขนาด/หยุด/เปลี่ยนยา หรือปรึกษาแพทย์`, at: "int" });
    const ord = str(det[k]?.ordered), rec = str(det[k]?.recommended);
    if (ord && rec && low(ord).replace(/\s+/g, "") === low(rec).replace(/\s+/g, "")) out.push({ msg: `${label}: ขนาดที่แนะนำเหมือนกับขนาดที่สั่ง (${ord})`, at: "detail", detail: [k, "recommended"] });
    else if (ord && rec) {
      const d = compareDose(rec, ord);
      if (d != null && d * dir > 0) out.push({ msg: `${label}: ขนาดที่แนะนำ (${rec}) ${dir > 0 ? "มากกว่า" : "น้อยกว่า"}ขนาดที่สั่ง (${ord}) — ขัดกับประเภท DRP`, at: "detail", detail: [k, "recommended"] });
    }
    const renalCause = (det[k]?.causes ?? []).includes("ไม่ได้ปรับตามการทำงานของไต");
    if (renalCause && crcl != null && crcl >= 60) out.push({ msg: `${label}: สาเหตุ “ไม่ได้ปรับตามไต” แต่ CrCl ${crcl} mL/min (≥ 60)`, at: "detail", detail: [k, "causes"] });
    // ขนาดที่แนะนำ เทียบตารางขนาดยาตามไต (เฉพาะเมื่อตารางระบุตัวเลข)
    if (rec && crcl != null) {
      const ra = amounts(rec);
      for (const x of renalDoseFor([drug], crcl)) {
        const ta = amounts(x.text);
        if (ra.length && ta.length && !ra.some((a) => ta.includes(a))) out.push({ msg: `${x.name} ที่ CrCl ${crcl}: ตารางอ้างอิงแนะนำ ${x.text} แต่ขนาดที่แนะนำคือ ${rec} — ทบทวนก่อนบันทึก`, at: "detail", detail: [k, "recommended"] });
      }
    }
  }

  if (has(drps, DRP.DDI)) {
    const pair = str(det.DDI?.pairDrug);
    if (pair && drug && low(pair) === low(drug)) out.push({ msg: "DDI: ยาที่เกิดปฏิกิริยาด้วยเป็นยาตัวเดียวกับยาหลัก", at: "detail", detail: ["DDI", "pairDrug"] });
    const lv = str(det.DDI?.level);
    const ref = pair && drug ? findDdiPairs([drug, pair])[0] : null;
    if (ref && lv && (LEVEL_RANK[lv] ?? 0) < (LEVEL_RANK[ref.level] ?? 0)) out.push({ msg: `DDI ${ref.a} + ${ref.b}: ตารางคู่ยาระบุระดับ ${ref.level} แต่เลือก ${lv}`, at: "detail", detail: ["DDI", "level"] });
  }

  if (has(drps, DRP.ADR)) {
    const alt = str(det.ADR?.alternative);
    if (alt && drug && low(alt) === low(drug)) out.push({ msg: "ADR: ยาที่แนะนำให้ใช้แทนเป็นยาตัวเดียวกับยาที่สงสัย", at: "detail", detail: ["ADR", "alternative"] });
    if ((det.ADR?.actions ?? []).includes("หยุดยาที่สงสัย") && !has(ints, INT.STOP) && !has(ints, INT.SWITCH)) out.push({ msg: "ADR: การดำเนินการ “หยุดยาที่สงสัย” แต่การจัดการยังไม่ได้เลือก “เสนอหยุดยา” หรือ “เสนอเปลี่ยนยา”", at: "int" });
  }

  if (age != null && age < 15 && has(risks, RISK.GERI)) out.push({ msg: `อายุ ${age} ปี แต่มีแท็กผู้สูงอายุ`, at: "risk" });
  if (age != null && age >= 18 && has(risks, RISK.PEDS)) out.push({ msg: `อายุ ${age} ปี แต่มีแท็กผู้ป่วยเด็ก`, at: "risk" });
  if (crcl != null && crcl >= 90 && has(risks, RISK.RENAL) && !has(ints, INT.DOSE_CALC)) out.push({ msg: `แท็ก Renal Dose แต่ CrCl ${crcl} mL/min (ไตปกติ)`, at: "risk" });
  if (has(ints, INT.IVPO) && /\b(?:po|oral|tab|cap|syr)\b|เม็ด|ยากิน/i.test(drug) && !/\b(?:iv|inj)\b|ฉีด/i.test(drug)) out.push({ msg: `การจัดการ IV → PO แต่ยาหลัก (${drug}) เป็นรูปแบบกินอยู่แล้ว — ตรวจชื่อยา/รูปแบบยา`, at: "int" });
  return out;
}
