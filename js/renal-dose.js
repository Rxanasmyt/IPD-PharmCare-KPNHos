/* =====================================================================
 * js/renal-dose.js — ข้อมูลอ้างอิงการปรับขนาดยาตามการทำงานของไต (ผู้ใหญ่)
 *
 *   ⚠️ เป็นข้อมูลอ้างอิงเบื้องต้นเพื่อช่วยเตือนเท่านั้น — ทีมเภสัชกรต้องตรวจสอบกับแหล่งอ้างอิง
 *      (เช่น Lexicomp, Sanford, เอกสารกำกับยา) และแนวทางของ รพ. ก่อนใช้ทุกครั้ง
 *   ระบบไม่เติมขนาดยาแนะนำให้เอง — แสดงเป็นกล่องอ้างอิงใต้ชื่อยาเมื่อทราบ CrCl
 *
 *   แก้ไข/เพิ่มยาได้ที่ตาราง RENAL_DOSE ด้านล่าง:
 *     re    = รูปแบบชื่อยา (ชื่อสามัญ/ชื่อการค้า) ที่จับได้
 *     name  = ชื่อที่แสดง
 *     basis = ค่าที่ใช้ตัดสิน (ค่าเริ่มต้น CrCl)
 *     usual = ขนาดปกติ (ไตปกติ) ที่ใช้เทียบ
 *     bands = [{ lt, text }] เรียงจากค่ามาก → น้อย; ใช้แถวที่ CrCl < lt ต่ำสุดที่เข้าเงื่อนไข
 *     note  = หมายเหตุเพิ่มเติม (ถ้ามี)
 * ===================================================================== */

import { isTopical } from "./clinical-parse.js";

export const RENAL_DOSE_DISCLAIMER = "ข้อมูลอ้างอิงเบื้องต้นสำหรับผู้ใหญ่ — ตรวจสอบกับแหล่งอ้างอิงและแนวทางของ รพ. ก่อนใช้ทุกครั้ง";

export const RENAL_DOSE = [
  { re: /vancomycin/i, name: "Vancomycin", usual: "15–20 mg/kg IV q8–12h",
    bands: [{ lt: 50, text: "ขยายช่วงให้ยา (q24h หรือนานกว่า) ปรับตามระดับยา/AUC" }, { lt: 20, text: "ให้ loading dose แล้วให้ต่อตามระดับยา (TDM)" }] },
  { re: /enoxaparin|clexane/i, name: "Enoxaparin", usual: "รักษา 1 mg/kg SC q12h · ป้องกัน 40 mg SC OD",
    bands: [{ lt: 30, text: "รักษา 1 mg/kg SC OD · ป้องกัน 30 mg SC OD" }], note: "พิจารณาติดตาม anti-Xa" },
  { re: /gabapentin|neurontin/i, name: "Gabapentin", usual: "900–3600 mg/วัน",
    bands: [{ lt: 60, text: "400–1400 mg/วัน แบ่งให้วันละ 2 ครั้ง" }, { lt: 30, text: "200–700 mg/วัน วันละครั้ง" }, { lt: 15, text: "100–300 mg/วัน" }] },
  { re: /pregabalin|lyrica/i, name: "Pregabalin", usual: "150–600 mg/วัน",
    bands: [{ lt: 60, text: "75–300 mg/วัน" }, { lt: 30, text: "25–150 mg/วัน" }, { lt: 15, text: "25–75 mg/วัน" }] },
  { re: /metformin/i, name: "Metformin", basis: "eGFR", usual: "สูงสุด 2000–2550 mg/วัน",
    bands: [{ lt: 45, text: "ไม่เริ่มใหม่ · ถ้าใช้อยู่ สูงสุด 1000 mg/วัน" }, { lt: 30, text: "ห้ามใช้ (contraindicated)" }] },
  { re: /ciprofloxacin|cipro/i, name: "Ciprofloxacin", usual: "PO 500–750 mg q12h / IV 400 mg q8–12h",
    bands: [{ lt: 50, text: "PO 250–500 mg q12h" }, { lt: 30, text: "PO 250–500 mg q18–24h / IV 200–400 mg q18–24h" }] },
  { re: /levofloxacin|cravit/i, name: "Levofloxacin", usual: "750 mg q24h",
    bands: [{ lt: 50, text: "750 mg q48h (สูตร 500 mg: 500 mg ครั้งแรก แล้ว 250 mg q24h)" }, { lt: 20, text: "750 mg ครั้งแรก แล้ว 500 mg q48h (สูตร 500 mg: 250 mg q48h)" }] },
  { re: /co-?trimoxazole|bactrim|sulfamethoxazole|smx/i, name: "Co-trimoxazole", usual: "ตามข้อบ่งใช้",
    bands: [{ lt: 30, text: "ลดขนาด 50%" }, { lt: 15, text: "หลีกเลี่ยง (ถ้าจำเป็น ลด 50% และติดตาม K/SCr)" }] },
  { re: /(?<!val)(?:acyclovir|aciclovir)/i, name: "Acyclovir (IV)", usual: "5–10 mg/kg IV q8h",
    bands: [{ lt: 50, text: "5–10 mg/kg q12h" }, { lt: 25, text: "5–10 mg/kg q24h" }, { lt: 10, text: "2.5–5 mg/kg q24h" }] },
  { re: /ceftazidime|fortum/i, name: "Ceftazidime", usual: "1–2 g IV q8h",
    bands: [{ lt: 51, text: "1 g q12h" }, { lt: 31, text: "1 g q24h" }, { lt: 16, text: "500 mg q24h" }, { lt: 6, text: "500 mg q48h" }] },
  { re: /cefazolin/i, name: "Cefazolin", usual: "1–2 g IV q8h",
    bands: [{ lt: 35, text: "50% ของขนาดปกติ q12h" }, { lt: 11, text: "50% ของขนาดปกติ q18–24h" }] },
  { re: /meropenem|meronem/i, name: "Meropenem", usual: "1 g IV q8h",
    bands: [{ lt: 51, text: "1 g q12h" }, { lt: 26, text: "500 mg q12h" }, { lt: 10, text: "500 mg q24h" }] },
  { re: /ertapenem|invanz/i, name: "Ertapenem", usual: "1 g IV OD",
    bands: [{ lt: 31, text: "500 mg OD" }] },
  { re: /piperacillin|tazocin|pip\/?tazo/i, name: "Piperacillin/tazobactam", usual: "4.5 g IV q6–8h",
    bands: [{ lt: 40, text: "2.25 g q6h (pneumonia 3.375 g q6h)" }, { lt: 20, text: "2.25 g q8h (pneumonia 2.25 g q6h)" }] },
  { re: /amoxicillin\s*\/?\s*clav|augmentin|amoxiclav|co-?amoxiclav/i, name: "Amoxicillin/clavulanate", usual: "PO 500–875 mg q12h / IV 1.2 g q8h",
    bands: [{ lt: 30, text: "PO 250–500 mg q12h (ไม่ใช้เม็ด 875 mg) / IV 1.2 g ครั้งแรก แล้ว 600 mg q12h" }, { lt: 10, text: "PO 250–500 mg q24h / IV 1.2 g ครั้งแรก แล้ว 600 mg q24h" }] },
  { re: /allopurinol/i, name: "Allopurinol", usual: "เริ่ม 100 mg/วัน ปรับตามกรดยูริก",
    bands: [{ lt: 60, text: "เริ่ม ≤ 100 mg/วัน ค่อย ๆ ปรับทุก 2–5 สัปดาห์" }, { lt: 30, text: "เริ่ม 50 mg/วัน ค่อย ๆ ปรับ" }], note: "ตรวจ HLA-B*5801 ตามแนวทาง รพ." },
  { re: /digoxin/i, name: "Digoxin", usual: "0.125–0.25 mg/วัน",
    bands: [{ lt: 50, text: "ลดขนาด/ขยายช่วง (เช่น 0.0625–0.125 mg/วัน) ติดตามระดับยาและ K" }] },
  { re: /fluconazole/i, name: "Fluconazole", usual: "ตามข้อบ่งใช้",
    bands: [{ lt: 51, text: "ให้ loading dose ตามปกติ แล้วลดขนาด 50%" }] },
  { re: /spironolactone|aldactone/i, name: "Spironolactone", usual: "25–50 mg/วัน",
    bands: [{ lt: 50, text: "25 mg OD หรือวันเว้นวัน ติดตาม K" }, { lt: 30, text: "หลีกเลี่ยง (เสี่ยง K สูง)" }] },
  { re: /famotidine/i, name: "Famotidine", usual: "20–40 mg/วัน",
    bands: [{ lt: 50, text: "ลดขนาด 50% หรือขยายช่วงเป็นทุก 36–48 ชม." }] },
  { re: /colchicine/i, name: "Colchicine", usual: "0.6 mg OD–BID",
    bands: [{ lt: 30, text: "ลดขนาด (เช่น 0.3 mg/วัน) และหลีกเลี่ยงร่วมกับยายับยั้ง CYP3A4/P-gp" }] },
  { re: /tramadol|tramal/i, name: "Tramadol", usual: "50–100 mg q4–6h (สูงสุด 400 mg/วัน)",
    bands: [{ lt: 30, text: "ให้ทุก 12 ชม. สูงสุด 200 mg/วัน (ไม่ใช้ชนิดออกฤทธิ์นาน)" }] },
  { re: /morphine|\bmst\b/i, name: "Morphine", usual: "ตามอาการปวด",
    bands: [{ lt: 50, text: "ลดขนาด ~25% ติดตามง่วงซึม/หายใจช้า" }, { lt: 30, text: "หลีกเลี่ยงหรือลดขนาดมาก (metabolite สะสม) — พิจารณา fentanyl" }] },
  { re: /glibenclamide|glyburide|daonil/i, name: "Glibenclamide", basis: "eGFR", usual: "2.5–20 mg/วัน",
    bands: [{ lt: 60, text: "หลีกเลี่ยง (เสี่ยงน้ำตาลต่ำนาน) — พิจารณา glipizide" }] },
  { re: /nitrofurantoin/i, name: "Nitrofurantoin", usual: "100 mg q12h",
    bands: [{ lt: 30, text: "หลีกเลี่ยง (ได้ผลน้อย เสี่ยงพิษ)" }] },
  { re: /gentamicin|amikacin|tobramycin/i, name: "Aminoglycoside", usual: "Extended-interval q24h",
    bands: [{ lt: 60, text: "ขยายช่วงให้ยา (q36–48h) ปรับตามระดับยา (TDM)" }] },
  { re: /oseltamivir|tamiflu/i, name: "Oseltamivir", usual: "รักษา 75 mg bid",
    bands: [{ lt: 61, text: "30 mg bid" }, { lt: 31, text: "30 mg OD" }, { lt: 11, text: "ผู้ฟอกเลือด: 30 mg หลังฟอกเลือดแต่ละครั้ง" }] },
  { re: /levetiracetam|keppra/i, name: "Levetiracetam", usual: "500–1500 mg q12h",
    bands: [{ lt: 80, text: "500–1000 mg q12h" }, { lt: 50, text: "250–750 mg q12h" }, { lt: 30, text: "250–500 mg q12h" }] },
  { re: /rivaroxaban|xarelto/i, name: "Rivaroxaban (AF)", usual: "20 mg OD",
    bands: [{ lt: 51, text: "15 mg OD" }, { lt: 15, text: "หลีกเลี่ยง" }] },
  { re: /dabigatran|pradaxa/i, name: "Dabigatran (AF)", usual: "150 mg bid",
    bands: [{ lt: 51, text: "พิจารณา 110 mg bid (เสี่ยงเลือดออก)" }, { lt: 30, text: "ห้ามใช้" }] },
  { re: /cefepime/i, name: "Cefepime", usual: "2 g IV q8h (ข้อบ่งใช้ทั่วไป 1–2 g q12h)",
    bands: [{ lt: 61, text: "2 g q12h (สูตร 1 g q12h: 1 g q24h)" }, { lt: 30, text: "2 g q24h (สูตร 1 g q12h: 500 mg q24h)" }, { lt: 11, text: "1 g q24h (สูตร 1 g q12h: 250 mg q24h)" }], note: "ไม่ปรับขนาด เสี่ยงพิษต่อระบบประสาท (ซึม ชัก)" },
  { re: /ampicillin\s*\/?\s*sulbactam|unasyn/i, name: "Ampicillin/sulbactam", usual: "1.5–3 g IV q6h",
    bands: [{ lt: 30, text: "1.5–3 g q12h" }, { lt: 15, text: "1.5–3 g q24h" }] },
  { re: /cefuroxime/i, name: "Cefuroxime (IV)", usual: "750 mg–1.5 g IV q8h",
    bands: [{ lt: 21, text: "750 mg q12h" }, { lt: 10, text: "750 mg q24h" }] },
  { re: /clarithromycin/i, name: "Clarithromycin", usual: "250–500 mg q12h",
    bands: [{ lt: 30, text: "ลดขนาด 50% (เช่น 250 mg q12h หรือ 500 mg OD)" }] },
  { re: /atenolol/i, name: "Atenolol", usual: "25–100 mg/วัน",
    bands: [{ lt: 35, text: "สูงสุด 50 mg/วัน" }, { lt: 15, text: "สูงสุด 25 mg/วัน" }] },
  { re: /sitagliptin|januvia/i, name: "Sitagliptin", basis: "eGFR", usual: "100 mg OD",
    bands: [{ lt: 45, text: "50 mg OD" }, { lt: 30, text: "25 mg OD" }] },
  { re: /fondaparinux|arixtra/i, name: "Fondaparinux", usual: "ป้องกัน 2.5 mg SC OD",
    bands: [{ lt: 50, text: "ใช้ด้วยความระวัง (เสี่ยงเลือดออก)" }, { lt: 30, text: "ห้ามใช้" }] },
  { re: /ethambutol/i, name: "Ethambutol", usual: "15–25 mg/kg OD",
    bands: [{ lt: 30, text: "15–25 mg/kg 3 ครั้ง/สัปดาห์ (ไม่ทุกวัน)" }], note: "ติดตามการมองเห็น" },
  { re: /pyrazinamide/i, name: "Pyrazinamide", usual: "20–25 mg/kg OD",
    bands: [{ lt: 30, text: "25–35 mg/kg 3 ครั้ง/สัปดาห์ (ไม่ทุกวัน)" }] },
  { re: /^(?!.*(?:dolutegravir|efavirenz)).*(?:tenofovir(?!\s*(?:alafenamide|\/))|\btdf\b|viread)/i, name: "Tenofovir disoproxil (TDF)", usual: "300 mg OD",
    bands: [{ lt: 50, text: "300 mg q48h" }, { lt: 30, text: "300 mg q72–96h (พิจารณาเปลี่ยนยา)" }, { lt: 10, text: "ผู้ฟอกเลือด: 300 mg ทุก 7 วัน หลังฟอกเลือด" }] },
  { re: /dolutegravir\/lamivudine\/tenofovir|\btld\b|tenofovir\/efavirenz|gpo-vir t/i, name: "ยาต้านไวรัสเม็ดรวมที่มี TDF (TLD / TDF+FTC+EFV)", usual: "1 เม็ด OD",
    bands: [{ lt: 50, text: "ไม่แนะนำเม็ดรวม (ปรับขนาดแต่ละตัวไม่ได้) — แยกเม็ดแล้วปรับขนาดรายตัว" }] },
  { re: /apixaban|eliquis/i, name: "Apixaban (AF)", usual: "5 mg bid (2.5 mg bid ถ้าเข้าเกณฑ์ ≥ 2 ข้อ: อายุ ≥ 80 · นน. ≤ 60 kg · SCr ≥ 1.5)",
    bands: [{ lt: 30, text: "2.5 mg bid" }, { lt: 15, text: "ไม่แนะนำ (ข้อมูลจำกัด)" }], note: "ตามเอกสารกำกับยา EU — ฉลาก US ใช้เกณฑ์อายุ/น้ำหนัก/SCr แทน CrCl" },
  { re: /edoxaban|lixiana/i, name: "Edoxaban", usual: "60 mg OD (30 mg OD ถ้า นน. ≤ 60 kg)",
    bands: [{ lt: 51, text: "30 mg OD" }, { lt: 15, text: "ไม่แนะนำ" }] },
  { re: /bemiparin|hibor/i, name: "Bemiparin", usual: "ป้องกัน 2,500–3,500 IU SC OD · รักษา 115 IU/kg SC OD",
    bands: [{ lt: 30, text: "ป้องกัน: ลดเป็น 2,500 IU OD · รักษา: ลดเหลือ 75% (~85 IU/kg OD)" }], note: "พิจารณาติดตาม anti-Xa" },
  { re: /ibuprofen|diclofenac|naproxen|celecoxib|etoricoxib|piroxicam|meloxicam|indomethacin|mefenamic|ketorolac|parecoxib|tenoxicam/i, name: "NSAIDs", usual: "ตามข้อบ่งใช้",
    bands: [{ lt: 30, text: "หลีกเลี่ยง (เสี่ยงไตวายเฉียบพลัน K สูง บวมน้ำ)" }] },
  { re: /metoclopramide|plasil/i, name: "Metoclopramide", usual: "10 mg ไม่เกินวันละ 3 ครั้ง (≤ 5 วัน)",
    bands: [{ lt: 60, text: "ลดขนาดต่อวัน 50%" }, { lt: 15, text: "ลดขนาดต่อวัน 75%" }] },
  { re: /pethidine|meperidine/i, name: "Pethidine", usual: "ตามอาการปวด",
    bands: [{ lt: 30, text: "หลีกเลี่ยง (normeperidine สะสม เสี่ยงชัก)" }] },
  { re: /amoxicillin(?!\s*\/?\s*clav)/i, name: "Amoxicillin (PO)", usual: "250–500 mg q8h หรือ 500–875 mg q12h",
    bands: [{ lt: 30, text: "250–500 mg q12h (ไม่ใช้เม็ด 875 mg)" }, { lt: 10, text: "250–500 mg q24h" }] },
  { re: /cephalexin|cefalexin/i, name: "Cephalexin", usual: "250–1000 mg q6–12h (สูงสุด 4 g/วัน)",
    bands: [{ lt: 60, text: "สูงสุด 1 g/วัน" }, { lt: 30, text: "250 mg q8–12h" }, { lt: 15, text: "250 mg q24h" }] },
  { re: /norfloxacin/i, name: "Norfloxacin", usual: "400 mg q12h",
    bands: [{ lt: 30, text: "400 mg q24h" }] },
  { re: /\bofloxacin/i, name: "Ofloxacin", usual: "200–400 mg q12h",
    bands: [{ lt: 50, text: "200–400 mg q24h" }, { lt: 20, text: "100–200 mg q24h" }] },
  { re: /colistin|colistimethate/i, name: "Colistin (IV)", usual: "ให้ loading dose แล้วต่อด้วย maintenance ตาม CrCl",
    bands: [{ lt: 90, text: "ให้ loading dose ตามปกติ แล้วคำนวณ maintenance dose ตาม CrCl (International Consensus 2019) ติดตาม SCr ใกล้ชิด" }] },
  { re: /empagliflozin|jardiance/i, name: "Empagliflozin", basis: "eGFR", usual: "10–25 mg OD",
    bands: [{ lt: 30, text: "ไม่แนะนำเพื่อลดน้ำตาล (ได้ผลน้อย) · ข้อบ่งใช้หัวใจล้มเหลว/CKD 10 mg OD" }, { lt: 20, text: "ไม่แนะนำให้เริ่มยาใหม่ (ข้อมูลจำกัด)" }] },
  { re: /fenofibrate/i, name: "Fenofibrate", basis: "eGFR", usual: "145–200 mg OD (ตามรูปแบบยา)",
    bands: [{ lt: 60, text: "เริ่มขนาดต่ำสุดที่มี ติดตาม SCr ก่อนเพิ่มขนาด" }, { lt: 30, text: "ห้ามใช้ (ไตบกพร่องรุนแรง)" }] },
  { re: /gemfibrozil/i, name: "Gemfibrozil", usual: "600 mg bid",
    bands: [{ lt: 30, text: "ห้ามใช้ (ไตบกพร่องรุนแรง)" }] },
  { re: /topiramate/i, name: "Topiramate", usual: "ตามข้อบ่งใช้",
    bands: [{ lt: 70, text: "ลดขนาด 50% ปรับเพิ่มช้ากว่าปกติ" }] },
  { re: /baclofen/i, name: "Baclofen", usual: "5–20 mg tid",
    bands: [{ lt: 50, text: "ลดขนาด (เช่น 5 mg bid–tid) เฝ้าระวังซึม/สับสน" }, { lt: 30, text: "หลีกเลี่ยง (เสี่ยงพิษต่อระบบประสาท)" }] },
  { re: /magnesium hydroxide|milk of magnesia|\bmom\b/i, name: "Magnesium hydroxide (MOM)", usual: "15–30 mL/วัน",
    bands: [{ lt: 30, text: "หลีกเลี่ยง (เสี่ยง Mg สูง)" }] },
  { re: /hydrochlorothiazide|\bhctz\b/i, name: "Hydrochlorothiazide", usual: "12.5–50 mg/วัน",
    bands: [{ lt: 30, text: "ได้ผลน้อย — พิจารณา loop diuretic" }] },
  { re: /lithium/i, name: "Lithium", usual: "ตามระดับยา",
    bands: [{ lt: 90, text: "ลดขนาด 25–50% ติดตามระดับยา" }, { lt: 30, text: "หลีกเลี่ยง" }] },
];

/**
 * ยาที่ควรปรับขนาดตามไต ณ ค่า CrCl ที่ให้มา
 * @param {string[]} names ชื่อยา
 * @param {number|null} crcl mL/min
 * ยาใช้ภายนอก (หยอดตา ครีม) ไม่นับ — ดูดซึมน้อย
 * @returns {{name: string, basis: string, usual: string, text: string, note?: string}[]}
 */
export function renalDoseFor(names, crcl) {
  if (crcl === null || crcl === undefined || !Number.isFinite(Number(crcl))) return [];
  const c = Number(crcl);
  const list = (names ?? []).map((n) => String(n ?? "")).filter((n) => n && !isTopical(n));
  const out = [];
  for (const d of RENAL_DOSE) {
    if (!list.some((n) => d.re.test(n))) continue;
    const band = d.bands.filter((b) => c < b.lt).sort((x, y) => x.lt - y.lt)[0];
    if (band) out.push({ name: d.name, basis: d.basis ?? "CrCl", usual: d.usual, text: band.text, note: d.note });
  }
  return out;
}
