// ทดสอบการวิเคราะห์ SOAP Note → DRP / การจัดการ / ผลการตอบรับ / แบบฟอร์มรายละเอียด
// รัน: npm run test:soap   (ไม่ต้องใช้เบราว์เซอร์หรือ Firebase)
// เพิ่มประโยคใหม่ที่เภสัชกรเขียนจริงได้ในตารางด้านล่าง — ถ้ามีการแก้คำสำคัญแล้วประโยคเดิมอ่านไม่ได้ ทดสอบนี้จะล้ม
import { composeSoapNote, toHosxpText } from "../js/utils.js";
import { readSoapNote } from "../js/soap-read.js";
import { parseSmartEntry, drugMentions } from "../js/smart-entry.js";
import { detailsFromSoap, naranjoFromSoap, recommendedDose, nccFromText, monitorResult, techFromSoap } from "../js/soap-autofill.js";
import { prefillDetails, strengthOf, labsOf } from "../js/detail-prefill.js";
import { labTrend } from "../js/lab-trend.js";
import { findDdiPairs } from "../js/ddi.js";
import { renalDoseFor } from "../js/renal-dose.js";
import { consistencyIssues } from "../js/consistency.js";
import { DRP, INT, RISK, DRP_COMMON_CASES, DRP_DETAIL_FORMS, DRP_WIZARD, SOAP_TEMPLATES } from "../js/constants.js";
import { clinicalRuleIssues, labValue } from "../js/clinical-rules.js";
import { drugKnowledgeFor, maxDailyFor } from "../js/drug-knowledge.js";
import { similarCases, drugProblemStats } from "../js/similar-cases.js";
import { amountMg, perDay, dailyMg, doseFits, perKgHint, isTopical, withStrength, infantYears } from "../js/clinical-parse.js";
import { adrAlerts, formatHandoverLogText, formatHosxpNote, implausibleValues, naranjoInText, patientInfoFromText } from "../js/utils.js";
import { draftSoap } from "../js/soap-draft.js";
import { labsForDrugs, setLab, labNow, labFlag, labIssue, crclPair, crclMismatch, albuminAdjusted, LABS, cgWeight, schwartz } from "../js/lab-pad.js";
import { soapTypos, soapConflicts, applyTypoFix, applyAllFixes, typoContext } from "../js/soap-check.js";

const DRUGS = ["Vancomycin", "Warfarin", "Enoxaparin", "Ceftriaxone", "Meropenem", "Omeprazole", "Metformin", "Simvastatin", "Ciprofloxacin",
  "Amoxicillin", "Paracetamol", "Tramadol", "Furosemide", "Spironolactone", "Enalapril", "Potassium chloride inj.", "Insulin RI",
  "Amiodarone", "Sodium chloride 0.9%", "Chlorpheniramine", "Co-trimoxazole"].map((name) => ({ name }));
const P = (t) => parseSmartEntry(t, { drugs: DRUGS });

let pass = 0, fail = 0;
const check = (name, ok, got = "") => { ok ? pass++ : fail++; if (!ok) console.log(`FAIL  ${name}${got ? ` — ได้ ${got}` : ""}`); };

/* A (การประเมิน) → ประเภท DRP */
const A_CASES = [
  ["vancomycin trough 25 สูงกว่าเป้าหมาย", "OVERDOSE"],
  ["CrCl 25 ได้ meropenem 1 g q8h ยังไม่ปรับตามไต", "OVERDOSE"],
  ["ไม่ได้ปรับขนาดยาตามการทำงานของไต", "OVERDOSE"],
  ["ได้ enoxaparin ขนาดรักษาใน CrCl < 30", "OVERDOSE"],
  ["INR 4.5 สูงเกินเป้าหมาย", "OVERDOSE"],
  ["ขนาดยาสูงเกินไป", "OVERDOSE"],
  ["ได้ tramadol ขนาดต่ำ ปวดไม่ทุเลา", "SUBDOSE"],
  ["dose ไม่เพียงพอ", "SUBDOSE"],
  ["warfarin ร่วม simvastatin", "DDI"],
  ["warfarin ร่วม amiodarone INR 4.2", "DDI"],
  ["น้ำตาลต่ำ DTX 50 จาก insulin", "ADR"],
  ["แพ้ยา co-trimoxazole ผื่น MP rash", "ADR"],
  ["ยาเดิม enalapril ไม่ได้ถูกสั่งต่อ", "OMISSION"],
  ["ได้ paracetamol ซ้ำ 2 รายการ", "OMISSION"],
  ["ceftriaxone ให้มา 14 วัน นานเกินกว่าข้อบ่งใช้", "ROUTE"],
  ["KCl IV ให้เร็วเกินไป", "ROUTE"],
  ["ผู้ป่วยได้ omeprazole โดยไม่มีข้อบ่งใช้", "INDICATION"],
  ["ไม่ได้รับยา DVT prophylaxis", "INDICATION"],
  ["K 2.9 ได้ furosemide ไม่ได้รับ KCl เสริม", "INDICATION"],
  ["ไม่ได้รับ antibiotic ตามที่ควร", "INDICATION"],
  ["metformin ใน eGFR 25 ข้อห้ามใช้", "SELECTION"],
  ["ceftriaxone ไม่ครอบคลุมเชื้อ pseudomonas", "SELECTION"],
  ["ยังไม่ได้ส่ง vancomycin trough", "MONITOR"],
  ["ผู้ป่วยไม่ได้รับยาที่บ้านมา 3 วัน กินยาไม่ต่อเนื่อง", "ADHERENCE"],
  ["พยาบาลให้ยาผิดเวลา", "MEDERROR"],
];
for (const [t, k] of A_CASES) { const r = P(t); check(`A "${t}" → ${k}`, r.drpKeys.includes(k), r.drpKeys.join(",") || "-"); }

/* P (แผน) → การจัดการ + ผลการตอบรับ */
const P_CASES = [
  ["เสนอแพทย์ลด meropenem เป็น 1 g q12h แพทย์ปรับตาม", ["CONSULT_MD", "DOSE_ADJ"], "Accepted"],
  ["แนะนำ hold warfarin 1 วัน และเจาะ INR ซ้ำพรุ่งนี้", ["STOP", "LAB"], ""],
  ["แนะนำให้ off omeprazole แพทย์เห็นด้วย", ["STOP"], "Accepted"],
  ["ขอให้แพทย์สั่ง KCl elixir 30 ml PO", ["START", "CONSULT_MD"], ""],
  ["แนะนำ continue enalapril 5 mg OD", ["START"], ""],
  ["เปลี่ยน ceftriaxone เป็น meropenem", ["SWITCH"], ""],
  ["แนะนำเปลี่ยนจาก ciprofloxacin IV เป็น PO", ["IVPO"], ""],
  ["สอนผู้ป่วยกินยา warfarin และอาการเลือดออก", ["COUNSEL"], ""],
  ["แพทย์รับทราบ จะพิจารณา", ["CONSULT_MD"], "Pending"],
  ["แพทย์ไม่ปรับ ให้ใช้ยาเดิม", [], "Rejected"],
  ["ส่ง vancomycin trough ก่อน dose ที่ 4", ["LAB"], ""],
  ["เสนอแพทย์ ลด dose", ["CONSULT_MD", "DOSE_ADJ"], ""],
  ["recommend ลดขนาด enoxaparin 60 mg OD dr.ok", ["DOSE_ADJ"], "Accepted"],
  ["แจ้งพยาบาลปรับเวลาให้ยา", ["NURSE"], ""],
  ["ให้ข้อมูลแพทย์เรื่องขนาดยาในไตวาย", ["DRUG_INFO"], ""],
];
for (const [t, ks, o] of P_CASES) {
  const r = P(t);
  check(`P "${t}" → ${ks.join("+") || "-"}`, ks.every((k) => r.intKeys.includes(k)), r.intKeys.join(",") || "-");
  if (o) check(`P "${t}" → ผล ${o}`, r.outcomeStatus === o, r.outcomeStatus || "-");
}

/* ต้องไม่เติมผิด (false positive) */
const NEG = [
  ["INR 2.5 อยู่ในช่วงเป้าหมาย", "drp", ["OVERDOSE", "SUBDOSE"]],
  ["ได้ warfarin ร่วมกับโรค AF", "drp", ["DDI"]],
  ["ได้รับยาซ้ำแล้วผื่นขึ้นอีก แพ้ยา", "drp", ["DDI", "OVERDOSE"]],
  ["ปฏิเสธแพ้ยา ผู้ป่วยได้ยาครบ", "drp", ["ADR", "OMISSION", "INDICATION"]],
  ["ไม่พบ ADR จาก vancomycin", "drp", ["ADR"]],
  ["เสี่ยงเลือดออกจาก warfarin", "drp", ["ADR"]],
  ["แพทย์สั่งยาตามที่เสนอ", "int", ["START"]],
  ["เปลี่ยนเวลาให้ยาเป็น 8 โมง", "int", ["SWITCH"]],
  ["ติดตาม INR พรุ่งนี้", "int", ["START", "STOP", "SWITCH"]],
  ["ส่งต่อ รพ.ศูนย์", "int", ["LAB"]],
  ["แจ้ง ns ให้ยาตามเวลา", "drugs", ["Sodium chloride 0.9%"]],
];
for (const [t, f, bad] of NEG) {
  const r = P(t); const got = f === "drp" ? r.drpKeys : f === "int" ? r.intKeys : r.drugs;
  check(`ไม่ควรได้ ${bad.join("/")} จาก "${t}"`, !bad.some((k) => got.includes(k)), got.join(",") || "-");
}

/* ชื่อย่อยา */
for (const [t, d] of [["ให้ KCl 20 mEq", "Potassium chloride inj."], ["PCM 500 mg prn", "Paracetamol"], ["CPM 4 mg", "Chlorpheniramine"], ["NSS 1000 ml", "Sodium chloride 0.9%"], ["vanco trough 25", "Vancomycin"]]) {
  check(`ชื่อย่อ "${t}" → ${d}`, P(t).drugs.includes(d), P(t).drugs.join(",") || "-");
}

/* แท็ก Renal Dose จาก "ไม่ได้ปรับตามไต" */
check("ไม่ปรับตามไต → แท็ก RENAL", P("meropenem 1 g q8h ยังไม่ปรับตามไต").riskKeys.includes("RENAL"));

/* แบบฟอร์มรายละเอียด */
{
  const soap = { subjective: "ผู้ป่วยชาย 70 ปี", objective: "CrCl 25 meropenem 1 g IV q8h", assessment: "ขนาดยาสูงเกินไป ไม่ได้ปรับตามไต", plan: "เสนอแพทย์ลดเป็น 1 g IV q12h" };
  const r = P(Object.values(soap).join(" "));
  const d = detailsFromSoap(soap, r, { findDrugs: (t) => P(t).drugs, drug: "Meropenem" });
  check("OVERDOSE: ขนาดที่สั่ง", /1 g IV q8h/i.test(d.OVERDOSE?.ordered ?? ""), d.OVERDOSE?.ordered);
  check("OVERDOSE: ขนาดที่แนะนำ", /1 g IV q12h/i.test(d.OVERDOSE?.recommended ?? ""), d.OVERDOSE?.recommended);
  check("OVERDOSE: สาเหตุไต", (d.OVERDOSE?.causes ?? []).includes("ไม่ได้ปรับตามการทำงานของไต"), (d.OVERDOSE?.causes ?? []).join(","));
}
{
  const nj = naranjoFromSoap({ S: "ผื่นขึ้นหลังได้ยา 2 วัน", A: "แพ้ยา ไม่พบสาเหตุอื่น", P: "หยุดยาแล้วผื่นดีขึ้น" });
  check("Naranjo ข้อ 2/3/5", nj[1] === "Y" && nj[2] === "Y" && nj[4] === "N", nj.join(","));
  check("Naranjo ไม่เดาข้ออื่น", nj[0] === "" && nj[3] === "", nj.join(","));
}

/* ขนาดที่เสนอใน P */
for (const [t, want] of [["เสนอแพทย์ลด meropenem เป็น 1 g IV q12h แพทย์ปรับตาม", "1 g IV q12h"], ["ลดขนาดเป็น 2 mg", "2 mg"], ["ปรับยา vancomycin iv เหลือ 1 g q24h", "1 g q24h"]]) {
  check(`ขนาดที่เสนอ "${t}"`, recommendedDose(t) === want, recommendedDose(t));
}

/* DDI คู่ยา + ขนาดยาตามไต */
check("DDI warfarin + amiodarone = Major", findDdiPairs(["Warfarin", "Amiodarone"])[0]?.level === "Major");
check("DDI ไม่มีคู่ = ว่าง", findDdiPairs(["Amlodipine", "Omeprazole"]).length === 0);
check("ขนาดยาตามไต meropenem CrCl 20", /500 mg q12h/.test(renalDoseFor(["Meropenem"], 20)[0]?.text ?? ""));
check("ขนาดยาตามไต CrCl ปกติ = ว่าง", renalDoseFor(["Meropenem"], 90).length === 0);

/* ที่มาของการเติม (วลีที่อ่านเจอ) */
{
  const r = P("ขนาดยาสูงเกินไป ไม่ได้ปรับตามไต");
  check("ที่มา DRP = วลีที่อ่านเจอ", /สูงเกิน|ไม่ได้ปรับตามไต/.test(r.ev["drp:OVERDOSE"] ?? ""), r.ev["drp:OVERDOSE"]);
  const r2 = P("เสนอแพทย์ลด meropenem เป็น 1 g q12h แพทย์ยอมรับ");
  check("ที่มา การจัดการ", !!r2.ev["int:DOSE_ADJ"] && !!r2.ev["int:CONSULT_MD"], JSON.stringify(r2.ev));
  check("ที่มา ผล", /ยอมรับ/.test(r2.ev["out:Accepted"] ?? ""), r2.ev["out:Accepted"]);
  check("ที่มา ยา", /meropenem/i.test(r2.ev["drug:Meropenem"] ?? ""), r2.ev["drug:Meropenem"]);
}

/* ตรวจความสอดคล้อง */
{
  const base = { drugName: "Meropenem", drpCategories: [], interventions: [], riskTags: [], drpDetails: {} };
  const has = (v, re) => consistencyIssues({ ...base, ...v }).some((x) => re.test(x.msg));
  const none = (v) => consistencyIssues({ ...base, ...v }).length === 0;
  check("ขัดกัน: สูง+ต่ำ", has({ drpCategories: [DRP.OVERDOSE, DRP.SUBDOSE], interventions: [INT.DOSE_ADJ] }, /ทั้ง/));
  check("ขัดกัน: ขนาดสูงแต่ไม่มีการปรับ", has({ drpCategories: [DRP.OVERDOSE], interventions: [INT.COUNSEL] }, /ยังไม่มีการปรับขนาด/));
  check("ขัดกัน: แนะนำ = สั่ง", has({ drpCategories: [DRP.OVERDOSE], interventions: [INT.DOSE_ADJ], drpDetails: { OVERDOSE: { ordered: "1 g q8h", recommended: "1 g q8h" } } }, /เหมือนกับ/));
  check("ขัดกัน: ขนาดสูงแต่แนะนำมากขึ้น", has({ drpCategories: [DRP.OVERDOSE], interventions: [INT.DOSE_ADJ], drpDetails: { OVERDOSE: { ordered: "1 g q12h", recommended: "1 g q8h" } } }, /มากกว่า/));
  check("ไม่ขัด: ขนาดสูง ลดลงถูกทาง", none({ drpCategories: [DRP.OVERDOSE], interventions: [INT.DOSE_ADJ], drpDetails: { OVERDOSE: { ordered: "1 g q8h", recommended: "1 g q12h" } } }));
  check("ขัดกัน: ขนาดต่ำแต่แนะนำน้อยลง", has({ drpCategories: [DRP.SUBDOSE], interventions: [INT.DOSE_ADJ], drpDetails: { SUBDOSE: { ordered: "500 mg bid", recommended: "250 mg bid" } } }, /น้อยกว่า/));
  check("ขัดกัน: สาเหตุไตแต่ CrCl ปกติ", has({ crcl: 85, drpCategories: [DRP.OVERDOSE], interventions: [INT.DOSE_ADJ], drpDetails: { OVERDOSE: { causes: ["ไม่ได้ปรับตามการทำงานของไต"] } } }, /≥ 60/));
  check("ขัดกัน: ขนาดแนะนำไม่ตรงตารางไต", has({ crcl: 20, drpCategories: [DRP.OVERDOSE], interventions: [INT.DOSE_ADJ], drpDetails: { OVERDOSE: { ordered: "1 g q8h", recommended: "1 g q12h" } } }, /ตารางอ้างอิง/));
  check("ไม่ขัด: ขนาดแนะนำตรงตารางไต", none({ crcl: 20, drpCategories: [DRP.OVERDOSE], interventions: [INT.DOSE_ADJ], drpDetails: { OVERDOSE: { ordered: "1 g q8h", recommended: "500 mg q12h" } } }));
  check("ขัดกัน: DDI ยาคู่ = ยาหลัก", has({ drugName: "Warfarin", drpCategories: [DRP.DDI], interventions: [INT.CONSULT_MD], drpDetails: { DDI: { pairDrug: "warfarin" } } }, /ตัวเดียวกับยาหลัก/));
  check("ขัดกัน: DDI ระดับต่ำกว่าตาราง", has({ drugName: "Warfarin", drpCategories: [DRP.DDI], interventions: [INT.CONSULT_MD], drpDetails: { DDI: { pairDrug: "Amiodarone", level: "Minor" } } }, /Major/));
  check("ขัดกัน: ADR หยุดยาแต่ไม่เลือกเสนอหยุดยา", has({ drpCategories: [DRP.ADR], interventions: [INT.NARANJO], drpDetails: { ADR: { actions: ["หยุดยาที่สงสัย"] } } }, /เสนอหยุดยา/));
  check("ขัดกัน: เด็กแต่แท็กผู้สูงอายุ", has({ patientAge: 8, riskTags: [RISK.GERI] }, /ผู้สูงอายุ/));
  check("ขัดกัน: ผู้ใหญ่แต่แท็กเด็ก", has({ patientAge: 45, riskTags: [RISK.PEDS] }, /เด็ก/));
  check("ไม่ขัด: ข้อมูลว่าง", none({}));
  check("ไม่ขัด: crcl null ไม่ถือเป็น 0", none({ crcl: null, riskTags: [RISK.RENAL] }));
}

/* NCC MERP + ผลการติดตาม (Monitoring) */
{
  const ncc = (t) => nccFromText(t).slice(0, 1);
  check("NCC: ระบุตรง", ncc("NCC E") === "E", ncc("NCC E"));
  check("NCC: category D", ncc("category D") === "D");
  check("NCC: ดักจับได้ก่อนถึงผู้ป่วย → B", ncc("ห้องยาจ่ายผิดตัว ตรวจพบก่อนให้ผู้ป่วย") === "B");
  check("NCC: ได้รับยาแล้ว ไม่มีอาการ → C", ncc("ผู้ป่วยได้รับยาแล้ว ไม่มีอาการผิดปกติ") === "C");
  check("NCC: ได้รับยาแล้ว ติดตามอาการ → D", ncc("ผู้ป่วยได้รับยาแล้ว ติดตามอาการ 24 ชม.") === "D");
  check("NCC: ได้รับยาแล้ว ต้องรักษา → E", ncc("ผู้ป่วยได้รับยาแล้ว น้ำตาลต่ำ ต้องให้การรักษา") === "E");
  check("NCC: ไม่มีข้อมูล → ว่าง", nccFromText("สั่งยาผิด") === "");
  check("NCC: คำว่าระดับยาไม่ถูกอ่านเป็นระดับ", nccFromText("ระดับยา vanco สูง") === "");
  check("Monitor: ค่า + แผน", monitorResult("Vanco trough 18 mcg/mL", "คงขนาดเดิม") === "trough 18 mcg/mL → คงขนาดเดิม", monitorResult("Vanco trough 18 mcg/mL", "คงขนาดเดิม"));
  check("Monitor: INR hold", monitorResult("INR 4.2", "hold warfarin") === "INR 4.2 → หยุด/พักยา");
  check("Monitor: ไม่มีค่า → ว่าง", monitorResult("ยังไม่ได้เจาะ", "เจาะ trough") === "");
  const d = detailsFromSoap({ objective: "Vanco trough 18 mcg/mL", plan: "คงขนาดเดิม" }, {}, {});
  check("details: MONITOR.result", d.MONITOR?.result === "trough 18 mcg/mL → คงขนาดเดิม", JSON.stringify(d.MONITOR));
  const m = detailsFromSoap({ assessment: "พยาบาลให้ยาผิดขนาด ผู้ป่วยได้รับยาแล้ว ไม่มีอาการผิดปกติ" }, {}, {});
  check("details: MEDERROR.ncc", m.MEDERROR?.ncc === "C: ถึงผู้ป่วย ไม่เกิดอันตราย", m.MEDERROR?.ncc);
}

/* เติมรายละเอียดจากข้อมูลที่กรอกไว้ (ไม่มี SOAP) */
{
  check("strength: 1 g", strengthOf("Meropenem 1 g inj") === "1 g");
  check("strength: mg/mL", strengthOf("Enoxaparin 40 mg/0.4 mL") === "40 mg/0.4 mL", strengthOf("Enoxaparin 40 mg/0.4 mL"));
  check("strength: ไม่มี", strengthOf("Warfarin") === "");
  check("labs: SCr + K", labsOf("SCr 2.5 mg/dL, K 5.1").join("|") === "SCr 2.5 mg/dL|K 5.1", labsOf("SCr 2.5 mg/dL, K 5.1").join("|"));
  const o = prefillDetails(["OVERDOSE"], { drug: "Meropenem 1 g inj", crcl: 20, weight: 50, values: "SCr 2.5 mg/dL" });
  check("prefill: ordered", o.OVERDOSE?.ordered === "1 g");
  check("prefill: basis", o.OVERDOSE?.basis === "CrCl 20 mL/min, BW 50 kg, SCr 2.5 mg/dL", o.OVERDOSE?.basis);
  check("prefill: ไม่เติมขนาดที่แนะนำเอง (ตารางไตเป็นชิปให้แตะ)", o.OVERDOSE?.recommended === undefined, o.OVERDOSE?.recommended);
  check("prefill: cause ไต", o.OVERDOSE?.causes?.includes("ไม่ได้ปรับตามการทำงานของไต"));
  const n = prefillDetails(["OVERDOSE"], { drug: "Meropenem 1 g inj", crcl: 90 });
  check("prefill: CrCl ปกติ → ไม่แนะนำตามไต", !n.OVERDOSE?.recommended && !n.OVERDOSE?.causes);
  const dd = prefillDetails(["DDI"], { drug: "Warfarin", drugs: ["Co-trimoxazole"] });
  check("prefill: DDI คู่ยา", dd.DDI?.pairDrug === "Co-trimoxazole" && dd.DDI?.level === "Major", JSON.stringify(dd.DDI));
  const ad = prefillDetails(["ADR"], { drug: "Ceftriaxone 1 g", alerts: [{ drug: "ceftriaxone 1 g", kind: "แพ้ยา (Allergy)", reaction: "ลมพิษ" }] });
  check("prefill: ADR จากประวัติแพ้ยา", ad.ADR?.reaction === "ลมพิษ" && ad.ADR?.kind === "แพ้ยา (Allergy)");
  const mo = prefillDetails(["MONITOR"], { drug: "Vancomycin", riskKeys: ["RENAL"] });
  check("prefill: MONITOR จากยา/แท็ก", mo.MONITOR?.items?.includes("ระดับยาในเลือด (TDM)") && mo.MONITOR?.items?.includes("การทำงานของไต (SCr/eGFR)"), mo.MONITOR?.items?.join("|"));
  check("prefill: เฉพาะแบบฟอร์มที่เปิด", !prefillDetails(["DDI"], { drug: "Meropenem 1 g", crcl: 20 }).OVERDOSE);
}

/* แนวโน้มค่าแล็บของ AN เดียวกัน */
{
  const h = [{ serviceDate: "2026-12-10", clinicalValues: "SCr 1.0 mg/dL, K 4.0", crcl: 60 }, { serviceDate: "2026-12-12", clinicalValues: "Cr 1.2" }];
  const t = labTrend(h, { values: "SCr 1.6 mg/dL" });
  const scr = t.find((x) => x.name === "SCr");
  check("trend: รวม Cr/SCr", scr?.points.length === 2 && scr.now === 1.6, JSON.stringify(scr));
  check("trend: ทิศทางขึ้น", scr?.dir === "up");
  check("trend: เกณฑ์ AKI", /AKI/.test(scr?.flag ?? ""));
  check("trend: เรียงข้อที่ต้องระวังก่อน", t[0]?.name === "SCr");
  check("trend: K สูง", /K สูง/.test(labTrend([{ serviceDate: "2026-12-10", clinicalValues: "K 4.0" }], { values: "K 5.9" })[0]?.flag ?? ""));
  check("trend: ไม่มีประวัติ → ว่าง", labTrend([], { values: "SCr 2" }).length === 0);
}

/* ปัญหาที่พบบ่อย: ค่าตรงกับตัวเลือกในแบบฟอร์ม */
{
  let bad = [];
  for (const [k, list] of Object.entries(DRP_COMMON_CASES)) for (const c of list) {
    for (const [f, v] of Object.entries(c.det)) {
      const fd = DRP_DETAIL_FORMS[k]?.fields.find((x) => x.id === f);
      if (!fd) bad.push(`${k}.${f}`); else if (fd.options) for (const o of [].concat(v)) if (!fd.options.includes(o)) bad.push(`${k}.${f}=${o}`);
    }
    for (const i of c.ints) if (!INT[i]) bad.push(`int ${i}`);
  }
  check("common cases: ตัวเลือกถูกต้อง", !bad.length, bad.join(", "));
}

/* กฎทางคลินิก */
{
  const base = { drpCategories: [], interventions: [], riskTags: [] };
  const rules = (v, o) => clinicalRuleIssues({ ...base, ...v }, o);
  const r1 = rules({ drugName: "Metformin", crcl: 25, clinicalValues: "K 6.2, INR 5.5" }, { drugs: ["Spironolactone", "Warfarin"] });
  check("rule: metformin eGFR 25 ห้ามใช้", r1.some((x) => x.rule === "renal" && x.level === "high" && x.suggest === "SELECTION"), JSON.stringify(r1.map((x) => x.rule)));
  check("rule: INR 5.5 + warfarin = high", r1.some((x) => x.rule === "inr" && x.level === "high"));
  check("rule: K 6.2 + spironolactone", r1.some((x) => x.rule === "k-high" && x.suggest === "ADR"));
  check("rule: high มาก่อน warn", r1.findIndex((x) => x.level === "warn") === -1 || r1.findIndex((x) => x.level === "warn") > r1.map((x) => x.level).lastIndexOf("high"));
  check("rule: เลือก DRP แล้วไม่เตือน", !rules({ drugName: "Metformin", crcl: 25, drpCategories: [DRP.SELECTION] }).some((x) => x.rule === "renal"));
  check("rule: เลือกการจัดการแล้วไม่เตือน", !rules({ drugName: "Warfarin", clinicalValues: "INR 4", interventions: [INT.STOP] }).some((x) => x.rule === "inr"));
  const r2 = rules({ drugName: "Paracetamol", riskTags: [RISK.PREG, RISK.NG, RISK.GERI], drpDetails: { ROUTE: { current: "1 g q4h" } } }, { drugs: ["Enalapril", "Omeprazole", "Diazepam", "Esomeprazole", "Morphine"] });
  const has = (r) => r2.some((x) => x.rule === r);
  check("rule: ตั้งครรภ์ + ACEI", has("preg"));
  check("rule: สายยาง + PPI", has("crush"));
  check("rule: Beers benzo", has("beers"));
  check("rule: ขนาดสูงสุด paracetamol", r2.some((x) => x.rule === "max" && /6,000/.test(x.msg)), JSON.stringify(r2.filter((x) => x.rule === "max")));
  check("rule: DDI opioid + benzo", has("ddi"));
  check("rule: PPI ซ้ำซ้อน", has("dup"));
  check("rule: ไม่มีข้อมูล → ว่าง", rules({ drugName: "Paracetamol" }).length === 0);
  check("rule: อ่านค่าแล็บ", labValue("SCr 1.2, K 5.8 mEq/L", ["k"]) === 5.8);
  check("rule: ไม่สับสน K กับ Kcal", labValue("อาหาร 1500 Kcal", ["k"]) == null);
}

/* ความถูกต้องทางคลินิก: อ่านค่าแล็บ/ขนาดยา */
{
  const eq = (n, got, want) => check(`parse: ${n}`, got === want, JSON.stringify(got));
  eq("vitamin K 10 mg ≠ K", labValue("ให้ vitamin K 10 mg IV", ["k"]), null);
  eq("Vit K1 10 mg ≠ K", labValue("Vit K1 10 mg", ["k"]), null);
  eq("K 5.8 mEq/L", labValue("vitamin K 10 mg, K 5.8 mEq/L", ["k"]), 5.8);
  eq("K 3.2 mEq (ไม่มี /L)", labValue("K 3.2 mEq", ["k"]), 3.2);
  eq("digoxin 62.5 mcg = ขนาดยา", labValue("digoxin 62.5 mcg OD", ["digoxin"]), null);
  eq("digoxin 2.4 ng/mL = ระดับยา", labValue("digoxin level 2.4 ng/mL", ["digoxin"]), 2.4);
  eq("vancomycin 1000 mg = ขนาดยา", labValue("vanco 1000 mg q12h", ["vanco"]), null);
  eq("50% glucose 50 ml = สารน้ำ", labValue("50% glucose 50 ml", ["glucose"]), null);
  eq("glucose 45 mg/dL", labValue("glucose 45 mg/dL", ["glucose"]), 45);
  eq("แนวโน้มใช้ค่าล่าสุด", labValue("INR 1.8 → 5.6", ["inr"]), 5.6);
  eq("เป้าหมายไม่ใช่ค่าแล็บ", labValue("target INR 2-3", ["inr"]), null);
  eq("Plt 45,000", labValue("Plt 45,000", ["plt"]), 45000);
  check("parse: SOAP ไม่สร้างค่า K จาก vitamin K", !P("warfarin INR 6 ให้ vitamin K 10 mg").clinicalValues.some((v) => /^K /.test(v)), P("warfarin INR 6 ให้ vitamin K 10 mg").clinicalValues.join("|"));
  check("parse: SOAP K จริงยังอ่านได้", P("enalapril K 6.1").clinicalValues.includes("K 6.1 mEq/L"));
  check("parse: labsOf ไม่รวมขนาดยา", labsOf("vitamin K 10 mg, INR 5").join() === "INR 5", labsOf("vitamin K 10 mg, INR 5").join());
  check("parse: vitamin K ไม่ใช่ค่าผิดช่วง", !implausibleValues("vitamin K 10 mg").length && implausibleValues("K 45").length === 1);
  eq("1,000 mg", amountMg("1,000 mg"), 1000);
  eq("mg/kg ไม่มีน้ำหนัก", amountMg("1 mg/kg"), null);
  eq("mg/kg มีน้ำหนัก", amountMg("1 mg/kg", 60), 60);
  eq("500 mg 2 tab q6h", dailyMg("500 mg 2 tab q6h"), 4000);
  eq("500 mg 2x4 pc", dailyMg("500 mg 2x4 pc"), 4000);
  eq("500 mg 1x3 pc", dailyMg("500 mg 1x3 pc"), 1500);
  eq("37.5/325 mg tid", dailyMg("37.5/325 mg tid"), 975);
  eq("วันละ 1 ครั้ง", perDay("วันละ 1 ครั้ง"), 1);
  eq("วันละ 3 ครั้ง", perDay("วันละ 3 ครั้ง"), 3);
  eq("q4-6h ใช้ค่าห่างสุด", perDay("q4-6h prn"), 4);
  eq("วันเว้นวัน", perDay("25 mg วันเว้นวัน"), 0.5);
  eq("400 mg/วัน", dailyMg("400 mg/วัน"), 400);
  const fit = (n, a, b, w, want) => eq(`fit: ${n}`, doseFits(a, b, w), want);
  const T = (d, c) => renalDoseFor([d], c)[0].text;
  fit("enoxaparin ตามน้ำหนัก", "60 mg SC OD", T("Enoxaparin", 22), 60, true);
  fit("enoxaparin เกิน", "60 mg SC q12h", T("Enoxaparin", 22), 60, false);
  fit("enoxaparin ไม่ทราบน้ำหนัก", "60 mg SC OD", T("Enoxaparin", 22), null, null);
  fit("cipro ช่วงล่าง", "250 mg PO q12h", T("Ciprofloxacin", 40), null, true);
  fit("cipro ถี่เกิน", "500 mg PO q8h", T("Ciprofloxacin", 40), null, false);
  fit("gabapentin รวมต่อวัน", "300 mg bid", T("Gabapentin", 40), null, true);
  fit("gabapentin เกินต่อวัน", "600 mg tid", T("Gabapentin", 40), null, false);
  fit("metformin รวมต่อวัน", "500 mg bid", T("Metformin", 40), null, true);
  fit("metformin เกิน", "850 mg bid", T("Metformin", 40), null, false);
  fit("meropenem", "1 g q12h", T("Meropenem", 40), null, true);
  fit("meropenem ถี่เกิน", "1 g q8h", T("Meropenem", 40), null, false);
  fit("loading ไม่ใช่ขนาดต่อเนื่อง", "500 mg q24h", T("Levofloxacin", 40), null, false);
  fit("levofloxacin สูตร 500", "250 mg q24h", T("Levofloxacin", 40), null, true);
  fit("cefepime สูตร", "2 g q12h", T("Cefepime", 45), null, true);
  fit("ตารางไม่มีตัวเลข", "1 g q24h", T("Vancomycin", 40), null, null);
  eq("ช่วยคำนวณ mg/kg", perKgHint("รักษา 1 mg/kg SC OD", 60), "1 mg/kg ≈ 60 mg");
  eq("ช่วยคำนวณช่วง", perKgHint("5–10 mg/kg q12h", 50), "5–10 mg/kg ≈ 250–500 mg");
  check("topical", isTopical("Chloramphenicol (eye/ear)") && isTopical("Betamethasone cream") && !isTopical("Gelofusine") && !isTopical("Ceftriaxone"));
  const con = consistencyIssues({ drugName: "Enoxaparin", crcl: 22, patientWeight: 60, interventions: [INT.DOSE_ADJ], drpCategories: [DRP.OVERDOSE], drpDetails: { OVERDOSE: { ordered: "60 mg SC q12h", recommended: "60 mg SC OD" } } });
  check("consistency: enoxaparin ถูกขนาดแล้วไม่เตือน", !con.length, con.map((x) => x.msg).join("|"));
}

/* แป้นค่าแล็บ + CrCl */
{
  const eq = (n, got, want) => check(`lab: ${n}`, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));
  eq("warfarin", labsForDrugs(["Warfarin"]), ["inr", "hb", "alb"]);
  eq("digoxin", labsForDrugs(["Digoxin"]), ["digoxin", "k", "scr", "mg"]);
  eq("ยาทา/ยาไม่เกี่ยว", labsForDrugs(["Chloramphenicol (eye/ear)", "Nystatin"]), []);
  check("lab: ยาที่ปรับตามไตต้องดู SCr", ["Meropenem", "Allopurinol", "Gabapentin"].every((d) => labsForDrugs([d]).includes("scr")));
  for (const l of LABS) { const x = l.min + 1; eq(`ใส่แล้วอ่านกลับ ${l.label}`, labNow(setLab("vitamin K 10 mg", l.key, x), l.key), x); }
  eq("แทนที่ ไม่ซ้ำ", setLab("SCr 2.1 mg/dL, K 5.8 mEq/L", "scr", "1.8"), "SCr 1.8 mg/dL, K 5.8 mEq/L");
  eq("แทนช่อง ...", setLab("K ... mEq/L", "k", 4), "K 4 mEq/L");
  eq("แทนแนวโน้มทั้งชุด", setLab("K 5.1 → 5.8 mEq/L", "k", "4.2"), "K 4.2 mEq/L");
  eq("ในประโยค", setLab("วันนี้ K 5.1 หลังให้ยา", "k", "4.2"), "วันนี้ K 4.2 หลังให้ยา");
  eq("Plt มีจุลภาค", setLab("Plt 45,000, INR 2", "plt", 60), "Plt 60, INR 2");
  eq("ไม่แตะ vitamin K", setLab("vitamin K 10 mg", "k", 4), "vitamin K 10 mg, K 4 mEq/L");
  const cg = "CrCl 30 ml/min (CG: อายุ 70 ปี, BW 50 kg, SCr 1.4 mg/dL, หญิง)";
  eq("SCr ใหม่ชนะ SCr ในวงเล็บ", labNow(setLab(cg, "scr", 2), "scr"), 2);
  eq("ใช้ SCr ในวงเล็บเมื่อไม่มีค่าอื่น", labNow(cg, "scr"), 1.4);
  eq("Ca ใหม่ลบ Corrected เดิม", setLab("Ca 7.6 mg/dL, Corrected Ca 8.9 mg/dL", "ca", 8), "Ca 8 mg/dL");
  check("lab: flag", labFlag("k", 5.8) === "high" && labFlag("plt", 90) === "low" && labFlag("k", 4) === "" && labFlag("k", 5.8, 3) === "");
  check("lab: ค่าเป็นไปไม่ได้", !!labIssue("k", 58) && !labIssue("k", 5.8) && /88\.4/.test(labIssue("scr", 150)));
  eq("CrCl สองเพศ", crclPair({ age: 72, weight: 60, scr: 2.1 }), { m: 27, f: 23 });
  eq("CrCl ไม่คำนวณในเด็ก/ข้อมูลไม่ครบ", [crclPair({ age: 12, weight: 40, scr: 0.6 }), crclPair({ age: 72, weight: null, scr: 2 })], [null, null]);
  check("lab: CrCl ไม่ตรง", crclMismatch(80, { m: 27, f: 23 }) && !crclMismatch(28, { m: 27, f: 23 }) && !crclMismatch(80, null));
  const adj = (t, c, a) => albuminAdjusted(t, c, a).map((x) => x.text);
  eq("Ca ปรับตาม albumin", adj("Ca 7.6, Alb 2.4"), ["Corrected Ca 8.9 mg/dL"]);
  eq("phenytoin ปรับตาม albumin", adj("Phenytoin level 8, Alb 2.4"), ["Corrected phenytoin 13.8 mcg/mL"]);
  eq("phenytoin ไตวาย → ไม่คำนวณ", adj("Phenytoin level 8, Alb 2.4", 5), [""]);
  eq("albumin ปกติ → ไม่ปรับ", adj("Ca 9, Alb 4.2"), []);
  const con = (crcl) => consistencyIssues({ drugName: "Enoxaparin", crcl, patientAge: 72, patientWeight: 60, clinicalValues: "SCr 2.1" }).filter((x) => /ไม่ตรงกับ SCr/.test(x.msg));
  check("lab: ก่อนบันทึกเตือน CrCl ไม่ตรง SCr", con(80).length === 1 && !con(25).length && !con(null).length);
}

/* ผู้ป่วยเด็ก + น้ำหนักเกิน */
{
  const eq = (n, got, want) => check(`peds: ${n}`, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));
  eq("ยาน้ำ", dailyMg("120 mg/5 ml 10 ml q6h"), 960);
  eq("ช้อนชา x ครั้ง", dailyMg("120 mg/5 ml 1 ช้อนชา x 4"), 480);
  eq("prefilled ไม่เปลี่ยน", amountMg("40 mg/0.4 ml SC OD"), 40);
  eq("สารน้ำไม่ใช่ปริมาตรยา", dailyMg("1 g + NSS 100 ml q8h"), 3000);
  eq("ความเข้มข้นจากชื่อยา", dailyMg(withStrength("10 ml q6h", "Paracetamol syr 120 mg/5 ml")), 960);
  eq("8 เดือน", infantYears("อายุ 8 เดือน"), 0);
  eq("18 เดือน", infantYears("อายุ 18 เดือน"), 1);
  eq("2 ปี 6 เดือน", infantYears("อายุ 2 ปี 6 เดือน"), null);
  eq("ไม่ใช่อายุทารก", ["อายุ 72 วันที่ 5/12", "ยาหมดอายุ 6 เดือน", "ผู้ป่วยเด็ก 3 วันก่อนมีไข้", "เด็ก 2 สัปดาห์ที่แล้ว"].map(infantYears), [null, null, null, null]);
  check("peds: SOAP อายุ 72 วันที่", P("อายุ 72 วันที่ 5 warfarin").age === 72);
  eq("ช่องอายุ", ["อายุ 8 เดือน BW 8 kg", "อายุ 72 ปี", "อายุ 2 ปี 6 เดือน"].map((t) => patientInfoFromText(t).patientAge), [0, 72, 2]);
  const inf = P("ทารก อายุ 8 เดือน น้ำหนัก 8 kg paracetamol");
  check("peds: SOAP 8 เดือน", inf.age === 0 && inf.clinicalValues.includes("อายุ 8 เดือน") && !inf.clinicalValues.some((v) => /8 ปี/.test(v)), JSON.stringify([inf.age, inf.clinicalValues]));
  check("peds: SOAP 18 ปี ไม่ถูกตัด", P("อายุ 18 ปี paracetamol").age === 18 && P("ผู้ป่วยอายุ 72 warfarin").age === 72);
  const R = (drug, age, wt, ordered, x = {}) => clinicalRuleIssues({ drugName: drug, patientAge: age, patientWeight: wt, drpCategories: [], interventions: [], riskTags: [], drpDetails: ordered ? { SUBDOSE: { ordered } } : {}, ...x });
  const hit = (...a) => R(...a).filter((x) => x.rule === "max").map((x) => x.msg).join("|");
  check("peds: paracetamol 12 kg เกิน/ไม่เกิน", /250 mg\/kg\/วัน/.test(hit("Paracetamol", 2, 12, "500 mg q4h")) && !hit("Paracetamol", 2, 12, "180 mg q6h") && !hit("Paracetamol", 2, 12, "120 mg/5 ml 5 ml q4-6h"));
  check("peds: ต่อครั้งเกิน แม้ไม่ทราบความถี่", /mg\/ครั้ง/.test(hit("Paracetamol", 2, 12, "500 mg")) && /mg\/ครั้ง/.test(hit("Paracetamol", 2, 12, "500 mg OD")));
  check("peds: ยาน้ำ", !!hit("Paracetamol syr 120 mg/5 ml", 2, 12, "15 ml q6h") && !hit("Paracetamol syr 120 mg/5 ml", 2, 12, "5 ml q6h"));
  check("peds: ibuprofen/gentamicin/ceftriaxone/amikacin", !!hit("Ibuprofen", 5, 18, "400 mg tid") && !hit("Ibuprofen", 5, 18, "200 mg tid") && !!hit("Gentamicin", 3, 14, "240 mg OD") && !hit("Gentamicin", 3, 14, "100 mg OD") && !hit("Ceftriaxone", 4, 16, "800 mg q12h") && !!hit("Ceftriaxone", 4, 16, "2 g q12h") && !hit("Amikacin", 3, 14, "280 mg OD"));
  check("peds: เพดานผู้ใหญ่ในเด็กโต", /4,000 mg\/วัน/.test(hit("Paracetamol", 16, 70, "1 g q4h")) && !hit("Paracetamol", 16, 70, "1 g q6h"));
  check("peds: ผู้ใหญ่ไม่ใช้ mg/kg เด็ก", !hit("Paracetamol", 40, 45, "1 g q6h"));
  check("peds: ไม่มีน้ำหนัก → เตือนให้ใส่", R("Paracetamol", 2, null, "500 mg q6h").some((x) => x.rule === "peds-wt") && !R("Paracetamol", 2, null, "").some((x) => x.rule === "peds-wt"));
  check("peds: ยาไม่มีตารางเด็ก ใช้เพดานผู้ใหญ่ + บอก", /เพดานของผู้ใหญ่/.test(hit("Naproxen", 10, 30, "1 g bid")));
  check("peds: loperamide/tetracycline", R("Loperamide", 1).some((x) => x.rule === "peds" && x.level === "high") && R("Oxytetracycline (Terramycin)", 6).some((x) => x.rule === "peds" && x.level === "warn") && !R("Loperamide", 5).some((x) => x.rule === "peds"));
  check("peds: ระดับระวังอยู่ในกล่องข้อมูล ไม่ขึ้นกฎ", !R("Doxycycline", 6).some((x) => x.rule === "peds") && /ริกเก็ตเซีย/.test(JSON.stringify(drugKnowledgeFor(["Doxycycline"], { age: 6 }))) && !drugKnowledgeFor(["Doxycycline"], { age: 9 }).length);
  check("peds: กล่องข้อมูลคำนวณเพดานตามน้ำหนัก", /12 kg ไม่เกิน 900 mg/.test(JSON.stringify(drugKnowledgeFor(["Paracetamol"], { age: 2, weight: 12 }))) && /กรอกน้ำหนัก/.test(JSON.stringify(drugKnowledgeFor(["Paracetamol"], { age: 2 }))) && !drugKnowledgeFor(["Paracetamol"], { age: 40, weight: 60 }).length);
  check("peds: amoxi/clav ไม่ใช้เพดาน amoxicillin", !drugKnowledgeFor(["Amoxicillin/Clavulanate"], { age: 5, weight: 18 }).length && !!drugKnowledgeFor(["Amoxicillin"], { age: 5, weight: 18 }).length);
  const rn = (age) => consistencyIssues({ drugName: "Meropenem", crcl: 20, patientAge: age, patientWeight: 20, interventions: [INT.DOSE_ADJ], drpCategories: [DRP.OVERDOSE], drpDetails: { OVERDOSE: { recommended: "200 mg q8h" } } }).filter((x) => /ตารางอ้างอิง/.test(x.msg)).length;
  check("peds: ไม่เทียบเด็กกับตารางไตของผู้ใหญ่", rn(6) === 0 && rn(60) === 1);
  eq("Schwartz", [schwartz({ age: 5, height: 110, scr: 0.6 }), schwartz({ age: 0, height: 60, scr: 0.4 }), schwartz({ age: 20, height: 160, scr: 1 })], [76, null, null]);
  const w = (weight, height, female) => { const x = cgWeight({ weight, height, female }); return `${x.kind} ${Math.round(x.kg)}`; };
  eq("น้ำหนัก CG", [w(45, 165), w(65, 170), w(100, 165), w(100, null)], ["น้ำหนักจริง 45", "IBW 66", "AdjBW 77", " 100"].map((x, i) => (i === 1 ? "น้ำหนักจริง 65" : x)));
  eq("CrCl อ้วน", (({ m, f }) => ({ m, f }))(crclPair({ age: 60, weight: 100, scr: 1.5, height: 165 })), { m: 57, f: 47 });
}

/* ความถูกต้องทางคลินิก: กฎ คู่ยา ตารางไต */
{
  const rules = (v, o) => clinicalRuleIssues({ drpCategories: [], interventions: [], riskTags: [], ...v }, o);
  const get = (r, v, o) => rules(v, o).find((x) => x.rule === r);
  const lv = (a, b) => findDdiPairs([a, b])[0]?.level ?? "";
  const inr = (n, extra = "") => get("inr", { drugName: "Warfarin", clinicalValues: `INR ${n} ${extra}` });
  check("inr 3.6 = ทบทวน", inr(3.6)?.level === "warn" && !/vitamin K/.test(inr(3.6).msg));
  check("inr 6 ไม่แนะนำ vitamin K เป็นประจำ", inr(6)?.level === "high" && /ไม่แนะนำให้ vitamin K เป็นประจำ/.test(inr(6).msg));
  check("inr 12 ให้ vitamin K ชนิดกิน", /vitamin K ชนิดกิน/.test(inr(12)?.msg));
  check("inr ลิ้นหัวใจเทียม", !inr(3.3, "ลิ้นหัวใจเทียม") && !!inr(3.8, "ลิ้นหัวใจเทียม"));
  check("inr ต่ำ", !!get("inr-low", { drugName: "Warfarin", clinicalValues: "INR 1.3" }) && !get("inr-low", { drugName: "Enoxaparin", clinicalValues: "INR 1.1" }));
  check("k: vitamin K ไม่เตือน K สูง", !get("k-high", { drugName: "Enalapril", clinicalValues: "vitamin K 10 mg" }));
  check("plt: 45,000 และ 45000", !!get("plt", { drugName: "Aspirin", clinicalValues: "Plt 45,000" }) && !!get("plt", { drugName: "Aspirin", clinicalValues: "Plt 45000" }) && !get("plt", { drugName: "Aspirin", clinicalValues: "Plt 150,000" }));
  check("hit: LMWH + Plt ต่ำ", /HIT/.test(get("hit", { drugName: "Enoxaparin", clinicalValues: "Plt 80" })?.msg) && !get("hit", { drugName: "Aspirin", clinicalValues: "Plt 80" }));
  const od = (d, dose, x = {}, o) => get("max", { drugName: d, drpDetails: { SUBDOSE: { ordered: dose } }, ...x }, o);
  check("max: tramadol ตามไต", !od("Tramadol", "50 mg q6h") && !od("Tramadol", "50 mg q6h", { crcl: 20 }) && !!od("Tramadol", "100 mg q6h", { crcl: 20 }) && !od("Tramadol", "100 mg q6h", { crcl: 90 }));
  check("max: paracetamol ตับ", !!od("Paracetamol", "1 g q6h", { riskTags: [RISK.HEPATIC] }) && !od("Paracetamol", "1 g q6h"));
  check("max: simvastatin + amlodipine", !!od("Simvastatin", "40 mg hs", {}, { drugs: ["Amlodipine"] }) && !od("Simvastatin", "20 mg hs", {}, { drugs: ["Amlodipine"] }) && !!od("Simvastatin", "20 mg hs", {}, { drugs: ["Diltiazem"] }));
  check("max: metformin eGFR 40", !!od("Metformin", "850 mg bid", { crcl: 40 }) && !od("Metformin", "500 mg bid", { crcl: 40 }));
  const lact = { drugName: "Warfarin", riskTags: [RISK.PREG], clinicalNote: "มารดาให้นมบุตร" };
  check("ให้นม: warfarin ไม่เตือนแบบตั้งครรภ์", !get("preg", lact) && !get("lact", lact));
  check("ให้นม: tramadol หลีกเลี่ยง", !!get("lact", { ...lact, drugName: "Tramadol" }));
  check("ตั้งครรภ์ + ให้นม = ใช้เกณฑ์ตั้งครรภ์", !!get("preg", { ...lact, clinicalNote: "ตั้งครรภ์ GA 20 wk ยังให้นมบุตร" }));
  check("เด็ก: tramadol < 12 ปี", get("peds", { drugName: "Tramadol", patientAge: 8 })?.level === "high" && !get("peds", { drugName: "Tramadol", patientAge: 14 }) && !get("peds", { drugName: "Tramadol" }));
  check("G6PD: primaquine", !!get("g6pd", { drugName: "Primaquine", clinicalNote: "G6PD deficiency" }) && !get("g6pd", { drugName: "Primaquine", clinicalNote: "G6PD ปกติ" }) && !get("g6pd", { drugName: "Primaquine" }));
  check("triple whammy", !!get("triple", { drugName: "Enalapril" }, { drugs: ["Furosemide", "Ibuprofen"] }) && !get("triple", { drugName: "Enalapril" }, { drugs: ["Furosemide"] }));
  check("ยาหยอดตาไม่เข้ากฎ", !rules({ drugName: "Ciprofloxacin eye drop" }, { drugs: ["Warfarin", "Tizanidine"] }).some((x) => x.rule === "ddi"));
  check("ddi: spironolactone ไม่ใช่ iron", !lv("Ciprofloxacin", "Spironolactone") && lv("Ciprofloxacin", "Triferdine (Iron/Folic acid/Iodine)") === "Moderate");
  check("ddi: nystatin ไม่ใช่ statin", !lv("Nystatin", "Gemfibrozil") && lv("Atorvastatin", "Gemfibrozil") === "Major" && lv("Simvastatin", "Gemfibrozil") === "Contraindicated");
  check("ddi: เลือกข้อที่รุนแรงสุด", lv("Domperidone", "Clarithromycin") === "Contraindicated");
  check("ddi: zinc oxide paste เป็นยาทา", !lv("Ciprofloxacin", "Zinc oxide paste") && lv("Ciprofloxacin", "Zinc sulfate") === "Moderate");
  check("ddi: warfarin + rifapentine", lv("Warfarin", "Isoniazid/Rifapentine (3HP)") === "Major");
  check("ddi: DOAC", lv("Apixaban", "Rifampicin") === "Major" && lv("Dabigatran", "Itraconazole") === "Contraindicated" && lv("Rivaroxaban", "Lopinavir/Ritonavir") === "Major");
  check("ddi: ergotamine / febuxostat", lv("Ergotamine/Caffeine (Cafergot)", "Clarithromycin") === "Contraindicated" && lv("Febuxostat", "Azathioprine") === "Contraindicated");
  check("ddi: dolutegravir", lv("Dolutegravir/Lamivudine/Tenofovir (TLD)", "Calcium carbonate") === "Moderate" && lv("Dolutegravir/Lamivudine/Tenofovir (TLD)", "Rifampicin") === "Major");
  check("ddi: TCA + aspirin ไม่เตือนแบบ SSRI", !lv("Amitriptyline", "Aspirin") && lv("Sertraline", "Aspirin") === "Moderate");
  const rn = (d, c) => renalDoseFor([d], c).map((x) => x.name).join();
  check("renal: apixaban", /2\.5 mg bid/.test(renalDoseFor(["Apixaban"], 20)[0]?.text) && /ไม่แนะนำ/.test(renalDoseFor(["Apixaban"], 10)[0]?.text) && !rn("Apixaban", 45));
  check("renal: Tenofovir = TDF, TAF ไม่ใช่", /TDF/.test(rn("Tenofovir", 40)) && !rn("Tenofovir alafenamide", 40) && /TLD/.test(rn("Dolutegravir/Lamivudine/Tenofovir (TLD)", 40)) && !/disoproxil/.test(rn("Dolutegravir/Lamivudine/Tenofovir (TLD)", 40)));
  check("renal: quinolone ไม่ปนกัน", rn("Ofloxacin", 40) === "Ofloxacin" && rn("Levofloxacin", 40) === "Levofloxacin" && rn("Ciprofloxacin", 40) === "Ciprofloxacin" && !rn("Norfloxacin", 40));
  check("renal: amoxicillin ไม่ปน amoxi/clav", rn("Amoxicillin", 20) === "Amoxicillin (PO)" && rn("Amoxicillin/Clavulanate", 20) === "Amoxicillin/clavulanate");
  check("renal: valacyclovir ไม่ใช้ขนาด acyclovir IV", !rn("Valacyclovir", 20) && /Acyclovir/.test(rn("Acyclovir", 20)));
  check("renal: NSAIDs/gemfibrozil CrCl < 30", /NSAIDs/.test(rn("Naproxen", 25)) && get("renal", { drugName: "Gemfibrozil", crcl: 25 })?.level === "high");
  check("beers: tolperisone ไม่อยู่ใน AGS", !drugKnowledgeFor(["Tolperisone"], { geri: true }).length && !!drugKnowledgeFor(["Benzhexol (Trihexyphenidyl)"], { geri: true }).length);
  const tr = (d1, v1, d2, v2) => labTrend([{ serviceDate: d1, clinicalValues: `SCr ${v1}` }], { values: `SCr ${v2}`, date: d2 })[0]?.flag ?? "";
  check("aki: ≥0.3 ใน 48 ชม.", /เข้าเกณฑ์ AKI/.test(tr("2026-12-20", 1.0, "2026-12-22", 1.3)));
  check("aki: 0.3 ใน 5 วัน ไม่เข้าเกณฑ์", /นอกกรอบเวลา/.test(tr("2026-12-17", 1.0, "2026-12-22", 1.3)));
  check("aki: 1.5 เท่าใน 7 วัน", /เข้าเกณฑ์ AKI/.test(tr("2026-12-16", 1.0, "2026-12-22", 1.5)));
  check("aki: คงที่ไม่เตือน", !tr("2026-12-20", 1.0, "2026-12-22", 1.1));
  const ho = (d) => formatHandoverLogText({ drugName: d, riskTags: [RISK.WARFARIN], drpCategories: [], interventions: [] });
  check("ส่งต่อ: enoxaparin ไม่สั่งติดตาม INR", !/INR/.test(ho("Enoxaparin")) && /เลือดออก/.test(ho("Enoxaparin")) && /ติดตาม INR/.test(ho("Warfarin")));
}

/* ฐานความรู้ยา */
{
  const kinds = (names, o) => drugKnowledgeFor(names, o).map((g) => g.kind);
  check("kb: Beers เฉพาะผู้สูงอายุ", kinds(["Diazepam"], { geri: true }).includes("beers") && !kinds(["Diazepam"], {}).includes("beers"));
  check("kb: ตั้งครรภ์", kinds(["Enalapril"], { preg: true }).includes("preg"));
  check("kb: ตับ", kinds(["Simvastatin"], { hepatic: true }).includes("hepatic"));
  check("kb: ห้ามบด", kinds(["Omeprazole"], { ng: true }).includes("crush"));
  check("kb: หมายเหตุของ รพ.", kinds(["Vancomycin"], { masterDrugs: [{ name: "Vancomycin", note: "สั่งโดย ID" }] }).includes("hosp"));
  check("kb: ขนาดสูงสุด paracetamol 4 g", maxDailyFor("Paracetamol 500 mg")?.max === 4000, JSON.stringify(maxDailyFor("Paracetamol 500 mg")));
}

/* เคสคล้ายกันของทีม */
{
  const OD = DRP.OVERDOSE;
  const logs = [
    { id: "a", drugName: "Vancomycin", drpCategories: [OD], interventions: [INT.LAB], outcomeStatus: "Rejected", serviceDate: "2026-12-01" },
    { id: "b", drugName: "Vancomycin 1 g inj", drpCategories: [OD], interventions: [INT.DOSE_ADJ], outcomeStatus: "Accepted", clinicalOutcome: "Improved", serviceDate: "2026-11-01" },
    { id: "c", drugName: "Vancomycin", drpCategories: [OD], interventions: [], outcomeStatus: "Accepted", serviceDate: "2026-12-02" },
    { id: "d", drugName: "Vancomycin", drpCategories: [OD], interventions: [INT.DOSE_ADJ], outcomeStatus: "Pending", serviceDate: "2026-12-03" },
    { id: "e", drugName: "Meropenem", drpCategories: [OD], interventions: [INT.DOSE_ADJ], outcomeStatus: "Accepted", serviceDate: "2026-12-03" },
  ];
  const s = similarCases(logs, { drug: "Vancomycin", drp: OD });
  check("similar: ได้ผลดีขึ้นก่อน", s[0]?.id === "b", JSON.stringify(s.map((x) => x.id)));
  check("similar: ตัดเคสรอผล/ไม่มีการจัดการ/ยาอื่น", s.every((x) => ["a", "b"].includes(x.id)));
  check("similar: ตัดเคสที่กำลังแก้", !similarCases(logs, { drug: "Vancomycin", drp: OD, excludeId: "b" }).some((x) => x.id === "b"));
  const st = drugProblemStats(logs, "Vancomycin");
  check("stats: นับ DRP ของยา", st[0]?.key === "OVERDOSE" && st[0]?.n >= 3, JSON.stringify(st));
}

/* ตัวช่วยถามทีละขั้น + แม่แบบ SOAP: ค่าตรงกับแบบฟอร์ม */
{
  const bad = [];
  for (const [k, w] of Object.entries(DRP_WIZARD)) {
    if (!DRP[k]) bad.push(`wiz ${k}`);
    for (const st of w.steps) for (const o of st.opts) {
      for (const i of o.ints ?? []) if (!INT[i]) bad.push(`wiz ${k} int ${i}`);
      for (const [f, v] of Object.entries(o.det ?? {})) {
        const fd = DRP_DETAIL_FORMS[k]?.fields.find((x) => x.id === f);
        if (!fd) bad.push(`wiz ${k}.${f}`); else if (fd.options) for (const x of [].concat(v)) if (!fd.options.includes(x)) bad.push(`wiz ${k}.${f}=${x}`);
      }
    }
  }
  for (const [k, t] of Object.entries(SOAP_TEMPLATES)) if (!DRP[k] || !t.S || !t.O || !t.A || !t.P) bad.push(`soap ${k}`);
  check("wizard/SOAP templates: ตัวเลือกถูกต้อง", !bad.length, bad.join(", "));
}

/* ตรวจทาน SOAP: คำพิมพ์ผิด (บอกช่อง) · ไม่เตือนข้อความที่ถูกต้อง · ข้อมูล SOAP ↔ ฟอร์มไม่ตรงกัน */
{
  const TYPO_DRUGS = [...DRUGS, ...["Clopidogrel", "Gentamicin", "Digoxin", "Levofloxacin", "Pantoprazole", "Clarithromycin"].map((name) => ({ name }))];
  const TYPOS = [["Vancomysin", "Vancomycin"], ["Warfrain", "Warfarin"], ["Ceftriazone", "Ceftriaxone"], ["Meropenam", "Meropenem"], ["Enoxaprin", "Enoxaparin"],
    ["Omeprazol", "Omeprazole"], ["Paracetamal", "Paracetamol"], ["Furosamide", "Furosemide"], ["Simvastatn", "Simvastatin"], ["Amiodaron", "Amiodarone"],
    ["Metfromin", "Metformin"], ["Ciprofloxacine", "Ciprofloxacin"], ["Amoxicilin", "Amoxicillin"], ["Clopidogrl", "Clopidogrel"], ["Gentamycin", "Gentamicin"],
    ["Digoxine", "Digoxin"], ["Potasium", "Potassium"], ["creatinin", "creatinine"], ["recomend", "recommend"], ["monitering", "monitoring"], ["discontinu", "discontinue"]];
  for (const [w, exp] of TYPOS) {
    const r = soapTypos({ assessment: `ได้ ${w} ต่อ` }, { drugs: TYPO_DRUGS });
    check(`typo ${w} → ${exp}`, r.length === 1 && r[0].suggest.toLowerCase() === exp.toLowerCase() && r[0].letter === "A", JSON.stringify(r.map((x) => x.suggest)));
  }
  const CLEAN = [
    "Elderly male with CKD stage 4, receiving meropenem 1 g IV q8h. Dose not adjusted for renal function. Recommend reducing to 1 g IV q12h and monitoring renal function closely.",
    "Patient on warfarin 3 mg daily, INR 4.8 today with gum bleeding. Hold warfarin tonight, recheck INR tomorrow morning.",
    "Simvastatin 40 mg with clarithromycin - major interaction. Recommend holding simvastatin during the antibiotic course.",
    "Levofloxacin 750 mg daily. Esomeprazole IV switched to oral pantoprazole. Patient educated, unchanged plan, doses reviewed.",
    "ผู้ป่วยหญิง 65 ปี CrCl 28 ได้ enoxaparin 60 mg sc q12h ไม่ได้ปรับตามไต เสนอแพทย์ลดเป็นวันละครั้ง แพทย์ยอมรับ",
    "BP 120/80 PR 88 SCr 1.2 eGFR 55 INR 2.5 K 4.1 Na 138 Hb 10 WBC 12000 DTX 140 Vanco trough 12",
  ];
  for (const t of CLEAN) { const r = soapTypos({ subjective: t, plan: t }, { drugs: TYPO_DRUGS }); check(`no false typo: ${t.slice(0, 30)}`, !r.length, JSON.stringify(r.map((x) => x.word))); }
  const all = soapTypos({ objective: "SCr 1.1 K 45", plan: "ลด dose ให้ ให้ แพทย์" }, { drugs: TYPO_DRUGS });
  check("implausible value in O", all.some((x) => x.kind === "value" && x.letter === "O" && /K 45/.test(x.word)));
  check("value position points at text", all.some((x) => x.kind === "value" && "SCr 1.1 K 45".slice(x.start, x.end).startsWith("K")));
  check("duplicate word in P", all.some((x) => x.kind === "dup" && x.letter === "P" && x.suggest === "ให้"));
  const [fx] = soapTypos({ assessment: "ได้ Vancomysin สูง" }, { drugs: TYPO_DRUGS });
  check("apply fix", applyTypoFix("ได้ Vancomysin สูง", fx) === "ได้ Vancomycin สูง");
  check("fix refused when text moved", applyTypoFix("xx ได้ Vancomysin สูง", fx) === null);
  check("ignored issue hidden", !soapTypos({ assessment: "ได้ Vancomysin สูง" }, { drugs: TYPO_DRUGS, ignore: new Set([fx.id]) }).length);
  const c = soapConflicts({ an: "6910001", drugs: ["Vancomycin"], drpKeys: ["OVERDOSE"], severityLevel: 3, outcomeStatus: "Rejected" },
    { an: "6910002", drugs: ["Meropenem"], drpCategories: [DRP.DDI], severityLevel: 2, outcomeStatus: "Accepted", interventions: [] },
    { assessment: "vancomycin สูงเกิน", plan: "แพทย์ไม่รับ" });
  for (const k of ["an", "drug:meropenem", "drp", "sev", "out"]) check(`conflict ${k}`, c.some((x) => x.key === k), JSON.stringify(c.map((x) => x.key)));
  const same = soapConflicts({ an: "6910001", drugs: ["Vancomycin"], drpKeys: ["OVERDOSE"], severityLevel: 2, outcomeStatus: "Accepted" },
    { an: "6910001", drugs: ["Vancomycin"], drpCategories: [DRP.OVERDOSE], severityLevel: 2, outcomeStatus: "Accepted", interventions: [] },
    { assessment: "vancomycin สูงเกิน", plan: "แพทย์ยอมรับ" });
  check("no conflict when consistent", !same.length, JSON.stringify(same.map((x) => x.key)));
}

// ── ระยะเวลานัดตรวจไม่ใช่ค่าแล็บ ──
for (const [plan, want] of [["นัดเจาะ INR 1 สัปดาห์", ""], ["ติดตาม INR 10 วัน", ""], ["ตรวจ SCr 2 เดือนถัดไป", ""], ["INR 3 weeks", ""], ["INR 3.2 วันนี้", "INR 3.2"], ["INR 2.1 สัปดาห์ก่อน", "INR 2.1"], ["INR 4 วันที่ 5", "INR 4"], ["INR 3.5 เสนอลดขนาด", "INR 3.5"], ["K 5.8", "K 5.8 mEq/L"]]) {
  const got = parseSmartEntry(plan, { drugs: [] }).clinicalValues.join(", ");
  check(`ค่าแล็บ/ระยะเวลา: ${plan}`, got === want, got);
}

// ── ข้อความสำหรับ HOSxP: บรรทัดความรุนแรง + ไม่ขึ้น “A: -” เมื่อมีรายการต่อท้าย ──
{
  const note = composeSoapNote({ subjective: "ปวดท้อง", assessment: "", plan: "ลดขนาดยา", serviceDate: "2026-12-21", an: "6910001" },
    [{ drugName: "Enoxaparin", drpCategories: [DRP.OVERDOSE], interventions: [], severityLevel: 2 }]);
  check("hosxp: severity line", /\nความรุนแรง: ระดับ 2/.test(note), note);
  check("hosxp: empty A heading has no dash", /\nA:\nEnoxaparin ขนาดยาสูงเกินไป/.test(note) && !/A: -/.test(note), note);
}

// ── เทคนิคการใช้ยาเทคนิคพิเศษจาก SOAP ──
{
  const one = (soap, drugs = []) => techFromSoap(soap, { drugs });
  const a = one({ subjective: "COPD ใช้ Seretide Evohaler", assessment: "ประเมินเทคนิคการพ่นยา: ไม่เขย่าหลอดยา ไม่กลั้นหายใจ กดพ่นกับหายใจเข้าไม่พร้อมกัน", plan: "สอนการพ่นยา หลังสอนสาธิตกลับได้ถูกต้องทุกขั้นตอน" }, ["Seretide Evohaler"]);
  check("tech: MDI from drug", a.length === 1 && a[0].device === "PMDI" && a[0].product === "Seretide Evohaler", JSON.stringify(a));
  check("tech: pre errors on right steps", a[0]?.pre.join(",") === ",N,,,,N,N,,,", a[0]?.pre.join(","));
  check("tech: post all correct", a[0]?.post.every((v) => v === "Y"));
  const b = one({ assessment: "ประเมินการใช้ Symbicort Turbuhaler ทำถูกต้องทุกขั้นตอน" }, ["Symbicort"]);
  check("tech: all-correct before teaching", b[0]?.device === "TURBUHALER" && b[0].pre.every((v) => v === "Y") && b[0].post.every((v) => !v));
  check("tech: med list only → nothing", !one({ objective: "On Berodual MDI, Symbicort", plan: "continue" }, ["Berodual", "Symbicort"]).length);
  check("tech: nebule ไม่ใช่ MDI — เป็นอุปกรณ์พ่นฝอยเมื่อสอนเทคนิค", one({ plan: "Ventolin nebule q6h สอนเทคนิค" }, ["Ventolin"]).map((x) => x.device).join() === "NEBULIZER");
  check("tech: ยาที่พยาบาลให้ตามปกติไม่เปิดเช็กลิสต์", one({ objective: "Berodual NB q4h, ISDN 5 mg SL prn, Poly-Oph eye drop", plan: "สอนเทคนิค Seretide evohaler" }).map((x) => x.device).join() === "PMDI");
  {
    const [e] = one({ objective: "หยอดตาไม่ถูกวิธี ปลายขวดแตะตา ไม่กดหัวตา", plan: "สอนวิธีหยอดตา หลังสอนทำได้ถูกต้องทุกขั้นตอน" });
    check("tech: ยาหยอดตา อ่านข้อที่ผิดและผลหลังสอน", e?.device === "EYE_DROP" && e.pre[4] === "N" && e.pre[7] === "N" && e.pre.filter(Boolean).length === 2 && e.post.every((v) => v === "Y"));
  }
  const c = one({ assessment: "สอนใช้ปากกาอินซูลิน ผู้ป่วยไม่ค้างเข็ม ฉีดตำแหน่งเดิม ขั้นตอนอื่นทำได้ถูก" });
  check("tech: insulin pen errors + rest OK", c[0]?.device === "INSULIN_PEN" && c[0].pre[5] === "N" && c[0].pre[8] === "N" && c[0].pre.filter((v) => v === "Y").length === 10, JSON.stringify(c));
  check("tech: plain insulin needs device word", !one({ assessment: "สอนการฉีด insulin" }, ["Insulin"]).length);
  const d = one({ objective: "Seretide Evohaler", assessment: "ใช้ยาพ่นกับ spacer สูดไม่แรง ไม่บ้วนปาก หลังสอนทำได้ถูกต้อง" }, ["Seretide Evohaler"]);
  check("tech: spacer replaces MDI", d.length === 1 && d[0].device === "PMDI_SPACER" && d[0].pre[7] === "N" && d[0].post.every((v) => v === "Y"), JSON.stringify(d));
  const e = one({ assessment: "ฉีด enoxaparin ไล่ฟองอากาศก่อนฉีด คลึงตำแหน่งที่ฉีด แนะนำวิธีฉีด" }, ["Enoxaparin"]);
  check("tech: enoxaparin bubble/massage errors", e[0]?.device === "ENOXAPARIN" && e[0].pre[3] === "N" && e[0].pre[7] === "N" && e[0].pre.filter((v) => v === "N").length === 2, JSON.stringify(e));
  const f = one({ assessment: "ประเมินเทคนิค Ellipta ไม่หายใจออกก่อนสูด" }, ["Trelegy Ellipta"]);
  check("tech: Ellipta 'no shake' step not marked", f[0]?.device === "ELLIPTA" && f[0].pre[1] === "" && f[0].pre[2] === "N", JSON.stringify(f));
}

// ── SOAP ทั้งฉบับ → ฟอร์ม (js/soap-read.js) : ยา · DRP · การจัดการ · ผล · ความรุนแรง ──
{
  const inf = { Warfarin: "5 mg tab, 3 mg tab", Digoxin: "0.25 mg tab", Vancomycin: "500 mg inj", Enoxaparin: "60 mg inj", Metformin: "500 mg tab", Amlodipine: "5 mg tab", Paracetamol: "500 mg tab" };
  const drugs = ["Warfarin", "Co-trimoxazole", "Digoxin", "Vancomycin", "Ceftriaxone", "Meropenem", "Amlodipine", "Simvastatin", "Omeprazole", "Enoxaparin", "Amikacin", "Metformin", "Insulin", "Paracetamol", "Tramadol", "Enalapril", "Losartan", "Ibuprofen", "Ciprofloxacin", "Phenytoin"].map((name) => ({ name, info: inf[name] ?? "" }));
  const R = (S, O, A, P2) => readSoapNote({ subjective: S, objective: O, assessment: A, plan: P2 }, { drugs, wards: ["ICU"] });
  const ex = (name, s4, want) => { const r = R(...s4); const got = [r.drugs.join(","), r.drpKeys.join(","), want[2].split(",").filter(Boolean).every((k) => r.intKeys.includes(k)) ? want[2] : r.intKeys.join(","), r.outcomeStatus, r.severityLevel || 0].join("|"); check(`soap: ${name}`, got === want.join("|"), got); return r; };
  ex("ระดับยาไม่ใช่ความรุนแรง", ["", "digoxin level 2.4 K 3.1", "digoxin toxicity ระดับยาสูง", "หยุด digoxin แจ้งแพทย์ รอผล"], ["Digoxin", "OVERDOSE", "STOP,CONSULT_MD", "Pending", 0]);
  ex("สั่งตาม + ความรุนแรง 3", ["", "INR 5.2", "warfarin 5 mg ร่วมกับ co-trimoxazole เพิ่ม INR ความรุนแรงระดับ 3", "งด warfarin 1 วัน แพทย์รับทราบและสั่งตาม"], ["Warfarin 5 mg tab,Co-trimoxazole", "DDI", "STOP", "Accepted", 3]);
  ex("ลดเป็น", ["", "CrCl 25", "meropenem 1 g q8h ขนาดสูงเกินไปไม่ได้ปรับตามไต", "เสนอแพทย์ลดเป็น 500 mg q12h แพทย์ยอมรับ"], ["Meropenem", "OVERDOSE", "DOSE_ADJ,DOSE_CALC", "Accepted", 0]);
  ex("ความร่วมมือ + ให้คำแนะนำ", ["ผู้ป่วยลืมกินยา amlodipine บ่อย", "", "ไม่ให้ความร่วมมือในการใช้ยา", "ให้คำแนะนำการใช้ยาแก่ผู้ป่วย"], ["Amlodipine", "ADHERENCE", "COUNSEL", "", 0]);
  ex("ลืมสั่งยาเดิม", ["", "", "ผู้ป่วยไม่ได้รับยา simvastatin ที่เคยใช้ประจำ แพทย์ลืมสั่ง", "แจ้งแพทย์สั่งยาเพิ่ม แพทย์สั่งแล้ว"], ["Simvastatin", "OMISSION", "START,CONSULT_MD", "Accepted", 0]);
  ex("ยาที่เริ่มแทนไม่ใช่ยาของเคส", ["", "", "metformin 1000 mg bid ใน eGFR 22 ห้ามใช้", "หยุด metformin เริ่ม insulin แพทย์ตกลง"], ["Metformin", "SELECTION", "STOP,START", "Accepted", 0]);
  ex("ไอแห้ง ไม่ใช่ DDI กับยาที่เปลี่ยนให้", ["", "", "enalapril ทำให้ไอแห้ง", "เปลี่ยนเป็น losartan 50 mg od แพทย์ยอมรับ"], ["Enalapril", "ADR", "SWITCH", "Accepted", 0]);
  ex("ประเมินแล้วเหมาะสม = ไม่มี DRP", ["", "", "ขนาดยา enoxaparin เหมาะสมแล้ว ไม่สูงเกินไป", "ติดตาม SCr"], ["Enoxaparin", "", "FOLLOW", "", 0]);
  ex("แพทย์ไม่เห็นด้วย", ["", "", "paracetamol ขนาดสูงเกินไป", "เสนอลดขนาด แพทย์ไม่เห็นด้วย"], ["Paracetamol", "OVERDOSE", "DOSE_ADJ", "Rejected", 0]);
  ex("ปฏิเสธใน S ไม่ใช่ผลตอบรับ", ["ผู้ป่วยปฏิเสธการแพ้ยา", "", "vancomycin ขนาดต่ำเกินไป", "เพิ่มขนาดเป็น 1 g q8h"], ["Vancomycin", "SUBDOSE", "DOSE_ADJ", "", 0]);
  ex("ชื่อยาภาษาไทย", ["", "", "ผู้ป่วยได้รับวาร์ฟาริน INR 6 สูงเกินเป้าหมาย", "งดยา แพทย์ยอมรับ"], ["Warfarin", "OVERDOSE", "STOP", "Accepted", 0]);
  // ประโยคที่เภสัชกรเขียนจริงหลายสำนวน: 'ยา|DRP|การจัดการที่ต้องมี|ผล|ความรุนแรง'
  const more = [...drugs, ...["Azithromycin", "Spironolactone", "Penicillin G sodium", "Amoxicillin", "Clindamycin", "Glipizide", "Gentamicin", "Metronidazole", "Allopurinol", "Colchicine", "Methyldopa", "Ferrous fumarate", "Hydralazine", "Hydroxyzine", "Salmeterol/Fluticasone (Seretide)", "Prednisolone", "Calcium carbonate", "Lorazepam", "Amitriptyline", "Aspirin", "Chlorpheniramine", "Nifedipine", "Diclofenac", "Furosemide", "Theophylline", "Losartan", "Insulin NPH/RI 70/30 (Mixtard)", "Folic acid", "Sertraline", "Gabapentin", "Piperacillin/Tazobactam", "Amiodarone", "Clarithromycin", "Metoclopramide", "Calcium gluconate", "Prednisolone", "Diazepam", "Domperidone"].map((name) => ({ name, info: "" }))];
  for (const [n, want] of [
    [{S:'หญิงไทย 65 ปี DM HT มาด้วยไข้ ไอ',O:'BT 38.5 WBC 15000 SCr 0.9',A:'CAP ได้รับ ceftriaxone 2 g IV od เหมาะสม แต่ยังไม่ได้ azithromycin',P:'เสนอแพทย์เพิ่ม azithromycin 500 mg od แพทย์รับทราบ จะพิจารณา'},'Ceftriaxone|INDICATION|START|Pending|0'],
    [{S:'ชาย 58 ปี',O:'K 6.1 SCr 1.9',A:'Hyperkalemia จาก enalapril ร่วมกับ spironolactone',P:'หยุด spironolactone ลด enalapril แพทย์เห็นด้วย ติดตาม K พรุ่งนี้'},'Enalapril|DDI|STOP|Accepted|0'],
    [{A:'ผู้ป่วยแพ้ penicillin แต่ได้รับ amoxicillin',P:'แจ้งแพทย์เปลี่ยนเป็น clindamycin แพทย์เปลี่ยนให้แล้ว ระดับ 3'},'Amoxicillin|SELECTION|SWITCH,CONSULT_MD|Accepted|3'],
    [{O:'DTX 52',A:'hypoglycemia จาก glipizide',P:'หยุด glipizide ให้ 50% glucose แพทย์สั่งหยุดยาแล้ว'},'Glipizide|ADR|STOP|Accepted|0'],
    [{A:'ได้ gentamicin 240 mg od CrCl 35 ขนาดยาสูงไป',P:'แนะนำปรับเป็น 120 mg od แพทย์ปรับตาม'},'Gentamicin|OVERDOSE|DOSE_ADJ|Accepted|0'],
    [{S:'กินยาวันละครั้งแทนที่จะเป็น 3 ครั้ง',A:'metformin ผู้ป่วยเข้าใจวิธีใช้ยาผิด',P:'อธิบายวิธีใช้ยาใหม่ ผู้ป่วยเข้าใจ'},'Metformin|ADHERENCE|COUNSEL||0'],
    [{A:'warfarin กับ metronidazole มี interaction เสี่ยงเลือดออก',P:'ลดขนาด warfarin 30% และเจาะ INR ใน 3 วัน แพทย์ OK'},'Warfarin|DDI|DOSE_ADJ,LAB|Accepted|0'],
    [{A:'Omeprazole ไม่มีข้อบ่งใช้แล้ว',P:'เสนอ off แพทย์ off'},'Omeprazole|INDICATION|STOP|Accepted|0'],
    [{A:'ceftriaxone ละลายใน Ringer lactate ไม่เข้ากัน',P:'แจ้งพยาบาลเปลี่ยนเป็น NSS'},'Ceftriaxone|ROUTE|NURSE||0'],
    [{A:'Allopurinol 300 mg/day in CKD stage 4, dose too high',P:'Recommend reduce to 100 mg/day. Dr. accepted'},'Allopurinol|OVERDOSE|DOSE_ADJ|Accepted|0'],
    [{A:'ได้ simvastatin 40 mg ร่วมกับ amlodipine 10 mg',P:'เสนอลด simvastatin เหลือ 20 mg แพทย์ไม่ปรับ เนื่องจากใช้มานาน'},'Simvastatin|DDI|DOSE_ADJ|Rejected|0'],
    [{S:'ไม่มีอาการผิดปกติ',O:'INR 2.4',A:'warfarin INR อยู่ในช่วงเป้าหมาย ไม่พบ DRP',P:'ให้ขนาดเดิม นัด INR 1 เดือน'},'Warfarin||FOLLOW||0'],
    [{S:'ชาย 45 ปี ปวดบวมข้อเท้า',O:'uric 9.2 SCr 1.6',A:'gouty arthritis ได้ colchicine 0.6 mg ทุก 1 ชม. เกินขนาดที่แนะนำ เสี่ยงพิษ',P:'แจ้งแพทย์ขอปรับเป็น 0.6 mg bid แพทย์รับข้อเสนอ'},'Colchicine|OVERDOSE|DOSE_ADJ,CONSULT_MD|Accepted|0'],
    [{S:'หญิง 30 ปี ตั้งครรภ์ 20 wk',A:'ได้ enalapril ซึ่งห้ามใช้ในหญิงตั้งครรภ์',P:'เสนอเปลี่ยนเป็น methyldopa แพทย์ยินยอม'},'Enalapril|SELECTION|SWITCH|Accepted|0'],
    [{A:'กิน ferrous fumarate พร้อม ciprofloxacin ลดการดูดซึมยา',P:'แนะนำผู้ป่วยกินห่างกัน 2 ชม.'},'Ferrous|DDI|COUNSEL||0'],
    [{A:'ผู้ป่วยหยุดยา amlodipine เอง เพราะขาบวม',P:'แนะนำแพทย์เปลี่ยนเป็น losartan รอแพทย์ตอบ'},'Amlodipine|ADR,ADHERENCE|SWITCH,CONSULT_MD|Pending|0'],
    [{O:'Trough 24 SCr 1.0→1.7',A:'vancomycin trough สูงกว่าเป้าหมาย มี AKI',P:'งด vancomycin 1 dose แล้วเจาะ random level แพทย์ตกลงตามเสนอ'},'Vancomycin|OVERDOSE|STOP,LAB|Accepted|0'],
    [{A:'ใบสั่งยาไม่มี metformin ที่ผู้ป่วยเคยใช้',P:'โทรแจ้งแพทย์ แพทย์สั่งเพิ่มให้'},'Metformin|OMISSION|CONSULT_MD|Accepted|0'],
    [{A:'ยา ceftriaxone ให้มา 14 วันแล้ว นานเกินความจำเป็น',P:'เสนอหยุด แพทย์ขอให้ต่ออีก 3 วัน'},'Ceftriaxone|ROUTE|STOP|Rejected|0'],
    [{A:'ห้องยาจ่าย hydralazine แทน hydroxyzine (LASA)',P:'เรียกคืนยา และรายงานความเสี่ยง'},'Hydralazine|MEDERROR|ME_REPORT||0'],
    [{A:'Digoxin 0.25 mg OD, age 82, CrCl 28 - dose not adjusted for renal function',P:'Suggest 0.125 mg OD. Physician declined.'},'Digoxin|OVERDOSE|DOSE_ADJ|Rejected|0'],
    [{A:'ผู้ป่วยพ่น Seretide ไม่ถูกวิธี',P:'สอนการพ่นยาและให้สาธิตกลับ'},'Salmeterol|ADHERENCE|TECH_TEACH||0'],
    [{O:'Plt 60000',A:'enoxaparin สงสัยทำให้เกล็ดเลือดต่ำ (HIT)',P:'หยุดยา ส่ง CBC แพทย์เห็นด้วยและหยุดยา'},'Enoxaparin|ADR|STOP,LAB|Accepted|0'],
    [{A:'ได้ prednisolone ระยะยาวแต่ไม่ได้ยาป้องกันกระดูกพรุน',P:'เสนอเพิ่ม calcium carbonate แพทย์รับไว้พิจารณา'},'Prednisolone|INDICATION|START|Pending|0'],
    [{A:'lorazepam ในผู้สูงอายุ เสี่ยงหกล้ม ตาม Beers criteria',P:'เสนอลดขนาดและหยุดใน 2 สัปดาห์ แพทย์ยอมรับบางส่วน'},'Lorazepam|SELECTION|DOSE_ADJ,STOP|Modified|0'],
    [{A:'ได้ amoxicillin 250 mg tid ใน BW 80 kg ขนาดต่ำกว่าที่ควร',P:'เสนอปรับ 1 g tid นพ.เห็นด้วย ความรุนแรง 2'},'Amoxicillin|SUBDOSE|DOSE_ADJ|Accepted|2'],
    [{S:'หญิง 80 ปี หกล้มบ่อย',A:'ได้ amitriptyline 25 mg hs ไม่เหมาะกับผู้ป่วยสูงอายุ',P:'เสนอแพทย์หยุดยา แพทย์รับทราบและหยุดยาแล้ว'},'Amitriptyline|SELECTION|STOP,CONSULT_MD|Accepted|0'],
    [{O:'SCr 3.2 CrCl 14',A:'enoxaparin 60 mg q12h สูงเกินไปสำหรับ CrCl <30',P:'เสนอปรับเป็น 60 mg q24h แพทย์ปรับให้'},'Enoxaparin|OVERDOSE|DOSE_ADJ|Accepted|0'],
    [{A:'ผู้ป่วยได้ยาครบ ไม่พบปัญหาการใช้ยา paracetamol',P:'ติดตามอาการต่อ'},'Paracetamol||FOLLOW||0'],
    [{A:'ได้ aspirin ร่วมกับ warfarin เพิ่มความเสี่ยงเลือดออก',P:'ปรึกษาแพทย์พิจารณาหยุด aspirin แพทย์ให้คงยาเดิม'},'Aspirin|DDI|STOP,CONSULT_MD|Rejected|0'],
    [{O:'phenytoin level 6',A:'ระดับยา phenytoin ต่ำกว่าช่วงรักษา ผู้ป่วยลืมกินยา',P:'เน้นย้ำการกินยาสม่ำเสมอ'},'Phenytoin|SUBDOSE,ADHERENCE|COUNSEL||0'],
    [{S:'ผื่นแดงทั้งตัว',A:'สงสัยแพ้ co-trimoxazole',P:'แจ้งแพทย์หยุดยา ให้ CPM ออกบัตรแพ้ยา แพทย์เห็นชอบ ระดับความรุนแรง 3'},'Co-trimoxazole|ADR|STOP,CONSULT_MD|Accepted|3'],
    [{A:'nifedipine SR ถูกบดให้ทาง NG tube',P:'แจ้งพยาบาลห้ามบดยา เสนอเปลี่ยนเป็น amlodipine แพทย์เปลี่ยนให้'},'Nifedipine|ROUTE|NURSE,SWITCH|Accepted|0'],
    [{A:'ใช้ omeprazole IV มา 5 วัน กินได้แล้ว',P:'เสนอเปลี่ยนเป็นยากิน แพทย์เห็นด้วย'},'Omeprazole|ROUTE|IVPO|Accepted|0'],
    [{A:'Duplicate therapy: ibuprofen and diclofenac',P:'Recommend stop diclofenac. Accepted.'},'Ibuprofen|OMISSION|STOP|Accepted|0'],
    [{A:'ยา furosemide ที่กินประจำไม่ได้ถูกสั่งตอนนอน รพ.',P:'แจ้งแพทย์สั่งต่อ แพทย์สั่งให้แล้ว'},'Furosemide|OMISSION|START,CONSULT_MD|Accepted|0'],
    [{A:'ใช้ gentamicin มา 7 วัน ยังไม่มีผล SCr',P:'แนะนำส่ง SCr พรุ่งนี้เช้า แพทย์รับทราบ'},'Gentamicin|MONITOR|LAB,CONSULT_MD||0'],
    [{A:'dose ของ paracetamol 1 g q4h เกิน 4 g ต่อวัน',P:'เสนอลดเป็น 1 g q6h prn แพทย์ยอมรับ'},'Paracetamol|OVERDOSE|DOSE_ADJ|Accepted|0'],
    [{S:'ชาย 60 ปี COPD',O:'theophylline 200 mg bid ร่วมกับ ciprofloxacin 500 mg bid',A:'ciprofloxacin เพิ่มระดับ theophylline อาจเกิดพิษ',P:'เสนอแพทย์เปลี่ยน ciprofloxacin เป็น ceftriaxone แพทย์เห็นด้วย'},'Ciprofloxacin|DDI|SWITCH,CONSULT_MD|Accepted|0'],
    [{A:'ได้ losartan และ enalapril พร้อมกัน เป็นยากลุ่มเดียวกันซ้ำซ้อน',P:'หยุด enalapril แพทย์รับทราบ หยุดยาแล้ว'},'Losartan|OMISSION|STOP|Accepted|0'],
    [{O:'K 6.1',A:'hyperkalemia จาก spironolactone',P:'แจ้งแพทย์หยุดยา แพทย์หยุดให้ ความรุนแรงระดับ 3'},'Spironolactone|ADR|STOP,CONSULT_MD|Accepted|3'],
    [{A:'ฉีด vancomycin เร็วเกินไป เกิด red man syndrome',P:'แนะนำพยาบาลให้ยา drip อย่างน้อย 60 นาที'},'Vancomycin|ADR,ROUTE|NURSE||0'],
    [{A:'gentamicin 240 mg OD ใน CrCl 28 ไม่ได้ปรับขนาดตามการทำงานของไต',P:'เสนอปรับเป็น 240 mg q48h และเจาะ trough แพทย์ยังไม่ตอบ'},'Gentamicin|OVERDOSE|DOSE_ADJ,LAB|Pending|0'],
    [{A:'ผู้ป่วยเบาหวานฉีด Mixtard ผิดตำแหน่งเดิมซ้ำ ๆ เทคนิคไม่ถูกต้อง',P:'สอนฉีดยา ให้สาธิตกลับ'},'Insulin NPH/RI|ADHERENCE|TECH_TEACH||0'],
    [{A:'diclofenac inj ในผู้ป่วย GI bleeding ห้ามใช้',P:'เสนอหยุดยา ใช้ paracetamol แทน แพทย์ตกลง'},'Diclofenac|SELECTION|STOP,SWITCH|Accepted|0'],
    [{A:'ผู้ป่วยไม่ได้รับ folic acid ที่กินประจำ',P:'แจ้งแพทย์ แพทย์สั่งยาต่อให้แล้ว'},'Folic acid|OMISSION|CONSULT_MD|Accepted|0'],
    [{A:'metronidazole 500 mg IV q8h ผู้ป่วยกินได้แล้ว ควรเปลี่ยน IV เป็น PO',P:'เสนอเปลี่ยนเป็น metronidazole 400 mg po tid แพทย์เปลี่ยนตามที่เสนอ'},'Metronidazole|ROUTE|IVPO|Accepted|0'],
    [{A:'พยาบาลลืมให้ยา ceftriaxone มื้อ 14.00 น.',P:'แจ้งหัวหน้าตึก บันทึกความเสี่ยง'},'Ceftriaxone|MEDERROR|ME_REPORT||0'],
    [{A:'allopurinol 300 mg od in CrCl 20 too high dose',P:'Suggest reduce to 100 mg od, MD agreed'},'Allopurinol|OVERDOSE|DOSE_ADJ|Accepted|0'],
    [{A:'ใช้ tramadol ร่วมกับ sertraline เสี่ยง serotonin syndrome',P:'เสนอเปลี่ยน tramadol เป็น paracetamol แพทย์ไม่ปรับยา'},'Tramadol|DDI|SWITCH|Rejected|0'],
    [{O:'BP 90/60',A:'hold amlodipine เนื่องจากความดันต่ำ',P:'แจ้งแพทย์ off amlodipine แพทย์ off ให้'},'Amlodipine|ADR|STOP,CONSULT_MD|Accepted|0'],
    [{A:'ไม่มีการสั่งเจาะ INR ในผู้ป่วยที่ใช้ warfarin มา 3 เดือน',P:'เสนอตรวจ INR แพทย์สั่งตรวจแล้ว'},'Warfarin|MONITOR|LAB|Accepted|0'],
    [{S:'ชาย 55 ปี ไตวายเรื้อรัง',O:'eGFR 18',A:'ได้ gabapentin 300 mg tid สูงกว่าขนาดที่แนะนำในผู้ป่วยไตเสื่อม',P:'เสนอลดเหลือ 300 mg od แพทย์เห็นชอบและปรับคำสั่ง'},'Gabapentin|OVERDOSE|DOSE_ADJ|Accepted|0'],
    [{S:'คลื่นไส้อาเจียนหลังเริ่มยา',A:'คลื่นไส้จาก metformin',P:'แนะนำให้กินยาพร้อมอาหาร ติดตามอาการ'},'Metformin|ADR|COUNSEL,FOLLOW||0'],
    [{A:'ผู้ป่วยไม่ได้ยา aspirin หลังเกิด MI ทั้งที่ไม่มีข้อห้าม',P:'เสนอแพทย์เริ่ม aspirin 81 mg แพทย์สั่งยาให้แล้ว'},'Aspirin|INDICATION|START,CONSULT_MD|Accepted|0'],
    [{A:'ตรวจพบใบสั่งยามี ibuprofen และ diclofenac ซ้ำกลุ่มกัน',P:'โทรแจ้งแพทย์ ขอหยุด diclofenac แพทย์อนุญาต'},'Ibuprofen|OMISSION|STOP,CONSULT_MD|Accepted|0'],
    [{A:'INR 1.4 ต่ำกว่าเป้า จาก warfarin ขนาดไม่เพียงพอ',P:'เพิ่ม warfarin เป็น 4 mg od นัดเจาะ INR 1 สัปดาห์'},'Warfarin|SUBDOSE|DOSE_ADJ,LAB||0'],
    [{A:'แพทย์สั่ง piperacillin/tazobactam แต่ผลเพาะเชื้อไวต่อ ceftriaxone ควร de-escalate',P:'เสนอเปลี่ยนเป็น ceftriaxone 2 g od แพทย์ขอรอดูอาการก่อน'},'Piperacillin|SELECTION|SWITCH|Pending|0'],
    [{A:'amikacin ให้วันละครั้ง ยังไม่มีการวัดระดับยา',P:'แนะนำเจาะ trough ก่อน dose ถัดไป หมอโอเค'},'Amikacin|MONITOR|LAB|Accepted|0'],
    [{A:'ผู้ป่วยกิน omeprazole หลังอาหาร ไม่ถูกเวลา',P:'แนะนำให้กินก่อนอาหาร 30 นาที ผู้ป่วยเข้าใจ'},'Omeprazole|ADHERENCE|COUNSEL||0'],
    [{A:'จัดยา amlodipine 10 mg แทน 5 mg พบก่อนจ่าย',P:'แก้ไขก่อนจ่าย ลงบันทึกความคลาดเคลื่อน ความรุนแรง 1'},'Amlodipine|MEDERROR|||1'],
    [{A:'ให้ phenytoin IV push เร็วกว่า 50 mg/min',P:'แจ้งพยาบาลปรับอัตราเป็นไม่เกิน 50 mg/min พยาบาลปรับให้แล้ว'},'Phenytoin|ROUTE|DOSE_ADJ,NURSE|Accepted|0'],
    [{A:'digoxin + amiodarone เพิ่มระดับ digoxin',P:'ลด digoxin เหลือครึ่งหนึ่ง ติดตามระดับยา แพทย์ปฏิเสธ'},'Digoxin|DDI|DOSE_ADJ,FOLLOW|Rejected|0'],
    [{A:'ไม่พบปัญหาการใช้ยา',P:'ติดตามต่อเนื่อง'},'|||'+'|0'],
    [{S:'หญิง 72 ปี เวียนศีรษะ หกล้ม',O:'BP 92/58 HR 58',A:'ความดันต่ำสัมพันธ์กับการได้ enalapril 20 mg',P:'ปรึกษาแพทย์ขอพักยา enalapril แพทย์ให้หยุดชั่วคราว'},'Enalapril|ADR|STOP,CONSULT_MD|Accepted|0'],
    [{A:'ceftriaxone 1 g od น้อยกว่าขนาดที่แนะนำสำหรับ meningitis',P:'เสนอเพิ่มเป็น 2 g q12h แพทย์ปรับเพิ่มแล้ว'},'Ceftriaxone|SUBDOSE|DOSE_ADJ|Accepted|0'],
    [{A:'ผู้ป่วยลืมกินยา warfarin บ่อย',P:'ให้คำแนะนำ จัดกล่องยา ญาติช่วยดูแล'},'Warfarin|ADHERENCE|COUNSEL||0'],
    [{A:'clarithromycin ใช้คู่กับ simvastatin เสี่ยง rhabdomyolysis',P:'แนะนำหยุด simvastatin ระหว่างได้ยาปฏิชีวนะ แพทย์ทำตามคำแนะนำ'},'Clarithromycin|DDI|STOP|Accepted|0'],
    [{A:'metoclopramide ในผู้ป่วยพาร์กินสันไม่เหมาะสม',P:'แนะนำเปลี่ยนเป็น domperidone หมอเปลี่ยนให้'},'Metoclopramide|SELECTION|SWITCH|Accepted|0'],
    [{A:'ใช้ digoxin ยังไม่มีผล K และ Cr',P:'ขอส่งตรวจ K Cr แพทย์สั่งเจาะพรุ่งนี้'},'Digoxin|MONITOR|LAB|Accepted|0'],
    [{A:'ฉีด ceftriaxone ผสมกับ calcium gluconate ในสายเดียวกัน',P:'แจ้งพยาบาลแยกสาย flush ก่อนให้ยา'},'Ceftriaxone|DDI|NURSE||0'],
    [{A:'ยา metformin เดิมที่บ้าน แพทย์ไม่ได้สั่งต่อ',P:'แจ้งแพทย์ แพทย์ให้งดไว้ก่อนเนื่องจาก AKI'},'Metformin|OMISSION|STOP,CONSULT_MD||0'],
    [{A:'พบ prednisolone จ่ายเกินจำนวน 10 เม็ด',P:'ตามผู้ป่วยกลับมาแก้ไข รายงานอุบัติการณ์'},'Prednisolone|MEDERROR|ME_REPORT||0'],
    [{A:'diazepam ในผู้สูงอายุ เสี่ยงหกล้ม ไม่เหมาะสม',P:'เสนอหยุดยา แพทย์ขอใช้ต่อ ระดับ 2'},'Diazepam|SELECTION|STOP|Rejected|2'],
  ]) {
    const x = readSoapNote({ subjective: n.S ?? "", objective: n.O ?? "", assessment: n.A ?? "", plan: n.P ?? "" }, { drugs: more, wards: [] });
    const [d, p, i, o, v] = want.split("|");
    check(`soap: ${n.A}`, (x.drugs[0] ?? "").startsWith(d) && x.drpKeys.join() === p && i.split(",").filter(Boolean).every((k) => x.intKeys.includes(k)) && x.outcomeStatus === o && (x.severityLevel || 0) === Number(v), `${x.drugs}|${x.drpKeys}|${x.intKeys}|${x.outcomeStatus}|${x.severityLevel || 0} ≠ ${want}`);
    check(`no typo: ${n.A}`, !soapTypos({ subjective: n.S, objective: n.O, assessment: n.A, plan: n.P }, { drugs: more }).length, JSON.stringify(soapTypos({ subjective: n.S, objective: n.O, assessment: n.A, plan: n.P }, { drugs: more }).map((y) => y.msg)));
  }
  const v = R("INR เดิม 2.1", "INR 5.8 SCr 2.1", "INR สูง", "target INR 2-3").clinicalValues;
  check("soap: แล็บจาก O ก่อน ไม่ใช้ค่าเป้าหมาย", v.includes("INR 5.8") && v.filter((x) => /^INR/.test(x)).length === 1, v.join());
  check("soap: แนวโน้มใช้ค่าล่าสุด", R("", "INR 1.8 → 5.6", "", "").clinicalValues.join() === "INR 5.6");
  check("soap: 5,8 ไม่เติมเลขครึ่งเดียว", !R("", "INR 5,8", "", "").clinicalValues.length);
  const w = R("หญิง 72 ปี BW 50 kg", "INR 5 SCr 1.8", "warfarin ขนาดสูงเกินไป", "ลดขนาดยา");
  check("soap: warfarin ไม่ถูกเดาว่าต้องปรับตามไต", !w.intKeys.includes("DOSE_CALC") && w.crclCalc === 22, w.intKeys.join());

  // ── คำพิมพ์ผิด: ต้องจับได้ + แก้เป็นคำที่ถูก ──
  const T = (t, f = "assessment") => soapTypos({ [f]: t }, { drugs });
  for (const [t, word, fix] of [["เสนอลดขนดยา", "ลดขนด", "ลดขนาด"], ["แพทย์ยอมรบ", "ยอมรบ", "ยอมรับ"], ["ติดตมอาการ", "ติดตม", "ติดตาม"], ["เปลียนยา", "เปลียนยา", "เปลี่ยนยา"], ["ผืนคันทั้งตัว", "ผืนคัน", "ผื่นคัน"], ["ได้วาฟาริน", "วาฟาริน", "วาร์ฟาริน"],
    ["SCr 1..5", "1..5", "1.5"], ["INR 2,5", "2,5", "2.5"], ["enoxaparin 60 mgg", "mgg", "mg"], ["dilantn", "dilantn", "Dilantin"], ["amlodipin 5 mg", "amlodipin", "Amlodipine"]]) {
    const x = T(t).find((y) => y.word === word); check(`typo: ${t}`, x?.suggest === fix, JSON.stringify(T(t).map((y) => [y.word, y.suggest])));
  }
  for (const t of ["เเพทย์", "BP 80/120", "Hb 98", "BT 73", "digoxin 0.25 g od", "warfarin 5 g od", "ลดขนาดจาก 500 mg เป็น 1 g", "meropenem 1 g q88h"]) check(`typo: ${t}`, T(t).length === 1, JSON.stringify(T(t).map((y) => y.msg)));
  for (const t of ["Plt 45,000", "BP 180/100", "cefepime 1 g q12h", "loop diuretic", "เพิ่มยาอื่น อาหาร ผู้ช่วยพยาบาล", "ความทันสมัย", "ห้ามให้ยาร่วมกัน", "ปฏิบัติตามคำแนะนำ", "digoxin 0.25 mg od", "digoxin 250 mcg", "ลดจาก 1 g q8h เป็น 1 g q12h", "vancomycin 1,000 mg q12h", "target INR 2-3", "paracetamol 15 mg/kg/dose", "ระดับยาในเลือด ระดับน้ำตาล ระดับชาติ"]) check(`no typo: ${t}`, !T(t).length, JSON.stringify(T(t).map((y) => y.msg)));
  const c1 = soapTypos({ objective: "INR 4.8", assessment: "INR 3.8 สูง" }, { drugs }), c2 = soapTypos({ objective: "INR 4.8", assessment: "INR เดิม 2.1 สูงขึ้น" }, { drugs });
  check("typo: O กับ A ไม่ตรงกัน", c1.some((x) => x.kind === "cross" && x.letter === "A"), JSON.stringify(c1)); check("no typo: A อ้างค่าเดิม", !c2.length, JSON.stringify(c2));
  const src = { assessment: "warfrin เเพทย์", plan: "ลดขนดยา 5 mgg แพทย์ยอมรบ" }, fx = applyAllFixes(src, soapTypos(src, { drugs }));
  check("typo: แก้พร้อมกันเฉพาะคำทั่วไป", fx.soap.plan === "ลดขนาดยา 5 mg แพทย์ยอมรับ" && fx.soap.assessment === "warfrin แพทย์", JSON.stringify(fx));
  const tc = typoContext(src.plan, soapTypos(src, { drugs }).find((x) => x.word === "mgg")); check("typo: บอกตำแหน่งในประโยค", tc.hit === "mgg" && tc.pre.endsWith("5 ") && tc.post.startsWith(" แพทย์"), JSON.stringify(tc));

  // ── ฟอร์มไม่ตรง SOAP ──
  const cf = soapConflicts(R("ชาย 72 ปี BW 60 kg", "INR 5.8", "warfarin ขนาดสูงเกินไป", ""), { drugs: ["Warfarin"], values: "INR 4.8", age: 72, weight: 65, drpCategories: [], interventions: [] }, { assessment: "warfarin" });
  check("conflict: ค่าแล็บ + น้ำหนัก (อายุตรงกันไม่เตือน)", cf.map((x) => x.key.split(":")[0]).join() === "val,wt", JSON.stringify(cf));

  // ── HOSxP: ตัวเลข/หน่วยต้องไม่หาย ──
  check("hosxp: อักขระพิเศษ", toHosxpText("50 μg 50 µg ½ tab 1½ tab 1.73m² ↑K 38℃ ≥5") === "50 ug 50 ug 1/2 tab 1 1/2 tab 1.73m2 เพิ่มK 38 องศา C >=5", toHosxpText("50 μg 50 µg ½ tab 1½ tab 1.73m² ↑K 38℃ ≥5"));
  const hx = composeSoapNote({ an: "6990555", ward: "ICU", serviceDate: "2026-12-22", subjective: "AN 6990555 ICU ปวดท้อง", objective: "90/60 mmHg", plan: "12.5 mg od\nย้ายออกจาก ICU" });
  check("hosxp: 12.5 mg · 90/60 · ICU ครบ", /S: ปวดท้อง/.test(hx) && /O: 90\/60 mmHg/.test(hx) && /P:\n12\.5 mg od\nย้ายออกจาก ICU/.test(hx), hx);
}

// ── SOAP → ทุกช่องของทุกแบบฟอร์ม (13 แบบ): เคสที่ตรวจทานแล้วใน scripts/soap-form-cases.json ใช้บัญชียาจริงของ รพ. ──
{
  const { readFileSync } = await import("node:fs");
  const rd = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  const drugs = [...rd("../js/formulary.js").matchAll(/\{"n": .*?\}/g)].map((m) => JSON.parse(m[0])).map((d) => ({ name: d.n, info: d.i ?? "" }));
  // ในแอปจริง รายการยาในหน้าตั้งค่ามาก่อนบัญชียา รพ. (drugCatalog) → ผลอ่านต้องไม่ขึ้นกับลำดับ
  const { DEFAULT_MASTER_DATA } = await import("../js/constants.js");
  const byName = new Map(drugs.map((d) => [d.name.toLowerCase(), d])), first = new Set(DEFAULT_MASTER_DATA.drugs.map((d) => d.name.toLowerCase()));
  const appDrugs = [...DEFAULT_MASTER_DATA.drugs.map((d) => ({ name: d.name, info: byName.get(d.name.toLowerCase())?.info ?? "" })), ...drugs.filter((d) => !first.has(d.name.toLowerCase()))];
  const wards = ["อายุรกรรมชาย", "อายุรกรรมหญิง", "ICU"];
  for (const [form, n, want] of JSON.parse(rd("./soap-form-cases.json"))) {
    const s = { subjective: n.S ?? "", objective: n.O ?? "", assessment: n.A ?? "", plan: n.P ?? "" }, r = readSoapNote(s, { drugs: appDrugs, wards });
    const det = detailsFromSoap(s, r, { findDrugs: (t) => parseSmartEntry(t, { drugs: appDrugs, wards }).drugs, mentions: (t) => drugMentions(t, appDrugs), drug: r.drugs[0] })[form] ?? {};
    const got = JSON.stringify({ drugs: r.drugs, drp: r.drpKeys.join(), out: r.outcomeStatus, ...det }), exp = JSON.stringify({ drugs: r.drugs, drp: r.drpKeys.join(), out: r.outcomeStatus, ...det, ...want });
    check(`form (รายการยาแบบในแอป) ${form}: ${n.A}`, got === exp, `${got} ≠ ${exp}`);
  }
  for (const list of [drugs, appDrugs, [...drugs].reverse()]) {
    const bad = ["Salbutamol", "Salbutamol nebule", "Omeprazole", "Metformin", "Amoxicillin", "Aspirin"].filter((x) => parseSmartEntry(`${x.toLowerCase()} ขนาดสูงเกินไป`, { drugs: list }).drugs.join() !== x);
    check("ชื่อยาตรงทั้งคำ ไม่ขึ้นกับลำดับรายการยา", !bad.length, bad.join(", "));
  }
  // โน้ตกับดัก (ปฏิเสธ/อดีต/เงื่อนไข/หลายยา): [A, P, "ยา|DRP|ผล|ระดับ", O?] · "*" = ไม่ตรวจ · ว่าง = ต้องไม่เติม
  for (const [a, p, want, o = ""] of JSON.parse(rd("./soap-trap-cases.json"))) for (const list of [drugs, appDrugs]) {
    const g = readSoapNote({ subjective: "", objective: o, assessment: a, plan: p }, { drugs: list, wards }), [d, k, out, sv] = want.split("|"), n = (g.drugs[0] ?? "").toLowerCase();
    const ok = (d === "*" || (d ? n.startsWith(d.toLowerCase()) : !n)) && (k === "*" || g.drpKeys.join() === k) && (out === "*" || g.outcomeStatus === out) && (g.severityLevel || 0) === Number(sv);
    check(`กับดัก: ${a} / ${p}`, ok, `${g.drugs}|${g.drpKeys}|${g.outcomeStatus}|${g.severityLevel || 0} ≠ ${want}`);
  }
  // ชื่อการค้า/สะกดแบบอื่น → ยาในบัญชี และตัวตรวจคำผิดต้องไม่ทัก
  for (const [t, d] of Object.entries({ cotrimoxazole: "Co-trimoxazole", rocephin: "Ceftriaxone", fortum: "Ceftazidime", meronem: "Meropenem", plavix: "Clopidogrel", orfarin: "Warfarin", losec: "Omeprazole", dilantin: "Phenytoin", depakine: "Sodium valproate", tegretol: "Carbamazepine", haldol: "Haloperidol", plasil: "Metoclopramide", glucophage: "Metformin", norvasc: "Amlodipine", lanoxin: "Digoxin", brufen: "Ibuprofen", voltaren: "Diclofenac", dexa: "Dexamethasone", cloxa: "Cloxacillin", cefalexin: "Cephalexin" }))
    for (const list of [drugs, appDrugs]) { const g = parseSmartEntry(`ได้ ${t} ขนาดสูงเกินไป`, { drugs: list }).drugs.join(), w = soapTypos({ assessment: `ได้ ${t}` }, { drugs: list }); check(`ชื่อเรียกยา: ${t}`, g === d && !w.length, `${g} · เตือน ${w.length}`); }
  // ชื่อที่เป็นได้หลายยา: ไม่เดา แต่บอกตัวเลือก · มีคำบอกชัดแล้วเลือกให้
  for (const list of [drugs, appDrugs]) for (const [t, d, warn] of [
    ["ถูกงูกัด ได้ antivenom ขนาดสูงเกินไป", "", "antivenom"], ["antivenom cobra ขนาดสูงเกินไป", "Antivenom Cobra (งูเห่า)", ""], ["ได้ penicillin ขนาดต่ำเกินไป", "", "penicillin"],
    ["penicillin G ขนาดต่ำเกินไป", "Penicillin G sodium", ""], ["penicillin V ขนาดต่ำเกินไป", "Penicillin V", ""], ["แพ้ penicillin แต่ได้รับ amoxicillin", "Amoxicillin", ""], ["isosorbide ขนาดสูงเกินไป", "", "isosorbide"],
    ["isosorbide mono ขนาดสูงเกินไป", "Isosorbide mononitrate", ""], ["ventolin พ่นไม่ถูกวิธี", "Salbutamol", ""], ["ventolin พ่นฝอย ขนาดสูงเกินไป", "Salbutamol nebule", ""], ["salbutamol NB ขนาดสูงเกินไป", "Salbutamol nebule", ""]]) {
    const sp = { subjective: "", objective: "", assessment: t, plan: "" }, g = readSoapNote(sp, { drugs: list }), w = soapConflicts(g, { drugs: g.drugs }, sp).filter((x) => /^vague:/.test(x.key)).map((x) => x.key.slice(6)).join();
    check(`ชื่อยาไม่ชัด: ${t}`, g.drugs.join() === d && w === warn, `${g.drugs.join()} [${w}] ≠ ${d} [${warn}]`);
  }
  const read = (n) => { const s = { subjective: n.S ?? "", objective: n.O ?? "", assessment: n.A ?? "", plan: n.P ?? "" }; return { s, r: readSoapNote(s, { drugs, wards }) }; };
  const norm = (v) => JSON.stringify(v);
  for (const [form, n, want] of JSON.parse(rd("./soap-form-cases.json"))) {
    const { s, r } = read(n);
    const det = detailsFromSoap(s, r, { findDrugs: (t) => parseSmartEntry(t, { drugs, wards }).drugs, mentions: (t) => drugMentions(t, drugs), drug: r.drugs[0] })[form] ?? {};
    const got = { drugs: r.drugs, drp: r.drpKeys.join(), out: r.outcomeStatus, ...det };
    for (const k of new Set([...Object.keys(want), ...Object.keys(got)])) check(`form ${form}.${k}: ${n.A}`, norm(got[k]) === norm(want[k]), `${norm(got[k])} ≠ ${norm(want[k])}`);
  }
  // คำตอบแพทย์: เทียบขนาด/ยาที่เสนอกับที่แพทย์สั่งจริง · ยังไม่ตอบ = ว่าง (ห้ามเดาว่ายอมรับ)
  for (const [plan, out] of [["แจ้งแพทย์ปรับขนาดเป็น 1 g q24h", ""], ["แพทย์เวรพิจารณาปรับขนาด", ""], ["ถ้าแพทย์เห็นด้วยจะปรับเป็น 1 g od", ""], ["เสนอลดเป็น 1 g od ติดต่อแพทย์ไม่ได้", ""], ["เสนอ 1 g od แพทย์เพิ่มเติมว่าผู้ป่วยมีไข้", ""], ["แจ้งแพทย์แล้ว รอคำตอบ", "Pending"],
    ["เสนอ 1 g od แพทย์สั่ง 1 g od", "Accepted"], ["เสนอ 1000 mg od แพทย์ให้ 1 g od", "Accepted"], ["เสนอ 1 g q24h แพทย์ปรับเป็น 1 g od", "Accepted"], ["แจ้งแพทย์ แพทย์ลดขนาดยา", "Accepted"], ["เสนอ 1 g od แพทย์สั่ง 2 g od", "Modified"], ["เสนอ 1 g od แพทย์ลดเหลือ 1 g q12h", "Modified"], ["เสนอเปลี่ยนเป็น cefotaxime แพทย์เปลี่ยนเป็น meropenem", "Modified"],
    ["เสนอเปลี่ยนเป็น cefotaxime แพทย์เปลี่ยนเป็น cefotaxime", "Accepted"], ["เสนอหยุดยา แพทย์ให้ยาต่อ", "Rejected"], ["เสนอหยุดยา แพทย์สั่งต่ออีก 3 วัน", "Rejected"], ["เสนอ 1 g od แพทย์ไม่ปรับ", "Rejected"]]) {
    const g = readSoapNote({ subjective: "", objective: "", assessment: "ceftriaxone 2 g q12h ขนาดสูงเกินไป", plan }, { drugs }).outcomeStatus; check(`คำตอบแพทย์: ${plan}`, g === out, `${g} ≠ ${out}`);
  }
  // การจัดการ: "เสนอ <ขนาด>" = เสนอปรับขนาดยา
  for (const [plan, key] of [["เสนอ 1 g q24h แพทย์เห็นด้วย", "DOSE_ADJ"], ["แนะนำ 500 mg bid", "DOSE_ADJ"]]) { const g = readSoapNote({ subjective: "", objective: "", assessment: "ceftriaxone 2 g q12h ขนาดสูงเกินไป", plan }, { drugs }).intKeys; check(`การจัดการ: ${plan}`, g.includes(key), g.join()); }
  // ข้อเสนอถึงแพทย์ ไม่ใช่คำตอบของแพทย์
  for (const [t, o] of [["เสนอแพทย์ปรับให้เหมาะกับไต", ""], ["แจ้งแพทย์สั่งยาให้ผู้ป่วย", ""], ["ขอให้แพทย์หยุดยาให้", ""], ["แจ้งแพทย์ แพทย์สั่งยาต่อให้แล้ว", "Accepted"], ["แพทย์รับทราบ หยุดยาแล้ว", "Accepted"], ["แพทย์สั่งให้คงเดิม", "Rejected"]]) {
    const g = parseSmartEntry(t, { drugs }).outcomeStatus; check(`reply: ${t}`, g === o, `${g} ≠ ${o}`);
  }
  check("ความรุนแรงนอกช่วง 1–3 → เตือน", soapConflicts({}, {}, { assessment: "ความรุนแรงระดับ 4" }).some((x) => /ระดับ 1–3/.test(x.msg)) && !soapConflicts({}, {}, { assessment: "ความรุนแรงระดับ 3" }).length);
  const dl = { drugName: "Warfarin", drpCategories: [DRP.OVERDOSE], outcomeStatus: "Accepted", severityLevel: 1 };
  check("hosxp: ค่าเริ่มต้นที่ไม่มีใครระบุ ไม่ใส่ในข้อความ", !/ผลการตอบรับ|- ความรุนแรง/.test(composeSoapNote({ assessment: "x" }, [dl], { omit: { outcome: true, severity: true } })) && /ผลการตอบรับ: ยอมรับ/.test(composeSoapNote({ assessment: "x" }, [dl])));
  // ทุกชื่อในบัญชียา รพ. พิมพ์ชื่อ (ไม่ต้องใส่รูปแบบ/ความแรง) แล้วต้องอ่านเจอ · ที่กำกวมจริงไม่เดา: dextrose, sodium chloride, urea, insulin aspart (มีหลายชนิด/เป็นค่าแล็บ)
  {
    const { drugs: all } = { drugs: [...rd("../js/formulary.js").matchAll(/\{"n": .*?\}/g)].map((m) => JSON.parse(m[0])).map((d) => ({ name: d.n, info: d.i ?? "" })) };
    const miss = [...new Set(all.map((d) => d.name))].map((n) => [n, n.replace(/\s*\(.*?\)/g, "").replace(/\s+(inj|tab|cap|syr|susp|cream|oint|drops?)\.?$/i, "").replace(/\s+\d.*$/, "").toLowerCase()])
      .filter(([, t]) => !/^(dextrose|sodium chloride|urea|insulin aspart|betamethasone|covid-19 vaccine)$/.test(t) && !parseSmartEntry(`${t} ขนาดสูงเกินไป`, { drugs: all }).drugs.some((x) => x.toLowerCase().startsWith(t.slice(0, 5))));
    check("ชื่อยาทุกตัวในบัญชียาอ่านเจอ", !miss.length, miss.map(([n]) => n).join(", "));
  }
  // รูปแบบยาตรงกับวิถีที่พิมพ์
  for (const [t, d] of [["potassium chloride IV push", "Potassium chloride inj."], ["elixir KCl 30 ml po", "Potassium chloride (oral)"], ["morphine 3 mg IV", "Morphine inj."], ["morphine syrup 5 ml", "Morphine (oral)"], ["furosemide 40 mg IV", "Furosemide"], ["furosemide 40 mg od", "Furosemide 40 mg tab"], ["omeprazole 40 mg po", "Omeprazole"], ["omeprazole 40 mg IV", "Omeprazole 40 mg inj"], ["RI 10 unit sc", "Insulin RI (Regular)"], ["NPH 10 unit", "Insulin NPH"], ["mixtard 20 unit", "Insulin NPH/RI 70/30 (Mixtard)"]]) {
    const g = parseSmartEntry(t, { drugs }).drugs.join(); check(`drug form: ${t}`, g === d, `${g} ≠ ${d}`);
  }
  check("ยาเดี่ยวไม่กลายเป็นยาสูตรผสม", !parseSmartEntry("amoxicillin 500 mg tid", { drugs: [{ name: "Amoxicillin/Clavulanate", info: "1 g tab" }] }).drugs.length && parseSmartEntry("piperacillin 4.5 g", { drugs }).drugs[0]?.startsWith("Piperacillin/Tazobactam") && parseSmartEntry("augmentin 1 g", { drugs }).drugs[0]?.startsWith("Amoxicillin/Clavulanate"));
  const njSoap = { assessment: "แพ้ยา ceftriaxone Naranjo 6", plan: "หยุดยา" };
  const njLog = { drugName: "Ceftriaxone", drpCategories: [DRP.ADR], drpDetails: { ADR: { kind: "แพ้ยา (Allergy)", naranjo: ["", "Y"] } } };
  const njTxt = composeSoapNote(njSoap, [njLog]);
  check("hosxp: Naranjo ที่พิมพ์เป็นหลัก", /Naranjo 6 น่าจะใช่/.test(njTxt) && !/Naranjo 2/.test(njTxt) && !/Naranjo 2/.test(composeSoapNote({ assessment: "แพ้ยา" }, [njLog])), njTxt);
  // คะแนน Naranjo ใน HOSxP: เฉพาะเมื่อตอบครบ 10 ข้อ หรือพิมพ์คะแนนเอง
  const full = ["Y", "Y", "Y", "U", "N", "U", "U", "U", "N", "Y"], njOf = (naranjo, x = {}) => ({ ...njLog, drpDetails: { ADR: { kind: "แพ้ยา (Allergy)", naranjo } }, ...x });
  const five = ["Y", "Y", "Y", "", "N", "", "", "", "", ""], nine = [...full.slice(0, 9), ""], njRe = /Naranjo (?:score: )?-?\d/;
  for (const [n, a, want] of [["ตอบ 5 ข้อ", five, false], ["ตอบ 9 ข้อ", nine, false], ["ตอบครบ 10 ข้อ", full, true], ["ยังไม่ตอบ", [], false]]) {
    const s1 = composeSoapNote({ assessment: "แพ้ยา" }, [njOf(a)]), s2 = formatHosxpNote([njOf(a)]), s3 = Object.values(draftSoap(njOf(a), ["Ceftriaxone"])).flat().join("\n");
    check(`Naranjo ใน HOSxP: ${n}`, [s1, s2, s3].every((t) => njRe.test(t) === want && !/ตอบ \d+\/10/.test(t)) && (!want || /ประวัติแพ้ยา.*Naranjo 7 น่าจะใช่/.test(s2)), [s1, s2, s3].join("\n=\n"));
  }
  const same = composeSoapNote({ assessment: "แพ้ยา Naranjo 6" }, [njOf(five)]);
  check("Naranjo พิมพ์เองตรงกับที่ตอบไว้บางข้อ → ใส่คะแนนที่พิมพ์", /ประวัติแพ้ยา.*Naranjo 6 น่าจะใช่/.test(same) && !/ตอบ \d+\/10/.test(same), same);
  const oldNote = composeSoapNote({ assessment: "แพ้ยา ceftriaxone\nNaranjo 6 คะแนน = น่าจะใช่ (Probable) - ตอบ 4/10 ข้อ\nผื่นทั้งตัว", plan: "หยุดยา" }, [njOf(five)]);
  check("SOAP เก่าที่มีคะแนนไม่ครบ → ไม่ใส่คะแนน ข้อความอื่นอยู่ครบ", !/Naranjo/.test(oldNote) && /ceftriaxone\nผื่นทั้งตัว/i.test(oldNote) && naranjoInText({ assessment: "Naranjo 6 คะแนน = น่าจะใช่ (Probable) - ตอบ 4/10 ข้อ" }) === null, oldNote);
  const hist = [njOf(five, { serviceDate: "2026-12-01" }), njOf(full, { serviceDate: "2026-12-05" })];
  check("เคยตอบไม่ครบแล้วตอบครบทีหลัง → ใส่คะแนนล่าสุด", [hist, [...hist].reverse()].every((h) => adrAlerts(h)[0].partial === "" && /ประวัติแพ้ยา.*Naranjo 7 น่าจะใช่/.test(formatHosxpNote([njOf(full)], { alerts: adrAlerts(h) }))), JSON.stringify(adrAlerts(hist)));
  check("ข้อความส่งเวรยังบอกจำนวนข้อที่ตอบ", /Naranjo 6 คะแนน.*ตอบ 4\/10 ข้อ/.test(formatHandoverLogText(njOf(five))), formatHandoverLogText(njOf(five)));
  check("เตือน Naranjo ไม่ตรง", soapConflicts({}, { naranjo: { score: 2, answered: 1 } }, njSoap).some((x) => /= 6 คะแนน/.test(x.msg)) && !soapConflicts({}, { naranjo: { score: 6, answered: 5 } }, njSoap).length);
  check("KCl ไม่ระบุวิถี → บอกว่าไม่ชัด", read({ A: "KCl ขนาดสูงเกินไป" }).r.ambig.length === 1 && !read({ O: "KCl IV drip", A: "KCl ขนาดสูงเกินไป" }).r.ambig.length && read({ O: "KCl 20 mEq IV drip", A: "KCl ขนาดสูงเกินไป" }).r.drugs[0] === "Potassium chloride inj.");
  check("insulin ไม่ระบุชนิด → บอกว่าไม่ชัด", read({ A: "insulin ขนาดสูงเกินไป" }).r.vague.length === 1 && !read({ A: "insulin NPH ขนาดสูงเกินไป" }).r.vague.length);
}

/* ข้อเสนอ/เงื่อนไข/คำถาม ไม่ใช่คำตอบของแพทย์ · คะแนน Naranjo ต้องเป็นคะแนนจริง */
for (const [t, want] of [["เสนอต่อแพทย์ให้หยุดยา", ""], ["ประสานแพทย์ให้ลดขนาด", ""], ["ปรึกษาหมอให้เพิ่มขนาด", ""], ["แนะนำให้แพทย์สั่งตรวจ K", ""], ["ถ้าแพทย์ให้หยุดจะติดตามต่อ", ""],
  ["หากแพทย์สั่งเจาะให้ติดตามผล", ""], ["สอบถามแพทย์ให้หยุดหรือไม่", ""], ["ตกลงกับผู้ป่วยเรื่องเวลากินยา", ""], ["แพทย์ยังไม่ให้หยุดยา", "Rejected"], ["แพทย์ไม่ให้หยุดยา", "Rejected"],
  ["แพทย์ให้หยุดยา", "Accepted"], ["แพทย์ปรับขนาดให้แล้ว", "Accepted"], ["แจ้งแพทย์แล้ว แพทย์ให้ลดขนาด", "Accepted"], ["แจ้งแพทย์ แพทย์สั่งยาต่อให้แล้ว", "Accepted"]]) {
  const g = P(t).outcomeStatus || ""; check(`ผลตอบรับ: ${t}`, g === want, g || "(ว่าง)");
}
for (const [t, want] of [["Naranjo 10 ข้อ", null], ["Naranjo 5-8", null], ["Naranjo วันที่ 22/12", null], ["ประเมิน Naranjo 3 วันหลังหยุดยา", null], ["naranjo algorithm\n2. หยุดยา", null],
  ["Naranjo score 7 คะแนน", 7], ["Naranjo = 11", 11], ["Naranjo score: probable (6)", 6], ["Naranjo probable 6", 6]]) {
  const g = naranjoInText({ assessment: t }); check(`Naranjo: ${t}`, g === want, String(g));
}

console.log(`\n${fail ? "❌" : "✅"} SOAP parse: ผ่าน ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
