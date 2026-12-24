/* =====================================================================
 * js/quick-log.js — Tab 1: บันทึกการบริบาล (Quick DRP & Care Log)
 *  - ฟอร์มแบบชิป/แท็ก บันทึกได้ใน < 1 นาที
 *  - AN lookup แบบ debounce (ทุกเภสัชกร ทุกวัน) + แบนเนอร์เตือน + เปิด AN Thread
 *  - Preset ทางคลินิกแตะครั้งเดียว + snippet ค่าทางคลินิก/หมายเหตุ
 *  - ไฮไลต์การจัดการที่ "แนะนำ" ตามแท็กความเสี่ยง/DRP ที่เลือก
 *  - ปุ่มบันทึก 2 แบบ + ล็อกกันกดซ้ำ + modal สรุปพร้อมคัดลอก 2 รูปแบบ
 *  - export createLogForm() ใช้ซ้ำในหน้าต่างแก้ไขเคส (history-handover.js)
 *  - ฉบับร่างอัตโนมัติ, เตือนบันทึกซ้ำ (AN + ยา + วันเดียวกัน), ยาที่ใช้บ่อย/Preset ส่วนตัว,
 *    ปุ่ม "ใช้ข้อมูลเดิม" จากรายการล่าสุดของ AN
 * ===================================================================== */

import { ico, emo, icoText } from "./icons.js";
import {
  DETECTION_SOURCES, RISK_TAGS, DRP_CATEGORIES, INTERVENTIONS, OUTCOMES, SEVERITY_LEVELS,
  SUGGESTED_INTERVENTIONS, CLINICAL_PRESETS, NOTE_SNIPPETS, RISK, INT,
  DRP_DETAIL_FORMS, NARANJO_QUESTIONS, NARANJO_ANSWERS, naranjoScore, naranjoLevel, DRP,
  TECH_DEVICES, TECH_DEVICE_GROUPS, MAX_TECH_CHECKS, techScore, guessTechDevice, DRP_NOTE_TEMPLATES, DRP_COMMON_CASES,
  DRP_GUIDES, TECH_GUIDE, TECH_DEVICE_TIPS, TECH_BARRIERS, TECH_CRITICAL, techVerdict, ACTIVITY_FORMS, CLINICAL_OUTCOMES, COST_TYPES, COST_MAX, PATIENT_LIMITS,
  DRP_WIZARD, SOAP_TEMPLATES,
} from "./constants.js";
import {
  state, on, lock, unlock, getActivePharmacist, getLastWard, setLastWard, isDemo, lsGet, lsSet,
} from "./state.js";
import {
  escapeHtml, getTodayLocalDateString, normalizeAn, normalizeDrugName, normalizeText, normalizeMultiline,
  debounce, isValidYmd, formatServiceDate, formatGeneralLogText, formatHandoverLogText, formatHosxpNote, copyTextWithFeedback, highlightCase,
  outcomeMeta, mapFirebaseError, anError, arr, str, composeSoapNote, toHosxpText, cleanDrpDetails, cleanTechChecks, cleanRangeNum, patientInfoFromText, adrAlerts, drugMatches, implausibleValues, anFormatIssue, anTransposeMatch, isAnShorthand, committedAn,
} from "./utils.js";
import { focusSoon, partialNoteHtml, $, $$, toast, openModal, confirmDialog, renderChipGroup, renderSegmented, setSegmentedValue, bindClearButton, setButtonLoading, adrAlertHtml, resolveReasonDialog } from "./ui.js";
import { createLog, createSoapNote, deleteLog, deleteSoapNote, fetchLogsByAn, resolvePending } from "./data-service.js";
import { followUpAns, toastResolved } from "./today.js";
import { SOAP_BOXES, draftItems, hasText, mergeDraft, maskDraft, outcomeLine } from "./soap-draft.js";
import { workBarHtml, createWorkMode } from "./work-mode.js";
import { drugCatalog, drugInfo, drugLabel, drugStrengths, drugCanonName } from "./formulary.js";
import { parseSmartEntry, drugMentions, sameDrug } from "./smart-entry.js";
import { attachVoice } from "./voice.js";
import { assessFromSoap, cleanAssess, timelineHtml, whoUmc } from "./adr-assess.js";
import { readSoapNote, saidIn, RISK_DRUG_HINTS } from "./soap-read.js";
import { detailsFromSoap, techFromSoap } from "./soap-autofill.js";
import { soapTypos, soapConflicts, applyTypoFix, applyAllFixes, checkListHtml } from "./soap-check.js";
import { renalDoseFor, RENAL_DOSE_DISCLAIMER } from "./renal-dose.js";
import { consistencyIssues } from "./consistency.js";
import { prefillDetails, labsOf, inrRelevant } from "./detail-prefill.js";
import { drugKnowledgeFor, KB_DISCLAIMER } from "./drug-knowledge.js";
import { clinicalRuleIssues, labValue, hasG6pd } from "./clinical-rules.js";
import { perKgHint } from "./clinical-parse.js";
import { LABS, labDef, labsForDrugs, labNow, labFlag, labIssue, setLab, crclCG, crclPair, crclMismatch, albuminAdjusted, schwartz } from "./lab-pad.js";
import { haptic } from "./ui-motion.js";
import { drugProblemStats, similarCases } from "./similar-cases.js";
import { labTrend } from "./lab-trend.js";
import { getAllowedWards, isWardAllowed, isActive, canQuickResolve } from "./auth-rbac.js";
import {
  loadDraft, saveDraft, clearDraft, isMeaningfulDraft, recordDrugUse, topDrugs,
  loadMyPresets, saveMyPresets, MAX_MY_PRESETS, recordDetailUse, detailSuggestions, MEMO_FIELDS,
  recordSoapFeedback, soapLearnBlocked, soapLearnReport, resetSoapLearn,
} from "./prefs.js";

let ctx = {};
let form = null;          // controller ของฟอร์ม Tab 1
let lookupSeq = 0;
let draftOffer = null;    // ฉบับร่างที่ยังรอผู้ใช้เลือก กู้คืน/ทิ้ง (ระหว่างนี้หยุดบันทึกร่างทับ)
let currentAlerts = [];   // ประวัติแพ้ยา/ADR ของ AN ที่กำลังกรอก
let warnedDrug = "";      // ยาที่แจ้งเตือนแพ้ไปแล้ว (เตือนครั้งเดียวต่อยา)
let currentAnLogs = [];   // ประวัติบันทึกของ AN ที่กำลังกรอก (ใช้หาประวัติแพ้ยาในสรุป HOSxP)
let lookedUpAn = "";     // AN ที่ค้นประวัติเสร็จแล้ว (currentAnLogs เป็นของ AN นี้)
// ปัญหาที่บันทึกต่อเนื่องของ AN เดียวกัน (ปุ่ม "➕ เพิ่มปัญหาของ AN นี้" ในหน้าสรุป) → รวมเป็นสรุปเดียวตอนบันทึกปัญหาสุดท้าย
let batch = { an: "", items: [], history: [] };

/** บันทึกได้โดยไม่มี DRP: มีผลประเมินเทคนิค และไม่มีขั้นตอนที่ "ก่อนสอน" ทำไม่ถูก */
function techOnlyOk(v) {
  const list = arr(v?.techChecks);
  return list.length > 0 && !list.some((c) => arr(c.pre).includes("N"));
}

/* =====================================================================
 * createLogForm — ตัวสร้างฟอร์มที่ใช้ร่วมกัน (Tab 1 + Edit modal)
 * ===================================================================== */
let formSeq = 0;
/**
 * @param {HTMLElement} root
 * @param {{ initial?: object, presets?: boolean, anLookup?: boolean, editingId?: string, compact?: boolean, multiDrug?: boolean }} opts
 */
/* ---------- เครื่องคำนวณ CrCl (Cockcroft–Gault) → ใส่ค่าในช่องค่าทางคลินิก ---------- */
function openCrclCalc(input, model, onResult) {
  const t = input.value;
  const num = (re) => { const m = t.match(re); return m ? m[1] : ""; };
  const pre = {
    age: num(/อายุ\s*(\d{1,3})(?!\d|\s*(?:เดือน|สัปดาห์|วัน(?!ที่|นี้)))/),
    weight: num(/(?:น้ำหนัก|นน\.?|(?<![a-z])bw)\s*(\d{1,3}(?:\.\d+)?)/i),
    scr: num(/(?<![a-z])(?:scr|cr)\s*(\d{1,2}(?:\.\d+)?)/i),
  };
  const peds = model?.riskTags?.has?.(RISK.PEDS);
  const field = (id, label, unit, val, ph) => `<div><label class="field-label" for="cc-${id}">${label} <span class="font-normal text-slate-500">(${unit})</span></label>
    <input id="cc-${id}" type="text" inputmode="decimal" class="field tabular-nums" autocomplete="off" placeholder="${ph}" value="${escapeHtml(val)}" /></div>`;
  const m = openModal({
    title: "🧮 คำนวณ CrCl (Cockcroft–Gault)",
    size: "narrow",
    body: `<div class="space-y-3">
      <div class="grid grid-cols-2 gap-3">
        ${field("age", "อายุ", "ปี", pre.age, "เช่น 70")}
        ${field("wt", "น้ำหนัก", "kg", pre.weight, "เช่น 55")}
        ${field("scr", "SCr", "mg/dL", pre.scr, "เช่น 1.4")}
        <div><span class="field-label">เพศ</span>
          <div class="seg" role="group" aria-label="เพศ"><button type="button" class="seg-btn" data-sex="M" aria-pressed="false">ชาย</button><button type="button" class="seg-btn" data-sex="F" aria-pressed="false">หญิง</button></div></div>
      </div>
      <div id="cc-out" class="crcl-out" aria-live="polite"></div>
      <p class="text-xs text-slate-500 leading-relaxed">CrCl = (140 − อายุ) × น้ำหนัก ÷ (72 × SCr) × 0.85 ถ้าเป็นหญิง · ใช้น้ำหนักจริง — ผู้ป่วยอ้วนมากพิจารณาใช้ AdjBW · ไม่ใช้ในเด็ก &lt; 18 ปี (ใช้ Bedside Schwartz)${peds ? " · <b class=\"text-amber-700\">ผู้ป่วยมีแท็กเด็ก</b>" : ""}</p>
    </div>`,
    footer: `<button type="button" class="btn btn-ghost" data-close>ยกเลิก</button><button type="button" class="btn btn-primary" id="cc-ok" disabled>ใส่ค่าในฟอร์ม</button>`,
  });
  const $m = (sel) => m.body.querySelector(sel);
  let sex = "";
  let result = null;
  const val = (id) => Number(String($m(`#cc-${id}`).value).replace(",", "."));
  const calc = () => {
    const age = val("age"), weight = val("wt"), scr = val("scr");
    const out = $m("#cc-out");
    const ok = btn => m.footer.querySelector("#cc-ok").disabled = !btn;
    const bad = (msg) => { out.innerHTML = `<span class="text-slate-500">${msg}</span>`; result = null; ok(false); };
    if (!age || !weight || !scr || !sex) return bad("กรอกอายุ น้ำหนัก SCr และเลือกเพศ");
    if (age < 18 || age > 120) return bad("อายุต้องอยู่ระหว่าง 18–120 ปี (เด็กใช้ Bedside Schwartz)");
    if (weight < 20 || weight > 300) return bad("น้ำหนักควรอยู่ระหว่าง 20–300 kg");
    if (scr < 0.1 || scr > 20) return bad("SCr ควรอยู่ระหว่าง 0.1–20 mg/dL (ตรวจหน่วย — ถ้าเป็น µmol/L ให้หาร 88.4)");
    const v = Math.round(crclCG({ age, weight, scr, female: sex === "F" }));
    result = { v, age, weight, scr };
    const band = v < 15 ? "< 15" : v < 30 ? "15–29" : v < 60 ? "30–59" : v < 90 ? "60–89" : "≥ 90";
    out.innerHTML = `<b class="tabular-nums">${v}</b> <span>mL/min</span><small>ช่วง ${band} mL/min</small>`;
    ok(true);
  };
  m.body.addEventListener("input", calc);
  m.body.addEventListener("click", (e) => {
    const b = e.target.closest("[data-sex]");
    if (!b) return;
    sex = b.dataset.sex;
    m.body.querySelectorAll("[data-sex]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    calc();
  });
  m.footer.querySelector("#cc-ok").addEventListener("click", () => {
    if (!result) return;
    const txt = `CrCl ${result.v} ml/min (CG: อายุ ${result.age} ปี, BW ${result.weight} kg, SCr ${result.scr} mg/dL, ${sex === "F" ? "หญิง" : "ชาย"})`;
    // แทนที่ "CrCl ... ml/min" ที่ยังไม่ได้กรอก (ถ้ามี) — ไม่งั้นต่อท้าย
    const cur = input.value.trim();
    const re = /CrCl\s*(\.\.\.|…)\s*ml\/min/i;
    input.value = re.test(cur) ? cur.replace(re, txt) : cur ? `${cur}, ${txt}` : txt;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    onResult?.(result);
    m.close();
    toast(`ใส่ค่า CrCl ${result.v} ml/min แล้ว`, "success", { duration: 1600 });
  });
  calc();
  focusSoon(() => $m(pre.age ? (pre.weight ? (pre.scr ? "[data-sex]" : "#cc-scr") : "#cc-wt") : "#cc-age"), 80);
}

/* ---------- ชื่อยามาตรฐาน: สะกด/ตัวพิมพ์ตรงกับรายการยา เพื่อให้สถิติไม่แยกเป็นหลายชื่อ ---------- */
const firstTok = (n) => str(n).trim().split(/[\s(]/)[0];
function masterDrugs() { return drugCatalog(); } // รายการยาในตั้งค่า + บัญชียา รพ.
/** ตรงรายการยาทั้งชื่อ (ไม่สนตัวพิมพ์) → ใช้ชื่อในรายการ; คำแรกตรงชื่อยาในรายการ → ปรับตัวพิมพ์คำแรก */
export function canonDrugName(name) {
  const n = normalizeDrugName(name);
  if (!n) return n;
  const low = n.toLowerCase();
  const exact = masterDrugs().find((d) => d.name.toLowerCase() === low);
  if (exact) return exact.name;
  const tok = firstTok(n);
  const m = masterDrugs().find((d) => firstTok(d.name).toLowerCase() === tok.toLowerCase());
  return m ? firstTok(m.name) + n.slice(tok.length) : n;
}
function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}
/** ชื่อยาที่พิมพ์ไม่อยู่ในรายการแต่คล้ายชื่อในรายการ (สะกดผิด) → ชื่อที่แนะนำ หรือ "" */
export function suggestDrugName(name) {
  const n = normalizeDrugName(name);
  const tok = firstTok(n).toLowerCase();
  if (tok.length < 4 || /^[ก-๛]/.test(tok)) return "";
  const toks = [...new Set(masterDrugs().map((d) => firstTok(d.name)))];
  if (toks.some((t) => t.toLowerCase() === tok)) return "";
  const max = tok.length >= 7 ? 2 : 1;
  const hits = toks.map((t) => ({ t, d: editDistance(tok, t.toLowerCase(), max) })).filter((x) => x.d <= max).sort((a, b) => a.d - b.d);
  if (!hits.length || (hits[1] && hits[1].d === hits[0].d)) return ""; // ไม่ชัดเจน → ไม่แนะนำ
  return hits[0].t + n.slice(firstTok(n).length);
}

/** กล่อง "📖 แนวทางการประเมิน" แบบพับได้ (ข้อความช่วยจำ ไม่บันทึกลงฐานข้อมูล) */
function guideHtml(title, { def = "", sections = [] } = {}, cls = "") {
  return `<details class="guide-box ${cls}">
    <summary><span aria-hidden="true">${ico("book")}</span> ${escapeHtml(title)}</summary>
    <div class="guide-body">
      ${def ? `<p class="guide-def">${escapeHtml(def)}</p>` : ""}
      ${sections.filter((x) => x.items?.length).map((x) => `${x.head ? `<p class="guide-head">${escapeHtml(x.head)}</p>` : ""}<${x.ordered ? "ol" : "ul"} class="guide-list">${x.items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</${x.ordered ? "ol" : "ul"}>`).join("")}
    </div>
  </details>`;
}
export function createLogForm(root, opts = {}) {
  // ช่อง SOAP (มีเฉพาะฟอร์มหน้าบันทึก opts.smart) — ประกาศก่อน เพราะ setValues เรียกใช้
  let readSoap = () => ({}), voice = null;
  let setSoap = () => {};
  let soapFeedback = () => [];
  let soapIssues = () => []; // คำพิมพ์ผิด/ข้อมูลไม่ตรงกันใน SOAP ที่ยังไม่ได้แก้ (ใช้เตือนตอนบันทึก)
  let soapCheckHook = null;
  let soapDraftHook = null; // ฟอร์มเปลี่ยน → ปรับ SOAP ตาม
  let soapDraft = null;     // การเชื่อมฟอร์ม → SOAP: { sync, pure, texts, apply, save } (เฉพาะหน้าบันทึก)
  let typedSoap = () => ({}); // ข้อความ SOAP ที่ผู้ใช้พิมพ์เอง
  let holdLink = () => {};    // หยุดการเชื่อมระหว่างใส่ค่าทั้งฟอร์ม
  let flushSoap = () => {};
  let unstated = () => ({}); // ผลตอบรับ/ความรุนแรงที่ยังเป็นแค่ค่าเริ่มต้นของฟอร์ม (SOAP ไม่ได้เขียน และผู้ใช้ยังไม่เลือก)
  let focus = "", techAll = false; // focus = งานเฉพาะเรื่องที่เลือกใน work-mode.js ("tech" | "adr") → แสดงเฉพาะตัวเลือกที่เกี่ยวข้องก่อน
  const p = `lf${++formSeq}`;
  const { presets = true, anLookup = true, editingId = "", multiDrug = false } = opts;
  const model = {
    extraDrugs: [],          // ยาอื่นที่เป็นปัญหาเดียวกัน (เฉพาะฟอร์มบันทึกใหม่ — บันทึกแยกยาละ 1 รายการ)
    riskTags: new Set(),
    drpCategories: new Set(),
    interventions: new Set(),
    detectionSource: "Proactive",
    outcomeStatus: "Accepted",
    severityLevel: 1,
    isHighlight: false,
    drpDetails: {},          // แบบฟอร์มรายละเอียดตาม DRP (เก็บไว้แม้ยกเลิกชิป เผื่อเลือกกลับ)
    techChecks: [],          // เช็กลิสต์ประเมินเทคนิคการใช้ยาเทคนิคพิเศษ [{ device, product, pre[], post[] }]
    clinicalOutcome: "",     // ผลลัพธ์ทางคลินิก (ไม่บังคับ — กรอกภายหลังได้)
    costType: "",
  };

  root.innerHTML = `
  <div class="log-form grid gap-3 lg:gap-4 lg:grid-cols-2 items-start">
    <div class="space-y-3 lg:space-y-4${opts.smart ? " ctx-top" : ""}">
      <!-- ข้อมูลผู้ป่วย & บริบท -->
      <section class="card card-pad space-y-3" data-sec="ctx" data-step="1" aria-labelledby="${p}-ctx-title">
        <h3 id="${p}-ctx-title" class="section-title"><span class="sec-ico" aria-hidden="true">${ico("patient")}</span>ผู้ป่วย & บริบท<span class="sec-no" aria-hidden="true">ขั้น 1</span></h3>
        <p class="sec-sum" data-sum="ctx" aria-live="polite" hidden></p>
        <div class="ctx-pair grid grid-cols-2 gap-3">
          <div>
            <label class="field-label" for="${p}-date">วันที่ให้บริการ<span class="req">*</span></label>
            <input id="${p}-date" type="date" class="field tabular-nums" enterkeyhint="next" required />
          </div>
          <div>
            <label class="field-label" for="${p}-an">AN<span class="req">*</span></label>
            <div class="input-clear-wrap">
              <input id="${p}-an" type="text" class="field font-semibold tracking-wide tabular-nums uppercase" inputmode="text" enterkeyhint="next" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="เช่น 69/4948" maxlength="30" required />
              <button type="button" id="${p}-an-clear" class="input-clear" aria-label="ล้าง AN" hidden>${ico("x")}</button>
            </div>
          </div>
        </div>
        <div id="${p}-an-banner" aria-live="polite"></div>
        ${anLookup ? `<div id="${p}-pend" class="ql-pend" aria-live="polite" hidden></div>` : ""}
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="field-label" for="${p}-ward">หอผู้ป่วย (Ward)<span class="req">*</span></label>
            <select id="${p}-ward" class="field" required></select>
          </div>
          <div>
            <label class="field-label" for="${p}-pharm">เภสัชกรผู้บันทึก<span class="req">*</span></label>
            <input id="${p}-pharm" type="text" class="field" list="${p}-pharm-list" autocomplete="off" enterkeyhint="next" required />
            <datalist id="${p}-pharm-list"></datalist>
          </div>
        </div>
        <div>
          <span class="field-label">ที่มาของการพบปัญหา<span class="req">*</span></span>
          <div id="${p}-source" class="seg seg-wrap seg-source w-full grid grid-cols-1 sm:grid-cols-3"></div>
          <div id="${p}-consult" class="consult-box" hidden></div>
        </div>
      </section>
      ${opts.smart ? `</div><div class="space-y-3 lg:space-y-4">` : ""}
      ${presets ? `
      <section class="card card-pad space-y-2" data-step="1" aria-labelledby="${p}-preset-title">
        <div class="flex items-center justify-between gap-2">
          <h3 id="${p}-preset-title" class="section-title"><span class="sec-ico" aria-hidden="true">${ico("bolt")}</span>Preset ด่วน</h3>
          <span class="section-hint"><span class="hidden sm:inline">แตะเพื่อเติมชิป/ผลลัพธ์อัตโนมัติ</span><span class="sm:hidden">ปัดซ้าย–ขวาดูเพิ่ม →</span></span>
        </div>
        <div id="${p}-presets" class="flex flex-wrap gap-2"></div>
        <div class="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
          <span class="text-xs font-semibold text-slate-500">${ico("star")} Preset ของฉัน:</span>
          <div id="${p}-mypresets" class="contents"></div>
          <button type="button" id="${p}-mypreset-save" class="snippet-chip">＋ บันทึกการเลือกตอนนี้เป็น Preset</button>
          <button type="button" id="${p}-mypreset-manage" class="snippet-chip" hidden>${ico("sliders")} จัดการ</button>
        </div>
      </section>` : ""}

      <!-- ยา & ความเสี่ยง -->
      <section class="card card-pad space-y-3" data-sec="drug" data-step="2" aria-labelledby="${p}-drug-title">
        <h3 id="${p}-drug-title" class="section-title"><span class="sec-ico" aria-hidden="true">${ico("pill")}</span>ยา & ความเสี่ยง<span class="sec-no" aria-hidden="true">ขั้น 2</span></h3>
        <p class="sec-sum" data-sum="drug" aria-live="polite" hidden></p>
        <div>
          <label class="field-label flex items-center gap-2" for="${p}-drug"><span>ชื่อยา<span class="req">*</span></span><span id="${p}-had" class="badge badge-had" hidden>${ico("alert")} HAD</span></label>
          <div class="input-clear-wrap">
            <input id="${p}-drug" type="text" class="field" list="${p}-drug-list" autocomplete="off" enterkeyhint="next" placeholder="พิมพ์ชื่อยา เช่น amlo, warf (มีบัญชียา รพ.)" maxlength="120" required />
            <button type="button" id="${p}-drug-clear" class="input-clear" aria-label="ล้างชื่อยา" hidden>${ico("x")}</button>
          </div>
          <p id="${p}-drug-info" class="drug-info" hidden></p>
          <p id="${p}-drug-dym" class="drug-dym" aria-live="polite" hidden></p>
          <div id="${p}-renal" class="renal-box" aria-live="polite" hidden></div>
          <div id="${p}-kb" class="kb-box" aria-live="polite" hidden></div>
          <div id="${p}-team" class="team-box" hidden></div>
          <datalist id="${p}-drug-list"></datalist>
          ${multiDrug ? `<div class="xdrug-row mt-2" aria-live="polite">
            <span id="${p}-xdrugs" class="contents"></span>
            <button type="button" id="${p}-xdrug-add" class="snippet-chip" title="ยาหลายตัวที่มีปัญหา/การจัดการเดียวกัน — ระบบจะบันทึกแยกยาละ 1 รายการ">＋ เพิ่มยาอื่น (ปัญหาเดียวกัน)</button>
          </div>` : ""}
          ${presets ? `<div id="${p}-fav" class="chip-scroll flex flex-wrap items-center gap-1.5 mt-2"></div>` : ""}
          <div id="${p}-techsug" class="flex flex-wrap gap-1.5 mt-2" hidden></div>
        </div>
        <div>
          <span class="field-label">แท็กความเสี่ยง / บริบท <span class="font-normal text-slate-400">(เลือกได้หลายข้อ)</span><span class="sel-count" data-count="risk" hidden></span></span>
          <div id="${p}-risk" class="chip-grid flex flex-wrap gap-2"></div>
        </div>
      </section>

      <!-- ประเมินเทคนิคการใช้ยาเทคนิคพิเศษ (แสดงเมื่อเลือกแท็ก "ยาเทคนิคพิเศษ") -->
      <section id="${p}-tech" class="card card-pad space-y-3 tech-card" data-sec="tech" data-step="2" aria-labelledby="${p}-tech-title" hidden>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 id="${p}-tech-title" class="section-title"><span class="sec-ico" aria-hidden="true">${ico("lungs")}</span>ประเมินเทคนิคการใช้ยาเทคนิคพิเศษ</h3>
          <span class="section-hint">เลือกอุปกรณ์ แล้วแตะ ก่อน/หลังสอน: <span class="whitespace-nowrap">ว่าง → ✓ → ✗</span></span>
        </div>
        ${guideHtml("แนวทางการประเมินเทคนิคการใช้ยา", { sections: [{ head: "ขั้นตอนการประเมิน", items: TECH_GUIDE.steps, ordered: true }, { head: "แปลผลและการจัดการ", items: TECH_GUIDE.interpret }] }, "guide-tech")}
        <div id="${p}-tech-pick" class="space-y-2"></div>
        <div id="${p}-tech-list" class="space-y-3" aria-live="polite"></div>
      </section>
    </div>

    <div class="space-y-3 lg:space-y-4">
      <!-- DRP & Intervention -->
      <section class="card card-pad space-y-3" data-sec="drp" data-step="3" aria-labelledby="${p}-drp-title">
        <h3 id="${p}-drp-title" class="section-title"><span class="sec-ico" aria-hidden="true">${ico("alert")}</span>ปัญหา DRP & การจัดการ<span class="sec-no" aria-hidden="true">ขั้น 3</span></h3>
        <p class="sec-sum" data-sum="drp" aria-live="polite" hidden></p>
        <div id="${p}-rules" class="rule-box" aria-live="polite" hidden></div>
        <div>
          <span class="field-label sub-head" data-no="3.1">ประเภทปัญหา (DRP)<span class="req">*</span> <span data-tech-only hidden class="font-normal text-slate-400">— ไม่บังคับถ้าผู้ป่วยทำถูกทุกข้อตั้งแต่ก่อนสอน</span><span class="sel-count" data-count="drp" hidden></span></span>
          <div id="${p}-drp" class="chip-grid flex flex-wrap gap-2"></div>
        </div>
        <div id="${p}-drpdet" class="space-y-3" aria-live="polite"></div>
        <div>
          <span class="field-label sub-head" data-no="3.2">การจัดการของเภสัชกร<span class="req">*</span> <span class="font-normal text-slate-400">— ชิปเส้นประ = แนะนำตามแท็กที่เลือก</span><span class="sel-count" data-count="int" hidden></span></span>
          <div id="${p}-int" class="chip-grid flex flex-wrap gap-2"></div>
        </div>
      </section>

      <!-- ค่าทางคลินิก -->
      <section id="${p}-val-sec" class="card card-pad space-y-3 val-sec" data-step="3" aria-labelledby="${p}-val-title">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 id="${p}-val-title" class="section-title"><span class="sec-ico" aria-hidden="true">${ico("pulse")}</span>ค่าทางคลินิก & รายละเอียด <span class="text-xs font-normal text-slate-400">(ไม่บังคับ)</span></h3>
          <button type="button" id="${p}-val-add" class="btn btn-soft btn-sm val-add" aria-controls="${p}-val-body" aria-expanded="false" hidden>${ico("plus")} เติมค่าแล็บ / รายละเอียด<span class="val-need"></span></button>
        </div>
        <div id="${p}-val-body" class="val-body space-y-3">
        <div class="pt-grid grid grid-cols-3 gap-2" role="group" aria-label="ข้อมูลผู้ป่วย">
          <div><label class="field-label" for="${p}-age">อายุ <span class="font-normal text-slate-500">(ปี)</span></label>
            <input id="${p}-age" type="text" inputmode="numeric" class="field tabular-nums" maxlength="3" autocomplete="off" enterkeyhint="next" placeholder="เช่น 72" /></div>
          <div><label class="field-label" for="${p}-wt">น้ำหนัก <span class="font-normal text-slate-500">(kg)</span></label>
            <input id="${p}-wt" type="text" inputmode="decimal" class="field tabular-nums" maxlength="5" autocomplete="off" enterkeyhint="next" placeholder="เช่น 55" /></div>
          <div><label class="field-label" for="${p}-crcl">CrCl <span class="font-normal text-slate-500">(mL/min)</span></label>
            <input id="${p}-crcl" type="text" inputmode="decimal" class="field tabular-nums" maxlength="5" autocomplete="off" enterkeyhint="next" placeholder="เช่น 28" /></div>
        </div>
        <p id="${p}-pt-hint" class="text-xs text-slate-500 -mt-1" hidden></p>
        <div id="${p}-calc" class="pt-calc" hidden><div class="calc-out" aria-live="polite"></div>
          <div class="calc-ht" hidden><label for="${p}-ht">ส่วนสูง <small>(cm)</small></label><input id="${p}-ht" type="text" inputmode="decimal" class="field tabular-nums" maxlength="5" autocomplete="off" placeholder="เช่น 160" /><small class="calc-ht-note"></small></div></div>
        <div>
          <label class="field-label" for="${p}-values">ค่าอ้างอิง (CrCl / eGFR, INR, น้ำหนัก / อายุ)</label>
          <input id="${p}-values" type="text" class="field tabular-nums" maxlength="300" placeholder="เช่น CrCl 28 ml/min, INR 3.8" autocomplete="off" enterkeyhint="next" />
          <div id="${p}-values-snips" class="lab-pad mt-2"></div>
          <div id="${p}-lab-entry" class="lab-entry" hidden>
            <label for="${p}-lab-in" class="lab-entry-name"></label>
            <input id="${p}-lab-in" type="text" inputmode="decimal" class="field tabular-nums" maxlength="9" autocomplete="off" enterkeyhint="next" />
            <span class="lab-entry-unit"></span>
            <button type="button" class="btn btn-primary btn-sm" data-lab-ok>ใส่ค่า</button>
            <p class="lab-entry-msg" role="status"></p>
          </div>
          <div id="${p}-trend" class="lab-trend" aria-live="polite" hidden></div>
        </div>
        <div>
          <label class="field-label" for="${p}-note">รายละเอียดสั้น ๆ</label>
          <div id="${p}-tpl" class="tpl-row" hidden></div>
          <textarea id="${p}-note" class="field" rows="2" maxlength="1500" placeholder="เช่น ขอปรับขนาดยาตาม CrCl เป็น ..."></textarea>
          <div id="${p}-note-snips" class="flex flex-wrap gap-1.5 mt-2"></div>
        </div>
        </div>
      </section>

      <!-- ผลลัพธ์ -->
      <section class="card card-pad space-y-3" data-sec="out" data-step="4" aria-labelledby="${p}-out-title">
        <h3 id="${p}-out-title" class="section-title"><span class="sec-ico" aria-hidden="true">${ico("check")}</span>ผลลัพธ์ & ความรุนแรง<span class="sec-no" aria-hidden="true">ขั้น 4</span></h3>
        <p class="sec-sum" data-sum="out" aria-live="polite" hidden></p>
        <div>
          <span class="field-label">ผลการตอบรับ<span class="req">*</span></span>
          <div id="${p}-outcome" class="seg seg-wrap seg-outcome w-full grid grid-cols-2 sm:grid-cols-4"></div>
        </div>
        <div>
          <span class="field-label">ระดับความรุนแรงที่ป้องกันได้<span class="req">*</span></span>
          <div id="${p}-sev" class="seg seg-wrap seg-sev w-full grid grid-cols-1 sm:grid-cols-3"></div>
        </div>
        <details id="${p}-co" class="co-box">
          <summary><span class="font-bold">${ico("up")} ผลลัพธ์ทางคลินิก & มูลค่าที่ประหยัดได้</span> <span class="font-normal text-slate-400">(ไม่บังคับ — กลับมากรอกภายหลังได้)</span><span id="${p}-co-sum" class="co-sum"></span></summary>
          <div class="space-y-3 pt-3">
            <div>
              <span class="field-label">ผู้ป่วยดีขึ้นจริงไหม <span class="font-normal text-slate-400">(แตะซ้ำเพื่อยกเลิก)</span></span>
              <div id="${p}-cout" class="seg seg-wrap w-full grid grid-cols-2 sm:grid-cols-4" role="group" aria-label="ผลลัพธ์ทางคลินิก">${CLINICAL_OUTCOMES.map((o) => `<button type="button" class="seg-btn" data-cout="${o.value}" aria-pressed="false">${emo(o.icon)} ${escapeHtml(o.short)}</button>`).join("")}</div>
            </div>
            <div>
              <label class="field-label" for="${p}-conote">หลักฐาน / ค่าที่ติดตาม</label>
              <input id="${p}-conote" type="text" class="field" maxlength="200" autocomplete="off" enterkeyhint="next" placeholder="เช่น INR 2.6 เข้าเป้า, DTX 140–180, ผื่นยุบใน 3 วัน" />
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="field-label" for="${p}-cost">มูลค่าที่ประหยัดได้ <span class="font-normal text-slate-500">(บาท)</span></label>
                <input id="${p}-cost" type="text" inputmode="numeric" class="field tabular-nums" maxlength="10" autocomplete="off" enterkeyhint="done" placeholder="เช่น 1200" />
              </div>
              <div>
                <span class="field-label">ประเภท</span>
                <div id="${p}-ctype" class="seg seg-wrap w-full grid grid-cols-2" role="group" aria-label="ประเภทมูลค่า">${COST_TYPES.map((o) => `<button type="button" class="seg-btn" data-ctype="${o.value}" aria-pressed="false" title="${escapeHtml(o.label)}">${escapeHtml(o.short)}</button>`).join("")}</div>
              </div>
            </div>
          </div>
        </details>
        <p id="${p}-hl-auto" class="hl-auto" aria-live="polite" hidden></p>
      </section>
    </div>
  </div>`;

  const el = {
    date: $(`#${p}-date`, root), an: $(`#${p}-an`, root), anClear: $(`#${p}-an-clear`, root), anBanner: $(`#${p}-an-banner`, root), pend: $(`#${p}-pend`, root),
    ward: $(`#${p}-ward`, root), pharm: $(`#${p}-pharm`, root), pharmList: $(`#${p}-pharm-list`, root),
    source: $(`#${p}-source`, root), presets: $(`#${p}-presets`, root), drug: $(`#${p}-drug`, root), drugClear: $(`#${p}-drug-clear`, root),
    drugList: $(`#${p}-drug-list`, root), drugDym: $(`#${p}-drug-dym`, root), drugInfo: $(`#${p}-drug-info`, root), renal: $(`#${p}-renal`, root), kb: $(`#${p}-kb`, root), team: $(`#${p}-team`, root), rules: $(`#${p}-rules`, root), trend: $(`#${p}-trend`, root), had: $(`#${p}-had`, root), risk: $(`#${p}-risk`, root), drp: $(`#${p}-drp`, root), drpDet: $(`#${p}-drpdet`, root), int: $(`#${p}-int`, root),
    values: $(`#${p}-values`, root), valuesSnips: $(`#${p}-values-snips`, root), labEntry: $(`#${p}-lab-entry`, root), labIn: $(`#${p}-lab-in`, root), calc: $(`#${p}-calc`, root), ht: $(`#${p}-ht`, root), note: $(`#${p}-note`, root), noteSnips: $(`#${p}-note-snips`, root), tpl: $(`#${p}-tpl`, root),
    valSec: $(`#${p}-val-sec`, root), valBody: $(`#${p}-val-body`, root), valAdd: $(`#${p}-val-add`, root),
    outcome: $(`#${p}-outcome`, root), sev: $(`#${p}-sev`, root), hlAuto: $(`#${p}-hl-auto`, root),
    fav: $(`#${p}-fav`, root), myPresets: $(`#${p}-mypresets`, root),
    tech: $(`#${p}-tech`, root), techPick: $(`#${p}-tech-pick`, root), techList: $(`#${p}-tech-list`, root), techSug: $(`#${p}-techsug`, root),
    myPresetSave: $(`#${p}-mypreset-save`, root), myPresetManage: $(`#${p}-mypreset-manage`, root),
    xdrugs: $(`#${p}-xdrugs`, root), xdrugAdd: $(`#${p}-xdrug-add`, root),
    age: $(`#${p}-age`, root), wt: $(`#${p}-wt`, root), crcl: $(`#${p}-crcl`, root), ptHint: $(`#${p}-pt-hint`, root),
    co: $(`#${p}-co`, root), coSum: $(`#${p}-co-sum`, root), cout: $(`#${p}-cout`, root), coNote: $(`#${p}-conote`, root), cost: $(`#${p}-cost`, root), ctype: $(`#${p}-ctype`, root),
  };

  /* ---------- ข้อมูลผู้ป่วย (อายุ / น้ำหนัก / CrCl) ---------- */
  const PT = [["age", "patientAge", 0], ["wt", "patientWeight", 1], ["crcl", "crcl", 1]];
  const ptVal = (k) => cleanRangeNum(el[k].value, PATIENT_LIMITS[PT.find((x) => x[0] === k)[1]], PT.find((x) => x[0] === k)[2]);
  /** เติมช่องที่ยังว่าง (หรือเคยเติมอัตโนมัติ) จากข้อความ/ข้อมูลเดิม — ไม่ทับค่าที่ผู้ใช้พิมพ์เอง */
  function fillPatient(info, source = "text") {
    const filled = [];
    for (const [k, f] of PT) {
      const v = info?.[f];
      if (v === null || v === undefined) continue;
      const inp = el[k];
      if (inp.value.trim() && inp.dataset.auto !== source && !(source === "text" && inp.dataset.auto)) continue;
      if (inp.value.trim() === String(v)) continue;
      inp.value = String(v);
      inp.dataset.auto = source;
      inp.removeAttribute("aria-invalid");
      filled.push(k);
    }
    if (filled.length) setTimeout(() => afterPointer(refreshRiskSuggest), 0);
    if (filled.length) syncVal();
    if (filled.length && source === "history") {
      el.ptHint.textContent = "↺ เติมอายุ/น้ำหนัก/CrCl จากบันทึกล่าสุดของ AN นี้ — ตรวจสอบค่าก่อนบันทึก";
      el.ptHint.hidden = false;
    }
    return filled;
  }
  PT.forEach(([k]) => el[k].addEventListener("input", () => { delete el[k].dataset.auto; el[k].removeAttribute("aria-invalid"); el.ptHint.hidden = true; }));
  el.values.addEventListener("input", () => fillPatient(patientInfoFromText(el.values.value), "text"));

  /* ---------- ส่วนค่าทางคลินิก & รายละเอียด: ซ่อนเมื่อเคสนี้ไม่มีค่า — กด ➕ เพื่อเติม / เปิดเองเมื่อมีค่า (พิมพ์หรือ SOAP เติมให้) ---------- */
  let valUser = false;
  let autoNoteOf = () => "";
  const valHas = () => [el.values, el.age, el.wt, el.crcl].some((n) => n.value.trim()) || (!!el.note.value.trim() && el.note.value !== autoNoteOf()) || (!!el.trend && !el.trend.hidden);
  /** แนวโน้มค่าแล็บของ AN นี้ (บันทึกเดิม → ค่าที่กำลังกรอก) — เฉพาะบันทึกใหม่ */
  let trendKey = "", scrUnstable = false;
  function renderTrend() {
    if (!el.trend) return;
    const an = committedAn(el.an);
    const rows = !editingId && an && lookedUpAn === an ? labTrend(currentAnLogs, { values: el.values.value, date: el.date.value, crcl: el.crcl.dataset.auto === "history" ? null : ptVal("crcl") }) : [];
    const key = JSON.stringify(rows);
    if (key === trendKey) return;
    trendKey = key;
    scrUnstable = rows.some((r) => r.name === "SCr" && r.flag);
    el.trend.hidden = !rows.length;
    const arrow = { up: "↑", down: "↓", same: "→", "": "" };
    const d = (ymd) => formatServiceDate(ymd).replace(/\s*\d{2,4}$/, "");
    el.trend.innerHTML = rows.length ? `<p class="lab-trend-title">${ico("up")} ค่าแล็บเดิมของ AN นี้</p>
      <ul class="lab-trend-list">${rows.map((r) => `<li class="${r.flag ? "is-flag" : ""}"><b>${escapeHtml(r.name)}</b>
        ${r.points.map((x) => `<span class="lt-pt"><span class="tabular-nums">${x.v}</span><small>${escapeHtml(d(x.date))}</small></span>`).join('<span class="lt-sep" aria-hidden="true">›</span>')}
        ${r.now !== null ? `<span class="lt-sep" aria-hidden="true">›</span><span class="lt-pt is-now"><b class="tabular-nums">${r.now}</b><small>ตอนนี้</small></span>` : ""}
        ${r.dir ? `<span class="lt-dir is-${r.dir}" aria-label="${r.dir === "up" ? "เพิ่มขึ้น" : r.dir === "down" ? "ลดลง" : "คงที่"}">${arrow[r.dir]}</span>` : ""}
        ${r.unit ? `<small class="text-slate-500">${escapeHtml(r.unit)}</small>` : ""}
        ${r.flag ? `<span class="lt-flag">${ico("alert")} ${escapeHtml(r.flag)}</span>` : ""}</li>`).join("")}</ul>` : "";
  }
  /* ---------- แป้นค่าแล็บ: ชิปค่าที่ควรดูของยานี้ → พิมพ์เลข → Enter ไปค่าถัดไป ---------- */
  let labKey = "", labMore = false, labsKey = "";
  const labRec = () => labsForDrugs(drugList());
  function renderLabs() {
    const text = el.values.value, age = ageNow(), rec = labRec(), drug = normalizeDrugName(el.drug.value);
    const now = Object.fromEntries(LABS.map((l) => [l.key, labNow(text, l.key)]));
    const base = rec.length ? rec : ["scr", "k", "inr", "dtx", "plt"];
    const keys = [...base, ...LABS.map((l) => l.key).filter((k) => !base.includes(k) && (labMore || now[k] != null || k === labKey))];
    const key = JSON.stringify([keys, now, age, rec.length, labKey, labMore, drug]);
    if (key === labsKey) return;
    labsKey = key;
    const need = rec.filter((k) => now[k] == null).slice(0, 3).map((k) => labDef(k).label);
    el.valAdd.querySelector(".val-need").textContent = need.length ? `แนะนำ ${need.join(" · ")}` : "";
    const chip = (k) => {
      const d = labDef(k), v = now[k], f = labFlag(k, v, age), word = f === "high" ? "สูง" : f === "low" ? "ต่ำ" : "";
      return `<button type="button" class="snippet-chip lab-chip${rec.includes(k) ? " is-rec" : ""}${v != null ? " has-val" : ""}${f ? " is-off" : ""}" data-lab="${k}" aria-expanded="${k === labKey}" aria-controls="${p}-lab-entry" aria-label="${escapeHtml(d.label)}${v != null ? ` ${v} ${word} — แตะเพื่อแก้` : " — แตะเพื่อใส่ค่า"}">${v == null ? "＋ " : ""}${escapeHtml(d.label)}${v != null ? ` <b class="tabular-nums">${v}</b>${f ? `<span class="lab-dir" aria-hidden="true">${f === "high" ? "↑" : "↓"}</span>` : ""}` : ""}</button>`;
    };
    el.valuesSnips.innerHTML = `${rec.length ? `<p class="lab-why">ค่าที่ควรดูของ <b>${escapeHtml(drug || "ยานี้")}</b> — แตะแล้วพิมพ์ตัวเลข</p>` : ""}
      ${keys.map(chip).join("")}
      <button type="button" class="snippet-chip lab-more" data-lab-more aria-expanded="${labMore}">${labMore ? "ย่อ ▴" : "ค่าอื่น ▾"}</button>
      <button type="button" class="snippet-chip snippet-calc" data-crcl>${ico("calc")} คำนวณ CrCl</button>`;
  }
  const labParse = () => {
    const t = el.labIn.value.trim(), n = /^\d{1,3}(?:,\d{3})+$/.test(t) ? t.replace(/,/g, "") : t.replace(",", ".");
    return /^\d+(?:\.\d+)?$/.test(n) ? n.replace(/^0+(?=\d)/, "") : null;
  };
  function openLab(k) {
    const d = labDef(k), v = labNow(el.values.value, k);
    labKey = k;
    el.labEntry.hidden = false;
    el.labEntry.querySelector(".lab-entry-name").textContent = d.label;
    el.labEntry.querySelector(".lab-entry-unit").textContent = d.unit;
    el.labEntry.querySelector(".lab-entry-msg").textContent = "";
    el.labIn.value = v == null ? "" : String(v);
    el.labIn.removeAttribute("aria-invalid");
    renderLabs();
    el.labIn.focus({ preventScroll: true });
    el.labIn.select();
  }
  function closeLab() { labKey = ""; el.labEntry.hidden = true; el.labIn.value = ""; renderLabs(); }
  /** บันทึกค่าที่พิมพ์ลงช่องค่าอ้างอิง → true ถ้าไม่มีอะไรค้าง (ว่าง หรือใส่สำเร็จ) */
  function commitLab() {
    if (!labKey || !el.labIn.value.trim()) return true;
    const n = labParse(), msg = el.labEntry.querySelector(".lab-entry-msg");
    if (n === null) { msg.textContent = "พิมพ์เป็นตัวเลขเท่านั้น"; el.labIn.setAttribute("aria-invalid", "true"); return false; }
    if (Number(n) === labNow(el.values.value, labKey)) return true;
    const next = setLab(el.values.value, labKey, n);
    if (next.length > 300) { msg.textContent = "ช่องค่าอ้างอิงเต็มแล้ว (300 ตัวอักษร)"; return false; }
    el.values.value = next;
    el.values.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }
  el.labIn.addEventListener("input", () => {
    const n = labParse(), bad = n !== null ? labIssue(labKey, labKey === "plt" && Number(n) >= 2000 ? Number(n) / 1000 : Number(n)) : "";
    el.labEntry.querySelector(".lab-entry-msg").innerHTML = bad ? `${ico("alert")} ${escapeHtml(`${labDef(labKey).label} ${n} ${bad}`)}` : "";
    el.labIn.toggleAttribute("aria-invalid", !!bad);
  });
  el.labIn.addEventListener("change", commitLab);
  /** ใส่ค่านี้แล้วไปค่าที่แนะนำตัวถัดไปที่ยังว่าง · ครบแล้วปิด */
  function nextLab() {
    if (!commitLab()) return;
    const done = labKey, rest = labRec().filter((k) => k !== done && labNow(el.values.value, k) == null);
    haptic();
    if (el.labIn.value.trim() && rest.length) return openLab(rest[0]);
    closeLab();
    el.valuesSnips.querySelector(`[data-lab="${done}"]`)?.focus({ preventScroll: true });
  }
  el.labEntry.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) { if (e.ctrlKey || e.metaKey) { commitLab(); return; } e.preventDefault(); e.stopPropagation(); nextLab(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); const k = labKey; el.labIn.value = ""; closeLab(); el.valuesSnips.querySelector(`[data-lab="${k}"]`)?.focus({ preventScroll: true }); }
  });
  el.labEntry.addEventListener("click", (e) => { if (e.target.closest("[data-lab-ok]")) nextLab(); });

  /* ---------- CrCl จากอายุ/น้ำหนัก/SCr ที่กรอกไว้: แตะเพศครั้งเดียว · SCr เปลี่ยน → คำนวณใหม่ · CrCl เก่าไม่ตรง → เตือน ---------- */
  let calcSex = "", calcKey = "";
  const htNow = () => { const v = Number(el.ht.value.trim().replace(",", ".")); return v >= 45 && v <= 220 ? v : null; }; // ใช้คำนวณเท่านั้น ไม่บันทึก
  function renderCalc() {
    const text = el.values.value, scr = labNow(text, "scr"), age = ageNow(), wt = ptVal("wt"), ht = htNow(), child = age !== null && age < 18;
    const pair = crclPair({ age, weight: wt, scr, height: ht });
    if (el.crcl.dataset.auto === "calc") { // ค่าที่ระบบคำนวณ → ตามค่าที่กรอกล่าสุดเสมอ
      const v = pair && calcSex ? String(pair[calcSex]) : "";
      if (el.crcl.value !== v) { el.crcl.value = v; if (!v) delete el.crcl.dataset.auto; setTimeout(() => afterPointer(refreshRiskSuggest), 0); }
    }
    const cur = ptVal("crcl") ?? labNow(text, "egfr"), src = el.crcl.dataset.auto;
    const stale = ptVal("crcl") !== null && pair && src !== "calc" && (src === "history" ? cur < pair.f - 1 || cur > pair.m + 1 : crclMismatch(cur, pair, wt));
    const gfr = child ? schwartz({ age, height: ht, scr }) : null, gfrIn = labNow(text, "egfr");
    const adj = albuminAdjusted(text, cur, age);
    const lack = pair || cur !== null || scr === null || (age !== null && age < 18) ? [] : [age === null && "อายุ", wt === null && "น้ำหนัก"].filter(Boolean);
    const key = JSON.stringify([pair, cur, src, stale, calcSex, adj, lack, scrUnstable, scr, child, gfr, gfrIn, ht]);
    if (key === calcKey) return;
    calcKey = key;
    const btn = (s, t) => `<button type="button" class="calc-sex" data-calc-sex="${s}" aria-pressed="${src === "calc" && calcSex === s}">${t} <b class="tabular-nums">${pair[s]}</b>${pair.use ? `<small>${pair.use[s].kind} ${Math.round(pair.use[s].kg)} kg</small>` : ""}</button>`;
    const sexes = pair ? `<span class="calc-row">${btn("m", "ชาย")}${btn("f", "หญิง")}<small>mL/min</small></span>` : "";
    const out = [];
    if (stale) out.push(`<p class="calc-line is-warn">${ico("alert")} CrCl <b>${cur}</b> ${src === "history" ? "มาจากบันทึกเดิม" : "ที่กรอก"} ไม่ตรงกับ SCr ${scr} — แตะเพศเพื่อใช้ค่าที่คำนวณใหม่</p>${sexes}`);
    else if (pair && (cur === null || src === "calc")) out.push(`<p class="calc-line">${ico("calc")} CrCl จาก SCr ${scr} (Cockcroft–Gault)${src === "calc" ? "" : " — แตะเพศเพื่อใส่ค่า"}</p>${sexes}`);
    else if (lack.length) out.push(`<p class="calc-line">${ico("calc")} เติม${lack.join("และ")} แล้วระบบจะคำนวณ CrCl ให้</p>`);
    if (gfr !== null) out.push(`<p class="calc-line">${ico("calc")} eGFR เด็ก <b>${gfr}</b> mL/min/1.73 m² (Bedside Schwartz)${gfrIn === gfr ? " ✓" : ` <button type="button" class="calc-add" data-calc-gfr="${gfr}">＋ ใส่ค่า</button>`}</p>`);
    else if (child && age >= 1 && scr !== null) out.push(`<p class="calc-line">${ico("calc")} เติมส่วนสูง แล้วระบบจะคำนวณ eGFR เด็ก (Bedside Schwartz) ให้</p>`);
    if (out.length && (pair || gfr !== null) && scrUnstable) out.push(`<p class="calc-line is-warn">${ico("alert")} SCr กำลังเปลี่ยน (อาจเป็น AKI) — ค่าจากสูตรอาจสูงกว่าจริง</p>`);
    adj.forEach((a) => out.push(`<p class="calc-line">${ico("calc")} ${a.text ? `<b>${escapeHtml(a.text)}</b> <button type="button" class="calc-add" data-calc-add="${escapeHtml(a.text)}">＋ ใส่ค่า</button>` : ""}<small>${escapeHtml(a.note)}</small></p>`));
    const askHt = (child && age >= 1 && scr !== null) || (!!pair && (stale || cur === null || src === "calc"));
    el.calc.hidden = !out.length;
    el.calc.querySelector(".calc-out").innerHTML = out.join("");
    el.calc.querySelector(".calc-ht").hidden = !askHt;
    el.calc.querySelector(".calc-ht-note").textContent = child ? "" : "ไม่บังคับ — ใช้ปรับน้ำหนักเมื่อผอม/น้ำหนักเกิน";
  }
  el.calc.addEventListener("click", (e) => {
    const s = e.target.closest("[data-calc-sex]"), a = e.target.closest("[data-calc-add]"), g = e.target.closest("[data-calc-gfr]");
    if (s) {
      calcSex = s.dataset.calcSex;
      const pair = crclPair({ age: ageNow(), weight: ptVal("wt"), scr: labNow(el.values.value, "scr"), height: htNow() });
      if (!pair) return;
      el.crcl.value = String(pair[calcSex]);
      el.crcl.dataset.auto = "calc";
      el.crcl.removeAttribute("aria-invalid");
      el.ptHint.hidden = true;
      // CrCl เก่าในข้อความ → เอาออก ไม่ให้มีสองค่า
      el.values.value = el.values.value.replace(/(?:^|,\s*)crcl\s*[:=]?\s*(?:\d+(?:\.\d+)?|\.\.\.|…)\s*(?:ml\/min)?\s*(?:\(CG:[^)]*\))?/gi, "").replace(/^\s*,\s*/, "");
      haptic();
      el.values.dispatchEvent(new Event("input", { bubbles: true })); // อัปเดตกล่องที่เกี่ยวข้อง + ฉบับร่าง
      refreshRiskSuggest();
      el.calc.querySelector(`[data-calc-sex="${calcSex}"]`)?.focus({ preventScroll: true });
    } else if (g) {
      const next = setLab(el.values.value, "egfr", g.dataset.calcGfr);
      if (next.length <= 300) { el.values.value = next; el.values.dispatchEvent(new Event("input", { bubbles: true })); }
    } else if (a) {
      const next = [el.values.value.trim(), a.dataset.calcAdd].filter(Boolean).join(", ");
      if (next.length <= 300) { el.values.value = next; el.values.dispatchEvent(new Event("input", { bubbles: true })); }
    }
  });
  /** กล่องอ้างอิงขนาดยาตามไต: เมื่อทราบ CrCl (ช่อง CrCl หรือ "CrCl xx" ในค่าทางคลินิก) และมียาที่ต้องปรับขนาด — แสดงอย่างเดียว ไม่เติมให้ */
  let renalKey = "";
  function renderRenal() {
    if (!el.renal) return;
    const m = /\b(?:crcl|egfr)\s*[:=]?\s*(\d+(?:\.\d+)?)/i.exec(el.values.value);
    const crcl = ptVal("crcl") ?? (m ? Number(m[1]) : null);
    const rows = renalDoseFor(drugList(), crcl);
    const wt = ptVal("wt");
    const child = ageNow() !== null && ageNow() < 18;
    const key = JSON.stringify([crcl, wt, rows, child]);
    if (key === renalKey) return;
    renalKey = key;
    el.renal.hidden = !rows.length;
    if (rows.length && child) { // ตารางเป็นขนาดผู้ใหญ่ — ไม่แสดงตัวเลขให้เด็ก
      el.renal.innerHTML = `<p class="renal-title">${ico("kidney")} ยาที่ต้องปรับตามการทำงานของไต <span class="tabular-nums">(${escapeHtml(String(crcl))} mL/min)</span></p>
      <p>${rows.map((r) => `<b>${escapeHtml(r.name)}</b>`).join(" · ")}</p><p class="renal-warn">${ico("baby")} ผู้ป่วยเด็ก: ตารางในแอปเป็นขนาดผู้ใหญ่จึงไม่แสดง — คำนวณ mg/kg จากแหล่งอ้างอิงยาเด็ก</p>`;
      return;
    }
    el.renal.innerHTML = rows.length ? `<p class="renal-title">${ico("kidney")} ขนาดยาตามการทำงานของไต <span class="tabular-nums">(CrCl ${escapeHtml(String(crcl))} mL/min)</span></p>
      <ul class="renal-list">${rows.map((r) => `<li><b>${escapeHtml(r.name)}</b>${r.basis !== "CrCl" ? ` <small>(ตาม ${escapeHtml(r.basis)})</small>` : ""}: ${escapeHtml(r.text)}${perKgHint(r.text, wt) ? `<br><span class="renal-kg">${ico("calc")} นน. ${escapeHtml(String(wt))} kg: ${escapeHtml(perKgHint(r.text, wt))}</span>` : ""}<br><small class="text-slate-500">ขนาดปกติ ${escapeHtml(r.usual)}${r.note ? ` · ${escapeHtml(r.note)}` : ""}</small></li>`).join("")}</ul>
      <p class="renal-warn">${ico("alert")} ${escapeHtml(RENAL_DOSE_DISCLAIMER)}</p>` : "";
  }
  /* ---------- ตัวช่วยไม่ใช้ AI: ฐานความรู้ยา · กฎทางคลินิก · ปัญหาที่ทีมเคยพบกับยานี้ ---------- */
  const ageNow = () => ptVal("age");
  const lftNow = () => Math.max(labValue(el.values.value, ["alt", "sgpt"]) ?? 0, labValue(el.values.value, ["ast", "sgot"]) ?? 0);
  /** ข้อมูลยาที่เกี่ยวข้องกับบริบทผู้ป่วย (ตับ/ตั้งครรภ์/ผู้สูงอายุ/สายยาง + หมายเหตุของ รพ.) — แสดงอย่างเดียว */
  let kbKey = "";
  function renderKb() {
    if (!el.kb) return;
    const age = ageNow();
    const groups = drugKnowledgeFor(drugList(), {
      hepatic: model.riskTags.has(RISK.HEPATIC) || lftNow() > 120, preg: model.riskTags.has(RISK.PREG),
      geri: model.riskTags.has(RISK.GERI) || (age !== null && age >= 65), ng: model.riskTags.has(RISK.NG), masterDrugs: state.masterData?.drugs,
      age, weight: ptVal("wt"), g6pd: hasG6pd(`${el.values.value} ${el.note.value} ${ruleText()}`),
    });
    const key = JSON.stringify(groups);
    if (key === kbKey) return;
    kbKey = key;
    el.kb.hidden = !groups.length;
    el.kb.innerHTML = groups.length ? `<p class="kb-title">${ico("book")} ข้อมูลยาที่เกี่ยวข้องกับผู้ป่วยนี้</p>
      ${groups.map((g) => `<div class="kb-group is-${g.kind}"><p class="kb-head">${icoText(g.title)}</p>
        <ul class="kb-list">${g.rows.map((r) => `<li>${r.level ? `<span class="kb-level is-${r.level === "ห้ามใช้" ? "high" : r.level === "หลีกเลี่ยง" ? "warn" : "info"}">${escapeHtml(r.level)}</span> ` : ""}<b>${escapeHtml(r.name)}</b>: ${escapeHtml(r.text)}</li>`).join("")}</ul>
        <p class="kb-src">ที่มา: ${escapeHtml(g.source)}</p></div>`).join("")}
      <p class="renal-warn">${ico("alert")} ${escapeHtml(KB_DISCLAIMER)}</p>` : "";
  }
  /** กฎทางคลินิก (ยา + แล็บ + แท็ก + อายุ) — คำเตือนอย่างเดียว ไม่บล็อกการบันทึก */
  const ruleDrugs = () => [...drugList(), ...parseSmartEntry(el.values.value, { drugs: masterDrugs() }).drugs];
  const ruleText = () => { const s = typedSoap(); return [s.subjective, s.objective].filter(Boolean).join(" "); };
  function ruleIssues(v = read()) { return v.drugName || drugList().length ? clinicalRuleIssues(v, { drugs: ruleDrugs(), text: ruleText() }) : []; }
  let rulesKey = "", rulesOpen = false;
  /** ข้อที่กด “ทบทวนแล้ว” (ของเคสนี้) — จำทั้งข้อความ ถ้าค่าแล็บ/ยา/ขนาดเปลี่ยน ข้อความเปลี่ยน → เตือนใหม่ */
  const rulesAck = new Set();
  const RULES_SHOWN = 3;
  function renderRules() {
    if (!el.rules) return;
    const all = ruleIssues();
    const items = all.filter((x) => !rulesAck.has(x.msg)), acked = all.length - items.length;
    const key = JSON.stringify([items, acked, rulesOpen, [...model.drpCategories]]);
    if (key === rulesKey) return;
    const seen = new Set([...el.rules.querySelectorAll(".rule-item")].map((n) => n.dataset.rule));
    rulesKey = key;
    const shortOfKey = (k) => DRP_CATEGORIES.find((d) => d.key === k)?.short ?? k;
    const high = items.filter((x) => x.level === "high").length;
    const shown = rulesOpen ? items : items.slice(0, Math.max(RULES_SHOWN, high));
    const row = (x) => {
      const t = x.msg.replace(/^(?:⛔|⚠️)\s*/u, ""), m = / — |: /.exec(t); // หัวข้อ (ตัวหนา) | สิ่งที่ควรทำ
      return `<li class="rule-item is-${x.level}${seen.has(x.msg) ? "" : " is-new"}" data-rule="${escapeHtml(x.msg)}">
        <span class="rule-lv">${x.level === "high" ? `${ico("stop")} ควรแก้ไข` : `${ico("alert")} ควรทบทวน`}</span>
        <p class="rule-msg"><b>${escapeHtml(m ? t.slice(0, m.index) : t)}</b>${m ? `<span class="rule-do">${escapeHtml(t.slice(m.index + m[0].length))}</span>` : ""}</p>
        <span class="rule-acts">${x.suggest && !model.drpCategories.has(DRP[x.suggest]) ? `<button type="button" class="snippet-chip rule-drp" data-rule-drp="${x.suggest}" aria-label="บันทึกเป็น DRP: ${escapeHtml(shortOfKey(x.suggest))}">＋ DRP: ${escapeHtml(shortOfKey(x.suggest))}</button>` : ""}<button type="button" class="snippet-chip rule-ack" data-rule-ack>✓ ทบทวนแล้ว</button></span></li>`;
    };
    el.rules.hidden = !all.length;
    el.rules.classList.toggle("has-high", high > 0);
    el.rules.innerHTML = all.length ? `<p class="rule-title">${ico("shield")} ตรวจกฎทางคลินิก <span class="font-normal">(${items.length} ข้อ)</span></p>
      ${items.length ? `<ul class="rule-list">${shown.map(row).join("")}</ul>` : ""}
      ${items.length > shown.length || (rulesOpen && items.length > Math.max(RULES_SHOWN, high)) ? `<button type="button" class="rule-more" data-rule-more aria-expanded="${rulesOpen}">${rulesOpen ? "ย่อรายการ ▴" : `ดูอีก ${items.length - shown.length} ข้อ ▾`}</button>` : ""}
      ${acked ? `<button type="button" class="rule-more is-ack" data-rule-unack>✓ ทบทวนแล้ว ${acked} ข้อ · แสดงอีกครั้ง</button>` : ""}
      <p class="rule-note">คำเตือนช่วยตรวจจากฐานความรู้ยา — เภสัชกรประเมินเอง · ข้อที่จัดการแล้ว (เลือก DRP/การจัดการที่เกี่ยวข้อง) จะหายไป</p>` : "";
  }
  el.rules?.addEventListener("click", (e) => {
    const act = e.target.closest("[data-rule-ack], [data-rule-more], [data-rule-unack]");
    if (act) {
      if (act.matches("[data-rule-ack]")) { rulesAck.add(act.closest(".rule-item").dataset.rule); haptic?.(); }
      else if (act.matches("[data-rule-unack]")) rulesAck.clear();
      else rulesOpen = !rulesOpen;
      renderRules();
      (el.rules.querySelector(act.matches("[data-rule-more]") ? "[data-rule-more]" : "[data-rule-ack], [data-rule-unack]"))?.focus({ preventScroll: true });
      return;
    }
    const b = e.target.closest("[data-rule-drp]");
    if (!b || !DRP[b.dataset.ruleDrp]) return;
    model.drpCategories.add(DRP[b.dataset.ruleDrp]);
    renderDrp(); renderInt(); clearInvalid(el.drp); renderRules(); scheduleSections?.();
    el.drpDet.querySelector(`[data-detail="${b.dataset.ruleDrp}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    toast(`เลือก DRP “${DRP_CATEGORIES.find((d) => d.key === b.dataset.ruleDrp)?.short}” แล้ว — เติมรายละเอียด/การจัดการต่อ`, "success", { duration: 2500 });
  });
  /** ปัญหาที่ทีมเคยพบกับยานี้ (จากบันทึกของทีมที่โหลดอยู่) — แตะเพื่อเลือก DRP */
  let teamKey = "";
  function renderTeam() {
    if (!el.team) return;
    const drug = canonDrugName(el.drug.value);
    const stats = !editingId && drug.length >= 3 ? drugProblemStats(state.logs, drug, drugMatches).slice(0, 4) : [];
    const key = JSON.stringify([stats, [...model.drpCategories]]);
    if (key === teamKey) return;
    teamKey = key;
    el.team.hidden = !stats.length;
    el.team.innerHTML = stats.length ? `<span class="team-lab">${ico("users")} ทีมเคยพบกับยานี้:</span>${stats.map((x) => `<button type="button" class="snippet-chip" data-team-drp="${x.key}" aria-pressed="${model.drpCategories.has(x.value)}" title="แตะเพื่อเลือก DRP นี้">${escapeHtml(DRP_CATEGORIES.find((d) => d.key === x.key)?.short ?? x.key)} <b class="tabular-nums">×${x.n}</b></button>`).join("")}` : "";
  }
  el.team?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-team-drp]");
    if (!b) return;
    const v = DRP[b.dataset.teamDrp];
    model.drpCategories.has(v) ? model.drpCategories.delete(v) : model.drpCategories.add(v);
    renderDrp(); renderInt(); clearInvalid(el.drp); scheduleAssist();
  });
  let assistTimer = 0;
  function scheduleAssist() { clearTimeout(assistTimer); assistTimer = setTimeout(() => { renderKb(); renderRules(); renderTeam(); }, 150); }
  root.addEventListener("click", () => scheduleAssist());
  let prefillTimer = 0;
  function syncVal() {
    renderTrend();
    renderLabs();
    renderCalc();
    renderRenal();
    scheduleAssist();
    clearTimeout(prefillTimer);
    prefillTimer = setTimeout(() => { renderDetails(); soapDraftHook?.(); }, 250); // ยา/CrCl/น้ำหนัก/แล็บเปลี่ยน → อัปเดตช่องรายละเอียดที่เติมให้
    const open = valUser || valHas();
    if (!open && el.valBody.contains(document.activeElement)) return; // กำลังพิมพ์อยู่ในส่วนนี้ — ไม่พับหนี
    el.valBody.hidden = !open;
    el.valAdd.hidden = open;
    el.valAdd.setAttribute("aria-expanded", String(open));
    el.valSec.classList.toggle("is-collapsed", !open);
  }
  el.valAdd.addEventListener("click", () => { valUser = true; syncVal(); el.values.focus(); });
  root.addEventListener("input", () => syncVal());

  /* ---------- ผลลัพธ์ทางคลินิก & มูลค่า ---------- */
  function renderCo() {
    el.cout.querySelectorAll("[data-cout]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cout === model.clinicalOutcome)));
    el.ctype.querySelectorAll("[data-ctype]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ctype === model.costType)));
    const o = CLINICAL_OUTCOMES.find((x) => x.value === model.clinicalOutcome);
    const cost = cleanRangeNum(el.cost.value, [0, COST_MAX], 0);
    el.coSum.innerHTML = [o ? `${emo(o.icon)} ${escapeHtml(o.short)}` : "", cost ? `${ico("coin")} ${cost.toLocaleString("th-TH")} บาท` : ""].filter(Boolean).join(" • ");
  }
  el.cout.addEventListener("click", (e) => { const b = e.target.closest("[data-cout]"); if (!b) return; model.clinicalOutcome = model.clinicalOutcome === b.dataset.cout ? "" : b.dataset.cout; renderCo(); });
  el.ctype.addEventListener("click", (e) => { const b = e.target.closest("[data-ctype]"); if (!b) return; model.costType = model.costType === b.dataset.ctype ? "" : b.dataset.ctype; renderCo(); });
  el.cost.addEventListener("input", () => { el.cost.removeAttribute("aria-invalid"); renderCo(); });
  /** แบบฟอร์มกิจกรรมที่แสดงอยู่ (Med Rec / ให้คำปรึกษาก่อนจำหน่าย) */
  const activeActivities = () => Object.keys(ACTIVITY_FORMS).filter((k) => ACTIVITY_FORMS[k].when(model));

  /* ---------- หลายยา ปัญหาเดียวกัน ---------- */
  function renderExtraDrugs() {
    if (!el.xdrugs) return;
    el.xdrugs.innerHTML = model.extraDrugs.map((d, i) => `<button type="button" class="snippet-chip xdrug-chip" data-xdel="${i}" title="แตะเพื่อนำ ${escapeHtml(d)} ออก" aria-label="นำ ${escapeHtml(d)} ออก">${ico("pill")} ${escapeHtml(d)} <span aria-hidden="true">${ico("x")}</span></button>`).join("");
    el.xdrugAdd.textContent = model.extraDrugs.length ? "＋ เพิ่มยาอีก" : "＋ เพิ่มยาอื่น (ปัญหาเดียวกัน)";
    setTimeout(() => afterPointer(refreshRiskSuggest), 0);
  }
  /** ย้ายยาในช่องชื่อยาไปเป็นรายการ แล้วล้างช่องให้พิมพ์ยาตัวถัดไป */
  function addExtraDrug() {
    const d = canonDrugName(el.drug.value);
    if (!d) { toast("พิมพ์ชื่อยาในช่องก่อน แล้วกด “＋ เพิ่มยา” เพื่อพิมพ์ยาตัวถัดไป", "info"); el.drug.focus(); return; }
    if (![...model.extraDrugs].some((x) => x.toLowerCase() === d.toLowerCase())) model.extraDrugs.push(d);
    el.drug.value = "";
    el.drug.dispatchEvent(new Event("input", { bubbles: true }));
    renderExtraDrugs();
    el.drug.focus();
  }
  el.xdrugAdd?.addEventListener("click", addExtraDrug);
  el.xdrugs?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-xdel]");
    if (!b) return;
    model.extraDrugs.splice(Number(b.dataset.xdel), 1);
    renderExtraDrugs();
    el.drug.dispatchEvent(new Event("input", { bubbles: true }));
  });
  /** รายชื่อยาทั้งหมดที่จะบันทึก (ยาที่เพิ่มไว้ + ยาในช่อง) ไม่ซ้ำ */
  function drugList() {
    const all = [...model.extraDrugs, canonDrugName(el.drug.value)].filter(Boolean);
    return all.filter((d, i) => all.findIndex((x) => x.toLowerCase() === d.toLowerCase()) === i);
  }

  /* ---------- renderers ---------- */
  const suggestedSet = () => {
    const s = new Set();
    for (const t of [...model.riskTags, ...model.drpCategories]) (SUGGESTED_INTERVENTIONS[t] ?? []).forEach((v) => s.add(v));
    return s;
  };
  /* แท็กความเสี่ยงที่แนะนำจากข้อมูลที่กรอก (อายุ / CrCl / ชื่อยา) — แสดงเส้นประ "แนะนำ" ไม่เลือกให้เอง */
  function riskSuggest() {
    const out = new Set();
    const age = ptVal("age"), crcl = ptVal("crcl");
    if (age !== null) { if (age >= 60) out.add(RISK.GERI); if (age < 15) out.add(RISK.PEDS); }
    if (crcl !== null && crcl < 60) out.add(RISK.RENAL);
    const names = drugList().join(" ");
    if (names) for (const [k, re] of RISK_DRUG_HINTS) if (re.test(names)) out.add(RISK[k]);
    return out;
  }
  let riskSugKey = "";
  const renderRisk = () => {
    const sug = riskSuggest();
    riskSugKey = [...sug].sort().join("|");
    renderChipGroup(el.risk, RISK_TAGS.map((t) => ({ value: t.value, label: t.value, icon: t.icon })), model.riskTags, { variant: "risk", suggested: sug, onChange: () => { renderInt(); renderTech(); renderDetails(); markRiskExtra(); } });
    markRiskExtra();
  };
  /* แท็กที่ใช้น้อยพับไว้ใต้ "＋ แท็กอื่น" — แท็กที่เลือกอยู่/ระบบแนะนำแสดงเสมอ (ชิปยังอยู่ในหน้า แค่ซ่อน) */
  const RISK_COMMON = new Set(["HAD", "RENAL", "AMS", "NTI", "GERI", "WARFARIN", "ADR", "INSULIN", "DISCHARGE"]);
  let riskAll = false;
  const riskMore = document.createElement("button");
  riskMore.type = "button"; riskMore.className = "chip-more";
  el.risk.after(riskMore);
  function markRiskExtra() {
    const sug = riskSuggest();
    let n = 0;
    el.risk.querySelectorAll(".chip[data-value]").forEach((b) => {
      const t = RISK_TAGS.find((x) => x.value === b.dataset.value);
      const extra = !!t && (focus || !RISK_COMMON.has(t.key)) && !model.riskTags.has(t.value) && !sug.has(t.value);
      b.classList.toggle("is-extra", extra);
      if (extra) n++;
    });
    el.risk.classList.toggle("show-all", riskAll);
    riskMore.hidden = !n;
    riskMore.setAttribute("aria-expanded", String(riskAll));
    riskMore.textContent = riskAll ? "− ซ่อนแท็กที่ใช้น้อย" : `＋ แท็กอื่น (${n})`;
  }
  riskMore.addEventListener("click", () => { riskAll = !riskAll; markRiskExtra(); if (riskAll) el.risk.querySelector(".chip.is-extra")?.focus({ preventScroll: true }); });
  /* SOAP เลือก DRP/การจัดการให้แล้ว → พับข้อที่ไม่ได้เลือก เหลือเฉพาะข้อที่ต้องตรวจทาน (ฟอร์มสั้นลงมากบนมือถือ)
     ข้อที่เลือก/แนะนำแสดงเสมอ · ข้อที่ผู้ใช้เพิ่งเอาออกยังเห็นอยู่ (แตะกลับได้) · ไม่เหลือข้อที่เลือก → กางเอง · ผู้ใช้กางเองแล้วไม่พับซ้ำ */
  const fold = Object.fromEntries([["drp", () => model.drpCategories, "ประเภทปัญหา"], ["int", () => model.interventions, "การจัดการ"]].map(([k, sel, name]) => {
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "chip-more chip-fold"; btn.dataset.fold = k; btn.hidden = true;
    el[k].after(btn);
    return [k, { sel, name, btn, armed: false, open: false, seen: new Set() }];
  }));
  function markFold(k) {
    const f = fold[k];
    const sel = f.sel();
    sel.forEach((v) => f.seen.add(v));
    const can = f.armed && sel.size > 0;
    let n = 0;
    el[k].querySelectorAll(".chip[data-value]").forEach((b) => {
      const hide = can && !f.seen.has(b.dataset.value) && !b.classList.contains("chip-suggested");
      b.classList.toggle("is-extra", hide);
      if (hide) n++;
    });
    el[k].classList.toggle("show-all", f.open);
    f.btn.hidden = !n;
    f.btn.setAttribute("aria-expanded", String(f.open));
    f.btn.textContent = f.open ? `− ย่อ${f.name} เหลือเฉพาะที่เลือก` : `＋ ${f.name}อื่น (${n})`;
  }
  Object.entries(fold).forEach(([k, f]) => {
    f.btn.addEventListener("click", () => {
      f.open = !f.open;
      if (!f.open) f.seen.clear();
      markFold(k);
      if (f.open) el[k].querySelector(".chip.is-extra")?.focus({ preventScroll: true });
    });
    el[k].addEventListener("click", () => requestAnimationFrame(() => markFold(k)));
  });
  const armFold = () => Object.keys(fold).forEach((k) => { fold[k].armed = true; markFold(k); });
  const disarmFold = () => Object.values(fold).forEach((f) => { f.armed = false; f.open = false; f.seen.clear(); });
  /** วาดแท็กใหม่เฉพาะเมื่อชุดที่แนะนำเปลี่ยน (ไม่วาดทุกการพิมพ์) */
  const refreshRiskSuggest = () => { if ([...riskSuggest()].sort().join("|") !== riskSugKey) renderRisk(); };
  const renderDrp = () => { renderChipGroup(el.drp, DRP_CATEGORIES.map((t) => ({ value: t.value })), model.drpCategories, { variant: "drp", onChange: () => { renderInt(); clearInvalid(el.drp); renderDetails(); renderTemplates(); } }); markFold("drp"); renderDetails(); renderTemplates(); };

  /* ---------- แม่แบบข้อความตาม DRP ที่เลือก ---------- */
  function renderTemplates() {
    if (!el.tpl) return;
    const items = DRP_CATEGORIES.filter((d) => model.drpCategories.has(d.value) && DRP_NOTE_TEMPLATES[d.key])
      .flatMap((d) => DRP_NOTE_TEMPLATES[d.key].map((t, i) => ({ key: d.key, i, label: d.short + (DRP_NOTE_TEMPLATES[d.key].length > 1 ? ` (${i + 1})` : "") })));
    el.tpl.hidden = !items.length;
    el.tpl.innerHTML = items.length
      ? `<span class="tpl-label">${ico("note")} แม่แบบตาม DRP:</span>` + items.map((t) => `<button type="button" class="snippet-chip snippet-tpl" data-tpl="${t.key}" data-tpl-i="${t.i}" title="${escapeHtml(DRP_NOTE_TEMPLATES[t.key][t.i])}">＋ ${escapeHtml(t.label)}</button>`).join("")
      : "";
  }
  el.tpl?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tpl]");
    if (!b) return;
    const tpl = DRP_NOTE_TEMPLATES[b.dataset.tpl]?.[Number(b.dataset.tplI)];
    if (!tpl) return;
    const drug = normalizeDrugName(el.drug.value) || "...";
    const text = tpl.replace(/\{drug\}/g, drug);
    const cur = el.note.value.replace(/\s+$/, "");
    if (cur.includes(text)) { el.note.focus(); return; }
    const start = cur ? cur.length + 1 : 0;
    el.note.value = (cur ? `${cur}\n${text}` : text).slice(0, 1500);
    el.note.focus();
    // เลือก "..." แรกในข้อความที่แทรก ให้พิมพ์ทับได้ทันที
    const idx = el.note.value.indexOf("...", start);
    try { idx >= 0 ? el.note.setSelectionRange(idx, idx + 3) : el.note.setSelectionRange(el.note.value.length, el.note.value.length); } catch { /* ignore */ }
    el.note.dispatchEvent(new Event("input", { bubbles: true }));
  });

  /* ---------- แบบฟอร์มรายละเอียดตาม DRP (Naranjo สำหรับ ADR) ---------- */
  let detailsKey = "";
  const detRec = (key) => (model.drpDetails[key] ??= {});
  /* เติมรายละเอียดจากข้อมูลที่กรอกไว้แล้ว (ชื่อยา/ความแรง, CrCl, น้ำหนัก, แล็บ, ยาอื่น, ประวัติแพ้ยา, แท็ก) — เฉพาะบันทึกใหม่
     ช่องที่ผู้ใช้แก้/ล้าง/แตะเองแล้วจะไม่ถูกเติมซ้ำ; เมื่อข้อมูลต้นทางเปลี่ยน ช่องที่ยังเป็นค่าที่เติมให้จะอัปเดตตาม */
  let preAuto = {};            // "KEY.field" → ค่าที่เติมให้ล่าสุด
  let preSeen = {};            // "KEY.field" → ตัวเลือก (chips) ที่เคยเสนอแล้ว
  let soapHas = () => false;   // SOAP เป็นผู้เติมตัวเลือกนี้หรือไม่ (กำหนดในส่วน SOAP)
  const preUser = new Set();   // "KEY.field" ที่ผู้ใช้แก้เอง
  const crclNow = () => { const m = /\b(?:crcl|egfr)\s*[:=]?\s*(\d+(?:\.\d+)?)/i.exec(el.values.value); return ptVal("crcl") ?? (m ? Number(m[1]) : null); };
  /** @returns {[string, object][]} ช่องที่เปลี่ยน [KEY, field] */
  function prefill(keys) {
    if (editingId || !keys.length) return [];
    const drug = canonDrugName(el.drug.value);
    const det = prefillDetails(keys, {
      drug, drugs: [...drugList(), ...parseSmartEntry(el.values.value, { drugs: masterDrugs() }).drugs],
      crcl: crclNow(), weight: ptVal("wt"), values: el.values.value,
      riskKeys: RISK_TAGS.filter((t) => model.riskTags.has(t.value)).map((t) => t.key),
      alerts: currentAlerts, matchDrug: drugMatches,
    });
    const changed = [];
    // ชิปที่เติมจากยา/แล็บเดิมและไม่เข้ากับข้อมูลปัจจุบันแล้ว → เอาออก (ที่ผู้ใช้เลือกเอง หรือ SOAP เขียนไว้ คงไว้)
    const dropChips = (key, f, v) => {
      const ak = `${key}.${f.id}`, seen = preSeen[ak];
      if (!seen || preUser.has(ak)) return;
      const gone = [...seen].filter(([o, mine]) => mine && !v.includes(o) && !soapHas(ak, o)).map(([o]) => o);
      if (!gone.length) return;
      gone.forEach((o) => seen.delete(o));
      const rec = detRec(key);
      rec[f.id] = arr(rec[f.id]).filter((o) => !gone.includes(o)); changed.push([key, f]);
    };
    for (const key of keys) {
      const src = det[key] ?? {};
      for (const f of DRP_DETAIL_FORMS[key].fields) {
        const v = src[f.id];
        const ak = `${key}.${f.id}`;
        if (preUser.has(ak)) continue;
        // ต้นทางไม่รองรับค่านี้แล้ว (เช่น CrCl กลับเป็นปกติ) → ล้างค่าที่เคยเติมให้ ถ้ายังไม่ได้แก้เอง
        if (f.type === "chips") dropChips(key, f, arr(v));
        if (v === undefined) {
          if ((f.type === "text" || f.type === "seg") && isPre(key, f)) { detRec(key)[f.id] = ""; delete preAuto[ak]; changed.push([key, f]); }
          continue;
        }
        const rec = detRec(key);
        if (f.type === "chips") {
          const seen = preSeen[ak] ?? (preSeen[ak] = new Map()); // ตัวเลือก → ระบบเป็นผู้เติมหรือไม่
          const cur = arr(rec[f.id]);
          const add = arr(v).filter((o) => f.options.includes(o) && !seen.has(o) && !cur.includes(o));
          arr(v).forEach((o) => { if (!seen.has(o)) seen.set(o, add.includes(o)); });
          if (add.length) { rec[f.id] = f.options.filter((o) => cur.includes(o) || add.includes(o)); changed.push([key, f]); }
        } else if (f.type === "seg") {
          if (!f.options.includes(v) || rec[f.id] === v || (rec[f.id] && rec[f.id] !== preAuto[ak])) continue;
          rec[f.id] = v; preAuto[ak] = v; changed.push([key, f]);
        } else if (f.type === "text") {
          const val = String(v).slice(0, f.max ?? 200);
          const cur = str(rec[f.id]).trim();
          if (!val || cur === val || (cur && cur !== preAuto[ak])) continue;
          rec[f.id] = val; preAuto[ak] = val; changed.push([key, f]);
        }
      }
    }
    return changed;
  }
  const isPre = (key, f) => { const ak = `${key}.${f.id}`; return !preUser.has(ak) && preAuto[ak] !== undefined && str(model.drpDetails[key]?.[f.id]) === preAuto[ak]; };
  const PRE_TITLE = "เติมจากข้อมูลที่กรอกไว้ (ยา/ความแรง, CrCl, แล็บ, ยาอื่น, ประวัติแพ้ยา) — แก้ได้";
  /* ปัญหาที่พบบ่อยของ DRP นี้ — แตะครั้งเดียวเติมรายละเอียด + การจัดการ + หมายเหตุ */
  const usedCases = new Set();
  function casesHtml(key) {
    const list = DRP_COMMON_CASES[key];
    if (!list?.length) return "";
    return `<div class="det-cases" role="group" aria-label="ปัญหาที่พบบ่อย"><span class="det-cases-lab">${ico("bolt")} ปัญหาที่พบบ่อย:</span>${list.map((c, i) =>
      `<button type="button" class="snippet-chip det-case" data-case="${key}" data-case-i="${i}" aria-pressed="${usedCases.has(`${key}:${i}`)}">${escapeHtml(c.label)}</button>`).join("")}</div>`;
  }
  function applyCase(key, i) {
    const c = DRP_COMMON_CASES[key]?.[i];
    if (!c) return;
    const rec = detRec(key);
    for (const f of DRP_DETAIL_FORMS[key].fields) {
      const v = c.det[f.id];
      if (v === undefined) continue;
      const ak = `${key}.${f.id}`;
      if (f.type === "chips") rec[f.id] = f.options.filter((o) => arr(rec[f.id]).includes(o) || arr(v).includes(o));
      else if (f.type === "seg") { if (!rec[f.id] || isPre(key, f)) rec[f.id] = v; }
      else if (!str(rec[f.id]).trim() || isPre(key, f)) rec[f.id] = String(v);
      preUser.add(ak);
    }
    let addInt = false;
    for (const k of c.ints) if (INT[k] && !model.interventions.has(INT[k])) { model.interventions.add(INT[k]); addInt = true; }
    if (addInt) { renderInt(); clearInvalid(el.int); }
    if (c.note && !el.note.value.trim()) {
      el.note.value = c.note.replace(/\{drug\}/g, normalizeDrugName(el.drug.value) || "...");
      el.note.dispatchEvent(new Event("input", { bubbles: true }));
    }
    usedCases.add(`${key}:${i}`);
    renderDetails(true);
    el.drpDet.querySelector(`[data-case="${key}"][data-case-i="${i}"]`)?.focus({ preventScroll: true });
    toast(`เติม “${c.label}” แล้ว — ตรวจ/แก้ช่อง “...” ให้ครบ`, "success", { duration: 2500 });
  }
  /* ค่าที่ฉันใช้บ่อยกับยานี้ (ขนาดยา/ข้อเสนอแนะ) — แตะเพื่อใส่ */
  function memoHtml(key, f) {
    const cur = str(model.drpDetails[key]?.[f.id]).trim();
    const list = detailSuggestions(canonDrugName(el.drug.value), key, f.id).filter((v) => v !== cur);
    // ขนาดตามตารางไต (ขนาดยาสูงเกิน → ขนาดที่แนะนำ): แสดงให้แตะใช้ — ระบบไม่เติมขนาดยาให้เอง
    const crcl = crclNow();
    const renal = key === "OVERDOSE" && f.id === "recommended" && crcl !== null && crcl < 60
      ? renalDoseFor([canonDrugName(el.drug.value)], crcl).map((x) => x.text).filter((v) => v !== cur && !list.includes(v)) : [];
    const chip = (v) => `<button type="button" class="snippet-chip" data-memo-v="${escapeHtml(v)}">${escapeHtml(v)}</button>`;
    return [
      renal.length ? `<span class="det-memo-lab">${ico("kidney")} ตามตารางไต (CrCl ${escapeHtml(String(crcl))}):</span>${renal.map(chip).join("")}` : "",
      list.length ? `<span class="det-memo-lab">${ico("history")} ที่เคยใช้:</span>${list.map(chip).join("")}` : "",
    ].join("");
  }
  function refreshMemo() {
    el.drpDet.querySelectorAll("[data-memo]").forEach((box) => {
      const [key, fid] = box.dataset.memo.split(".");
      const f = DRP_DETAIL_FORMS[key]?.fields.find((x) => x.id === fid);
      const html = f ? memoHtml(key, f) : "";
      if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
    });
  }
  /** อัปเดตช่องที่เปลี่ยนโดยไม่วาดใหม่ทั้งแบบฟอร์ม (ไม่ทำให้ช่องที่กำลังพิมพ์เสียโฟกัส) */
  function patchDetails(changed) {
    for (const [key, f] of changed) {
      const rec = model.drpDetails[key] ?? {};
      if (f.type === "text") {
        const inp = el.drpDet.querySelector(`input[data-dk="${key}"][data-df="${f.id}"]`);
        if (inp && inp !== document.activeElement) { inp.value = rec[f.id] ?? ""; inp.classList.toggle("is-prefill", isPre(key, f)); if (isPre(key, f)) inp.title = PRE_TITLE; }
      } else {
        const sel = f.type === "seg" ? [rec[f.id]] : arr(rec[f.id]);
        $$(`[data-dk="${key}"][data-df="${f.id}"][data-opt]`, el.drpDet).forEach((b) => b.setAttribute("aria-pressed", String(sel.includes(b.dataset.opt))));
      }
    }
  }
  const naranjoPartial = (ans) => { const n = naranjoScore(ans).answered; return n > 0 && n < NARANJO_QUESTIONS.length; };
  function naranjoSummaryHtml(rec) {
    const { score, answered } = naranjoScore(rec.naranjo);
    if (!answered) return `<span class="text-slate-500">ยังไม่ได้ประเมิน — ตอบคำถามด้านล่าง (ข้อที่ไม่ทราบ = 0 คะแนน)</span>`;
    const lv = naranjoLevel(score);
    return `<span class="naranjo-score tone-${lv.tone}"><b class="tabular-nums">${score}</b> คะแนน</span><b>${escapeHtml(lv.th)}</b> <span class="text-slate-500">(${lv.en}) • ตอบแล้ว ${answered}/10${answered < NARANJO_QUESTIONS.length ? " — ครบ 10 ข้อจึงใส่คะแนนใน SOAP/HOSxP" : ""}</span>`;
  }
  function fieldHtml(key, f) {
    const rec = model.drpDetails[key] ?? {};
    const id = `${p}-d-${key}-${f.id}`;
    if (f.type === "number") {
      return `<div><label class="field-label" for="${id}">${escapeHtml(f.label)}${f.unit ? ` <span class="font-normal text-slate-500">(${escapeHtml(f.unit)})</span>` : ""}</label>
        <input id="${id}" type="text" inputmode="numeric" class="field tabular-nums" data-dk="${key}" data-df="${f.id}" maxlength="3" autocomplete="off" value="${escapeHtml(rec[f.id] ?? "")}" /></div>`;
    }
    if (f.type === "text") {
      return `<div><label class="field-label" for="${id}">${escapeHtml(f.label)}</label>
        <input id="${id}" type="text" class="field${isPre(key, f) ? " is-prefill" : ""}"${isPre(key, f) ? ` title="${PRE_TITLE}"` : ""} data-dk="${key}" data-df="${f.id}" maxlength="${f.max ?? 200}" placeholder="${escapeHtml(f.placeholder ?? "")}" ${f.drugList ? `list="${p}-drug-list"` : ""} autocomplete="off" value="${escapeHtml(rec[f.id] ?? "")}" />${MEMO_FIELDS.includes(`${key}.${f.id}`) ? `<div class="det-memo" data-memo="${key}.${f.id}">${memoHtml(key, f)}</div>` : ""}</div>`;
    }
    if (f.type === "seg" || f.type === "chips") {
      const sel = f.type === "seg" ? [rec[f.id]] : arr(rec[f.id]);
      return `<div><span class="field-label">${escapeHtml(f.label)} <span class="font-normal text-slate-400">${f.type === "chips" ? "(เลือกได้หลายข้อ)" : "(แตะซ้ำเพื่อยกเลิก)"}</span></span>
        <div class="flex flex-wrap gap-1.5" role="group" aria-label="${escapeHtml(f.label)}">${f.options.map((o) => `<button type="button" class="chip chip-sm" data-dk="${key}" data-df="${f.id}" data-dt="${f.type}" data-opt="${escapeHtml(o)}" aria-pressed="${sel.includes(o)}">${escapeHtml(o)}</button>`).join("")}</div></div>`;
    }
    if (f.type === "adr") return `<div data-adr-card="${key}" data-dk="${key}" data-df="${f.id}" tabindex="-1">${adrCardHtml(rec)}</div>`;
    if (f.type === "naranjo") {
      const ans = arr(rec.naranjo);
      return `<details class="naranjo"${focus === "adr" && key === "ADR" && !naranjoScore(ans).answered ? "" : " open"}>
        <summary><span class="font-bold">${ico("calc")} ${escapeHtml(f.label)}</span><span class="naranjo-sum" data-naranjo-sum="${key}">${naranjoSummaryHtml(rec)}</span></summary>
        <ol class="naranjo-list">${NARANJO_QUESTIONS.map((item, i) => `
          <li class="naranjo-row"><span class="naranjo-q"><b class="tabular-nums">${i + 1}.</b> ${escapeHtml(item.q)}</span>
            <span class="seg naranjo-seg" role="group" aria-label="ข้อ ${i + 1}">${NARANJO_ANSWERS.map((a, j) => `<button type="button" class="seg-btn" data-dk="${key}" data-nq="${i}" data-na="${a.value}" aria-pressed="${ans[i] === a.value}">${a.label} <small class="tabular-nums">${item.s[j] > 0 ? "+" : ""}${item.s[j]}</small></button>`).join("")}</span></li>`).join("")}
        </ol>
        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-slate-500">
          <span>≥9 ใช่แน่นอน • 5–8 น่าจะใช่ • 1–4 อาจจะใช่ • ≤0 ไม่น่าใช่</span>
          <span class="flex flex-wrap gap-1.5"><button type="button" class="snippet-chip" data-naranjo-rest="${key}" title="ตอบ “ไม่ทราบ” (0 คะแนน) ให้ข้อที่ยังไม่ได้ตอบทั้งหมด"${naranjoPartial(ans) ? "" : " hidden"}>${ico("tick")} ข้อที่เหลือ = ไม่ทราบ</button>
          <button type="button" class="snippet-chip" data-naranjo-clear="${key}">${ico("undo")} ล้างคำตอบ</button></span>
        </div>
      </details>`;
    }
    return "";
  }
  /* ---------- แบบประเมินแพ้ยา + ไทม์ไลน์ ---------- */
  function adrCardHtml(rec) {
    const a = cleanAssess(rec.assess);
    if (!a) return `<div class="adr-card"><div class="adr-card-head"><p><b>${ico("allergy")} แบบประเมินแพ้ยา</b><br>เติมจาก SOAP ให้ · วาดไทม์ไลน์การได้รับยา · ตอบ Naranjo และ WHO-UMC พร้อมเหตุผล</p>
      <button type="button" class="btn btn-primary btn-sm" data-adr-open>เปิดแบบประเมิน</button></div></div>`;
    const w = whoUmc(a, rec.naranjo), drug = el.drug.value.trim();
    const other = drug && !arr(a.drugs).some((d) => d.suspect && (sameDrug(d.name, drug) || drugMatches(drug, d.name)));
    return `<div class="adr-card is-done"><div class="adr-card-head"><p><b>${ico("allergy")} แบบประเมินแพ้ยา</b> · WHO-UMC <b>${escapeHtml(w.en)}</b> (${escapeHtml(w.th)})</p>
      <span class="flex flex-wrap gap-1.5"><button type="button" class="btn btn-ghost btn-sm" data-adr-open>แก้ไข / พิมพ์</button><button type="button" class="btn btn-ghost btn-sm" data-adr-clear>ลบแบบประเมิน</button></span></div>
      ${other ? `<p class="adr-card-warn">${ico("alert")} ยาในฟอร์ม (${escapeHtml(drug)}) ไม่อยู่ในรายการยาที่สงสัยของแบบประเมินนี้ — เปิดเพื่อตรวจ หรือลบแล้วประเมินใหม่</p>` : ""}
      ${timelineHtml(a, el.date.value)}</div>`;
  }
  function refreshAdrCard() {
    const box = el.drpDet.querySelector("[data-adr-card]");
    if (!box) return;
    const html = adrCardHtml(model.drpDetails.ADR ?? {});
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  }
  /** ค่าที่อ่านได้จาก SOAP / ฟอร์ม / บันทึกเดิมของ AN นี้ → เติมแบบประเมิน */
  function adrAuto() {
    const rec = model.drpDetails.ADR ?? {}, date = el.date.value || getTodayLocalDateString(), an = el.an.value.trim();
    const v = (n) => str(el.soap?.[n]?.value);
    const soap = { S: v("subjective"), O: v("objective"), A: v("assessment"), P: v("plan") };
    if (!Object.values(soap).some((x) => x.trim())) soap.S = el.note.value;
    const auto = assessFromSoap(soap, { date, suspects: drugList(), mentions: (t) => drugMentions(t, masterDrugs()), reaction: str(rec.reaction).trim() });
    if (auto.events[0] && rec.seriousness) auto.events[0].sev = rec.seriousness;
    const known = !editingId && lookedUpAn === an ? currentAnLogs : [];
    if (!auto.hx && currentAlerts.length) auto.hx = currentAlerts.map((x) => `${x.drug}${x.reaction ? ` (${x.reaction})` : ""}`).join(", ").slice(0, 200);
    const labs = [], take = (text, d) => {
      const eos = /\beos\w*\s*[:=]?\s*(\d[\d,.]*\s*%?)/i.exec(str(text));
      if (eos) labs.push({ name: "Eosinophil", value: eos[1].trim(), date: d });
      for (const s of labsOf(text)) { const m = /^(\S+)\s+(.+)$/.exec(s); if (m && /^(?:alt|ast|s?cr|egfr|wbc|plt|platelet)$/i.test(m[1])) labs.push({ name: m[1], value: m[2], date: d }); }
    };
    [...known].sort((x, y) => str(x.serviceDate).localeCompare(str(y.serviceDate))).forEach((l) => take(l.clinicalValues, l.serviceDate));
    take(el.values.value, date);
    auto.labs = labs.filter((l, i) => labs.findIndex((x) => x.name.toLowerCase() === l.name.toLowerCase() && x.value === l.value && x.date === l.date) === i).slice(-12);
    return auto;
  }
  /** ข้อมูลหัวกระดาษของแบบฟอร์มพิมพ์ — ยังไม่บันทึกจึงไม่มีเลขที่เอกสาร */
  const paperPt = () => ({ an: el.an.value.trim(), ward: el.ward.value, age: ptVal("age"), wt: ptVal("wt"), crcl: ptVal("crcl"), date: el.date.value || getTodayLocalDateString(), demo: isDemo() });
  let adrOpening = false;
  async function openAdr() {
    if (adrOpening) return;
    adrOpening = true;
    try {
      flushSoap();
      const { openAdrForm } = await import("./adr-form.js");
      const rec = detRec("ADR"), an = el.an.value.trim();
      openAdrForm({
        saved: rec.assess, auto: adrAuto(), naranjo: arr(rec.naranjo), date: el.date.value || getTodayLocalDateString(), an, reviewer: str(getActivePharmacist?.() ?? ""), listId: `${p}-drug-list`,
        extra: { actions: rec.actions, alternative: rec.alternative, outcome: rec.adrOutcome }, pt: paperPt(),
        onApply: (r) => {
          const now = detRec("ADR"), own = (k) => preUser.add(`ADR.${k}`);
          now.assess = r.assess;
          now.naranjo = r.naranjo;
          for (const k of ["reaction", "onset", "seriousness"]) if (r[k]) { now[k] = r[k]; own(k); }
          for (const [k, v] of [["actions", r.extra.actions], ["alternative", r.extra.alternative], ["adrOutcome", r.extra.outcome]]) {
            if (JSON.stringify(v?.length ? v : "") === JSON.stringify(now[k]?.length ? now[k] : "")) continue;
            if (v?.length) now[k] = v; else delete now[k];
            own(k);
          }
          if (r.stopped && !arr(now.actions).includes("หยุดยาที่สงสัย")) { now.actions = ["หยุดยาที่สงสัย", ...arr(now.actions)]; own("actions"); }
          if (r.better && !now.adrOutcome) { now.adrOutcome = "ดีขึ้น"; own("adrOutcome"); }
          addInts(["NARANJO"]);
          renderDetails(true);
          scheduleAssist();
          el.drpDet.querySelector("[data-adr-open]")?.focus({ preventScroll: true });
          toast("ใส่ผลประเมินในฟอร์มแล้ว — กดบันทึกเพื่อเก็บลงประวัติ", "success");
        },
      });
    } catch (err) { console.error(err); toast("เปิดแบบประเมินไม่สำเร็จ — ตรวจอินเทอร์เน็ตแล้วลองใหม่", "error"); } finally { adrOpening = false; }
  }
  /** วาดใหม่เฉพาะเมื่อชุด DRP ที่เลือกเปลี่ยน (ไม่ให้ช่องที่กำลังพิมพ์เสียโฟกัส) */
  const adrFirst = (key) => focus === "adr" && key === "ADR"; // งาน "ประเมินแพ้ยา" → ปุ่มเปิดแบบประเมินอยู่บนสุด
  function renderDetails(force = false) {
    const keys = [...DRP_CATEGORIES.filter((d) => model.drpCategories.has(d.value) && DRP_DETAIL_FORMS[d.key]).map((d) => d.key), ...activeActivities()];
    const sig = keys.join(",");
    const changed = prefill(keys);
    if (!force && sig === detailsKey) { if (changed.length) patchDetails(changed); refreshMemo(); refreshSimilar(); refreshAdrCard(); return; }
    const before = new Set(String(detailsKey || "").split(","));
    detailsKey = sig;
    el.drpDet.innerHTML = keys.map((key) => {
      const form = DRP_DETAIL_FORMS[key];
      return `<div class="drp-detail${form.activity ? " is-activity" : ""}${before.has(key) ? "" : " is-new"}" data-detail="${key}">
        <p class="drp-detail-title">${ico("note")} ${escapeHtml(form.title)} <span class="font-normal text-slate-400">(ไม่บังคับ)</span></p>
        ${adrFirst(key) ? `<div class="mb-3">${fieldHtml(key, form.fields.find((f) => f.type === "adr"))}</div>` : ""}
        ${DRP_WIZARD[key] ? `<div class="det-wiz-row"><button type="button" class="snippet-chip det-wiz" data-wiz="${key}">${ico("compass")} ถามทีละขั้น</button><span class="det-wiz-hint">ตอบ 2–4 ข้อ ระบบเติมรายละเอียด การจัดการ และรายละเอียดสั้น ๆ ให้</span></div>` : ""}
        ${casesHtml(key)}
        <div class="det-refs">${DRP[key] ? `<div class="det-similar-box" data-similar="${key}"></div>` : ""}
        ${DRP_GUIDES[key] ? guideHtml("แนวทางการประเมิน", { def: DRP_GUIDES[key].def, sections: [{ head: "ประเมินอย่างไร", items: DRP_GUIDES[key].check }, { head: "ควรบันทึก", items: [DRP_GUIDES[key].record].filter(Boolean) }] }) : ""}</div>
        <div class="grid gap-3 sm:grid-cols-2">${form.fields.filter((f) => !(adrFirst(key) && f.type === "adr")).map((f) => `<div class="${f.type === "text" || f.type === "number" ? "" : "sm:col-span-2"}">${fieldHtml(key, f)}</div>`).join("")}</div>
      </div>`;
    }).join("");
    refreshSimilar();
  }
  /* เคสคล้ายกันของทีม (ยาเดียวกัน + DRP เดียวกัน) — ดูเป็นตัวอย่าง แตะ “ใช้การจัดการนี้” เติมเฉพาะการจัดการและตัวเลือก (ไม่คัดลอกขนาดยา) */
  const detSummary = (rec) => Object.entries(rec ?? {}).filter(([k, v]) => k !== "naranjo" && k !== "assess" && (Array.isArray(v) ? v.length : str(v).trim()))
    .map(([, v]) => (Array.isArray(v) ? v.join(", ") : str(v))).join(" · ").slice(0, 160);
  function similarHtml(key) {
    const drug = canonDrugName(el.drug.value);
    const list = !editingId && drug ? similarCases(state.logs, { drug, drp: DRP[key], excludeId: editingId, match: drugMatches }) : [];
    if (!list.length) return "";
    const short = (v) => INTERVENTIONS.find((t) => t.value === v)?.short ?? v;
    return `<details class="det-similar"><summary>${ico("users")} เคสคล้ายกันของทีม (${list.length}) <span class="font-normal text-slate-400">— ยาเดียวกัน ปัญหาเดียวกัน</span></summary>
      <ul class="det-similar-list">${list.map((l) => {
        const co = CLINICAL_OUTCOMES.find((o) => o.value === l.clinicalOutcome);
        const sum = detSummary(l.drpDetails?.[key]);
        return `<li><p class="sim-meta">${escapeHtml(formatServiceDate(l.serviceDate))}${l.ward ? ` · ${escapeHtml(l.ward)}` : ""} · ${escapeHtml(outcomeMeta(l.outcomeStatus).short)}${co ? ` · ${emo(co.icon)} ${escapeHtml(co.short)}` : ""}</p>
          <p class="sim-int">${arr(l.interventions).map((v) => `<span class="sim-tag">${escapeHtml(short(v))}</span>`).join("")}</p>
          ${sum ? `<p class="sim-det">${escapeHtml(sum)}</p>` : ""}
          ${l.clinicalNote ? `<p class="sim-note">${escapeHtml(str(l.clinicalNote).slice(0, 160))}</p>` : ""}
          <button type="button" class="snippet-chip" data-sim-use="${key}" data-sim-id="${escapeHtml(l.id)}">↳ ใช้การจัดการนี้</button></li>`;
      }).join("")}</ul></details>`;
  }
  function refreshSimilar() {
    el.drpDet.querySelectorAll("[data-similar]").forEach((box) => {
      const html = similarHtml(box.dataset.similar);
      if (box.dataset.html === html) return;
      const open = box.querySelector("details")?.open;
      box.innerHTML = html; box.dataset.html = html;
      if (open) { const d = box.querySelector("details"); if (d) d.open = true; }
    });
  }
  /** รวมค่าตัวเลือก (chips = เพิ่ม, seg = เติมเมื่อยังว่าง/เป็นค่าที่ระบบเติม) ลงแบบฟอร์มรายละเอียด */
  function mergeDetail(key, det) {
    const rec = detRec(key);
    for (const f of DRP_DETAIL_FORMS[key]?.fields ?? []) {
      const v = det?.[f.id];
      if (v === undefined || v === null || v === "") continue;
      if (f.type === "chips") { const add = arr(v).filter((o) => f.options.includes(o)); if (!add.length) continue; rec[f.id] = f.options.filter((o) => arr(rec[f.id]).includes(o) || add.includes(o)); }
      else if (f.type === "seg") { if (!f.options.includes(v) || (rec[f.id] && !isPre(key, f))) continue; rec[f.id] = v; }
      else continue;
      preUser.add(`${key}.${f.id}`);
    }
  }
  function addInts(keysOrValues) {
    let added = false;
    for (const x of keysOrValues) {
      const v = INT[x] ?? (INTERVENTIONS.some((t) => t.value === x) ? x : "");
      if (v && !model.interventions.has(v)) { model.interventions.add(v); added = true; }
    }
    if (added) { renderInt(); clearInvalid(el.int); }
  }
  function applySimilar(key, id) {
    const l = state.logs.find((x) => x.id === id);
    if (!l) return;
    mergeDetail(key, l.drpDetails?.[key]);
    addInts(arr(l.interventions));
    renderDetails(true);
    scheduleAssist();
    toast("เติมการจัดการและตัวเลือกตามเคสของทีมแล้ว — ขนาดยา/ค่าของผู้ป่วยต้องกรอกเอง", "success", { duration: 2800 });
  }
  /* ---------- ตัวช่วยถามทีละขั้น (แผนผังคำถามต่อ DRP) ---------- */
  function openWizard(key) {
    const w = DRP_WIZARD[key];
    if (!w) return;
    const n = w.steps.length;
    const ans = w.steps.map(() => []);
    let i = 0;
    const drugTxt = () => normalizeDrugName(el.drug.value) || "...";
    const chosen = () => w.steps.flatMap((st, si) => ans[si].map((j) => st.opts[j]));
    const noteOf = () => [w.lead, ...chosen().map((o) => o.say).filter(Boolean)].filter(Boolean).join(" ").replace(/\{drug\}/g, drugTxt()).trim();
    const m = openModal({
      title: `🧭 ${DRP_DETAIL_FORMS[key].title}`,
      subtitle: "ตอบทีละข้อ (ข้ามได้) — ระบบเติมรายละเอียด การจัดการ และรายละเอียดสั้น ๆ ให้ ตรวจ/แก้ได้ก่อนบันทึก",
      body: `<div class="wiz" aria-live="polite"></div>`,
      footer: `<button type="button" class="btn btn-ghost" data-wiz-back>← ย้อนกลับ</button><button type="button" class="btn btn-ghost" data-wiz-skip>ข้าม</button><button type="button" class="btn btn-primary" data-wiz-next>ถัดไป →</button>`,
    });
    const box = m.body.querySelector(".wiz");
    const back = m.footer.querySelector("[data-wiz-back]"), skip = m.footer.querySelector("[data-wiz-skip]"), next = m.footer.querySelector("[data-wiz-next]");
    const draw = () => {
      back.disabled = i === 0;
      skip.hidden = i >= n;
      if (i >= n) {
        const c = chosen();
        const ints = [...new Set(c.flatMap((o) => o.ints ?? []))].map((k) => INTERVENTIONS.find((t) => t.key === k)?.short).filter(Boolean);
        box.innerHTML = `<p class="wiz-step">สรุป</p>
          ${c.length ? `<ul class="wiz-sum">${w.steps.map((st, si) => ans[si].length ? `<li><b>${escapeHtml(st.q)}:</b> ${ans[si].map((j) => escapeHtml(st.opts[j].label)).join(", ")}</li>` : "").join("")}</ul>` : `<p class="text-sm text-slate-500">ยังไม่ได้เลือกคำตอบ</p>`}
          ${ints.length ? `<p class="wiz-ints"><b>การจัดการ:</b> ${ints.map((x) => `<span class="sim-tag">${escapeHtml(x)}</span>`).join("")}</p>` : ""}
          <p class="wiz-note"><b>รายละเอียดสั้น ๆ:</b> ${escapeHtml(noteOf() || "-")}</p>
          <p class="text-xs text-slate-500">ช่อง “...” ให้กรอกค่าจริงหลังเติม (ระบบไม่เติมขนาดยาให้)</p>`;
        next.textContent = "✓ เติมลงฟอร์ม";
        next.disabled = !c.length;
        return;
      }
      const st = w.steps[i];
      box.innerHTML = `<p class="wiz-step">ข้อ ${i + 1}/${n}${st.multi ? " · เลือกได้หลายข้อ" : ""}</p>
        <p class="wiz-q">${escapeHtml(st.q)}</p>
        <div class="wiz-opts" role="group" aria-label="${escapeHtml(st.q)}">${st.opts.map((o, j) => `<button type="button" class="chip wiz-opt" data-wiz-o="${j}" aria-pressed="${ans[i].includes(j)}">${escapeHtml(o.label)}</button>`).join("")}</div>`;
      next.textContent = i === n - 1 ? "ดูสรุป →" : "ถัดไป →";
      next.disabled = false;
      box.querySelector("[aria-pressed=true], .wiz-opt")?.focus({ preventScroll: true });
    };
    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-wiz-o]");
      if (!b || i >= n) return;
      const j = Number(b.dataset.wizO);
      if (w.steps[i].multi) { ans[i] = ans[i].includes(j) ? ans[i].filter((x) => x !== j) : [...ans[i], j]; b.setAttribute("aria-pressed", String(ans[i].includes(j))); return; }
      ans[i] = ans[i][0] === j ? [] : [j];
      if (ans[i].length) { i++; draw(); } else b.setAttribute("aria-pressed", "false");
    });
    back.addEventListener("click", () => { if (i > 0) { i--; draw(); } });
    skip.addEventListener("click", () => { ans[i] = []; i++; draw(); });
    next.addEventListener("click", () => {
      if (i < n) { i++; draw(); return; }
      const c = chosen();
      if (!c.length) return;
      const det = {};
      for (const o of c) for (const [k, v] of Object.entries(o.det ?? {})) det[k] = Array.isArray(v) ? [...arr(det[k]), ...v] : v;
      mergeDetail(key, det);
      addInts(c.flatMap((o) => o.ints ?? []));
      const note = noteOf();
      const cur = el.note.value.replace(/\s+$/, "");
      if (note && !cur.includes(note)) {
        el.note.value = (cur ? `${cur}\n${note}` : note).slice(0, 1500);
        el.note.dispatchEvent(new Event("input", { bubbles: true }));
      }
      m.close("done");
      renderDetails(true);
      scheduleAssist();
      toast("เติมจากคำตอบแล้ว — ตรวจ/แก้ช่อง “...” ให้ครบ", "success", { duration: 2500 });
    });
    draw();
  }
  function updateNaranjoSummary(key) {
    const box = el.drpDet.querySelector(`[data-naranjo-sum="${key}"]`);
    if (box) box.innerHTML = naranjoSummaryHtml(model.drpDetails[key] ?? {});
    const rest = el.drpDet.querySelector(`[data-naranjo-rest="${key}"]`);
    if (rest) rest.hidden = !naranjoPartial(model.drpDetails[key]?.naranjo);
    refreshAdrCard();
  }
  el.drpDet.addEventListener("input", (e) => {
    const t = e.target.closest("input[data-dk]");
    if (!t) return;
    detRec(t.dataset.dk)[t.dataset.df] = t.value;
    const ak = `${t.dataset.dk}.${t.dataset.df}`;
    if (preAuto[ak] !== undefined && t.value !== preAuto[ak]) { preUser.add(ak); t.classList.remove("is-prefill"); t.removeAttribute("title"); }
  });
  el.drpDet.addEventListener("click", async (e) => {
    if (e.target.closest("[data-adr-open]")) { openAdr(); return; }
    if (e.target.closest("[data-adr-clear]")) {
      if (!(await confirmDialog({ title: "ลบแบบประเมินแพ้ยา?", message: "ไทม์ไลน์และข้อมูลในแบบประเมินจะถูกลบออกจากฟอร์มนี้ (คำตอบ Naranjo และช่องอื่นยังอยู่)", confirmText: "ลบแบบประเมิน", danger: true }))) return;
      delete detRec("ADR").assess; refreshAdrCard(); return;
    }
    const clr = e.target.closest("[data-naranjo-clear]");
    if (clr) {
      const key = clr.dataset.naranjoClear;
      detRec(key).naranjo = [];
      $$(`[data-dk="${key}"][data-nq]`, el.drpDet).forEach((b) => b.setAttribute("aria-pressed", "false"));
      updateNaranjoSummary(key);
      return;
    }
    // ข้อที่ผู้ประเมินตอบเองคงเดิม — เติม "ไม่ทราบ" (0 คะแนน) เฉพาะข้อที่ยังว่าง เมื่อผู้ใช้กดเท่านั้น
    const rst = e.target.closest("[data-naranjo-rest]");
    if (rst) {
      const key = rst.dataset.naranjoRest, rec = detRec(key);
      rec.naranjo = Array.from({ length: NARANJO_QUESTIONS.length }, (_, i) => arr(rec.naranjo)[i] || "U");
      $$(`[data-dk="${key}"][data-nq]`, el.drpDet).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.na === rec.naranjo[Number(b.dataset.nq)])));
      updateNaranjoSummary(key);
      scheduleAssist();
      el.drpDet.querySelector(`[data-naranjo-clear="${key}"]`)?.focus({ preventScroll: true });
      const { score } = naranjoScore(rec.naranjo);
      toast(`Naranjo ครบ 10 ข้อ = ${score} คะแนน (${naranjoLevel(score).th})`, "success");
      return;
    }
    const nb = e.target.closest("[data-nq]");
    if (nb) {
      const rec = detRec(nb.dataset.dk);
      const ans = Array.from({ length: NARANJO_QUESTIONS.length }, (_, i) => arr(rec.naranjo)[i] ?? "");
      const i = Number(nb.dataset.nq);
      ans[i] = ans[i] === nb.dataset.na ? "" : nb.dataset.na;
      rec.naranjo = ans;
      $$(`[data-dk="${nb.dataset.dk}"][data-nq="${i}"]`, el.drpDet).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.na === ans[i])));
      updateNaranjoSummary(nb.dataset.dk);
      // ประเมิน Naranjo แล้ว → เลือกการจัดการ "ประเมิน ADR" ให้อัตโนมัติ
      if (naranjoScore(ans).answered && !model.interventions.has(INT.NARANJO)) { model.interventions.add(INT.NARANJO); renderInt(); clearInvalid(el.int); }
      return;
    }
    const cb = e.target.closest("[data-case]");
    if (cb) { applyCase(cb.dataset.case, Number(cb.dataset.caseI)); return; }
    const wz = e.target.closest("[data-wiz]");
    if (wz) { openWizard(wz.dataset.wiz); return; }
    const su = e.target.closest("[data-sim-use]");
    if (su) { applySimilar(su.dataset.simUse, su.dataset.simId); return; }
    const mv = e.target.closest("[data-memo-v]");
    if (mv) {
      const [key, fid] = mv.closest("[data-memo]").dataset.memo.split(".");
      const inp = el.drpDet.querySelector(`input[data-dk="${key}"][data-df="${fid}"]`);
      if (inp) { inp.value = mv.dataset.memoV; inp.dispatchEvent(new Event("input", { bubbles: true })); preUser.add(`${key}.${fid}`); inp.classList.remove("is-prefill"); }
      refreshMemo();
      return;
    }
    const b = e.target.closest("[data-opt]");
    if (!b) return;
    preUser.add(`${b.dataset.dk}.${b.dataset.df}`);
    const rec = detRec(b.dataset.dk);
    const f = b.dataset.df, o = b.dataset.opt;
    if (b.dataset.dt === "seg") {
      rec[f] = rec[f] === o ? "" : o;
      $$(`[data-dk="${b.dataset.dk}"][data-df="${f}"]`, el.drpDet).forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.opt === rec[f])));
    } else {
      const set = new Set(arr(rec[f]));
      set.has(o) ? set.delete(o) : set.add(o);
      rec[f] = [...set];
      b.setAttribute("aria-pressed", String(set.has(o)));
    }
  });
  /* ---------- เช็กลิสต์ประเมินเทคนิคการใช้ยาเทคนิคพิเศษ ---------- */
  const TECH_BY_KEY = Object.fromEntries(TECH_DEVICES.map((d) => [d.key, d]));
  const techStash = {};      // ผลของอุปกรณ์ที่ถูกเอาออก (เลือกกลับแล้วได้ค่าเดิม)
  let techAutoDrp = false;   // เพิ่ม DRP Adherence อัตโนมัติไปแล้วในรอบนี้ (ไม่เพิ่มซ้ำถ้าผู้ใช้เอาออกเอง)
  const techRec = (key) => model.techChecks.find((c) => c.device === key);
  const techVisible = () => model.riskTags.has(RISK.TECH) || model.techChecks.length > 0;
  function techSummaryHtml(c) {
    const dev = TECH_BY_KEY[c.device];
    const n = dev.steps.length;
    const ring = (label, list, tone) => {
      const s = techScore(list, n);
      const pct = s.assessed ? Math.round((s.correct / n) * 100) : 0;
      return `<span class="tech-ring tone-${tone}${s.assessed ? "" : " is-empty"}" style="--pct:${pct}"><b class="tabular-nums">${s.assessed ? s.correct : "–"}</b><small>/${n}</small></span>
        <span class="tech-ring-label">${label}${s.assessed && s.assessed < n ? `<small>ประเมิน ${s.assessed} ข้อ</small>` : s.assessed && s.correct === n ? "<small>ถูกทุกข้อ</small>" : ""}</span>`;
    };
    return `${ring("ก่อนสอน", c.pre, "pre")}<span class="tech-arrow" aria-hidden="true">→</span>${ring("หลังสอน", c.post, "post")}`;
  }
  const tgLabel = (phase, v) => (v === "Y" ? "✓" : v === "N" ? "✗" : phase === "pre" ? "ก่อน" : "หลัง");
  function techVerdictHtml(c) {
    const v = techVerdict(c), n = (l) => `ข้อ ${l.join(", ")}`;
    if (v.k === "none") return '<span class="tv">แตะข้อความของขั้นที่ทำผิด แล้วกด “ที่เหลือถูก”</span>';
    return `<b class="tv is-${v.k}">${escapeHtml(v.label)}</b>${v.crit.length ? ` <span>★ ${n(v.crit)}</span>` : ""}${v.other.length ? ` <span>${n(v.other)}</span>` : ""}`;
  }
  /** รายละเอียดเพิ่ม (ผู้รับการสอน · ข้อจำกัด · แผน) — ชุดเดียวต่อบันทึก เก็บใน drpDetails.TECH */
  function techExtraHtml() {
    const rec = model.drpDetails.TECH ?? {}, groups = new Set(model.techChecks.map((c) => TECH_BY_KEY[c.device].group));
    const hide = (o) => { const b = TECH_BARRIERS.find((x) => x.v === o); return b?.g && !groups.has(b.g) && !arr(rec.barriers).includes(o); };
    return DRP_DETAIL_FORMS.TECH.fields.map((f) => f.type === "text"
      ? `<label class="field-label">${escapeHtml(f.label)}<input type="text" class="field" data-tx="${f.id}" maxlength="${f.max}" autocomplete="off" placeholder="${escapeHtml(f.placeholder)}" value="${escapeHtml(rec[f.id] ?? "")}" /></label>`
      : `<div><span class="field-label">${escapeHtml(f.label)}</span><div class="flex flex-wrap gap-1.5" role="group" aria-label="${escapeHtml(f.label)}">${f.options.filter((o) => !hide(o)).map((o) => `<button type="button" class="chip chip-sm" data-tx="${f.id}" data-txt="${f.type}" data-opt="${escapeHtml(o)}" aria-pressed="${[].concat(rec[f.id] ?? []).includes(o)}">${escapeHtml(o)}</button>`).join("")}</div></div>`).join("");
  }
  function techPanelHtml(c) {
    const dev = TECH_BY_KEY[c.device];
    const id = `${p}-tp-${dev.key}`;
    return `<div class="tech-panel" data-tpanel="${dev.key}">
      <div class="tech-head">
        <span class="tech-ico" aria-hidden="true">${emo(dev.icon)}</span>
        <div class="min-w-0 flex-1"><p class="tech-title">${escapeHtml(dev.label)}</p><p class="tech-hint">${escapeHtml(dev.hint)}</p></div>
        <button type="button" class="tech-x" data-tremove="${dev.key}" aria-label="เอา ${escapeHtml(dev.label)} ออก">${ico("x")}</button>
      </div>
      <div class="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-center">
        <div><label class="sr-only" for="${id}-prod">ชื่อยา/ผลิตภัณฑ์</label>
          <input id="${id}-prod" type="text" class="field" data-tproduct="${dev.key}" list="${p}-drug-list" maxlength="120" autocomplete="off" placeholder="ชื่อยา/ผลิตภัณฑ์ (ไม่บังคับ) เช่น ${escapeHtml(dev.hint.replace(/^เช่น\s*/, "").split(/[,/]/)[0].trim())}" value="${escapeHtml(c.product ?? "")}" /></div>
        <div class="tech-summary" data-tsum="${dev.key}">${techSummaryHtml(c)}</div>
      </div>
      ${TECH_DEVICE_TIPS[dev.key] ? guideHtml(`จุดสำคัญ & ข้อผิดพลาดที่พบบ่อย — ${dev.label}`, { sections: [{ items: TECH_DEVICE_TIPS[dev.key] }] }, "guide-device") : ""}
      <div class="tech-bulk">
        <button type="button" class="snippet-chip" data-tall="pre" data-tdev="${dev.key}" title="เติม ✓ เฉพาะข้อที่ยังว่าง">✓ ก่อนสอน: ที่เหลือถูก</button>
        <button type="button" class="snippet-chip" data-tall="post" data-tdev="${dev.key}" title="เติม ✓ เฉพาะข้อที่ยังว่าง">✓ หลังสอน: ที่เหลือถูก</button>
        <button type="button" class="snippet-chip" data-tclear="${dev.key}">${ico("undo")} ล้าง</button>
      </div>
      <p class="tech-verdict" data-tverdict="${dev.key}" aria-live="polite">${techVerdictHtml(c)}</p>
      <ol class="tech-steps" aria-label="ขั้นตอน ${escapeHtml(dev.label)}">
        <li class="tech-steps-head" aria-hidden="true"><span></span><span>ขั้นตอน</span><span class="tech-col">ก่อนสอน</span><span class="tech-col">หลังสอน</span></li>
        ${dev.steps.map((st, i) => `<li class="tech-step" data-tstep="${i}">
          <span class="tech-no tabular-nums">${i + 1}</span><button type="button" class="tech-text" data-tmiss="${i}" data-tdev="${dev.key}" title="แตะข้อความ = ก่อนสอนทำไม่ถูก (แตะซ้ำเพื่อยกเลิก)">${arr(TECH_CRITICAL[dev.key]).includes(i) ? '<b class="tech-star" title="ขั้นตอนสำคัญ">★</b><span class="sr-only">ขั้นตอนสำคัญ </span>' : ""}${escapeHtml(st)}</button>
          ${["pre", "post"].map((ph) => { const v = arr(c[ph])[i] ?? ""; return `<button type="button" class="tech-tg" data-tdev="${dev.key}" data-tphase="${ph}" data-ti="${i}" data-state="${v}" aria-label="ข้อ ${i + 1} ${ph === "pre" ? "ก่อนสอน" : "หลังสอน"}: ${v === "Y" ? "ทำถูก" : v === "N" ? "ทำไม่ถูก" : "ยังไม่ประเมิน"}">${tgLabel(ph, v)}</button>`; }).join("")}
        </li>`).join("")}
      </ol>
    </div>`;
  }
  function renderTechPick() {
    const guess = guessTechDevice(el.drug.value);
    const on = new Set(model.techChecks.map((c) => c.device));
    // งาน "ประเมินเทคนิค": รู้อุปกรณ์แล้ว → เหลือเฉพาะที่เลือก/ตรงกับชื่อยา
    const few = focus === "tech" && !techAll && (on.size > 0 || !!guess), list = few ? TECH_DEVICES.filter((d) => on.has(d.key) || (!on.size && guess === d.key)) : TECH_DEVICES;
    const more = focus === "tech" && (on.size > 0 || !!guess) ? `<button type="button" class="chip-more" data-tpick-all aria-expanded="${!few}">${few ? `＋ อุปกรณ์อื่น (${TECH_DEVICES.length - list.length})` : "− ย่อรายการอุปกรณ์"}</button>` : "";
    el.techPick.innerHTML = TECH_DEVICE_GROUPS.filter((g) => list.some((d) => d.group === g.key)).map((g) => `
      <div><span class="field-label">${escapeHtml(g.label)}</span>
        <div class="flex flex-wrap gap-1.5" role="group" aria-label="${escapeHtml(g.label)}">${list.filter((d) => d.group === g.key).map((d) =>
          `<button type="button" class="chip chip-sm chip-tech ${guess === d.key && !on.has(d.key) ? "chip-suggested" : ""}" data-tpick="${d.key}" aria-pressed="${on.has(d.key)}"><span class="chip-ico" aria-hidden="true">${emo(d.icon)}</span>${escapeHtml(d.label)}</button>`).join("")}</div>
      </div>`).join("") + more;
  }
  function renderTech() {
    const show = techVisible();
    const wasHidden = el.tech.hidden;
    el.tech.hidden = !show;
    root.querySelector("[data-tech-only]").hidden = !model.techChecks.length;
    renderTechSuggest();
    if (!show) return;
    renderTechPick();
    // คงสถานะเปิด/ปิดของกล่องแนวทางรายอุปกรณ์ไว้หลังวาดใหม่
    const openTips = new Set([...el.techList.querySelectorAll("[data-tpanel] > .guide-device[open]")].map((d) => d.parentElement.dataset.tpanel));
    el.techList.innerHTML = model.techChecks.length
      ? `${model.techChecks.map(techPanelHtml).join("")}<div class="tech-extra">${techExtraHtml()}<button type="button" class="btn btn-ghost btn-sm" data-tprint>${ico("printer")} พิมพ์ใบประเมิน / ใบแจ้งทีม / ใบสอนผู้ป่วย</button></div>`
      : `<p class="text-sm text-slate-500 px-1">เลือกอุปกรณ์ด้านบนเพื่อเปิดเช็กลิสต์ (สูงสุด ${MAX_TECH_CHECKS} อุปกรณ์ต่อบันทึก)</p>`;
    openTips.forEach((k) => { const d = el.techList.querySelector(`[data-tpanel="${k}"] > .guide-device`); if (d) d.open = true; });
    if (wasHidden) el.tech.classList.add("anim-in");
  }
  /** แนะนำให้ประเมินเทคนิคเมื่อชื่อยาเป็นยาสูดพ่น/ปากกาฉีด */
  function renderTechSuggest() {
    if (!el.techSug) return;
    const key = guessTechDevice(el.drug.value);
    const dev = TECH_BY_KEY[key];
    const show = !!dev && !techRec(key);
    el.techSug.hidden = !show;
    el.techSug.innerHTML = show ? `<button type="button" class="snippet-chip snippet-tech" data-tsug="${key}">${ico("lungs")} ประเมินเทคนิค ${escapeHtml(dev.label)}</button>` : "";
  }
  function addTechDevice(key, { scroll = false } = {}) {
    const dev = TECH_BY_KEY[key];
    if (!dev || techRec(key)) return;
    if (model.techChecks.length >= MAX_TECH_CHECKS) { toast(`ประเมินได้สูงสุด ${MAX_TECH_CHECKS} อุปกรณ์ต่อบันทึก`, "warn"); return; }
    const drugGuess = guessTechDevice(el.drug.value) === key ? normalizeDrugName(el.drug.value) : "";
    model.techChecks.push(techStash[key] ?? { device: key, product: drugGuess, pre: [], post: [] });
    delete techStash[key];
    if (!model.riskTags.has(RISK.TECH)) { model.riskTags.add(RISK.TECH); renderRisk(); }
    renderTech(); renderInt();
    if (scroll) setTimeout(() => el.techList.querySelector(`[data-tpanel="${key}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  }
  function refreshTechPanel(key) {
    const c = techRec(key);
    const panel = el.techList.querySelector(`[data-tpanel="${key}"]`);
    if (!c || !panel) return;
    panel.querySelector(`[data-tsum="${key}"]`).innerHTML = techSummaryHtml(c);
    panel.querySelector(`[data-tverdict="${key}"]`).innerHTML = techVerdictHtml(c);
    $$(".tech-tg", panel).forEach((b) => {
      const v = arr(c[b.dataset.tphase])[Number(b.dataset.ti)] ?? "";
      b.dataset.state = v;
      b.textContent = tgLabel(b.dataset.tphase, v);
      b.setAttribute("aria-label", `ข้อ ${Number(b.dataset.ti) + 1} ${b.dataset.tphase === "pre" ? "ก่อนสอน" : "หลังสอน"}: ${v === "Y" ? "ทำถูก" : v === "N" ? "ทำไม่ถูก" : "ยังไม่ประเมิน"}`);
    });
  }
  /** ประเมินแล้ว → เลือกการจัดการ "สอนเทคนิค" / ก่อนสอนทำไม่ถูก → เพิ่ม DRP การใช้ยาของผู้ป่วย (ครั้งเดียว) */
  function techAuto() {
    const assessed = model.techChecks.some((c) => [...arr(c.pre), ...arr(c.post)].some((v) => v === "Y" || v === "N"));
    let changed = false;
    if (assessed && !model.interventions.has(INT.TECH_TEACH)) { model.interventions.add(INT.TECH_TEACH); changed = true; clearInvalid(el.int); }
    const wrong = model.techChecks.some((c) => arr(c.pre).includes("N"));
    if (wrong && !techAutoDrp) {
      techAutoDrp = true;
      if (!model.drpCategories.has(DRP.ADHERENCE)) {
        model.drpCategories.add(DRP.ADHERENCE);
        const rec = detRec("ADHERENCE");
        rec.causes = [...new Set([...arr(rec.causes), "เทคนิคการใช้ยาไม่ถูกต้อง (พ่น/ฉีด/อม)"])];
        rec.plan = [...new Set([...arr(rec.plan), "สอนวิธีใช้ยา + ให้สาธิตกลับ"])];
        if (!rec.relatedDrug) rec.relatedDrug = model.techChecks.map((c) => c.product || TECH_BY_KEY[c.device].label).join(", ").slice(0, 200);
        renderDrp(); clearInvalid(el.drp);
        toast("ก่อนสอนมีขั้นตอนที่ทำไม่ถูก → เพิ่ม DRP “การใช้ยาของผู้ป่วย (Adherence)” ให้แล้ว", "info", { duration: 3200 });
        changed = true;
      }
    }
    if (changed) renderInt();
  }
  el.techPick.addEventListener("click", (e) => {
    if (e.target.closest("[data-tpick-all]")) { techAll = !techAll; renderTechPick(); el.techPick.querySelector("[data-tpick-all]")?.focus({ preventScroll: true }); return; }
    const b = e.target.closest("[data-tpick]");
    if (!b) return;
    const key = b.dataset.tpick;
    if (techRec(key)) {
      techStash[key] = techRec(key);
      model.techChecks = model.techChecks.filter((c) => c.device !== key);
      renderTech();
    } else addTechDevice(key, { scroll: true });
  });
  el.techSug?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tsug]");
    if (b) addTechDevice(b.dataset.tsug, { scroll: true });
  });
  el.techList.addEventListener("input", (e) => {
    const t = e.target.closest("[data-tproduct]");
    const c = t && techRec(t.dataset.tproduct);
    if (c) c.product = t.value;
    const x = e.target.closest("input[data-tx]");
    if (x) detRec("TECH")[x.dataset.tx] = x.value;
  });
  el.techList.addEventListener("click", (e) => {
    const rm = e.target.closest("[data-tremove]");
    if (rm) {
      const key = rm.dataset.tremove;
      techStash[key] = techRec(key);
      model.techChecks = model.techChecks.filter((c) => c.device !== key);
      renderTech();
      return;
    }
    if (e.target.closest("[data-tprint]")) { printTech(); return; }
    const tx = e.target.closest("button[data-tx]");
    if (tx) {
      const rec = detRec("TECH"), { tx: id, opt } = tx.dataset;
      if (tx.dataset.txt === "seg") rec[id] = rec[id] === opt ? "" : opt;
      else rec[id] = arr(rec[id]).includes(opt) ? rec[id].filter((o) => o !== opt) : [...arr(rec[id]), opt];
      $$(`button[data-tx="${id}"]`, el.techList).forEach((b) => b.setAttribute("aria-pressed", String([].concat(rec[id]).includes(b.dataset.opt))));
      return;
    }
    const tg = e.target.closest(".tech-tg");
    const miss = e.target.closest("[data-tmiss]");
    const all = e.target.closest("[data-tall]");
    const clr = e.target.closest("[data-tclear]");
    const key = tg?.dataset.tdev ?? miss?.dataset.tdev ?? all?.dataset.tdev ?? clr?.dataset.tclear;
    const c = key && techRec(key);
    if (!c) return;
    const n = TECH_BY_KEY[key].steps.length;
    const fill = (list) => Array.from({ length: n }, (_, i) => arr(list)[i] ?? "");
    if (tg) {
      const ph = tg.dataset.tphase, i = Number(tg.dataset.ti);
      const list = fill(c[ph]);
      list[i] = list[i] === "" ? "Y" : list[i] === "Y" ? "N" : "";
      c[ph] = list;
      tg.classList.remove("is-bump"); void tg.offsetWidth; tg.classList.add("is-bump");
    } else if (miss) {
      const i = Number(miss.dataset.tmiss), list = fill(c.pre);
      list[i] = list[i] === "N" ? "" : "N";
      c.pre = list;
    } else if (all) {
      c[all.dataset.tall] = fill(c[all.dataset.tall]).map((v) => v || "Y"); // ไม่ทับข้อที่ตอบไว้แล้ว
    } else {
      c.pre = []; c.post = [];
    }
    refreshTechPanel(key);
    techAuto();
  });

  let techPrinting = false;
  async function printTech() {
    if (techPrinting) return;
    techPrinting = true;
    try {
      const { openPrintForms } = await import("./print-form.js");
      openPrintForms({ tech: { checks: JSON.parse(JSON.stringify(model.techChecks)), extra: cleanDrpDetails(model.drpDetails).TECH ?? {} }, pt: paperPt(), reviewer: str(getActivePharmacist?.() ?? "") });
    } catch (err) { console.error(err); toast("เปิดแบบฟอร์มไม่สำเร็จ — ตรวจอินเทอร์เน็ตแล้วลองใหม่", "error"); } finally { techPrinting = false; }
  }

  function renderInt() {
    renderChipGroup(el.int, INTERVENTIONS.map((t) => ({ value: t.value })), model.interventions, { variant: "int", suggested: suggestedSet(), sortSuggestedFirst: true, onChange: () => clearInvalid(el.int) });
    markFold("int");
  }
  const renderSource = () => {
    renderSegmented(el.source, DETECTION_SOURCES.map((s) => ({ value: s.value, label: s.label })), model.detectionSource, (v) => { model.detectionSource = v; renderDetails(); renderConsult(); });
    renderConsult();
  };
  /** ใครปรึกษา / เรื่องอะไร (ไม่บังคับ) — แสดงเมื่อที่มา = Consult */
  function renderConsult() {
    const box = $(`#${p}-consult`, root), on = model.detectionSource === "Consult", rec = model.drpDetails.CONSULT ?? {};
    box.hidden = !on;
    if (!on) return;
    const [from, ask] = DRP_DETAIL_FORMS.CONSULT.fields;
    if (!box.firstChild) {
      box.innerHTML = `<div class="flex flex-wrap gap-1.5" role="group" aria-label="${from.label}">${from.options.map((o) => `<button type="button" class="chip chip-sm" data-cfrom="${escapeHtml(o)}">${escapeHtml(o)}</button>`).join("")}</div>
        <input type="text" class="field" data-cask maxlength="${ask.max}" autocomplete="off" enterkeyhint="next" aria-label="${ask.label}" placeholder="${escapeHtml(`${ask.label} ${ask.placeholder}`)}" />`;
      box.addEventListener("click", (e) => {
        const b = e.target.closest("[data-cfrom]");
        if (!b) return;
        const r = detRec("CONSULT");
        r.from = r.from === b.dataset.cfrom ? "" : b.dataset.cfrom;
        renderConsult();
      });
      box.addEventListener("input", (e) => { if (e.target.matches("[data-cask]")) detRec("CONSULT").ask = e.target.value; });
    }
    $$("[data-cfrom]", box).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cfrom === rec.from)));
    const inp = $("[data-cask]", box);
    if (inp !== document.activeElement) inp.value = rec.ask ?? "";
  }
  /** ผลตอบรับ/ความรุนแรงที่ผู้ใช้เลือกเอง หรืออ่านได้จาก SOAP (ไม่ใช่แค่ค่าเริ่มต้นของฟอร์ม) */
  const picked = { outcome: false, severity: false };
  const renderOutcome = () => renderSegmented(el.outcome, OUTCOMES.map((o) => ({ value: o.value, label: o.label })), model.outcomeStatus, (v) => { model.outcomeStatus = v; picked.outcome = true; updateSections(); });
  const renderSev = () => renderSegmented(el.sev, SEVERITY_LEVELS.map((s) => ({ value: s.value, label: s.label })), model.severityLevel, (v) => { model.severityLevel = Number(v); picked.severity = true; updateSections(); });
  /** เคสผลงานเด่น: ระบบคำนวณจากความรุนแรง ผลตอบรับ ผลลัพธ์ทางคลินิก มูลค่า ยาเสี่ยงสูง และความครบของการบันทึก (แสดงใน Dashboard) */
  const renderHl = () => {
    const h = highlightCase(read());
    el.hlAuto.hidden = !h.ok;
    if (h.ok) el.hlAuto.innerHTML = `<b>${ico("star")} เข้าเกณฑ์เคสผลงานเด่น</b> <span class="tabular-nums">(${h.score} คะแนน)</span> — จะแสดงใน Dashboard อัตโนมัติ<br><span class="hl-why">${h.reasons.map(escapeHtml).join(" · ")}</span>`;
  };

  function renderMasterOptions() {
    const all = state.masterData.wards;
    const allowed = getAllowedWards(all);
    const current = el.ward.value || el.ward.dataset.pending || "";
    const list = [...allowed];
    if (current && !list.includes(current)) list.push(current); // แสดงค่าเดิม (โหมดแก้ไข)
    el.ward.innerHTML = `<option value="">เลือกหอผู้ป่วย —</option>` + list.map((w) => `<option value="${escapeHtml(w)}">${escapeHtml(w)}${allowed.includes(w) ? "" : " (ไม่มีสิทธิ์)"}</option>`).join("");
    if (current && list.includes(current)) { el.ward.value = current; delete el.ward.dataset.pending; }
    // รายการยาในตั้งค่า + บัญชียา รพ. — คำใบ้แสดง HAD / นอกบัญชี / ความแรงที่มีใน รพ.
    // แต่ละยามีตัวเลือก "ชื่อยา + ความแรง" ต่อท้าย เพื่อเลือกขนาดยาที่มีใน รพ. ได้ทันที
    const opt = (v, lab) => `<option value="${escapeHtml(v)}"${lab ? ` label="${escapeHtml(lab)}"` : ""}></option>`;
    el.drugList.innerHTML = drugCatalog().map((d) => opt(d.name, drugLabel(d)) + drugStrengths(d).map((x) => opt(`${d.name} ${x.s}`, [d.isHad ? "⚠️ HAD" : "", x.off ? "นอกบัญชี รพ." : ""].filter(Boolean).join(" · "))).join("")).join("");
    el.pharmList.innerHTML = (ctx.pharmacistOptions?.() ?? state.masterData.pharmacists).map((n) => `<option value="${escapeHtml(n)}"></option>`).join("");
    updateHad();
    renderFavorites();
  }

  /* ---------- ยาที่ใช้บ่อยของฉัน ---------- */
  function renderFavorites() {
    if (!el.fav) return;
    const list = topDrugs(8);
    el.fav.innerHTML = list.length
      ? `<span class="text-xs font-semibold text-slate-500">ใช้บ่อย:</span>` + list.map((n) => `<button type="button" class="snippet-chip" data-fav="${escapeHtml(n)}">${drugMeta(n)?.isHad ? `<span class="had-ico" title="ยาเสี่ยงสูง (HAD)">${ico("alert")}<span class="sr-only">HAD</span></span>` : ico("pill")} ${escapeHtml(n)}</button>`).join("")
      : "";
  }
  el.fav?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fav]");
    if (!b) return;
    el.drug.value = b.dataset.fav;
    el.drug.dispatchEvent(new Event("input", { bubbles: true }));
    el.drug.dispatchEvent(new Event("change", { bubbles: true }));
  });
  function drugMeta(name) { return drugInfo(normalizeDrugName(name)); }
  function updateHad() {
    const d = drugMeta(el.drug.value);
    el.had.hidden = !d?.isHad;
    // ความแรง/รูปแบบที่มีใน รพ. + ยานอกบัญชี (ช่วยเลือก/ประเมินขนาดยาได้ทันที)
    // แตะปุ่มความแรงเพื่อเลือกขนาดยา (ยาชื่อเดียวกันหลายความแรง) — ชื่อที่บันทึกเป็น "ชื่อยา ความแรง"
    if (el.drugInfo) {
      const cur = normalizeDrugName(el.drug.value).toLowerCase();
      // ไม่ตรงชื่อยาใด แต่เป็นคำนำหน้าของยาใน รพ. (เช่น "morphine" → Morphine (oral), Morphine inj.) → แสดงความแรงของทุกตัวให้เลือก
      const rel = d || cur.length < 3 ? [] : drugCatalog().filter((x) => x.name.toLowerCase().startsWith(`${cur} `));
      const group = d ? [d] : rel.length <= 4 ? rel : [];
      const many = group.length > 1;
      const key = `${group.map((x) => x.name).join("|")}|${d?.off}|${cur}`;
      let n = 0;
      if (el.drugInfo.dataset.key !== key) {
        el.drugInfo.dataset.key = key;
        const off = d?.off ? `<span>${ico("ban")} ไม่มีในบัญชียา รพ.</span>` : "";
        const chips = group.flatMap((g) => drugStrengths(g).map((x) => {
          const v = `${g.name} ${x.s}`; const on = v.toLowerCase() === cur;
          // หลายยาชื่อขึ้นต้นเหมือนกัน → ใส่ส่วนท้ายชื่อยา (เช่น "(oral)", "inj.") ไว้หน้าความแรง
          const tag = many ? `${g.isHad ? "⚠️ " : ""}${g.name.slice(cur.length).trim()} ` : "";
          return `<button type="button" class="dose-chip${on ? " is-on" : ""}${x.off ? " is-off" : ""}" data-dose="${escapeHtml(v)}" aria-pressed="${on}" title="${escapeHtml(x.off ? `${v} (นอกบัญชี รพ.)` : v)}">${escapeHtml(tag + x.s)}${x.off ? " ·นอกบัญชี" : ""}</button>`;
        }));
        n = chips.length;
        el.drugInfo.dataset.n = String(n);
        el.drugInfo.innerHTML = [off, n ? `<span class="dose-label">ใน รพ. (แตะเลือกขนาด):</span>${chips.join("")}` : ""].filter(Boolean).join(" ");
      } else n = Number(el.drugInfo.dataset.n || 0);
      el.drugInfo.hidden = !d?.off && !n;
      el.drugInfo.classList.toggle("is-off", !!d?.off);
    }
  }

  /* ---------- snippets & presets ---------- */
  function insertSnippet(input, snippet, sep) {
    const cur = input.value.trim();
    if (cur.includes(snippet)) { input.focus(); return; }
    const next = cur ? `${cur}${sep}${snippet}` : snippet;
    input.value = next;
    input.focus();
    const idx = next.lastIndexOf("...");
    if (idx >= 0 && next.length - idx <= snippet.length) {
      try { input.setSelectionRange(idx, idx + 3); } catch { /* ignore */ }
    } else {
      try { input.setSelectionRange(next.length, next.length); } catch { /* ignore */ }
    }
  }
  el.noteSnips.innerHTML = NOTE_SNIPPETS.map((s) => `<button type="button" class="snippet-chip" data-snip="${escapeHtml(s)}">+ ${escapeHtml(s)}</button>`).join("");
  el.valuesSnips.addEventListener("click", (e) => {
    if (e.target.closest("[data-crcl]")) { openCrclCalc(el.values, model, (r) => {
      // ผลจากเครื่องคำนวณ = ค่าที่ผู้ใช้ตั้งใจ → ใส่ช่อง CrCl เสมอ (อายุ/น้ำหนัก เติมเมื่อยังว่าง)
      el.crcl.value = String(r.v); delete el.crcl.dataset.auto; el.crcl.removeAttribute("aria-invalid");
      if (!el.age.value.trim()) el.age.value = String(r.age);
      if (!el.wt.value.trim()) el.wt.value = String(r.weight);
    }); return; }
    if (e.target.closest("[data-lab-more]")) { labMore = !labMore; renderLabs(); el.valuesSnips.querySelector("[data-lab-more]").focus({ preventScroll: true }); return; }
    const b = e.target.closest("[data-lab]"); if (!b) return;
    if (b.dataset.lab === labKey) { if (commitLab()) closeLab(); } else if (commitLab()) openLab(b.dataset.lab);
  });
  el.noteSnips.addEventListener("click", (e) => { const b = e.target.closest("[data-snip]"); if (b) insertSnippet(el.note, b.dataset.snip, " "); });

  if (el.presets) {
    el.presets.innerHTML = CLINICAL_PRESETS.map((pr) => `<button type="button" class="chip" data-preset="${escapeHtml(pr.id)}"><span class="chip-ico" aria-hidden="true">${emo(pr.icon)}</span>${escapeHtml(pr.label)}</button>`).join("");
    el.presets.addEventListener("click", (e) => {
      const b = e.target.closest("[data-preset]");
      if (!b) return;
      const pr = CLINICAL_PRESETS.find((x) => x.id === b.dataset.preset);
      if (!pr) return;
      applyPreset(pr);
      b.classList.add("is-active");
      setTimeout(() => b.classList.remove("is-active"), 450);
      toast(`ใช้ Preset: ${pr.label}`, "success", { duration: 1600 });
    });
  }
  function applyPreset(pr) {
    pr.risks.forEach((v) => model.riskTags.add(v));
    pr.drps.forEach((v) => model.drpCategories.add(v));
    pr.interventions.forEach((v) => model.interventions.add(v));
    if (pr.source) { model.detectionSource = pr.source; renderSource(); }
    if (pr.outcome) { picked.outcome = true; model.outcomeStatus = pr.outcome; setSegmentedValue(el.outcome, pr.outcome); }
    if (pr.severity) { picked.severity = true; model.severityLevel = pr.severity; setSegmentedValue(el.sev, pr.severity); }
    if (pr.values && !el.values.value.includes(pr.values.replace(" ...", ""))) el.values.value = el.values.value.trim() ? `${el.values.value.trim()}, ${pr.values}` : pr.values;
    if (pr.note && !el.note.value.includes(pr.note)) el.note.value = el.note.value.trim() ? `${el.note.value.trim()} ${pr.note}` : pr.note;
    if (pr.drug && !el.drug.value.trim()) {
      el.drug.value = pr.drug;
      el.drug.dispatchEvent(new Event("input", { bubbles: true }));
      el.drug.dispatchEvent(new Event("change", { bubbles: true }));
    }
    renderRisk(); renderDrp(); renderInt(); renderTech();
    clearInvalid(el.drp); clearInvalid(el.int);
    if (pr.tech) {
      // Preset ยาเทคนิคพิเศษ: เปิดเช็กลิสต์ของอุปกรณ์ (หรืออุปกรณ์ที่เดาจากชื่อยา) แล้วเลื่อนไปที่ส่วนประเมิน
      const key = TECH_BY_KEY[pr.tech] ? pr.tech : TECH_BY_KEY[guessTechDevice(el.drug.value)]?.group === pr.tech ? guessTechDevice(el.drug.value) : "";
      if (key) addTechDevice(key);
      setTimeout(() => el.tech.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
      return;
    }
    if (!el.drug.value.trim()) el.drug.focus({ preventScroll: false });
  }

  /* ---------- Preset ส่วนตัว (เก็บในเครื่อง แยกตามผู้ใช้) ---------- */
  function renderMyPresets() {
    if (!el.myPresets) return;
    const list = loadMyPresets();
    el.myPresets.innerHTML = list.length
      ? list.map((pr) => `<button type="button" class="chip" data-mypreset="${escapeHtml(pr.id)}"><span aria-hidden="true">${ico("star")}</span>${escapeHtml(pr.label)}</button>`).join("")
      : `<span class="text-xs text-slate-400">ยังไม่มี — เลือกชิปที่ใช้บ่อยแล้วกดบันทึก</span>`;
    el.myPresetManage.hidden = !list.length;
  }
  el.myPresets?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-mypreset]");
    if (!b) return;
    const pr = loadMyPresets().find((x) => x.id === b.dataset.mypreset);
    if (!pr) return;
    applyPreset(pr);
    b.classList.add("is-active");
    setTimeout(() => b.classList.remove("is-active"), 450);
    toast(`ใช้ Preset: ${pr.label}`, "success", { duration: 1600 });
  });
  el.myPresetSave?.addEventListener("click", () => {
    const v = read();
    if (!v.drpCategories.length && !v.interventions.length && !v.riskTags.length) {
      toast("เลือกแท็กความเสี่ยง / DRP / การจัดการ ที่ต้องการเก็บก่อน แล้วกดบันทึก Preset", "warn");
      return;
    }
    const list = loadMyPresets();
    if (list.length >= MAX_MY_PRESETS) { toast(`มี Preset ครบ ${MAX_MY_PRESETS} รายการแล้ว — ลบอันที่ไม่ใช้ก่อน (ปุ่มจัดการ)`, "warn"); return; }
    const m = openModal({
      title: "⭐ บันทึกเป็น Preset ของฉัน",
      size: "narrow",
      body: `
        <div class="space-y-3">
          <div><label class="field-label" for="mpName">ชื่อ Preset<span class="req">*</span></label><input id="mpName" type="text" class="field" maxlength="30" placeholder="เช่น Vanco ปรับตามไต" autocomplete="off" /></div>
          <p class="text-xs text-slate-600 leading-relaxed">จะเก็บ: ${escapeHtml([...v.riskTags, ...v.drpCategories, ...v.interventions].join(", ") || "-")} • ที่มา ${escapeHtml(v.detectionSource)} • ผล ${escapeHtml(v.outcomeStatus)} • ความรุนแรง ${v.severityLevel}</p>
          ${v.drugName ? `<label class="flex items-center gap-2 text-sm"><input id="mpDrug" type="checkbox" class="w-5 h-5 accent-brand-700" checked /> รวมชื่อยา <b>${escapeHtml(v.drugName)}</b></label>` : ""}
          ${v.clinicalNote ? `<label class="flex items-center gap-2 text-sm"><input id="mpNote" type="checkbox" class="w-5 h-5 accent-brand-700" /> รวมข้อความรายละเอียด (ใช้เป็นแม่แบบ)</label>` : ""}
          <p class="text-xs text-slate-500">Preset ส่วนตัวเก็บในเครื่องนี้ (ไม่รวมค่าทางคลินิกของผู้ป่วย)</p>
        </div>`,
      footer: `<button type="button" class="btn btn-ghost" data-close>ยกเลิก</button><button type="button" class="btn btn-primary" id="mpSave">บันทึก Preset</button>`,
    });
    const name = m.body.querySelector("#mpName");
    focusSoon(name, 50);
    const save = () => {
      const label = normalizeText(name.value, 30);
      if (!label) { toast("กรุณาตั้งชื่อ Preset", "warn"); name.focus(); return; }
      const pr = {
        id: `my-${Date.now().toString(36)}`,
        label,
        risks: v.riskTags, drps: v.drpCategories, interventions: v.interventions,
        source: v.detectionSource, outcome: v.outcomeStatus, severity: v.severityLevel,
        drug: m.body.querySelector("#mpDrug")?.checked ? v.drugName : "",
        note: m.body.querySelector("#mpNote")?.checked ? v.clinicalNote : "",
      };
      saveMyPresets([...loadMyPresets(), pr]);
      renderMyPresets();
      m.close();
      toast(`บันทึก Preset “${label}” แล้ว`, "success");
    };
    m.footer.querySelector("#mpSave").addEventListener("click", save);
    name.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); save(); } });
  });
  el.myPresetManage?.addEventListener("click", () => {
    const m = openModal({ title: "⚙️ จัดการ Preset ของฉัน", size: "narrow", body: `<ul id="mpList" class="divide-y divide-slate-100"></ul>`, footer: `<button type="button" class="btn btn-ghost" data-close>ปิด</button>` });
    const ul = m.body.querySelector("#mpList");
    const draw = () => {
      const list = loadMyPresets();
      ul.innerHTML = list.length
        ? list.map((pr) => `<li class="flex items-center justify-between gap-2 py-2"><span class="min-w-0"><b class="text-sm">${ico("star")} ${escapeHtml(pr.label)}</b><span class="block text-xs text-slate-500 truncate">${escapeHtml([pr.drug, ...arr(pr.drps), ...arr(pr.interventions)].filter(Boolean).join(", "))}</span></span><button type="button" class="btn btn-ghost btn-sm text-rose-600" data-del="${escapeHtml(pr.id)}">${ico("trash")} ลบ</button></li>`).join("")
        : `<li class="py-3 text-sm text-slate-500">ไม่มี Preset ส่วนตัว</li>`;
    };
    ul.addEventListener("click", (e) => {
      const b = e.target.closest("[data-del]");
      if (!b) return;
      saveMyPresets(loadMyPresets().filter((x) => x.id !== b.dataset.del));
      draw();
      renderMyPresets();
    });
    draw();
  });

  /* ---------- events ---------- */
  bindClearButton(el.an, el.anClear, () => { el.anBanner.innerHTML = ""; });
  bindClearButton(el.drug, el.drugClear, updateHad);
  // ออกจากช่อง → ขยาย AN แบบย่อ (69/4948 → 690004948) แล้วแจ้ง input ให้ค้นประวัติด้วย AN เต็ม
  el.an.addEventListener("blur", () => { const n = normalizeAn(el.an.value); if (n !== el.an.value) { el.an.value = n; el.an.dispatchEvent(new Event("input", { bubbles: true })); } });
  el.an.addEventListener("input", () => clearInvalid(el.an));
  el.drug.addEventListener("input", () => { updateHad(); clearInvalid(el.drug); renderTechSuggest(); if (!el.tech.hidden) renderTechPick(); });
  el.drugInfo?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-dose]");
    if (!b) return;
    // แตะซ้ำที่ขนาดที่เลือกอยู่ = ยกเลิกขนาด (เหลือชื่อยา)
    const same = b.getAttribute("aria-pressed") === "true";
    el.drug.value = same ? drugMeta(b.dataset.dose)?.name ?? b.dataset.dose : b.dataset.dose;
    el.drug.dispatchEvent(new Event("input", { bubbles: true }));
    el.drug.dispatchEvent(new Event("change", { bubbles: true }));
    // ปุ่มถูกวาดใหม่ → คืนโฟกัสไปที่ปุ่มความแรงเดิม (ใช้คีย์บอร์ดต่อได้)
    [...el.drugInfo.querySelectorAll("[data-dose]")].find((x) => x.dataset.dose === b.dataset.dose)?.focus({ preventScroll: true });
  });
  el.drug.addEventListener("change", () => {
    el.drug.value = normalizeDrugName(el.drug.value);
    const meta = drugMeta(el.drug.value);
    // ใช้ชื่อมาตรฐานจาก master (คงความแรงที่พิมพ์ต่อท้ายไว้ เช่น "amlodipine 5 mg tab" → "Amlodipine 5 mg tab")
    if (meta) el.drug.value = drugCanonName(el.drug.value);
    updateHad();
    if (meta?.isHad && !model.riskTags.has(RISK.HAD)) afterPointer(() => { model.riskTags.add(RISK.HAD); renderRisk(); renderInt(); });
  });
  /*
   * change ของช่องยาเกิดตอนแตะชิปถัดไป (ช่องเสียโฟกัส) — ถ้าวาดชิปใหม่ทันที การแตะนั้นจะหายเพราะปุ่มถูกแทนที่ระหว่างกด
   * จึงรอให้การแตะ/คลิกปัจจุบันจบก่อน แล้วค่อยวาดชิปใหม่
   */
  let pointerHeld = false;
  let pointerQueue = [];
  let pointerTimer = 0;
  const flushPointer = () => { clearTimeout(pointerTimer); pointerHeld = false; const q = pointerQueue; pointerQueue = []; q.forEach((fn) => fn()); };
  function afterPointer(fn) { if (pointerHeld) pointerQueue.push(fn); else fn(); }
  root.addEventListener("pointerdown", () => { pointerHeld = true; clearTimeout(pointerTimer); pointerTimer = setTimeout(flushPointer, 1500); }, true);
  root.addEventListener("click", () => setTimeout(flushPointer, 0), true);
  root.addEventListener("pointercancel", () => setTimeout(flushPointer, 0), true);
  el.ward.addEventListener("change", () => clearInvalid(el.ward));
  el.pharm.addEventListener("input", () => clearInvalid(el.pharm));
  // ชื่อยา: ออกจากช่อง → ปรับเป็นชื่อมาตรฐาน; พิมพ์ผิดคล้ายชื่อในรายการ → แนะนำ "หมายถึง …?"
  const renderDym = () => {
    const sug = suggestDrugName(el.drug.value);
    el.drugDym.hidden = !sug;
    el.drugDym.innerHTML = sug ? `หมายถึง <button type="button" class="drug-dym-btn" data-dym="${escapeHtml(sug)}">${escapeHtml(sug)}</button> ใช่ไหม? <span class="text-slate-500">(แตะเพื่อแก้ — ชื่อตรงรายการช่วยให้สถิติไม่แยก)</span>` : "";
  };
  el.drug.addEventListener("input", debounce(renderDym, 300));
  // แท็กแนะนำ: อัปเดตเมื่อชื่อยา / อายุ / CrCl เปลี่ยน
  const riskSugDebounced = debounce(() => afterPointer(refreshRiskSuggest), 250);
  [el.drug, el.age, el.crcl].forEach((n) => n.addEventListener("input", riskSugDebounced));
  el.drug.addEventListener("change", riskSugDebounced);
  el.drug.addEventListener("blur", () => {
    const c = canonDrugName(el.drug.value);
    if (c && c !== el.drug.value) { el.drug.value = c; el.drug.dispatchEvent(new Event("input", { bubbles: true })); }
  });
  el.drugDym.addEventListener("click", (e) => {
    const b = e.target.closest("[data-dym]");
    if (!b) return;
    el.drug.value = b.dataset.dym;
    el.drug.dispatchEvent(new Event("input", { bubbles: true }));
    el.drug.dispatchEvent(new Event("change", { bubbles: true }));
    el.drugDym.hidden = true;
    el.drug.focus();
  });
  // วันที่: ผู้ใช้เลือกเองหรือไม่ — ถ้าไม่ได้เลือก หลังบันทึก/ล้างฟอร์มให้ใช้ "วันนี้" ปัจจุบันเสมอ (แอปเปิดค้างข้ามเที่ยงคืน)
  let dateManual = false;
  el.date.addEventListener("change", () => { clearInvalid(el.date); dateManual = !!el.date.value && el.date.value !== getTodayLocalDateString(); });
  // เพดานของตัวเลือกวันที่ต้องเป็นวันนี้ (เดิมตั้งครั้งเดียว → ข้ามเที่ยงคืนแล้วเลือกวันนี้ไม่ได้)
  ["focus", "pointerdown"].forEach((t) => el.date.addEventListener(t, () => { el.date.max = getTodayLocalDateString(); }));
  root.addEventListener("click", () => afterPointer(renderHl));
  root.addEventListener("input", debounce(renderHl, 300));

  /* ---------- validation ---------- */
  function markInvalid(node) { node.setAttribute("aria-invalid", "true"); if (!["INPUT", "SELECT", "TEXTAREA"].includes(node.tagName)) node.classList.add("ring-2", "ring-rose-300", "rounded-xl", "p-1"); }
  function clearInvalid(node) { node?.removeAttribute("aria-invalid"); node?.classList.remove("ring-2", "ring-rose-300", "rounded-xl", "p-1"); }
  function validate() {
    const errors = [];
    if (!commitLab()) { errors.push(`ค่า ${labDef(labKey).label} ที่พิมพ์ค้างไว้`); markInvalid(el.labIn); } // ค่าแล็บที่ยังไม่ได้กดใส่ → ใส่ให้ก่อนบันทึก
    const v = read();
    [el.date, el.an, el.ward, el.pharm, el.drug, el.drp, el.int, el.age, el.wt, el.crcl, el.cost].forEach(clearInvalid);
    // วันที่ต้องไม่อยู่ในอนาคต (กันพิมพ์ปี พ.ศ. ลงช่อง ค.ศ.) และไม่เก่ากว่า 2000
    const today = getTodayLocalDateString();
    if (!isValidYmd(v.serviceDate)) { errors.push("วันที่ให้บริการ"); markInvalid(el.date); }
    else if (v.serviceDate > today) { errors.push("วันที่ให้บริการ (ห้ามเป็นวันในอนาคต — ใช้ปี ค.ศ.)"); markInvalid(el.date); }
    else if (v.serviceDate < "2000-01-01") { errors.push("วันที่ให้บริการ (ปีไม่ถูกต้อง)"); markInvalid(el.date); }
    const anBad = opts.initial?.an && opts.initial.an === v.an ? "" : anError(v.an);
    if (anBad) { errors.push(anBad); markInvalid(el.an); }
    if (!v.ward) { errors.push("Ward"); markInvalid(el.ward); }
    if (!v.pharmacistName) { errors.push("ชื่อเภสัชกร"); markInvalid(el.pharm); }
    if (!drugList().length) { errors.push("ชื่อยา"); markInvalid(el.drug); }
    // DRP ไม่บังคับเมื่อเป็นการประเมินเทคนิคการใช้ยาอย่างเดียวที่ผู้ป่วยทำถูกทุกข้อตั้งแต่ก่อนสอน
    if (!v.drpCategories.length && !techOnlyOk(v)) { errors.push(v.techChecks.length ? "ประเภทปัญหา DRP (ก่อนสอนมีขั้นตอนที่ทำไม่ถูก)" : "ประเภทปัญหา DRP (หรือประเมินเทคนิคการใช้ยา)"); markInvalid(el.drp); }
    if (!v.interventions.length) { errors.push("การจัดการ"); markInvalid(el.int); }
    // ข้อมูลผู้ป่วย/มูลค่า: ไม่บังคับ แต่ถ้ากรอกต้องอยู่ในช่วงที่เป็นไปได้ (กันพิมพ์ผิดช่อง)
    const ptLabel = { age: "อายุ (0–130 ปี)", wt: "น้ำหนัก (0.3–400 kg)", crcl: "CrCl (0–300 mL/min)" };
    for (const [k] of PT) if (el[k].value.trim() && ptVal(k) === null) { errors.push(ptLabel[k]); markInvalid(el[k]); }
    if (el.cost.value.trim() && cleanRangeNum(el.cost.value, [0, COST_MAX], 0) === null) { errors.push("มูลค่าที่ประหยัดได้ (ตัวเลขบาท)"); markInvalid(el.cost); el.co.open = true; }
    const first = root.querySelector('[aria-invalid="true"]');
    return { ok: !errors.length, errors, first };
  }

  /* ---------- read / write ---------- */
  const ordered = (set, options) => options.map((o) => o.value).filter((v) => set.has(v));
  function read() {
    return {
      serviceDate: el.date.value,
      an: normalizeAn(el.an.value),
      ward: el.ward.value,
      pharmacistName: normalizeText(el.pharm.value, 120),
      detectionSource: model.detectionSource,
      drugName: canonDrugName(el.drug.value) || model.extraDrugs[model.extraDrugs.length - 1] || "",
      // มีผลประเมินเทคนิค → ต้องมีแท็ก "ยาเทคนิคพิเศษ" เสมอ (ตัวกรอง/สถิติ/ประเด็นติดตามอ้างอิงแท็กนี้)
      riskTags: ordered(cleanTechChecks(model.techChecks).length ? new Set([...model.riskTags, RISK.TECH]) : model.riskTags, RISK_TAGS),
      drpCategories: ordered(model.drpCategories, DRP_CATEGORIES),
      interventions: ordered(model.interventions, INTERVENTIONS),
      clinicalValues: normalizeText(el.values.value, 300),
      clinicalNote: normalizeMultiline(el.note.value, 1500),
      drpDetails: cleanDrpDetails(model.drpDetails, ordered(model.drpCategories, DRP_CATEGORIES), [...activeActivities(), ...(cleanTechChecks(model.techChecks).length ? ["TECH"] : []), ...(model.detectionSource === "Consult" ? ["CONSULT"] : [])]),
      techChecks: cleanTechChecks(model.techChecks),
      outcomeStatus: model.outcomeStatus,
      severityLevel: model.severityLevel,
      isHighlight: model.isHighlight,
      patientAge: ptVal("age"),
      patientWeight: ptVal("wt"),
      crcl: ptVal("crcl"),
      clinicalOutcome: model.clinicalOutcome,
      clinicalOutcomeNote: normalizeText(el.coNote.value, 200),
      costSaving: cleanRangeNum(el.cost.value, [0, COST_MAX], 0) || null,
      costType: cleanRangeNum(el.cost.value, [0, COST_MAX], 0) ? model.costType : "",
    };
  }
  function setValues(v = {}) {
    valUser = false; labMore = false; labKey = ""; el.labEntry.hidden = true; el.labIn.value = "";
    el.date.value = v.serviceDate || getTodayLocalDateString();
    el.date.max = getTodayLocalDateString();
    dateManual = !!v.serviceDate && v.serviceDate !== getTodayLocalDateString();
    el.an.value = v.an ?? "";
    el.ward.dataset.pending = v.ward ?? "";
    delete el.ward.dataset.auto;
    el.ward.value = v.ward ?? "";
    el.pharm.value = v.pharmacistName ?? "";
    el.drug.value = v.drugName ?? "";
    model.extraDrugs = arr(v.extraDrugs).map((d) => normalizeDrugName(d)).filter(Boolean);
    el.values.value = v.clinicalValues ?? "";
    el.note.value = v.clinicalNote ?? "";
    holdLink(true);
    setSoap(v.soap, v.soapDraft); // ช่อง S/O/A/P (เฉพาะฟอร์มหน้าบันทึก) — ล้างเมื่อไม่ได้ส่งมา
    model.riskTags = new Set(arr(v.riskTags));
    model.drpCategories = new Set(arr(v.drpCategories));
    model.interventions = new Set(arr(v.interventions));
    model.drpDetails = JSON.parse(JSON.stringify(cleanDrpDetails(v.drpDetails)));
    preAuto = {}; preSeen = {}; preUser.clear(); usedCases.clear();
    detailsKey = "\u0000"; // บังคับวาดแบบฟอร์มรายละเอียดใหม่
    model.techChecks = JSON.parse(JSON.stringify(cleanTechChecks(v.techChecks))).map(({ device, product, pre, post }) => ({ device, product: product ?? "", pre, post }));
    Object.keys(techStash).forEach((k) => delete techStash[k]);
    techAutoDrp = model.techChecks.some((c) => c.pre.includes("N"));
    model.detectionSource = v.detectionSource || "Proactive";
    model.outcomeStatus = v.outcomeStatus || "Accepted";
    model.severityLevel = [1, 2, 3].includes(Number(v.severityLevel)) ? Number(v.severityLevel) : 1;
    picked.outcome = !!v.outcomeStatus && (!!editingId || model.outcomeStatus !== "Accepted");
    picked.severity = !!v.severityLevel && (!!editingId || model.severityLevel !== 1);
    model.isHighlight = v.isHighlight === true;
    for (const [k, f] of PT) { el[k].value = v[f] === null || v[f] === undefined ? "" : String(v[f]); delete el[k].dataset.auto; el[k].removeAttribute("aria-invalid"); }
    el.ptHint.hidden = true;
    model.clinicalOutcome = CLINICAL_OUTCOMES.some((o) => o.value === v.clinicalOutcome) ? v.clinicalOutcome : "";
    model.costType = COST_TYPES.some((o) => o.value === v.costType) ? v.costType : "";
    el.coNote.value = v.clinicalOutcomeNote ?? "";
    el.cost.value = v.costSaving ? String(v.costSaving) : "";
    el.cost.removeAttribute("aria-invalid");
    el.co.open = !!(model.clinicalOutcome || el.coNote.value || el.cost.value);
    holdLink(false);
    renderCo();
    renderAll();
    $$(`#${el.an.id}, #${el.drug.id}`, root).forEach((i) => i.dispatchEvent(new Event("input")));
  }
  /** reset หลังบันทึก — keepContext=true คงวันที่/AN/Ward/เภสัชกร (เพิ่มปัญหาถัดไปของ AN เดิม) */
  function reset({ keepContext = false } = {}) {
    voice?.clear();
    disarmFold();
    const keep = { serviceDate: (dateManual && el.date.value) || getTodayLocalDateString(), ward: el.ward.value, pharmacistName: el.pharm.value, an: keepContext ? el.an.value : "", detectionSource: keepContext ? model.detectionSource : "Proactive",
      // ปัญหาถัดไปของผู้ป่วยรายเดิม → คงอายุ/น้ำหนัก/CrCl
      ...(keepContext ? { patientAge: ptVal("age"), patientWeight: ptVal("wt"), crcl: ptVal("crcl") } : {}) };
    rulesAck.clear(); rulesOpen = false;
    setValues(keep);
    if (!keepContext) { calcSex = ""; el.ht.value = ""; renderCalc(); }
    if (!keepContext) el.anBanner.innerHTML = "";
    [el.date, el.an, el.ward, el.pharm, el.drug, el.drp, el.int].forEach(clearInvalid);
  }
  /** เติมบางส่วน (ยา/แท็ก/DRP/การจัดการ/ที่มา) โดยไม่แตะวันที่ AN Ward เภสัชกร */
  function patch(v = {}) {
    if (v.drugName !== undefined) el.drug.value = v.drugName;
    if (v.riskTags) model.riskTags = new Set(arr(v.riskTags));
    if (v.drpCategories) model.drpCategories = new Set(arr(v.drpCategories));
    if (v.interventions) model.interventions = new Set(arr(v.interventions));
    if (v.detectionSource) { model.detectionSource = v.detectionSource; renderSource(); }
    renderRisk(); renderDrp(); renderInt();
    [el.drug, el.drp, el.int].forEach(clearInvalid);
    el.drug.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function renderAll() {
    renderMasterOptions(); renderSource(); renderRisk(); renderDrp(); renderInt(); renderOutcome(); renderSev(); renderHl(); updateHad(); renderMyPresets(); renderTech(); renderExtraDrugs();
    updateSections();
  }
  /** สรุปสิ่งที่เลือกแล้วใต้หัวแต่ละขั้น — เห็นภาพรวมโดยไม่ต้องเลื่อนกลับไปดู */
  let sectionsReady = false;
  setTimeout(() => { sectionsReady = true; }, 0);
  const shortOf = (list, v) => { const t = list.find((x) => x.value === v); return t?.short ?? String(v).replace(/\s*\(.*\)\s*$/, ""); };
  function renderSummaries() {
    const outLabel = model.outcomeStatus ? OUTCOMES.find((o) => o.value === model.outcomeStatus)?.label ?? model.outcomeStatus : "";
    const drugs = drugList();
    const sums = {
      ctx: [el.an.value.trim() && `AN ${el.an.value.trim()}`, el.ward.value, el.pharm.value.trim()].filter(Boolean).join(" · "),
      drug: [drugs.join(", "), model.riskTags.size ? `แท็ก ${model.riskTags.size}: ${[...model.riskTags].map((v) => shortOf(RISK_TAGS, v)).join(", ")}` : ""].filter(Boolean).join(" · "),
      drp: [[...model.drpCategories].map((v) => shortOf(DRP_CATEGORIES, v)).join(", "), model.interventions.size ? `→ ${[...model.interventions].map((v) => shortOf(INTERVENTIONS, v)).join(", ")}` : ""].filter(Boolean).join(" "),
      out: [outLabel.replace(/\s*\(.*\)\s*$/, ""), model.severityLevel ? `ระดับ ${model.severityLevel}` : ""].filter(Boolean).join(" · "),
    };
    for (const [k, t] of Object.entries(sums)) {
      const n = root.querySelector(`[data-sum="${k}"]`);
      if (!n) continue;
      if (n.textContent !== t) n.textContent = t;
      n.hidden = !t;
    }
  }
  /** ไอคอนหัวการ์ดเปลี่ยนเป็น ✓ เมื่อกรอกส่วนนั้นครบ (ช่วยกวาดตาว่าเหลือส่วนไหน) */
  function updateSections() {
    soapDraftHook?.();
    soapCheckHook?.();
    const done = {
      ctx: !!(el.date.value && el.an.value.trim() && el.ward.value && el.pharm.value.trim()),
      drug: drugList().length > 0,
      drp: (model.drpCategories.size > 0 || techOnlyOk({ techChecks: cleanTechChecks(model.techChecks) })) && model.interventions.size > 0,
      tech: cleanTechChecks(model.techChecks).length > 0,
      out: !!model.outcomeStatus && !!model.severityLevel,
    };
    for (const [k, ok] of Object.entries(done)) {
      const sec = root.querySelector(`[data-sec="${k}"]`);
      if (!sec) continue;
      const was = sec.classList.contains("is-done");
      sec.classList.toggle("is-done", ok);
      // เพิ่งครบ → กรอบเรืองแสงสั้น ๆ บอกว่าขั้นนี้เสร็จแล้ว
      if (ok && !was && sectionsReady) { sec.classList.remove("just-done"); void sec.offsetWidth; sec.classList.add("just-done"); setTimeout(() => sec.classList.remove("just-done"), 900); }
    }
    renderSummaries();
    syncVal();
    // ตัวนับ "เลือก N" ที่หัวกลุ่มชิป — กวาดตาตรวจได้ว่าเลือกไว้กี่ข้อ (กลุ่มยาวต้องเลื่อนดู)
    const counts = { risk: model.riskTags.size, drp: model.drpCategories.size, int: model.interventions.size };
    root.querySelectorAll("[data-count]").forEach((b) => {
      const n = counts[b.dataset.count] ?? 0;
      b.hidden = !n;
      b.textContent = n ? `เลือก ${n}` : "";
    });
  }
  let secRaf = 0;
  const scheduleSections = () => { cancelAnimationFrame(secRaf); secRaf = requestAnimationFrame(updateSections); };
  ["input", "change", "click"].forEach((t) => root.addEventListener(t, scheduleSections));

  /* ---------- 📝 SOAP Note ในหน้าบันทึก — พิมพ์/พูด S·O·A·P แล้วระบบเติมยา ความเสี่ยง DRP การจัดการให้อัตโนมัติ ---------- */
  const SOAP_KEYS = [
    { id: "subjective", l: "S", name: "Subjective", ph: "อาการ/ข้อมูลจากผู้ป่วย ญาติ หรือทีม เช่น ผู้ป่วยมีเลือดออกตามไรฟัน" },
    { id: "objective", l: "O", name: "Objective", ph: "สัญญาณชีพ ผลแล็บ ยาที่ได้รับ เช่น warfarin 3 mg INR 4.2 SCr 1.8" },
    { id: "assessment", l: "A", name: "Assessment", ph: "การประเมินปัญหาเกี่ยวกับยา เช่น ขนาดสูงเกิน, ตีกันกับ amiodarone" },
    { id: "plan", l: "P", name: "Plan", ph: "แผน/ข้อเสนอแนะ/ผล เช่น เสนอลดขนาด งดยา 1 วัน แพทย์ยอมรับ" },
  ];
  const soapEl = {};
  if (opts.smart) {
    // ระบุผู้ป่วยก่อน แล้วจึงเขียน SOAP → วางต่อจากการ์ด "ผู้ป่วย & บริบท"
    root.querySelector(".ctx-top").insertAdjacentHTML("afterend", `
    <section class="smart-entry soap-entry card card-pad" aria-labelledby="${p}-se-title" aria-describedby="${p}-se-help">
      <div class="flex items-center justify-between gap-2">
        <h3 id="${p}-se-title" class="section-title"><span class="sec-ico se-ico" aria-hidden="true">${ico("note")}</span>SOAP Note</h3>
        <span class="section-hint">${ico("link")} เชื่อมกับฟอร์ม</span>
      </div>
      <p id="${p}-se-help" class="se-help">พิมพ์หรือพูดใน S · O · A · P — ระบบอ่านแล้วเติม<span class="sm:hidden">ฟอร์มให้ และกรอกฟอร์มก็เติมกลับมาที่ SOAP</span><span class="hidden sm:inline"> <b>AN · ยา · ค่าแล็บ · แท็กความเสี่ยง · DRP (จาก A) · การจัดการ/ผลตอบรับ (จาก P)</b> ให้เอง และ<b>กรอกในฟอร์มก็เติมกลับมาที่ SOAP</b> · ตรวจ/แก้ก่อนบันทึก · กดบันทึกเคสแล้วได้ทั้งบันทึก DRP และ SOAP Note</span></p>
      <div class="soap-grid">
        ${SOAP_KEYS.map((k) => `<div class="soap-cell">
          <label class="soap-lab" for="${p}-soap-${k.id}"><span class="soap-letter soap-${k.l}" aria-hidden="true">${k.l}</span><span>${k.name}</span><span class="soap-from" hidden>${ico("link")} จากฟอร์ม</span><span class="soap-warn" hidden></span></label>
          <textarea id="${p}-soap-${k.id}" class="se-input soap-input" data-soap="${k.id}" rows="2" maxlength="3000" spellcheck="false" placeholder="${escapeHtml(k.ph)}"></textarea>
        </div>`).join("")}
      </div>
      <div class="soap-draft" id="${p}-soap-draft" hidden>
        <span id="${p}-soap-link"></span>
        <button type="button" class="btn btn-soft btn-sm" data-soap-draft hidden>${ico("undo")} ใส่ข้อมูลจากฟอร์มที่ลบไปกลับมา</button>
      </div>
      <div id="${p}-se-voice" class="se-voice" aria-live="polite" hidden></div>
      <div class="soap-tpl tpl-row chip-scroll" role="group" aria-label="แม่แบบ SOAP ตาม DRP"><span class="tpl-label">${ico("receipt")} แม่แบบ SOAP:</span>${DRP_CATEGORIES.filter((d) => SOAP_TEMPLATES[d.key]).map((d) => `<button type="button" class="snippet-chip snippet-tpl" data-soap-tpl="${d.key}" title="เติมช่อง S/O/A/P ที่ยังว่าง (A/P ที่มีข้อความแล้วจะต่อท้าย)">＋ ${escapeHtml(d.short)}</button>`).join("")}</div>
      <div class="soap-foot">
        <div class="soap-follow">
          <label class="soap-follow-lab" for="${p}-soap-follow">${ico("cal")} นัดติดตาม</label>
          <input id="${p}-soap-follow" type="date" class="field tabular-nums" />
          ${[1, 2, 3, 7].map((d) => `<button type="button" class="snippet-chip" data-fu="${d}">+${d} วัน</button>`).join("")}
        </div>
        <button type="button" id="${p}-se-mic" class="se-mic" aria-pressed="false" aria-label="พูดแทนการพิมพ์ (ลงช่องที่เลือกอยู่)" title="พูดแทนการพิมพ์ — ลงช่อง S/O/A/P ที่เลือกอยู่" hidden>${ico("mic")}</button>
        <button type="button" id="${p}-soap-copy" class="btn btn-ghost btn-sm" title="คัดลอก SOAP ที่เรียบเรียงแล้ว (รวม DRP รายละเอียด การจัดการ ผลตอบรับ) ไปวางใน HOSxP">${ico("copy")} คัดลอก SOAP (HOSxP)</button>
        <button type="button" id="${p}-soap-only" class="btn btn-ghost btn-sm" title="ไม่มีปัญหาเรื่องยา — บันทึกเฉพาะ SOAP Note (ต้องมีวันที่ AN Ward เภสัชกร)">${ico("soap")} บันทึกเฉพาะ SOAP</button>
      </div>
      <div id="${p}-se-chips" class="se-chips" aria-live="polite"></div>
      <div id="${p}-se-check" class="se-check" aria-live="polite" hidden></div>
      <p id="${p}-se-default" class="se-default" hidden></p>
      <div id="${p}-se-miss" class="se-chips se-miss" aria-live="polite"></div>
      <details id="${p}-se-learn" class="se-learn">
        <summary>${ico("chart")} ความแม่นยำการอ่าน SOAP ของฉัน</summary>
        <div class="se-learn-body" aria-live="polite"></div>
      </details>
    </section>`);
    SOAP_KEYS.forEach((k) => { soapEl[k.id] = $(`#${p}-soap-${k.id}`, root); });
    soapEl.follow = $(`#${p}-soap-follow`, root);
    root.querySelector(".soap-follow").addEventListener("click", (e) => {
      const b = e.target.closest("[data-fu]");
      if (!b) return;
      const base = isValidYmd(el.date.value) ? el.date.value : getTodayLocalDateString();
      const d = new Date(`${base}T00:00:00`); d.setDate(d.getDate() + Number(b.dataset.fu));
      soapEl.follow.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      soapEl.follow.removeAttribute("aria-invalid");
      soapEl.follow.dispatchEvent(new Event("change", { bubbles: true }));
    });
    /* แม่แบบ SOAP ต่อ DRP: เติมช่องที่ยังว่างด้วยค่าที่รู้แล้ว (ยา แล็บ อายุ น้ำหนัก CrCl) — ส่วนที่ไม่ทราบเป็น "..." */
    root.querySelector(".soap-tpl").addEventListener("click", (e) => {
      const b = e.target.closest("[data-soap-tpl]");
      const t = b && SOAP_TEMPLATES[b.dataset.soapTpl];
      if (!t) return;
      const crcl = crclNow();
      const val = { drug: normalizeDrugName(el.drug.value), labs: labsOf(el.values.value).join(", "), age: ptVal("age"), wt: ptVal("wt"), crcl };
      const fill = (x) => x.replace(/\{(\w+)\}/g, (_, k) => (val[k] === null || val[k] === undefined || val[k] === "" ? "..." : String(val[k])));
      const changed = [];
      for (const [l, id] of [["S", "subjective"], ["O", "objective"], ["A", "assessment"], ["P", "plan"]]) {
        if (!t[l]) continue;
        const text = fill(t[l]);
        const cur = soapEl[id].value.replace(/\s+$/, "");
        if (!cur) soapEl[id].value = text;
        else if ((l === "A" || l === "P") && !cur.includes(text)) soapEl[id].value = `${cur}\n${text}`.slice(0, 3000);
        else continue;
        changed.push(soapEl[id]);
      }
      if (!changed.length) { toast("ช่อง S/O/A/P มีข้อความอยู่แล้ว", "info"); return; }
      changed.forEach((x) => x.dispatchEvent(new Event("input", { bubbles: true })));
      const first = changed.find((x) => x.value.includes("...")) ?? changed[0];
      first.focus();
      const idx = first.value.indexOf("...");
      try { if (idx >= 0) first.setSelectionRange(idx, idx + 3); } catch { /* ignore */ }
      toast(`เติมแม่แบบ SOAP “${b.textContent.replace(/^＋\s*/, "")}” แล้ว — แก้ช่อง “...” เป็นค่าจริง`, "success", { duration: 2500 });
    });
    const se = { mic: $(`#${p}-se-mic`, root), chips: $(`#${p}-se-chips`, root), only: $(`#${p}-soap-only`, root) };
    el.soapOnly = se.only;
    el.soapMiss = $(`#${p}-se-miss`, root);
    el.soapCopy = $(`#${p}-soap-copy`, root);
    let lastSoap = soapEl.subjective;
    const ckIgnore = new Set(); // ข้อที่ผู้ใช้กด “ไม่ใช่” — ไม่เตือนซ้ำในเคสนี้
    let auto = {}; // ค่าที่ระบบเติมให้ล่าสุด — ช่องที่ผู้ใช้แก้เองแล้วจะไม่ถูกเขียนทับ
    autoNoteOf = () => auto.note ?? "";
    let seTimer = 0;
    readSoap = () => ({ ...Object.fromEntries(SOAP_KEYS.map((k) => [k.id, normalizeMultiline(soapEl[k.id].value, 3000)])), followUpDate: isValidYmd(soapEl.follow.value) ? soapEl.follow.value : "" });
    /* ---------- 🔗 ฟอร์ม → SOAP: เติมและปรับ S/O/A/P ตามฟอร์มทันที
       · ข้อที่ผู้ใช้เขียนใน SOAP แล้วไม่เติมซ้ำ · บรรทัดที่ผู้ใช้แก้/ลบเองไม่ใส่กลับ · ค่าที่ระบบเดาให้ไม่ไปต่อท้ายข้อความที่ผู้ใช้พิมพ์
       · บรรทัดที่ระบบเติมจะไม่ถูกอ่านย้อนกลับไปเปลี่ยนฟอร์ม ---------- */
    const noItems = () => Object.fromEntries(SOAP_BOXES.map((k) => [k, []]));
    const draftLines = new Set(); // บรรทัดที่ระบบเติมและยังใช้อยู่
    let linkOf = noItems();       // ช่อง → [{ text, els }] ที่เติมให้ล่าสุด
    const shown = new Set();      // ข้อของฟอร์มที่เติมลง SOAP แล้ว
    const gone = new Map();       // ข้อที่ผู้ใช้ลบ/แก้บรรทัดเอง → ค่าในตอนนั้น (ใส่ใหม่เมื่อค่าเปลี่ยน)
    let linkHold = false, linkBase = false; // กำลังใส่ค่าทั้งฟอร์ม / เพิ่งกู้คืนข้อความเดิม (ยึดข้อความนั้นเป็นหลัก)
    const flatLine = (t) => t.replace(/\s+/g, " ").trim();
    const boxLines = (k) => new Set(soapEl[k].value.split("\n").map(flatLine).filter(Boolean));
    /** ข้อความ SOAP ที่ผู้ใช้พิมพ์เอง (ไม่รวมบรรทัดที่ระบบเติม) — ใช้กับตัวอ่าน/ตัวตรวจทุกตัว */
    typedSoap = () => { const v = readSoap(); SOAP_BOXES.forEach((k) => { v[k] = maskDraft(v[k], draftLines); }); return v; };
    let saidKey = "", saidMemo = null;
    /** สิ่งที่ผู้ใช้เขียนไว้ใน SOAP แล้ว (null = ยังไม่ได้พิมพ์เอง) */
    const saidNow = () => {
      const t = typedSoap(), key = SOAP_BOXES.map((k) => t[k]).join("\u0001");
      if (key !== saidKey) {
        saidKey = key; saidMemo = null;
        if (key.replace(/\u0001/g, "")) {
          const r = parse(), text = SOAP_BOXES.map((k) => t[k]).join("\n");
          saidMemo = { r, said: saidIn(r, detOf(t, r)), low: flatLine(text).toLowerCase(), info: patientInfoFromText(text), vals: new Set(r.clinicalValues.map(valName)), tech: new Set(techFromSoap(t, { drugs: r.drugs }).map((c) => c.device)) };
        }
      }
      return saidMemo;
    };
    const keyOf = (list, v) => list.find((x) => x.value === v)?.key;
    const PT_OF = { "อายุ": ["age", "patientAge"], "น้ำหนัก": ["wt", "patientWeight"], CrCl: ["crcl", "crcl"] };
    const partOf = (id) => { const at = id.indexOf(":"); return at < 0 ? [id, ""] : [id.slice(0, at), id.slice(at + 1)]; };
    /** ผู้ใช้กรอกข้อนี้ในฟอร์มเอง (ไม่ใช่ค่าที่ระบบเติมจาก SOAP/ยา/แล็บ/ประวัติ) */
    const isMine = (id, val) => {
      const [kind, k] = partOf(id);
      if (kind === "drp") return auto.addSrc?.[`drp:${keyOf(DRP_CATEGORIES, k)}`] === undefined && !(auto.techDrp && k === DRP.ADHERENCE);
      if (kind === "int") return auto.addSrc?.[`int:${keyOf(INTERVENTIONS, k)}`] === undefined && !(auto.techInt && k === INT.TECH_TEACH) && !(auto.naranjoInt && k === INT.NARANJO);
      if (kind === "val") return auto.values?.get(k) !== val;
      if (kind === "pt") return !el[PT_OF[k][0]].dataset.auto;
      if (kind === "note") return el.note.value !== auto.note;
      if (kind !== "d") return true;
      const [key, f] = k.replace(/#\d+$/, "").split(".");
      return userField(key, DRP_DETAIL_FORMS[key]?.fields.find((x) => x.id === f));
    };
    /** ผู้ใช้เขียนข้อนี้ไว้ใน SOAP แล้ว */
    const isSaid = (id, val, words, said) => {
      const [kind, k] = partOf(id);
      if (words.every((t) => hasText(said.low, t)) || said.said(id, val)) return true;
      if (kind === "drp") return said.r.drpKeys.includes(keyOf(DRP_CATEGORIES, k));
      if (kind === "int") return said.r.intKeys.includes(keyOf(INTERVENTIONS, k));
      if (kind === "val") return said.vals.has(k);
      if (kind === "pt") return said.info[PT_OF[k][1]] != null;
      if (kind === "tech") return said.tech.has(k);
      if (kind === "out") return !!said.r.outcomeStatus;
      return kind === "consult" && !model.drpDetails.CONSULT?.ask && !!said.r.consultFrom;
    };
    const keepLink = (said) => (id, val, words) => {
      if (shown.has(id)) return true;
      if (gone.get(id) === val) return false;
      return gone.has(id) || said ? isMine(id, val) && !(said && isSaid(id, val, words, said)) : true;
    };
    const draftBox = $(`#${p}-soap-draft`, root), linkNote = $(`#${p}-soap-link`, root), soapCard = root.querySelector(".soap-entry");
    /** ช่อง SOAP สูงขึ้น/เตี้ยลง → เลื่อนชดเชย ไม่ให้ส่วนที่กำลังกรอกด้านล่างขยับหนีนิ้ว */
    const keepPlace = (fn) => {
      const ref = soapCard.nextElementSibling, r0 = ref?.getBoundingClientRect(), below = r0?.height && r0.top < window.innerHeight * .75;
      if (!below) { fn(); return; }
      const html = document.documentElement, was = html.style.overflowAnchor;
      html.style.overflowAnchor = "none"; fn();
      const d = ref.getBoundingClientRect().top - r0.top;
      if (Math.abs(d) > .5) window.scrollBy({ top: d, behavior: "instant" });
      requestAnimationFrame(() => { html.style.overflowAnchor = was; });
    };
    function paintLink(els) {
      const on = SOAP_BOXES.filter((k) => linkOf[k].some((x) => boxLines(k).has(x.text)));
      SOAP_BOXES.forEach((k) => { soapEl[k].closest(".soap-cell").querySelector(".soap-from").hidden = !on.includes(k); });
      const note = on.length ? "บรรทัดจากฟอร์มปรับตามฟอร์มให้เอง — แก้หรือพิมพ์เพิ่มได้" : "";
      if (linkNote.textContent !== note) linkNote.textContent = note;
      const lost = [...gone.keys()].some((id) => els.has(id)) && SOAP_BOXES.some((k) => !soapEl[k].value.trim());
      draftBox.querySelector("[data-soap-draft]").hidden = !lost;
      draftBox.hidden = !note && !lost;
    }
    /** force = รวมช่องที่กำลังพิมพ์อยู่ด้วย (ก่อนบันทึก/คัดลอก) */
    const syncLink = (force = false) => {
      if (linkHold) return;
      const busy = (k) => !force && soapEl[k] === document.activeElement;
      const said = saidNow(), all = draftItems(read(), drugList(), { outcome: picked.outcome }).els;
      if (linkBase) { linkBase = false; all.forEach((v, id) => { if (!shown.has(id) && !gone.has(id)) gone.set(id, v); }); }
      // บรรทัดที่ระบบเติมหายไปจากช่อง = ผู้ใช้ลบหรือแก้เอง
      for (const k of SOAP_BOXES) {
        if (busy(k) || !linkOf[k].length) continue;
        const now = boxLines(k), kept = new Set(linkOf[k].filter((x) => now.has(x.text)).flatMap((x) => x.els));
        for (const x of linkOf[k]) if (!now.has(x.text)) x.els.forEach((id) => { if (!kept.has(id) && shown.delete(id) && all.has(id)) gone.set(id, all.get(id)); });
      }
      for (const id of [...shown]) if (!all.has(id)) shown.delete(id);
      for (const id of [...gone.keys()]) if (!all.has(id)) gone.delete(id);
      const { items } = draftItems(read(), drugList(), { outcome: picked.outcome, keep: keepLink(said) }), todo = SOAP_BOXES.filter((k) => !busy(k) && items[k].map((x) => x.text).join("\n") !== linkOf[k].map((x) => x.text).join("\n"));
      const write = () => todo.forEach((k) => {
        const next = mergeDraft(soapEl[k].value, linkOf[k].map((x) => x.text), items[k].map((x) => x.text));
        if (next.length > 3000) return; // เต็มช่องแล้ว — ไม่ตัดข้อความผู้ใช้
        if (next !== soapEl[k].value) soapEl[k].value = next;
        const grew = items[k].flatMap((x) => x.els).some((id) => !shown.has(id));
        linkOf[k] = items[k]; items[k].forEach((x) => { draftLines.add(x.text); x.els.forEach((id) => { shown.add(id); gone.delete(id); }); });
        if (grew) flash(soapEl[k].closest(".soap-cell"));
      });
      if (todo.length) keepPlace(write);
      if (todo.length && draftLines.size > 40) { const live = new Set(SOAP_BOXES.flatMap((k) => [...boxLines(k), ...linkOf[k].map((x) => x.text)])); for (const x of [...draftLines]) if (!live.has(x)) draftLines.delete(x); }
      paintLink(all);
    };
    soapDraftHook = syncLink;
    holdLink = (on) => { linkHold = on; };
    soapDraft = {
      sync: () => syncLink(true),
      /** SOAP มาจากฟอร์มล้วน (ผู้ใช้ยังไม่ได้พิมพ์เอง) */
      pure: () => !saidNow(),
      texts: () => Object.fromEntries(SOAP_BOXES.map((k) => [k, soapEl[k].value.trim()])),
      /** ข้อความที่ผู้ใช้ตรวจแล้วจากหน้าต่างก่อนบันทึก */
      apply: (texts) => {
        SOAP_BOXES.forEach((k) => { soapEl[k].value = str(texts[k]).trim(); });
        const out = outcomeLine(read());
        if (out && boxLines("plan").has(out)) { picked.outcome = true; draftLines.add(out); }
      },
      save: () => (shown.size || gone.size ? { of: linkOf, lines: [...draftLines], shown: [...shown], gone: [...gone] } : null),
    };
    draftBox.addEventListener("click", (e) => {
      if (!e.target.closest("[data-soap-draft]")) return;
      gone.clear(); syncLink(true);
      const first = SOAP_BOXES.find((k) => linkOf[k].length);
      if (first) soapEl[first].scrollIntoView({ behavior: "smooth", block: "center" });
    });
    /** ใส่ข้อความ SOAP ทั้งชุด — d = สถานะการเชื่อมที่เก็บไว้ (soapDraft.save) */
    setSoap = (v = {}, d = null) => {
      draftLines.clear(); shown.clear(); gone.clear(); linkOf = noItems(); saidKey = ""; saidMemo = null;
      arr(d?.lines).forEach((x) => draftLines.add(str(x))); arr(d?.shown).forEach((x) => shown.add(x)); arr(d?.gone).forEach((x) => gone.set(x[0], x[1]));
      if (d?.of) SOAP_BOXES.forEach((k) => { linkOf[k] = arr(d.of[k]).filter((x) => x?.text).map((x) => ({ text: x.text, els: arr(x.els) })); });
      linkBase = !!d || SOAP_BOXES.some((k) => str(v?.[k]).trim());
      ckIgnore.clear(); SOAP_KEYS.forEach((k) => { soapEl[k.id].value = str(v?.[k.id]); }); soapEl.follow.value = str(v?.followUpDate); soapEl.follow.removeAttribute("aria-invalid"); auto = {}; se.chips.replaceChildren(); delete se.chips.dataset.html; se.resetWhy?.(); };
    const wardsList = () => [...el.ward.options].map((o) => o.value).filter(Boolean);
    const detOf = (soap, r) => detailsFromSoap(soap, r, { findDrugs: (t) => P(t).drugs, mentions: (t) => drugMentions(t, masterDrugs()), drug: el.drug.value.trim() });
    const readOpts = () => ({ drugs: masterDrugs(), wards: wardsList(), isHad: (d) => !!drugMeta(d)?.isHad, formDrugs: drugList().filter((d) => d !== auto.drug && !auto.extra?.has(d.toLowerCase())), age: ageNow(), weight: ptVal("wt") });
    const P = (t) => parseSmartEntry(t, { drugs: masterDrugs(), wards: wardsList() });
    /** อ่านทั้ง 4 ช่อง → ข้อมูลสำหรับฟอร์ม (กติกาอยู่ใน js/soap-read.js) */
    const parse = () => readSoapNote(typedSoap(), readOpts());
    const label = (list, key) => list.find((x) => x.key === key);
    const chipsOf = (r) => {
      const c = [];
      if (r.an) c.push(["AN", normalizeAn(r.an), "an"]);
      if (r.serviceDate) c.push(["วันที่", formatServiceDate(r.serviceDate)]);
      if (r.ward) c.push(["Ward", r.ward, "ward"]);
      r.drugs.forEach((d, i) => c.push([i ? (r.drpKeys.includes("DDI") ? "ยาคู่" : "ยา") : "ยา", d, `drug:${d}`]));
      r.clinicalValues.forEach((v) => c.push(["ค่า", v, `val:${v}`]));
      r.drpKeys.forEach((k) => c.push(["DRP", label(DRP_CATEGORIES, k)?.short ?? k, `drp:${k}`]));
      r.intKeys.forEach((k) => c.push(["จัดการ", label(INTERVENTIONS, k)?.short ?? k, `int:${k}`]));
      r.riskKeys.forEach((k) => c.push(["แท็ก", `${k === "WARFARIN" ? "Warfarin / ยาต้านแข็งตัว" : label(RISK_TAGS, k)?.value.split(/\s[/(]/)[0] ?? k}`, `risk:${k}`, label(RISK_TAGS, k)?.icon ?? ""]));
      if (r.detectionSource) c.push(["ที่มา", r.detectionSource]);
      if (r.outcomeStatus) c.push(["ผล", outcomeMeta(r.outcomeStatus).th ?? r.outcomeStatus, "out"]);
      if (r.severityLevel) c.push(["ระดับ", String(r.severityLevel)]);
      if (r.crclCalc != null) c.push(["คำนวณ", `CrCl ${r.crclCalc} ml/min (Cockcroft–Gault)`]);
      (r.ddi ?? []).slice(0, 3).forEach((d) => c.push(["⚠️ DDI", `${d.a} + ${d.b} (${d.level})`]));
      (r.renalRef ?? []).forEach((x) => c.push(["🫘 อ้างอิงไต", `${x.name} CrCl ${x.crcl}: ${x.text}`]));
      (r.renalMismatch ?? []).forEach((x) => c.push(["⚠️ ตรวจขนาด", `${x.name} ที่เสนอ "${x.rec}" ไม่ตรงกับตารางอ้างอิง`]));
      if (r.detailFilled) c.push(["รายละเอียด", `${r.detailFilled} ช่อง`]);
      return c;
    };
    /** ข้อที่ระบบเลือกให้ แต่ตอนนี้ไม่ได้เลือกอยู่ (ผู้ใช้เอาออกเอง) → แสดงขีดฆ่า */
    const chipOff = (key) => {
      const [kind, k] = String(key ?? "").split(":");
      const sets = { drp: [model.drpCategories, DRP_CATEGORIES], int: [model.interventions, INTERVENTIONS], risk: [model.riskTags, RISK_TAGS] };
      if (sets[kind]) { const v = label(sets[kind][1], k)?.value; return !!v && !sets[kind][0].has(v); }
      if (kind === "out") return !model.outcomeStatus || model.outcomeStatus !== lastParse?.outcomeStatus;
      return false;
    };
    const chipHtml = (c, cls) => c.map(([k, v, key, icon], i) => key
      ? `<button type="button" class="se-chip ${cls} is-why${chipOff(key) ? " is-off" : ""}" style="--i:${i}" data-ch="${i}" aria-expanded="${whyOpen === key}" title="แตะเพื่อดูว่าอ่านมาจากคำไหน"><b>${icoText(k)}</b> ${icon ? `${emo(icon)} ` : ""}${escapeHtml(v)}</button>`
      : `<span class="se-chip ${cls}" style="--i:${i}"><b>${icoText(k)}</b> ${escapeHtml(v)}</span>`).join("");
    let lastParse = null, lastChips = [], whyOpen = "";
    const whyEl = document.createElement("div");
    whyEl.className = "se-why"; whyEl.hidden = true; whyEl.setAttribute("aria-live", "polite");
    se.chips.after(whyEl);
    se.resetWhy = () => { whyOpen = ""; lastParse = null; lastChips = []; whyEl.hidden = true; whyEl.innerHTML = ""; };
    function paintChips(r) {
      const c = chipsOf(r);
      lastParse = r; lastChips = c;
      const mine = typedSoap(), has = SOAP_KEYS.some((k) => mine[k.id]);
      if (whyOpen && !c.some((x) => x[2] === whyOpen)) whyOpen = "";
      const html = !has ? "" : c.length
        ? `<span class="se-lead is-done">✓ เติมให้อัตโนมัติ <small>(แตะชิปเพื่อดูที่มา)</small></span>${chipHtml(c, "is-done")}`
        : `<span class="se-lead">ยังจับข้อมูลไม่ได้ — ลองใส่ AN, ชื่อยา, ค่าแล็บ (O), ปัญหา เช่น “ขนาดสูงเกิน” (A), สิ่งที่เสนอ/ผล เช่น “ลดขนาด แพทย์ยอมรับ” (P)</span>`;
      // เขียนใหม่เฉพาะเมื่อเปลี่ยน — กันชิปถูกแทนที่ระหว่างแตะ (blur ของช่อง SOAP วาดใหม่ก่อน click)
      if (se.chips.dataset.html !== html) { se.chips.innerHTML = html; se.chips.dataset.html = html; }
      renderWhy();
    }
    function renderWhy() {
      const item = lastChips.find((x) => x[2] === whyOpen);
      whyEl.hidden = !item;
      if (!item) { whyEl.innerHTML = ""; delete whyEl.dataset.html; return; }
      const src = lastParse?.src?.[whyOpen] ?? {};
      const [kind] = whyOpen.split(":");
      const off = chipOff(whyOpen);
      const where = src.t ? `อ่านจากช่อง <b>${escapeHtml(src.f || "SOAP")}</b>: “<mark>${escapeHtml(src.t)}</mark>”` : "";
      const why = src.why ? `${where ? " · " : ""}${escapeHtml(src.why)}` : "";
      const canRemove = ["drp", "int", "risk", "out"].includes(kind);
      const learned = off && auto.blocked?.has(whyOpen);
      const html = `<p><b>${escapeHtml(item[0])} ${escapeHtml(item[1])}</b>${learned ? ' <span class="se-why-off">(ไม่เติมให้ — คุณเคยเอาออกในกรณีแบบนี้)</span>' : off ? ' <span class="se-why-off">(เอาออกแล้ว)</span>' : ""}</p>
        <p class="se-why-src">${where || why ? `${where}${why}` : "เติมจากข้อความ SOAP"}</p>
        <div class="se-why-act">${src.k && src.start != null ? `<button type="button" class="snippet-chip" data-why="show">${ico("search")} ดูในข้อความ</button>` : ""}${canRemove ? (off ? `<button type="button" class="snippet-chip" data-why="add">${ico("undo")} ใส่กลับ</button>` : `<button type="button" class="snippet-chip" data-why="remove">${ico("x")} เอาออก (อ่านผิด)</button>`) : ""}<button type="button" class="snippet-chip" data-why="close">ปิด</button></div>`;
      if (whyEl.dataset.html !== html) { whyEl.innerHTML = html; whyEl.dataset.html = html; }
    }
    function toggleAuto(key, on) {
      const [kind, k] = key.split(":");
      const sets = { drp: [model.drpCategories, DRP_CATEGORIES, () => { renderDrp(); renderInt(); clearInvalid(el.drp); }], int: [model.interventions, INTERVENTIONS, () => { renderInt(); clearInvalid(el.int); }], risk: [model.riskTags, RISK_TAGS, () => renderRisk()] };
      if (sets[kind]) {
        const v = label(sets[kind][1], k)?.value; if (!v) return;
        on ? sets[kind][0].add(v) : sets[kind][0].delete(v);
        if (on && kind === "drp") applyDetails(lastParse); // ใส่ DRP กลับ → เติมรายละเอียดของแบบฟอร์มนั้นกลับด้วย
        sets[kind][2]();
      }
      else if (kind === "out") { model.outcomeStatus = on ? lastParse?.outcomeStatus ?? "" : ""; renderOutcome(); }
      detailsKey = "\u0000";
      updateSections(); renderHl();
      root.dispatchEvent(new CustomEvent("smart-applied", { bubbles: true, detail: lastParse }));
      paintChips(lastParse);
    }
    /** เหตุผลที่ระบบเติมข้อนั้น: วลีที่อ่านเจอ หรือเหตุผลที่อนุมาน (ตัวเลขเป็น # ให้เรียนรู้ข้ามผู้ป่วยได้) */
    const learnPhrase = (src) => src?.t || (src?.why ? src.why.replace(/\d+(?:\.\d+)?/g, "#") : "");
    /** ผลตอบรับตอนบันทึก: ข้อที่ระบบเติมจาก SOAP (DRP/การจัดการ/แท็ก/ผล) ถูกคงไว้หรือเอาออก */
    soapFeedback = () => (lastChips ?? []).filter(([, , key]) => /^(drp|int|risk):|^out$/.test(key ?? ""))
      .filter(([, , key]) => !(auto.blocked?.has(key) && chipOff(key))) // ข้อที่ระบบงดเติมเองและยังไม่ได้ใส่กลับ — ไม่นับ
      .filter(([, , key]) => auto.addSrc?.[key] !== undefined || auto.blocked?.has(key)) // เฉพาะข้อที่ระบบเติมให้จริง (ไม่นับที่ผู้ใช้เลือกไว้เอง)
      .map(([k, v, key]) => ({ key, label: `${k} ${v}`, phrase: auto.addSrc?.[key] ?? learnPhrase(lastParse?.src?.[key]), kept: !chipOff(key) }));
    const learnEl = $(`#${p}-se-learn`, root);
    function renderLearn() {
      const rep = soapLearnReport();
      const body = learnEl.querySelector(".se-learn-body");
      body.innerHTML = !rep.auto ? `<p class="se-learn-empty">ยังไม่มีข้อมูล — ระบบจะนับเมื่อบันทึกเคสที่เติมจาก SOAP (ข้อที่คงไว้ = อ่านถูก, ข้อที่เอาออก = อ่านผิด)</p>`
        : `<p class="se-learn-sum">เติมให้ <b class="tabular-nums">${rep.auto}</b> ข้อ · เอาออก <b class="tabular-nums">${rep.removed}</b> ข้อ · อ่านถูก <b class="tabular-nums">${rep.accuracy}%</b></p>
          ${rep.items.length ? `<p class="se-learn-head">ข้อที่คุณเอาออกบ่อย</p><ul class="se-learn-list">${rep.items.map((x) => `<li><span><b>${escapeHtml(x.label)}</b>${x.phrase ? ` จาก “${escapeHtml(x.phrase)}”` : ""} <small class="tabular-nums">เอาออก ${x.r} · คงไว้ ${x.k}</small>${x.blocked ? ' <span class="se-learn-tag">ไม่เติมให้แล้ว</span>' : ""}</span><button type="button" class="snippet-chip" data-learn-reset="${escapeHtml(x.id)}">ล้าง</button></li>`).join("")}</ul>` : ""}
          <button type="button" class="snippet-chip" data-learn-reset="">${ico("undo")} ล้างการเรียนรู้ทั้งหมด</button>`;
    }
    learnEl.addEventListener("toggle", () => { if (learnEl.open) renderLearn(); });
    learnEl.addEventListener("click", (e) => {
      const b = e.target.closest("[data-learn-reset]");
      if (!b) return;
      resetSoapLearn(b.dataset.learnReset || undefined);
      renderLearn();
      toast(b.dataset.learnReset ? "ล้างข้อนี้แล้ว — ระบบจะเติมให้ตามปกติ" : "ล้างการเรียนรู้ทั้งหมดแล้ว", "success", { duration: 1800 });
    });
    // แตะชิประหว่างพิมพ์: ไม่ให้ช่อง SOAP หลุดโฟกัส (blur → อ่านใหม่ → วาดชิปใหม่ก่อน click ถึง)
    se.chips.addEventListener("mousedown", (e) => { if (e.target.closest("[data-ch]")) e.preventDefault(); });
    se.chips.addEventListener("click", (e) => {
      const b = e.target.closest("[data-ch]");
      if (!b) return;
      const key = lastChips[Number(b.dataset.ch)]?.[2];
      whyOpen = whyOpen === key ? "" : key || "";
      paintChips(lastParse);
    });
    whyEl.addEventListener("mousedown", (e) => { if (e.target.closest("[data-why]")) e.preventDefault(); });
    whyEl.addEventListener("click", (e) => {
      const act = e.target.closest("[data-why]")?.dataset.why;
      if (!act) return;
      if (act === "close") { whyOpen = ""; renderWhy(); paintChips(lastParse); return; }
      if (act === "remove" || act === "add") { toggleAuto(whyOpen, act === "add"); return; }
      const src = lastParse?.src?.[whyOpen];
      const t = src && soapEl[src.k];
      if (t) { t.focus({ preventScroll: true }); t.setSelectionRange(src.start, src.end); t.scrollIntoView({ behavior: "smooth", block: "center" }); }
    });
    const flash = (node) => {
      if (!node) return;
      node.classList.remove("se-filled"); void node.offsetWidth; node.classList.add("se-filled");
      setTimeout(() => node.classList.remove("se-filled"), 1600);
    };
    /** ช่องที่ยังว่าง หรือยังเป็นค่าที่ระบบเติมไว้ (ผู้ใช้ยังไม่แก้เอง) → เติม/อัปเดตได้ */
    const own = (node, key) => !node.value.trim() || node.value === auto[key];
    /** เติมรายละเอียดของแต่ละแบบฟอร์ม: ช่องข้อความ/ตัวเลือกเดียว = เติมเฉพาะที่ว่างหรือยังเป็นค่าที่ระบบเติม · ชิป = เพิ่มอย่างเดียว (ที่ผู้ใช้เอาออกจะไม่ถูกเติมกลับ) */
    function applyDetails(r) {
      const keys = [...DRP_CATEGORIES.filter((d) => model.drpCategories.has(d.value) && DRP_DETAIL_FORMS[d.key]).map((d) => d.key), ...activeActivities()];
      if (!keys.length && !auto.detDone?.size) return 0;
      const typed = typedSoap();
      // ไม่มีข้อความที่ผู้ใช้พิมพ์ → ไม่เติมรายละเอียดใด ๆ (เอาเฉพาะค่าที่เคยเติมออก)
      const det = !SOAP_BOXES.some((k) => typed[k]) ? {} : detOf(typed, r);
      // DDI จากตารางคู่ยา: ยาคู่ · ระดับ · ผลที่อาจเกิด · แนวทาง (ข้อความที่พิมพ์ใน SOAP มาก่อน)
      const pair = r.ddi?.[0];
      if (pair) {
        const main = el.drug.value.trim();
        const other = sameDrug(pair.b, main) ? pair.a : pair.b;
        const d = det.DDI ?? {};
        det.DDI = { ...d, pairDrug: d.pairDrug || other, level: d.level || pair.level, effect: d.effect || pair.effect, management: [...new Set([...(d.management ?? []), ...pair.manage])] };
      }
      // ปฏิกิริยาระหว่างยาที่ไม่มีในตารางคู่ยา: ยาตัวที่ 2 ที่เขียนใน SOAP = ยาคู่
      if (r.drpKeys.includes("DDI") && r.drugs[1] && !det.DDI?.pairDrug) det.DDI = { ...(det.DDI ?? {}), pairDrug: r.drugs.find((d) => !sameDrug(d, el.drug.value.trim())) };
      const autoDet = auto.det ?? (auto.det = {});
      const seenDet = auto.detSeen ?? (auto.detSeen = {});
      const done = auto.detDone ?? (auto.detDone = new Set());
      let n = 0;
      // ข้อความ SOAP เปลี่ยน → เอาค่าที่ระบบเคยเติมและไม่มีใน SOAP แล้วออก (ค่าที่ผู้ใช้แก้เองคงไว้)
      for (const ak of [...done]) {
        const [key, id] = ak.split(".");
        const f = DRP_DETAIL_FORMS[key].fields.find((x) => x.id === id), rec = model.drpDetails[key];
        const v = keys.includes(key) ? det[key]?.[id] : undefined;
        if (!rec) { done.delete(ak); continue; }
        if (f.type === "chips") {
          const mine = seenDet[ak], drop = arr(rec[id]).filter((o) => mine?.get(o) && !arr(v).includes(o));
          drop.forEach((o) => mine.delete(o));
          if (drop.length) { rec[id] = arr(rec[id]).filter((o) => !drop.includes(o)); n++; }
          if (!arr(rec[id]).length) done.delete(ak);
        } else if (f.type === "naranjo") {
          if (rec.assess) { done.delete(ak); seenDet[ak]?.clear?.(); continue; } // ยืนยันในแบบประเมินแล้ว — แก้ SOAP ทีหลังไม่ลบคำตอบ
          const mine = seenDet[ak], cur = Array.from({ length: NARANJO_QUESTIONS.length }, (_, i) => arr(rec.naranjo)[i] ?? "");
          let changed = false;
          [...(mine ?? [])].forEach(([i, a]) => { if (a && arr(v)[i] !== a && cur[i] === a) { cur[i] = ""; mine.delete(i); changed = true; } });
          if (changed) { rec.naranjo = cur; n++; }
          if (!cur.some(Boolean)) done.delete(ak);
        } else if ((v === undefined || v === "") && autoDet[ak] !== undefined) {
          if (rec[id] === autoDet[ak]) { rec[id] = ""; n++; }
          delete autoDet[ak]; done.delete(ak);
        }
      }
      for (const key of keys) {
        const src = det[key];
        if (!src) continue;
        const rec = detRec(key);
        for (const f of DRP_DETAIL_FORMS[key].fields) {
          const v = src[f.id];
          if (v === undefined) continue;
          const ak = `${key}.${f.id}`;
          if (f.type === "chips") {
            const seen = seenDet[ak] ?? (seenDet[ak] = new Map()); // ตัวเลือก → ระบบเป็นผู้เติมหรือไม่
            const cur = arr(rec[f.id]);
            const add = arr(v).filter((o) => f.options.includes(o) && !seen.has(o) && !cur.includes(o));
            arr(v).forEach((o) => { if (!seen.has(o)) seen.set(o, add.includes(o)); }); // ที่ผู้ใช้เลือกเองจะไม่ถูกเอาออกตาม SOAP
            if (add.length) { rec[f.id] = f.options.filter((o) => cur.includes(o) || add.includes(o)); n++; done.add(ak); }
          } else if (f.type === "seg") {
            if (!f.options.includes(v) || rec[f.id] === v) continue;
            if (rec[f.id] && rec[f.id] !== autoDet[ak] && !isPre(key, f)) continue;
            rec[f.id] = v; autoDet[ak] = v; n++; done.add(ak);
          } else if (f.type === "naranjo") {
            // ตอบให้เฉพาะข้อที่ยังว่าง และไม่ตอบซ้ำข้อที่ระบบเคยเติม (ผู้ใช้ล้าง/แก้เองแล้วไม่ถูกเติมกลับ)
            const seen = seenDet[ak] ?? (seenDet[ak] = new Map());
            const cur = Array.from({ length: NARANJO_QUESTIONS.length }, (_, i) => arr(rec.naranjo)[i] ?? "");
            let changed = false;
            arr(v).forEach((a, i) => { if (!a || seen.has(i)) return; if (cur[i]) seen.set(i, ""); else { cur[i] = a; changed = true; seen.set(i, a); } });
            if (changed) {
              rec.naranjo = cur; n++; done.add(ak);
              if (!model.interventions.has(INT.NARANJO)) { model.interventions.add(INT.NARANJO); auto.naranjoInt = true; renderInt(); }
            }
          } else if (f.type === "text" || f.type === "number") {
            const val = f.type === "number" ? String(Math.max(f.min ?? 0, Math.min(f.max ?? 99, Number(v)))) : String(v).slice(0, f.max ?? 200);
            const cur = str(rec[f.id]).trim();
            if (!val || cur === val || (cur && cur !== autoDet[ak] && !isPre(key, f))) continue;
            rec[f.id] = val; autoDet[ak] = val; n++; done.add(ak);
          }
        }
      }
      if (n) detailsKey = "\u0000";
      return n;
    }
    /** ข้อที่ระบบเลือกให้ตามแบบประเมิน (Naranjo / เทคนิคการใช้ยา) ที่อ่านจาก SOAP → เอาออกเมื่อแบบประเมินว่างแล้วและ SOAP ไม่ได้เขียนถึง */
    function dropAutoInts(r) {
      let n = 0;
      const drop = (v) => { if (model.interventions.delete(v)) n++; };
      if (auto.naranjoInt && !arr(model.drpDetails.ADR?.naranjo).some(Boolean) && !r.intKeys.includes("NARANJO")) { drop(INT.NARANJO); auto.naranjoInt = false; }
      // ผู้ใช้กดถอดอุปกรณ์เอง แต่ SOAP ยังเขียนผลประเมินเทคนิคอยู่ → คง DRP/การจัดการไว้
      if (model.techChecks.length || techFromSoap(typedSoap(), { drugs: r.drugs }).length) return n;
      if (auto.techInt && !r.intKeys.includes("TECH_TEACH")) { drop(INT.TECH_TEACH); auto.techInt = false; }
      if (auto.techDrp && !r.drpKeys.includes("ADHERENCE")) {
        if (JSON.stringify(model.drpDetails.ADHERENCE ?? {}) === auto.techDrp && model.drpCategories.delete(DRP.ADHERENCE)) { forgetDetail("ADHERENCE"); n++; }
        auto.techDrp = ""; techAutoDrp = false;
      }
      return n;
    }
    /** เช็กลิสต์เทคนิคการใช้ยาเทคนิคพิเศษจาก SOAP: เปิดอุปกรณ์ที่พูดถึง + ตอบเฉพาะข้อที่ยังว่าง
     *  (อุปกรณ์/ข้อที่ผู้ใช้เอาออกหรือล้างเองจะไม่ถูกเติมกลับ — เหมือน Naranjo) */
    function applyTech(r) {
      const list = techFromSoap(typedSoap(), { drugs: r.drugs });
      if (!list.length && !auto.techDev?.size) return 0;
      const seenDev = auto.techDev ?? (auto.techDev = new Set());
      const seenCell = auto.techCell ?? (auto.techCell = new Map());
      let n = 0;
      // SOAP เปลี่ยน → ล้างคำตอบที่ระบบเคยเติมและไม่ตรงแล้ว · อุปกรณ์ที่ระบบเปิดและไม่เหลือคำตอบ → เอาออก
      for (const [k, v] of [...seenCell]) {
        const [dev, ph, i] = k.split("."), now = list.find((x) => x.device === dev)?.[ph][i] ?? "", c = techRec(dev);
        if (!v || now === v || arr(c?.[ph])[i] !== v) continue;
        c[ph] = arr(c[ph]).map((x, m) => (m === Number(i) ? "" : x)); seenCell.delete(k); n++;
      }
      for (const dev of [...seenDev]) {
        const c = techRec(dev);
        if (!c || list.some((x) => x.device === dev) || !auto.techMine?.has(dev) || [...arr(c.pre), ...arr(c.post)].some(Boolean)) continue;
        model.techChecks.splice(model.techChecks.indexOf(c), 1); seenDev.delete(dev); n++;
      }
      for (const t of list) {
        let c = techRec(t.device);
        if (!c) {
          if (seenDev.has(t.device) || model.techChecks.length >= MAX_TECH_CHECKS) continue;
          c = techStash[t.device] ?? { device: t.device, product: "", pre: [], post: [] };
          delete techStash[t.device];
          model.techChecks.push(c); n++; (auto.techMine ??= new Set()).add(t.device);
        }
        seenDev.add(t.device);
        if (!str(c.product).trim() && t.product) c.product = t.product;
        const len = TECH_BY_KEY[t.device].steps.length;
        for (const ph of ["pre", "post"]) {
          const cur = Array.from({ length: len }, (_, i) => arr(c[ph])[i] ?? "");
          let changed = false;
          t[ph].forEach((v, i) => {
            const k = `${t.device}.${ph}.${i}`;
            if (!v || seenCell.has(k)) return;
            if (cur[i]) seenCell.set(k, ""); else { cur[i] = v; changed = true; seenCell.set(k, v); }
          });
          if (changed) { c[ph] = cur; n++; }
        }
      }
      if (n) {
        if (!model.techChecks.length) { if (auto.techTag && !r.riskKeys.includes("TECH")) model.riskTags.delete(RISK.TECH); auto.techTag = false; }
        else if (!model.riskTags.has(RISK.TECH)) { model.riskTags.add(RISK.TECH); auto.techTag = true; }
        // ข้อที่เลือกให้เพราะผลประเมินเทคนิคที่อ่านจาก SOAP → จำไว้ จะได้เอาออกเมื่อ SOAP ไม่ได้เขียนแล้ว
        const hadInt = model.interventions.has(INT.TECH_TEACH), hadDrp = model.drpCategories.has(DRP.ADHERENCE);
        renderTech(); techAuto();
        if (!hadInt && model.interventions.has(INT.TECH_TEACH)) auto.techInt = true;
        if (!hadDrp && model.drpCategories.has(DRP.ADHERENCE)) auto.techDrp = JSON.stringify(model.drpDetails.ADHERENCE ?? {});
      }
      return n;
    }
    soapHas = (ak, o) => !!auto.detSeen?.[ak]?.has(o);
    /** DRP ที่ SOAP ไม่ได้เขียนแล้วและผู้ใช้ไม่ได้กรอกเอง → ล้างรายละเอียดเดิม ไม่ให้ติดไปกับเคส/ข้อความถัดไป */
    function forgetDetail(key) {
      delete model.drpDetails[key];
      for (const o of [preSeen, preAuto, auto.det, auto.detSeen]) for (const ak of Object.keys(o ?? {})) if (ak.startsWith(`${key}.`)) delete o[ak];
      for (const ak of [...(auto.detDone ?? [])]) if (ak.startsWith(`${key}.`)) auto.detDone.delete(ak);
    }
    /** ผู้ใช้กรอก/แก้รายละเอียดของ DRP นี้เอง (ต่างจากที่ระบบเติม) */
    const userDetail = (key) => (DRP_DETAIL_FORMS[key]?.fields ?? []).some((f) => userField(key, f));
    function userField(key, f) {
      const rec = model.drpDetails[key];
      if (!rec || !f) return false;
      const ak = `${key}.${f.id}`, v = rec[f.id];
      if (f.type === "chips") return arr(v).some((o) => !auto.detSeen?.[ak]?.get(o) && !(preSeen[ak]?.get(o) && !preUser.has(ak)));
      if (f.type === "naranjo") return arr(v).some((a, i) => a && auto.detSeen?.[ak]?.get(i) !== a);
      return !!str(v).trim() && v !== auto.det?.[ak] && !isPre(key, f);
    }
    /** ช่องค่าทางคลินิก ↔ SOAP: เพิ่มค่าใหม่ · ค่าเปลี่ยนใน SOAP = แทนที่ตัวเดิม · ค่าที่หายไป = เอาออก (ค่าที่ผู้ใช้พิมพ์/แก้เองไม่แตะ) */
    const valName = (v) => v.replace(/\s*\d.*$/, "").toLowerCase();
    function syncValues(list, filled) {
      const mine = auto.values ?? (auto.values = new Map()); // ชื่อค่า → ข้อความที่ระบบใส่ไว้
      const parts = el.values.value.split(/\s*[,;]\s*/).filter(Boolean), before = parts.join(", ");
      const want = new Map(list.map((v) => [valName(v), v]));
      for (const [k, old] of [...mine]) {
        const v = want.get(k), at = parts.indexOf(old);
        if (v === old) continue;
        if (at >= 0) { if (v) parts[at] = v; else parts.splice(at, 1); }
        if (v && at >= 0) mine.set(k, v); else mine.delete(k);
      }
      for (const [k, v] of want) {
        if (mine.has(k) || parts.some((x) => valName(x) === k)) continue;
        parts.push(v); mine.set(k, v);
      }
      const next = parts.join(", ");
      if (next === before || next.length > 300) return;
      el.values.value = next; filled.push(el.values);
      const info = patientInfoFromText(next);
      for (const [k, f] of PT) if (el[k].dataset.auto === "text" && info[f] == null) { el[k].value = ""; delete el[k].dataset.auto; }
      fillPatient(info, "text").forEach((k) => filled.push(el[k]));
      syncVal();
    }
    function applySoap() {
      const r = parse();
      const filled = [];
      let pruned = false; // เอาค่าที่ไม่มีใน SOAP แล้วออก (เฉพาะค่าที่ระบบเติมและผู้ใช้ยังไม่แก้)
      const setField = (node, key, val, evt = "input") => {
        if (!val && auto[key] && key !== "date") {
          if (node.value === auto[key]) { node.value = ""; node.dispatchEvent(new Event(evt, { bubbles: true })); pruned = true; }
          delete auto[key]; return;
        }
        if (!val || node.value === val || !own(node, key)) return;
        node.value = val; auto[key] = val; node.dispatchEvent(new Event(evt, { bubbles: true })); filled.push(node);
      };
      setField(el.an, "an", r.an ? normalizeAn(r.an) : "");
      if (r.serviceDate) setField(el.date, "date", r.serviceDate, "change");
      setField(el.ward, "ward", r.ward && wardsList().includes(r.ward) ? r.ward : "", "change");
      // ยาเสริมที่ระบบเพิ่มจาก SOAP และไม่ได้เขียนไว้แล้ว → เอาออก
      const [first = "", ...rest] = r.drugs, xs = r.drpKeys.includes("DDI") || !multiDrug ? [] : rest;
      const seenX = auto.extra ?? (auto.extra = new Set());
      for (const k of [...seenX]) {
        if (xs.some((d) => d.toLowerCase() === k)) continue;
        const at = model.extraDrugs.findIndex((x) => x.toLowerCase() === k);
        if (at >= 0) { model.extraDrugs.splice(at, 1); seenX.delete(k); pruned = true; }
      }
      setField(el.drug, "drug", first);
      for (const d of xs) {
        const k = d.toLowerCase();
        if (seenX.has(k) || k === el.drug.value.toLowerCase() || model.extraDrugs.some((x) => x.toLowerCase() === k)) continue;
        seenX.add(k); model.extraDrugs.push(d); pruned = true;
      }
      syncValues(r.clinicalValues, filled);
      setField(el.note, "note", r.note.slice(0, 1500));
      // แท็ก/DRP/การจัดการ: เพิ่มเฉพาะที่เพิ่งอ่านเจอ (ที่ผู้ใช้เอาออกเองแล้วจะไม่ถูกเติมกลับ)
      const addKeys = (name, set, list, keys, node) => {
        const seen = auto[name] ?? (auto[name] = new Set());
        let n = 0;
        // ข้อที่ระบบเคยเลือกให้แต่ SOAP ไม่ได้เขียนแล้ว → เอาออก (DRP ที่ผู้ใช้กรอกรายละเอียดเองคงไว้)
        [...seen].filter((k) => !keys.includes(k)).forEach((k) => {
          const key = `${name}:${k}`, v = label(list, k)?.value, mine = auto.addSrc?.[key] !== undefined;
          if (auto.blocked?.delete(key)) { seen.delete(k); delete auto.addSrc?.[key]; return; }
          if (!mine) { seen.delete(k); return; }
          if (!set.has(v) || (name === "drp" && userDetail(k))) return;
          set.delete(v); seen.delete(k); delete auto.addSrc[key]; pruned = true;
          if (name === "drp") forgetDetail(k);
        });
        keys.forEach((k) => {
          if (seen.has(k)) return;
          seen.add(k);
          // เคยเอาออกซ้ำ ๆ จากเหตุผลเดียวกัน → ไม่เติมให้ (ชิปยังแสดงให้ "↺ ใส่กลับ" ได้)
          const key = `${name}:${k}`, ph = learnPhrase(r.src?.[key]);
          if (soapLearnBlocked(key, ph)) { (auto.blocked ??= new Set()).add(key); (auto.addSrc ??= {})[key] = ph; return; }
          const v = label(list, k)?.value; if (v && !set.has(v)) { set.add(v); n++; (auto.addSrc ??= {})[key] = ph; }
        });
        if (n) filled.push(node);
      };
      addKeys("risk", model.riskTags, RISK_TAGS, r.riskKeys, el.risk);
      addKeys("drp", model.drpCategories, DRP_CATEGORIES, r.drpKeys, el.drp);
      addKeys("int", model.interventions, INTERVENTIONS, r.intKeys, el.int);
      const setOne = (key, val, cur, apply, node) => {
        // SOAP ไม่ระบุแล้ว → กลับเป็นค่าก่อนที่ระบบเติม (ถ้าผู้ใช้ยังไม่ได้เปลี่ยนเอง)
        if (!val) { if (auto[key] && cur === auto[key]) { apply(auto[`${key}Was`]); pruned = true; } delete auto[key]; return; }
        if (val === auto[key] || val === cur) return;
        if (cur !== auto[key]) auto[`${key}Was`] = cur;
        auto[key] = val; apply(val); if (node) filled.push(node);
      };
      setOne("src", r.detectionSource, model.detectionSource, (v) => { model.detectionSource = v; });
      if (model.detectionSource === "Consult" && r.consultFrom && !model.drpDetails.CONSULT?.from) detRec("CONSULT").from = r.consultFrom;
      if (r.outcomeStatus && soapLearnBlocked("out", learnPhrase(r.src?.out))) (auto.blocked ??= new Set()).add("out");
      else setOne("outcome", r.outcomeStatus, model.outcomeStatus, (v) => { (auto.addSrc ??= {}).out = learnPhrase(r.src?.out); model.outcomeStatus = v; }, el.outcome);
      setOne("sev", r.severityLevel, model.severityLevel, (v) => { model.severityLevel = v; }, el.sev);
      // รายละเอียดของ DRP / กิจกรรมที่เลือกอยู่ (ขนาดยา, DDI, ADR, Med Rec, ให้คำปรึกษาก่อนจำหน่าย ฯลฯ) จากเนื้อหา SOAP
      const detN = applyDetails(r);
      if (detN) filled.push(el.drpDet);
      if (applyTech(r)) filled.push(el.tech);
      if (dropAutoInts(r)) pruned = true;
      if (pruned) { renderTech(); }
      r.detailFilled = auto.detDone?.size ?? 0;
      if (filled.includes(el.drp) || filled.includes(el.int)) armFold();
      if (filled.length || pruned || r.drugs.length > 1) {
        detailsKey = "\u0000";
        renderSource(); renderRisk(); renderDrp(); renderInt(); renderOutcome(); renderSev(); renderHl(); renderExtraDrugs();
        [el.date, el.an, el.ward, el.drug, el.drp, el.int].forEach(clearInvalid);
        updateSections();
        filled.forEach(flash);
      }
      paintChips(r);
      syncLink();
      renderCheck();
      if (filled.length || pruned) root.dispatchEvent(new CustomEvent("smart-applied", { bubbles: true, detail: r }));
    }
    /* ---------- 🔎 ตรวจทาน SOAP: คำพิมพ์ผิด (บอกช่อง S/O/A/P) + ข้อมูลไม่ตรงกับฟอร์ม ---------- */
    const ckEl = $(`#${p}-se-check`, root);
    const defEl = $(`#${p}-se-default`, root);
    let ckList = [];
    const ckFormVals = () => ({ an: el.an.value.trim(), drugs: drugList(), drpCategories: [...model.drpCategories], interventions: [...model.interventions], severityLevel: model.severityLevel || 0, outcomeStatus: model.outcomeStatus || "", ward: el.ward.value, values: el.values.value, age: ptVal("age"), weight: ptVal("wt"), crcl: ptVal("crcl"), naranjo: model.drpDetails.ADR ? naranjoScore(model.drpDetails.ADR.naranjo) : null });
    const rawSoap = () => Object.fromEntries(SOAP_KEYS.map((k) => [k.id, soapEl[k.id].value])); // ข้อความตามที่พิมพ์ (ตำแหน่งตรงกับในช่อง)
    unstated = () => (SOAP_KEYS.some((k) => soapEl[k.id].value.trim()) ? { outcome: !picked.outcome && !lastParse?.outcomeStatus, severity: !picked.severity && !lastParse?.severityLevel, said: saidNow()?.said } : {});
    const computeCheck = () => {
      const s = typedSoap();
      if (!SOAP_KEYS.some((k) => s[k.id])) return [];
      const typos = soapTypos(Object.fromEntries(Object.entries(rawSoap()).map(([k, t]) => [k, maskDraft(t, draftLines)])), { drugs: masterDrugs(), ignore: ckIgnore });
      const conf = lastParse ? soapConflicts(lastParse, ckFormVals(), s).filter((c) => !ckIgnore.has(`conf:${c.key}`)) : [];
      return [...typos, ...conf];
    };
    soapIssues = () => computeCheck();
    function renderCheck() {
      ckList = computeCheck();
      const html = checkListHtml(ckList, rawSoap());
      if (ckEl.dataset.html !== html) { ckEl.innerHTML = html; ckEl.dataset.html = html; }
      ckEl.hidden = !ckList.length;
      // ป้ายจำนวนจุดที่ควรตรวจบนช่อง S/O/A/P ที่มีปัญหา
      SOAP_KEYS.forEach((k) => {
        const n = ckList.filter((x) => x.field === k.id && x.kind !== "conflict").length, cell = soapEl[k.id].closest(".soap-cell"), b = cell.querySelector(".soap-warn");
        cell.classList.toggle("has-issue", n > 0);
        b.hidden = !n; if (n) b.innerHTML = `${ico("alert")} ${n} จุด`;
      });
      // SOAP ไม่ได้ระบุผลตอบรับ/ความรุนแรง แต่ฟอร์มมีค่าเริ่มต้น → บอกให้รู้ว่าจะติดไปกับบันทึกและ HOSxP
      const s = typedSoap(), miss = [];
      if ((s.assessment || s.plan) && lastParse && (lastParse.drpKeys.length || lastParse.intKeys.length)) {
        if (unstated().outcome && model.outcomeStatus) miss.push(`ผลตอบรับ “${outcomeMeta(model.outcomeStatus).th ?? model.outcomeStatus}”`);
        if (unstated().severity && model.severityLevel) miss.push(`ความรุนแรงระดับ ${model.severityLevel}`);
      }
      // เขียน A แล้วแต่อ่านชื่อยา/DRP ไม่พบ → บอกให้เลือกเอง (ไม่ปล่อยให้ว่างเงียบ ๆ)
      const lost = [], a = s.assessment ?? "";
      if (lastParse && a.trim().length >= 8 && !/ไม่(?:มี|พบ)\s*(?:ปัญหา|drps?\b|drug.related)|(?<!ไม่)เหมาะสม(?:แล้ว|ดี)?|med\s*-?\s*rec|ทบทวนยาเดิม|จำหน่าย|discharge/i.test(a)) {
        if (!lastParse.drugs.length && !drugList().length) lost.push((lastParse.offList ?? []).length ? "ชื่อยาในบัญชียา รพ." : "ชื่อยา (ถ้าไม่มีในบัญชียา รพ. ให้พิมพ์เองในช่องชื่อยา)");
        if (!lastParse.drpKeys.length && !model.drpCategories.size) lost.push("ปัญหา DRP");
      }
      const lostHtml = lost.length ? `<span data-soap-lost>${ico("alert")} <b>อ่านไม่พบจาก A:</b> ${escapeHtml(lost.join(" และ "))} — กรุณาเลือกเองในฟอร์ม</span>${!drugList().length ? (lastParse.offList ?? []).map((w) => `<button type="button" class="snippet-chip" data-use-drug="${escapeHtml(w)}">＋ ใช้ชื่อยา “${escapeHtml(w)}” ตามที่พิมพ์</button>`).join("") : ""}` : "";
      const note = lostHtml + (miss.length ? `<span>${ico("bulb")} อ่านไม่พบใน SOAP: ${escapeHtml(miss.join(" และ "))} — เป็นค่าเริ่มต้นของฟอร์ม จะบันทึกตามนี้ แต่<b>ยังไม่ใส่ในข้อความ HOSxP</b> จนกว่าจะพิมพ์ใน P เลือกในฟอร์ม หรือกดยืนยัน</span><button type="button" class="snippet-chip" data-def-ok>✓ ถูกต้อง</button>` : "");
      if (defEl.dataset.html !== note) { defEl.innerHTML = note; defEl.dataset.html = note; }
      defEl.hidden = !note;
    }
    defEl.addEventListener("click", (e) => {
      const use = e.target.closest("[data-use-drug]");
      if (use) {
        el.drug.value = use.dataset.useDrug; flash(el.drug);
        el.drug.dispatchEvent(new Event("input", { bubbles: true })); el.drug.dispatchEvent(new Event("change", { bubbles: true }));
        renderCheck();
        return;
      }
      if (!e.target.closest("[data-def-ok]")) return;
      picked.outcome = true; picked.severity = true; renderCheck();
      toast("ยืนยันแล้ว — จะใส่ผลตอบรับและความรุนแรงในข้อความ HOSxP", "success", { duration: 1800 });
    });
    let ckRaf = 0;
    soapCheckHook = () => { cancelAnimationFrame(ckRaf); ckRaf = requestAnimationFrame(renderCheck); };
    ckEl.addEventListener("click", (e) => {
      if (e.target.closest("[data-ck-all]")) {
        const { soap, n } = applyAllFixes(rawSoap(), ckList);
        SOAP_KEYS.forEach((k) => { if (soap[k.id] !== soapEl[k.id].value) { soapEl[k.id].value = soap[k.id]; flash(soapEl[k.id]); soapEl[k.id].dispatchEvent(new Event("input", { bubbles: true })); } });
        clearTimeout(seTimer); applySoap();
        toast(`แก้คำทั่วไป ${n} จุดแล้ว — ชื่อยาและตัวเลขต้องตรวจทีละข้อ`, "success", { duration: 2200 });
        return;
      }
      const b = e.target.closest("[data-ck-fix],[data-ck-use],[data-ck-show],[data-ck-skip]");
      if (!b) return;
      const x = ckList[Number(b.dataset.ckFix ?? b.dataset.ckUse ?? b.dataset.ckShow ?? b.dataset.ckSkip)];
      if (!x) return;
      const t = x.field ? soapEl[x.field] : null;
      if (b.dataset.ckFix != null && t) {
        const next = applyTypoFix(t.value, x);
        if (next == null) { toast("ข้อความเปลี่ยนไปแล้ว — ตรวจใหม่อีกครั้ง", "warn", { duration: 1800 }); renderCheck(); return; }
        t.value = next;
        flash(t);
        t.dispatchEvent(new Event("input", { bubbles: true }));
        clearTimeout(seTimer); applySoap();
        toast(`แก้ “${x.word}” → “${x.suggest}” ในช่อง ${x.letter} แล้ว`, "success", { duration: 1600 });
      } else if (b.dataset.ckUse != null && x.fix) {
        if (x.fix.sev) { model.severityLevel = x.fix.sev; renderSev(); flash(el.sev); }
        if (x.fix.ward) { el.ward.value = x.fix.ward; el.ward.dispatchEvent(new Event("change", { bubbles: true })); flash(el.ward); }
        if (x.fix.pt) { const [k, v] = x.fix.pt; el[k].value = String(v); el[k].dispatchEvent(new Event("input", { bubbles: true })); flash(el[k]); }
        if (x.fix.value) {
          const [from, to] = x.fix.value;
          el.values.value = el.values.value.split(/\s*[,;]\s*/).filter(Boolean).map((v) => (v === from ? to : v)).join(", ");
          (auto.values ??= new Map()).set(valName(to), to);
          el.values.dispatchEvent(new Event("input", { bubbles: true })); flash(el.values);
        }
        if (x.fix.outcome) { model.outcomeStatus = x.fix.outcome; renderOutcome(); flash(el.outcome); }
        updateSections();
        root.dispatchEvent(new CustomEvent("smart-applied", { bubbles: true, detail: lastParse }));
        renderCheck();
      } else if (b.dataset.ckShow != null && t) {
        t.focus({ preventScroll: true }); t.setSelectionRange(x.start, x.end); t.scrollIntoView({ behavior: "smooth", block: "center" });
      } else if (b.dataset.ckSkip != null) {
        ckIgnore.add(x.kind === "conflict" ? `conf:${x.key}` : x.id);
        renderCheck();
      }
    });
    // กำลังกดปุ่มอยู่ → รอปล่อยนิ้วก่อน (วาดฟอร์มใหม่ระหว่างกด = การแตะครั้งนั้นหาย)
    const applyWhenFree = () => afterPointer(() => { if (seTimer) { clearTimeout(seTimer); seTimer = 0; applySoap(); } });
    SOAP_KEYS.forEach((k) => {
      const t = soapEl[k.id];
      t.addEventListener("focus", () => { lastSoap = t; });
      t.addEventListener("input", () => { clearTimeout(seTimer); seTimer = setTimeout(applyWhenFree, 700); });
      t.addEventListener("blur", () => { clearTimeout(seTimer); seTimer = -1; applyWhenFree(); });
    });
    // บันทึก/คัดลอกทันทีหลังพิมพ์ → อ่านข้อความล่าสุดก่อน (บางเครื่องกดปุ่มแล้วช่องพิมพ์ยังไม่เสียโฟกัส)
    flushSoap = () => { if (seTimer) { clearTimeout(seTimer); seTimer = 0; applySoap(); } };
    // 🎤 พูดแทนพิมพ์ลงช่องที่เลือกอยู่ (js/voice.js)
    voice = attachVoice({
      mic: se.mic, panel: $(`#${p}-se-voice`, root), target: () => lastSoap, drugs: () => drugCatalog(),
      label: (t) => ({ subjective: "S", objective: "O", assessment: "A", plan: "P" })[Object.keys(soapEl).find((k) => soapEl[k] === t)] ?? "",
      onText: () => applySoap(), toast,
    });
    el.smart = soapEl.subjective;
    el.soap = soapEl;
  }

  renderAll();
  if (opts.initial) setValues(opts.initial);

  return { flushSoap: () => flushSoap(), unstated: () => unstated(), el, model, read, validate, reset, setValues, patch, fillPatient, renderMasterOptions, renderFavorites, renderMyPresets, editingId, anLookup, drugList, ruleIssues, isRuleAcked: (m) => rulesAck.has(m), isDateManual: () => dateManual, refreshDetails: () => { renderDetails(); syncVal(); },
    /** ชิปของงานที่เลือกในแถบ "วันนี้จะทำอะไร" — few = พับชิปที่ไม่เกี่ยวข้อง (แตะ ＋ เพื่อดูครบ) */
    workChips: ({ add, drop, few = "" }) => {
      const sets = { risk: model.riskTags, drp: model.drpCategories, int: model.interventions };
      for (const [k, set] of Object.entries(sets)) { arr(drop?.[k]).forEach((x) => set.delete(x)); arr(add?.[k]).forEach((x) => set.add(x)); }
      focus = few; riskAll = false; techAll = false; detailsKey = "\u0000";
      if (few) Object.values(fold).forEach((f) => { f.armed = true; }); else disarmFold();
      renderRisk(); renderDrp(); renderInt(); renderTech(); updateSections();
    },
    /** เปิดเช็กลิสต์อุปกรณ์เดิมแบบว่าง (ประเมินซ้ำ) */
    openTech: (checks, drug) => {
      el.drug.value = drug ?? "";
      ["input", "change"].forEach((t) => el.drug.dispatchEvent(new Event(t, { bubbles: true })));
      checks.forEach((c) => { addTechDevice(c.device); const r = techRec(c.device); if (r && c.product) r.product = c.product; });
      renderTech();
      setTimeout(() => el.tech.scrollIntoView({ block: "start" }), 80);
    },
    readSoap: () => readSoap(), typedSoap: () => typedSoap(), setSoap: (v) => setSoap(v), soapFeedback: () => soapFeedback(), soapDraft: () => soapDraft, soapIssues: () => soapIssues(), hasSoap: () => ["subjective", "objective", "assessment", "plan"].some((k) => readSoap()[k]) };
}

/* =====================================================================
 * Tab 1 controller
 * ===================================================================== */
export function init(appCtx) {
  ctx = appCtx;
  const panel = document.getElementById("tab-log");
  panel.innerHTML = `
    <div class="flex flex-wrap items-end justify-between gap-2 mb-3">
      <div>
        <h2 class="text-lg sm:text-xl font-extrabold tracking-tight">บันทึกการบริบาล</h2>
        <p class="ql-sub text-sm text-slate-500">Quick DRP & Care Log — แตะชิปเพื่อบันทึกให้เสร็จภายใน 1 นาที</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button type="button" id="qlStepToggle" class="btn btn-ghost btn-sm" aria-pressed="false" title="แสดงฟอร์มทีละขั้น: ผู้ป่วย → ยา → ปัญหา → ผลลัพธ์">${ico("steps")} ทีละขั้น</button>
        <button type="button" id="qlResetBtn" class="btn btn-ghost btn-sm">${ico("undo")} ล้างฟอร์ม</button>
      </div>
    </div>
    ${workBarHtml()}
    <section id="qlFollow" class="ql-follow mb-3" aria-label="ผู้ป่วยที่ต้องติดตามวันนี้" hidden></section>
    <div id="qlDraftBanner" aria-live="polite"></div>
    <div id="qlCtxBar" class="ql-ctx-bar no-present" aria-hidden="true" inert></div>
    <form id="quickLogForm" novalidate autocomplete="off">
      <nav id="qlStepDots" class="step-nav mb-3" aria-label="ขั้นตอนการบันทึก" hidden>
        <ol class="step-dots">${STEPS.map((st, i) => `<li><button type="button" class="step-dot" data-goto="${i + 1}"><span class="step-no">${i + 1}</span><span class="step-name">${st}</span></button></li>`).join("")}</ol>
      </nav>
      <div id="quickLogFields"></div>
      <div id="qlStepNav" class="flex gap-2 mt-3" hidden>
        <button type="button" id="qlStepPrev" class="btn btn-ghost flex-1">← ย้อนกลับ</button>
        <button type="button" id="qlStepNext" class="btn btn-teal flex-1">ถัดไป →</button>
      </div>
      <div class="action-bar mt-4 grid grid-cols-1 gap-2">
        <div id="qlProgress" class="ql-progress" title="แตะเพื่อไปยังช่องที่ยังไม่ได้กรอก">
          <span class="ql-progress-track" aria-hidden="true"><span class="ql-progress-fill"></span></span>
          <span class="ql-progress-text" aria-live="polite"></span>
          <span class="ql-miss" role="group" aria-label="ช่องบังคับที่ยังไม่ได้กรอก — แตะเพื่อไปยังช่องนั้น"></span>
          <span class="ql-kbd">Ctrl + Enter = บันทึก</span>
        </div>
        <button type="submit" id="qlSubmitPrimary" class="btn btn-primary text-base">${ico("save")} บันทึกเคส</button>
      </div>
      <p id="qlBatchNote" class="mt-2 text-xs text-sky-800 bg-sky-50 border border-sky-100 rounded-xl px-3 py-2" hidden></p>
      <details id="qlPreview" class="ql-preview mt-3">
        <summary>${ico("eye")} ดูข้อความสำหรับ HOSxP ก่อนบันทึก <span class="font-normal text-slate-500">(ตรวจความถูกต้อง)</span></summary>
        <pre id="qlPreviewText" class="copy-preview mt-2"></pre>
      </details>
    </form>`;
  form = createLogForm(document.getElementById("quickLogFields"), { presets: true, anLookup: true, multiDrug: true, smart: true });
  const fEl = form.el;
  work = createWorkMode(form, document.getElementById("qlWork"), { onSet: (id) => { if (id !== "full" && stepper.on) setStepper(false); persistDraft(); scheduleProgress(); } });
  const clearForm = form.reset;
  form.reset = (o) => { clearForm(o); work.again(); };

  // AN lookup (debounced 220ms)
  const runLookup = debounce(() => lookupAn(), 220);
  form.el.anBanner.addEventListener("click", (e) => { if (e.target.closest("[data-an-retry]")) { lookupRetry.n = 0; lookupAn(); } });
  on("network", () => { if (state.network.online && lookupRetry.partial && committedAn(form.el.an) === lookupRetry.an) setTimeout(() => { if (committedAn(form.el.an) === lookupRetry.an) lookupAn(); }, 800); });
  fEl.an.addEventListener("input", () => {
    currentAlerts = [];
    currentAnLogs = [];
    lookedUpAn = "";
    scheduleFollow();
    if (!normalizeAn(fEl.an.value)) { fEl.anBanner.innerHTML = ""; runLookup.cancel(); return; }
    // กำลังพิมพ์แบบย่อ (69/49…) → ยังไม่ค้นประวัติ (AN ที่เติม 0 ระหว่างพิมพ์เป็นของผู้ป่วยคนอื่น) แสดงแค่ AN เต็มที่จะได้
    if (committedAn(fEl.an) === "" && isAnShorthand(fEl.an.value)) {
      runLookup.cancel();
      lookupSeq++;
      fEl.anBanner.innerHTML = `<p class="an-expand" role="status"><span aria-hidden="true">↳</span> AN <b class="tabular-nums">${escapeHtml(normalizeAn(fEl.an.value))}</b> <span>— กด Enter หรือแตะช่องถัดไปเพื่อยืนยัน</span></p>`;
      return;
    }
    runLookup();
  });
  fEl.drug.addEventListener("change", checkAllergyDrug);
  fEl.drug.addEventListener("input", debounce(checkAllergyDrug, 400));
  fEl.ward.addEventListener("change", () => { delete fEl.ward.dataset.auto; if (fEl.ward.value) setLastWard(fEl.ward.value); scheduleFollow(); });

  // ฉบับร่างอัตโนมัติ: ทุกการพิมพ์/แตะชิปในฟอร์ม → บันทึกร่างในเครื่อง (หน่วง 500ms)
  const fields = document.getElementById("quickLogFields");
  watchKeyboard(fields);
  // ปรับแป้นพิมพ์ช่อง AN ก่อนแป้นเปิด (แตะ) — ใช้ข้อมูล AN ล่าสุดเสมอ
  form.el.an.addEventListener("pointerdown", updateAnKeypad);
  ["input", "change", "click"].forEach((t) => fields.addEventListener(t, () => { persistDraft(); scheduleProgress(); schedulePreview(); }));
  document.getElementById("qlPreview").addEventListener("toggle", updatePreview);
  // Enter ในช่องข้อความบรรทัดเดียว = ไปช่องถัดไปที่ยังว่าง (ไม่บันทึกเคสโดยไม่ตั้งใจ — บันทึกใช้ Ctrl + Enter)
  fields.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.isComposing) return;
    const t = e.target;
    if (!(t instanceof HTMLInputElement) || ["checkbox", "radio", "button", "submit"].includes(t.type)) return;
    e.preventDefault();
    if (t === fEl.coNote) { fEl.cost?.focus(); return; }
    if (t === fEl.cost) { t.blur(); return; }
    const order = [fEl.date, fEl.an, fEl.ward, fEl.pharm, fEl.drug, fEl.values, fEl.note];
    const i = order.indexOf(t);
    if (i < 0) return;
    if (t === fEl.an) t.dispatchEvent(new Event("blur"));
    if (t === fEl.drug) t.dispatchEvent(new Event("change", { bubbles: true }));
    const next = order.slice(i + 1).find((n) => !n.value.trim()) ?? order[i + 1];
    next?.focus();
  });
  // แตะป้ายช่องที่ขาด → ไปยังช่องนั้นโดยตรง; แตะส่วนอื่นของแถบ → ไปช่องแรกที่ขาด
  // แถบบริบทลอย (AN · Ward · ยา) — แสดงเมื่อเลื่อนผ่านการ์ด "ผู้ป่วย & บริบท" ไปแล้ว ให้รู้ตลอดว่ากำลังบันทึกเคสไหน
  form.el.pend?.addEventListener("click", onPendClick);
  on("pending-logs", () => renderPend());
  // ย้ายไปไว้ใต้ <body>: แท็บมีแอนิเมชัน transform ซึ่งทำให้ position: fixed อ้างอิงแท็บแทนหน้าจอ
  document.body.appendChild(document.getElementById("qlCtxBar"));
  followDrugCard(fields.querySelector('[data-sec="drug"]'));
  const ctxSec = fields.querySelector('[data-sec="ctx"]');
  if (ctxSec) {
    // การ์ดผู้ป่วยพ้นขอบล่างของแถบหัวแอปแล้ว (หรือถูกซ่อนในโหมดทีละขั้น) → แสดงแถบบริบท
    let raf = 0;
    const check = () => {
      raf = 0;
      if (state.activeTab !== "log") return;
      const hdr = document.getElementById("appHeader")?.getBoundingClientRect().bottom ?? 0;
      const out = ctxSec.getBoundingClientRect().bottom < hdr + 4;
      if (out !== ctxOut) { ctxOut = out; updateCtxBar(); } else if (ctxOut) markCtxCur();
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(check); };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    fields.addEventListener("click", onScroll); // สลับขั้นในโหมดทีละขั้น
  }
  document.getElementById("qlCtxBar").addEventListener("click", (e) => {
    const j = e.target.closest("[data-jump]");
    if (j) {
      const sec = secOf(fields, j.dataset.jump);
      if (!sec) return;
      work.reveal(sec);
      const top = document.getElementById("qlCtxBar").getBoundingClientRect().bottom || 0;
      window.scrollTo({ top: Math.max(0, sec.getBoundingClientRect().top + window.scrollY - top - 8), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      haptic("tap");
      return;
    }
    if (!e.target.closest(".ql-ctx-btn") || !ctxSec) return;
    if (stepper.on) goStep(1, { scroll: false });
    const hdr = document.getElementById("appHeader")?.getBoundingClientRect().bottom ?? 0;
    window.scrollTo({ top: Math.max(0, ctxSec.getBoundingClientRect().top + window.scrollY - hdr - 8), behavior: "smooth" });
  });
  form.el.soapMiss?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-mi]");
    const m = b && form.el.soapMiss._miss?.[Number(b.dataset.mi)];
    if (m) jumpTo(m.node);
    const c = e.target.closest("[data-ci]");
    const x = c && form.el.soapMiss._ci?.[Number(c.dataset.ci)];
    if (x) jumpTo(issueNode(form.el, x));
  });
  fields.addEventListener("smart-applied", () => scheduleProgress());
  form.el.soapCopy?.addEventListener("click", (e) => {
    form.flushSoap(); form.soapDraft()?.sync();
    if (!form.hasSoap()) { toast("ยังไม่มีข้อความใน S/O/A/P", "warn"); form.el.soap?.subjective?.focus(); return; }
    copyTextWithFeedback(currentSoapText(), e.currentTarget, toast, "คัดลอก SOAP แล้ว — นำไปวางใน HOSxP ได้เลย");
  });
  document.getElementById("qlProgress").addEventListener("click", (e) => {
    const pill = e.target.closest("[data-miss]");
    const miss = pill && requiredStatus().find((i) => i.label === pill.dataset.miss && !i.ok);
    if (miss) jumpTo(miss.node); else focusFirstMissing();
  });
  // โหมดทีละขั้น
  document.getElementById("qlStepToggle").addEventListener("click", () => { if (!stepper.on) work.set("full"); setStepper(!stepper.on, { save: true }); });
  document.getElementById("qlStepPrev").addEventListener("click", () => goStep(stepper.cur - 1));
  document.getElementById("qlStepNext").addEventListener("click", () => nextStep());
  document.getElementById("qlStepDots").addEventListener("click", (e) => { const b = e.target.closest("[data-goto]"); if (b) goStep(Number(b.dataset.goto)); });
  // Ctrl/⌘ + Enter = บันทึกเคส (เฉพาะแท็บบันทึก และไม่มีหน้าต่างซ้อนเปิดอยู่)
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.isComposing) return;
    if (state.activeTab !== "log" || document.querySelector(".modal-root") || !isActive()) return;
    e.preventDefault();
    submit();
  });
  updateProgress();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") persistDraft.flush();
    else if (state.activeTab === "log") onShow(); // กลับมาเปิดแอปเช้าวันใหม่ (ไม่ได้สลับแท็บ) → วันที่ของฟอร์มว่างเป็นวันนี้
  });
  window.addEventListener("pagehide", () => persistDraft.flush());

  document.getElementById("quickLogForm").addEventListener("focusin", freshDate);
  document.getElementById("quickLogForm").addEventListener("submit", (e) => { e.preventDefault(); submit("primary"); });
  form.el.soapOnly?.addEventListener("click", saveSoapOnly);
  ctx.startSoapInLog = startSoapInLog;
  document.getElementById("qlResetBtn").addEventListener("click", () => { form.reset({ keepContext: false }); batch = { an: "", items: [], history: [] }; updateBatchNote(); goStep(1, { scroll: false }); writeDraftNow(); updateProgress(); updatePreview(); toast("ล้างฟอร์มแล้ว", "info", { duration: 1200 }); });

  // แถบ "ต้องติดตามวันนี้": แตะ AN → เริ่มบันทึกของ AN นั้นทันที
  document.getElementById("qlFollow").addEventListener("click", (e) => {
    const b = e.target.closest("[data-fan], [data-fact]");
    if (!b) return;
    if (b.dataset.fact === "today") { ctx.switchTab?.("today"); return; }
    if (normalizeAn(form.el.an.value) === b.dataset.fan) { form.el.drug.focus(); return; } // AN เดิม — ไม่ล้างสิ่งที่กรอกไว้
    prefillFromLog({ an: b.dataset.fan, ward: b.dataset.fward });
  });
  ["pending-logs", "work-logs", "soap-recent", "adr-logs", "master", "profile"].forEach((t) => on(t, scheduleFollow));
  on("master", () => form?.renderMasterOptions());
  on("logs", () => form?.renderFavorites());
  on("profile", () => { form?.renderMasterOptions(); applyDefaults({ onlyEmpty: true }); });
  ctx.prefillQuickLog = (log) => prefillFromLog({ work: "drp", ...log });
  ctx.startWork = startWork;
  ctx.suggestDrug = suggestDrugName;
}

/* ---------- แถบ "ต้องติดตามวันนี้" (DRP Pending + SOAP ถึงกำหนด ของหอที่มีสิทธิ์) ---------- */
const FOLLOW_MAX = 12;
function renderFollow() {
  const box = document.getElementById("qlFollow");
  if (!box || !form) return;
  const live = !!state.user && isActive() && (state.mode === "firebase" || state.mode === "demo");
  const list = live ? followUpAns().filter((g) => !g.ward || isWardAllowed(g.ward)) : [];
  if (!list.length) { box.hidden = true; box.innerHTML = ""; return; }
  const ward = form.el.ward.value || getLastWard();
  list.sort((a, b) => Number(b.ward === ward) - Number(a.ward === ward) || a.oldest.localeCompare(b.oldest) || a.an.localeCompare(b.an));
  const cur = normalizeAn(form.el.an.value);
  const chip = (g) => {
    const tip = [
      `AN ${g.an} • ${g.ward || "-"}`,
      ...g.pending.map((l) => `รอติดตาม: ${l.drugName} — ${l.drpCategories.join(", ") || "-"} (${formatServiceDate(l.serviceDate)})`),
      ...g.tasks.map((t) => t.text),
      g.soap ? `SOAP นัดติดตาม ${formatServiceDate(g.soap.followUpDate)}${g.soap.problem ? ` — ${g.soap.problem}` : ""}` : "",
      g.alerts.length ? `แพ้/ADR: ${g.alerts.map((a) => a.drug).join(", ")}` : "",
    ].filter(Boolean).join("\n");
    return `<button type="button" class="ql-follow-chip${g.an === cur ? " is-current" : ""}${g.alerts.length ? " has-adr" : ""}" data-fan="${escapeHtml(g.an)}" data-fward="${escapeHtml(g.ward || "")}" title="${escapeHtml(tip)}" aria-pressed="${g.an === cur}">
      <span class="ql-follow-an tabular-nums">AN ${escapeHtml(g.an)}</span>
      <span class="ql-follow-meta">${escapeHtml(g.ward || "-")}${g.pending.length ? ` • ${ico("hourglass")}${g.pending.length}` : ""}${g.soap ? ` • ${ico("cal")}` : ""}${g.tasks.length ? ` • ${ico("pin")}` : ""}${g.alerts.length ? ` • ${ico("ban")}` : ""}</span>
    </button>`;
  };
  box.hidden = false;
  box.innerHTML = `
    <div class="ql-follow-head">
      <span class="ql-follow-title">${ico("clip")} ต้องติดตามวันนี้ <b class="tabular-nums">${list.length}</b> ราย</span>
      <span class="ql-follow-hint">แตะ AN เพื่อเริ่มบันทึก • ${ico("hourglass")} รอผล ${ico("cal")} SOAP ถึงนัด ${ico("pin")} งานตามต่อ ${ico("ban")} แพ้ยา</span>
      <button type="button" class="ql-follow-all" data-fact="today">ดูทั้งหมด →</button>
    </div>
    <div class="ql-follow-list">${list.slice(0, FOLLOW_MAX).map(chip).join("")}${list.length > FOLLOW_MAX ? `<button type="button" class="ql-follow-chip ql-follow-more" data-fact="today">+${list.length - FOLLOW_MAX} ราย</button>` : ""}</div>`;
}
let followRaf = 0;
function scheduleFollow() { cancelAnimationFrame(followRaf); followRaf = requestAnimationFrame(renderFollow); }

/* ---------- แถบความครบถ้วนของช่องบังคับ ---------- */
/* ---------- ช่องที่ยังไม่ได้เติม (แจ้งใต้กล่อง SOAP) — ช่องบังคับ + S/O/A/P + รายละเอียดของ DRP/กิจกรรมที่เลือก + ค่าแล็บที่ควรมี ---------- */
/** ช่องรายละเอียดที่ไม่ต้องเตือน (มักทราบภายหลัง หรือไม่จำเป็นทุกเคส) */
const DETAIL_OPTIONAL = new Set(["ADR.assess", "MONITOR.result", "MEDERROR.prevention", "ADR.alternative", "ADR.adrOutcome", "DISCHARGE.followUp", "DISCHARGE.materials", "SELECTION.evidence", "DDI.management"]);
export function missingItems(v, f, soap) {
  const out = [];
  for (const i of requiredStatusOf(v, f)) if (!i.ok) out.push({ label: i.label, node: i.node, req: true });
  if (soap) for (const [k, l] of [["subjective", "S"], ["objective", "O"], ["assessment", "A"], ["plan", "P"]]) if (!str(soap[k]).trim()) out.push({ label: `SOAP ${l}`, node: f.soap?.[k] });
  const det = v.drpDetails ?? {};
  const keys = [...DRP_CATEGORIES.filter((d) => v.drpCategories.includes(d.value) && DRP_DETAIL_FORMS[d.key]).map((d) => d.key), ...Object.keys(ACTIVITY_FORMS).filter((k) => ACTIVITY_FORMS[k].when(v))];
  for (const key of keys) {
    const form = DRP_DETAIL_FORMS[key];
    const name = form.short ?? DRP_CATEGORIES.find((d) => d.key === key)?.short ?? key;
    const rec = det[key] ?? {};
    for (const fd of form.fields) {
      if (DETAIL_OPTIONAL.has(`${key}.${fd.id}`)) continue;
      if (key === "MEDREC" && ["discType", "intent"].includes(fd.id) && !(Number(rec.discrepancies) > 0)) continue;
      const val = rec[fd.id];
      const empty = fd.type === "chips" ? !arr(val).length : fd.type === "naranjo" ? !naranjoScore(val).answered : !str(val).trim();
      if (!empty) continue;
      out.push({ label: `${name}: ${fd.type === "naranjo" ? "Naranjo" : fd.label}`, node: f.drpDet?.querySelector(`[data-dk="${key}"][data-df="${fd.id}"]`) || f.drpDet?.querySelector(`[data-detail="${key}"]`) || f.drp });
    }
  }
  const text = `${v.clinicalValues} ${v.clinicalNote}`;
  if (v.riskTags.includes(RISK.RENAL) && !/(?<![a-z])(crcl|egfr|scr|cr)(?![a-z])/i.test(text) && v.crcl == null) out.push({ label: "ค่าไต (CrCl / SCr)", node: f.values });
  if (v.riskTags.includes(RISK.WARFARIN) && inrRelevant([v.drugName, f.xdrugs?.textContent ?? "", text].join(" ")) && !/(?<![a-z])inr(?![a-z])/i.test(text)) out.push({ label: "INR", node: f.values });
  if (v.riskTags.includes(RISK.PEDS) && v.patientWeight == null && !/น้ำหนัก|(?<![a-z])(kg|bw)(?![a-z])/i.test(text)) out.push({ label: "น้ำหนัก (เด็ก)", node: f.wt });
  return out;
}
function renderSoapMissing() {
  const box = form?.el.soapMiss;
  if (!box) return;
  const soap = form.readSoap?.();
  const mine = form.typedSoap?.() ?? {}, typed = soap && SOAP_BOXES.some((k) => str(mine[k]).trim()); // SOAP ที่มาจากฟอร์มล้วนไม่ต้องเตือน
  const v = typed ? form.read() : null;
  const list = typed ? missingItems(v, form.el, soap) : [];
  const issues = typed ? consistencyIssues(v) : [];
  const key = typed ? [list.map((m) => m.label).join("|") || "ok", ...issues.map((x) => x.msg)].join("‖") : "";
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box._miss = list;
  box._ci = issues;
  const ci = issues.length ? `<div class="se-ci"><span class="se-lead is-warn">${ico("compass")} ข้อมูลอาจขัดกัน ${issues.length} ข้อ — แตะเพื่อไปแก้</span>${issues.map((x, i) => `<button type="button" class="se-chip is-warn" data-ci="${i}">${escapeHtml(x.msg)}</button>`).join("")}</div>` : "";
  box.innerHTML = !typed ? "" : (list.length
    ? `<span class="se-lead is-miss">${ico("alert")} ยังไม่ได้เติม ${list.length} ช่อง — แตะเพื่อไปเติม</span>${list.map((m, i) => `<button type="button" class="se-chip is-miss${m.req ? " is-req" : ""}" data-mi="${i}">${escapeHtml(m.label)}</button>`).join("")}`
    : issues.length ? "" : `<span class="se-lead is-done">✓ เติมข้อมูลครบทุกส่วนแล้ว — ตรวจทานแล้วกดบันทึกเคส</span>`) + ci;
}
function requiredStatusOf(v, f) {
  return [
    { label: "วันที่", ok: isValidYmd(v.serviceDate) && v.serviceDate <= getTodayLocalDateString() && v.serviceDate >= "2000-01-01", node: f.date },
    { label: "AN", ok: !!v.an, node: f.an },
    { label: "Ward", ok: !!v.ward, node: f.ward },
    { label: "เภสัชกร", ok: !!v.pharmacistName, node: f.pharm },
    { label: "ชื่อยา", ok: !!v.drugName, node: f.drug },
    { label: "DRP", ok: v.drpCategories.length > 0 || techOnlyOk(v), node: f.drp },
    { label: "การจัดการ", ok: v.interventions.length > 0, node: f.int },
  ];
}
function requiredStatus() {
  return requiredStatusOf(form.read(), form.el);
}
let work = null; // แถบ "วันนี้จะทำอะไร"
let ctxOut = false;
let ctxCur = "";
/** ส่วนของฟอร์มสำหรับแถบกระโดด (ข้ามส่วนที่ซ่อนอยู่ เช่น เทคนิคพิเศษ) */
const SEC_NAV = [["ctx", "ผู้ป่วย"], ["soap", "SOAP"], ["drug", "ยา"], ["tech", "เทคนิค"], ["drp", "DRP"], ["out", "ผลลัพธ์"]];
const secOf = (root, k) => root.querySelector(k === "soap" ? ".soap-entry" : `[data-sec="${k}"]`);
function secNavItems() {
  const root = document.getElementById("quickLogFields");
  // เรียงตามตำแหน่งจริงในหน้า (บางงานย้าย SOAP ไปไว้ท้ายฟอร์ม)
  return SEC_NAV.map(([k, label]) => ({ k, label, sec: root && secOf(root, k) })).filter((x) => x.sec && !x.sec.hidden)
    .sort((a, b) => (a.sec.compareDocumentPosition(b.sec) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}
/** ส่วนที่กำลังอ่านอยู่ = ส่วนสุดท้ายที่หัวการ์ดเลื่อนพ้นแถบลอยแล้ว */
function currentSec(items = secNavItems()) {
  // เส้นอ่าน = ใต้แถบลอยราว 1/5 จอ — การ์ดที่หัวเพิ่งขึ้นมาถึงช่วงบนของจอคือส่วนที่กำลังกรอก
  const line = (document.getElementById("qlCtxBar")?.getBoundingClientRect().bottom || 0) + Math.min(160, window.innerHeight * 0.2);
  let cur = items[0]?.k ?? "";
  for (const x of items) if (x.sec.getBoundingClientRect().top <= line) cur = x.k;
  return cur;
}
function updateCtxBar() {
  const bar = document.getElementById("qlCtxBar");
  if (!bar || !form) return;
  const v = form.read();
  const drugs = form.drugList();
  const show = ctxOut && !!state.user && state.activeTab === "log" && !!(v.an || drugs.length);
  if (show) {
    // แถบกระโดดไปแต่ละส่วน (โหมดเลื่อนยาว) — ✓ = ส่วนนั้นครบแล้ว · สีเข้ม = ส่วนที่กำลังดู
    const items = stepper.on ? [] : secNavItems();
    const navKey = items.map((x) => `${x.k}${x.sec.classList.contains("is-done") ? "1" : "0"}`).join(",");
    const key = [v.an, v.ward, ...drugs, navKey].join("|");
    if (bar.dataset.key !== key) {
      bar.dataset.key = key;
      bar.innerHTML = `<button type="button" class="ql-ctx-btn" title="แตะเพื่อกลับไปดู/แก้ข้อมูลผู้ป่วย"><span aria-hidden="true">${ico("pin")}</span><span class="ql-ctx-txt"><b>AN ${escapeHtml(v.an || "—")}</b>${v.ward ? ` · ${escapeHtml(v.ward)}` : ""}${drugs.length ? ` · ${ico("pill")} ${escapeHtml(drugs.join(", "))}` : ""}</span></button>`
        + (items.length ? `<nav class="ql-secnav" aria-label="ไปยังส่วนของฟอร์ม">${items.map((x) => `<button type="button" data-jump="${x.k}" class="${x.sec.classList.contains("is-done") ? "is-done" : ""}">${x.label}</button>`).join("")}</nav>` : "");
      bar.dataset.cur = "";
    }
    markCtxCur(bar);
    const hdr = document.getElementById("appHeader")?.getBoundingClientRect().bottom ?? 0;
    bar.style.setProperty("--ctx-top", `${Math.max(0, Math.round(hdr))}px`);
  }
  bar.classList.toggle("is-shown", show);
  bar.setAttribute("aria-hidden", String(!show));
  bar.inert = !show;
}
/** จอคอม: การ์ดยาเป็นใบสุดท้ายของคอลัมน์ซ้ายและสูงพอดีจอ → ให้ตามจอลงมา (ถ้าสูงเกินจอ ปล่อยเลื่อนตามปกติ จะได้ไม่มีส่วนที่มองไม่เห็น) */
function followDrugCard(card) {
  if (!card || !("ResizeObserver" in window)) return;
  const fit = () => {
    const top = (document.getElementById("appHeader")?.offsetHeight ?? 0) + 58; // 58 = แถบ AN/ยา ใต้หัวเพจ
    const last = [...card.parentElement.children].filter((x) => x.offsetHeight).pop() === card;
    card.style.setProperty("--follow-top", `${top}px`);
    card.classList.toggle("is-follow", window.innerWidth >= 1024 && last && card.offsetHeight > 0 && card.offsetHeight <= window.innerHeight - top - 92); // 92 = แถบบันทึกด้านล่าง
  };
  const ro = new ResizeObserver(fit);
  ro.observe(card);
  ro.observe(card.parentElement);
  window.addEventListener("resize", fit, { passive: true });
}
function markCtxCur(bar = document.getElementById("qlCtxBar")) {
  const nav = bar?.querySelector(".ql-secnav");
  if (!nav) return;
  ctxCur = currentSec();
  if (bar.dataset.cur === ctxCur) return;
  bar.dataset.cur = ctxCur;
  nav.querySelectorAll("[data-jump]").forEach((b) => {
    const on = b.dataset.jump === ctxCur;
    b.classList.toggle("is-cur", on);
    if (on) { b.setAttribute("aria-current", "true"); if (nav.scrollWidth > nav.clientWidth) nav.scrollLeft = b.offsetLeft - (nav.clientWidth - b.offsetWidth) / 2; } else b.removeAttribute("aria-current");
  });
}
function updateProgress() {
  const btn = document.getElementById("qlProgress");
  if (!btn || !form) return;
  renderDateNote();
  work?.refresh();
  renderPend();
  renderSoapMissing();
  const items = requiredStatus();
  const done = items.filter((i) => i.ok).length;
  const missing = items.filter((i) => !i.ok).map((i) => i.label);
  btn.querySelector(".ql-progress-fill").style.transform = `scaleX(${(done / items.length).toFixed(3)})`;
  btn.querySelector(".ql-progress-text").textContent = missing.length ? `ครบ ${done}/${items.length} · ขาด` : "✓ ครบทุกช่องบังคับ — พร้อมบันทึก";
  const box = btn.querySelector(".ql-miss");
  const key = missing.join("|");
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.innerHTML = missing.map((m) => `<button type="button" class="ql-miss-pill" data-miss="${escapeHtml(m)}">${escapeHtml(m)}</button>`).join("");
  }
  const wasComplete = btn.classList.contains("is-complete");
  btn.classList.toggle("is-complete", !missing.length);
  // ครบทุกช่องบังคับ → ปุ่มบันทึกเรืองแสงบอกว่า "พร้อมบันทึก"
  const save = document.getElementById("qlSubmitPrimary");
  save?.classList.toggle("is-ready", !missing.length);
  if (!missing.length && !wasComplete && save) { save.classList.remove("ready-pop"); void save.offsetWidth; save.classList.add("ready-pop"); }
  if (stepper.on) document.querySelectorAll("#qlStepDots [data-goto]").forEach((b) => b.classList.toggle("is-done", stepMissing(Number(b.dataset.goto)).length === 0));
  updateCtxBar(); // วัดตำแหน่งท้ายสุด หลังแก้หน้าจอครบแล้ว — คำนวณหน้าใหม่ครั้งเดียวต่อการพิมพ์
}
/** จำนวนวันที่วันให้บริการย้อนหลังจากวันนี้ (0 = วันนี้/ยังไม่ใส่) */
function daysBack() {
  const d = form?.el.date.value;
  return isValidYmd(d) ? Math.max(0, Math.round((new Date(`${getTodayLocalDateString()}T00:00:00`) - new Date(`${d}T00:00:00`)) / 86400000)) : 0;
}
/** ฟอร์ม/ร่างที่ค้างข้ามวัน วันที่ยังเป็นวันเดิม → บอกให้เห็น และเปลี่ยนเป็นวันนี้ได้ในแตะเดียว (ไม่เปลี่ยนให้เอง) */
function renderDateNote() {
  const input = form.el.date, n = daysBack();
  let note = document.getElementById("qlDateNote");
  if (!note) {
    if (!n) return;
    note = document.createElement("p");
    note.id = "qlDateNote";
    note.className = "date-note";
    note.setAttribute("role", "status");
    input.after(note);
    note.addEventListener("click", (e) => {
      if (!e.target.closest("button")) return;
      input.max = input.value = getTodayLocalDateString();
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      updateProgress();
      input.focus({ preventScroll: true });
    });
  }
  if (note.dataset.n === String(n)) return;
  note.dataset.n = String(n);
  note.hidden = !n;
  note.innerHTML = n ? `<span>${n === 1 ? "เป็นวันที่เมื่อวาน" : `ย้อนหลัง ${n.toLocaleString("th-TH")} วัน`}</span> <button type="button">ใช้วันนี้</button>` : "";
}
/** ฟอร์มยังว่าง → วันที่ต้องเป็นวันนี้เสมอ (เปิดหน้าจอค้างข้ามคืน) */
function freshDate() {
  if (!form || form.isDateManual() || form.el.an.value || form.el.drug.value || form.el.date.value === getTodayLocalDateString()) return;
  form.el.date.value = getTodayLocalDateString();
  form.el.date.max = form.el.date.value;
}
let progressRaf = 0;
function scheduleProgress() {
  cancelAnimationFrame(progressRaf);
  progressRaf = requestAnimationFrame(updateProgress);
}
/** ตัวอย่างข้อความ HOSxP ของรายการที่กำลังกรอก (รวมปัญหาที่บันทึกไปแล้วของ AN เดิม) */
function updatePreview() {
  const box = document.getElementById("qlPreview");
  if (!box?.open || !form) return;
  const v = form.read();
  const cur = form.drugList().map((d) => ({ ...v, drugName: d }));
  const items = batch.an && batch.an === v.an ? [...batch.items, ...cur] : cur.length ? cur : [v];
  document.getElementById("qlPreviewText").textContent = v.an || v.drugName
    ? formatHosxpNote(items, { alerts: adrAlerts([...currentAnLogs, ...items]) })
    : "เริ่มกรอก AN และรายละเอียด แล้วข้อความจะแสดงที่นี่";
}
let previewTimer = 0;
function schedulePreview() { clearTimeout(previewTimer); previewTimer = setTimeout(updatePreview, 250); }
/* ---------- โหมดทีละขั้น (ผู้ป่วย → ยา → ปัญหา → ผลลัพธ์) ---------- */
const STEPS = ["ผู้ป่วย", "ยา", "ปัญหา & การจัดการ", "ผลลัพธ์"];
const STEP_KEY = "ipd_log_stepper_v1";
const stepper = { on: false, cur: 1 };
const stepKey = () => `${STEP_KEY}:${state.user?.uid ?? "anon"}`;
function setStepper(on, { save = false } = {}) {
  stepper.on = !!on;
  if (save) lsSet(stepKey(), stepper.on ? "1" : null);
  const btn = document.getElementById("qlStepToggle");
  btn?.setAttribute("aria-pressed", String(stepper.on));
  if (btn) btn.innerHTML = `${ico("steps")} ${stepper.on ? "ทีละขั้น: เปิด" : "ทีละขั้น"}`;
  document.getElementById("qlStepNav").hidden = !stepper.on;
  document.getElementById("qlStepDots").hidden = !stepper.on;
  form?.el.date.closest(".log-form")?.classList.toggle("is-stepped", stepper.on);
  goStep(stepper.on ? stepper.cur : 1, { scroll: false });
  if (save) toast(stepper.on ? "เปิดโหมดทีละขั้น — กรอกทีละส่วน แล้วกด “ถัดไป”" : "ปิดโหมดทีละขั้น — แสดงทุกส่วนในหน้าเดียว", "info", { duration: 1800 });
}
function goStep(n, { scroll = true } = {}) {
  const root = form?.el.date.closest(".log-form");
  if (!root) return;
  stepper.cur = Math.min(STEPS.length, Math.max(1, n || 1));
  root.querySelectorAll("section[data-step]").forEach((sec) => sec.classList.toggle("step-off", stepper.on && Number(sec.dataset.step) !== stepper.cur));
  const nav = document.getElementById("qlStepDots");
  nav.querySelectorAll("[data-goto]").forEach((b) => {
    const i = Number(b.dataset.goto);
    b.classList.toggle("is-current", i === stepper.cur);
    b.classList.toggle("is-done", stepMissing(i).length === 0);
    if (i === stepper.cur) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
  });
  document.getElementById("qlStepPrev").disabled = stepper.cur === 1;
  document.getElementById("qlStepNext").hidden = stepper.cur === STEPS.length;
  if (stepper.on && scroll) document.getElementById("tab-log").scrollIntoView({ behavior: "smooth", block: "start" });
}
const stepOfNode = (node) => Number(node?.closest?.("section[data-step]")?.dataset.step) || 0;
function showStepOf(node) { const n = stepOfNode(node); if (stepper.on && n && n !== stepper.cur) goStep(n, { scroll: false }); }
function stepMissing(n) { return form ? requiredStatus().filter((i) => !i.ok && stepOfNode(i.node) === n) : []; }
function nextStep() {
  const miss = stepMissing(stepper.cur);
  if (miss.length) {
    toast(`ขั้นนี้ยังขาด: ${miss.map((m) => m.label).join(", ")}`, "warn", { duration: 2200 });
    jumpTo(miss[0].node);
    return;
  }
  goStep(stepper.cur + 1);
}

/* ---------- ตรวจความสมเหตุสมผลก่อนบันทึก (เตือน ไม่บังคับ) ---------- */
/** ตรวจสอบก่อนบันทึก — history=false สำหรับหน้าต่างแก้ไข (ไม่ใช้ประวัติ AN และไม่เตือนวันที่ย้อนหลัง) */
/** ส่วนของฟอร์มที่ควรไปแก้ ตามผลตรวจความสอดคล้อง */
function issueNode(f, x) {
  if (x.at === "detail" && x.detail) return f.drpDet?.querySelector(`[data-dk="${x.detail[0]}"][data-df="${x.detail[1]}"]`) || f.drpDet?.querySelector(`[data-detail="${x.detail[0]}"]`) || f.drp;
  return { drp: f.drp, int: f.int, risk: f.risk, values: f.values, crcl: f.crcl, wt: f.wt }[x.at] || f.drp;
}
function sanityWarnings(v, { fm = form, history = true } = {}) {
  const f = fm.el;
  const out = [];
  // ข้อมูลที่ขัดกันเอง (DRP ↔ การจัดการ ↔ แบบฟอร์ม ↔ ค่าทางคลินิก)
  for (const x of consistencyIssues(v)) out.push({ msg: x.msg, node: issueNode(f, x) });
  // SOAP: คำที่อาจพิมพ์ผิด (บอกช่อง) / ข้อมูลไม่ตรงกับฟอร์ม — ข้อที่กด “ไม่ใช่” แล้วไม่นับ
  for (const x of fm.soapIssues?.() ?? []) out.push({ msg: `${x.letter ? `SOAP ช่อง ${x.letter}: ` : "SOAP: "}${x.msg}`, node: f.soap?.[x.field] || f.soap?.subjective || f.drug });
  // กฎทางคลินิก (ฐานความรู้ยา + แล็บ + แท็ก) — ข้อร้ายแรง (⛔) ขึ้นก่อน
  const rules = (fm.ruleIssues?.(v) ?? []).filter((x) => !fm.isRuleAcked?.(x.msg)); // ข้อที่กด “ทบทวนแล้ว” ไม่เตือนซ้ำ
  for (const x of rules.filter((r) => r.level !== "high")) out.push({ msg: x.msg, node: issueNode(f, x) });
  out.unshift(...rules.filter((r) => r.level === "high").map((x) => ({ msg: x.msg, node: issueNode(f, x) })));
  // ช่อง "..." จากแม่แบบที่ยังไม่ได้กรอก — ไม่นับเป็นค่าที่กรอกแล้ว (เช่น "CrCl ... ml/min")
  const unfilled = (x) => /\.\.\.|…/.test(str(x));
  const text = `${v.clinicalValues} ${v.clinicalNote}`.replace(/[^,;\n]*(\.\.\.|…)[^,;\n]*/g, " ");
  const note = str(v.clinicalNote).trim();
  const ph = [];
  if (unfilled(v.clinicalValues)) ph.push(["ค่าทางคลินิก", f.values]);
  if (unfilled(v.clinicalNote)) ph.push(["รายละเอียดสั้น ๆ", f.note]);
  for (const [k, rec] of Object.entries(v.drpDetails ?? {})) {
    for (const [fid, val] of Object.entries(rec ?? {})) if (typeof val === "string" && unfilled(val)) ph.push([`แบบฟอร์ม DRP`, f.drpDet.querySelector(`[data-dk="${k}"][data-df="${fid}"]`) || f.drp]);
  }
  // ค่าที่เป็นไปไม่ได้ (ทศนิยม/หน่วยผิด) เช่น INR 35, K 45, SCr 120 (µmol/L)
  for (const b of implausibleValues(v.clinicalValues)) out.push({ msg: `ค่า ${b.label} ${b.value} อยู่นอกช่วงที่เป็นไปได้ (${b.min}–${b.max}) — ตรวจจุดทศนิยม/หน่วย${b.hint ? ` (${b.hint})` : ""}`, node: f.values });
  if (ph.length) out.push({ msg: `ยังมีช่อง “...” จากแม่แบบที่ยังไม่ได้กรอกใน${[...new Set(ph.map((x) => x[0]))].join(", ")} — กรอกค่าจริงหรือลบออก (ข้อความนี้จะไปอยู่ในสรุป HOSxP)`, node: ph[0][1] });
  if (v.severityLevel === 3 && !note) out.push({ msg: "เลือกระดับ 3 (ป้องกันอันตรายรุนแรง) แต่ยังไม่มีรายละเอียด — ควรระบุเหตุผลไว้อ้างอิงผลงาน", node: f.note });
  if (v.outcomeStatus === "Rejected" && !note) out.push({ msg: "ผลเป็น “ไม่ยอมรับ” — ควรระบุเหตุผลของแพทย์ในรายละเอียด", node: f.note });
  // ปรับขนาดตามไต (แท็ก Renal Dose หรือการจัดการ "คำนวณปรับขนาดตามไต/ตับ") → ควรมีค่าการทำงานของไต
  const renal = v.interventions.includes(INT.DOSE_CALC) || v.riskTags.includes(RISK.RENAL);
  if (renal && !/(?<![a-z])(crcl|egfr|scr|creat[a-z]*|clcr|child|ast|alt|bilirubin|tbil)(?![a-z])|ค่าไต|ค่าตับ/i.test(text)) out.push({ msg: "ปรับขนาดยาตามไต/ตับ แต่ยังไม่มีค่า CrCl / eGFR / SCr (หรือค่าการทำงานของตับ)", node: f.values });
  if (v.riskTags.includes(RISK.WARFARIN) && inrRelevant([v.drugName, f.xdrugs?.textContent ?? "", text].join(" ")) && !/(?<![a-z])inr(?![a-z])/i.test(text)) out.push({ msg: "แท็ก Warfarin/ยาต้านการแข็งตัวของเลือด แต่ยังไม่มีค่า INR", node: f.values });
  if (v.riskTags.includes(RISK.PEDS) && !/น้ำหนัก|นน\.?|(?<![a-z])(kg|bw)(?![a-z])/i.test(text)) out.push({ msg: "ผู้ป่วยเด็ก แต่ยังไม่มีน้ำหนัก (ใช้คำนวณขนาดยา mg/kg)", node: f.values });
  if (v.drpCategories.includes(DRP.ADR) && !str(v.drpDetails?.ADR?.reaction).trim() && !note) out.push({ msg: "DRP เป็น ADR/แพ้ยา แต่ยังไม่ระบุอาการที่พบ", node: f.drp });
  // รายละเอียด DRP ที่ขาดแล้วทีมอ่านสรุปไม่เข้าใจ
  const det = v.drpDetails ?? {};
  const hasTxt = (x) => !!str(x).trim();
  const detNode = (k, fid) => f.drpDet.querySelector(`[data-dk="${k}"][data-df="${fid}"]`) || f.drp;
  const bare = !note.replace(/[^,;\n]*(\.\.\.|…)[^,;\n]*/g, "").trim() && !text.trim();
  for (const [k, label] of [["OVERDOSE", "ขนาดยาสูงเกินไป"], ["SUBDOSE", "ขนาดยาต่ำเกินไป"]]) {
    if (v.drpCategories.includes(DRP[k]) && !hasTxt(det[k]?.recommended) && bare) out.push({ msg: `DRP ${label} แต่ยังไม่ระบุขนาดยาที่แนะนำ — ทีมจะไม่ทราบว่าเสนอให้ปรับเป็นเท่าไร`, node: detNode(k, "recommended") });
  }
  if (v.drpCategories.includes(DRP.DDI) && !hasTxt(det.DDI?.pairDrug) && !note) out.push({ msg: "DRP ปฏิกิริยาระหว่างยา แต่ยังไม่ระบุยาที่เกิดปฏิกิริยาด้วย", node: detNode("DDI", "pairDrug") });
  if (v.outcomeStatus === "Pending" && !note) out.push({ msg: "ผลเป็น “รอติดตามผล” — ควรระบุสิ่งที่ต้องติดตามในรายละเอียด (เช่น รอผล trough / รอแพทย์ตอบ) ให้คนรับเวรต่อรู้", node: f.note });
  // ยาเดียวกันมีเคส Pending ค้างอยู่ → อาจเป็นการติดตามผลเคสเดิม (บันทึกใหม่จะนับซ้ำ)
  if (history) {
    const open = openPendingOf(v.an, fm.drugList());
    if (open.length) out.push({ msg: `${open[0].drugName} ของ AN นี้มีเคส “รอติดตามผล” ค้างอยู่ (${formatServiceDate(open[0].serviceDate)}) — ถ้าเป็นการติดตามผลเคสเดิม ให้อัปเดตผลในกล่อง “เคสรอติดตามผล” ใต้ช่อง AN แทนการบันทึกใหม่ (กันนับซ้ำ)`, node: f.pend || f.an });
  }
  // AN ใหม่ที่รูปแบบต่างจาก AN อื่น หรือคล้าย AN เดิม (ตัวเลขสลับ) → อาจพิมพ์ผิด (ประวัติจะแยกเป็นผู้ป่วยใหม่)
  if (history && lookedUpAn === v.an && !currentAnLogs.length) {
    const chk = newAnCheck(v.an, v.ward);
    if (chk.format) out.unshift({ msg: `${chk.format} — ตรวจว่าพิมพ์ AN ถูก (ไม่ใช่ HN) มิฉะนั้นประวัติจะแยกเป็นผู้ป่วยใหม่`, node: f.an });
    if (chk.near) out.unshift({ msg: `AN ${v.an} ยังไม่มีประวัติ แต่คล้าย AN ${chk.near.an}${chk.near.ward ? ` (${chk.near.ward})` : ""} ที่ตัวเลขสลับกัน — ตรวจ AN ก่อนบันทึก`, node: f.an });
  }
  if (v.outcomeStatus === "Modified" && !note) out.push({ msg: "ผลเป็น “ยอมรับบางส่วน” — ควรระบุว่าแพทย์ปรับอย่างไรในรายละเอียด", node: f.note });
  // AN เดิมเคยบันทึกที่หอผู้ป่วยอื่น → อาจพิมพ์ AN/Ward ผิด (หรือย้ายหอผู้ป่วย)
  const prev = history && [...currentAnLogs].reverse().find((l) => normalizeAn(l.an) === v.an && l.ward);
  if (prev && v.ward && prev.ward !== v.ward) out.push({ msg: `AN ${v.an} บันทึกล่าสุดที่ “${prev.ward}” (${formatServiceDate(prev.serviceDate)}) แต่ครั้งนี้เลือก “${v.ward}” — ตรวจสอบ AN/Ward (หรือผู้ป่วยย้ายหอผู้ป่วย)`, node: f.ward });
  // ยาที่ผู้ป่วยเคยแพ้/เกิด ADR — ต้องยืนยันก่อนบันทึก (ถ้าไม่ได้บันทึกเป็น DRP ADR อยู่แล้ว)
  if (history && !v.drpCategories.includes(DRP.ADR)) {
    const hit = fm.drugList().map((d) => currentAlerts.find((a) => drugMatches(a.drug, d))).find(Boolean);
    if (hit) out.unshift({ msg: `⚠️ ผู้ป่วยเคย${hit.isAllergy ? "แพ้" : "เกิด ADR จาก"} ${hit.drug}${hit.reaction ? ` (${hit.reaction})` : ""} — ยืนยันว่าตั้งใจบันทึกยานี้`, node: f.drug });
  }
  const nDrugs = fm.drugList().length;
  if (nDrugs > 1 && v.techChecks.length) out.push({ msg: `บันทึก ${nDrugs} ยาพร้อมผลประเมินเทคนิคการใช้ยา — ผลประเมินชุดเดียวกันจะถูกบันทึกซ้ำกับทุกยา (ควรบันทึกเฉพาะยาที่ประเมิน)`, node: f.drug });
  const days = Math.round((new Date(`${getTodayLocalDateString()}T00:00:00`) - new Date(`${v.serviceDate}T00:00:00`)) / 864e5);
  if (history && days > 0 && days <= 3 && !form?.isDateManual()) out.push({ msg: `วันที่ให้บริการยังเป็น${days === 1 ? "เมื่อวาน" : ` ${days} วันก่อน`} — ฟอร์มนี้เปิดค้างข้ามวัน`, node: f.date });
  if (history && days > 3) out.push({ msg: `วันที่ให้บริการย้อนหลัง ${days} วัน — ตรวจสอบว่าวันที่ถูกต้อง`, node: f.date });
  // ชื่อเภสัชกรไม่ตรงรายชื่อในระบบ → สถิติรายบุคคลจะแยกเป็นอีกชื่อ
  const names = arr(ctx?.pharmacistOptions?.() ?? state.masterData?.pharmacists);
  if (history && v.pharmacistName && names.length && !names.includes(v.pharmacistName)) {
    const close = names.find((n) => n.replace(/\s+/g, "").toLowerCase() === v.pharmacistName.replace(/\s+/g, "").toLowerCase());
    out.push({ msg: close ? `ชื่อเภสัชกร “${v.pharmacistName}” ต่างจากรายชื่อในระบบ (“${close}”) — สถิติรายบุคคลจะแยกกัน` : `ชื่อเภสัชกร “${v.pharmacistName}” ไม่อยู่ในรายชื่อเภสัชกรของระบบ — สถิติรายบุคคลจะแยกเป็นชื่อใหม่`, node: f.pharm });
  }
  return out;
}
/** ใช้ในหน้าต่างแก้ไขเคส (history-handover.js) */
export function editSanityWarnings(fm, v) { return sanityWarnings(v, { fm, history: false }); }

function updateBatchNote() {
  const p = document.getElementById("qlBatchNote");
  if (!p) return;
  const n = batch.saves || batch.items.length;
  p.hidden = !batch.items.length;
  if (n) p.textContent = `บันทึกแล้ว ${n} ปัญหาของ AN ${batch.an}${batch.items.length > n ? ` (${batch.items.length} ยา)` : ""} — กด “บันทึกเคส” ที่ปัญหาสุดท้าย ระบบจะรวมทุกปัญหาเป็นสรุปเดียวสำหรับคัดลอกไป HOSxP`;
}
function focusFirstMissing() {
  const miss = requiredStatus().find((i) => !i.ok);
  if (!miss) { toast("กรอกช่องบังคับครบแล้ว — กดบันทึกได้เลย", "success", { duration: 1600 }); return; }
  jumpTo(miss.node);
}
/** เลื่อนไปยังช่อง + กะพริบกรอบให้สายตาหาเจอทันที */
/** ส่ายปุ่มสั้น ๆ บอกว่ายังบันทึกไม่ได้ (ปิดเองเมื่อผู้ใช้ตั้งค่าลดการเคลื่อนไหว) */
function nudge(btn) {
  if (!btn) return;
  btn.classList.remove("nudge"); void btn.offsetWidth; btn.classList.add("nudge");
  setTimeout(() => btn.classList.remove("nudge"), 500);
}
function jumpTo(node) {
  if (!node) return;
  work?.reveal(node);
  // ช่องที่อยู่ในส่วนที่พับไว้ (ค่าทางคลินิก & รายละเอียด) → เปิดส่วนนั้นก่อน
  const folded = node.closest?.(".val-body[hidden]");
  if (folded) folded.closest("section")?.querySelector(".val-add")?.click();
  showStepOf(node);
  // กลุ่มชิป (DRP/การจัดการ): เลื่อนให้หัวข้อย่อยอยู่ใต้แถบลอย — จัดกึ่งกลางจะทำให้หัวข้อกับข้อแนะนำแถวแรกโดนแถบบนบัง
  if (node.classList.contains("chip-grid")) {
    const top = (node.previousElementSibling ?? node).getBoundingClientRect().top + window.scrollY;
    const hdr = document.getElementById("appHeader")?.getBoundingClientRect().bottom ?? 0;
    const bar = document.getElementById("qlCtxBar")?.offsetHeight ?? 0;
    window.scrollTo({ top: Math.max(0, top - Math.max(0, hdr) - bar - 12), behavior: "smooth" });
  } else node.scrollIntoView({ behavior: "smooth", block: "center" });
  node.classList.remove("jump-flash"); void node.offsetWidth; node.classList.add("jump-flash");
  setTimeout(() => node.classList.remove("jump-flash"), 1400);
  if (["INPUT", "SELECT", "TEXTAREA"].includes(node.tagName)) setTimeout(() => {
    node.focus({ preventScroll: true });
    const i = typeof node.value === "string" ? node.value.indexOf("...") : -1; // เลือกช่อง "..." ให้พิมพ์ทับได้ทันที
    if (i >= 0) try { node.setSelectionRange(i, i + 3); } catch { /* ignore */ }
  }, 250);
}

/* ---------- ฉบับร่างอัตโนมัติ ---------- */
let draftTimer = null;
function writeDraftNow() {
  clearTimeout(draftTimer);
  draftTimer = null;
  if (!form || !state.user || draftOffer) return; // มีร่างเดิมรอเลือก → ไม่เขียนทับ
  // ชื่อยาในร่าง = ค่าในช่องจริง (ไม่ใช้ยาตัวสุดท้ายในรายการแทนช่องว่าง) — กู้คืนแล้วยาไม่ซ้ำทั้งในช่องและป้าย
  const v = { ...form.read(), drugName: normalizeDrugName(form.el.drug.value), extraDrugs: form.model.extraDrugs.slice(), soap: form.readSoap(), soapDraft: form.soapDraft()?.save() ?? null, work: work.mode() };
  if (isMeaningfulDraft(work.strip(v))) saveDraft(v);
  else clearDraft();
}
function persistDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(writeDraftNow, 500);
}
persistDraft.flush = () => { if (draftTimer) writeDraftNow(); };
persistDraft.cancel = () => { clearTimeout(draftTimer); draftTimer = null; };

function renderDraftOffer() {
  const box = document.getElementById("qlDraftBanner");
  if (!box) return;
  if (!draftOffer) { box.innerHTML = ""; return; }
  const d = draftOffer;
  const when = d.savedAt ? new Date(d.savedAt).toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" }) : "-";
  box.innerHTML = `
    <div class="mb-3 rounded-2xl border border-sky-200 bg-sky-50 p-3 anim-in" role="status">
      <p class="text-sm font-bold text-sky-900">${ico("note")} มีฉบับร่างที่ยังไม่ได้บันทึก (${escapeHtml(when)})</p>
      <p class="text-sm text-sky-900/90 mt-0.5">AN ${escapeHtml(d.an || "-")} • ${escapeHtml([...arr(d.extraDrugs), d.drugName].filter(Boolean).join(", ") || "-")}${arr(d.drpCategories).length ? ` — ${escapeHtml(arr(d.drpCategories).join(", "))}` : ""}</p>
      <div class="mt-2 flex flex-wrap gap-2">
        <button type="button" class="btn btn-primary btn-sm" data-act="restore">↩️ กู้คืนฉบับร่าง</button>
        <button type="button" class="btn btn-ghost btn-sm" data-act="discard">ทิ้งฉบับร่าง</button>
      </div>
    </div>`;
  box.querySelector('[data-act="restore"]').addEventListener("click", () => {
    const d2 = draftOffer;
    draftOffer = null;
    renderDraftOffer();
    work.set(d2.work, { chips: false });
    form.setValues(d2);
    if (d2.ward && !form.el.ward.value) toast(`Ward “${d2.ward}” ในฉบับร่างไม่อยู่ในรายการที่คุณมีสิทธิ์ — กรุณาเลือกใหม่`, "warn");
    writeDraftNow();
    updateProgress();
    toast("กู้คืนฉบับร่างแล้ว — ตรวจสอบแล้วกดบันทึก", "success");
  });
  box.querySelector('[data-act="discard"]').addEventListener("click", () => {
    draftOffer = null;
    clearDraft();
    renderDraftOffer();
    writeDraftNow(); // เก็บสิ่งที่อาจกรอกไว้ระหว่างนี้เป็นร่างใหม่
    toast("ทิ้งฉบับร่างแล้ว", "info", { duration: 1200 });
  });
}

function applyDefaults({ onlyEmpty = false } = {}) {
  if (!form) return;
  const f = form.el;
  if (!onlyEmpty || !f.date.value) f.date.value = getTodayLocalDateString();
  const active = getActivePharmacist();
  if (!onlyEmpty || !f.pharm.value) f.pharm.value = active;
  const last = getLastWard();
  if ((!onlyEmpty || !f.ward.value) && last && isWardAllowed(last)) {
    f.ward.dataset.pending = last;
    form.renderMasterOptions();
    f.ward.dataset.auto = "last"; // เติมจาก Ward ที่ใช้ครั้งก่อน — ประวัติ AN แทนที่ได้
  }
}

export function onSessionStart() {
  if (!form) return;
  const d = loadDraft();
  draftOffer = isMeaningfulDraft(d) ? d : null; // อ่านก่อน setValues({}) ซึ่งจะทำให้ร่างถูกล้าง
  work.set("full");
  form.setValues({});
  applyDefaults();
  renderDraftOffer();
  updateProgress();
  stepper.cur = 1;
  setStepper(lsGet(stepKey(), "") === "1");
  scheduleFollow();
}
export function onSessionEnd() {
  lookupSeq++;
  batch = { an: "", items: [], history: [] };
  currentAnLogs = [];
  lookedUpAn = "";
  if (!form) return;
  draftOffer = null;
  work.set("full");
  form.setValues({});
  persistDraft.cancel();
  renderDraftOffer();
  form.el.anBanner.innerHTML = "";
  unlock("quicklog");
  setButtonLoading(document.getElementById("qlSubmitPrimary"), false);
  updateBatchNote();
  const fb = document.getElementById("qlFollow");
  if (fb) { fb.hidden = true; fb.innerHTML = ""; }
  updateCtxBar();
  renderPend();
}
/* ---------- แป้นพิมพ์มือถือเปิดอยู่ → ซ่อนเมนูล่าง/ย่อแถบบันทึก ให้เห็นช่องที่กำลังพิมพ์ ----------
 * ตรวจจาก visualViewport ที่เตี้ยลง ≥ 25% ขณะโฟกัสช่องพิมพ์ในฟอร์มบันทึก (Android/iOS) */
function watchKeyboard(fields) {
  const vv = window.visualViewport;
  if (!vv) return;
  let base = vv.height;
  const typing = () => {
    const a = document.activeElement;
    if (!a || !document.getElementById("tab-log")?.contains(a)) return false;
    return a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && !["checkbox", "radio", "button", "submit", "date", "range"].includes(a.type));
  };
  const update = () => {
    if (!typing()) base = Math.max(base, vv.height);
    const open = typing() && vv.height < base * 0.75;
    document.documentElement.classList.toggle("kb-open", open);
  };
  vv.addEventListener("resize", update);
  window.addEventListener("orientationchange", () => { base = 0; setTimeout(() => { base = vv.height; update(); }, 400); });
  fields.addEventListener("focusin", () => setTimeout(update, 250));
  // ช่องที่กำลังกรอกต้องไม่ถูกแถบบันทึก/เมนูล่าง/หัวแอปบัง (รอแป้นพิมพ์เปิดเสร็จก่อน)
  fields.addEventListener("focusin", (e) => keepInViewSoon(e.target, 320));
  for (const k of ["pointerdown", "wheel", "touchmove"]) document.addEventListener(k, releaseView, { capture: true, passive: true });
  fields.addEventListener("focusout", () => setTimeout(update, 120));
}
/** เหมือน keepInView แต่รอให้จอหยุดเลื่อนก่อน (ไม่ขัดการเลื่อนนุ่ม ๆ ที่กำลังทำอยู่ เช่น พาไปช่องที่ขาด) */
let keepSeq = 0, keepUntil = 0; // ลำดับงานที่รอเลื่อน · เวลาที่การเลื่อนของ keepInView น่าจะจบ
/** ผู้ใช้แตะ/เลื่อนไปที่อื่นเองแล้ว → เลิกพาจอกลับไปช่องเดิม (ไม่งั้นปุ่มเลื่อนหนีจากใต้นิ้ว แตะแล้วไม่ติด) */
function releaseView(e) {
  if (e.type === "pointerdown" && document.activeElement !== document.body && document.activeElement?.contains(e.target)) return; // แตะซ้ำในช่องเดิม
  keepSeq++;
  if (performance.now() < keepUntil) { keepUntil = 0; window.scrollTo({ top: window.scrollY, behavior: "instant" }); }
}
function keepInViewSoon(node, delay = 0) {
  let last = NaN, tries = 0;
  const seq = ++keepSeq, h = window.innerHeight; // ความสูงก่อนแป้นพิมพ์ขึ้น (บางเครื่องจอหดเมื่อแป้นพิมพ์เปิด)
  const onScreen = () => { const r = node.getBoundingClientRect(); return r.bottom > 0 && r.top < h; };
  let seen = onScreen();
  const tick = () => {
    if (seq !== keepSeq || document.activeElement !== node) return;
    // เคยเห็นช่องแล้ว แต่จอถูกเลื่อนไปจนไม่เห็น = ตั้งใจไปดูที่อื่น
    const now = onScreen();
    if (seen && !now) return;
    seen ||= now;
    if (window.scrollY !== last && tries++ < 12) { last = window.scrollY; setTimeout(tick, 110); return; }
    keepInView(node);
  };
  setTimeout(tick, delay);
}
/** เลื่อนจอให้เห็นช่อง node ทั้งช่อง เมื่อถูกแถบลอย (หัวแอป / แถบบริบท / แถบบันทึก / เมนูล่าง) บังอยู่ */
function keepInView(node) {
  if (!node?.isConnected || state.activeTab !== "log") return;
  const r = node.getBoundingClientRect();
  if (!r.height) return;
  const vv = window.visualViewport;
  const vTop = vv ? vv.offsetTop : 0;
  let top = vTop, bottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
  for (const sel of ["#appHeader", "#qlCtxBar", "#quickLogForm .action-bar", "#tabNav"]) {
    const bar = document.querySelector(sel);
    if (!bar || bar.hidden) continue;
    const pos = getComputedStyle(bar).position;
    if (pos !== "fixed" && pos !== "sticky") continue;
    const c = bar.getBoundingClientRect();
    if (!c.height || getComputedStyle(bar).opacity === "0" || getComputedStyle(bar).visibility === "hidden") continue;
    const mid = vTop + (vv ? vv.height : window.innerHeight) / 2;
    if (c.top < mid) top = Math.max(top, c.bottom); // แถบด้านบน (หัวแอป / แถบบริบท)
    else bottom = Math.min(bottom, c.top); // แถบด้านล่าง (แถบบันทึก / เมนูล่าง)
  }
  const pad = 12;
  const smooth = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  let dy = 0;
  if (r.bottom > bottom - pad) dy = r.bottom - bottom + pad;
  if (r.top - dy < top + pad) dy = r.top - top - pad;
  if (Math.abs(dy) > 2 && smooth) keepUntil = performance.now() + 700;
  if (Math.abs(dy) > 2) window.scrollBy({ top: dy, behavior: smooth ? "smooth" : "auto" });
}
/** AN ของ รพ. เป็นตัวเลขล้วน (≥ 95% จากบันทึกที่มี อย่างน้อย 10 ราย) → แป้นตัวเลข (พิมพ์ย่อด้วยจุดได้ เช่น 69.4948) */
function updateAnKeypad() {
  const an = form?.el.an;
  if (!an) return;
  const known = [...new Set([...state.logs, ...arr(state.workLogs), ...arr(state.pendingLogs)].map((l) => normalizeAn(l.an)).filter(Boolean))];
  const numeric = known.length >= 10 && known.filter((x) => /^\d+$/.test(x)).length / known.length >= 0.95;
  an.inputMode = numeric ? "decimal" : "text";
  an.placeholder = numeric ? "เช่น 69.4948" : "เช่น 69/4948"; // พิมพ์เต็ม 690004948 ก็ได้ — คำใบ้สั้นให้อ่านครบบนมือถือ
}

export function onShow() {
  updateAnKeypad();
  freshDate();
  updateProgress(); // วันที่อาจเปลี่ยนเป็น "เมื่อวาน" แล้วระหว่างที่ไม่ได้เปิดดู
  renderFollow();
}
export function onProfileChanged() { form?.renderMasterOptions(); }

/** เติม AN/Ward จากบันทึกเดิม (ใช้ "บันทึกปัญหาเพิ่มของ AN นี้" จาก History/AN Thread) */
export async function prefillFromLog(log) {
  if (!form || !log) return;
  // ฟอร์มมีข้อมูลที่ยังไม่บันทึกของ AN อื่น → ถามก่อนล้าง
  const cur = { ...form.read(), soap: form.readSoap() };
  if (isMeaningfulDraft(work.strip(cur)) && normalizeAn(cur.an) !== normalizeAn(log.an)) {
    ctx.switchTab?.("log");
    const ok = await confirmDialog({
      title: "ล้างแบบบันทึกที่กรอกค้างไว้?",
      message: `แบบบันทึกของ AN ${cur.an || "-"} ยังไม่ได้บันทึก\nต้องการล้างเพื่อเริ่มบันทึก AN ${log.an} หรือไม่?`,
      confirmText: "ล้างและเริ่มใหม่", danger: true,
    });
    if (!ok) return;
  }
  form.reset({ keepContext: false });
  form.el.an.value = log.an ?? "";
  if (log.ward && isWardAllowed(log.ward)) { form.el.ward.dataset.pending = log.ward; form.renderMasterOptions(); }
  form.el.an.dispatchEvent(new Event("input"));
  ctx.switchTab?.("log");
  updateProgress();
  goStep(2, { scroll: false });
  if (log.retech) { // ประเมินเทคนิคซ้ำ: เปิดเช็กลิสต์อุปกรณ์เดิม (คำตอบว่าง)
    work.set("tech");
    form.openTech(arr(log.retech.techChecks).map((c) => ({ device: c.device, product: c.product })), log.retech.drugName);
    toast(`ประเมินเทคนิคซ้ำของ AN ${log.an}`, "info");
    return;
  }
  // งานที่เลือกมาจากค้นหาด่วน/ประวัติผู้ป่วย · ปุ่ม "DRP" ขณะฟอร์มอยู่ในงานเทคนิค/แพ้ยา → เปลี่ยนเป็นงาน DRP
  // แตะผู้ป่วยในแถบติดตาม (ไม่ระบุงาน) → อยู่ในงานเดิมที่เลือกไว้
  const task = log.work === "tech" || log.work === "adr" ? log.work : log.work === "drp" && ["tech", "adr"].includes(work.mode()) ? "drp" : "";
  if (task) work.set(task);
  focusSoon(form.el.drug, 60);
  toast(log.work === "tech" ? `พร้อมประเมินเทคนิคการใช้ยาของ AN ${log.an}` : log.work === "adr" ? `พร้อมประเมินแพ้ยาของ AN ${log.an}` : `พร้อมบันทึกปัญหาใหม่ของ AN ${log.an}`, "info");
}
/** เริ่มงานจากค้นหาด่วนโดยยังไม่ระบุผู้ป่วย — ข้อมูลที่กรอกค้างไว้คงเดิม */
function startWork(id) {
  if (!form) return;
  ctx.switchTab?.("log");
  work.set(id);
  if (stepper.on) goStep(1, { scroll: false });
  const an = form.el.an, calm = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  document.getElementById("qlWork")?.scrollIntoView({ block: "center", behavior: calm });
  if (!an.value.trim()) focusSoon(an, 60, { preventScroll: true });
}

/** ชื่อยาตรงกับยาที่ผู้ป่วยเคยแพ้/เกิด ADR → เน้นแถบเตือน + แจ้งเตือน (ครั้งเดียวต่อยา) */
function checkAllergyDrug() {
  const box = form?.el.anBanner.querySelector("[data-adr]");
  if (!box || !currentAlerts.length) return;
  const drug = normalizeDrugName(form.el.drug.value);
  box.innerHTML = adrAlertHtml(currentAlerts, { highlightDrug: drug });
  const hit = form.drugList().map((d) => currentAlerts.find((a) => drugMatches(a.drug, d))).find(Boolean);
  if (hit && warnedDrug !== hit.drug.toLowerCase()) {
    warnedDrug = hit.drug.toLowerCase();
    toast(`⚠️ ผู้ป่วยเคยแพ้/เกิด ADR จาก ${hit.drug} — ตรวจสอบก่อนบันทึก`, "error", { duration: 6000 });
  }
}

/* ---------- เคส Pending ของ AN นี้ → อัปเดตผลเคสเดิมได้ทันที (กันบันทึกเคสติดตามซ้ำเป็นเคสใหม่) ---------- */
function openPendingOf(an, drugs = []) {
  if (!an) return [];
  const list = state.pendingLogs.filter((l) => normalizeAn(l.an) === an && l.outcomeStatus === "Pending" && canQuickResolve(l));
  return drugs.length ? list.filter((l) => drugs.some((d) => drugMatches(l.drugName, d))) : list;
}
function renderPend() {
  const box = form?.el.pend;
  if (!box) return;
  const an = committedAn(form.el.an);
  const drugs = form.drugList();
  const isMatch = (l) => drugs.some((d) => drugMatches(l.drugName, d));
  const list = openPendingOf(an).slice(0, 4).sort((a, b) => Number(isMatch(b)) - Number(isMatch(a)));
  // วาดใหม่เฉพาะเมื่อรายการ/ยาที่ตรงเปลี่ยน (ไม่ทำให้ปุ่มที่กำลังกดหาย)
  const key = list.map((l) => `${l.id}:${drugs.some((d) => drugMatches(l.drugName, d)) ? 1 : 0}`).join("|");
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.classList.remove("show-all");
  box.hidden = !list.length;
  if (!list.length) { box.innerHTML = ""; return; }
  box.innerHTML = `<p class="ql-pend-title">${ico("hourglass")} เคสรอติดตามผลของ AN ${escapeHtml(an)} — ถ้าวันนี้เป็นการ<b>ติดตามผลเคสเดิม</b> ให้อัปเดตผลที่นี่ (ไม่ต้องบันทึกเคสใหม่ ป้องกันนับซ้ำ)</p>
    <ul class="ql-pend-list">${list.map((l) => `<li class="ql-pend-item${drugs.some((d) => drugMatches(l.drugName, d)) ? " is-match" : ""}">
      <span class="ql-pend-info"><b>${ico("pill")} ${escapeHtml(l.drugName || "-")}</b> <span class="text-slate-500">• ${escapeHtml(formatServiceDate(l.serviceDate))} • ${escapeHtml(arr(l.drpCategories).map((d) => DRP_CATEGORIES.find((c) => c.value === d)?.short ?? d).join(", ") || "-")}</span></span>
      <span class="ql-pend-acts" role="group" aria-label="อัปเดตผล ${escapeHtml(l.drugName || "")}">
        <button type="button" class="btn btn-sm btn-soft" data-pres="Accepted" data-pid="${escapeHtml(l.id)}">${ico("tick")} ยอมรับ</button>
        <button type="button" class="btn btn-sm btn-ghost !text-sky-700" data-pres="Modified" data-pid="${escapeHtml(l.id)}">≈ บางส่วน</button>
        <button type="button" class="btn btn-sm btn-danger" data-pres="Rejected" data-pid="${escapeHtml(l.id)}">${ico("x")} ไม่ยอมรับ</button>
      </span></li>`).join("")}</ul>${list.length > 1 ? `<button type="button" class="ql-pend-more" data-pmore aria-expanded="false">ดูเคสรอติดตามทั้งหมด (${list.length})</button>` : ""}`;
}
async function onPendClick(e) {
  const more = e.target.closest("[data-pmore]");
  if (more) {
    const box = form.el.pend;
    const open = !box.classList.toggle("show-all") ? false : true;
    more.setAttribute("aria-expanded", String(open));
    more.textContent = open ? "ย่อรายการ" : `ดูเคสรอติดตามทั้งหมด (${box.querySelectorAll(".ql-pend-item").length})`;
    return;
  }
  const b = e.target.closest("[data-pres]");
  if (!b) return;
  const log = state.pendingLogs.find((l) => l.id === b.dataset.pid);
  if (!log || !canQuickResolve(log)) { toast("ไม่สามารถอัปเดตสถานะรายการนี้ได้", "error"); return; }
  const key = `resolve:${log.id}`;
  if (!lock(key)) return;
  try {
    const reason = b.dataset.pres === "Accepted" ? "" : await resolveReasonDialog({ status: b.dataset.pres, drugName: log.drugName, an: log.an });
    if (reason === null) return;
    setButtonLoading(b, true, "…");
    const res = await resolvePending(log.id, b.dataset.pres, log, reason);
    toastResolved(log, b.dataset.pres, res);
    // ซ่อนทันที (ไม่ต้องรอ realtime) แล้วให้รายการต้องติดตามวันนี้อัปเดตตาม
    b.closest(".ql-pend-item")?.remove();
    if (!form.el.pend.querySelector(".ql-pend-item")) form.el.pend.hidden = true;
    scheduleFollow();
  } catch (err) {
    toast(mapFirebaseError(err, "อัปเดตสถานะไม่สำเร็จ"), "error");
    setButtonLoading(b, false);
  } finally {
    unlock(key);
  }
}

/** AN ใหม่ (ยังไม่มีประวัติ) → รูปแบบผิดจาก AN ส่วนใหญ่ / ตรงกับ AN เดิมที่ตัวเลขสลับกัน */
function newAnCheck(an, ward = form?.el.ward.value) {
  const logs = [...new Map([...state.logs, ...arr(state.workLogs), ...arr(state.pendingLogs)].map((l) => [l.id, l])).values()];
  const known = logs.map((l) => l.an);
  // AN ใกล้เคียง: เทียบเฉพาะหอผู้ป่วยเดียวกันเมื่อเลือก Ward แล้ว (ลดเตือนผิดจาก AN ที่เลขติดกันของผู้ป่วยคนละราย)
  const nearAn = anTransposeMatch(an, (ward ? logs.filter((l) => l.ward === ward) : logs).map((l) => l.an));
  const near = nearAn ? logs.find((l) => normalizeAn(l.an) === nearAn) : null;
  return { format: anFormatIssue(an, known), near };
}
let lookupRetry = { an: "", n: 0 };
async function lookupAn() {
  const an = committedAn(form.el.an);
  const seq = ++lookupSeq;
  const banner = form.el.anBanner;
  if (!an) { banner.innerHTML = ""; return; }
  banner.innerHTML = `<div class="skeleton h-12 w-full"></div>`;
  let logs = [];
  try { logs = await fetchLogsByAn(an); } catch { logs = Object.assign([], { partial: true }); }
  if (seq !== lookupSeq || committedAn(form.el.an) !== an) return; // ผลลัพธ์เก่า
  currentAlerts = adrAlerts(logs);
  currentAnLogs = logs;
  lookedUpAn = an;
  // ดึงไม่สำเร็จ/ออฟไลน์: บอกให้ชัดว่ายังไม่รู้ (ไม่ใช่ "ไม่มีประวัติ") แล้วลองใหม่เองเมื่อเน็ตกลับ
  clearTimeout(lookupRetry.t);
  if (lookupRetry.an !== an) lookupRetry = { an, n: 0 };
  lookupRetry.partial = !!logs.partial;
  if (logs.partial && state.network.online && lookupRetry.n < 3) lookupRetry.t = setTimeout(() => { if (committedAn(form?.el.an) === an) { lookupRetry.n++; lookupAn(); } }, 8000);
  const unsure = logs.partial ? partialNoteHtml(an) : "";
  form.refreshDetails?.(); // ประวัติแพ้ยาของ AN → เติมแบบฟอร์ม ADR
  warnedDrug = "";
  // ข้อมูลผู้ป่วยล่าสุดของ AN นี้ (อายุ/น้ำหนัก/CrCl) → เติมช่องที่ยังว่าง
  const latestPt = (f) => [...logs].sort((a, b) => (b._createdMs ?? 0) - (a._createdMs ?? 0)).find((l) => l[f] !== null && l[f] !== undefined)?.[f] ?? null;
  if (logs.length) form.fillPatient({ patientAge: latestPt("patientAge"), patientWeight: latestPt("patientWeight"), crcl: latestPt("crcl") }, "history");
  if (!logs.length) {
    const chk = newAnCheck(an);
    const near = chk.near;
    banner.innerHTML = `${unsure || `<p class="text-xs text-slate-500 px-1">${ico("badge")} ยังไม่มีประวัติการบริบาลของ AN นี้</p>`}${chk.format || near ? `
      <div class="an-check anim-in" role="status">
        ${chk.format ? `<p>${ico("alert")} ${escapeHtml(chk.format)} — ตรวจว่าพิมพ์ AN ถูก (ไม่ใช่ HN)</p>` : ""}
        ${near ? `<p>${ico("help")} หมายถึง <b>AN ${escapeHtml(near.an)}</b>${near.ward ? ` (${escapeHtml(near.ward)}` : " ("}${near.drugName ? ` • ${escapeHtml(near.drugName)}` : ""} • ${escapeHtml(formatServiceDate(near.serviceDate))}) หรือไม่? (ตัวเลขสลับกัน)</p>
        <button type="button" class="btn btn-amber btn-sm mt-1.5" data-act="use-an" data-an="${escapeHtml(near.an)}">ใช้ AN ${escapeHtml(near.an)}</button>` : ""}
      </div>` : ""}`;
    banner.querySelector('[data-act="use-an"]')?.addEventListener("click", (e) => {
      form.el.an.value = e.currentTarget.dataset.an;
      form.el.an.dispatchEvent(new Event("input", { bubbles: true }));
      toast(`เปลี่ยนเป็น AN ${e.currentTarget.dataset.an} แล้ว`, "success", { duration: 1800 });
    });
    return;
  }
  const latest = logs[logs.length - 1];
  // Ward ว่าง (หรือเป็นแค่ Ward ที่ใช้ครั้งก่อนซึ่งระบบเติมไว้) → ใช้ Ward ล่าสุดของ AN นี้ให้เลย
  const wEl = form.el.ward;
  let wardNote = "";
  if (latest.ward && isWardAllowed(latest.ward) && wEl.value !== latest.ward && (!wEl.value || wEl.dataset.auto === "last")) {
    const wasFocused = document.activeElement === wEl;
    wEl.value = "";
    wEl.dataset.pending = latest.ward;
    form.renderMasterOptions();
    wEl.dataset.auto = "history";
    wEl.removeAttribute("aria-invalid");
    setLastWard(latest.ward);
    wEl.dispatchEvent(new Event("input", { bubbles: true })); // อัปเดตความคืบหน้า/ฉบับร่าง (ไม่ใช่ change: ไม่นับเป็นผู้ใช้เลือกเอง)
    scheduleFollow();
    wardNote = `<p class="an-ward-note">✓ เติม Ward เดิมให้แล้ว: <b>${escapeHtml(latest.ward)}</b> — เปลี่ยนได้ถ้าผู้ป่วยย้ายหอ</p>`;
    if (wasFocused) {
      const f = form.el;
      [f.pharm, f.drug].find((n) => !n.value.trim())?.focus();
    }
  }
  const pending = logs.filter((l) => l.outcomeStatus === "Pending").length;
  const today = getTodayLocalDateString();
  const todayCount = logs.filter((l) => l.serviceDate === today).length;
  const om = outcomeMeta(latest.outcomeStatus);
  banner.innerHTML = `${unsure}
    <div data-adr>${adrAlertHtml(currentAlerts, { highlightDrug: normalizeDrugName(form.el.drug.value) })}</div>
    <div class="rounded-2xl border border-amber-200 bg-amber-50 p-3 anim-in" role="status">
      <div class="flex items-start gap-2">
        <span aria-hidden="true" class="text-lg leading-none">${ico("alert")}</span>
        <div class="min-w-0 flex-1 text-sm">
          <p class="font-bold text-amber-900">พบประวัติ AN ${escapeHtml(an)} แล้ว ${logs.length} รายการ${todayCount ? ` (วันนี้ ${todayCount})` : ""}${pending ? ` • รอติดตาม ${pending}` : ""}</p>
          <p class="text-amber-900/90 mt-0.5 leading-relaxed">
            ล่าสุด ${escapeHtml(formatServiceDate(latest.serviceDate))} • ${escapeHtml(latest.ward || "-")} • ${escapeHtml(latest.pharmacistName || "-")}<br />
            ${escapeHtml(latest.drugName || "-")} — ${escapeHtml(latest.drpCategories.join(", ") || "-")}
            <span class="badge ${om.badge} ml-1">${escapeHtml(om.short)}</span>
          </p>${wardNote}
        </div>
      </div>
      <div class="an-acts mt-2 flex flex-wrap gap-2">
        <button type="button" class="btn btn-amber btn-sm" data-act="thread">${ico("timeline")} ดูประวัติเคสนี้ (AN Thread)</button>
        <button type="button" class="btn btn-ghost btn-sm" data-act="soap">${ico("soap")} เขียน SOAP ของ AN นี้</button>
        ${latest.drugName ? `<button type="button" class="btn btn-ghost btn-sm" data-act="copy">${ico("copy")} ใช้ข้อมูลเดิม: ${escapeHtml(latest.drugName)}${latest.drpCategories.length ? " + DRP" : ""}</button>` : ""}
        ${latest.ward && !form.el.ward.value && isWardAllowed(latest.ward) ? `<button type="button" class="btn btn-ghost btn-sm" data-act="ward">ใช้ Ward เดิม: ${escapeHtml(latest.ward)}</button>` : ""}
      </div>
    </div>`;
  banner.querySelector('[data-act="thread"]')?.addEventListener("click", () => ctx.openAnThread?.(an));
  // กล่องประวัติโผล่ทีหลัง → ดันช่องที่กำลังกรอกลงไปใต้แถบบันทึกได้ จึงเลื่อนให้เห็นอีกครั้ง
  { const a = document.activeElement; if (a && document.getElementById("quickLogFields")?.contains(a)) keepInViewSoon(a, 60); }
  banner.querySelector('[data-act="soap"]')?.addEventListener("click", () => ctx.openSoapForm?.({ preset: { an, ward: form.el.ward.value || latest.ward } }));
  checkAllergyDrug();
  banner.querySelector('[data-act="copy"]')?.addEventListener("click", () => {
    form.patch({
      drugName: latest.drugName,
      riskTags: latest.riskTags,
      drpCategories: latest.drpCategories,
      interventions: latest.interventions,
      detectionSource: latest.detectionSource,
    });
    if (latest.ward && !form.el.ward.value && isWardAllowed(latest.ward)) {
      form.el.ward.dataset.pending = latest.ward;
      form.renderMasterOptions();
    }
    toast("คัดลอกยา แท็ก DRP และการจัดการจากรายการล่าสุดแล้ว — ตรวจผลลัพธ์/ความรุนแรงก่อนบันทึก", "success", { duration: 3500 });
    checkAllergyDrug();
  });
  banner.querySelector('[data-act="ward"]')?.addEventListener("click", (e) => {
    form.el.ward.dataset.pending = latest.ward;
    form.renderMasterOptions();
    setLastWard(latest.ward);
    e.currentTarget.remove();
  });
}

async function submit() {
  if (!form) return;
  if (!isActive()) { toast("บัญชีของคุณยังไม่ได้รับสิทธิ์บันทึกข้อมูล", "error"); return; }
  if (!lock("quicklog")) return; // กันกดซ้ำ
  const primary = document.getElementById("qlSubmitPrimary");
  const btn = primary;
  try {
    form.flushSoap();
    const v = form.validate();
    if (!v.ok) {
      toast(`กรุณาระบุ: ${v.errors.join(", ")}`, "warn");
      nudge(primary); haptic("error");
      showStepOf(v.first); work.reveal(v.first);
      v.first?.scrollIntoView({ behavior: "smooth", block: "center" });
      if (v.first && ["INPUT", "SELECT", "TEXTAREA"].includes(v.first.tagName)) focusSoon(v.first, 250, { preventScroll: true });
      return;
    }
    const payload = form.read();
    if (form.hasSoap() && soapFollowBad(payload.serviceDate)) {
      toast("วันนัดติดตามใน SOAP ต้องไม่ก่อนวันที่บันทึก", "warn");
      work.reveal(form.el.soap.follow);
      form.el.soap.follow.scrollIntoView({ behavior: "smooth", block: "center" });
      focusSoon(form.el.soap.follow, 250, { preventScroll: true });
      return;
    }
    if (!isWardAllowed(payload.ward)) { toast("คุณไม่มีสิทธิ์บันทึกข้อมูลของหอผู้ป่วยนี้", "error"); return; }
    // กดบันทึกก่อนค้นประวัติ AN เสร็จ (พิมพ์เร็ว/ยังพิมพ์ AN แบบย่ออยู่) → ค้นก่อน ไม่งั้นพลาดเตือนแพ้ยา/เคสค้าง
    if (lookedUpAn !== payload.an) {
      if (form.el.an.value !== payload.an) form.el.an.value = payload.an;
      setButtonLoading(btn, true, "กำลังตรวจประวัติ AN…");
      await lookupAn();
      setButtonLoading(btn, false);
    }
    // เริ่มตรวจบันทึกซ้ำ (ต้องค้นจากเซิร์ฟเวอร์) ไปพร้อมกับที่ผู้ใช้อ่านคำเตือน → กดบันทึกแล้วรอน้อยลง
    const dupsP = findSameDayDuplicates(payload, form.drugList());
    const warns = sanityWarnings(payload);
    if (warns.length) {
      haptic("warn");
      let pick = 0;
      const go = await confirmDialog({
        title: "🔎 ตรวจสอบก่อนบันทึก",
        items: warns.map((w) => w.msg),
        onPick: (i) => { pick = i; },
        message: `${warns.length > 1 ? `พบ ${warns.length} ข้อ — แตะข้อที่ต้องการเพื่อไปแก้ช่องนั้น` : "แตะข้อความเพื่อไปแก้ช่องนั้น"} หรือบันทึกตามนี้ได้เลย`,
        confirmText: "บันทึกตามนี้",
        cancelText: "กลับไปแก้ไข",
      });
      if (!go) {
        jumpTo(warns[pick]?.node ?? warns[0].node);
        return;
      }
    }
    setButtonLoading(btn, true, "กำลังตรวจสอบ…");
    // หลายยา ปัญหาเดียวกัน → บันทึกแยกยาละ 1 รายการ (ข้อมูลอื่นเหมือนกัน)
    const drugs = form.drugList();
    const payloads = drugs.map((d) => ({ ...payload, drugName: d }));
    const dups = await dupsP;
    if (dups.length) {
      const lines = dups.slice(0, 3).map((l) => `• ${drugs.length > 1 ? `${l.drugName}: ` : ""}${l.pharmacistName || "-"} — ${l.drpCategories.join(", ") || "-"} (${outcomeMeta(l.outcomeStatus).short})`).join("\n");
      const ok = await confirmDialog({
        title: "⚠️ อาจเป็นการบันทึกซ้ำ",
        message: `AN ${payload.an} • ${[...new Set(dups.map((l) => l.drugName))].join(", ")}\nวันที่ ${formatServiceDate(payload.serviceDate)} มีบันทึกแล้ว ${dups.length} รายการ:\n${lines}${dups.length > 3 ? "\n…" : ""}\n\nถ้าเป็นปัญหาคนละเรื่อง กด “บันทึกเพิ่ม” ได้เลย`,
        confirmText: "บันทึกเพิ่ม",
        cancelText: "ยกเลิก (ไม่บันทึก)",
      });
      if (!ok) return;
    }
    // SOAP มาจากฟอร์มล้วน (ผู้ใช้ยังไม่ได้พิมพ์เอง) → อ่านทวนก่อน แล้วเลือกบันทึกพร้อม SOAP หรือเฉพาะ DRP
    const link = form.soapDraft();
    link?.sync();
    let withSoap = form.hasSoap();
    if (withSoap && link?.pure()) {
      const texts = await soapDraftDialog(payload, link.texts());
      if (!texts) return;
      withSoap = SOAP_BOXES.some((k) => str(texts[k]).trim());
      if (withSoap) link.apply(texts);
    }
    setButtonLoading(btn, false);
    setButtonLoading(btn, true);
    // ปัญหาต่อเนื่องของ AN เดิม → สะสมไว้รวมเป็นสรุปเดียว (เปลี่ยน AN = เริ่มชุดใหม่)
    if (batch.an !== payload.an) batch = { an: payload.an, items: [], history: currentAnLogs.slice() };
    // เก็บสภาพฟอร์มและชุดปัญหาก่อนบันทึก → ใช้ "↶ เลิกทำ" ในหน้าต่างสรุป
    const undo = {
      snap: { ...form.read(), drugName: normalizeDrugName(form.el.drug.value), extraDrugs: form.model.extraDrugs.slice(), soap: form.readSoap(), soapDraft: form.soapDraft()?.save() ?? null },
      batch: { ...batch, items: batch.items.slice() },
      logs: [], soapId: "",
    };
    let res = { status: "synced" };
    for (let i = 0; i < payloads.length; i++) {
      let r;
      try { r = await createLog(payloads[i]); }
      catch (err) {
        if (i > 0) {
          // บันทึกไปแล้วบางยา → นำยาที่บันทึกแล้วออกจากฟอร์ม กันบันทึกซ้ำเมื่อกดใหม่
          const left = drugs.slice(i);
          form.setValues({ ...form.read(), extraDrugs: left.slice(0, -1), drugName: left[left.length - 1], soap: form.readSoap(), soapDraft: form.soapDraft()?.save() ?? null });
          toast(`บันทึกแล้ว ${i} ยา (${drugs.slice(0, i).join(", ")}) — ยาที่เหลือยังไม่ได้บันทึก กรุณากดบันทึกอีกครั้ง`, "warn", { duration: 6000 });
        }
        throw err;
      }
      if (r?.status === "local") res = r; else if (res.status !== "local") res = r ?? res;
      if (r?.id) undo.logs.push({ ...payloads[i], id: r.id });
      recordDrugUse(payloads[i].drugName);
      recordDetailUse(payloads[i].drugName, payloads[i].drpDetails);
      batch.items.push(payloads[i]);
    }
    batch.saves = (batch.saves || 0) + 1; // จำนวนครั้งที่บันทึก = จำนวนปัญหา (หลายยาในครั้งเดียวนับ 1 ปัญหา)
    // มี S/O/A/P → บันทึก SOAP Note ของ AN นี้คู่กัน (บันทึก DRP สำเร็จแล้ว ถ้า SOAP ล้มเหลวจะเก็บข้อความไว้ในฟอร์มให้กดบันทึกเฉพาะ SOAP อีกครั้ง)
    let soapNote = null, soapLeft = null;
    const omit = withSoap ? form.unstated() : {}; // ก่อนล้างฟอร์ม
    if (withSoap) {
      const sp = soapPayload(payload, drugs);
      try { const sr = await createSoapNote(sp); soapNote = sp; undo.soapId = sr?.id || ""; if (sr?.status === "local") res = sr; }
      catch (err) { soapLeft = sp; toast(mapFirebaseError(err, "บันทึก DRP แล้ว แต่บันทึก SOAP Note ไม่สำเร็จ — กด “บันทึกเฉพาะ SOAP” อีกครั้ง"), "error", { duration: 6000 }); }
    }
    if (withSoap) recordSoapFeedback(form.soapFeedback());
    setLastWard(payload.ward);
    const done = batch;
    batch = { an: "", items: [], history: [] };
    form.reset({ keepContext: false });
    clearDraft();
    if (soapLeft) { form.setValues({ serviceDate: soapLeft.serviceDate, an: soapLeft.an, ward: soapLeft.ward, pharmacistName: soapLeft.pharmacistName, soap: soapLeft, soapDraft: undo.snap.soapDraft }); work.reveal(form.el.soapOnly); writeDraftNow(); }
    goStep(1, { scroll: false });
    try { if (!matchMedia("(prefers-reduced-motion: reduce)").matches) navigator.vibrate?.(res.status === "local" ? [12, 60, 12] : 14); } catch { /* ไม่รองรับการสั่น */ }
    // บันทึก SOAP ไม่สำเร็จ (ข้อความยังอยู่ในฟอร์ม) → ไม่มีปุ่มเลิกทำ กันฟอร์มถูกเขียนทับ
    openSummaryModal(done.items, res, { history: done.history, problems: done.saves, soap: soapNote, soapLogs: payloads, omit, toTop: true, undo: soapLeft || !undo.logs.length ? null : undo });
  } catch (err) {
    toast(mapFirebaseError(err, "บันทึกไม่สำเร็จ"), "error");
  } finally {
    setButtonLoading(btn, false);
    primary.disabled = false;
    unlock("quicklog");
    updateProgress();
    updateBatchNote();
    updatePreview();
  }
}

/* ---------- SOAP Note จากหน้าบันทึก ---------- */
/** ร่าง SOAP ก่อนบันทึก → { subjective, … } ที่ตรวจแล้ว · {} = บันทึกเฉพาะ DRP · null = กลับไปแก้ฟอร์ม */
function soapDraftDialog(v, draft) {
  return new Promise((resolve) => {
    let result = null;
    const names = { subjective: ["S", "Subjective"], objective: ["O", "Objective"], assessment: ["A", "Assessment"], plan: ["P", "Plan"] };
    const out = outcomeLine(v), ask = out && !draft.plan.split("\n").includes(out);
    const m = openModal({
      title: "🔗 SOAP จากข้อมูลที่กรอก", subtitle: `AN ${v.an} • ${v.ward} — อ่านทวนและแก้ไขได้ก่อนบันทึก`,
      body: `<div class="soap-draft-form">${SOAP_BOXES.map((k) => `<div class="soap-cell">
          <label class="soap-lab" for="sd-${k}"><span class="soap-letter soap-${names[k][0]}" aria-hidden="true">${names[k][0]}</span><span>${names[k][1]}</span></label>
          <textarea id="sd-${k}" class="se-input soap-input" data-sd="${k}" rows="${Math.min(8, Math.max(2, draft[k].split("\n").length))}" maxlength="3000" spellcheck="false" placeholder="${k === "subjective" ? "ไม่มีข้อมูลในฟอร์ม — พิมพ์คำบอกเล่าของผู้ป่วยเพิ่มได้" : "ไม่มีข้อมูลในฟอร์ม"}">${escapeHtml(draft[k])}</textarea>
          ${k === "plan" && ask ? `<button type="button" class="snippet-chip" data-sd-out title="ในฟอร์มยังเป็นค่าเริ่มต้น — แตะเมื่อได้ผลตอบรับแล้วจริง">＋ ${escapeHtml(out)}</button>` : ""}
        </div>`).join("")}</div>`,
      footer: `<div class="soap-draft-foot">
        <button type="button" class="btn btn-ghost" data-close>กลับไปแก้ไข</button>
        <button type="button" class="btn btn-soft" data-sd-go="drp">บันทึกเฉพาะ DRP</button>
        <button type="button" class="btn btn-primary" data-sd-go="soap" autofocus>บันทึกพร้อม SOAP</button></div>`,
      onClose: () => resolve(result),
    });
    m.root.addEventListener("click", (e) => {
      const add = e.target.closest("[data-sd-out]"), go = e.target.closest("[data-sd-go]")?.dataset.sdGo;
      if (add) { const t = m.body.querySelector('[data-sd="plan"]'); t.value = [t.value.trim(), out].filter(Boolean).join("\n"); add.remove(); t.focus({ preventScroll: true }); }
      if (!go) return;
      result = go === "drp" ? {} : Object.fromEntries(SOAP_BOXES.map((k) => [k, m.body.querySelector(`[data-sd="${k}"]`).value]));
      m.close(go);
    });
  });
}
/** ข้อมูล SOAP Note จากฟอร์ม: ปัญหา = ชื่อยา + DRP (ย่อ) */
/** SOAP ที่เรียบเรียงจากฟอร์มที่กำลังกรอก (ยังไม่บันทึก) — มี DRP/การจัดการแล้วจะรวมให้ */
function currentSoapText() {
  const v = form.read();
  const drugs = form.drugList();
  const hasLog = !!(v.drugName && (v.drpCategories.length || v.interventions.length));
  return composeSoapNote(soapPayload(v, drugs), hasLog ? [{ ...v, extraDrugs: drugs.filter((d) => d !== v.drugName) }] : [], { omit: form.unstated() });
}
function soapPayload(v, drugs = []) {
  const drp = arr(v.drpCategories).map((d) => DRP_CATEGORIES.find((c) => c.value === d)?.short ?? d);
  const problem = [drugs.join(", "), drp.join(", ")].filter(Boolean).join(" — ");
  return {
    serviceDate: v.serviceDate, an: v.an, ward: v.ward, pharmacistName: v.pharmacistName,
    problem: normalizeText(problem, 200), followUpDate: "", ...form.readSoap(),
  };
}
/** วันนัดติดตามก่อนวันที่บันทึก → true (และทำเครื่องหมายช่อง) */
function soapFollowBad(serviceDate) {
  const f = form.el.soap?.follow;
  if (!f) return false;
  const bad = !!f.value && (!isValidYmd(f.value) || (isValidYmd(serviceDate) && f.value < serviceDate));
  if (bad) f.setAttribute("aria-invalid", "true"); else f.removeAttribute("aria-invalid");
  return bad;
}
/** ไม่มีปัญหาเรื่องยา → บันทึกเฉพาะ SOAP Note (ต้องมีวันที่ AN Ward เภสัชกร และ S/O/A/P อย่างน้อย 1 ช่อง) */
async function saveSoapOnly() {
  if (!form) return;
  if (!isActive()) { toast("บัญชีของคุณยังไม่ได้รับสิทธิ์บันทึกข้อมูล", "error"); return; }
  if (!lock("quicklog")) return;
  const btn = form.el.soapOnly;
  try {
    form.soapDraft()?.sync();
    const v = form.read();
    const today = getTodayLocalDateString();
    const errors = [];
    const mark = (node, bad, msg) => { if (bad) { node.setAttribute("aria-invalid", "true"); errors.push([msg, node]); } else node.removeAttribute("aria-invalid"); };
    mark(form.el.date, !isValidYmd(v.serviceDate) || v.serviceDate > today || v.serviceDate < "2000-01-01", v.serviceDate > today ? "วันที่ (ห้ามเป็นวันในอนาคต)" : "วันที่");
    const anBad = anError(v.an);
    mark(form.el.an, !!anBad, anBad);
    mark(form.el.ward, !v.ward, "Ward");
    mark(form.el.pharm, !v.pharmacistName, "เภสัชกร");
    if (!form.hasSoap()) errors.push(["S/O/A/P อย่างน้อย 1 ช่อง", form.el.soap.subjective]);
    if (soapFollowBad(v.serviceDate)) errors.push(["วันนัดติดตาม (ต้องไม่ก่อนวันที่บันทึก)", form.el.soap.follow]);
    if (errors.length) {
      toast(`กรุณาระบุ: ${errors.map((x) => x[0]).join(", ")}`, "warn");
      showStepOf(errors[0][1]); work.reveal(errors[0][1]);
      errors[0][1].scrollIntoView({ behavior: "smooth", block: "center" });
      focusSoon(errors[0][1], 250, { preventScroll: true });
      return;
    }
    if (!isWardAllowed(v.ward)) { toast("คุณไม่มีสิทธิ์บันทึกข้อมูลของหอผู้ป่วยนี้", "error"); return; }
    setButtonLoading(btn, true, "กำลังบันทึก…");
    const sp = soapPayload(v, form.drugList());
    const res = await createSoapNote(sp);
    setLastWard(v.ward);
    form.reset({ keepContext: false });
    clearDraft();
    goStep(1, { scroll: false });
    const m = openModal({
      title: "บันทึก SOAP Note แล้ว",
      subtitle: `AN ${sp.an} • ${sp.ward}`,
      body: `<div class="space-y-3"><div>${res.status === "local" ? `<span class="badge badge-sync">${ico("hourglass")} บันทึกในเครื่องแล้ว — รอซิงค์ขึ้นระบบ</span>` : `<span class="badge badge-accepted">✓ บันทึกขึ้นระบบแล้ว${isDemo() ? " (Demo)" : ""}</span>`}</div>
        <p class="text-xs text-slate-500">ตัวอักษรล้วน วางใน Progress note ของ HOSxP ได้ทันที · ดู/แก้ภายหลังได้ที่แท็บ SOAP และ AN Thread</p>
        <pre class="copy-preview"></pre></div>`,
      footer: `<button type="button" class="btn btn-ghost" data-close>ปิด</button><button type="button" class="btn btn-primary" id="soapOnlyCopy" autofocus>${ico("copy")} คัดลอกข้อความ</button>`,
    });
    const txt = composeSoapNote(sp);
    m.body.querySelector(".copy-preview").textContent = txt;
    m.footer.querySelector("#soapOnlyCopy").addEventListener("click", (e) => copyTextWithFeedback(txt, e.currentTarget, toast, "คัดลอกแล้ว — นำไปวางใน HOSxP ได้เลย"));
  } catch (err) {
    toast(mapFirebaseError(err, "บันทึก SOAP Note ไม่สำเร็จ"), "error");
  } finally {
    setButtonLoading(btn, false);
    unlock("quicklog");
    updateProgress();
    updatePreview();
  }
}
/** เขียน SOAP ใหม่ (จากแท็บ SOAP / AN Thread / วันนี้) → มาที่หน้าบันทึก เติม AN/Ward แล้วโฟกัสช่อง S */
export async function startSoapInLog({ an = "", ward = "" } = {}) {
  if (!form) return;
  if (an && normalizeAn(form.el.an.value) !== normalizeAn(an)) await prefillFromLog({ an, ward });
  else ctx.switchTab?.("log");
  if (an && normalizeAn(form.el.an.value) !== normalizeAn(an)) return; // ผู้ใช้เลือกไม่ล้างฟอร์มเดิม
  goStep(1, { scroll: false });
  const s = form.el.soap?.subjective;
  if (!s) return;
  work.set("full");
  setTimeout(() => { s.scrollIntoView({ behavior: "smooth", block: "center" }); s.focus({ preventScroll: true }); }, 120);
}

/** บันทึกของ AN เดียวกัน ยาเดียวกัน (ยาใดยาหนึ่งในรายการ) วันที่ให้บริการเดียวกัน (ใครบันทึกก็ได้) */
async function findSameDayDuplicates(payload, drugs = [payload.drugName]) {
  let logs = [];
  try { logs = await fetchLogsByAn(payload.an); } catch { logs = state.logs.filter((l) => l.an === payload.an); }
  // เทียบแบบ drugMatches (ทั้งคำ) — "Meropenem" กับ "Meropenem 1 g" ถือเป็นยาเดียวกัน
  return logs.filter((l) => l.serviceDate === payload.serviceDate && drugs.some((d) => drugMatches(l.drugName, d)));
}

/**
 * Modal สรุปหลังบันทึก — ค่าเริ่มต้นเป็นข้อความสำหรับวางใน HOSxP (รวมทุกปัญหาที่บันทึกต่อเนื่องของ AN เดิม)
 * @param {object|object[]} logs
 * @param {{status: string}} res
 * @param {{history?: object[], problems?: number}} [opts] ประวัติเดิมของ AN (ใช้หาประวัติแพ้ยา/ADR), จำนวนปัญหา (หลายยาในครั้งเดียวนับ 1)
 */
/* ---------- ↶ เลิกทำหลังบันทึก ----------
 * ปุ่มในหน้าต่างสรุป ใช้ได้ UNDO_SEC วินาที: ลบรายการที่เพิ่งบันทึก (และ SOAP Note ที่บันทึกคู่กัน)
 * แล้วนำข้อมูลทั้งหมดกลับเข้าฟอร์ม — แก้แล้วกดบันทึกใหม่ได้ทันที (การลบมีบันทึกใน audit log ตามปกติ) */
const UNDO_SEC = 10;
function bindUndo(m, undo) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn btn-ghost undo-btn";
  btn.style.setProperty("--undo-dur", `${UNDO_SEC}s`);
  m.footer.prepend(btn);
  let left = UNDO_SEC, busy = false;
  const label = () => { btn.innerHTML = `<span aria-hidden="true">↶</span> เลิกทำ <span class="undo-sec">${left}</span>`; btn.setAttribute("aria-label", `เลิกทำการบันทึก (เหลือ ${left} วินาที)`); };
  label();
  const timer = setInterval(() => {
    if (busy) return;
    if (!btn.isConnected || --left <= 0) { clearInterval(timer); btn.classList.add("is-gone"); setTimeout(() => btn.remove(), 220); return; }
    label();
  }, 1000);
  btn.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    clearInterval(timer);
    setButtonLoading(btn, true, "กำลังเลิกทำ…");
    const failed = [];
    for (const l of undo.logs) { try { await deleteLog(l.id, l); } catch (err) { failed.push([l, err]); } }
    if (undo.soapId) { try { await deleteSoapNote(undo.soapId); } catch (err) { failed.push([{ drugName: "SOAP Note" }, err]); } }
    if (failed.length) {
      setButtonLoading(btn, false);
      btn.remove();
      haptic("error");
      toast(mapFirebaseError(failed[0][1], `เลิกทำไม่สำเร็จบางรายการ (${failed.map(([l]) => l.drugName).join(", ")}) — ลบเองได้ที่แท็บประวัติ`), "error", { duration: 7000 });
      return;
    }
    m.close("undo");
    batch = undo.batch.items.length ? undo.batch : { an: "", items: [], history: [] };
    ctx.switchTab?.("log");
    form.setValues(undo.snap);
    writeDraftNow();
    lookupAn().catch(() => {});
    updateProgress(); updateBatchNote(); updatePreview();
    haptic("ok");
    toast("เลิกทำแล้ว — ข้อมูลกลับมาอยู่ในฟอร์ม แก้แล้วกดบันทึกใหม่ได้เลย", "success", { duration: 4000 });
  });
}
export function openSummaryModal(logs, res = { status: "synced" }, opts = {}) {
  const list = Array.isArray(logs) ? logs : [logs];
  const log = list[list.length - 1];
  const problems = Math.min(list.length, opts.problems || list.length);
  let mode = opts.soap ? "soap" : "hosxp";
  const text = () => (mode === "soap" ? composeSoapNote(opts.soap, opts.soapLogs ?? [log], { alerts: adrAlerts([...arr(opts.history), ...list]), omit: opts.omit })
    : mode === "hosxp"
    ? formatHosxpNote(list, { alerts: adrAlerts([...arr(opts.history), ...list]) })
    : list.map(mode === "general" ? formatGeneralLogText : formatHandoverLogText).join(mode === "general" ? "\n" : "\n\n"));
  const statusHtml = res.status === "local"
    ? `<span class="badge badge-sync">${ico("hourglass")} บันทึกในเครื่องแล้ว — รอซิงค์ขึ้นระบบ</span>`
    : `<span class="badge badge-accepted">✓ บันทึกขึ้นระบบแล้ว${isDemo() ? " (Demo)" : ""}</span>`;
  const m = openModal({
    title: "บันทึกเคสเรียบร้อย",
    // ปิดหลังบันทึก → กลับขึ้นต้นฟอร์มพร้อมเริ่มเคสถัดไป (เดิมค้างอยู่ท้ายฟอร์มที่ว่างแล้ว)
    onClose: (reason) => {
      if (!opts.toTop || reason === "more" || reason === "undo" || state.activeTab !== "log") return;
      window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    },
    subtitle: `AN ${log.an} • ${log.ward}${problems > 1 ? ` • รวม ${problems} ปัญหา` : ""}${list.length > problems ? ` • ${list.length} ยา` : ""}`,
    body: `
      <div class="space-y-3">
        <div class="flex flex-wrap items-center gap-2">${res.status === "local" ? "" : `<svg class="done-check" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24"/><path d="M15 27l7.5 7.5L37 19"/></svg>`}${statusHtml}</div>
        <div id="sumSeg" class="seg seg-wrap"></div>
        <p id="sumHint" class="text-xs text-slate-500"></p>
        <pre id="sumPreview" class="copy-preview"></pre>
      </div>`,
    footer: `
      <button type="button" class="btn btn-ghost" data-close>ปิด</button>
      <button type="button" class="btn btn-soft" id="sumMore">${ico("plus")} เพิ่มปัญหาของ AN นี้</button>
      <button type="button" class="btn btn-primary" id="sumCopy" autofocus>${ico("copy")} คัดลอกข้อความ</button>`,
  });
  const preview = m.body.querySelector("#sumPreview");
  const hint = m.body.querySelector("#sumHint");
  const refresh = () => {
    preview.textContent = text();
    hint.textContent = mode === "soap"
      ? "SOAP Note ที่บันทึกไว้ (ตัวอักษรล้วน) — วางใน Progress note ของ HOSxP ได้ทันที · ดู/แก้ภายหลังได้ที่แท็บ SOAP และ AN Thread"
      : mode === "hosxp"
      ? "ข้อความตัวอักษรล้วน (ไม่มีอีโมจิ/สัญลักษณ์พิเศษ) วางในช่องบันทึกของ HOSxP ได้ทันที เพื่อสื่อสารกับแพทย์ พยาบาล และทีมสหวิชาชีพ"
      : mode === "general" ? "บรรทัดเดียวต่อปัญหา — เหมาะกับแชตกลุ่มหรือบันทึกย่อ" : "หลายบรรทัด พร้อมประเด็นติดตาม — เหมาะกับส่งเวร/ปรึกษาทีม";
  };
  renderSegmented(m.body.querySelector("#sumSeg"), [
    ...(opts.soap ? [{ value: "soap", label: "📝 SOAP (HOSxP)" }] : []),
    { value: "hosxp", label: "🏥 สำหรับ HOSxP" },
    { value: "general", label: "บันทึกทั่วไป" },
    { value: "handover", label: "ส่งต่อ/ปรึกษาทีม" },
  ], mode, (v) => { mode = v; refresh(); });
  refresh();
  m.footer.querySelector("#sumCopy").addEventListener("click", (e) => copyTextWithFeedback(text(), e.currentTarget, toast, mode === "hosxp" || mode === "soap" ? "คัดลอกแล้ว — นำไปวางใน HOSxP ได้เลย" : undefined));
  if (opts.undo) bindUndo(m, opts.undo);
  m.footer.querySelector("#sumMore").addEventListener("click", () => {
    m.close("more");
    // ต่อชุดเดิม: สรุปครั้งถัดไปจะรวมปัญหาที่เพิ่งบันทึกด้วย
    batch = { an: log.an, items: list.slice(), history: arr(opts.history), saves: problems };
    prefillFromLog(log);
    updateBatchNote();
  });
}
