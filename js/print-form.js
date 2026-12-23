/* =====================================================================
 * js/print-form.js — แบบฟอร์ม A4 สำหรับพิมพ์/บันทึก PDF (โหลดเมื่อเปิดใช้เท่านั้น)
 *   แบบประเมินแพ้ยา / ADR และแบบประเมินเทคนิคการใช้ยาเทคนิคพิเศษ
 *   แต่ละแบบมี: ใบประเมิน (หลักฐาน) · ใบสื่อสารทีมสหวิชาชีพ · ใบสอนผู้ป่วย (เทคนิค) · แบบฟอร์มเปล่า
 *   หน้าตาใบประเมินตามต้นแบบ CLINICAL-DECISION-SUPPORT-PharmaKPNHospital
 *   ชื่อ-สกุลและ HN พิมพ์เติมได้ก่อนพิมพ์ — ใช้บนกระดาษเท่านั้น ไม่ถูกบันทึกหรือส่งออก
 * ===================================================================== */
import { openModal, toast } from "./ui.js";
import { escapeHtml as h, str, arr, formatServiceDate, cleanTechChecks, cleanDrpDetails } from "./utils.js";
import { NARANJO_QUESTIONS, NARANJO_ANSWERS, naranjoScore, naranjoLevel, DRP_DETAIL_FORMS, TECH_DEVICES, TECH_CRITICAL, techScore, techVerdict } from "./constants.js";
import { ico } from "./icons.js";
import { ALTCAUSE, CRIT, PREVQ, ADVRULES, TRIGGERS } from "./adr-knowledge.js";
import { fmtDT, latency, cleanAssess, refAdvice, whoUmc, critFlags, preventability, timelineHtml, SERIOUS, HPVC, hpvcOf, rxLabel, CRIT_NAME } from "./adr-assess.js";

const HOSPITAL = "โรงพยาบาลกรงปินัง", DEPT = "กลุ่มงานเภสัชกรรมและคุ้มครองผู้บริโภค";
const DEV = Object.fromEntries(TECH_DEVICES.map((d) => [d.key, d]));
const PTS = (n) => (n > 0 ? `+${n}` : String(n));
const adrOpts = (id) => DRP_DETAIL_FORMS.ADR.fields.find((f) => f.id === id).options;

/* ---------- ชิ้นส่วนของกระดาษ ---------- */
/** ค่าที่กรอก หรือเส้นประให้เขียนเอง (กว้าง em) */
const val = (v, w = 8) => (str(v).trim() ? `<b>${h(v)}</b>` : `<i class="sh-fill" style="min-width:${w}em"></i>`);
const box = (on, label) => `<span class="sh-box${on ? " is-on" : ""}"><i>${on ? "✓" : ""}</i>${label}</span>`;
const sec = (title, body, cls = "") => `<section class="sh-sec ${cls}"><h3>${title}</h3>${body}</section>`;
const table = (head, rows, cls = "") => `<table class="${cls}"><thead><tr>${head.map(([t, w]) => `<th${w ? ` style="width:${w}"` : ""}>${t}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
const blanks = (n, cols) => Array.from({ length: n }, () => `<tr class="is-blank">${"<td>&nbsp;</td>".repeat(cols)}</tr>`);
const lines = (n) => `<div class="sh-lines">${"<p></p>".repeat(n)}</div>`;
const sign = (list) => `<div class="sh-sign">${list.map(([role, name]) => `<div><p class="sh-signline">${name ? `<small>(${h(name)})</small>` : ""}</p><p>${role}</p><p>วันที่ <i class="sh-fill" style="min-width:7em"></i></p></div>`).join("")}</div>`;
const thaiNow = () => new Date().toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" });

function sheet({ kind, title, sub = "", pt, body, blank = false }) {
  const p = blank ? {} : pt;
  const age = p.age ? `${p.age} ปี` : "", wt = p.wt ? `${p.wt} กก.` : "";
  return `<article class="sheet" data-sheet="${kind}"><div class="sh-in">
    <header class="sh-head"><img src="./icons/kpn-logo.png" alt="" width="54" height="45" /><div class="sh-org"><p><b>${HOSPITAL}</b></p><p class="sh-dept">${DEPT}</p><h2>${title}</h2>${sub ? `<p class="sh-sub">${sub}</p>` : ""}</div>
      <div class="sh-no"><p>เลขที่เอกสาร</p><p>${blank ? '<i class="sh-fill" style="min-width:8em"></i>' : `<b>${h(p.docNo || "ฉบับร่าง (ยังไม่บันทึก)")}</b>`}</p><p>วันที่ประเมิน ${p.date ? h(formatServiceDate(p.date)) : '<i class="sh-fill" style="min-width:5em"></i>'}</p></div></header>
    <div class="sh-pt"><span>ชื่อ-สกุล ${val(p.name, 13)}</span><span>HN ${val(p.hn, 6)}</span><span>AN ${val(p.an, 6)}</span><span>หอผู้ป่วย ${val(p.ward, 6)}</span><span>อายุ ${val(age, 3)}</span><span>น้ำหนัก ${val(wt, 3)}</span>${p.crcl ? `<span>CrCl <b>${h(p.crcl)} mL/min</b></span>` : ""}</div>
    ${body}
    <footer class="sh-foot"><span>${blank ? "" : `พิมพ์จาก WardRx ${h(thaiNow())}${p.demo ? " · <b>ข้อมูลสาธิต ห้ามใช้เป็นหลักฐาน</b>" : ""}`}</span><span>เครื่องมือประกอบการตัดสินใจ ไม่ทดแทนดุลยพินิจทางคลินิก</span></footer>
  </div></article>`;
}

/* ---------- แพ้ยา / ADR ---------- */
const tlHtml = (a, date) => timelineHtml(a, date).replace(/\batl(?=[\s"-])/g, "ptl"); // ใช้ CSS ของกระดาษ (ไม่ตามโหมดมืด)
const firstLat = (sus, e) => sus.map((d) => latency(d, e)).find((l) => l && !l.neg);
const drugRow = (d) => `<tr><td><b>${h(d.name)}</b></td><td>${h(d.dose ?? "")}</td><td>${fmtDT(d.start) || "-"}</td><td>${fmtDT(d.stop) || (d.start ? "ยังใช้อยู่" : "-")}</td><td>${d.suspect ? "<b>ยาที่สงสัย</b>" : "ใช้ร่วม"}</td></tr>`;

/** ใบประเมิน ADR ฉบับเต็ม (blank = แบบฟอร์มเปล่าไว้เขียนมือ) */
export function adrSheet({ a: raw, ans = [], extra = {}, pt = {}, reviewer = "" }, blank = false) {
  const a = blank ? {} : cleanAssess(raw) ?? {}, sus = arr(a.drugs).filter((d) => d.suspect);
  const { score, answered } = naranjoScore(ans), lv = naranjoLevel(score), who = whoUmc(a, ans), pv = preventability(a.prev), hv = hpvcOf(a);
  const lab = (v) => NARANJO_ANSWERS.find((x) => x.value === v)?.label ?? "ไม่ได้ตอบ", tl = blank ? "" : tlHtml(a, pt.date);
  const crit = Object.keys(CRIT_NAME).map((k) => ({ k, on: arr(a.crit?.[k]), f: critFlags(a.crit).find((x) => x.k === k) })), adv = blank ? [] : refAdvice(a, ADVRULES);
  let n = 0;
  const S = (t, b, c) => sec(`${++n}. ${t}`, b, c);
  const ansOf = (i) => ({ Y: "ใช่ (positive)", N: "ไม่ใช่ (negative)", U: "ไม่ทราบ/ไม่ได้ทำ" }[ans[i]] ?? "ไม่ได้ระบุ");
  const body = [
    `<p class="sh-line"><b>ประวัติแพ้ยาเดิม</b> ${blank ? `${box(false, "ไม่มี")} ${box(false, "ไม่ทราบ")} ${box(false, "มี ระบุ")} <i class="sh-fill" style="min-width:20em"></i>` : h(a.hx || "ไม่ได้ระบุ")}</p>`,
    S("รายการยาที่ได้รับ", table([["ชื่อยา", "28%"], ["ขนาด/วิธีใช้", "25%"], ["เริ่มยา", "16%"], ["หยุดยา", "16%"], ["บทบาท"]], blank ? blanks(5, 5) : arr(a.drugs).map(drugRow))),
    S("อาการที่เกิดขึ้น", table([["อาการ", "34%"], ["ความรุนแรง", "15%"], ["เริ่มมีอาการ", "16%"], ["หลังได้ยา", "17%"], ["เริ่มดีขึ้น"]], blank ? blanks(3, 5) : arr(a.events).map((e) => `<tr><td><b>${h(e.desc ?? "")}</b></td><td>${h(e.sev ?? "-")}</td><td>${fmtDT(e.onset) || "-"}</td><td>${h(firstLat(sus, e)?.txt ?? "-")}</td><td>${fmtDT(e.better) || "-"}</td></tr>`))),
    blank ? S("ไทม์ไลน์การได้รับยาและการเกิดอาการ", '<div class="sh-draw">วาดเส้นเวลา: เริ่มยา / หยุดยา / เริ่มมีอาการ / ดีขึ้น</div>') : tl ? S("ไทม์ไลน์การได้รับยาและการเกิดอาการ", tl) : "",
    blank ? S("ผลแล็บที่เกี่ยวข้อง", lines(1)) : arr(a.labs).length ? S("ผลแล็บที่เกี่ยวข้อง", `<p class="sh-line">${a.labs.map((l) => `<b>${h(l.name)}</b> ${h(l.value)}${l.date ? ` (${fmtDT(l.date)})` : ""}`).join(" · ")}</p>`) : "",
    S("Naranjo Adverse Drug Reaction Probability Scale", `${table([["คำถาม"], ...(blank ? [["ใช่", "4em"], ["ไม่ใช่", "4em"], ["ไม่ทราบ", "5.2em"]] : [["คำตอบ", "6em"]]), ["คะแนน", "5em"]], NARANJO_QUESTIONS.map((q, i) => `<tr><td>${i + 1}. ${h(q.q)}</td>${blank ? q.s.map((s) => `<td class="c">☐ ${PTS(s)}</td>`).join("") + "<td></td>" : `<td>${lab(ans[i])}</td><td class="c"><b>${ans[i] ? PTS(q.s["YNU".indexOf(ans[i])]) : "-"}</b></td>`}</tr>`), "sh-nj")}
      ${blank ? `<p class="sh-line">รวม <i class="sh-fill" style="min-width:4em"></i> คะแนน ${box(false, "ใช่แน่นอน ≥9")} ${box(false, "น่าจะใช่ 5–8")} ${box(false, "อาจจะใช่ 1–4")} ${box(false, "ไม่น่าใช่ ≤0")}</p>` : `<p class="sh-total"><span>รวม ${score} คะแนน${answered < 10 ? ` (ตอบ ${answered}/10 ข้อ)` : ""}</span><span>${h(lv.th)} (${h(lv.en)})</span></p>`}`),
    S("ผลการประเมิน", blank ? `<p class="sh-line"><b>WHO-UMC</b> ${["Certain", "Probable", "Possible", "Unlikely", "Conditional", "Unclassifiable"].map((x) => box(false, x)).join(" ")}</p>
      <p class="sh-line"><b>ชนิดปฏิกิริยา</b> ${box(false, "Type A")} ${box(false, "Type B")} (I / II / III / IV) &nbsp; <b>การป้องกันได้</b> ${box(false, "ป้องกันได้แน่นอน")} ${box(false, "อาจป้องกันได้")} ${box(false, "ป้องกันไม่ได้")}</p>
      <p class="sh-line"><b>Serious ADR</b> ${SERIOUS.map((x) => box(false, x)).join(" ")}</p>`
      : `<div class="sh-duo"><div><small>WHO-UMC</small><b>${h(who.en)}</b> · ${h(who.th)}</div><div><small>การป้องกันได้ (Schumock–Thornton)</small><b>${h(pv.th)}</b></div></div>
      <p class="sh-line"><b>หยุดยาแล้วดีขึ้น</b> (dechallenge) ${ansOf(2)} · <b>ให้ยาซ้ำแล้วเกิดอีก</b> (rechallenge) ${ansOf(3)}</p>
      <p class="sh-line"><b>เหตุผล WHO-UMC</b> ${h(who.why)}</p>
      <p class="sh-line"><b>ชนิดปฏิกิริยา</b> ${h(rxLabel(a) || "ยังไม่จำแนก")} · <b>ความร้ายแรง</b> ${arr(a.serious).length ? `Serious ADR: ${a.serious.map((i) => h(SERIOUS[i])).join(", ")}` : "ไม่ได้ระบุเกณฑ์ Serious"}</p>
      ${a.prev?.includes("Y") ? `<p class="sh-line"><b>ปัจจัยที่ป้องกันได้</b> ${a.prev.map((v, i) => (v === "Y" ? h(PREVQ[i].q) : "")).filter(Boolean).join("; ")}</p>` : ""}
      ${arr(a.alt).length || a.altNote ? `<p class="sh-line"><b>สาเหตุอื่นที่พิจารณา</b> ${arr(a.alt).map((id) => h(ALTCAUSE.find((c) => c.id === id)?.label)).join(", ")}${a.altNote ? ` (${h(a.altNote)})` : ""}</p>` : ""}
      ${arr(a.trig).length ? `<p class="sh-line"><b>Trigger ที่พบ</b> ${a.trig.map((id) => h(TRIGGERS.find((t) => t.id === id)?.t)).join(" · ")}</p>` : ""}`),
    blank ? S("คัดกรองปฏิกิริยารุนแรง", `<div class="sh-crit">${crit.map((c) => `<div><b>${CRIT_NAME[c.k]}</b>${CRIT[c.k].items.map((t) => `<p>☐ ${h(t)}</p>`).join("")}</div>`).join("")}</div>`)
      : crit.some((c) => c.on.length) ? S("คัดกรองปฏิกิริยารุนแรง", crit.filter((c) => c.on.length).map((c) => `<p class="sh-line${c.f.met ? " is-alert" : ""}"><b>${CRIT_NAME[c.k]} ${c.f.hits}/${c.f.total} ข้อ${c.f.met ? " เข้าเกณฑ์" : ""}</b> ${c.on.map((i) => h(CRIT[c.k].items[i])).join("; ")}</p>`).join("")) : "",
    S("การจัดการและข้อเสนอแนะ", blank ? `<p class="sh-line">${adrOpts("actions").map((x) => box(false, h(x))).join(" ")}</p><p class="sh-line"><b>ผลของ ADR</b> ${adrOpts("adrOutcome").map((x) => box(false, h(x))).join(" ")}</p><p class="sh-line">ยาที่แนะนำให้ใช้แทน <i class="sh-fill" style="min-width:18em"></i></p>${lines(2)}`
      : `<p class="sh-line"><b>การดำเนินการ</b> ${arr(extra.actions).map(h).join(", ") || "ยังไม่ได้ระบุ"}${hv.k ? ` · <b>รายงาน HPVC</b> ${HPVC.find((x) => x.k === hv.k).label}${a.hpvcDate ? ` ${fmtDT(a.hpvcDate)}` : ""}` : ""}</p>
      <p class="sh-line"><b>ผลของ ADR</b> ${h(extra.outcome || "ยังไม่ได้ระบุ")}${extra.alternative ? ` · <b>ยาที่แนะนำให้ใช้แทน</b> ${h(extra.alternative)}` : ""}</p>
      ${adv.map((r) => `<p class="sh-line"><b>${h(r.drug)}</b> ควรเลี่ยง: ${h(r.avoid)} · ทางเลือก: ${h(r.use)} <small>(${h(r.cite)})</small></p>`).join("")}
      ${a.note ? `<p class="sh-line"><b>สรุปของเภสัชกร</b> ${h(a.note)}</p>` : ""}`),
    sign([["เภสัชกรผู้ประเมิน", blank ? "" : reviewer], ["แพทย์ผู้รับทราบ"]]),
  ].join("");
  return sheet({ kind: blank ? "adr-blank" : "adr", title: "แบบประเมินอาการไม่พึงประสงค์จากการใช้ยา (ADR Assessment)", pt, body, blank });
}

/** ใบแจ้งทีม: อ่านจบใน 1 นาที — ยาอะไร เกิดอะไร ต้องเลี่ยงอะไร ขอให้ทำอะไร */
export function adrTeamSheet({ a: raw, ans = [], extra = {}, pt = {}, reviewer = "" }) {
  const a = cleanAssess(raw) ?? {}, sus = arr(a.drugs).filter((d) => d.suspect), { score, answered } = naranjoScore(ans), lv = naranjoLevel(score), who = whoUmc(a, ans);
  const met = critFlags(a.crit).filter((f) => f.met), adv = refAdvice(a, ADVRULES), act = arr(extra.actions);
  const body = [
    `<div class="sh-alert"><p class="sh-alert-k">ยาที่สงสัย</p><p class="sh-alert-v">${sus.map((d) => h(d.name)).join(", ") || "ยังไม่ได้ระบุ"}</p>
      ${arr(a.events).map((e) => { const l = firstLat(sus, e); return `<p><b>${h(e.desc || "อาการ")}</b>${e.sev ? ` · ${h(e.sev)}` : ""}${e.onset ? ` · เริ่ม ${fmtDT(e.onset)}` : ""}${l ? ` (${h(l.txt)})` : ""}${e.better ? ` · ดีขึ้น ${fmtDT(e.better)}` : ""}</p>`; }).join("")}</div>`,
    `<div class="sh-duo"><div><small>Naranjo</small><b>${answered ? `${score} คะแนน` : "ยังไม่ประเมิน"}</b>${answered ? ` · ${h(lv.th)} (${h(lv.en)})${answered < 10 ? ` · ตอบ ${answered}/10 ข้อ` : ""}` : ""}</div><div><small>WHO-UMC</small><b>${h(who.en)}</b> · ${h(who.th)}</div></div>`,
    met.map((f) => `<p class="sh-line is-alert"><b>เข้าเกณฑ์คัดกรอง ${h(f.name)}</b> ${h(CRIT[f.k].hint)}</p>`).join(""),
    arr(a.serious).length ? `<p class="sh-line"><b>Serious ADR</b> ${a.serious.map((i) => h(SERIOUS[i])).join(", ")}</p>` : "",
    `<p class="sh-line"><b>ประวัติแพ้ยาเดิม</b> ${h(a.hx || "ไม่ได้ระบุ")}</p>`,
    adv.length || extra.alternative ? sec("ยาที่ควรเลี่ยง และยาที่ใช้แทนได้", `${table([["ยา", "20%"], ["ควรเลี่ยง", "42%"], ["ทางเลือก"]], adv.map((r) => `<tr><td><b>${h(r.drug)}</b></td><td>${h(r.avoid)}</td><td>${h(r.use)}</td></tr>`))}${extra.alternative ? `<p class="sh-line"><b>เภสัชกรแนะนำให้ใช้แทน</b> ${h(extra.alternative)}</p>` : ""}`) : "",
    sec("เภสัชกรดำเนินการแล้ว", `<p class="sh-line">${adrOpts("actions").map((x) => box(act.includes(x), h(x))).join(" ")}</p>${a.note ? `<p class="sh-line"><b>สรุป</b> ${h(a.note)}</p>` : ""}`),
    sec("ขอความร่วมมือทีม", `<div class="sh-duo"><div><small>แพทย์</small>${[`หยุดยาที่สงสัย และไม่สั่งยาที่ควรเลี่ยง`, "เปลี่ยนเป็นยา ..............................", "ให้ยารักษาอาการ / ส่งตรวจเพิ่ม", "ความเห็นอื่น .............................."].map((x) => `<p>☐ ${x}</p>`).join("")}</div>
      <div><small>พยาบาล</small>${["ไม่ให้ยาที่สงสัย และตรวจยาคงเหลือที่หอผู้ป่วย", "ติดป้าย/สัญลักษณ์แพ้ยาที่เวชระเบียนและเตียง", "เฝ้าระวังผื่น หายใจลำบาก ความดันต่ำ ไข้ แผลในปาก", "ส่งต่อข้อมูลแพ้ยาทุกเวร"].map((x) => `<p>☐ ${x}</p>`).join("")}</div></div>`),
    sign([["เภสัชกร", reviewer], ["แพทย์ผู้รับทราบ"], ["พยาบาลผู้รับทราบ"]]),
  ].join("");
  return sheet({ kind: "adr-team", title: "แจ้งข้อมูลแพ้ยา / อาการไม่พึงประสงค์จากยา", sub: "สำหรับสื่อสารทีมสหวิชาชีพ", pt, body });
}

/* ---------- เทคนิคการใช้ยาเทคนิคพิเศษ ---------- */
const TONE = { pass: "ok", review: "warn", repeat: "bad", partial: "mute", none: "mute" };
const devName = (d) => d.label.replace(/\s*\(เช่น[^)]*\)$/, "");
const mark = (v) => (v === "Y" ? '<b class="ok">✓</b>' : v === "N" ? '<b class="bad">✗</b>' : "–");
const numList = (l) => l.join(", ");

function devBlock(c, blank) {
  const d = DEV[c.device], key = TECH_CRITICAL[d.key] ?? [], n = d.steps.length, v = techVerdict(c);
  const sc = (l) => { const s = techScore(l, n); return s.assessed ? `${s.correct}/${n}${s.assessed < n ? ` (ประเมิน ${s.assessed})` : ""}` : "-"; };
  return `<section class="sh-sec sh-dev"><h3><span>${h(devName(d))}</span><span class="sh-drug">ยา ${val(c.product, 12)}</span>${blank ? "" : `<em class="sh-verdict is-${TONE[v.k]}">${h(v.label)}</em>`}</h3>
    ${table([["ข้อ", "2.6em"], ["ขั้นตอน (★ = ขั้นตอนสำคัญ)"], ["ก่อนสอน", "5em"], ["หลังสอน", "5em"]], [
      ...d.steps.map((s, i) => `<tr${key.includes(i) ? ' class="is-key"' : ""}><td class="c">${i + 1}</td><td>${key.includes(i) ? "★ " : ""}${h(s)}</td>${["pre", "post"].map((ph) => `<td class="c${blank ? " sh-tick" : ""}">${blank ? "☐✓ ☐✗" : mark(arr(c[ph])[i])}</td>`).join("")}</tr>`),
      `<tr class="is-sum"><td colspan="2">จำนวนข้อที่ทำถูก (จาก ${n} ข้อ)</td><td class="c">${blank ? "" : sc(c.pre)}</td><td class="c">${blank ? "" : sc(c.post)}</td></tr>`])}
    ${!blank && (v.crit.length || v.other.length) ? `<p class="sh-line${v.crit.length ? " is-alert" : ""}">${v.crit.length ? `<b>ขั้นตอนสำคัญที่ยังผิด</b> ข้อ ${numList(v.crit)}` : ""}${v.crit.length && v.other.length ? " · " : ""}${v.other.length ? `<b>ข้อที่ต้องทบทวน</b> ข้อ ${numList(v.other)}` : ""}</p>` : ""}</section>`;
}
const techOpts = (id) => DRP_DETAIL_FORMS.TECH.fields.find((f) => f.id === id).options;
const techExtra = (x, blank) => sec("ผลการประเมินและแผน", ["who", "barriers", "plan"].map((id) => `<p class="sh-line"><b>${h(DRP_DETAIL_FORMS.TECH.fields.find((f) => f.id === id).label)}</b> ${blank ? techOpts(id).map((o) => box(false, h(o))).join(" ") : h([].concat(x[id] ?? []).join(", ") || "ไม่ได้ระบุ")}</p>`).join("") + (blank ? `<p class="sh-line"><b>แปลผล</b> ${["ผ่าน: ทำถูกทุกขั้นตอน", "ใช้ได้ แต่ต้องทบทวนบางขั้น", "ต้องประเมินซ้ำ: ยังผิดขั้นตอนสำคัญ"].map((o) => box(false, o)).join(" ")}</p>${lines(2)}` : x.note ? `<p class="sh-line"><b>บันทึกเพิ่มเติม</b> ${h(x.note)}</p>` : ""));

export function techSheet({ checks, extra = {}, pt = {}, reviewer = "" }, blank = false) {
  const body = `${checks.map((c) => devBlock(c, blank)).join("")}${techExtra(extra, blank)}
    <p class="sh-key">✓ ทำถูก · ✗ ทำไม่ถูกหรือข้ามขั้น · – ไม่ได้ประเมิน</p>
    ${sign([["เภสัชกรผู้ประเมิน", blank ? "" : reviewer], ["ผู้ป่วย / ผู้ดูแล"], ["พยาบาลผู้รับทราบ"]])}`;
  return sheet({ kind: blank ? "tech-blank" : "tech", title: "แบบประเมินเทคนิคการใช้ยาเทคนิคพิเศษ", pt, body, blank });
}

export function techTeamSheet({ checks, extra = {}, pt = {}, reviewer = "" }) {
  const rows = checks.map((c) => {
    const d = DEV[c.device], v = techVerdict(c), bad = [...v.crit, ...v.other].sort((a, b) => a - b);
    const was = arr(c.pre).map((x, i) => (x === "N" ? i + 1 : 0)).filter((i) => i && !bad.includes(i));
    return `<tr><td><b>${h(devName(d))}</b>${c.product ? `<br>${h(c.product)}` : ""}</td><td><em class="sh-verdict is-${TONE[v.k]}">${h(v.label)}</em></td><td>${bad.length ? bad.map((i) => `<p>${v.crit.includes(i) ? "★ " : ""}${i}. ${h(d.steps[i - 1])}</p>`).join("") : v.k === "pass" ? "ไม่มี" : "-"}${was.length && v.phase === "post" ? `<p><small>แก้ไขแล้วหลังสอน: ข้อ ${numList(was)}</small></p>` : ""}</td></tr>`;
  });
  const body = [
    sec("ผลการประเมิน", table([["อุปกรณ์ / ยา", "27%"], ["แปลผล", "24%"], ["ขั้นตอนที่ยังต้องช่วยกำกับ (★ = สำคัญ)"]], rows)),
    `<p class="sh-line"><b>ผู้รับการสอน</b> ${h(extra.who || "ไม่ได้ระบุ")} · <b>ข้อจำกัดที่พบ</b> ${h(arr(extra.barriers).join(", ") || "ไม่ได้ระบุ")}</p>`,
    arr(extra.plan).length || extra.note ? `<p class="sh-line"><b>แผนต่อ</b> ${h(arr(extra.plan).join(", ") || "-")}${extra.note ? ` · ${h(extra.note)}` : ""}</p>` : "",
    sec("ขอความร่วมมือทีม", `<div class="sh-duo"><div><small>พยาบาล</small>${["ให้ผู้ป่วยใช้ยาเองต่อหน้า และกำกับตามขั้นตอนด้านบน", "บันทึกว่าทำถูก/ยังผิดทุกครั้งที่ใช้ยา", "แจ้งเภสัชกรถ้ายังทำผิดขั้นตอนสำคัญ"].map((x) => `<p>☐ ${x}</p>`).join("")}</div>
      <div><small>แพทย์</small>${["รับทราบผลการประเมิน", "เปลี่ยนอุปกรณ์/รูปแบบยาเป็น ..............................", "ความเห็นอื่น .............................."].map((x) => `<p>☐ ${x}</p>`).join("")}</div></div>`),
    sign([["เภสัชกร", reviewer], ["แพทย์ผู้รับทราบ"], ["พยาบาลผู้รับทราบ"]]),
  ].join("");
  return sheet({ kind: "tech-team", title: "แจ้งผลประเมินเทคนิคการใช้ยาเทคนิคพิเศษ", sub: "สำหรับสื่อสารทีมสหวิชาชีพ", pt, body });
}

/** ใบสอนผู้ป่วย: ตัวใหญ่ อุปกรณ์ละ 1 หน้า · ข้อที่เคยทำผิดมีกรอบเตือน */
export function techPatientSheet({ checks, pt = {} }) {
  return checks.map((c) => {
    const d = DEV[c.device], miss = new Set([...arr(c.pre).entries(), ...arr(c.post).entries()].filter(([, v]) => v === "N").map(([i]) => i));
    return sheet({ kind: "tech-patient", title: `วิธีใช้ ${h(devName(d))}`, sub: c.product ? `ยา ${h(c.product)}` : "", pt, body: `<ol class="sh-teach">${d.steps.map((s, i) => `<li class="${miss.has(i) ? "is-miss" : ""}"><span>${i + 1}</span><p>${h(s)}${miss.has(i) ? "<b>ระวังข้อนี้: ตอนประเมินยังทำไม่ถูก</b>" : ""}</p></li>`).join("")}</ol>
      <p class="sh-line">ถ้าใช้แล้วอาการไม่ดีขึ้น หรือไม่แน่ใจวิธีใช้ อย่าหยุดยาเอง ให้ถามเภสัชกร ${HOSPITAL} โทร. <i class="sh-fill" style="min-width:10em"></i></p>` });
  }).join("");
}

/* ---------- รวมเอกสารที่พิมพ์ได้ ---------- */
/** จากบันทึกที่เก็บแล้ว → ข้อมูลสำหรับ openPrintForms (null = ไม่มีแบบฟอร์มให้พิมพ์) */
export function formsFromLog(l, { demo = false } = {}) {
  const det = cleanDrpDetails(l?.drpDetails), checks = cleanTechChecks(l?.techChecks), rec = det.ADR;
  const pt = { an: l.an, ward: l.ward, age: l.patientAge, wt: l.patientWeight, crcl: l.crcl, date: l.serviceDate, demo, docNo: `${rec ? "ADR" : "TECH"}-${str(l.serviceDate).replace(/-/g, "")}-${str(l.id).slice(-5).toUpperCase()}` };
  const out = { pt, reviewer: l.pharmacistName };
  if (rec) {
    // บันทึกเก่าที่ไม่มีแบบประเมินเต็ม → ใช้ชื่อยาและอาการจากบันทึก
    const a = rec.assess ?? cleanAssess({ drugs: [{ name: l.drugName, suspect: true }], events: [{ desc: rec.reaction ?? "", sev: rec.seriousness ?? "" }] });
    out.adr = { a, ans: arr(rec.naranjo), extra: { actions: rec.actions, alternative: rec.alternative, outcome: rec.adrOutcome } };
  }
  if (checks.length) out.tech = { checks, extra: det.TECH ?? {} };
  return out.adr || out.tech ? out : null;
}
export function docList({ adr, tech, pt = {}, reviewer = "" }) {
  const L = [], both = !!adr && !!tech, w = (x) => (p) => ({ ...x, pt: { ...pt, ...p }, reviewer });
  if (adr) { const f = w(adr); L.push(
    { id: "adr", label: both ? "ใบประเมิน ADR" : "ใบประเมิน", html: (p) => adrSheet(f(p)) },
    { id: "adr-team", label: both ? "แจ้งทีม (ADR)" : "แจ้งทีมสหวิชาชีพ", html: (p) => adrTeamSheet(f(p)) },
    { id: "adr-blank", label: both ? "ฟอร์มเปล่า ADR" : "ฟอร์มเปล่า", html: () => adrSheet({}, true) }); }
  if (tech) { const f = w(tech), empty = tech.checks.map((c) => ({ device: c.device })), done = cleanTechChecks(tech.checks).length > 0; L.push(
    ...(done ? [{ id: "tech", label: both ? "ใบประเมินเทคนิค" : "ใบประเมิน", html: (p) => techSheet(f(p)) },
      { id: "tech-team", label: both ? "แจ้งทีม (เทคนิค)" : "แจ้งทีมสหวิชาชีพ", html: (p) => techTeamSheet(f(p)) }] : []),
    { id: "tech-patient", label: "ใบสอนผู้ป่วย", html: (p) => techPatientSheet(f(p)) },
    { id: "tech-blank", label: both ? "ฟอร์มเปล่าเทคนิค" : "ฟอร์มเปล่า", html: () => techSheet({ checks: empty }, true) }); }
  return L;
}

/* ---------- แสดงบนจอ / พิมพ์ ---------- */
const PAGE_H = 1024, SIZES = [13, 12.5, 12, 11.5, 11, 10.5];
/** ย่อตัวอักษรให้จบหน้าเดียวถ้าทำได้ (ไม่ต่ำกว่า 10.5px) — ยาวกว่านั้นปล่อยหลายหน้าด้วยขนาดอ่านง่าย */
export function fitSheet(el) {
  const inn = el.querySelector(".sh-in");
  if (!inn || !inn.offsetHeight) return 1;
  for (const s of SIZES) { el.style.setProperty("--fs", `${s}px`); if (inn.offsetHeight <= PAGE_H) return 1; }
  el.style.setProperty("--fs", "12px");
  // นับหน้าแบบเดียวกับตอนพิมพ์: หัวข้อที่คร่อมหน้าถูกยกไปหน้าถัดไปทั้งหัวข้อ
  let page = 1, top = 0;
  for (const c of inn.children) if (c.offsetTop - inn.offsetTop + c.offsetHeight - top > PAGE_H) { page++; top = c.offsetTop - inn.offsetTop; }
  return page;
}
/** วางกระดาษในกรอบ แล้วย่อให้พอดีความกว้าง */
export function showSheets(host, html) {
  if (host._h !== html) { host.innerHTML = `<div class="sheet-stage">${html}</div>`; host._h = html; host._fit = false; }
  const stage = host.firstElementChild, w = host.clientWidth;
  if (!stage || !w) return 0;
  if (!host._fit) { host._pages = [...stage.querySelectorAll(".sheet")].reduce((n, s) => n + fitSheet(s), 0); host._fit = true; }
  const z = Math.min(1, w / 794);
  stage.style.transform = `scale(${z})`;
  host.style.height = `${Math.ceil(stage.offsetHeight * z)}px`;
  return host._pages;
}

/** พิมพ์จากหน้าเดิม (ไม่เปิดหน้าต่างใหม่ จึงไม่ถูกบล็อกบนมือถือ) */
export async function printSheets(stage, fileName) {
  let root = document.getElementById("printRoot");
  if (!root) { root = document.createElement("div"); root.id = "printRoot"; root.setAttribute("aria-hidden", "true"); document.body.appendChild(root); }
  root.innerHTML = stage.innerHTML;
  await Promise.all([...root.querySelectorAll("img")].map((i) => i.decode().catch(() => {})));
  const html = document.documentElement, title = document.title;
  html.classList.add("print-form");
  if (fileName) document.title = fileName; // ชื่อไฟล์ตั้งต้นเมื่อบันทึกเป็น PDF
  let done = false;
  const end = () => { if (done) return; done = true; html.classList.remove("print-form"); document.title = title; root.innerHTML = ""; window.removeEventListener("afterprint", end); };
  window.addEventListener("afterprint", end);
  try { window.print(); } catch { end(); toast("เครื่องนี้พิมพ์ไม่ได้ — ใช้เมนูพิมพ์ของเบราว์เซอร์แทน", "warn"); return; }
  setTimeout(end, 60000); // เบราว์เซอร์ที่ไม่ส่ง afterprint
}

/** หน้าต่างดูตัวอย่างกระดาษ + เลือกแบบ + พิมพ์ */
export function openPrintForms(data, { start = "" } = {}) {
  const docs = docList(data);
  if (!docs.length) { toast("ยังไม่มีข้อมูลให้พิมพ์", "warn"); return null; }
  let cur = docs.find((d) => d.id === start) ?? docs[0];
  const p = { name: "", hn: "" };
  const wrap = document.createElement("div");
  wrap.className = "pf";
  wrap.innerHTML = `<div class="pf-tabs" role="group" aria-label="เลือกแบบฟอร์ม">${docs.map((d) => `<button type="button" class="chip chip-sm" data-doc="${d.id}" aria-pressed="${d === cur}">${h(d.label)}</button>`).join("")}</div>
    <div class="pf-pt"><label class="field-label">ชื่อ-สกุลผู้ป่วย<input type="text" class="field" data-pf="name" maxlength="80" autocomplete="off" placeholder="เว้นว่าง = เขียนเองบนกระดาษ" /></label><label class="field-label">HN<input type="text" class="field" data-pf="hn" maxlength="20" autocomplete="off" inputmode="numeric" /></label>
    <p>ใช้พิมพ์บนกระดาษเท่านั้น ไม่ถูกบันทึกในระบบ</p></div>
    <div class="pf-host" aria-label="ตัวอย่างกระดาษ"></div>`;
  const foot = document.createElement("div");
  foot.className = "adrf-foot";
  foot.innerHTML = `<p class="pf-info" aria-live="polite"></p><button type="button" class="btn btn-primary" data-print>${ico("printer")} พิมพ์ / บันทึก PDF</button>`;
  const host = wrap.querySelector(".pf-host"), isBlank = () => cur.id.endsWith("-blank");
  const draw = () => {
    const n = showSheets(host, cur.html(p));
    if (n) foot.querySelector(".pf-info").textContent = `A4 ${n} หน้า`;
    wrap.querySelector(".pf-pt").hidden = isBlank();
  };
  const ro = new ResizeObserver(draw);
  const m = openModal({ title: "พิมพ์แบบฟอร์ม", subtitle: data.pt?.an ? `AN ${data.pt.an}` : "", body: wrap, footer: foot, size: "wide", onClose: () => { ro.disconnect(); clearTimeout(draw.t); } });
  ro.observe(host);
  draw();
  document.fonts?.ready.then(() => { if (!m.closed) { host._fit = false; draw(); } });
  wrap.addEventListener("click", (e) => {
    const b = e.target.closest("[data-doc]");
    if (!b) return;
    cur = docs.find((d) => d.id === b.dataset.doc);
    wrap.querySelectorAll("[data-doc]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    draw();
  });
  wrap.addEventListener("input", (e) => { const k = e.target.dataset.pf; if (!k) return; p[k] = e.target.value.trim(); clearTimeout(draw.t); draw.t = setTimeout(draw, 200); });
  foot.querySelector("[data-print]").addEventListener("click", () => { clearTimeout(draw.t); draw(); printSheets(host.firstElementChild, [isBlank() ? "แบบฟอร์มเปล่า" : cur.label, data.pt?.an && !isBlank() ? `AN ${data.pt.an}` : ""].filter(Boolean).join(" ")); });
  return m;
}
