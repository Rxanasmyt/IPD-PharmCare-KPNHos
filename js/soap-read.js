/**
 * อ่าน SOAP Note ทั้ง 4 ช่อง → ข้อมูลสำหรับฟอร์มบันทึกการบริบาล (ฟังก์ชันล้วน ไม่แตะหน้าจอ ไม่ส่งข้อมูลออก)
 *   S/O/A/P : AN · หอผู้ป่วย · อายุ/น้ำหนัก · แท็กความเสี่ยง
 *   O ก่อน   : ค่าแล็บ (ค่าเดียวกันอยู่หลายช่อง ใช้ค่าใน O)
 *   A        : ยาของเคส · ปัญหา DRP (ไม่เดาจาก S/O)
 *   P        : การจัดการ · ผลตอบรับ
 */
import { parseSmartEntry, noteFromEntry, drugMentions, vagueDrugs, drugLikeWords, sameDrug } from "./smart-entry.js";
import { recommendedDose, switchTarget, startTarget, withoutReply } from "./soap-autofill.js";
import { findDdiPairs } from "./ddi.js";
import { renalDoseFor } from "./renal-dose.js";
import { doseFits, perDay } from "./clinical-parse.js";
import { crclCG } from "./lab-pad.js";
import { DRP_CATEGORIES, INTERVENTIONS, OUTCOMES } from "./constants.js";

/* กลุ่มยา → แท็กความเสี่ยงที่แนะนำ */
export const RISK_DRUG_HINTS = [
  ["WARFARIN", /warfarin|orfarin|enoxaparin|clexane|heparin|fondaparinux|rivaroxaban|apixaban|dabigatran|edoxaban/i],
  ["INSULIN", /insulin|actrapid|mixtard|humulin|novorapid|novomix|lantus|levemir|glargine|detemir|aspart|lispro|\bnph\b|\bri\b/i],
  ["AMS", /cillin|\bcef|ceph|penem|mycin|micin|floxacin|cycline|metronidazole|co-?trimoxazole|bactrim|colistin|fosfomycin|linezolid|tazobactam|sulbactam|tazocin|vancomycin|teicoplanin|tigecycline|aztreonam/i],
  ["NTI", /digoxin|phenytoin|theophylline|aminophylline|lithium|vancomycin|gentamicin|amikacin|carbamazepine|valpro|cyclosporin|ciclosporin|tacrolimus|warfarin|phenobarb/i],
];

/** สารน้ำ/ตัวทำละลาย */
const FLUID = /^(?:NSS|D5|D10|Dextrose|Lactated|Sterile water|Sodium chloride|Acetar)/i;
const FIELDS = [["subjective", "S"], ["objective", "O"], ["assessment", "A"], ["plan", "P"]];
const str = (v) => String(v ?? "");

const DOSE = /\d+(?:[.,]\d+)?\s*(?:mg|mcg|g|ml|units?|mEq)(?![a-z])(?:\s*(?:iv|po|sc|im|oral))?(?:\s*(?:q\s*\d+\s*h\w*|od|bid|tid|qid|hs|วันละ\s*\d+\s*ครั้ง))?|q\s*\d+\s*h(?![a-z])/gi;
const doseList = (t) => (str(t).match(DOSE) ?? []).map((x) => {
  const m = /^(\d+(?:[.,]\d+)?)\s*(mg|mcg|g|ml|units?|mEq)/i.exec(x), u = m?.[2].toLowerCase();
  return { mg: m ? Number(m[1].replace(",", ".")) * ({ g: 1000, mcg: 0.001 }[u] ?? 1) : null, u: { ml: "ml", unit: "unit", units: "unit", meq: "meq" }[u] ?? "mg", f: perDay(x) };
});
const sameDose = (a, b) => (a.mg == null || b.mg == null || a.u === b.u) && (a.mg == null || b.mg == null || Math.abs(a.mg - b.mg) < 1e-6) && (a.f == null || b.f == null || a.f === b.f) && ((a.mg != null && b.mg != null) || (a.f != null && b.f != null));
const PROPOSE = /(?:ขอให้|ขอ|เสนอ(?:ต่อ)?|แนะนำ|แจ้ง(?:เตือน)?|ปรึกษา|รอ|ให้|โทร(?:หา|แจ้ง)?|ถ้า|หาก|กับ|รายงาน|ถาม|เรียน|ประสาน|ทักท้วง|consult|notify|inform)\s*$|ต่อ$/i;
/**
 * คำตอบของแพทย์จากประโยค "แพทย์…" (แพทย์เป็นผู้ทำ ไม่ใช่ "แจ้งแพทย์…")
 *  • มีขนาดยาที่แพทย์สั่ง: ตรงกับที่เสนอ = ยอมรับ · ไม่ตรง = ปรับบางส่วน
 *  • "ขอดูระดับยาก่อน" = รอผล · "ยังให้ใช้ต่อ" ทั้งที่เสนอหยุด/เปลี่ยน = ไม่ยอมรับ
 * @returns {{ status: string, text: string } | null}
 */
export function replyFromPlan(plan, intKeys = [], mentions = () => [], caseDrugs = []) {
  const t = str(plan), acted = /^(?:แพทย์|หมอ|พญ\.|นพ\.)\s*(?:หยุด|งด|off(?![a-z])|เปลี่ยน|ปรับ|ลด|เพิ่ม(?!เติม)|เริ่ม|สั่ง|แก้ไข|แก้|ดำเนินการ|ยกเลิก|hold|stop|switch|adjust)/i;
  let out = null;
  for (const m of t.matchAll(/(?:แพทย์|หมอ|พญ\.|นพ\.)(?:(?!แพทย์|หมอ|พญ\.|นพ\.)[^,;\n])*/g)) {
    const before = t.slice(0, m.index), c = m[0].trim();
    if (PROPOSE.test(before) || /^(?:แพทย์|หมอ)(?:ผู้|เฉพาะ|เวร)?\s*(?:พิจารณา|เพื่อ|ให้ช่วย)/.test(c)) continue;
    if (/ก่อน(?![ก-๙])/.test(c) && /ขอ\s*(?:ดู|รอ|ปรึกษา|คุย|ตรวจ|เจาะ|พิจารณา|ติดตาม|ทบทวน|ประเมิน)/.test(c)) { out = { status: "Pending", text: c }; continue; }
    // "ขอให้ต่อ 2 วันแล้วค่อยหยุด" = ทำตามบางส่วน · "ไม่ได้ปรับ" = ไม่ทำตาม · "ไม่ขัดข้อง / ให้ตามที่แนะนำ" = ยอมรับ
    if (/ต่อ[^,;\n]*แล้ว\s*(?:ค่อย|จึง)\s*(?:หยุด|งด|เปลี่ยน|ปรับ|ลด|off)/.test(c)) { out = { status: "Modified", text: c }; continue; }
    if (/^(?:แพทย์|หมอ)\s*ไม่ได้\s*(?:ปรับ|เปลี่ยน|หยุด|งด|ลด|เพิ่ม|แก้)/.test(c) && intKeys.some((k) => ["STOP", "SWITCH", "DOSE_ADJ", "IVPO"].includes(k))) { out = { status: "Rejected", text: c }; continue; }
    if (/ไม่\s*(?:หยุด|งด|เปลี่ยน|ปรับ|ลด|เพิ่ม|off)[^,;\n]*แต่\s*(?:ขอ|ให้)?\s*(?:ลด|ปรับ|เปลี่ยน|เพิ่ม|เว้น)/.test(c)) { out = { status: "Modified", text: c }; continue; }
    if (/^(?:แพทย์|หมอ)\s*ยอม(?!รับ)/.test(c)) { out = { status: "Accepted", text: c }; continue; }
    // เสนอปรับขนาด แต่แพทย์เปลี่ยนเป็นยาอื่น
    if (/เปลี่ยนเป็น/.test(c) && intKeys.includes("DOSE_ADJ") && !intKeys.includes("SWITCH")) { const g = mentions(c).map((x) => x.name); if (g.length && caseDrugs.length && !g.some((d) => caseDrugs.some((w) => sameDrug(d, w)))) { out = { status: "Modified", text: c }; continue; } }
    if (/^(?:แพทย์|หมอ)\s*(?:ขอ)?\s*รอ/.test(c)) { out = { status: "Pending", text: c }; continue; }
    if (/^(?:แพทย์|หมอ)\s*ไม่(?:ให้|เริ่ม|สั่ง)(?!ยา)/.test(c) && intKeys.includes("START")) { out = { status: "Rejected", text: c }; continue; }
    if (/(?<!ติด)ตาม\s*$/.test(c) && !/ไม่/.test(c)) { out = { status: "Accepted", text: c }; continue; }
    if (/ไม่ขัดข้อง|ตาม(?:ที่)?(?:เภสัชกร)?(?:แนะนำ|เสนอ)/.test(c) && !/ไม่(?:ทำ|ได้|ปรับ|ให้)[^,;\n]*ตาม/.test(c)) { out = { status: "Accepted", text: c }; continue; }
    if (/(?:ยัง|คง|ขอ|ยืนยัน)\s*(?:คง)?\s*(?:ให้|ใช้|สั่ง)[^,;\n]*(?:ต่อ|เดิม)(?!ไป)/.test(c) && intKeys.some((k) => ["STOP", "SWITCH", "DOSE_ADJ", "IVPO"].includes(k))) { out = { status: "Rejected", text: c }; continue; }
    if (/^(?:แพทย์|หมอ)\s*(?:สั่ง|ให้)[^,;\n]*(?:ต่อ|เดิม)(?=$|\s|อีก|ไป|จน|ครบ)/.test(c) && intKeys.includes("STOP")) { out = { status: "Rejected", text: c }; continue; }
    // เสนอปรับขนาด แต่แพทย์ให้งด/หยุดยา = ไม่ได้ทำตามที่เสนอทั้งหมด
    if (/^(?:แพทย์|หมอ|พญ\.|นพ\.)\s*(?:สั่ง|ให้|ขอ)?\s*(?:หยุด|งด|พัก|off(?![a-z]))/i.test(c) && intKeys.includes("DOSE_ADJ") && (doseList(before).length || /แทน/.test(c)) && !/หยุด|งด|พัก|\boff\b|\bhold\b|\bstop\b/i.test(before)) { out = { status: "Modified", text: c }; continue; }
    // ลด 30% ที่เสนอ เทียบกับ 20% ที่แพทย์สั่ง
    const pc = (x) => (x.match(/\d+(?:\.\d+)?(?=\s*%)/g) ?? []).map(Number), wantP = pc(before), gotP = pc(c);
    if (wantP.length && gotP.length) { out = { status: gotP.some((x) => wantP.includes(x)) ? "Accepted" : "Modified", text: c }; continue; }
    // เปลี่ยนเป็นยาคนละตัวกับที่เสนอ
    const gd = mentions(c).map((x) => x.name), wd = mentions(before).map((x) => x.name);
    if (acted.test(c) && /เปลี่ยน|ให้|สั่ง/.test(c) && intKeys.includes("SWITCH") && gd.length && wd.length && !gd.some((d) => wd.some((w) => sameDrug(d, w)))) { out = { status: "Modified", text: c }; continue; }
    if (/(?:ปรับ|ลด|เพิ่ม|ให้|สั่ง|เปลี่ยน|เริ่ม)[^,;\n]*\d/.test(c)) {
      const want = doseList(before), got = doseList(c);
      if (want.length && got.length) out = got.some((g) => want.some((w) => sameDose(w, g))) ? { status: "Accepted", text: c } : got.every((g) => want.every((w) => !sameDose(w, g) && ((w.mg != null && g.mg != null) || (w.f != null && g.f != null)))) ? { status: "Modified", text: c } : out;
      else if (!out && (!want.length || !got.length) && acted.test(c)) out = { status: "Accepted", text: c };
    } else if (!out && acted.test(c)) out = { status: "Accepted", text: c };
  }
  return out;
}
/* โรค/ภาวะของผู้ป่วยที่ยาบางตัวไม่เหมาะ — ใช้เมื่อ A ไม่ระบุปัญหาอื่น และ P เสนอเปลี่ยน/หยุดยา */
const CONDITION = /ไตวาย|\bckd\b|\besrd\b|ตับแข็ง|cirrhosis|ตั้งครรภ์|ให้นมบุตร|pregnan|lactat|ต่อมลูกหมากโต|\bbph\b|หอบหืด|\basthma\b|\bcopd\b|ถุงลมโป่งพอง|g-?6-?pd|เกาต์|\bgout\b|parkinson|พาร์กินสัน|ลมชัก|epilep|myasthenia|ต้อหิน|glaucoma|heart failure|\bchf\b|หัวใจล้มเหลว|แผลในกระเพาะ|peptic ulcer/i;
const ALLERGY_RX = /chlorphen|\bcpm\b|hydroxyzine|cetirizine|loratadine|dexameth|hydrocort|prednis|adrenaline|epinephrine|diphenhydramine|calamine|triamcin/i;
const DEVICE = /inhaler|haler|\bmdi\b|\bdpi\b|respimat|evohaler|เขย่า|กลั้นหายใจ|สูด|พ่น|เข็ม|ปากกา|หยอด/i;

/**
 * @param s   { subjective, objective, assessment, plan }
 * @param o   { drugs, wards, isHad(name), formDrugs, age, weight } — ข้อมูลจากฟอร์มที่ใช้ประกอบ
 */
export function readSoapNote(s, { drugs = [], wards = [], isHad = () => false, formDrugs = [], age = null, weight = null } = {}) {
  const routeText = FIELDS.map(([k]) => str(s[k])).join(" \n ");
  const P = (t) => parseSmartEntry(t, { drugs, wards, routeText });
  const join = (keys) => keys.map((k) => s[k]).filter(Boolean).join(" \n ");
  const r = P(join(["subjective", "objective", "assessment", "plan"]));
  // ค่าแล็บ: O เป็นหลัก แล้ว S → A → P (P มักเป็นค่าเป้าหมาย/แผน)
  if (s.objective) {
    const v = P(join(["objective", "subjective", "assessment", "plan"]));
    Object.keys(r.ev).filter((k) => k.startsWith("val:")).forEach((k) => delete r.ev[k]);
    Object.entries(v.ev).forEach(([k, t]) => { if (k.startsWith("val:")) r.ev[k] = t; });
    r.clinicalValues = v.clinicalValues; r.nums = v.nums; r.age = v.age;
  }
  const pa = s.assessment ? P(s.assessment) : null, rp = s.plan ? P(s.plan) : null;
  // "ถ้าแพทย์ไม่เห็นด้วยให้…" = แผนสำรอง ไม่ใช่คำตอบของแพทย์
  const planReal = str(s.plan).replace(/(?:ถ้า|หาก|กรณี(?:ที่)?)\s*(?:แพทย์|หมอ)(?:(?!แพทย์|หมอ)[^,;\n])*|(?:ผู้ป่วย|ญาติ|คนไข้)\s*(?:ยอมรับ|เห็นด้วย|ตกลง|ปฏิเสธ|ไม่ยอม|รับทราบ)(?:(?!แพทย์|หมอ)[^,;\n])*/g, (m) => " ".repeat(m.length));
  if (rp && planReal !== s.plan) { const x = P(planReal); rp.outcomeStatus = x.outcomeStatus; for (const k of Object.keys(rp.ev)) if (k.startsWith("out:")) delete rp.ev[k]; for (const k of Object.keys(x.ev)) if (k.startsWith("out:")) rp.ev[k] = x.ev[k]; }
  const ap = P(join(["assessment", "plan"]));
  let ddiDrugs = r.drugs.slice();
  if (ap.drugs.length) r.drugs = ap.drugs;
  // ยาที่เสนอให้ใช้แทน/เริ่มเพิ่ม ("เปลี่ยนเป็น X", "switch to X", "เริ่ม X") ไม่ใช่ยาของเคส — ไปอยู่ในรายละเอียด (ยาที่แนะนำ) แทน
  const sw = switchTarget(s.plan);
  const alt = new Set(P([sw, startTarget(s.plan)].filter(Boolean).join(" , ")).drugs);
  // "ไอจากยา ACEI → เปลี่ยนเป็น losartan" (A ไม่ได้พิมพ์ชื่อยา): ยาของเคส = ยาเดิมใน S/O ไม่ใช่ยาที่เปลี่ยนไปใช้
  const swd = new Set(sw ? P(sw).drugs : []);
  if (r.drugs.length && r.drugs.every((d) => swd.has(d))) { const old = P(join(["subjective", "objective"])).drugs.filter((d) => !swd.has(d)); if (old.length) { r.drugs = old; ddiDrugs = old.slice(); } }
  if (alt.size && r.drugs.length > 1) {
    const before = new Set(P(join(["subjective", "objective", "assessment"])).drugs);
    const keep = r.drugs.filter((d) => !alt.has(d) || (pa?.drugs.includes(d) && !sw));
    if (keep.length) r.drugs = keep;
    ddiDrugs = ddiDrugs.filter((d) => !alt.has(d) || before.has(d));
  }
  // ยาที่เพิ่งปรากฏใน P: "ให้ CPM", "ผสมใน NSS" = ยารักษาอาการ/ตัวทำละลาย ไม่ใช่ยาของเคส (เว้นแต่เสนอหยุด/ลด/ปรับยานั้น)
  if (r.drugs.length) {
    const so = P(join(["subjective", "objective"])).drugs, pm = drugMentions(s.plan, drugs, routeText);
    const acted = (d) => pm.some((h) => sameDrug(h.name, d) && /(?:หยุด|งด|ลด|ปรับ|เพิ่มขนาด|เว้น|เปลี่ยน|ยกเลิก|hold(?:ing)?|stop(?:ping)?|off|reduce|d\/c|discontinue|adjust)\s*(?:ยา|ขนาด|dose|จาก|of|the|\s)*$/i.test(str(s.plan).slice(Math.max(0, h.start - 24), h.start)));
    const given = (d) => pm.some((h) => sameDrug(h.name, d) && /(?:ให้|ใช้|ผสม(?:ใน|กับ)?|ใน|give)\s*(?:ยา)?\s*$/i.test(str(s.plan).slice(Math.max(0, h.start - 14), h.start)));
    const inA = (d) => (pa?.drugs ?? []).some((x) => sameDrug(x, d));
    const case1 = r.drugs.filter((d) => inA(d) || (pa?.drugs.length ? acted(d) : !given(d) || acted(d)));
    if (case1.length) r.drugs = case1;
    else if (so.length && !/ไม่ได้|ยังไม่|ควรได้|ขาดยา/.test(str(s.assessment))) r.drugs = so;
    const solid = r.drugs.filter((d) => !FLUID.test(d) || (inA(d) && !/ผสม/.test(str(s.assessment))));
    if (solid.length) r.drugs = solid;
  }
  // "ผลเชื้อไวต่อ ampicillin" = ยาที่ใช้ได้ ไม่ใช่ยาของเคส
  if (r.drugs.length > 1) {
    const sens = new Set(P([...str(s.assessment).matchAll(/(?:ไวต่อ|sensitive to|susceptible to)\s*([^,;\n]*)/gi)].map((m) => m[1]).join(" , ")).drugs), keep = r.drugs.filter((d) => !sens.has(d));
    if (keep.length) r.drugs = keep;
  }
  // "แพ้ X แต่ได้รับ Y": ยาของเคสคือ Y (X = ยาที่แพ้) · "ยังไม่ได้ Z" = ยาที่ขาด ใช้เป็นยาของเคสเมื่อไม่มียาอื่น
  const al = /แพ้\s*(?:ยา\s*)?([^\n,;]*?)\s*(?:แต่|ปัจจุบัน|ได้รับ(?!การ)|(?<!หลัง)ได้(?=\s*(?:ยา\s*)?[a-z])|(?:แพทย์)?สั่ง)([^\n,;]*)/i.exec(join(["assessment", "subjective", "objective"]));
  let allergyCase = false;
  const alHist = !!al && /(?:เคย|ประวัติ)\s*(?:การ)?\s*$/.test(al.input.slice(0, al.index)); // "เคยแพ้ aspirin หน้าบวม แพทย์สั่ง ibuprofen" — อาการเป็นของครั้งก่อน
  const alBad = al && (alHist || (!/ผื่น|คัน|บวม|ลมพิษ|หลัง/.test(al[1]) && !/ผื่น|ลมพิษ|บวม|anaphyla|rash/i.test(str(s.assessment))));
  // "เคยไอจาก enalapril ปัจจุบันใช้ losartan": ยาของเคสคือยาปัจจุบัน
  const past = /เคย(?!\s*แพ้)([^;\n]*?)(?:ปัจจุบัน|ตอนนี้|ขณะนี้)([^;\n]*)/.exec(str(s.assessment));
  if (past && r.drugs.length > 1) { const now = new Set(P(past[2]).drugs), was = new Set(P(past[1]).drugs), keep = r.drugs.filter((d) => now.has(d) || !was.has(d)); if (now.size && keep.length) { r.drugs = keep; ddiDrugs = ddiDrugs.filter((d) => now.has(d) || !was.has(d)); } }
  if (alBad && r.drugs.length === 1 && /[a-z]{4}/i.test(al[1]) && !P(al[1]).drugs.length && P(al[2]).drugs.some((d) => d === r.drugs[0] && !ALLERGY_RX.test(d))) allergyCase = true; // "แพ้ penicillin ปัจจุบันได้ amoxicillin"
  if (al && r.drugs.length > 1 && (alHist || !/ผื่น|คัน|บวม|ลมพิษ|หลัง/.test(al[1]))) {
    const bad = new Set(P(al[1]).drugs), got = P(al[2]).drugs.filter((d) => !bad.has(d) && !ALLERGY_RX.test(d)), keep = r.drugs.filter((d) => !bad.has(d));
    if (keep.length && bad.size && (got.length || /แต่/.test(al[0])) && (alBad || !/แทน/.test(al[2]))) { r.drugs = keep; allergyCase = got.length > 0 && alBad; }
  }
  // ปัญหา DRP = การประเมิน (A) เท่านั้น — ไม่เดาจาก S/O (เช่น "เลือดออกตามไรฟัน" ใน S ยังไม่ใช่ ADR จนกว่าจะประเมิน)
  r.drpKeys = pa ? pa.drpKeys : [];
  // "แพ้ ibuprofen ได้รับ diclofenac" ยังไม่มีอาการ = เลือกยาไม่เหมาะ (เมื่อเสนอเปลี่ยน/หยุด) ไม่ใช่ ADR
  if (allergyCase && r.drpKeys.includes("ADR") && /^แพ้/.test(pa.ev["drp:ADR"] ?? "")) {
    r.drpKeys = r.drpKeys.filter((k) => k !== "ADR");
    if (!r.drpKeys.length && rp?.intKeys.some((k) => k === "SWITCH" || k === "STOP")) { r.drpKeys = ["SELECTION"]; pa.ev["drp:SELECTION"] = pa.ev["drp:ADR"]; }
  }
  // คู่ยาที่มี DDI ที่รู้จัก (จากยาใน SOAP + ยาที่ผู้ใช้กรอกในฟอร์ม) → ถ้า A ยังไม่ระบุปัญหาอื่น ให้เลือก DRP ปฏิกิริยาระหว่างยา
  const noDdi = /ไม่(?:มี|พบ)\s*(?:ddi|(?:drug )?interaction|ปฏิกิริยา|ปัญหา)|\bno (?:\w+ ){0,2}interaction/i.test(str(s.assessment));
  r.ddi = noDdi ? [] : findDdiPairs([...r.drugs, ...ddiDrugs, ...formDrugs].filter((d, i, a) => a.findIndex((x) => sameDrug(x, d)) === i)); // "Warfarin" กับ "Warfarin 3 mg tab" = ยาตัวเดียวกัน
  if (r.ddi.length && s.assessment && !r.drpKeys.length) r.drpKeys = ["DDI"];
  if (!r.drpKeys.length && r.drugs.length && rp?.intKeys.some((k) => k === "SWITCH" || k === "STOP") && !/ไม่(?:มี|พบ)\s*ปัญหา/.test(str(s.assessment))) {
    const m = CONDITION.exec(str(s.assessment));
    if (m) { r.drpKeys = ["SELECTION"]; pa.ev["drp:SELECTION"] = m[0]; }
  }
  // "เสนอ de-escalate" / "ปรับยาตามผลเชื้อ" → เลือกยาให้เหมาะสม
  if (!r.drpKeys.length && r.drugs.length && rp) { const m = /de-?\s?escalat\w*|(?:ปรับ|เปลี่ยน)ยา(?:ฆ่าเชื้อ)?ตามผล\s*(?:เชื้อ|c\/s|culture)/i.exec(str(s.plan)); if (m) { r.drpKeys = ["SELECTION"]; if (pa) pa.ev["drp:SELECTION"] = m[0]; } }
  // การจัดการ/ผลตอบรับ = P · ยังไม่มี P ใช้ A เฉพาะเมื่อพูดถึงแพทย์/พยาบาล ("ผู้ป่วยปฏิเสธการแพ้ยา" ใน S ไม่ใช่ Rejected)
  if (rp) {
    // สิ่งที่แพทย์ทำ ("แพทย์ให้งดยา") ไม่ใช่ข้อเสนอของเภสัชกร — ใช้เมื่อส่วนของเภสัชกรระบุการจัดการไว้แล้ว
    const own = new Set(P(withoutReply(s.plan)).intKeys);
    r.intKeys = [...own].some((k) => k !== "CONSULT_MD") ? rp.intKeys.filter((k) => own.has(k) || k === "CONSULT_MD") : rp.intKeys;
  }
  // "เสนอ cefazolin 3 g" = ยาเดิมของเคส → ปรับขนาด · "เสนอ KCl elixir 30 ml" = ยาใหม่ → เริ่มยา
  if (rp && !r.intKeys.some((k) => ["DOSE_ADJ", "START", "SWITCH", "IVPO"].includes(k))) {
    const h = drugMentions(str(s.plan), drugs, routeText).find((x) => /(?:เสนอ|แนะนำ)(?:แพทย์|หมอ)?\s*(?:ให้|ใช้)?\s*(?:ยา)?\s*$/.test(s.plan.slice(0, x.start)) && /^[^,;\n]{0,24}?\d/.test(s.plan.slice(x.end)));
    if (h) { const k = r.drugs.some((d) => sameDrug(d, h.name)) && !r.drpKeys.includes("INDICATION") && !r.drpKeys.includes("OMISSION") ? "DOSE_ADJ" : "START"; r.intKeys.push(k); rp.ev[`int:${k}`] = s.plan.slice(h.start, h.end); }
  }
  // ขาดยาที่ควรได้ + "เสนอให้ magnesium sulfate" (ไม่ระบุขนาด) → เริ่มยา
  if (rp && !r.intKeys.some((k) => ["DOSE_ADJ", "START", "SWITCH", "IVPO", "STOP"].includes(k)) && r.drpKeys.some((k) => k === "INDICATION" || k === "OMISSION")) {
    const h = drugMentions(str(s.plan), drugs, routeText).find((x) => /(?:เสนอ|แนะนำ)(?:แพทย์|หมอ)?\s*(?:ให้|เพิ่ม|ใช้)\s*(?:ยา)?\s*$/.test(s.plan.slice(0, x.start)));
    if (h) { r.intKeys.push("START"); rp.ev["int:START"] = s.plan.slice(h.start, h.end); }
  }
  // "สอนการใช้ใหม่" เมื่อปัญหาคือเทคนิคของอุปกรณ์ → สอนเทคนิคการใช้ยา
  if (rp && r.intKeys.includes("COUNSEL") && !r.intKeys.includes("TECH_TEACH") && r.drpKeys.includes("ADHERENCE") && /^สอน/.test(rp.ev["int:COUNSEL"] ?? "") && DEVICE.test(str(s.assessment))) {
    r.intKeys = r.intKeys.map((k) => (k === "COUNSEL" ? "TECH_TEACH" : k)); rp.ev["int:TECH_TEACH"] = rp.ev["int:COUNSEL"];
  }
  if (/med\s*-?\s*rec|medication reconciliation|ทบทวนยาเดิม/i.test(str(s.assessment)) && !r.intKeys.includes("MEDREC")) { r.intKeys.push("MEDREC"); if (rp) rp.ev["int:MEDREC"] = /med\s*-?\s*rec|medication reconciliation|ทบทวนยาเดิม/i.exec(s.assessment)[0]; }
  if (/naranjo/i.test(str(s.assessment)) && !r.intKeys.includes("NARANJO")) { r.intKeys.push("NARANJO"); if (rp) rp.ev["int:NARANJO"] = "Naranjo"; } // ประเมิน Naranjo เขียนไว้ใน A
  // "เปลี่ยนเป็น metronidazole 400 mg po" ขณะยาเดิมเป็น IV ตัวเดียวกัน = เปลี่ยน IV → PO ไม่ใช่เปลี่ยนตัวยา
  if (r.intKeys.includes("SWITCH") && /(?<![a-z])po(?![a-z])|กิน/i.test(sw) && /(?<![a-z])iv(?![a-z])|ฉีด/i.test(join(["objective", "assessment"])) && P(sw).drugs.some((d) => sameDrug(d, r.drugs[0]))) {
    r.intKeys = r.intKeys.map((k) => (k === "SWITCH" ? "IVPO" : k)); if (rp?.ev["int:SWITCH"]) rp.ev["int:IVPO"] = rp.ev["int:SWITCH"];
  }
  // ชื่อยาที่ยังไม่ชัด: บัญชีแยกกิน/ฉีดแต่ไม่ได้พิมพ์วิถี · "insulin" ไม่ระบุชนิด
  r.ambig = (r.ambig ?? []).filter((x) => r.drugs.some((d) => sameDrug(d, x.name)));
  r.vague = /(?<![a-z])insulin(?![a-z])|อินซูลิน/i.test(join(["assessment", "plan"])) && !ddiDrugs.concat(r.drugs, [...alt]).some((d) => /insulin/i.test(d)) ? ["insulin"] : [];
  // "antivenom" · "penicillin" · "isosorbide" พิมพ์ไม่ครบชื่อ → ไม่เลือกให้ แต่บอกตัวเลือก
  r.unclear = vagueDrugs(join(["assessment", "plan"]), drugs).filter((x) => !r.drugs.some((d) => x.options.some((o) => sameDrug(d, o))));
  // ยาที่ไม่มีในบัญชี ("linezolid") → ไม่เติมเอง แต่ให้แตะใช้คำที่พิมพ์ได้
  r.offList = r.drugs.length || r.unclear.length ? [] : drugLikeWords(str(s.assessment)).slice(0, 3);
  r.outcomeStatus = rp?.outcomeStatus || (/แพทย์|หมอ|พยาบาล|\b(?:md|dr|physician|nurse)\b/i.test(str(s.assessment)) && r.drpKeys.length ? pa?.outcomeStatus : "") || (!pa && !rp && /แพทย์|หมอ/.test(join(["subjective", "objective"])) ? r.outcomeStatus : "") || "";
  const reply = rp ? replyFromPlan(planReal, r.intKeys, (t) => drugMentions(t, drugs, routeText), r.drugs) : null;
  if (reply && (!r.outcomeStatus || (r.outcomeStatus === "Accepted" && reply.status !== "Accepted") || (r.outcomeStatus === "Rejected" && reply.status === "Modified" && /แล้ว\s*(?:ค่อย|จึง)|แต่/.test(reply.text)))) { r.outcomeStatus = reply.status; rp.ev[`out:${reply.status}`] = reply.text; }
  // แจ้งว่ายาเดิมไม่ได้สั่ง แล้ว "แพทย์ให้งดไว้ก่อน" = ไม่ได้สั่งยาตามที่แจ้ง → ไม่เดาผล ให้เภสัชกรเลือกเอง
  if (r.outcomeStatus === "Accepted" && /^(?:แพทย์|หมอ)\s*ให้\s*(?:หยุด|งด|พัก)/.test(rp?.ev["out:Accepted"] ?? "") && r.drpKeys.some((k) => k === "OMISSION" || k === "INDICATION") && !r.drpKeys.some((k) => k === "ADR" || k === "DDI")) r.outcomeStatus = "";
  // เสนอหยุดยา แต่แพทย์ "ปรับลดเป็น prn แทน" = ทำบางส่วน
  if (r.outcomeStatus !== "Rejected" && r.intKeys.includes("STOP") && !r.intKeys.includes("SWITCH")) {
    const m = /(?:แพทย์|หมอ)\s*(?:ขอ)?\s*(?:ปรับ|ลด)[^,;\n]{0,40}แทน/.exec(str(s.plan));
    if (m) { r.outcomeStatus = "Modified"; rp.ev["out:Modified"] = m[0]; }
  }
  if (r.drugs.some(isHad)) r.riskKeys = [...new Set(["HAD", ...r.riskKeys])]; // ยา HAD → แท็ก HAD เหมือนเลือกยาเอง
  const names = r.drugs.join(" ");
  if (names) for (const [k, re] of RISK_DRUG_HINTS) if (re.test(names) && !r.riskKeys.includes(k)) r.riskKeys.push(k);
  // คำนวณ CrCl (Cockcroft–Gault) ให้เอง เมื่อมีอายุ (≥ 18) น้ำหนัก SCr และเพศ แต่ยังไม่ได้ระบุ CrCl
  const n = r.nums ?? {};
  if (n.crcl == null && r.age >= 18 && r.age <= 120 && n.weight >= 20 && n.weight <= 300 && n.scr >= 0.1 && n.scr <= 20 && r.sex) {
    const v = Math.round(crclCG({ age: r.age, weight: n.weight, scr: n.scr, female: r.sex === "F" }));
    r.clinicalValues.push(`CrCl ${v} ml/min`);
    r.crclCalc = v;
    if (v < 60 && !r.riskKeys.includes("RENAL")) r.riskKeys.push("RENAL");
  }
  // ขนาดยาไม่ได้ปรับตามไต (A) + เสนอปรับขนาด/ปรึกษาแพทย์ (P) → การจัดการ "คำนวณปรับขนาดตามไต/ตับ" + แท็ก Renal Dose
  const kidney = n.crcl ?? n.egfr ?? r.crclCalc;
  // ข้อมูลอ้างอิงขนาดยาตามไต (แสดงเป็นชิปให้เทียบกับขนาดที่เสนอใน P — ไม่เติมให้)
  r.renalRef = kidney != null ? renalDoseFor(r.drugs, kidney).map((x) => ({ ...x, crcl: kidney })) : [];
  // อนุมานจากค่าไตเฉพาะ "ขนาดสูง" ของยาที่อยู่ในตารางปรับตามไต (warfarin ขนาดสูง ไม่เกี่ยวกับไต)
  r.renalDose = !!pa?.renalDose;
  const renalDrp = r.renalDose || (kidney != null && kidney < 60 && r.renalRef.length > 0 && r.drpKeys.includes("OVERDOSE"));
  if (renalDrp) {
    if (!r.riskKeys.includes("RENAL")) r.riskKeys.push("RENAL");
    if (r.intKeys.some((k) => k === "DOSE_ADJ" || k === "CONSULT_MD") && !r.intKeys.includes("DOSE_CALC")) r.intKeys.push("DOSE_CALC");
  }
  // ขนาดที่เสนอใน P ("ลดเป็น 1 g q12h") ไม่ตรงกับขนาดในตารางอ้างอิง → เตือนให้ตรวจ (เฉพาะเมื่อตารางระบุตัวเลขขนาด)
  const rec = recommendedDose(str(s.plan), (t) => drugMentions(t, drugs, routeText), r.drugs[0]);
  r.renalMismatch = (r.age ?? age ?? 99) < 18 ? [] : r.renalRef.filter((x) => doseFits(rec, x.text, n.weight ?? weight) === false).map((x) => ({ ...x, rec }));
  r.note = noteFromEntry([s.assessment, s.plan].filter(Boolean).join(" "), r);
  r.src = sourcesOf(r, s, pa, rp, isHad);
  return r;
}

/** ที่มาของแต่ละค่าที่เติม: ช่อง S/O/A/P + วลีที่อ่านเจอ (หรือเหตุผลที่ระบบอนุมาน) */
function locate(text, prefer, s) {
  const q = str(text).toLowerCase().trim();
  if (q) {
    const order = prefer ? [...FIELDS.filter(([, l]) => l === prefer), ...FIELDS.filter(([, l]) => l !== prefer)] : FIELDS;
    for (const [k, l] of order) {
      const i = str(s[k]).toLowerCase().indexOf(q);
      if (i >= 0) return { f: l, k, start: i, end: i + q.length, t: str(s[k]).slice(i, i + q.length) };
    }
  }
  return text ? { f: prefer, k: FIELDS.find(([, l]) => l === prefer)?.[0], t: text } : null;
}
function sourcesOf(r, s, pa, rp, isHad) {
  const out = {};
  const ev = (p, key) => p?.ev?.[key];
  const put = (key, text, prefer, why) => { const x = text ? locate(text, prefer, s) : null; if (x || why) out[key] = { ...(x ?? {}), why }; };
  if (r.an) put("an", ev(r, "an") || r.an, "");
  if (r.ward) put("ward", r.ward, "");
  r.drugs.forEach((d) => put(`drug:${d}`, ev(r, `drug:${d}`), "A"));
  r.clinicalValues.forEach((v) => put(`val:${v}`, ev(r, `val:${v}`), "O", v.startsWith("CrCl") && r.crclCalc != null && !ev(r, `val:${v}`) ? "คำนวณด้วย Cockcroft–Gault จากอายุ น้ำหนัก SCr และเพศ" : ""));
  r.drpKeys.forEach((k) => put(`drp:${k}`, ev(pa, `drp:${k}`), "A", k === "DDI" && !ev(pa, "drp:DDI") && r.ddi?.[0] ? `พบคู่ยา ${r.ddi[0].a} + ${r.ddi[0].b} (${r.ddi[0].level}) ในตารางคู่ยา` : ""));
  r.intKeys.forEach((k) => put(`int:${k}`, ev(rp, `int:${k}`), "P", k === "DOSE_CALC" && !ev(rp, "int:DOSE_CALC") ? "A ระบุว่าขนาดยาไม่ได้ปรับตามไต + P เสนอปรับขนาด/ปรึกษาแพทย์" : ""));
  const kid = r.nums?.crcl ?? r.nums?.egfr ?? r.crclCalc;
  const hint = Object.fromEntries(RISK_DRUG_HINTS.map(([k, re]) => [k, r.drugs.filter((d) => re.test(d)).join(", ")]));
  r.riskKeys.forEach((k) => put(`risk:${k}`, ev(r, `risk:${k}`), "", ev(r, `risk:${k}`) ? "" :
    k === "HAD" ? `${r.drugs.filter(isHad).join(", ")} เป็นยา HAD ในบัญชียา รพ.` :
    k === "GERI" || k === "PEDS" ? `อายุ ${r.age} ปี` :
    k === "RENAL" ? (kid != null && kid < 60 ? `CrCl/eGFR ${kid} (< 60)` : "A ระบุว่าขนาดยาไม่ได้ปรับตามไต") :
    hint[k] ? `กลุ่มยา: ${hint[k]}` : "อนุมานจากข้อมูลอื่นใน SOAP"));
  if (r.outcomeStatus) put("out", ev(rp, `out:${r.outcomeStatus}`) || ev(pa, `out:${r.outcomeStatus}`), ev(rp, `out:${r.outcomeStatus}`) ? "P" : "A");
  if (r.severityLevel) put("sev", ev(r, "sev"), "A");
  return out;
}

/**
 * ข้อของฟอร์มที่ผู้ใช้เขียนไว้ใน SOAP แล้ว → (รหัสข้อ, ค่า) => boolean — ใช้กันการเล่าซ้ำ
 * อ่านพบจากคำในข้อความจริงเท่านั้น (ข้อที่ระบบอนุมานให้ไม่นับ) · ค่าในฟอร์มต่างจากที่เขียน = ยังไม่ได้เขียน (ต้องแสดงให้เห็น)
 * @param {object} r ผลของ readSoapNote @param {object} [det] ผลของ detailsFromSoap จากข้อความเดียวกัน
 */
export function saidIn(r, det = {}) {
  const at = (kind, list, value) => { const key = list.find((x) => x.value === value)?.key; return !!key && !!r.src?.[`${kind}:${key}`]?.t; };
  const flat = (t) => str(t).replace(/\s+/g, " ").trim().toLowerCase();
  return (id, val = "") => {
    if (id.startsWith("drp:")) return at("drp", DRP_CATEGORIES, id.slice(4));
    if (id.startsWith("int:")) return at("int", INTERVENTIONS, id.slice(4));
    if (id === "out") { const o = OUTCOMES.find((x) => x.value === r.outcomeStatus); return !!o && val === `ผลการตอบรับ: ${o.th ?? o.label}`; }
    if (!id.startsWith("d:")) return false;
    const [key, f] = id.slice(2).split("."), v = det[key]?.[f];
    if (v === undefined || v === "" || f === "naranjo" || f === "assess") return false;
    if (Array.isArray(v)) return val.split(", ").every((x) => v.includes(x));
    const has = flat(v).split(/\s*,\s*/);
    return flat(val) === flat(v) || (f === "basis" && flat(val).split(/\s*,\s*/).every((x) => has.includes(x)));
  };
}
