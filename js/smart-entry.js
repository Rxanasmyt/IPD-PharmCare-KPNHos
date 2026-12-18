/* =====================================================================
 * smart-entry.js — "⚡ บันทึกด่วนด้วยประโยคเดียว"
 * แยกประโยคภาษาไทย/อังกฤษที่เภสัชกรพิมพ์หรือพูด เช่น
 *   "69/4948 อายุรกรรมชาย warfarin INR 4.2 overdose เสนอลดขนาด แพทย์ยอมรับ"
 * → { an, ward, drugs[], clinicalValues, drpKeys[], intKeys[], riskKeys[], outcomeStatus, severityLevel, ... }
 * ฟังก์ชันล้วน (ไม่แตะ DOM) — ทดสอบได้ใน Node
 * ===================================================================== */

/* ---------- ค่าทางคลินิก ---------- */
const NUM = "(\\d+(?:\\.\\d+)?)";
const VALUE_RULES = [
  { re: new RegExp(`\\bcrcl\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `CrCl ${n} ml/min`, key: "crcl" },
  { re: new RegExp(`\\begfr\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `eGFR ${n} ml/min/1.73m²`, key: "egfr" },
  { re: new RegExp(`\\b(?:scr|s\\.?cr|cr|creatinine|ครีเอตินิน)\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `SCr ${n} mg/dL`, key: "scr" },
  { re: new RegExp(`\\bbun\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `BUN ${n} mg/dL` },
  { re: new RegExp(`\\binr\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `INR ${n}`, key: "inr" },
  { re: new RegExp(`(?:\\bk\\b|\\bpotassium\\b|โพแทสเซียม)\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `K ${n} mEq/L` },
  { re: new RegExp(`(?:\\bna\\b|\\bsodium\\b|โซเดียม)\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `Na ${n} mEq/L` },
  { re: new RegExp(`(?:\\bmg\\b|magnesium|แมกนีเซียม)\\s*[:=]\\s*${NUM}`, "i"), out: (n) => `Mg ${n} mg/dL` },
  { re: new RegExp(`\\b(?:dtx|fbs|bs|glucose|น้ำตาล)\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `DTX ${n} mg/dL` },
  { re: new RegExp(`\\b(?:vanco(?:mycin)?\\s*)?trough\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `Vanco trough ${n} mcg/mL` },
  { re: new RegExp(`\\b(?:hb|hemoglobin)\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `Hb ${n} g/dL` },
  { re: new RegExp(`\\b(?:plt|platelet)\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `Plt ${n}` },
  { re: new RegExp(`\\bwbc\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `WBC ${n}` },
  { re: new RegExp(`\\banc\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `ANC ${n}` },
  { re: new RegExp(`\\b(?:alt|sgpt)\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `ALT ${n} U/L` },
  { re: new RegExp(`\\b(?:ast|sgot)\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `AST ${n} U/L` },
  { re: new RegExp(`\\b(?:tb|t\\.?bil|total bilirubin|bilirubin)\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `TB ${n} mg/dL` },
  { re: new RegExp(`\\b(?:alb|albumin)\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `Alb ${n} g/dL` },
  { re: new RegExp(`\\b(?:ca|calcium)\\s*[:=]\\s*${NUM}|\\bcalcium\\s+${NUM}`, "i"), out: (n) => `Ca ${n} mg/dL` },
  { re: new RegExp(`\\b(?:po4|phos(?:phate|phorus)?)\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `PO4 ${n} mg/dL` },
  { re: new RegExp(`\\bhba1c\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `HbA1c ${n} %` },
  { re: new RegExp(`\\b(?:digoxin|dig)\\s*level\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `Digoxin level ${n} ng/mL` },
  { re: new RegExp(`\\b(?:phenytoin|dph|dilantin)\\s*level\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `Phenytoin level ${n} mcg/mL` },
  { re: new RegExp(`\\b(?:cpk|ck)\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `CK ${n} U/L` },
  { re: new RegExp(`\\b(?:bp|ความดัน)\\s*[:=]?\\s*(\\d{2,3}\\s*/\\s*\\d{2,3})`, "i"), out: (n) => `BP ${n.replace(/\s+/g, "")} mmHg` },
  { re: new RegExp(`\\b(?:pr|hr|pulse|ชีพจร)\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `HR ${n} /min` },
  { re: new RegExp(`\\b(?:rr)\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `RR ${n} /min` },
  { re: new RegExp(`(?:\\bbt\\b|\\btemp\\b|อุณหภูมิ|ไข้)\\s*[:=]?\\s*(3[4-9](?:\\.\\d)?|4[0-2](?:\\.\\d)?)`, "i"), out: (n) => `BT ${n} °C` },
  { re: new RegExp(`\\b(?:spo2|o2\\s*sat|sat)\\s*[:=]?\\s*${NUM}`, "i"), out: (n) => `SpO2 ${n} %` },
  { re: new RegExp(`(?:\\bbw\\b|\\bwt\\b|น้ำหนัก|นน\\.?)\\s*[:=]?\\s*${NUM}\\s*(?:kg|กก\\.?|กิโล)?|${NUM}\\s*(?:kg|กก\\.)(?![a-z])`, "i"), out: (n) => `น้ำหนัก ${n} kg`, key: "weight" },
  { re: new RegExp(`(?:อายุ|\\bage\\b)\\s*[:=]?\\s*${NUM}\\s*(?:ปี|y(?:rs?|ears?)?)?|${NUM}\\s*(?:ปี|yo|y/o)(?![a-z])`, "i"), out: (n) => `อายุ ${n} ปี`, key: "age" },
];

/* ---------- คำสำคัญ → DRP / การจัดการ / แท็ก (ตรวจบนข้อความตัวเล็ก) ---------- */
const DRP_WORDS = [
  ["OVERDOSE", /overdos|over ?dose|high dose|supra ?therapeutic|ขนาด(ยา)?(สูง|มาก)(เกิน|ไป)?|เกินขนาด|สูงเกินไป|dose (สูง|มาก)|ได้(รับ)?ยา(มาก|เกิน)|toxic|เป็นพิษ|ระดับยา(ใน)?(เลือด)?สูง|(trough|level) ?สูง/],
  ["SUBDOSE", /sub ?therapeutic|under ?dos|low dose|ขนาด(ยา)?(ต่ำ|น้อย)(เกิน|ไป)?|ต่ำเกินไป|dose (ต่ำ|น้อย)|ไม่ถึงขนาด|ไม่ถึง(ระดับ)?เป้า|ระดับยา(ใน)?(เลือด)?ต่ำ|(trough|level) ?ต่ำ/],
  ["DDI", /\bddi\b|interaction|ตีกัน|ปฏิกิริยาระหว่างยา|ยาคู่|เสริมฤทธิ์|ต้านฤทธิ์|ห้ามใช้ร่วม|ใช้ร่วมกัน(แล้ว|ทำให้)?(เพิ่ม|ลด)/],
  ["ADR", /\badr\b|allerg|แพ้ยา|แพ้|ผื่น|อาการไม่พึงประสงค์|side ?effect|ผลข้างเคียง|ลมพิษ|urticaria|\brash\b|angioedema|ปากบวม|ตาบวม|\bsjs\b|\bten\b|anaphyla|hypoglyc|น้ำตาลต่ำ|เลือดออก|bleed|qt prolong|ท้องเสียจากยา|ไตวายจากยา|ตับอักเสบจากยา|drug.induced/],
  ["OMISSION", /omission|duplicat|ลืมสั่ง|ไม่ได้สั่ง|สั่งซ้ำ|ซ้ำซ้อน|ยาซ้ำ|ได้ยาซ้ำ|ขาดยาเดิม|ยาเดิม(ไม่ได้|ยังไม่ได้)(สั่ง|รับ|ให้)|ไม่ได้ (continue|cont)/],
  ["ROUTE", /วิถี(การ)?ให้ยา|route|รูปแบบยา|บดไม่ได้|ห้ามบด|ระยะเวลา(ให้ยา|การให้ยา)?(ไม่เหมาะ|นานเกิน)|duration|ให้นานเกิน|อัตราเร็ว|push เร็ว|ความถี่ไม่เหมาะ|เวลาให้ยาไม่เหมาะ|ผสม(ยา)?ไม่ถูก/],
  ["INDICATION", /ไม่มีข้อบ่งใช้|no indication|ไม่มี indication|untreated|ขาดยาที่จำเป็น|ไม่ได้รับยา(ป้องกัน|ที่จำเป็น)?|ยาไม่จำเป็น|unnecessary|ควรได้รับยา|ยังไม่ได้รับยา|need(s)? (additional|drug)/],
  ["SELECTION", /contraindicat|ข้อห้ามใช้|ห้ามใช้(ใน|กับ)|เลือกยาไม่เหมาะ|drug selection|ไม่เหมาะ(สม)?กับ(ผู้ป่วย|โรค|ภาวะ)|ไม่ครอบคลุม(เชื้อ)?|ดื้อยา|de-?escalat|\besbl\b|\bmrsa\b|beers/],
  ["MONITOR", /\btdm\b|monitor|ไม่ได้ติดตาม|ขาดการติดตาม|ยังไม่ได้เจาะ|ไม่ได้เจาะ|ไม่ได้ส่ง(ตรวจ|แล็บ)|ขาดผล(แล็บ|ตรวจ)|ไม่มีผล(แล็บ|inr|ระดับยา)/],
  ["ADHERENCE", /adherence|compliance|ไม่กินยา|ไม่ได้กินยา|กินยาไม่ตรง|กินยาไม่สม่ำเสมอ|ลืมกินยา|หยุดยาเอง|ใช้ยาไม่ถูก|ไม่ใช้ยาตามสั่ง|กินยาผิด|(พ่น|ฉีด)ยาไม่ถูก|เทคนิค(การใช้ยา)?ไม่ถูก/],
  ["MEDERROR", /med(ication)? ?error|คลาดเคลื่อน|จ่ายผิด|ให้ยาผิด|สั่งผิด|ผิดคน|ผิดผู้ป่วย|ผิดชนิด|ฉลากผิด|คัดลอกผิด/],
];
const INT_WORDS = [
  ["DOSE_ADJ", /ลด(ขนาด|dose|ยา|เหลือ|ลงเป็น)|เพิ่ม(ขนาด|dose|เป็น)|ปรับ(ขนาด|dose|ความถี่|เป็น|ยา)|dose adj|เว้นระยะ|ลดความถี่|titrat/],
  ["DOSE_CALC", /ปรับตาม(ค่า)?(ไต|ตับ)|renal dos|คำนวณ(ขนาด|crcl)|ตาม crcl|ตาม egfr/],
  ["STOP", /หยุดยา|หยุด|งดยา|งด(?!เว้น)|\bhold\b|\bstop\b|ยกเลิกยา|discontinu|\boff\b|\bd\/c\b(?! ?home)/],
  ["START", /เริ่มยา|เพิ่มยา|เสนอเริ่ม|ควรเริ่ม|\bstart\b|\badd\b/],
  ["SWITCH", /เปลี่ยน(เป็น)?ยา|เปลี่ยนเป็น|\bswitch\b|change to|ใช้แทน|แทนด้วย/],
  ["IVPO", /iv ?(→|->|to|เป็น) ?po|ฉีดเป็น(ยา)?กิน|switch po|\biv\b.{0,60}(?:เปลี่ยน|switch|step.?down).{0,60}\bpo\b/],
  ["LAB", /ส่ง(ตรวจ)?แล็บ|ตรวจแล็บ|เจาะ|ส่งตรวจ|\blab\b|วัดระดับยา|recheck|repeat (lab|inr|k|scr)/],
  ["COUNSEL", /สอน(?!พ่น|ใช้ยา(พ่น|ฉีด)|ฉีด)|counsel|ให้คำปรึกษา(ผู้ป่วย)?|อธิบายผู้ป่วย|แนะนำผู้ป่วย|education/],
  ["TECH_TEACH", /สาธิตกลับ|teach ?back|สอน(พ่น|ฉีด|ใช้ยา(พ่น|ฉีด)|เทคนิค)|technique/],
  ["NARANJO", /naranjo|probable|possible|definite|doubtful/],
  ["MEDREC", /med ?rec|ทบทวนยาเดิม|ทบทวนยา/],
  ["CONSULT_MD", /ปรึกษา(แพทย์|หมอ)|แจ้ง(แพทย์|หมอ)|โทร(หา|แจ้ง)?(แพทย์|หมอ)|consult|เสนอ(แพทย์|หมอ)|\bdr\.? ?(ปรับ|รับทราบ)/],
  ["NURSE", /ประสานพยาบาล|แจ้งพยาบาล|บอกพยาบาล|แจ้ง ?(ward|ns|หอผู้ป่วย)|ประสาน ?(ward|หอผู้ป่วย)/],
  ["DRUG_INFO", /ให้ข้อมูลยา|drug info/],
  ["ME_REPORT", /รายงาน(ความ)?คลาดเคลื่อน|รายงานความเสี่ยง|\bme report\b|\bhrms\b|risk report/],
  ["FOLLOW", /ติดตามผล|ติดตามซ้ำ|ประเมินซ้ำ|follow|f\/u|ติดตาม(อาการ|ค่า|inr|ระดับ)/],
];
const RISK_WORDS = [
  ["RENAL", /ปรับตาม(ค่า)?ไต|ไตวาย|ไตเสื่อม|ไตบกพร่อง|\bckd\b|\baki\b|\besrd\b|ฟอกไต|dialysis|\bhd\b|renal|\bcrcl\b|\begfr\b/],
  ["HEPATIC", /ตับ(บกพร่อง|แข็ง|อักเสบ|วาย)|cirrho|hepatic|child.?pugh/],
  ["WARFARIN", /warfarin|orfarin|\binr\b|enoxaparin|heparin|rivaroxaban|apixaban|dabigatran|ต้านการแข็งตัว/],
  ["ADR", /\badr\b|แพ้ยา|ผื่น|allerg|ลมพิษ|\bsjs\b|anaphyla/],
  ["INSULIN", /insulin|อินซูลิน|\bri\b|\bnph\b|mixtard/],
  ["REFER", /refer|ส่งต่อ ?รพ|รีเฟอร์/],
  ["DISCHARGE", /จำหน่าย|discharge|กลับบ้าน|\bd\/c\b ?home/],
  ["PREG", /ตั้งครรภ์|ให้นมบุตร|pregnan|lactat|\bga\b ?\d/],
  ["NG", /\bng\b|สายยาง|กลืนลำบาก|tube feed|\bog tube|\bpeg\b/],
  ["POLY", /polypharm|ยาหลายขนาน|ยาหลายตัว/],
  ["AMS", /antibiotic|ยาปฏิชีวนะ|\bams\b|ฆ่าเชื้อ|\babx\b/],
  ["PEDS", /ผู้ป่วยเด็ก|pediatric|ทารก/],
  ["GERI", /ผู้สูงอายุ|elderly|geriatric/],
  ["NTI", /\bnti\b|narrow therapeutic/],
];

/* ผลการตอบรับ — ตรวจรูปปฏิเสธ/บางส่วนก่อน "ยอมรับ" */
const OUTCOME_WORDS = [
  ["Rejected", /ไม่ยอมรับ|ไม่รับ|ไม่เห็นด้วย|ปฏิเสธ|reject|not accept|แพทย์ไม่ปรับ|คงเดิม|ไม่เปลี่ยน|แพทย์ขอคง|ให้คง(ขนาด|ยา)?เดิม/],
  ["Modified", /ยอมรับบางส่วน|รับบางส่วน|บางส่วน|modif|partial|ปรับเป็นอย่างอื่น/],
  ["Pending", /รอ(ติดตาม|แพทย์|หมอ|ผล|ตอบ|คำสั่ง|dr)|pending|ยังไม่ตอบ/],
  ["Accepted", /ยอมรับ|เห็นด้วย|accept|แพทย์(ปรับ|สั่ง|order|หยุด|เปลี่ยน|off)(ตาม|ให้|แล้ว)|\bok\b|โอเค|ปรับตามที่เสนอ|แก้ไขแล้ว|ได้รับการแก้ไข/],
];
const SOURCE_WORDS = [
  ["Consult", /\bconsult(ed)?\b|ถูกปรึกษา|แพทย์ปรึกษา|ปรึกษามา|พยาบาลถาม/],
  ["MedRec", /med ?rec|รับใหม่|admit ใหม่|ทบทวนยาเดิม/],
];

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isLatin = (s) => /^[a-z0-9]/i.test(s);

/* คำทั่วไป/ชื่อโรค/ค่าแล็บ ที่บังเอิญเป็นคำแรกหรือคำในวงเล็บของชื่อยา — ไม่ใช้เป็นชื่อเรียกย่อ
 * (เช่น "hepatitis" → วัคซีน, "urea 40" → ครีม Urea) ยังจับได้ถ้าพิมพ์ชื่อยาเต็ม */
const WEAK_ALIASES = new Set([
  "insulin", "vitamin", "calcium", "sodium", "potassium", "magnesium", "ferrous", "gpo-vir", "zinc", "human", "milk", "olive", "silver",
  "sterile", "activated", "hydrogen", "urea", "hepatitis", "influenza", "tetanus", "rabies", "covid-19", "meningococcal", "equine",
  "tuberculin", "analgesic", "aromatic", "topical", "eye/ear", "antacid", "enteral nutrition", "bowel preparation", "prenatal vitamin",
  "pfizer", "astrazeneca", "dextrose", "glycerin", "lactated", "folic", "salicylic", "benzyl", "alum",
]);
/** ชื่อเรียกที่ใช้จับคู่ชื่อยาในประโยค: ชื่อเต็ม, ชื่อก่อนวงเล็บ, ชื่อในวงเล็บ, คำแรก (≥4 ตัว) */
function drugAliases(name) {
  const out = new Set();
  const n = name.toLowerCase().trim();
  out.add(n);
  const base = n.replace(/\s*\(.*\)\s*/g, " ").trim();
  if (base) out.add(base);
  for (const m of n.matchAll(/\(([^)]+)\)/g)) {
    const inner = m[1].trim();
    if (inner.length >= 4 && !/oral|inj|nebule|regular/.test(inner) && !WEAK_ALIASES.has(inner)) out.add(inner);
  }
  const first = base.split(/[\s/]/)[0];
  if (first.length >= 4 && !WEAK_ALIASES.has(first)) out.add(first);
  return [...out].filter((a) => a.length >= 3);
}

/** ความแรงที่พิมพ์ต่อจากชื่อยา (เช่น "amlodipine 5 mg") ตรงกับความแรงที่มีใน รพ. → "Amlodipine 5 mg tab" */
function withStrength(name, info, after) {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(mcg|mg|g|ml|iu|units?|%)(?![a-z])/i.exec(after);
  if (!m || !info) return name;
  const want = `${m[1]} ${m[2].toLowerCase()}`;
  const hit = info.split(/,\s*/).map((x) => x.replace(/\s*\(นอกบัญชี\)\s*$/, "").trim())
    .find((x) => x.toLowerCase() === want || x.toLowerCase().startsWith(`${want} `));
  return hit ? `${name} ${hit}` : name;
}

/**
 * parseSmartEntry(text, { drugs: [{name}], wards: [string], today: Date })
 * คืนค่าที่จับได้ + รายการ hit (ส่วนของประโยคที่ถูกใช้) สำหรับแสดงผล
 */
export function parseSmartEntry(text, { drugs = [], wards = [], today = new Date() } = {}) {
  const raw = String(text ?? "").replace(/\s+/g, " ").trim();
  const low = raw.toLowerCase();
  const r = { an: "", ward: "", drugs: [], clinicalValues: [], drpKeys: [], intKeys: [], riskKeys: [], outcomeStatus: "", severityLevel: 0, detectionSource: "", serviceDate: "", isHighlight: false, age: null, sex: "", nums: {} };
  if (!raw) return r;

  // AN: "AN 690004948" / ย่อ 69/4948 หรือ 69.4948 (แป้นตัวเลข) / ตัวเลข 9 หลัก
  // ตัดค่าที่หน้าตาเหมือน AN แบบย่อออกก่อน: ความดัน (BP 90/60), อัตราส่วน/ขนาดยา (1/2 tab)
  const anSrc = raw.replace(/(?:\bbp|ความดัน)\s*[:=]?\s*\d{2,3}\s*\/\s*\d{2,3}/gi, " ").replace(/\d+\/\d+\s*(?:tab|เม็ด|mg|ml|amp)/gi, " ");
  const anM = /\ban\s*[:#]?\s*(\d{2}[/.,\-]\d{1,7}|\d{6,10})\b/i.exec(anSrc) || /(?:^|\s)(\d{2}\/\d{1,7}|\d{2}[.,\-]\d{4,7})(?=\s|$)/.exec(anSrc) || /(?:^|\s)(\d{9})(?=\s|$)/.exec(anSrc);
  if (anM) r.an = anM[1];

  // วันที่: เมื่อวาน / วานซืน
  const dayShift = /วานซืน/.test(low) ? 2 : /เมื่อวาน|yesterday/.test(low) ? 1 : 0;
  if (dayShift) {
    const d = new Date(today); d.setDate(d.getDate() - dayShift);
    r.serviceDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  // Ward: ชื่อเต็ม (ไม่สนช่องว่าง) — เลือกชื่อที่ยาวที่สุดที่ตรง
  const compact = low.replace(/\s+/g, "");
  r.ward = [...wards].filter(Boolean).sort((a, b) => b.length - a.length).find((w) => compact.includes(w.toLowerCase().replace(/\s+/g, ""))) || "";
  // เพศ (ใช้คำนวณ CrCl) — ตัดชื่อหอผู้ป่วย (เช่น "อายุรกรรมชาย") ออกก่อน
  const noWard = r.ward ? low.replace(new RegExp(r.ward.toLowerCase().split("").map(esc).join("\\s*"), "g"), " ") : low;
  const sx = /(?:ผู้ป่วย|คนไข้|เพศ|pt\.?)\s*(ชาย|หญิง)|\b(male|female)\b|\d+\s*(?:yo|y\/o|ปี)\s*(ชาย|หญิง|m|f)\b|(?:^|\s)(ชาย|หญิง)\s*(?:อายุ\s*)?\d+\s*(?:ปี|yo)/.exec(noWard);
  if (sx) { const v = sx.slice(1).find(Boolean); r.sex = /^(หญิง|female|f)$/.test(v) ? "F" : "M"; }

  // ยา: จับคู่ชื่อเรียกที่ยาวที่สุดก่อน เรียงตามตำแหน่งในประโยค
  const taken = [];
  const hits = [];
  const cands = [];
  for (const d of drugs) for (const a of drugAliases(d.name)) cands.push({ a, name: d.name, info: d.info ?? "" });
  cands.sort((x, y) => y.a.length - x.a.length);
  for (const { a, name, info } of cands) {
    const re = isLatin(a) ? new RegExp(`(?:^|[^a-z0-9])(${esc(a)})(?![a-z0-9])`, "i") : new RegExp(`(${esc(a)})`, "i");
    const m = re.exec(low);
    if (!m) continue;
    const start = m.index + m[0].indexOf(m[1]), end = start + m[1].length;
    if (taken.some(([s, e]) => start < e && end > s)) continue;
    if (hits.some((h) => h.name === name)) continue;
    taken.push([start, end]);
    hits.push({ name: withStrength(name, info, low.slice(end)), start });
  }
  r.drugs = hits.sort((x, y) => x.start - y.start).map((h) => h.name);

  // ค่าทางคลินิก
  for (const rule of VALUE_RULES) {
    const m = rule.re.exec(raw);
    if (!m) continue;
    const n = m.slice(1).find((x) => x !== undefined);
    if (!n) continue;
    // ไม่ให้เลข AN กลายเป็นค่าแล็บ
    if (r.an && r.an.includes(n) && n.length >= 4) continue;
    r.clinicalValues.push(rule.out(n));
    if (rule.key === "age") r.age = Number(n);
    if (rule.key) r.nums[rule.key] = Number(n);
  }

  // ประโยคปฏิเสธการแพ้ (เช่น "ปฏิเสธแพ้ยา", "ไม่มีประวัติแพ้ยา", "NKDA") ไม่ใช่ ADR และไม่ใช่ผล "ไม่ยอมรับ"
  const kw = low.replace(/(?:ไม่มี|ปฏิเสธ|ไม่)\s*(?:ประวัติ)?\s*(?:การ)?แพ้(?:ยา)?(?:ใด ?ๆ|อะไร)?|\bnkda\b|\bnka\b|no known (?:drug )?allerg\w*|denie[sd] (?:drug )?allerg\w*|ไม่(?:มี|พบ)(?:อาการ)?\s*(?:adr|ผื่น|ผลข้างเคียง|อาการไม่พึงประสงค์)\S*/g, " ");
  const pick = (list, t = kw) => list.filter(([, re]) => re.test(t)).map(([k]) => k);
  // "เสี่ยงเลือดออก / ป้องกันผื่น / ไม่พบ ADR" = ยังไม่เกิด → ไม่นับเป็น ADR
  const kwDrp = kw.replace(/(?:เสี่ยง|ป้องกัน|ระวัง|เฝ้าระวัง)(?:ต่อ)?(?:การ)?(?:เกิด)?\s*\S+|ไม่(?:มี|พบ)(?:อาการ)?\s*(?:adr|ผื่น|เลือดออก|ผลข้างเคียง)\S*/g, " ");
  r.drpKeys = pick(DRP_WORDS, kwDrp);
  r.intKeys = pick(INT_WORDS);
  // IV→PO ครอบคลุม "เปลี่ยนยา" อยู่แล้ว
  if (r.intKeys.includes("IVPO")) r.intKeys = r.intKeys.filter((k) => k !== "SWITCH");
  // "ลดขนาด" ไม่ใช่การหยุดยา
  r.riskKeys = pick(RISK_WORDS);
  if (r.age != null && r.age >= 60) r.riskKeys.push("GERI");
  const kidney = r.nums.crcl ?? r.nums.egfr;
  if (kidney != null && kidney < 60) r.riskKeys.push("RENAL");
  if (r.age != null && r.age < 15) r.riskKeys.push("PEDS");
  r.riskKeys = [...new Set(r.riskKeys)];

  r.outcomeStatus = pick(OUTCOME_WORDS)[0] || "";
  r.detectionSource = pick(SOURCE_WORDS)[0] || "";
  const sev = /(?:ระดับ|severity|sev|level|lv\.?)\s*([123])\b/i.exec(raw);
  if (sev) r.severityLevel = Number(sev[1]);
  r.isHighlight = /เคสเด่น|ผลงานเด่น|highlight|⭐/.test(low);
  return r;
}

/** ข้อความรายละเอียดจากประโยค: ตัด AN / Ward / ค่าแล็บที่ย้ายไปช่องค่าทางคลินิกแล้วออก */
export function noteFromEntry(text, parsed) {
  let s = String(text ?? "").replace(/\s+/g, " ").trim();
  if (parsed.an) s = s.replace(new RegExp(`\\b(?:an\\s*[:#]?\\s*)?${esc(parsed.an)}\\b`, "i"), " ");
  if (parsed.ward) s = s.replace(new RegExp(parsed.ward.split("").map(esc).join("\\s*"), "i"), " ");
  s = s.replace(/วานซืน|เมื่อวาน/g, " ").replace(/(?:ระดับ|severity|sev|level)\s*[123]\b/gi, " ").replace(/เคสเด่น|⭐/g, " ");
  return s.replace(/\s+/g, " ").replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, "").trim();
}
