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
  { value: "ยาเทคนิคพิเศษ (ยาสูดพ่น / ปากกาฉีด)", key: "TECH", icon: "🫁" },
  { value: "เด็ก (Pediatric)", key: "PEDS", icon: "👶" },
  { value: "ตับบกพร่อง (Hepatic impairment)", key: "HEPATIC", icon: "🟤" },
  { value: "ใช้ยาหลายขนาน (Polypharmacy ≥ 5 รายการ)", key: "POLY", icon: "💊" },
  { value: "กลืนลำบาก / ให้ยาทางสายยาง (NG)", key: "NG", icon: "🥄" },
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
  { value: "ความคลาดเคลื่อนทางยา (Medication error)", key: "MEDERROR", short: "Medication error" },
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
  MEDERROR: {
    title: "รายละเอียดความคลาดเคลื่อนทางยา (Medication error)",
    fields: [
      { id: "stage", type: "seg", label: "ขั้นตอนที่เกิด", options: ["สั่งใช้ยา (Prescribing)", "คัดลอกคำสั่ง (Transcribing)", "จ่ายยา (Dispensing)", "บริหารยา (Administration)"] },
      { id: "types", type: "chips", label: "ลักษณะความคลาดเคลื่อน", options: ["ผิดผู้ป่วย", "ผิดชนิดยา", "ผิดขนาด/ความแรง", "ผิดวิถีทาง", "ผิดเวลา/ความถี่", "ผิดรูปแบบยา", "ให้ยาซ้ำ", "ไม่ได้ให้ยา", "ยาหมดอายุ/เสื่อมสภาพ", "ให้ยาที่ผู้ป่วยแพ้"] },
      { id: "ncc", type: "seg", label: "ระดับความรุนแรง (NCC MERP)", options: ["A: มีเหตุการณ์ที่อาจทำให้เกิด", "B: เกิดแต่ไม่ถึงผู้ป่วย", "C: ถึงผู้ป่วย ไม่เกิดอันตราย", "D: ถึงผู้ป่วย ต้องเฝ้าระวัง", "E: อันตรายชั่วคราว ต้องรักษา", "F: อันตรายชั่วคราว นอน รพ.นานขึ้น", "G: อันตรายถาวร", "H: ต้องช่วยชีวิต", "I: เสียชีวิต"] },
      { id: "event", type: "text", label: "เหตุการณ์ที่พบ", placeholder: "เช่น จ่าย Glipizide แทน Glibenclamide", max: 200 },
      { id: "prevention", type: "text", label: "การแก้ไข / ป้องกัน", placeholder: "เช่น แยกชั้นวางยาชื่อคล้าย (LASA)", max: 200 },
    ],
  },
});

/* =====================================================================
 * เช็กลิสต์ประเมินเทคนิคการใช้ยาเทคนิคพิเศษ (บันทึกใน techChecks[])
 *  แต่ละขั้นตอนบันทึกผล "ก่อนสอน" และ "หลังสอน": Y = ทำถูก, N = ทำไม่ถูก/ไม่ได้ทำ, "" = ไม่ได้ประเมิน
 *  ⚠️ ห้ามสลับลำดับ/ลบขั้นตอนเดิม (ผลที่บันทึกอ้างอิงตามลำดับข้อ) — เพิ่มได้ต่อท้ายเท่านั้น
 * ===================================================================== */
export const MAX_TECH_CHECKS = 4;
export const TECH_DEVICES = Object.freeze([
  {
    key: "PMDI", group: "inhaler", icon: "🫁", label: "MDI (ไม่ใช้ spacer)", hint: "เช่น Berodual, Salbutamol MDI, Seretide Evohaler",
    steps: [
      "เปิดฝาครอบ ตรวจว่าปากกระบอกสะอาด ไม่มีสิ่งอุดตัน",
      "เขย่าหลอดยาแรง ๆ 4–5 ครั้ง ก่อนพ่นทุกครั้ง",
      "ถือหลอดยาตั้งตรง (ก้นหลอดอยู่ด้านบน)",
      "หายใจออกให้สุด โดยไม่เป่าเข้าหลอดยา",
      "อมปากกระบอกให้สนิท ริมฝีปากปิดรอบ",
      "กดพ่น 1 ครั้ง พร้อมกับหายใจเข้าทางปากช้า ๆ ลึก ๆ",
      "กลั้นหายใจ 5–10 วินาที (นานที่สุดเท่าที่ทำได้)",
      "หายใจออกช้า ๆ — ถ้าต้องพ่นซ้ำ รอ 30–60 วินาที แล้วเขย่าใหม่",
      "ยาที่มีสเตียรอยด์: บ้วนปาก/กลั้วคอหลังใช้ยา",
      "ปิดฝาครอบ รู้วิธีดูจำนวนยาที่เหลือ/วันหมดอายุ",
    ],
  },
  {
    key: "PMDI_SPACER", group: "inhaler", icon: "🫧", label: "MDI + Spacer", hint: "เช่น Berodual + Aerochamber / Volumatic",
    steps: [
      "เปิดฝาครอบ เขย่าหลอดยา 4–5 ครั้ง",
      "ต่อหลอดยาเข้ากับ spacer ให้แน่น ตั้งตรง",
      "หายใจออกให้สุด",
      "อมปากของ spacer ให้สนิท (หรือครอบหน้ากากให้แนบหน้า)",
      "กดพ่นยา 1 ครั้งลงใน spacer",
      "หายใจเข้าช้า ๆ ลึก ๆ แล้วกลั้น 5–10 วินาที (หรือหายใจปกติ 4–6 ครั้งถ้าใช้หน้ากาก)",
      "พ่นครั้งละ 1 puff — ครั้งต่อไปเขย่าใหม่และรอ 30–60 วินาที",
      "ยาที่มีสเตียรอยด์: บ้วนปาก/กลั้วคอหลังใช้ยา",
      "ล้าง spacer ด้วยน้ำสบู่สัปดาห์ละครั้ง ผึ่งให้แห้งโดยไม่เช็ด",
    ],
  },
  {
    key: "ACCUHALER", group: "inhaler", icon: "💿", label: "Accuhaler (Diskus)", hint: "เช่น Seretide Accuhaler",
    steps: [
      "ถือเครื่องในแนวนอน ดันที่จับนิ้วโป้งเพื่อเปิดฝาจนสุด",
      "เลื่อนคันโยกจนสุด ได้ยินเสียง “คลิก” 1 ครั้ง (ห้ามเลื่อนซ้ำ)",
      "หายใจออกให้สุด โดยหันออกจากเครื่อง (ห้ามเป่าเข้าเครื่อง)",
      "อมปากทางสูดให้สนิท ถือเครื่องในแนวนอน",
      "สูดหายใจเข้าทางปาก เร็ว แรง และลึก",
      "กลั้นหายใจ 10 วินาที (นานที่สุดเท่าที่ทำได้)",
      "ปิดฝาจนได้ยินเสียงคลิก (คันโยกกลับที่เดิม)",
      "บ้วนปาก/กลั้วคอหลังใช้ยา",
      "อ่านตัวเลขบอกจำนวนยาที่เหลือได้ (ตัวเลขสีแดง = ใกล้หมด)",
    ],
  },
  {
    key: "TURBUHALER", group: "inhaler", icon: "🌀", label: "Turbuhaler", hint: "เช่น Symbicort, Pulmicort Turbuhaler",
    steps: [
      "หมุนเปิดฝาครอบออก",
      "ถือหลอดตั้งตรง ฐานหมุนอยู่ด้านล่าง",
      "หมุนฐานไปทางหนึ่งจนสุด แล้วหมุนกลับจนได้ยินเสียง “คลิก”",
      "หายใจออกให้สุด โดยหันออกจากหลอดยา (ห้ามเป่าเข้า)",
      "อมปากหลอดให้สนิท ไม่ปิดช่องลมด้วยมือ",
      "สูดหายใจเข้าทางปาก เร็ว แรง และลึก",
      "กลั้นหายใจ 5–10 วินาที แล้วหายใจออกห่างจากหลอดยา",
      "ปิดฝา และบ้วนปาก/กลั้วคอหลังใช้ยา",
      "ตรวจช่องแสดงจำนวนยาที่เหลือได้ (เลข 0 / สีแดง = หมด)",
    ],
  },
  {
    key: "ELLIPTA", group: "inhaler", icon: "🟦", label: "Ellipta (เช่น Anoro, Trelegy)", hint: "Anoro / Trelegy / Relvar Ellipta — ยาผงชนิดสูด (DPI)",
    steps: [
      "เลื่อนฝาเปิดลงจนสุด ได้ยินเสียง “คลิก” (ตัวนับยาลดลง 1)",
      "ไม่เขย่า และไม่เปิด–ปิดฝาโดยไม่สูดยา (ยาจะเสียไป 1 โดส)",
      "หายใจออกให้สุด โดยหันออกจากเครื่อง",
      "อมปากทางสูดให้สนิท นิ้วไม่ปิดช่องลม",
      "สูดหายใจเข้ายาว สม่ำเสมอ และลึก",
      "กลั้นหายใจ 3–4 วินาที (หรือนานที่สุดเท่าที่ทำได้)",
      "หายใจออกช้า ๆ แล้วเลื่อนฝาปิด",
      "ใช้วันละ 1 ครั้งเวลาเดิมทุกวัน (ยาที่มีสเตียรอยด์ให้บ้วนปาก)",
    ],
  },
  {
    key: "CAPSULE_DPI", group: "inhaler", icon: "💊", label: "Breezhaler / HandiHaler (แคปซูล)", hint: "เช่น Onbrez, Ultibro, Spiriva HandiHaler",
    steps: [
      "เปิดฝาและปากทางสูดของเครื่อง",
      "แกะแคปซูลจากแผงทันทีก่อนใช้ ใส่ในช่อง (ห้ามกลืนแคปซูล)",
      "ปิดปากทางสูดจนได้ยินเสียง “คลิก”",
      "กดปุ่มเจาะแคปซูล 1 ครั้งแล้วปล่อย",
      "หายใจออกให้สุด โดยหันออกจากเครื่อง",
      "อมปากทางสูดให้สนิท สูดเข้าเร็วและลึก (ได้ยินแคปซูลสั่น)",
      "กลั้นหายใจ 5–10 วินาที",
      "เปิดดูแคปซูล — ถ้ายังมีผงยาเหลือ ให้สูดซ้ำ",
      "ทิ้งแคปซูลที่ใช้แล้ว ปิดฝาเครื่อง",
    ],
  },
  {
    key: "RESPIMAT", group: "inhaler", icon: "🌫️", label: "Respimat", hint: "เช่น Spiriva Respimat",
    steps: [
      "ปิดฝาไว้ ถือตั้งตรง หมุนฐานใส ½ รอบตามลูกศรจนได้ยินเสียง “คลิก”",
      "เปิดฝาจนสุด",
      "หายใจออกให้สุด โดยหันออกจากเครื่อง",
      "อมปากทางสูดให้สนิท ไม่ปิดช่องลม",
      "กดปุ่มปล่อยยา พร้อมหายใจเข้าช้า ๆ ลึก ๆ",
      "กลั้นหายใจ 10 วินาที (นานที่สุดเท่าที่ทำได้)",
      "ปิดฝา — ใช้ 2 puff ต่อครั้งตามสั่ง (ทำซ้ำข้อ 1–6)",
    ],
  },
  {
    key: "INSULIN_PEN", group: "inject", icon: "🖊️", label: "อินซูลินปากกา", hint: "เช่น Mixtard / NovoRapid / Lantus pen",
    steps: [
      "ล้างมือ ตรวจชื่อ/ชนิดอินซูลิน และวันหมดอายุ",
      "อินซูลินชนิดขุ่น: คลึง/พลิกปากกา 10–20 ครั้ง จนยาเป็นเนื้อเดียวกัน",
      "เช็ดจุกยางด้วยแอลกอฮอล์ แล้วติดเข็มใหม่",
      "ทดสอบเข็ม (prime) 2 ยูนิต จนเห็นหยดยาที่ปลายเข็ม",
      "หมุนตั้งขนาดยาได้ถูกต้องตามสั่ง",
      "เลือกตำแหน่งฉีดเหมาะสม (หน้าท้องห่างสะดือ 2 นิ้ว/ต้นขา/ต้นแขน) และหมุนเวียนตำแหน่ง",
      "เช็ดผิวด้วยแอลกอฮอล์ รอให้แห้ง",
      "แทงเข็มตั้งฉาก (ผู้ป่วยผอมให้จับผิวยกขึ้น) กดปุ่มฉีดจนสุด",
      "ค้างเข็มไว้อย่างน้อย 10 วินาที ก่อนถอนเข็ม",
      "ถอดเข็มทิ้งในภาชนะทิ้งของมีคม แล้วปิดฝาปากกา",
      "เก็บรักษาถูกต้อง: ด้ามที่ใช้อยู่เก็บอุณหภูมิห้อง ≤ 28 วัน / ด้ามใหม่เก็บตู้เย็น 2–8 °C ห้ามแช่แข็ง",
      "บอกอาการน้ำตาลต่ำ และวิธีแก้ไขเบื้องต้นได้",
    ],
  },
  {
    key: "INSULIN_VIAL", group: "inject", icon: "💉", label: "อินซูลินขวด + ไซริงค์", hint: "เช่น RI / NPH / Mixtard แบบขวด",
    steps: [
      "ล้างมือ ตรวจชนิดอินซูลิน วันหมดอายุ และวันเปิดขวด (ใช้ได้ 28 วันหลังเปิด)",
      "ใช้ไซริงค์อินซูลิน U-100 ให้ตรงกับความเข้มข้นของยา",
      "อินซูลินชนิดขุ่น: คลึงขวดระหว่างฝ่ามือ (ไม่เขย่าแรง)",
      "เช็ดจุกยางด้วยแอลกอฮอล์",
      "ดูดอากาศเท่าขนาดยา แล้วดันเข้าขวด",
      "ดูดยาให้ได้ขนาดถูกต้อง และไล่ฟองอากาศออก",
      "ผสม 2 ชนิด: ดูดชนิดใส (RI) ก่อนชนิดขุ่น (NPH)",
      "เลือก/หมุนเวียนตำแหน่งฉีด และเช็ดผิวด้วยแอลกอฮอล์",
      "จับผิวยกขึ้น แทงเข็ม 45–90° แล้วฉีดยาจนหมด",
      "ค้างเข็ม 5–10 วินาที ถอนเข็ม ไม่คลึงตำแหน่งฉีด",
      "ทิ้งไซริงค์ในภาชนะทิ้งของมีคม",
      "เก็บรักษาถูกต้อง และบอกอาการน้ำตาลต่ำ/วิธีแก้ไขได้",
    ],
  },
  {
    key: "ENOXAPARIN", group: "inject", icon: "🩸", label: "Enoxaparin (ไซริงค์พร้อมฉีด)", hint: "ยาฉีดใต้ผิวหนังแบบบรรจุในไซริงค์",
    steps: [
      "ล้างมือ ตรวจชื่อยา ขนาด และวันหมดอายุ",
      "นอนหงาย เลือกตำแหน่งหน้าท้องห่างสะดือ ≥ 5 ซม. สลับซ้าย–ขวา",
      "เช็ดผิวด้วยแอลกอฮอล์ รอให้แห้ง",
      "ไม่ไล่ฟองอากาศในไซริงค์ก่อนฉีด",
      "จับผิวหนังยกขึ้นค้างไว้ตลอด แทงเข็มตั้งฉากจนสุดเข็ม",
      "ดันยาช้า ๆ จนหมด",
      "ถอนเข็มออกก่อน แล้วจึงปล่อยผิวหนัง",
      "ไม่คลึง/นวดตำแหน่งฉีด",
      "ทิ้งในภาชนะของมีคม และสังเกตจ้ำเลือด/เลือดออกผิดปกติ",
    ],
  },
]);
export const TECH_DEVICE_GROUPS = Object.freeze([
  { key: "inhaler", label: "ยาสูดพ่น / สูดผง" },
  { key: "inject", label: "ยาฉีดด้วยตนเอง" },
]);

/* =====================================================================
 * แนวทางการประเมินตามประเภท DRP (แสดงเป็นกล่อง "📖 แนวทางการประเมิน" ในแบบฟอร์ม)
 *  def = นิยามสั้น ๆ, check = สิ่งที่ควรประเมิน/ตรวจสอบ, record = สิ่งที่ควรบันทึก
 *  เป็นข้อความช่วยจำเท่านั้น — ไม่ถูกบันทึกลงฐานข้อมูล
 * ===================================================================== */
export const DRP_GUIDES = Object.freeze({
  OVERDOSE: {
    def: "ขนาดยา/ความถี่สูงกว่าที่แนะนำสำหรับข้อบ่งใช้และสภาวะของผู้ป่วยรายนี้",
    check: [
      "เทียบขนาดยาที่สั่งกับข้อบ่งใช้ จากแหล่งอ้างอิงมาตรฐาน (เช่น Lexicomp, Micromedex, Sanford, Drug Information Handbook)",
      "คำนวณการทำงานของไต (CrCl ด้วย Cockcroft–Gault หรือ eGFR) และประเมินการทำงานของตับ (Child–Pugh) สำหรับยาที่ต้องปรับขนาด",
      "ตรวจน้ำหนัก (ABW/IBW/AdjBW) และอายุ — เด็ก/ผู้สูงอายุ/อ้วนมาก",
      "ดูระดับยาในเลือด (TDM) ถ้ามี และอาการพิษ/ADR ที่สัมพันธ์กับขนาดยา",
      "ตรวจยาซ้ำซ้อนที่ทำให้ขนาดรวมเกิน (เช่น Paracetamol หลายตำรับ)",
    ],
    record: "ขนาดที่สั่ง → ขนาดที่แนะนำ + ค่าที่ใช้ประเมิน (CrCl/BW/ระดับยา)",
  },
  SUBDOSE: {
    def: "ขนาดยา/ความถี่ต่ำเกินกว่าจะได้ผลการรักษาตามเป้าหมาย",
    check: [
      "เทียบขนาดยากับข้อบ่งใช้และความรุนแรงของโรค (เช่น ขนาดยาปฏิชีวนะสำหรับเยื่อหุ้มสมองอักเสบสูงกว่าปกติ)",
      "ตรวจว่าขาด loading dose หรือไม่ (เช่น Vancomycin, Phenytoin, Amiodarone)",
      "ตรวจว่าลดขนาดตามไตเกินจำเป็นหรือไม่ เมื่อการทำงานของไตดีขึ้นแล้ว",
      "ดูการตอบสนองทางคลินิก และระดับยาในเลือดต่ำกว่าช่วงเป้าหมาย",
      "ตรวจช่วงห่างการให้ยา และปฏิกิริยาที่ลดระดับยา (เช่น ยาเหนี่ยวนำเอนไซม์)",
    ],
    record: "ขนาดที่สั่ง → ขนาดที่แนะนำ + เหตุผล/ค่าที่ใช้ประเมิน",
  },
  DDI: {
    def: "ยาตั้งแต่ 2 ชนิดขึ้นไปมีปฏิกิริยาต่อกัน ทำให้ประสิทธิภาพลดลงหรือเกิดพิษ",
    check: [
      "ตรวจคู่ยาด้วยฐานข้อมูลปฏิกิริยาระหว่างยา แล้วระบุระดับความรุนแรง (Contraindicated / Major / Moderate / Minor)",
      "ระบุกลไก: PK (การดูดซึม, CYP450, การขับออก) หรือ PD (ฤทธิ์เสริม/ต้าน เช่น QT ยาว, เลือดออก, K สูง)",
      "ประเมินว่าผู้ป่วยมีปัจจัยเสี่ยง หรือเริ่มมีผลแล้วหรือยัง (เช่น INR สูงขึ้น, K สูง, QTc ยาว)",
      "ชั่งน้ำหนักว่าจำเป็นต้องใช้ทั้งคู่หรือไม่ และมียาทางเลือกหรือไม่",
    ],
    record: "คู่ยา + ระดับความรุนแรง + ผลที่อาจเกิด + แนวทาง (หลีกเลี่ยง/ปรับขนาด/เว้นระยะ/ติดตาม)",
  },
  ADR: {
    def: "อาการไม่พึงประสงค์หรือการแพ้ที่เกิดจากการใช้ยาในขนาดปกติ",
    check: [
      "ซักอาการ ลักษณะ และระยะเวลาตั้งแต่ได้ยาจนเกิดอาการ (temporal relationship)",
      "ทบทวนยาทุกตัวที่ได้รับก่อนเกิดอาการ รวมยาสมุนไพร/ยาที่ซื้อเอง",
      "ดูผลเมื่อหยุดยา (dechallenge) / ได้ยาซ้ำ (rechallenge) และหาสาเหตุอื่นที่อธิบายอาการได้",
      "ประเมินความน่าจะเป็นด้วย Naranjo (ด้านล่าง) — ข้อที่ไม่ทราบให้ตอบ “ไม่ทราบ”",
      "สัญญาณอันตราย: ผื่นพอง ผิวหนังหลุดลอก แผลในปาก/ตา (SJS/TEN), หน้าบวม หายใจลำบาก ความดันตก (anaphylaxis) → หยุดยาและแจ้งแพทย์ทันที",
      "ตรวจยาที่อาจแพ้ข้ามกลุ่ม (cross-reactivity) ก่อนแนะนำยาทดแทน",
    ],
    record: "อาการ + เวลาที่เกิด + ความรุนแรง + คะแนน Naranjo + การดำเนินการ (บัตรแพ้ยา/รายงาน ADR)",
  },
  OMISSION: {
    def: "ยาที่ผู้ป่วยควรได้แต่ไม่ได้สั่ง (โดยไม่ตั้งใจ) หรือมียาซ้ำซ้อนในกลุ่ม/ฤทธิ์เดียวกัน",
    check: [
      "ทำ Medication reconciliation: เทียบยาเดิม (ยาที่นำมา, สมุดประจำตัว, ประวัติ OPD ใน HOSxP) กับคำสั่งใน รพ.",
      "ยืนยันกับแพทย์ว่ายาที่ไม่ได้สั่งต่อเป็นการหยุดโดยตั้งใจหรือไม่",
      "ตรวจซ้ำซ้อน: ยากลุ่มเดียวกัน, ชื่อการค้าต่างกันแต่ตัวยาเดียวกัน, สั่งทั้ง IV และ PO, ยาเดิมกับยาใหม่ฤทธิ์เหมือนกัน",
    ],
    record: "ยาที่ขาด/ซ้ำ + ข้อเสนอแนะ (สั่งต่อ/หยุดตัวที่ซ้ำ)",
  },
  ROUTE: {
    def: "วิถีการให้ยา รูปแบบยา ความถี่ วิธีผสม หรือระยะเวลาการใช้ยาไม่เหมาะกับผู้ป่วย",
    check: [
      "ผู้ป่วยกลืนได้หรือไม่ / ให้อาหารทางสายยาง (NG) — ยาที่ห้ามบด (SR, ER, EC, ยาอมใต้ลิ้น)",
      "เกณฑ์เปลี่ยน IV → PO: อาการคงที่ ไข้ลง รับประทานได้ ระบบทางเดินอาหารดูดซึมได้",
      "ระยะเวลาการใช้ยา (โดยเฉพาะยาปฏิชีวนะ: นับวันที่ได้ยา มี stop date หรือไม่)",
      "วิธีผสม สารละลายที่เข้ากันได้ ความเข้มข้น และอัตราเร็วการให้ยา",
      "เวลาให้ยาสัมพันธ์กับมื้ออาหาร/ยาอื่น (เช่น ยาที่ต้องให้ตอนท้องว่าง)",
    ],
    record: "ปัจจุบัน → ข้อเสนอแนะ (เช่น เปลี่ยน IV → PO, หยุดยาตามระยะเวลา)",
  },
  INDICATION: {
    def: "มีภาวะที่ควรได้ยาแต่ยังไม่ได้ (Untreated) หรือได้ยาที่ไม่มีข้อบ่งใช้ (No indication)",
    check: [
      "ไล่ปัญหาของผู้ป่วยทีละข้อ แล้วเทียบกับรายการยาทีละตัว",
      "Untreated ที่พบบ่อย: ป้องกัน VTE, ป้องกันแผลในกระเพาะจากความเครียด (ในผู้มีข้อบ่งใช้), ยา secondary prevention หลัง MI/stroke, ยาระบายเมื่อได้ opioid",
      "No indication ที่พบบ่อย: PPI ต่อเนื่องโดยไม่มีข้อบ่งใช้, ยาปฏิชีวนะโดยไม่มีหลักฐานติดเชื้อ, ยาที่ใช้รักษาอาการที่หายแล้ว",
    ],
    record: "ภาวะ/ข้อบ่งใช้ + ข้อเสนอแนะ (เริ่มยา/หยุดยา)",
  },
  SELECTION: {
    def: "ยาที่เลือกไม่เหมาะกับผู้ป่วย: มีข้อห้ามใช้ ไม่ครอบคลุมเชื้อ หรือมีทางเลือกที่ดีกว่า",
    check: [
      "ข้อห้ามใช้กับโรค/ภาวะของผู้ป่วย (drug–disease) และประวัติแพ้ยา/แพ้ข้ามกลุ่ม",
      "ผลเพาะเชื้อและความไวต่อยา, antibiogram ของ รพ. — พิจารณา de-escalation เมื่อทราบเชื้อ",
      "หญิงตั้งครรภ์/ให้นมบุตร: ข้อมูลความปลอดภัยของยา",
      "ผู้สูงอายุ: ยาที่ควรหลีกเลี่ยงตาม Beers criteria / STOPP",
      "ความคุ้มค่าและการเข้าถึงยา (บัญชียาของ รพ.)",
    ],
    record: "เหตุผล + ข้อมูลประกอบ (ผลเพาะเชื้อ/eGFR) + ยาที่แนะนำ",
  },
  MONITOR: {
    def: "ขาดการติดตามผลการรักษา ค่าแล็บ หรือระดับยาที่จำเป็นต่อความปลอดภัย/ประสิทธิภาพ",
    check: [
      "ยาที่ต้องทำ TDM: Vancomycin, Aminoglycoside, Phenytoin, Valproate, Digoxin, Lithium — เจาะเลือดถูกเวลาหรือไม่ (เช่น trough ก่อนให้ยาครั้งถัดไป เมื่อถึง steady state)",
      "Warfarin → INR, Heparin → aPTT, ยาต้านเกล็ดเลือด/ยาต้านการแข็งตัวของเลือด → อาการเลือดออก/CBC",
      "ACEI/ARB, Spironolactone, KCl → K และ SCr; ยาขับปัสสาวะ → เกลือแร่",
      "Insulin/ยาลดน้ำตาล → DTX/FBS; ยาปฏิชีวนะ → ไข้ WBC ผลเพาะเชื้อ",
      "กำหนดวันและผู้รับผิดชอบการติดตามให้ชัดเจน",
    ],
    record: "สิ่งที่ต้องติดตาม + รายละเอียด (เวลาเจาะ/วันนัด) + ผลที่ได้และแผนต่อไป",
  },
  ADHERENCE: {
    def: "ผู้ป่วยไม่ได้ใช้ยาตามสั่ง หรือใช้ยาไม่ถูกวิธี",
    check: [
      "ซักประวัติด้วยคำถามปลายเปิดแบบไม่ตำหนิ (เช่น “ปกติกินยานี้อย่างไรครับ”)",
      "ดูถุงยา/นับเม็ดยาเดิม เทียบกับจำนวนที่ควรเหลือ",
      "หาสาเหตุ: ลืม, ไม่เข้าใจวิธีใช้, หยุดเองเพราะผลข้างเคียง, ค่าใช้จ่าย/การเดินทาง, ผู้ดูแลจัดยาผิด",
      "ยาเทคนิคพิเศษ (ยาสูด/ปากกาฉีด): ให้สาธิตจริง แล้วบันทึกในเช็กลิสต์ประเมินเทคนิค",
      "ยืนยันความเข้าใจด้วยการให้ผู้ป่วย/ญาติอธิบายกลับ (teach-back)",
    ],
    record: "ปัญหาที่พบ + ยาที่เกี่ยวข้อง + การแก้ไข",
  },
  MEDERROR: {
    def: "ความคลาดเคลื่อนในกระบวนการใช้ยาที่ป้องกันได้ ไม่ว่าจะถึงผู้ป่วยหรือไม่",
    check: [
      "ระบุขั้นตอนที่เกิด: สั่งใช้ → คัดลอก → จ่ายยา → บริหารยา",
      "ถึงผู้ป่วยหรือไม่ และเกิดอันตรายหรือไม่ → จัดระดับ NCC MERP (A–I)",
      "แก้ไขให้ผู้ป่วยปลอดภัยทันที และแจ้งแพทย์/พยาบาลที่เกี่ยวข้อง",
      "รายงานในระบบความเสี่ยงของโรงพยาบาล",
      "มองหาสาเหตุเชิงระบบ (ยาชื่อพ้อง/มองคล้าย LASA, ลายมือ, ภาระงาน) มากกว่าการตำหนิบุคคล",
    ],
    record: "ขั้นตอน + ลักษณะ + ระดับ NCC MERP + เหตุการณ์ + การแก้ไข/ป้องกัน",
  },
});

/* =====================================================================
 * แนวทางการประเมินเทคนิคการใช้ยาเทคนิคพิเศษ (ข้อความช่วยจำ ไม่บันทึกลงฐานข้อมูล)
 * ===================================================================== */
export const TECH_GUIDE = Object.freeze({
  steps: [
    "ให้ผู้ป่วยสาธิตการใช้ด้วยอุปกรณ์จริง (หรืออุปกรณ์สาธิต) ก่อนสอน โดยยังไม่บอกวิธี",
    "สังเกตทีละขั้น แล้วบันทึกช่อง “ก่อนสอน”: ✓ ทำถูก / ✗ ทำไม่ถูกหรือข้ามขั้น (ข้อที่ไม่ได้ประเมินให้เว้นว่าง)",
    "สอนเน้นเฉพาะขั้นที่ทำผิด พร้อมสาธิตให้ดู",
    "ให้ผู้ป่วย/ผู้ดูแลสาธิตกลับ (teach-back) แล้วบันทึกช่อง “หลังสอน”",
    "ถ้าก่อนสอนทำถูกทุกข้อ ไม่ต้องเลือก DRP — บันทึกเป็นการประเมินอย่างเดียวได้",
  ],
  interpret: [
    "หลังสอนถูกทุกข้อ = ใช้ยาได้ถูกต้อง",
    "หลังสอนยังผิดขั้นสำคัญ (เช่น ไม่สูดยา/สูดผิดจังหวะ, ขนาดยาผิด, ไม่ค้างเข็ม) → นัดประเมินซ้ำก่อนจำหน่าย ให้ญาติเรียนด้วย หรือพิจารณาเปลี่ยนอุปกรณ์ร่วมกับแพทย์",
    "ยาสูดผง (DPI) ต้องสูดเร็วและแรง — ผู้ป่วยหอบมาก/อ่อนแรง/ผู้สูงอายุที่สูดไม่แรงพอ อาจเหมาะกับ MDI + spacer มากกว่า",
    "MDI ต้องกดพ่นพร้อมหายใจเข้า — ถ้าทำพร้อมกันไม่ได้ แนะนำใช้ spacer",
    "ประเมินซ้ำทุกครั้งที่รับไว้นอน รพ. และก่อนจำหน่าย",
  ],
});
/** จุดสำคัญ & ข้อผิดพลาดที่พบบ่อยของแต่ละอุปกรณ์ (key ตรงกับ TECH_DEVICES) */
export const TECH_DEVICE_TIPS = Object.freeze({
  PMDI: [
    "สูดช้า ๆ ลึก ๆ (ประมาณ 3–5 วินาที) ไม่ต้องสูดแรง",
    "ผิดบ่อย: ไม่เขย่า, ไม่หายใจออกก่อน, กดพ่นก่อน/หลังหายใจเข้า, หายใจทางจมูก, ไม่กลั้นหายใจ",
    "ประสานการกดกับการหายใจเข้าไม่ได้ → แนะนำ spacer",
  ],
  PMDI_SPACER: [
    "เหมาะกับเด็ก ผู้สูงอายุ และผู้ที่กดพ่นพร้อมหายใจเข้าไม่ได้",
    "ผิดบ่อย: พ่นหลาย puff ลง spacer พร้อมกัน, รอนานก่อนสูด, หน้ากากไม่แนบหน้า",
    "ห้ามเช็ด spacer ด้านใน (เกิดไฟฟ้าสถิต ยาเกาะผนัง) — ผึ่งให้แห้งเอง",
  ],
  ACCUHALER: [
    "ต้องสูดเร็ว แรง ลึก — ห้ามเป่าลมเข้าเครื่อง (ความชื้นทำให้ผงยาจับตัว)",
    "ผิดบ่อย: เลื่อนคันโยกซ้ำ (เสียยา), ถือเครื่องเอียง/คว่ำหลังเลื่อนคันโยก",
  ],
  TURBUHALER: [
    "ต้องสูดเร็ว แรง ลึก — ผงยาน้อยมาก ผู้ป่วยอาจไม่รู้สึกรสยา",
    "ผิดบ่อย: หมุนไม่สุดจนไม่ได้ยินเสียงคลิก, ถือเอียงขณะหมุน, เป่าลมเข้าหลอด",
  ],
  ELLIPTA: [
    "สูดยาว สม่ำเสมอ และลึก — ไม่ต้องเขย่า",
    "ผิดบ่อย: เปิดฝาแล้วไม่สูด (เสีย 1 โดส), นิ้วปิดช่องลม, เป่าลมเข้าเครื่อง",
  ],
  CAPSULE_DPI: [
    "ต้องได้ยินเสียงแคปซูลสั่นขณะสูด = สูดแรงพอ",
    "ผิดบ่อย: ไม่กดเจาะแคปซูล, กลืนแคปซูล, ไม่ตรวจว่าผงยาหมด, แกะแคปซูลทิ้งไว้ล่วงหน้า",
  ],
  RESPIMAT: [
    "ละอองยาออกช้า (soft mist) — สูดช้า ลึก พร้อมกดปุ่ม",
    "ผิดบ่อย: เปิดฝาก่อนหมุนฐาน, หมุนไม่สุด, ตอนเริ่มใช้ไม่ได้ใส่หลอดยาและ prime ตามคู่มือ",
  ],
  INSULIN_PEN: [
    "ขั้นสำคัญ: หมุนขนาดยาถูกต้อง, prime ก่อนฉีด, ค้างเข็ม ≥ 10 วินาที",
    "คลำตำแหน่งฉีดหาก้อนไขมัน (lipohypertrophy) — ถ้ามี ให้เลี่ยงตำแหน่งนั้นและหมุนเวียนจุดฉีด",
    "ใช้เข็มครั้งเดียว และถามวิธีรับมือน้ำตาลต่ำ",
  ],
  INSULIN_VIAL: [
    "ใช้ไซริงค์ U-100 ให้ตรงกับยา — ตรวจการอ่านขีดขนาดยา (ผู้สูงอายุ/สายตาไม่ดีอาจต้องให้ญาติช่วย หรือพิจารณาเปลี่ยนเป็นปากกา)",
    "ผสม 2 ชนิด: ดูดชนิดใสก่อนชนิดขุ่น",
    "ขวดที่เปิดใช้แล้ว ใช้ได้ประมาณ 28 วัน (ตามเอกสารกำกับยา)",
  ],
  ENOXAPARIN: [
    "ไม่ไล่ฟองอากาศ (ฟองอากาศช่วยดันยาออกจนหมด)",
    "ฉีดหน้าท้องสลับซ้าย–ขวา จับผิวยกขึ้นตลอดการฉีด ไม่คลึงตำแหน่งฉีด (ลดจ้ำเลือด)",
    "สังเกตเลือดออกผิดปกติ — ผู้ป่วยไตเสื่อม/น้ำหนักน้อยต้องตรวจขนาดยา",
  ],
});
/** เดาอุปกรณ์จากชื่อยา (ใช้แนะนำในฟอร์ม) → key หรือ "" */
const TECH_GUESS = [
  [/ellipta|anoro|trelegy|relvar|incruse/i, "ELLIPTA"],
  [/accuhaler|diskus/i, "ACCUHALER"],
  [/turbuhaler|symbicort|bricanyl\s*turbo/i, "TURBUHALER"],
  [/respimat/i, "RESPIMAT"],
  [/breezhaler|handihaler|onbrez|ultibro|seebri/i, "CAPSULE_DPI"],
  [/spacer|aerochamber|volumatic/i, "PMDI_SPACER"],
  [/\bmdi\b|evohaler|inhaler|berodual|ventolin/i, "PMDI"],
  [/enoxaparin|clexane/i, "ENOXAPARIN"],
  [/\bpen\b|penfill|flexpen|flextouch|solostar|kwikpen/i, "INSULIN_PEN"],
  [/insulin|mixtard|actrapid|insulatard|humulin/i, "INSULIN_VIAL"],
];
export function guessTechDevice(drugName) {
  const n = String(drugName ?? "");
  if (!n.trim()) return "";
  // ยาพ่นฝอย/ยากิน/ยาน้ำ ไม่ใช่อุปกรณ์ที่ต้องประเมินเทคนิค (เช่น Ventolin nebule, Ventolin syrup)
  if (/nebul|\bneb\b|syr|tab|elixir|solution|sol\b|ยาน้ำ|เม็ด|พ่นฝอย/i.test(n)) return "";
  return TECH_GUESS.find(([re]) => re.test(n))?.[1] ?? "";
}
/** คะแนนเช็กลิสต์ →{ correct, assessed, total, pct } (pct = null ถ้ายังไม่ประเมิน) */
export function techScore(answers, total) {
  const list = Array.isArray(answers) ? answers : [];
  let correct = 0, assessed = 0;
  for (let i = 0; i < total; i++) {
    if (list[i] === "Y") { correct++; assessed++; } else if (list[i] === "N") assessed++;
  }
  return { correct, assessed, total, pct: assessed ? Math.round((correct / assessed) * 100) : null };
}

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
  { value: "ประเมิน/สอนเทคนิคการใช้ยาพิเศษ + ให้สาธิตกลับ", key: "TECH_TEACH", short: "สอนเทคนิคยาพิเศษ" },
  { value: "รายงานความคลาดเคลื่อนทางยา / ความเสี่ยง", key: "ME_REPORT", short: "รายงาน ME" },
  { value: "ติดตามผล / ประเมินซ้ำ", key: "FOLLOW", short: "ติดตามซ้ำ" },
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
  [RISK.TECH]: [INT.TECH_TEACH, INT.FOLLOW],
  [RISK.PEDS]: [INT.DOSE_CALC, INT.CONSULT_MD],
  [RISK.HEPATIC]: [INT.DOSE_CALC, INT.CONSULT_MD],
  [RISK.POLY]: [INT.MEDREC, INT.STOP],
  [RISK.NG]: [INT.NURSE, INT.SWITCH],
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
  [DRP.ADHERENCE]: [INT.COUNSEL, INT.MEDREC, INT.TECH_TEACH],
  [DRP.MEDERROR]: [INT.ME_REPORT, INT.CONSULT_MD, INT.NURSE],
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
    id: "inhaler", icon: "🫁", label: "ยาสูดพ่น ประเมินเทคนิค",
    risks: [RISK.TECH], drps: [], interventions: [INT.TECH_TEACH],
    outcome: "Accepted", severity: 1, values: "", note: "ประเมินและสอนเทคนิคการใช้ยาสูดพ่น", tech: "inhaler",
  },
  {
    id: "insulin-pen", icon: "🖊️", label: "สอนฉีดอินซูลิน",
    risks: [RISK.TECH, RISK.INSULIN], drps: [], interventions: [INT.TECH_TEACH],
    outcome: "Accepted", severity: 1, values: "DTX ... mg/dL", note: "ประเมินและสอนเทคนิคการฉีดอินซูลิน", tech: "INSULIN_PEN",
  },
  {
    id: "tdm", icon: "🧪", label: "TDM / ติดตามระดับยา",
    risks: [RISK.NTI], drps: [DRP.MONITOR], interventions: [INT.LAB, INT.DOSE_ADJ],
    outcome: "Accepted", severity: 2, values: "Vanco trough ... mcg/mL", note: "",
  },
  {
    id: "ivpo", icon: "🔁", label: "IV → PO",
    risks: [RISK.AMS], drps: [DRP.ROUTE], interventions: [INT.IVPO, INT.CONSULT_MD],
    outcome: "Accepted", severity: 1, values: "", note: "อาการคงที่ กินได้ เสนอเปลี่ยนยาฉีดเป็นยากิน",
  },
  {
    id: "ng", icon: "🥄", label: "ยาทางสายยาง / ห้ามบด",
    risks: [RISK.NG], drps: [DRP.ROUTE], interventions: [INT.NURSE, INT.SWITCH],
    outcome: "Accepted", severity: 2, values: "", note: "ยาห้ามบด เสนอเปลี่ยนรูปแบบยาที่ให้ทางสายยางได้",
  },
  {
    id: "mederror", icon: "🚨", label: "Medication error",
    risks: [], drps: [DRP.MEDERROR], interventions: [INT.ME_REPORT, INT.CONSULT_MD],
    outcome: "Accepted", severity: 2, values: "", note: "",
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

/**
 * แม่แบบข้อความ "รายละเอียดสั้น ๆ" ตามประเภท DRP — {drug} = ชื่อยาในฟอร์ม, "..." = ช่องให้กรอก (เคอร์เซอร์ไปที่ ... แรก)
 * เขียนเป็นโครง ปัญหา → เหตุผล → ข้อเสนอ เพื่อให้ข้อความในสรุป HOSxP อ่านเข้าใจตรงกันทั้งทีม
 */
export const DRP_NOTE_TEMPLATES = Object.freeze({
  OVERDOSE: ["{drug} ขนาดยาที่ได้รับ ... สูงเกินไปเมื่อเทียบกับ ... เสนอลดขนาดเป็น ..."],
  SUBDOSE: ["{drug} ขนาดยาที่ได้รับ ... ต่ำกว่าขนาดรักษา เสนอเพิ่มเป็น ... เพื่อ ..."],
  DDI: ["{drug} เกิดปฏิกิริยากับ ... อาจทำให้ ... เสนอ ..."],
  ADR: ["สงสัย ADR จาก {drug}: อาการ ... เริ่มหลังได้ยา ... เสนอ ..."],
  OMISSION: ["{drug} ลืมสั่ง/สั่งซ้ำซ้อนกับ ... เสนอ ..."],
  ROUTE: ["{drug} วิถีการให้ยา/รูปแบบ/ระยะเวลา ... ไม่เหมาะสมเนื่องจาก ... เสนอเปลี่ยนเป็น ..."],
  INDICATION: ["ผู้ป่วยมีภาวะ ... แต่ยังไม่ได้รับยา เสนอเริ่ม ...", "{drug} ไม่มีข้อบ่งใช้ชัดเจน เสนอหยุดยา"],
  SELECTION: ["{drug} ไม่เหมาะสม/มีข้อห้ามใช้เนื่องจาก ... เสนอเปลี่ยนเป็น ..."],
  MONITOR: ["{drug} ยังไม่ได้ติดตาม ... เสนอส่งตรวจ ... วันที่ ..."],
  ADHERENCE: ["ผู้ป่วยใช้ {drug} ไม่ถูกต้อง: ... ให้คำแนะนำ ... และนัดประเมินซ้ำ ..."],
  MEDERROR: ["พบความคลาดเคลื่อนของ {drug} ขั้นตอน ...: ... แก้ไขโดย ..."],
});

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
  { id: "incomplete", label: "🧹 ข้อมูลไม่ครบ", withCount: true },
  { id: "HAD", label: "⚠️ HAD", risk: RISK.HAD },
  { id: "AMS", label: "🦠 AMS", risk: RISK.AMS },
  { id: "WARFARIN", label: "🩸 Warfarin", risk: RISK.WARFARIN },
  { id: "REFER", label: "🚑 ส่งต่อ รพ.แม่ข่าย", risk: RISK.REFER },
  { id: "ADR", label: "🩺 ADR", risk: RISK.ADR },
  { id: "INSULIN", label: "💉 Insulin", risk: RISK.INSULIN },
  { id: "DISCHARGE", label: "📦 เตรียมจำหน่าย/ส่งต่อ", risk: RISK.DISCHARGE },
  { id: "TECH", label: "🫁 ยาเทคนิคพิเศษ", risk: RISK.TECH },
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
