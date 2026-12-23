// ทดสอบร่าง SOAP จากแบบบันทึก: วางถูกช่อง ใช้เฉพาะข้อมูลที่กรอก และไม่ซ้ำในข้อความ HOSxP — npm run test:draft
import { draftSoap, mergeDraft, maskDraft, outcomeLine, SOAP_BOXES } from "../js/soap-draft.js";
import { composeSoapNote, cleanDrpDetails, cleanTechChecks } from "../js/utils.js";
import { DRP_CATEGORIES, DRP_DETAIL_FORMS, INTERVENTIONS, TECH_DEVICES } from "../js/constants.js";

let ok = 0, bad = 0;
const check = (name, pass, info = "") => { if (pass) ok++; else { bad++; console.log(`✗ ${name}${info ? `\n   ${info}` : ""}`); } };
const drp = (k) => DRP_CATEGORIES.find((d) => d.key === k).value;
const base = { serviceDate: "2026-12-23", an: "690001234", ward: "อายุรกรรมชาย", pharmacistName: "ภก.ทดสอบ", detectionSource: "Proactive", drugName: "Drug A", riskTags: [], drpCategories: [], interventions: [INTERVENTIONS[0].value], clinicalValues: "", clinicalNote: "", drpDetails: {}, techChecks: [], outcomeStatus: "Accepted", severityLevel: 1 };
const text = (d) => Object.fromEntries(SOAP_BOXES.map((k) => [k, d[k].join("\n")]));
/** ทุกบรรทัดใน HOSxP ต้องไม่ซ้ำ (หลังตัดเครื่องหมายหัวข้อ) */
const dup = (note) => { const seen = new Set(); return note.split("\n").map((x) => x.replace(/^(?:[SOAP]:\s*|- |ปัญหา: )+/, "").trim()).filter((x) => x && !/^-+$/.test(x)).find((x) => (seen.has(x) ? true : (seen.add(x), false))); };
const compose = (l, d) => composeSoapNote({ ...base, ...text(d) }, [l], { alerts: [] });

// ทุก DRP: กรอกทุกช่อง → ค่าทุกค่าต้องอยู่ในร่าง และไม่ซ้ำใน HOSxP
for (const c of DRP_CATEGORIES) {
  const rec = {};
  for (const f of DRP_DETAIL_FORMS[c.key].fields) {
    if (f.type === "text") rec[f.id] = `ค่า-${c.key}-${f.id}`;
    else if (f.type === "seg") rec[f.id] = f.options[1];
    else if (f.type === "chips") rec[f.id] = f.options.slice(0, 2);
    else if (f.type === "number") rec[f.id] = 3;
    else if (f.type === "naranjo") rec.naranjo = ["Y", "Y", "Y", "", "N", "", "", "", "", ""];
  }
  const l = { ...base, drpCategories: [c.value], drpDetails: cleanDrpDetails({ [c.key]: rec }), clinicalValues: "INR 4.8" };
  const d = draftSoap(l, ["Drug A"], { outcome: true }), all = Object.values(text(d)).join("\n"), note = compose(l, d);
  const miss = Object.entries(l.drpDetails[c.key]).filter(([k]) => k !== "naranjo" && k !== "naranjoScore").flatMap(([, v]) => v).filter((v) => !all.includes(String(v)));
  check(`${c.key}: ข้อมูลที่กรอกอยู่ในร่างครบ`, !miss.length, miss.join(" | "));
  check(`${c.key}: HOSxP ไม่ซ้ำ`, !dup(note), `${dup(note)}\n${note}`);
  check(`${c.key}: A ขึ้นต้นด้วยยาและปัญหา`, d.assessment[0] === `Drug A — ${c.value}`, d.assessment[0]);
}
{ // ไม่แต่งข้อมูล
  const d = draftSoap({ ...base, drpCategories: [drp("OVERDOSE")] }, ["Drug A"]);
  check("ไม่มีข้อมูลผู้ป่วย → S และ O ว่าง", !d.subjective.length && !d.objective.length, JSON.stringify(d));
  check("ผลตอบรับค่าเริ่มต้นไม่ใส่", !d.plan.some((x) => x.includes("ผลการตอบรับ")));
  check("ฟอร์มว่าง → ร่างว่าง", SOAP_BOXES.every((k) => !draftSoap({ ...base, interventions: [] }, [])[k].length));
}
{ // Consult + ผู้ป่วย + 2 DRP + หลายยา + หมายเหตุหลายบรรทัด
  const l = { ...base, detectionSource: "Consult", patientAge: 70, patientWeight: 50, crcl: 25, clinicalValues: "CrCl 25 ml/min, SCr 2.1", clinicalNote: "บรรทัดหนึ่ง\nบรรทัดสอง", drpCategories: [drp("OVERDOSE"), drp("DDI")],
    drpDetails: cleanDrpDetails({ CONSULT: { from: "พยาบาล", ask: "ผสมยาอย่างไร" }, OVERDOSE: { ordered: "1 g q8h", recommended: "500 mg q12h" }, DDI: { pairDrug: "Drug B", level: "Major" } }) };
  const d = draftSoap(l, ["Drug A", "Drug C"], { outcome: true }), note = compose({ ...l, extraDrugs: ["Drug C"] }, d);
  check("S = เรื่องที่ปรึกษา", d.subjective.join() === "พยาบาลปรึกษา: ผสมยาอย่างไร", d.subjective.join());
  check("O: CrCl ไม่ซ้ำ", d.objective.join("\n").match(/CrCl/g).length === 1, d.objective.join("\n"));
  check("หลาย DRP → บอกชื่อปัญหานำหน้า", d.plan.includes("Overdose: ขนาดยาที่แนะนำ: 500 mg q12h"), d.plan.join("\n"));
  check("หลายยาอยู่ใน A", d.assessment[0].startsWith("Drug A, Drug C — "));
  check("หมายเหตุอยู่ใน P ครบทุกบรรทัด", d.plan.includes("บรรทัดหนึ่ง") && d.plan.includes("บรรทัดสอง"));
  check("HOSxP รวมไม่ซ้ำ", !dup(note) && note.match(/อายุ 70/g).length === 1 && note.match(/ผสมยา/g).length === 1 && note.match(/การจัดการ:/g).length === 1, note);
}
for (const dev of TECH_DEVICES) { // เทคนิคการใช้ยา ไม่มี DRP
  const n = dev.steps.length, l = { ...base, techChecks: cleanTechChecks([{ device: dev.key, product: "X", pre: Array(n).fill("Y").with(0, "N"), post: Array(n).fill("Y") }]) };
  const d = draftSoap(l, ["Drug A"]), note = compose(l, d);
  check(`เทคนิค ${dev.key}`, d.objective.length === 1 && d.assessment.length === 2 && !dup(note) && note.match(/ประเมินเทคนิค /g).length === 1, note);
}
// ปรับร่างตามฟอร์มโดยไม่แตะข้อความผู้ใช้
check("merge: ยังไม่แก้ = ใช้ร่างใหม่", mergeDraft("a\nb", ["a", "b"], ["a", "c"]) === "a\nc");
check("merge: คงบรรทัดผู้ใช้ และแทนที่ตำแหน่งเดิม", mergeDraft("a\nของฉัน\nb", ["a", "b"], ["x", "b"]) === "x\nของฉัน\nb", mergeDraft("a\nของฉัน\nb", ["a", "b"], ["x", "b"]));
check("merge: บรรทัดที่ผู้ใช้ลบไม่กลับมา", mergeDraft("a", ["a", "b"], ["a", "b", "c"]) === "a\nc", mergeDraft("a", ["a", "b"], ["a", "b", "c"]));
check("merge: เอาบรรทัดที่ฟอร์มไม่มีแล้วออก", mergeDraft("a\nb\nของฉัน", ["a", "b"], ["a"]) === "a\nของฉัน");
check("mask: ตำแหน่งไม่เลื่อน", maskDraft("ab\nพิมพ์เอง", new Set(["ab"])) === "  \nพิมพ์เอง" && maskDraft("ab", new Set(["ab"])) === "");
check("ผลตอบรับ", outcomeLine({ outcomeStatus: "Pending" }).startsWith("ผลการตอบรับ: "));
{ // SOAP ที่ผู้ใช้พิมพ์เอง: ข้อความ HOSxP ยังเติมข้อมูลจากฟอร์มเหมือนเดิม
  const l = { ...base, drpCategories: [drp("OVERDOSE")], drpDetails: cleanDrpDetails({ OVERDOSE: { recommended: "500 mg q12h" } }) };
  const note = composeSoapNote({ ...base, subjective: "", objective: "", assessment: "ขนาดสูงไป ควรเป็น 500 mg q12h", plan: "ลดขนาด" }, [l], { alerts: [] });
  check("พิมพ์เอง → ยังมีปัญหา/รายละเอียดจากฟอร์ม", /- ปัญหา: Drug A/.test(note) && /- ขนาดยาที่แนะนำ: 500 mg q12h/.test(note) && /- การจัดการ:/.test(note), note);
}
console.log(`${bad ? "❌" : "✅"} ร่าง SOAP: ผ่าน ${ok}/${ok + bad}`);
process.exit(bad ? 1 : 0);
