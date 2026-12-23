/* =====================================================================
 * smart-entry.js — "⚡ บันทึกด่วนด้วยประโยคเดียว"
 * แยกประโยคภาษาไทย/อังกฤษที่เภสัชกรพิมพ์หรือพูด เช่น
 *   "69/4948 อายุรกรรมชาย warfarin INR 4.2 overdose เสนอลดขนาด แพทย์ยอมรับ"
 * → { an, ward, drugs[], clinicalValues, drpKeys[], intKeys[], riskKeys[], outcomeStatus, severityLevel, ... }
 * ฟังก์ชันล้วน (ไม่แตะ DOM) — ทดสอบได้ใน Node
 * ===================================================================== */
import { labText, infantYears, INFANT } from "./clinical-parse.js";

/* ---------- ค่าทางคลินิก ---------- */
// "นัดเจาะ INR 1 สัปดาห์" = ระยะเวลา ไม่ใช่ค่าแล็บ ("INR 3.2 วันนี้" ยังเป็นค่า)
const NUM = "(\\d+(?:\\.\\d+)?)(?![\\d.]*\\s*(?:สัปดาห์|เดือน|วัน|ชั่วโมง|weeks?|wks?|months?|days?)(?:(?=ต่อมา|ถัดไป|ข้างหน้า|หลัง)|(?![ก-๙a-z])))";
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
  { re: INFANT, out: (n, m) => `อายุ ${n} ${m[2]}`, key: "infant" }, // อายุเป็นเดือน/วัน ไม่ใช่ปี
  { re: new RegExp(`(?:อายุ|\\bage\\b)\\s*[:=]?\\s*${NUM}(?![\\d.]|\\s*(?:เดือน|สัปดาห์|วัน(?!ที่|นี้)))\\s*(?:ปี|y(?:rs?|ears?)?)?|${NUM}\\s*(?:ปี|yo|y/o)(?![a-z])`, "i"), out: (n) => `อายุ ${n} ปี`, key: "age" },
];

/* ---------- คำสำคัญ → DRP / การจัดการ / แท็ก (ตรวจบนข้อความตัวเล็ก) ---------- */
const DRP_WORDS = [
  ["OVERDOSE", /overdos|ขนาดเริ่มต้น\s*(?:สูง|มาก)|ขนาด(?:ยา)?[^,;\n]{0,30}ไม่เหมาะ(?:สม)?(?:กับ|สำหรับ)?\s*(?:ค่า)?\s*(?:crcl|egfr|ไต)|ขนาด(?:ยา)?(?:(?!แต่|ไม่)[^,;\n]){0,30}(?:สูง|มาก)(?:เกิน)?ไป|(?:crcl|egfr|scr|ไต)[^,;\n]{0,30}ไม่ได้ปรับ(?:ขนาด|\s*dose)|ไม่ได้ปรับ(?:ขนาด|\s*dose)[^\n]{0,25}(?:crcl|egfr|ไต)|q\s*(?:6|8|12)\s*h[^\n]{0,40}(?:crcl|egfr)[^\n]{0,30}ควร(?:ให้|ได้)?\s*(?:วันละ\s*(?:1\s*)?ครั้ง|q\s*24\s*h|od(?![a-z]))|\d\s*(?:mg|g|mcg|units?)(?:\/\S+)?\s*(?:od|bid|tid|qid|q\d+h)?\s*มากเกิน|เกิน\s*\d+(?:[-–.]\d+)?\s*(?:mg|g|mcg)\s*\/\s*kg|ขนาด(?:ยา)?เกิน|เกินสำหรับ(?:ผู้ป่วย)?ไต|(?:สูง|มาก|เกิน)กว่า\s*(?:ขนาด)?\s*(?:ยา)?\s*ที่\s*(?:แนะนำ|ควร)|เกิน\s*\d+(?:[.,]\d+)?\s*(?:mg|g)\s*(?:\/|ต่อ)\s*(?:วัน|day)|not (?:been )?(?:dose[- ]?)?adjusted (?:for|to) (?:renal|crcl|egfr|kidney)|(?:dose|dosage)\s*(?:is\s*)?(?:too|very)\s*high|too high (?:a )?dose|exceed\w* (?:the )?max\w*|ได้(รับ)?ขนาดเกิน|เกิน(ขนาด)?สูงสุด|over ?dose|high dose|supra ?therapeutic|ขนาด(ยา)?(สูง|มาก)(เกิน|ไป)?|เกินขนาด|สูงเกินไป|dose (สูง|มาก)|ได้(รับ)?ยา(มาก|เกิน)|(?<![a-z])toxic|เป็นพิษ|ระดับยา(ใน)?(เลือด)?สูง|(trough|level) ?สูง|(สูง|มาก)(กว่า|เกิน)(ช่วง)?\s*(เป้า|รักษา|target|therapeutic|ระดับเป้า)|above (target|goal|therapeutic)|ไม่(ได้)?(ถูก)?ปรับ(ขนาด)?(ยา)?\s*ตาม\s*(การทำงานของ|ค่า)?\s*(ไต|crcl|egfr)|not (renal(ly)?|dose)[- ]?adjust|ขนาด(ยา)?รักษา.{0,30}(crcl|egfr)\s*(<|น้อยกว่า|ต่ำกว่า)/],
  ["SUBDOSE", /ขนาด(?:ยา)?(?:(?!แต่|ไม่)[^,;\n]){0,30}(?:ต่ำ|น้อย)(?:เกิน)?ไป|\d\s*(?:mg|g|mcg|units?)(?:\/\S+)?\s*(?:od|bid|tid|qid|q\d+h)?\s*(?:น้อย|ต่ำ)เกิน|(?:ต่ำ|น้อย)กว่า\s*\d+(?:\.\d+)?(?:\s*[-–]\s*\d+(?:\.\d+)?)?\s*(?:mg|g|mcg)\s*\/\s*kg|(?:ต่ำ|น้อย)กว่า\s*(?:ขนาด)?\s*(?:ยา)?\s*ที่\s*(?:แนะนำ|ควร)|sub ?therapeutic|(?:dose|dosage)\s*(?:is\s*)?too low|too low (?:a )?dose|under ?dos|low dose|ขนาด(ยา)?(ต่ำ|น้อย)(เกิน|ไป)?|ต่ำเกินไป|dose (ต่ำ|น้อย)|ไม่ถึงขนาด|ไม่ถึง(ระดับ)?เป้า|ระดับยา(ใน)?(เลือด)?ต่ำ|(trough|level) ?ต่ำ|(ขนาด|dose)\s*(ยา)?\s*ไม่\s*(เพียงพอ|พอ|ถึง)|ต่ำกว่า(ช่วง)?\s*(เป้า|รักษา|target|therapeutic)|below (target|goal|therapeutic)/],
  ["DDI", /\bddi\b|ยา\s*(?:กับ|ร่วมกับ|\+)\s*ยา[^;\n]{0,8}inr\s*(?:เพิ่ม|สูง|[4-9])|(?:metronidazole|tinidazole|cefoperazone|disulfiram)[^,;\n]{0,30}(?:สุรา|เหล้า|แอลกอฮอล์|เบียร์)|interaction|ดูดซึม(?:ยา)?\s*(?:ได้)?(?:ลดลง|น้อยลง)|(?:ลด|รบกวน)การดูดซึม|ตีกัน|ปฏิกิริยาระหว่างยา|ยาคู่|เสริมฤทธิ์|ต้านฤทธิ์|ห้ามใช้ร่วม|ใช้ร่วมกัน(แล้ว|ทำให้)?(เพิ่ม|ลด)|ยา\s*(?:\S+\s*){0,3}?(?:ร่วม(?:กับ)?|\+|คู่กับ)\s*ยา(?!\s*(?:ที่|เดิม))(?![^;\n]*(?<!ไม่)เหมาะสม)/],
  ["ADR", /\badr\b|(?:หยุดหายใจ|หายใจช้า|ความดันตก|หมดสติ|ซึมลง|คลื่นไส้|อาเจียน|เวียนศีรษะ|หน้ามืด|ใจสั่น)\S*\s*หลัง\s*(?:ได้(?:รับ)?|ฉีด|กิน|ให้)\s*ยา|สงสัย\s*(?:ติดเชื้อ\s*)?(?:c\.?\s*diff|cdi(?![a-z])|clostridi)|(?:insulin|glipizide|glibenclamide|gliclazide|mixtard)[^;\n]{0,50}dtx\s*[1-6]\d(?![\d.])|(?:amitriptyline|nortriptyline|imipramine|hyoscine|chlorpheniramine|cpm|pseudoephedrine|trihexyphenidyl|benzhexol|benztropine)[^,;\n]{0,30}ปัสสาวะ(?:ไม่ออก|คั่ง|ลำบาก)|(?<!(?:ร่วม|\+|คู่กับ)[^,;\n]*)ทำให้\s*(?:ค่า)?\s*(?:k|na|scr|cr|alt|ast|plt|wbc|โพแทสเซียม|โซเดียม)\s*(?:สูง|ต่ำ|เพิ่ม|ลด|[:=]?\s*\d)|ยา[^,;\n]{0,20}แล้ว\s*(?:มี|เกิด|รู้สึก)?(?:อาการ)?\s*(?:ใจสั่น|หน้ามืด|เวียนศีรษะ|คลื่นไส้|อาเจียน|ท้องเสีย|มือสั่น|ง่วงซึม|ซึม|ขาบวม|เท้าบวม|ปวดท้อง|ท้องผูก|คอบิด|ตาเหลือก)(?!\S*\s*(?:ดีขึ้น|ลดลง|หาย|ทุเลา|น้อยลง))|สงสัย(?:ว่า)?\s*(?:เกิด|เป็น)?\s*จาก\s*(?:การใช้)?\s*ยา(?=[\s,;.]|$)(?!\s*(?:ร่วม|\+))|(?:amlodipine|nifedipine|felodipine|manidipine|lercanidipine|pioglitazone)[^,;\n]{0,30}(?:ขา|เท้า)บวม|(?:morphine|fentanyl|pethidine|midazolam|diazepam|lorazepam|phenobarb\w*|magnesium)[^,;\n]{0,30}(?:หายใจช้า|กดการหายใจ)|(?:(?<![a-z])(?:k|na|mg|ca)|potassium|sodium|โพแทสเซียม|โซเดียม)\s*(?:ในเลือด)?\s*(?:ต่ำ|สูง)\s*(?:จาก|เนื่องจาก)\s*(?:การ)?\s*(?:ได้(?:รับ)?|ใช้)?\s*ยา(?!\s*(?:ร่วม|\+))|dystonia|ได้(?:รับ)?\s*ยา\s*แล้วเกิด|(?:ไอ|ปัสสาวะ(?:คั่ง|ไม่ออก|ลำบาก)|สับสน|ซึม|มือสั่น|ตัวเหลือง|ปากแห้ง|นอนไม่หลับ)\s*จาก\s*(?:ยา|acei)(?!\s*(?:ร่วม|\+))|อาการข้างเคียง|(?:สัมพันธ์|เกี่ยวข้อง)กับ\s*(?:การ\s*(?:ได้(?:รับ)?|ใช้|กิน|ให้))?\s*ยา(?=[\s,;]|$)|ไอแห้ง|red ?man|(?:hyper|hypo)[a-z]+(?:emia|tension)\s*(?:จาก|from|due to|secondary to)\s*ยา(?!\s*(?:ร่วม|\+|และ|กับ))|(?:nephro|hepato|oto|neuro|cardio|myelo)-?toxic\w*|(?:hypotension|bradycardia|tachycardia|neutropenia|ความดันต่ำ|หัวใจเต้นช้า|อาการ\S*|ไอ|ผื่น\S*|บวม\S*|ซึม\S*)\s*สงสัย(?:ว่า)?\s*(?:เกิด|เป็น)?\s*จาก\s*(?:การใช้\s*)?ยา|(?:neutropenia|agranulocytosis|thrombocytopenia|rhabdomyolysis|myopathy|bradycardia|hypotension|dystonia|ototoxic\w*|nephrotoxic\w*|ความดันต่ำ|หัวใจเต้นช้า|ความดันตก)\s*(?:จาก|from|due to)\s*ยา(?!\s*(?:ร่วม|\+|และ|กับ))|ยา\s*-?\s*induced|(?:ทำให้|เกิด|เนื่องจาก|เพราะ)\s*(?:เกิด)?\s*(?:ความดันต่ำ|ความดันตก|หัวใจเต้นช้า|bradycardia|hypotension|neutropenia|dystonia|แผลในกระเพาะ)|(?:ทำให้|เกิด|จากยา|เพราะ|เนื่องจาก)\s*(?:เกิด)?\s*(?:ขาบวม|เท้าบวม|เกล็ดเลือดต่ำ|คลื่นไส้|อาเจียน|ท้องเสีย|ท้องผูก|เวียนศีรษะ|หน้ามืด|ง่วงซึม|กล้ามเนื้ออ่อนแรง|ปวดกล้ามเนื้อ|ใจสั่น)|\bhit\b|(?:บวม|คลื่นไส้|อาเจียน|ท้องเสีย|ท้องผูก|เวียนศีรษะ|ง่วงซึม|หน้ามืด|ใจสั่น|ปวดกล้ามเนื้อ)\S*\s*จาก\s*ยา|allerg|แพ้ยา|แพ้|ผื่น|อาการไม่พึงประสงค์|side ?effect|ผลข้างเคียง|ลมพิษ|urticaria|\brash\b|angioedema|ปากบวม|ตาบวม|\bsjs\b|\bten\b|anaphyla|hypoglyc|น้ำตาลต่ำ|(?:dtx|น้ำตาล(?:ในเลือด)?)\s*[:=]?\s*[1-6]\d(?![\d.])[^,;\n]{0,12}(?:หลัง|จาก)[^,;\n]{0,20}ยา|เลือดออก|bleed|qt prolong|ท้องเสียจากยา|ไตวายจากยา|ตับอักเสบจากยา|drug.induced/],
  ["OMISSION", /omission|ไม่มี\s*ยา[^,;\n]{0,30}ใน\s*(?:คำสั่ง|ใบสั่ง|order)|ยาเดิม[^,;\n]{0,80}ขาด\s*ยา|ไม่มีคำสั่ง(?:ใช้)?\s*ยา|duplicat|ซ้ำ\s*กลุ่ม|ไม่ได้(?:รับ)?\s*ยา\s*ที่(?:เคย)?(?:กิน|ใช้|ทาน)(?:อยู่)?(?:เป็น)?(?:ประจำ|เดิม)|(?:ใบสั่งยา|คำสั่ง(?:ยา|แพทย์)?|order)\s*(?:นี้)?\s*ไม่มี|ลืมสั่ง|ไม่ได้สั่ง|สั่งซ้ำ|ซ้ำซ้อน|ยาซ้ำ|ได้ยาซ้ำ|ขาดยาเดิม|ยาเดิม(ไม่ได้|ยังไม่ได้)(สั่ง|รับ|ให้)|ไม่ได้ (continue|cont)|ไม่ได้(ถูก)?สั่ง(ต่อ|ใช้)?|ยาเดิม.{0,40}(ไม่ได้|ยังไม่ได้|ไม่ถูก)(ถูก)?(สั่ง|ให้|ต่อ|continue)|ซ้ำ\s*\d+\s*(รายการ|ตัว|ชนิด)|ซ้ำ(กัน|ซ้อน)/],
  ["ROUTE", /ฉีด[^,;\n]{0,40}(?:กิน|ทาน|รับประทาน)(?:อาหาร|ยา)?ได้|(?<![a-z])(?:sr|xr|cr|er|retard|gits)(?![a-z])(?:(?!ห้าม|ไม่)[^,;\n]){0,20}(?:หัก|แบ่ง|บด|เคี้ยว)|(?:ผ่าน|ทาง)\s*(?:peripheral|เส้นเลือดส่วนปลาย|หลอดเลือดดำส่วนปลาย)(?![^;\n]*(?<!ไม่)เหมาะสม)|(?:เปิด|แกะ)\s*แคปซูล\S*\s*(?:ให้|ทาง|ผสม)|ตกตะกอน|(?:ต่อเนื่อง|นาน|มา|ครบ)\s*\d+\s*(?:วัน|สัปดาห์)[^,;\n]{0,20}เกินความจำเป็น|เข้ากันไม่ได้|บด\S*\s*(?:ให้)?ทาง|(?<![a-z])iv(?![a-z])[^,;\n]{0,40}(?:รับประทาน|ทาน|กิน)(?:อาหาร|ยา)?ได้|วิถี(การ)?ให้ยา|(?<![a-z])iv(?![a-z])[^,;\n]{0,40}(?:กินได้แล้ว|กินยาได้)|(?:ควร|สามารถ)เปลี่ยน\s*(?:จาก\s*)?(?:ยา\s*)?iv\s*(?:เป็น|→|->|to)\s*po|ถูกบด|แกะ(?:แคปซูล|เม็ด|ยา)?\S*\s*ให้ทาง|บดให้|บดยา|ไม่เข้ากัน|incompatib|route|รูปแบบยา|บดไม่ได้|ห้ามบด|ระยะเวลา(ให้ยา|การให้ยา)?(ไม่เหมาะ|นานเกิน)|duration|ให้นานเกิน|อัตราเร็ว|push เร็ว|เร็วเกิน(ไป)?|rate (เร็ว|สูง)|นานเกิน(กว่า)?|เกินระยะเวลา|ความถี่ไม่เหมาะ|เวลาให้ยาไม่เหมาะ|ผสม(ยา)?ไม่ถูก/],
  ["INDICATION", /(?:ผู้ป่วย|ตั้งครรภ์|หญิง)[^,;\n]{0,40}(?:ยัง)?ไม่ได้รับ\s*ยา\s*$|ยังไม่ได้เริ่ม\s*ยา|ยังไม่ได้(?:รับ)?\s*(?:ppi|statin|acei|arb|beta.?blocker|antiplatelet|anticoagulant)(?![a-z])|ยังไม่ได้รับการ(?:แก้ไข|รักษา)|ไม่ได้(?:รับ)?\s*ยา[^,;\n]{0,60}ทั้ง\s*(?:ๆ\s*)?ที่\s*(?:มีข้อบ่งใช้|ไม่มีข้อห้าม|ควร)|ไม่มีข้อบ่งใช้|ไม่ได้\s*ยาป้องกัน|ยังไม่ได้(?:รับ)?\s*ยา(?!\s*(?:เดิม|ที่บ้าน))|no indication|ไม่มี indication|untreated|ขาดยาที่จำเป็น|ไม่ได้รับยา(?!ที่บ้าน|เดิม|มา\s*\d)(ป้องกัน|ที่จำเป็น)?|ไม่ได้รับ\s*(?:ยา\s*)?(?:\S+\s*){0,2}?(เสริม|ทดแทน|ป้องกัน|ตามที่ควร|ตามข้อบ่งใช้|ที่ควรได้)|ยาไม่จำเป็น|unnecessary|ควรได้รับยา|ยังไม่ได้รับยา|need(s)? (additional|drug)/],
  ["SELECTION", /contraindicat|(?:เชื้อ|c\/s|culture)\s*ดื้อ|(?:สั่ง|ได้(?:รับ)?|ให้)\s*(?:ใช้\s*)?ยา[^,;\n]{0,25}(?:ผู้ป่วย|คนไข้)\s*(?:ที่)?\s*(?:มี)?\s*(?:ประวัติ)?\s*แพ้|แพ้\s*ยา[^,;\n]{0,40}(?:ได้รับการ|ถูก|แพทย์)สั่ง|(?:ประวัติ)?แพ้\s*(?:ยา\s*)?(?:[a-z-]+\s*)?แต่\s*(?:ยัง)?(?:ได้|สั่ง|แพทย์สั่ง|มีการสั่ง)|ข้อห้ามใช้|ห้ามใช้(?!\s*(?:ร่วม|คู่))|เลือกยาไม่เหมาะ|drug selection|ไม่เหมาะ(สม)?กับ(ผู้ป่วย|โรค|ภาวะ)|ไม่ครอบคลุม(เชื้อ)?|ดื้อยา|de-?escalat|\besbl\b|\bmrsa\b|beers/],
  ["MONITOR", /\btdm\b|ยังไม่ได้\s*(?:ส่ง)?ตรวจ|ยังไม่มี(?:ผล|ค่า)?\s*(?:tft|tsh|lft|inr|scr|cbc|electrolyte|ระดับยา|baseline)(?![a-z])|monitor|(?:ยัง)?ไม่มีผล\s*(?:scr|cr|bun|k|cbc|trough|level|lft)(?![a-z])|ไม่มีการ(?:สั่ง|ส่ง)?(ตรวจ|เจาะ|ติดตาม|วัด)|ไม่เคย(ตรวจ|เจาะ|ติดตาม)|ไม่ได้ติดตาม|ขาดการติดตาม|ยังไม่ได้เจาะ|ไม่ได้เจาะ|ไม่ได้ส่ง(ตรวจ|แล็บ)|(ยัง)?ไม่(ได้)?(ส่ง|เจาะ|วัด)\s*(?:ยา\s*)?(trough|peak|level|ระดับ|inr|cbc|lab|แล็บ|k|scr|cr|electrolyte)|ขาดผล(แล็บ|ตรวจ)|ไม่มีผล(แล็บ|inr|ระดับยา)/],
  ["ADHERENCE", /adherence|(?<!พยาบาล[^,;\n]*)ฉีด\S*\s*ผิด\s*(?:ตำแหน่ง|มุม)|(?:ปฏิเสธ|ไม่ยอม)\s*(?:การ)?\s*(?:กิน|ทาน|รับประทาน|ฉีด|พ่น|ใช้)\s*(?:ยา|insulin)|ขาดยา\s*(?:ยา\s*)?(?:มา|เป็นเวลา|\d)|(?:กิน|รับประทาน|ทาน|ใช้)(?:ยา)?ไม่(?:สม่ำเสมอ|ต่อเนื่อง|ครบ|ตรงเวลา)|(?:กิน|รับประทาน|ทาน|ใช้|พ่น|ฉีด)\s*ยา\s*ผิดวิธี|ลืม\s*(?:กิน|ทาน|รับประทาน|ฉีด|พ่น|หยอด)|ผู้ป่วย\s*(?:รับประทาน|กิน|ทาน|ใช้|ฉีด|พ่น)\S*\s*(?:ยา\s*)?(?:[a-z-]+\s*)?ผิด(?:เวลา|วิธี|ขนาด)|(?:กิน|รับประทาน|ทาน)\s*(?:ยา)?[^,;\n]{0,30}แล้วนอน|ผู้ป่วยเก็บ\S*\s*(?:ยา|insulin)[^,;\n]{0,30}(?:แช่แข็ง|ไม่ถูก|ผิดวิธี)|ขาดความรู้\S*\s*(?:การ)?(?:ใช้|ฉีด|พ่น|กิน)ยา|ไม่(?:ได้)?\s*(?:เขย่า|กลั้นหายใจ|บ้วนปาก|ค้างเข็ม|ไล่(?:ลม|ฟองอากาศ))|compliance|หยุด\s*(?:กิน|ใช้|ทาน)?\s*ยา\s*(?:\S+\s*){0,2}?เอง|(?:พ่น|ฉีด|ใช้|กิน)\s*(?:ยา\s*)?(?:\S+\s+)?ไม่ถูก(?:วิธี|ต้อง|เวลา)|เข้าใจ(?:วิธี(?:การ)?ใช้ยา|การใช้ยา)?\s*ผิด|ใช้ยาผิดวิธี|ไม่เข้าใจ(?:วิธี|การ)(?:การ)?ใช้ยา|ไม่(ให้ความ)?ร่วมมือ|กินยาผิด(เวลา|ขนาด|วิธี)|ไม่กินยา|ไม่ได้กินยา|กินยาไม่ตรง|กินยาไม่สม่ำเสมอ|ลืมกินยา|หยุดยาเอง|(กิน|ใช้)ยา\S*\s*ไม่ต่อเนื่อง|ไม่ต่อเนื่อง|ขาดยา(มา|\s*\d|เป็นเวลา)|ไม่ได้(รับ|กิน|ใช้)ยา(ที่บ้าน|มา\s*\d)|ใช้ยาไม่ถูก|ไม่ใช้ยาตามสั่ง|กินยาผิด|(พ่น|ฉีด)ยาไม่ถูก|เทคนิค(การใช้ยา)?ไม่ถูก/],
  ["MEDERROR", /(?:ฉีด|ให้|ได้)\S*\s*ช้า(?:ไป|กว่า)\S*\s*\d+\s*(?:ชั่วโมง|ชม|นาที|hr)|(?<![a-z])mar(?![a-z])[^,;\n]{0,12}(?:ลง|เขียน|คัดลอก|ระบุ)\S*\s*(?:เป็น|ผิด)|(?:เตรียม|ผสม|จัด|จ่าย|คีย์|ติดฉลาก)\s*ยา[^,;\n]{0,25}ผิด|(?:พบ|จ่าย|ให้|ได้(?:รับ)?)\s*ยา[^,;\n]{0,30}(?:หมดอายุ|เสื่อมสภาพ)|(?:แพทย์|หมอ)สั่ง[^,;\n]{0,30}\d[^,;\n]{0,15}(?:พยาบาล|ห้องยา|เจ้าหน้าที่)\s*(?:ฉีด|ให้|จ่าย|จัด|คัดลอก)[^,;\n]{0,15}\d|(?:พยาบาล|ห้องยา|เจ้าหน้าที่)\S*\s*(?:จ่าย|จัด)\s*ยา\s*(?:\d+\s*(?:mg|g|mcg)\s*)?เป็น\s*ยา|ตรวจพบ[^,;\n]{0,25}ก่อน(?:ให้|จ่าย)ยา|คัดลอก(?:คำสั่ง|ยา)?\s*(?:ผิด|เป็น)|(?:พยาบาล|ห้องยา|เจ้าหน้าที่)\S*\s*(?:ให้|ฉีด|จ่าย|จัด)[^,;\n]{0,45}แทน|(?:วาง|เก็บ|จัดเก็บ)\S*ปน|ปะปนกัน|จ่าย\S*\s*(?:ยา\s*)?(?:เกิน|ขาด|ไม่ครบ)\s*(?:จำนวน|\d+\s*(?:เม็ด|แคปซูล|ขวด|วัน))|จัด\s*ยา\s*(?:ผิด|[^,;\n]{0,25}แทน)|(?:พบ|แก้ไข|ดักจับ)\S*\s*ก่อน(?:จ่าย|ถึง\s*ผู้ป่วย)|near ?miss|(?:พยาบาล|เจ้าหน้าที่|ห้องยา)\S*\s*ลืม\s*(?:ให้|จ่าย|ฉีด|จัด)|ผิดเป็น|จ่าย\s*ยา\s*ผิด|med(ication)? ?error|\blasa\b|จ่าย\s*(?:ยา\s*)?(?:\S+\s*)?แทน(?!กันได้)|(?:เร็ว|ช้า)กว่าเวลา|ผิดเวลา(?!\S*กิน)|พยาบาล(?:ให้|ฉีด|บริหาร)\S*\s*(?:ยา\s*)?ผิด|คลาดเคลื่อน|จ่ายผิด|ให้ยาผิด|สั่งผิด|ผิดคน|ผิดผู้ป่วย|ผิดชนิด|ฉลากผิด|คัดลอกผิด/],
];
const INT_WORDS = [
  ["DOSE_ADJ", /(?:เสนอ|แนะนำ)(?:แพทย์|หมอ)?\s*(?:ให้|ใช้|เป็น)?\s*(?:ขนาด\s*)?(?=\d[\d.,]*\s*(?:mg|mcg|g|units?|meq)(?![a-z]))|(?:ลด|เพิ่ม)\s*(?:ขนาด\s*)?(?:ยา\s*)?(?:ลง|ขึ้น)?\s*\d+\s*%|เริ่มใหม่\s*(?:ที่\s*)?(?:ขนาด\s*)?\d|\bload(?:ing)?\s*(?:dose\s*)?\d|ปรับ\s*(?:เป็น\s*)?(?=\d)|(?:suggest|recommend)\w*\s*(?:ยา\s*)?(?=\d)|ลด(ขนาด|dose|ยา|เหลือ|ลงเป็น|เป็น|\s*(?=\d))|เพิ่ม(ขนาด|dose|เป็น)|ปรับ\s*(rate|อัตรา)|ปรับ(ขนาด|dose|ความถี่|เป็น|ยา)|(ลด|เพิ่ม|ปรับ)\s*(ขนาด|dose|ความถี่)|(ลด|เพิ่ม|ปรับ)\s*(?:ขนาด\s*)?ยา\s*(?:ลง|ขึ้น)?\s*(เป็น|เหลือ|→|->)|dose adj|\breduc(?:e|ing)\b|\bdecreas(?:e|ing)\b(?!\s*(?:in|of))|\bincreas(?:e|ing) (?:the )?(?:dose|to)\b|เว้นระยะ|ลดความถี่|titrat/],
  ["DOSE_CALC", /ปรับตาม(ค่า)?(ไต|ตับ)|renal dos|คำนวณ(ขนาด|crcl)|ตาม crcl|ตาม egfr/],
  ["STOP", /หยุดยา|หยุด(?!\s*(?:อาหาร|feed|หายใจ|เลือด|สูบ|ดื่ม))|งดยา|งด(?!เว้น|\s*(?:สุรา|เหล้า|แอลกอฮอล์|เบียร์|บุหรี่|สูบ|ดื่ม|อาหาร|น้ำ|กาแฟ|ชา|นม|ของ|เนื้อ|ผัก))|\bhold(?:ing)?\b|\bstop(?:ping)?\b|ยกเลิกยา|discontinu|\boff\b|\bd\/c\b(?! ?home)/],
  ["START", /สั่ง\s*ยาเดิม|เริ่ม\s*(ยา|[a-z]{4,})|เพิ่ม\s+ยา(?!(?:(?!แพทย์|หมอ)[^,;\n])*(?:เป็น|จาก))|สั่งยาเพิ่ม|เพิ่มยา|เสนอเริ่ม|ควรเริ่ม|\bstart\b|\badd\b|ขอให้(แพทย์|หมอ)?\s*(สั่ง|เริ่ม|เพิ่ม|ให้ยา)|(แนะนำ|เสนอ)(ให้)?\s*(สั่ง|ให้ยา|เริ่ม)|\bcontinue\b|\bcont\.?(?=\s)|สั่ง(ยา)?ต่อ|(?:ขอ|เสนอ|แนะนำ)\S*\s*ให้ยาต่อ|สั่ง\s*ยา\s*ต่อ/],
  ["SWITCH", /ใช้\s*ยา\s*แทน|เปลี่ยน(เป็น)?ยา|เปลี่ยนเป็น|เปลี่ยน\s*(?:จาก\s*)?ยา\s*(?:\S+\s*){0,2}?เป็น\s*ยา|\bswitch\b|change to|ใช้แทน|แทนด้วย/],
  ["IVPO", /เปลี่ยน\S*\s*เป็น\s*(?:ยา|แบบ|รูปแบบ|ชนิด)?\s*(?:กิน|รับประทาน|เม็ด)|iv ?(→|->|to|เป็น) ?po|ฉีดเป็น(ยา)?กิน|switch po|\biv\b.{0,60}(?:เปลี่ยน|switch|step.?down).{0,60}\bpo\b/],
  ["LAB", /ตรวจ\s*(?:ค่า\s*)?(?:ระดับยา|(?:tft|tsh|lft|inr|cbc|bun|scr|cr|k|mg|electrolyte)(?![a-z]))|(?:เสนอ|แนะนำ|ขอ|ควร)\S*\s*ตรวจ\s*(?:ค่า\s*)?(?:inr|cbc|bun|scr|cr|k|lft|electrolyte|ระดับยา|trough)(?![a-z])|ส่ง(ตรวจ)?แล็บ|ตรวจแล็บ|เจาะ|ส่งตรวจ|\blab\b|วัดระดับยา|recheck|repeat (lab|inr|k|scr)|ส่ง\s*(?:ยา\s*)?(?:ระดับ\s*)?(trough|peak|level|ระดับยา|inr|cbc|bun|scr|cr|electrolyte|e'?lyte|lft|k|mg|ca|hba1c|tdm)(?![a-z])/],
  ["COUNSEL", /ให้ความรู้(?!\s*(?:แพทย์|หมอ|พยาบาล|ทีม|เจ้าหน้าที่))|ให้คำแนะนำ(?!\s*(?:แพทย์|หมอ|พยาบาล))|เน้นย้ำ|แนะนำ(?:ให้)?\s*(?:กิน|ทาน|รับประทาน)|ให้(คำแนะนำ|ความรู้)\S*\s*\S*(ผู้ป่วย|ญาติ|ผู้ดูแล)|แนะนำ(ญาติ|ผู้ดูแล)|สอน(?!พ่น|ใช้ยา(พ่น|ฉีด)|ฉีด|(?:การ|วิธี(?:การ)?)(?:พ่น|ฉีด|สูด))|counsel|ให้คำปรึกษา(ผู้ป่วย)?|อธิบาย(?:ผู้ป่วย|ญาติ|วิธี(?:การ)?(?:ใช้|กิน|รับประทาน)|การใช้ยา)|แนะนำผู้ป่วย|education/],
  ["TECH_TEACH", /สาธิตกลับ|teach ?back|สอน(?:การ|วิธี(?:การ)?)(?:พ่น|ฉีด|สูด)|สอน(พ่น|ฉีด|ใช้ยา(พ่น|ฉีด)|เทคนิค)|technique/],
  ["NARANJO", /naranjo|probable|possible|definite|doubtful/],
  ["MEDREC", /med ?rec|ทบทวนยาเดิม|ทบทวนยา/],
  ["CONSULT_MD", /ปรึกษา(แพทย์|หมอ)|แจ้ง(แพทย์|หมอ)|โทร(หา|แจ้ง)?(แพทย์|หมอ)|consult|เสนอ(แพทย์|หมอ)|แนะนำ(แพทย์|หมอ)|ขอให้(แพทย์|หมอ)|(แพทย์|หมอ)\s*รับทราบ|\bdr\.? ?(ปรับ|รับทราบ)/],
  ["NURSE", /แจ้ง(?:แพทย์|หมอ|เภสัชกร)\s*(?:และ|,|\/|กับ)\s*พยาบาล|แจ้งหัวหน้า(?:หอ|ตึก|เวร)|ประสานพยาบาล|แจ้งพยาบาล|แนะนำพยาบาล|บอกพยาบาล|แจ้ง ?(ward|ns|หอผู้ป่วย)|ประสาน ?(ward|หอผู้ป่วย)/],
  ["DRUG_INFO", /ให้ข้อมูลยา|drug info|ให้ข้อมูล(ยา)?\s*(แก่|กับ)?\s*(แพทย์|หมอ|พยาบาล|ทีม)|แจ้งข้อมูลยา/],
  ["ME_REPORT", /รายงาน\s*(?:ความเสี่ยง|อุบัติการณ์)|บันทึกความเสี่ยง|รายงาน(ความ)?คลาดเคลื่อน|รายงานความเสี่ยง|\bme report\b|\bhrms\b|risk report/],
  ["FOLLOW", /เฝ้าระวัง\s*(?:อาการ|ภาวะ|dtx|bp|hr|k|ecg|ekg|bleeding|เลือดออก|น้ำตาล|ความดัน)|ติดตามผล|ติดตามซ้ำ|นัด\s*(?:ติดตาม|ตรวจ|เจาะ|ฟังผล|inr|lab)|\bmonitor\b|ประเมินซ้ำ|follow|f\/u|ติดตาม\s*(อาการ|ค่า|inr|ระดับ|ผล|scr|cr|k|na|dtx|bun|cbc|lft|alt|ast|tft|lab|แล็บ|bp|ความดัน)(?![a-z])/],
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
  ["Rejected", /(?:แพทย์|หมอ)\s*(?:ยัง)?ไม่(?:ได้)?(?:ทำ|ปฏิบัติ)ตาม|(?:แพทย์|หมอ)[^,;\n]{0,30}\sไม่(?:หยุด|งด|ลด|ปรับ|เปลี่ยน)|(?:แพทย์|หมอ)\s*(?:ยัง)?\s*ไม่ให้\s*(?:หยุด|งด|พัก|ลด|เพิ่ม|ปรับ|เปลี่ยน)|(?:แพทย์|หมอ)\s*(?:ขอ|ยืนยัน)\s*(?:ให้)?ใช้\s*(?:ยา)?\s*(?:ต่อ|เดิม)|ไม่\s*อนุญาต|ไม่ยอมรับ|ไม่ยินยอม|ไม่อนุมัติ|(?:แพทย์|หมอ)\s*(?:ขอ|ยืนยัน)\s*(?:ให้)?\s*(?:ยา\s*)?(?:ต่อ|เดิม|ขนาดเดิม)|ไม่รับ(?!ประทาน|ยา|รู้|ทราบ)|ไม่เห็น(ด้วย|ชอบ)|ไม่ตกลง|ปฏิเสธ|reject|not accept|disagree|declin|(แพทย์|หมอ)\s*ไม่(ปรับ|เปลี่ยน|หยุด|สั่ง|แก้)|คงเดิม|ไม่เปลี่ยน|แพทย์ขอคง|ให้คง(ขนาด|ยา)?เดิม/],
  ["Modified", /(?:เห็นด้วย|เห็นชอบ|ตกลง|ยอมรับ)\s*แต่(?!\s*(?:ขอ)?(?:รอ|ดูอาการ))|ยอมรับบางส่วน|รับบางส่วน|บางส่วน|modif|partial|ปรับเป็นอย่างอื่น/],
  ["Pending", /(?:แพทย์|หมอ)\S*\s*ขอ(?:ปรึกษา|คุย|ถาม)|ยังไม่(?:พิจารณา|ตัดสินใจ|ตอบรับ)|ขอรอ|(?:แพทย์|หมอ)\S*\s*(?:ขอ)?(?:รอ)?ดูอาการ(?:ก่อน|ต่อ)|รับไว้พิจารณา|ขอพิจารณา|รอ(ติดตาม|แพทย์|หมอ|ผล|ตอบ|คำตอบ|คำสั่ง|dr|พิจารณา)|pending|ยังไม่ตอบ|จะพิจารณา|พิจารณา(ต่อ|อีกครั้ง|ภายหลัง)/],
  ["Accepted", /ยอมรับ|(?<!(?:ขอให้|ขอ|เสนอ|แนะนำ|แจ้ง|ปรึกษา|รอ|ให้|โทร)\s*)(?:แพทย์|หมอ)\s*(?:แก้(?:ไข)?\s*(?:คำสั่ง|order)|ดำเนินการ)\S*\s*(?:ให้)?แล้ว|(?<!(?:ขอให้|ขอ|เสนอ|แนะนำ|แจ้ง|ปรึกษา|รอ|ให้|โทร)\s*)(?:แพทย์|หมอ)\s*(?:หยุด|งด|off|เปลี่ยน|ปรับ)\s*(?:ยา)?ทั้ง|(?<!(?:ขอให้|ขอ|เสนอ|แนะนำ|แจ้ง|ปรึกษา|รอ|ให้|โทร)\s*)(?:แพทย์|หมอ)\s*(?:ให้\s*(?:หยุด|งด|พัก|ลด|เพิ่ม|ปรับ|เปลี่ยน)|สั่ง\s*(?:เจาะ|ตรวจ|ส่งตรวจ))|(?<!ไม่\s*)อนุญาต|รับทราบ\s*(?:และ|แล้ว|,)?\s*(?:หยุด|ปรับ|เปลี่ยน|สั่ง|แก้|งด|ลด|เพิ่ม|off)|ยินยอม|อนุมัติ|รับข้อเสนอ|(?<!(?:ขอให้|ขอ|เสนอ|แนะนำ|แจ้ง|ปรึกษา|รอ|ให้|โทร)\s*)(?:แพทย์|หมอ|พยาบาล)\s*สั่ง(?:เพิ่ม|หยุด|ปรับ|เปลี่ยน|ลด|เจาะ|ตรวจ|ส่งตรวจ|งด)?\s*(?:ยา\s*|แล็บ\s*|lab\s*)?ให้|เห็น(ด้วย|ชอบ)|ตกลง|accept|\bagree|(ปรับ|สั่ง|เปลี่ยน|หยุด|แก้ไข|ทำ|ดำเนินการ|off)\s*(ยา|ขนาด|คำสั่ง)?\s*(ให้)?ตาม(?!\s*(ค่า|ไต|การทำงาน|crcl|egfr|น้ำหนัก|ระดับ))|(?<!(?:ขอให้|ขอ|เสนอ|แนะนำ|แจ้ง|ปรึกษา|รอ|ให้|โทร)\s*)(แพทย์|หมอ|พยาบาล)\s*(ปรับ|สั่ง|order|หยุด|เปลี่ยน|off|แก้ไข|งด|ลด|เพิ่ม|เริ่ม|ส่ง)[^\s,;]{0,18}\s*(ให้|แล้ว)|(?<!(?:ขอให้|ขอ|เสนอ|แนะนำ|แจ้ง|ปรึกษา|รอ|ให้|โทร)\s*)แพทย์(ปรับ|สั่ง|order|หยุด|เปลี่ยน|off)(ตาม|ให้|แล้ว)|(?<!(?:ขอให้|ขอ|เสนอ|แนะนำ|แจ้ง|ปรึกษา|รอ|ให้|โทร)\s*)(?:แพทย์|หมอ)\s*(?:off(?![a-z])|สั่ง(?:หยุด|ปรับ|เปลี่ยน|ลด|เพิ่ม|งด|off)\S*\s*แล้ว)|\bok\b|โอเค|ปรับตามที่เสนอ|แก้ไขแล้ว|ได้รับการแก้ไข/],
];
const SOURCE_WORDS = [
  ["Consult", /\bconsult(ed)?\b|ถูกปรึกษา|แพทย์(?:ขอ|โทร|โทรมา)?ปรึกษา|ปรึกษามา|พยาบาล(?:ขอ|โทร|โทรมา)?(?:ปรึกษา|ถาม)/],
  ["MedRec", /med ?-?rec|medication reconciliation|discrepanc|รับใหม่|admit ใหม่|(?:ทบทวน|ตรวจสอบ|เปรียบเทียบ|ประสาน|ซักประวัติ|สอบถาม)(?:รายการ)?ยาเดิม|ยาเดิม\s*\d+\s*(?:รายการ|ตัว|ชนิด|ขนาน)/],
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
/** ชื่อย่อ/ชื่อการค้าที่เภสัชกรเขียนบ่อย → ยาในบัญชี (จับคู่กับชื่อยาด้วย regex) */
const ABBREVIATIONS = [
  [/^potassium chloride/, ["kcl"]],
  [/^paracetamol|^acetaminophen/, ["pcm", "apap", "tylenol"]],
  [/^aspirin|^acetylsalicylic/, ["asa"]],
  [/^chlorpheniramine/, ["cpm"]],
  [/^sodium chloride 0\.9|^normal saline/, ["nss"]],
  [/^sodium bicarbonate/, ["nahco3", "soda bicarb"]],
  [/^magnesium sulfate|^magnesium sulphate/, ["mgso4"]],
  [/^calcium gluconate/, ["ca gluconate"]],
  [/^calcium carbonate/, ["caco3"]],
  [/^amoxicillin.*clav|^co-?amoxiclav/, ["augmentin", "amoxiclav", "amox-clav"]],
  [/^piperacillin/, ["tazocin", "pip/tazo", "pip-tazo"]],
  [/^co-?trimoxazole|^sulfamethoxazole/, ["cotrimoxazole", "cotrimoxazol", "bactrim", "smx-tmp", "tmp-smx"]],
  [/^vancomycin/, ["vanco"]],
  [/^meropenem/, ["mero", "meronem"]],
  [/^enoxaparin/, ["clexane"]],
  [/^furosemide/, ["lasix"]],
  [/^insulin ri/, ["regular insulin", "insulin regular", "actrapid", "humulin r", "ri"]],
  [/^insulin nph(?!\/)/, ["nph", "humulin n", "insulatard"]],
  [/^insulin nph\/ri/, ["humulin 70/30", "premixed insulin"]],
  [/^metronidazole/, ["flagyl"]],
  [/^hydrochlorothiazide/, ["hctz"]],
  [/^isosorbide dinitrate/, ["isdn", "isordil"]],
  [/^isosorbide mononitrate/, ["ismn"]],
  [/^heparin/, ["ufh"]],
  [/^salbutamol/, ["ventolin"]],
  [/^omeprazole/, ["omez", "losec", "miracid"]],
  [/^simvastatin/, ["simva", "zocor"]],
  [/^atorvastatin/, ["atorva", "lipitor"]],
  [/^ceftriaxone/, ["rocephin"]],
  [/^ceftazidime/, ["fortum"]],
  [/^clopidogrel/, ["plavix"]],
  [/^warfarin/, ["coumadin", "orfarin"]],
  [/^phenytoin/, ["dilantin"]],
  [/^sodium valproate/, ["valproate", "valproic acid", "depakine", "vpa"]],
  [/^carbamazepine/, ["tegretol"]],
  [/^diazepam/, ["valium"]],
  [/^lorazepam/, ["ativan"]],
  [/^haloperidol/, ["haldol"]],
  [/^hydroxyzine/, ["atarax"]],
  [/^metoclopramide/, ["plasil"]],
  [/^domperidone/, ["motilium"]],
  [/^ondansetron/, ["zofran", "onsia"]],
  [/^budesonide$/, ["pulmicort"]],
  [/^metformin$/, ["glucophage"]],
  [/^amlodipine$/, ["norvasc"]],
  [/^nifedipine/, ["adalat"]],
  [/^losartan$/, ["cozaar"]],
  [/^propranolol/, ["inderal"]],
  [/^digoxin/, ["lanoxin"]],
  [/^amiodarone/, ["cordarone"]],
  [/^ibuprofen/, ["brufen"]],
  [/^diclofenac/, ["voltaren"]],
  [/^azithromycin/, ["zithromax"]],
  [/^clarithromycin/, ["klacid"]],
  [/^clindamycin/, ["dalacin"]],
  [/^dexamethasone$/, ["dexa"]],
  [/^ciprofloxacin/, ["cipro"]],
  [/^gentamicin/, ["genta"]],
  [/^cloxacillin/, ["cloxa"]],
  [/^cephalexin/, ["cefalexin"]],
  [/^oseltamivir/, ["tamiflu"]],
];
/** ชื่อยาที่เขียนเป็นภาษาไทย → ยาเดี่ยวในบัญชี (ไม่จับกับยาสูตรผสม) */
const THAI_WORDS = {
  warfarin: "วาร์ฟาริน วาร์ฟารีน วอร์ฟาริน", paracetamol: "พาราเซตามอล", aspirin: "แอสไพริน", vancomycin: "แวนโคมัยซิน แวนโคไมซิน",
  ceftriaxone: "เซฟไตรอะโซน เซฟไตรอาโซน เซฟทริอาโซน เซฟไตรอกโซน", amoxicillin: "อะม็อกซีซิลลิน อะมอกซีซิลลิน อะม็อกซิซิลลิน อะมอกซิซิลลิน", metformin: "เมทฟอร์มิน เมตฟอร์มิน",
  amlodipine: "แอมโลดิพีน แอมโลดิปีน", simvastatin: "ซิมวาสแตติน ซิมวาสตาติน", omeprazole: "โอเมพราโซล โอมีพราโซล", ibuprofen: "ไอบูโพรเฟน ไอบูโปรเฟน", tramadol: "ทรามาดอล",
  morphine: "มอร์ฟีน", digoxin: "ไดจอกซิน ดิจอกซิน ดิจ็อกซิน", furosemide: "ฟูโรซีไมด์ ฟูโรซีมายด์", enalapril: "อีนาลาพริล อีนาลาปริล", losartan: "ลอซาร์แทน โลซาร์แทน ลอซาร์ตาน",
  gentamicin: "เจนตามัยซิน เจนตามิซิน", prednisolone: "เพรดนิโซโลน", dexamethasone: "เดกซาเมทาโซน เด็กซาเมทาโซน", diazepam: "ไดอะซีแพม", lorazepam: "ลอราซีแพม", phenytoin: "เฟนิโทอิน ฟีนิโทอิน ฟีไนโตอิน",
  heparin: "เฮพาริน เฮปาริน", enoxaparin: "อีน็อกซาพาริน อีนอกซาพาริน", clopidogrel: "โคลพิโดเกรล", colchicine: "โคลชิซีน โคลชิซิน", allopurinol: "อัลโลพูรินอล", diclofenac: "ไดโคลฟีแนค ไดโคลฟิแนค",
  naproxen: "นาพรอกเซน", ciprofloxacin: "ซิโปรฟลอกซาซิน", norfloxacin: "นอร์ฟลอกซาซิน", doxycycline: "ด็อกซีไซคลิน ดอกซีไซคลิน", meropenem: "เมโรพีเนม เมอโรพีเนม", metronidazole: "เมโทรนิดาโซล",
  fluconazole: "ฟลูโคนาโซล", glipizide: "กลิพิไซด์ ไกลพิไซด์", propranolol: "โพรพราโนลอล", atenolol: "อะทีโนลอล", salbutamol: "ซาลบูทามอล", chlorpheniramine: "คลอเฟนิรามีน คลอร์เฟนิรามีน", cetirizine: "เซทิริซีน",
  hydralazine: "ไฮดราลาซีน", spironolactone: "สไปโรโนแลคโตน", rifampicin: "ไรแฟมพิซิน ไรแฟมปิซิน", isoniazid: "ไอโซไนอะซิด", pyrazinamide: "ไพราซินาไมด์", ethambutol: "อีแทมบูทอล", amiodarone: "อะมิโอดาโรน แอมิโอดาโรน",
};
/** คำอ่านไทย → ชื่อสามัญภาษาอังกฤษ (ใช้กับการพูดแทนพิมพ์) */
export const THAI_TO_GENERIC = new Map(Object.entries(THAI_WORDS).flatMap(([en, th]) => th.split(" ").map((t) => [t, en[0].toUpperCase() + en.slice(1)])));
const THAI_NAMES = Object.entries(THAI_WORDS).map(([en, th]) => [new RegExp(`^${en}(?![a-z/])(?!.*\\/\\s*[a-z]{4})`), th.split(" ")]);
/** ชื่อไทยของยาในรายการ → Map(ชื่อไทย → ชื่อยา) ใช้ตรวจคำสะกดผิด */
export function thaiDrugNames(drugs) {
  const out = new Map();
  for (const d of drugs ?? []) {
    const name = typeof d === "string" ? d : d?.name;
    if (name) for (const t of drugAliases(name)) if (/^[ก-๛]/.test(t) && !out.has(t)) out.set(t, name);
  }
  return out;
}
/** ชื่อเรียกที่ใช้จับคู่ชื่อยาในประโยค: ชื่อเต็ม, ชื่อก่อนวงเล็บ, ชื่อในวงเล็บ, คำแรก (≥4 ตัว), ชื่อย่อที่ใช้บ่อย */
const aliasCache = new Map(); // ชื่อยา → ชื่อเรียก (คำนวณครั้งเดียว: อ่าน SOAP ซ้ำทุกครั้งที่พิมพ์)
function drugAliases(name) {
  if (!aliasCache.has(name)) aliasCache.set(name, makeAliases(name));
  return aliasCache.get(name);
}
/** คำเดี่ยวภาษาอังกฤษที่ใช้เรียกยาได้ (ชื่อย่อ/ชื่อการค้า/สะกดแบบอื่น) — ตัวตรวจคำผิดต้องไม่ทัก */
export const drugWordsOf = (name) => drugAliases(name).filter((a) => /^[a-z][a-z-]*$/.test(a));
const COMBO_ONLY = /^(?:piperacillin|salmeterol|ipratropium|levodopa|carbidopa|lopinavir|dolutegravir|diosmin|dihydroartemisinin|flupentixol|ergotamine|orphenadrine|umeclidinium|ethinylestradiol|antazoline|imipenem|cefoperazone|sulfamethoxazole)$/;
function makeAliases(name) {
  const out = new Set();
  const n = name.toLowerCase().trim();
  out.add(n);
  const base = n.replace(/\s*\(.*\)\s*/g, " ").trim();
  if (base) out.add(base);
  for (const m of n.matchAll(/\(([^)]+)\)/g)) {
    const inner = m[1].trim();
    if (inner.length >= 4 && !/oral|inj|nebule|regular/.test(inner) && !WEAK_ALIASES.has(inner)) out.add(inner);
  }
  // "Magnesium sulfate inj." พิมพ์แค่ "magnesium sulfate" ได้ (ชื่อ 2 คำขึ้นไป — คำเดียว เช่น urea กำกวมกับค่าแล็บ)
  const noForm = base.replace(/\s+(?:inj|tab|cap|syr|susp|drops?|cream|oint)\.?$/, "");
  if (noForm !== base && /\s/.test(noForm) && !/sodium chloride/.test(noForm)) out.add(noForm);
  const first = base.split(/[\s/]/)[0];
  // ยาสูตรผสม: ชื่อตัวยาตัวแรกตัวเดียวไม่ใช่ยาผสม ("amoxicillin" ≠ Amoxicillin/Clavulanate) เว้นแต่ตัวที่ไม่มียาเดี่ยวใช้
  const combo = new RegExp(`^${esc(first)}\\/[a-z]{3}`).test(base) && !COMBO_ONLY.test(first);
  if (first.length >= 4 && !combo && !WEAK_ALIASES.has(first)) out.add(first);
  for (const [re, abbr] of ABBREVIATIONS) if (re.test(n)) abbr.forEach((a) => out.add(a));
  for (const [re, th] of THAI_NAMES) if (re.test(n)) th.forEach((a) => out.add(a));
  return [...out].filter((a) => a.length >= 3 || a === "ri");
}

/* วิถีให้ยาที่พิมพ์ใกล้ชื่อยา → เลือกรูปแบบยา (ฉีด/กิน) ให้ตรง */
const INJ_WORD = /(?<![a-z])(?:iv|i\.v\.?|im|sc|inj\w*|push|drip|infus\w*|bolus)(?![a-z])|ฉีด|หยดเข้า|เข้าหลอดเลือด/;
const ORAL_WORD = /(?<![a-z])(?:po|p\.o\.?|oral|tabs?|caps?|syr\w*|elixir|susp\w*|ng)(?![a-z])|(?<!เ)กิน|รับประทาน|เม็ด|แคปซูล|ยาน้ำ|สายยาง/;
function routeAt(low, start, end) {
  const seg = low.slice(end, end + 45).split(/[,;\n+]|เป็น|→|->|(?<![a-z])to(?![a-z])|เปลี่ยน|ร่วม|และ|กับ|แทน/)[0];
  const at = (re, t) => { const m = re.exec(t); return m ? m.index : -1; };
  const i = at(INJ_WORD, seg), o = at(ORAL_WORD, seg);
  if (i >= 0 || o >= 0) return o < 0 || (i >= 0 && i < o) ? "inj" : "oral";
  const pre = low.slice(Math.max(0, start - 10), start);
  return /(?:elixir|syr\w*|ยาน้ำ|ยาเม็ด|ยากิน)\s*$/.test(pre) ? "oral" : /(?:ยาฉีด|ฉีด)\s*$/.test(pre) ? "inj" : "";
}
const isInj = (x) => /inj/i.test(x);

/** ความแรงที่พิมพ์ต่อจากชื่อยา (เช่น "amlodipine 5 mg") ตรงกับความแรงที่มีใน รพ. → "Amlodipine 5 mg tab"
 *  ระบุวิถี (IV/PO) แล้ว เลือกเฉพาะรูปแบบที่ตรง · ไม่ระบุวิถีและตรงเฉพาะยาฉีดทั้งที่มียากินด้วย → ใช้ชื่อยาอย่างเดียว ไม่เดา */
function withStrength(name, info, after, route = "") {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(mcg|mg|g|ml|iu|units?|%)(?![a-z])/i.exec(after);
  if (!m || !info) return name;
  const want = `${m[1]} ${m[2].toLowerCase()}`;
  const all = info.split(/,\s*/).map((x) => x.replace(/\s*\(นอกบัญชี\)\s*$/, "").trim());
  const hit = all.filter((x) => (route === "inj" ? isInj(x) : route === "oral" ? !isInj(x) : true))
    .find((x) => x.toLowerCase() === want || x.toLowerCase().startsWith(`${want} `));
  if (!hit || (!route && isInj(hit) && all.some((x) => !isInj(x)))) return name;
  return `${name} ${hit}`;
}
/** คำที่ลงท้ายแบบชื่อยาสามัญ แต่ไม่มีในบัญชียา (เช่น linezolid, alendronate) → คำตามที่พิมพ์ · ระบบแค่เสนอให้แตะ ไม่เติมเอง */
const DRUG_LIKE = /(?<![a-z-])(?:insulin\s+)?(?:cef[a-z]{4,}|[a-z]{3,}(?:azole|zolam|zepam|cillin|cycline|floxacin|mycin|micin|penem|zolid|dronate|statin|pril|sartan|olol|dipine|gliptin|gliflozin|glutide|xaban|gatran|parin|prazole|tidine|setron|triptan|mab|tinib|[ao]vir|zepam|zolam|oxetine|triptyline|semide|thiazide|lukast|terol|tropium|[ds]olone|asone|sonide|caine|fenac|profen|oxicam|coxib|zosin|steride|pezil|mantine|trexate|platin|fungin|formin|glitazone|peridol|idone|apine|phylline|gabalin|glargine|detemir|degludec|racetam|bactam))(?![a-z])/g;
export function drugLikeWords(text) {
  return [...new Set([...String(text ?? "").matchAll(new RegExp(DRUG_LIKE.source, "gi"))].map((m) => m[0]))];
}
/** ยาตัวเดียวกันหรือไม่ โดยไม่สนความแรง ("Warfarin" = "Warfarin 3 mg tab" แต่ไม่ใช่ "Insulin NPH" กับ "Insulin NPH/RI") */
export function sameDrug(a, b) {
  const x = String(a ?? "").toLowerCase().trim(), y = String(b ?? "").toLowerCase().trim();
  return !!x && (x === y || (x.startsWith(y) && /^\s+\d/.test(x.slice(y.length))) || (y.startsWith(x) && /^\s+\d/.test(y.slice(x.length)))
    || (/\s\d/.test(x) && /\s\d/.test(y) && x.replace(/\s\d.*$/, "") === y.replace(/\s\d.*$/, "")));
}
const SPLIT_FORM = /\(oral\)|\sinj\.?$/i; // บัญชีแยกชื่อยากิน/ยาฉีด
const formBase = (n) => n.toLowerCase().replace(/\s*\(oral\)|\s*inj\.?$/g, "").trim();

const NEB_WORD = /^\s*(?:\d[\d.]*\s*(?:mg|ml)\s*)?(?:nebul\w*|nb(?![a-z])|พ่นฝอย|แบบพ่นฝอย|ชนิดพ่นฝอย)/;
const drugKey = (n) => formBase(n).replace(/\s+\d.*$/, "");
/** ชื่อเรียกเดียวที่เป็นได้หลายยา ("antivenom" = งูเห่า/งูกะปะ · "penicillin" = G/V · "ventolin" = MDI/nebule)
 *  → ชื่อยาที่ข้อความบอกได้ชัด หรือ null = ไม่ชัด (ไม่เดา) */
function resolveShared(a, names, low) {
  const base = names.find((n) => n.toLowerCase() === a) ?? names.find((n) => names.every((x) => x.toLowerCase().startsWith(n.toLowerCase())));
  for (let i = low.indexOf(a); i >= 0; i = low.indexOf(a, i + a.length)) {
    const post = low.slice(i + a.length);
    const neb = NEB_WORD.test(post) && names.find((n) => /nebul/i.test(n));
    if (neb) return neb;
    const tok = /^\s+([a-z]+)/.exec(post)?.[1];
    const by = tok && !base ? names.filter((n) => n.toLowerCase().startsWith(`${a} ${tok}`)) : [];
    if (by.length === 1) return by[0];
  }
  return base ?? null;
}
function sharedAliases(cands, low) {
  const by = new Map(), out = new Map(); // ชื่อเรียก → ชื่อยาที่เลือก หรือ { options } เมื่อไม่ชัด
  for (const c of cands) by.set(c.a, [...(by.get(c.a) ?? []), c.name]);
  for (const [a, names] of by) if (new Set(names.map(drugKey)).size > 1) out.set(a, resolveShared(a, names, low) ?? { options: names });
  return out;
}
/** ชื่อยาที่พิมพ์ไม่พอจะรู้ว่าตัวไหน → [{ word, options }] (ไม่นับที่เขียนเป็นประวัติแพ้ยา/ชื่อกลุ่มยา) */
export function vagueDrugs(text, drugs = []) {
  const low = String(text ?? "").toLowerCase(), cands = [];
  for (const d of drugs) for (const a of drugAliases(d.name)) if (low.includes(a)) cands.push({ a, name: d.name });
  return [...sharedAliases(cands, low)].filter(([a, v]) => v.options && new RegExp(`(?<![a-z0-9])(?<!(?:แพ้|กลุ่ม|allerg\\w*(?: to)?)\\s*(?:ยา)?\\s*)${esc(a)}(?![a-z0-9])`).test(low))
    .map(([word, v]) => ({ word, options: v.options }));
}

/** ตำแหน่งยาทุกตัวในข้อความ → [{ name, info, start, end }] (ชื่อเรียกที่ยาวที่สุดก่อน ยาละ 1 ตำแหน่ง)
 *  ยาที่บัญชีแยกชื่อกิน/ฉีด (KCl, morphine): เลือกตามวิถีที่พิมพ์ (ในข้อความนี้ แล้วใน routeText) · ไม่ระบุ → ambig = ชื่ออีกรูปแบบ */
export function drugMentions(text, drugs = [], routeText = "") {
  const low = String(text ?? "").toLowerCase(), hits = [], cands = [];
  for (const d of drugs) for (const a of drugAliases(d.name)) if (low.includes(a)) cands.push({ a, name: d.name, info: d.info ?? "" });
  // ชื่อเรียกยาวเท่ากัน → ยาที่ชื่อตรงทั้งคำมาก่อน ("salbutamol" = Salbutamol ไม่ใช่ Salbutamol nebule) ไม่ขึ้นกับลำดับในรายการยา
  const exact = (c) => (c.name.toLowerCase() === c.a ? 1 : 0);
  cands.sort((x, y) => y.a.length - x.a.length || exact(y) - exact(x));
  const shared = sharedAliases(cands, low);
  for (const { a, name, info } of cands) {
    if (shared.has(a) && shared.get(a) !== name) continue; // ชื่อเรียกนี้หมายถึงยาอื่น หรือยังไม่ชัดว่าตัวไหน
    if (hits.some((h) => h.name === name || formBase(h.name) === formBase(name))) continue;
    // ยอมให้ตัวเลขขนาดยาติดกับชื่อ ("ceftriaxone2g")
    const re = isLatin(a) ? new RegExp(`(?:^|[^a-z0-9])(${esc(a)})(?![a-z]|\\d(?!\\d*(?:\\.\\d+)?\\s*(?:mg|g|mcg)(?![a-z])))${a === "ri" ? "(?=\\s*(?:\\d|scale|iv|sc|drip|insulin))" : ""}`) : new RegExp(`(${esc(a)})`);
    const m = re.exec(low);
    if (!m) continue;
    const start = m.index + m[0].indexOf(m[1]), end = start + m[1].length;
    if (hits.some((h) => start < h.end && end > h.start)) continue;
    const sib = SPLIT_FORM.test(name) ? drugs.find((d) => d.name !== name && SPLIT_FORM.test(d.name) && formBase(d.name) === formBase(name)) : null;
    let pick = { name, info }, ambig = "";
    if (sib) {
      const routeIn = (t) => { for (let i = t.indexOf(a); i >= 0; i = t.indexOf(a, i + a.length)) { const x = routeAt(t, i, i + a.length); if (x) return x; } return ""; };
      const rt = routeIn(low) || routeIn(String(routeText).toLowerCase());
      const other = { name: sib.name, info: sib.info ?? "" };
      if (rt) pick = isInj(pick.info) === (rt === "inj") ? pick : other;
      else ambig = other.name;
    }
    hits.push({ ...pick, start, end, ambig });
  }
  return hits.sort((x, y) => x.start - y.start);
}

/** ค่าแรกที่เป็น "ผลจริง" ของแล็บนี้: ข้ามค่าเป้าหมาย ("target INR 2-3") · แนวโน้ม "INR 1.8 → 5.6" ใช้ค่าล่าสุด */
function readValue(t, rule) {
  for (const m of t.matchAll(new RegExp(rule.re.source, "gi"))) {
    let n = m.slice(1).find((x) => x !== undefined);
    if (!n || /(?:target|goal|เป้าหมาย|เป้า|keep|ควร)\s*(?:ของ|คือ)?\s*$/i.test(t.slice(Math.max(0, m.index - 16), m.index))) continue;
    const post = t.slice(m.index + m[0].length);
    if (/^\s*[-–]\s*\d/.test(post)) continue; // ช่วง ไม่ใช่ผล
    if (/^,\d{1,2}(?!\d)|^\.\.?\d/.test(post)) continue; // "5,8" · "1..5" พิมพ์ผิด — รอแก้ก่อน ไม่เติมเลขครึ่งเดียว
    const tr = /^(?:\s*(?:[a-z%][\w/%µ².]*)?\s*(?:→|->|=>)\s*(?:[a-z]+\s*)?\d+(?:\.\d+)?)+/i.exec(post);
    if (tr) n = /(\d+(?:\.\d+)?)$/.exec(tr[0])[1];
    return { m, n, text: (m[0] + (tr?.[0] ?? "")).trim() };
  }
  return null;
}
/* ความรุนแรง 1–3: ต้องเป็นระดับความรุนแรงจริง — ไม่ใช่ "digoxin level 2.4" · "ปวดระดับ 3" · "ระดับน้ำตาล 2" (\u0001 = ชื่อยา) */
const SEVERITY = [
  /(?:ความรุนแรง|severity|(?<![a-z])sev|harm)\s*(?:ระดับ|level|lv\.?)?\s*[:=]?\s*([123])(?![\d.]*\d|\s*[/%])/i,
  /(?<!(?:\u0001|น้ำตาล|ปวด|ความดัน|เสื่อม|รพ\.?|โรงพยาบาล|บวม|รู้สึกตัว|pain|ckd|ระยะ|ในเลือด|โรค|อาการ)\s*)ระดับ\s*(?:ที่\s*)?([123])(?![\d.]*\d|\s*(?:mg|mcg|ng|meq|mmol|g|%|\/|[-–]\s*\d))/i,
  /(?:^|[ก-๛,;:)]\s*)(?:level|lv\.?)\s*([123])(?=\s|$|[),;])(?!\s*(?:mg|mcg|ng|meq|mmol|g|%))/i,
];

/**
 * parseSmartEntry(text, { drugs: [{name}], wards: [string], today: Date })
 * คืนค่าที่จับได้ + รายการ hit (ส่วนของประโยคที่ถูกใช้) สำหรับแสดงผล
 */
export function parseSmartEntry(text, { drugs = [], wards = [], today = new Date(), routeText = "" } = {}) {
  const raw = String(text ?? "").replace(/\s+/g, " ").replace(/μ/g, "µ").trim();
  const low = raw.toLowerCase();
  const r = { an: "", ward: "", drugs: [], clinicalValues: [], drpKeys: [], intKeys: [], riskKeys: [], outcomeStatus: "", severityLevel: 0, detectionSource: "", serviceDate: "", isHighlight: false, age: null, sex: "", nums: {}, ev: {} };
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
  const hits = drugMentions(low, drugs, routeText).map((h) => ({ ...h, name: withStrength(h.name, h.info, low.slice(h.end), routeAt(low, h.start, h.end)) }));
  const taken = hits.map((h) => [h.start, h.end]);
  hits.forEach((h) => { r.ev[`drug:${h.name}`] = raw.slice(h.start, h.end); });
  r.drugs = hits.map((h) => h.name);
  r.ambig = hits.filter((h) => h.ambig).map((h) => ({ name: h.name, other: h.ambig }));
  // ข้อความที่แทนชื่อยาด้วยคำว่า "ยา" — ให้รูปประโยค "ลด meropenem เป็น…", "เปลี่ยน ceftriaxone เป็น…", "warfarin ร่วม amiodarone" จับคำสำคัญได้
  let lowD = low;
  for (const [st, en] of [...taken].sort((x, y) => y[0] - x[0])) lowD = `${lowD.slice(0, st)} ยา ${lowD.slice(en)}`;
  lowD = lowD.replace(DRUG_LIKE, " ยา "); // ยาที่ไม่มีในบัญชีก็เป็น "ยา" ในรูปประโยค

  // ค่าทางคลินิก
  const labRaw = labText(raw); // ขนาดยา (vitamin K 10 mg) ไม่ใช่ค่าแล็บ
  for (const rule of VALUE_RULES) {
    const hit = readValue(labRaw, rule);
    if (!hit) continue;
    const { m, n, text: evText } = hit;
    // ไม่ให้เลข AN กลายเป็นค่าแล็บ
    if (r.an && r.an.includes(n) && n.length >= 4) continue;
    const txt = rule.out(n, m);
    r.clinicalValues.push(txt);
    r.ev[`val:${txt}`] = evText;
    if (rule.key === "infant") { r.age = infantYears(m[0]); continue; }
    if (rule.key === "age") r.age = Number(n);
    if (rule.key) r.nums[rule.key] = Number(n);
  }

  // ประโยคปฏิเสธการแพ้ (เช่น "ปฏิเสธแพ้ยา", "ไม่มีประวัติแพ้ยา", "NKDA") ไม่ใช่ ADR และไม่ใช่ผล "ไม่ยอมรับ"
  const stripNeg = (t) => t.replace(/(?:ไม่มี|ปฏิเสธ|ไม่)\s*(?:ประวัติ)?\s*(?:การ)?แพ้(?:ยา)?(?:ใด ?ๆ|อะไร)?|\bnkda\b|\bnka\b|no known (?:drug )?allerg\w*|denie[sd] (?:drug )?allerg\w*|ไม่(?:มี|พบ)(?:อาการ)?\s*(?:adr|ผื่น|ผลข้างเคียง|อาการไม่พึงประสงค์)\S*/g, " ");
  const kw = stripNeg(low), kwD = stripNeg(lowD);
  const pick = (list, t = kw) => list.filter(([, re]) => re.test(t)).map(([k]) => k);
  // "เสี่ยงเลือดออก / ป้องกันผื่น / ไม่พบ ADR" = ยังไม่เกิด → ไม่นับเป็น ADR
  const notYet = (t) => t.replace(/(?:เสี่ยง|\brisk of|(?:may|can|could) cause|อาจ(?:ทำให้)?เกิด|(?<!ยา)ป้องกัน|ระวัง|เฝ้าระวัง)(?:ต่อ)?(?:การ)?(?:เกิด)?\s*\S+(?:\s+(?:syndrome|จาก\s*ยา))?|ไม่(?:มี|พบ)(?:อาการ)?\s*(?:adr|ผื่น|เลือดออก|ผลข้างเคียง)\S*/g, " ")
    // ประเมินแล้ว "ไม่มีปัญหา": ไม่สูงเกินไป · ไม่เกินขนาด · ไม่พบ interaction → ไม่นับเป็น DRP
    .replace(/ไม่(?:สูง|มาก|ต่ำ|น้อย)(?:เกิน)?(?:ไป)?|ไม่(?:ได้)?เกินขนาด|ไม่(?:มี|พบ)\s*(?:ddi|(?:drug )?interaction|ปฏิกิริยา(?:ระหว่างยา)?|ปัญหา\S*|ความคลาดเคลื่อน\S*|ยาซ้ำ\S*|ข้อห้ามใช้)|\bno (?:significant |clinically significant )?(?:drug )?interactions?\b|\bno (?:adr|drug.related problems?)\b/g, " ");
  // เรื่องที่ประเมินแล้วว่าไม่ใช่ปัญหา: "ไม่ได้ลืมกินยา" · "เคยลืม… ปัจจุบันกินสม่ำเสมอ" · "แพ้ X … ไม่มีอาการแพ้" · "ไม่ได้ยาเนื่องจาก… เหมาะสมแล้ว"
  const settled = (t) => t.replace(/ไม่(?:ได้|เคย)?\s*ลืม\s*(?:กิน|ทาน|รับประทาน|ฉีด|พ่น|ใช้)?\s*(?:ยา)?/g, " ")
    // "ไอ … ไม่ได้เกิดจาก enalapril" · "ผื่น … ไม่เกี่ยวกับยา" · "แพ้ฝุ่น/อาหารทะเล" · "ไม่กดการหายใจ"
    .replace(/(?:(?!แต่)[^,;\n]){0,60}ไม่(?:ได้|น่า(?:จะ)?|ใช่)?\s*(?:เกิด|เป็น|มา|เกี่ยว(?:ข้อง)?|สัมพันธ์|ได้เกิด|ใช่ผล)\s*(?:จาก|กับ)(?:(?!แต่)[^,;\n])*/g, " ")
    .replace(/ผื่น\S*\s*(?:อยู่|ตั้งแต่|มา)?\s*(?:ก่อน|เดิม)\S*(?:\s*(?:ได้(?:รับ)?|เริ่ม)?\s*ยา)?/g, " ")
    .replace(/ห้าม(?:บด|หัก|เคี้ยว)[^;\n]*(?:กลืน(?:ได้|เอง|ยา)|ไม่ได้(?:บด|หัก))\S*/g, " ")
    .replace(/แพ้\s*(?:อาหาร|ฝุ่น|ละออง|ไรฝุ่น|กุ้ง|ปู|หอย|ปลา|นม|ถั่ว|ไข่|แมลง|เกสร|อากาศ|ขนสัตว์|ขนแมว|latex|ถุงมือ)\S*/g, " ")
    .replace(/ไม่(?:มี)?(?:อาการ)?\s*(?:กดการหายใจ|หายใจช้า|ขาบวม|เท้าบวม|ใจสั่น|หน้ามืด)/g, " ")
    // แพ้ X แพทย์ให้ Y แทน / เหมาะสม = จัดการแล้ว (ถ้าไม่ได้เขียนอาการแพ้)
    .replace(/แพ้(?:(?!แต่|ผื่น|คัน|บวม|ลมพิษ|anaphyla|rash)[^;\n])*(?:สั่ง|ได้|ให้)(?:(?!แต่|ผื่น|คัน|บวม|ลมพิษ|ไม่เหมาะ)[^;\n])*(?:แทน|เหมาะสม)/g, " ")
    .replace(/(?:เคย(?!\s*แพ้)|ประวัติ\s*(?:มี)?\s*(?:ลืม|ขาดยา|หยุด|กินยาไม่))[^;\n]*?(?=ปัจจุบัน|ตอนนี้|ขณะนี้)/g, " ")
    // "พยาบาลถามอัตราเร็วการให้ …" = ถามข้อมูล ยังไม่มีปัญหา
    .replace(/(?:พยาบาล|ญาติ|ผู้ป่วย|แพทย์|หมอ)\s*(?:โทร)?(?:สอบ)?ถาม[^;\n]{0,15}(?:อัตราเร็ว|วิธี|ขนาด|การ|เวลา|รูปแบบ)(?:(?!แต่|พบ)[^;\n])*/g, " ")
    .replace(/แพ้(?:(?!แต่)[^;\n])*?(?:ไม่มี(?:อาการ)?\s*แพ้|ไม่แพ้|ไม่(?:มี|เกิด|พบ)\s*(?:อาการ|cross)|ทนยาได้)\S*(?:\s*reac\w*)?/g, " ")
    .replace(/(?:ยัง)?ไม่ได้(?:รับ|เริ่ม)?\s*(?:ยา)?(?:(?!แต่)[^;\n])*?(?:เนื่องจาก|เพราะ)(?:(?!แต่)[^;\n])*(?<!ไม่)เหมาะสม(?:แล้ว|ดี)/g, " ");
  const kwDrp = notYet(stripNeg(settled(low))), kwDrpD = notYet(stripNeg(settled(lowD)));
  // เก็บวลีที่ทำให้เลือกแต่ละข้อ (r.ev["drp:OVERDOSE"] = "สูงเกินไป") — ใช้แสดง "อ่านมาจากคำไหน"
  const pick2 = (list, a, b, kind = "") => list.filter(([k, re]) => {
    const m = re.exec(a) || re.exec(b);
    if (m && kind && !r.ev[`${kind}:${k}`]) r.ev[`${kind}:${k}`] = m[0].trim();
    return !!m;
  }).map(([k]) => k);
  r.drpKeys = pick2(DRP_WORDS, kwDrp, kwDrpD, "drp");
  // "แพ้ penicillin แต่ได้รับ amoxicillin" = เลือกยาที่ผู้ป่วยแพ้ (ยังไม่เกิด ADR ถ้าไม่เขียนอาการ)
  if (r.drpKeys.includes("SELECTION") && r.drpKeys.includes("ADR") && /แพ้/.test(r.ev["drp:ADR"] ?? "") && /แพ้[^,;\n]*(?:แต่|(?:ได้รับการ|ถูก|แพทย์)สั่ง)/.test(kwDrp) && !/ผื่น|ลมพิษ|บวม|anaphyla|\brash\b|หลังได้/.test(kwDrp)) r.drpKeys = r.drpKeys.filter((k) => k !== "ADR");
  // "ได้ A ร่วมกับ B ซ้ำซ้อน" = ยาซ้ำซ้อน ไม่ใช่ปฏิกิริยาระหว่างยา (เว้นแต่เขียนผลที่ตีกัน)
  if (r.drpKeys.includes("OMISSION") && r.drpKeys.includes("DDI") && /ซ้ำ|duplicat/.test(r.ev["drp:OMISSION"] ?? "") && /^ยา/.test(r.ev["drp:DDI"] ?? "")) r.drpKeys = r.drpKeys.filter((k) => k !== "DDI");
  // "สั่ง amoxicillin ในผู้ป่วยแพ้ penicillin" = เลือกยาที่ผู้ป่วยแพ้ ยังไม่เกิดอาการ
  if (r.drpKeys.includes("SELECTION") && r.drpKeys.includes("ADR") && /^แพ้/.test(r.ev["drp:ADR"] ?? "") && /(?:ผู้ป่วย|คนไข้)\s*(?:ที่)?\s*(?:มี)?\s*(?:ประวัติ)?\s*แพ้/.test(kwDrp) && !/ผื่น|ลมพิษ|บวม|anaphyla|\brash\b|หลังได้/.test(kwDrp)) r.drpKeys = r.drpKeys.filter((k) => k !== "ADR");
  // "INR ต่ำกว่าเป้า เพราะลืมกินยา" = การใช้ยาของผู้ป่วย ไม่ใช่ขนาดที่สั่งต่ำไป
  if (r.drpKeys.includes("ADHERENCE") && r.drpKeys.includes("SUBDOSE") && !/ระดับยา|level|trough/.test(kwDrp) && !/ขนาด|dose|mg|\sg\s*\//.test(r.ev["drp:SUBDOSE"] ?? "")) r.drpKeys = r.drpKeys.filter((k) => k !== "SUBDOSE");
  // "ผู้ป่วยกินยาผิดเวลา" = การใช้ยาของผู้ป่วย ไม่ใช่ความคลาดเคลื่อนของเจ้าหน้าที่
  if (r.drpKeys.includes("ADHERENCE") && r.drpKeys.includes("MEDERROR") && /^ผิดเวลา/.test(r.ev["drp:MEDERROR"] ?? "") && !/พยาบาล|ห้องยา|เจ้าหน้าที่|แพทย์/.test(kwDrp)) r.drpKeys = r.drpKeys.filter((k) => k !== "MEDERROR");
  // "หายใจช้า RR 8 ได้ยาเกินขนาด" = ปัญหาหลักคือขนาดยา (ไม่ได้เขียนว่าเป็นอาการไม่พึงประสงค์)
  if (r.drpKeys.includes("OVERDOSE") && r.drpKeys.includes("ADR") && /หายใจช้า$|กดการหายใจ$/.test(r.ev["drp:ADR"] ?? "")) r.drpKeys = r.drpKeys.filter((k) => k !== "ADR");
  // "ในผู้ป่วย GI bleeding ห้ามใช้" = โรคที่เป็นข้อห้าม ไม่ใช่อาการจากยา
  if (r.drpKeys.includes("SELECTION") && r.drpKeys.includes("ADR") && /bleed|เลือดออก/.test(r.ev["drp:ADR"] ?? "") && /(?:ใน|กับ)ผู้ป่วย[^,;\n]{0,25}(?:bleed|เลือดออก)/.test(kwDrp)) r.drpKeys = r.drpKeys.filter((k) => k !== "ADR");
  // "ไม่ได้รับยาที่บ้าน / ขาดยามา 3 วัน" = การใช้ยาของผู้ป่วย ไม่ใช่ยาที่ควรได้แต่ไม่ได้สั่ง
  if (r.drpKeys.includes("ADHERENCE") && r.drpKeys.includes("INDICATION") && !/ข้อบ่งใช้|indication|ป้องกัน|เสริม|ทดแทน|ตามที่ควร|ที่จำเป็น|ควรได้รับ/.test(kwDrp)) r.drpKeys = r.drpKeys.filter((k) => k !== "INDICATION");
  // "ไม่ได้รับยาเดิม / แพทย์ลืมสั่ง" = OMISSION ไม่ใช่ขาดยาที่มีข้อบ่งใช้ใหม่
  if (r.drpKeys.includes("OMISSION") && r.drpKeys.includes("INDICATION") && /ลืมสั่ง|ยาเดิม|ใช้ประจำ|ใช้อยู่เดิม|ยาที่บ้าน/.test(kwDrp) && !/ข้อบ่งใช้|indication/.test(kwDrp)) r.drpKeys = r.drpKeys.filter((k) => k !== "INDICATION");
  // "ไม่เหมาะสม" ลอย ๆ (ไม่ใช่ขนาด/วิถี/ความถี่) และไม่พบปัญหาอื่น → เลือกยาไม่เหมาะสม
  if (!r.drpKeys.length) { const m = /(?<!(?:ขนาด|ขนาดยา|วิถี|ความถี่|เทคนิค|อัตรา|ระยะเวลา|เวลา)\s*)ไม่เหมาะสม/.exec(kwDrp); if (m) { r.drpKeys = ["SELECTION"]; r.ev["drp:SELECTION"] = m[0]; } }
  // ขนาดยาสูง/ต่ำที่มาจากการไม่ปรับตามไต → แท็ก Renal Dose
  r.renalDose = (r.drpKeys.includes("OVERDOSE") || r.drpKeys.includes("SUBDOSE")) && /ไต|renal|crcl|egfr|\bckd\b|\baki\b/.test(kwDrp);
  // "แพทย์ปรับยาตามคำแนะนำ" = คำตอบของแพทย์ ไม่ใช่ข้อเสนอปรับขนาด (ใช้เมื่อ P มีข้อเสนออื่นอยู่แล้ว)
  const noReply = (t) => t.replace(/(?:แพทย์|หมอ)\s*(?:ปรับ|สั่ง|เปลี่ยน|หยุด|แก้ไข)\S*ตาม\S*/g, " ");
  r.intKeys = pick2(INT_WORDS, noReply(kw), noReply(kwD), "int");
  if (!r.intKeys.length) r.intKeys = pick2(INT_WORDS, kw, kwD, "int");
  // IV→PO ครอบคลุม "เปลี่ยนยา" อยู่แล้ว
  if (r.intKeys.includes("IVPO")) r.intKeys = r.intKeys.filter((k) => k !== "SWITCH");
  // "ลดขนาด" ไม่ใช่การหยุดยา
  r.riskKeys = pick2(RISK_WORDS, kw, kw, "risk");
  if (r.renalDose) r.riskKeys.push("RENAL");
  if (r.age != null && r.age >= 60) r.riskKeys.push("GERI");
  const kidney = r.nums.crcl ?? r.nums.egfr;
  if (kidney != null && kidney < 60) r.riskKeys.push("RENAL");
  if (r.age != null && r.age < 15) r.riskKeys.push("PEDS");
  r.riskKeys = [...new Set(r.riskKeys)];

  // "ยอมรับ" ต้องเป็นคำตอบจริง: ตัดข้อเสนอ ("เสนอต่อแพทย์ให้หยุดยา") เงื่อนไข ("ถ้าแพทย์เห็นด้วย") และคำถาม ("เห็นด้วยหรือไม่") ออกก่อน
  const answered = (t) => t
    .replace(/(?:ถ้า|หาก|กรณี|เผื่อ|รอ|if|when)\s*(?:ที่|ให้)?\s*(?:แพทย์|หมอ|พยาบาล|md|dr\.?|physician)\s*\S*/g, " ")
    .replace(/\S*(?:หรือไม่|หรือยัง|ไหม)(?![ก-๙])/g, " ")
    .replace(/ตกลง\s*กับ\s*(?:ผู้ป่วย|ญาติ|คนไข้|ผู้ดูแล)/g, " ")
    .replace(/((?:เสนอ|แนะนำ|แจ้ง|ปรึกษา|ประสาน|ติดต่อ|รายงาน|สอบถาม|ถาม|เรียน|โทร|ส่งต่อ|ทักท้วง|ขอ|เพื่อ|ให้|consult|notify|inform|ask|suggest|call)(?:งาน|ต่อ|เตือน|กับ|ไปยัง|ไปที่|ความเห็น|ความร่วมมือ|จาก|หา|ถึง|ตาม|ให้|ผ่าน)*\s*)(?:แพทย์|หมอ|พยาบาล)/g, "$1\u0002 ");
  const outs = [...pick2(OUTCOME_WORDS.filter(([k]) => k !== "Accepted"), kw, kwD, "out"), ...pick2(OUTCOME_WORDS.filter(([k]) => k === "Accepted"), answered(kw), answered(kwD), "out")];
  // "แพทย์ยอมรับ รอผล culture" = ยอมรับแล้ว (รอผลแล็บ ไม่ได้รอคำตอบ)
  r.outcomeStatus = (outs[0] === "Pending" && outs.includes("Accepted") && !/รอ(แพทย์|หมอ|ตอบ|คำสั่ง|dr|พิจารณา)|ยังไม่ตอบ|จะพิจารณา/.test(kw) ? "Accepted" : outs[0]) || "";
  // "แพทย์ขอให้ยาต่อ" ขณะไม่ยอมรับ = คำตอบของแพทย์ ไม่ใช่ข้อเสนอเริ่มยา
  if (r.outcomeStatus === "Rejected" && /^(?:(?:ขอ)?ให้ยาต่อ|สั่ง(?:ยา)?ต่อ|continue|cont\.?)$/.test(r.ev["int:START"] ?? "")) r.intKeys = r.intKeys.filter((k) => k !== "START");
  r.detectionSource = pick(SOURCE_WORDS)[0] || "";
  if (r.detectionSource === "Consult") r.consultFrom = /(?:แพทย์|หมอ)(?:ขอ|โทร|โทรมา)?ปรึกษา/.test(low) ? "แพทย์" : /พยาบาล(?:ขอ|โทร|โทรมา)?(?:ปรึกษา|ถาม)/.test(low) ? "พยาบาล" : "";
  let sevText = low;
  for (const [st, en] of [...taken].sort((x, y) => y[0] - x[0])) sevText = `${sevText.slice(0, st)}\u0001${sevText.slice(en)}`;
  for (const re of SEVERITY) { const m = re.exec(sevText); if (m) { r.severityLevel = Number(m[1]); r.ev.sev = m[0].replace("\u0001", "").trim(); break; } }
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
