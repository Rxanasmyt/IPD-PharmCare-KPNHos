/* =====================================================================
 * js/clinical-rules.js — ตรวจกฎทางคลินิกจากข้อมูลที่กรอก (ยา + ค่าแล็บ + แท็กความเสี่ยง + อายุ)
 *   ฟังก์ชันล้วน (ไม่แตะ DOM) — แสดงใต้กล่อง SOAP ระหว่างกรอก และในหน้าต่าง “ตรวจสอบก่อนบันทึก”
 *   เป็นคำเตือนเท่านั้น ไม่บล็อกการบันทึก และไม่เติม/แก้ค่าให้เอง
 *   กฎแต่ละข้อมี fixDrp / fixInt = DRP หรือการจัดการที่ถือว่า “จัดการแล้ว” → ถ้าเลือกไว้จะไม่เตือนซ้ำ
 *
 *   เพิ่ม/แก้กฎได้ที่ฟังก์ชัน clinicalRuleIssues ด้านล่าง (ข้อมูลยาอยู่ใน drug-knowledge.js / renal-dose.js / ddi.js)
 * ===================================================================== */
import { DRP, INT, RISK } from "./constants.js";
import { renalDoseFor } from "./renal-dose.js";
import { findDdiPairs } from "./ddi.js";
import { HEPATIC, PREGNANCY, BEERS, PEDS, G6PD_RISK, NO_CRUSH, maxDailyFor, pedsMaxFor } from "./drug-knowledge.js";
import { labValue, dailyMg, isTopical, amountMg, withStrength } from "./clinical-parse.js";
export { labValue, dailyMg };

const str = (x) => String(x ?? "").trim();
const low = (x) => str(x).toLowerCase();
const fmt = (n) => (Math.round(n * 100) / 100).toLocaleString("en-US");

const K_UP = /spironolactone|eplerenone|amiloride|enalapril|lisinopril|captopril|ramipril|perindopril|losartan|valsartan|candesartan|irbesartan|telmisartan|fimasartan|potassium chloride|\bkcl\b|elixir kcl|co-?trimoxazole|bactrim|trimethoprim/;
const HYPO = /insulin|glibenclamide|glyburide|glipizide|gliclazide|glimepiride/;
const BLEED = /warfarin|orfarin|enoxaparin|bemiparin|heparin|rivaroxaban|apixaban|dabigatran|edoxaban|fondaparinux|aspirin|clopidogrel|ticagrelor|ibuprofen|diclofenac|naproxen|celecoxib|etoricoxib|piroxicam|meloxicam|ketorolac|parecoxib|mefenamic|tenoxicam/;
const DUP_CLASSES = [
  ["PPI", /omeprazole|esomeprazole|lansoprazole|pantoprazole|rabeprazole/],
  ["NSAIDs", /ibuprofen|diclofenac|naproxen|celecoxib|etoricoxib|piroxicam|meloxicam|indomethacin|mefenamic|ketorolac|parecoxib|tenoxicam/],
  ["Statin", /simvastatin|atorvastatin|rosuvastatin|pravastatin|lovastatin|pitavastatin/],
  ["Benzodiazepine", /diazepam|lorazepam|alprazolam|clonazepam|midazolam|chlordiazepoxide|clorazepate/],
  ["ACEI", /enalapril|lisinopril|captopril|ramipril|perindopril/],
  ["ARB", /losartan|valsartan|candesartan|irbesartan|telmisartan|fimasartan/],
  ["ยาต้านการแข็งตัวของเลือด", /warfarin|orfarin|enoxaparin|bemiparin|rivaroxaban|apixaban|dabigatran|edoxaban|fondaparinux/],
  ["Sulfonylurea", /glibenclamide|glyburide|glipizide|gliclazide|glimepiride/],
  ["Paracetamol", /paracetamol|acetaminophen|tylenol/],
];
/** รายการ Beers ที่เตือนก่อนบันทึก (ที่เหลือแสดงเป็นข้อมูลอ้างอิงอย่างเดียว) */
const BEERS_ALERT = new Set(["Benzodiazepine", "Z-drug", "Antihistamine รุ่นที่ 1", "TCA", "Sulfonylurea (ออกฤทธิ์นาน)", "ยาคลายกล้ามเนื้อ", "Metoclopramide", "Benzhexol / Benztropine", "Pethidine"]);

/** พร่องเอนไซม์ G6PD (ไม่นับ "G6PD ปกติ/normal/negative") */
export const hasG6pd = (text) => /g-?6-?pd/i.test(text) && !/g-?6-?pd\s*(?:level\s*)?[:=]?\s*(?:ปกติ|normal|neg|ไม่พบ|ไม่พร่อง)/i.test(text);
/** บริบทให้นมบุตร (ไม่ได้ตั้งครรภ์) จากข้อความที่กรอก */
const LACTATING = /ให้นม|lactat|breast\s*-?feed|หลังคลอด|post-?partum/i, PREGNANT = /ตั้งครรภ์|ครรภ์|pregnan|\bga\s*\d/i;
const DIURETIC = /furosemide|hydrochlorothiazide|\bhctz\b|indapamide|spironolactone|chlorthalidone|amiloride/;
const RAAS = /enalapril|lisinopril|captopril|ramipril|perindopril|losartan|valsartan|candesartan|irbesartan|telmisartan|fimasartan/;
const HEPARIN = /enoxaparin|bemiparin|heparin/;

/**
 * @param {object} v ข้อมูลจากฟอร์ม (form.read())
 * @param {{drugs?: string[], text?: string}} opt drugs = ยาทั้งหมดที่เกี่ยวข้อง (ยาหลัก/ยาอื่น/ยาในค่าทางคลินิก), text = ข้อความเพิ่ม (เช่น SOAP O)
 * @returns {{msg: string, at: string, level: "high"|"warn", rule: string, detail?: [string, string]}[]}
 */
export function clinicalRuleIssues(v = {}, opt = {}) {
  const list = (x) => (Array.isArray(x) ? x : []);
  const drps = new Set(list(v.drpCategories)), ints = new Set(list(v.interventions)), risks = new Set(list(v.riskTags));
  const det = v.drpDetails && typeof v.drpDetails === "object" ? v.drpDetails : {};
  const main = str(v.drugName);
  const drugs = [...new Set([main, ...(opt.drugs ?? [])].map(str).filter((d) => d && !isTopical(d)))];
  const lows = drugs.map(low);
  const any = (re) => lows.some((d) => re.test(d));
  const named = (re) => drugs.filter((d) => re.test(low(d)));
  const text = `${str(v.clinicalValues)} ${str(v.clinicalNote)} ${str(opt.text)}`;
  const num = (x) => (x !== null && x !== undefined && x !== "" && Number.isFinite(Number(x)) ? Number(x) : null);
  const crcl = num(v.crcl) ?? labValue(text, ["crcl", "egfr"]);
  const age = num(v.patientAge);
  const out = [];
  /** fixDrp/fixInt: key ของ DRP/INT ที่ถือว่าจัดการแล้ว */
  /** suggest = DRP ที่แนะนำให้บันทึก (ค่าเริ่มต้น = fixDrp ตัวแรก) */
  const add = (rule, level, msg, { fixDrp = [], fixInt = [], at = "drp", detail, suggest = fixDrp[0] } = {}) => {
    if (fixDrp.some((k) => drps.has(DRP[k])) || fixInt.some((k) => ints.has(INT[k]))) return;
    if (out.some((o) => o.msg === msg)) return;
    out.push({ rule, level, msg, at, ...(detail ? { detail } : {}), ...(suggest && DRP[suggest] ? { suggest } : {}) });
  };
  const DOSE_FIX = ["STOP", "SWITCH", "DOSE_ADJ", "DOSE_CALC"];

  // 1) ห้ามใช้/หลีกเลี่ยงตามการทำงานของไต
  if (crcl != null) {
    for (const r of renalDoseFor(drugs, crcl)) {
      if (/ห้ามใช้|หลีกเลี่ยง|ไม่แนะนำ/.test(r.text)) add("renal", /ห้ามใช้/.test(r.text) ? "high" : "warn", `${/ห้ามใช้/.test(r.text) ? "⛔" : "⚠️"} ${r.name} ที่ ${r.basis} ${fmt(crcl)}: ${r.text}`, { fixDrp: ["OVERDOSE", "SELECTION"], fixInt: DOSE_FIX, suggest: /ห้ามใช้/.test(r.text) ? "SELECTION" : "OVERDOSE" });
    }
  }
  // 2) INR สูง ขณะได้ warfarin
  const inr = labValue(text, ["inr"]);
  const valve = /ลิ้นหัวใจเทียม|mechanical (?:heart )?valve|prosthetic valve/i.test(text);
  if (inr != null && inr > (valve ? 3.5 : 3) && any(/warfarin|orfarin/)) {
    const bleed = " · ถ้าเลือดออกรุนแรง: vitamin K IV ร่วมกับ PCC/FFP";
    const plan = inr > 10 ? `งด warfarin และให้ vitamin K ชนิดกิน แม้ไม่มีเลือดออก${bleed}`
      : inr >= 4.5 ? `งด warfarin ชั่วคราว ประเมินเลือดออก ตรวจ INR ซ้ำ — ถ้าไม่มีเลือดออก แนวทางไม่แนะนำให้ vitamin K เป็นประจำ${bleed}`
      : "ทบทวนขนาดยา ยา/อาหารที่มีปฏิกิริยา และตรวจ INR ซ้ำ";
    add("inr", inr >= 4.5 ? "high" : "warn", `${inr >= 4.5 ? "⛔" : "⚠️"} INR ${fmt(inr)} สูงกว่าเป้าหมาย ${valve ? "(ลิ้นหัวใจเทียม 2.5–3.5)" : "(ทั่วไป 2–3)"} ขณะได้ warfarin — ${plan}`, { fixDrp: ["OVERDOSE", "DDI", "MONITOR", "ADR"], fixInt: ["STOP", "DOSE_ADJ"], at: "values" });
  }
  if (inr != null && inr < 2 && any(/warfarin|orfarin/)) add("inr-low", "warn", `⚠️ INR ${fmt(inr)} ต่ำกว่าเป้าหมาย (ทั่วไป 2–3) ขณะได้ warfarin — ตรวจความร่วมมือ ยา/อาหารที่ลดฤทธิ์ และระยะเวลาที่ได้ยา (ถ้าเพิ่งเริ่มยา INR ยังไม่ถึงเป้าหมายได้)`, { fixDrp: ["SUBDOSE", "DDI", "ADHERENCE", "MONITOR", "OVERDOSE", "ADR"], fixInt: ["DOSE_ADJ", "LAB", "STOP"], at: "values" });
  // 3) โพแทสเซียม
  const k = labValue(text, ["k\\+?", "potassium", "โพแทสเซียม"]);
  if (k != null && k >= 5.5 && any(K_UP)) add("k-high", k >= 6 ? "high" : "warn", `${k >= 6 ? "⛔" : "⚠️"} K ${fmt(k)} mEq/L ขณะได้ยาที่เพิ่ม K (${named(K_UP).join(", ")}) — พิจารณางด/ลดขนาด${k >= 6 ? " และตรวจ ECG" : ""}`, { fixDrp: ["OVERDOSE", "DDI", "ADR", "SELECTION"], fixInt: ["STOP", "DOSE_ADJ", "SWITCH"], at: "values", suggest: "ADR" });
  if (k != null && k < 3.5 && any(/digoxin/)) add("k-dig", "warn", `⚠️ K ${fmt(k)} mEq/L ต่ำ ขณะได้ digoxin — เพิ่มความเสี่ยงพิษ digoxin (ควรแก้ K)`, { fixDrp: ["MONITOR", "DDI", "INDICATION"], fixInt: ["START", "LAB"], at: "values" });
  // 4) น้ำตาลต่ำ ขณะได้ insulin / sulfonylurea
  const glu = labValue(text, ["dtx", "fbs", "glucose", "bs"]);
  if (glu != null && glu < 70 && any(HYPO)) add("hypo", glu < 54 ? "high" : "warn", `${glu < 54 ? "⛔" : "⚠️"} น้ำตาล ${fmt(glu)} mg/dL ต่ำ ขณะได้ ${named(HYPO).join(", ")} — ทบทวนขนาดยา`, { fixDrp: ["OVERDOSE", "ADR", "DDI"], fixInt: ["STOP", "DOSE_ADJ"], at: "values", suggest: "ADR" });
  // 5) ระดับยาในเลือดสูง (TDM)
  const vt = labValue(text, ["vanco\\s*trough", "vanco", "trough"]);
  if (vt != null && vt > 20 && any(/vancomycin/)) add("tdm-vanco", "warn", `⚠️ Vancomycin trough ${fmt(vt)} mcg/mL สูง (> 20) เสี่ยงพิษต่อไต — ทบทวนขนาด/ช่วงให้ยา (แนวทาง 2020 แนะนำใช้ AUC 400–600 ถ้าคำนวณได้)`, { fixDrp: ["OVERDOSE", "MONITOR"], fixInt: ["DOSE_ADJ", "STOP"], at: "values" });
  const dg = labValue(text, ["digoxin"]);
  if (dg != null && dg > 2 && any(/digoxin/)) add("tdm-dig", "high", `⛔ Digoxin level ${fmt(dg)} ng/mL สูง (> 2) — พิจารณางดยา ติดตามอาการพิษ/ECG/K`, { fixDrp: ["OVERDOSE", "MONITOR", "ADR"], fixInt: ["STOP", "DOSE_ADJ"], at: "values" });
  // 6) เกล็ดเลือดต่ำ + ยาที่เพิ่มความเสี่ยงเลือดออก
  const HIT = " · ถ้าลดลง > 50% จากเดิมหลังได้ยา 5–10 วัน ให้ประเมิน HIT (4T score)";
  const pltRaw = labValue(text, ["plt", "platelets?"]);
  const plt = pltRaw != null && pltRaw >= 1000 ? pltRaw / 1000 : pltRaw; // 45,000 /µL = 45 ×10³/µL
  if (plt != null && plt < 50 && plt > 0 && any(BLEED)) add("plt", "warn", `⚠️ Plt ${fmt(plt)} ×10³/µL ต่ำ ขณะได้ ${named(BLEED).join(", ")} — เสี่ยงเลือดออก${any(HEPARIN) ? HIT : ""}`, { fixDrp: ["SELECTION", "ADR", "MONITOR"], fixInt: ["STOP", "SWITCH", "DOSE_ADJ"], at: "values" });
  else if (plt != null && plt < 100 && plt > 0 && any(HEPARIN)) add("hit", "warn", `⚠️ Plt ${fmt(plt)} ×10³/µL ขณะได้ ${named(HEPARIN).join(", ")}${HIT}`, { fixDrp: ["ADR", "SELECTION", "MONITOR"], fixInt: ["STOP", "SWITCH"], at: "values", suggest: "ADR" });
  // 7) ตับ: ALT/AST > 3 เท่า หรือแท็กตับบกพร่อง + ยาที่ต้องระวัง
  const lft = Math.max(labValue(text, ["alt", "sgpt"]) ?? 0, labValue(text, ["ast", "sgot"]) ?? 0);
  const hep = HEPATIC.filter((d) => any(d.re));
  if (risks.has(RISK.HEPATIC) || lft > 120) {
    for (const d of hep) {
      if (risks.has(RISK.HEPATIC) && /ห้ามใช้|หลีกเลี่ยง|≤|ลดขนาด/.test(d.text)) add("hepatic", "warn", `⚠️ ตับบกพร่อง + ${d.name}: ${d.text}`, { fixDrp: ["OVERDOSE", "SELECTION"], fixInt: [...DOSE_FIX, "LAB"], suggest: /≤|ลดขนาด/.test(d.text) ? "OVERDOSE" : "SELECTION" });
      else if (lft > 120 && /เป็นพิษต่อตับ|LFT/.test(d.text)) add("lft", "warn", `⚠️ ALT/AST ${fmt(lft)} U/L (> 3 เท่า) ขณะได้ ${d.name}: ${d.text}`, { fixDrp: ["ADR", "SELECTION", "MONITOR"], fixInt: ["STOP", "SWITCH", "LAB"], at: "values" });
    }
  }
  // 8) ตั้งครรภ์/ให้นมบุตร
  if (risks.has(RISK.PREG)) {
    const lactOnly = LACTATING.test(text) && !PREGNANT.test(text);
    for (const d of PREGNANCY) {
      if (!any(d.re)) continue;
      const fix = { fixDrp: ["SELECTION"], fixInt: ["STOP", "SWITCH"] };
      if (lactOnly) { if (/^(?:ห้ามใช้|หลีกเลี่ยง)/.test(d.lact ?? "")) add("lact", /^ห้ามใช้/.test(d.lact) ? "high" : "warn", `${/^ห้ามใช้/.test(d.lact) ? "⛔" : "⚠️"} ให้นมบุตร + ${d.name}: ${d.lact}`, fix); continue; }
      if (d.level !== "ระวัง") add("preg", d.level === "ห้ามใช้" ? "high" : "warn", `${d.level === "ห้ามใช้" ? "⛔" : "⚠️"} ตั้งครรภ์ + ${d.name}: ${d.level} — ${d.text}${d.lact ? ` · ถ้าให้นมบุตร: ${d.lact}` : ""}`, fix);
    }
  }
  // 8.1) เด็ก: ยาที่ห้ามใช้ตามอายุ
  if (age != null && age < 18) {
    for (const d of PEDS) {
      if (age >= d.lt || !any(d.re) || d.level === "ระวัง") continue; // ระดับ "ระวัง" แสดงในกล่องข้อมูลยา
      const hi = d.level === "ห้ามใช้";
      add("peds", hi ? "high" : "warn", `${hi ? "⛔" : "⚠️"} เด็กอายุ ${age === 0 ? "< 1" : fmt(age)} ปี + ${d.name}: ${d.level} — ${d.text}`, { fixDrp: ["SELECTION"], fixInt: ["STOP", "SWITCH"] });
    }
  }
  // 8.2) พร่องเอนไซม์ G6PD
  if (hasG6pd(text)) {
    for (const d of G6PD_RISK) if (any(d.re)) add("g6pd", "high", `⛔ พร่อง G6PD + ${d.name}: ${d.text}`, { fixDrp: ["SELECTION", "ADR"], fixInt: ["STOP", "SWITCH"] });
  }
  // 9) ผู้สูงอายุ (Beers)
  if ((age != null && age >= 65) || risks.has(RISK.GERI)) {
    for (const d of BEERS) if (BEERS_ALERT.has(d.name) && any(d.re)) add("beers", "warn", `⚠️ ผู้สูงอายุ + ${d.name} (Beers): ${d.text}`, { fixDrp: ["SELECTION", "ADR"], fixInt: ["STOP", "SWITCH", "DOSE_ADJ"] });
  }
  // 10) ให้ทางสายยาง/กลืนลำบาก + ยาห้ามบด
  if (risks.has(RISK.NG)) {
    for (const d of NO_CRUSH) if (any(d.re)) add("crush", "warn", `⚠️ ให้ทางสายยาง/กลืนลำบาก + ${d.name}: ${d.text}`, { fixDrp: ["ROUTE"], fixInt: ["SWITCH", "NURSE"] });
  }
  // 11) ขนาดยาต่อวันเกินขนาดสูงสุด (จากขนาดที่สั่ง/ขนาดปัจจุบัน และขนาดที่แนะนำ)
  const w = num(v.patientWeight);
  const child = age != null && age < 18, pm = child ? pedsMaxFor(main, w) : null;
  if (pm) {
    // เด็ก: เทียบ mg/kg เผื่อการปัดตามรูปแบบยา: ต่อวัน 10% · ต่อครั้ง 15% (เช่น ibuprofen 200 mg ในเด็ก 18 kg)
    let dosed = false;
    for (const [src, label, fix] of [[det.OVERDOSE?.ordered, "ขนาดที่สั่ง", true], [det.SUBDOSE?.ordered, "ขนาดที่สั่ง", true], [det.ROUTE?.current, "ขนาดปัจจุบัน", true],
      [det.OVERDOSE?.recommended, "ขนาดที่แนะนำ", false], [det.SUBDOSE?.recommended, "ขนาดที่แนะนำ", false]]) {
      const t = withStrength(src, main), one = amountMg(t, w), day = dailyMg(t, w);
      if (one == null) continue;
      dosed = true;
      if (pm.max == null) continue;
      const kg = (x) => fmt(Math.round((x / w) * 10) / 10);
      const msg = day != null && day > pm.max * 1.1 ? `⛔ เด็ก ${fmt(w)} kg — ${pm.name} ${label} ${str(src)} = ${fmt(Math.round(day))} mg/วัน (${kg(day)} mg/kg/วัน) เกินขนาดสูงสุด ${fmt(Math.round(pm.max))} mg/วัน (${fmt(pm.perKg)} mg/kg/วัน)`
        : pm.maxDose && one > pm.maxDose * 1.15 ? `⛔ เด็ก ${fmt(w)} kg — ${pm.name} ${label} ${str(src)} = ${fmt(Math.round(one * 10) / 10)} mg/ครั้ง (${kg(one)} mg/kg) เกิน ${fmt(pm.dose)} mg/kg/ครั้ง (${fmt(Math.round(pm.maxDose * 10) / 10)} mg)` : "";
      if (!msg) continue;
      if (fix) add("max", "high", msg, { fixDrp: ["OVERDOSE"] });
      else add("max-rec", "high", msg, { at: "detail", detail: [drps.has(DRP.SUBDOSE) ? "SUBDOSE" : "OVERDOSE", "recommended"] });
    }
    if (dosed && pm.max == null) add("peds-wt", "warn", `⚠️ เด็กอายุ ${age === 0 ? "< 1" : fmt(age)} ปี: ยังไม่มีน้ำหนัก — เทียบขนาด ${pm.name} แบบ mg/kg ไม่ได้`, { at: "wt" });
  }
  const mx = pm?.max != null ? null : maxDailyFor(main, { crcl, age, hepatic: risks.has(RISK.HEPATIC), has: any });
  if (mx) {
    for (const [src, label, fix] of [[det.OVERDOSE?.ordered, "ขนาดที่สั่ง", true], [det.SUBDOSE?.ordered, "ขนาดที่สั่ง", true], [det.ROUTE?.current, "ขนาดปัจจุบัน", true], [main, "ขนาดที่สั่ง", true],
      [det.OVERDOSE?.recommended, "ขนาดที่แนะนำ", false], [det.SUBDOSE?.recommended, "ขนาดที่แนะนำ", false]]) {
      const d = dailyMg(withStrength(src, main), w);
      if (d == null || d <= mx.max * 1.0001) continue;
      const msg = `⛔ ${mx.name} ${label} ${str(src)} = ${fmt(d)} mg/วัน เกินขนาดสูงสุด ${fmt(mx.max)} mg/วัน${mx.why ? ` เมื่อ ${mx.why}` : mx.note ? ` (${mx.note})` : ""}${child ? " — เป็นเพดานของผู้ใหญ่ เด็กต้องคำนวณตามน้ำหนัก" : ""}`;
      if (fix) add("max", "high", msg, { fixDrp: ["OVERDOSE"] });
      else add("max-rec", "high", msg, { at: "detail", detail: [drps.has(DRP.SUBDOSE) ? "SUBDOSE" : "OVERDOSE", "recommended"] });
    }
  }
  // 12) คู่ยาที่มีปฏิกิริยารุนแรง แต่ยังไม่ได้บันทึก DRP DDI
  if (drugs.length > 1) {
    for (const p of findDdiPairs(drugs)) {
      if (p.level !== "Contraindicated" && p.level !== "Major") continue;
      add("ddi", p.level === "Contraindicated" ? "high" : "warn", `${p.level === "Contraindicated" ? "⛔" : "⚠️"} ${p.a} + ${p.b} (${p.level}): ${p.effect}`, { fixDrp: ["DDI"] });
    }
  }
  // 12.1) ACEI/ARB + ยาขับปัสสาวะ + NSAIDs (triple whammy)
  const nsaidRe = DUP_CLASSES.find((c) => c[0] === "NSAIDs")[1];
  if (any(RAAS) && any(DIURETIC) && any(nsaidRe)) add("triple", "warn", `⚠️ ${named(RAAS)[0]} + ${named(DIURETIC)[0]} + ${named(nsaidRe)[0]}: ใช้ร่วมกัน 3 กลุ่มเพิ่มความเสี่ยงไตวายเฉียบพลัน (สูงสุดใน 30 วันแรก) — พิจารณาหยุด NSAIDs ติดตาม SCr/K`, { fixDrp: ["DDI", "SELECTION"], fixInt: ["STOP", "SWITCH"] });
  // 13) ยากลุ่มเดียวกันซ้ำซ้อน
  for (const [cls, re] of DUP_CLASSES) {
    const hit = named(re).map((d) => low(d).split(/[\s(]/)[0]);
    if (new Set(hit).size > 1) add("dup", "warn", `⚠️ ยากลุ่ม ${cls} ซ้ำซ้อน: ${named(re).join(", ")} — ตรวจว่าตั้งใจใช้ร่วมกัน`, { fixDrp: ["OMISSION", "DDI"], fixInt: ["STOP"] });
  }
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "high" ? -1 : 1));
}
