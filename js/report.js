/* =====================================================================
 * js/report.js — รายงานผลงานการบริบาลพร้อมพิมพ์ / บันทึกเป็น PDF (A4)
 *  - สร้างจากตัวเลขชุดเดียวกับ Dashboard (ช่วงเวลา + ตัวกรองเดียวกัน)
 *  - เป็นตารางล้วน (ไม่พึ่งกราฟ) พิมพ์ได้คมชัดทุกเครื่อง
 *  - เปิดเป็นหน้าเต็มจอทับแอป: พิมพ์ = เฉพาะรายงาน (ซ่อนส่วนอื่นด้วย body.report-open)
 * ===================================================================== */

import { DRP_CATEGORIES, INTERVENTIONS, OUTCOMES, CLINICAL_OUTCOMES, SEVERITY_LEVELS } from "./constants.js";
import { escapeHtml, formatServiceDate, formatPercent, fmtInt, fmtBaht, outcomeMeta, copyTextWithFeedback } from "./utils.js";
import { toast, pushBackLayer } from "./ui.js";
import { indicatorSummaryLines, fmtHours, roleRows } from "./dashboard.js";
import { ROLES, roleLines } from "./roles.js";
import { ico } from "./icons.js";

let view = null;
let prevFocus = null;
let releaseBack = null; // ปุ่มย้อนกลับของมือถือ = ปิดรายงาน
let inerted = []; // ส่วนอื่นของหน้าที่ปิดการโต้ตอบไว้ระหว่างเปิดรายงาน (Tab ไม่หลุดไปข้างหลัง)
// Esc ปิดรายงาน (ดักที่ document — โฟกัสอาจไม่อยู่ในรายงาน เช่น หลังปิดหน้าต่างพิมพ์)
function onKey(e) {
  if (!view) return;
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeReport(); return; }
  if (e.key !== "Tab") return;
  // วน Tab อยู่ในรายงาน (ไม่หลุดไปแถบที่อยู่ของเบราว์เซอร์/หน้าด้านหลัง)
  const f = [...view.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])')].filter((n) => !n.disabled && n.offsetParent !== null);
  if (!f.length) return;
  const i = f.indexOf(document.activeElement);
  if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
  else if (!e.shiftKey && (i === -1 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
}

const pct = (a, b) => formatPercent(a, b);
const dec = (v, d = 2) => (v === null || v === undefined ? "–" : v.toLocaleString("th-TH", { minimumFractionDigits: d, maximumFractionDigits: d }));
function table(head, rows, { foot = null, num = [] } = {}) {
  const cell = (v, i, tag = "td") => `<${tag}${num.includes(i) ? ' class="num"' : ""}>${v}</${tag}>`;
  return `<table class="rp-table">
    <thead><tr>${head.map((h, i) => cell(escapeHtml(h), i, "th")).join("")}</tr></thead>
    <tbody>${rows.length ? rows.map((r) => `<tr>${r.map((v, i) => cell(v, i)).join("")}</tr>`).join("") : `<tr><td colspan="${head.length}" class="rp-empty">ไม่มีข้อมูล</td></tr>`}</tbody>
    ${foot ? `<tfoot><tr>${foot.map((v, i) => cell(v, i)).join("")}</tr></tfoot>` : ""}
  </table>`;
}

const roleResult = {
  tech: (x) => `ทำถูกครบทุกขั้น ก่อนสอน ${pct(x.preOk, x.preN)} → หลังสอน ${pct(x.postOk, x.postN)}`,
  adr: (x) => `Naranjo น่าจะใช่ขึ้นไป ${x.probable}/${x.naranjo} • Serious ${x.serious} • ออกบัตรแพ้ยา ${x.card} • รายงาน HPVC ${x.sent} (รอ ${x.wait})`,
  drp: (x) => `พบ ${x.drps} DRP • ยอมรับ ${pct(x.accepted, x.responded)} • ความรุนแรงที่ป้องกันระดับ 2–3: ${x.harm} รายการ`,
  consult: (x) => `${Object.entries(x.from).map(([k, n]) => `${k} ${n}`).join(" • ")} • ยอมรับ ${pct(x.accepted, x.responded)} • รอผล ${x.pending}`,
};
function reportHtml({ stats: s, range: r, filters: f, compare: c, partial, demo, by }) {
  const x = s.ind;
  const e = escapeHtml;
  const now = new Date();
  const drpTotal = [...s.drp.values()].reduce((a, b) => a + b, 0);
  const intTotal = [...s.ints.values()].reduce((a, b) => a + b, 0);
  const outTotal = OUTCOMES.reduce((a, o) => a + s.byOutcome[o.value], 0);
  const srcTotal = x.sources.reduce((a, v) => a + v.n, 0);
  const wardRows = [...s.wards.entries()].sort((a, b) => b[1].cases - a[1].cases);
  const pharmRows = [...s.pharm.entries()].sort((a, b) => b[1].total - a[1].total);
  const drugs = [...s.drugs.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 10);
  const hl = s.highlights.slice(0, 5);
  const covTxt = x.coverage === null ? "–" : `${x.coverage.toFixed(1)}%`;

  return `
  <header class="rp-head">
    <div>
      <p class="rp-org">กลุ่มงานเภสัชกรรมและคุ้มครองผู้บริโภค</p>
      <h1>รายงานผลการบริบาลทางเภสัชกรรมผู้ป่วยใน${demo ? " <span class=\"rp-demo\">ข้อมูลตัวอย่าง (DEMO)</span>" : ""}</h1>
      <p class="rp-sub">ช่วงเวลา: <b>${e(r.label)}</b> (${e(formatServiceDate(r.start))} – ${e(formatServiceDate(r.end))})
        • หอผู้ป่วย: <b>${e(f.ward || "ทั้งหมด")}</b> • เภสัชกร: <b>${e(f.pharmacist || "ทั้งหมด")}</b></p>
    </div>
    <p class="rp-meta">จัดทำเมื่อ ${e(now.toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }))}${by ? `<br>โดย ${e(by)}` : ""}<br>WardRx</p>
  </header>
  ${partial ? `<p class="rp-warn" role="alert"><b>ตัวเลขอาจไม่ครบ</b> รายงานนี้จัดทำขณะที่ระบบยังดึงข้อมูลไม่เสร็จหรือออฟไลน์ กรุณาเปิดรายงานใหม่เมื่อเชื่อมต่อได้</p>` : ""}

  <section class="rp-sec">
    <h2>1. สรุปผลการดำเนินงาน</h2>
    <div class="rp-kpis">
      <div><span>บันทึกการบริบาล (Intervention)</span><b>${fmtInt(s.total)}</b><small>ครั้ง • ผู้ป่วย ${fmtInt(s.anCount)} AN</small></div>
      <div><span>ปัญหาจากการใช้ยา (DRP)</span><b>${fmtInt(x.drpCount)}</b><small>${dec(x.drpPerPatient)} DRP ต่อผู้ป่วย 1 ราย</small></div>
      <div><span>แพทย์ยอมรับคำแนะนำ</span><b>${s.acceptRate === null ? "–" : s.acceptRate.toFixed(1) + "%"}</b><small>${s.accepted} จาก ${s.responded} เคสที่มีผลตอบรับ</small></div>
      <div><span>ป้องกันอันตรายรุนแรง (ระดับ 3)</span><b>${fmtInt(s.sev3)}</b><small>${pct(s.sev3, s.total)} ของทั้งหมด</small></div>
      <div><span>ความครอบคลุมการบริบาล</span><b>${covTxt}</b><small>${x.coverage === null ? "ยังไม่มียอดผู้ป่วยรับใหม่ / มีตัวกรอง" : `${fmtInt(x.coverAns)} AN ÷ รับใหม่ ${fmtInt(x.admissions)} ราย`}</small></div>
      <div><span>มูลค่าที่ประหยัดได้</span><b>${x.costTotal ? fmtInt(Math.round(x.costTotal)) : "–"}</b><small>${x.costTotal ? `บาท • ${x.costCases} เคส` : "ยังไม่มีการบันทึก"}</small></div>
    </div>
    ${c ? `<h3 class="rp-h3">เทียบกับ${e(c.name)} (${e(c.span)})</h3>
    ${table(["รายการ", c.name, "ช่วงนี้", "เปลี่ยนแปลง"], c.rows.map((x) => x.map((v) => e(v))), { num: [1, 2, 3] })}
    ${c.partial ? `<p class="rp-note">ช่วงนี้ยังไม่จบ จึงเทียบถึงวันเดียวกันของช่วงก่อน</p>` : ""}` : ""}
  </section>

  <section class="rp-sec">
    <h2>2. ผลงานตามบทบาทเภสัชกรบริบาล</h2>
    ${table(["บทบาท", "ครั้ง", "ผู้ป่วย (AN)", "ผลลัพธ์"], ROLES.map((o) => [`${o.kind}: ${e(o.label)}`, fmtInt(s.roles[o.k].n), fmtInt(s.roles[o.k].an), e(roleResult[o.k](s.roles[o.k]))]), { num: [1, 2] })}
    ${table(["เดือน", ...ROLES.map((o) => o.short)], roleRows(s, r, "month").map(([k, v]) => [e(k), ...ROLES.map((o) => fmtInt(v[o.k]))]), { num: [1, 2, 3, 4] })}
    ${table(["เภสัชกร", ...ROLES.map((o) => o.short)], roleRows(s, r, "pharm").map(([k, v]) => [e(k), ...ROLES.map((o) => fmtInt(v[o.k]))]), { num: [1, 2, 3, 4] })}
    <p class="rp-note">บันทึกหนึ่งรายการนับได้มากกว่า 1 บทบาท</p>
  </section>

  <section class="rp-sec">
    <h2>3. ตัวชี้วัดคุณภาพการบริบาล</h2>
    ${table(["ตัวชี้วัด", "ผลการดำเนินงาน", "วิธีคำนวณ"], [
      ["อัตราการยอมรับคำแนะนำของแพทย์", s.acceptRate === null ? "–" : `${s.acceptRate.toFixed(1)}%`, "(Accepted + Modified) ÷ เคสที่มี DRP และได้ผลตอบรับแล้ว"],
      ["จำนวน DRP ต่อผู้ป่วย 1 ราย", dec(x.drpPerPatient), `จำนวน DRP (${fmtInt(x.drpCount)}) ÷ ผู้ป่วยที่ได้รับการบริบาล (${fmtInt(x.patients)} AN)`],
      ["ร้อยละผู้ป่วยที่พบ DRP", pct(x.drpPatients, x.patients), `ผู้ป่วยที่พบ DRP (${fmtInt(x.drpPatients)} AN) ÷ ผู้ป่วยทั้งหมด`],
      ["ความครอบคลุมการบริบาลผู้ป่วยใน", covTxt, x.missingMonths.length && x.coverage !== null ? `ผู้ป่วย (AN) ÷ ยอดผู้ป่วยรับใหม่ — ขาดยอด ${x.missingMonths.length} เดือน` : "ผู้ป่วย (AN) ที่ได้รับการบริบาล ÷ ยอดผู้ป่วยรับใหม่ในช่วงเดียวกัน"],
      ["เวลาเฉลี่ยจนได้ผลตอบรับ (Pending → ผล)", `${fmtHours(x.waitAvg)} (มัธยฐาน ${fmtHours(x.waitMedian)})`, `${x.waitN} เคสที่อัปเดตผลภายหลัง • ภายใน 24 ชม. ${pct(x.within24, x.waitN)}`],
      ["เคส Pending ค้างเกิน 24 / 48 ชั่วโมง", `${fmtInt(x.overdue[24])} / ${fmtInt(x.overdue[48])}`, `จาก Pending ทั้งหมด ${fmtInt(x.pending)} เคส (ณ เวลาที่จัดทำรายงาน)`],
      ["ร้อยละผู้ป่วยที่ดีขึ้นหลังการบริบาล", x.improvedRate === null ? "–" : `${x.improvedRate.toFixed(1)}%`, `ดีขึ้น ÷ (ดีขึ้น + คงที่ + แย่ลง) • ประเมินแล้ว ${x.coAssessed} จาก ${x.coBase} เคส`],
      ["ร้อยละการพบปัญหาเชิงรุก (Proactive)", pct(x.sources.find((v) => v.value === "Proactive")?.n ?? 0, srcTotal), "Proactive ÷ บันทึกทั้งหมด"],
    ])}
  </section>

  <div class="rp-cols">
    <section class="rp-sec">
      <h2>4. ประเภทปัญหาจากการใช้ยา (DRP)</h2>
      ${table(["ประเภท", "จำนวน", "ร้อยละ"], DRP_CATEGORIES.filter((d) => s.drp.get(d.value)).sort((a, b) => s.drp.get(b.value) - s.drp.get(a.value)).map((d) => [e(d.short), fmtInt(s.drp.get(d.value)), pct(s.drp.get(d.value), drpTotal)]), { foot: ["รวม", fmtInt(drpTotal), "100%"], num: [1, 2] })}
    </section>
    <section class="rp-sec">
      <h2>5. การจัดการของเภสัชกร</h2>
      ${table(["การจัดการ", "จำนวน", "ร้อยละ"], INTERVENTIONS.filter((d) => s.ints.get(d.value)).sort((a, b) => s.ints.get(b.value) - s.ints.get(a.value)).map((d) => [e(d.short), fmtInt(s.ints.get(d.value)), pct(s.ints.get(d.value), intTotal)]), { foot: ["รวม", fmtInt(intTotal), "100%"], num: [1, 2] })}
    </section>
    <section class="rp-sec">
      <h2>6. ผลการตอบรับ & ความรุนแรง</h2>
      ${table(["ผลการตอบรับ", "จำนวน", "ร้อยละ"], OUTCOMES.map((o) => [e(o.label), fmtInt(s.byOutcome[o.value]), pct(s.byOutcome[o.value], outTotal)]), { num: [1, 2] })}
      ${table(["ระดับความรุนแรงที่ป้องกันได้", "จำนวน", "ร้อยละ"], SEVERITY_LEVELS.map((v) => [e(v.label), fmtInt(s[`sev${v.value}`]), pct(s[`sev${v.value}`], s.total)]), { num: [1, 2] })}
    </section>
    <section class="rp-sec">
      <h2>7. ช่องทางที่พบปัญหา & ผลลัพธ์ทางคลินิก</h2>
      ${table(["ช่องทาง", "จำนวน", "ร้อยละ"], x.sources.map((v) => [e(v.label), fmtInt(v.n), pct(v.n, srcTotal)]), { num: [1, 2] })}
      ${table(["ผลลัพธ์ทางคลินิก", "จำนวน", "ร้อยละ"], [...CLINICAL_OUTCOMES.map((o) => [e(o.label), fmtInt(x.co[o.value]), pct(x.co[o.value], x.coBase)]), ["ยังไม่ประเมิน", fmtInt(x.coNone), pct(x.coNone, x.coBase)]], { num: [1, 2] })}
    </section>
  </div>

  <section class="rp-sec">
    <h2>8. ผลงานรายหอผู้ป่วย</h2>
    ${table(["หอผู้ป่วย", "บันทึก", "DRP", "Intervention"], wardRows.map(([w, v]) => [e(w), fmtInt(v.cases), fmtInt(v.drp), fmtInt(v.int)]), { num: [1, 2, 3] })}
  </section>

  <section class="rp-sec">
    <h2>9. ภาระงานรายเภสัชกร</h2>
    ${table(["เภสัชกร", "บันทึก", "ยอมรับ", "Pending", "ระดับ 3", "SOAP"], pharmRows.map(([n, v]) => [e(n), fmtInt(v.total), pct(v.drpAccepted, v.drpResponded), fmtInt(v.Pending), fmtInt(v.sev3), fmtInt(s.insights.soapByPharm.get(n) ?? 0)]), { num: [1, 2, 3, 4, 5] })}
  </section>

  <section class="rp-sec">
    <h2>10. ยาที่มีการบริบาลมากที่สุด 10 อันดับ</h2>
    ${table(["#", "ยา", "บันทึก", "ยอมรับ"], drugs.map(([n, v], i) => [String(i + 1), `${e(n)}${v.had ? " <b>(HAD)</b>" : ""}`, fmtInt(v.total), pct(v.accepted, v.responded)]), { num: [0, 2, 3] })}
  </section>

  <section class="rp-sec">
    <h2>11. กิจกรรมเฉพาะ</h2>
    ${table(["กิจกรรม", "ผลการดำเนินงาน"], [
      ["ADR / แพ้ยา", `${fmtInt(s.insights.adr)} เคส (Naranjo: ใช่แน่นอน ${s.insights.levels.Definite}, น่าจะใช่ ${s.insights.levels.Probable}, อาจจะใช่ ${s.insights.levels.Possible}) • ออกบัตรแพ้ยา ${s.insights.actions.get("ออกบัตรแพ้ยา") ?? 0} • รายงาน HPVC ${s.insights.actions.get("รายงาน ADR (HPVC)") ?? 0}`],
      ["ปฏิกิริยาระหว่างยา (DDI)", `${fmtInt(s.insights.ddi)} เคส (${[...s.insights.ddiLevels.entries()].map(([k, v]) => `${e(k)} ${v}`).join(", ")})`],
      ["AMS / ยาปฏิชีวนะ", `${fmtInt(s.ams)} เคส • ยอมรับ ${pct(s.amsAccepted, s.amsResponded)}`],
      ["Medication Reconciliation", `${fmtInt(x.medrec.n)} ครั้ง • ยาเดิมที่ทบทวน ${fmtInt(x.medrec.homeMeds)} รายการ • พบความคลาดเคลื่อน ${fmtInt(x.medrec.disc)} รายการ (${pct(x.medrec.withDisc, x.medrec.n)} ของเคส)`],
      ["ให้คำปรึกษาก่อนจำหน่าย", `${fmtInt(x.discharge.n)} ครั้ง • ยากลับบ้าน ${fmtInt(x.discharge.meds)} รายการ • Teach-back ถูกต้อง ${pct(x.discharge.tbOk, x.discharge.tbN)}`],
      ["ประเมินเทคนิคการใช้ยาเทคนิคพิเศษ", s.insights.tech.n ? `${fmtInt(s.insights.tech.n)} ครั้ง (${fmtInt(s.insights.tech.patients)} AN) • ถูกครบทุกขั้นตอน ก่อนสอน ${pct(s.insights.tech.preAll, s.insights.tech.preN)} → หลังสอน ${pct(s.insights.tech.postAll, s.insights.tech.postN)}` : "–"],
      ["SOAP Note", `${fmtInt(s.insights.soap)} ครั้ง (${fmtInt(s.insights.soapAn)} AN)`],
      ["มูลค่าที่ประหยัดได้", x.costTotal ? `${fmtBaht(x.costTotal)} • ลดค่ายาโดยตรง ${fmtBaht(x.costBy.Direct)} • หลีกเลี่ยงค่ารักษา ${fmtBaht(x.costBy.Avoidance)}` : "–"],
      ["กลุ่มอายุผู้ป่วย", x.ageKnown ? x.ageGroups.map((g) => `${e(g.label)} ${g.n}`).join(" • ") + ` (ระบุอายุ ${x.ageKnown} จาก ${x.patients} AN)` : "ยังไม่มีการบันทึกอายุ"],
    ])}
  </section>

  ${hl.length ? `
  <section class="rp-sec">
    <h2>12. เคสผลงานเด่น</h2>
    ${hl.map((l, i) => `<div class="rp-case"><p><b>${i + 1}. AN ${e(l.an)}</b> • ${e(l.ward)} • ${e(formatServiceDate(l.serviceDate))} • ${e(l.pharmacistName)}</p>
      <p>${ico("pill")} ${e(l.drugName)} — ${e(l.drpCategories.join(", ") || "-")} → ${e(l.interventions.join(", ") || "-")} • ผล: ${e(outcomeMeta(l.outcomeStatus).label)} • ระดับ ${l.severityLevel}</p>
      ${l.clinicalNote ? `<p class="rp-note">${e(l.clinicalNote)}</p>` : ""}</div>`).join("")}
  </section>` : ""}

  <footer class="rp-sign">
    <div><span></span>ผู้จัดทำรายงาน</div>
    <div><span></span>หัวหน้ากลุ่มงานเภสัชกรรม</div>
  </footer>`;
}

/** เปิดรายงาน — opts: { stats, range, filters, partial, demo, by } */
export function openReport(opts) {
  closeReport();
  prevFocus = document.activeElement;
  view = document.createElement("div");
  view.id = "reportView";
  view.setAttribute("role", "dialog");
  view.setAttribute("aria-modal", "true");
  view.setAttribute("aria-label", "รายงานพร้อมพิมพ์");
  view.innerHTML = `
    <div class="rp-bar no-print">
      <b class="mr-auto">${ico("file")} รายงานพร้อมพิมพ์ <span class="font-normal text-slate-500 hidden sm:inline">— ขนาด A4 • เลือก “บันทึกเป็น PDF” ในหน้าต่างพิมพ์เพื่อได้ไฟล์ PDF</span></b>
      <button type="button" class="btn btn-ghost btn-sm" data-rp="copy">${ico("copy")} คัดลอกข้อความ</button>
      <button type="button" class="btn btn-primary btn-sm" data-rp="print">${ico("printer")} พิมพ์ / บันทึก PDF</button>
      <button type="button" class="btn btn-ghost btn-sm" data-rp="close" title="ปิดรายงาน"><span aria-hidden="true">${ico("x")}</span> ปิด</button>
    </div>
    <article class="rp-sheet">${reportHtml(opts)}</article>`;
  document.body.appendChild(view);
  document.body.classList.add("report-open");
  view.addEventListener("click", (e) => {
    const b = e.target.closest("[data-rp]");
    if (!b) return;
    if (b.dataset.rp === "print") window.print();
    else if (b.dataset.rp === "close") closeReport();
    else if (b.dataset.rp === "copy") {
      const s = opts.stats;
      const text = [
        `รายงานผลการบริบาลทางเภสัชกรรมผู้ป่วยใน — ${opts.range.label} (${formatServiceDate(opts.range.start)} – ${formatServiceDate(opts.range.end)})`,
        `• บันทึก ${s.total} ครั้ง ผู้ป่วย ${s.anCount} AN • ยอมรับ ${s.acceptRate === null ? "–" : s.acceptRate.toFixed(1) + "%"} • ป้องกันอันตรายรุนแรง ${s.sev3} ครั้ง`,
        ...roleLines(s.roles),
        ...indicatorSummaryLines(s.ind),
        ...(opts.compare?.lines ?? []),
      ].join("\n");
      copyTextWithFeedback(text, b, toast, "คัดลอกข้อความรายงานแล้ว");
    }
  });
  document.addEventListener("keydown", onKey, true);
  inerted = [...document.body.children].filter((e) => e !== view && e.id !== "toastContainer" && !e.inert && e.tagName !== "SCRIPT");
  inerted.forEach((e) => { e.inert = true; });
  releaseBack = pushBackLayer(closeReport);
  view.querySelector('[data-rp="print"]').focus();
}
export function closeReport() {
  if (!view) return;
  document.removeEventListener("keydown", onKey, true);
  releaseBack?.();
  releaseBack = null;
  view.remove();
  view = null;
  inerted.forEach((e) => { e.inert = false; });
  inerted = [];
  document.body.classList.remove("report-open");
  prevFocus?.focus?.();
  prevFocus = null;
}
