// ทดสอบแบบประเมินแพ้ยา (ลำดับเวลา · Naranjo · WHO-UMC · เกณฑ์รุนแรง · ไทม์ไลน์ · เติมจาก SOAP)
// รัน: npm run test:adr   (ไม่ต้องใช้เบราว์เซอร์หรือ Firebase)
import { readFileSync } from "node:fs";
import { parseDT, fmtDT, latency, cleanAssess, autoNaranjo, naranjoAnswers, whoUmc, critAuto, critFlags, preventability, assessIssues, timelineModel, timelineHtml, asciiTimeline, assessParts, datesIn, assessFromSoap, refAdvice, hpvcOf } from "../js/adr-assess.js";
import { ADVRULES } from "../js/adr-knowledge.js";
import { drugMentions } from "../js/smart-entry.js";
import { naranjoScore } from "../js/constants.js";
import { cleanDrpDetails, formatDrpDetailLines, toHosxpText } from "../js/utils.js";

const drugs = [...readFileSync(new URL("../js/formulary.js", import.meta.url), "utf8").matchAll(/\{"n": .*?\}/g)].map((m) => JSON.parse(m[0])).map((d) => ({ name: d.n, info: d.i ?? "" }));
let pass = 0, fail = 0;
const check = (name, ok, got = "") => { ok ? pass++ : fail++; if (!ok) console.log(`FAIL  ${name} — ได้ ${typeof got === "string" ? got : JSON.stringify(got)}`); };
const eq = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), got);

/* วันที่ + ระยะเวลา */
check("วันที่ไม่มีจริง", !parseDT("2026-02-30") && !parseDT("2026-13-01") && !parseDT("") && !!parseDT("2028-02-29"));
eq("แสดงเป็น พ.ศ.", fmtDT("2026-12-14T09:05"), "14/12/69 09:05");
const L = (a, b) => latency({ start: a }, { onset: b });
eq("นับวันตามปฏิทิน", L("2026-12-12", "2026-12-14").txt, "2 วันหลังเริ่มยา");
eq("ชั่วโมง", L("2026-12-12T10:00", "2026-12-12T12:30").short, "2.5 ชั่วโมง");
eq("นาที", L("2026-12-12T10:00", "2026-12-12T10:20").short, "20 นาที");
check("วันเดียวกันไม่ทราบเวลา ไม่สรุปว่าเกิดก่อน/หลัง", L("2026-12-12T10:00", "2026-12-12").unsure && !L("2026-12-12T10:00", "2026-12-12").neg);
check("เกิดก่อนได้ยา", L("2026-12-12", "2026-12-10").neg);

/* Naranjo + WHO-UMC */
const base = { drugs: [{ name: "Ceftriaxone", start: "2026-12-12", stop: "2026-12-14", suspect: true }], events: [{ desc: "ผื่นลมพิษ", onset: "2026-12-14", better: "2026-12-16" }], alt: ["none"], hx: "ปฏิเสธการแพ้ยา" };
const nj = (a, m = []) => { const auto = autoNaranjo(a, ADVRULES), ans = naranjoAnswers(auto, m); return { auto, ans, score: naranjoScore(ans).score, who: whoUmc(a, ans).k }; };
{
  const r = nj(base);
  eq("Naranjo อัตโนมัติ เคสพื้นฐาน", r.ans, ["Y", "Y", "Y", "U", "N", "U", "U", "U", "N", "Y"]); eq("คะแนน", r.score, 7); eq("WHO probable", r.who, "probable");
  check("ทุกข้อมีเหตุผล", Object.values(r.auto).every((x) => x.why));
  eq("เภสัชกรเลือกเองมาก่อน", nj(base, ["N"]).ans[0], "N");
}
{ const a = structuredClone(base); delete a.alt; const r = nj(a); eq("ยังไม่ประเมินสาเหตุอื่น → ไม่ให้ +2", r.ans[4], ""); eq("WHO possible", r.who, "possible"); }
{ const a = structuredClone(base); a.drugs.push({ name: "Ceftriaxone", start: "2026-12-18", suspect: true }); eq("ให้ยาซ้ำไม่มีอาการ", nj(a).ans[3], "N"); a.events.push({ desc: "ผื่น", onset: "2026-12-18" }); eq("ให้ยาซ้ำแล้วเกิดอีก", nj(a).ans[3], "Y"); eq("WHO certain", nj(a).who, "certain"); }
{ const a = structuredClone(base); a.drugs = [{ name: "Ceftriaxone", dose: "1 g", start: "2026-12-12", stop: "2026-12-13", suspect: true }, { name: "Ceftriaxone", dose: "2 g", start: "2026-12-13", suspect: true }]; const r = nj(a); eq("ปรับขนาดต่อเนื่อง ไม่ใช่ rechallenge", r.ans[3], "U"); eq("ปรับขนาด → ให้เลือกเอง", r.ans[7], ""); }
{ const a = structuredClone(base); a.events[0].onset = "2026-12-10"; const r = nj(a); eq("อาการก่อนได้ยา", [r.ans[1], r.who], ["N", "unlikely"]); }
{ const a = structuredClone(base); a.drugs[0].start = "2026-12-14T10:00"; const r = nj(a); eq("วันเดียวกันไม่ทราบเวลา", [r.ans[1], r.who], ["", "cond"]); }
{ const a = structuredClone(base); a.events[0].better = "2026-12-13"; a.events[0].onset = "2026-12-12T20:00"; eq("ดีขึ้นก่อนหยุดยา", nj(a).ans[2], "U"); }
{ const a = structuredClone(base); delete a.drugs[0].stop; eq("ยังไม่หยุดยา", nj(a).ans[2], ""); }
for (const [hx, want] of [["ปฏิเสธ", "N"], ["-", "N"], ["NKDA", "N"], ["ceftriaxone ผื่น", "Y"], ["Cefotaxime (ผื่น)", "Y"], ["Norfloxacin ผื่น", ""], ["Nortriptyline", ""], ["", ""]]) eq(`ประวัติแพ้ยา: ${hx || "(ว่าง)"}`, nj({ ...base, hx }).ans[8], want);
{ const a = { ...base, events: [{ desc: "คลื่นไส้", onset: "2026-12-14" }] }; eq("อาการที่ผู้ป่วยบอก ไม่ใช่หลักฐานรูปธรรม", nj(a).ans[9], ""); }
{ const a = { ...base, events: [{ desc: "คัน ไม่มีผื่น", onset: "2026-12-14" }] }; eq("ไม่มีผื่น ไม่นับเป็นผื่น", nj(a).ans[9], ""); }
eq("มีผลระดับยา → ให้เลือกเอง", nj({ ...base, labs: [{ name: "Vanco trough", value: "30", date: "2026-12-14" }] }).ans[6], "");
eq("ฟอร์มว่าง", nj({}).ans.join(""), "");

/* กลุ่มยา */
const cls = (n) => refAdvice({ drugs: [{ name: n, suspect: true }] }, ADVRULES).map((x) => x.key).join();
for (const [n, k] of [["Ceftriaxone", "aminothia"], ["Co-trimoxazole", "sulfa"], ["Nystatin", ""], ["Griseofulvin", ""], ["Triferdine (Iron/Folic acid/Iodine)", ""], ["Simvastatin", "statin"], ["Rifampicin/Isoniazid/Pyrazinamide/Ethambutol (Rifafour)", "tb"], ["Tramadol/Paracetamol", "opioid,para"]]) eq(`กลุ่มยา ${n}`, cls(n), k);
check("ความรู้ทุกกลุ่มมีเอกสารอ้างอิง", ADVRULES.every((r) => r.cite && r.avoid && r.use && r.struct));

/* เกณฑ์รุนแรง */
const met = (c) => critFlags(c).filter((x) => x.met).map((x) => x.k).join();
eq("ลมพิษเฉียบพลันอย่างเดียว ไม่ใช่ anaphylaxis", met({ ana: [0, 1] }), "");
eq("เฉียบพลัน + ผิวหนัง + หายใจ", met({ ana: [0, 1, 2] }), "ana"); eq("เฉียบพลัน + ความดันตก", met({ ana: [0, 3] }), "ana"); eq("ไม่เฉียบพลัน", met({ ana: [1, 2] }), "");
eq("SJS 3 ข้อ", met({ sjs: [0, 3, 4] }), "sjs"); eq("DRESS 3 ข้อ ยังไม่เข้า", met({ dress: [0, 1, 2] }), ""); eq("DRESS 4 ข้อ", met({ dress: [0, 1, 2, 3] }), "dress");
eq("ติ๊กเกณฑ์จากข้อมูล", critAuto({ drugs: [{ name: "Ceftriaxone", start: "2026-12-14T10:00", suspect: true }], events: [{ desc: "ลมพิษ หายใจลำบาก ความดันต่ำ", onset: "2026-12-14T10:10" }] }).ana, [0, 1, 2, 3]);
eq("DRESS จาก latency + eosinophil", critAuto({ drugs: [{ name: "Phenytoin", start: "2026-11-01", suspect: true }], events: [{ desc: "ผื่น MP rash", onset: "2026-11-25" }], labs: [{ name: "Eosinophil", value: "1,200", date: "2026-11-25" }] }).dress, [0, 3]);
eq("ไม่มีตุ่มน้ำ ไม่ติ๊ก SJS", critAuto({ events: [{ desc: "ผื่นแดง ไม่มีตุ่มน้ำ" }] }).sjs, []);
eq("ป้องกันได้", [preventability(["", "Y"]).k, preventability(Array(7).fill("N")).k, preventability(["N"]).k], ["prev", "not", "pending"]);

/* ตรวจวันที่ + ทำความสะอาด */
eq("วันหยุดก่อนวันเริ่ม", assessIssues({ drugs: [{ name: "A", start: "2026-12-12", stop: "2026-12-10" }] }).length, 1);
eq("วันที่หลังวันบันทึก", assessIssues({ events: [{ desc: "ผื่น", onset: "2026-12-30" }] }, "2026-12-22").length, 1);
eq("หยุดยาในอนาคตไม่เตือน (แผนครบคอร์ส)", assessIssues({ drugs: [{ name: "A", start: "2026-12-12", stop: "2026-12-30" }] }, "2026-12-22"), []);
{
  const dirty = { drugs: [{ name: " Ceftriaxone  ", start: "xx", suspect: 1, evil: "<b>" }, { name: "" }], events: [{ desc: "" }], alt: ["none", "infect", "zz"], crit: { sjs: [9, 1, 1], hack: [1] }, prev: ["Y", "Q"], extra: 1 };
  eq("ทำความสะอาด", cleanAssess(dirty), { drugs: [{ name: "Ceftriaxone", suspect: true }], alt: ["infect"], crit: { sjs: [1] }, prev: ["Y", "", "", "", "", "", ""] });
  eq("ทำซ้ำได้ผลเดิม", cleanAssess(cleanAssess(dirty)), cleanAssess(dirty)); eq("ว่าง = ไม่บันทึก", cleanAssess({ drugs: [{ name: "" }] }), null);
  const big = cleanAssess({ drugs: Array(50).fill({ name: "x".repeat(500), dose: "y".repeat(500), start: "2026-12-12" }), events: Array(50).fill({ desc: "z".repeat(900) }), labs: Array(50).fill({ name: "ALT", value: "1" }) });
  check("จำกัดขนาด", big.drugs.length === 12 && big.events.length === 6 && big.labs.length === 15 && JSON.stringify(big).length < 9000);
  const det = cleanDrpDetails({ ADR: { assess: dirty } });
  check("บันทึกผ่าน cleanDrpDetails", det.ADR?.assess?.drugs?.[0]?.name === "Ceftriaxone", det);
}

/* ไทม์ไลน์ */
{
  const m = timelineModel(base, "2026-12-22");
  check("ตำแหน่งอยู่ในกรอบ", [...m.rows, ...m.events].every((r) => r.left >= 0 && r.left <= 100) && m.ticks.every((t) => t.x >= 0 && t.x <= 100));
  check("อาการอยู่หลังเริ่มยา และตรงกับวันหยุดยา", m.events[0].left > m.rows[0].left && Math.abs(m.events[0].left - (m.rows[0].left + m.rows[0].width)) < 0.01);
  check("ไม่เกิน 7 ขีด", m.ticks.length <= 7 && m.ticks.length >= 2, m.ticks.length);
  for (const [a, b] of [["2026-12-12T10:00", "2026-12-12T10:20"], ["2026-12-12T10:00", "2026-12-13T09:00"], ["2026-01-01", "2026-12-20"], ["2024-01-01", "2026-12-20"]]) { const t = timelineModel({ drugs: [{ name: "A", start: a, suspect: true }], events: [{ desc: "ผื่น", onset: b }] }, "2026-12-22"); check(`แกนเวลา ${a} → ${b}`, t.ticks.length >= 1 && t.ticks.length <= 7 && t.events[0].left > t.rows[0].left, t.ticks.map((x) => x.label + x.sub)); }
  check("กันโค้ดแทรก", !timelineHtml({ drugs: [{ name: "<img onerror=1>", start: "2026-12-12", suspect: true }] }).includes("<img"));
  eq("ไม่มีวันที่ = ไม่วาด", timelineHtml({ drugs: [{ name: "A", suspect: true }] }), "");
  const t = asciiTimeline(base, "2026-12-22");
  check("ตัวอักษร: ความกว้างเท่ากันทุกแถว", t.slice(0, -1).every((x) => /^\|[.=Xo+]{34}\| /.test(x)), t.join("\n"));
  check("ตัวอักษร: ผ่าน HOSxP โดยไม่เพี้ยน", toHosxpText(t[0]) === t[0].replace("–", "-"), toHosxpText(t[0]));
  const parts = assessParts(base, nj(base).ans).join(" | ");
  check("สรุปในการ์ด", /Ceftriaxone เริ่ม 12\/12\/69 หยุด 14\/12\/69/.test(parts) && /เกิดอาการ: 14\/12\/69 \(2 วันหลังเริ่มยา\) ดีขึ้น 16\/12\/69/.test(parts) && /Probable/.test(parts), parts);
  const line = formatDrpDetailLines({ drpDetails: { ADR: { assess: base, naranjo: nj(base).ans } } }).join();
  check("ข้อความ HOSxP มีลำดับเวลา + WHO-UMC", /เริ่ม 12\/12\/69/.test(line) && /WHO-UMC: Probable/.test(line) && !/object/.test(line), line);
}

/* อ่านวันที่ */
const D = (t) => datesIn(t, "2026-12-22").map((x) => x.v);
eq("พ.ศ. 2 หลัก / 4 หลัก / ค.ศ.", D("12/12/69 12/12/2569 12/12/26 12/12/2026"), Array(4).fill("2026-12-12"));
eq("เดือนไทย", D("12 ธ.ค. 69, 3 พย 2569, 5 ธันวาคม"), ["2026-12-12", "2026-11-03", "2026-12-05"]);
eq("ปีที่ไม่พิมพ์ = ครั้งล่าสุด", D("เริ่ม 30/12"), ["2025-12-30"]);
eq("ไม่ใช่วันที่", D("1/2 เม็ด BP 120/80 กินวันละ 1/2 tab 5/500 mg เริ่ม 1/2 เม็ด"), []);
eq("เวลา", D("14/12/69 เวลา 10.30 น."), ["2026-12-14T10:30"]); eq("เมื่อวาน", D("ผื่นขึ้นเมื่อวานนี้"), ["2026-12-21"]);
eq("อนาคต/วันไม่จริง", D("25/12/69 31/2/69"), []);

/* เติมจาก SOAP */
const from = (soap, o = {}) => assessFromSoap(soap, { date: "2026-12-22", suspects: ["Ceftriaxone"], mentions: (t) => drugMentions(t, drugs), ...o });
const F = (r) => [r.drugs[0]?.start ?? "", r.drugs[0]?.stop ?? "", r.events[0]?.onset ?? "", r.events[0]?.better ?? ""].map((x) => x.replace("2026-12-", ""));
for (const [name, soap, want] of [
  ["คำก่อนวันที่", { S: "ได้รับ ceftriaxone 12/12/69 มีผื่นขึ้น 14/12/69 หยุดยา 14/12/69 ผื่นยุบ 16/12/69" }, ["12", "14", "14", "16"]],
  ["วันที่ก่อนคำ", { S: "12/12/69 เริ่ม ceftriaxone\n14/12/69 ผื่นขึ้น แพทย์หยุดยา\n16/12/69 ผื่นดีขึ้น" }, ["12", "14", "14", "16"]],
  ["วันที่ก่อนคำ บรรทัดเดียว", { S: "12/12/69 เริ่ม ceftriaxone 14/12/69 ผื่นขึ้น 16/12/69 อาการดีขึ้น" }, ["12", "", "14", "16"]],
  ["ช่วงวันที่", { O: "ceftriaxone 2 g IV OD 12/12/69 - 14/12/69", S: "ลมพิษเมื่อ 14/12/69" }, ["12", "14", "14", ""]],
  ["วันที่ไม่ใส่ปี", { S: "เริ่มยาวันที่ 12/12 มีผื่นคันวันที่ 14/12" }, ["12", "", "14", ""]],
  ["เวลา", { S: "ฉีด ceftriaxone 20/12/69 10.00 น. มีลมพิษ 20/12/69 10.15 น." }, ["20T10:00", "", "20T10:15", ""]],
  ["คำนวณจาก X วันหลังได้ยา", { S: "เริ่ม ceftriaxone 12/12/69 มีผื่น 2 วันหลังได้ยา" }, ["12", "", "14", ""]],
  ["เดือนไทย", { S: "เริ่ม ceftriaxone วันที่ 12 ธ.ค. 69 เกิดผื่น 14 ธ.ค. 69" }, ["12", "", "14", ""]],
  ["ไข้ไม่ใช่อาการแพ้", { S: "มีไข้ 10/12/69 เริ่ม ceftriaxone 12/12/69 ผื่นขึ้น 14/12/69" }, ["12", "", "14", ""]],
  ["ไม่มีผื่น ไม่เติม", { S: "เริ่ม ceftriaxone 12/12/69 ไม่มีผื่น 14/12/69" }, ["12", "", "", ""]],
  ["นัด/แผน ไม่เติม", { S: "เริ่ม ceftriaxone 12/12/69", P: "เสนอหยุดยา 14/12/69 นัดติดตามผื่น 21/12/69" }, ["12", "", "", ""]],
  ["ไม่มีวันที่", { S: "ได้ ceftriaxone แล้วมีผื่นคัน" }, ["", "", "", ""]],
  ["ยาอื่นไม่ปนกับยาที่สงสัย", { S: "เริ่ม omeprazole 10/12/69 เริ่ม ceftriaxone 12/12/69 ผื่นขึ้น 14/12/69" }, ["12", "", "14", ""]],
  ["ยาแก้แพ้ไม่ใช่ยาที่สงสัย", { S: "เริ่ม ceftriaxone 12/12/69 ผื่นขึ้น 14/12/69", O: "ได้รับ CPM 14/12/69" }, ["12", "", "14", ""]],
  ["ประวัติเดิมไม่เติม", { S: "เคยแพ้ penicillin 5/5/67 มีผื่น เริ่ม ceftriaxone 12/12/69" }, ["12", "", "", ""]],
  ["คำเชื่อมก่อนวันที่", { S: "ได้รับยา ceftriaxone 2 g IV วันที่ 10/12/69 ต่อมาวันที่ 12/12/69 มีผื่นแดงคันตามตัว จึงหยุดยาวันที่ 12/12/69 อาการดีขึ้นวันที่ 14/12/69" }, ["10", "12", "12", "14"]],
  ["ได้ + ชื่อยา + วันที่", { S: "ได้ ceftriaxone 17/12/69 มีผื่น 18/12/69" }, ["17", "", "18", ""]],
  ["วันที่ของเหตุการณ์อื่น = ไม่เติม", { S: "ได้ ceftriaxone 17/12/69 หลังผ่าตัด 18/12/69 มีผื่น" }, ["17", "", "", ""]],
  ["ประวัติเดิม + ครั้งนี้", { S: "ผู้ป่วยเคยแพ้ penicillin ปี 2565 ครั้งนี้ได้ ceftriaxone 17/12/69 พบผื่น 19/12/69" }, ["17", "", "19", ""]],
  ["ใช้ยามานาน ไม่ใช่วันเริ่มยา", { S: "ใช้ ceftriaxone มา 5 วัน 15/12/69 ผื่นแดง 16/12/69" }, ["", "", "16", ""]],
  ["ครบ 7 วัน ไม่ใช่วันเริ่มยา", { S: "รับประทาน ceftriaxone ครบ 7 วัน 15/12/69 ผื่นแดง 16/12/69 อาการทุเลา 19/12/69" }, ["", "", "16", "19"]],
  ["ผื่นหลังได้ยา + วันที่เดียว = ไม่ชัด", { S: "มีผื่นหลังได้ ceftriaxone 17/12/69" }, ["", "", "", ""]],
  ["หลังฉีด 5 นาที", { S: "ceftriaxone 21/12/69 20:00 น. หลังฉีด 5 นาที คันตามแขน" }, ["21T20:00", "", "21T20:05", ""]],
  ["ช่วงเวลา infusion", { S: "ceftriaxone infusion 20/12/69 10:00-11:00 หน้าแดง คัน 10:15" }, ["20T10:00", "", "", ""]],
]) eq(`SOAP: ${name}`, F(from(soap)), want);
{
  const r = from({ S: "เริ่ม omeprazole 10/12/69 ประวัติแพ้ยา: Amoxicillin (ผื่น)", O: "ได้รับ CPM แล้ว" });
  eq("ยาที่ใช้ร่วม (ไม่รวมยาแก้แพ้/ยาที่เคยแพ้)", r.drugs.filter((d) => !d.suspect).map((d) => d.name), ["Omeprazole"]); eq("ประวัติแพ้ยา", r.hx, "Amoxicillin (ผื่น)");
  const dose = (s) => from(s).drugs.map((d) => d.dose ?? "");
  eq("ขนาด/วิธีใช้จาก SOAP", dose({ S: "เริ่ม ceftriaxone 2 g IV OD 12/12/69 ใช้ omeprazole 20 mg PO OD ac อยู่" }), ["2 g IV OD", "20 mg PO OD ac"]);
  eq("ขนาดไม่ดูดวันที่", dose({ S: "เริ่ม ceftriaxone 12/12/69 ผื่นขึ้น 14/12/69" }), [""]);
  eq("หลายขนาด = ไม่เติม", dose({ S: "ceftriaxone 1 g IV แล้วเพิ่มเป็น ceftriaxone 2 g IV" }), [""]);
  eq("ขนาดในแผน = ไม่เติม", dose({ S: "เริ่ม ceftriaxone 12/12/69", P: "เสนอ ceftriaxone 1 g IV OD" }), [""]);
  const cx = cleanAssess({ drugs: [{ name: "A", suspect: true }], events: [], rx: "B1", serious: [2, 2, 9, 0], trig: ["zz"], hpvc: "sent", hpvcDate: "2026-12-14", note: "x".repeat(500) });
  eq("ชนิด/Serious/HPVC เก็บเฉพาะค่าที่รู้จัก", [cx.rx, cx.serious, cx.trig ?? [], cx.hpvc, cx.note.length], ["B1", [0, 2], [], "sent", 400]);
  eq("Type B = เสนอรอรายงาน", hpvcOf({ rx: "B1" }).k, "pending"); eq("Type A ไม่ร้ายแรง = ไม่เสนอ", !!hpvcOf({ rx: "A" }).k, false);
  eq("ปฏิเสธแพ้ยา", from({ S: "ปฏิเสธการแพ้ยา" }).hx, "ปฏิเสธการแพ้ยา"); eq("ไม่กล่าวถึงประวัติ", from({ S: "ผื่นคัน" }).hx, "");
}
console.log(`\n${fail ? "❌" : "✅"} แบบประเมินแพ้ยา: ผ่าน ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
