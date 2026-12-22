/* =====================================================================
 * js/detail-prefill.js — เติมแบบฟอร์มรายละเอียด DRP จากข้อมูลที่กรอกไว้แล้วในส่วนอื่น (ไม่ต้องมี SOAP)
 *   ชื่อยา + ความแรง → ขนาดยาที่สั่ง · CrCl/น้ำหนัก/แล็บ → ค่าที่ใช้ประเมิน · ตารางไต → ขนาดยาที่แนะนำ
 *   ยาตัวที่สอง → คู่ DDI · ประวัติแพ้ยาของ AN → ADR · แท็กความเสี่ยง/ชนิดยา → สิ่งที่ต้องติดตาม
 *   ฟังก์ชันล้วน (ไม่แตะ DOM) — ค่าที่คืนตรงกับ field/option ใน DRP_DETAIL_FORMS
 * ===================================================================== */
import { findDdiPairs } from "./ddi.js";
import { renalDoseFor } from "./renal-dose.js";

const lower = (t) => String(t ?? "").toLowerCase();
const clip = (t, n = 200) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** ความแรงที่ต่อท้ายชื่อยา เช่น "Ceftriaxone 1 g inj" → "1 g", "Enoxaparin 40 mg/0.4 mL" → "40 mg/0.4 mL" */
export function strengthOf(drug) {
  const m = /(\d+(?:\.\d+)?\s*(?:mcg|mg|g|units?|iu|mEq|ml|%)(?:\s*\/\s*\d*(?:\.\d+)?\s*(?:ml|tab|cap|dose|puff|actuation))?)/i.exec(String(drug ?? ""));
  return m ? m[1].replace(/\s+/g, " ").trim() : "";
}

const LAB_RE = /\b(CrCl|eGFR|SCr|Cr|BUN|INR|K|Na|Mg|ALT|AST|TB|Alb|Plt|WBC|ANC|Hb|DTX|FBS|HbA1c|trough|peak|(?:vanco|digoxin|phenytoin|valproate|lithium)\s*(?:level|trough)?)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(mL\/min(?:\/1\.73\s*m2)?|mg\/dL|mmol\/L|mEq\/L|mcg\/mL|µg\/mL|ng\/mL|U\/L|g\/dL|%)?/gi;
/** ค่าแล็บในข้อความค่าทางคลินิก เช่น "SCr 2.1 mg/dL, K 5.8" */
export function labsOf(text) {
  const out = [];
  for (const m of String(text ?? "").matchAll(LAB_RE)) {
    const s = [m[1], m[2], m[3]].filter(Boolean).join(" ");
    if (!out.some((x) => lower(x.split(" ")[0]) === lower(m[1]))) out.push(s);
  }
  return out;
}

const TDM_RE = /vanco|amikacin|gentamicin|digoxin|phenytoin|valpro|lithium|theophylline|aminophylline|carbamazepine|tacrolimus|cyclosporin/i;
const NEEDS_MONITOR = [
  [/warfarin/i, "INR / การแข็งตัวของเลือด"],
  [/heparin|enoxaparin|fondaparinux/i, "CBC"],
  [/insulin|glipizide|glibenclamide|gliclazide|metformin/i, "ระดับน้ำตาลในเลือด"],
  [/potassium|kcl|spironolactone|enalapril|losartan|furosemide/i, "เกลือแร่ (K/Na/Mg)"],
  [/amikacin|gentamicin|vanco|colistin|amphotericin|tenofovir/i, "การทำงานของไต (SCr/eGFR)"],
  [/isoniazid|rifampicin|pyrazinamide|amiodarone|valpro/i, "การทำงานของตับ"],
];
/** INR ใช้ติดตาม warfarin — ยาต้านการแข็งตัวชนิดอื่น (LMWH/heparin/DOAC) ที่ไม่มี warfarin ร่วม ไม่ต้องทวงค่า INR */
export const inrRelevant = (names) => /warfarin|orfarin/i.test(names) || !/heparin|enoxaparin|clexane|fondaparinux|rivaroxaban|apixaban|dabigatran|edoxaban/i.test(names);
const RISK_MONITOR = { NTI: "ระดับยาในเลือด (TDM)", WARFARIN: "INR / การแข็งตัวของเลือด", RENAL: "การทำงานของไต (SCr/eGFR)", INSULIN: "ระดับน้ำตาลในเลือด", AMS: "ผลเพาะเชื้อ" };

/**
 * @param {string[]} keys รหัสแบบฟอร์มที่เปิดอยู่ (OVERDOSE, DDI, ADR, ...)
 * @param {{drug?: string, drugs?: string[], crcl?: number|null, weight?: number|null, values?: string,
 *          riskKeys?: string[], alerts?: {drug: string, kind?: string, reaction?: string}[],
 *          matchDrug?: (a: string, b: string) => boolean}} ctx
 * @returns {Record<string, Record<string, string|string[]>>}
 */
export function prefillDetails(keys, ctx = {}) {
  const want = new Set(keys ?? []);
  const drug = String(ctx.drug ?? "").trim();
  const drugs = [...new Set([drug, ...(ctx.drugs ?? [])].filter(Boolean))];
  const crcl = Number.isFinite(Number(ctx.crcl)) && ctx.crcl !== null && ctx.crcl !== "" ? Number(ctx.crcl) : null;
  const weight = Number.isFinite(Number(ctx.weight)) && ctx.weight !== null && ctx.weight !== "" ? Number(ctx.weight) : null;
  const labs = labsOf(ctx.values);
  const risks = new Set(ctx.riskKeys ?? []);
  const out = {};
  const set = (key, field, val) => {
    if (!want.has(key) || val === undefined || val === null || val === "" || (Array.isArray(val) && !val.length)) return;
    (out[key] ??= {})[field] = val;
  };
  const basis = clip([crcl !== null && !labs.some((l) => /^crcl/i.test(l)) ? `CrCl ${crcl} mL/min` : "", weight !== null ? `BW ${weight} kg` : "", ...labs].filter(Boolean).join(", "), 120);

  /* ขนาดยาสูง/ต่ำ */
  const renal = drug ? renalDoseFor([drug], crcl) : [];
  for (const key of ["OVERDOSE", "SUBDOSE"]) {
    set(key, "ordered", strengthOf(drug));
    set(key, "basis", basis);
    const causes = [];
    if (renal.length && crcl !== null && crcl < 60) causes.push("ไม่ได้ปรับตามการทำงานของไต");
    if (TDM_RE.test(drug) && labs.some((l) => /trough|peak|level/i.test(l))) causes.push("ระดับยาในเลือดไม่อยู่ในช่วงเป้าหมาย");
    set(key, "causes", causes);
  }

  /* ปฏิกิริยาระหว่างยา: คู่ยาจากยาที่บันทึก (ยาหลัก + ยาอื่น + ยาในค่าทางคลินิก) */
  const pair = findDdiPairs(drugs)[0];
  if (pair) {
    const main = lower(drug);
    const other = lower(pair.a) === main ? pair.b : lower(pair.b) === main ? pair.a : pair.b;
    set("DDI", "pairDrug", clip(other, 120));
    set("DDI", "level", pair.level);
    set("DDI", "effect", clip(pair.effect, 200));
    set("DDI", "management", pair.manage);
  }

  /* ADR: ประวัติแพ้ยา/ADR เดิมของ AN นี้กับยาตัวเดียวกัน */
  const match = ctx.matchDrug ?? ((a, b) => lower(a) === lower(b));
  const hit = drug ? (ctx.alerts ?? []).find((a) => match(a.drug, drug)) : null;
  if (hit) {
    if (hit.kind) set("ADR", "kind", hit.kind);
    set("ADR", "reaction", clip(hit.reaction ?? "", 200));
  }

  /* สิ่งที่ต้องติดตาม: จากแท็กความเสี่ยง + ชนิดยา */
  const items = new Set();
  for (const r of risks) if (RISK_MONITOR[r] && (r !== "WARFARIN" || inrRelevant(drugs.join(" ")))) items.add(RISK_MONITOR[r]);
  if (TDM_RE.test(drug)) items.add("ระดับยาในเลือด (TDM)");
  for (const [re, it] of NEEDS_MONITOR) if (re.test(drug)) items.add(it);
  set("MONITOR", "items", [...items]);

  /* ข้อมูลประกอบ / ยาที่เกี่ยวข้อง */
  set("SELECTION", "evidence", clip(basis, 200));
  set("ADHERENCE", "relatedDrug", clip(drugs.join(", "), 200));
  set("ROUTE", "current", clip(drug, 200));
  set("OMISSION", "relatedDrug", clip(drug, 200));
  return out;
}
