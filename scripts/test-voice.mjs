// ทดสอบการเรียบเรียงข้อความจากเสียงพูด: เปลี่ยนเฉพาะที่ความหมายเดียว ที่เหลือให้ผู้ใช้เลือก
import { readFileSync } from "node:fs";
import { fixSpeech, thaiNumber, heardNumbers } from "../js/voice.js";
import { drugCatalog } from "../js/formulary.js";
import { THAI_TO_GENERIC } from "../js/smart-entry.js";
import { SOAP_TEMPLATES, DRP_COMMON_CASES, DRP_GUIDES } from "../js/constants.js";

let ok = 0, bad = 0;
const drugs = drugCatalog();
const check = (name, pass, info = "") => { if (pass) ok++; else { bad++; console.log(`✗ ${name}${info ? `\n   ${info}` : ""}`); } };
const is = (heard, want) => { const r = fixSpeech(heard, { drugs }); check(heard, r.text === want, `ได้ “${r.text}”`); return r; };

// 1) เปลี่ยนตรงตัว: ชื่อยา หน่วย ค่าแล็บ ความถี่
is("ผู้ป่วยได้รับวาร์ฟารินสามมิลลิกรัมวันละหนึ่งครั้งไอเอ็นอาร์ 4.8", "ผู้ป่วยได้รับ Warfarin 3 mg วันละ 1 ครั้ง INR 4.8");
is("เมโรพีเนมหนึ่งกรัมคิว 8 ชั่วโมงครีเอตินีน 2 จุด 5", "Meropenem 1 g q8h SCr 2.5");
is("บีพี 130 ทับ 80 โพแทสเซียม 5.8", "BP 130/80 K 5.8");
is("แวนโคมัยซิน 15 มิลลิกรัมต่อกิโลกรัมทุก 12 ชั่วโมง", "Vancomycin 15 mg/kg ทุก 12 ชั่วโมง");
is("น้ำตาล 250 มิลลิกรัมต่อเดซิลิตร", "น้ำตาล 250 mg/dL");
is("อินซูลินสิบสองยูนิต", "อินซูลิน 12 units");
is("สองจุดห้ามิลลิกรัม", "2.5 mg");
is("แพทย์ยอมรับบรรทัดใหม่ติดตามไอเอ็นอาร์", "แพทย์ยอมรับ\nติดตาม INR");
for (const [th, en] of THAI_TO_GENERIC) is(th, en);
// 2) ห้ามเปลี่ยนคำทั่วไปที่มีคำเหมือนตัวเลข/หน่วยอยู่ข้างใน
for (const t of ["ห้ามกินยาพร้อมนม", "ห้ามก้มศีรษะ", "นัดวันที่ 5 มกราคม", "ผู้ป่วยถูกงูเห่ากัด", "ให้โพแทสเซียมทางหลอดเลือด", "ผิวหนังลอกสิบเปอร์"]) is(t, t);
// 3) จำนวนที่ตีความได้หลายแบบ → ไม่แปลง และแจ้งให้พิมพ์เอง
for (const [w, n] of [["ห้าร้อย", 500], ["หนึ่งพันห้าร้อย", 1500], ["ยี่สิบเอ็ด", 21], ["สิบ", 10], ["เจ็ดสิบห้า", 75], ["ศูนย์จุดสองห้า", 0.25], ["หนึ่งร้อยยี่สิบห้า", 125], ["ร้อยห้า", null], ["พันสอง", null], ["หนึ่งร้อยห้า", null], ["ห้าห้า", null]]) check(`จำนวน ${w}`, thaiNumber(w) === n, String(thaiNumber(w)));
{ const r = is("ให้ยาร้อยห้ามิลลิกรัม", "ให้ยาร้อยห้ามิลลิกรัม"); check("ร้อยห้า: ให้พิมพ์เอง", r.unsure.length === 1 && r.unsure[0].kind === "num" && !r.unsure[0].options.length); }
// 4) เสียงคล้ายชื่อยา → เสนอให้เลือก ไม่เปลี่ยนข้อความ
const near = { เซฟตาซิดีม: "Ceftazidime", ลีโวฟลอกซาซิน: "Levofloxacin", อะซิโทรมัยซิน: "Azithromycin", คลินดามัยซิน: "Clindamycin", กาบาเพนติน: "Gabapentin", อะทอร์วาสแตติน: "Atorvastatin", คาร์บามาซีพีน: "Carbamazepine", เมโทโคลพราไมด์: "Metoclopramide", ดอมเพอริโดน: "Domperidone", ไนเฟดิพีน: "Nifedipine", ริสเพอริโดน: "Risperidone", โคลิสติน: "Colistin", "cef try axone": "Ceftriaxone", "mirror penem": "Meropenem" };
for (const [said, want] of Object.entries(near)) {
  const r = fixSpeech(`ได้รับ ${said} 500 มิลลิกรัม`, { drugs });
  check(`${said} → เสนอ ${want}`, r.unsure.some((u) => u.kind === "drug" && u.options.includes(want) && r.text.slice(u.start, u.end) === u.said), JSON.stringify(r.unsure));
  check(`${said}: ข้อความเดิมคงอยู่`, r.text === `ได้รับ ${said} 500 mg`, r.text);
}
// 5) ตัวเลขที่ได้ยินหลายแบบ → ให้เลือก
{ const r = fixSpeech(["ให้ยา 50 มิลลิกรัม", "ให้ยา 15 มิลลิกรัม"], { drugs }), u = r.unsure[0]; check("50 หรือ 15", r.text === "ให้ยา 50 mg" && u?.kind === "num" && u.said === "50" && u.options[0] === "15" && r.text.slice(u.start, u.end) === "50", JSON.stringify(r)); }
check("ทวนตัวเลข", heardNumbers("Meropenem 1 g q8h BP 130/80 SCr 2.5").join("|") === "1 g|q8h|130/80|2.5", heardNumbers("Meropenem 1 g q8h BP 130/80 SCr 2.5").join("|"));
// 6) ข้อความจริงในระบบ (SOAP ตัวอย่าง แม่แบบ คู่มือ DRP) → ต้องไม่ถูกเปลี่ยน และไม่ทักผิด
const texts = new Set(), walk = (o) => { if (typeof o === "string") { if (/[ก-ฮ]{4}/.test(o) && o.length < 600) texts.add(o); } else if (o && typeof o === "object") Object.values(o).forEach(walk); };
for (const f of ["soap-form-cases.json", "soap-trap-cases.json"]) walk(JSON.parse(readFileSync(new URL(f, import.meta.url))));
[SOAP_TEMPLATES, DRP_COMMON_CASES, DRP_GUIDES].forEach(walk);
const wrong = [...texts].map((t) => fixSpeech(t, { drugs })).flatMap((r) => [...r.unsure.filter((u) => u.kind === "drug").map((u) => `ทัก ${u.said}→${u.options}`), ...r.changes.map((c) => `เปลี่ยน ${c.from}→${c.to}`)]);
check(`ข้อความจริง ${texts.size} ข้อความ ไม่ทักผิด`, !wrong.length, wrong.slice(0, 8).join(" ; "));

console.log(`${bad ? "❌" : "✅"} เสียงพูด: ผ่าน ${ok}/${ok + bad}`);
process.exit(bad ? 1 : 0);
