/* =====================================================================
 * js/dashboard.js — Tab 3: Dashboard นำเสนอผลงานการบริบาลผู้ป่วยใน
 *  - ตัวกรอง: ช่วงเวลา (เดือน/ไตรมาสปีงบฯ/ปีงบประมาณ ต.ค.–ก.ย./ปีปฏิทิน), หอผู้ป่วย, เภสัชกร
 *  - KPI 4 ใบ (หารศูนย์ปลอดภัย), คัดลอกสรุปตัวเลขรายงาน
 *  - Chart.js 4 กราฟ (destroy() ก่อนสร้างใหม่ทุกครั้ง), workload ตามเภสัชกร
 *  - Top 5 ยา + สรุป AMS, ⭐ Highlight Cases, โหมดนำเสนอ, พิมพ์, JSON Backup
 * ===================================================================== */

import { isDark, textScale } from "./theme.js";
import { ico, emo, icoText } from "./icons.js";
import { ROLES, TASK_ICON, roleStats, roleMatrix, roleLines } from "./roles.js";
import { drugInfo } from "./formulary.js";
import { RISK, RISK_TAGS, DRP_CATEGORIES, INTERVENTIONS, OUTCOMES, DRP_DETAIL_FORMS, naranjoLevel, TECH_DEVICES, techScore, DETECTION_SOURCES, CLINICAL_OUTCOMES, COST_TYPES, AGE_GROUPS, PENDING_OVERDUE_HOURS, SEVERITY_LEVELS } from "./constants.js";
import { state, on, unregisterListener, isDemo, lock, unlock, lsGet, lsSet, LS_KEYS } from "./state.js";
import {
  escapeHtml, getPeriodRange, getCurrentLocalMonthString, currentFiscalYear, currentFiscalQuarter, safePercent, formatPercent, fmtInt, uniq,
  copyTextWithFeedback, downloadJson, fileStamp, formatServiceDate, formatHandoverLogText, outcomeMeta, mapFirebaseError, fmtBaht, sourceMeta,
  highlightCase, HIGHLIGHT_MIN, toLocalDateString } from "./utils.js";
import { $, toast, renderSegmented, emptyState, setButtonLoading } from "./ui.js";
import { openReport, closeReport } from "./report.js";
import { watchRange, watchSoapRange, fetchAllLogs, fetchAllSoapNotes, fetchRange, RANGE_LIMIT } from "./data-service.js";
import { canExport } from "./auth-rbac.js";

let ctx = {};
let el = {};
const charts = new Map();
const filters = { periodType: "month", month: getCurrentLocalMonthString(), quarter: "", fyear: String(currentFiscalYear()), year: String(new Date().getFullYear()), ward: "", pharmacist: "" };
let rangeLogs = [];
let rangeSoaps = [];
let rangeLoaded = false;
const unsure = { logs: false, soaps: false, late: false, t: 0 }; // ยังไม่ได้คำตอบจากระบบ → ตัวเลขอาจไม่ครบ
const isUnsure = () => unsure.logs || unsure.soaps;
let rangeKey = "";
let dirty = true;
let lastStats = null;

/* สีตาม dataviz reference palette (ลำดับคงที่ ไม่วนซ้ำ) */
const SERIES = ["#0E8E88", "#F08A64", "#0284C7", "#F59E0B", "#8B5CF6", "#16A34A", "#E11D48", "#64748B", "#0891B2", "#A16207", "#DB2777"];
/* สีสถานะ (สงวนไว้สำหรับผลลัพธ์เท่านั้น) */
const STATUS_COLORS = { Accepted: "#15803d", Modified: "#0369a1", Rejected: "#e11d48", Pending: "#f59e0b" };
// สีตัวหนังสือ/เส้น/พื้นของกราฟ (canvas ไม่ได้สีจาก CSS) — ตั้งตามธีมทุกครั้งที่วาด
let INK, INK_MUTED, GRID, INK_STRONG, SURFACE;
function setChartPalette(dark) {
  [INK, INK_MUTED, INK_STRONG, SURFACE] = dark ? ["#d5e0e4", "#9fb1b9", "#f1f5f9", "#131f22"] : ["#334155", "#64748b", "#0f172a", "#fff"];
  GRID = dark ? "rgba(148,163,184,.14)" : "rgba(148,163,184,.18)";
}
setChartPalette(false);

/** ไตรมาสปีงบประมาณปัจจุบัน ("<ปีงบ ค.ศ.>-Q<n>", Q1 = ต.ค.–ธ.ค.) */
function currentQuarter() {
  const c = currentFiscalQuarter();
  return `${c.fy}-Q${c.q}`;
}

export function init(appCtx) {
  ctx = appCtx;
  filters.quarter = currentQuarter();
  const panel = document.getElementById("tab-dashboard");
  panel.innerHTML = `
    <div class="print-only mb-2"><p class="text-lg font-bold">WardRx — รายงานผลงานการบริบาลทางเภสัชกรรมผู้ป่วยใน</p></div>
    <div class="page-head flex flex-wrap items-end justify-between gap-2 mb-3">
      <div class="page-head-txt">
        <h2 class="text-lg sm:text-xl font-extrabold tracking-tight">Dashboard นำเสนอผลงานการบริบาลผู้ป่วยใน</h2>
        <p id="dPeriodLabel" class="text-sm text-slate-500 tabular-nums"></p>
        <p id="dBackupNote" class="bk-note no-present no-print" hidden></p>
      </div>
      <div class="dash-actions flex flex-wrap gap-2 no-present no-print">
        <button type="button" id="dCopy" class="btn btn-primary btn-sm">${ico("copy")} <span>คัดลอกสรุป<span class="da-x">ตัวเลขรายงาน</span></span></button>
        <button type="button" id="dReport" class="btn btn-soft btn-sm">${ico("file")} <span>รายงาน<span class="da-x">พร้อมพิมพ์ /</span> PDF</span></button>
        <button type="button" id="dPresent" class="btn btn-ghost btn-sm">${ico("monitor")} <span><span class="da-x">โหมด</span>นำเสนอ</span></button>
        <button type="button" id="dPrint" class="btn btn-ghost btn-sm">${ico("printer")} <span>พิมพ์</span></button>
        <button type="button" id="dBackup" class="btn btn-ghost btn-sm" hidden>${ico("save")} <span>สำรอง<span class="da-x">ข้อมูล JSON</span></span></button>
      </div>
    </div>

    <div class="card card-pad mb-3 filter-grid grid gap-2 sm:grid-cols-2 lg:grid-cols-4 items-center no-present no-print">
      <div id="dPeriodType" class="seg w-full justify-between"></div>
      <div class="period-row">
        <button type="button" id="dPrev" class="icon-btn" aria-label="ช่วงก่อนหน้า" title="ช่วงก่อนหน้า">‹</button>
        <div id="dPeriodValue"></div>
        <button type="button" id="dNext" class="icon-btn" aria-label="ช่วงถัดไป" title="ช่วงถัดไป">›</button>
      </div>
      <label class="sr-only" for="dWard">หอผู้ป่วย</label>
      <select id="dWard" class="field"></select>
      <label class="sr-only" for="dPharm">เภสัชกร</label>
      <select id="dPharm" class="field"></select>
    </div>

    <div id="dBody"></div>`;
  el = {
    periodLabel: $("#dPeriodLabel"), copy: $("#dCopy"), present: $("#dPresent"), print: $("#dPrint"), backup: $("#dBackup"), backupNote: $("#dBackupNote"),
    periodType: $("#dPeriodType"), periodValue: $("#dPeriodValue"), ward: $("#dWard"), pharm: $("#dPharm"), body: $("#dBody"),
  };
  renderSegmented(el.periodType, [{ value: "month", label: "เดือน" }, { value: "quarter", label: "ไตรมาส" }, { value: "fyear", label: "ปีงบฯ" }, { value: "year", label: "ปีปฏิทิน" }], filters.periodType, (v) => {
    filters.periodType = v;
    renderPeriodValue();
    subscribeRange();
  });
  renderPeriodValue();
  $("#dPrev").addEventListener("click", () => stepPeriod(-1));
  $("#dNext").addEventListener("click", () => stepPeriod(1));
  el.ward.addEventListener("change", () => { filters.ward = el.ward.value; renderBody(); });
  el.pharm.addEventListener("change", () => { filters.pharmacist = el.pharm.value; renderBody(); });
  const recolor = (print) => {
    if (!lastStats || !document.getElementById("chWard")) return;
    renderCharts(lastStats, { print });
    flushCharts();
    charts.forEach((c) => { c.stop(); c.update("none"); });
  };
  document.addEventListener("themechange", () => recolor(false));
  window.addEventListener("beforeprint", () => { flushCharts(); if (isDark()) recolor(true); });
  window.addEventListener("afterprint", () => { if (isDark()) recolor(false); });
  el.copy.addEventListener("click", (e) => {
    if (!lastStats) { toast("ยังไม่มีข้อมูลสำหรับสรุป", "warn"); return; }
    copyTextWithFeedback(kpiSummaryText(lastStats), e.currentTarget, toast, "คัดลอกสรุปตัวเลขรายงานแล้ว");
  });
  el.present.addEventListener("click", () => ctx.enterPresentation?.());
  el.print.addEventListener("click", () => window.print());
  $("#dReport").addEventListener("click", () => {
    if (!lastStats) { toast("ยังไม่มีข้อมูลสำหรับรายงาน", "warn"); return; }
    const r = currentRange();
    openReport({ stats: lastStats, range: r, filters: { ...filters }, compare: compareForReport(lastStats), partial: isUnsure(), demo: isDemo(), by: state.profile?.fullName || state.profile?.email || "" });
  });
  el.backup.addEventListener("click", backupJson);
  on("network", paintUnsure);
  window.addEventListener("resize", () => { charts.forEach((c) => { try { c.resize(); } catch { /* ignore */ } }); spySections(); });
  // แถบทางลัดในหน้า: เน้นส่วนที่กำลังดู
  let raf = 0;
  window.addEventListener("scroll", () => { if (state.activeTab === "dashboard" && !raf) raf = requestAnimationFrame(() => { raf = 0; spySections(); }); }, { passive: true });
  el.body.addEventListener("click", (e) => {
    if (e.target.closest("[data-cmp]")) { toggleCompare(); return; }
    const b = e.target.closest("[data-dgo]");
    if (!b) return;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(b.dataset.dgo)?.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
  });
  // แตะ/ชี้รายการใต้กราฟโดนัท → เน้นชิ้นนั้นในกราฟ
  const lit = (e) => {
    const b = e.target.closest?.("[data-lg]"), c = b && charts.get(b.dataset.lg);
    if (!c) return;
    const on = [{ datasetIndex: 0, index: Number(b.dataset.i) }];
    c.setActiveElements(on); c.tooltip?.setActiveElements(on, { x: 0, y: 0 }); c.update();
  };
  const unlit = (e) => { const c = charts.get(e.target.closest?.("[data-lg]")?.dataset.lg); if (c) { c.setActiveElements([]); c.tooltip?.setActiveElements([], { x: 0, y: 0 }); c.update(); } };
  el.body.addEventListener("click", lit);
  el.body.addEventListener("pointerover", (e) => { if (e.pointerType === "mouse") lit(e); });
  el.body.addEventListener("pointerout", (e) => { if (e.pointerType === "mouse") unlit(e); });
  el.body.addEventListener("focusout", unlit);
  // ข้อมูลมาตรฐานเปลี่ยน (เช่น ยอดผู้ป่วยรับใหม่) → คำนวณความครอบคลุมใหม่
  on("master", () => { if (state.activeTab === "dashboard") { if (rangeLoaded) renderBody(); else renderFilterOptions(); } else dirty = true; });
  on("profile", () => { if (el.backup) el.backup.hidden = !canExport(); renderBackupNote(); });
}

function renderPeriodValue() {
  paintPeriodValue();
  syncStep();
}
function paintPeriodValue() {
  const t = filters.periodType;
  const now = new Date().getFullYear();
  const years = Array.from({ length: 6 }, (_, i) => now - i);
  if (t === "month") {
    el.periodValue.innerHTML = `<label class="sr-only" for="dMonth">เดือน</label><input id="dMonth" type="month" class="field tabular-nums" value="${escapeHtml(filters.month)}" />`;
    $("#dMonth").addEventListener("change", (e) => { filters.month = e.target.value || getCurrentLocalMonthString(); subscribeRange(); });
  } else if (t === "quarter") {
    // ไตรมาสตามปีงบประมาณ (Q1 = ต.ค.–ธ.ค.) — แสดงเฉพาะไตรมาสที่เริ่มแล้ว
    const cur = currentFiscalQuarter();
    const opts = fiscalYears().flatMap((fy) => [4, 3, 2, 1].filter((q) => fy < cur.fy || q <= cur.q).map((q) => `${fy}-Q${q}`));
    const qLabel = (o) => { const r = getPeriodRange("fquarter", o); return `ไตรมาส ${o.slice(-1)} ปีงบ ${Number(o.slice(0, 4)) + 543} (${shortMonth(r.start)}–${shortMonth(r.end)})`; };
    el.periodValue.innerHTML = `<label class="sr-only" for="dQuarter">ไตรมาสปีงบประมาณ</label><select id="dQuarter" class="field">${opts.map((o) => `<option value="${o}" ${o === filters.quarter ? "selected" : ""}>${qLabel(o)}</option>`).join("")}</select>`;
    $("#dQuarter").addEventListener("change", (e) => { filters.quarter = e.target.value; subscribeRange(); });
  } else if (t === "fyear") {
    el.periodValue.innerHTML = `<label class="sr-only" for="dFYear">ปีงบประมาณ</label><select id="dFYear" class="field">${fiscalYears().map((fy) => `<option value="${fy}" ${String(fy) === filters.fyear ? "selected" : ""}>ปีงบประมาณ ${fy + 543} (ต.ค. ${String(fy + 542).slice(-2)} – ก.ย. ${String(fy + 543).slice(-2)})</option>`).join("")}</select>`;
    $("#dFYear").addEventListener("change", (e) => { filters.fyear = e.target.value; subscribeRange(); });
  } else {
    el.periodValue.innerHTML = `<label class="sr-only" for="dYear">ปี</label><select id="dYear" class="field">${years.map((y) => `<option value="${y}" ${String(y) === filters.year ? "selected" : ""}>ปี ${y + 543}</option>`).join("")}</select>`;
    $("#dYear").addEventListener("change", (e) => { filters.year = e.target.value; subscribeRange(); });
  }
}
/* ---------- เลื่อนช่วงเวลา ‹ › และเทียบกับช่วงก่อนหน้า ---------- */
const PERIOD_KEY = { month: "month", quarter: "quarter", fyear: "fyear", year: "year" };
const PERIOD_MONTHS = { month: 1, quarter: 3, fyear: 12, year: 12 };
const PREV_NAME = { month: "เดือนก่อน", quarter: "ไตรมาสก่อน", fyear: "ปีงบก่อน", year: "ปีก่อน" };
/** ค่าช่วงเวลาที่เลื่อนไป d ช่วง ("2026-01" −1 → "2025-12" · "2027-Q1" −1 → "2026-Q4") */
export function shiftPeriod(type, value, d) {
  if (type === "month") { const n = Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7)) - 1 + d; return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`; }
  if (type === "quarter") { const n = Number(value.slice(0, 4)) * 4 + Number(value.slice(-1)) - 1 + d; return `${Math.floor(n / 4)}-Q${(n % 4) + 1}`; }
  return String(Number(value) + d);
}
const nowPeriod = (t) => (t === "month" ? getCurrentLocalMonthString() : t === "quarter" ? currentQuarter() : String(t === "fyear" ? currentFiscalYear() : new Date().getFullYear()));
/** ปลายช่วงที่เลื่อนได้: ไม่เกินปัจจุบัน · ปี/ไตรมาสย้อนได้เท่าที่มีในรายการ */
function canStep(d) {
  const t = filters.periodType, v = shiftPeriod(t, filters[PERIOD_KEY[t]], d);
  if (v > nowPeriod(t)) return false;
  return t === "month" || !!el.periodValue.querySelector(`option[value="${v}"]`);
}
function stepPeriod(d) {
  if (!canStep(d)) return;
  const t = filters.periodType, k = PERIOD_KEY[t];
  filters[k] = shiftPeriod(t, filters[k], d);
  renderPeriodValue();
  subscribeRange();
}
function syncStep() {
  // ปุ่มที่ถึงสุดช่วง: ใช้ aria-disabled (ไม่ใช่ disabled) เพื่อไม่ให้โฟกัสของผู้ใช้คีย์บอร์ดหลุด
  $("#dPrev").setAttribute("aria-disabled", String(!canStep(-1)));
  $("#dNext").setAttribute("aria-disabled", String(!canStep(1)));
}
/**
 * ช่วงก่อนหน้าที่เทียบกันได้จริง — ช่วงปัจจุบันยังไม่จบ จะเทียบถึง "วันเดียวกัน" ของช่วงก่อน (1–24 ธ.ค. กับ 1–24 พ.ย.)
 * คืน null ถ้าช่วงที่เลือกยังไม่เริ่ม
 */
export function compareRange(type, value, today = toLocalDateString(new Date())) {
  const rt = type === "quarter" ? "fquarter" : type;
  const cur = getPeriodRange(rt, value), prev = getPeriodRange(rt, shiftPeriod(type, value, -1));
  if (cur.start > today) return null;
  if (cur.end <= today) return { start: prev.start, end: prev.end, label: prev.label, upTo: "" };
  const n = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1 - PERIOD_MONTHS[type], y = Math.floor(n / 12), m = (n % 12) + 1;
  const day = Math.min(Number(today.slice(8, 10)), new Date(y, m, 0).getDate());
  return { start: prev.start, end: `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`, label: prev.label, upTo: today };
}
const cmp = { on: false, key: "", busy: false, error: "", logs: [], soaps: [] };
const cmpKey = (c) => `${c.start}_${c.end}_${state.mode}`;
async function loadCompare() {
  const c = compareRange(filters.periodType, filters[PERIOD_KEY[filters.periodType]]);
  if (!c || cmp.key === cmpKey(c)) return;
  const key = cmpKey(c);
  Object.assign(cmp, { key, busy: true, error: "", logs: [], soaps: [] });
  let got = null, error = "";
  try { got = await fetchRange(c.start, c.end); } catch (err) { error = mapFirebaseError(err, "โหลดช่วงก่อนหน้าไม่สำเร็จ"); }
  if (cmp.key !== key) return; // เปลี่ยนช่วงระหว่างโหลด
  Object.assign(cmp, { busy: false, error, logs: got?.logs ?? [], soaps: got?.soaps ?? [] });
  if (error) cmp.key = "";
  paintCompare();
}
function toggleCompare() {
  if (cmp.on && cmp.error) cmp.error = ""; // กด "ลองใหม่"
  else cmp.on = !cmp.on;
  if (cmp.on) loadCompare();
  paintCompare();
}
function paintCompare() {
  const box = document.getElementById("dCmp");
  if (!box || !lastStats) return;
  const had = box.contains(document.activeElement);
  box.outerHTML = compareHtml(lastStats);
  if (had) document.querySelector("#dCmp [data-cmp]")?.focus({ preventScroll: true });
}
const byFilter = (x) => (!filters.ward || x.ward === filters.ward) && (!filters.pharmacist || x.pharmacistName === filters.pharmacist);
/** แถวเปรียบเทียบ [ชื่อ, ค่าช่วงนี้, ค่าช่วงก่อน, เป็นร้อยละไหม] */
export function compareRows(now, nowSoaps, prev, prevSoaps) {
  const f = (s, soaps) => [s.anCount, s.total, [...s.drp.values()].reduce((a, n) => a + n, 0), s.acceptRate, s.roles.tech.n, s.roles.adr.n, s.roles.consult.n, soaps];
  const a = f(now, nowSoaps), b = f(prev, prevSoaps);
  return ["ผู้ป่วย (AN)", "บันทึกทั้งหมด", "DRP ที่พบ", "ยอมรับคำแนะนำ", "ประเมินเทคนิคยา", "ประเมินแพ้ยา", "รับ Consult", "SOAP Note"].map((label, i) => ({ label, now: a[i], prev: b[i], pct: i === 3 }));
}
export function deltaText({ now, prev, pct }) {
  if (now === null || prev === null) return { dir: "", text: "เทียบไม่ได้" };
  const d = pct ? Math.round((now - prev) * 10) / 10 : now - prev;
  if (!d) return { dir: "same", text: "เท่าเดิม" };
  const n = Math.abs(d), rel = !pct && prev >= 10 ? ` (${Math.round((n / prev) * 100)}%)` : ""; // ฐานเล็กกว่า 10 ไม่แสดงร้อยละ — ตัวเลขจะเกินจริง
  return { dir: d > 0 ? "up" : "down", text: `${d > 0 ? "เพิ่ม" : "ลด"} ${pct ? `${n.toFixed(1)} จุด` : fmtInt(n)}${rel}` };
}
function compareData(s) {
  if (!cmp.on || cmp.busy || cmp.error || !cmp.key) return null;
  const c = compareRange(filters.periodType, filters[PERIOD_KEY[filters.periodType]]);
  if (!c || cmp.key !== cmpKey(c)) return null;
  const list = cmp.logs.filter(byFilter), p = computeStats(list);
  p.roles = roleStats(list);
  return { c, prevTotal: list.length, rows: compareRows(s, s.insights.soap, p, cmp.soaps.filter(byFilter).length) };
}
const cmpSpan = (c) => `${formatServiceDate(c.start)} – ${formatServiceDate(c.end)}`;
function compareHtml(s) {
  const c = compareRange(filters.periodType, filters[PERIOD_KEY[filters.periodType]]);
  if (!c) return `<section id="dCmp" hidden></section>`;
  const name = PREV_NAME[filters.periodType], data = compareData(s);
  const val = (v, pct) => (v === null ? "–" : pct ? `${v.toFixed(1)}%` : fmtInt(v));
  const body = !cmp.on ? "" : cmp.error ? `<p class="cmp-note is-bad" role="alert">${escapeHtml(cmp.error)}</p>`
    : !data ? `<div class="cmp-grid" aria-busy="true">${Array.from({ length: 8 }, () => `<div class="cmp-i"><div class="skeleton h-4 w-24 mb-2"></div><div class="skeleton h-7 w-16"></div></div>`).join("")}</div>`
    : `<p class="cmp-note">${escapeHtml(name)}: ${cmpSpan(c)}${c.upTo ? " — ช่วงนี้ยังไม่จบ จึงเทียบถึงวันเดียวกัน" : ""}${data.prevTotal ? "" : " · <b>ช่วงนั้นไม่มีบันทึก</b>"}</p>
      <dl class="cmp-grid">${data.rows.map((x, i) => {
        const d = deltaText(x), max = x.pct ? 100 : Math.max(1, x.now ?? 0, x.prev ?? 0), w = (v) => `${(((v ?? 0) / max) * 100).toFixed(1)}%`;
        return `<div class="cmp-i" style="--i:${i}"><dt>${escapeHtml(x.label)}</dt><dd><b>${val(x.now, x.pct)}</b> <span class="cmp-d is-${d.dir || "none"}">${d.text}</span>
          <span class="cmp-bars" aria-hidden="true"><i style="width:${w(x.now)}"></i><i style="width:${w(x.prev)}"></i></span><small>${escapeHtml(name)} ${val(x.prev, x.pct)}</small></dd></div>`;
      }).join("")}</dl>`;
  return `<section id="dCmp" class="card card-pad mb-3 cmp${cmp.on ? "" : " no-print no-present"}" aria-labelledby="dCmpT">
    <div class="cmp-head"><h3 id="dCmpT" class="section-title">${ico("swap")} เทียบกับ${escapeHtml(name)}</h3>
      <button type="button" class="btn btn-sm ${cmp.on ? "btn-ghost" : "btn-soft"} no-print no-present" data-cmp aria-expanded="${cmp.on}">${cmp.on ? (cmp.error ? "ลองใหม่" : "ซ่อน") : "ดูการเปลี่ยนแปลง"}</button></div>
    ${body}</section>`;
}
const TH_MONTH_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const shortMonth = (ymd) => `${TH_MONTH_SHORT[Number(ymd.slice(5, 7)) - 1]} ${String(Number(ymd.slice(0, 4)) + 543).slice(-2)}`;
/** ปีงบประมาณย้อนหลัง 6 ปี (ค.ศ. ของปีที่สิ้นสุด) */
function fiscalYears() {
  const now = currentFiscalYear();
  return Array.from({ length: 6 }, (_, i) => now - i);
}
function currentRange() {
  const t = filters.periodType;
  if (t === "quarter") return getPeriodRange("fquarter", filters.quarter);
  if (t === "fyear") return getPeriodRange("fyear", filters.fyear);
  return getPeriodRange(t, t === "month" ? filters.month : filters.year);
}

/** ออฟไลน์บอกทันที · ออนไลน์รอ 2.5 วิ ก่อน (ปกติมาทัน ป้ายไม่กะพริบ) */
function paintUnsure() {
  const box = el.body?.querySelector("#dUnsure");
  if (!box) return;
  const show = isUnsure() && (unsure.late || !state.network.online);
  if (show === !!box.firstChild) return;
  box.innerHTML = show ? `<div class="an-unsure anim-in" role="status"><span class="an-unsure-ico" aria-hidden="true">${ico("alert")}</span><p><b>ตัวเลขอาจไม่ครบ</b><span>เน็ตช้าหรือออฟไลน์ จึงนับจากข้อมูลที่มีในเครื่องนี้ก่อน ระบบจะปรับให้เองเมื่อเชื่อมต่อได้ ยังไม่ควรใช้ทำรายงาน</span></p></div>` : "";
}
function subscribeRange() {
  syncStep();
  if (state.mode !== "firebase" && !isDemo()) return;
  const r = currentRange();
  const key = `${r.start}_${r.end}_${state.mode}`;
  if (key === rangeKey) { renderBody(); return; }
  rangeKey = key;
  rangeLoaded = false;
  rangeLogs = [];
  rangeSoaps = [];
  renderBody();
  clearTimeout(unsure.t);
  Object.assign(unsure, { logs: true, soaps: true, late: false, t: setTimeout(() => {
    unsure.late = true;
    if (!rangeLoaded && !isDemo()) { rangeLoaded = true; if (state.activeTab === "dashboard") renderBody(); else dirty = true; } else paintUnsure();
  }, 2500) });
  watchSoapRange(r.start, r.end, (list, { partial = false, same = false } = {}) => {
    unsure.soaps = partial;
    if (same) { paintUnsure(); return; }
    rangeSoaps = list;
    if (!rangeLoaded) return;
    if (state.activeTab === "dashboard") renderBody(); else dirty = true;
  });
  watchRange(r.start, r.end, (list, { partial = false, same = false } = {}) => {
    unsure.logs = partial;
    if (same && rangeLoaded) { paintUnsure(); return; }
    if (!list.length && partial && !unsure.late && state.network.online) return; // ยังไม่รู้ว่าว่างจริงไหม → คงโครงรอไว้
    rangeLogs = list;
    rangeLoaded = true;
    if (state.activeTab === "dashboard") renderBody(); else dirty = true;
  }, () => { rangeLoaded = true; renderBody(); });
}

export function onSessionStart() {
  rangeKey = "";
  dirty = true;
  if (el.backup) el.backup.hidden = !canExport();
  renderBackupNote();
}
export function onSessionEnd() {
  closeReport();
  unregisterListener("dashboard");
  unregisterListener("dashboardSoap");
  clearTimeout(unsure.t);
  Object.assign(unsure, { logs: false, soaps: false, late: false });
  destroyAllCharts();
  rangeLogs = [];
  rangeSoaps = [];
  rangeLoaded = false;
  rangeKey = "";
  lastStats = null;
  if (el.body) el.body.innerHTML = "";
}
export function onShow() {
  if (el.backup) el.backup.hidden = !canExport();
  renderBackupNote();
  renderFilterOptions();
  if (!rangeKey) subscribeRange();
  else if (dirty) renderBody();
  else charts.forEach((c) => { try { c.resize(); } catch { /* ignore */ } });
  spySections();
}
export function onResync() { rangeKey = ""; if (state.activeTab === "dashboard") subscribeRange(); }
export function onProfileChanged() { if (el.backup) el.backup.hidden = !canExport(); renderBackupNote(); }

function renderFilterOptions() {
  const wards = uniq([...state.masterData.wards, ...rangeLogs.map((l) => l.ward)]);
  const pharms = uniq([...state.masterData.pharmacists, ...rangeLogs.map((l) => l.pharmacistName)]).sort((a, b) => a.localeCompare(b, "th"));
  el.ward.innerHTML = `<option value="">ทุกหอผู้ป่วย</option>` + wards.map((w) => `<option value="${escapeHtml(w)}">${escapeHtml(w)}</option>`).join("");
  el.pharm.innerHTML = `<option value="">เภสัชกรทุกคน</option>` + pharms.map((w) => `<option value="${escapeHtml(w)}">${escapeHtml(w)}</option>`).join("");
  el.ward.value = wards.includes(filters.ward) ? filters.ward : "";
  el.pharm.value = pharms.includes(filters.pharmacist) ? filters.pharmacist : "";
  filters.ward = el.ward.value;
  filters.pharmacist = el.pharm.value;
}

/* ---------- Stats ---------- */
/** สถิติจากแบบฟอร์ม DRP (ADR/Naranjo, DDI) และ SOAP Note */
function computeInsights(list, soaps) {
  const adrValue = DRP_CATEGORIES.find((d) => d.key === "ADR").value;
  const adr = list.filter((l) => l.drpCategories.includes(adrValue));
  const levels = { Definite: 0, Probable: 0, Possible: 0, Doubtful: 0, none: 0 };
  const actions = new Map(DRP_DETAIL_FORMS.ADR.fields.find((f) => f.id === "actions").options.map((o) => [o, 0]));
  let allergy = 0, adrKind = 0;
  adr.forEach((l) => {
    const d = l.drpDetails?.ADR;
    if (d?.naranjo) levels[naranjoLevel(d.naranjoScore).en]++; else levels.none++;
    (d?.actions ?? []).forEach((a) => actions.set(a, (actions.get(a) ?? 0) + 1));
    if (/Allergy/.test(d?.kind ?? "")) allergy++; else if (d?.kind) adrKind++;
  });
  const ddiValue = DRP_CATEGORIES.find((d) => d.key === "DDI").value;
  const ddi = list.filter((l) => l.drpCategories.includes(ddiValue));
  const ddiLevels = new Map(DRP_DETAIL_FORMS.DDI.fields.find((f) => f.id === "level").options.map((o) => [o, 0]));
  let ddiNone = 0;
  ddi.forEach((l) => { const lv = l.drpDetails?.DDI?.level; if (lv) ddiLevels.set(lv, ddiLevels.get(lv) + 1); else ddiNone++; });
  const soapByPharm = new Map();
  soaps.forEach((n) => soapByPharm.set(n.pharmacistName || "ไม่ระบุ", (soapByPharm.get(n.pharmacistName || "ไม่ระบุ") ?? 0) + 1));
  return {
    adr: adr.length, levels, actions, allergy, adrKind,
    ddi: ddi.length, ddiLevels, ddiNone,
    soap: soaps.length, soapAn: new Set(soaps.map((n) => n.an)).size, soapByPharm,
    soapFollow: soaps.filter((n) => n.followUpDate).length,
    tech: techInsights(list),
    risks: RISK_TAGS.map((t) => ({ ...t, n: list.filter((l) => l.riskTags.includes(t.value)).length })).filter((t) => t.n).sort((a, b) => b.n - a.n),
    details: detailInsights(list),
  };
}
/** สรุปแบบฟอร์มรายละเอียดของ DRP อื่น ๆ (สาเหตุ/ลักษณะ/ขั้นตอน) — นับตัวเลือกที่ถูกเลือกในชิป/ตัวเลือกเดียว */
const DETAIL_SUMMARY_KEYS = ["OVERDOSE", "SUBDOSE", "MEDERROR", "SELECTION", "MONITOR", "ROUTE", "ADHERENCE", "OMISSION", "INDICATION"];
function detailInsights(list) {
  return DETAIL_SUMMARY_KEYS.map((key) => {
    const cat = DRP_CATEGORIES.find((d) => d.key === key);
    const form = DRP_DETAIL_FORMS[key];
    const logs = list.filter((l) => l.drpCategories.includes(cat.value));
    const filled = logs.filter((l) => l.drpDetails?.[key]);
    const fields = form.fields.filter((f) => f.type === "chips" || f.type === "seg").map((f) => {
      const m = new Map();
      filled.forEach((l) => { const v = l.drpDetails[key][f.id]; (Array.isArray(v) ? v : v ? [v] : []).forEach((o) => m.set(o, (m.get(o) ?? 0) + 1)); });
      return { label: f.label, top: [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4) };
    }).filter((f) => f.top.length);
    return { key, short: cat.short, n: logs.length, filled: filled.length, fields };
  }).filter((d) => d.n);
}
/** ผลประเมินเทคนิคการใช้ยาเทคนิคพิเศษ: % ผู้ป่วยที่ทำถูกทุกขั้นตอน ก่อน/หลังสอน แยกตามอุปกรณ์ */
function techInsights(list) {
  const byDev = new Map(TECH_DEVICES.map((d) => [d.key, { dev: d, n: 0, preAll: 0, postAll: 0, preN: 0, postN: 0 }]));
  let n = 0, preAll = 0, postAll = 0, preN = 0, postN = 0, preSum = 0, postSum = 0;
  const ans = new Set();
  list.forEach((l) => (l.techChecks ?? []).forEach((c) => {
    const r = byDev.get(c.device);
    if (!r) return;
    n++; r.n++; ans.add(l.an);
    const pre = techScore(c.pre, c.steps), post = techScore(c.post, c.steps);
    if (pre.assessed) { preN++; r.preN++; preSum += pre.correct / pre.assessed; if (pre.correct === c.steps) { preAll++; r.preAll++; } }
    if (post.assessed) { postN++; r.postN++; postSum += post.correct / post.assessed; if (post.correct === c.steps) { postAll++; r.postAll++; } }
  }));
  return { n, patients: ans.size, preAll, postAll, preN, postN, preAvg: preN ? preSum / preN : 0, postAvg: postN ? postSum / postN : 0, rows: [...byDev.values()].filter((r) => r.n) };
}
/* ---------- ผลงานตามบทบาท (เชิงรุก 3 งาน + รับ Consult) ---------- */
let roleBy = "month";
const ROLE_BY = [["month", "รายเดือน"], ["ward", "รายหอผู้ป่วย"], ["pharm", "รายเภสัชกร"]];
const monthTh = (k) => `${TH_MONTH_SHORT[Number(k.slice(5, 7)) - 1]} ${String(Number(k.slice(0, 4)) + 543).slice(-2)}`;
export function roleRows(s, r, by) {
  if (by === "month") return roleMatrix(s.list, (l) => l.serviceDate.slice(0, 7), monthsInRange(r.start, r.end)).map(([k, v]) => [monthTh(k), v]);
  return roleMatrix(s.list, (l) => (by === "ward" ? l.ward : l.pharmacistName)).sort((a, b) => sumRole(b[1]) - sumRole(a[1]));
}
const sumRole = (v) => ROLES.reduce((a, x) => a + v[x.k], 0);
function roleTableHtml(s, r) {
  const rows = roleRows(s, r, roleBy), max = Math.max(1, ...rows.flatMap(([, v]) => ROLES.map((x) => v[x.k])));
  return `<table class="role-table"><thead><tr><th scope="col">${ROLE_BY.find(([k]) => k === roleBy)[1].slice(3)}</th>${ROLES.map((x) => `<th scope="col">${escapeHtml(x.short)}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(([k, v]) => `<tr><th scope="row">${escapeHtml(k)}</th>${ROLES.map((x) => `<td><span class="role-cell${v[x.k] ? "" : " is-zero"}" style="--w:${((v[x.k] / max) * 100).toFixed(1)}%">${fmtInt(v[x.k])}</span></td>`).join("")}</tr>`).join("")}</tbody></table>`;
}
function roleHtml(s, r) {
  const x = s.roles, pc = (a, b) => (b ? formatPercent(a, b) : "–");
  const from = Object.entries(x.consult.from), noFrom = x.consult.n - from.reduce((a, [, n]) => a + n, 0);
  const rows = {
    tech: [["ทำถูกครบทุกขั้น ก่อน → หลังสอน", `${pc(x.tech.preOk, x.tech.preN)} → ${pc(x.tech.postOk, x.tech.postN)}`], ["จำนวนอุปกรณ์ที่ประเมิน", fmtInt(x.tech.checks)], ["ต้องประเมินซ้ำ", fmtInt(x.tasks.filter((t) => t.type === "tech").length)]],
    adr: [["Naranjo น่าจะใช่ขึ้นไป", `${fmtInt(x.adr.probable)} / ${fmtInt(x.adr.naranjo)}`], ["Serious ADR · ออกบัตรแพ้ยา", `${fmtInt(x.adr.serious)} · ${fmtInt(x.adr.card)}`], ["รายงาน HPVC · รอรายงาน", `${fmtInt(x.adr.sent)} · ${fmtInt(x.adr.wait)}`]],
    drp: [["DRP ที่พบ", fmtInt(x.drp.drps)], ["ยอมรับคำแนะนำ", pc(x.drp.accepted, x.drp.responded)], ["ความรุนแรงที่ป้องกัน ระดับ 2–3", fmtInt(x.drp.harm)]],
    consult: [[from.map(([k]) => k.replace("ทีมสหวิชาชีพอื่น", "ทีมอื่น")).join(" · ") + (noFrom ? " · ไม่ระบุ" : ""), [...from.map(([, n]) => fmtInt(n)), ...(noFrom ? [fmtInt(noFrom)] : [])].join(" · ")], ["ยอมรับคำแนะนำ", pc(x.consult.accepted, x.consult.responded)], ["รอผลตอบรับ", fmtInt(x.consult.pending)]],
  };
  return `<section class="card card-pad mb-3 role-board" id="dRoles" aria-labelledby="dRolesT">
    <h3 id="dRolesT" class="section-title">${ico("compass")} ผลงานตามบทบาทเภสัชกรบริบาล</h3>
    <p class="text-xs text-slate-500 mb-3">บันทึกหนึ่งรายการนับได้มากกว่า 1 บทบาท เช่น แพทย์ปรึกษาเรื่องแพ้ยา${s.roleSoapOnly ? ` • ผู้ป่วยที่ทบทวนด้วย SOAP โดยไม่มีบันทึก DRP อีก ${fmtInt(s.roleSoapOnly)} AN` : ""}</p>
    <div class="role-grid">${ROLES.map((o) => `<article class="role-card" data-role="${o.k}" style="--role:${o.color}">
      <p class="role-kind">${o.kind}</p><h4><span class="role-ico" aria-hidden="true">${emo(o.icon)}</span><span>${escapeHtml(o.label)}</span></h4>
      <p class="role-num"><b data-count="${x[o.k].n}">${fmtInt(x[o.k].n)}</b> ครั้ง <span>${fmtInt(x[o.k].an)} AN</span></p>
      <dl>${rows[o.k].map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${v}</dd></div>`).join("")}</dl></article>`).join("")}</div>
    ${x.tasks.length ? `<details class="role-tasks"><summary>${ico("pin")} งานที่ต้องตามต่อ ${fmtInt(x.tasks.length)} รายการ</summary><ul>${x.tasks.slice(0, 30).map((t) => `<li><button type="button" class="an-link tabular-nums" data-an="${escapeHtml(t.log.an)}">AN ${escapeHtml(t.log.an)}</button> <span>${emo(TASK_ICON[t.type])} ${escapeHtml(t.text)}</span> <small>${escapeHtml(formatServiceDate(t.log.serviceDate))} • ${escapeHtml(t.log.ward)}</small></li>`).join("")}</ul>${x.tasks.length > 30 ? `<p class="text-xs text-slate-500">แสดง 30 จาก ${fmtInt(x.tasks.length)} รายการ</p>` : ""}</details>` : ""}
    <div class="role-by no-print" role="group" aria-label="แยกตาม">${ROLE_BY.map(([k, t]) => `<button type="button" class="chip chip-sm" data-roleby="${k}" aria-pressed="${k === roleBy}">${t}</button>`).join("")}</div>
    <div id="dRoleTable" class="overflow-x-auto">${roleTableHtml(s, r)}</div>
  </section>`;
}
/* ---------- แถบทางลัดในหน้า ---------- */
const SECTIONS = [["dRoles", "ผลงาน"], ["dKpi", "ภาพรวม"], ["dQuality", "คุณภาพ"], ["dCharts", "กราฟ"], ["dSafety", "ความปลอดภัย"], ["dTeam", "ทีม & ยา"], ["dStars", "เคสเด่น"]];
const navHtml = () => `<nav id="dNav" class="d-nav no-print no-present" aria-label="ไปยังส่วนของ Dashboard"><div class="d-nav-row">${SECTIONS.map(([id, t]) => `<button type="button" data-dgo="${id}">${t}</button>`).join("")}</div></nav>`;
/** ส่วนที่กำลังดู = ส่วนสุดท้ายที่หัวเลื่อนขึ้นมาถึงใต้แถบทางลัดแล้ว */
function spySections() {
  const nav = document.getElementById("dNav"), row = nav?.firstElementChild;
  if (!row?.offsetWidth) return;
  const hdr = document.getElementById("appHeader")?.getBoundingClientRect().height ?? 0;
  document.documentElement.style.setProperty("--hdr-h", `${Math.round(hdr)}px`);
  const line = hdr + nav.offsetHeight + Math.min(140, window.innerHeight * 0.18);
  let cur = SECTIONS[0][0];
  for (const [id] of SECTIONS) { const s = document.getElementById(id); if (s && s.getBoundingClientRect().top <= line) cur = id; }
  if (window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4) cur = SECTIONS.at(-1)[0];
  if (nav.dataset.cur === cur && nav.dataset.w === String(row.offsetWidth)) return;
  nav.dataset.cur = cur; nav.dataset.w = String(row.offsetWidth);
  row.querySelectorAll("[data-dgo]").forEach((b) => {
    const on = b.dataset.dgo === cur;
    if (!on) { b.removeAttribute("aria-current"); return; }
    b.setAttribute("aria-current", "true");
    row.style.setProperty("--x", `${b.offsetLeft}px`);
    row.style.setProperty("--w", `${b.offsetWidth}px`);
    if (row.scrollWidth > row.clientWidth) row.scrollTo({ left: b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2, behavior: "auto" });
  });
}
/** แถบกราฟเล็กโตขึ้นเมื่อเลื่อนมาถึง (ค่าจริงอยู่ใน HTML แล้ว — พิมพ์/โหมดลดการเคลื่อนไหวเห็นเต็มทันที) */
let barWatch = null;
function watchBars(root) {
  barWatch?.disconnect();
  barWatch = null;
  if (!("IntersectionObserver" in window) || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite")) return;
  const cards = [...root.querySelectorAll(".card, .hl-card")].filter((c) => c.querySelector(":scope .mini-bar, :scope .hl-score-bar"));
  barWatch = new IntersectionObserver((list) => list.forEach((x) => { if (x.isIntersecting) { x.target.classList.remove("bars-wait"); barWatch?.unobserve(x.target); } }), { rootMargin: "0px 0px -8% 0px" });
  for (const c of cards) { if (c.getBoundingClientRect().top < window.innerHeight) continue; c.classList.add("bars-wait"); barWatch.observe(c); }
}
/** คำอธิบายกราฟโดนัทแบบข้อความ — อ่านค่าได้ครบโดยไม่ต้องแตะกราฟ */
const legendHtml = (key, rows) => {
  const sum = rows.reduce((a, r) => a + r.n, 0);
  return `<ul class="lg">${rows.map((r, i) => `<li><button type="button" class="lg-i" data-lg="${key}" data-i="${i}"><i style="background:${r.color}"></i><span>${escapeHtml(r.label)}</span><b>${fmtInt(r.n)}</b><small>${formatPercent(r.n, sum)}</small></button></li>`).join("")}</ul>`;
};
const drpRows = (s) => DRP_CATEGORIES.map((d, i) => ({ label: d.short, color: SERIES[i % SERIES.length], n: s.drp.get(d.value) ?? 0 })).filter((d) => d.n > 0);
const SRC_COLORS = { Proactive: "#0E8E88", Consult: "#F08A64", MedRec: "#0284C7" };
const srcRows = (x) => x.sources.filter((s) => s.n > 0).map((s) => ({ label: s.short, color: SRC_COLORS[s.value], n: s.n }));
function miniBars(rows) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return `<div class="space-y-1.5">${rows.map(([label, v, color]) => `
    <div class="mini-row"><span class="mini-label">${Array.isArray(label) ? `${emo(label[0])} ${escapeHtml(label[1])}` : escapeHtml(label)}</span><span class="mini-bar"><span style="width:${((v / max) * 100).toFixed(1)}%;background:${color}"></span></span><b class="tabular-nums">${fmtInt(v)}</b></div>`).join("")}</div>`;
}
function insightsHtml(x) {
  return `
    <div class="grid lg:grid-cols-3 gap-3 mb-3">
      <div class="card card-pad">
        <h3 class="section-title mb-1">${ico("allergy")} ADR / แพ้ยา & Naranjo</h3>
        <p class="text-xs text-slate-500 mb-2 tabular-nums">${fmtInt(x.adr)} เคส • แพ้ยา ${x.allergy} • ADR ${x.adrKind}</p>
        ${miniBars([["ใช่แน่นอน (Definite)", x.levels.Definite, "#BE123C"], ["น่าจะใช่ (Probable)", x.levels.Probable, "#C2410C"], ["อาจจะใช่ (Possible)", x.levels.Possible, "#B45309"], ["ไม่น่าใช่ (Doubtful)", x.levels.Doubtful, "#64748B"], ["ยังไม่ประเมิน", x.levels.none, "#CBD5E1"]])}
        <div class="flex flex-wrap gap-1.5 mt-3">${[...x.actions.entries()].map(([k, v]) => `<span class="stat-chip ${v ? "" : "is-zero"} !py-1 text-xs"><span>${escapeHtml(k)}</span><b>${v}</b></span>`).join("")}</div>
      </div>
      <div class="card card-pad">
        <h3 class="section-title mb-1">${ico("link")} ปฏิกิริยาระหว่างยา (DDI)</h3>
        <p class="text-xs text-slate-500 mb-2 tabular-nums">${fmtInt(x.ddi)} เคส</p>
        ${miniBars([...[...x.ddiLevels.entries()].map(([k, v], i) => [k, v, ["#BE123C", "#E11D48", "#F59E0B", "#0EA5E9"][i]]), ["ไม่ระบุระดับ", x.ddiNone, "#CBD5E1"]])}
      </div>
      <div class="card card-pad">
        <h3 class="section-title mb-1">${ico("soap")} SOAP Note</h3>
        <p class="kpi-value text-slate-900 !text-3xl"><span data-count="${x.soap}">${fmtInt(x.soap)}</span> <span class="text-sm font-normal text-slate-500">ครั้ง</span></p>
        <p class="text-xs text-slate-500 tabular-nums mb-2">ผู้ป่วย ${fmtInt(x.soapAn)} AN • มีนัดติดตาม ${fmtInt(x.soapFollow)}</p>
        ${x.soap ? miniBars([...x.soapByPharm.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => [k, v, "#0E8E88"])) : `<p class="text-sm text-slate-500">ยังไม่มี SOAP Note ในช่วงนี้</p>`}
      </div>
      ${x.risks.length ? `<div class="card card-pad">
        <h3 class="section-title mb-1">${ico("tag")} แท็กความเสี่ยงของผู้ป่วย</h3>
        <p class="text-xs text-slate-500 mb-2">จำนวนบันทึกที่มีแต่ละแท็ก (ทุกแท็กที่บันทึก)</p>
        ${miniBars(x.risks.slice(0, 16).map((t) => [[t.icon, t.value], t.n, "#0E8E88"]))}
      </div>` : ""}
      ${x.details.length ? `<div class="card card-pad ${x.details.some((d) => d.fields.length) ? "" : "det-empty "}lg:col-span-${x.risks.length ? 2 : 3}">
        <h3 class="section-title mb-1">${ico("clip")} รายละเอียดปัญหาจากแบบฟอร์ม DRP</h3>
        <p class="text-xs text-slate-500 mb-2">สาเหตุ / ลักษณะที่พบบ่อยของแต่ละ DRP (จากแบบฟอร์มรายละเอียด) • ตัวเลขในวงเล็บ = กรอกรายละเอียดแล้ว / ทั้งหมด</p>
        ${x.details.some((d) => d.fields.length) ? `<div class="grid sm:grid-cols-2 gap-3">${x.details.filter((d) => d.fields.length).map((d) => `
          <div class="det-sum">
            <p class="font-semibold text-sm">${escapeHtml(d.short)} <span class="text-xs font-normal text-slate-500 tabular-nums">(${d.filled}/${d.n})</span></p>
            ${d.fields.map((f) => `<p class="text-xs text-slate-500 mt-1">${escapeHtml(f.label)}</p>
              <div class="flex flex-wrap gap-1 mt-0.5">${f.top.map(([o, v]) => `<span class="stat-chip !py-0.5 text-xs"><span>${escapeHtml(o)}</span><b>${v}</b></span>`).join("")}</div>`).join("")}
          </div>`).join("")}</div>` : ""}
        ${x.details.some((d) => !d.fields.length) ? `<div class="det-none"><span>ยังไม่ได้กรอกรายละเอียด:</span>${x.details.filter((d) => !d.fields.length).map((d) => `<span class="stat-chip is-zero !py-0.5 text-xs"><span>${escapeHtml(d.short)}</span><b>${d.n}</b></span>`).join("")}</div>` : ""}
      </div>` : ""}
      ${x.tech.n ? techCardHtml(x.tech) : ""}
    </div>`;
}
function techCardHtml(t) {
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
  const pctTxt = (v) => (v === null ? "–" : `${v}%`);
  const pair = (label, pre, post) => `
    <div class="tech-kpi"><p class="text-xs text-slate-500">${label}</p>
      <p class="tabular-nums"><span class="tech-kpi-pre">${pctTxt(pre)}</span><span class="text-slate-400 mx-1">→</span><span class="tech-kpi-post">${pctTxt(post)}</span></p></div>`;
  return `
      <div class="card card-pad lg:col-span-3">
        <h3 class="section-title mb-1">${ico("lungs")} ประเมินเทคนิคการใช้ยาเทคนิคพิเศษ</h3>
        <p class="text-xs text-slate-500 mb-3 tabular-nums">ประเมิน ${fmtInt(t.n)} ครั้ง • ผู้ป่วย ${fmtInt(t.patients)} AN • ตัวเลข = ก่อนสอน → หลังสอน</p>
        <div class="grid sm:grid-cols-2 gap-3 mb-3">
          ${pair("ร้อยละการประเมินที่ใช้ยาถูกต้องครบทุกขั้นตอน", pct(t.preAll, t.preN), pct(t.postAll, t.postN))}
          ${pair("ร้อยละขั้นตอนที่ทำถูกต้อง (เฉลี่ยจากข้อที่ประเมิน)", t.preN ? Math.round(t.preAvg * 100) : null, t.postN ? Math.round(t.postAvg * 100) : null)}
        </div>
        <div class="space-y-1.5">${t.rows.map((r) => `
          <div class="mini-row"><span class="mini-label">${emo(r.dev.icon)} ${escapeHtml(r.dev.label)} <span class="text-slate-400">(${r.n})</span></span>
            <span class="mini-bar tech-mini" title="ถูกครบทุกขั้นตอน: ก่อน ${pctTxt(pct(r.preAll, r.preN))} → หลัง ${pctTxt(pct(r.postAll, r.postN))}">${[[pct(r.postAll, r.postN) ?? 0, "#0E8E88"], [pct(r.preAll, r.preN) ?? 0, "#F59E0B"]].sort((a, b) => b[0] - a[0]).map(([w, c]) => `<span style="width:${w}%;background:${c}"></span>`).join("")}</span>
            <b class="tabular-nums">${pctTxt(pct(r.postAll, r.postN))}</b></div>`).join("")}</div>
        <p class="text-xs text-slate-500 mt-2"><span class="inline-block w-2.5 h-2.5 rounded-full align-middle" style="background:#F59E0B"></span> ก่อนสอน &nbsp; <span class="inline-block w-2.5 h-2.5 rounded-full align-middle" style="background:#0E8E88"></span> หลังสอน (ร้อยละการประเมินที่ถูกครบทุกขั้นตอน)</p>
      </div>`;
}

function computeStats(list) {
  const count = (pred) => list.filter(pred).length;
  const hasRisk = (k) => (l) => l.riskTags.includes(k);
  // อัตราการยอมรับของแพทย์คิดจากบันทึกที่มี DRP เท่านั้น (ไม่นับการประเมินเทคนิคการใช้ยาอย่างเดียว ซึ่งไม่ใช่ข้อเสนอต่อแพทย์)
  const isDrpLog = (l) => l.drpCategories.length > 0;
  const byOutcome = Object.fromEntries(OUTCOMES.map((o) => [o.value, count((l) => isDrpLog(l) && l.outcomeStatus === o.value)]));
  const responded = byOutcome.Accepted + byOutcome.Modified + byOutcome.Rejected;
  const accepted = byOutcome.Accepted + byOutcome.Modified;
  const tally = (getter) => {
    const m = new Map();
    list.forEach((l) => getter(l).forEach((k) => { if (k) m.set(k, (m.get(k) ?? 0) + 1); }));
    return m;
  };
  const wards = new Map();
  list.forEach((l) => {
    const w = l.ward || "ไม่ระบุ";
    const cur = wards.get(w) ?? { drp: 0, int: 0, cases: 0 };
    cur.drp += l.drpCategories.length;
    cur.int += l.interventions.length;
    cur.cases += 1;
    wards.set(w, cur);
  });
  const pharm = new Map();
  list.forEach((l) => {
    const p = l.pharmacistName || "ไม่ระบุ";
    const cur = pharm.get(p) ?? { total: 0, Accepted: 0, Modified: 0, Rejected: 0, Pending: 0, sev3: 0, drpAccepted: 0, drpResponded: 0 };
    cur.total++;
    if (cur[l.outcomeStatus] !== undefined) cur[l.outcomeStatus]++;
    // % ยอมรับรายเภสัชกรใช้เกณฑ์เดียวกับ KPI หลัก (เฉพาะบันทึกที่มี DRP)
    if (isDrpLog(l) && ["Accepted", "Modified"].includes(l.outcomeStatus)) cur.drpAccepted++;
    if (isDrpLog(l) && ["Accepted", "Modified", "Rejected"].includes(l.outcomeStatus)) cur.drpResponded++;
    if (l.severityLevel === 3) cur.sev3++;
    pharm.set(p, cur);
  });
  const drugs = new Map();
  list.forEach((l) => {
    // รวมตามชื่อยา (ไม่แยกความแรง) — "Amlodipine 5 mg tab" นับรวมกับ Amlodipine
    const meta = l.drugName ? drugInfo(l.drugName) : null;
    const d = meta?.name ?? (l.drugName || "ไม่ระบุ");
    const cur = drugs.get(d) ?? { total: 0, accepted: 0, responded: 0, ams: 0, had: false };
    cur.total++;
    if (isDrpLog(l) && ["Accepted", "Modified"].includes(l.outcomeStatus)) cur.accepted++;
    if (isDrpLog(l) && l.outcomeStatus !== "Pending") cur.responded++;
    if (l.riskTags.includes(RISK.AMS)) cur.ams++;
    if (l.riskTags.includes(RISK.HAD) || meta?.isHad) cur.had = true;
    drugs.set(d, cur);
  });
  const amsList = list.filter(hasRisk(RISK.AMS));
  const amsResponded = amsList.filter((l) => isDrpLog(l) && l.outcomeStatus !== "Pending").length;
  const amsAccepted = amsList.filter((l) => isDrpLog(l) && ["Accepted", "Modified"].includes(l.outcomeStatus)).length;
  const amsDrugs = [...tally((l) => (l.riskTags.includes(RISK.AMS) ? [drugInfo(l.drugName)?.name ?? l.drugName] : [])).entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  return {
    total: list.length,
    byOutcome, responded, accepted,
    acceptRate: safePercent(accepted, responded),
    had: count(hasRisk(RISK.HAD)),
    renal: count(hasRisk(RISK.RENAL)),
    ams: amsList.length, amsAccepted, amsResponded, amsDrugs,
    warfarin: count(hasRisk(RISK.WARFARIN)),
    refer: count(hasRisk(RISK.REFER)),
    adr: count(hasRisk(RISK.ADR)),
    insulin: count(hasRisk(RISK.INSULIN)),
    discharge: count(hasRisk(RISK.DISCHARGE)),
    sev3: count((l) => l.severityLevel === 3),
    sev2: count((l) => l.severityLevel === 2),
    sev1: count((l) => l.severityLevel === 1),
    drp: tally((l) => l.drpCategories),
    ints: tally((l) => l.interventions),
    wards, pharm, drugs,
    // เคสผลงานเด่น: ระบบคำนวณคะแนนอัตโนมัติ (highlightCase) เรียงคะแนนสูงสุดก่อน
    ...(() => {
      const scored = list.map((l) => [l, highlightCase(l)]).filter(([, h]) => h.ok).sort((a, b) => b[1].score - a[1].score || b[0]._createdMs - a[0]._createdMs);
      return { highlights: scored.map(([l]) => l), hlInfo: new Map(scored.map(([l, h]) => [l.id, h])) };
    })(),
    pharmCount: new Set(list.map((l) => l.pharmacistName)).size,
    anCount: new Set(list.map((l) => l.an)).size,
  };
}

/* ---------- ตัวชี้วัดคุณภาพการบริบาล (หน่วยงาน) ---------- */
const HOUR = 3600000;
const median = (xs) => { if (!xs.length) return null; const a = [...xs].sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
/** เดือน (YYYY-MM) ในช่วง start–end ที่เริ่มแล้ว (ไม่นับเดือนในอนาคต) */
function monthsInRange(start, end) {
  const out = [];
  const now = getCurrentLocalMonthString();
  let y = Number(start.slice(0, 4)), m = Number(start.slice(5, 7));
  const ey = Number(end.slice(0, 4)), em = Number(end.slice(5, 7));
  while (y < ey || (y === ey && m <= em)) {
    const k = `${y}-${String(m).padStart(2, "0")}`;
    if (k <= now) out.push(k);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}
export function computeIndicators(list, r, { wardFiltered = false, pharmFiltered = false, now = Date.now() } = {}) {
  const ans = new Set(list.map((l) => l.an));
  const drpLogs = list.filter((l) => l.drpCategories.length > 0);
  const drpCount = drpLogs.reduce((a, l) => a + l.drpCategories.length, 0);
  const drpAns = new Set(drpLogs.map((l) => l.an));
  // 2) ระยะเวลาตั้งแต่บันทึก (Pending) จนได้ผลตอบรับ
  const waits = list.filter((l) => l._resolvedMs && l._createdMs && l._resolvedMs >= l._createdMs).map((l) => (l._resolvedMs - l._createdMs) / HOUR);
  const pending = list.filter((l) => l.outcomeStatus === "Pending");
  const overdue = Object.fromEntries(PENDING_OVERDUE_HOURS.map((h) => [h, pending.filter((l) => !l._pending && now - l._createdMs > h * HOUR).length]));
  // 3) ช่องทางที่พบปัญหา
  const sources = DETECTION_SOURCES.map((x) => ({ ...x, n: list.filter((l) => l.detectionSource === x.value).length }));
  // 4) (นับเฉพาะผู้ป่วยในเดือนที่มียอดรับใหม่ — ไม่งั้นเดือนที่ยังไม่กรอกยอดจะทำให้ร้อยละสูงเกินจริง)
  //    ความครอบคลุม = ผู้ป่วย (AN) ที่ได้รับการบริบาล ÷ ยอดรับใหม่ในช่วงเดียวกัน
  const months = monthsInRange(r.start, r.end);
  const adm = state.masterData?.admissions ?? {};
  const missingMonths = months.filter((k) => adm[k] === undefined);
  const admissions = months.reduce((a, k) => a + (adm[k] ?? 0), 0);
  const coverAns = new Set(list.filter((l) => adm[l.serviceDate.slice(0, 7)] !== undefined).map((l) => l.an)).size;
  const coverage = wardFiltered || pharmFiltered || !months.length || missingMonths.length === months.length ? null : safePercent(coverAns, admissions);
  // 7) ผลลัพธ์ทางคลินิก (เฉพาะเคสที่มี DRP และได้ผลตอบรับแล้ว)
  const coBase = drpLogs.filter((l) => l.outcomeStatus !== "Pending");
  const co = Object.fromEntries(CLINICAL_OUTCOMES.map((o) => [o.value, coBase.filter((l) => l.clinicalOutcome === o.value).length]));
  const coNone = coBase.filter((l) => !l.clinicalOutcome).length;
  const coAssessed = co.Improved + co.Unchanged + co.Worsened;
  // 8) มูลค่าที่ประหยัดได้
  const costLogs = list.filter((l) => l.costSaving > 0);
  const costBy = Object.fromEntries(COST_TYPES.map((t) => [t.value, costLogs.filter((l) => l.costType === t.value).reduce((a, l) => a + l.costSaving, 0)]));
  const costTotal = costLogs.reduce((a, l) => a + l.costSaving, 0);
  // 11) กลุ่มอายุ (ผู้ป่วยไม่ซ้ำ — ใช้อายุล่าสุดที่บันทึกของแต่ละ AN)
  const ageByAn = new Map();
  [...list].sort((a, b) => a._createdMs - b._createdMs).forEach((l) => { if (l.patientAge !== null && l.patientAge !== undefined) ageByAn.set(l.an, l.patientAge); });
  const ageGroups = AGE_GROUPS.map((g) => ({ ...g, n: [...ageByAn.values()].filter(g.test).length }));
  const ageList = [...ageByAn.values()];
  const crclLow = new Set(list.filter((l) => l.crcl !== null && l.crcl !== undefined && l.crcl < 30).map((l) => l.an)).size;
  // 9) Med Rec & ให้คำปรึกษาก่อนจำหน่าย (แบบฟอร์มกิจกรรม)
  const medrec = list.filter((l) => l.drpDetails?.MEDREC);
  const disc = list.filter((l) => l.drpDetails?.DISCHARGE);
  const sum = (xs, f) => xs.reduce((a, x) => a + (Number(x) || 0), 0);
  const tb = disc.map((l) => l.drpDetails.DISCHARGE.teachBack).filter(Boolean);
  return {
    patients: ans.size, drpCount, drpLogs: drpLogs.length, drpPatients: drpAns.size,
    drpPerPatient: ans.size ? drpCount / ans.size : null,
    drpPerDrpPatient: drpAns.size ? drpCount / drpAns.size : null,
    waitN: waits.length, waitAvg: waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : null, waitMedian: median(waits),
    within24: waits.filter((h) => h <= 24).length,
    pending: pending.length, overdue,
    sources,
    months, missingMonths, admissions, coverage, coverAns, wardFiltered: wardFiltered || pharmFiltered,
    co, coNone, coAssessed, coBase: coBase.length, improvedRate: safePercent(co.Improved, coAssessed),
    costTotal, costBy, costCases: costLogs.length,
    ageGroups, ageKnown: ageByAn.size, ageMedian: median(ageList), crclLow,
    medrec: { n: medrec.length, homeMeds: sum(medrec.map((l) => l.drpDetails.MEDREC.homeMeds)), disc: sum(medrec.map((l) => l.drpDetails.MEDREC.discrepancies)), withDisc: medrec.filter((l) => Number(l.drpDetails.MEDREC.discrepancies) > 0).length },
    discharge: { n: disc.length, meds: sum(disc.map((l) => l.drpDetails.DISCHARGE.dischargeMeds)), tbN: tb.length, tbOk: tb.filter((t) => t.startsWith("อธิบายกลับได้ถูกต้อง")).length },
  };
}
const fmtDec = (v, d = 2) => (v === null || v === undefined ? "–" : v.toLocaleString("th-TH", { minimumFractionDigits: d, maximumFractionDigits: d }));
export function fmtHours(h) {
  if (h === null || h === undefined) return "–";
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} นาที`;
  if (h < 48) return `${h.toFixed(h < 10 ? 1 : 0)} ชม.`;
  return `${(h / 24).toFixed(1)} วัน`;
}
function indicatorsHtml(x) {
  const tile = (color, icon, label, value, sub, extra = "") => `
      <div class="card card-pad anim-in kpi-card ind-tile" style="--kpi:${color}">
        <span class="kpi-ico" aria-hidden="true">${ico(icon)}</span>
        <p class="text-xs font-semibold text-slate-500">${label}</p>
        <p class="kpi-value ind-value mt-1">${value}</p>
        ${extra}
        <p class="text-xs text-slate-500 mt-1 tabular-nums">${sub}</p>
      </div>`;
  const covSub = x.wardFiltered ? "คิดทั้งโรงพยาบาล — เลือก “ทุกหอผู้ป่วย / เภสัชกรทุกคน”"
    : !x.months.length ? "ช่วงเวลานี้ยังไม่เริ่ม"
    : x.missingMonths.length === x.months.length ? "ยังไม่ได้กรอกยอดผู้ป่วยรับใหม่ (ตั้งค่า → ยอดรับใหม่)"
    : `${fmtInt(x.coverAns)} AN ÷ รับใหม่ ${fmtInt(x.admissions)} ราย${x.missingMonths.length ? ` • ${ico("alert")} ขาดยอด ${x.missingMonths.length} เดือน` : ""}`;
  return `
    <h3 id="dQuality" class="section-title mb-2 mt-1">${ico("target")} ตัวชี้วัดคุณภาพการบริบาล</h3>
    <div class="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 mb-3" id="dIndicators">
      ${tile("#0E7C78", "alert", "DRP ต่อผู้ป่วย 1 ราย", x.drpPerPatient === null ? "–" : `<span data-count="${x.drpPerPatient.toFixed(2)}" data-dec="2">${fmtDec(x.drpPerPatient)}</span>`, `${fmtInt(x.drpCount)} DRP ÷ ${fmtInt(x.patients)} AN • ผู้ป่วยที่พบ DRP ${fmtDec(x.drpPerDrpPatient)} ต่อราย`)}
      ${tile("#0284C7", "patient", "ความครอบคลุมการบริบาล", x.coverage === null ? "–" : `<span data-count="${x.coverage.toFixed(1)}" data-dec="1">${x.coverage.toFixed(1)}</span>%`, covSub, x.coverage === null ? "" : `<div class="kpi-meter" aria-hidden="true"><span style="width:${Math.min(100, x.coverage).toFixed(1)}%"></span></div>`)}
      ${tile("#7C3AED", "clock", "เวลาเฉลี่ยจนได้ผลตอบรับ", fmtHours(x.waitAvg), x.waitN ? `มัธยฐาน ${fmtHours(x.waitMedian)} • ภายใน 24 ชม. ${formatPercent(x.within24, x.waitN)} (${x.waitN} เคส)` : "ยังไม่มีเคสที่อัปเดตจาก Pending")}
      ${tile("#D97706", "hourglass", "เคส Pending ค้างนาน", `<span class="${x.overdue[48] ? "text-rose-600" : ""}">${fmtInt(x.overdue[24])}</span> <span class="text-lg text-slate-400">/</span> <span class="${x.overdue[48] ? "text-rose-600" : ""}">${fmtInt(x.overdue[48])}</span>`, `เกิน 24 ชม. / เกิน 48 ชม. • Pending ทั้งหมด ${fmtInt(x.pending)}`)}
      ${tile("#15803D", "trend", "ผู้ป่วยดีขึ้นหลังการบริบาล", x.improvedRate === null ? "–" : `<span data-count="${x.improvedRate.toFixed(1)}" data-dec="1">${x.improvedRate.toFixed(1)}</span>%`, x.coAssessed ? `ดีขึ้น ${x.co.Improved} จาก ${x.coAssessed} เคสที่ประเมิน • ยังไม่ประเมิน ${x.coNone}` : `ยังไม่มีการบันทึกผลลัพธ์ทางคลินิก (${x.coBase} เคสรอประเมิน)`)}
      ${tile("#A16207", "coin", "มูลค่าที่ประหยัดได้", x.costTotal ? `<span data-count="${Math.round(x.costTotal)}">${fmtInt(Math.round(x.costTotal))}</span> <span class="text-sm font-normal text-slate-500">บาท</span>` : "–", x.costCases ? `${x.costCases} เคส • ลดค่ายา ${fmtInt(x.costBy.Direct)} • หลีกเลี่ยงค่ารักษา ${fmtInt(x.costBy.Avoidance)}` : "ยังไม่มีการบันทึกมูลค่า")}
    </div>
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-3">
      <div class="card card-pad">
        <h3 class="section-title mb-2">${ico("search")} สัดส่วนช่องทางที่พบปัญหา</h3>
        <div class="chart-box chart-box-sm"><canvas id="chSrc" role="img" aria-label="กราฟโดนัทสัดส่วนช่องทางที่พบปัญหา: ${x.sources.map((s) => `${s.short} ${s.n}`).join(", ")}"></canvas></div>
        ${legendHtml("src", srcRows(x))}
      </div>
      <div class="card card-pad">
        <h3 class="section-title mb-1">${ico("up")} ผลลัพธ์ทางคลินิก</h3>
        <p class="text-xs text-slate-500 mb-2 tabular-nums">เคสที่มี DRP และได้ผลตอบรับแล้ว ${fmtInt(x.coBase)} เคส</p>
        ${miniBars([...CLINICAL_OUTCOMES.map((o) => [[o.icon, o.short], x.co[o.value], o.color]), ["ยังไม่ประเมิน", x.coNone, "#CBD5E1"]])}
      </div>
      <div class="card card-pad">
        <h3 class="section-title mb-1">${ico("patient")} กลุ่มอายุผู้ป่วย</h3>
        <p class="text-xs text-slate-500 mb-2 tabular-nums">ระบุอายุ ${fmtInt(x.ageKnown)} จาก ${fmtInt(x.patients)} AN${x.ageMedian !== null ? ` • มัธยฐาน ${Math.round(x.ageMedian)} ปี` : ""} • CrCl &lt; 30: ${fmtInt(x.crclLow)} AN</p>
        ${miniBars([...x.ageGroups.map((g, i) => [g.label, g.n, ["#0891B2", "#0E8E88", "#F59E0B", "#E11D48"][i]]), ["ไม่ระบุอายุ", x.patients - x.ageKnown, "#CBD5E1"]])}
      </div>
      ${x.medrec.n || x.discharge.n ? `
      <div class="card card-pad lg:col-span-3">
        <h3 class="section-title mb-2">${ico("clip")} Med Rec & ให้คำปรึกษาก่อนจำหน่าย</h3>
        <div class="flex flex-wrap gap-2 text-sm tabular-nums">
          <span class="stat-chip"><span>${ico("swap")} Med Rec</span><b>${fmtInt(x.medrec.n)}</b></span>
          <span class="stat-chip"><span>ยาเดิมที่ทบทวน</span><b>${fmtInt(x.medrec.homeMeds)}</b></span>
          <span class="stat-chip"><span>ความคลาดเคลื่อนที่พบ</span><b>${fmtInt(x.medrec.disc)}</b></span>
          <span class="stat-chip"><span>% เคสที่พบความคลาดเคลื่อน</span><b>${formatPercent(x.medrec.withDisc, x.medrec.n)}</b></span>
          <span class="stat-chip"><span>${ico("box")} ให้คำปรึกษาก่อนจำหน่าย</span><b>${fmtInt(x.discharge.n)}</b></span>
          <span class="stat-chip"><span>ยากลับบ้าน</span><b>${fmtInt(x.discharge.meds)}</b></span>
          <span class="stat-chip"><span>Teach-back ถูกต้อง</span><b>${formatPercent(x.discharge.tbOk, x.discharge.tbN)}</b></span>
        </div>
      </div>` : ""}
    </div>`;
}
/** ตารางเปรียบเทียบสำหรับรายงาน PDF — เฉพาะเมื่อเปิดการเทียบไว้ */
function compareForReport(s) {
  const d = compareData(s);
  if (!d) return null;
  const v = (x, k) => (x[k] === null ? "–" : x.pct ? `${x[k].toFixed(1)}%` : fmtInt(x[k]));
  return { name: PREV_NAME[filters.periodType], span: cmpSpan(d.c), partial: !!d.c.upTo, rows: d.rows.map((x) => [x.label, v(x, "prev"), v(x, "now"), deltaText(x).text]), lines: compareLines(s) };
}
/** บรรทัดเปรียบเทียบในข้อความสรุป — เฉพาะเมื่อเปิดการเทียบไว้ */
function compareLines(s) {
  const d = compareData(s);
  if (!d) return [];
  const v = (x, k) => (x[k] === null ? "–" : x.pct ? `${x[k].toFixed(1)}%` : fmtInt(x[k]));
  return [`เทียบกับ${PREV_NAME[filters.periodType]} (${cmpSpan(d.c)})`, ...d.rows.map((x) => `• ${x.label}: ${v(x, "prev")} → ${v(x, "now")} (${deltaText(x).text})`)];
}
function kpiSummaryText(s) {
  const r = currentRange();
  return [
    `📊 สรุปผลงานการบริบาลทางเภสัชกรรมผู้ป่วยใน (WardRx)${isDemo() ? " [DEMO]" : ""}`,
    `ช่วงเวลา: ${r.label} (${formatServiceDate(r.start)} – ${formatServiceDate(r.end)}) | Ward: ${filters.ward || "ทั้งหมด"} | เภสัชกร: ${filters.pharmacist || "ทั้งหมด"}`,
    `• จำนวน Intervention ทั้งหมด: ${fmtInt(s.total)} ครั้ง (ผู้ป่วย ${fmtInt(s.anCount)} AN)`,
    `• อัตราการยอมรับของแพทย์: ${s.acceptRate === null ? "– (ยังไม่มีผลตอบรับ)" : s.acceptRate.toFixed(1) + "%"} (Accepted ${s.byOutcome.Accepted} + Modified ${s.byOutcome.Modified} จาก ${s.responded} รายการที่มีผลตอบรับ; Rejected ${s.byOutcome.Rejected}; รอติดตาม ${s.byOutcome.Pending})`,
    `• HAD: ${s.had} | Renal Dose: ${s.renal} | AMS: ${s.ams} | Warfarin: ${s.warfarin}`,
    `• Refer รพ.แม่ข่าย: ${s.refer} | ADR: ${s.adr} | Insulin: ${s.insulin} | เตรียมจำหน่าย (Discharge): ${s.discharge}`,
    `• ป้องกันอันตรายรุนแรง (ระดับ 3): ${s.sev3} ครั้ง`,
    `• ADR/แพ้ยา: ${s.insights.adr} เคส (Naranjo: Definite ${s.insights.levels.Definite}, Probable ${s.insights.levels.Probable}, Possible ${s.insights.levels.Possible}, Doubtful ${s.insights.levels.Doubtful}) | ออกบัตรแพ้ยา ${s.insights.actions.get("ออกบัตรแพ้ยา") ?? 0} | รายงาน HPVC ${s.insights.actions.get("รายงาน ADR (HPVC)") ?? 0}`,
    `• DDI: ${s.insights.ddi} เคส (${[...s.insights.ddiLevels.entries()].map(([k, v]) => `${k} ${v}`).join(", ")})`,
    `• SOAP Note: ${s.insights.soap} ครั้ง (ผู้ป่วย ${s.insights.soapAn} AN)`,
    `ผลงานตามบทบาท`,
    ...roleLines(s.roles),
    ...indicatorSummaryLines(s.ind),
    ...compareLines(s),
    ...(isUnsure() ? ["⚠️ ตัวเลขอาจไม่ครบ: คัดลอกขณะที่ระบบยังดึงข้อมูลไม่เสร็จหรือออฟไลน์"] : []),
  ].join("\n");
}
export function indicatorSummaryLines(x) {
  if (!x) return [];
  const srcTotal = x.sources.reduce((a, s) => a + s.n, 0);
  return [
    `• DRP ต่อผู้ป่วย 1 ราย: ${fmtDec(x.drpPerPatient)} (${x.drpCount} DRP ÷ ${x.patients} AN)`,
    `• ความครอบคลุมการบริบาล: ${x.coverage === null ? "– (ยังไม่มียอดผู้ป่วยรับใหม่ / มีตัวกรอง)" : `${x.coverage.toFixed(1)}% (${x.coverAns} AN ÷ รับใหม่ ${x.admissions} ราย${x.missingMonths.length ? `; ขาดยอด ${x.missingMonths.length} เดือน` : ""})`}`,
    `• เวลาเฉลี่ยจนได้ผลตอบรับ: ${fmtHours(x.waitAvg)} (มัธยฐาน ${fmtHours(x.waitMedian)}, ${x.waitN} เคส) | Pending ค้าง > 24 ชม. ${x.overdue[24]} • > 48 ชม. ${x.overdue[48]}`,
    `• ช่องทางที่พบปัญหา: ${x.sources.map((s) => `${s.short} ${s.n} (${formatPercent(s.n, srcTotal)})`).join(", ")}`,
    `• ผลลัพธ์ทางคลินิก: ดีขึ้น ${x.co.Improved} • คงที่ ${x.co.Unchanged} • แย่ลง ${x.co.Worsened} • ติดตามไม่ได้ ${x.co.Unknown} • ยังไม่ประเมิน ${x.coNone}${x.improvedRate === null ? "" : ` (ดีขึ้น ${x.improvedRate.toFixed(1)}%)`}`,
    `• มูลค่าที่ประหยัดได้: ${fmtBaht(x.costTotal)} (${x.costCases} เคส; ลดค่ายา ${fmtBaht(x.costBy.Direct)}, หลีกเลี่ยงค่ารักษา ${fmtBaht(x.costBy.Avoidance)})`,
    ...(x.medrec.n || x.discharge.n ? [`• Med Rec ${x.medrec.n} ครั้ง (พบความคลาดเคลื่อน ${x.medrec.disc} รายการ) | ให้คำปรึกษาก่อนจำหน่าย ${x.discharge.n} ครั้ง (Teach-back ถูกต้อง ${formatPercent(x.discharge.tbOk, x.discharge.tbN)})`] : []),
  ];
}

/* ---------- Render ---------- */
function renderBody() {
  if (!el.body) return;
  dirty = false;
  const r = currentRange();
  el.periodLabel.textContent = `${r.label} • ${formatServiceDate(r.start)} – ${formatServiceDate(r.end)}${filters.ward ? " • " + filters.ward : ""}${filters.pharmacist ? " • " + filters.pharmacist : ""}`;
  if (!rangeLoaded) {
    destroyAllCharts();
    el.body.innerHTML = `
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">${Array.from({ length: 4 }, () => `<div class="card card-pad"><div class="skeleton h-4 w-24 mb-3"></div><div class="skeleton h-8 w-16"></div></div>`).join("")}</div>
      <div class="grid lg:grid-cols-2 gap-3">${Array.from({ length: 2 }, () => `<div class="card card-pad"><div class="skeleton h-64 w-full"></div></div>`).join("")}</div>`;
    return;
  }
  renderFilterOptions();
  const list = rangeLogs.filter((l) => (!filters.ward || l.ward === filters.ward) && (!filters.pharmacist || l.pharmacistName === filters.pharmacist));
  const s = computeStats(list);
  const soaps = rangeSoaps.filter((n) => (!filters.ward || n.ward === filters.ward) && (!filters.pharmacist || n.pharmacistName === filters.pharmacist));
  s.insights = computeInsights(list, soaps);
  s.ind = computeIndicators(list, r, { wardFiltered: !!filters.ward, pharmFiltered: !!filters.pharmacist });
  s.list = list;
  s.roles = roleStats(list);
  s.roleSoapOnly = new Set(soaps.map((n) => n.an).filter((an) => !list.some((l) => l.an === an))).size;
  lastStats = s;
  destroyAllCharts();
  if (!s.total) {
    el.body.innerHTML = `<div id="dUnsure"></div>${emptyState("📊", "ยังไม่มีข้อมูลในช่วงเวลา/ตัวกรองนี้", "ลองเปลี่ยนช่วงเวลา หอผู้ป่วย หรือเภสัชกร")}`;
    paintUnsure();
    return;
  }
  const acceptTxt = s.acceptRate === null ? "–" : `${s.acceptRate.toFixed(1)}%`;
  if (cmp.on) loadCompare();
  el.body.innerHTML = `
    <div id="dUnsure"></div>
    ${rangeLogs.length >= RANGE_LIMIT || rangeSoaps.length >= RANGE_LIMIT ? `<p class="cmp-note is-bad mb-3" role="alert">ช่วงนี้มีบันทึกมากกว่า ${fmtInt(RANGE_LIMIT)} รายการ — ตัวเลขนับเฉพาะ ${fmtInt(RANGE_LIMIT)} รายการล่าสุด เลือกช่วงที่สั้นลงเพื่อให้ครบ</p>` : ""}
    ${navHtml()}
    <!-- ผลงานตามบทบาท -->
    ${roleHtml(s, r)}
    ${compareHtml(s)}

    <!-- KPI -->
    <div id="dKpi" class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
      <div class="card card-pad anim-in kpi-card" style="--kpi:#0E7C78">
        <span class="kpi-ico" aria-hidden="true">${ico("pill")}</span>
        <p class="text-xs font-semibold text-slate-500">Total Interventions</p>
        <p class="kpi-value text-slate-900 mt-1"><span data-count="${s.total}">${fmtInt(s.total)}</span></p>
        <p class="text-xs text-slate-500 mt-1 tabular-nums">${fmtInt(s.anCount)} AN • เภสัชกร ${s.pharmCount} คน</p>
      </div>
      <div class="card card-pad anim-in kpi-card" style="--kpi:#15803D">
        <span class="kpi-ico" aria-hidden="true">${ico("check")}</span>
        <p class="text-xs font-semibold text-slate-500">Physician Acceptance Rate</p>
        <p class="kpi-value text-green-700 mt-1">${s.acceptRate === null ? acceptTxt : `<span data-count="${s.acceptRate.toFixed(1)}" data-dec="1">${s.acceptRate.toFixed(1)}</span>%`}</p>
        ${s.acceptRate === null ? "" : `<div class="kpi-meter" aria-hidden="true"><span style="width:${Math.min(100, s.acceptRate).toFixed(1)}%"></span></div>`}
        <p class="text-xs text-slate-500 mt-1 tabular-nums">(A ${s.byOutcome.Accepted} + M ${s.byOutcome.Modified}) / ${s.responded} • ไม่นับ Pending ${s.byOutcome.Pending}</p>
      </div>
      <div class="card card-pad anim-in kpi-card" style="--kpi:#D97706">
        <span class="kpi-ico" aria-hidden="true">${ico("alert")}</span>
        <p class="text-xs font-semibold text-slate-500">HAD & Renal Dosing</p>
        <p class="kpi-value text-amber-600 mt-1"><span data-count="${s.had}">${fmtInt(s.had)}</span> <span class="text-lg text-slate-400">/</span> <span data-count="${s.renal}">${fmtInt(s.renal)}</span></p>
        <p class="text-xs text-slate-500 mt-1">${ico("alert")} HAD • ${ico("kidney")} Renal Dose</p>
      </div>
      <div class="card card-pad anim-in kpi-card" style="--kpi:#E11D48">
        <span class="kpi-ico" aria-hidden="true">${ico("shield")}</span>
        <p class="text-xs font-semibold text-slate-500">Severe Harm Prevented (ระดับ 3)</p>
        <p class="kpi-value text-rose-600 mt-1"><span data-count="${s.sev3}">${fmtInt(s.sev3)}</span></p>
        <p class="text-xs text-slate-500 mt-1 tabular-nums">${formatPercent(s.sev3, s.total)} ของทั้งหมด • ระดับ 2: ${s.sev2}</p>
      </div>
    </div>

    <!-- ตัวชี้วัดคุณภาพการบริบาล -->
    ${indicatorsHtml(s.ind)}

    <!-- Risk strip -->
    <div class="card card-pad mb-3">
      <div class="flex flex-wrap gap-2 text-sm tabular-nums">
        ${[["🦠 AMS", s.ams], ["🩸 Warfarin", s.warfarin], ["🚑 Refer", s.refer], ["🩺 ADR", s.adr, "allergy"], ["💉 Insulin", s.insulin], ["📦 Discharge", s.discharge], ["⏳ Pending", s.byOutcome.Pending]]
          .map(([k, v, i]) => `<span class="stat-chip ${v ? "" : "is-zero"}"><span>${i ? `${ico(i)} ${k.split(" ")[1]}` : icoText(k)}</span><b>${fmtInt(v)}</b></span>`).join("")}
      </div>
    </div>

    <!-- Charts -->
    <div id="dCharts" class="grid grid-cols-1 lg:grid-cols-2 gap-3 mb-3">
      <div class="card card-pad">
        <h3 class="section-title mb-2">DRP & Intervention ตามหอผู้ป่วย</h3>
        <div class="chart-box"><canvas id="chWard" role="img" aria-label="กราฟแท่งจำนวน DRP และ Intervention แยกตามหอผู้ป่วย"></canvas></div>
      </div>
      <div class="card card-pad">
        <h3 class="section-title mb-2">สัดส่วนประเภทปัญหา (DRP)</h3>
        <div class="donut"><div class="chart-box"><canvas id="chDrp" role="img" aria-label="กราฟโดนัทสัดส่วนประเภท DRP"></canvas></div>
        ${legendHtml("drp", drpRows(s))}</div>
      </div>
      <div class="card card-pad">
        <h3 class="section-title mb-2">ประเภทการจัดการของเภสัชกร</h3>
        <div class="chart-box" style="--ch:${INTERVENTIONS.length * 28 + 34}px"><canvas id="chInt" role="img" aria-label="กราฟแท่งแนวนอนประเภทการจัดการ"></canvas></div>
      </div>
      <div class="card card-pad">
        <h3 class="section-title mb-2">Workload ตามเภสัชกร (ผลการตอบรับ)</h3>
        <div class="chart-box" style="--ch:${Math.max(280, Math.min(12, s.pharm.size) * 32 + 80)}px"><canvas id="chPharm" role="img" aria-label="กราฟแท่งซ้อนจำนวนเคสและผลการตอบรับแยกตามเภสัชกร"></canvas></div>
      </div>
    </div>

    <!-- ข้อมูลจากแบบฟอร์ม DRP & SOAP -->
    <div id="dSafety">${insightsHtml(s.insights)}</div>

    <!-- Workload table + Top drugs -->
    <div id="dTeam" class="grid grid-cols-1 lg:grid-cols-2 gap-3 mb-3">
      <div class="card card-pad overflow-x-auto">
        <h3 class="section-title mb-2">${ico("users")} สรุปภาระงานรายเภสัชกร</h3>
        <table class="w-full text-sm">
          <thead><tr class="text-left text-xs text-slate-500 border-b border-slate-200"><th class="py-2 pr-2">เภสัชกร</th><th class="py-2 px-2 text-right">เคส</th><th class="py-2 px-2 text-right">ยอมรับ</th><th class="py-2 px-2 text-right">Pending</th><th class="py-2 px-2 text-right">ระดับ 3</th><th class="py-2 pl-2 text-right">SOAP</th></tr></thead>
          <tbody>${[...s.pharm.entries()].sort((a, b) => b[1].total - a[1].total).map(([name, v]) => `
            <tr class="border-b border-slate-100 last:border-0">
              <td class="py-2 pr-2 font-medium">${escapeHtml(name)}</td>
              <td class="py-2 px-2 text-right tabular-nums">${v.total}</td>
              <td class="py-2 px-2 text-right tabular-nums">${formatPercent(v.drpAccepted, v.drpResponded)}</td>
              <td class="py-2 px-2 text-right tabular-nums">${v.Pending ? `<span class="badge badge-pending">${v.Pending}</span>` : "0"}</td>
              <td class="py-2 px-2 text-right tabular-nums">${v.sev3}</td>
              <td class="py-2 pl-2 text-right tabular-nums">${s.insights.soapByPharm.get(name) ?? 0}</td>
            </tr>`).join("")}</tbody>
        </table>
      </div>
      <div class="card card-pad overflow-x-auto">
        <h3 class="section-title mb-2">${ico("pill")} Top 5 ยาที่มีการบริบาล</h3>
        <table class="w-full text-sm">
          <thead><tr class="text-left text-xs text-slate-500 border-b border-slate-200"><th class="py-2 pr-2">#</th><th class="py-2 pr-2">ยา</th><th class="py-2 px-2 text-right">เคส</th><th class="py-2 pl-2 text-right">ยอมรับ</th></tr></thead>
          <tbody>${[...s.drugs.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 5).map(([name, v], i) => `
            <tr class="border-b border-slate-100 last:border-0">
              <td class="py-2 pr-2 text-slate-400 tabular-nums">${i + 1}</td>
              <td class="py-2 pr-2 font-medium">${escapeHtml(name)} ${v.had ? `<span class="badge badge-had">HAD</span>` : ""} ${v.ams ? `<span class="badge badge-modified">AMS</span>` : ""}</td>
              <td class="py-2 px-2 text-right tabular-nums">${v.total}</td>
              <td class="py-2 pl-2 text-right tabular-nums">${formatPercent(v.accepted, v.responded)}</td>
            </tr>`).join("")}</tbody>
        </table>
        <div class="mt-3 rounded-xl bg-teal-50 border border-teal-100 p-3 text-sm">
          <p class="font-bold text-teal-900">${ico("germ")} สรุป AMS / ยาปฏิชีวนะ</p>
          <p class="text-teal-900/90 tabular-nums mt-0.5">${s.ams} เคส • ยอมรับ ${formatPercent(s.amsAccepted, s.amsResponded)}${s.amsDrugs.length ? ` • ยาที่พบบ่อย: ${s.amsDrugs.map(([n, c]) => `${escapeHtml(n)} (${c})`).join(", ")}` : ""}</p>
        </div>
      </div>
    </div>

    <!-- Highlight cases (คำนวณอัตโนมัติ) -->
    <div id="dStars" class="card card-pad hl-board">
      <div class="flex flex-wrap items-end justify-between gap-2 mb-3">
        <div>
          <h3 class="section-title">${ico("star")} เคสผลงานเด่น — แนะนำนำเสนอ <span class="text-xs font-normal text-slate-500">(${s.highlights.length})</span></h3>
          <p class="text-xs text-slate-500 mt-0.5">ระบบคัดเลือกอัตโนมัติจากความรุนแรงที่ป้องกันได้ ผลการตอบรับ ผู้ป่วยดีขึ้นจริง มูลค่าที่ประหยัดได้ ยาเสี่ยงสูง และความครบของการบันทึก (คะแนน ≥ ${HIGHLIGHT_MIN})</p>
        </div>
      </div>
      ${s.highlights.length ? `<div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3" id="dHighlights">${s.highlights.slice(0, 9).map((l, i) => {
        const h = s.hlInfo.get(l.id) ?? { score: 0, reasons: [] };
        const pct = Math.min(100, Math.round((h.score / 12) * 100));
        return `
        <article class="hl-card${i < 3 ? " is-top" : ""}" style="--i:${i}">
          <div class="flex items-center gap-2">
            <span class="hl-rank" aria-label="อันดับ ${i + 1}">${i + 1}</span>
            <span class="font-bold tabular-nums">AN ${escapeHtml(l.an)}</span><span class="text-xs text-slate-500 truncate">${escapeHtml(l.ward)}</span>
            <span class="ml-auto badge ${outcomeMeta(l.outcomeStatus).badge}">${escapeHtml(outcomeMeta(l.outcomeStatus).short)}</span>
          </div>
          <div class="hl-score" title="คะแนนเคสเด่น ${h.score}"><span class="hl-score-bar"><i style="width:${pct}%"></i></span><b class="tabular-nums">${h.score}</b><small>คะแนน</small></div>
          <p class="font-semibold">${ico("pill")} ${escapeHtml(l.drugName)} <span class="badge badge-sev${l.severityLevel}">ระดับ ${l.severityLevel}</span></p>
          <p class="text-xs text-slate-600">${escapeHtml(l.drpCategories.join(", ") || (l.techChecks?.length ? "ประเมินเทคนิคการใช้ยาเทคนิคพิเศษ" : "-"))}</p>
          <div class="hl-why">${h.reasons.map((r) => `<span>${escapeHtml(r)}</span>`).join("")}</div>
          ${l.clinicalValues ? `<p class="text-xs tabular-nums">${ico("scope")} ${escapeHtml(l.clinicalValues)}</p>` : ""}
          ${l.clinicalNote ? `<p class="text-xs text-slate-600 line-clamp-3">${escapeHtml(l.clinicalNote)}</p>` : ""}
          <div class="flex items-center gap-2 pt-1 mt-auto"><span class="text-xs text-slate-500 mr-auto">${ico("user")} ${escapeHtml(l.pharmacistName)} • ${escapeHtml(formatServiceDate(l.serviceDate))}</span>
            <button type="button" class="btn btn-ghost btn-sm no-present" data-copy-hl="${escapeHtml(l.id)}">${ico("send")} คัดลอก</button></div>
        </article>`;
      }).join("")}</div>` : `<p class="text-sm text-slate-500">ยังไม่มีเคสที่เข้าเกณฑ์เคสผลงานเด่นในช่วงนี้ — เคสที่ป้องกันอันตรายรุนแรง แพทย์ยอมรับ และบันทึกผลลัพธ์/รายละเอียดครบ จะขึ้นที่นี่อัตโนมัติ</p>`}
    </div>`;
  el.body.querySelector("#dRoles").addEventListener("click", (e) => {
    const an = e.target.closest("[data-an]"), by = e.target.closest("[data-roleby]");
    if (an) ctx.openAnThread?.(an.dataset.an);
    if (!by) return;
    roleBy = by.dataset.roleby;
    el.body.querySelectorAll("[data-roleby]").forEach((b) => b.setAttribute("aria-pressed", String(b === by)));
    el.body.querySelector("#dRoleTable").innerHTML = roleTableHtml(s, r);
  });
  el.body.querySelector("#dHighlights")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-copy-hl]");
    if (!b) return;
    const l = s.highlights.find((x) => x.id === b.dataset.copyHl);
    if (l) copyTextWithFeedback(formatHandoverLogText(l), b, toast);
  });
  renderCharts(s);
  animateCounts(el.body);
  watchBars(el.body);
  spySections();
}

/** ตัวเลข KPI วิ่งจากค่าที่แสดงอยู่เดิมไปค่าใหม่ (ครั้งแรกเริ่มจาก 0 · ค่าสุดท้ายถูกเขียนไว้ใน HTML แล้ว — ปิดแอนิเมชันได้ด้วย reduced motion) */
let lastCounts = [];
function animateCounts(root) {
  const before = lastCounts;
  lastCounts = [...root.querySelectorAll("[data-count]")].map((n) => Number(n.dataset.count) || 0);
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
  const nodes = [...root.querySelectorAll("[data-count]")], keep = before.length === nodes.length;
  const items = nodes.map((n, i) => ({ n, from: keep ? before[i] : 0, to: lastCounts[i], dec: Number(n.dataset.dec || 0) })).filter((it) => it.from !== it.to);
  if (!items.length) return;
  const fmt = (v, dec) => v.toLocaleString("th-TH", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const t0 = performance.now(), dur = 750;
  const step = (t) => {
    const k = Math.max(0, Math.min(1, (t - t0) / dur)); // เวลาเฟรมแรกอาจมาก่อน t0 → ไม่ให้ตัวเลขติดลบ
    const e = 1 - Math.pow(1 - k, 3);
    for (const it of items) if (it.n.isConnected) it.n.textContent = fmt(k < 1 ? it.from + (it.to - it.from) * e : it.to, it.dec);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------- Charts ---------- */
const chartQueue = new Map(); // กราฟที่รอวาด: วาดทีละรูปเพื่อให้หน้าขึ้นทันที (พิมพ์ = วาดให้ครบก่อน)
let chartTimer = 0;
function drawNext() {
  chartTimer = 0;
  const [key, draw] = chartQueue.entries().next().value ?? [];
  if (!draw) return;
  chartQueue.delete(key);
  draw();
  if (chartQueue.size) chartTimer = setTimeout(drawNext, 0);
}
function flushCharts() { while (chartQueue.size) { clearTimeout(chartTimer); drawNext(); } clearTimeout(chartTimer); chartTimer = 0; }
function destroyChart(key) {
  chartQueue.delete(key);
  const c = charts.get(key);
  if (c) { try { c.destroy(); } catch { /* ignore */ } charts.delete(key); }
}
function destroyAllCharts() {
  [...charts.keys(), ...chartQueue.keys()].forEach(destroyChart);
}
function makeChart(key, canvasId, config) {
  destroyChart(key);
  chartQueue.set(key, () => drawChart(key, canvasId, config));
  if (!chartTimer) chartTimer = setTimeout(drawNext, 0);
}
function drawChart(key, canvasId, config) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  if (typeof window.Chart !== "function") {
    canvas.parentElement.innerHTML = `<div class="chart-empty">โหลด Chart.js ไม่ได้ — แสดงตารางสรุปแทน</div>`;
    return;
  }
  const existing = window.Chart.getChart?.(canvas);
  if (existing) existing.destroy();
  try {
    charts.set(key, new window.Chart(canvas, config));
  } catch (err) {
    console.error(err);
    canvas.parentElement.innerHTML = `<div class="chart-empty">แสดงกราฟไม่สำเร็จ</div>`;
  }
}
const truncate = (s, n = 22) => (String(s).length > n ? String(s).slice(0, n - 1) + "…" : String(s));

function baseOptions(extra = {}) {
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: reduce ? false : {
      duration: 700, easing: "easeOutQuart",
      delay: (c) => (c.type === "data" && c.mode === "default" ? c.dataIndex * 45 + c.datasetIndex * 90 : 0),
    },
    plugins: {
      legend: { labels: { color: INK, boxWidth: 12, boxHeight: 12, usePointStyle: true, pointStyle: "rectRounded", font: { size: 12 * textScale() } } },
      tooltip: { backgroundColor: "#0f172a", padding: 10, cornerRadius: 10, titleFont: { weight: "700" }, bodyFont: { size: 12 * textScale() } },
    },
    ...extra,
  };
}
/** ไล่สีแท่งกราฟ (scriptable) — สีเข้มที่ปลายแท่ง */
const grad = (c1, c2, horizontal = false) => (ctx) => {
  const { chart } = ctx;
  const a = chart.chartArea;
  if (!a) return c1;
  const g = horizontal ? chart.ctx.createLinearGradient(a.left, 0, a.right, 0) : chart.ctx.createLinearGradient(0, a.bottom, 0, a.top);
  g.addColorStop(0, c2);
  g.addColorStop(1, c1);
  return g;
};
/** ตัวเลขรวมกลางโดนัท */
const centerTotal = (total) => ({
  id: "centerTotal",
  afterDraw(chart) {
    const m = chart.getDatasetMeta(0)?.data?.[0];
    if (!m) return;
    const { ctx } = chart;
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = INK_STRONG;
    ctx.font = '800 26px "Sora", "Bai Jamjuree", sans-serif';
    ctx.fillText(total.toLocaleString("th-TH"), m.x, m.y - 8);
    ctx.fillStyle = INK_MUTED;
    ctx.font = '500 12px "Plus Jakarta Sans", "IBM Plex Sans Thai", sans-serif';
    ctx.fillText("ปัญหา DRP", m.x, m.y + 14);
    ctx.restore();
  },
});
/** ค่าที่ปลายแท่งแนวนอน */
const barValues = {
  id: "barValues",
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    ctx.save();
    ctx.fillStyle = INK; ctx.textBaseline = "middle"; ctx.textAlign = "left";
    ctx.font = '700 12px "Plus Jakarta Sans", "IBM Plex Sans Thai", sans-serif';
    chart.getDatasetMeta(0).data.forEach((b, i) => { const v = chart.data.datasets[0].data[i]; if (v) ctx.fillText(v.toLocaleString("th-TH"), b.x + 6, b.y); });
    ctx.restore();
  },
};
function renderCharts(s, { print = false } = {}) {
  setChartPalette(!print && isDark()); // พิมพ์ = พื้นขาวเสมอ
  if (typeof window.Chart === "function") {
    window.Chart.defaults.font.family = '"Plus Jakarta Sans", "IBM Plex Sans Thai", system-ui, sans-serif';
    window.Chart.defaults.font.size = 12 * textScale();
    window.Chart.defaults.color = INK_MUTED;
  }
  const axis = (horizontal = false) => ({
    x: { grid: { display: horizontal, color: GRID }, border: { display: false }, ticks: { color: INK_MUTED, precision: 0 }, beginAtZero: true, stacked: false },
    y: { grid: { display: !horizontal, color: GRID }, border: { display: false }, ticks: { color: INK_MUTED, precision: 0 }, beginAtZero: true },
  });

  // 1) Ward bar (grouped: DRP vs Intervention)
  const wardEntries = [...s.wards.entries()].sort((a, b) => b[1].cases - a[1].cases);
  makeChart("ward", "chWard", {
    type: "bar",
    data: {
      labels: wardEntries.map(([w]) => truncate(w, 16)),
      datasets: [
        { label: "DRP", data: wardEntries.map(([, v]) => v.drp), backgroundColor: grad("#0A6F6C", "#35B6AC"), hoverBackgroundColor: "#0A6F6C", borderRadius: 8, borderSkipped: "bottom", maxBarThickness: 28 },
        { label: "Intervention", data: wardEntries.map(([, v]) => v.int), backgroundColor: grad("#E0764F", "#F7C2AD"), hoverBackgroundColor: "#E0764F", borderRadius: 8, borderSkipped: "bottom", maxBarThickness: 28 },
      ],
    },
    options: baseOptions({ scales: axis(false), plugins: { ...baseOptions().plugins, tooltip: { ...baseOptions().plugins.tooltip, callbacks: { title: (items) => wardEntries[items[0].dataIndex]?.[0] ?? "" } } } }),
  });

  // 2) DRP doughnut (ลำดับสีคงที่ตามลำดับหมวด DRP)
  const drpOrder = drpRows(s);
  makeChart("drp", "chDrp", {
    type: "doughnut",
    data: {
      labels: drpOrder.map((d) => d.label),
      datasets: [{ data: drpOrder.map((d) => d.n), backgroundColor: drpOrder.map((d) => d.color), borderColor: SURFACE, borderWidth: 3, borderRadius: 6, hoverOffset: 8 }],
    },
    plugins: [centerTotal(drpOrder.reduce((a, d) => a + d.n, 0))],
    options: baseOptions({
      cutout: "66%",
      plugins: {
        ...baseOptions().plugins,
        legend: { display: false }, // คำอธิบายเป็นข้อความใต้/ข้างกราฟ (legendHtml)
        tooltip: { ...baseOptions().plugins.tooltip, callbacks: { label: (c) => ` ${c.label}: ${c.parsed} (${formatPercent(c.parsed, s.total)} ของเคส)` } },
      },
    }),
  });

  // 3) Intervention types (horizontal)
  const intOrder = INTERVENTIONS.map((d) => ({ ...d, n: s.ints.get(d.value) ?? 0 })).sort((a, b) => b.n - a.n);
  const intAxis = axis(true);
  intAxis.x.grace = "8%";
  intAxis.y.ticks = { ...intAxis.y.ticks, autoSkip: false };
  makeChart("int", "chInt", {
    type: "bar", plugins: [barValues],
    data: { labels: intOrder.map((d) => d.short), datasets: [{ label: "จำนวนครั้ง", data: intOrder.map((d) => d.n), backgroundColor: grad("#0E7C78", "#A8DDD7", true), hoverBackgroundColor: "#0E7C78", borderRadius: 8, borderSkipped: "start", maxBarThickness: 26 }] },
    options: baseOptions({ indexAxis: "y", scales: intAxis, plugins: { ...baseOptions().plugins, legend: { display: false }, tooltip: { ...baseOptions().plugins.tooltip, callbacks: { title: (items) => intOrder[items[0].dataIndex]?.value ?? "" } } } }),
  });

  // 5) ช่องทางที่พบปัญหา (doughnut — สีคงที่ตามลำดับช่องทาง)
  const src = srcRows(s.ind);
  makeChart("src", "chSrc", {
    type: "doughnut",
    data: { labels: src.map((x) => x.label), datasets: [{ data: src.map((x) => x.n), backgroundColor: src.map((x) => x.color), borderColor: SURFACE, borderWidth: 3, borderRadius: 6, hoverOffset: 8 }] },
    options: baseOptions({
      cutout: "62%",
      plugins: { ...baseOptions().plugins, legend: { display: false },
        tooltip: { ...baseOptions().plugins.tooltip, callbacks: { label: (c) => ` ${c.label}: ${c.parsed} (${formatPercent(c.parsed, s.total)})` } } },
    }),
  });

  // 4) Workload by pharmacist (stacked, สีสถานะผลลัพธ์)
  const pharmEntries = [...s.pharm.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 12);
  const stackedAxis = axis(true);
  stackedAxis.x.stacked = true;
  stackedAxis.y.stacked = true;
  stackedAxis.y.ticks = { ...stackedAxis.y.ticks, autoSkip: false };
  makeChart("pharm", "chPharm", {
    type: "bar",
    data: {
      labels: pharmEntries.map(([n]) => truncate(n, 18)),
      datasets: OUTCOMES.map((o) => ({
        label: o.short, data: pharmEntries.map(([, v]) => v[o.value]), backgroundColor: STATUS_COLORS[o.value],
        borderColor: SURFACE, borderWidth: { left: 0, right: 2, top: 0, bottom: 0 }, borderRadius: 6, borderSkipped: false, maxBarThickness: 26,
      })),
    },
    options: baseOptions({
      indexAxis: "y", scales: stackedAxis,
      plugins: { ...baseOptions().plugins, tooltip: { ...baseOptions().plugins.tooltip, mode: "index", intersect: false, callbacks: {
        title: (items) => pharmEntries[items[0].dataIndex]?.[0] ?? "",
        footer: (items) => { const v = pharmEntries[items[0].dataIndex]?.[1]; return v ? `รวม ${v.total} เคส • ยอมรับ ${formatPercent(v.drpAccepted, v.drpResponded)}` : ""; },
      } } },
    }),
  });
}

/* ---------- Backup ---------- */
const BACKUP_STALE_DAYS = 30;
/** บอกว่าเครื่องนี้ดาวน์โหลดไฟล์สำรองล่าสุดเมื่อไร (เก็บแค่วันเวลาในเครื่อง ไม่มีข้อมูลผู้ป่วย) */
function renderBackupNote() {
  if (!el.backupNote) return;
  el.backupNote.hidden = !canExport() || isDemo();
  if (el.backupNote.hidden) return;
  const at = Number(lsGet(LS_KEYS.lastBackup, "0")) || 0;
  const day = (ms) => new Date(ms).setHours(0, 0, 0, 0);
  const days = at ? Math.max(0, Math.round((day(Date.now()) - day(at)) / 864e5)) : null;
  const stale = days === null || days >= BACKUP_STALE_DAYS;
  el.backupNote.classList.toggle("is-stale", stale);
  el.backupNote.innerHTML = `${ico(stale ? "alert" : "save")} <span>${days === null ? "เครื่องนี้ยังไม่เคยสำรองข้อมูล" : `เครื่องนี้สำรองล่าสุด ${days === 0 ? "วันนี้" : days === 1 ? "เมื่อวาน" : `${fmtInt(days)} วันก่อน`}`}${stale ? " • ควรสำรองทุกเดือน" : ""}</span>`;
}
async function backupJson() {
  if (!canExport()) { toast("คุณไม่มีสิทธิ์สำรองข้อมูล", "error"); return; }
  if (!lock("backup")) return;
  setButtonLoading(el.backup, true, "กำลังสำรอง…");
  try {
    const logs = await fetchAllLogs();
    // SOAP Note — ถ้าดึงไม่ได้ (เช่น ยังไม่ได้ Publish rules ใหม่) ยังสำรองบันทึก DRP ได้ตามปกติ
    let soapNotes = [], complete = true;
    try { soapNotes = await fetchAllSoapNotes(); } catch (err) { if (err?.code !== "permission-denied") throw err; complete = false; toast(mapFirebaseError(err, "ดึง SOAP Note ไม่สำเร็จ — สำรองเฉพาะบันทึก DRP"), "warn"); }
    downloadJson(`ipd-pharmcare-backup_${isDemo() ? "DEMO_" : ""}${fileStamp()}.json`, {
      app: "WardRx",
      exportedAt: new Date().toISOString(),
      exportedBy: state.profile?.email ?? "",
      demo: isDemo(),
      counts: { logs: logs.length, soapNotes: soapNotes.length },
      masterData: state.masterData,
      logs: logs.map(({ _pending, _createdMs, ...rest }) => rest),
      soapNotes: soapNotes.map(({ _pending, _createdMs, ...rest }) => rest),
    });
    toast(`สำรองข้อมูล ${logs.length} รายการ + SOAP ${soapNotes.length} รายการแล้ว`, "success");
    if (complete && !isDemo()) { lsSet(LS_KEYS.lastBackup, String(Date.now())); renderBackupNote(); }
  } catch (err) {
    toast(mapFirebaseError(err, "สำรองข้อมูลไม่สำเร็จ"), "error");
  } finally {
    setButtonLoading(el.backup, false);
    unlock("backup");
  }
}
