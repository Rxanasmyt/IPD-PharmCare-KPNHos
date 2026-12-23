/* =====================================================================
 * js/adr-form.js — หน้าต่าง "แบบประเมินแพ้ยา" (โหลดเมื่อเปิดใช้เท่านั้น)
 *   ยาที่ได้รับ · อาการ · ไทม์ไลน์ · สาเหตุอื่น · Naranjo อัตโนมัติ · WHO-UMC · เกณฑ์รุนแรง · การป้องกันได้ · ยาที่ควรเลี่ยง/ใช้แทน
 *   ค่าที่ระบบเติม/เสนอแสดงต่างจากที่เภสัชกรเลือกเอง และแก้ทับได้ทุกช่อง
 * ===================================================================== */
import { openModal, toast, confirmDialog } from "./ui.js";
import { copyTextWithFeedback, toHosxpText, formatServiceDate, escapeHtml as h, str, arr } from "./utils.js";
import { NARANJO_QUESTIONS, NARANJO_ANSWERS, naranjoScore, naranjoLevel, DRP_DETAIL_FORMS } from "./constants.js";
import { ALTCAUSE, CRIT, PREVQ, SXPRESET, ADVRULES, TRIGGERS } from "./adr-knowledge.js";
import { adrSheet, showSheets, openPrintForms } from "./print-form.js";
import {
  ADR_SEV, CRIT_NAME, parseDT, fmtDT, latency, cleanAssess, refAdvice, autoNaranjo, naranjoAnswers, whoUmc, critAuto, critFlags, preventability,
  assessIssues, timelineHtml, asciiTimeline, ADR_RX, SERIOUS, HPVC, seriousAuto, hpvcOf, rxLabel,
} from "./adr-assess.js";
import { ico } from "./icons.js";

const ADR_FIELD = (id) => DRP_DETAIL_FORMS.ADR.fields.find((f) => f.id === id).options;
const HPVC_ACT = "รายงาน ADR (HPVC)";
const PTS = (n) => (n > 0 ? `+${n}` : String(n));
const WHO_TONE = { certain: "bad", probable: "bad", possible: "warn", cond: "warn", unlikely: "mute", unclass: "mute" };
const LAB_NAMES = ["Eosinophil", "ALT", "AST", "SCr", "eGFR", "WBC", "Plt"];

/** รวมค่าที่บันทึกไว้ + ค่าที่อ่านได้อัตโนมัติ (เติมเฉพาะช่องว่าง) → { data, filled: Set<"drugs.0.start"> } */
export function mergeAuto(saved, auto) {
  const base = cleanAssess(saved) ?? {};
  const data = {
    drugs: arr(base.drugs).map((d) => ({ name: "", dose: "", start: "", stop: "", suspect: false, ...d })),
    events: arr(base.events).map((e) => ({ desc: "", onset: "", better: "", sev: "", ...e })),
    labs: arr(base.labs).map((l) => ({ name: "", date: "", value: "", ...l })),
    alt: [...arr(base.alt)], altNote: base.altNote ?? "", hx: base.hx ?? "", crit: structuredClone(base.crit ?? {}), prev: [...arr(base.prev)],
    rx: base.rx ?? "", serious: [...arr(base.serious)], trig: [...arr(base.trig)], hpvc: base.hpvc ?? "", hpvcDate: base.hpvcDate ?? "", note: base.note ?? "",
  };
  const filled = new Set(), low = (s) => str(s).trim().toLowerCase();
  const put = (list, i, o, src, keys) => { for (const k of keys) if (!str(o[k]).trim() && str(src[k]).trim()) { o[k] = src[k]; filled.add(`${list}.${i}.${k}`); } };
  const had = data.drugs.length > 0;
  for (const d of arr(auto?.drugs)) {
    let i = data.drugs.findIndex((x) => low(x.name) === low(d.name));
    if (i < 0) {
      if (had && !d.suspect && !d.start) continue; // แบบที่บันทึกแล้ว ไม่เพิ่มยาร่วมที่ผู้ใช้อาจลบไปเอง
      i = data.drugs.push({ name: "", dose: "", start: "", stop: "", suspect: !!d.suspect }) - 1;
    }
    put("drugs", i, data.drugs[i], d, ["name", "dose", "start", "stop"]);
  }
  arr(auto?.events).forEach((e, n) => {
    if (!data.events[n]) { if (arr(base.events).length) return; data.events.push({ desc: "", onset: "", better: "", sev: "" }); }
    put("events", n, data.events[n], e, ["desc", "onset", "better", "sev"]);
  });
  if (!arr(base.labs).length) for (const l of arr(auto?.labs)) { const i = data.labs.push({ name: "", date: "", value: "" }) - 1; put("labs", i, data.labs[i], l, ["name", "date", "value"]); }
  if (!data.hx && auto?.hx) { data.hx = auto.hx; filled.add("hx"); }
  if (!data.drugs.length) data.drugs.push({ name: "", dose: "", start: "", stop: "", suspect: true });
  if (!data.events.length) data.events.push({ desc: "", onset: "", better: "", sev: "" });
  return { data, filled };
}

/** ข้อความแบบเต็มสำหรับวางใน HOSxP */
export function assessNote(a, naranjo, { an = "", date = "", reviewer = "", extra = {} } = {}) {
  const x = cleanAssess(a) ?? {}, L = [], sus = arr(x.drugs).filter((d) => d.suspect), con = arr(x.drugs).filter((d) => !d.suspect);
  const { score, answered } = naranjoScore(naranjo), who = whoUmc(x, naranjo), yn = (n) => ({ Y: "ใช่ (positive)", N: "ไม่ใช่ (negative)" }[naranjo[n - 1]] ?? "ไม่ทราบ/ไม่ได้ทำ");
  L.push(`แบบประเมินอาการไม่พึงประสงค์จากยา${an ? ` AN ${an}` : ""}${date ? ` วันที่ ${formatServiceDate(date)}` : ""}`);
  const dl = (d) => `- ${d.name}${d.dose ? ` ${d.dose}` : ""}${d.start ? ` เริ่ม ${fmtDT(d.start)}` : ""}${d.stop ? ` หยุด ${fmtDT(d.stop)}` : d.start ? " (ยังใช้อยู่)" : ""}`;
  if (sus.length) L.push("ยาที่สงสัย:", ...sus.map(dl));
  if (con.length) L.push("ยาที่ใช้ร่วม:", ...con.map(dl));
  if (arr(x.events).length) L.push("อาการที่พบ:", ...x.events.map((e) => { const l = sus.map((d) => latency(d, e)).find((y) => y && !y.neg); return `- ${e.desc ?? "อาการ"}${e.sev ? ` (${e.sev})` : ""}${e.onset ? ` เริ่ม ${fmtDT(e.onset)}` : ""}${l ? ` (${l.txt})` : ""}${e.better ? ` ดีขึ้น ${fmtDT(e.better)}` : ""}`; }));
  if (arr(x.labs).length) L.push(`ผลแล็บ: ${x.labs.map((l) => `${l.name} ${l.value}${l.date ? ` (${fmtDT(l.date)})` : ""}`).join(", ")}`);
  if (x.hx) L.push(`ประวัติแพ้ยา: ${x.hx}`);
  const tl = asciiTimeline(x, date);
  if (tl.length) L.push("", "ไทม์ไลน์:", ...tl, "");
  if (arr(x.alt).length) L.push(`สาเหตุอื่นที่พิจารณา: ${x.alt.map((id) => ALTCAUSE.find((c) => c.id === id)?.label).join(", ")}${x.altNote ? ` - ${x.altNote}` : ""}`);
  L.push(`หยุดยาแล้วดีขึ้น (dechallenge): ${yn(3)}`, `ให้ยาซ้ำแล้วเกิดอีก (rechallenge): ${yn(4)}`);
  if (answered === NARANJO_QUESTIONS.length) { const lv = naranjoLevel(score); L.push(`Naranjo score: ${score} คะแนน = ${lv.th} (${lv.en})`); }
  L.push(`WHO-UMC: ${who.en} (${who.th})`);
  const fl = critFlags(x.crit).filter((f) => f.hits);
  if (fl.length) L.push(`เกณฑ์คัดกรองรุนแรง: ${fl.map((f) => `${f.name} ${f.hits}/${f.total} ข้อ${f.met ? " (เข้าเกณฑ์)" : ""}`).join(", ")}`);
  const pv = preventability(x.prev);
  if (pv.k !== "pending") L.push(`การป้องกันได้ (Schumock-Thornton): ${pv.th} (${pv.en})`);
  if (x.rx) L.push(`ชนิดปฏิกิริยา: ${rxLabel(x)}`);
  if (arr(x.serious).length) L.push(`Serious ADR: ${x.serious.map((i) => SERIOUS[i]).join(", ")}`);
  if (arr(x.trig).length) L.push(`Trigger ที่พบ: ${x.trig.map((id) => TRIGGERS.find((t) => t.id === id)?.t).join(", ")}`);
  if (arr(extra.actions).length) L.push(`การดำเนินการ: ${extra.actions.join(", ")}`);
  if (extra.alternative) L.push(`ยาที่แนะนำให้ใช้แทน: ${extra.alternative}`);
  if (extra.outcome) L.push(`ผลของ ADR: ${extra.outcome}`);
  const hv = hpvcOf(x);
  if (hv.k) L.push(`รายงาน HPVC: ${HPVC.find((h2) => h2.k === hv.k).label}${x.hpvcDate ? ` ${fmtDT(x.hpvcDate)}` : ""}`);
  for (const r of refAdvice(x, ADVRULES)) L.push(`ข้อแนะนำ ${r.drug} (${r.cls}):`, `- ควรเลี่ยง: ${r.avoid}`, `- ทางเลือก: ${r.use}`);
  if (x.note) L.push(`สรุปของเภสัชกร: ${x.note}`);
  if (reviewer) L.push(`ผู้ประเมิน: ${reviewer}`);
  return toHosxpText(L.join("\n"));
}

/**
 * @param {{ saved?: object, auto?: object, naranjo?: string[], date: string, an?: string, reviewer?: string, listId?: string,
 *   onApply: (r: {assess: object|null, naranjo: string[], reaction: string, onset: string, seriousness: string, stopped: boolean, better: boolean, extra: {actions: string[], alternative: string, outcome: string}}) => void,
 *   extra?: {actions?: string[], alternative?: string, outcome?: string}, pt?: object (ข้อมูลหัวกระดาษ) }} o
 */
export function openAdrForm({ saved, auto, naranjo = [], date, an = "", reviewer = "", listId = "", extra: ex0 = {}, pt = {}, onApply }) {
  let { data: a, filled } = mergeAuto(saved, auto);
  const critOff = new Set();                       // ข้อที่ระบบเสนอแต่ผู้ใช้เอาออก
  const ex = { actions: [...arr(ex0.actions)], alternative: str(ex0.alternative), outcome: str(ex0.outcome) };
  if (!a.hpvc && ex.actions.includes(HPVC_ACT)) a.hpvc = "sent"; // เลือกไว้แล้วในฟอร์มหลัก
  else if (a.hpvc === "sent" && !ex.actions.includes(HPVC_ACT)) ex.actions.push(HPVC_ACT);
  const paper = { ...pt, an, date };
  let ca = critAuto(a);
  if (cleanAssess(saved)) for (const k of Object.keys(CRIT_NAME)) for (const i of ca[k]) if (!arr(saved.crit?.[k]).includes(i)) critOff.add(`${k}.${i}`);
  // คำตอบเดิมที่ตรงกับที่ระบบเสนอ = ให้ปรับตามข้อมูล · ต่างกัน = เภสัชกรเลือกเอง
  const manual = (() => { const au = autoNaranjo(a, ADVRULES); return Array.from({ length: 10 }, (_, i) => (arr(naranjo)[i] && arr(naranjo)[i] !== au[i + 1]?.v ? naranjo[i] : "")); })();
  const crit = () => Object.fromEntries(Object.keys(CRIT_NAME).map((k) => [k, [...new Set([...arr(a.crit[k]), ...ca[k]])].filter((i) => !critOff.has(`${k}.${i}`))]));
  const auNow = () => autoNaranjo(a, ADVRULES);
  const prevAuto = (ans) => (ans[8] === "Y" ? { 4: "Y" } : {});
  // Serious: ที่เลือกเอง + ที่ระบบเสนอจากเกณฑ์คัดกรอง (เอาออกได้)
  const serOff = new Set(cleanAssess(saved) ? Object.keys(seriousAuto(crit())).map(Number).filter((i) => !arr(saved.serious).includes(i)) : []);
  const serious = (c) => [...new Set([...a.serious, ...Object.keys(seriousAuto(c)).map(Number)])].filter((i) => !serOff.has(i));
  const result = () => { const ans = naranjoAnswers(auNow(), manual), c = crit(); return { ...a, crit: c, serious: serious(c), prev: preventability(a.prev, prevAuto(ans)).ans, _ans: ans }; };

  const wrap = document.createElement("div");
  wrap.className = "adrf";
  wrap.dataset.view = "fill";
  // จอกว้าง: ใบประเมิน A4 อยู่ข้างฟอร์มและเปลี่ยนตามที่กรอก · มือถือ: สลับแท็บ
  wrap.innerHTML = `<div class="adrf-tabs" role="group" aria-label="มุมมอง"><button type="button" data-view="fill" aria-pressed="true">กรอกข้อมูล</button><button type="button" data-view="sheet" aria-pressed="false">ใบประเมิน A4</button></div>
    <aside class="adrf-paper" aria-label="ใบประเมิน A4"><div class="adrf-paper-in"></div></aside><div class="adrf-form"></div>`;
  const form = wrap.querySelector(".adrf-form"), paperEl = wrap.querySelector(".adrf-paper-in");
  const foot = document.createElement("div");
  foot.className = "adrf-foot";
  const cls = (p) => (filled.has(p) ? " is-prefill" : "");
  const dt = (path, label, v) => { const p = parseDT(v); return `<div class="adrf-dt"><label class="field-label">${label}<input type="date" class="field${cls(path)}" data-p="${path}" data-part="d" value="${p ? v.slice(0, 10) : ""}" max="9999-12-31" /></label><label class="field-label">เวลา <span class="font-normal text-slate-400">ถ้าทราบ</span><input type="time" class="field" data-p="${path}" data-part="t" value="${p?.timed ? v.slice(11) : ""}" /></label></div>`; };
  const txt = (path, label, v, ph, extra = "") => `<label class="field-label">${label}<input type="text" class="field${cls(path)}" data-p="${path}" value="${h(v)}" placeholder="${h(ph)}" autocomplete="off" ${extra} /></label>`;
  const chip = (attr, label, on, extra = "") => `<button type="button" class="chip chip-sm${extra}" ${attr} aria-pressed="${!!on}">${h(label)}</button>`;

  const drugHtml = (d, i) => `<li class="adrf-item ${d.suspect ? "is-suspect" : "is-other"}" data-drug="${i}">
      <div class="adrf-item-head"><span class="seg" role="group" aria-label="บทบาทของยา">
        <button type="button" class="seg-btn" data-role="1" data-i="${i}" aria-pressed="${d.suspect}">ยาที่สงสัย</button><button type="button" class="seg-btn" data-role="0" data-i="${i}" aria-pressed="${!d.suspect}">ใช้ร่วม</button></span>
        <button type="button" class="btn btn-ghost btn-icon btn-sm" data-del="drugs" data-i="${i}" aria-label="ลบยา ${h(d.name)}">${ico("x")}</button></div>
      <div class="adrf-2">${txt(`drugs.${i}.name`, "ชื่อยา", d.name, "เช่น Ceftriaxone", `maxlength="120"${listId ? ` list="${h(listId)}"` : ""}`)}${txt(`drugs.${i}.dose`, "ขนาด/วิธีใช้", d.dose, "เช่น 2 g IV OD", 'maxlength="80"')}</div>
      <div class="adrf-2">${dt(`drugs.${i}.start`, "เริ่มยา", d.start)}${dt(`drugs.${i}.stop`, "หยุดยา (เว้นว่าง = ยังใช้อยู่)", d.stop)}</div></li>`;
  const eventHtml = (e, i) => `<li class="adrf-item is-event">
      <div class="adrf-item-head"><b>อาการ${a.events.length > 1 ? ` ${i + 1}` : ""}</b>${a.events.length > 1 ? `<button type="button" class="btn btn-ghost btn-icon btn-sm" data-del="events" data-i="${i}" aria-label="ลบอาการ">${ico("x")}</button>` : ""}</div>
      ${txt(`events.${i}.desc`, "อาการที่พบ", e.desc, "เช่น ผื่นลมพิษทั่วตัว", 'maxlength="160"')}
      <details class="adrf-more"><summary>เลือกอาการที่พบบ่อย</summary><div class="adrf-chips">${SXPRESET.map((s) => `<button type="button" class="snippet-chip" data-sx="${h(s)}" data-i="${i}">${h(s)}</button>`).join("")}</div></details>
      <div class="adrf-2">${dt(`events.${i}.onset`, "เริ่มมีอาการ", e.onset)}${dt(`events.${i}.better`, "เริ่มดีขึ้น", e.better)}</div>
      <div><span class="field-label">ความรุนแรง</span><div class="adrf-chips">${ADR_SEV.map((s) => chip(`data-sev="${h(s)}" data-i="${i}"`, s, e.sev === s)).join("")}</div></div></li>`;
  const labHtml = (l, i) => `<li class="adrf-lab">${txt(`labs.${i}.name`, "ชื่อแล็บ", l.name, "ALT", `maxlength="40" list="adrfLabs"`)}${txt(`labs.${i}.value`, "ผล", l.value, "120 U/L", 'maxlength="40"')}<label class="field-label">วันที่<input type="date" class="field${cls(`labs.${i}.date`)}" data-p="labs.${i}.date" data-part="d" value="${h(l.date.slice(0, 10))}" /></label><button type="button" class="btn btn-ghost btn-icon btn-sm" data-del="labs" data-i="${i}" aria-label="ลบผลแล็บ">${ico("x")}</button></li>`;
  const sec = (n, title, hint, body) => `<section class="adrf-sec"><h3><span class="adrf-n">${n}</span>${title}${hint ? `<small>${hint}</small>` : ""}</h3>${body}</section>`;

  function draw() {
    form.innerHTML = `
      <div data-live="miss"></div>
      ${filled.size ? `<p class="adrf-auto">${ico("sparkles")} ระบบเติมให้ ${filled.size} ช่องจาก SOAP และข้อมูลในฟอร์ม (ช่องสีฟ้า) — โปรดตรวจกับเวชระเบียนก่อนใช้</p>` : ""}
      ${sec(1, "ยาที่ได้รับก่อนเกิดอาการ", "", `<ul class="adrf-list">${a.drugs.map(drugHtml).join("")}</ul><div class="adrf-chips"><button type="button" class="btn btn-ghost btn-sm" data-add="suspect">＋ ยาที่สงสัย</button><button type="button" class="btn btn-ghost btn-sm" data-add="other">＋ ยาที่ใช้ร่วม</button></div>`)}
      ${sec(2, "อาการที่เกิด", "", `<ul class="adrf-list">${a.events.map(eventHtml).join("")}</ul><button type="button" class="btn btn-ghost btn-sm" data-add="event">＋ เพิ่มอาการ</button>`)}
      <section class="adrf-sec is-timeline"><h3><span class="adrf-n">${ico("clock")}</span>ไทม์ไลน์การได้รับยา<small>วาดใหม่ทันทีเมื่อแก้วันที่</small></h3><div data-live="tl"></div></section>
      ${sec(3, "ผลแล็บที่เกี่ยวข้อง", "ไม่บังคับ", `<ul class="adrf-list">${a.labs.map(labHtml).join("")}</ul><button type="button" class="btn btn-ghost btn-sm" data-add="lab">＋ เพิ่มผลแล็บ</button><datalist id="adrfLabs">${LAB_NAMES.map((x) => `<option value="${x}"></option>`).join("")}</datalist>`)}
      ${sec(4, "สาเหตุอื่น และประวัติแพ้ยา", "มีผลต่อคะแนน", `<div class="adrf-chips" role="group" aria-label="สาเหตุอื่น">${ALTCAUSE.map((c) => chip(`data-alt="${c.id}"`, c.label, a.alt.includes(c.id))).join("")}</div>
        <div class="adrf-2">${txt("altNote", "รายละเอียดสาเหตุอื่น", a.altNote, "เช่น ไข้ออกผื่น", 'maxlength="200"')}${txt("hx", "ประวัติแพ้ยา", a.hx, "เช่น ปฏิเสธ / Amoxicillin (ผื่น)", 'maxlength="200"')}</div>`)}
      ${sec(5, "Naranjo", "ระบบตอบให้จากข้อมูลด้านบน — แตะเพื่อเปลี่ยน แตะซ้ำเพื่อกลับไปใช้คำตอบของระบบ", '<button type="button" class="snippet-chip" data-njrest>ข้อที่เหลือ = ไม่ทราบ</button><ol class="adrf-nj" data-live="nj"></ol>')}
      ${sec(6, "คัดกรองปฏิกิริยารุนแรง", "", '<div data-live="crit"></div>')}
      <section class="adrf-sec"><details data-keep="prev"><summary><h3><span class="adrf-n">7</span>การป้องกันได้ (Schumock–Thornton)<small data-live="prevsum"></small></h3></summary><button type="button" class="snippet-chip" data-prevrest>ข้อที่เหลือ = ไม่ใช่</button><ol class="adrf-nj" data-live="prev"></ol></details></section>
      ${sec(8, "ยาที่ควรเลี่ยง และยาที่ใช้แทนได้", "ข้อมูลอ้างอิง — ไม่ใช่คำสั่งใช้ยา", '<div data-live="adv"></div>')}
      ${sec(9, "ชนิด ความร้ายแรง และการรายงาน", "", `<div><span class="field-label">ชนิดปฏิกิริยา</span><div class="adrf-chips">${ADR_RX.map((x) => chip(`data-rx="${x.k}"`, x.label, a.rx === x.k)).join("")}</div></div>
        <div><span class="field-label">เกณฑ์ Serious ADR (เลือกได้หลายข้อ)</span><div data-live="ser"></div></div>
        <div data-live="hpvc"></div>
        <details class="adrf-more" data-keep="trig"${a.trig.length ? " open" : ""}><summary>Trigger ที่พบ (ค้นหา ADR เชิงรุก)</summary><div class="adrf-chips">${TRIGGERS.map((t) => chip(`data-trig="${t.id}" title="${h(t.hint)}"`, t.t, a.trig.includes(t.id))).join("")}</div></details>`)}
      ${sec(10, "การจัดการ และสรุป", "ใส่กลับในฟอร์มบันทึกให้ด้วย", `<div class="adrf-chips" role="group" aria-label="การดำเนินการ">${ADR_FIELD("actions").map((x) => chip(`data-act1="${h(x)}"`, x, ex.actions.includes(x))).join("")}</div>
        <div><span class="field-label">ผลของ ADR</span><div class="adrf-chips">${ADR_FIELD("adrOutcome").map((x) => chip(`data-out="${h(x)}"`, x, ex.outcome === x)).join("")}</div></div>
        <label class="field-label">ยาที่แนะนำให้ใช้แทน<input type="text" class="field" data-ex="alternative" value="${h(ex.alternative)}" maxlength="120" autocomplete="off" placeholder="เช่น Clindamycin"${listId ? ` list="${h(listId)}"` : ""} /></label>
        <label class="field-label">สรุปของเภสัชกร / สิ่งที่ต้องเฝ้าระวังต่อ<textarea class="field" rows="2" data-p="note" maxlength="400" placeholder="ข้อความนี้พิมพ์ในใบประเมินและใบแจ้งทีม">${h(a.note)}</textarea></label>`)}`;
    live();
  }
  /** ช่องที่ยังขาดสำหรับใช้เป็นหลักฐาน → [ข้อความ, ช่องที่ต้องไปกรอก] */
  function missing(r, answered) {
    const sus = r.drugs.filter((d) => d.suspect && str(d.name).trim()), ev = r.events.filter((e) => str(e.desc).trim()), L = [], si = a.drugs.findIndex((d) => d.suspect), p = (k) => `[data-p="${k}"]`;
    if (!sus.length) L.push(["ยาที่สงสัย", p(`drugs.${Math.max(si, 0)}.name`)]);
    else a.drugs.forEach((d, i) => { if (d.suspect && str(d.name).trim() && !d.start) L.push([`วันเริ่มยา ${d.name}`, p(`drugs.${i}.start`)]); });
    if (!ev.length) L.push(["อาการที่พบ", p("events.0.desc")]);
    else if (!ev.some((e) => e.onset)) L.push(["วันที่เริ่มมีอาการ", p("events.0.onset")]);
    if (ev.length && !ev.some((e) => e.sev)) L.push(["ความรุนแรง", "[data-sev]"]);
    if (!str(r.hx).trim()) L.push(["ประวัติแพ้ยา", p("hx")]);
    if (!r.alt.length) L.push(["สาเหตุอื่นที่พิจารณา", "[data-alt]"]);
    if (answered < 10) L.push([`Naranjo ตอบแล้ว ${answered}/10 ข้อ`, '[data-live="nj"] .is-blank .seg-btn']);
    if (!r.rx) L.push(["ชนิดปฏิกิริยา", "[data-rx]"]);
    if (!ex.actions.length) L.push(["การดำเนินการ", "[data-act1]"]);
    if (!ex.outcome) L.push(["ผลของ ADR", "[data-out]"]);
    return L;
  }
  /** สถานะ HPVC กับปุ่ม “รายงาน ADR (HPVC)” ต้องตรงกันเสมอ */
  function syncHpvcAct() {
    ex.actions = ADR_FIELD("actions").filter((x) => (x === HPVC_ACT ? a.hpvc === "sent" : ex.actions.includes(x)));
    wrap.querySelector(`[data-act1="${HPVC_ACT}"]`)?.setAttribute("aria-pressed", String(a.hpvc === "sent"));
  }
  const paperOn = () => paperEl.clientWidth > 0;
  function drawPaper(r = result()) { if (paperOn()) showSheets(paperEl, adrSheet({ a: r, ans: r._ans, extra: ex, pt: paper, reviewer })); }
  const set = (k, html) => { const n = wrap.querySelector(`[data-live="${k}"]`); if (n && n._h !== html) { n.innerHTML = html; n._h = html; } };
  function live() {
    ca = critAuto(a);
    const au = auNow(), r = result(), ans = r._ans, { score, answered } = naranjoScore(ans), lv = naranjoLevel(score), who = whoUmc(a, ans);
    const bad = assessIssues(a, date), tl = timelineHtml(a, date);
    set("tl", `${bad.length ? `<ul class="adrf-bad">${bad.map((x) => `<li>${ico("alert")} ${h(x)}</li>`).join("")}</ul>` : ""}${tl || '<p class="adrf-empty">ใส่วันเริ่มยาหรือวันที่เกิดอาการ แล้วไทม์ไลน์จะขึ้นที่นี่</p>'}`);
    set("nj", NARANJO_QUESTIONS.map((q, i) => {
      const u = au[i + 1], mine = !!manual[i];
      return `<li class="${mine ? "is-mine" : ans[i] ? "is-auto" : "is-blank"}"><div><p><b>${i + 1}.</b> ${h(q.q)}</p><p class="adrf-why">${mine ? `<i>เลือกเอง</i>${u?.v && u.v !== manual[i] ? ` ระบบเสนอ “${NARANJO_ANSWERS.find((x) => x.value === u.v).label}”: ${h(u.why)}` : ""}` : u ? `<i>${u.v ? "อัตโนมัติ" : "รอคำตอบ"}</i> ${h(u.why)}` : "<i>รอคำตอบ</i>"}</p></div>
        <span class="seg naranjo-seg" role="group" aria-label="ข้อ ${i + 1}">${NARANJO_ANSWERS.map((o, j) => `<button type="button" class="seg-btn" data-nj="${i}" data-v="${o.value}" aria-pressed="${ans[i] === o.value}">${o.label} <small>${PTS(q.s[j])}</small></button>`).join("")}</span></li>`;
    }).join(""));
    const fl = critFlags(r.crit);
    const open = new Set([...wrap.querySelectorAll('[data-live="crit"] details[open]')].map((d) => d.dataset.k));
    set("crit", fl.map((f) => `<details class="adrf-crit${f.met ? " is-met" : ""}" data-k="${f.k}"${open.has(f.k) || f.met ? " open" : ""}><summary><b>${f.met ? `${ico("siren")} ` : ""}${f.name}</b><span>${f.hits}/${f.total} ข้อ${f.met ? " — เข้าเกณฑ์คัดกรอง" : ""}</span></summary>
      <div class="adrf-checks">${CRIT[f.k].items.map((t, i) => { const on = r.crit[f.k].includes(i); return `<button type="button" class="adrf-check" data-crit="${f.k}" data-ci="${i}" role="checkbox" aria-checked="${on}"><span>${on ? "☑" : "☐"}</span>${h(t)}${on && ca[f.k].includes(i) && !arr(a.crit[f.k]).includes(i) ? "<i>จากข้อมูล</i>" : ""}</button>`; }).join("")}</div>
      ${f.met ? `<p class="adrf-hint">${h(CRIT[f.k].hint)}</p>` : ""}</details>`).join(""));
    const pv = preventability(a.prev, prevAuto(ans));
    set("prevsum", h(`${pv.th}${pv.en ? ` (${pv.en})` : ""}`));
    set("prev", PREVQ.map((q, i) => `<li><div><p><b>${i + 1}.</b> ${h(q.q)}</p></div><span class="seg naranjo-seg" role="group" aria-label="ข้อ ${i + 1}">${[["Y", "ใช่"], ["N", "ไม่ใช่"]].map(([v, t]) => `<button type="button" class="seg-btn" data-prev="${i}" data-v="${v}" aria-pressed="${pv.ans[i] === v}">${t}</button>`).join("")}</span></li>`).join(""));
    const adv = refAdvice(a, ADVRULES);
    set("adv", adv.length ? adv.map((r2) => `<article class="adrf-adv"><h4>${h(r2.drug)} <small>${h(r2.cls)}</small></h4><p class="is-avoid"><b>ควรเลี่ยง</b> ${h(r2.avoid)}</p><p class="is-use"><b>ทางเลือก</b> ${h(r2.use)}</p><p><b>กลไก</b> ${h(r2.struct)}</p><p class="adrf-cite">อ้างอิง: ${h(r2.cite)}</p></article>`).join("") : '<p class="adrf-empty">ยังไม่มีข้อมูลกลุ่มยานี้ในฐานความรู้ — ค้นเอกสารอ้างอิงเพิ่มเติม</p>');
    const sa = seriousAuto(r.crit);
    set("ser", `<div class="adrf-chips">${SERIOUS.map((x, i) => chip(`data-ser="${i}"`, `${x}${sa[i] && r.serious.includes(i) && !a.serious.includes(i) ? ` (${sa[i]})` : ""}`, r.serious.includes(i))).join("")}</div>`);
    const hv = hpvcOf(r);
    const hd = wrap.querySelector('[data-p="hpvcDate"]');
    if (!(hd && document.activeElement === hd)) set("hpvc", `<span class="field-label">รายงาน HPVC${hv.auto ? ' <small class="adrf-why">เสนอให้: Type B หรือ Serious ADR ควรรายงาน</small>' : ""}</span><div class="adrf-chips">${HPVC.map((x) => chip(`data-hpvc="${x.k}"`, x.label, hv.k === x.k)).join("")}</div>${a.hpvc === "sent" ? `<label class="field-label adrf-date1">วันที่รายงาน<input type="date" class="field" data-p="hpvcDate" data-part="d" value="${h(a.hpvcDate.slice(0, 10))}" max="9999-12-31" /></label>` : ""}`);
    const ms = missing(r, answered);
    set("miss", ms.length ? `<div class="adrf-miss"><b>ยังกรอกไม่ครบ ${ms.length} รายการ</b><div class="adrf-chips">${ms.map(([t, q]) => `<button type="button" class="snippet-chip" data-goto="${h(q)}">${h(t)}</button>`).join("")}</div></div>` : '<p class="adrf-full">✓ ข้อมูลครบ พร้อมพิมพ์และบันทึก</p>');
    drawPaper(r);
    const sum = foot.querySelector(".adrf-sum");
    const html = `<span class="naranjo-score tone-${lv.tone}"><b class="tabular-nums">${score}</b> คะแนน</span><span><b>${lv.th}</b> <small>Naranjo · ตอบ ${answered}/10</small></span><span class="adrf-who is-${WHO_TONE[who.k]}" title="${h(who.why)}">WHO-UMC <b>${h(who.en)}</b></span>`;
    if (sum._h !== html) { sum.innerHTML = html; sum._h = html; }
  }

  foot.innerHTML = `<div class="adrf-sum" aria-live="polite"></div><div class="adrf-act"><button type="button" class="btn btn-ghost btn-sm" data-x="copy" aria-label="คัดลอกลง HOSxP">${ico("copy")} <span class="adrf-wide">คัดลอกลง </span>HOSxP</button><button type="button" class="btn btn-ghost btn-sm" data-x="print">${ico("printer")} พิมพ์</button><button type="button" class="btn btn-primary" data-x="apply">✓ ใช้ผลประเมิน</button></div>`;
  const ro = new ResizeObserver(() => drawPaper());
  let dirty = !!filled.size, applied = false;
  const m = openModal({
    title: "แบบประเมินแพ้ยา / ADR", subtitle: `${an ? `AN ${an} · ` : ""}เติมให้อัตโนมัติ เภสัชกรเป็นผู้ยืนยันทุกข้อ`, body: wrap, footer: foot, size: "wide xwide",
    onClose: () => { ro.disconnect(); clearTimeout(live.t); },
    beforeClose: () => applied || !dirty || confirmDialog({ title: "ปิดโดยไม่ใช้ผลประเมิน?", message: "ข้อมูลในแบบประเมินนี้ยังไม่ถูกนำไปใส่ในฟอร์ม", confirmText: "ปิดโดยไม่ใช้", cancelText: "กลับไปประเมินต่อ", danger: true }),
  });
  draw();
  ro.observe(paperEl);
  document.fonts?.ready.then(() => { if (!m.closed) { paperEl._fit = false; drawPaper(); } });

  const refocus = (sel) => wrap.querySelector(sel)?.focus({ preventScroll: true });
  wrap.addEventListener("input", (e) => {
    const x = e.target.closest("[data-ex]");
    if (x) { dirty = true; ex[x.dataset.ex] = x.value; clearTimeout(live.t); live.t = setTimeout(live, 180); return; }
    const t = e.target.closest("[data-p]");
    if (!t) return;
    dirty = true;
    const p = t.dataset.p.split(".");
    const o = p.length === 3 ? a[p[0]][Number(p[1])] : a, k = p[p.length - 1];
    if (t.dataset.part) {
      const d = wrap.querySelector(`[data-p="${t.dataset.p}"][data-part="d"]`)?.value ?? "", tm = wrap.querySelector(`[data-p="${t.dataset.p}"][data-part="t"]`)?.value ?? "";
      const v = d ? `${d}${tm ? `T${tm}` : ""}` : "";
      o[k] = parseDT(v) ? v : "";
    } else o[k] = t.value;
    filled.delete(t.dataset.p); t.classList.remove("is-prefill");
    clearTimeout(live.t); live.t = setTimeout(live, 180);
  });
  wrap.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset, i = Number(d.i);
    if (d.view) { wrap.dataset.view = d.view; wrap.querySelectorAll("[data-view]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.view === d.view))); wrap.parentElement.scrollTop = 0; drawPaper(); return; }
    if (d.goto) {
      const t = wrap.querySelector(d.goto);
      t?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      t?.focus({ preventScroll: true });
      return;
    }
    dirty = true;
    const touch = () => { filled = new Set(); }; // ลำดับแถวเปลี่ยน → เลิกอ้างตำแหน่งเดิม
    if (d.role !== undefined) { a.drugs[i].suspect = d.role === "1"; draw(); refocus(`[data-role="${d.role}"][data-i="${i}"]`); }
    else if (d.add) {
      if (d.add === "suspect" || d.add === "other") { if (a.drugs.length >= 12) return toast("ใส่ยาได้สูงสุด 12 รายการ", "warn"); a.drugs.push({ name: "", dose: "", start: "", stop: "", suspect: d.add === "suspect" }); draw(); refocus(`[data-p="drugs.${a.drugs.length - 1}.name"]`); }
      else if (d.add === "event") { if (a.events.length >= 6) return toast("ใส่อาการได้สูงสุด 6 รายการ", "warn"); a.events.push({ desc: "", onset: "", better: "", sev: "" }); draw(); refocus(`[data-p="events.${a.events.length - 1}.desc"]`); }
      else { if (a.labs.length >= 15) return toast("ใส่ผลแล็บได้สูงสุด 15 รายการ", "warn"); a.labs.push({ name: "", value: "", date: date || "" }); draw(); refocus(`[data-p="labs.${a.labs.length - 1}.name"]`); }
    } else if (d.del) {
      a[d.del].splice(i, 1); touch();
      if (d.del === "drugs" && !a.drugs.length) a.drugs.push({ name: "", dose: "", start: "", stop: "", suspect: true });
      draw();
    } else if (d.sx) {
      const o = a.events[i], cur = str(o.desc).split(/\s*,\s*/).filter(Boolean);
      o.desc = (cur.includes(d.sx) ? cur.filter((x) => x !== d.sx) : [...cur, d.sx]).join(", ").slice(0, 160);
      const inp = wrap.querySelector(`[data-p="events.${i}.desc"]`); inp.value = o.desc; inp.classList.remove("is-prefill"); filled.delete(`events.${i}.desc`); live();
    } else if (d.sev) { const o = a.events[i]; o.sev = o.sev === d.sev ? "" : d.sev; wrap.querySelectorAll(`[data-sev][data-i="${i}"]`).forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.sev === o.sev))); live(); }
    else if (d.alt) {
      a.alt = a.alt.includes(d.alt) ? a.alt.filter((x) => x !== d.alt) : d.alt === "none" ? ["none"] : [...a.alt.filter((x) => x !== "none"), d.alt];
      wrap.querySelectorAll("[data-alt]").forEach((x) => x.setAttribute("aria-pressed", String(a.alt.includes(x.dataset.alt)))); live();
    } else if (d.nj) { const n = Number(d.nj); manual[n] = manual[n] === d.v ? "" : d.v; live(); refocus(`[data-nj="${n}"][data-v="${d.v}"]`); }
    else if (d.crit) {
      const k = d.crit, n = Number(d.ci), id = `${k}.${n}`, on = b.getAttribute("aria-checked") === "true";
      a.crit[k] = arr(a.crit[k]).filter((x) => x !== n);
      if (on) critOff.add(id); else { critOff.delete(id); a.crit[k].push(n); }
      live(); refocus(`[data-crit="${k}"][data-ci="${n}"]`);
    } else if (d.rx) { a.rx = a.rx === d.rx ? "" : d.rx; wrap.querySelectorAll("[data-rx]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.rx === a.rx))); live(); }
    else if (d.ser) {
      const n = Number(d.ser), on = b.getAttribute("aria-pressed") === "true";
      a.serious = a.serious.filter((x) => x !== n);
      if (on) serOff.add(n); else { serOff.delete(n); a.serious.push(n); }
      live(); refocus(`[data-ser="${n}"]`);
    } else if (d.hpvc) { a.hpvc = a.hpvc === d.hpvc ? "" : d.hpvc; if (a.hpvc !== "sent") a.hpvcDate = ""; else a.hpvcDate ||= date || ""; syncHpvcAct(); live(); refocus(`[data-hpvc="${d.hpvc}"]`); }
    else if (d.trig) { a.trig = a.trig.includes(d.trig) ? a.trig.filter((x) => x !== d.trig) : [...a.trig, d.trig]; b.setAttribute("aria-pressed", String(a.trig.includes(d.trig))); live(); }
    else if (d.act1) { ex.actions = ADR_FIELD("actions").filter((x) => (x === d.act1 ? !ex.actions.includes(x) : ex.actions.includes(x))); b.setAttribute("aria-pressed", String(ex.actions.includes(d.act1)));
      if (d.act1 === HPVC_ACT) { a.hpvc = ex.actions.includes(HPVC_ACT) ? "sent" : ""; a.hpvcDate = a.hpvc ? a.hpvcDate || date || "" : ""; }
      live(); }
    else if (d.out) { ex.outcome = ex.outcome === d.out ? "" : d.out; wrap.querySelectorAll("[data-out]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.out === ex.outcome))); live(); }
    else if (d.njrest !== undefined) { result()._ans.forEach((v, n) => { if (!v) manual[n] = "U"; }); live(); }
    else if (d.prevrest !== undefined) { const cur = result().prev; a.prev = Array.from({ length: 7 }, (_, j) => arr(a.prev)[j] || cur[j] || "N"); live(); }
    else if (d.prev) { const n = Number(d.prev); const p = Array.from({ length: 7 }, (_, j) => arr(a.prev)[j] || ""); p[n] = p[n] === d.v ? "" : d.v; a.prev = p; live(); refocus(`[data-prev="${n}"][data-v="${d.v}"]`); }
  });
  foot.addEventListener("click", (e) => {
    const b = e.target.closest("[data-x]");
    if (!b) return;
    clearTimeout(live.t); live();
    const r = result(), ans = r._ans, clean = cleanAssess(r);
    if (b.dataset.x === "copy") { const n = naranjoScore(ans).answered; copyTextWithFeedback(assessNote(clean, ans, { an, date, reviewer, extra: ex }), b, toast, n < NARANJO_QUESTIONS.length ? `คัดลอกแล้ว แต่ยังไม่ใส่คะแนน Naranjo — ตอบแล้ว ${n}/${NARANJO_QUESTIONS.length} ข้อ` : "คัดลอกแบบประเมินแล้ว — นำไปวางใน HOSxP ได้เลย"); return; }
    if (b.dataset.x === "print") { openPrintForms({ adr: { a: clean, ans, extra: ex }, pt: paper, reviewer }); return; }
    if (!clean?.drugs?.some((d) => d.suspect)) { toast("ระบุยาที่สงสัยอย่างน้อย 1 รายการ", "warn"); refocus('[data-p="drugs.0.name"]'); return; }
    if (!clean.events?.some((x) => x.desc)) { toast("ระบุอาการที่พบ", "warn"); refocus('[data-p="events.0.desc"]'); return; }
    const sus = clean.drugs.filter((d) => d.suspect), ev = clean.events.find((x) => x.onset) ?? clean.events[0];
    const lat = sus.map((d) => latency(d, ev)).find((l) => l && !l.neg && l.short);
    const sevs = clean.events.map((x) => ADR_SEV.indexOf(x.sev)), top = Math.max(...sevs), on = parseDT(ev.onset);
    applied = true;
    m.close("apply");
    onApply({
      assess: clean, naranjo: ans, reaction: clean.events.map((x) => x.desc).filter(Boolean).join(", ").slice(0, 200), onset: lat?.short ?? "",
      seriousness: critFlags(clean.crit).some((f) => f.met) || arr(clean.serious).length ? ADR_SEV[2] : top >= 0 ? ADR_SEV[top] : "",
      stopped: sus.some((d) => { const s = parseDT(d.stop), n = parseDT(date); return s && on && s.day >= on.day && (!n || s.day <= n.day); }), better: clean.events.every((x) => x.better), extra: { ...ex, alternative: ex.alternative.trim() },
    });
  });
  return m;
}
