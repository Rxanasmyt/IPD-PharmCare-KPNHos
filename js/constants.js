/* =====================================================================
 * js/constants.js — ค่าคงที่ทางคลินิก: แท็กความเสี่ยง, DRP, การจัดการ,
 * ผลลัพธ์, ระดับความรุนแรง, Preset, Snippet และข้อมูลมาตรฐานเริ่มต้น
 * ===================================================================== */

export const COLLECTIONS = Object.freeze({
  LOGS: "ipd_pharm_care_logs",
  USERS: "ipd_pharm_users",
  SETTINGS: "ipd_pharm_settings",
  SOAP: "ipd_pharm_soap_notes",
  AUDIT: "ipd_pharm_audit",
});
export const MASTER_DOC_ID = "master_data";

/**
 * อีเมลผู้ดูแลระบบเริ่มต้น (ตัวพิมพ์เล็กทั้งหมด)
 * ⚠️ ต้องตรงกับฟังก์ชัน initialAdminEmails() ใน firestore.rules ด้วย
 * ผู้ใช้ที่อีเมลอยู่ในรายการนี้ ล็อกอินครั้งแรกจะได้โปรไฟล์ role = "admin" อัตโนมัติ
 */
export const INITIAL_ADMIN_EMAILS = Object.freeze([
  "admin@kpnpharm.local", // = username "admin" 🔧 เปลี่ยนได้ (และแก้ใน firestore.rules ให้ตรงกัน)
]);

/**
 * ล็อกอินด้วย Username: Firebase Auth ต้องใช้รูปแบบอีเมล จึงแปลง username → username@USERNAME_EMAIL_DOMAIN
 * เช่น "somchai" → "somchai@kpnpharm.local" (ไม่ต้องเป็นอีเมลที่มีอยู่จริง)
 * ผู้ใช้ที่มีอีเมลจริงยังพิมพ์อีเมลเต็มได้ตามปกติ
 * ⚠️ ถ้าเปลี่ยนโดเมนนี้หลังมีผู้ใช้แล้ว ต้องสร้างบัญชีใน Firebase Authentication ใหม่ทั้งหมด
 */
export const USERNAME_EMAIL_DOMAIN = "kpnpharm.local";

export const HISTORY_PAGE_SIZE = 150;

export const DETECTION_SOURCES = Object.freeze([
  { value: "Proactive", label: "เภสัชกรทบทวน/เดินวอร์ดพบเอง (Proactive)", short: "Proactive" },
  { value: "Consult", label: "แพทย์/พยาบาลปรึกษา (Consult)", short: "Consult" },
  { value: "MedRec", label: "พบต่อเนื่องจาก Med Rec", short: "Med Rec" },
]);

// แท็กความเสี่ยง/บริบท (key = ค่าที่บันทึกลง Firestore)
export const RISK_TAGS = Object.freeze([
  { value: "HAD ยาเสี่ยงสูง", key: "HAD", icon: "⚠️" },
  { value: "Renal Dose ปรับตามไต", key: "RENAL", icon: "🫘" },
  { value: "AMS / ยาปฏิชีวนะ", key: "AMS", icon: "🦠" },
  { value: "Narrow Therapeutic Index", key: "NTI", icon: "🎯" },
  { value: "ผู้สูงอายุ (Geriatric)", key: "GERI", icon: "👴" },
  { value: "ตั้งครรภ์/ให้นมบุตร", key: "PREG", icon: "🤰" },
  { value: "Warfarin / ยาต้านการแข็งตัวของเลือด", key: "WARFARIN", icon: "🩸" },
  { value: "ส่งต่อ รพ.แม่ข่าย (Refer)", key: "REFER", icon: "🚑" },
  { value: "ADR / อาการไม่พึงประสงค์", key: "ADR", icon: "🩺" },
  { value: "Insulin / ยาฉีด", key: "INSULIN", icon: "💉" },
  { value: "เตรียมจำหน่าย / ส่งต่อ (Discharge)", key: "DISCHARGE", icon: "📦" },
]);
export const RISK = Object.freeze(Object.fromEntries(RISK_TAGS.map((t) => [t.key, t.value])));

export const DRP_CATEGORIES = Object.freeze([
  { value: "ขนาดยาสูงเกินไป (Overdose)", key: "OVERDOSE", short: "Overdose" },
  { value: "ขนาดยาต่ำเกินไป (Subtherapeutic dose)", key: "SUBDOSE", short: "Subtherapeutic" },
  { value: "ปฏิกิริยาระหว่างยา (Drug Interaction)", key: "DDI", short: "Drug Interaction" },
  { value: "อาการไม่พึงประสงค์ / แพ้ยา (ADR / Allergy)", key: "ADR", short: "ADR / Allergy" },
  { value: "ลืมสั่งยา / สั่งยาซ้ำซ้อน (Omission / Duplication)", key: "OMISSION", short: "Omission / Duplication" },
  { value: "วิถีการให้ยา / รูปแบบยา / ระยะเวลาไม่เหมาะสม", key: "ROUTE", short: "Route / Form / Duration" },
  { value: "ขาดยาที่จำเป็น / ไม่มีข้อบ่งใช้", key: "INDICATION", short: "Untreated / No indication" },
  { value: "เลือกยาไม่เหมาะสม / ข้อห้ามใช้ (Drug selection)", key: "SELECTION", short: "Drug selection" },
  { value: "ขาดการติดตามผลการรักษา / ระดับยา (Monitoring / TDM)", key: "MONITOR", short: "Monitoring / TDM" },
  { value: "ผู้ป่วยไม่ใช้ยาตามสั่ง / ใช้ยาไม่ถูกวิธี (Adherence)", key: "ADHERENCE", short: "Adherence" },
]);
export const DRP = Object.freeze(Object.fromEntries(DRP_CATEGORIES.map((t) => [t.key, t.value])));

/* =====================================================================
 * แบบฟอร์มรายละเอียดตามประเภท DRP (บันทึกใน drpDetails[key])
 *  field.type: text | seg (เลือก 1) | chips (เลือกหลายข้อ) | naranjo
 *  ทุกช่องไม่บังคับ — ช่วยให้บันทึกเป็นโครงสร้างเดียวกันทั้งฝ่าย
 * ===================================================================== */
/** Naranjo ADR Probability Scale — คะแนน [ใช่, ไม่ใช่, ไม่ทราบ] */
export const NARANJO_QUESTIONS = Object.freeze([
  { q: "เคยมีรายงานหรือข้อสรุปเกี่ยวกับอาการไม่พึงประสงค์ชนิดนี้มาก่อนหรือไม่", s: [1, 0, 0] },
  { q: "อาการไม่พึงประสงค์เกิดขึ้นภายหลังได้รับยาที่สงสัยหรือไม่", s: [2, -1, 0] },
  { q: "อาการดีขึ้นเมื่อหยุดยา หรือเมื่อได้รับยาต้านพิษที่จำเพาะหรือไม่", s: [1, 0, 0] },
  { q: "อาการเกิดขึ้นอีกเมื่อได้รับยาซ้ำหรือไม่", s: [2, -1, 0] },
  { q: "มีสาเหตุอื่น (นอกจากยา) ที่ทำให้เกิดอาการนี้ได้หรือไม่", s: [-1, 2, 0] },
  { q: "อาการเกิดขึ้นอีกเมื่อได้รับยาหลอก (placebo) หรือไม่", s: [-1, 1, 0] },
  { q: "ตรวจพบยาในเลือด (หรือสารน้ำอื่น) ในระดับที่เป็นพิษหรือไม่", s: [1, 0, 0] },
  { q: "อาการรุนแรงขึ้นเมื่อเพิ่มขนาดยา หรือลดลงเมื่อลดขนาดยาหรือไม่", s: [1, 0, 0] },
  { q: "ผู้ป่วยเคยมีอาการคล้ายกันเมื่อได้รับยานี้หรือยาที่คล้ายกันมาก่อนหรือไม่", s: [1, 0, 0] },
  { q: "มีหลักฐานยืนยันที่เป็นรูปธรรม (objective evidence) หรือไม่", s: [1, 0, 0] },
]);
/** คำตอบ Naranjo ที่บันทึก: Y = ใช่, N = ไม่ใช่, U = ไม่ทราบ, "" = ยังไม่ตอบ */
export const NARANJO_ANSWERS = Object.freeze([
  { value: "Y", label: "ใช่" },
  { value: "N", label: "ไม่ใช่" },
  { value: "U", label: "ไม่ทราบ" },
]);
/** แปลงคะแนนเป็นระดับความน่าจะเป็น */
export function naranjoLevel(score) {
  if (score >= 9) return { th: "ใช่แน่นอน", en: "Definite", tone: "sev3" };
  if (score >= 5) return { th: "น่าจะใช่", en: "Probable", tone: "sev2" };
  if (score >= 1) return { th: "อาจจะใช่", en: "Possible", tone: "pending" };
  return { th: "ไม่น่าใช่", en: "Doubtful", tone: "sev1" };
}
/** คำนวณคะแนนจากคำตอบ (คำตอบว่าง = 0) → { score, answered } */
export function naranjoScore(answers) {
  const list = Array.isArray(answers) ? answers : [];
  let score = 0, answered = 0;
  NARANJO_QUESTIONS.forEach((item, i) => {
    const a = list[i];
    const idx = a === "Y" ? 0 : a === "N" ? 1 : a === "U" ? 2 : -1;
    if (idx >= 0) { score += item.s[idx]; answered++; }
  });
  return { score, answered };
}

const DOSE_CAUSES = ["ไม่ได้ปรับตามการทำงานของไต", "ไม่ได้ปรับตามการทำงานของตับ", "ไม่เหมาะกับน้ำหนัก/อายุ", "ระดับยาในเลือดไม่อยู่ในช่วงเป้าหมาย", "คำนวณ/คัดลอกคำสั่งผิด", "อื่น ๆ"];
export const DRP_DETAIL_FORMS = Object.freeze({
  OVERDOSE: {
    title: "รายละเอียดขนาดยาสูงเกินไป",
    fields: [
      { id: "ordered", type: "text", label: "ขนาดยาที่สั่ง", placeholder: "เช่น 1 g IV q8h", max: 120 },
      { id: "recommended", type: "text", label: "ขนาดยาที่แนะนำ", placeholder: "เช่น 1 g IV q12h", max: 120 },
      { id: "basis", type: "text", label: "ค่าที่ใช้ประเมิน", placeholder: "เช่น CrCl 25 mL/min, BW 50 kg, Vanco trough 25", max: 120 },
      { id: "causes", type: "chips", label: "สาเหตุ", options: DOSE_CAUSES },
    ],
  },
  SUBDOSE: {
    title: "รายละเอียดขนาดยาต่ำเกินไป",
    fields: [
      { id: "ordered", type: "text", label: "ขนาดยาที่สั่ง", placeholder: "เช่น 500 mg PO bid", max: 120 },
      { id: "recommended", type: "text", label: "ขนาดยาที่แนะนำ", placeholder: "เช่น 1 g PO bid", max: 120 },
      { id: "basis", type: "text", label: "ค่าที่ใช้ประเมิน", placeholder: "เช่น CrCl 25 mL/min, BW 50 kg, Vanco trough 25", max: 120 },
      { id: "causes", type: "chips", label: "สาเหตุ", options: DOSE_CAUSES },
    ],
  },
  DDI: {
    title: "รายละเอียดปฏิกิริยาระหว่างยา",
    fields: [
      { id: "pairDrug", type: "text", label: "ยาที่เกิดปฏิกิริยาด้วย", placeholder: "เช่น Co-trimoxazole", max: 120, drugList: true },
      { id: "level", type: "seg", label: "ระดับความรุนแรงของ DDI", options: ["Contraindicated", "Major", "Moderate", "Minor"] },
      { id: "effect", type: "text", label: "ผลที่อาจเกิด / กลไก", placeholder: "เช่น เพิ่ม INR เสี่ยงเลือดออก", max: 200 },
      { id: "management", type: "chips", label: "แนวทางที่เสนอ", options: ["หยุด/เปลี่ยนยา", "ปรับขนาดยา", "เว้นระยะเวลาการให้ยา", "ติดตามอาการ/ค่าแล็บ"] },
    ],
  },
  ADR: {
    title: "รายละเอียด ADR / แพ้ยา + Naranjo",
    fields: [
      { id: "kind", type: "seg", label: "ประเภท", options: ["แพ้ยา (Allergy)", "อาการไม่พึงประสงค์ (ADR)"] },
      { id: "reaction", type: "text", label: "อาการที่พบ", placeholder: "เช่น ผื่นแดงคันทั่วตัว (MP rash)", max: 200 },
      { id: "onset", type: "text", label: "ระยะเวลาหลังได้รับยา", placeholder: "เช่น 2 ชั่วโมง / 3 วัน", max: 60 },
      { id: "seriousness", type: "seg", label: "ความรุนแรง", options: ["ไม่รุนแรง", "ปานกลาง", "รุนแรง (Serious)"] },
      { id: "naranjo", type: "naranjo", label: "Naranjo's Algorithm" },
      { id: "actions", type: "chips", label: "การดำเนินการ", options: ["หยุดยาที่สงสัย", "ให้ยารักษาอาการ", "ออกบัตรแพ้ยา", "บันทึกประวัติแพ้ยาในระบบ รพ.", "รายงาน ADR (HPVC)"] },
      { id: "alternative", type: "text", label: "ยาที่แนะนำให้ใช้แทน", placeholder: "เช่น Clindamycin", max: 120, drugList: true },
      { id: "adrOutcome", type: "seg", label: "ผลของ ADR", options: ["หายเป็นปกติ", "ดีขึ้น", "ยังมีอาการ", "ยังไม่ทราบ"] },
    ],
  },
  OMISSION: {
    title: "รายละเอียดลืมสั่งยา / สั่งยาซ้ำซ้อน",
    fields: [
      { id: "kind", type: "seg", label: "ประเภท", options: ["ลืมสั่งยาเดิม (Omission)", "สั่งยาซ้ำซ้อน (Duplication)"] },
      { id: "relatedDrug", type: "text", label: "ยาที่ขาด / ยาที่ซ้ำซ้อน", placeholder: "เช่น Amlodipine 5 mg (ยาเดิม)", max: 200, drugList: true },
      { id: "recommended", type: "text", label: "ข้อเสนอแนะ", placeholder: "เช่น สั่ง Amlodipine 5 mg OD ต่อ / หยุด Omeprazole ที่ซ้ำ", max: 200 },
    ],
  },
  ROUTE: {
    title: "รายละเอียดวิถีให้ยา / รูปแบบ / ระยะเวลา",
    fields: [
      { id: "issues", type: "chips", label: "ประเด็น", options: ["วิถีการให้ยา", "รูปแบบยา", "ความถี่/เวลาให้ยา", "ระยะเวลาการให้ยา", "เปลี่ยน IV → PO", "วิธีผสม/อัตราเร็วการให้ยา", "บดยา/ให้ทางสายยาง (NG)"] },
      { id: "current", type: "text", label: "ปัจจุบัน", placeholder: "เช่น Ceftriaxone IV วันที่ 8", max: 200 },
      { id: "recommended", type: "text", label: "ข้อเสนอแนะ", placeholder: "เช่น หยุดยา / เปลี่ยนเป็น Cefixime PO", max: 200 },
    ],
  },
  INDICATION: {
    title: "รายละเอียดข้อบ่งใช้",
    fields: [
      { id: "kind", type: "seg", label: "ประเภท", options: ["ขาดยาที่จำเป็น (Untreated)", "ยาไม่มีข้อบ่งใช้ (No indication)"] },
      { id: "condition", type: "text", label: "ภาวะ / ข้อบ่งใช้", placeholder: "เช่น ป้องกัน VTE, AF", max: 200 },
      { id: "recommended", type: "text", label: "ข้อเสนอแนะ", placeholder: "เช่น เริ่ม Enoxaparin 40 mg SC OD", max: 200 },
    ],
  },
  SELECTION: {
    title: "รายละเอียดการเลือกยาไม่เหมาะสม",
    fields: [
      { id: "reasons", type: "chips", label: "เหตุผล", options: ["ข้อห้ามใช้กับโรค/ภาวะของผู้ป่วย (Drug-disease)", "ยาไม่ครอบคลุมเชื้อ / ไม่ตรงผลเพาะเชื้อ", "เชื้อดื้อยา / ควรลดระดับยา (De-escalation)", "มียาที่ได้ผลหรือปลอดภัยกว่า", "ไม่เหมาะในหญิงตั้งครรภ์/ให้นมบุตร", "ไม่เหมาะกับผู้สูงอายุ (Beers criteria)", "อื่น ๆ"] },
      { id: "evidence", type: "text", label: "ข้อมูลประกอบ", placeholder: "เช่น H/C: E. coli ESBL, eGFR 20", max: 200 },
      { id: "recommended", type: "text", label: "ยาที่แนะนำ", placeholder: "เช่น Meropenem 1 g IV q12h", max: 120, drugList: true },
    ],
  },
  MONITOR: {
    title: "รายละเอียดการติดตามผลการรักษา / TDM",
    fields: [
      { id: "items", type: "chips", label: "สิ่งที่ต้องติดตาม", options: ["ระดับยาในเลือด (TDM)", "INR / การแข็งตัวของเลือด", "การทำงานของไต (SCr/eGFR)", "การทำงานของตับ", "เกลือแร่ (K/Na/Mg)", "ระดับน้ำตาลในเลือด", "CBC", "ผลเพาะเชื้อ", "สัญญาณชีพ/อาการทางคลินิก"] },
      { id: "detail", type: "text", label: "รายละเอียดที่แนะนำ", placeholder: "เช่น เจาะ Vanco trough ก่อนเข็มที่ 4", max: 200 },
      { id: "result", type: "text", label: "ผลที่ได้ / แผนต่อไป", placeholder: "เช่น trough 18 mcg/mL → คงขนาดเดิม", max: 200 },
    ],
  },
  ADHERENCE: {
    title: "รายละเอียดการใช้ยาของผู้ป่วย",
    fields: [
      { id: "causes", type: "chips", label: "ปัญหาที่พบ", options: ["ไม่ได้ใช้ยาเดิมก่อนมา รพ.", "ใช้ยาไม่ตรงขนาด/เวลา", "เทคนิคการใช้ยาไม่ถูกต้อง (พ่น/ฉีด/อม)", "ไม่เข้าใจวิธีใช้ยา", "หยุดยาเองเพราะอาการข้างเคียง", "ปัญหาค่าใช้จ่าย/การเข้าถึงยา", "ผู้ดูแลจัดยาไม่ถูกต้อง"] },
      { id: "relatedDrug", type: "text", label: "ยาที่เกี่ยวข้อง", placeholder: "เช่น Seretide Accuhaler", max: 200, drugList: true },
      { id: "plan", type: "chips", label: "การแก้ไข", options: ["สอนวิธีใช้ยา + ให้สาธิตกลับ", "ทำฉลาก/ตารางการใช้ยา", "ปรับแบบแผนการใช้ยาให้ง่ายขึ้น", "ให้ความรู้ญาติ/ผู้ดูแล", "ส่งต่อติดตามที่บ้าน/รพ.สต."] },
    ],
  },
});

export const INTERVENTIONS = Object.freeze([
  { value: "ปรึกษาแพทย์ปรับเปลี่ยนคำสั่งยา", key: "CONSULT_MD", short: "ปรึกษาแพทย์" },
  { value: "คำนวณปรับขนาดยาตามค่าไต/ตับ (CrCl/eGFR)", key: "DOSE_CALC", short: "ปรับขนาดตามไต/ตับ" },
  { value: "ประสานพยาบาลเรื่องวิธีบริหารยา/เวลาให้ยา", key: "NURSE", short: "ประสานพยาบาล" },
  { value: "ประเมิน ADR / Naranjo Algorithm", key: "NARANJO", short: "ประเมิน ADR" },
  { value: "ให้คำปรึกษา/สอนเทคนิคการใช้ยาผู้ป่วย", key: "COUNSEL", short: "ให้คำปรึกษาผู้ป่วย" },
  { value: "เสนอหยุดยา", key: "STOP", short: "หยุดยา" },
  { value: "เสนอเริ่มยา / เพิ่มยา", key: "START", short: "เริ่ม/เพิ่มยา" },
  { value: "เสนอเปลี่ยนยา", key: "SWITCH", short: "เปลี่ยนยา" },
  { value: "เสนอปรับขนาดยา / ความถี่", key: "DOSE_ADJ", short: "ปรับขนาด/ความถี่" },
  { value: "เสนอเปลี่ยนยาฉีดเป็นยากิน (IV → PO)", key: "IVPO", short: "IV → PO" },
  { value: "แนะนำส่งตรวจแล็บ / วัดระดับยา (TDM)", key: "LAB", short: "ส่งตรวจแล็บ/TDM" },
  { value: "ทบทวนยาเดิมของผู้ป่วย (Med Rec)", key: "MEDREC", short: "Med Rec" },
  { value: "ให้ข้อมูลยาแก่แพทย์/พยาบาล", key: "DRUG_INFO", short: "ให้ข้อมูลยา" },
]);
export const INT = Object.freeze(Object.fromEntries(INTERVENTIONS.map((t) => [t.key, t.value])));

export const OUTCOMES = Object.freeze([
  { value: "Accepted", label: "ยอมรับทันที (Accepted)", short: "Accepted", th: "ยอมรับ", badge: "badge-accepted" },
  { value: "Modified", label: "ยอมรับบางส่วน (Modified)", short: "Modified", th: "ยอมรับบางส่วน", badge: "badge-modified" },
  { value: "Rejected", label: "ไม่ยอมรับ (Rejected)", short: "Rejected", th: "ไม่ยอมรับ", badge: "badge-rejected" },
  { value: "Pending", label: "รอติดตามผล (Pending)", short: "Pending", th: "รอติดตามผล", badge: "badge-pending" },
]);
export const OUTCOME_VALUES = OUTCOMES.map((o) => o.value);

export const SEVERITY_LEVELS = Object.freeze([
  { value: 1, label: "ระดับ 1: ทั่วไป", short: "ระดับ 1", badge: "badge-sev1" },
  { value: 2, label: "ระดับ 2: ป้องกันผลข้างเคียง", short: "ระดับ 2", badge: "badge-sev2" },
  { value: 3, label: "ระดับ 3: ป้องกันอันตรายรุนแรง", short: "ระดับ 3", badge: "badge-sev3" },
]);

/**
 * การจัดการที่มักใช้คู่กับแท็กความเสี่ยง/DRP (ใช้ไฮไลต์ "แนะนำ" บนชิป)
 * key ของแท็ก → value ของ intervention
 */
export const SUGGESTED_INTERVENTIONS = Object.freeze({
  // risk
  [RISK.HAD]: [INT.CONSULT_MD, INT.NURSE],
  [RISK.RENAL]: [INT.DOSE_CALC, INT.CONSULT_MD],
  [RISK.AMS]: [INT.CONSULT_MD, INT.DOSE_CALC],
  [RISK.NTI]: [INT.DOSE_CALC, INT.CONSULT_MD],
  [RISK.GERI]: [INT.DOSE_CALC, INT.COUNSEL],
  [RISK.PREG]: [INT.CONSULT_MD],
  [RISK.WARFARIN]: [INT.CONSULT_MD, INT.COUNSEL],
  [RISK.REFER]: [INT.CONSULT_MD],
  [RISK.ADR]: [INT.NARANJO, INT.CONSULT_MD],
  [RISK.INSULIN]: [INT.NURSE, INT.COUNSEL],
  [RISK.DISCHARGE]: [INT.COUNSEL],
  // DRP
  [DRP.OVERDOSE]: [INT.DOSE_CALC, INT.CONSULT_MD, INT.DOSE_ADJ],
  [DRP.SUBDOSE]: [INT.DOSE_CALC, INT.CONSULT_MD, INT.DOSE_ADJ],
  [DRP.DDI]: [INT.CONSULT_MD, INT.SWITCH, INT.LAB],
  [DRP.ADR]: [INT.NARANJO, INT.CONSULT_MD, INT.STOP],
  [DRP.OMISSION]: [INT.CONSULT_MD, INT.MEDREC, INT.START],
  [DRP.ROUTE]: [INT.NURSE, INT.CONSULT_MD, INT.IVPO],
  [DRP.INDICATION]: [INT.CONSULT_MD, INT.START, INT.STOP],
  [DRP.SELECTION]: [INT.CONSULT_MD, INT.SWITCH],
  [DRP.MONITOR]: [INT.LAB, INT.CONSULT_MD],
  [DRP.ADHERENCE]: [INT.COUNSEL, INT.MEDREC],
});

/** Preset ทางคลินิกแบบแตะครั้งเดียว — เติมชิป/ค่า/ผลลัพธ์ให้ทันที */
export const CLINICAL_PRESETS = Object.freeze([
  {
    id: "renal", icon: "🫘", label: "Renal Dose ปรับตามไต",
    risks: [RISK.RENAL], drps: [DRP.OVERDOSE], interventions: [INT.DOSE_CALC, INT.CONSULT_MD],
    outcome: "Accepted", severity: 2, values: "CrCl ... ml/min", note: "ขอปรับขนาดยาตาม CrCl",
  },
  {
    id: "warfarin", icon: "🩸", label: "Warfarin / INR สูง",
    risks: [RISK.WARFARIN, RISK.NTI, RISK.HAD], drps: [DRP.OVERDOSE], interventions: [INT.CONSULT_MD],
    outcome: "Accepted", severity: 3, values: "INR ...", note: "แจ้งแพทย์ INR สูง เสนอหยุด/ลดขนาดยา",
  },
  {
    id: "ams", icon: "🦠", label: "AMS ปรับยาปฏิชีวนะ",
    risks: [RISK.AMS], drps: [DRP.SELECTION], interventions: [INT.CONSULT_MD, INT.SWITCH],
    outcome: "Accepted", severity: 2, values: "", note: "ทบทวนข้อบ่งใช้/ระยะเวลา ATB (IV→PO / De-escalation)",
  },
  {
    id: "adr", icon: "🩺", label: "ADR / แพ้ยา",
    risks: [RISK.ADR], drps: [DRP.ADR], interventions: [INT.NARANJO, INT.CONSULT_MD],
    outcome: "Accepted", severity: 2, values: "", note: "ประเมิน Naranjo ... คะแนน",
  },
  {
    id: "insulin", icon: "💉", label: "Insulin / ยาฉีด",
    risks: [RISK.INSULIN, RISK.HAD], drps: [DRP.ROUTE], interventions: [INT.NURSE],
    outcome: "Accepted", severity: 2, values: "DTX ... mg/dL", note: "ประสานพยาบาลปรับเวลาให้ยา",
  },
  {
    id: "medrec", icon: "📋", label: "Med Rec ลืมสั่งยาเดิม",
    source: "MedRec", risks: [], drps: [DRP.OMISSION], interventions: [INT.CONSULT_MD],
    outcome: "Accepted", severity: 2, values: "", note: "ยาเดิมผู้ป่วยไม่ได้ถูกสั่งต่อ",
  },
  {
    id: "ddi", icon: "🔗", label: "Drug Interaction",
    risks: [], drps: [DRP.DDI], interventions: [INT.CONSULT_MD],
    outcome: "Accepted", severity: 2, values: "", note: "",
  },
  {
    id: "discharge", icon: "📦", label: "เตรียมจำหน่าย + สอนใช้ยา",
    risks: [RISK.DISCHARGE], drps: [], interventions: [INT.COUNSEL],
    outcome: "Accepted", severity: 1, values: "", note: "ให้คำปรึกษาก่อนกลับบ้าน",
  },
  {
    id: "pending-md", icon: "⏳", label: "แจ้งแพทย์ รอคำสั่ง",
    risks: [], drps: [], interventions: [INT.CONSULT_MD],
    outcome: "Pending", severity: 2, values: "", note: "แจ้งแพทย์แล้ว รอคำสั่ง",
  },
]);

/** Snippet สั้น ๆ — "..." คือจุดที่เคอร์เซอร์จะถูกเลือกให้พิมพ์ค่าแทน */
export const VALUE_SNIPPETS = Object.freeze([
  "CrCl ... ml/min", "eGFR ... ml/min/1.73m²", "SCr ... mg/dL", "INR ...",
  "น้ำหนัก ... kg", "อายุ ... ปี", "K ... mEq/L", "DTX ... mg/dL", "Vanco trough ... mcg/mL",
]);
export const NOTE_SNIPPETS = Object.freeze([
  "ขอปรับขนาดยาตาม CrCl", "แจ้งแพทย์แล้ว รอคำสั่ง", "ประสานพยาบาลปรับเวลาให้ยา",
  "ติดตาม INR ซ้ำ", "เฝ้าระวังอาการไม่พึงประสงค์", "เสนอเปลี่ยน IV → PO", "หยุดยาซ้ำซ้อน",
]);

/** Snippet ในฟอร์ม SOAP Note */
export const SOAP_SNIPPETS = Object.freeze({
  objective: ["BP ... mmHg", "HR ... /min", "BT ... °C", "RR ... /min", "SCr ... mg/dL", "CrCl ... ml/min", "INR ...", "K ... mEq/L", "DTX ... mg/dL", "WBC ...", "น้ำหนัก ... kg"],
  plan: ["ติดตามอาการ ...", "ติดตามค่าแล็บ ...", "แจ้งแพทย์ ...", "ให้คำปรึกษาผู้ป่วย/ญาติ", "ทบทวนยากลับบ้าน"],
});

/** ชิปตัวกรองด่วนในหน้า History */
export const HISTORY_QUICK_FILTERS = Object.freeze([
  { id: "all", label: "ทั้งหมด" },
  { id: "pending", label: "⏳ รอติดตามผล (Pending)", withCount: true },
  { id: "highlight", label: "⭐ เคสเด่น" },
  { id: "HAD", label: "⚠️ HAD", risk: RISK.HAD },
  { id: "AMS", label: "🦠 AMS", risk: RISK.AMS },
  { id: "WARFARIN", label: "🩸 Warfarin", risk: RISK.WARFARIN },
  { id: "REFER", label: "🚑 ส่งต่อ รพ.แม่ข่าย", risk: RISK.REFER },
  { id: "ADR", label: "🩺 ADR", risk: RISK.ADR },
  { id: "INSULIN", label: "💉 Insulin", risk: RISK.INSULIN },
  { id: "DISCHARGE", label: "📦 เตรียมจำหน่าย/ส่งต่อ", risk: RISK.DISCHARGE },
]);

/** ข้อมูลมาตรฐานเริ่มต้น (Seed) — โรงพยาบาลชุมชน */
export const DEFAULT_MASTER_DATA = Object.freeze({
  wards: ["อายุรกรรมชาย", "อายุรกรรมหญิง", "ศัลยกรรม", "กุมารเวชกรรม", "สูติกรรม/หลังคลอด", "พิเศษรวม", "ห้องพิเศษ", "ICU/ห้องสังเกตอาการ"],
  pharmacists: [],
  drugs: [
    { name: "Warfarin", isHad: true },
    { name: "Enoxaparin", isHad: true },
    { name: "Heparin", isHad: true },
    { name: "Insulin RI (Regular)", isHad: true },
    { name: "Insulin NPH", isHad: true },
    { name: "Potassium chloride inj.", isHad: true },
    { name: "Magnesium sulfate inj.", isHad: true },
    { name: "Digoxin", isHad: true },
    { name: "Morphine inj.", isHad: true },
    { name: "Fentanyl inj.", isHad: true },
    { name: "Phenytoin", isHad: true },
    { name: "Theophylline", isHad: true },
    { name: "Dopamine", isHad: true },
    { name: "Norepinephrine", isHad: true },
    { name: "Adrenaline (Epinephrine)", isHad: true },
    { name: "Ceftriaxone", isHad: false },
    { name: "Cefazolin", isHad: false },
    { name: "Ceftazidime", isHad: false },
    { name: "Amoxicillin/Clavulanate", isHad: false },
    { name: "Ampicillin", isHad: false },
    { name: "Gentamicin", isHad: false },
    { name: "Amikacin", isHad: false },
    { name: "Vancomycin", isHad: false },
    { name: "Meropenem", isHad: false },
    { name: "Piperacillin/Tazobactam", isHad: false },
    { name: "Metronidazole", isHad: false },
    { name: "Clindamycin", isHad: false },
    { name: "Ciprofloxacin", isHad: false },
    { name: "Levofloxacin", isHad: false },
    { name: "Azithromycin", isHad: false },
    { name: "Doxycycline", isHad: false },
    { name: "Co-trimoxazole", isHad: false },
    { name: "Metformin", isHad: false },
    { name: "Glipizide", isHad: false },
    { name: "Enalapril", isHad: false },
    { name: "Amlodipine", isHad: false },
    { name: "Furosemide", isHad: false },
    { name: "Spironolactone", isHad: false },
    { name: "Simvastatin", isHad: false },
    { name: "Aspirin", isHad: false },
    { name: "Clopidogrel", isHad: false },
    { name: "Omeprazole", isHad: false },
    { name: "Paracetamol", isHad: false },
    { name: "Tramadol", isHad: false },
    { name: "Allopurinol", isHad: false },
    { name: "Colchicine", isHad: false },
    { name: "Gabapentin", isHad: false },
    { name: "Ranitidine", isHad: false },
    { name: "Salbutamol nebule", isHad: false },
    { name: "Prednisolone", isHad: false },
    { name: "Dexamethasone", isHad: false },
  ],
});

/** ค่า Default สิทธิ์ย่อย */
export const DEFAULT_PERMISSIONS = Object.freeze({ canEditOthers: false, canDeleteLogs: false, canExportData: false });
