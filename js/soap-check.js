/**
 * soap-check.js — ตรวจทาน SOAP Note ก่อนบันทึก (ไม่แก้ข้อความเอง — แค่ชี้จุดและเสนอคำที่น่าจะถูก)
 *   1) soapTypos(): คำที่น่าจะพิมพ์ผิด แยกตามช่อง S/O/A/P
 *        • ชื่อยาสะกดผิด (เทียบบัญชียา/รายการยา) เช่น “Vancomysin” → Vancomycin
 *        • ศัพท์การแพทย์/แล็บสะกดผิด เช่น “Potasium” → potassium
 *        • ค่าแล็บที่เป็นไปไม่ได้ (จุดทศนิยม/หน่วยผิด) เช่น K 45, INR 35
 *        • คำซ้ำติดกัน เช่น “ให้ ให้”, “dose dose”
 *        • คำไทยสะกดผิด (“ลดขนดยา”, “แพทย์ยอมรบ”) · สระ/วรรณยุกต์ซ้ำหรือสลับ (“เเพทย์”, “ท่ี”)
 *        • ตัวเลข/หน่วย/ความถี่ (“1..5”, “INR 2,5”, “60 mgg”, “q88h”)
 *        • ขนาดยาห่างจากความแรงที่มีใน รพ. มาก (“digoxin 0.25 g”) · ทิศทางไม่ตรง (“ลดจาก 500 mg เป็น 1 g”)
 *        • ค่าเดียวกันเขียนไม่ตรงกันระหว่างช่อง (O: INR 4.8 · A: INR 3.8)
 *   2) soapConflicts(): ข้อมูลใน SOAP ไม่ตรงกับฟอร์มบันทึก (AN / ยา / DRP / การจัดการ / ความรุนแรง / ผลตอบรับ)
 *   ทุกข้อเป็นคำเตือน ไม่บล็อกการบันทึก (ระบบไม่เดาแทนผู้บันทึก)
 */
import { DRP_CATEGORIES, INTERVENTIONS, OUTCOMES } from "./constants.js";
import { implausibleValues, escapeHtml, patientInfoFromText, naranjoInText } from "./utils.js";
import { drugMentions, thaiDrugNames, drugWordsOf } from "./smart-entry.js";
import { amountMg, perDay, dailyMg, labText } from "./clinical-parse.js";
import { LABS } from "./lab-pad.js";
import { ico } from "./icons.js";

export const SOAP_FIELDS = [
  ["subjective", "S"], ["objective", "O"], ["assessment", "A"], ["plan", "P"],
];
const LETTER = Object.fromEntries(SOAP_FIELDS);

/* ศัพท์ที่ใช้บ่อยในบันทึก (ไม่ถือว่าพิมพ์ผิด) — คำที่ยาว ≥ 6 ตัวใช้เทียบหาคำสะกดผิดด้วย */
const VOCAB = `patient creatinine potassium sodium chloride calcium magnesium phosphate hemoglobin haemoglobin hematocrit platelet platelets
albumin bilirubin glucose troponin lactate culture cultures sensitivity sensitive resistant pneumonia sepsis septic shock infection
hypertension hypotension hypoglycemia hyperglycemia hyperkalemia hypokalemia hyponatremia hypernatremia diarrhea diarrhoea constipation
vomiting nausea bleeding allergy allergic rash urticaria itching angioedema anaphylaxis tablet tablets capsule capsules injection infusion
solution syrup suspension inhaler spacer nebulizer intravenous subcutaneous intramuscular sublingual topical oral renal hepatic dose doses
dosage dosing adjust adjusted adjustment monitor monitoring monitored discontinue discontinued continue continued switch switched change
changed prescribe prescribed prescription recommend recommended recommendation interaction interactions contraindicated contraindication
therapeutic trough peak level levels target frequency duration daily twice before after meals bedtime pain fever cough dyspnea edema
oedema weight height pressure heart rate temperature respiratory oxygen saturation blood urine stool history diagnosis assessment plan
objective subjective pharmacist physician doctor nurse admit admitted admission discharge discharged refer referred accepted modified
rejected pending adherence compliance counseling counselling technique education educated reconciliation omission duplication duplicate
overdose underdose subtherapeutic supratherapeutic toxicity toxic clearance kidney liver function failure chronic acute disease
stable unstable improve improved improving worse worsening normal abnormal elevated decreased increase increased decrease reduce reduced
start started stop stopped hold holding resume resumed taper loading maintenance regimen protocol guideline evidence clinical
symptom symptoms sign signs onset during within without while every hours hour minutes days week weeks month months years year
morning evening night noon tablet stat prn bolus drip rate titrate titration level serum plasma random fasting
indication indicated inappropriate appropriate alternative generic brand formulary stock order orders consult consulted note notes
vital signs intake output balance fluid fluids electrolyte electrolytes antibiotic antibiotics anticoagulant antiplatelet insulin
diabetes diabetic asthma stroke cancer seizure seizures delirium confusion dizziness drowsiness headache fatigue weakness
naranjo probable possible definite doubtful certain unlikely severe moderate mild serious category level grade
tube feeding crushed crush swallow swallowing chewing dissolve dispersible enteric coated extended release
male female years kg cm mmhg mg mcg ml units unit gram grams litre liter mmol meq
tab cap caps inj amp vial sachet supp prn stat bid tid qid qod hs ac pc od iv im sc po ng ngt peg sl pr
egfr crcl clcr scr bun inr aptt ptt cbc wbc hct plt ast alt alp ggt tbil dbil dtx fbs hba1c lft rft ldl hdl tg
bp pr rr bt spo2 bpm ckd aki dm ht dlp copd uti hap vap ssi afib stemi nstemi cva dvt ugib sjs ten dress
ncc merp drp adr ddi had nti tdm med rec medrec soap hosxp pharmcare ward icu opd ipd er`.split(/\s+/).filter(Boolean);
/** ยาที่อาจไม่มีในบัญชี รพ. แต่สะกดถูก — ไม่เตือนว่าเป็นยาอีกตัว (cefepime ≠ cefixime) */
const OTHER_DRUGS = `cefepime cefixime cefuroxime cefoxitin cefoperazone ceftazidime cefotaxime cefazolin cefdinir cefditoren cefaclor cephalexin ertapenem imipenem doripenem
apixaban rivaroxaban dabigatran edoxaban ticagrelor prasugrel cilostazol fondaparinux tinzaparin rosuvastatin pravastatin pitavastatin fluvastatin
valsartan candesartan irbesartan telmisartan olmesartan azilsartan ramipril perindopril lisinopril captopril quinapril bisoprolol carvedilol nebivolol labetalol
lansoprazole rabeprazole esomeprazole pantoprazole dexlansoprazole famotidine ranitidine cimetidine glimepiride gliclazide glibenclamide pioglitazone sitagliptin linagliptin vildagliptin
saxagliptin alogliptin empagliflozin dapagliflozin canagliflozin semaglutide liraglutide dulaglutide levofloxacin moxifloxacin ofloxacin azithromycin clarithromycin roxithromycin erythromycin
clindamycin linezolid daptomycin teicoplanin tigecycline colistin fosfomycin voriconazole itraconazole ketoconazole micafungin caspofungin posaconazole valacyclovir ganciclovir famciclovir
celecoxib etoricoxib parecoxib meloxicam piroxicam indomethacin ketorolac mefenamic fentanyl pethidine codeine oxycodone gabapentin pregabalin levetiracetam lamotrigine topiramate
carbamazepine oxcarbazepine valproate sertraline fluoxetine escitalopram citalopram venlafaxine duloxetine mirtazapine trazodone quetiapine risperidone olanzapine clozapine aripiprazole haloperidol
methotrexate azathioprine cyclosporine tacrolimus mycophenolate hydroxychloroquine leflunomide febuxostat probenecid torsemide chlorthalidone indapamide eplerenone ivabradine sacubitril
diuretic diuretics`.split(/\s+/);
const VOCAB_SET = new Set([...VOCAB, ...OTHER_DRUGS].map((w) => w.toLowerCase()));
const VOCAB_CAND = [...new Set(VOCAB.map((w) => w.toLowerCase()))].filter((w) => w.length >= 6);

/** ระยะแก้คำแบบนับสลับตัวอักษรติดกันเป็น 1 ครั้ง (Damerau/OSA) — หยุดเร็วเมื่อเกิน max */
export function typoDistance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let best = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      best = Math.min(best, d[i][j]);
    }
    if (best > max) return max + 1;
  }
  return d[a.length][b.length];
}

/** คำนี้เป็นรูปผัน (เติม s/es/ed/ing/ly) หรือรูปตั้งต้นของคำที่รู้จัก */
function isInflection(w, known) {
  for (const suf of ["s", "es", "ed", "d", "ing", "ly", "al"]) {
    if (w.length > suf.length + 3 && w.endsWith(suf) && known(w.slice(0, -suf.length))) return true;
  }
  // รูปตั้งต้นของคำที่รู้จัก (educate ← educated, dose ← doses) — เฉพาะเติม s/d ตรง ๆ กัน “discontinu” ผ่าน
  return known(`${w}s`) || known(`${w}d`);
}

/** ชื่อยาทั้งหมด → ชุดคำ (ทุกคำในชื่อ เช่น “Potassium chloride inj.” → potassium, chloride) และคำแรก (ชื่อยาหลัก) สำหรับเทียบ */
const BRANDS = "Dilantin Bactrim Clexane Augmentin Tazocin Plavix Coumadin Orfarin Ventolin Berodual Seretide Symbicort Lantus Mixtard Novorapid Meronem Depakine Zyloric Flagyl Tylenol Lasix Norvasc".split(" ");
function drugTokens(drugs) {
  const all = new Set(), main = new Map();
  for (const d of drugs ?? []) {
    const name = typeof d === "string" ? d : d?.name;
    if (!name) continue;
    const words = String(name).toLowerCase().match(/[a-z][a-z-]*/g) ?? [];
    words.forEach((w) => all.add(w));
    drugWordsOf(name).forEach((w) => all.add(w));
    const first = String(name).trim().split(/[\s(]/)[0];
    if (first && /^[a-z][a-z-]{3,}$/i.test(first)) main.set(first.toLowerCase(), first);
  }
  // ชื่อการค้าที่ใช้บ่อย — ตรวจคำสะกดผิดแบบเดียวกับชื่อยา
  for (const b of BRANDS) { all.add(b.toLowerCase()); if (!main.has(b.toLowerCase())) main.set(b.toLowerCase(), b); }
  return { all, main };
}

/* ---------- ภาษาไทย ---------- */
/** คำที่ใช้บ่อยในบันทึก และมีผลต่อการเติมฟอร์ม — คำที่ต่างไป 1 ตัวอักษรถือว่าน่าจะพิมพ์ผิด */
const THAI = `แพทย์ ยอมรับ บางส่วน ลดขนาด เพิ่มขนาด ปรับขนาด ขนาดยา ขนาดสูง ขนาดต่ำ สูงเกินไป ต่ำเกินไป หยุดยา เปลี่ยนยา เปลี่ยนเป็น เริ่มยา ติดตาม ผู้ป่วย พยาบาล เภสัชกร
ผื่นคัน ลมพิษ ปฏิกิริยา ข้อบ่งใช้ ซ้ำซ้อน ผลข้างเคียง พึงประสงค์ เลือดออก น้ำตาลต่ำ ความดัน การทำงานของไต ไตเสื่อม ตับแข็ง ตับอักเสบ ระดับยา น้ำหนัก ความรุนแรง คลาดเคลื่อน
ปรึกษา แนะนำ คลื่นไส้ อาเจียน ท้องเสีย เวียนศีรษะ รับประทาน ก่อนอาหาร หลังอาหาร ก่อนนอน ติดเชื้อ ปอดอักเสบ เบาหวาน ตั้งครรภ์ ผู้สูงอายุ ทบทวน ส่งตรวจ เจาะเลือด ปฏิเสธ
ร่วมมือ จำหน่าย ประเมิน เสนอแพทย์ แจ้งแพทย์ เหมาะสม อันตราย ห้ามใช้ ลืมกินยา ความถี่ เป้าหมาย`.split(/\s+/);
const THAI_SORTED = [...new Set(THAI)].sort((a, b) => b.length - a.length);
/** คำที่ถูกต้องอยู่แล้วแต่ต่างจากคำด้านบน 1 ตัวอักษร */
const THAI_OK = new Set(`หยอดยา สั่งตรวจ เพิ่มยา ยอดรับ ห้ามให้ สถิติตาม อาเซียน อาหาร ความที่ ความทัน ความฝัน ความมัน ความบัน ความสัน ความรัน ความผัน ความถ่วง ความชัน ความคัน ผู้ช่วย น้ำหนวก เน้นหนัก ขาดยา ก่อนสอน ก่อนถอน ก่อนนำ ก่อนนับ หยดยา ปฏิบัติตาม ประพฤติตาม เตรียมรับ มลพิษ และนำ แบ่งส่วน สมทบทุน ติดตา ติดตั้ง ไกลโคไซด์ อ็อกซิน แพทยศาสตร์ แพทยสภา ศิลปศึกษา เปลี่ยนไป`.split(/\s+/));
const TH = "ก-๛";
/** สระ/วรรณยุกต์ที่เรียงผิดหรือซ้ำ (มองแทบไม่เห็น แต่ทำให้ค้นหาและอ่านคำไม่ได้) → ข้อความที่ถูก */
const thaiNormal = (t) => t.replace(/เเ/g, "แ").replace(/ํ([่-๋]?)า/g, "$1ำ").replace(/([ัิ-ฺ็-๎])\1+/g, "$1").replace(/([่-๋])([ัิ-ฺ])/g, "$2$1");
function thaiTypos(text, drugsTh) {
  const out = [];
  for (const m of text.matchAll(/[ก-๛]+/g)) {
    const fix = thaiNormal(m[0]);
    if (fix === m[0]) continue;
    // ตัดเฉพาะช่วงที่ต่าง ±6 ตัว ให้เห็นตำแหน่งชัดในประโยคยาว
    let a = 0, z = 0;
    while (m[0][a] === fix[a]) a++;
    while (z < Math.min(m[0].length, fix.length) - a && m[0][m[0].length - 1 - z] === fix[fix.length - 1 - z]) z++;
    let l = Math.max(0, a - 6), e = Math.max(0, z - 6);
    while (l > 0 && /[ะ-ฺ็-๎ๅ]/.test(m[0][l])) l--;
    while (e > 0 && /[ะ-ฺ็-๎ๅ]/.test(m[0][m[0].length - e])) e--;
    out.push({ start: m.index + l, end: m.index + m[0].length - e, suggest: fix.slice(l, fix.length - e), why: "สระ/วรรณยุกต์ซ้ำหรือเรียงผิด" });
  }
  // คำที่สะกดถูกแล้ว → ปิดทับ ไม่ให้ช่วงที่คร่อมกันถูกเตือน
  const mask = text.split(""); // หน่วยเดียวกับตำแหน่งใน textarea (อิโมจินับ 2)
  const dict = [...drugsTh.keys()].sort((a, b) => b.length - a.length);
  const cover = (from, len) => { for (let i = from; i < from + len; i++) mask[i] = "\u0000"; };
  for (const w of [...dict, ...THAI_OK, ...THAI_SORTED].filter(Boolean)) for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + w.length)) {
    // พยัญชนะท้ายซ้ำ แล้วจบคำ: "ยอมรับบ "
    const last = w[w.length - 1];
    if (/[ก-ฮ]/.test(last) && text[i + w.length] === last && !new RegExp(`[${TH}]`).test(text[i + w.length + 1] ?? "") && mask[i] !== "\u0000") out.push({ start: i, end: i + w.length + 1, suggest: w });
    cover(i, w.length);
  }
  const s = mask.join("");
  for (const w of [...dict, ...THAI_SORTED]) {
    const isDrug = drugsTh.has(w), max = isDrug && w.length >= 9 ? 2 : 1;
    if (w.length < 5) continue;
    for (let i = s.indexOf(w[0]); i >= 0; i = s.indexOf(w[0], i + 1)) {
      let best = null;
      for (let L = w.length - max; L <= w.length + max; L++) {
        const c = s.slice(i, i + L);
        if (c.length < L || c.includes("\u0000") || /[^ก-๛]/.test(c)) continue;
        const next = s[i + L] ?? "", atEnd = !/[ก-๛]/.test(next);
        if (/[ะ-ฺ็-๎ๅ]/.test(next)) continue; // ตัดกลางพยางค์
        if (/ยา$/.test(w) && !isDrug && !c.endsWith("ยา")) continue; // "หยุดงาน", "ระดับชาติ" ไม่ใช่ "หยุดยา", "ระดับยา"
        const verb = /^(.+)ขนาด$/.exec(w)?.[1];
        if (verb && !c.startsWith(verb)) continue; // "และขนาด" ไม่ใช่ "ลดขนาด"
        const swap = c.length === w.length && c[L - 1] === w[L - 2] && c[L - 2] === w[L - 1];
        if (c[L - 1] !== w[w.length - 1] && !swap && !(atEnd && L < w.length)) continue;
        const d = typoDistance(c, w, max);
        if (d >= 1 && d <= max && (!best || d < best.d)) best = { d, L, c };
      }
      if (!best || out.some((x) => i < x.end && i + best.L > x.start)) continue;
      out.push({ start: i, end: i + best.L, suggest: w, drug: isDrug });
    }
  }
  return out;
}

/* ---------- ตัวเลข / หน่วย / ความถี่ ---------- */
const UNIT_FIX = { mgg: "mg", mmg: "mg", mcgg: "mcg", mccg: "mcg", mll: "ml", mlm: "ml", untis: "units", uints: "units", unti: "unit", uint: "unit", tabb: "tab", capp: "cap" };
const FREQ_FIX = { bidd: "bid", bbid: "bid", tidd: "tid", ttid: "tid", qidd: "qid", qqid: "qid" };
const Q_HOURS = new Set([1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 18, 24, 36, 48, 72, 96]);
function numberTypos(text) {
  const out = [];
  const add = (m, off, word, suggest, msg) => out.push({ start: m.index + off, end: m.index + off + word.length, suggest, msg });
  for (const m of text.matchAll(/(?<![\d.])\d+\.\.\d+(?![\d.])/g)) add(m, 0, m[0], m[0].replace("..", "."), `ตัวเลข “${m[0]}” มีจุดซ้ำ`);
  for (const m of text.matchAll(/((?<![a-z])(?:inr|scr|cr|k|alb|hb|hba1c|trough|level|bt)\s*[:=]?\s*)(\d{1,3},\d{1,2})(?![\d,])/gi)) add(m, m[1].length, m[2], m[2].replace(",", "."), `“${m[0].trim()}” ใช้จุลภาคแทนจุดทศนิยม — ระบบยังไม่เติมค่านี้ให้`);
  for (const m of text.matchAll(/(?<![\d.,])(\d{1,2},\d{1,2})(?=\s*(?:mcg|mg|g|ml)(?![a-z]))/gi)) add(m, 0, m[1], m[1].replace(",", "."), `ขนาดยา “${m[1]}” ใช้จุลภาคแทนจุดทศนิยม`);
  for (const m of text.matchAll(/(?<![a-z\d])(\d+[oO][\doO]*|[lI]\d+)(?=\s*(?:mcg|mg|ml|g|units?)(?![a-z]))/g)) add(m, 0, m[1], m[1].replace(/[oO]/g, "0").replace(/^[lI]/, "1"), `ตัวเลข “${m[1]}” มีตัวอักษรปน`);
  for (const m of text.matchAll(/(\d\s*)([a-z]{3,5})(?![a-z])/gi)) { const u = UNIT_FIX[m[2].toLowerCase()]; if (u) add(m, m[1].length, m[2], u, `หน่วย “${m[2]}” อาจพิมพ์ผิด`); }
  for (const m of text.matchAll(/(?<![a-z])([a-z]{4})(?![a-z])/gi)) { const u = FREQ_FIX[m[1].toLowerCase()]; if (u) add(m, 0, m[1], u, `ความถี่ “${m[1]}” อาจพิมพ์ผิด`); }
  for (const m of text.matchAll(/(?<![a-z])q\s*(\d+)\s*(?:hrs?|h|ชม\.?)(?![a-z])/gi)) if (!Q_HOURS.has(Number(m[1]))) add(m, 0, m[0], "", `ความถี่ “${m[0]}” ผิดปกติ — ตรวจจำนวนชั่วโมง`);
  for (const m of text.matchAll(/(?<![a-z])(?:bp|ความดัน)\s*[:=]?\s*(\d{2,3})\s*\/\s*(\d{2,3})(?!\d)/gi)) if (Number(m[1]) <= Number(m[2])) add(m, 0, m[0], "", `“${m[0]}” ค่าตัวบนไม่สูงกว่าตัวล่าง — อาจพิมพ์สลับ`);
  return out;
}

/* ---------- ขนาดยา ---------- */
const DOSE = "\\d+(?:\\.\\d+)?\\s*(?:mcg|µg|μg|mg|g)(?![a-z])(?!\\s*/)";
const TAIL = "(?:\\s*(?:iv|po|sc|im|oral|drip|inj)\\b)?(?:\\s*(?:q\\s*\\d+\\s*(?:hrs?|h|ชม\\.?)|od|bid|tid|qid|hs|วันละ\\s*\\d+\\s*ครั้ง|ทุก\\s*\\d+\\s*(?:ชม\\.?|ชั่วโมง)))?";
/** ความแรงเดี่ยวที่มีใน รพ. (mg) — ไม่นับสูตรผสม "20+30 mg" */
const strengths = (info) => [...String(info ?? "").matchAll(/(?<![\d.+])(\d+(?:\.\d+)?)\s*(mcg|mg|g)(?![a-z])/gi)].map((m) => amountMg(m[0])).filter((x) => x > 0);
/** ต่างจากความแรงใน รพ. เกิน 50 เท่า = น่าจะผิดหน่วย (mg/mcg/g) */
function doseTypos(text, drugs) {
  const out = [], hits = drugMentions(text, drugs), low = text.toLowerCase();
  for (const h of hits) {
    const st = strengths(h.info);
    if (!st.length || /\+/.test(h.info)) continue;
    const lo = Math.min(...st) / 50, hi = Math.max(...st) * 50;
    const alias = low.slice(h.start, h.end), spots = [];
    for (let i = low.indexOf(alias); i >= 0; i = low.indexOf(alias, i + 1)) spots.push(i + alias.length);
    const near = new RegExp(`^\\s*(?:\\([^)]*\\)\\s*)?(?:(?:inj|tab|cap|iv|po|sc|im|oral|ขนาด|ครั้งละ)\\s*)*(${DOSE})`, "i");
    const found = spots.map((e) => { const m = near.exec(text.slice(e)); return m && { at: e + m[0].length - m[1].length, t: m[1] }; }).filter(Boolean);
    // ข้อความที่เอ่ยถึงยาตัวเดียว: ตรวจทุกขนาดในช่องนั้น
    if (hits.length === 1) for (const m of text.matchAll(new RegExp(`(?<![\\d.])${DOSE}`, "gi"))) if (!found.some((x) => x.at === m.index)) found.push({ at: m.index, t: m[0] });
    for (const x of found) {
      const mg = amountMg(x.t);
      if (mg > 0 && (mg < lo || mg > hi)) out.push({ start: x.at, end: x.at + x.t.length, msg: `ขนาด ${h.name.split(" (")[0]} ${x.t} ต่างจากความแรงที่มีใน รพ. (${h.info.split(",")[0].trim()}) มาก — ตรวจหน่วย mg / mcg / g` });
    }
  }
  return out;
}
/** ขนาดเทียบกันได้เมื่อทราบความถี่ทั้งคู่ หรือไม่ระบุทั้งคู่ → [ก่อน, หลัง] (mg) */
function comparable(a, b) {
  const da = dailyMg(a), db = dailyMg(b);
  if (da != null && db != null) return [da, db];
  return perDay(a) == null && perDay(b) == null ? [amountMg(a), amountMg(b)] : null;
}
const VERB = { ลด: -1, reduce: -1, decrease: -1, เพิ่ม: 1, increase: 1 };
const verbOf = (t) => VERB[t.toLowerCase()] ?? 0;
function directionTypos(text) {
  const out = [];
  for (const m of text.matchAll(new RegExp(`(ลด|เพิ่ม|reduce|decrease|increase)[^\\n;]{0,45}?(${DOSE}${TAIL})\\s*(?:เป็น|เหลือ|→|->|to)\\s*(${DOSE}${TAIL})`, "gi"))) {
    const c = comparable(m[2], m[3]);
    if (!c || c[0] == null || c[1] == null || (c[1] - c[0]) * verbOf(m[1]) > 0) continue;
    out.push({ start: m.index, end: m.index + m[0].length, msg: `เขียนว่า “${m[1]}” แต่ ${m[2].trim()} → ${m[3].trim()} ${c[0] === c[1] ? "เป็นขนาดเท่าเดิม" : c[1] > c[0] ? "เป็นการเพิ่มขนาด" : "เป็นการลดขนาด"} — ตรวจตัวเลข/หน่วย` });
  }
  return out;
}

/* ---------- เทียบระหว่างช่อง ---------- */
const PAST = /เดิม|ก่อน|เคย|จาก|เมื่อวาน|baseline|previous|last|target|goal|เป้า|keep|ถ้า|หาก|if|→|->|[<>≥≤]/i;
function crossTypos(soap, drugs) {
  const out = [];
  const read = (t, l) => [...labText(t).matchAll(new RegExp(`(?<![a-z])(?:${l.names.join("|")})\\s*(?:level)?\\s*[:=]?\\s*(\\d+(?:\\.\\d+)?)(?![\\d.]*\\d|\\s*[-–/%]\\s*\\d)`, "gi"))]
    .map((m) => ({ v: Number(m[1]), raw: m[0], at: m.index, past: PAST.test(t.slice(Math.max(0, m.index - 14), m.index + m[0].length + 14)) }));
  const O = String(soap?.objective ?? "").replace(/μ/g, "µ"), A = String(soap?.assessment ?? "").replace(/μ/g, "µ"), P = String(soap?.plan ?? "");
  const EXTRA = [{ key: "crcl", label: "CrCl", names: ["crcl", "clcr"] }, { key: "bw", label: "น้ำหนัก", names: ["bw", "น้ำหนัก", "นน\\.?"] }];
  if (O.trim() && A.trim()) for (const l of [...LABS, ...EXTRA]) {
    const o = read(O, l), a = read(A, l);
    if (!o.length || !a.length) continue;
    for (const x of a) {
      const same = o.some((y) => y.v === x.v || Math.round(y.v) === x.v || Math.round(y.v * 10) / 10 === x.v);
      if (same || x.past || o.some((y) => y.past)) continue;
      out.push({ field: "assessment", start: x.at, end: x.at + x.raw.length, msg: `${l.label} ใน A = ${x.v} แต่ใน O = ${o.map((y) => y.v).join(", ")} — ค่าไม่ตรงกัน` });
      break;
    }
  }
  // A: ขนาดที่ได้อยู่ · P: "ลดเป็น …" แต่ขนาดใหม่กลับสูงกว่า (เฉพาะเคสที่เอ่ยถึงยาตัวเดียว)
  const now = new RegExp(`${DOSE}${TAIL}`, "i").exec(A) ?? new RegExp(`${DOSE}${TAIL}`, "i").exec(O);
  const to = new RegExp(`(ลด|เพิ่ม|reduce|decrease|increase)(?:ขนาด|ยา|dose|\\s)*(?:ลง|ขึ้น)?\\s*(?:เป็น|เหลือ|to)\\s*(${DOSE}${TAIL})`, "i").exec(P);
  if (now && to && drugMentions(`${O} ${A} ${P}`, drugs).length <= 1) {
    const c = comparable(now[0], to[2]);
    if (c && c[0] != null && c[1] != null && (c[1] - c[0]) * verbOf(to[1]) < 0) out.push({ field: "plan", start: to.index, end: to.index + to[0].length, msg: `P เขียนว่า “${to[1]}” เป็น ${to[2].trim()} แต่ขนาดเดิมคือ ${now[0].trim()} — ตรวจตัวเลข/หน่วย` });
  }
  return out;
}

/** ข้อความรอบจุดที่ผิด → { pre, hit, post } (แสดงให้เห็นว่าผิดตรงไหนของประโยค) */
export function typoContext(text, x, pad = 16) {
  const t = String(text ?? "");
  if (!(x?.start >= 0) || x.end > t.length) return null;
  let a = Math.max(0, x.start - pad), z = Math.min(t.length, x.end + pad);
  while (a > 0 && /[ะ-ฺ็-๎ๅ]/.test(t[a])) a--;
  while (z < t.length && /[ะ-ฺ็-๎ๅ]/.test(t[z])) z++;
  const one = (v) => v.replace(/\s+/g, " ");
  return { pre: (a > 0 ? "…" : "") + one(t.slice(a, x.start)), hit: one(t.slice(x.start, x.end)), post: one(t.slice(x.end, z)) + (z < t.length ? "…" : "") };
}
/** ข้อที่แก้พร้อมกันได้อย่างปลอดภัย: คำทั่วไป/คำซ้ำ/หน่วย — ไม่รวมชื่อยาและตัวเลข (ต้องดูทีละข้อ) */
export const canFixTogether = (x) => !!x.suggest && ["term", "thai", "dup", "unit"].includes(x.kind);

/**
 * คำที่น่าจะพิมพ์ผิดในแต่ละช่อง → [{ field, letter, kind, word, start, end, suggest, msg, id }]
 * kind: "drug" | "term" | "thai" | "num" | "unit" | "value" | "dose" | "cross" | "dup"
 * @param {object} soap { subjective, objective, assessment, plan }
 * @param {{ drugs?: Array<string|{name}>, ignore?: Set<string> }} opt
 */
export function soapTypos(soap, { drugs = [], ignore } = {}) {
  const out = [];
  const { all: drugWords, main: drugMain } = drugTokens(drugs);
  const known = (w) => VOCAB_SET.has(w) || drugWords.has(w);
  const drugCand = [...drugMain.keys()];
  const drugsTh = thaiDrugNames(drugs);
  const push = (x) => { if (!ignore?.has(x.id) && !out.some((y) => y.field === x.field && y.start < x.end && y.end > x.start)) out.push(x); };
  for (const [field, letter] of SOAP_FIELDS) {
    const text = String(soap?.[field] ?? "");
    if (!text.trim()) continue;
    const seen = new Set();
    // 1) ชื่อยา / ศัพท์การแพทย์สะกดผิด (เฉพาะคำภาษาอังกฤษ ≥ 4 ตัวอักษร)
    for (const m of text.matchAll(/(?<![A-Za-z0-9])[A-Za-z][A-Za-z-]{3,}(?![A-Za-z])/g)) {
      const word = m[0].replace(/-+$/, "");
      const w = word.toLowerCase();
      if (known(w) || isInflection(w, known) || seen.has(w)) continue;
      // คำตัวพิมพ์ใหญ่ทั้งหมด (ตัวย่อเฉพาะ รพ.) ไม่เทียบ
      if (word.length <= 5 && word === word.toUpperCase()) continue;
      const max = w.length >= 8 ? 2 : 1;
      const best = (cands) => {
        // คำหนึ่งอยู่ในอีกคำและยาวต่างกัน ≥ 2 ตัว (Esomeprazole/Omeprazole, Unchanged/Changed, ตัวย่อ Vanco) = คนละคำ
      // ต่างกัน 1 ตัว (Omeprazol, Digoxine) = น่าจะพิมพ์ตกหล่น/เกิน → ยังเตือน
      const contained = (c) => (w.includes(c) || c.includes(w)) && Math.abs(w.length - c.length) >= 2;
      const hits = cands.filter((c) => !contained(c)).map((c) => ({ c, d: typoDistance(w, c, max) })).filter((x) => x.d <= max).sort((a, b) => a.d - b.d);
        if (!hits.length) return null;
        if (hits[1] && hits[1].d === hits[0].d) return null; // คล้ายหลายคำเท่ากัน → ไม่แน่ใจ ไม่เตือน
        return hits[0];
      };
      const hd = best(drugCand);
      const ht = hd ? null : best(VOCAB_CAND);
      const hit = hd ?? ht;
      if (!hit) continue;
      seen.add(w);
      const fix = hd ? drugMain.get(hd.c) : matchCase(word, ht.c);
      const id = `${field}:${hd ? "drug" : "term"}:${w}`;
      if (ignore?.has(id)) continue;
      out.push({ field, letter, kind: hd ? "drug" : "term", word, start: m.index, end: m.index + word.length, suggest: fix, id,
        msg: hd ? `ชื่อยา “${word}” อาจพิมพ์ผิด — หมายถึง ${fix}?` : `คำว่า “${word}” อาจพิมพ์ผิด — หมายถึง ${fix}?` });
    }
    const at = (x, kind, msg) => { const word = text.slice(x.start, x.end); push({ field, letter, kind, word, start: x.start, end: x.end, suggest: x.suggest ?? "", id: `${field}:${kind}:${word.toLowerCase()}`, msg }); };
    // 1.1) ตัวเลข/หน่วย/ความถี่ · ขนาดยา · คำไทย
    for (const x of numberTypos(text)) at(x, /^(หน่วย|ความถี่)/.test(x.msg) && x.suggest ? "unit" : "num", x.msg);
    for (const x of doseTypos(text, drugs)) at(x, "dose", x.msg);
    for (const x of directionTypos(text)) at(x, "dose", x.msg);
    for (const x of thaiTypos(text, drugsTh)) { const w = text.slice(x.start, x.end); at(x, x.drug ? "drug" : "thai", x.why ? `“${w}” — ${x.why}` : `${x.drug ? "ชื่อยา" : "คำว่า"} “${w}” อาจพิมพ์ผิด — หมายถึง ${x.suggest}?`); }
    // 2) ค่าแล็บ/ค่าทางคลินิกที่เป็นไปไม่ได้ (จุดทศนิยม/หน่วยผิด)
    for (const b of implausibleValues(text)) {
      const id = `${field}:value:${b.label}:${b.value}`;
      if (ignore?.has(id) || out.some((x) => x.id === id)) continue;
      out.push({ field, letter, kind: "value", word: `${b.label} ${b.value}`, start: b.index ?? -1, end: b.index != null ? b.index + b.length : -1, suggest: "", id,
        msg: `ค่า ${b.label} ${b.value} อยู่นอกช่วงที่เป็นไปได้ (${b.min}–${b.max}) — ตรวจจุดทศนิยม/หน่วย${b.hint ? ` (${b.hint})` : ""}` });
    }
    // 3) คำซ้ำติดกัน (“ให้ ให้”, “dose dose”) — ไม่นับตัวเลข
    for (const m of text.matchAll(/(?<=^|[\s(])([A-Za-zก-๛]{2,})[ \t]+\1(?=[\s,.;:)]|$)/g)) {
      const id = `${field}:dup:${m[1].toLowerCase()}:${m.index}`;
      if (ignore?.has(id)) continue;
      out.push({ field, letter, kind: "dup", word: m[0], start: m.index, end: m.index + m[0].length, suggest: m[1], id,
        msg: `คำซ้ำติดกัน “${m[0]}” — ลบคำที่ซ้ำ?` });
    }
  }
  for (const x of crossTypos(soap, drugs)) {
    const word = String(soap[x.field]).slice(x.start, x.end);
    push({ field: x.field, letter: LETTER[x.field], kind: "cross", word, start: x.start, end: x.end, suggest: "", id: `${x.field}:cross:${x.msg}`, msg: x.msg });
  }
  const order = SOAP_FIELDS.map(([k]) => k);
  return out.sort((a, b) => order.indexOf(a.field) - order.indexOf(b.field) || a.start - b.start);
}
/** แก้คำทั่วไปที่พิมพ์ผิดพร้อมกัน (ไม่รวมชื่อยา/ตัวเลข/ขนาดยา) → { soap, n } */
export function applyAllFixes(soap, list) {
  const out = { ...soap };
  let n = 0;
  for (const x of list.filter(canFixTogether).sort((a, b) => b.start - a.start)) {
    const next = applyTypoFix(out[x.field], x);
    if (next != null) { out[x.field] = next; n++; }
  }
  return { soap: out, n };
}
/** กล่องผลตรวจทาน (ใช้ทั้งหน้าบันทึกและหน้าต่างเขียน/แก้ไข SOAP): บอกช่อง + ประโยคที่ผิดพร้อมไฮไลต์คำ */
export function checkListHtml(list, soap) {
  if (!list.length) return "";
  const many = list.filter(canFixTogether).length;
  return `<p class="se-check-head"><span aria-hidden="true">${ico("search")}</span> ตรวจทาน SOAP — พบ <b class="tabular-nums">${list.length}</b> จุดที่ควรตรวจ <small>(ระบบไม่แก้เอง กด “แก้” เพื่อยืนยัน)</small></p>
    <ul class="se-check-list">${list.map((x, i) => {
      const c = x.field && x.kind !== "conflict" ? typoContext(soap?.[x.field], x) : null;
      return `<li class="se-ck se-ck-${x.kind}">
      ${x.letter ? `<span class="soap-letter soap-${x.letter.toLowerCase()}" title="ช่อง ${x.letter}">${x.letter}</span>` : `<span class="se-ck-ico" aria-hidden="true">≠</span>`}
      <span class="se-ck-msg">${escapeHtml(x.msg)}${c && (c.pre || c.post) ? `<span class="se-ck-ctx">${escapeHtml(c.pre)}<mark>${escapeHtml(c.hit)}</mark>${escapeHtml(c.post)}</span>` : ""}</span>
      <span class="se-ck-act">${x.suggest && x.kind !== "conflict" ? `<button type="button" class="snippet-chip is-fix" data-ck-fix="${i}">✓ แก้เป็น “${escapeHtml(x.suggest)}”</button>` : ""}${x.fix ? `<button type="button" class="snippet-chip is-fix" data-ck-use="${i}">ใช้ตาม SOAP</button>` : ""}${x.start >= 0 && x.field ? `<button type="button" class="snippet-chip" data-ck-show="${i}" aria-label="ดูในข้อความ">${ico("search")}</button>` : ""}<button type="button" class="snippet-chip" data-ck-skip="${i}">ไม่ใช่</button></span>
    </li>`; }).join("")}</ul>${many > 1 ? `<button type="button" class="snippet-chip se-ck-all" data-ck-all>✓ แก้คำทั่วไปทั้งหมด (${many}) <small>ไม่รวมชื่อยาและตัวเลข</small></button>` : ""}`;
}
/** คงรูปตัวพิมพ์ของคำที่ผู้ใช้พิมพ์ (ขึ้นต้นตัวใหญ่ → ขึ้นต้นตัวใหญ่) */
function matchCase(src, w) {
  if (src === src.toUpperCase()) return w.toUpperCase();
  if (src[0] === src[0].toUpperCase()) return w[0].toUpperCase() + w.slice(1);
  return w;
}
/** แก้คำในข้อความตามข้อที่เลือก (ตรวจว่าคำยังอยู่ตำแหน่งเดิม) → ข้อความใหม่ หรือ null */
export function applyTypoFix(text, issue) {
  const t = String(text ?? "");
  if (!issue?.suggest || issue.start < 0) return null;
  if (t.slice(issue.start, issue.end) !== issue.word) return null;
  return t.slice(0, issue.start) + issue.suggest + t.slice(issue.end);
}

/**
 * ข้อมูลที่ SOAP กับฟอร์มบันทึกไม่ตรงกัน → [{ kind:"conflict", key, field, letter, msg, fix? }]
 * @param {object} p ผลการอ่าน SOAP: { an, drugs, drpKeys, intKeys, severityLevel, outcomeStatus }
 * @param {object} f ค่าในฟอร์ม: { an, drugs:[ชื่อ], drpCategories:[value], interventions:[value], severityLevel, outcomeStatus }
 * @param {object} soap ข้อความ S/O/A/P (ใช้ตรวจว่ามีการพูดถึงยาในฟอร์มหรือไม่)
 */
export function soapConflicts(p = {}, f = {}, soap = {}) {
  const out = [];
  const all = SOAP_FIELDS.map(([k]) => String(soap?.[k] ?? "")).join("\n");
  if (!all.trim()) return out;
  const low = all.toLowerCase();
  const norm = (a) => String(a ?? "").replace(/\D/g, "");
  if (p.an && f.an && norm(p.an) && norm(f.an) && norm(p.an) !== norm(f.an)) {
    out.push({ kind: "conflict", key: "an", field: "", letter: "", msg: `AN ในข้อความ SOAP (${p.an}) ไม่ตรงกับช่อง AN (${f.an}) — ตรวจว่าเป็นผู้ป่วยคนเดียวกัน` });
  }
  // ยาในฟอร์มที่ไม่ถูกพูดถึงใน SOAP เลย ขณะที่ SOAP เขียนถึงยาตัวอื่น — อาจกรอกยาผิดตัว
  // (SOAP ที่ไม่เอ่ยชื่อยาเลย เช่น “ขนาดสูงเกิน ไม่ได้ปรับตามไต” ไม่เตือน — สรุป HOSxP ใส่ชื่อยาจากฟอร์มให้อยู่แล้ว)
  if ((p.drugs ?? []).length) {
    for (const d of f.drugs ?? []) {
      const first = String(d).trim().split(/[\s(]/)[0].toLowerCase();
      if (first.length >= 3 && /^[a-z]/.test(first) && !low.includes(first) && !(p.drugs ?? []).some((x) => String(x).toLowerCase().startsWith(first))) {
        out.push({ kind: "conflict", key: `drug:${first}`, field: "", letter: "", msg: `ยา ${d} ในฟอร์มไม่ได้เขียนไว้ใน SOAP — ตรวจชื่อยาให้ตรงกัน` });
      }
    }
  }
  // ชื่อยาไม่ชัด: ไม่ระบุกิน/ฉีด (KCl, morphine) หรือไม่ระบุชนิดอินซูลิน
  for (const x of p.ambig ?? []) if ((f.drugs ?? []).some((d) => d === x.name)) {
    out.push({ kind: "conflict", key: `form:${x.name}`, field: "", letter: "", msg: `ไม่ได้ระบุว่าเป็นยากินหรือยาฉีด — ฟอร์มเลือก ${x.name} ให้ก่อน ถ้าไม่ใช่ให้พิมพ์ IV หรือ PO ต่อท้ายชื่อยา (อีกรูปแบบคือ ${x.other})` });
  }
  if ((p.vague ?? []).includes("insulin") && !(f.drugs ?? []).some((d) => /insulin/i.test(d))) out.push({ kind: "conflict", key: "vague:insulin", field: "", letter: "", msg: "เขียน insulin โดยไม่ระบุชนิด (RI / NPH / Mixtard ฯลฯ) — ระบบจึงยังไม่เลือกชื่อยาให้" });
  for (const x of p.unclear ?? []) if (!(f.drugs ?? []).some((d) => x.options.some((o) => String(d).toLowerCase().startsWith(o.toLowerCase())))) out.push({ kind: "conflict", key: `vague:${x.word}`, field: "", letter: "", msg: `เขียน “${x.word}” ซึ่งมีหลายรายการ (${x.options.join(" / ")}) — ระบบจึงยังไม่เลือกชื่อยาให้ กรุณาพิมพ์ชื่อเต็มหรือเลือกในฟอร์ม` });
  const lab = (list, k) => list.find((x) => x.key === k);
  // DRP: A ระบุปัญหาได้ แต่ฟอร์มเลือก DRP ที่ A ไม่ได้พูดถึง
  if (String(soap.assessment ?? "").trim() && (p.drpKeys ?? []).length) {
    const fromA = new Set(p.drpKeys.map((k) => lab(DRP_CATEGORIES, k)?.value).filter(Boolean));
    const extra = (f.drpCategories ?? []).filter((v) => !fromA.has(v));
    const missing = [...fromA].filter((v) => !(f.drpCategories ?? []).includes(v));
    if (extra.length && missing.length) {
      out.push({ kind: "conflict", key: "drp", field: "assessment", letter: "A", msg: `DRP ในฟอร์ม (${extra.map(shortDrp).join(", ")}) ไม่ตรงกับที่ประเมินใน A (${missing.map(shortDrp).join(", ")})` });
    }
  }
  if (p.ward && f.ward && p.ward !== f.ward) out.push({ kind: "conflict", key: "ward", field: "", letter: "", msg: `หอผู้ป่วยใน SOAP = ${p.ward} แต่ฟอร์มเลือก ${f.ward}`, fix: { ward: p.ward } });
  // ค่าแล็บ / อายุ / น้ำหนัก / CrCl: ตัวเลขใน SOAP กับฟอร์มไม่ตรงกัน
  const nameOf = (v) => v.replace(/\s*\d.*$/, "").toLowerCase(), numOf = (v) => /\d[\d./]*/.exec(v)?.[0] ?? "";
  const parts = String(f.values ?? "").split(/\s*[,;]\s*/).filter(Boolean);
  for (const v of p.clinicalValues ?? []) {
    if (/^(อายุ|น้ำหนัก|crcl)\s/i.test(v)) continue; // ตรวจกับช่องเฉพาะด้านล่าง
    const cur = parts.find((x) => nameOf(x) === nameOf(v));
    if (cur && numOf(cur) !== numOf(v)) out.push({ kind: "conflict", key: `val:${v}`, field: "", letter: "", msg: `${v.replace(/\s*\d.*$/, "")} ใน SOAP = ${numOf(v)} แต่ฟอร์มกรอก ${numOf(cur)}`, fix: { value: [cur, v] } });
  }
  const pt = patientInfoFromText((p.clinicalValues ?? []).join(", "));
  for (const [k, val, cur, name, unit] of [["age", pt.patientAge, f.age, "อายุ", "ปี"], ["wt", pt.patientWeight, f.weight, "น้ำหนัก", "kg"], ["crcl", pt.crcl, f.crcl, "CrCl", "mL/min"]]) {
    if (val == null || cur == null || Math.abs(val - cur) < (k === "crcl" ? 1.01 : 0.05)) continue;
    out.push({ kind: "conflict", key: `${k}:${val}`, field: "", letter: "", msg: `${name}ใน SOAP = ${val} ${unit} แต่ฟอร์มกรอก ${cur} ${unit}`, fix: { pt: [k, val] } });
  }
  // ความรุนแรงนอกช่วงของแบบบันทึก (1–3) → ไม่ถูกอ่าน ต้องบอกให้รู้
  const sv = /(?:ระดับ)?ความรุนแรง\s*(?:ระดับ)?\s*[:=]?\s*([04-9]|\d{2,})(?![\d.])/.exec(all);
  if (sv) out.push({ kind: "conflict", key: `sevRange:${sv[1]}`, field: "", letter: "", msg: `ความรุนแรงใน SOAP = ${sv[1]} แต่แบบบันทึกมีระดับ 1–3 — ตรวจแล้วเลือกระดับในฟอร์ม` });
  const nj = naranjoInText(soap);
  if (nj !== null && f.naranjo?.answered && f.naranjo.score !== nj) out.push({ kind: "conflict", key: `naranjo:${nj}:${f.naranjo.score}`, field: "", letter: "", msg: `Naranjo ใน SOAP = ${nj} คะแนน แต่แบบประเมินในฟอร์มได้ ${f.naranjo.score} คะแนน (ตอบแล้ว ${f.naranjo.answered}/10 ข้อ) — ตอบข้อที่เหลือให้ครบ` });
  // ความรุนแรง / ผลตอบรับ: ระบุใน SOAP ชัด แต่ฟอร์มเลือกต่างออกไป
  if (p.severityLevel && f.severityLevel && Number(p.severityLevel) !== Number(f.severityLevel)) {
    out.push({ kind: "conflict", key: "sev", field: "", letter: "", msg: `ความรุนแรงใน SOAP = ระดับ ${p.severityLevel} แต่ฟอร์มเลือกระดับ ${f.severityLevel}`, fix: { sev: Number(p.severityLevel) } });
  }
  if (p.outcomeStatus && f.outcomeStatus && p.outcomeStatus !== f.outcomeStatus) {
    const th = (v) => OUTCOMES.find((o) => o.value === v)?.th ?? v;
    out.push({ kind: "conflict", key: "out", field: "plan", letter: "P", msg: `ผลตอบรับใน P = ${th(p.outcomeStatus)} แต่ฟอร์มเลือก ${th(f.outcomeStatus)}`, fix: { outcome: p.outcomeStatus } });
  }
  // การจัดการ: P ระบุได้ แต่ฟอร์มไม่มีข้อนั้นเลย
  if (String(soap.plan ?? "").trim() && (p.intKeys ?? []).length && (f.interventions ?? []).length) {
    const fromP = p.intKeys.map((k) => lab(INTERVENTIONS, k)?.value).filter(Boolean);
    if (fromP.length && !fromP.some((v) => f.interventions.includes(v))) {
      out.push({ kind: "conflict", key: "int", field: "plan", letter: "P", msg: `การจัดการในฟอร์มไม่ตรงกับที่เขียนใน P (${fromP.join(", ")})` });
    }
  }
  return out;
}
const shortDrp = (v) => DRP_CATEGORIES.find((d) => d.value === v)?.short ?? v;
export { LETTER as SOAP_LETTER };
