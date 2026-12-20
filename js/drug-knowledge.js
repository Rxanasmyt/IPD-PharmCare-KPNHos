/* =====================================================================
 * js/drug-knowledge.js — ฐานความรู้ยาเพิ่มเติม (ผู้ใหญ่) ใช้ช่วยเตือน/อ้างอิงในหน้าบันทึกการบริบาล
 *
 *   ⚠️ เป็นข้อมูลช่วยจำเบื้องต้น — ทีมเภสัชกรต้องตรวจสอบกับแหล่งอ้างอิงและแนวทางของ รพ. ทุกครั้ง
 *      ระบบไม่เติมขนาดยาให้เอง และไม่บล็อกการบันทึก
 *
 *   แก้ไข/เพิ่มยาได้ที่ตารางด้านล่าง (re = รูปแบบชื่อยา, name = ชื่อที่แสดง, text = ข้อความอ้างอิง)
 *     HEPATIC   — ยาที่ต้องระวัง/ปรับขนาดเมื่อการทำงานของตับบกพร่อง (แท็ก “ตับบกพร่อง”)
 *     PREGNANCY — ยาที่ห้ามใช้/หลีกเลี่ยงในหญิงตั้งครรภ์ (level) + หญิงให้นมบุตร (lact) (แท็ก “ตั้งครรภ์/ให้นมบุตร”)
 *     BEERS     — ยาที่ควรหลีกเลี่ยงในผู้สูงอายุ ≥ 65 ปี (แท็ก “ผู้สูงอายุ” หรืออายุ ≥ 65)
 *     NO_CRUSH  — ยาที่ไม่ควรบด/ต้องระวังเมื่อให้ทางสายยาง (แท็ก “กลืนลำบาก / NG”)
 *     MAX_DAILY — ขนาดยาสูงสุดต่อวัน (mg/วัน) ใช้ตรวจขนาดที่สั่งก่อนบันทึก
 *   ข้อมูลยาเฉพาะของ รพ. เพิ่มได้ที่ ตั้งค่า → Master data → 💊 ยา → 📝 หมายเหตุ (แสดงคู่กับตารางนี้)
 * ===================================================================== */

export const KB_DISCLAIMER = "ข้อมูลอ้างอิงเบื้องต้นสำหรับผู้ใหญ่ — ตรวจสอบกับแหล่งอ้างอิงและแนวทางของ รพ. ก่อนใช้ทุกครั้ง";

/** แหล่งอ้างอิงของแต่ละตาราง (แสดงท้ายกล่องอ้างอิง) */
export const KB_SOURCES = Object.freeze({
  renal: "Lexicomp, Sanford Guide, เอกสารกำกับยา",
  hepatic: "Lexicomp, เอกสารกำกับยา (Child-Pugh)",
  preg: "Briggs’ Drugs in Pregnancy and Lactation, LactMed, Lexicomp",
  beers: "AGS Beers Criteria® 2023",
  crush: "ISMP “Oral Dosage Forms That Should Not Be Crushed”",
  max: "Lexicomp, เอกสารกำกับยา, EMA (metoclopramide/domperidone)",
});

const NSAID = /ibuprofen|diclofenac|naproxen|celecoxib|etoricoxib|piroxicam|meloxicam|indomethacin|mefenamic|ketorolac|parecoxib/;

/** ตับบกพร่อง */
export const HEPATIC = [
  { re: /paracetamol|acetaminophen/, name: "Paracetamol", text: "ตับบกพร่อง/ดื่มสุราเรื้อรัง/ขาดสารอาหาร: จำกัด ≤ 2 g/วัน" },
  { re: /simvastatin|atorvastatin|rosuvastatin|pravastatin|lovastatin/, name: "Statin", text: "ห้ามใช้ในโรคตับระยะ active หรือ transaminase สูงต่อเนื่องโดยไม่ทราบสาเหตุ" },
  { re: /valpro/, name: "Valproate", text: "ห้ามใช้ในโรคตับที่มีนัยสำคัญ (เสี่ยงตับวาย) — ติดตาม LFT/NH3" },
  { re: /metronidazole/, name: "Metronidazole", text: "Child-Pugh C: ลดขนาด 50%" },
  { re: /tramadol/, name: "Tramadol", text: "ตับแข็ง: 50 mg q12h (ไม่ใช้ชนิดออกฤทธิ์นาน)" },
  { re: /morphine|\bmst\b/, name: "Morphine", text: "ลดขนาด/ขยายช่วงให้ยา เฝ้าระวังง่วงซึม อาจกระตุ้น hepatic encephalopathy" },
  { re: /diazepam|alprazolam|clonazepam|chlordiazepoxide/, name: "Benzodiazepine (ออกฤทธิ์นาน)", text: "หลีกเลี่ยงในตับบกพร่องรุนแรง — ถ้าจำเป็นพิจารณา lorazepam" },
  { re: /rivaroxaban|xarelto/, name: "Rivaroxaban", text: "หลีกเลี่ยงใน Child-Pugh B/C หรือมีภาวะเลือดแข็งตัวผิดปกติจากโรคตับ" },
  { re: /apixaban|eliquis/, name: "Apixaban", text: "Child-Pugh C: ไม่แนะนำ · B: ใช้ด้วยความระวัง" },
  { re: /warfarin|orfarin/, name: "Warfarin", text: "ไวต่อยามากขึ้น (ขาด clotting factor) — เริ่มขนาดต่ำ ติดตาม INR ถี่" },
  { re: NSAID, name: "NSAIDs", text: "หลีกเลี่ยงในตับแข็ง (เสี่ยงไตวาย เลือดออก น้ำในท้องเพิ่ม)" },
  { re: /metformin/, name: "Metformin", text: "หลีกเลี่ยงในตับบกพร่องรุนแรง (เสี่ยง lactic acidosis)" },
  { re: /isoniazid|rifampicin|rifampin|pyrazinamide/, name: "ยาวัณโรค (INH/RIF/PZA)", text: "เป็นพิษต่อตับ — ติดตาม LFT; หยุดยาถ้า ALT > 3 เท่า (มีอาการ) หรือ > 5 เท่า (ไม่มีอาการ)" },
  { re: /methotrexate/, name: "Methotrexate", text: "หลีกเลี่ยงในโรคตับเรื้อรัง/ดื่มสุรา" },
  { re: /esomeprazole/, name: "Esomeprazole", text: "Child-Pugh C: สูงสุด 20 mg/วัน" },
  { re: /amiodarone/, name: "Amiodarone", text: "เป็นพิษต่อตับ — ติดตาม LFT; หยุดยาถ้า transaminase > 3 เท่า" },
  { re: /ketoconazole/, name: "Ketoconazole (กิน)", text: "หลีกเลี่ยง (เป็นพิษต่อตับรุนแรง)" },
  { re: /phenytoin/, name: "Phenytoin", text: "albumin ต่ำ → ระดับยาอิสระสูง แปลผลระดับยาด้วยค่าปรับ albumin หรือ free level" },
];

/** ตั้งครรภ์ (level: ห้ามใช้ | หลีกเลี่ยง | ระวัง) / ให้นมบุตร (lact) */
export const PREGNANCY = [
  { re: /warfarin|orfarin/, name: "Warfarin", level: "ห้ามใช้", text: "ทำให้ทารกพิการ (warfarin embryopathy) — ใช้ LMWH แทน (ยกเว้นลิ้นหัวใจเทียมชนิดโลหะตามแนวทาง)", lact: "ใช้ได้ระหว่างให้นมบุตร" },
  { re: /enalapril|lisinopril|captopril|ramipril|perindopril|losartan|valsartan|candesartan|irbesartan|telmisartan/, name: "ACEI / ARB", level: "ห้ามใช้", text: "เป็นพิษต่อไตทารก น้ำคร่ำน้อย (ไตรมาส 2–3) — เปลี่ยนเป็น methyldopa / labetalol / nifedipine", lact: "enalapril/captopril ใช้ได้" },
  { re: /methotrexate/, name: "Methotrexate", level: "ห้ามใช้", text: "ทำให้แท้ง/ทารกพิการ", lact: "ห้ามใช้" },
  { re: /isotretinoin|acitretin/, name: "Retinoid", level: "ห้ามใช้", text: "ทำให้ทารกพิการรุนแรง" },
  { re: /misoprostol|cytotec/, name: "Misoprostol", level: "ห้ามใช้", text: "กระตุ้นการบีบตัวของมดลูก/แท้ง (ยกเว้นใช้ตามข้อบ่งใช้ทางสูติกรรม)" },
  { re: /finasteride|dutasteride/, name: "5α-reductase inhibitor", level: "ห้ามใช้", text: "ทารกเพศชายผิดปกติ — หญิงตั้งครรภ์ไม่ควรจับเม็ดยาที่แตก" },
  { re: /simvastatin|atorvastatin|rosuvastatin|pravastatin|lovastatin/, name: "Statin", level: "หลีกเลี่ยง", text: "ส่วนใหญ่ให้หยุดระหว่างตั้งครรภ์", lact: "หลีกเลี่ยง" },
  { re: /valpro/, name: "Valproate", level: "หลีกเลี่ยง", text: "เสี่ยง neural tube defect และพัฒนาการล่าช้า — ใช้เมื่อไม่มีทางเลือก ให้ folic acid" },
  { re: /phenytoin|carbamazepine|phenobarb/, name: "ยากันชักกลุ่มเหนี่ยวนำเอนไซม์", level: "ระวัง", text: "เสี่ยงทารกพิการ — ใช้เท่าที่จำเป็น ให้ folic acid ติดตามระดับยา" },
  { re: /doxycycline|tetracycline|minocycline/, name: "Tetracycline", level: "หลีกเลี่ยง", text: "หลังอายุครรภ์ ~15 สัปดาห์: ฟัน/กระดูกทารกผิดปกติ", lact: "ใช้ระยะสั้นได้" },
  { re: /ciprofloxacin|levofloxacin|norfloxacin|ofloxacin|moxifloxacin/, name: "Fluoroquinolone", level: "หลีกเลี่ยง", text: "หลีกเลี่ยงถ้ามียาทางเลือกที่ปลอดภัยกว่า" },
  { re: /gentamicin|amikacin|tobramycin|streptomycin/, name: "Aminoglycoside", level: "ระวัง", text: "เสี่ยงพิษต่อหูทารก (โดยเฉพาะ streptomycin) — ใช้เมื่อจำเป็น ติดตามระดับยา" },
  { re: NSAID, name: "NSAIDs", level: "หลีกเลี่ยง", text: "อายุครรภ์ ≥ 20 สัปดาห์: น้ำคร่ำน้อย; ไตรมาส 3: ductus arteriosus ปิดก่อนกำหนด — ใช้ paracetamol แทน", lact: "ibuprofen ใช้ได้" },
  { re: /co-?trimoxazole|bactrim|sulfamethoxazole/, name: "Co-trimoxazole", level: "ระวัง", text: "ไตรมาส 1 (ต้าน folate) และใกล้คลอด (kernicterus) — ใช้เมื่อจำเป็น" },
  { re: /amiodarone/, name: "Amiodarone", level: "หลีกเลี่ยง", text: "ความผิดปกติของต่อมไทรอยด์ทารก", lact: "หลีกเลี่ยง" },
  { re: /spironolactone/, name: "Spironolactone", level: "หลีกเลี่ยง", text: "ฤทธิ์ต้านแอนโดรเจน (ทารกเพศชาย)" },
  { re: /atenolol/, name: "Atenolol", level: "หลีกเลี่ยง", text: "ทารกโตช้าในครรภ์ (IUGR) — ใช้ labetalol แทน" },
  { re: /lithium/, name: "Lithium", level: "ระวัง", text: "ความผิดปกติของหัวใจทารก (Ebstein) — ติดตามระดับยาใกล้ชิด", lact: "หลีกเลี่ยง" },
  { re: /fluconazole/, name: "Fluconazole", level: "ระวัง", text: "หลีกเลี่ยงขนาดสูง/ใช้นานในไตรมาส 1" },
  { re: /codeine|tramadol/, name: "Codeine / Tramadol", level: "ระวัง", text: "ใช้ระยะสั้นเท่าที่จำเป็น", lact: "หลีกเลี่ยง (ทารกได้รับ opioid เกิน ในมารดา ultra-rapid metabolizer)" },
];

/** ผู้สูงอายุ ≥ 65 ปี (Beers) */
export const BEERS = [
  { re: /diazepam|lorazepam|alprazolam|clonazepam|midazolam|chlordiazepoxide/, name: "Benzodiazepine", text: "เพิ่มความเสี่ยงสับสน หกล้ม กระดูกหัก — หลีกเลี่ยง (ยกเว้นถอนสุรา/ชัก)" },
  { re: /zolpidem|zopiclone/, name: "Z-drug", text: "เพิ่มความเสี่ยงหกล้ม/สับสน — หลีกเลี่ยง" },
  { re: /chlorpheniramine|cpm\b|hydroxyzine|diphenhydramine|dimenhydrinate|promethazine|cyproheptadine/, name: "Antihistamine รุ่นที่ 1", text: "ฤทธิ์ anticholinergic สูง (สับสน ท้องผูก ปัสสาวะคั่ง) — หลีกเลี่ยง" },
  { re: /amitriptyline|nortriptyline|imipramine/, name: "TCA", text: "ฤทธิ์ anticholinergic ง่วงซึม ความดันต่ำเมื่อลุกยืน — หลีกเลี่ยง" },
  { re: /glibenclamide|glyburide|daonil|glimepiride/, name: "Sulfonylurea (ออกฤทธิ์นาน)", text: "เสี่ยงน้ำตาลต่ำนาน — หลีกเลี่ยง พิจารณา glipizide/gliclazide" },
  { re: NSAID, name: "NSAIDs", text: "หลีกเลี่ยงการใช้ต่อเนื่อง (เลือดออกในทางเดินอาหาร ไตวาย) — ถ้าจำเป็นให้ร่วมกับ PPI" },
  { re: /metoclopramide/, name: "Metoclopramide", text: "เสี่ยง extrapyramidal/tardive dyskinesia — หลีกเลี่ยง (ยกเว้น gastroparesis)" },
  { re: /orphenadrine|methocarbamol|carisoprodol|cyclobenzaprine|tolperisone/, name: "ยาคลายกล้ามเนื้อ", text: "ฤทธิ์ anticholinergic ง่วงซึม ได้ผลน้อย — หลีกเลี่ยง" },
  { re: /\b(?:sliding scale|rI\s*scale)\b/i, name: "Insulin sliding scale", text: "ใช้ sliding scale อย่างเดียวเสี่ยงน้ำตาลต่ำ — ใช้ basal/bolus แทน" },
  { re: /digoxin/, name: "Digoxin", text: "ไม่ควรเกิน 0.125 mg/วัน (เสี่ยงพิษ)" },
  { re: /nitrofurantoin/, name: "Nitrofurantoin", text: "หลีกเลี่ยงเมื่อ CrCl < 30 หรือใช้ระยะยาว" },
  { re: /omeprazole|esomeprazole|lansoprazole|pantoprazole|rabeprazole/, name: "PPI", text: "หลีกเลี่ยงการใช้ > 8 สัปดาห์โดยไม่มีข้อบ่งใช้ (C. difficile กระดูกพรุน)" },
  { re: /haloperidol|quetiapine|risperidone|olanzapine/, name: "Antipsychotic", text: "หลีกเลี่ยงใช้รักษา delirium/พฤติกรรมในสมองเสื่อม (เพิ่มอัตราเสียชีวิต/stroke) เว้นแต่ไม่มีทางเลือก" },
  { re: /aspirin/, name: "Aspirin (ป้องกันปฐมภูมิ)", text: "หลีกเลี่ยงการเริ่มเพื่อป้องกันโรคหัวใจปฐมภูมิ (เสี่ยงเลือดออก)" },
];

/** ห้ามบด / ระวังเมื่อให้ทางสายยาง */
export const NO_CRUSH = [
  { re: /\b(?:sr|er|xr|cr|mr|xl|la|cd)\b|retard|chrono|slow|sustained|extended|modified|controlled/, name: "ยาออกฤทธิ์นาน (SR/ER/CR/MR)", text: "ห้ามบด — ยาออกฤทธิ์ทันทีปริมาณมาก; เปลี่ยนเป็นชนิดออกฤทธิ์ทันทีแบ่งให้หลายครั้ง" },
  { re: /\b(?:ec|e\.c\.|gr)\b|enteric/, name: "ยาเม็ดเคลือบลำไส้ (EC)", text: "ห้ามบด — ยาถูกกรดทำลาย/ระคายกระเพาะ" },
  { re: /omeprazole|esomeprazole|lansoprazole|pantoprazole|rabeprazole/, name: "PPI", text: "ห้ามบดเม็ด/เม็ดยาในแคปซูล — แกะแคปซูลผสมน้ำผลไม้รสเปรี้ยว (ไม่บด) หรือใช้ยาน้ำ/IV; ชนิด MUPS กระจายในน้ำได้" },
  { re: /bisacodyl/, name: "Bisacodyl", text: "เม็ดเคลือบลำไส้ ห้ามบด — ใช้ชนิดเหน็บแทน" },
  { re: /valpro/, name: "Sodium valproate", text: "เม็ดชนิดเคลือบ/ออกฤทธิ์นาน ห้ามบด — ใช้ยาน้ำ (syrup) แทน" },
  { re: /theophylline/, name: "Theophylline", text: "ถ้าเป็นชนิดออกฤทธิ์นาน (SR) ห้ามบด — ใช้ aminophylline หรือชนิดออกฤทธิ์ทันที" },
  { re: /tamsulosin/, name: "Tamsulosin", text: "ชนิดออกฤทธิ์นาน (MR) ห้ามบด/เคี้ยว" },
  { re: /\bmst\b|morphine.*(?:cr|sr|continus)/, name: "Morphine ชนิดออกฤทธิ์นาน (MST)", text: "ห้ามบด — เสี่ยง opioid เกินขนาด; ใช้ morphine ชนิดออกฤทธิ์ทันที/ยาน้ำ" },
  { re: /potassium chloride.*(?:tab|500)|slow-?k|kcl.*tab/, name: "Potassium chloride เม็ด", text: "เม็ดชนิดออกฤทธิ์นาน ห้ามบด (ระคายเคืองทางเดินอาหาร) — ใช้ Elixir KCl แทน" },
  { re: /nifedipine/, name: "Nifedipine", text: "ถ้าเป็นชนิดออกฤทธิ์นาน (SR/retard) ห้ามบด — ความดันตกเร็ว" },
  { re: /finasteride|dutasteride/, name: "Finasteride / Dutasteride", text: "ห้ามบด/แกะ — หญิงตั้งครรภ์ไม่ควรสัมผัส" },
  { re: /phenytoin/, name: "Phenytoin (ให้ทางสายยาง)", text: "ยาจับกับอาหารทางสายยาง — หยุดอาหาร 1–2 ชม. ก่อน-หลังให้ยา ติดตามระดับยา" },
];

/**
 * ขนาดยาสูงสุดต่อวัน (ผู้ใหญ่) หน่วย mg/วัน — ใช้ตรวจขนาดที่สั่งเท่านั้น (ไม่ใช้เติมขนาดยา)
 *   ใช้กับยาที่ชื่อตรงเท่านั้น และเมื่ออ่านขนาด + ความถี่ได้ชัดเจน
 */
export const MAX_DAILY = [
  { re: /paracetamol|acetaminophen/, name: "Paracetamol", max: 4000, note: "ตับบกพร่อง/ดื่มสุรา ≤ 2000 mg" },
  { re: /ibuprofen/, name: "Ibuprofen", max: 3200 },
  { re: /diclofenac/, name: "Diclofenac", max: 150 },
  { re: /naproxen/, name: "Naproxen", max: 1500 },
  { re: /tramadol/, name: "Tramadol", max: 400, note: "CrCl < 30 ≤ 200 mg · อายุ > 75 ปี ≤ 300 mg" },
  { re: /codeine/, name: "Codeine", max: 240 },
  { re: /metoclopramide/, name: "Metoclopramide", max: 30, note: "ไม่เกิน 0.5 mg/kg/วัน ใช้ ≤ 5 วัน" },
  { re: /domperidone/, name: "Domperidone", max: 30, note: "ใช้ระยะสั้น ≤ 7 วัน" },
  { re: /allopurinol/, name: "Allopurinol", max: 800 },
  { re: /metformin/, name: "Metformin", max: 2550 },
  { re: /glipizide/, name: "Glipizide", max: 40 },
  { re: /glibenclamide|glyburide/, name: "Glibenclamide", max: 20 },
  { re: /simvastatin/, name: "Simvastatin", max: 40, note: "80 mg เฉพาะผู้ที่ใช้มานานโดยไม่มี myopathy" },
  { re: /atorvastatin/, name: "Atorvastatin", max: 80 },
  { re: /rosuvastatin/, name: "Rosuvastatin", max: 40 },
  { re: /amlodipine/, name: "Amlodipine", max: 10 },
  { re: /enalapril/, name: "Enalapril", max: 40 },
  { re: /losartan/, name: "Losartan", max: 100 },
  { re: /gabapentin/, name: "Gabapentin", max: 3600 },
  { re: /pregabalin/, name: "Pregabalin", max: 600 },
  { re: /levetiracetam/, name: "Levetiracetam", max: 3000 },
  { re: /ceftriaxone/, name: "Ceftriaxone", max: 4000 },
  { re: /ciprofloxacin/, name: "Ciprofloxacin", max: 1500, note: "IV สูงสุด 1200 mg/วัน" },
  { re: /levofloxacin/, name: "Levofloxacin", max: 750 },
  { re: /loperamide/, name: "Loperamide", max: 16 },
  { re: /escitalopram/, name: "Escitalopram", max: 20, note: "อายุ > 65 ปี ≤ 10 mg" },
  { re: /sertraline/, name: "Sertraline", max: 200 },
  { re: /quetiapine/, name: "Quetiapine", max: 800 },
  { re: /colchicine/, name: "Colchicine", max: 1.8, note: "ป้องกันกำเริบ ≤ 1.2 mg/วัน · ลดขนาดเมื่อไตบกพร่อง" },
  { re: /bisoprolol/, name: "Bisoprolol", max: 20 },
  { re: /carbamazepine/, name: "Carbamazepine", max: 1600 },
];

const low = (x) => String(x ?? "").toLowerCase();

/** ข้อมูลยาเฉพาะของ รพ. (หมายเหตุใน Master data) */
export function hospitalNotes(names, masterDrugs = []) {
  const list = (names ?? []).map(low).filter(Boolean);
  const out = [];
  for (const d of masterDrugs ?? []) {
    const note = String(d?.note ?? "").trim();
    if (!note) continue;
    const n = low(d.name);
    if (list.some((x) => x === n || x.startsWith(`${n} `) || n.startsWith(`${x} `))) out.push({ name: d.name, text: note });
  }
  return out;
}

/**
 * ข้อมูลอ้างอิงที่เกี่ยวข้องกับยาและบริบทของผู้ป่วย
 * @param {string[]} names ชื่อยา
 * @param {{hepatic?: boolean, preg?: boolean, geri?: boolean, ng?: boolean, masterDrugs?: object[]}} ctx
 * @returns {{kind: string, title: string, rows: {name: string, text: string, level?: string}[], source: string}[]}
 */
export function drugKnowledgeFor(names, ctx = {}) {
  const text = (names ?? []).map(low).filter(Boolean);
  if (!text.length) return [];
  const pick = (table, map = (d) => ({ name: d.name, text: d.text })) => {
    const out = [];
    for (const d of table) if (text.some((t) => d.re.test(t)) && !out.some((o) => o.name === d.name)) out.push(map(d));
    return out;
  };
  const groups = [];
  const hosp = hospitalNotes(names, ctx.masterDrugs);
  if (hosp.length) groups.push({ kind: "hosp", title: "🏥 ข้อมูลยาของ รพ.", rows: hosp, source: "ตั้งค่า → Master data (ผู้ดูแลระบบ)" });
  if (ctx.hepatic) { const r = pick(HEPATIC); if (r.length) groups.push({ kind: "hepatic", title: "🟤 ตับบกพร่อง", rows: r, source: KB_SOURCES.hepatic }); }
  if (ctx.preg) {
    const r = pick(PREGNANCY, (d) => ({ name: d.name, level: d.level, text: d.text + (d.lact ? ` · ให้นมบุตร: ${d.lact}` : "") }));
    if (r.length) groups.push({ kind: "preg", title: "🤰 ตั้งครรภ์ / ให้นมบุตร", rows: r, source: KB_SOURCES.preg });
  }
  if (ctx.geri) { const r = pick(BEERS); if (r.length) groups.push({ kind: "beers", title: "👴 ผู้สูงอายุ (Beers)", rows: r, source: KB_SOURCES.beers }); }
  if (ctx.ng) { const r = pick(NO_CRUSH); if (r.length) groups.push({ kind: "crush", title: "🥄 กลืนลำบาก / ให้ทางสายยาง", rows: r, source: KB_SOURCES.crush }); }
  return groups;
}

/** ขนาดสูงสุดต่อวันของยา (ตารางแรกที่ตรง) หรือ null */
export function maxDailyFor(name) {
  const t = low(name);
  return t ? MAX_DAILY.find((d) => d.re.test(t)) ?? null : null;
}
