/* =====================================================================
 * js/history-handover.js — Tab 2: ประวัติการบริบาล & ติดตามผลย้อนหลัง
 *  - บันทึกข้ามเภสัชกรทั้งฝ่าย / เฉพาะของฉัน, ตัวกรอง, ค้นหา (debounce), ชิปด่วน
 *  - ล้างตัวกรองทั้งหมดแตะเดียว, Load More (150 รายการ/ครั้ง)
 *  - AN Thread (timeline ทุกเภสัชกร) + คัดลอก 2 รูปแบบ
 *  - แก้ไข / อัปเดต Pending แตะเดียว / ลบ (ตรวจสิทธิ์ + กันรายการที่รอซิงค์)
 *  - Export CSV (UTF-8 BOM) ตามสิทธิ์
 * ===================================================================== */

import { timelineHtml } from "./adr-assess.js";
import { openTasks, rolesOf } from "./roles.js";
import { patientActionsHtml, runPatientAction } from "./quick-find.js";
import { swapList, stamp } from "./ui-motion.js";
import { HISTORY_QUICK_FILTERS, OUTCOMES, RISK_TAGS, DRP_CATEGORIES, INTERVENTIONS } from "./constants.js";
import { state, on, lock, unlock, getActivePharmacist, isDemo, lsGet, lsSet } from "./state.js";
import {
  escapeHtml, debounce, normalizeAn, formatServiceDate, formatGeneralLogText, formatHandoverLogText, formatThreadText, formatHosxpNote,
  copyTextWithFeedback, outcomeMeta, severityMeta, sourceMeta, downloadCsv, fileStamp, mapFirebaseError, uniq, str,
  formatDrpDetailLines, formatTechCheckLines, adrAlerts,
  logQualityIssues, patientInfoText, clinicalOutcomeMeta, costTypeMeta, fmtBaht, fmtInt as fmtIntTh,
  isHighlightCase, toLocalDateString,
} from "./utils.js";
import { formatFirestoreDate } from "./firebase.js";
import { drugInfo } from "./formulary.js";
import { focusSoon, editedBy, partialNoteHtml, dayGroups, hitHtml, foldButton, syncHeaderHeight, $, $$, toast, openModal, confirmDialog, renderSegmented, bindClearButton, skeletonCards, emptyState, setButtonLoading, adrAlertHtml, resolveReasonDialog, clinicalOutcomeDialog } from "./ui.js";
import { loadMoreLogs, loadAllLogs, setHistoryMonth, updateLog, resolvePending, deleteLog, watchAnThread, fetchLogsByAn, latestOf } from "./data-service.js";
import { openAuditHistory, mountDeleted, confirmOverwrite, toastDeleted, deleteHint } from "./audit-view.js";
import { canEditLog, canDeleteLog, canQuickResolve, canExport, isWardAllowed, isActive } from "./auth-rbac.js";
import { createLogForm, editSanityWarnings } from "./quick-log.js";
import { mountSoapThread } from "./soap-notes.js";
import { toastResolved } from "./today.js";
import { ico, emo, icoText } from "./icons.js";

let ctx = {};
const DISPLAY_STEP = 150;
const filters = { scope: "all", search: "", pharmacist: "", ward: "", month: "", quick: "all" };
let displayLimit = DISPLAY_STEP;
let lastFiltered = [];
/* มุมมองรายการ: เต็ม / กระชับ (จำแยกตามผู้ใช้ในเครื่องนี้) · opened = รายการที่แตะกางไว้ในมุมมองกระชับ */
const VIEW_KEY = () => `wardrx_hist_view_v1:${state.user?.uid ?? "anon"}`;
let compact = false;
const opened = new Set();
let el = {};

const RISK_ICON = Object.fromEntries(RISK_TAGS.map((t) => [t.value, t.icon]));
const DRP_SHORT = Object.fromEntries(DRP_CATEGORIES.map((t) => [t.value, t.short]));
const INT_SHORT = Object.fromEntries(INTERVENTIONS.map((t) => [t.value, t.short]));

export function init(appCtx) {
  ctx = appCtx;
  ctx.openAnThread = openAnThread;
  const panel = document.getElementById("tab-history");
  panel.innerHTML = `
    <div class="page-head flex flex-wrap items-end justify-between gap-2 mb-3">
      <div class="page-head-txt">
        <h2 class="text-lg sm:text-xl font-extrabold tracking-tight">ประวัติการบริบาล & ติดตามผลย้อนหลัง</h2>
        <p class="text-sm text-slate-500">บันทึกจากเภสัชกรทุกคนในฝ่าย — ใช้ส่งเวร/ติดตามผลต่อเนื่อง</p>
      </div>
      <button type="button" id="hExportCsv" class="btn btn-ghost btn-sm" hidden>${ico("download")} Export CSV</button>
    </div>

    <div class="card card-pad space-y-3 mb-3">
      <div class="flex flex-wrap items-center gap-2 justify-between">
        <div id="hScope" class="seg"></div>
        <button type="button" id="hResetFilters" class="btn btn-danger btn-sm" hidden>${ico("x")} ล้างตัวกรองทั้งหมด (Reset Filters)</button>
      </div>
      <div class="filter-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        <div class="input-clear-wrap sm:col-span-2 lg:col-span-1">
          <label for="hSearch" class="sr-only">ค้นหา</label>
          <input id="hSearch" type="search" class="field" placeholder="ค้นหา AN / ยา / เภสัชกร" autocomplete="off" enterkeyhint="search" />
          <button type="button" id="hSearchClear" class="input-clear" aria-label="ล้างคำค้นหา" hidden>${ico("x")}</button>
        </div>
        <label class="sr-only" for="hPharm">เภสัชกร</label>
        <select id="hPharm" class="field"></select>
        <label class="sr-only" for="hWard">หอผู้ป่วย</label>
        <select id="hWard" class="field"></select>
        <label class="sr-only" for="hMonth">เดือน/ปี</label>
        <div class="month-wrap"><input id="hMonth" type="month" class="field tabular-nums" required title="เลือกเดือน/ปี (เว้นว่าง = ล่าสุด)" /><span class="month-ph" aria-hidden="true">ทุกเดือน<span class="month-ph-x"> (ล่าสุด)</span></span></div>
      </div>
      <div id="hQuick" class="scroll-row" role="group" aria-label="ตัวกรองด่วน"></div>
    </div>

    <div class="h-bar text-xs text-slate-500">
      <div class="h-bar-txt">
        <p id="hCount" class="tabular-nums" aria-live="polite"></p>
        <p id="hSourceNote"></p>
      </div>
      <div id="hView" class="seg h-view no-print" role="group" aria-label="มุมมองรายการ"></div>
    </div>
    <button type="button" id="hSearchAll" class="btn btn-soft btn-sm w-full mb-2" hidden></button>
    <div id="hList" class="grid gap-3"></div>
    <div class="mt-4 flex justify-center">
      <button type="button" id="hLoadMore" class="btn btn-ghost" hidden>${ico("download")} โหลดข้อมูลย้อนหลังเพิ่มเติม (Load More)</button>
    </div>`;

  el = {
    scope: $("#hScope"), reset: $("#hResetFilters"), search: $("#hSearch"), searchClear: $("#hSearchClear"),
    pharm: $("#hPharm"), ward: $("#hWard"), month: $("#hMonth"), quick: $("#hQuick"), count: $("#hCount"),
    sourceNote: $("#hSourceNote"), searchAll: $("#hSearchAll"), list: $("#hList"), loadMore: $("#hLoadMore"), exportBtn: $("#hExportCsv"), view: $("#hView"),
  };

  renderSegmented(el.scope, [{ value: "all", label: "👥 เคสทั้งหมดในฝ่าย" }, { value: "mine", label: "🙋 เฉพาะเคสของฉัน" }], filters.scope, (v) => { filters.scope = v; resetDisplay(); render(); });
  const debouncedSearch = debounce(() => { filters.search = el.search.value.trim().toLowerCase(); resetDisplay(); render(); fetchAnRemote(); }, 200);
  el.search.addEventListener("input", debouncedSearch);
  bindClearButton(el.search, el.searchClear, () => { debouncedSearch.cancel(); filters.search = ""; resetDisplay(); render(); });
  el.pharm.addEventListener("change", () => { filters.pharmacist = el.pharm.value; resetDisplay(); render(); });
  el.ward.addEventListener("change", () => { filters.ward = el.ward.value; resetDisplay(); render(); });
  el.month.addEventListener("change", () => { filters.month = el.month.value; resetDisplay(); setHistoryMonth(filters.month); render(); });
  el.quick.addEventListener("click", (e) => {
    const b = e.target.closest("[data-quick]");
    if (!b) return;
    filters.quick = filters.quick === b.dataset.quick ? "all" : b.dataset.quick;
    resetDisplay();
    render();
  });
  el.reset.addEventListener("click", resetFilters);
  el.searchAll.addEventListener("click", () => { setButtonLoading(el.searchAll, true, "กำลังโหลดข้อมูลย้อนหลัง…"); loadAllLogs(); });
  el.loadMore.addEventListener("click", () => {
    if (displayLimit < lastFiltered.length) { displayLimit += DISPLAY_STEP; render(); return; }
    if (state.logsHasMore) {
      setButtonLoading(el.loadMore, true, "กำลังโหลด…");
      displayLimit += DISPLAY_STEP;
      loadMoreLogs();
    }
  });
  el.exportBtn.addEventListener("click", exportCsv);
  el.list.addEventListener("click", onListClick);

  // มุมมองกระชับ: แตะที่ว่างของแถวเพื่อกาง (ปุ่มลูกศรทำงานเดียวกันสำหรับคีย์บอร์ด)
  el.list.addEventListener("click", (e) => {
    const row = e.target.closest(".is-mini");
    if (row && !e.target.closest("button, a") && !String(window.getSelection?.() ?? "")) toggleRow(row.dataset.id);
  });

  on("network", () => { if (state.network.online && anRemote.partial) setTimeout(() => fetchAnRemote(true), 800); });
  on("logs", () => { setButtonLoading(el.loadMore, false); setButtonLoading(el.searchAll, false); if (anRemote.an) fetchAnRemote(true); if (state.activeTab === "history") render(); else markDirty(); });
  on("pending-logs", () => { if (state.activeTab === "history") render(); else markDirty(); });
  on("master", () => renderFilterOptions());
  on("profile", () => { if (state.activeTab === "history") render(); });
}

let dirty = true;
const markDirty = () => { dirty = true; };
const resetDisplay = () => { displayLimit = DISPLAY_STEP; };

export function onSessionStart() {
  Object.assign(filters, { scope: "all", search: "", pharmacist: "", ward: "", month: "", quick: "all" });
  if (el.search) { el.search.value = ""; el.searchClear.hidden = true; el.month.value = ""; }
  renderSegmented(el.scope, [{ value: "all", label: "👥 เคสทั้งหมดในฝ่าย" }, { value: "mine", label: "🙋 เฉพาะเคสของฉัน" }], "all", (v) => { filters.scope = v; resetDisplay(); render(); });
  resetDisplay();
  opened.clear();
  compact = lsGet(VIEW_KEY(), "") === "compact";
  renderView();
  dirty = true;
}
function renderView() {
  renderSegmented(el.view, [{ value: "full", label: "เต็ม" }, { value: "compact", label: "กระชับ" }], compact ? "compact" : "full", (v) => {
    if (compact === (v === "compact")) return;
    compact = v === "compact";
    opened.clear();
    lsSet(VIEW_KEY(), compact ? "compact" : null);
    render();
  });
}
function toggleRow(id) {
  if (!opened.delete(id)) opened.add(id);
  render();
}
export function onSessionEnd() {
  lastFiltered = [];
  anRemote = { an: "", logs: [] };
  if (el.list) el.list.innerHTML = "";
  unlock("edit"); unlock("delete");
}
export function onShow() {
  syncHeaderHeight();
  render();
}
export function onProfileChanged() { render(); }

function resetFilters() {
  Object.assign(filters, { search: "", pharmacist: "", ward: "", quick: "all", scope: "all" });
  el.search.value = "";
  el.searchClear.hidden = true;
  el.pharm.value = "";
  el.ward.value = "";
  if (filters.month) { filters.month = ""; el.month.value = ""; setHistoryMonth(""); }
  renderSegmented(el.scope, [{ value: "all", label: "👥 เคสทั้งหมดในฝ่าย" }, { value: "mine", label: "🙋 เฉพาะเคสของฉัน" }], "all", (v) => { filters.scope = v; resetDisplay(); render(); });
  resetDisplay();
  render();
  toast("ล้างตัวกรองทั้งหมดแล้ว", "info", { duration: 1400 });
}
const isFilterActive = () => filters.scope !== "all" || !!filters.search || !!filters.pharmacist || !!filters.ward || !!filters.month || filters.quick !== "all";

function renderFilterOptions() {
  if (!el.pharm) return;
  const pharms = uniq([...state.masterData.pharmacists, ...state.logs.map((l) => l.pharmacistName)]).sort((a, b) => a.localeCompare(b, "th"));
  const wards = uniq([...state.masterData.wards, ...state.logs.map((l) => l.ward)]);
  el.pharm.innerHTML = `<option value="">เภสัชกรทุกคน</option>` + pharms.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join("");
  el.ward.innerHTML = `<option value="">ทุกหอผู้ป่วย</option>` + wards.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join("");
  el.pharm.value = pharms.includes(filters.pharmacist) ? filters.pharmacist : "";
  el.ward.value = wards.includes(filters.ward) ? filters.ward : "";
  if (el.pharm.value !== filters.pharmacist) filters.pharmacist = "";
  if (el.ward.value !== filters.ward) filters.ward = "";
}

/* ---------- แหล่งข้อมูลนอกหน้า "ล่าสุด" ----------
 * - เคส Pending ทั้งหมด (state.pendingLogs) → ตัวกรอง/ตัวนับ "รอติดตามผล" ครบแม้เคสเก่ากว่ารายการที่โหลด
 * - ค้นหาด้วย AN → ดึงทุกบันทึกของ AN นั้นจากฐานข้อมูล (ข้อมูลย้อนหลังทั้งหมด)
 */
let anRemote = { an: "", logs: [] }; // done = ดึงเสร็จแล้ว · partial = ดึงไม่สำเร็จ/ออฟไลน์
let anFetchSeq = 0;
const anQuery = () => { const an = normalizeAn(filters.search); return /^(?=.*\d)[0-9A-Z./-]{4,}$/.test(an) ? an : ""; };
async function fetchAnRemote(force = false) {
  const an = anQuery();
  if (!an) { if (anRemote.an) { anRemote = { an: "", logs: [] }; } return; }
  if (an === anRemote.an && !force) return;
  if (an !== anRemote.an) anRemote = { an, logs: [] };
  const seq = ++anFetchSeq;
  try {
    const logs = await fetchLogsByAn(an);
    if (seq !== anFetchSeq || anRemote.an !== an) return;
    anRemote.logs = logs; anRemote.done = true; anRemote.partial = !!logs.partial;
    if (state.activeTab === "history") render(); else markDirty();
  } catch { /* ใช้ข้อมูลที่โหลดไว้ */ }
}
function mergeLogs(...lists) {
  const seen = new Set();
  const out = [];
  for (const list of lists) for (const l of list) if (!seen.has(l.id)) { seen.add(l.id); out.push(l); }
  return out.sort((a, b) => (b._createdMs ?? 0) - (a._createdMs ?? 0));
}
function sourceLists({ withPending }) {
  const extra = [];
  if (withPending && !filters.month) extra.push(state.pendingLogs);
  if (anRemote.an && anRemote.an === anQuery()) extra.push(anRemote.logs);
  return extra.length ? mergeLogs(state.logs, ...extra) : state.logs;
}

function applyFilters(list, { ignoreQuick = false } = {}) {
  const uid = state.user?.uid;
  const me = getActivePharmacist();
  const q = filters.search;
  const qAn = normalizeAn(q).toLowerCase();
  const quick = ignoreQuick ? null : HISTORY_QUICK_FILTERS.find((f) => f.id === filters.quick);
  const follow = quick?.id === "follow" ? new Set(openTasks(list).map((t) => t.log.id)) : null;
  return list.filter((l) => {
    if (filters.month && !str(l.serviceDate).startsWith(filters.month)) return false;
    if (filters.scope === "mine" && !(l.recordedByUid === uid || (me && l.pharmacistName === me))) return false;
    if (filters.pharmacist && l.pharmacistName !== filters.pharmacist) return false;
    if (filters.ward && l.ward !== filters.ward) return false;
    if (quick && quick.id !== "all") {
      if (quick.id === "pending" && l.outcomeStatus !== "Pending") return false;
      if (quick.id === "highlight" && !isHighlightCase(l)) return false;
      if (quick.id === "incomplete" && !logQualityIssues(l).length) return false;
      if (quick.id === "follow" && !follow.has(l.id)) return false;
      if (quick.role && !rolesOf(l).includes(quick.role)) return false;
      if (quick.risk && !l.riskTags.includes(quick.risk)) return false;
    }
    if (q) {
      const hay = `${l.drugName} ${l.pharmacistName}`.toLowerCase();
      if (!(l.an.toLowerCase().includes(qAn || q) || hay.includes(q))) return false;
    }
    return true;
  });
}

function renderQuickChips(baseList) {
  const base = applyFilters(baseList, { ignoreQuick: true });
  // "ข้อมูลไม่ครบ" นับจากรายการเดียวกับที่จะแสดง (ไม่รวมเคส Pending เก่าที่ดึงมาเพิ่ม)
  const shown = applyFilters(sourceLists({ withPending: false }), { ignoreQuick: true });
  const counts = { pending: base.filter((l) => l.outcomeStatus === "Pending").length, incomplete: shown.filter((l) => logQualityIssues(l).length).length, follow: new Set(openTasks(sourceLists({ withPending: false })).filter((t) => shown.includes(t.log)).map((t) => t.log.id)).size };
  el.quick.innerHTML = HISTORY_QUICK_FILTERS.map((f) => {
    const active = filters.quick === f.id;
    return `<button type="button" class="chip chip-filter" data-quick="${f.id}" aria-pressed="${active}">${f.icon ? `${emo(f.icon)} ` : ""}${icoText(f.label)}${f.withCount ? `<span class="count tabular-nums">${counts[f.id] ?? 0}</span>` : ""}</button>`;
  }).join("");
}

function render() {
  if (!el.list) return;
  dirty = false;
  renderFilterOptions();
  el.exportBtn.hidden = !canExport();
  el.reset.hidden = !isFilterActive();
  if (!state.logsLoaded) {
    el.list.innerHTML = skeletonCards(3);
    el.count.textContent = "กำลังโหลดข้อมูล…";
    el.loadMore.hidden = true; el.searchAll.hidden = true;
    renderQuickChips([]);
    return;
  }
  renderQuickChips(sourceLists({ withPending: true }));
  const filtered = applyFilters(sourceLists({ withPending: filters.quick === "pending" })).map((l) => [dayOf(l), l])
    .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0)).map((x) => x[1]); // เรียงวันเดียวกันติดกัน (ลำดับในวันคงเดิม)
  lastFiltered = filtered;
  const shown = filtered.slice(0, displayLimit);
  const plain = !isFilterActive() && !filters.month && filtered.length === state.logs.length; // ไม่ได้กรอง → ไม่ต้องบอกจำนวนซ้ำอีกบรรทัด
  el.count.textContent = `แสดง ${shown.length.toLocaleString("th-TH")} จาก ${filtered.length.toLocaleString("th-TH")} รายการ${isFilterActive() ? " (กรองแล้ว)" : ""}${plain ? "ล่าสุด" : ""}`;
  el.sourceNote.textContent = plain ? "" : (filters.month ? `ข้อมูลทั้งเดือน ${filters.month}` : `${state.logs.length.toLocaleString("th-TH")} รายการล่าสุด`)
    + (!filters.month && filters.quick === "pending" ? " + เคส Pending ทั้งหมด" : "")
    + (!anRemote.an || anRemote.an !== anQuery() ? "" : anRemote.partial ? ` + AN ${anRemote.an} (ยังดึงประวัติไม่ครบ)` : anRemote.done ? ` + ประวัติทั้งหมดของ AN ${anRemote.an}` : ` + กำลังดึงประวัติของ AN ${anRemote.an}…`);
  // ค้นด้วยชื่อยา/เภสัชกร หรือกรอง: ผลมาจากรายการที่โหลดไว้เท่านั้น → บอกให้ชัด และค้นทั้งหมดได้ในแตะเดียว
  const partial = isFilterActive() && state.logsHasMore && !filters.month && !anQuery() && filters.quick !== "pending";
  el.searchAll.hidden = !partial;
  if (partial && !el.searchAll.disabled) el.searchAll.innerHTML = `${ico("search")} <span>ค้นแค่ ${state.logs.length.toLocaleString("th-TH")} รายการล่าสุด — แตะเพื่อค้นย้อนหลังทั้งหมด</span>`;
  if (!filtered.length) {
    el.list.innerHTML = state.logs.length
      ? emptyState("🔍", "ไม่พบรายการตามตัวกรอง", "ลองล้างตัวกรอง หรือค้นหาด้วยคำอื่น", `<button type="button" class="btn btn-ghost btn-sm" data-empty-reset>${ico("undo")} ล้างตัวกรองทั้งหมด</button>`)
      : emptyState("📭", "ยังไม่มีบันทึกการบริบาล", "เริ่มบันทึกเคสแรกได้ที่แท็บ “บันทึกการบริบาล”");
  } else {
    swapList(el.list, daysHtml(shown, filtered), { item: ".log-card" });
  }
  el.loadMore.hidden = !(displayLimit < filtered.length || (state.logsHasMore && !filters.month));
}

/* ---------- หัวแบ่งวัน ---------- */
/** วันที่ใช้จัดกลุ่ม: วันที่กดบันทึก (รายการล่าสุด) หรือวันที่ให้บริการ (เมื่อเลือกดูทั้งเดือน — เรียงตามวันที่ให้บริการ) */
const dayOf = (l) => (filters.month ? str(l.serviceDate) : toLocalDateString(new Date(l._createdMs ?? Date.now())));
const daysHtml = (shown, all) => dayGroups(shown, all, dayOf, (l) => (compact && !opened.has(l.id) ? miniHtml(l) : cardHtml(l, { fold: compact })));

/* ---------- Card ---------- */
const hit = (text) => hitHtml(text, filters.search);
const foldBtn = (l, open) => foldButton(`data-act="fold" data-id="${escapeHtml(l.id)}"`, open, `AN ${l.an} ${l.drugName || ""}`);
/** แถวกระชับ: AN · ยา · ปัญหา · ผล (ไม่มีปุ่มคำสั่ง — แตะเพื่อกางการ์ดเต็ม) */
function miniHtml(l) {
  const om = outcomeMeta(l.outcomeStatus), sm = severityMeta(l.severityLevel);
  const drp = l.drpCategories.map((t) => DRP_SHORT[t] ?? t).join(", ");
  return `
  <article class="card log-card rec-card is-mini ${l._pending ? "is-pending-sync" : ""}" data-st="${escapeHtml(l.outcomeStatus)}" data-id="${escapeHtml(l.id)}">
    <div class="mini-main">
      <p class="mini-top"><button type="button" class="an-link tabular-nums" data-act="thread" data-an="${escapeHtml(l.an)}" title="ดูประวัติเคสนี้ (AN Thread)">AN ${hit(l.an)}</button>${isHighlightCase(l) ? ` <span class="mini-star" title="เคสผลงานเด่น">${ico("star")}</span>` : ""} <span>${escapeHtml(l.ward || "-")}</span></p>
      <p class="mini-drug"><b>${hit(l.drugName || "-")}</b>${drp ? ` <span>${escapeHtml(drp)}</span>` : ""}</p>
      ${qualityHtml(l)}
    </div>
    <div class="mini-side"><span class="badge badge-dot ${om.badge}">${escapeHtml(om.short)}</span>${l._pending ? `<span class="badge badge-sync">${ico("hourglass")} รอซิงค์</span>` : `<span class="badge ${sm.badge}">${escapeHtml(sm.short)}</span>`}</div>
    ${foldBtn(l, false)}
  </article>`;
}
function chipsHtml(l) {
  const risk = l.riskTags.map((t) => `<span class="tag-mini risk">${emo(RISK_ICON[t])} ${escapeHtml(t)}</span>`).join("");
  const drp = l.drpCategories.map((t) => `<span class="tag-mini drp">${escapeHtml(DRP_SHORT[t] ?? t)}</span>`).join("");
  const ints = l.interventions.map((t) => `<span class="tag-mini int">${escapeHtml(INT_SHORT[t] ?? t)}</span>`).join("");
  return { risk, drp, ints };
}
/** รายละเอียดตามแบบฟอร์ม DRP (เช่น Naranjo) */
function drpDetailsHtml(l) {
  const lines = formatDrpDetailLines(l);
  const tech = formatTechCheckLines(l);
  if (!lines.length && !tech.length) return "";
  return `<div class="drp-detail-view">${lines.map((t) => `<p class="rec-line">${ico("clip")} ${escapeHtml(t)}</p>`).join("")}${tech.map((t) => `<p class="rec-line">${ico("lungs")} ${escapeHtml(t)}</p>`).join("")}${l?.drpDetails?.ADR?.assess ? timelineHtml(l.drpDetails.ADR.assess, l.serviceDate) : ""}</div>`;
}
/** ข้อมูลผู้ป่วย + ผลลัพธ์ทางคลินิก + มูลค่าที่ประหยัดได้ (แสดงเฉพาะที่กรอก) */
function extraInfoHtml(l) {
  const pt = patientInfoText(l);
  const co = clinicalOutcomeMeta(l.clinicalOutcome);
  const parts = [];
  if (co || l.clinicalOutcomeNote) parts.push(`<span class="co-tag co-${escapeHtml(l.clinicalOutcome || "none")}">${co ? `${emo(co.icon)} ${escapeHtml(co.short)}` : ico("up")}${l.clinicalOutcomeNote ? ` — ${escapeHtml(l.clinicalOutcomeNote)}` : ""}</span>`);
  if (l.costSaving) parts.push(`<span class="co-tag co-cost">${ico("coin")} ${escapeHtml(fmtBaht(l.costSaving))}${costTypeMeta(l.costType) ? ` <small>(${escapeHtml(costTypeMeta(l.costType).short)})</small>` : ""}</span>`);
  return `${pt ? `<p class="rec-line is-sub tabular-nums">${ico("patient")} ${escapeHtml(pt)}</p>` : ""}${parts.length ? `<div class="flex flex-wrap gap-1.5">${parts.join("")}</div>` : ""}`;
}
function isHadDrug(name) {
  return !!drugInfo(str(name))?.isHad; // รวมชื่อยาที่มีความแรงต่อท้าย
}
function actionButtons(l, { compact = false } = {}) {
  const edit = canEditLog(l), del = canDeleteLog(l);
  return `
    <button type="button" class="btn btn-ghost btn-sm" data-act="copy-general" data-id="${escapeHtml(l.id)}" title="คัดลอกรูปแบบบันทึกทั่วไป">${ico("copy")} ทั่วไป</button>
    <button type="button" class="btn btn-ghost btn-sm" data-act="copy-handover" data-id="${escapeHtml(l.id)}" title="คัดลอกรูปแบบสรุปส่งต่อ/ปรึกษาทีม">${ico("send")} ส่งต่อ</button>
    ${l.techChecks?.length || l.drpDetails?.ADR ? `<button type="button" class="btn btn-ghost btn-sm" data-act="print-form" data-id="${escapeHtml(l.id)}" title="พิมพ์ใบประเมิน / ใบแจ้งทีม">${ico("printer")} แบบฟอร์ม</button>` : ""}
    ${compact ? "" : `<button type="button" class="btn btn-ghost btn-sm" data-act="thread" data-an="${escapeHtml(l.an)}" title="ดูประวัติเคสนี้ (AN Thread)">${ico("timeline")} AN Thread</button>`}
    ${isActive() && l.outcomeStatus !== "Pending" ? `<button type="button" class="btn btn-ghost btn-sm no-present" data-act="cout" data-id="${escapeHtml(l.id)}" title="บันทึกผลลัพธ์ทางคลินิก (ผู้ป่วยดีขึ้นจริงไหม)">${ico("up")} ผลทางคลินิก</button>` : ""}
    ${edit ? `<button type="button" class="btn btn-ghost btn-sm no-present" data-act="edit" data-id="${escapeHtml(l.id)}" title="แก้ไขเคส">${ico("edit")} แก้ไข</button>` : ""}
    <button type="button" class="btn btn-ghost btn-sm no-present" data-act="audit" data-id="${escapeHtml(l.id)}" title="ประวัติการแก้ไข">${ico("history")} ประวัติ</button>
    ${del ? `<button type="button" class="btn btn-danger btn-sm no-present" data-act="delete" data-id="${escapeHtml(l.id)}" title="ลบ" aria-label="ลบรายการ">${ico("trash")}</button>` : ""}`;
}
function resolveButtons(l) {
  if (!canQuickResolve(l)) return "";
  return `<div class="rec-resolve no-present" role="group" aria-label="อัปเดตผล">
      <span class="rec-resolve-lb">${ico("hourglass")} อัปเดตผล</span>
      <button type="button" class="btn btn-sm btn-soft" data-act="resolve" data-status="Accepted" data-id="${escapeHtml(l.id)}">${ico("tick")} Accepted</button>
      <button type="button" class="btn btn-sm btn-ghost !text-sky-700" data-act="resolve" data-status="Modified" data-id="${escapeHtml(l.id)}">${ico("approx")} Modified</button>
      <button type="button" class="btn btn-sm btn-danger" data-act="resolve" data-status="Rejected" data-id="${escapeHtml(l.id)}">${ico("x")} Rejected</button>
    </div>`;
}
/** แสดงสิ่งที่ยังขาดเฉพาะตอนเปิดตัวกรอง "ข้อมูลไม่ครบ" — กด ✏️ แก้ไข เพื่อเติมให้ครบ */
function qualityHtml(l) {
  if (filters.quick !== "incomplete") return "";
  const issues = logQualityIssues(l);
  return issues.length ? `<p class="quality-note">${ico("brush")} ${issues.map(escapeHtml).join(" · ")}</p>` : "";
}
function cardHtml(l, { fold = false } = {}) {
  const om = outcomeMeta(l.outcomeStatus);
  const sm = severityMeta(l.severityLevel);
  const c = chipsHtml(l);
  return `
  <article class="card log-card rec-card ${l._pending ? "is-pending-sync" : ""} ${isHighlightCase(l) ? "is-highlight" : ""}" data-st="${escapeHtml(l.outcomeStatus)}" data-id="${escapeHtml(l.id)}">
    <div class="rec-head">
      <button type="button" class="an-link text-base tabular-nums" data-act="thread" data-an="${escapeHtml(l.an)}" title="ดูประวัติเคสนี้ (AN Thread)">AN ${hit(l.an)}</button>
      <span class="rec-where"><b>${escapeHtml(l.ward || "-")}</b> <span class="tabular-nums">${escapeHtml(formatServiceDate(l.serviceDate))}</span></span>
      <span class="rec-badges">
        ${isHighlightCase(l) ? `<span class="badge badge-pending" title="เคสผลงานเด่น (ระบบคำนวณอัตโนมัติ)">${ico("star")}</span>` : ""}
        <span class="badge ${sm.badge}">${escapeHtml(sm.short)}</span>
        <span class="badge badge-dot ${om.badge}">${escapeHtml(om.short)}</span>
        ${fold ? foldBtn(l, true) : ""}
      </span>
    </div>
    <div class="rec-body">
      <p class="rec-title">${ico("pill")} <span>${hit(l.drugName || "-")}</span> ${isHadDrug(l.drugName) || l.riskTags.some((t) => t.startsWith("HAD")) ? `<span class="badge badge-had">HAD</span>` : ""}
        <small>${escapeHtml(sourceMeta(l.detectionSource).short)}</small></p>
      <div class="rec-chips">${c.risk}${c.drp}${c.ints}</div>
      ${drpDetailsHtml(l)}
      ${l.clinicalValues ? `<p class="rec-line tabular-nums">${ico("scope")} ${escapeHtml(l.clinicalValues)}</p>` : ""}
      ${l.clinicalNote ? `<p class="rec-line line-clamp-2 whitespace-pre-line">${ico("msg")} ${escapeHtml(l.clinicalNote)}</p>` : ""}
      ${extraInfoHtml(l)}
    </div>
    ${qualityHtml(l)}
    ${resolveButtons(l)}
    <div class="rec-foot">
      <div class="rec-by">
        <span class="rec-who">${ico("user")} ${hit(l.pharmacistName || "-")}</span>
        <span class="rec-when tabular-nums">${editedBy(l)}${escapeHtml(formatFirestoreDate(l.updatedAt, { fallback: "รอเวลาเซิร์ฟเวอร์" }))}</span>
        ${l._pending ? `<span class="badge badge-sync ml-1">${ico("hourglass")} รอซิงค์ขึ้นระบบ</span>` : ""}
      </div>
      <div class="card-actions" role="group" aria-label="คำสั่งของรายการนี้">${actionButtons(l)}</div>
    </div>
  </article>`;
}

/* ---------- Actions ---------- */
const findLog = (id, pool = state.logs) => pool.find((l) => l.id === id) ?? threadCache.find((l) => l.id === id);
let threadCache = [];

async function onListClick(e) {
  if (e.target.closest("[data-empty-reset]")) { resetFilters(); return; }
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  // การ์ดอาจมาจากเคส Pending ทั้งหมด หรือผลค้นหา AN ย้อนหลัง (ไม่อยู่ใน state.logs) → หาในรายการที่แสดงอยู่
  await handleAction(btn, lastFiltered);
}

/** แบบฟอร์ม A4 จากบันทึกที่เก็บแล้ว (ADR / เทคนิคการใช้ยา) */
async function printForm(log) {
  try {
    const { formsFromLog, openPrintForms } = await import("./print-form.js");
    const data = formsFromLog(log, { demo: isDemo() });
    if (data) openPrintForms(data); else toast("บันทึกนี้ไม่มีแบบฟอร์มให้พิมพ์", "warn");
  } catch (err) { console.error(err); toast("เปิดแบบฟอร์มไม่สำเร็จ — ตรวจอินเทอร์เน็ตแล้วลองใหม่", "error"); }
}
async function handleAction(btn, pool) {
  const act = btn.dataset.act;
  const log = btn.dataset.id ? findLog(btn.dataset.id, pool) : null;
  switch (act) {
    case "fold": toggleRow(btn.dataset.id); break;
    case "copy-general": if (log) copyTextWithFeedback(formatGeneralLogText(log), btn, toast); break;
    case "copy-handover": if (log) copyTextWithFeedback(formatHandoverLogText(log), btn, toast); break;
    case "print-form": if (log) printForm(log); break;
    case "thread": openAnThread(btn.dataset.an); break;
    case "edit": if (log) openEdit(log); break;
    case "delete": if (log) doDelete(log); break;
    case "resolve": if (log) doResolve(log, btn.dataset.status, btn); break;
    case "cout": if (log) doClinicalOutcome(log, btn); break;
    case "audit": if (log) openAuditHistory(log, "บันทึก DRP"); break;
    case "followup": if (log) { ctx.prefillQuickLog?.(log); } break;
    default: break;
  }
}

function guardPending(log, actionLabel) {
  if (log._pending) {
    toast(`รายการนี้ยังรอซิงค์ขึ้นระบบ — กรุณารอให้ซิงค์เสร็จก่อน${actionLabel} (ตรวจสอบการเชื่อมต่อ หรือกด ⟳)`, "warn", { duration: 5000 });
    return false;
  }
  return true;
}

async function doResolve(log, status, btn) {
  if (!canQuickResolve(log)) { toast("ไม่สามารถอัปเดตสถานะรายการนี้ได้", "error"); return; }
  if (!["Accepted", "Modified", "Rejected"].includes(status)) return;
  const key = `resolve:${log.id}`;
  if (!lock(key)) return;
  try {
    const reason = status === "Accepted" ? "" : await resolveReasonDialog({ status, drugName: log.drugName, an: log.an });
    if (reason === null) return;
    const at = btn.closest(".rec-card")?.getBoundingClientRect();
    setButtonLoading(btn, true, "…");
    const res = await resolvePending(log.id, status, log, reason);
    stamp(at, status);
    toastResolved(log, status, res);
  } catch (err) {
    toast(mapFirebaseError(err, "อัปเดตสถานะไม่สำเร็จ"), "error");
    setButtonLoading(btn, false);
  } finally {
    unlock(key);
  }
}

async function doClinicalOutcome(log, btn) {
  if (!isActive()) return;
  if (!guardPending(log, "บันทึกผลลัพธ์")) return;
  const key = `cout:${log.id}`;
  if (!lock(key)) return;
  try {
    const v = await clinicalOutcomeDialog({ drugName: log.drugName, an: log.an, current: log.clinicalOutcome, note: log.clinicalOutcomeNote });
    if (!v) return;
    if (v.clinicalOutcome === log.clinicalOutcome && v.clinicalOutcomeNote === log.clinicalOutcomeNote) { toast("ไม่มีการเปลี่ยนแปลง", "info"); return; }
    // มีคนอื่นบันทึกผลลัพธ์ไปแล้วระหว่างเปิดหน้าต่าง → ถามก่อนทับ
    const current = await latestOf("log", log);
    if (current === "deleted") { toast("บันทึกนี้ถูกลบไปแล้ว — ผลลัพธ์ไม่ถูกบันทึก", "error"); return; }
    const changes = Object.fromEntries(Object.entries(v).filter(([k, x]) => (x ?? "") !== (current[k] ?? "")));
    if (!(await confirmOverwrite(log, current, changes))) return;
    if (!Object.keys(changes).length) { toast("ไม่มีการเปลี่ยนแปลง", "info"); return; }
    setButtonLoading(btn, true, "…");
    const res = await updateLog(log.id, changes, current);
    toast(`${v.clinicalOutcome || v.clinicalOutcomeNote ? "บันทึกผลลัพธ์ทางคลินิก" : "ล้างผลลัพธ์ทางคลินิก"}ของ AN ${log.an} แล้ว${res.status === "local" ? " (รอซิงค์)" : ""}`, res.status === "local" ? "warn" : "success");
  } catch (err) {
    toast(mapFirebaseError(err, "บันทึกผลลัพธ์ไม่สำเร็จ"), "error");
  } finally {
    setButtonLoading(btn, false);
    unlock(key);
  }
}

async function doDelete(log) {
  if (!canDeleteLog(log)) { toast("คุณไม่มีสิทธิ์ลบรายการนี้", "error"); return; }
  if (!guardPending(log, "ลบ")) return;
  const ok = await confirmDialog({
    title: "ลบบันทึกการบริบาล?",
    message: `AN ${log.an} • ${log.drugName}\n${formatServiceDate(log.serviceDate)} • ${log.pharmacistName}\n\n${deleteHint(log)}`,
    confirmText: "ลบรายการ", danger: true,
  });
  if (!ok) return;
  if (!lock("delete")) return;
  try {
    const current = await latestOf("log", log);
    if (current === "deleted") { toast("รายการนี้ถูกลบไปก่อนแล้ว", "info"); return; }
    const res = await deleteLog(log.id, current);
    toastDeleted(res, current, "logs");
  } catch (err) {
    toast(mapFirebaseError(err, "ลบไม่สำเร็จ"), "error");
  } finally {
    unlock("delete");
  }
}

function openEdit(log) {
  if (!canEditLog(log)) { toast("คุณไม่มีสิทธิ์แก้ไขรายการนี้", "error"); return; }
  if (!guardPending(log, "แก้ไข")) return;
  const wrap = document.createElement("div");
  const m = openModal({
    title: `แก้ไขเคส AN ${log.an}`,
    subtitle: `บันทึกโดย ${log.pharmacistName} • ${formatServiceDate(log.serviceDate)}`,
    size: "wide",
    body: wrap,
    footer: `<button type="button" class="btn btn-ghost" data-close>ยกเลิก</button><button type="button" class="btn btn-primary" id="editSave">${ico("save")} บันทึกการแก้ไข</button>`,
    // เผลอแตะพื้นหลัง/กด Esc/ยกเลิก หลังแก้ไขไปแล้ว → ถามก่อนทิ้ง (เดิมปิดทันที การแก้ไขหายหมด)
    // (กำลังบันทึกอยู่ → ปิดได้เลย การบันทึกทำต่อจนเสร็จ)
    beforeClose: () => saving || JSON.stringify(f.read()) === initial || confirmDialog({
      title: "ทิ้งการแก้ไข?",
      message: "มีการแก้ไขที่ยังไม่ได้บันทึก — ต้องการปิดโดยไม่บันทึกหรือไม่?",
      confirmText: "ทิ้งการแก้ไข", cancelText: "กลับไปแก้ไขต่อ", danger: true,
    }),
  });
  const f = createLogForm(wrap, { presets: false, anLookup: false, editingId: log.id, initial: log });
  const initial = JSON.stringify(f.read());
  let saving = false;
  m.footer.querySelector("#editSave").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    if (!lock("edit")) return;
    try {
      const v = f.validate();
      if (!v.ok) { toast(`กรุณาระบุ: ${v.errors.join(", ")}`, "warn"); v.first?.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
      const next = f.read();
      if (next.ward !== log.ward && !isWardAllowed(next.ward)) { toast("คุณไม่มีสิทธิ์บันทึกข้อมูลของหอผู้ป่วยนี้", "error"); return; }
      // ตรวจสอบก่อนบันทึก (ชุดเดียวกับฟอร์มบันทึก) — การแก้ไขก็ต้องได้ข้อมูลครบเหมือนกัน
      const warns = editSanityWarnings(f, next);
      if (warns.length) {
        const go = await confirmDialog({
          title: "🔎 ตรวจสอบก่อนบันทึก",
          message: `${warns.map((w) => `• ${w.msg}`).join("\n")}\n\nบันทึกการแก้ไขตามนี้เลย หรือกลับไปเพิ่มข้อมูล?`,
          confirmText: "บันทึกตามนี้",
          cancelText: "กลับไปแก้ไข",
        });
        if (!go) {
          const node = warns[0].node;
          node?.scrollIntoView({ behavior: "smooth", block: "center" });
          if (node && ["INPUT", "SELECT", "TEXTAREA"].includes(node.tagName)) focusSoon(node, 250, { preventScroll: true });
          return;
        }
      }
      const current = await latestOf("log", log);
      if (current === "deleted") { toast(`บันทึกนี้ถูกลบไปแล้ว — การแก้ไขไม่ถูกบันทึก คัดลอกข้อความที่ต้องการก่อนปิดหน้าต่าง`, "error", { duration: 8000 }); return; }
      if (current._pending) { toast("รายการนี้มีการเปลี่ยนแปลงที่ยังรอซิงค์ กรุณารอสักครู่", "warn"); return; }
      const changes = {};
      // ส่งเฉพาะช่องที่ผู้ใช้แก้ในหน้าต่างนี้ — ช่องที่คนอื่นแก้ระหว่างเปิดอยู่ต้องไม่ถูกค่าเก่าทับ
      const base = JSON.parse(initial);
      for (const [k, v2] of Object.entries(next)) {
        if (JSON.stringify(v2) !== JSON.stringify(base[k]) && JSON.stringify(v2) !== JSON.stringify(current[k])) changes[k] = v2;
      }
      if (!(await confirmOverwrite(log, current, changes))) return;
      if (!Object.keys(changes).length) { toast("ไม่มีการเปลี่ยนแปลง", "info"); m.close(); return; }
      setButtonLoading(btn, true);
      saving = true;
      const res = await updateLog(log.id, changes, current);
      m.close();
      toast(res.status === "local" ? "บันทึกการแก้ไขในเครื่องแล้ว (รอซิงค์)" : "บันทึกการแก้ไขแล้ว", res.status === "local" ? "warn" : "success");
    } catch (err) {
      toast(mapFirebaseError(err, "แก้ไขไม่สำเร็จ"), "error");
    } finally {
      saving = false;
      setButtonLoading(btn, false);
      unlock("edit");
    }
  });
}

/* ---------- AN Thread ---------- */
export function openAnThread(anRaw, opts = {}) {
  const an = normalizeAn(anRaw);
  if (!an) return;
  let mode = "hosxp";
  let logs = [];
  const body = document.createElement("div");
  body.innerHTML = `
    <div id="thUnsure" class="empty:hidden"></div>
    <div id="thAdr" class="mb-3 empty:hidden"></div>
    <div id="thView" class="seg seg-wrap mb-3" role="group" aria-label="มุมมอง AN Thread">
      <button type="button" class="seg-btn" data-view="overview" aria-pressed="false">${ico("patient")} ภาพรวมผู้ป่วย</button>
      <button type="button" class="seg-btn" data-view="drp" aria-pressed="true">${ico("pill")} บันทึก DRP <span id="thDrpCount" class="tabular-nums"></span></button>
      <button type="button" class="seg-btn" data-view="soap" aria-pressed="false">${ico("soap")} SOAP Note <span id="thSoapCount" class="tabular-nums"></span></button>
    </div>
    <div id="thDrpView">
      <div class="flex flex-wrap items-center gap-2 mb-3">
        <div id="thSeg" class="seg seg-wrap"></div>
        <button type="button" class="btn btn-primary btn-sm" id="thCopyAll">${ico("copy")} คัดลอกทั้งเคส</button>
        <button type="button" class="btn btn-soft btn-sm no-present" id="thFollow">${ico("plus")} บันทึกปัญหาเพิ่มของ AN นี้</button>
      </div>
      <div id="thSummary" class="text-xs text-slate-500 mb-2 tabular-nums"></div>
      <div id="thList" class="timeline space-y-3">${skeletonCards(2)}</div>
    </div>
    <div id="thSoapView" hidden></div>
    <div id="thOverview" hidden><div class="skeleton h-24 w-full"></div></div>
    <div id="thDeleted" class="mt-3" hidden></div>`;
  const unsubscribeHolder = { fn: null, soap: null };
  let soapNotes = [];
  let soapLoaded = false, logsLoaded = false, unsureT = 0;
  /* ยังไม่ได้คำตอบจากระบบ: ออฟไลน์บอกทันที · ออนไลน์รอ 2.5 วิ ก่อน (ปกติมาทัน ป้ายไม่กะพริบ) */
  const setUnsure = (on, now = !state.network.online) => {
    clearTimeout(unsureT);
    const box = body.querySelector("#thUnsure");
    if (!box) return;
    if (!on) box.innerHTML = "";
    else if (box.innerHTML) return;
    else if (now) box.innerHTML = partialNoteHtml(an, { retry: false });
    else unsureT = setTimeout(() => setUnsure(true, true), 2500);
  };
  const noneText = (list, none) => (!list.partial ? none : state.network.online ? "กำลังดึงข้อมูล…" : "ไม่มีในเครื่องนี้ — ต้องออนไลน์เพื่อดึงจากระบบ");
  const m = openModal({
    title: `🧵 AN Thread: ${an}`,
    subtitle: "ผู้ป่วยรายบุคคล — ไทม์ไลน์ทุกบันทึกและ SOAP จากเภสัชกรทุกคน (เก่า → ใหม่)",
    size: "wide",
    body,
    onClose: () => { clearTimeout(unsureT); unsubscribeHolder.fn?.(); unsubscribeHolder.soap?.(); threadCache = []; },
  });
  const setView = (v) => {
    body.querySelectorAll("#thView [data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === v)));
    body.querySelector("#thDrpView").hidden = v !== "drp";
    body.querySelector("#thSoapView").hidden = v !== "soap";
    body.querySelector("#thOverview").hidden = v !== "overview";
  };
  /* ---------- ภาพรวมผู้ป่วยรายบุคคล: สรุป + ไทม์ไลน์รวมบันทึก DRP และ SOAP ---------- */
  const renderOverview = () => {
    const box = body.querySelector("#thOverview");
    if (!box || !logsLoaded) return;
    const pts = (f) => [...logs].reverse().find((l) => l[f] !== null && l[f] !== undefined)?.[f] ?? null;
    const dates = [...logs.map((l) => l.serviceDate), ...soapNotes.map((n) => n.serviceDate)].filter(Boolean).sort();
    const first = dates[0], last = dates[dates.length - 1];
    const days = first && last ? Math.round((new Date(`${last}T00:00:00`) - new Date(`${first}T00:00:00`)) / 86400000) + 1 : 0;
    const wards = uniq([...logs.map((l) => l.ward), ...soapNotes.map((n) => n.ward)].filter(Boolean));
    const drp = logs.reduce((a, l) => a + l.drpCategories.length, 0);
    const resp = logs.filter((l) => l.drpCategories.length && l.outcomeStatus !== "Pending");
    const acc = resp.filter((l) => ["Accepted", "Modified"].includes(l.outcomeStatus)).length;
    const pending = logs.filter((l) => l.outcomeStatus === "Pending").length;
    const cos = logs.map((l) => clinicalOutcomeMeta(l.clinicalOutcome)).filter(Boolean);
    const cost = logs.reduce((a, l) => a + (l.costSaving || 0), 0);
    const pt = patientInfoText({ patientAge: pts("patientAge"), patientWeight: pts("patientWeight"), crcl: pts("crcl") });
    const risks = uniq(logs.flatMap((l) => l.riskTags));
    const tile = (label, value) => `<div><span>${label}</span><b>${value}</b></div>`;
    const items = [
      ...logs.map((l) => ({ t: l._createdMs, d: l.serviceDate, kind: "drp", l })),
      ...soapNotes.map((n) => ({ t: n._createdMs, d: n.serviceDate, kind: "soap", n })),
    ].sort((a, b) => (a.d === b.d ? a.t - b.t : a.d < b.d ? -1 : 1));
    const acts = patientActionsHtml(an, { skip: ["thread"] });
    const start = acts ? `<div class="th-start no-present" role="group" aria-label="เริ่มงานกับ AN นี้"><span>เริ่มงานกับ AN นี้</span>${acts}</div>` : "";
    if (!items.length) { box.innerHTML = `${start}<p class="text-sm text-slate-500">${noneText(logs, "ยังไม่มีบันทึกของ AN นี้")}</p>`; return; }
    box.innerHTML = `${start}
      <div class="pt-summary mb-3">
        ${tile("ช่วงที่ได้รับการบริบาล", first ? `${escapeHtml(formatServiceDate(first))}${last !== first ? ` – ${escapeHtml(formatServiceDate(last))}` : ""}` : "-")}
        ${tile("จำนวนวัน", `${fmtIntTh(days)} วัน`)}
        ${tile("หอผู้ป่วย", escapeHtml(wards.join(" → ") || "-"))}
        ${tile("ข้อมูลผู้ป่วยล่าสุด", escapeHtml(pt || "ยังไม่ระบุ"))}
        ${tile("DRP / การบริบาล", `${fmtIntTh(drp)} / ${fmtIntTh(logs.length)} ครั้ง`)}
        ${tile("แพทย์ยอมรับ", resp.length ? `${Math.round((acc / resp.length) * 100)}% (${acc}/${resp.length})` : "–")}
        ${tile("รอติดตาม", pending ? `<span class="text-amber-600">${pending} เคส</span>` : "0")}
        ${tile("SOAP Note", soapLoaded ? `${soapNotes.length} ครั้ง` : "…")}
        ${cos.length ? tile("ผลลัพธ์ทางคลินิก", cos.map((c) => emo(c.icon)).join(" ") + ` <small class="text-slate-500">${escapeHtml(cos[cos.length - 1].short)}</small>`) : ""}
        ${cost ? tile("มูลค่าที่ประหยัดได้", escapeHtml(fmtBaht(cost))) : ""}
      </div>
      ${risks.length ? `<div class="flex flex-wrap gap-1 mb-3">${risks.map((t) => `<span class="tag-mini risk">${emo(RISK_ICON[t])} ${escapeHtml(t)}</span>`).join("")}</div>` : ""}
      <div class="timeline space-y-3">${items.map((it) => it.kind === "drp" ? `
        <div class="timeline-item ${it.l.outcomeStatus === "Pending" ? "pending" : it.l.outcomeStatus === "Rejected" ? "rejected" : ""}">
          <div class="card p-3 space-y-1">
            <div class="flex flex-wrap items-center gap-2 text-sm"><span class="font-bold tabular-nums">${escapeHtml(formatServiceDate(it.l.serviceDate))}</span><span class="badge badge-modified">${ico("pill")} DRP</span><span class="text-slate-500">${escapeHtml(it.l.ward)} • ${ico("user")} ${escapeHtml(it.l.pharmacistName)}</span><span class="ml-auto badge ${outcomeMeta(it.l.outcomeStatus).badge}">${escapeHtml(outcomeMeta(it.l.outcomeStatus).short)}</span></div>
            <p class="font-semibold">${escapeHtml(it.l.drugName)} <span class="text-sm font-normal text-slate-600">— ${escapeHtml(it.l.drpCategories.map((d) => DRP_SHORT[d] ?? d).join(", ") || (it.l.techChecks?.length ? "ประเมินเทคนิคการใช้ยา" : "-"))}</span></p>
            <p class="text-sm text-slate-600">→ ${escapeHtml(it.l.interventions.map((d) => INT_SHORT[d] ?? d).join(", ") || "-")}</p>
            ${extraInfoHtml(it.l)}
          </div>
        </div>` : `
        <div class="timeline-item is-soap">
          <div class="card p-3 space-y-1">
            <div class="flex flex-wrap items-center gap-2 text-sm"><span class="font-bold tabular-nums">${escapeHtml(formatServiceDate(it.n.serviceDate))}</span><span class="badge badge-accepted">${ico("soap")} SOAP</span><span class="text-slate-500">${escapeHtml(it.n.ward)} • ${ico("user")} ${escapeHtml(it.n.pharmacistName)}</span>${it.n.followUpDate ? `<span class="ml-auto text-xs text-slate-500">นัดติดตาม ${escapeHtml(formatServiceDate(it.n.followUpDate))}</span>` : ""}</div>
            ${it.n.problem ? `<p class="font-semibold">${escapeHtml(it.n.problem)}</p>` : ""}
            ${it.n.assessment ? `<p class="text-sm text-slate-600 line-clamp-2"><b>A:</b> ${escapeHtml(it.n.assessment)}</p>` : ""}
            ${it.n.plan ? `<p class="text-sm text-slate-600 line-clamp-2"><b>P:</b> ${escapeHtml(it.n.plan)}</p>` : ""}
          </div>
        </div>`).join("")}</div>
      <p class="text-xs text-slate-500 mt-2">ดูรายละเอียด/แก้ไขแต่ละรายการได้ที่แท็บ “บันทึก DRP” และ “SOAP Note”</p>`;
  };
  body.querySelector("#thView").addEventListener("click", (e) => { const b = e.target.closest("[data-view]"); if (b) setView(b.dataset.view); });
  unsubscribeHolder.soap = mountSoapThread(body.querySelector("#thSoapView"), an, {
    onCount: (n, list = []) => { const c = body.querySelector("#thSoapCount"); if (c) c.textContent = `(${n})`; soapNotes = list; soapLoaded = true; renderOverview(); },
    closeParent: () => m.close(),
  });
  body.querySelector("#thOverview").addEventListener("click", (e) => {
    const b = e.target.closest("[data-pt-act]");
    if (!b) return;
    const last = logs[logs.length - 1], note = [...soapNotes].sort((x, y) => str(x.serviceDate).localeCompare(str(y.serviceDate))).at(-1);
    m.close();
    runPatientAction(ctx, b.dataset.ptAct, { an, ward: last?.ward || note?.ward || "", problem: note?.problem || "" });
  });
  setView(opts.view === "soap" ? "soap" : opts.view === "drp" ? "drp" : "overview");
  renderSegmented(body.querySelector("#thSeg"), [
    { value: "hosxp", label: "🏥 สรุปทั้งเคสสำหรับ HOSxP" },
    { value: "general", label: "รูปแบบบันทึกทั่วไป" },
    { value: "handover", label: "รูปแบบสรุปส่งต่อ/ปรึกษาทีม" },
  ], mode, (v) => { mode = v; });
  body.querySelector("#thCopyAll").addEventListener("click", (e) => {
    if (!logs.length) { toast("ยังไม่มีข้อมูลให้คัดลอก", "warn"); return; }
    if (mode === "hosxp") { copyTextWithFeedback(formatHosxpNote(logs), e.currentTarget, toast, `คัดลอกสรุป AN ${an} (${logs.length} ปัญหา) แล้ว — นำไปวางใน HOSxP ได้เลย`); return; }
    copyTextWithFeedback(formatThreadText(logs, mode), e.currentTarget, toast, `คัดลอก AN Thread (${mode === "general" ? "ทั่วไป" : "ส่งต่อ"}) แล้ว`);
  });
  body.querySelector("#thFollow").addEventListener("click", () => {
    const latest = logs[logs.length - 1] ?? { an };
    m.close();
    ctx.prefillQuickLog?.(latest);
  });
  body.querySelector("#thList").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    if (btn.dataset.act === "thread") return; // อยู่ใน thread แล้ว
    if (btn.dataset.act === "edit") m.close();
    handleAction(btn, logs);
  });
  const renderThread = (list) => {
    logs = list;
    threadCache = list;
    logsLoaded = true;
    setUnsure(!!list.partial);
    renderOverview();
    const listEl = body.querySelector("#thList");
    if (!listEl) return;
    const cnt = body.querySelector("#thDrpCount");
    if (cnt) cnt.textContent = `(${list.length})`;
    const adr = body.querySelector("#thAdr");
    if (adr) adr.innerHTML = adrAlertHtml(adrAlerts(list));
    if (!list.length) {
      listEl.innerHTML = `<p class="text-sm text-slate-500">${noneText(list, "ไม่พบบันทึก DRP ของ AN นี้")}</p>`;
      body.querySelector("#thSummary").textContent = "";
      return;
    }
    const pending = list.filter((l) => l.outcomeStatus === "Pending").length;
    const pharms = uniq(list.map((l) => l.pharmacistName));
    body.querySelector("#thSummary").textContent = `${list.length} รายการ • เภสัชกร ${pharms.length} คน (${pharms.join(", ")})${pending ? ` • รอติดตาม ${pending}` : ""}`;
    listEl.innerHTML = list.map((l) => {
      const om = outcomeMeta(l.outcomeStatus);
      const c = chipsHtml(l);
      return `
      <div class="timeline-item ${l.outcomeStatus === "Pending" ? "pending" : l.outcomeStatus === "Rejected" ? "rejected" : ""}">
        <div class="card rec-card ${l._pending ? "is-pending-sync" : ""}" data-st="${escapeHtml(l.outcomeStatus)}">
          <div class="rec-head">
            <span class="font-bold tabular-nums">${escapeHtml(formatServiceDate(l.serviceDate))}</span>
            <span class="rec-where"><b>${escapeHtml(l.ward)}</b></span>
            <span class="rec-badges">${isHighlightCase(l) ? `<span class="badge badge-pending">${ico("star")}</span>` : ""}<span class="badge ${severityMeta(l.severityLevel).badge}">${escapeHtml(severityMeta(l.severityLevel).short)}</span><span class="badge ${om.badge}">${escapeHtml(om.short)}</span></span>
          </div>
          <div class="rec-body">
          <p class="rec-title">${ico("pill")} <span>${escapeHtml(l.drugName)}</span></p>
          <div class="rec-chips">${c.risk}${c.drp}${c.ints}</div>
          ${drpDetailsHtml(l)}
          ${l.clinicalValues ? `<p class="rec-line tabular-nums">${ico("scope")} ${escapeHtml(l.clinicalValues)}</p>` : ""}
          ${l.clinicalNote ? `<p class="rec-line whitespace-pre-line">${ico("msg")} ${escapeHtml(l.clinicalNote)}</p>` : ""}
          ${extraInfoHtml(l)}
          </div>
          ${resolveButtons(l)}
          <div class="rec-foot">
            <div class="rec-by"><span class="rec-who">${ico("user")} ${escapeHtml(l.pharmacistName)}</span> <span class="rec-when tabular-nums">${editedBy(l)}${escapeHtml(formatFirestoreDate(l.updatedAt))}${l._pending ? ` <span class="badge badge-sync">${ico("hourglass")} รอซิงค์ขึ้นระบบ</span>` : ""}</span></div>
            <div class="card-actions" role="group" aria-label="คำสั่งของรายการนี้">${actionButtons(l, { compact: true })}</div>
          </div>
        </div>
      </div>`;
    }).join("");
  };
  mountDeleted(body.querySelector("#thDeleted"), an);
  unsubscribeHolder.fn = watchAnThread(an, renderThread, (err) => {
    setUnsure(true, true);
    const listEl = body.querySelector("#thList");
    if (listEl) listEl.innerHTML = `<p class="text-sm text-rose-700">${escapeHtml(mapFirebaseError(err, "โหลด AN Thread ไม่สำเร็จ"))}</p>`;
  });
  return m;
}

/* ---------- CSV ---------- */
function exportCsv() {
  if (!canExport()) { toast("คุณไม่มีสิทธิ์ Export ข้อมูล", "error"); return; }
  const rows = lastFiltered;
  if (!rows.length) { toast("ไม่มีข้อมูลตามตัวกรองให้ Export", "warn"); return; }
  const headers = [
    { label: "serviceDate", key: "serviceDate" },
    { label: "AN", key: "an" },
    { label: "Ward", key: "ward" },
    { label: "เภสัชกร", key: "pharmacistName" },
    { label: "ที่มา", get: (r) => sourceMeta(r.detectionSource).label },
    { label: "ยา", key: "drugName" },
    { label: "แท็กความเสี่ยง", key: "riskTags" },
    { label: "DRP", key: "drpCategories" },
    { label: "การจัดการ", key: "interventions" },
    { label: "รายละเอียด DRP (แบบฟอร์ม)", get: (r) => formatDrpDetailLines(r).join(" | ") },
    { label: "ประเมินเทคนิคการใช้ยา", get: (r) => formatTechCheckLines(r).join(" | ") },
    { label: "ค่าทางคลินิก", key: "clinicalValues" },
    { label: "อายุ (ปี)", get: (r) => r.patientAge ?? "" },
    { label: "น้ำหนัก (kg)", get: (r) => r.patientWeight ?? "" },
    { label: "CrCl (mL/min)", get: (r) => r.crcl ?? "" },
    { label: "รายละเอียด", key: "clinicalNote" },
    { label: "ผลลัพธ์", get: (r) => outcomeMeta(r.outcomeStatus).label },
    { label: "ระดับความรุนแรง", key: "severityLevel" },
    { label: "ผลลัพธ์ทางคลินิก", get: (r) => clinicalOutcomeMeta(r.clinicalOutcome)?.label ?? "" },
    { label: "หลักฐานผลลัพธ์ทางคลินิก", key: "clinicalOutcomeNote" },
    { label: "มูลค่าที่ประหยัดได้ (บาท)", get: (r) => r.costSaving ?? "" },
    { label: "ประเภทมูลค่า", get: (r) => costTypeMeta(r.costType)?.label ?? "" },
    { label: "ได้ผลตอบรับเมื่อ", get: (r) => formatFirestoreDate(r.resolvedAt, { fallback: "", short: false }) },
    { label: "เคสเด่น", get: (r) => (isHighlightCase(r) ? "Y" : "") },
    { label: "บันทึกเมื่อ", get: (r) => formatFirestoreDate(r.createdAt, { fallback: "", short: false }) },
    { label: "แก้ไขล่าสุดโดย", key: "updatedByName" },
    { label: "แก้ไขล่าสุดเมื่อ", get: (r) => formatFirestoreDate(r.updatedAt, { fallback: "", short: false }) },
    { label: "รอซิงค์", get: (r) => (r._pending ? "Y" : "") },
    { label: "id", key: "id" },
  ];
  downloadCsv(`ipd-pharmcare-logs_${isDemo() ? "DEMO_" : ""}${fileStamp()}.csv`, headers, rows);
  toast(`Export CSV ${rows.length} รายการแล้ว`, "success");
}
