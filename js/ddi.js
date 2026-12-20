/* =====================================================================
 * js/ddi.js — คู่ยาที่มีปฏิกิริยาระหว่างยา (DDI) ที่พบบ่อยในผู้ป่วยใน
 *   ใช้ช่วยเติมฟอร์มจาก SOAP: พบยา 2 ตัวในคู่นี้ → เลือก DRP "Drug Interaction" + เติมยาคู่ ระดับ ผลที่อาจเกิด แนวทาง
 *   ⚠️ เป็นข้อมูลช่วยจำเบื้องต้น — เภสัชกรต้องประเมินความเกี่ยวข้องทางคลินิกเองทุกครั้ง
 *   แก้/เพิ่มคู่ยาได้ที่ตาราง DDI_PAIRS (a, b = regex ชื่อยา · level = Contraindicated/Major/Moderate/Minor
 *   · effect = ผลที่อาจเกิด/กลไก · manage = ตัวเลือกแนวทางในแบบฟอร์ม DDI)
 * ===================================================================== */

const STOP = "หยุด/เปลี่ยนยา", DOSE = "ปรับขนาดยา", SPACE = "เว้นระยะเวลาการให้ยา", MON = "ติดตามอาการ/ค่าแล็บ";
const NSAID = /ibuprofen|diclofenac|naproxen|celecoxib|etoricoxib|piroxicam|meloxicam|indomethacin|mefenamic|ketorolac|parecoxib/;
const ACEI_ARB = /enalapril|lisinopril|captopril|ramipril|perindopril|losartan|valsartan|candesartan|irbesartan|telmisartan/;
const SSRI_TCA = /fluoxetine|sertraline|paroxetine|escitalopram|citalopram|fluvoxamine|amitriptyline|nortriptyline|imipramine|venlafaxine|duloxetine/;
const MACROLIDE = /clarithromycin|erythromycin/;
const AZOLE = /fluconazole|itraconazole|ketoconazole|voriconazole/;
const QUINOLONE = /ciprofloxacin|levofloxacin|norfloxacin|ofloxacin|moxifloxacin/;
const CATION = /calcium carbonate|calcium acetate|ferrous|iron|antacid|aluminium|aluminum|magnesium hydroxide|alum milk|zinc|sucralfate|sevelamer/;

/** @type {{a: RegExp, b: RegExp, level: string, effect: string, manage: string[]}[]} */
export const DDI_PAIRS = [
  // ยาต้านการแข็งตัวของเลือด
  { a: /warfarin|orfarin/, b: /amiodarone/, level: "Major", effect: "เพิ่มฤทธิ์ warfarin (ยับยั้ง CYP2C9) เพิ่ม INR เสี่ยงเลือดออก", manage: [DOSE, MON] },
  { a: /warfarin|orfarin/, b: /co-?trimoxazole|bactrim|sulfamethoxazole/, level: "Major", effect: "เพิ่ม INR เสี่ยงเลือดออก", manage: [STOP, MON] },
  { a: /warfarin|orfarin/, b: /metronidazole/, level: "Major", effect: "เพิ่ม INR เสี่ยงเลือดออก", manage: [DOSE, MON] },
  { a: /warfarin|orfarin/, b: AZOLE, level: "Major", effect: "เพิ่ม INR เสี่ยงเลือดออก (ยับยั้ง CYP2C9/3A4)", manage: [DOSE, MON] },
  { a: /warfarin|orfarin/, b: NSAID, level: "Major", effect: "เสี่ยงเลือดออกในทางเดินอาหารเพิ่มขึ้น", manage: [STOP, MON] },
  { a: /warfarin|orfarin/, b: /aspirin|clopidogrel|ticagrelor/, level: "Major", effect: "เสี่ยงเลือดออกเพิ่มขึ้น", manage: [MON] },
  { a: /warfarin|orfarin/, b: QUINOLONE, level: "Moderate", effect: "อาจเพิ่ม INR", manage: [MON] },
  { a: /warfarin|orfarin/, b: MACROLIDE, level: "Moderate", effect: "อาจเพิ่ม INR", manage: [MON] },
  { a: /warfarin|orfarin/, b: /rifampicin|rifampin/, level: "Major", effect: "ลดฤทธิ์ warfarin (เหนี่ยวนำเอนไซม์) INR ลดลง", manage: [DOSE, MON] },
  { a: /warfarin|orfarin/, b: /carbamazepine|phenytoin|phenobarb/, level: "Major", effect: "ระดับ warfarin เปลี่ยนแปลง (ส่วนใหญ่ลด INR)", manage: [DOSE, MON] },
  { a: /enoxaparin|heparin|rivaroxaban|apixaban|dabigatran/, b: NSAID, level: "Major", effect: "เสี่ยงเลือดออกเพิ่มขึ้น", manage: [STOP, MON] },
  { a: /clopidogrel/, b: /omeprazole|esomeprazole/, level: "Moderate", effect: "ลดการเปลี่ยน clopidogrel เป็นรูปออกฤทธิ์ (CYP2C19)", manage: [STOP] },
  // Statin
  { a: /simvastatin|lovastatin/, b: MACROLIDE, level: "Contraindicated", effect: "เพิ่มระดับ statin มาก เสี่ยง myopathy/rhabdomyolysis", manage: [STOP] },
  { a: /simvastatin|lovastatin/, b: /itraconazole|ketoconazole|voriconazole/, level: "Contraindicated", effect: "เพิ่มระดับ statin มาก เสี่ยง rhabdomyolysis", manage: [STOP] },
  { a: /simvastatin/, b: /amiodarone|diltiazem|verapamil/, level: "Major", effect: "เพิ่มระดับ simvastatin เสี่ยง myopathy (จำกัดขนาด simvastatin)", manage: [DOSE] },
  { a: /atorvastatin/, b: MACROLIDE, level: "Major", effect: "เพิ่มระดับ atorvastatin เสี่ยง myopathy", manage: [DOSE, MON] },
  { a: /statin/, b: /gemfibrozil/, level: "Major", effect: "เสี่ยง myopathy/rhabdomyolysis", manage: [STOP] },
  { a: /colchicine/, b: MACROLIDE, level: "Contraindicated", effect: "เพิ่มระดับ colchicine เสี่ยงพิษ (โดยเฉพาะไต/ตับบกพร่อง)", manage: [STOP] },
  // Digoxin / หัวใจ
  { a: /digoxin/, b: /amiodarone/, level: "Major", effect: "เพิ่มระดับ digoxin เสี่ยงพิษ digoxin", manage: [DOSE, MON] },
  { a: /digoxin/, b: /verapamil|clarithromycin|erythromycin|itraconazole/, level: "Major", effect: "เพิ่มระดับ digoxin", manage: [DOSE, MON] },
  { a: /digoxin/, b: /furosemide|hydrochlorothiazide|hctz/, level: "Moderate", effect: "K/Mg ต่ำจากยาขับปัสสาวะ เพิ่มความเสี่ยงพิษ digoxin", manage: [MON] },
  { a: /sildenafil|tadalafil/, b: /isosorbide|nitroglycerin|glyceryl trinitrate/, level: "Contraindicated", effect: "ความดันต่ำรุนแรง", manage: [STOP] },
  { a: /verapamil|diltiazem/, b: /propranolol|atenolol|metoprolol|bisoprolol|carvedilol/, level: "Major", effect: "หัวใจเต้นช้า/AV block ความดันต่ำ", manage: [MON] },
  // โพแทสเซียมสูง
  { a: /spironolactone|eplerenone/, b: ACEI_ARB, level: "Major", effect: "เสี่ยง K สูง (โดยเฉพาะไตบกพร่อง)", manage: [MON] },
  { a: /spironolactone|eplerenone|amiloride/, b: /potassium chloride|kcl|elixir kcl|k-?chlor/, level: "Major", effect: "เสี่ยง K สูง", manage: [STOP, MON] },
  { a: ACEI_ARB, b: /potassium chloride|kcl|k-?chlor/, level: "Moderate", effect: "เสี่ยง K สูง", manage: [MON] },
  { a: ACEI_ARB, b: NSAID, level: "Moderate", effect: "ลดการทำงานของไต ลดฤทธิ์ลดความดัน เสี่ยง K สูง", manage: [MON] },
  { a: /co-?trimoxazole|bactrim|sulfamethoxazole|trimethoprim/, b: /spironolactone|enalapril|lisinopril|captopril|losartan|valsartan/, level: "Major", effect: "เสี่ยง K สูง", manage: [MON] },
  // ยาอื่น
  { a: /methotrexate/, b: /co-?trimoxazole|bactrim|sulfamethoxazole|trimethoprim/, level: "Contraindicated", effect: "เพิ่มพิษ methotrexate (กดไขกระดูก)", manage: [STOP] },
  { a: /methotrexate/, b: NSAID, level: "Major", effect: "เพิ่มระดับ/พิษ methotrexate", manage: [MON] },
  { a: /allopurinol/, b: /azathioprine|mercaptopurine/, level: "Major", effect: "เพิ่มพิษ azathioprine (กดไขกระดูก) — ลดขนาด azathioprine", manage: [DOSE, MON] },
  { a: /theophylline|aminophylline/, b: /ciprofloxacin|clarithromycin|erythromycin|fluvoxamine/, level: "Major", effect: "เพิ่มระดับ theophylline เสี่ยงพิษ (ชัก หัวใจเต้นผิดจังหวะ)", manage: [DOSE, MON] },
  { a: /phenytoin/, b: /fluconazole|voriconazole/, level: "Major", effect: "เพิ่มระดับ phenytoin", manage: [MON] },
  { a: /carbamazepine/, b: MACROLIDE, level: "Major", effect: "เพิ่มระดับ carbamazepine", manage: [MON] },
  { a: /valpro/, b: /meropenem|imipenem|ertapenem|doripenem/, level: "Major", effect: "ระดับ valproate ลดลงมาก เสี่ยงชัก", manage: [STOP] },
  { a: /lithium/, b: new RegExp(`${NSAID.source}|${ACEI_ARB.source}|hydrochlorothiazide|hctz`), level: "Major", effect: "เพิ่มระดับ lithium เสี่ยงพิษ", manage: [MON] },
  { a: /tramadol/, b: SSRI_TCA, level: "Major", effect: "เสี่ยง serotonin syndrome / ชัก", manage: [MON] },
  { a: SSRI_TCA, b: /linezolid/, level: "Contraindicated", effect: "เสี่ยง serotonin syndrome", manage: [STOP] },
  { a: /glibenclamide|glipizide|gliclazide/, b: /fluconazole|co-?trimoxazole|bactrim/, level: "Moderate", effect: "เสี่ยงน้ำตาลในเลือดต่ำ", manage: [MON] },
  { a: /domperidone|haloperidol|ondansetron|amiodarone|quetiapine/, b: /clarithromycin|erythromycin|levofloxacin|moxifloxacin|azithromycin|fluconazole/, level: "Major", effect: "เสริมฤทธิ์ QT prolongation เสี่ยง torsades de pointes", manage: [MON] },
  { a: QUINOLONE, b: CATION, level: "Moderate", effect: "ลดการดูดซึมยาปฏิชีวนะ (จับกับประจุบวก)", manage: [SPACE] },
  { a: /doxycycline|tetracycline/, b: CATION, level: "Moderate", effect: "ลดการดูดซึมยาปฏิชีวนะ (จับกับประจุบวก)", manage: [SPACE] },
  { a: /levothyroxine|thyroxine/, b: CATION, level: "Moderate", effect: "ลดการดูดซึม levothyroxine", manage: [SPACE] },
  { a: /rifampicin|rifampin/, b: /efavirenz|nevirapine|lopinavir|ritonavir|dolutegravir/, level: "Major", effect: "ลดระดับยาต้านไวรัส", manage: [DOSE, STOP] },
  // เพิ่มเติม
  { a: /ciprofloxacin/, b: /tizanidine/, level: "Contraindicated", effect: "เพิ่มระดับ tizanidine มาก ความดันต่ำ ง่วงซึมรุนแรง", manage: [STOP] },
  { a: /domperidone/, b: /ketoconazole|itraconazole|voriconazole|clarithromycin|erythromycin/, level: "Contraindicated", effect: "เพิ่มระดับ domperidone (ยับยั้ง CYP3A4) เสี่ยง QT prolongation", manage: [STOP] },
  { a: /colchicine/, b: /ketoconazole|itraconazole|voriconazole|verapamil|diltiazem|cyclosporin/, level: "Major", effect: "เพิ่มระดับ colchicine (CYP3A4/P-gp) เสี่ยงพิษ", manage: [DOSE, MON] },
  { a: /rifampicin|rifampin/, b: /voriconazole|itraconazole|ketoconazole/, level: "Contraindicated", effect: "ลดระดับยาต้านเชื้อรามาก (เหนี่ยวนำเอนไซม์)", manage: [STOP] },
  { a: /morphine|fentanyl|tramadol|codeine|oxycodone|pethidine|methadone/, b: /diazepam|lorazepam|midazolam|alprazolam|clonazepam|phenobarb/, level: "Major", effect: "กดการหายใจ/ง่วงซึมรุนแรง (opioid + benzodiazepine)", manage: [DOSE, MON] },
  { a: /enalapril|lisinopril|captopril|ramipril|perindopril/, b: /losartan|valsartan|candesartan|irbesartan|telmisartan/, level: "Major", effect: "ใช้ ACEI ร่วม ARB: เสี่ยง K สูง ไตวายเฉียบพลัน ความดันต่ำ (ไม่มีประโยชน์เพิ่ม)", manage: [STOP] },
  { a: /metoclopramide/, b: /levodopa|haloperidol|risperidone|olanzapine|quetiapine/, level: "Major", effect: "ต้านฤทธิ์ dopamine / เพิ่มอาการ extrapyramidal", manage: [STOP, MON] },
  { a: /aspirin/, b: NSAID, level: "Moderate", effect: "เสี่ยงเลือดออกในทางเดินอาหาร; ibuprofen ลดฤทธิ์ต้านเกล็ดเลือดของ aspirin", manage: [SPACE, MON] },
  { a: SSRI_TCA, b: new RegExp(`${NSAID.source}|aspirin|clopidogrel|warfarin|orfarin`), level: "Moderate", effect: "เสี่ยงเลือดออกเพิ่มขึ้น (SSRI ลด serotonin ในเกล็ดเลือด)", manage: [MON] },
  { a: /enoxaparin|heparin|rivaroxaban|apixaban|dabigatran/, b: /aspirin|clopidogrel|ticagrelor/, level: "Moderate", effect: "เสี่ยงเลือดออกเพิ่มขึ้น", manage: [MON] },
  { a: /vancomycin/, b: /gentamicin|amikacin|tobramycin|amphotericin/, level: "Major", effect: "เพิ่มพิษต่อไต (และหู)", manage: [MON] },
  { a: /vancomycin/, b: /piperacillin|tazocin|pip\/?tazo/, level: "Moderate", effect: "เพิ่มความเสี่ยงไตวายเฉียบพลัน", manage: [MON] },
  { a: /furosemide/, b: /gentamicin|amikacin|tobramycin/, level: "Moderate", effect: "เพิ่มพิษต่อหู/ไต", manage: [MON] },
  { a: /ceftriaxone/, b: /calcium gluconate|calcium chloride/, level: "Major", effect: "ตะกอน ceftriaxone-calcium: ทารกแรกเกิดห้ามให้ร่วมกัน; ผู้ใหญ่ห้ามให้ในสายเดียวกันพร้อมกัน", manage: [SPACE] },
];

/**
 * หาคู่ยาที่มี DDI จากรายชื่อยา (ชื่อตามบัญชียา รพ.)
 * @param {string[]} names
 * @returns {{a: string, b: string, level: string, effect: string, manage: string[]}[]} เรียงระดับรุนแรงก่อน
 */
export function findDdiPairs(names) {
  const list = [...new Set((names ?? []).map((n) => String(n ?? "").trim()).filter(Boolean))];
  const out = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = 0; j < list.length; j++) {
      if (i === j) continue;
      const x = list[i].toLowerCase(), y = list[j].toLowerCase();
      for (const p of DDI_PAIRS) {
        if (!(p.a.test(x) && p.b.test(y))) continue;
        if (p.a.test(y) && p.b.test(x) && j < i) continue; // คู่สมมาตร — นับครั้งเดียว
        if (out.some((o) => (o.a === list[i] && o.b === list[j]) || (o.a === list[j] && o.b === list[i]))) continue;
        out.push({ a: list[i], b: list[j], level: p.level, effect: p.effect, manage: p.manage.slice() });
      }
    }
  }
  const rank = { Contraindicated: 0, Major: 1, Moderate: 2, Minor: 3 };
  return out.sort((p, q) => rank[p.level] - rank[q.level]);
}
