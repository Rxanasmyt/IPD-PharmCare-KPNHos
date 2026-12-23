/* =====================================================================
 * js/soap-autofill.js — อ่าน SOAP (S/O/A/P) → รายละเอียดของแต่ละ DRP / กิจกรรม (Med Rec, ให้คำปรึกษาก่อนจำหน่าย)
 *   ฟังก์ชันล้วน (ไม่แตะ DOM) — ค่าที่คืนตรงกับ field/option ใน DRP_DETAIL_FORMS
 *   ฟอร์มเติมเฉพาะช่องที่ยังว่าง (หรือยังเป็นค่าที่ระบบเติมไว้) — ไม่เขียนทับสิ่งที่ผู้ใช้กรอกเอง
 * ===================================================================== */

import { TECH_DEVICES, TECH_GUESS, MAX_TECH_CHECKS } from "./constants.js";
import { labText } from "./clinical-parse.js";
import { sameDrug } from "./smart-entry.js";

const clip = (t, n = 200) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const lower = (t) => String(t ?? "").toLowerCase();

/** ขนาดยา + วิถี + ความถี่ เช่น "1 g IV q8h", "5 mg PO OD" — ไม่นับค่าแล็บ/ความเข้มข้น (10 g/dL, 6 mcg/mL, 25 ml/min) */
const FREQ = "(?:od|bid|tid|qid|hs|prn|stat|ac|pc|q\\s*\\d+(?:\\s*-\\s*\\d+)?\\s*(?:hrs?|h|ชม\\.?)|q\\s*wk|วันละ\\s*\\d+\\s*ครั้ง|ทุก\\s*\\d+\\s*(?:ชม\\.?|ชั่วโมง))(?![a-z])";
const DOSE_SRC = `\\d+(?:,\\d{3})*(?:\\.\\d+)?(?:\\s*-\\s*\\d+(?:\\.\\d+)?)?\\s*(?:mcg|µg|mg|g|units?|iu|meq|ml|tabs?|caps?|puffs?|เม็ด|แคปซูล|ยูนิต)(?![a-z])(?:\\s*\\/\\s*(?:kg(?:\\s*\\/\\s*(?:day|dose|d|hr?))?|day|d|hr?|วัน|ชม\\.?)(?![a-z]))?(?!\\s*\\/)(?:\\s*(?:x\\s*)?\\d+\\s*(?:tabs?|caps?|เม็ด|แคปซูล)(?![a-z]))?(?:\\s*(?:iv|po|sc|im|sl|inh|pr|neb|drip|push)(?![a-z]))*(?:\\s*${FREQ})*`;
const DOSE_RE = new RegExp(`(?<![\\d.])${DOSE_SRC}`, "gi");
const doses = (t) => (String(t ?? "").match(DOSE_RE) ?? []).map((x) => x.replace(/\s+/g, " ").trim());
/** คำที่บอกว่าจบส่วนขนาดยาแล้ว (แผน/ผลตอบรับ) */
const DOSE_END = "(?=\\s+(?:[ก-๙]{0,12}แพทย์|หมอ|และ|หรือ|เนื่องจาก|เพราะ|ติดตาม|รอ|เจาะ|ส่ง|ตรวจ|แจ้ง|พร้อม|ให้|งด|หยุด|นัด|ประเมิน|then|md|dr|physician|accepted|agreed)|[,;\\n]|$)";
const DOSE_TO = new RegExp(`(?:ลด|เพิ่ม|ปรับ)\\s*(?:ขนาด)?\\s*(?:ยา)?(?:\\s*[a-z][\\w\\-/.]*){0,3}?\\s*(?:ลง|ขึ้น)?\\s*(?:(?:จาก)?\\s*${DOSE_SRC}\\s*)?(?:เป็น|เหลือ)\\s*([^,;\\n]+?)${DOSE_END}`, "i");
const DOSE_ARROW = new RegExp(`(?:→|->)\\s*([^,;\\n]+?)${DOSE_END}`, "i");
const DOSE_DIRECT = new RegExp(`(?:(?:ลด|ปรับ|เพิ่ม)(?:ขนาด|dose)?(?:ยา)?|เสนอ|แนะนำ|suggest\\w*|recommend\\w*|(?:reduc|decreas|increas|adjust)\\w*(?:\\s+(?:the\\s+)?dose)?(?:\\s+to)?)\\s*(${DOSE_SRC})`, "i");

/** ข้อเสนอขนาดยาใหม่: "ลดเป็น 2 mg", "ลดขนาดจาก 5 mg เป็น 3 mg od", "→ 2 mg", "Suggest 0.125 mg OD" */
const DOSE_LOAD = new RegExp(`(load(?:ing)?\\s*(?:dose\\s*)?\\d[^,;\\n]*?)${DOSE_END}`, "i");
/** @param {(t:string)=>{name:string,start:number,end:number}[]} [mentions] ใช้อ่าน "เสนอ cefazolin 3 g" (เฉพาะยาของเคส) */
export function recommendedDose(plan, mentions = null, drug = "") {
  // ขนาดที่เภสัชกรเสนอ ไม่ใช่ขนาดที่แพทย์สั่งจริง ("เสนอ 1 g q24h แพทย์ปรับเป็น 1 g q12h" → 1 g q24h)
  const own = String(plan ?? "").replace(REPLY, " ; ");
  return doseIn(own, mentions, drug) || (/เสนอ|แนะนำ|ขอ|suggest|recommend/i.test(own) ? "" : doseIn(plan, mentions, drug));
}
function doseIn(plan, mentions, drug) {
  const m = DOSE_TO.exec(plan) || DOSE_ARROW.exec(plan) || DOSE_LOAD.exec(plan) || DOSE_DIRECT.exec(plan);
  if (m) return clip(m[1], 120);
  if (!mentions || !drug) return "";
  const t = String(plan ?? ""), h = mentions(t).find((x) => sameDrug(x.name, drug) && /(?:เสนอ|แนะนำ|suggest\w*|recommend\w*)(?:แพทย์|หมอ)?\s*(?:ให้|ใช้)?\s*(?:ยา)?\s*$/i.test(t.slice(0, x.start)));
  const d = h && new RegExp(`^\\s*(${DOSE_SRC})`, "i").exec(t.slice(h.end));
  return d ? clip(d[1], 120) : "";
}
/** ข้อเสนอแนะใน P โดยไม่รวมคำตอบของแพทย์ ("เสนอหยุดยา แพทย์เห็นด้วย" → "เสนอหยุดยา") — คำตอบอยู่ในช่องผลการตอบรับแล้ว */
const REPLY = /(?<!(?:ขอให้|ขอ|เสนอ|แนะนำ|แจ้ง|ปรึกษา|รอ|ให้|โทร|ถ้า|หาก|กับ|หา)\s*|ต่อ)(?:^|(?<=[\s,;]))(?:กุมาร|อายุร|ศัลย|สูติ(?:นรี)?|จิต|จักษุ|ทันต|วิสัญญี|ออร์โธ)?(?:แพทย์|หมอ|พญ\.|นพ\.)(?:ยัง|ขอ|ไม่|เห็น|ยอมรับ|ตกลง|รับทราบ|สั่ง|ปรับ|เปลี่ยน|หยุด|งด|ลด|เพิ่ม|เริ่ม|ให้|ส่ง|ปฏิเสธ|อนุ|ยืนยัน|แก้|ทำ|โอเค|\s*off|\s*ok|ดำเนินการ|\s+(?=ดำเนินการ|ยัง|ขอ|ไม่|เห็น|ยอมรับ|ตกลง|รับทราบ|สั่ง|ปรับ|เปลี่ยน|หยุด|งด|ลด|เพิ่ม|เริ่ม|ให้|ส่ง|ปฏิเสธ|อนุ|ยืนยัน|แก้|ทำ|โอเค))(?:(?!(?<=\s)(?:แจ้ง|ติดตาม|นัด|แนะนำ|เจาะ|ตรวจ|ให้คำแนะนำ|ให้ความรู้|สอน|รายงาน|บันทึก|เฝ้าระวัง|ออกบัตร|ประสาน|อธิบาย|ประเมิน|เสนอ|ทำฉลาก))[^,;\n])*/gi;
/** P เฉพาะส่วนของเภสัชกร (ตัดประโยคคำตอบแพทย์ออก) */
export const withoutReply = (plan) => String(plan ?? "").replace(REPLY, " ; ");
export function adviceOf(plan) {
  const t = String(plan ?? ""), x = t.replace(REPLY, " ").replace(/\s*([,;])\s*(?=[,;]|$)/g, "").replace(/^[\s,;]+|[\s,;]+$/g, "");
  return clip(x || t, 200);
}
/** ข้อความชื่อยาใหม่ใน P: "เปลี่ยน X เป็น Y" → Y · "เปลี่ยนเป็น Y" · "ใช้ Y แทน" */
export function switchTarget(plan) {
  const t = String(plan ?? "");
  const m = /(?:เปลี่ยน|switch|change)\w*[^\n;]*?(?:เป็น|→|->|(?<![a-z])to(?![a-z]))\s*([^\n;]+)/i.exec(t) || /ใช้\s*([^\n;]+?)\s*แทน/i.exec(t) || /(?:แทนด้วย|เปลี่ยนไปใช้|เปลี่ยน(?:ยา)?|switch|change)\s*([^\n;]+)/i.exec(t);
  return m ? m[1].split(/,|\s(?=หยุด|งด|ลด|ติดตาม|แพทย์|หมอ|เจาะ|เนื่องจาก|เพราะ|รอ|แทน)/)[0] : "";
}
/** ข้อความชื่อยาที่เสนอเริ่ม/ให้เพิ่มใน P */
export const startTarget = (plan) => [...String(plan ?? "").matchAll(/(?:เริ่ม(?:ยา)?|เพิ่ม(?:ยา|\s+(?=[a-z]{4})(?!(?:(?!แพทย์|หมอ)[^\n,;])*(?:เป็น|จาก)))|\bstart|\badd)\s*([^\n,;]+)/gi)].map((m) => m[1]).join(" , ");

/** ตรวจคำ → ตัวเลือก (เรียงตามลำดับใน form) */
function pickOptions(text, table) {
  const t = lower(text);
  return table.filter(([, re]) => re.test(t)).map(([opt]) => opt);
}

const ADR_SYMPTOMS = /dtx\s*[:=]?\s*[1-6]\d(?![\d.])|rhabdomyolysis|myopathy|(?:nephro|hepato|oto|neuro|cardio|myelo)-?toxicity|\bhit\b|(?<![a-z])(?:k|na|mg|ca)\s*(?:ต่ำ|สูง)|(?:hypo|hyper)(?:kal|natr|magnes|calc)(?:a?emia)|ตับอักเสบ|ปัสสาวะ(?:คั่ง|ไม่ออก|ลำบาก)|คอบิด|ลิ้นแข็ง|(?:acute )?dystonia|(?:ข้อเท้า|ขา|เท้า)\s*บวม|บวมที่\S+|ผื่น\S*|คัน|ลมพิษ|ปากบวม|ตาบวม|หน้าบวม|หายใจ(ลำบาก|ไม่สะดวก|หอบ)|แน่นหน้าอก|ความดันต่ำ|ช็อก|เลือดออก\S*|จ้ำเลือด|น้ำตาลต่ำ|ใจสั่น|คลื่นไส้|อาเจียน|ท้องเสีย|ปวดท้อง|มึนงง|เวียนศีรษะ|ง่วงซึม|สับสน|ซึมลง|ตัวเหลือง|ตาเหลือง|ไอแห้ง|บวม|ไข้|angioedema|urticaria|mp rash|maculopapular rash|\brash\b|\bsjs\b|\bten\b|dress|anaphyla\w*|hypoglyc\w*|qt prolong\w*|bleed\w*/gi;

/**
 * ตอบ Naranjo บางข้อจากข้อความ SOAP (ข้อที่ข้อความไม่บอก = "" ให้เภสัชกรตอบเอง)
 * idx: 1 เกิดหลังได้ยา · 2 ดีขึ้นเมื่อหยุดยา · 3 เกิดซ้ำเมื่อได้ยาซ้ำ · 4 สาเหตุอื่น · 6 ระดับยาเป็นพิษ · 7 สัมพันธ์กับขนาดยา · 8 เคยมีอาการกับยานี้ · 9 หลักฐานรูปธรรม
 * @returns {string[]} 10 ช่อง "Y" | "N" | "U" | ""
 */
export function naranjoFromSoap({ S = "", O = "", A = "", P = "" } = {}) {
  const t = lower([S, O, A, P].join(" \n ")).replace(/\s+/g, " ");
  const ans = Array(10).fill("");
  if (/หลัง(?:จาก)?(?:ได้รับ|ได้|ให้|กิน|ฉีด|ใช้|เริ่ม)\s*ยา|หลังได้รับ|หลัง(?:จาก)?(?:ให้|ฉีด|กิน|ได้|เริ่ม|ใช้)\s*[a-z]{4,}|หลัง(?:ให้|ฉีด|กิน)|after (?:taking|starting|receiv|administ|giving|the first dose)|\d+\s*(?:นาที|ชม\.?|ชั่วโมง|วัน|min|hr?s?|days?)\s*(?:หลัง|after)/.test(t)) ans[1] = "Y";
  if (/(?:หยุด|งด|stop|off|hold|discontinu)\S*\s*(?:ยา\S*\s*)?(?:\S+\s*){0,4}?(?:แล้ว|ไป)?\s*(?:อาการ)?\s*(?:ดีขึ้น|ยุบ|หาย|ลดลง|improv|resolv)|(?:ดีขึ้น|ยุบ|หาย|improv|resolv)\S*\s*(?:\S+\s*){0,2}?(?:หลัง|after)\s*(?:การ)?(?:หยุด|งด|stop|off|discontinu)|dechallenge\s*(?:\+|positive|บวก)/.test(t)) ans[2] = "Y";
  if (/(?:ได้|ให้|กิน|ใช้)ยา\S*\s*ซ้ำ\S*\s*(?:\S+\s*){0,3}?(?:เกิด|มี|เป็น)\S*\s*(?:อาการ)?\s*(?:อีก|ซ้ำ)|rechallenge\s*(?:\+|positive|บวก)/.test(t)) ans[3] = "Y";
  if (/(?:ไม่มี|ไม่พบ|ตัด|exclude|rule[ds]? out|ไม่น่าเกิดจาก)\s*(?:\S+\s*){0,1}?(?:สาเหตุ|โรค|ปัจจัย)อื่น|no other (?:cause|explanation)|other causes? (?:excluded|ruled out)/.test(t)) ans[4] = "N";
  else if (/อาจ(?:เกิด)?จาก(?:โรค|สาเหตุอื่น|ภาวะ|การติดเชื้อ)|สาเหตุอื่นที่เป็นไปได้|alternative cause|other causes? possible/.test(t)) ans[4] = "Y";
  if (/(?:ระดับ|level|trough|ค่า)\S*\s*(?:ยา\S*\s*)?(?:\S+\s*){0,3}?(?:สูง|เกิน|toxic|เป็นพิษ|supratherapeutic)|toxic level|ระดับที่เป็นพิษ/.test(t)) ans[6] = "Y";
  if (/(?:เพิ่ม|ลด)ขนาด\S*\s*(?:\S+\s*){0,3}?(?:อาการ)?\s*(?:แย่ลง|รุนแรงขึ้น|มากขึ้น|ดีขึ้น|ลดลง)|dose[- ]?(?:related|dependent)|สัมพันธ์กับขนาดยา/.test(t)) ans[7] = "Y";
  if (/เคย(?:แพ้|มีอาการ|เป็น|เกิด)\S*\s*(?:\S+\s*){0,4}?(?:ยา(?:นี้|ตัวนี้|เดิม|ชนิดเดียวกัน|กลุ่มเดียวกัน)|เมื่อได้รับยา|กับยา|จากยา)|previous (?:reaction|history)|history of (?:similar|same) reaction/.test(t)) ans[8] = "Y";
  if (/ตรวจพบ|ผลตรวจ|ผล(?:แล็บ|lab)|biopsy|skin test|patch test|ยืนยันด้วย|objective/.test(t) || /\b(?:inr|scr|cr|k|na|alt|ast|plt|wbc|eos|cbc|dtx|fbs|glucose|bun|egfr|crcl|trough|level)\b\s*[:=]?\s*\d/.test(lower(O))) ans[9] = "Y";
  return ans;
}

/* ---------- NCC MERP ---------- */
const NCC_LABELS = {
  A: "A: มีเหตุการณ์ที่อาจทำให้เกิด", B: "B: เกิดแต่ไม่ถึงผู้ป่วย", C: "C: ถึงผู้ป่วย ไม่เกิดอันตราย",
  D: "D: ถึงผู้ป่วย ต้องเฝ้าระวัง", E: "E: อันตรายชั่วคราว ต้องรักษา", F: "F: อันตรายชั่วคราว นอน รพ.นานขึ้น",
  G: "G: อันตรายถาวร", H: "H: ต้องช่วยชีวิต", I: "I: เสียชีวิต",
};
/** ระดับ NCC MERP: ระบุตรง ๆ ("NCC E", "category D", "ระดับ C") หรืออนุมานจากคำบรรยายเหตุการณ์ */
export function nccFromText(text) {
  const t = lower(text);
  const m = /(?:ncc(?:\s*merp)?|category|cat\.?|ระดับ(?:ความรุนแรง)?)\s*[:=]?\s*([a-i])\b/i.exec(t);
  if (m) return NCC_LABELS[m[1].toUpperCase()];
  if (/เสียชีวิต|death|died/.test(t)) return NCC_LABELS.I;
  if (/กู้ชีพ|ช่วยชีวิต|\bcpr\b|ใส่ท่อช่วยหายใจ/.test(t)) return NCC_LABELS.H;
  if (/อันตรายถาวร|พิการ|permanent harm/.test(t)) return NCC_LABELS.G;
  if (/นอน\s*(รพ\.?|โรงพยาบาล)?\s*นานขึ้น|prolong(ed)? hospital|ย้าย\s*icu/.test(t)) return NCC_LABELS.F;
  const reached = /ผู้ป่วยได้รับ(ยา)?(ไป)?แล้ว|ให้ยา(ไป)?แล้ว|ถึงผู้ป่วย|reached (the )?patient/.test(t) && !/ไม่ถึงผู้ป่วย/.test(t);
  if (reached && /ต้อง(ให้)?(การ)?รักษา|ให้ยาแก้|ให้ antidote|ได้รับการรักษา/.test(t)) return NCC_LABELS.E;
  if (reached && /เฝ้าระวัง|ติดตาม(อาการ|ผล)|monitor/.test(t)) return NCC_LABELS.D;
  if (reached && /ไม่เกิดอันตราย|ไม่มีอาการ(ผิดปกติ)?|no harm/.test(t)) return NCC_LABELS.C;
  if (/ไม่ถึงผู้ป่วย|ดักจับได้|ตรวจพบก่อน(ให้|จ่าย|ถึง)|แก้ไขก่อน(ให้|จ่าย)|intercept|near miss/.test(t)) return NCC_LABELS.B;
  if (/อาจทำให้เกิด|มีโอกาสเกิด|ยังไม่เกิด/.test(t)) return NCC_LABELS.A;
  return "";
}

/* ---------- ผลการติดตาม (Monitoring / TDM) ---------- */
const LEVEL_RE = /\b(?:vanco(?:mycin)?\s*)?(trough|peak|level|inr|digoxin(?:\s*level)?|phenytoin(?:\s*level)?|valproate|aminophylline|theophylline|lithium|k|scr|crcl|egfr|dtx|fbs)\s*(?:level\s*)?[:=]?\s*(\d+(?:\.\d+)?)\s*(mcg\/ml|µg\/ml|ug\/ml|mg\/dl|mg\/l|mmol\/l|meq\/l|ng\/ml|ml\/min)?/gi;
/** "trough 18 mcg/mL → คงขนาดเดิม": ค่าระดับยา/ผลแล็บที่วัดได้ + แผนต่อไปจาก P */
export function monitorResult(all, P = "") {
  const vals = [];
  for (const m of labText(all).matchAll(LEVEL_RE)) {
    const s = [m[1], m[2], m[3]].filter(Boolean).join(" ");
    if (!vals.some((v) => lower(v) === lower(s))) vals.push(s);
  }
  if (!vals.length) return "";
  const lp = lower(P);
  const plan = /คง(ขนาด|ยา)?(เดิม)?|continue|same dose/.test(lp) ? "คงขนาดเดิม"
    : /ลดขนาด|ลด(ยา)?เป็น|ลด\s*dose|decrease|reduce/.test(lp) ? "ลดขนาดยา"
    : /เพิ่มขนาด|เพิ่ม(ยา)?เป็น|increase/.test(lp) ? "เพิ่มขนาดยา"
    : /หยุด(ยา)?|hold|off\b|discontinue/.test(lp) ? "หยุด/พักยา"
    : /เจาะ(ซ้ำ|ใหม่)|ตรวจซ้ำ|repeat|recheck/.test(lp) ? "ตรวจซ้ำ" : "";
  return clip(vals.slice(0, 3).join(", ") + (plan ? ` → ${plan}` : ""), 200);
}

/**
 * @param {{subjective?: string, objective?: string, assessment?: string, plan?: string}} soap
 * @param {object} r ผลจาก parseSmartEntry ของทั้ง SOAP (ใช้ drugs, clinicalValues, intKeys, riskKeys, nums)
 * @param {{findDrugs?: (text: string) => string[], drug?: string}} [opt]
 * @returns {Record<string, Record<string, string|string[]|number>>}
 */
export function detailsFromSoap(soap = {}, r = {}, opt = {}) {
  const S = String(soap.subjective ?? ""), O = String(soap.objective ?? ""), A = String(soap.assessment ?? ""), P = String(soap.plan ?? "");
  const all = [S, O, A, P].filter(Boolean).join(" \n ");
  const low = lower(all), lp = lower(P);
  const findDrugs = opt.findDrugs ?? (() => []);
  const mentions = opt.mentions ?? (() => []); // ตำแหน่งชื่อยา [{ name, start, end }]
  // ข้อความที่แทนชื่อยาด้วย "ยา" ("หยุดยา metformin เอง" → "หยุดยา ยา เอง")
  const plain = (t) => { let x = lower(t); for (const h of [...mentions(t)].sort((a, b) => b.start - a.start)) x = `${x.slice(0, h.start)} ยา ${x.slice(h.end)}`; return x.replace(/ยา\s+ยา/g, "ยา").replace(/\s+/g, " "); };
  const drug = opt.drug || r.drugs?.[0] || "";
  const ints = new Set(r.intKeys ?? []);
  const out = {};
  const set = (key, field, val) => {
    if (val === undefined || val === null || val === "" || (Array.isArray(val) && !val.length)) return;
    (out[key] ??= {})[field] = val;
  };
  /** ยาที่เสนอให้ใช้แทน: ยาหลังคำว่า "เปลี่ยนเป็น / ใช้ ... แทน / switch to" ใน P */
  const switchTo = () => findDrugs(switchTarget(P)).find((d) => !sameDrug(d, drug)) ?? "";
  /** ขนาดที่เขียนต่อจากชื่อยาของเคส (ไม่หยิบขนาดของยาตัวอื่น) */
  const doseOf = (t) => {
    const ms = mentions(t);
    for (const h of ms) {
      if (!sameDrug(h.name, drug)) continue;
      const next = ms.find((x) => x.start > h.start)?.start ?? t.length;
      const d = doses(t.slice(h.end, next).split(/[,;\n]/)[0])[0];
      if (d) return d;
    }
    return ms.some((h) => !sameDrug(h.name, drug)) ? "" : doses(t)[0] ?? "";
  };
  const labBasis = (r.clinicalValues ?? []).filter((v) => /^(CrCl|eGFR|SCr|น้ำหนัก|Vanco trough|INR|Digoxin level|Phenytoin level|ALT|AST|TB|K|Na)(?![a-z])/i.test(v)).join(", ");
  // สาเหตุจากไต: เขียนไว้ใน SOAP หรือขนาดสูงของยาที่อยู่ในตารางปรับตามไต — ไม่เดาให้ "ขนาดต่ำ"
  const renalCause = (key) => !!r.renalDose || (key === "OVERDOSE" && (r.renalRef ? r.renalRef.length > 0 && (r.riskKeys ?? []).includes("RENAL") : (r.riskKeys ?? []).includes("RENAL"))) || /ปรับตาม(ค่า)?ไต|ไต(วาย|เสื่อม|บกพร่อง)|renal/.test(low);
  const hepCause = /ตับ(บกพร่อง|แข็ง|อักเสบ|วาย)|cirrho|hepatic|child.?pugh/.test(low);

  /* ขนาดยาสูง/ต่ำ */
  for (const key of ["OVERDOSE", "SUBDOSE"]) {
    const rec = recommendedDose(P, mentions, drug);
    const was = /จาก\s*([^,;\n]+?)\s*(?:เป็น|เหลือ|→|->)/.exec(P);
    const same = (a, b) => lower(a).replace(/\s+/g, "") === lower(b).replace(/\s+/g, "");
    const ordered = [O, A, S, was?.[1] ?? ""].map((t) => doseOf(t)).find((d) => d && !same(d, rec)) ?? "";
    set(key, "ordered", clip(ordered, 120));
    set(key, "recommended", rec);
    set(key, "basis", clip(labBasis, 120));
    // สาเหตุอ่านจาก A (การประเมิน) — ไม่ใช้ P เพราะ "ติดตาม trough / ชั่งน้ำหนัก" เป็นแผน ไม่ใช่สาเหตุ
    set(key, "causes", pickOptions(A, [
      ["ไม่ได้ปรับตามการทำงานของไต", renalCause(key) ? /./ : /(?!)/],
      ["ไม่ได้ปรับตามการทำงานของตับ", hepCause ? /./ : /(?!)/],
      ["ไม่เหมาะกับน้ำหนัก/อายุ", /น้ำหนัก|หนัก\s*\d|mg\/kg|อายุ|ผู้สูงอายุ|เด็ก/],
      ["ระดับยาในเลือดไม่อยู่ในช่วงเป้าหมาย", /trough|level|ระดับยา|\binr\b/],
      ["คำนวณ/คัดลอกคำสั่งผิด", /คำนวณผิด|คัดลอกผิด|สั่งผิด|transcri/],
    ]));
  }

  /* ปฏิกิริยาระหว่างยา */
  {
    const lvl = /contraindicat|ห้ามใช้ร่วม/.test(low) ? "Contraindicated" : /\bmajor\b|รุนแรงมาก/.test(low) ? "Major" : /\bmoderate\b|ปานกลาง/.test(low) ? "Moderate" : /\bminor\b|เล็กน้อย/.test(low) ? "Minor" : "";
    set("DDI", "level", lvl);
    const why = /(ทำให้[^,;\n]{3,}|(?:ลด|รบกวน)การดูดซึม\S*|เสี่ยง[^,;\n]{3,})/.exec(A);
    const eff = why ? [0, why[1].replace(/\s*(?:ความรุนแรง\S*(?:\s*(?:ระดับ)?\s*\d)?|(?:ระดับ)?ปานกลาง|major|moderate|minor|แพทย์.*|ยังไม่ได้.*)\s*$/i, "")] : /((?:เพิ่ม|ลด)(?:ระดับ|ฤทธิ์)?(?:ยา)?\s*\S+(?:\s+(?:เสี่ยง|ทำให้)\S*)?|เสี่ยง(?:ต่อ)?(?:การ)?\S+|qt prolong\S*|serotonin syndrome|โพแทสเซียมสูง|inr\s*(?:สูง|เพิ่ม)(?:ขึ้น)?|bleeding risk|hyperkal\S*)/i.exec(A || all);
    if (eff) set("DDI", "effect", clip(eff[1], 200));
    const mg = [];
    if (ints.has("STOP") || ints.has("SWITCH")) mg.push("หยุด/เปลี่ยนยา");
    if (ints.has("DOSE_ADJ")) mg.push("ปรับขนาดยา");
    if (/เว้นระยะ|ห่างกัน|แยกเวลา|คนละเวลา/.test(low)) mg.push("เว้นระยะเวลาการให้ยา");
    if (ints.has("LAB") || ints.has("FOLLOW") || /ติดตาม|monitor/.test(lp)) mg.push("ติดตามอาการ/ค่าแล็บ");
    set("DDI", "management", mg);
  }

  /* ADR / แพ้ยา */
  {
    // "ปฏิเสธการแพ้ยา / ไม่มีผื่น" ไม่ใช่การแพ้ยาครั้งนี้
    const neg = low.replace(/(?:ปฏิเสธ|ไม่มี|ไม่เคย|ไม่พบ)\s*(?:ประวัติ)?\s*(?:การ)?\s*(?:แพ้|ผื่น|ลมพิษ)\S*|\bnkda\b|no known (?:drug )?allerg\w*/g, " ");
    set("ADR", "kind", /แพ้|allerg|ผื่น|ลมพิษ|urticaria|angioedema|anaphyla|\bsjs\b|\bten\b/.test(neg) ? "แพ้ยา (Allergy)" : (r.drpKeys?.includes("ADR") || /adr|ผลข้างเคียง|side ?effect|อาการไม่พึงประสงค์|hypoglyc|น้ำตาลต่ำ|เลือดออก|bleed/.test(low) ? "อาการไม่พึงประสงค์ (ADR)" : ""));
    // อาการที่ปฏิเสธ ("ไม่มีไข้ ไม่หอบ") ไม่นับ · ไข้/บวม/ปวดท้องใน S/O อาจเป็นโรคเดิม ใช้เฉพาะที่ประเมินไว้ใน A
    const noNeg = (t) => t.replace(/(?:ไม่มี|ไม่พบ|ปฏิเสธ|ไม่)\s*(?:อาการ)?\s*(?:ผื่น|คัน|ลมพิษ|ปากบวม|ตาบวม|หน้าบวม|หายใจ|หอบ|แน่นหน้าอก|เลือดออก|คลื่นไส้|อาเจียน|ท้องเสีย|ปวดท้อง|บวม|ไข้|เวียนศีรษะ|ใจสั่น)\S*/g, " ");
    const sym = [...new Set([...(noNeg([S, O].join(" ")).match(ADR_SYMPTOMS) ?? []).filter((x) => !/^(?:ไข้|บวม|ปวดท้อง|ตับอักเสบ|ปัสสาวะ.*|(?:hypo|hyper).*emia)$/i.test(x.trim())), ...(noNeg(A).match(ADR_SYMPTOMS) ?? [])].map((x) => x.trim().replace(/(?<=\S{3})(?:หลัง|เมื่อ|จาก|ภายใน|ขณะ)\S*$/, "").replace(/(?<=\S{3})ขึ้น$/, "")).filter((x) => !/(?:ยุบ|จางลง|ดีขึ้น|หายแล้ว)/.test(x)))]
      .filter((x, i, a) => !a.some((y, k) => k !== i && y !== x && y.includes(x)) && !(/^dtx/i.test(x) && a.some((y) => /hypoglyc|น้ำตาลต่ำ/i.test(y))) && !(/^บวมที่/.test(x) && a.some((y) => /.+บวม$/.test(y))));
    set("ADR", "reaction", clip(sym.join(", "), 200));
    const on = /(\d+\s*(?:นาที|ชม\.?|ชั่วโมง|วัน|สัปดาห์|เดือน|min|hr?s?|days?))\s*(?:หลัง|after)/i.exec(all) || /หลัง(?:จาก)?(?:ได้รับ|ได้|ให้|กิน|ฉีด|เริ่ม|ใช้)?\s*(?:ยา)?(?:ไป)?\s*(?:[a-z][\w/-]*\s*){0,3}(?:\d+(?:\.\d+)?\s*m?c?g\s*)?(?:ไป|มา|แล้ว)?\s*(\d+\s*(?:นาที|ชม\.?|ชั่วโมง|วัน|สัปดาห์|เดือน))/i.exec(all);
    if (on) set("ADR", "onset", clip(on[1], 60));
    set("ADR", "seriousness", /\bsjs\b|\bten\b|anaphyla|\bdress\b|\bserious\b|(?<!ไม่)รุนแรง(?!น้อย)|หายใจลำบาก|ช็อก|shock|(?:แพ้|ผื่น|ลมพิษ|บวม)[^\n]*ความดันต่ำ|ความดันต่ำ[^\n]*(?:แพ้|ผื่น|ลมพิษ|บวม)/.test(low.replace(/ไม่รุนแรง\S*|ความรุนแรง\s*(?:(?:ระดับ)?\s*[:=]?\s*\d)?|severity\s*\S*/g, " ")) ? "รุนแรง (Serious)" : /ปานกลาง|moderate/.test(low) ? "ปานกลาง" : /เล็กน้อย|ไม่รุนแรง|\bmild\b/.test(low) ? "ไม่รุนแรง" : "");
    // "เสนอหยุด CPM" = หยุดยาที่สงสัย ไม่ใช่ให้ CPM รักษาอาการ → ไม่นับชื่อยาของเคส
    const noCase = (t) => mentions(t).filter((x) => drug && sameDrug(x.name, drug)).sort((a, b) => b.start - a.start).reduce((x, h) => `${x.slice(0, h.start)} ${x.slice(h.end)}`, t);
    const act = `${noCase(A)} ${noCase(P)}`;
    set("ADR", "actions", pickOptions(act, [
      ["หยุดยาที่สงสัย", /หยุดยา|หยุด|งดยา|\bstop\b|\bhold\b|\boff\b|discontinu/],
      ["ให้ยารักษาอาการ", /ให้ยา(แก้แพ้|รักษา|ลดอาการ)|antihistamine|\bcpm\b|chlorphen|hydrocortisone|dexa|prednisolone|adrenaline|epinephrine|cetirizine|loratadine|50\s*%\s*(?:glucose|dextrose)|glucose|vitamin k|calcium gluconate|benztropine|diphenhydramine|naloxone|flumazenil|protamine/],
      ["ออกบัตรแพ้ยา", /บัตรแพ้ยา|allergy card/],
      ["บันทึกประวัติแพ้ยาในระบบ รพ.", /บันทึก(ประวัติ)?(การ)?แพ้ยา|ลงระบบ|ใน hosxp|ประวัติแพ้ยาในระบบ/],
      ["รายงาน ADR (HPVC)", /hpvc|รายงาน ?adr|ส่งรายงาน/],
    ]));
    set("ADR", "alternative", switchTo());
    { const nj = naranjoFromSoap({ S, O, A, P }); if (nj.some(Boolean)) set("ADR", "naranjo", nj); }
    set("ADR", "adrOutcome", /หายแล้ว|หายดี|หายเป็นปกติ|หายสนิท|resolved/.test(low) ? "หายเป็นปกติ" : (/ดีขึ้น|ยุบ|ลดลง|improv/.test(lower(S + " " + O)) || /อาการ\S*\s*(?:ดีขึ้น|ยุบ|ลดลง)|ผื่น(?:ยุบ|ลดลง|ดีขึ้น)/.test(lower(A + " " + P).replace(/(?:ถ้า|หาก|จน|เมื่อ|จนกว่า)[^,;\n]*/g, " "))) ? "ดีขึ้น" : /ยังมี(อาการ)?|ยังคง|ไม่ดีขึ้น/.test(low) ? "ยังมีอาการ" : "");
  }

  /* ลืมสั่ง / ซ้ำซ้อน */
  set("OMISSION", "kind", /ซ้ำ|duplicat/.test(low) ? "สั่งยาซ้ำซ้อน (Duplication)" : /ลืม|omission|ไม่มี\s*ยา[^,;\n]{0,40}ใน\s*(?:คำสั่ง|order)|ใช้อยู่เดิม|ไม่ได้สั่ง|ขาดยาเดิม|ยาเดิม|ไม่ได้ (continue|cont)/.test(low) ? "ลืมสั่งยาเดิม (Omission)" : "");
  set("OMISSION", "relatedDrug", clip((r.drugs ?? []).join(", "), 200));
  set("OMISSION", "recommended", adviceOf(P));

  /* วิถีให้ยา / รูปแบบ / ระยะเวลา */
  set("ROUTE", "issues", pickOptions(all, [
    ["วิถีการให้ยา", /วิถี|route|ทาง(ปาก|หลอดเลือด|กล้าม)/],
    ["รูปแบบยา", /รูปแบบ(ยา)?|dosage form/],
    ["ความถี่/เวลาให้ยา", /ความถี่|เวลาให้ยา|frequency|ก่อนอาหาร|หลังอาหาร/],
    ["ระยะเวลาการให้ยา", ints.has("IVPO") ? /ระยะเวลา|duration|นานเกิน/ : /ระยะเวลา|duration|นานเกิน|ต่อเนื่อง \d+ วัน|วันที่ \d+|day \d+|ครบ \d+ วัน/],
    ["เปลี่ยน IV → PO", ints.has("IVPO") ? /./ : /iv ?(→|->|to|เป็น) ?po|ฉีดเป็น(ยา)?กิน/],
    ["วิธีผสม/อัตราเร็วการให้ยา", /ผสม|เจือจาง|ตกตะกอน|เข้ากันไม่ได้|ไม่เข้ากัน|อัตราเร็ว|dilut|push|infus|drip/],
    ["บดยา/ให้ทางสายยาง (NG)", /บด|สายยาง|\bng\b|tube/],
  ]));
  set("ROUTE", "current", clip(A, 200));
  set("ROUTE", "recommended", adviceOf(P));

  /* ข้อบ่งใช้ */
  set("INDICATION", "kind", /ไม่มีข้อบ่งใช้|no indication|ไม่มี indication|ไม่จำเป็น|unnecessary/.test(low) ? "ยาไม่มีข้อบ่งใช้ (No indication)" : /ขาดยา|untreated|ไม่ได้รับยา|ควรได้รับ|ควรเริ่ม|ยังไม่ได้รับ/.test(low) ? "ขาดยาที่จำเป็น (Untreated)" : "");
  {
    const cond = /(?:ป้องกัน|รักษา|(?<!ไม่มี\s*)ข้อบ่งใช้|indication|ภาวะ)\s*([^,;\n]{2,60})/i.exec(A);
    if (cond) set("INDICATION", "condition", clip(cond[0], 200));
  }
  set("INDICATION", "recommended", adviceOf(P));

  /* เลือกยาไม่เหมาะสม */
  set("SELECTION", "reasons", pickOptions(all, [
    ["ข้อห้ามใช้กับโรค/ภาวะของผู้ป่วย (Drug-disease)", /copd|ถุงลมโป่งพอง|หอบหืด|asthma|ต่อมลูกหมากโต|\bbph\b|g-?6-?pd|parkinson|พาร์กินสัน|myasthenia|ต้อหิน|glaucoma|heart failure|\bchf\b|หัวใจล้มเหลว|ข้อห้าม|contraindicat|ห้ามใช้(?!\s*(?:ร่วม|คู่))|drug.disease/],
    ["ยาไม่ครอบคลุมเชื้อ / ไม่ตรงผลเพาะเชื้อ", /ไม่ครอบคลุม|ไม่ตรง(กับ)?ผล(เพาะ)?เชื้อ|resist|ดื้อ(ต่อ)?ยา(?!.*de-?escal)/],
    ["เชื้อดื้อยา / ควรลดระดับยา (De-escalation)", /de-?escalat|ลดระดับยา|\besbl\b|\bmrsa\b|เชื้อดื้อยา/],
    ["มียาที่ได้ผลหรือปลอดภัยกว่า", /ปลอดภัยกว่า|ได้ผลกว่า|ดีกว่า|safer|first.?line/],
    ["ไม่เหมาะในหญิงตั้งครรภ์/ให้นมบุตร", /ตั้งครรภ์|ให้นมบุตร|pregnan|lactat/],
    ["ไม่เหมาะกับผู้สูงอายุ (Beers criteria)", /beers|ผู้สูงอายุ|elderly/],
  ]));
  {
    const ev = [/(h\/c|u\/c|s\/c|culture|เพาะเชื้อ)[^,;\n]{0,60}/i.exec(all)?.[0], labBasis].filter(Boolean).join(", ");
    set("SELECTION", "evidence", clip(ev, 200));
  }
  set("SELECTION", "recommended", clip(switchTo() || (findDrugs(startTarget(P)).find((d) => !sameDrug(d, drug)) ?? ""), 120));

  /* การติดตาม / TDM — สิ่งที่ต้องติดตามอ่านจาก A/P (ค่าแล็บอื่นใน O ไม่ใช่สิ่งที่เสนอให้ติดตาม) */
  const pickMon = (t) => { const x = pickOptions([A, P].join(" \n "), t); return x.length ? x : pickOptions(all, t); };
  set("MONITOR", "items", pickMon([
    ["ระดับยาในเลือด (TDM)", /\btdm\b|trough|peak|level|ระดับยา/],
    ["INR / การแข็งตัวของเลือด", /\binr\b|pt\/inr|aptt|การแข็งตัว/],
    ["การทำงานของไต (SCr/eGFR)", /\bscr\b|\bcr\b|egfr|crcl|\bbun\b|การทำงานของไต|ค่าไต/],
    ["การทำงานของตับ", /\balt\b|\bast\b|sgpt|sgot|bilirubin|\btb\b|การทำงานของตับ|ค่าตับ|\blft\b/],
    ["เกลือแร่ (K/Na/Mg)", /\bk\b|\bna\b|(?<!\d\s*)\bmg\b|potassium|sodium|magnesium|เกลือแร่|electrolyte|โพแทสเซียม/],
    ["ระดับน้ำตาลในเลือด", /\bdtx\b|\bfbs\b|น้ำตาล|glucose|hba1c/],
    ["CBC", /\bcbc\b|\bwbc\b|\bhb\b|\bhct\b|\bplt\b|platelet|\banc\b/],
    ["ผลเพาะเชื้อ", /culture|เพาะเชื้อ|h\/c|u\/c|s\/c/],
    ["สัญญาณชีพ/อาการทางคลินิก", /\bbp\b|\bhr\b|\bpr\b|\bbt\b|\brr\b|spo2|สัญญาณชีพ|v\/s|vital/],
  ]));
  set("MONITOR", "detail", adviceOf(P));
  set("MONITOR", "result", monitorResult(all, P));

  /* การใช้ยาของผู้ป่วย */
  set("ADHERENCE", "causes", pickOptions(`${all} \n ${plain(all)}`, [
    ["ไม่ได้ใช้ยาเดิมก่อนมา รพ.", /ไม่ได้(กิน|ใช้)ยา(เดิม)?(ก่อน|มา)|ขาดยา(มา|เดิม)|ยาหมด/],
    ["ใช้ยาไม่ตรงขนาด/เวลา", /ไม่ตรง(ขนาด|เวลา)|กินยาไม่ตรง|กินยาผิด|ไม่สม่ำเสมอ|ลืมกินยา|(?:รับประทาน|กิน|ทาน|ใช้)\S* ?(?:ยา )?ผิดเวลา/],
    ["เทคนิคการใช้ยาไม่ถูกต้อง (พ่น/ฉีด/อม)", /(พ่น|ฉีด|อม|สูด)(ยา)?ไม่ถูก|ไม่(?:ได้)?\s*(?:เขย่า|กลั้นหายใจ|บ้วนปาก|ค้างเข็ม)|เทคนิค(การใช้ยา)?ไม่ถูก/],
    ["ไม่เข้าใจวิธีใช้ยา", /ไม่เข้าใจ|ไม่ทราบวิธี/],
    ["หยุดยาเองเพราะอาการข้างเคียง", /หยุด(?:กิน|ใช้)?ยา\s*เอง[^,;\n]*(?:เพราะ|เนื่องจาก|จาก|กลัว)\s*(?!\S*(?:เงิน|ค่ายา|ค่าใช้จ่าย))\S+|(?:ข้างเคียง|คลื่นไส้|เวียนหัว|ท้องเสีย|ไอ|บวม)[^,;\n]*จึงหยุดยา/],
    ["ปัญหาค่าใช้จ่าย/การเข้าถึงยา", /ค่าใช้จ่าย|ไม่มีเงิน|เข้าถึงยา|ไม่มีสิทธิ/],
    ["ผู้ดูแลจัดยาไม่ถูกต้อง", /ผู้ดูแล(จัด)?ยา(ผิด|ไม่ถูก)|ญาติจัดยา(ผิด|ไม่ถูก)/],
  ]));
  set("ADHERENCE", "relatedDrug", clip((r.drugs ?? []).join(", "), 200));
  set("ADHERENCE", "plan", pickOptions(P, [
    ["สอนวิธีใช้ยา + ให้สาธิตกลับ", /สอน|สาธิต|teach/],
    ["ทำฉลาก/ตารางการใช้ยา", /ฉลาก|ตาราง/],
    ["ปรับแบบแผนการใช้ยาให้ง่ายขึ้น", /ให้ง่ายขึ้น|ลดจำนวนครั้ง|simplif|วันละครั้ง/],
    ["ให้ความรู้ญาติ/ผู้ดูแล", /ญาติ|ผู้ดูแล|caregiver/],
    ["ส่งต่อติดตามที่บ้าน/รพ.สต.", /เยี่ยมบ้าน|รพ\.?สต|ติดตามที่บ้าน/],
  ]));

  /* ความคลาดเคลื่อนทางยา */
  set("MEDERROR", "stage", /คัดลอก|transcri/.test(low) ? "คัดลอกคำสั่ง (Transcribing)" : /จ่าย(ยา)?ผิด|dispens|ห้องยาจ่าย|เภสัช(?:กร)?จ่าย|จัดยาผิด/.test(low) ? "จ่ายยา (Dispensing)" : /ให้ยาผิด|พยาบาล(?:ให้|ฉีด)|administ|บริหารยา/.test(low) ? "บริหารยา (Administration)" : /สั่ง(ยา)?ผิด|prescrib|แพทย์สั่ง[^,;\n]*ผิด/.test(low) ? "สั่งใช้ยา (Prescribing)" : "");
  const swapDose = /(\d+(?:\.\d+)?)\s*(mg|g|mcg|units?|ml)(?![a-z])[^,;\n]{0,45}?เป็น[^,;\n]{0,25}?(\d+(?:\.\d+)?)\s*\2(?![a-z])/i.exec(A);
  const wrongDose = swapDose && Number(swapDose[1]) !== Number(swapDose[3]) ? " ผิดขนาด" : ""; // "จ่าย 50 mg เป็น 100 mg"
  set("MEDERROR", "types", pickOptions(wrongDose + `${all} \n ${plain(all)}`, [
    ["ผิดผู้ป่วย", /ผิดคน|ผิดผู้ป่วย|wrong patient/],
    ["ผิดชนิดยา", /ผิดชนิด|ผิดตัว|wrong drug|\blasa\b|ยา ผิดเป็น ยา|จ่าย ยา แทน ยา|ให้ ยา แทน ยา/],
    ["ผิดขนาด/ความแรง", /ผิดขนาด|ผิดความแรง|wrong dose|ผิด[^,;\n]*\d\s*(?:mg|g|mcg|units?|ml|ยูนิต)\s*(?:เป็น|แทน)\s*\d|\d\s*(?:mg|g|mcg|units?|ml|ยูนิต)\s*แทน(?:ที่)?(?:จะ)?(?:เป็น)?\s*\d/],
    ["ผิดวิถีทาง", /ผิดวิถี|ผิดทาง|wrong route/],
    ["ผิดเวลา/ความถี่", /ผิดเวลา|ผิดความถี่|(?:เร็ว|ช้า)กว่าเวลา/],
    ["ผิดรูปแบบยา", /ผิดรูปแบบ/],
    ["ให้ยาซ้ำ", /ให้(ยา)?ซ้ำ/],
    ["ไม่ได้ให้ยา", /ไม่ได้ให้ยา|ลืม\s*(?:ให้|ฉีด)\s*ยา/],
    ["ยาหมดอายุ/เสื่อมสภาพ", /หมดอายุ|เสื่อมสภาพ/],
    ["ให้ยาที่ผู้ป่วยแพ้", /ให้ยาที่(ผู้ป่วย)?แพ้|ได้ยาที่แพ้/],
  ]));
  set("MEDERROR", "ncc", nccFromText(all));
  set("MEDERROR", "event", clip(A || S, 200));
  if (/ป้องกัน|แนวทาง|ปรับระบบ|แยก(?:ที่|การ)?(?:จัด)?เก็บ|double.?check|ตรวจสอบซ้ำ|สติ๊?กเกอร์|ป้ายเตือน|tall.?man/.test(lp)) set("MEDERROR", "prevention", clip(P, 200));

  /* Med Rec */
  set("MEDREC", "stage", /ก่อนจำหน่าย|discharge|กลับบ้าน/.test(low) ? "ก่อนจำหน่าย (Discharge)" : /ย้าย(หอ|วอร์ด|ward)|transfer/.test(low) ? "ย้ายหอผู้ป่วย (Transfer)" : /แรกรับ|รับใหม่|admit|admission/.test(low) ? "แรกรับ (Admission)" : "");
  set("MEDREC", "sources", pickOptions(all, [
    ["สัมภาษณ์ผู้ป่วย", /สัมภาษณ์ผู้ป่วย|ถามผู้ป่วย|ผู้ป่วยให้ประวัติ/],
    ["สัมภาษณ์ญาติ/ผู้ดูแล", /ญาติ|ผู้ดูแล/],
    ["ยาที่นำมาด้วย", /ยา(เดิม)?ที่นำมา|นำยามา|ถุงยา/],
    ["สมุดประจำตัว/ใบนัด", /สมุด|ใบนัด/],
    ["ประวัติใน HOSxP", /hosxp|ประวัติ(ใน)?(ระบบ|รพ\.?)/],
    ["สอบถาม รพ./ร้านยาอื่น", /ร้านยา|รพ\.?(อื่น|เดิม)|คลินิก|จาก\s*(?:รพ\.?|โรงพยาบาล)\s*[ก-๙]/],
  ]));
  {
    const hm = /(?:ยาเดิม|ถุงยา|นำยามาด้วย|ยาที่นำมา)\s*(\d{1,2})\s*(?:รายการ|ตัว|ชนิด)/.exec(all);
    if (hm) set("MEDREC", "homeMeds", Number(hm[1]));
    const dc = /(\d{1,2})\s*(?:รายการ|ตัว)?\s*(?:discrepanc\w*|ไม่ตรง|คลาดเคลื่อน)|(?:discrepanc\w*|ไม่ตรง(?:กัน)?|คลาดเคลื่อน)\s*(\d{1,2})\s*(?:รายการ|ตัว)?/i.exec(all);
    if (dc) set("MEDREC", "discrepancies", Number(dc[1] ?? dc[2]));
  }
  set("MEDREC", "discType", pickOptions(all, [
    ["ไม่ได้สั่งยาเดิม (Omission)", /ไม่ได้สั่ง|ลืมสั่ง|omission|ขาดยาเดิม/],
    ["ขนาด/ความถี่ต่างจากเดิม", /ขนาดต่าง|ความถี่ต่าง|ต่างจากเดิม/],
    ["สั่งยาซ้ำซ้อน", /ซ้ำซ้อน|สั่งซ้ำ|duplicat/],
    ["สั่งยาที่ผู้ป่วยหยุดไปแล้ว", /หยุดไปแล้ว|เคยหยุด/],
    ["ไม่มีเหตุผลบันทึก (Undocumented)", /undocumented|ไม่มีเหตุผล|ไม่ได้บันทึกเหตุผล/],
  ]));
  set("MEDREC", "intent", /ไม่ตั้งใจ|unintentional/.test(low) ? "ไม่ตั้งใจ (Unintentional)" : /ตั้งใจ.*(ไม่ได้บันทึก|ไม่มีเหตุผล)/.test(low) ? "ตั้งใจ แต่ไม่ได้บันทึกเหตุผล" : /ตั้งใจ|intentional/.test(low) ? "ตั้งใจ มีเหตุผลชัดเจน" : "");

  /* ให้คำปรึกษาก่อนจำหน่าย */
  set("DISCHARGE", "recipient", pickOptions(all, [
    ["ผู้ป่วย", /ผู้ป่วย|patient/],
    ["ญาติ/ผู้ดูแล", /ญาติ|ผู้ดูแล|caregiver|ลูก|ภรรยา|สามี/],
    ["อสม./รพ.สต.", /อสม|รพ\.?สต/],
  ]));
  {
    const n = /(?:ยา(?:กลับบ้าน)?|home med\w*)\s*(\d{1,2})\s*(?:รายการ|ตัว|ชนิด)/i.exec(all);
    if (n && /จำหน่าย|กลับบ้าน|discharge|home/i.test(all)) set("DISCHARGE", "dischargeMeds", Number(n[1]));
  }
  set("DISCHARGE", "topics", pickOptions(all, [
    ["ข้อบ่งใช้ของยา", /ข้อบ่งใช้|ยานี้ใช้|ใช้รักษา|indication/],
    ["วิธีใช้/เวลาให้ยา", /วิธี(?:การ)?(?:ใช้|กิน|รับประทาน|ทาน)|เวลา(กิน|ใช้)ยา|ก่อนอาหาร|หลังอาหาร|วันละ/],
    ["ยาใหม่ / ยาที่เปลี่ยนแปลง / ยาที่หยุด", /ยาใหม่|ยาที่เปลี่ยน|ยาที่หยุด|เปลี่ยนแปลงยา/],
    ["อาการไม่พึงประสงค์ที่ต้องสังเกต", /อาการ(ไม่พึงประสงค์|ข้างเคียง)|สังเกตอาการ|ผลข้างเคียง/],
    ["การเก็บรักษายา", /เก็บรักษา|เก็บยา|ตู้เย็น/],
    ["เทคนิคการใช้ยาเทคนิคพิเศษ", /เทคนิค|ยาพ่น|ปากกา|insulin pen|สูด/],
    ["อาหาร/ยาที่ต้องหลีกเลี่ยง", /หลีกเลี่ยง|ห้ามกิน|อาหารที่|ผักใบเขียว|สมุนไพร|แอลกอฮอล์/],
    ["การมาตามนัด / เจาะเลือด", /นัด|เจาะเลือด|มาตามนัด|follow.?up/],
  ]));
  set("DISCHARGE", "materials", pickOptions(all, [
    ["ฉลากช่วย/ตารางการใช้ยา", /ฉลากช่วย|ตาราง(การ)?ใช้ยา|ฉลากภาพ/],
    ["เอกสารความรู้", /เอกสาร|แผ่นพับ|คู่มือ/],
    ["บัตรแพ้ยา", /บัตรแพ้ยา/],
    ["สมุดประจำตัว Warfarin", /สมุด(ประจำตัว)?\s*warfarin|warfarin book/],
  ]));
  set("DISCHARGE", "teachBack", /ยังไม่เข้าใจ|ไม่เข้าใจ/.test(low) ? "ยังไม่เข้าใจ (ส่งต่อติดตาม)" : /ถูกบางส่วน|บางส่วน.*(สอน|อธิบาย)ซ้ำ/.test(low) ? "ถูกบางส่วน (สอนซ้ำแล้ว)" : /อธิบายกลับได้|ตอบได้ถูก|teach.?back.*(ได้|ถูก)|เข้าใจดี|สาธิตกลับได้/.test(low) ? "อธิบายกลับได้ถูกต้อง" : "");
  set("DISCHARGE", "followUp", pickOptions(all, [
    ["ส่งต่อเยี่ยมบ้าน/รพ.สต.", /เยี่ยมบ้าน|รพ\.?สต|ส่งต่อ(ชุมชน|ติดตาม)/],
    ["นัดคลินิกเภสัชกรรม", /คลินิก(เภสัช|warfarin|ยา)|นัดเภสัช/],
    ["แจ้ง รพ.แม่ข่าย/รพ.ที่รับต่อ", /แม่ข่าย|รพ\.?ที่รับ|แจ้ง ?รพ/],
  ]));
  return out;
}

/* =====================================================================
 * เทคนิคการใช้ยาเทคนิคพิเศษ (ยาสูดพ่น / ปากกาฉีด) จาก SOAP
 *  อุปกรณ์: ชื่อยา/อุปกรณ์ที่พิมพ์ (Seretide Evohaler, Symbicort, spacer, ปากกาอินซูลิน ...) — เฉพาะเมื่อ SOAP พูดถึงการประเมิน/สอนเทคนิค
 *  ผลแต่ละขั้น: ข้อผิดพลาดที่เขียน (ไม่เขย่า, ไม่กลั้นหายใจ, สูดไม่แรง ...) → ✗ ที่ขั้นนั้น
 *               "ทำถูกทุกขั้นตอน" → ✓ ทุกข้อ · ข้อความหลัง "หลังสอน / สาธิตกลับ" = ผลหลังสอน
 *  ไม่เดา: ขั้นที่ไม่ได้เขียนถึงปล่อยว่าง (ยกเว้นเขียนว่าขั้นอื่นถูก/ทุกขั้นถูก)
 * ===================================================================== */
const TECH_CONTEXT = /เทคนิค|วิธี(?:การ)?(?:ใช้|พ่น|สูด|ฉีด|หยอด|ป้าย|อม|เหน็บ|สวน|สอด)|สาธิต|teach\s*-?\s*back|technique|สอน(?:การ)?(?:ใช้|พ่น|สูด|ฉีด|หยอด|ป้าย|อม|เหน็บ|สวน|สอด)|ประเมิน(?:การ)?(?:ใช้|พ่น|สูด|ฉีด)|(?:พ่น|สูด|ฉีด)(?:ยา)?\S{0,6}(?:ไม่)?ถูก|ทำ(?:ได้)?(?:ไม่)?ถูก/i;
/** อุปกรณ์จากคำในข้อความ (นอกเหนือ TECH_GUESS ของชื่อยา) — ลำดับสำคัญ: เฉพาะเจาะจงก่อน */
const TECH_TEXT = [
  [/ปากกา(?:อินซูลิน|ฉีด(?:อินซูลิน)?)|อินซูลิน(?:ชนิด)?ปากกา|insulin\s*pen/i, "INSULIN_PEN"],
  [/(?:อินซูลิน|insulin)\S*\s*(?:\S+\s*){0,3}?(?:ขวด|vial|ไซริงค์|syringe)|(?:ไซริงค์|syringe)\S*\s*(?:\S+\s*){0,3}?(?:อินซูลิน|insulin)/i, "INSULIN_VIAL"],
  [/ยาพ่น\S*\s*(?:\S+\s*){0,3}?(?:กับ|ร่วมกับ|ผ่าน|ต่อ)?\s*spacer|spacer/i, "PMDI_SPACER"],
  [/ยา(?:พ่น|สูด)(?:ชนิด)?(?:ละออง|สเปรย์)|ยาพ่นแบบกด|\bp?mdi\b/i, "PMDI"],
];
/** รูปแบบยาที่พยาบาลให้ใน รพ. ได้ตามปกติ (พ่นฝอย หยอดตา อมใต้ลิ้น เหน็บ ...) — นับเมื่อคำว่าเทคนิค/สอน/สาธิตอยู่ประโยคเดียวกันเท่านั้น */
const TECH_NEAR = [
  [/พ่นฝอย(?:ละออง)?|nebuli[sz]er|\bnebules?\b/gi, "NEBULIZER"],
  [/หยอดตา|hista-?oph|poly-?oph|lac-?oph|bimatoprost|brimonidine|brinzolamide|timolol|eye\s*drops?/gi, "EYE_DROP"],
  [/ป้ายตา|maxitrol|eye\s*oint\w*/gi, "EYE_OINT"],
  [/หยอดหู|ear\s*drops?/gi, "EAR_DROP"],
  [/อม(?:ยา)?ใต้ลิ้น|\bsublingual\b|\bisdn\b\s*(?:5\s*mg\s*)?sl\b|isordil/gi, "SL_TAB"],
  [/เหน็บ(?:ยา)?(?:ทวาร|ก้น)|(?:glycerin\s*)?suppositor\w*/gi, "SUPPOSITORY"],
  [/สวน(?:ทวาร|ก้น|อุจจาระ)|(?:unison\s*)?enema/gi, "ENEMA"],
  [/(?:เหน็บ|สอด)(?:ยา)?(?:ทาง)?ช่องคลอด|vaginal\s*(?:tab\w*|supp\w*)/gi, "VAGINAL"],
  [/erythropoietin|\bepo\b|eprex|espogen|hemax/gi, "SC_SYRINGE"],
];
const NEAR_ONLY = new Set(TECH_NEAR.map((x) => x[1]));
/** แนวคิดของแต่ละขั้น: step = คำในข้อความขั้นตอน (ใช้หาว่าขั้นไหนของอุปกรณ์) · bad = วลีบอกว่าทำผิดในขั้นนั้น */
const TECH_CONCEPTS = [
  { step: /^(?:เปิดฝาครอบ\s*)?เขย่า|ชนิดขุ่น:\s*คลึง/, bad: /(?:ไม่|ลืม|ไม่ได้)\s*(?:เขย่า|คลึง(?!\S*\s*(?:ตำแหน่ง|จุด)ฉีด)|พลิก)|not shak/i },
  { step: /หายใจออกให้สุด/, bad: /(?:ไม่|ไม่ได้|ลืม)\s*หายใจออก|เป่า(?:ลม)?\s*(?:เข้า|ใส่)\s*(?:หลอด|เครื่อง|อุปกรณ์)|not exhal/i },
  { step: /อมปาก/, bad: /อมปาก\S*\s*ไม่(?:สนิท|แน่น)|ไม่(?:ได้)?อมปาก|ปากไม่สนิท|ลมรั่ว|ปิดปากไม่สนิท/ },
  { step: /กดพ่น.*พร้อม|กดปุ่มปล่อยยา\s*พร้อม/, bad: /(?:กด|พ่น)\S*\s*(?:\S+\s*){0,3}?ไม่พร้อม(?:กัน)?|ไม่สัมพันธ์กับ(?:การ)?หายใจ|กดก่อนหายใจ|หายใจ\S*ไม่ทัน|coordinat/i },
  { step: /สูด(?:หายใจ)?เข้า\S*\s*(?:\S+\s*){0,2}?เร็ว|เร็ว แรง|เร็วและลึก/, bad: /สูด\S*\s*(?:ไม่แรง|เบา|ไม่ลึก|ไม่พอ)|แรงสูด\S*\s*ไม่พอ|weak inhal/i },
  { step: /หายใจเข้า\S*\s*ช้า|ยาว สม่ำเสมอ/, bad: /(?:สูด|หายใจเข้า)\S*\s*เร็วเกิน/ },
  { step: /กลั้นหายใจ/, bad: /(?:ไม่|ไม่ได้|ลืม)\s*กลั้น|กลั้น(?:หายใจ)?\S*\s*(?:ไม่(?:นาน|ได้|ถึง|พอ)|สั้น|แค่)|no breath.?hold/i },
  { step: /บ้วนปาก/, bad: /(?:ไม่|ไม่ได้|ลืม)\s*(?:บ้วนปาก|กลั้วคอ)|not rins/i },
  { step: /รอ 30/, bad: /(?:ไม่|ไม่ได้)\s*รอ|พ่น\S*\s*ติดกัน/ },
  { step: /คลิก|คันโยก|หมุนฐาน/, bad: /(?:ไม่|ไม่ได้|ลืม)\s*(?:หมุน|เลื่อน|โหลด|ง้าง)|หมุน\S*\s*ไม่สุด|ไม่(?:ได้ยิน|มี)เสียง\s*(?:“|")?คลิก/ },
  { step: /เจาะแคปซูล/, bad: /(?:ไม่|ไม่ได้|ลืม)\s*(?:กด)?เจาะ/ },
  { step: /ห้ามกลืนแคปซูล/, bad: /กลืนแคปซูล/ },
  { step: /prime|ทดสอบเข็ม/i, bad: /(?:ไม่|ไม่ได้|ลืม)\s*(?:prime|ไล่ยา|ทดสอบเข็ม)/i },
  { step: /ตั้งขนาดยา|ดูดยาให้ได้ขนาด/, bad: /(?:หมุน|ตั้ง|ดูด)\S*\s*(?:ขนาด|ยูนิต|unit)\S*\s*(?:ผิด|ไม่ถูก|ไม่ตรง)/i },
  { step: /ค้างเข็ม/, bad: /(?:ไม่|ไม่ได้|ลืม)\s*ค้างเข็ม|ถอนเข็ม\S*\s*(?:เร็ว|ทันที)|ค้างเข็ม\S*\s*(?:ไม่(?:ถึง|นาน|พอ)|แค่)/ },
  { step: /หมุนเวียน|สลับซ้าย/, bad: /ฉีด\S*\s*(?:ที่)?\s*(?:จุด|ตำแหน่ง)เดิม|(?:ไม่|ไม่ได้)\s*(?:หมุนเวียน|สลับ)(?:ตำแหน่ง|จุด)|lipohypertroph|ก้อนไขมัน/i },
  { step: /ไม่ไล่ฟองอากาศ/, bad: /(?<!ไม่)(?<!ไม่ได้)ไล่ฟอง/ },
  { step: /ไม่คลึง\/นวด/, bad: /(?<!ไม่)(?:คลึง|นวด)\S*\s*(?:ตำแหน่ง|จุด)\s*(?:ที่)?ฉีด/ },
  { step: /ล้าง spacer/, bad: /(?:ไม่|ไม่ได้)\s*(?:เคย)?ล้าง\s*spacer/i },
  { step: /ปลาย(?:ขวด|หลอด)\S*\s*ไม่แตะ|ปลาย(?:ขวด|หลอด)ไม่แตะ/, bad: /ปลาย(?:ขวด|หลอด)\S*\s*(?:แตะ|โดน|สัมผัส|ชน)/ },
  { step: /กดหัวตา/, bad: /(?:ไม่|ไม่ได้|ลืม)\s*กดหัวตา/ },
  { step: /เว้นห่างกัน/, bad: /(?:ไม่|ไม่ได้)\s*เว้น(?:ระยะ|ช่วง|ห่าง)|หยอด\S*\s*ติดกัน/ },
  { step: /หยอด 1 หยด/, bad: /หยอด\S*\s*(?:หลายหยด|[2-9]\s*(?:-\s*[2-9]\s*)?หยด)|หยอด\S*\s*ไม่(?:เข้า|โดน|ลง)\S*ตา/ },
  { step: /ดึงใบหู/, bad: /(?:ไม่|ไม่ได้|ลืม)\s*ดึงใบหู/ },
  { step: /ใต้ลิ้น ปล่อยให้ละลาย/, bad: /(?:เคี้ยว|กลืน)ยา(?:อม)?|กลืนทั้งเม็ด/ },
  { step: /กลั้นไว้ 5/, bad: /(?:ไม่|ไม่ได้)\s*กลั้น(?!\s*หายใจ)|ถ่ายทันที/ },
  { step: /ถือกระเปาะตั้งตรง/, bad: /พ่น\S*\s*ไม่หมด|กระเปาะเอียง/ },
];
const TECH_AFTER = /หลัง(?:จาก)?(?:การ)?(?:สอน|แนะนำ|ให้คำแนะนำ|ให้ความรู้|ฝึก|สาธิต)|สอน\S*\s*(?:ซ้ำ\s*)?(?:จน|แล้ว)|สาธิตกลับ|teach\s*-?\s*back|after (?:teach|educat|counsel|demonstrat)/i;
const TECH_ALL_OK = /(?:ทำ|ใช้|พ่น|สูด|ฉีด|สาธิต(?:กลับ)?)\S*\s*(?:ยา\S*\s*)?(?:ได้\s*)?ถูก(?:ต้อง)?\s*(?:ครบ\s*)?ทุก\s*(?:ขั้น(?:ตอน)?|ข้อ)|ถูก(?:ต้อง)?(?:ครบ)?ทุก(?:ขั้น(?:ตอน)?|ข้อ)|ทำได้(?:ถูกต้อง)?ครบ(?:ทุก)?(?:ขั้น(?:ตอน)?|ข้อ)?|all steps? correct/i;
const TECH_OK = /(?:ทำ|ใช้|พ่น|สูด|ฉีด|สาธิต(?:กลับ)?)\S*\s*(?:ยา\S*\s*)?(?:ได้\s*)?ถูกต้อง(?!\s*(?:บาง|เฉพาะ))|correctly/i;
const TECH_REST_OK = /(?:ขั้น(?:ตอน)?|ข้อ)(?:อื่น|ที่เหลือ)\S*\s*(?:ทำ\S*\s*)?(?:ได้\s*)?ถูก/;

/** ชื่อผลิตภัณฑ์รอบคำที่จับได้ เช่น "Seretide Evohaler", "Symbicort" (ไม่เอาคำกลาง ๆ อย่าง MDI / inhaler / spacer) */
const GENERIC_DEVICE = /^(?:p?mdi|inhaler|spacer|pen|insulin|on|use|ใช้)$/i;
function productAt(t, i, len) {
  let s = i, e = i + len;
  while (e < t.length && /[\w+-]/.test(t[e])) e++;
  while (s > 0 && /[\w+-]/.test(t[s - 1])) s--;
  const words = [t.slice(s, e)];
  const prev = /([A-Za-z][\w+-]*)\s+$/.exec(t.slice(Math.max(0, s - 30), s));
  if (prev && !GENERIC_DEVICE.test(prev[1])) words.unshift(prev[1]);
  const w = words.filter((x) => !GENERIC_DEVICE.test(x));
  return w.length ? w.join(" ") : "";
}

/** SOAP → [{ device, product, pre: [Y|N|""], post: [...] }] สูงสุด MAX_TECH_CHECKS อุปกรณ์ */
export function techFromSoap(soap = {}, opt = {}) {
  const parts = ["subjective", "objective", "assessment", "plan"].map((k) => String(soap[k] ?? ""));
  const all = parts.filter(Boolean).join(" \n ");
  if (!all.trim() || !TECH_CONTEXT.test(all)) return [];
  const drugs = (opt.drugs ?? []).filter(Boolean);
  // อุปกรณ์จากชื่อยาที่อ่านได้ / ชื่อยาในข้อความ / คำบอกอุปกรณ์ — ยาพ่นฝอย (nebule) ไม่ใช่อุปกรณ์ที่ต้องประเมิน
  const found = new Map();
  const add = (key, product = "") => { if (key && !found.has(key)) found.set(key, product); else if (key && product && !found.get(key)) found.set(key, product); };
  const notNeb = (t, i, len) => !/^\s*(?:nebul|neb\b|nb\b|พ่นฝอย|syr|tab|เม็ด)/i.test(t.slice(i + len, i + len + 12));
  for (const d of drugs) {
    const k = TECH_GUESS.find(([re]) => re.test(d))?.[1];
    if (k && !/^INSULIN/.test(k) && !NEAR_ONLY.has(k) && notNeb(all, Math.max(0, lower(all).indexOf(lower(d))), d.length)) add(k, d);
  }
  for (const [re, k] of TECH_GUESS) {
    if (/^INSULIN/.test(k) || NEAR_ONLY.has(k)) continue; // อินซูลิน: ต้องบอกชนิดอุปกรณ์ (ปากกา/ขวด) ใน TECH_TEXT
    // ชื่อเดียวกันอาจเขียนทั้งแบบพ่นฝอยและแบบกด (Berodual NB ... Berodual MDI) → ดูทุกตำแหน่ง
    const m = [...all.matchAll(new RegExp(re.source, "gi"))].find((x) => notNeb(all, x.index, x[0].length));
    if (m) add(k, productAt(all, m.index, m[0].length));
  }
  for (const [re, k] of TECH_TEXT) if (re.test(all)) add(k);
  for (const [re, k] of TECH_NEAR) for (const m of all.matchAll(re)) {
    const line = (s, back) => { const x = s.split(/[\n;]/); return back ? x[x.length - 1].slice(-45) : x[0].slice(0, 45); };
    if (!TECH_CONTEXT.test(`${line(all.slice(0, m.index), true)}${m[0]}${line(all.slice(m.index + m[0].length), false)}`)) continue;
    add(k, /^[\x00-\x7f]+$/.test(m[0]) && !/^(?:nebul|eye|ear|sublingual|vaginal|enema$|suppositor)/i.test(m[0]) ? m[0].trim() : "");
  }
  // ระบุ spacer แล้ว → เป็น MDI + spacer (ไม่ใช่ MDI เปล่า)
  if (found.has("PMDI_SPACER") && found.has("PMDI")) { if (!found.get("PMDI_SPACER")) found.set("PMDI_SPACER", found.get("PMDI")); found.delete("PMDI"); }
  if (found.has("INSULIN_PEN") && found.has("INSULIN_VIAL")) found.delete("INSULIN_VIAL");
  if (!found.size) return [];

  // แบ่งข้อความ: ก่อนสอน | หลังสอน
  const cut = TECH_AFTER.exec(all);
  const before = cut ? all.slice(0, cut.index) : all;
  const after = cut ? all.slice(cut.index) : "";
  const mark = (dev, text) => {
    const n = dev.steps.length;
    const out = Array(n).fill("");
    if (!text.trim()) return out;
    // ประโยคที่ปฏิเสธ "ถูกทุกขั้น" (เช่น "ยังทำไม่ถูกทุกขั้น") ไม่นับ
    const allOk = TECH_ALL_OK.test(text) && !/ไม่ถูก(?:ต้อง)?\s*(?:ครบ\s*)?ทุก/.test(text);
    let bad = 0;
    for (const c of TECH_CONCEPTS) {
      if (!c.bad.test(text)) continue;
      dev.steps.forEach((st, i) => { if (c.step.test(st)) { out[i] = "N"; bad++; } });
    }
    if (allOk && !bad) return out.fill("Y");
    if (bad && TECH_REST_OK.test(text)) return out.map((v) => v || "Y");
    return out;
  };
  const res = [];
  for (const [key, product] of found) {
    const dev = TECH_DEVICES.find((d) => d.key === key);
    if (!dev) continue;
    const pre = mark(dev, before);
    let post = mark(dev, after);
    // หลังสอน "ทำได้ถูกต้อง" (ไม่ระบุข้อผิด) → ถูกทุกข้อ
    if (after && post.every((v) => !v) && TECH_OK.test(after) && !/ไม่ถูก/.test(after)) post = post.map(() => "Y");
    res.push({ device: key, product: clip(product, 120), pre, post });
    if (res.length >= MAX_TECH_CHECKS) break;
  }
  return res;
}
