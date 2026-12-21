// ทดสอบการวิเคราะห์ SOAP Note → DRP / การจัดการ / ผลการตอบรับ / แบบฟอร์มรายละเอียด
// รัน: npm run test:soap   (ไม่ต้องใช้เบราว์เซอร์หรือ Firebase)
// เพิ่มประโยคใหม่ที่เภสัชกรเขียนจริงได้ในตารางด้านล่าง — ถ้ามีการแก้คำสำคัญแล้วประโยคเดิมอ่านไม่ได้ ทดสอบนี้จะล้ม
import { composeSoapNote } from "../js/utils.js";
import { parseSmartEntry } from "../js/smart-entry.js";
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
import { soapTypos, soapConflicts, applyTypoFix } from "../js/soap-check.js";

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

// ── ข้อความสำหรับ HOSxP: บรรทัดความรุนแรง + ไม่ขึ้น “A: -” เมื่อมีรายการต่อท้าย ──
{
  const note = composeSoapNote({ subjective: "ปวดท้อง", assessment: "", plan: "ลดขนาดยา", serviceDate: "2026-12-21", an: "6910001" },
    [{ drugName: "Enoxaparin", drpCategories: [DRP.OVERDOSE], interventions: [], severityLevel: 2 }]);
  check("hosxp: severity line", /\n- ความรุนแรง: ระดับ 2/.test(note), note);
  check("hosxp: empty A heading has no dash", /\nA:\n- ปัญหา/.test(note) && !/A: -/.test(note), note);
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
  check("tech: nebule is not a device", !one({ plan: "Ventolin nebule q6h สอนเทคนิค" }, ["Ventolin"]).length);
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

console.log(`\n${fail ? "❌" : "✅"} SOAP parse: ผ่าน ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
