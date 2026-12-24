/* =====================================================================
 * js/today.js — แท็บ "งานวันนี้" สำหรับเดินวอร์ด / ส่งเวร
 *  - รวมเคส DRP ที่รอติดตามผล (Pending ทั้งหมด) + SOAP ที่ถึงกำหนดนัดติดตาม
 *  - จัดกลุ่มตามหอผู้ป่วย → AN พร้อมประวัติแพ้ยา/ADR ของผู้ป่วย
 *  - อัปเดตผล Pending แตะเดียว, เขียน SOAP ติดตาม, บันทึก DRP, คัดลอก/พิมพ์รายการส่งเวร
 *  - ข้อมูล realtime (pendingLogs, soapRecent, adrLogs)
 * ===================================================================== */

import { state, on, lock, unlock, lsGet, lsSet } from "./state.js";
import { escapeHtml, cleanDrpDetails, formatServiceDate, getTodayLocalDateString, copyTextWithFeedback, mapFirebaseError, adrAlerts, adrAlertText, outcomeMeta, str } from "./utils.js";
import { $, toast, emptyState, resolveReasonDialog } from "./ui.js";
import { swapList, stamp } from "./ui-motion.js";
import { subscribeSoapRecent, subscribeAdrLogs, subscribeWorkLogs, resolvePending, undoResolve, updateLog, latestOf } from "./data-service.js";
import { canQuickResolve, canEditLog, isActive } from "./auth-rbac.js";
import { isDue, moveFollowUp } from "./soap-notes.js";
import { hpvcOf } from "./adr-assess.js";
import { openTasks, TASK_ICON, TASK_EMOJI } from "./roles.js";
import { ico, emo } from "./icons.js";

let ctx = {};
let el = {};
const filters = { ward: "", kind: "" };
/* ---------- เดินวอร์ด: ทำเครื่องหมาย "เยี่ยมแล้ว" (เก็บในเครื่องนี้ แยกตามผู้ใช้ เริ่มใหม่ทุกวัน — ไม่ใช่ข้อมูลผู้ป่วยในระบบ) ---------- */
const ROUND = "wardrx_round_v1:";
const roundKey = () => `${ROUND}${state.user?.uid ?? "anon"}`;
function round() {
  try { const v = JSON.parse(lsGet(roundKey(), "null")); if (v?.d === getTodayLocalDateString() && v.m && typeof v.m === "object") return v; } catch { /* ค่าเสีย → เริ่มใหม่ */ }
  return { d: getTodayLocalDateString(), m: {} };
}
/** ลบรายการของวันก่อน ๆ ในเครื่อง (รวมของผู้ใช้อื่น — ไม่เก็บ AN ค้างไว้) */
function purgeRounds() {
  const today = getTodayLocalDateString();
  try {
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(ROUND)) continue;
      let d = "";
      try { d = JSON.parse(lsGet(k, "null"))?.d; } catch { /* ค่าเสีย */ }
      if (d !== today) lsSet(k, null);
    }
  } catch { /* เครื่องไม่ให้ใช้ที่เก็บข้อมูล */ }
}
const jobIds = (g) => [...g.pending.map((l) => l.id), ...(g.soap ? [`s:${g.soap.id}`] : []), ...g.tasks.map((t) => `${t.type}:${t.log.id}`)];
/** เยี่ยมแล้ว = ทำเครื่องหมายไว้ และไม่มีงานใหม่เพิ่มหลังจากนั้น */
const isSeen = (g, r) => Array.isArray(r.m[g.an]) && jobIds(g).every((id) => r.m[g.an].includes(id));
let shownDay = "";
/** ตัวเลขสรุป = ปุ่มกรอง: [รหัส, ไอคอน, ชื่อ, คลาส] */
const KINDS = [["", "👥", "ผู้ป่วย"], ["pending", "⏳", "DRP รอติดตาม"], ["soap", "📅", "SOAP ถึงกำหนด"], ["tech", "🫁", "ประเมินเทคนิคซ้ำ"], ["hpvc", "allergy", "รอรายงาน HPVC"], ["adr", "🚫", "มีประวัติแพ้ยา", "is-alert"]];
const kindLabel = () => KINDS.find(([k]) => k === filters.kind)?.[2] ?? "";
const hasKind = (x, k) => (k === "pending" ? x.pending.length > 0 : k === "soap" ? !!x.soap : k === "adr" ? x.alerts.length > 0 : x.tasks.some((t) => t.type === k));
const byKind = (g) => (filters.kind ? g.map((w) => ({ ...w, items: w.items.filter((x) => hasKind(x, filters.kind)) })).filter((w) => w.items.length) : g);

export function init(appCtx) {
  ctx = appCtx;
  const panel = document.getElementById("tab-today");
  panel.innerHTML = `
    <div class="print-only mb-2"><p class="text-lg font-bold">WardRx — รายการงานวันนี้ / ส่งเวร</p></div>
    <div class="page-head flex flex-wrap items-end justify-between gap-2 mb-3">
      <div class="page-head-txt">
        <h2 class="text-lg sm:text-xl font-extrabold tracking-tight">งานวันนี้ — เดินวอร์ด & ส่งเวร</h2>
        <p id="tdDate" class="text-sm text-slate-500 tabular-nums"></p>
      </div>
      <div class="flex flex-wrap gap-2 no-print">
        <button type="button" id="tdCopy" class="btn btn-primary btn-sm">${ico("copy")} คัดลอกรายการส่งเวร</button>
        <button type="button" id="tdPrint" class="btn btn-ghost btn-sm">${ico("printer")} พิมพ์</button>
      </div>
    </div>
    <div class="card card-pad mb-3 flex flex-wrap items-center gap-2 no-print">
      <label class="sr-only" for="tdWard">หอผู้ป่วย</label>
      <select id="tdWard" class="field sm:max-w-xs"></select>
      <div id="tdStats" class="td-stats"></div>
    </div>
    <div id="tdMine" class="td-mine no-print" hidden></div>
    <p id="tdOnly" class="td-only" role="status" hidden></p>
    <div id="tdBody" class="grid gap-4"></div>`;
  el = { date: $("#tdDate"), copy: $("#tdCopy"), print: $("#tdPrint"), ward: $("#tdWard"), stats: $("#tdStats"), only: $("#tdOnly"), mine: $("#tdMine"), body: $("#tdBody") };
  el.ward.addEventListener("change", () => { filters.ward = el.ward.value; render(); });
  el.copy.addEventListener("click", (e) => {
    const g = byKind(groups());
    if (!g.length) { toast("ไม่มีงานค้างให้คัดลอก", "info"); return; }
    copyTextWithFeedback(handoverText(g), e.currentTarget, toast, filters.kind ? `คัดลอกเฉพาะ “${kindLabel()}” แล้ว — แตะ “ดูทั้งหมด” ก่อนถ้าต้องการส่งเวรครบทุกงาน` : "คัดลอกรายการส่งเวรแล้ว");
  });
  el.print.addEventListener("click", () => window.print());
  [el.stats, el.only].forEach((box) => box.addEventListener("click", (e) => {
    const b = e.target.closest("[data-kind]");
    if (!b) return;
    filters.kind = filters.kind === b.dataset.kind ? "" : b.dataset.kind; // แตะซ้ำ = ยกเลิก
    render();
    if (box === el.only) el.stats.querySelector("button")?.focus({ preventScroll: true });
  }));
  el.mine.addEventListener("click", (e) => {
    const b = e.target.closest("[data-mine]");
    if (b) copyTextWithFeedback(mineText(myToday()), b, toast, "คัดลอกสรุปงานของคุณวันนี้แล้ว");
  });
  el.body.addEventListener("click", onClick);
  // เปิดแอปค้างข้ามคืน → วันนัด/จำนวนวันค้าง/เครื่องหมายเยี่ยมแล้ว ต้องเป็นของวันใหม่
  const newDay = () => {
    if (document.visibilityState !== "visible" || !shownDay || shownDay === getTodayLocalDateString()) return;
    purgeRounds();
    subscribeWorkLogs();
    if (state.activeTab === "today") render(); else { shownDay = getTodayLocalDateString(); updateBadge(); }
  };
  document.addEventListener("visibilitychange", newDay);
  setInterval(newDay, 60000);
  const rerender = () => { updateBadge(); if (state.activeTab === "today") render(); };
  ["pending-logs", "work-logs", "soap-recent", "adr-logs", "master", "profile"].forEach((t) => on(t, rerender));
}

export function onSessionStart() {
  filters.ward = ""; filters.kind = "";
  shownDay = getTodayLocalDateString();
  purgeRounds();
  subscribeSoapRecent();
  subscribeAdrLogs();
  subscribeWorkLogs();
}
export function onResync() { subscribeSoapRecent(); subscribeAdrLogs(); subscribeWorkLogs(); }
export function onSessionEnd() {
  if (el.body) el.body.innerHTML = "";
  const b = document.getElementById("tabTodayCount");
  if (b) { b.textContent = "0"; b.hidden = true; }
}
export function onShow() { render(); }

/* ---------- ข้อมูล ---------- */
function dueSoaps() {
  const pool = state.soapRecent;
  // แสดงนัดล่าสุดของแต่ละ AN เท่านั้น
  const map = new Map();
  for (const n of pool.filter((x) => isDue(x, pool))) {
    const prev = map.get(n.an);
    if (!prev || n.serviceDate > prev.serviceDate) map.set(n.an, n);
  }
  return [...map.values()];
}
/** งานตามบทบาทที่ยังไม่จบ: เทคนิคยาที่ต้องประเมินซ้ำ (7 วันล่าสุด — ช่วงที่ผู้ป่วยน่าจะยังนอนอยู่) · ADR รอรายงาน HPVC (90 วัน) */
const TASK_DAYS = { tech: 7, hpvc: 90 };
function roleTasks() {
  const pool = new Map([...state.adrLogs, ...state.workLogs].map((l) => [l.id, l]));
  return openTasks([...pool.values()]).filter((t) => daysAgo(t.log.serviceDate) <= TASK_DAYS[t.type]);
}
/** หอปัจจุบันของแต่ละ AN = หอในบันทึก/SOAP ที่วันที่ให้บริการใหม่ที่สุด — ผู้ป่วยย้ายหอ งานค้างต้องตามไปหอใหม่ */
let wardMemo = {};
function wardNow() {
  const src = [state.workLogs, state.pendingLogs, state.soapRecent];
  if (wardMemo.src?.every((x, i) => x === src[i])) return wardMemo.map;
  const map = new Map();
  for (const x of src.flat()) {
    if (!x.ward) continue;
    const p = map.get(x.an);
    if (!p || x.serviceDate > p.d || (x.serviceDate === p.d && (x._createdMs ?? 0) > p.c)) map.set(x.an, { ward: x.ward, d: x.serviceDate, c: x._createdMs ?? 0 });
  }
  wardMemo = { src, map };
  return map;
}
/** รายการ AN ที่มีงานค้าง (DRP Pending / SOAP ถึงกำหนด / งานตามต่อ) — ใช้ทั้งแท็บนี้และแถบ "ต้องติดตามวันนี้" ในหน้าบันทึก */
export function followUpAns(ward = "") {
  const now = wardNow(), at = (an, w) => now.get(an)?.ward || w;
  const pend = state.pendingLogs.filter((l) => !ward || at(l.an, l.ward) === ward);
  const due = dueSoaps().filter((n) => !ward || at(n.an, n.ward) === ward);
  const byAn = new Map();
  const get = (an, ward) => {
    if (!byAn.has(an)) byAn.set(an, { an, ward: at(an, ward), from: "", pending: [], soap: null, tasks: [] });
    const g = byAn.get(an);
    if (ward && ward !== g.ward) g.from = ward;
    return g;
  };
  pend.forEach((l) => get(l.an, l.ward).pending.push(l));
  due.forEach((n) => { const g = get(n.an, n.ward); g.soap = n; });
  roleTasks().filter((t) => !ward || at(t.log.an, t.log.ward) === ward).forEach((t) => get(t.log.an, t.log.ward).tasks.push(t));
  const adrByAn = new Map();
  state.adrLogs.forEach((l) => { if (!adrByAn.has(l.an)) adrByAn.set(l.an, []); adrByAn.get(l.an).push(l); });
  for (const g of byAn.values()) {
    g.alerts = adrAlerts(adrByAn.get(g.an) ?? []);
    g.pending.sort((a, b) => a.serviceDate.localeCompare(b.serviceDate));
    g.oldest = [g.pending[0]?.serviceDate, g.soap?.followUpDate, g.tasks[0]?.log.serviceDate].filter(Boolean).sort()[0] ?? "";
  }
  return [...byAn.values()];
}
function groups() {
  const wards = new Map();
  for (const g of followUpAns(filters.ward)) {
    const w = g.ward || "-";
    if (!wards.has(w)) wards.set(w, []);
    wards.get(w).push(g);
  }
  const order = state.masterData.wards;
  return [...wards.entries()]
    .map(([ward, items]) => ({ ward, items: items.sort((a, b) => a.oldest.localeCompare(b.oldest)) }))
    .sort((a, b) => (order.indexOf(a.ward) + 1 || 999) - (order.indexOf(b.ward) + 1 || 999) || a.ward.localeCompare(b.ward, "th"));
}
function daysAgo(ymd) {
  if (!ymd) return 0;
  const t = new Date(`${getTodayLocalDateString()}T00:00:00`), d = new Date(`${ymd}T00:00:00`);
  return Math.round((t - d) / 86400000);
}
function updateBadge() {
  const b = document.getElementById("tabTodayCount");
  if (!b) return;
  const n = state.mode === "firebase" || state.mode === "demo" ? new Set([...state.pendingLogs.map((l) => l.an), ...dueSoaps().map((x) => x.an), ...roleTasks().map((t) => t.log.an)]).size : 0;
  b.textContent = String(n);
  b.hidden = !n;
}

/** งานที่ผู้ใช้คนนี้บันทึกโดยมีวันที่ให้บริการเป็นวันนี้ */
function myToday() {
  const d = getTodayLocalDateString(), uid = state.user?.uid;
  const mine = (lists) => [...new Map(lists.flat().filter((x) => uid && x.recordedByUid === uid && x.serviceDate === d).map((x) => [x.id, x])).values()].sort((a, b) => (a._createdMs ?? 0) - (b._createdMs ?? 0));
  return { logs: mine([state.workLogs, state.pendingLogs]), soaps: mine([state.soapNotes, state.soapRecent]) };
}
function renderMine() {
  const { logs, soaps } = myToday(), ans = new Set([...logs, ...soaps].map((x) => x.an)).size;
  el.mine.hidden = !ans;
  const parts = [logs.length && `บริบาล <b>${logs.length}</b> รายการ`, soaps.length && `SOAP <b>${soaps.length}</b> ครั้ง`].filter(Boolean).join(" · ");
  const html = ans ? `<span class="td-mine-ico" aria-hidden="true">${ico("tick")}</span><p><span>วันนี้คุณดูแลแล้ว <b>${ans}</b> ราย</span><small>${parts}</small></p><button type="button" class="btn btn-sm btn-soft" data-mine>${ico("copy")} คัดลอกสรุป</button>` : "";
  if (el.mine.dataset.key !== html) { el.mine.dataset.key = html; el.mine.innerHTML = html; }
}
function mineText({ logs, soaps }) {
  const byAn = new Map();
  for (const x of [...logs, ...soaps]) { if (!byAn.has(x.an)) byAn.set(x.an, { ward: x.ward, logs: [], soaps: [] }); }
  logs.forEach((l) => byAn.get(l.an).logs.push(l));
  soaps.forEach((n) => byAn.get(n.an).soaps.push(n));
  const lines = [`✅ สรุปงานบริบาล — ${state.profile?.fullName || ""} (${formatServiceDate(getTodayLocalDateString())})`, `ผู้ป่วย ${byAn.size} ราย · บริบาล ${logs.length} รายการ · SOAP ${soaps.length} ครั้ง`];
  for (const [an, g] of byAn) {
    lines.push("", `• AN ${an}${g.ward ? ` (${g.ward})` : ""}`);
    g.logs.forEach((l) => lines.push(`   💊 ${l.drugName || "-"}${l.drpCategories.length ? `: ${l.drpCategories.join(", ")}` : ""}${l.outcomeStatus ? ` → ${outcomeMeta(l.outcomeStatus).short}` : ""}`));
    g.soaps.forEach((n) => lines.push(`   📝 SOAP${n.problem ? `: ${n.problem}` : ""}`));
  }
  return lines.join("\n");
}

/* ---------- แสดงผล ---------- */
function render() {
  if (!el.body) return;
  updateBadge();
  shownDay = getTodayLocalDateString();
  el.date.textContent = `${formatServiceDate(getTodayLocalDateString())} • ข้อมูลอัปเดตอัตโนมัติ`;
  const wards = [...new Set([...state.masterData.wards, ...state.pendingLogs.map((l) => l.ward), ...state.soapRecent.map((n) => n.ward), ...roleTasks().map((t) => t.log.ward)].filter(Boolean))];
  el.ward.innerHTML = `<option value="">ทุกหอผู้ป่วย</option>` + wards.map((w) => `<option value="${escapeHtml(w)}">${escapeHtml(w)}</option>`).join("");
  el.ward.value = wards.includes(filters.ward) ? filters.ward : "";
  filters.ward = el.ward.value; // หอที่ไม่มีในรายการแล้ว → กลับเป็นทุกหอจริง ๆ (ไม่กรองค้างโดยที่ช่องเลือกบอกว่าทุกหอ)
  renderMine();
  const all = groups();
  const items = all.flatMap((x) => x.items);
  const pendingN = items.reduce((s, x) => s + x.pending.length, 0);
  const dueN = items.filter((x) => x.soap).length;
  const adrN = items.filter((x) => x.alerts.length).length;
  const taskN = (k) => items.reduce((s, x) => s + x.tasks.filter((t) => t.type === k).length, 0);
  const n = { "": items.length, pending: pendingN, soap: dueN, tech: taskN("tech"), hpvc: taskN("hpvc"), adr: adrN };
  if (!n[filters.kind]) filters.kind = ""; // งานประเภทนี้หมดแล้ว → กลับไปแสดงทั้งหมด ไม่ทิ้งหน้าว่าง
  const at = document.activeElement?.dataset?.kind;
  el.stats.innerHTML = KINDS.map(([k, icon, label, cls = ""]) => {
    const inner = `<span class="td-stat-label"><span class="td-ico" aria-hidden="true">${emo(icon)}</span> <span>${label.replace("แพ้ยา", '<span class="nw">แพ้ยา</span>')}</span></span> <b class="tabular-nums">${n[k]}</b>`;
    return n[k] ? `<button type="button" class="stat-chip td-stat ${cls}" data-kind="${k}" aria-pressed="${filters.kind === k}" title="${k ? `แสดงเฉพาะผู้ป่วยที่มี: ${label}` : "แสดงผู้ป่วยทั้งหมด"}">${inner}</button>`
      : `<span class="stat-chip td-stat is-zero">${inner}</span>`;
  }).join("");
  if (at !== undefined) (el.stats.querySelector(`[data-kind="${at}"]`) ?? el.stats.querySelector("button"))?.focus({ preventScroll: true });
  const g = byKind(all), shownN = g.reduce((s, x) => s + x.items.length, 0);
  el.only.hidden = !filters.kind;
  el.only.innerHTML = filters.kind ? `<span>แสดงเฉพาะ <b>${kindLabel()}</b> ${shownN} จาก ${items.length} ราย</span><button type="button" class="btn btn-sm btn-ghost no-print" data-kind="">ดูทั้งหมด</button>` : "";
  if (!items.length) {
    el.body.innerHTML = emptyState("🎉", "ไม่มีงานค้างวันนี้", "ไม่มีเคส DRP รอติดตามผล SOAP ที่ถึงกำหนด หรืองานที่ต้องตามต่อ" + (filters.ward ? ` ใน${filters.ward}` : ""));
    return;
  }
  const r = round();
  swapList(el.body, g.map((w) => {
    const seen = w.items.filter((x) => isSeen(x, r)), rest = w.items.filter((x) => !seen.includes(x)), all = !rest.length;
    return `
    <section class="space-y-2">
      <h3 class="section-title flex items-center gap-2">${ico("ward")} ${escapeHtml(w.ward)} <span class="badge badge-sev1 tabular-nums">${w.items.length} ราย</span>
        ${seen.length ? `<span class="td-round no-print${all ? " is-all" : ""}">${all ? `${ico("tick")} เยี่ยมครบแล้ว` : `เยี่ยมแล้ว ${seen.length}/${w.items.length}`}<i aria-hidden="true" style="--p:${((seen.length / w.items.length) * 100).toFixed(1)}%"></i></span>` : ""}</h3>
      <div class="grid gap-2 lg:grid-cols-2 items-start">${[...rest, ...seen].map((x) => anCard(x, seen.includes(x))).join("")}</div>
    </section>`;
  }).join(""), { item: ".today-card" });
}

function anCard(g, seen = false) {
  const pend = g.pending.map((l) => {
    const age = daysAgo(l.serviceDate);
    return `<li class="today-item">
      <div class="min-w-0">
        <p class="text-sm"><b>${ico("hourglass")} ${escapeHtml(l.drugName)}</b> — ${escapeHtml(l.drpCategories.join(", ") || "-")}</p>
        <p class="text-xs text-slate-500 tabular-nums">${escapeHtml(formatServiceDate(l.serviceDate))}${age >= 3 ? ` <span class="age-tag${age >= 7 ? " is-long" : ""}">ค้าง ${age.toLocaleString("th-TH")} วัน</span>` : age > 0 ? ` • ค้าง ${age} วัน` : " • วันนี้"} • ${ico("user")} ${escapeHtml(l.pharmacistName)}${l.clinicalNote ? ` • ${escapeHtml(l.clinicalNote.slice(0, 80))}` : ""}</p>
      </div>
      ${canQuickResolve(l) ? `<div class="td-acts no-print">
        <button type="button" class="btn btn-sm btn-soft" data-tact="resolve" data-status="Accepted" data-id="${escapeHtml(l.id)}">${ico("tick")} Accepted</button>
        <button type="button" class="btn btn-sm btn-ghost !text-sky-700" data-tact="resolve" data-status="Modified" data-id="${escapeHtml(l.id)}">${ico("approx")} Modified</button>
        <button type="button" class="btn btn-sm btn-danger" data-tact="resolve" data-status="Rejected" data-id="${escapeHtml(l.id)}">${ico("x")} Rejected</button>
      </div>` : ""}
    </li>`;
  }).join("");
  const tasks = g.tasks.map((t) => `<li class="today-item">
      <div class="min-w-0">
        <p class="text-sm"><b>${emo(TASK_ICON[t.type])} ${escapeHtml(t.text)}</b></p>
        <p class="text-xs text-slate-500 tabular-nums">${escapeHtml(formatServiceDate(t.log.serviceDate))} • ${ico("user")} ${escapeHtml(t.log.pharmacistName)}</p>
      </div>
      ${t.type === "tech" ? (isActive() ? `<div class="no-print"><button type="button" class="btn btn-sm btn-primary" data-tact="retech" data-id="${escapeHtml(t.log.id)}">${ico("lungs")} ประเมินซ้ำ</button></div>` : "")
        : canEditLog(t.log) ? `<div class="no-print"><button type="button" class="btn btn-sm btn-soft" data-tact="hpvc" data-id="${escapeHtml(t.log.id)}">${ico("tick")} รายงานแล้ว</button></div>` : ""}
    </li>`).join("");
  const n = g.soap;
  const soap = n ? `<li class="today-item">
      <div class="min-w-0">
        <p class="text-sm"><b>${ico("cal")} นัดติดตาม ${escapeHtml(formatServiceDate(n.followUpDate))}</b>${daysAgo(n.followUpDate) > 0 ? ` <span class="badge badge-pending">เลยนัด ${daysAgo(n.followUpDate)} วัน</span>` : ""}${n.problem ? ` — ${escapeHtml(n.problem)}` : ""}</p>
        <p class="text-xs text-slate-500">จาก SOAP ${escapeHtml(formatServiceDate(n.serviceDate))} โดย ${escapeHtml(n.pharmacistName)}${n.plan ? ` • P: ${escapeHtml(n.plan.slice(0, 100))}` : ""}</p>
      </div>
      ${isActive() ? `<div class="td-acts no-print"><button type="button" class="btn btn-sm btn-primary" data-tact="soap" data-an="${escapeHtml(g.an)}">${ico("soap")} เขียน SOAP ติดตาม</button>${canEditLog(n) ? `<button type="button" class="btn btn-sm btn-ghost" data-tact="resched" data-id="${escapeHtml(n.id)}">${ico("cal")} เลื่อนนัด</button>` : ""}</div>` : ""}
    </li>` : "";
  return `
  <article data-id="an:${escapeHtml(g.an)}" class="card p-3 space-y-2 today-card ${g.alerts.length ? "has-adr" : ""}${seen ? " is-seen" : ""}">
    <div class="td-card-head flex flex-wrap items-center gap-2">
      <button type="button" class="td-seen no-print" data-tact="seen" data-an="${escapeHtml(g.an)}" aria-pressed="${seen}" aria-label="เยี่ยม AN ${escapeHtml(g.an)} แล้ว" title="${seen ? "แตะเพื่อยกเลิก" : "ทำเครื่องหมายว่าเยี่ยมแล้ว"}"><span aria-hidden="true">${ico("tick")}</span></button>
      <button type="button" class="an-link text-base tabular-nums" data-tact="thread" data-an="${escapeHtml(g.an)}">AN ${escapeHtml(g.an)}</button>
      ${g.from ? `<span class="td-moved" title="งานค้างบันทึกไว้ที่ ${escapeHtml(g.from)} · บันทึกล่าสุดอยู่ที่ ${escapeHtml(g.ward)}">${ico("ward")} ย้ายจาก ${escapeHtml(g.from)}</span>` : ""}
      ${g.alerts.length ? `<span class="badge badge-sev3" title="${escapeHtml(g.alerts.map(adrAlertText).join("\n"))}">${ico("ban")} แพ้/ADR: ${escapeHtml(g.alerts.map((a) => a.drug).join(", "))}</span>` : ""}
      ${seen ? `<span class="td-left no-print">งานค้าง ${jobIds(g).length}</span>` : ""}
      <span class="td-go ml-auto flex gap-1 no-print">
        ${isActive() ? `<button type="button" class="btn btn-ghost btn-sm" data-tact="drp" data-an="${escapeHtml(g.an)}" data-ward="${escapeHtml(g.ward)}" title="บันทึก DRP ของ AN นี้">${ico("pill")} DRP</button>` : ""}
        ${isActive() && !n ? `<button type="button" class="btn btn-ghost btn-sm" data-tact="soap" data-an="${escapeHtml(g.an)}" title="เขียน SOAP ของ AN นี้">${ico("soap")} SOAP</button>` : ""}
        ${isActive() ? `<button type="button" class="btn btn-ghost btn-sm btn-icon" data-tact="more" data-an="${escapeHtml(g.an)}" title="งานอื่นของ AN นี้ (เทคนิคยา / แพ้ยา)" aria-label="งานอื่นของ AN ${escapeHtml(g.an)}">${ico("plus")}</button>` : ""}
      </span>
    </div>
    <ul class="space-y-1.5">${soap}${pend}${tasks}</ul>
  </article>`;
}

function toggleSeen(btn) {
  const g = followUpAns().find((x) => x.an === btn.dataset.an);
  if (!g) return;
  const r = round(), on = !isSeen(g, r);
  const at = [...el.body.querySelectorAll('[data-tact="seen"]')].indexOf(btn), rect = btn.closest(".today-card").getBoundingClientRect();
  if (on) r.m[g.an] = jobIds(g); else delete r.m[g.an];
  lsSet(roundKey(), JSON.stringify(r));
  render();
  if (on) stamp(rect, "Accepted");
  // ทำเครื่องหมายแล้วการ์ดเลื่อนลงท้าย → โฟกัสไปผู้ป่วยรายถัดไปที่ยังไม่ได้เยี่ยม
  const list = [...el.body.querySelectorAll('[data-tact="seen"]')], left = list.filter((b) => b.getAttribute("aria-pressed") === "false");
  const next = on ? list.slice(at).find((b) => left.includes(b)) ?? left[0] : null;
  (next ?? list.find((b) => b.dataset.an === g.an))?.focus({ preventScroll: true });
}
async function onClick(e) {
  const btn = e.target.closest("[data-tact]");
  if (!btn) return;
  const act = btn.dataset.tact;
  if (act === "thread") { ctx.openAnThread?.(btn.dataset.an); return; }
  if (act === "retech" || act === "hpvc") {
    const t = roleTasks().find((x) => x.type === (act === "hpvc" ? "hpvc" : "tech") && x.log.id === btn.dataset.id);
    if (!t) return;
    if (act === "retech") ctx.prefillQuickLog?.({ an: t.log.an, ward: wardNow().get(t.log.an)?.ward || t.log.ward, retech: t.log });
    else await markHpvcSent(t.log);
    return;
  }
  if (act === "resched") { const n = state.soapRecent.find((x) => x.id === btn.dataset.id); if (n) moveFollowUp(n); return; }
  if (act === "seen") { toggleSeen(btn); return; }
  if (act === "more") { ctx.openQuickFind?.({ an: btn.dataset.an }); return; }
  if (act === "drp") { ctx.prefillQuickLog?.({ an: btn.dataset.an, ward: btn.dataset.ward }); return; }
  if (act === "soap") {
    const prev = state.soapRecent.find((n) => n.an === btn.dataset.an);
    const log = state.pendingLogs.find((l) => l.an === btn.dataset.an);
    ctx.openSoapForm?.({ preset: { an: btn.dataset.an, ward: wardNow().get(btn.dataset.an)?.ward || prev?.ward || log?.ward, problem: prev?.problem } });
    return;
  }
  if (act === "resolve") {
    const log = state.pendingLogs.find((l) => l.id === btn.dataset.id);
    if (!log) return;
    if (log._pending) { toast("รายการนี้ยังรอซิงค์ขึ้นระบบ กรุณารอสักครู่", "warn"); return; }
    const key = `resolve:${log.id}`;
    if (!lock(key)) return;
    // ตำแหน่งการ์ดนี้ในรายการ — อัปเดตผลแล้วการ์ดหายไป → ย้ายโฟกัสไปเคสถัดไป (ผู้ใช้คีย์บอร์ดทำต่อได้ทันที)
    const accSel = '[data-tact="resolve"][data-status="Accepted"]';
    const idx = [...el.body.querySelectorAll(accSel)].findIndex((b) => b.dataset.id === log.id);
    try {
      const reason = btn.dataset.status === "Accepted" ? "" : await resolveReasonDialog({ status: btn.dataset.status, drugName: log.drugName, an: log.an });
      if (reason === null) return;
      const at = btn.closest(".today-item")?.getBoundingClientRect();
      const res = await resolvePending(log.id, btn.dataset.status, log, reason);
      stamp(at, btn.dataset.status);
      toastResolved(log, btn.dataset.status, res);
    } catch (err) {
      toast(mapFirebaseError(err, "อัปเดตไม่สำเร็จ"), "error");
    } finally {
      unlock(key);
      setTimeout(() => {
        const ae = document.activeElement;
        if (ae && ae !== document.body && ae.isConnected) return;
        const list = [...el.body.querySelectorAll(accSel)];
        const next = list[Math.min(Math.max(idx, 0), list.length - 1)] || el.body.querySelector("button");
        try { next?.focus({ preventScroll: true }); } catch { /* ignore */ }
      }, 350);
    }
  }
}

/** ADR รอรายงาน → รายงานแล้ว (วันนี้) — แก้เฉพาะสถานะ HPVC ในแบบประเมินเดิม */
async function markHpvcSent(log) {
  if (log._pending) { toast("รายการนี้ยังรอซิงค์ขึ้นระบบ กรุณารอสักครู่", "warn"); return; }
  const key = `hpvc:${log.id}`;
  if (!lock(key)) return;
  try {
    // ใช้ข้อมูลล่าสุดจากฐานข้อมูล — แบบประเมินถูกส่งทั้งชุด ถ้าใช้ของเก่าจะทับที่เพื่อนเพิ่งแก้
    const cur = await latestOf("log", log);
    if (cur === "deleted") { toast("รายการนี้ถูกลบไปแล้ว", "warn"); return; }
    if (hpvcOf(cur.drpDetails?.ADR?.assess).k !== "pending") { toast(`AN ${log.an} มีผู้อัปเดตสถานะรายงานไปแล้ว`, "info"); return; }
    const d = cur.drpDetails, act = "รายงาน ADR (HPVC)", actions = d.ADR.actions ?? [];
    const next = cleanDrpDetails({ ...d, ADR: { ...d.ADR, actions: [...new Set([...actions, act])], assess: { ...d.ADR.assess, hpvc: "sent", hpvcDate: getTodayLocalDateString() } } });
    const res = await updateLog(log.id, { drpDetails: next }, cur);
    toast(`บันทึกว่ารายงาน HPVC แล้ว — AN ${log.an}${res.status === "local" ? " (รอซิงค์)" : ""}`, res.status === "local" ? "warn" : "success");
  } catch (err) { toast(mapFirebaseError(err, "อัปเดตไม่สำเร็จ"), "error"); } finally { unlock(key); }
}

/** แจ้งผลหลังแตะ Accepted / Modified / Rejected พร้อมปุ่มเลิกทำ (เฉพาะผู้มีสิทธิ์แก้ไขรายการนี้ และซิงค์แล้ว) */
export function toastResolved(before, status, res) {
  const msg = `อัปเดตผล ${before.drugName ? `${before.drugName} ` : ""}AN ${before.an} เป็น ${outcomeMeta(status).label}`;
  if (res.status === "local") { toast(`${msg} (รอซิงค์)`, "warn"); return; }
  toast(msg, "success", canEditLog(before) ? { duration: 8000, action: { label: "เลิกทำ", run: async () => {
    const key = `resolve:${before.id}`;
    if (!lock(key)) return;
    try {
      const r = await undoResolve(before, status);
      toast(`เลิกทำแล้ว — AN ${before.an} กลับเป็นรอติดตามผล${r.status === "local" ? " (รอซิงค์)" : ""}`, "info");
    } catch (err) { toast(mapFirebaseError(err, "เลิกทำไม่สำเร็จ"), "error"); } finally { unlock(key); }
  } } } : {});
}

/* ---------- ข้อความส่งเวร ---------- */
function handoverText(g) {
  const lines = [`📋 รายการส่งเวร — WardRx (${formatServiceDate(getTodayLocalDateString())})${filters.ward ? ` • ${filters.ward}` : ""}${filters.kind ? ` • เฉพาะ${kindLabel()}` : ""}`];
  for (const w of g) {
    lines.push("", `🏥 ${w.ward} (${w.items.length} ราย)`);
    for (const x of w.items) {
      lines.push(`• AN ${x.an}${x.from ? ` (ย้ายจาก ${x.from})` : ""}${x.alerts.length ? ` 🚫 แพ้/ADR: ${x.alerts.map(adrAlertText).join("; ")}` : ""}`);
      if (x.soap) lines.push(`   📅 นัดติดตาม ${formatServiceDate(x.soap.followUpDate)}${x.soap.problem ? ` — ${x.soap.problem}` : ""}${x.soap.plan ? ` | P: ${str(x.soap.plan).replace(/\s*\n\s*/g, " ")}` : ""}`);
      x.tasks.forEach((t) => lines.push(`   ${TASK_EMOJI[t.type]} ${t.text}`));
      x.pending.forEach((l) => lines.push(`   ⏳ ${l.drugName}: ${l.drpCategories.join(", ") || "-"} (${formatServiceDate(l.serviceDate)}, ${l.pharmacistName})${l.clinicalNote ? ` — ${l.clinicalNote.replace(/\s*\n\s*/g, " ")}` : ""}`));
    }
  }
  return lines.join("\n");
}
