/**
 * soap-check.js — ตรวจทาน SOAP Note ก่อนบันทึก (ไม่แก้ข้อความเอง — แค่ชี้จุดและเสนอคำที่น่าจะถูก)
 *   1) soapTypos(): คำที่น่าจะพิมพ์ผิด แยกตามช่อง S/O/A/P
 *        • ชื่อยาสะกดผิด (เทียบบัญชียา/รายการยา) เช่น “Vancomysin” → Vancomycin
 *        • ศัพท์การแพทย์/แล็บสะกดผิด เช่น “Potasium” → potassium
 *        • ค่าแล็บที่เป็นไปไม่ได้ (จุดทศนิยม/หน่วยผิด) เช่น K 45, INR 35
 *        • คำซ้ำติดกัน เช่น “ให้ ให้”, “dose dose”
 *   2) soapConflicts(): ข้อมูลใน SOAP ไม่ตรงกับฟอร์มบันทึก (AN / ยา / DRP / การจัดการ / ความรุนแรง / ผลตอบรับ)
 *   ทุกข้อเป็นคำเตือน ไม่บล็อกการบันทึก (ระบบไม่เดาแทนผู้บันทึก)
 */
import { DRP_CATEGORIES, INTERVENTIONS, OUTCOMES } from "./constants.js";
import { implausibleValues } from "./utils.js";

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
const VOCAB_SET = new Set(VOCAB.map((w) => w.toLowerCase()));
const VOCAB_CAND = [...VOCAB_SET].filter((w) => w.length >= 6);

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
function drugTokens(drugs) {
  const all = new Set(), main = new Map();
  for (const d of drugs ?? []) {
    const name = typeof d === "string" ? d : d?.name;
    if (!name) continue;
    const words = String(name).toLowerCase().match(/[a-z][a-z-]*/g) ?? [];
    words.forEach((w) => all.add(w));
    const first = String(name).trim().split(/[\s(]/)[0];
    if (first && /^[a-z][a-z-]{3,}$/i.test(first)) main.set(first.toLowerCase(), first);
  }
  return { all, main };
}

/**
 * คำที่น่าจะพิมพ์ผิดในแต่ละช่อง → [{ field, letter, kind, word, start, end, suggest, msg, id }]
 * kind: "drug" | "term" | "value" | "dup"
 * @param {object} soap { subjective, objective, assessment, plan }
 * @param {{ drugs?: Array<string|{name}>, ignore?: Set<string> }} opt
 */
export function soapTypos(soap, { drugs = [], ignore } = {}) {
  const out = [];
  const { all: drugWords, main: drugMain } = drugTokens(drugs);
  const known = (w) => VOCAB_SET.has(w) || drugWords.has(w);
  const drugCand = [...drugMain.keys()];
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
  return out;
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
