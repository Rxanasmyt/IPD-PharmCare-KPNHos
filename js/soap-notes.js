/* =====================================================================
 * js/soap-notes.js — แท็บ SOAP Note ของเภสัชกร (แยกจากบันทึก DRP)
 *  - บันทึก S/O/A/P ต่อผู้ป่วย (AN) ต่อครั้ง + ปัญหา/การวินิจฉัย + วันนัดติดตาม
 *  - รายการล่าสุดแบบ realtime / ทั้งเดือน, ค้นหา AN (ดึงประวัติทั้งหมดของ AN), เฉพาะของฉัน,
 *    ตัวกรอง "ถึงกำหนดติดตาม"
 *  - ฟอร์มแสดง SOAP ครั้งก่อนของ AN เดียวกัน + ฉบับร่างอัตโนมัติ (เฉพาะการเขียนใหม่)
 *  - mountSoapThread() ใช้แสดงไทม์ไลน์ SOAP ใน AN Thread
 * ===================================================================== */

import { ico } from "./icons.js";
import { SOAP_SNIPPETS } from "./constants.js";
import { state, on, lock, unlock, getActivePharmacist, getLastWard, isDemo, lsGet, lsSet } from "./state.js";
import {
  escapeHtml, debounce, normalizeAn, committedAn, normalizeText, normalizeMultiline, formatServiceDate, composeSoapNote, isValidYmd, anError,
  getTodayLocalDateString, toLocalDateString, copyTextWithFeedback, mapFirebaseError, downloadCsv, fileStamp, str, adrAlerts, adrAlertText,
} from "./utils.js";
import { formatFirestoreDate } from "./firebase.js";
import { focusSoon, editedBy, partialNoteHtml, dayGroups, hitHtml, foldButton, syncHeaderHeight, $, toast, openModal, confirmDialog, renderSegmented, bindClearButton, skeletonCards, emptyState, setButtonLoading, adrAlertHtml } from "./ui.js";
import { swapList } from "./ui-motion.js";
import {
  subscribeSoapNotes, loadMoreSoap, setSoapMonth, watchSoapByAn, fetchSoapByAn, createSoapNote, updateSoapNote, deleteSoapNote,
  fetchLogsByAn,
  latestOf,
} from "./data-service.js";
import { openAuditHistory, confirmOverwrite, toastDeleted, deleteHint } from "./audit-view.js";
import { loadSoapDraft, saveSoapDraft } from "./prefs.js";
import { soapTypos, applyTypoFix, applyAllFixes, checkListHtml } from "./soap-check.js";
import { drugCatalog } from "./formulary.js";
import { attachVoice } from "./voice.js";
import { readSoapNote, saidIn } from "./soap-read.js";
import { detailsFromSoap } from "./soap-autofill.js";
import { parseSmartEntry, drugMentions } from "./smart-entry.js";
import { canEditLog, canDeleteLog, canExport, getAllowedWards, isWardAllowed, isActive } from "./auth-rbac.js";

const MAX_SOAP = 3000;
const SOAP_FIELDS = [
  { id: "subjective", letter: "S", label: "Subjective", hint: "อาการ/ข้อมูลจากผู้ป่วย ญาติ หรือทีม", rows: 3 },
  { id: "objective", letter: "O", label: "Objective", hint: "สัญญาณชีพ ผลแล็บ ยาที่ได้รับ", rows: 3 },
  { id: "assessment", letter: "A", label: "Assessment", hint: "การประเมินปัญหาเกี่ยวกับยา", rows: 3 },
  { id: "plan", letter: "P", label: "Plan", hint: "แผนการดูแล/ข้อเสนอแนะ/การติดตาม", rows: 3 },
];
const AN_RE = /^(?=.*\d)[0-9A-Z./-]{4,}$/;

let ctx = {};
let el = {};
const filters = { scope: "all", search: "", month: "", due: false };
let remote = { an: "", list: [] };
let lastFiltered = [];

/* ---------- helpers ---------- */
const today = () => getTodayLocalDateString();
// ฉบับร่าง: เครื่องที่จดจำการเข้าสู่ระบบ → localStorage / เครื่องส่วนกลาง → sessionStorage และล้างเมื่อออกจากระบบ
const loadDraft = loadSoapDraft;
const saveDraft = saveSoapDraft;
const hasSoapText = (n) => SOAP_FIELDS.some((f) => str(n?.[f.id]).trim());

/** โน้ตที่ "ถึงกำหนดติดตาม": มีวันนัด ≤ วันนี้ และยังไม่มี SOAP ใหม่กว่าของ AN เดียวกันตั้งแต่วันนัด */
/** ผลตอบรับ "ยอมรับ" / ความรุนแรงระดับ 1 ที่บันทึกไว้แต่ไม่ได้เขียนใน SOAP = อาจเป็นแค่ค่าเริ่มต้นของฟอร์ม → ไม่ใส่ในข้อความที่คัดลอก */
function unstatedInSoap(n, log) {
  if (!log || !hasSoapText(n)) return {};
  const r = readSoapNote(n, { drugs: drugCatalog() });
  return { outcome: log.outcomeStatus === "Accepted" && !r.outcomeStatus, severity: Number(log.severityLevel) === 1 && !r.severityLevel, said: saidIn(r, detailsFromSoap(n, r, { findDrugs: (t) => parseSmartEntry(t, { drugs: drugCatalog() }).drugs, mentions: (t) => drugMentions(t, drugCatalog()), drug: str(log.drugName) })) };
}
/**
 * ข้อความ SOAP สำหรับคัดลอก — เรียบเรียงแบบเดียวกับหน้าบันทึก (composeSoapNote)
 * รวมบันทึก DRP ที่บันทึกพร้อม SOAP นี้ (AN/วันที่/เภสัชกรเดียวกัน ภายใน 3 นาที — บันทึกครั้งเดียวกัน) เพื่อแสดงปัญหา รายละเอียด การจัดการ ผลตอบรับ
 */
function soapCopyText(n) {
  const near = (l) => l.an === n.an && l.serviceDate === n.serviceDate && l.pharmacistName === n.pharmacistName && Math.abs((l._createdMs ?? 0) - (n._createdMs ?? 0)) <= 3 * 60000;
  const pool = [...new Map([...state.adrLogs, ...state.workLogs, ...state.logs].map((l) => [l.id, l])).values()]; // ADR ทั้งหมด + งานล่าสุด: ประวัติแพ้ยาต้องไม่หายเมื่อเลือกเดือนย้อนหลัง
  const logs = pool.filter(near).sort((a, b) => (a._createdMs ?? 0) - (b._createdMs ?? 0));
  const all = pool.filter((l) => l.an === n.an);
  return composeSoapNote(n, logs, { alerts: adrAlerts(all), omit: unstatedInSoap(n, logs[0]) });
}
const poolByAn = new WeakMap(); // รายการเดียวกันถูกถามซ้ำหลายครั้งต่อการวาด 1 ครั้ง → จัดกลุ่มตาม AN ครั้งเดียว
function isDue(n, pool) {
  if (!n.followUpDate || n.followUpDate > today()) return false;
  let by = poolByAn.get(pool);
  if (!by || by.size0 !== pool.length) {
    by = { size0: pool.length, map: new Map() };
    for (const x of pool) { const a = by.map.get(x.an); if (a) a.push(x); else by.map.set(x.an, [x]); }
    poolByAn.set(pool, by);
  }
  return !(by.map.get(n.an) ?? []).some((x) => x.id !== n.id && x.serviceDate >= n.followUpDate);
}

function followBadge(n, pool) {
  if (!n.followUpDate) return "";
  const due = isDue(n, pool);
  return `<span class="badge ${due ? "badge-pending" : "badge-sev1"}" title="วันนัดติดตาม">${ico("cal")} ${due ? "ถึงกำหนดติดตาม " : "ติดตาม "}${escapeHtml(formatServiceDate(n.followUpDate))}</span>`;
}

function soapBlocks(n, { clamp = true } = {}) {
  return SOAP_FIELDS.filter((f) => str(n[f.id]).trim()).map((f) => `
    <div class="soap-row">
      <span class="soap-letter soap-${f.letter.toLowerCase()}" title="${f.label}">${f.letter}</span>
      <p class="soap-text ${clamp ? "is-clamped" : ""}">${clamp ? hit(n[f.id]) : escapeHtml(n[f.id])}</p>
    </div>`).join("");
}

function noteActions(n, { inThread = false } = {}) {
  return `
    <button type="button" class="btn btn-ghost btn-sm" data-sact="copy" data-id="${escapeHtml(n.id)}">${ico("copy")} คัดลอก</button>
    ${inThread ? "" : `<button type="button" class="btn btn-ghost btn-sm" data-sact="thread" data-an="${escapeHtml(n.an)}" title="ดู SOAP ทั้งหมดของ AN นี้">${ico("timeline")} ทั้งหมดของ AN</button>`}
    ${isActive() ? `<button type="button" class="btn btn-soft btn-sm no-present" data-sact="follow" data-id="${escapeHtml(n.id)}" title="เขียน SOAP ครั้งถัดไปของ AN นี้">${ico("plus")} ติดตามต่อ</button>` : ""}
    ${isActive() ? `<button type="button" class="btn btn-ghost btn-sm no-present" data-sact="drp" data-id="${escapeHtml(n.id)}" title="บันทึกปัญหา DRP ของ AN นี้">${ico("pill")} บันทึก DRP</button>` : ""}
    ${canEditLog(n) && followOpen(n, duePoolAll()) ? `<button type="button" class="btn btn-ghost btn-sm no-present" data-sact="resched" data-id="${escapeHtml(n.id)}" title="เลื่อนหรือปิดนัดติดตาม">${ico("cal")} เลื่อนนัด</button>` : ""}
    ${canEditLog(n) ? `<button type="button" class="btn btn-ghost btn-sm no-present" data-sact="edit" data-id="${escapeHtml(n.id)}">${ico("edit")} แก้ไข</button>` : ""}
    <button type="button" class="btn btn-ghost btn-sm no-present" data-sact="audit" data-id="${escapeHtml(n.id)}" title="ประวัติการแก้ไข">${ico("history")} ประวัติ</button>
    ${canDeleteLog(n) ? `<button type="button" class="btn btn-danger btn-sm no-present" data-sact="delete" data-id="${escapeHtml(n.id)}" aria-label="ลบ SOAP Note">${ico("trash")}</button>` : ""}`;
}

const hit = (text) => hitHtml(text, filters.search);
const foldBtn = (n, open) => foldButton(`data-sact="fold" data-id="${escapeHtml(n.id)}"`, open, `SOAP AN ${n.an}`);
/** แถวกระชับ: AN · ปัญหา · บรรทัดแรกของ A/P · นัดติดตาม */
function miniHtml(n, pool) {
  const q = filters.search.toLowerCase();
  const texts = SOAP_FIELDS.filter((f) => str(n[f.id]).trim());
  // ค้นหาอยู่ → แสดงช่องที่มีคำนั้น · ปกติ → Assessment ก่อน
  const f = (q && texts.find((x) => str(n[x.id]).toLowerCase().includes(q))) || texts.find((x) => x.letter === "A") || texts[0];
  const at = f && q ? str(n[f.id]).toLowerCase().indexOf(q) : -1;
  const line = f ? `${at > 40 ? "…" : ""}${str(n[f.id]).slice(at > 40 ? at - 20 : 0).slice(0, 180)}`.replace(/\s+/g, " ") : "";
  return `
  <article class="card soap-card rec-card is-mini ${n._pending ? "is-pending-sync" : ""}" data-id="${escapeHtml(n.id)}">
    <div class="mini-main">
      <p class="mini-top"><button type="button" class="an-link tabular-nums" data-sact="thread" data-an="${escapeHtml(n.an)}" title="ดู SOAP ทั้งหมดของ AN นี้">AN ${hit(n.an)}</button> <span>${escapeHtml(n.ward || "-")}</span></p>
      <div class="mini-drug">${n.problem ? `<b>${hit(n.problem)}</b>` : ""}${f ? `<p class="mini-line"><b class="mini-l">${f.letter}</b> ${hit(line)}</p>` : ""}</div>
    </div>
    <div class="mini-side">${followBadge(n, pool)}${n._pending ? `<span class="badge badge-sync">${ico("hourglass")} รอซิงค์</span>` : ""}</div>
    ${foldBtn(n, false)}
  </article>`;
}
function cardHtml(n, pool, { inThread = false, fold = false } = {}) {
  return `
  <article class="card soap-card rec-card ${fold ? "is-expanded" : ""} ${n._pending ? "is-pending-sync" : ""}" data-id="${escapeHtml(n.id)}">
    <div class="rec-head">
      ${inThread
        ? `<span class="font-bold tabular-nums">${escapeHtml(formatServiceDate(n.serviceDate))}</span>`
        : `<button type="button" class="an-link text-base tabular-nums" data-sact="thread" data-an="${escapeHtml(n.an)}" title="ดู SOAP ทั้งหมดของ AN นี้">AN ${hit(n.an)}</button>
           `}
      <span class="rec-where"><b>${escapeHtml(n.ward || "-")}</b> ${inThread ? "" : `<span class="tabular-nums">${escapeHtml(formatServiceDate(n.serviceDate))}</span>`}</span>
      <span class="rec-badges">${followBadge(n, pool)}${fold ? foldBtn(n, true) : ""}</span>
    </div>
    ${n.problem ? `<p class="rec-title">${ico("soap")} <span>${inThread ? escapeHtml(n.problem) : hit(n.problem)}</span></p>` : ""}
    <div class="soap-body space-y-1.5">${soapBlocks(n, { clamp: !inThread })}</div>
    ${!inThread && !fold ? `<button type="button" class="soap-more text-xs font-semibold text-brand-700 hover:underline" data-sact="expand" aria-expanded="false">แสดงทั้งหมด ▾</button>` : ""}
    <div class="rec-foot">
      <div class="rec-by">
        <span class="rec-who">${ico("user")} ${escapeHtml(n.pharmacistName || "-")}</span>
        <span class="rec-when tabular-nums">${editedBy(n)}${escapeHtml(formatFirestoreDate(n.updatedAt, { fallback: "รอเวลาเซิร์ฟเวอร์" }))}</span>
        ${n._pending ? `<span class="badge badge-sync ml-1">${ico("hourglass")} รอซิงค์ขึ้นระบบ</span>` : ""}
      </div>
      <div class="card-actions" role="group" aria-label="คำสั่งของ SOAP Note นี้">${noteActions(n, { inThread })}</div>
    </div>
  </article>`;
}

/* =====================================================================
 * แท็บ SOAP Note
 * ===================================================================== */
export function init(appCtx) {
  ctx = appCtx;
  ctx.openSoapForm = openSoapForm;
  const panel = document.getElementById("tab-soap");
  panel.innerHTML = `
    <div class="page-head flex flex-wrap items-end justify-between gap-2 mb-3">
      <div class="page-head-txt">
        <h2 class="text-lg sm:text-xl font-extrabold tracking-tight">SOAP Note เภสัชกร</h2>
        <p class="text-sm text-slate-500">บันทึกการติดตามผู้ป่วยรายวัน (S/O/A/P) — ดูย้อนหลังตาม AN ได้ทุกครั้ง</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button type="button" id="sExportCsv" class="btn btn-ghost btn-sm" hidden>${ico("download")} Export CSV</button>
        <button type="button" id="sNew" class="btn btn-primary btn-sm no-present">${ico("plus")} เขียน SOAP Note</button>
      </div>
    </div>
    <div class="card card-pad space-y-3 mb-3">
      <div class="flex flex-wrap items-center gap-2 justify-between">
        <div id="sScope" class="seg"></div>
        <button type="button" id="sDue" class="chip chip-filter" aria-pressed="false">${ico("cal")} <span>ถึงกำหนด<span class="s-due-x">ติดตาม</span></span> <span id="sDueCount" class="count tabular-nums">0</span></button>
      </div>
      <div class="s-filter">
        <div class="input-clear-wrap">
          <label for="sSearch" class="sr-only">ค้นหา AN ปัญหา เภสัชกร หรือข้อความ</label>
          <input id="sSearch" type="search" class="field" placeholder="ค้น AN / ข้อความ" autocomplete="off" enterkeyhint="search" />
          <button type="button" id="sSearchClear" class="input-clear" aria-label="ล้างคำค้นหา" hidden>${ico("x")}</button>
        </div>
        <label class="sr-only" for="sMonth">เดือน/ปี</label>
        <div class="month-wrap"><input id="sMonth" type="month" class="field tabular-nums" required title="เลือกเดือน/ปี (เว้นว่าง = ล่าสุด)" /><span class="month-ph" aria-hidden="true">ทุกเดือน<span class="month-ph-x"> (ล่าสุด)</span></span></div>
      </div>
    </div>
    <div class="h-bar text-xs text-slate-500">
      <div class="h-bar-txt">
        <p id="sCount" class="tabular-nums" aria-live="polite"></p>
        <p id="sSourceNote"></p>
      </div>
      <div id="sView" class="seg h-view no-print" role="group" aria-label="มุมมองรายการ"></div>
    </div>
    <div id="sList" class="grid gap-3"></div>
    <div class="mt-4 flex justify-center">
      <button type="button" id="sLoadMore" class="btn btn-ghost" hidden>${ico("download")} โหลดข้อมูลย้อนหลังเพิ่มเติม</button>
    </div>`;
  el = {
    scope: $("#sScope"), due: $("#sDue"), dueCount: $("#sDueCount"), search: $("#sSearch"), searchClear: $("#sSearchClear"),
    month: $("#sMonth"), count: $("#sCount"), sourceNote: $("#sSourceNote"), list: $("#sList"), loadMore: $("#sLoadMore"),
    view: $("#sView"), newBtn: $("#sNew"), exportBtn: $("#sExportCsv"),
  };
  renderSegmented(el.scope, [{ value: "all", label: "👥 ทั้งหมดในฝ่าย" }, { value: "mine", label: "🙋 เฉพาะของฉัน" }], filters.scope, (v) => { filters.scope = v; render(); });
  const debounced = debounce(() => { filters.search = el.search.value.trim(); render(); fetchRemote(); }, 220);
  el.search.addEventListener("input", debounced);
  bindClearButton(el.search, el.searchClear, () => { debounced.cancel(); filters.search = ""; remote = { an: "", list: [] }; render(); });
  el.month.addEventListener("change", () => { filters.month = el.month.value; setSoapMonth(filters.month); render(); });
  el.due.addEventListener("click", () => { filters.due = !filters.due; el.due.setAttribute("aria-pressed", String(filters.due)); render(); });
  el.newBtn.addEventListener("click", () => openSoapForm());
  el.exportBtn.addEventListener("click", exportCsv);
  el.loadMore.addEventListener("click", () => { setButtonLoading(el.loadMore, true, "กำลังโหลด…"); loadMoreSoap(); });
  el.list.addEventListener("click", (e) => {
    if (e.target.closest("[data-empty-reset]")) {
      // ล้างตัวกรองทั้งหมดของ SOAP (ค้นหา / เดือน / ถึงกำหนด / ขอบเขต)
      Object.assign(filters, { scope: "all", search: "", month: "", due: false });
      el.search.value = ""; el.searchClear.hidden = true; remote = { an: "", list: [] };
      el.due.setAttribute("aria-pressed", "false");
      if (el.month.value) { el.month.value = ""; setSoapMonth(""); }
      renderSegmented(el.scope, [{ value: "all", label: "👥 ทั้งหมดในฝ่าย" }, { value: "mine", label: "🙋 เฉพาะของฉัน" }], "all", (v) => { filters.scope = v; render(); });
      render();
      toast("ล้างตัวกรองทั้งหมดแล้ว", "info", { duration: 1400 });
      return;
    }
    const row = e.target.closest(".is-mini");
    if (row && !e.target.closest("button, a") && !String(window.getSelection?.() ?? "")) { toggleRow(row.dataset.id); return; }
    handleAction(e, () => lastFiltered);
  }); // รวมโน้ตถึงกำหนดที่เก่ากว่ารายการล่าสุด
  on("network", () => { if (state.network.online && remote.partial) setTimeout(() => fetchRemote(true), 800); });
  on("soap", () => { setButtonLoading(el.loadMore, false); if (remote.an) fetchRemote(true); if (state.activeTab === "soap") render(); });
  on("profile", () => { if (state.activeTab === "soap") render(); });
  on("soap-recent", () => { if (state.activeTab === "soap") render(); });
  window.addEventListener("resize", debounce(() => { if (state.activeTab === "soap") trimMore(); }, 200));
  document.fonts?.ready?.then(() => { if (state.activeTab === "soap") trimMore(); });
}

export { isDue };
export function onSessionStart() {
  Object.assign(filters, { scope: "all", search: "", month: "", due: false });
  remote = { an: "", list: [] };
  if (el.search) { el.search.value = ""; el.searchClear.hidden = true; el.month.value = ""; el.due.setAttribute("aria-pressed", "false"); }
  opened.clear();
  compact = lsGet(VIEW_KEY(), "") === "compact";
  renderView();
  subscribeSoapNotes();
}
export function onSessionEnd() { remote = { an: "", list: [] }; lastFiltered = []; if (el.list) el.list.innerHTML = ""; }
export function onResync() { subscribeSoapNotes(); }
export function onShow() { syncHeaderHeight(); render(); }

/* มุมมอง เต็ม / กระชับ (จำแยกตามผู้ใช้ในเครื่องนี้) */
const VIEW_KEY = () => `wardrx_soap_view_v1:${state.user?.uid ?? "anon"}`;
let compact = false;
const opened = new Set();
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
/** ปุ่ม "แสดงทั้งหมด" เฉพาะการ์ดที่มีข้อความถูกย่อจริง */
function trimMore() {
  const cards = [...el.list.querySelectorAll(".soap-card:not(.is-expanded):not(.is-mini)")];
  const cut = cards.map((c) => [...c.querySelectorAll(".is-clamped")].some((x) => x.scrollHeight > x.clientHeight + 2));
  cards.forEach((c, i) => { const b = c.querySelector('[data-sact="expand"]'); if (b) b.hidden = !cut[i]; });
}

async function fetchRemote(force = false) {
  const an = normalizeAn(filters.search);
  if (!AN_RE.test(an)) { if (remote.an) { remote = { an: "", list: [] }; render(); } return; }
  if (!force && remote.an === an) return;
  const list = await fetchSoapByAn(an);
  if (normalizeAn(filters.search) !== an) return;
  remote = { an, list, partial: !!list.partial };
  if (state.activeTab === "soap") render();
}

function source() {
  const map = new Map(state.soapNotes.map((n) => [n.id, n]));
  if (remote.an && remote.an === normalizeAn(filters.search)) remote.list.forEach((n) => { if (!map.has(n.id)) map.set(n.id, n); });
  return [...map.values()].sort((a, b) => (b.serviceDate === a.serviceDate ? b._createdMs - a._createdMs : b.serviceDate.localeCompare(a.serviceDate)));
}

function render() {
  if (!el.list) return;
  el.exportBtn.hidden = !canExport();
  el.newBtn.hidden = !isActive();
  if (state.soapError) {
    const denied = state.soapError?.code === "permission-denied";
    el.list.innerHTML = emptyState("⚠️", "โหลด SOAP Note ไม่สำเร็จ", denied
      ? "ฐานข้อมูลยังไม่อนุญาตส่วน SOAP Note — ผู้ดูแลระบบต้อง Publish ไฟล์ firestore.rules ฉบับล่าสุดใน Firebase Console"
      : mapFirebaseError(state.soapError, "ลองกด ⟳ เพื่อซิงค์ใหม่"));
    el.count.textContent = "";
    el.loadMore.hidden = true;
    return;
  }
  if (!state.soapLoaded) {
    el.list.innerHTML = skeletonCards(2);
    el.count.textContent = "กำลังโหลดข้อมูล…";
    el.loadMore.hidden = true;
    return;
  }
  const all = source();
  // นัดติดตาม: รวม SOAP ย้อนหลัง 90 วัน เพื่อไม่ตกหล่นนัดที่เก่ากว่ารายการล่าสุด
  const duePool = [...new Map([...state.soapRecent, ...all].map((n) => [n.id, n])).values()];
  const q = filters.search.toLowerCase();
  const anQ = normalizeAn(filters.search);
  let list = filters.due ? duePool.filter((n) => isDue(n, duePool)).sort((a, b) => a.followUpDate.localeCompare(b.followUpDate)) : all;
  if (filters.scope === "mine") list = list.filter((n) => n.recordedByUid === state.user?.uid);
  if (q) list = list.filter((n) => n.an === anQ || [n.an, n.problem, n.pharmacistName, n.ward, n.subjective, n.objective, n.assessment, n.plan].join(" ").toLowerCase().includes(q));
  el.dueCount.textContent = String(duePool.filter((n) => isDue(n, duePool)).length);
  lastFiltered = list;
  const plain = !filters.month && list.length === state.soapNotes.length && !anQ; // ไม่ได้กรอง → ไม่ต้องบอกจำนวนซ้ำอีกบรรทัด
  el.count.textContent = `แสดง ${list.length.toLocaleString("th-TH")} รายการ${plain ? "ล่าสุด" : ""}`;
  el.sourceNote.textContent = plain ? "" : (filters.month ? `SOAP ทั้งเดือน ${filters.month}` : `${state.soapNotes.length.toLocaleString("th-TH")} รายการล่าสุด`)
    + (remote.an && remote.an === anQ ? (remote.partial ? ` + AN ${remote.an} (ยังดึงประวัติไม่ครบ)` : ` + ทั้งหมดของ AN ${remote.an}`) : "");
  // การ์ดที่กางอ่านอยู่ ต้องไม่หุบเองเมื่อมีข้อมูลใหม่เข้ามา
  const open = new Set([...el.list.querySelectorAll(".soap-card.is-expanded")].map((c) => c.dataset.id));
  swapList(el.list, list.length
    ? dayGroups(list, list, (n) => (filters.due ? n.followUpDate : n.serviceDate), (n) => (compact && !opened.has(n.id) ? miniHtml(n, duePool) : cardHtml(n, duePool, { fold: compact })), filters.due ? { note: dueNote } : {})
    : all.length
      ? emptyState("🔍", "ไม่พบ SOAP Note ตามตัวกรอง", "ลองล้างตัวกรอง หรือค้นหาด้วย AN", `<button type="button" class="btn btn-ghost btn-sm" data-empty-reset>${ico("undo")} ล้างตัวกรองทั้งหมด</button>`)
      : emptyState("📝", "ยังไม่มี SOAP Note", "กด “เขียน SOAP Note” เพื่อเริ่มบันทึกการติดตามผู้ป่วย"), {
    item: ".soap-card",
    after: () => el.list.querySelectorAll(".soap-card").forEach((c) => { if (open.has(c.dataset.id)) expand(c, true); }),
  });
  trimMore();
  el.loadMore.hidden = !(state.soapHasMore && !filters.month);
}
/** หัวกลุ่มของตัวกรอง "ถึงกำหนด": เลยนัดมากี่วัน */
function dueNote(ymd) {
  const late = Math.round((Date.parse(today()) - Date.parse(ymd)) / 864e5);
  return late > 0 ? `เลยนัด ${late.toLocaleString("th-TH")} วัน` : "นัดวันนี้";
}

function expand(card, on) {
  card.classList.toggle("is-expanded", on);
  const b = card.querySelector('[data-sact="expand"]');
  if (b) { b.textContent = on ? "ย่อ ▴" : "แสดงทั้งหมด ▾"; b.setAttribute("aria-expanded", String(on)); }
}
async function handleAction(e, pool) {
  const btn = e.target.closest("[data-sact]");
  if (!btn) return;
  const act = btn.dataset.sact;
  if (act === "fold") { toggleRow(btn.dataset.id); return; }
  if (act === "expand") {
    const card = btn.closest(".soap-card");
    expand(card, !card.classList.contains("is-expanded"));
    return;
  }
  if (act === "thread") { ctx.openAnThread?.(btn.dataset.an, { view: "soap" }); return; }
  const n = pool().find((x) => x.id === btn.dataset.id);
  if (!n) return;
  if (act === "copy") copyTextWithFeedback(soapCopyText(n), btn, toast, "คัดลอก SOAP Note แล้ว — นำไปวางใน HOSxP ได้เลย");
  else if (act === "resched") moveFollowUp(n);
  else if (act === "follow") openSoapForm({ preset: { an: n.an, ward: n.ward, problem: n.problem } });
  else if (act === "audit") openAuditHistory(n, "SOAP Note");
  else if (act === "drp") ctx.prefillQuickLog?.({ an: n.an, ward: n.ward });
  else if (act === "edit") {
    if (n._pending) { toast("รายการนี้ยังรอซิงค์ขึ้นระบบ กรุณารอสักครู่", "warn"); return; }
    openSoapForm({ note: n });
  } else if (act === "delete") doDelete(n);
}

/* ---------- เลื่อนนัด / ปิดนัดติดตาม โดยไม่ต้องเขียน SOAP ใหม่ ---------- */
/** นัดนี้ยังมีผล: ยังไม่ถึงวัน หรือถึงแล้วแต่ยังไม่มี SOAP ใหม่ */
const followOpen = (n, pool) => !!n.followUpDate && (n.followUpDate > today() || isDue(n, pool));
let dueMemo = {};
function duePoolAll() {
  if (dueMemo.a !== state.soapRecent || dueMemo.b !== state.soapNotes) dueMemo = { a: state.soapRecent, b: state.soapNotes, list: [...new Map([...state.soapRecent, ...state.soapNotes].map((n) => [n.id, n])).values()] };
  return dueMemo.list;
}
const plusDays = (k) => { const d = new Date(); return toLocalDateString(new Date(d.getFullYear(), d.getMonth(), d.getDate() + k)); };
const weekday = (ymd) => new Date(`${ymd}T00:00:00`).toLocaleDateString("th-TH", { weekday: "short" });
export function moveFollowUp(n) {
  if (!canEditLog(n)) { toast("เลื่อนนัดได้เฉพาะผู้เขียน SOAP นี้ หรือผู้ที่มีสิทธิ์แก้ไข", "error"); return; }
  if (n._pending) { toast("รายการนี้ยังรอซิงค์ขึ้นระบบ กรุณารอสักครู่", "warn"); return; }
  const body = document.createElement("div");
  body.className = "fu-box";
  body.innerHTML = `
    <p class="fu-now">${ico("cal")} <span>นัดเดิม <b>${escapeHtml(formatServiceDate(n.followUpDate))}</b>${n.problem ? ` · ${escapeHtml(n.problem)}` : ""}</span></p>
    <div class="fu-days" role="group" aria-label="เลือกวันนัดใหม่">${[1, 2, 3, 7].map((k) => { const d = plusDays(k); return `<button type="button" class="fu-day" data-fu="${d}" aria-pressed="false"><small>${k === 1 ? "พรุ่งนี้" : `อีก ${k} วัน`}</small><b>${escapeHtml(weekday(d))}</b><span>${escapeHtml(formatServiceDate(d).replace(/ \d+$/, ""))}</span></button>`; }).join("")}</div>
    <label class="lbl fu-lbl" for="fuDate">หรือเลือกวันอื่น</label>
    <input id="fuDate" type="date" class="field" min="${plusDays(1)}" />
    <p class="fu-hint">เปลี่ยนเฉพาะวันนัด ข้อความ S-O-A-P คงเดิม</p>`;
  const footer = document.createElement("div");
  footer.className = "fu-foot";
  footer.innerHTML = `<button type="button" class="btn btn-ghost" data-fu-act="close">${ico("tick")} ไม่ต้องติดตามแล้ว</button><button type="button" class="btn btn-primary" data-fu-act="move" disabled>เลื่อนนัด</button>`;
  const m = openModal({ title: `AN ${n.an} · นัดติดตาม`, size: "narrow", body, footer });
  const date = body.querySelector("#fuDate"), move = footer.querySelector('[data-fu-act="move"]');
  let pick = "";
  const set = (v) => {
    pick = isValidYmd(v) && v > today() ? v : "";
    body.querySelectorAll("[data-fu]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.fu === pick)));
    move.disabled = !pick;
    move.textContent = pick ? `เลื่อนเป็น ${weekday(pick)} ${formatServiceDate(pick)}` : "เลื่อนนัด";
  };
  body.addEventListener("click", (e) => { const b = e.target.closest("[data-fu]"); if (b) { date.value = b.dataset.fu; set(b.dataset.fu); } });
  date.addEventListener("input", () => set(date.value));
  footer.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-fu-act]");
    if (!b || (b.dataset.fuAct === "move" && !pick)) return;
    const to = b.dataset.fuAct === "move" ? pick : "";
    footer.querySelectorAll("button").forEach((x) => { x.disabled = true; });
    setButtonLoading(b, true, "กำลังบันทึก…");
    if (await saveFollowUp(n, to)) m.close("ok");
    else { setButtonLoading(b, false); footer.querySelectorAll("button").forEach((x) => { x.disabled = false; }); set(pick); }
  });
}
async function saveFollowUp(n, to) {
  try {
    const cur = await latestOf("soap", n);
    if (cur === "deleted") { toast("SOAP Note นี้ถูกลบไปแล้ว", "info"); return true; }
    if (cur.followUpDate !== n.followUpDate) { toast(cur.followUpDate ? `มีผู้เลื่อนนัดเป็น ${formatServiceDate(cur.followUpDate)} ไปแล้ว` : "มีผู้ปิดนัดนี้ไปแล้ว", "info"); return true; }
    // นัดเก่ากว่าของ AN เดียวกันที่ถูกนัดนี้บังอยู่ → ปิดไปด้วย ไม่ให้โผล่กลับมาเป็นงานค้าง
    const pool = duePoolAll();
    const older = pool.filter((x) => x.an === n.an && x.id !== n.id && !x._pending && x.serviceDate <= n.serviceDate && isDue(x, pool) && canEditLog(x));
    const done = [];
    let local = false;
    for (const [x, v] of [[cur, to], ...older.map((x) => [x, ""])]) {
      const res = await updateSoapNote(x.id, { followUpDate: v }, x);
      local ||= res.status === "local";
      done.push([x, v]);
    }
    toast(`${to ? `เลื่อนนัด AN ${n.an} เป็น ${formatServiceDate(to)} แล้ว` : `ปิดนัดติดตาม AN ${n.an} แล้ว`}${local ? " (รอซิงค์)" : ""}`, local ? "warn" : "success", local ? {} : { duration: 10000, action: { label: "เลิกทำ", run: () => undoFollowUp(done) } });
    return true;
  } catch (err) {
    toast(mapFirebaseError(err, "เปลี่ยนวันนัดไม่สำเร็จ"), "error");
    return false;
  }
}
async function undoFollowUp(done) {
  try {
    for (const [x, v] of done) {
      const cur = await latestOf("soap", x);
      if (cur === "deleted" || cur.followUpDate !== v) continue; // มีผู้แก้ต่อแล้ว → ไม่ทับ
      await updateSoapNote(x.id, { followUpDate: x.followUpDate }, cur);
    }
    toast("คืนวันนัดเดิมแล้ว", "info");
  } catch (err) { toast(mapFirebaseError(err, "คืนวันนัดไม่สำเร็จ"), "error"); }
}

async function doDelete(n) {
  if (n._pending) { toast("รายการนี้ยังรอซิงค์ขึ้นระบบ กรุณารอสักครู่", "warn"); return; }
  const ok = await confirmDialog({
    title: "ลบ SOAP Note?",
    message: `AN ${n.an} • ${formatServiceDate(n.serviceDate)}\n${n.pharmacistName}\n\n${deleteHint(n)}`,
    confirmText: "ลบ", danger: true,
  });
  if (!ok) return;
  try {
    const current = await latestOf("soap", n);
    if (current === "deleted") { toast("SOAP Note นี้ถูกลบไปก่อนแล้ว", "info"); return; }
    const res = await deleteSoapNote(n.id, current);
    toastDeleted(res, current, "soap");
  } catch (err) {
    toast(mapFirebaseError(err, "ลบไม่สำเร็จ"), "error");
  }
}

/* =====================================================================
 * ฟอร์มเขียน/แก้ไข SOAP Note
 * ===================================================================== */
/**
 * @param {{ note?: object, preset?: { an?: string, ward?: string, problem?: string } }} opts
 */
export function openSoapForm({ note = null, preset = null } = {}) {
  if (!isActive()) { toast("บัญชีของคุณยังไม่ได้รับสิทธิ์บันทึกข้อมูล", "error"); return; }
  // เขียน SOAP ใหม่ทำในหน้าบันทึกการบริบาล (เติม ยา/DRP/การจัดการ อัตโนมัติ และบันทึกคู่กับ DRP) — หน้าต่างนี้ใช้แก้ไข SOAP เดิม
  if (!note && ctx.startSoapInLog) { ctx.startSoapInLog({ an: preset?.an || "", ward: preset?.ward || "" }); return null; }
  const editing = !!note;
  const body = document.createElement("form");
  body.noValidate = true;
  body.autocomplete = "off";
  body.className = "space-y-3 soap-form";
  const wards = getAllowedWards(state.masterData.wards);
  body.innerHTML = `
    <div id="soDraft"></div>
    <div class="grid grid-cols-2 gap-3">
      <div>
        <label class="field-label" for="soDate">วันที่<span class="req">*</span></label>
        <input id="soDate" type="date" class="field tabular-nums" max="${today()}" required />
      </div>
      <div>
        <label class="field-label" for="soAn">AN<span class="req">*</span></label>
        <input id="soAn" type="text" class="field font-semibold tracking-wide tabular-nums uppercase" maxlength="30" autocapitalize="characters" spellcheck="false" placeholder="เช่น 690004948 หรือย่อ 69/4948" required ${editing ? "readonly" : ""} />
      </div>
      <div>
        <label class="field-label" for="soWard">หอผู้ป่วย<span class="req">*</span></label>
        <select id="soWard" class="field" required></select>
      </div>
      <div>
        <label class="field-label" for="soPharm">เภสัชกร<span class="req">*</span></label>
        <input id="soPharm" type="text" class="field" list="soPharmList" maxlength="120" required />
        <datalist id="soPharmList"></datalist>
      </div>
    </div>
    <div id="soPrev"></div>
    <div>
      <label class="field-label" for="soProblem">ปัญหา / การวินิจฉัย <span class="font-normal text-slate-400">(ไม่บังคับ)</span></label>
      <input id="soProblem" type="text" class="field" maxlength="200" placeholder="เช่น CAP on Ceftriaxone, AF on Warfarin" />
    </div>
    <div class="flex items-center gap-2"><button type="button" id="soMic" class="se-mic" aria-pressed="false" aria-label="พูดแทนการพิมพ์ (ลงช่องที่เลือกอยู่)" title="พูดแทนการพิมพ์ — ลงช่อง S/O/A/P ที่เลือกอยู่" hidden>${ico("mic")}</button></div>
    <div id="soVoice" class="se-voice" aria-live="polite" hidden></div>
    ${SOAP_FIELDS.map((f) => `
    <div class="soap-field">
      <label class="field-label flex items-center gap-2" for="so-${f.id}"><span class="soap-letter soap-${f.letter.toLowerCase()}">${f.letter}</span>${f.label} <span class="font-normal text-slate-400">— ${f.hint}</span></label>
      <textarea id="so-${f.id}" class="field" rows="${f.rows}" maxlength="${MAX_SOAP}"></textarea>
      ${SOAP_SNIPPETS[f.id] ? `<div class="flex flex-wrap gap-1.5 mt-1.5">${SOAP_SNIPPETS[f.id].map((t) => `<button type="button" class="snippet-chip tabular-nums" data-snip="${escapeHtml(t)}" data-for="so-${f.id}">+ ${escapeHtml(t)}</button>`).join("")}</div>` : ""}
    </div>`).join("")}
    <div id="soCheck" class="se-check" aria-live="polite" hidden></div>
    <div class="grid grid-cols-2 gap-3 items-end">
      <div>
        <label class="field-label" for="soFollow">วันนัดติดตาม <span class="font-normal text-slate-400">(ไม่บังคับ)</span></label>
        <input id="soFollow" type="date" class="field tabular-nums" />
      </div>
      <div class="flex flex-wrap gap-1.5 pb-1">
        ${[1, 2, 3, 7].map((d) => `<button type="button" class="snippet-chip" data-fu="${d}">+${d} วัน</button>`).join("")}
      </div>
    </div>`;
  let soInitial = null, soSaving = false, voice = null;
  const m = openModal({
    // แก้ไข SOAP เดิม (ไม่มีฉบับร่าง) → เผลอกด Esc/แตะพื้นหลัง/ยกเลิก หลังแก้แล้ว ถามก่อนทิ้ง
    beforeClose: () => !editing || soSaving || soInitial === null || JSON.stringify(read()) === soInitial || confirmDialog({
      title: "ทิ้งการแก้ไข?",
      message: "มีการแก้ไข SOAP Note ที่ยังไม่ได้บันทึก — ต้องการปิดโดยไม่บันทึกหรือไม่?",
      confirmText: "ทิ้งการแก้ไข", cancelText: "กลับไปแก้ไขต่อ", danger: true,
    }),
    title: editing ? `✏️ แก้ไข SOAP Note — AN ${note.an}` : "📝 เขียน SOAP Note",
    subtitle: editing ? `บันทึกโดย ${note.pharmacistName} • ${formatServiceDate(note.serviceDate)}` : "S/O/A/P อย่างน้อย 1 ช่อง • ฉบับร่างบันทึกอัตโนมัติในเครื่องนี้",
    size: "wide",
    onClose: () => voice?.destroy(),
    body,
    footer: `<button type="button" class="btn btn-ghost" data-close>ยกเลิก</button><button type="button" class="btn btn-primary" id="soSave">${ico("save")} บันทึก SOAP Note</button>`,
  });
  const f = {
    date: body.querySelector("#soDate"), an: body.querySelector("#soAn"), ward: body.querySelector("#soWard"),
    pharm: body.querySelector("#soPharm"), pharmList: body.querySelector("#soPharmList"), problem: body.querySelector("#soProblem"),
    follow: body.querySelector("#soFollow"), prev: body.querySelector("#soPrev"), draft: body.querySelector("#soDraft"),
    save: m.footer.querySelector("#soSave"),
    text: Object.fromEntries(SOAP_FIELDS.map((x) => [x.id, body.querySelector(`#so-${x.id}`)])),
  };
  const fillWards = (cur) => {
    const list = [...wards];
    if (cur && !list.includes(cur)) list.push(cur);
    f.ward.innerHTML = `<option value="">เลือกหอผู้ป่วย —</option>` + list.map((w) => `<option value="${escapeHtml(w)}">${escapeHtml(w)}${wards.includes(w) ? "" : " (ไม่มีสิทธิ์)"}</option>`).join("");
    f.ward.value = cur && list.includes(cur) ? cur : "";
  };
  f.pharmList.innerHTML = (ctx.pharmacistOptions?.() ?? state.masterData.pharmacists).map((n) => `<option value="${escapeHtml(n)}"></option>`).join("");
  const setForm = (v) => {
    f.date.value = v.serviceDate || today();
    f.an.value = v.an || "";
    fillWards(v.ward || "");
    f.pharm.value = v.pharmacistName || getActivePharmacist();
    f.problem.value = v.problem || "";
    SOAP_FIELDS.forEach((x) => { f.text[x.id].value = v[x.id] || ""; });
    f.follow.value = v.followUpDate || "";
  };
  const read = () => ({
    serviceDate: f.date.value,
    an: normalizeAn(f.an.value),
    ward: f.ward.value,
    pharmacistName: normalizeText(f.pharm.value, 120),
    problem: normalizeText(f.problem.value, 200),
    ...Object.fromEntries(SOAP_FIELDS.map((x) => [x.id, normalizeMultiline(f.text[x.id].value, MAX_SOAP)])),
    followUpDate: f.follow.value || "",
  });

  // ค่าเริ่มต้น / ฉบับร่าง
  if (editing) { setForm(note); soInitial = JSON.stringify(read()); }
  else {
    const base = { ward: preset?.ward || getLastWard(), an: preset?.an || "", problem: preset?.problem || "" };
    const d = loadDraft();
    if (d && hasSoapText(d) && (!preset?.an || d.an === normalizeAn(preset.an))) {
      setForm({ ...base, ...d, serviceDate: d.serviceDate && d.serviceDate <= today() ? d.serviceDate : today() });
      f.draft.innerHTML = `<div class="rounded-xl bg-sky-50 border border-sky-100 px-3 py-2 text-sm text-sky-900 flex flex-wrap items-center gap-2">${ico("note")} กู้คืนฉบับร่างที่ยังไม่ได้บันทึกแล้ว <button type="button" class="snippet-chip ml-auto" id="soDraftDiscard">${ico("trash")} ทิ้งร่าง เริ่มใหม่</button></div>`;
      f.draft.querySelector("#soDraftDiscard").addEventListener("click", () => { saveDraft(null); setForm(base); f.draft.innerHTML = ""; lookupPrev(); });
    } else setForm(base);
  }

  // ฉบับร่างอัตโนมัติ (เฉพาะเขียนใหม่)
  const persist = debounce(() => { if (!editing) { const v = read(); saveDraft(hasSoapText(v) || v.problem ? v : null); } }, 400);
  body.addEventListener("input", persist);
  body.addEventListener("change", persist);

  /* 🔎 ตรวจทาน SOAP: คำ/ชื่อยาที่อาจพิมพ์ผิด ค่าที่เป็นไปไม่ได้ คำซ้ำ — บอกช่อง S/O/A/P · ไม่แก้ข้อความเอง */
  const ck = body.querySelector("#soCheck");
  let voTarget = f.text.subjective;
  Object.values(f.text).forEach((t) => t.addEventListener("focus", () => { voTarget = t; }));
  voice = attachVoice({
    mic: body.querySelector("#soMic"), panel: body.querySelector("#soVoice"), target: () => voTarget, drugs: () => drugCatalog(),
    label: (t) => SOAP_FIELDS.find((x) => f.text[x.id] === t)?.letter ?? "", toast,
  });
  const ckIgnore = new Set();
  let ckList = [], ckRaf = 0;
  const ckRaw = () => Object.fromEntries(SOAP_FIELDS.map((x) => [x.id, f.text[x.id].value]));
  const ckCompute = () => soapTypos(ckRaw(), { drugs: drugCatalog(), ignore: ckIgnore });
  function renderCheck() {
    ckList = ckCompute();
    const html = checkListHtml(ckList, ckRaw());
    if (ck.dataset.html !== html) { ck.innerHTML = html; ck.dataset.html = html; }
    ck.hidden = !ckList.length;
  }
  const ckSoon = () => { cancelAnimationFrame(ckRaf); ckRaf = requestAnimationFrame(renderCheck); };
  SOAP_FIELDS.forEach((x) => f.text[x.id].addEventListener("input", ckSoon));
  ck.addEventListener("click", (e) => {
    if (e.target.closest("[data-ck-all]")) {
      const { soap, n } = applyAllFixes(ckRaw(), ckList);
      SOAP_FIELDS.forEach((x) => { f.text[x.id].value = soap[x.id]; });
      persist(); renderCheck();
      toast(`แก้คำทั่วไป ${n} จุดแล้ว — ชื่อยาและตัวเลขต้องตรวจทีละข้อ`, "success", { duration: 2200 });
      return;
    }
    const b = e.target.closest("[data-ck-fix],[data-ck-show],[data-ck-skip]");
    const x = b && ckList[Number(b.dataset.ckFix ?? b.dataset.ckShow ?? b.dataset.ckSkip)];
    if (!x) return;
    const t = f.text[x.field];
    if (b.dataset.ckFix != null && t) {
      const next = applyTypoFix(t.value, x);
      if (next == null) { toast("ข้อความเปลี่ยนไปแล้ว — ตรวจใหม่อีกครั้ง", "warn", { duration: 1800 }); renderCheck(); return; }
      t.value = next;
      persist();
      toast(`แก้ “${x.word}” → “${x.suggest}” ในช่อง ${x.letter} แล้ว`, "success", { duration: 1600 });
    } else if (b.dataset.ckShow != null && t) {
      t.focus({ preventScroll: true }); t.setSelectionRange(x.start, x.end); t.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    } else if (b.dataset.ckSkip != null) ckIgnore.add(x.id);
    renderCheck();
  });
  renderCheck();

  // snippets / วันนัด
  body.addEventListener("click", (e) => {
    const sn = e.target.closest("[data-snip]");
    if (sn) {
      const ta = body.querySelector(`#${sn.dataset.for}`);
      const cur = ta.value.replace(/\s+$/, "");
      const sep = !cur ? "" : /\n\s*$/.test(ta.value) ? "\n" : ", "; // ขึ้นบรรทัดใหม่ไว้ → ต่อบรรทัดใหม่
      const next = `${cur}${sep}${sn.dataset.snip}`;
      ta.value = next;
      ta.focus();
      const idx = next.lastIndexOf("...");
      try { idx >= next.length - sn.dataset.snip.length ? ta.setSelectionRange(idx, idx + 3) : ta.setSelectionRange(next.length, next.length); } catch { /* ignore */ }
      persist();
      ckSoon();
      return;
    }
    const fu = e.target.closest("[data-fu]");
    if (fu) {
      const baseDate = isValidYmd(f.date.value) ? new Date(`${f.date.value}T00:00:00`) : new Date();
      baseDate.setDate(baseDate.getDate() + Number(fu.dataset.fu));
      f.follow.value = `${baseDate.getFullYear()}-${String(baseDate.getMonth() + 1).padStart(2, "0")}-${String(baseDate.getDate()).padStart(2, "0")}`;
      persist();
    }
  });

  // SOAP ครั้งก่อนของ AN เดียวกัน
  let prevSeq = 0;
  async function lookupPrev() {
    const an = committedAn(f.an); // กำลังพิมพ์ AN แบบย่อ → รอออกจากช่องก่อน (กันแสดงประวัติผู้ป่วยคนอื่น)
    const seq = ++prevSeq;
    if (!AN_RE.test(an)) { f.prev.innerHTML = ""; return; }
    const [soaps, logs] = await Promise.all([fetchSoapByAn(an).catch(() => Object.assign([], { partial: true })), fetchLogsByAn(an).catch(() => Object.assign([], { partial: true }))]);
    const partial = soaps.partial || logs.partial;
    const list = soaps.filter((n) => n.id !== note?.id);
    if (seq !== prevSeq) return;
    const alerts = adrAlertHtml(adrAlerts(logs), { compact: true });
    // บันทึก DRP ของ AN นี้ (ล่าสุด 3 รายการ) — เชื่อม SOAP ↔ DRP
    const recent = logs.slice(-3).reverse();
    const drpHtml = logs.length ? `
      <details class="soap-prev">
        <summary>${ico("pill")} บันทึก DRP ของ AN นี้ (${logs.length} รายการ${logs.some((l) => l.outcomeStatus === "Pending") ? ` • รอติดตาม ${logs.filter((l) => l.outcomeStatus === "Pending").length}` : ""})</summary>
        <ul class="pt-2 space-y-1 text-sm">${recent.map((l) => `<li>• ${escapeHtml(formatServiceDate(l.serviceDate))} <b>${escapeHtml(l.drugName)}</b> — ${escapeHtml(l.drpCategories.join(", ") || "-")} <span class="text-slate-500">(${escapeHtml(l.outcomeStatus)})</span></li>`).join("")}</ul>
        ${editing ? "" : `<div class="pt-2"><button type="button" class="snippet-chip" data-insert-drp>↪ ใส่สรุป DRP ลงช่อง A</button></div>`}
      </details>` : "";
    const soapHtml = list.length ? `
      <details class="soap-prev">
        <summary>${ico("history")} SOAP ครั้งก่อนของ AN นี้ (${list.length} ครั้ง) — ล่าสุด ${escapeHtml(formatServiceDate(list[0].serviceDate))} โดย ${escapeHtml(list[0].pharmacistName)}${list[0].problem ? ` • ${escapeHtml(list[0].problem)}` : ""}</summary>
        <div class="space-y-1.5 pt-2">${soapBlocks(list[0], { clamp: false })}</div>
        ${editing ? "" : `<div class="flex flex-wrap gap-1.5 pt-2">
          <button type="button" class="snippet-chip" id="soUsePrev">↪ ใช้ปัญหา/หอผู้ป่วยเดิม</button>
          <button type="button" class="snippet-chip" id="soViewAll">${ico("timeline")} ดูทั้งหมดของ AN นี้</button>
        </div>`}
      </details>` : (editing || partial ? "" : `<p class="text-xs text-slate-500">ยังไม่มี SOAP Note ของ AN ${escapeHtml(an)} — นี่จะเป็นครั้งแรก</p>`);
    f.prev.innerHTML = `<div class="space-y-2">${partial ? partialNoteHtml(an) : ""}${alerts}${drpHtml}${soapHtml}</div>`;
    f.prev.querySelector("[data-an-retry]")?.addEventListener("click", (e) => { setButtonLoading(e.currentTarget, true, "กำลังดึง…"); lookupPrev(); });
    const last = list[0];
    f.prev.querySelector("#soUsePrev")?.addEventListener("click", () => {
      if (last.problem && !f.problem.value.trim()) f.problem.value = last.problem;
      if (last.ward && isWardAllowed(last.ward)) fillWards(last.ward);
      persist();
      toast("ใช้ปัญหา/หอผู้ป่วยเดิมแล้ว", "success", { duration: 1400 });
    });
    f.prev.querySelector("#soViewAll")?.addEventListener("click", () => { m.close(); ctx.openAnThread?.(an, { view: "soap" }); });
    f.prev.querySelector("[data-insert-drp]")?.addEventListener("click", () => {
      const lines = recent.map((l) => `- ${l.drugName}: ${l.drpCategories.join(", ") || "-"} → ${l.interventions.join(", ") || "-"} (${l.outcomeStatus})`).join("\n");
      const ta = f.text.assessment;
      ta.value = ta.value.trim() ? `${ta.value.trim()}\n${lines}` : `DRP:\n${lines}`;
      persist();
      ckSoon();
      toast("ใส่สรุป DRP ลงช่อง A แล้ว", "success", { duration: 1400 });
    });
  }
  const debouncedPrev = debounce(lookupPrev, 300);
  f.an.addEventListener("input", debouncedPrev);
  f.an.addEventListener("blur", () => { const n = normalizeAn(f.an.value); if (n !== f.an.value) { f.an.value = n; lookupPrev(); } });
  lookupPrev();
  focusSoon(() => (f.an.value ? f.text.subjective : f.an), 60);

  const markInvalid = (node, bad) => (bad ? node.setAttribute("aria-invalid", "true") : node.removeAttribute("aria-invalid"));
  f.save.addEventListener("click", async () => {
    if (!lock("soap")) return;
    try {
      const v = read();
      const errors = [];
      const badDate = !isValidYmd(v.serviceDate) || v.serviceDate > today() || v.serviceDate < "2000-01-01";
      markInvalid(f.date, badDate); if (badDate) errors.push(v.serviceDate > today() ? "วันที่ (ห้ามเป็นวันในอนาคต — ใช้ปี ค.ศ.)" : "วันที่");
      const anBad = editing && v.an === note.an ? "" : anError(v.an);
      markInvalid(f.an, !!anBad); if (anBad) errors.push(anBad);
      markInvalid(f.ward, !v.ward); if (!v.ward) errors.push("หอผู้ป่วย");
      markInvalid(f.pharm, !v.pharmacistName); if (!v.pharmacistName) errors.push("เภสัชกร");
      const noText = !hasSoapText(v);
      SOAP_FIELDS.forEach((x) => markInvalid(f.text[x.id], noText));
      if (noText) errors.push("S/O/A/P อย่างน้อย 1 ช่อง");
      const badFollow = v.followUpDate && (!isValidYmd(v.followUpDate) || (isValidYmd(v.serviceDate) && v.followUpDate < v.serviceDate));
      markInvalid(f.follow, !!badFollow); if (badFollow) errors.push("วันนัดติดตาม (ต้องไม่ก่อนวันที่บันทึก)");
      if (errors.length) {
        toast(`กรุณาระบุ: ${errors.join(", ")}`, "warn");
        body.querySelector('[aria-invalid="true"]')?.focus();
        return;
      }
      if ((!editing || v.ward !== note.ward) && !isWardAllowed(v.ward)) { toast("คุณไม่มีสิทธิ์บันทึกข้อมูลของหอผู้ป่วยนี้", "error"); return; }
      // ยังมีจุดที่อาจพิมพ์ผิด → ถามก่อน (ไม่ห้ามบันทึก — บันทึกตามที่พิมพ์ทุกตัวอักษร)
      const typos = ckCompute();
      if (typos.length && !(await confirmDialog({
        title: "🔎 ตรวจสอบก่อนบันทึก",
        message: `${typos.slice(0, 6).map((x) => `• SOAP ช่อง ${x.letter}: ${x.msg}`).join("\n")}${typos.length > 6 ? `\n• … อีก ${typos.length - 6} จุด` : ""}\n\nบันทึกตามที่พิมพ์เลย หรือกลับไปแก้?`,
        confirmText: "บันทึกตามนี้", cancelText: "กลับไปแก้",
      }))) { renderCheck(); ck.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
      setButtonLoading(f.save, true);
      soSaving = true;
      let res;
      if (editing) {
        const changes = {};
        for (const [k, val] of Object.entries(v)) if (val !== note[k]) changes[k] = val;
        const current = await latestOf("soap", note);
        if (current === "deleted") { toast("SOAP Note นี้ถูกลบไปแล้ว — การแก้ไขไม่ถูกบันทึก คัดลอกข้อความที่ต้องการก่อนปิดหน้าต่าง", "error", { duration: 8000 }); return; }
        if (!(await confirmOverwrite(note, current, changes))) return;
        if (!Object.keys(changes).length) { toast("ไม่มีการเปลี่ยนแปลง", "info"); m.close(); return; }
        res = await updateSoapNote(note.id, changes, current);
      } else {
        res = await createSoapNote(v);
        saveDraft(null);
      }
      m.close();
      toast(res.status === "local" ? "บันทึก SOAP Note ในเครื่องแล้ว (รอซิงค์)" : "บันทึก SOAP Note แล้ว", res.status === "local" ? "warn" : "success");
    } catch (err) {
      toast(mapFirebaseError(err, "บันทึก SOAP Note ไม่สำเร็จ"), "error");
    } finally {
      soSaving = false;
      setButtonLoading(f.save, false);
      unlock("soap");
    }
  });
  body.addEventListener("submit", (e) => e.preventDefault());
  return m;
}

/* =====================================================================
 * ไทม์ไลน์ SOAP ใน AN Thread
 * ===================================================================== */
/** แสดง SOAP ทั้งหมดของ AN (เก่า → ใหม่) แบบ realtime → คืน unsubscribe */
export function mountSoapThread(container, an, { onCount, closeParent } = {}) {
  let notes = [];
  container.innerHTML = `
    <div class="flex flex-wrap items-center gap-2 mb-3">
      ${isActive() ? `<button type="button" class="btn btn-primary btn-sm no-present" data-sact="new">${ico("plus")} เขียน SOAP ของ AN นี้</button>` : ""}
      <button type="button" class="btn btn-ghost btn-sm" data-sact="copy-all">${ico("copy")} คัดลอก SOAP ทั้งหมด</button>
      <button type="button" class="btn btn-ghost btn-sm" data-sact="print">${ico("printer")} พิมพ์ SOAP</button>
    </div>
    <div class="soap-thread timeline space-y-3">${skeletonCards(1)}</div>`;
  const listEl = container.querySelector(".soap-thread");
  container.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-sact]");
    if (!btn) return;
    if (btn.dataset.sact === "new") {
      const last = notes[notes.length - 1];
      closeParent?.();
      openSoapForm({ preset: { an, ward: last?.ward, problem: last?.problem } });
      return;
    }
    if (btn.dataset.sact === "copy-all") {
      if (!notes.length) { toast("ยังไม่มี SOAP Note ให้คัดลอก", "warn"); return; }
      copyTextWithFeedback(notes.map(soapCopyText).join("\n\n"), btn, toast, `คัดลอก SOAP ${notes.length} รายการแล้ว`);
      return;
    }
    if (btn.dataset.sact === "print") {
      if (!notes.length) { toast("ยังไม่มี SOAP Note ให้พิมพ์", "warn"); return; }
      printSoap(an, notes);
      return;
    }
    if (["follow", "edit", "drp"].includes(btn.dataset.sact)) closeParent?.();
    handleAction(e, () => notes);
  });
  return watchSoapByAn(an, (list) => {
    notes = list;
    onCount?.(list.length, list);
    listEl.innerHTML = list.length
      ? list.map((n) => `<div class="timeline-item">${cardHtml(n, list, { inThread: true })}</div>`).join("")
      : `<p class="text-sm text-slate-500">${!list.partial ? "ยังไม่มี SOAP Note ของ AN นี้" : state.network.online ? "กำลังดึงข้อมูล…" : "ไม่มีในเครื่องนี้ — ต้องออนไลน์เพื่อดึงจากระบบ"}</p>`;
  }, (err) => {
    onCount?.(0, []);
    listEl.innerHTML = `<p class="text-sm text-rose-700">${escapeHtml(err?.code === "permission-denied"
      ? "ฐานข้อมูลยังไม่อนุญาตส่วน SOAP Note — ผู้ดูแลระบบต้อง Publish firestore.rules ฉบับล่าสุด"
      : mapFirebaseError(err, "โหลด SOAP Note ไม่สำเร็จ"))}</p>`;
  });
}

/* ---------- พิมพ์ SOAP ทั้ง AN (แนบเวชระเบียน / ส่งต่อ) ---------- */
async function printSoap(an, notes) {
  const w = window.open("", "_blank");
  if (!w) { toast("เบราว์เซอร์บล็อกหน้าต่างพิมพ์ — กรุณาอนุญาต Pop-up", "warn"); return; }
  w.document.write(`<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><title>SOAP Note AN ${escapeHtml(an)}</title></head><body><p style="font-family:sans-serif">กำลังเตรียมเอกสาร…</p></body></html>`);
  let alerts = [], unsure = true;
  try { const logs = await fetchLogsByAn(an); alerts = adrAlerts(logs); unsure = !!logs.partial; } catch { /* unsure = true */ }
  const wards = [...new Set(notes.map((n) => n.ward).filter(Boolean))].join(", ");
  const rows = notes.map((n) => `
    <section class="note">
      <header><b>${escapeHtml(formatServiceDate(n.serviceDate))}</b> • ${escapeHtml(n.ward)} • ${escapeHtml(n.pharmacistName)}${n.followUpDate ? ` • นัดติดตาม ${escapeHtml(formatServiceDate(n.followUpDate))}` : ""}</header>
      ${n.problem ? `<p class="prob">ปัญหา/การวินิจฉัย: ${escapeHtml(n.problem)}</p>` : ""}
      ${SOAP_FIELDS.map((f) => `<div class="row"><span class="l">${f.letter}</span><p>${escapeHtml(n[f.id] || "-")}</p></div>`).join("")}
    </section>`).join("");
  w.document.open();
  w.document.write(`<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><title>SOAP Note AN ${escapeHtml(an)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    body { font-family: "Sarabun", "Noto Sans Thai", Tahoma, sans-serif; color: #111; font-size: 13px; line-height: 1.5; }
    h1 { font-size: 18px; margin: 0 0 2px; } .sub { color: #444; margin: 0 0 10px; }
    .adr { border: 1.5px solid #b91c1c; color: #7f1d1d; padding: 6px 10px; border-radius: 6px; margin-bottom: 10px; }
    .note { border-top: 1px solid #999; padding: 8px 0; page-break-inside: avoid; }
    header { margin-bottom: 4px; } .prob { margin: 2px 0 4px; font-weight: 600; }
    .row { display: grid; grid-template-columns: 22px 1fr; gap: 6px; } .row p { margin: 0 0 3px; white-space: pre-line; }
    .l { font-weight: 800; } footer { margin-top: 14px; color: #555; font-size: 11px; }
  </style></head><body>
    <h1>บันทึกการบริบาลทางเภสัชกรรม (SOAP Note)</h1>
    <p class="sub">AN <b>${escapeHtml(an)}</b>${wards ? ` • ${escapeHtml(wards)}` : ""} • ${notes.length} ครั้ง</p>
    ${alerts.length ? `<div class="adr"><b>ประวัติแพ้ยา / ADR:</b> ${alerts.map((a) => escapeHtml(adrAlertText(a))).join("; ")}</div>` : ""}
    ${unsure ? '<div class="adr">ดึงประวัติจากระบบไม่ครบ ประวัติแพ้ยาในเอกสารนี้อาจไม่ครบ</div>' : ""}
    ${rows}
    <footer>พิมพ์จาก WardRx เมื่อ ${escapeHtml(new Date().toLocaleString("th-TH"))} โดย ${escapeHtml(state.profile?.fullName ?? "")}</footer>
  </body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => { try { w.print(); } catch { /* ผู้ใช้กดพิมพ์เองได้ */ } }, 350);
}

/* ---------- CSV ---------- */
function exportCsv() {
  if (!canExport()) { toast("คุณไม่มีสิทธิ์ Export ข้อมูล", "error"); return; }
  if (!lastFiltered.length) { toast("ไม่มีข้อมูลตามตัวกรองให้ Export", "warn"); return; }
  const headers = [
    { label: "serviceDate", key: "serviceDate" }, { label: "AN", key: "an" }, { label: "Ward", key: "ward" },
    { label: "เภสัชกร", key: "pharmacistName" }, { label: "ปัญหา/การวินิจฉัย", key: "problem" },
    { label: "S", key: "subjective" }, { label: "O", key: "objective" }, { label: "A", key: "assessment" }, { label: "P", key: "plan" },
    { label: "วันนัดติดตาม", key: "followUpDate" },
    { label: "บันทึกเมื่อ", get: (r) => formatFirestoreDate(r.createdAt, { fallback: "", short: false }) },
    { label: "แก้ไขล่าสุดโดย", key: "updatedByName" },
    { label: "id", key: "id" },
  ];
  downloadCsv(`wardrx-soap-notes_${isDemo() ? "DEMO_" : ""}${fileStamp()}.csv`, headers, lastFiltered);
  toast(`Export SOAP Note ${lastFiltered.length} รายการแล้ว`, "success");
}
