/* =====================================================================
 * js/quick-log.js — Tab 1: บันทึกการบริบาล (Quick DRP & Care Log)
 *  - ฟอร์มแบบชิป/แท็ก บันทึกได้ใน < 1 นาที
 *  - AN lookup แบบ debounce (ทุกเภสัชกร ทุกวัน) + แบนเนอร์เตือน + เปิด AN Thread
 *  - Preset ทางคลินิกแตะครั้งเดียว + snippet ค่าทางคลินิก/หมายเหตุ
 *  - ไฮไลต์การจัดการที่ "แนะนำ" ตามแท็กความเสี่ยง/DRP ที่เลือก
 *  - ปุ่มบันทึก 2 แบบ + ล็อกกันกดซ้ำ + modal สรุปพร้อมคัดลอก 2 รูปแบบ
 *  - export createLogForm() ใช้ซ้ำในหน้าต่างแก้ไขเคส (history-handover.js)
 * ===================================================================== */

import {
  DETECTION_SOURCES, RISK_TAGS, DRP_CATEGORIES, INTERVENTIONS, OUTCOMES, SEVERITY_LEVELS,
  SUGGESTED_INTERVENTIONS, CLINICAL_PRESETS, VALUE_SNIPPETS, NOTE_SNIPPETS, RISK,
} from "./constants.js";
import {
  state, on, lock, unlock, getActivePharmacist, getLastWard, setLastWard, isDemo,
} from "./state.js";
import {
  escapeHtml, getTodayLocalDateString, normalizeAn, normalizeDrugName, normalizeText, normalizeMultiline,
  debounce, isValidYmd, formatServiceDate, formatGeneralLogText, formatHandoverLogText, copyTextWithFeedback,
  outcomeMeta, mapFirebaseError, arr,
} from "./utils.js";
import { $, $$, toast, openModal, renderChipGroup, renderSegmented, setSegmentedValue, bindClearButton, setButtonLoading } from "./ui.js";
import { createLog, fetchLogsByAn } from "./data-service.js";
import { getAllowedWards, isWardAllowed, isActive } from "./auth-rbac.js";

let ctx = {};
let form = null;          // controller ของฟอร์ม Tab 1
let lookupSeq = 0;

/* =====================================================================
 * createLogForm — ตัวสร้างฟอร์มที่ใช้ร่วมกัน (Tab 1 + Edit modal)
 * ===================================================================== */
let formSeq = 0;
/**
 * @param {HTMLElement} root
 * @param {{ initial?: object, presets?: boolean, anLookup?: boolean, editingId?: string, compact?: boolean }} opts
 */
export function createLogForm(root, opts = {}) {
  const p = `lf${++formSeq}`;
  const { presets = true, anLookup = true, editingId = "" } = opts;
  const model = {
    riskTags: new Set(),
    drpCategories: new Set(),
    interventions: new Set(),
    detectionSource: "Proactive",
    outcomeStatus: "Accepted",
    severityLevel: 1,
    isHighlight: false,
  };

  root.innerHTML = `
  <div class="grid gap-3 lg:gap-4 lg:grid-cols-2 items-start">
    <div class="space-y-3 lg:space-y-4">
      <!-- ข้อมูลผู้ป่วย & บริบท -->
      <section class="card card-pad space-y-3" aria-labelledby="${p}-ctx-title">
        <h3 id="${p}-ctx-title" class="section-title">🏥 ผู้ป่วย & บริบท</h3>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="field-label" for="${p}-date">วันที่ให้บริการ<span class="req">*</span></label>
            <input id="${p}-date" type="date" class="field tabular-nums" required />
          </div>
          <div>
            <label class="field-label" for="${p}-an">AN<span class="req">*</span></label>
            <div class="input-clear-wrap">
              <input id="${p}-an" type="text" class="field font-semibold tracking-wide tabular-nums uppercase" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="เช่น 6910234" maxlength="30" required />
              <button type="button" id="${p}-an-clear" class="input-clear" aria-label="ล้าง AN" hidden>✕</button>
            </div>
          </div>
        </div>
        <div id="${p}-an-banner" aria-live="polite"></div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="field-label" for="${p}-ward">หอผู้ป่วย (Ward)<span class="req">*</span></label>
            <select id="${p}-ward" class="field" required></select>
          </div>
          <div>
            <label class="field-label" for="${p}-pharm">เภสัชกรผู้บันทึก<span class="req">*</span></label>
            <input id="${p}-pharm" type="text" class="field" list="${p}-pharm-list" autocomplete="off" required />
            <datalist id="${p}-pharm-list"></datalist>
          </div>
        </div>
        <div>
          <span class="field-label">ที่มาของการพบปัญหา<span class="req">*</span></span>
          <div id="${p}-source" class="seg seg-wrap w-full"></div>
        </div>
      </section>

      ${presets ? `
      <section class="card card-pad space-y-2" aria-labelledby="${p}-preset-title">
        <div class="flex items-center justify-between gap-2">
          <h3 id="${p}-preset-title" class="section-title">⚡ Preset ด่วน</h3>
          <span class="section-hint">แตะเพื่อเติมชิป/ผลลัพธ์อัตโนมัติ</span>
        </div>
        <div id="${p}-presets" class="flex flex-wrap gap-2"></div>
      </section>` : ""}

      <!-- ยา & ความเสี่ยง -->
      <section class="card card-pad space-y-3" aria-labelledby="${p}-drug-title">
        <h3 id="${p}-drug-title" class="section-title">💊 ยา & ความเสี่ยง</h3>
        <div>
          <label class="field-label flex items-center gap-2" for="${p}-drug">ชื่อยา<span class="req">*</span><span id="${p}-had" class="badge badge-had" hidden>⚠️ HAD</span></label>
          <div class="input-clear-wrap">
            <input id="${p}-drug" type="text" class="field" list="${p}-drug-list" autocomplete="off" placeholder="พิมพ์เพื่อค้นหาจากรายการยา" maxlength="120" required />
            <button type="button" id="${p}-drug-clear" class="input-clear" aria-label="ล้างชื่อยา" hidden>✕</button>
          </div>
          <datalist id="${p}-drug-list"></datalist>
        </div>
        <div>
          <span class="field-label">แท็กความเสี่ยง / บริบท <span class="font-normal text-slate-400">(เลือกได้หลายข้อ)</span></span>
          <div id="${p}-risk" class="flex flex-wrap gap-2"></div>
        </div>
      </section>
    </div>

    <div class="space-y-3 lg:space-y-4">
      <!-- DRP & Intervention -->
      <section class="card card-pad space-y-3" aria-labelledby="${p}-drp-title">
        <h3 id="${p}-drp-title" class="section-title">🧩 ปัญหา DRP & การจัดการ</h3>
        <div>
          <span class="field-label">ประเภทปัญหา (DRP)<span class="req">*</span></span>
          <div id="${p}-drp" class="flex flex-wrap gap-2"></div>
        </div>
        <div>
          <span class="field-label">การจัดการของเภสัชกร<span class="req">*</span> <span class="font-normal text-slate-400">— ชิปเส้นประ = แนะนำตามแท็กที่เลือก</span></span>
          <div id="${p}-int" class="flex flex-wrap gap-2"></div>
        </div>
      </section>

      <!-- ค่าทางคลินิก -->
      <section class="card card-pad space-y-3" aria-labelledby="${p}-val-title">
        <h3 id="${p}-val-title" class="section-title">🔬 ค่าทางคลินิก & รายละเอียด <span class="text-xs font-normal text-slate-400">(ไม่บังคับ)</span></h3>
        <div>
          <label class="field-label" for="${p}-values">ค่าอ้างอิง (CrCl / eGFR, INR, น้ำหนัก / อายุ)</label>
          <input id="${p}-values" type="text" class="field tabular-nums" maxlength="300" placeholder="เช่น CrCl 28 ml/min, INR 3.8" autocomplete="off" />
          <div id="${p}-values-snips" class="flex flex-wrap gap-1.5 mt-2"></div>
        </div>
        <div>
          <label class="field-label" for="${p}-note">รายละเอียดสั้น ๆ</label>
          <textarea id="${p}-note" class="field" rows="2" maxlength="1500" placeholder="เช่น ขอปรับขนาดยาตาม CrCl เป็น ..."></textarea>
          <div id="${p}-note-snips" class="flex flex-wrap gap-1.5 mt-2"></div>
        </div>
      </section>

      <!-- ผลลัพธ์ -->
      <section class="card card-pad space-y-3" aria-labelledby="${p}-out-title">
        <h3 id="${p}-out-title" class="section-title">✅ ผลลัพธ์ & ความรุนแรง</h3>
        <div>
          <span class="field-label">ผลการตอบรับ<span class="req">*</span></span>
          <div id="${p}-outcome" class="seg seg-wrap seg-outcome w-full grid grid-cols-2 sm:grid-cols-4"></div>
        </div>
        <div>
          <span class="field-label">ระดับความรุนแรงที่ป้องกันได้<span class="req">*</span></span>
          <div id="${p}-sev" class="seg seg-wrap seg-sev w-full grid grid-cols-1 sm:grid-cols-3"></div>
        </div>
        <div class="switch-row rounded-xl bg-amber-50/60 border border-amber-100 px-3 py-1">
          <label for="${p}-hl" class="text-sm font-semibold text-amber-900 cursor-pointer">⭐ ปักหมุดเป็นเคสผลงานเด่นของฝ่าย</label>
          <button id="${p}-hl" type="button" role="switch" class="switch" aria-checked="false"></button>
        </div>
      </section>
    </div>
  </div>`;

  const el = {
    date: $(`#${p}-date`, root), an: $(`#${p}-an`, root), anClear: $(`#${p}-an-clear`, root), anBanner: $(`#${p}-an-banner`, root),
    ward: $(`#${p}-ward`, root), pharm: $(`#${p}-pharm`, root), pharmList: $(`#${p}-pharm-list`, root),
    source: $(`#${p}-source`, root), presets: $(`#${p}-presets`, root), drug: $(`#${p}-drug`, root), drugClear: $(`#${p}-drug-clear`, root),
    drugList: $(`#${p}-drug-list`, root), had: $(`#${p}-had`, root), risk: $(`#${p}-risk`, root), drp: $(`#${p}-drp`, root), int: $(`#${p}-int`, root),
    values: $(`#${p}-values`, root), valuesSnips: $(`#${p}-values-snips`, root), note: $(`#${p}-note`, root), noteSnips: $(`#${p}-note-snips`, root),
    outcome: $(`#${p}-outcome`, root), sev: $(`#${p}-sev`, root), hl: $(`#${p}-hl`, root),
  };

  /* ---------- renderers ---------- */
  const suggestedSet = () => {
    const s = new Set();
    for (const t of [...model.riskTags, ...model.drpCategories]) (SUGGESTED_INTERVENTIONS[t] ?? []).forEach((v) => s.add(v));
    return s;
  };
  const renderRisk = () => renderChipGroup(el.risk, RISK_TAGS.map((t) => ({ value: t.value, label: t.value, icon: t.icon })), model.riskTags, { variant: "risk", onChange: renderInt });
  const renderDrp = () => renderChipGroup(el.drp, DRP_CATEGORIES.map((t) => ({ value: t.value })), model.drpCategories, { variant: "drp", onChange: () => { renderInt(); clearInvalid(el.drp); } });
  function renderInt() {
    renderChipGroup(el.int, INTERVENTIONS.map((t) => ({ value: t.value })), model.interventions, { variant: "int", suggested: suggestedSet(), sortSuggestedFirst: true, onChange: () => clearInvalid(el.int) });
  }
  const renderSource = () => renderSegmented(el.source, DETECTION_SOURCES.map((s) => ({ value: s.value, label: s.label })), model.detectionSource, (v) => { model.detectionSource = v; });
  const renderOutcome = () => renderSegmented(el.outcome, OUTCOMES.map((o) => ({ value: o.value, label: o.label })), model.outcomeStatus, (v) => { model.outcomeStatus = v; });
  const renderSev = () => renderSegmented(el.sev, SEVERITY_LEVELS.map((s) => ({ value: s.value, label: s.label })), model.severityLevel, (v) => { model.severityLevel = Number(v); });
  const renderHl = () => el.hl.setAttribute("aria-checked", String(model.isHighlight));

  function renderMasterOptions() {
    const all = state.masterData.wards;
    const allowed = getAllowedWards(all);
    const current = el.ward.value || el.ward.dataset.pending || "";
    const list = [...allowed];
    if (current && !list.includes(current)) list.push(current); // แสดงค่าเดิม (โหมดแก้ไข)
    el.ward.innerHTML = `<option value="">— เลือกหอผู้ป่วย —</option>` + list.map((w) => `<option value="${escapeHtml(w)}">${escapeHtml(w)}${allowed.includes(w) ? "" : " (ไม่มีสิทธิ์)"}</option>`).join("");
    if (current && list.includes(current)) { el.ward.value = current; delete el.ward.dataset.pending; }
    el.drugList.innerHTML = state.masterData.drugs.map((d) => `<option value="${escapeHtml(d.name)}"${d.isHad ? ' label="⚠️ HAD"' : ""}></option>`).join("");
    el.pharmList.innerHTML = (ctx.pharmacistOptions?.() ?? state.masterData.pharmacists).map((n) => `<option value="${escapeHtml(n)}"></option>`).join("");
    updateHad();
  }
  function drugMeta(name) {
    const n = normalizeDrugName(name).toLowerCase();
    return n ? state.masterData.drugs.find((d) => d.name.toLowerCase() === n) : null;
  }
  function updateHad() {
    el.had.hidden = !drugMeta(el.drug.value)?.isHad;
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
  el.valuesSnips.innerHTML = VALUE_SNIPPETS.map((s) => `<button type="button" class="snippet-chip tabular-nums" data-snip="${escapeHtml(s)}">+ ${escapeHtml(s)}</button>`).join("");
  el.noteSnips.innerHTML = NOTE_SNIPPETS.map((s) => `<button type="button" class="snippet-chip" data-snip="${escapeHtml(s)}">+ ${escapeHtml(s)}</button>`).join("");
  el.valuesSnips.addEventListener("click", (e) => { const b = e.target.closest("[data-snip]"); if (b) insertSnippet(el.values, b.dataset.snip, ", "); });
  el.noteSnips.addEventListener("click", (e) => { const b = e.target.closest("[data-snip]"); if (b) insertSnippet(el.note, b.dataset.snip, " "); });

  if (el.presets) {
    el.presets.innerHTML = CLINICAL_PRESETS.map((pr) => `<button type="button" class="chip" data-preset="${escapeHtml(pr.id)}"><span aria-hidden="true">${escapeHtml(pr.icon)}</span>${escapeHtml(pr.label)}</button>`).join("");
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
    if (pr.outcome) { model.outcomeStatus = pr.outcome; setSegmentedValue(el.outcome, pr.outcome); }
    if (pr.severity) { model.severityLevel = pr.severity; setSegmentedValue(el.sev, pr.severity); }
    if (pr.values && !el.values.value.includes(pr.values.replace(" ...", ""))) el.values.value = el.values.value.trim() ? `${el.values.value.trim()}, ${pr.values}` : pr.values;
    if (pr.note && !el.note.value.includes(pr.note)) el.note.value = el.note.value.trim() ? `${el.note.value.trim()} ${pr.note}` : pr.note;
    renderRisk(); renderDrp(); renderInt();
    clearInvalid(el.drp); clearInvalid(el.int);
    if (!el.drug.value.trim()) el.drug.focus({ preventScroll: false });
  }

  /* ---------- events ---------- */
  bindClearButton(el.an, el.anClear, () => { el.anBanner.innerHTML = ""; });
  bindClearButton(el.drug, el.drugClear, updateHad);
  el.an.addEventListener("blur", () => { const n = normalizeAn(el.an.value); if (n !== el.an.value) el.an.value = n; });
  el.an.addEventListener("input", () => clearInvalid(el.an));
  el.drug.addEventListener("input", () => { updateHad(); clearInvalid(el.drug); });
  el.drug.addEventListener("change", () => {
    el.drug.value = normalizeDrugName(el.drug.value);
    const meta = drugMeta(el.drug.value);
    if (meta) el.drug.value = meta.name; // ใช้ชื่อมาตรฐานจาก master
    updateHad();
    if (meta?.isHad && !model.riskTags.has(RISK.HAD)) { model.riskTags.add(RISK.HAD); renderRisk(); renderInt(); }
  });
  el.ward.addEventListener("change", () => clearInvalid(el.ward));
  el.pharm.addEventListener("input", () => clearInvalid(el.pharm));
  el.date.addEventListener("change", () => clearInvalid(el.date));
  el.hl.addEventListener("click", () => { model.isHighlight = !model.isHighlight; renderHl(); });

  /* ---------- validation ---------- */
  function markInvalid(node) { node.setAttribute("aria-invalid", "true"); if (!["INPUT", "SELECT", "TEXTAREA"].includes(node.tagName)) node.classList.add("ring-2", "ring-rose-300", "rounded-xl", "p-1"); }
  function clearInvalid(node) { node?.removeAttribute("aria-invalid"); node?.classList.remove("ring-2", "ring-rose-300", "rounded-xl", "p-1"); }
  function validate() {
    const errors = [];
    const v = read();
    [el.date, el.an, el.ward, el.pharm, el.drug, el.drp, el.int].forEach(clearInvalid);
    if (!isValidYmd(v.serviceDate)) { errors.push("วันที่ให้บริการ"); markInvalid(el.date); }
    if (!v.an) { errors.push("AN"); markInvalid(el.an); }
    if (!v.ward) { errors.push("Ward"); markInvalid(el.ward); }
    if (!v.pharmacistName) { errors.push("ชื่อเภสัชกร"); markInvalid(el.pharm); }
    if (!v.drugName) { errors.push("ชื่อยา"); markInvalid(el.drug); }
    if (!v.drpCategories.length) { errors.push("ประเภทปัญหา DRP"); markInvalid(el.drp); }
    if (!v.interventions.length) { errors.push("การจัดการ"); markInvalid(el.int); }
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
      drugName: normalizeDrugName(el.drug.value),
      riskTags: ordered(model.riskTags, RISK_TAGS),
      drpCategories: ordered(model.drpCategories, DRP_CATEGORIES),
      interventions: ordered(model.interventions, INTERVENTIONS),
      clinicalValues: normalizeText(el.values.value, 300),
      clinicalNote: normalizeMultiline(el.note.value, 1500),
      outcomeStatus: model.outcomeStatus,
      severityLevel: model.severityLevel,
      isHighlight: model.isHighlight,
    };
  }
  function setValues(v = {}) {
    el.date.value = v.serviceDate || getTodayLocalDateString();
    el.an.value = v.an ?? "";
    el.ward.dataset.pending = v.ward ?? "";
    el.ward.value = v.ward ?? "";
    el.pharm.value = v.pharmacistName ?? "";
    el.drug.value = v.drugName ?? "";
    el.values.value = v.clinicalValues ?? "";
    el.note.value = v.clinicalNote ?? "";
    model.riskTags = new Set(arr(v.riskTags));
    model.drpCategories = new Set(arr(v.drpCategories));
    model.interventions = new Set(arr(v.interventions));
    model.detectionSource = v.detectionSource || "Proactive";
    model.outcomeStatus = v.outcomeStatus || "Accepted";
    model.severityLevel = [1, 2, 3].includes(Number(v.severityLevel)) ? Number(v.severityLevel) : 1;
    model.isHighlight = v.isHighlight === true;
    renderAll();
    $$(`#${el.an.id}, #${el.drug.id}`, root).forEach((i) => i.dispatchEvent(new Event("input")));
  }
  /** reset หลังบันทึก — keepContext=true คงวันที่/AN/Ward/เภสัชกร (เพิ่มปัญหาถัดไปของ AN เดิม) */
  function reset({ keepContext = false } = {}) {
    const keep = { serviceDate: el.date.value || getTodayLocalDateString(), ward: el.ward.value, pharmacistName: el.pharm.value, an: keepContext ? el.an.value : "", detectionSource: keepContext ? model.detectionSource : "Proactive" };
    setValues(keep);
    if (!keepContext) el.anBanner.innerHTML = "";
    [el.date, el.an, el.ward, el.pharm, el.drug, el.drp, el.int].forEach(clearInvalid);
  }
  function renderAll() {
    renderMasterOptions(); renderSource(); renderRisk(); renderDrp(); renderInt(); renderOutcome(); renderSev(); renderHl(); updateHad();
  }

  renderAll();
  if (opts.initial) setValues(opts.initial);

  return { el, model, read, validate, reset, setValues, renderMasterOptions, editingId, anLookup };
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
        <p class="text-sm text-slate-500">Quick DRP & Care Log — แตะชิปเพื่อบันทึกให้เสร็จภายใน 1 นาที</p>
      </div>
      <button type="button" id="qlResetBtn" class="btn btn-ghost btn-sm">↺ ล้างฟอร์ม</button>
    </div>
    <form id="quickLogForm" novalidate autocomplete="off">
      <div id="quickLogFields"></div>
      <div class="action-bar mt-4 grid grid-cols-2 gap-2">
        <button type="submit" id="qlSubmitPrimary" class="btn btn-primary text-base">💾 บันทึกเคส</button>
        <button type="button" id="qlSubmitNext" class="btn btn-soft !px-2 text-sm sm:text-base" title="บันทึกและเพิ่มปัญหาถัดไปของ AN เดิม"><span class="sm:hidden">➕ บันทึก + ปัญหาถัดไป (AN เดิม)</span><span class="hidden sm:inline">➕ บันทึกและเพิ่มปัญหาถัดไปของ AN เดิม</span></button>
      </div>
    </form>`;
  form = createLogForm(document.getElementById("quickLogFields"), { presets: true, anLookup: true });
  const fEl = form.el;

  // AN lookup (debounced 220ms)
  const runLookup = debounce(() => lookupAn(), 220);
  fEl.an.addEventListener("input", () => {
    if (!normalizeAn(fEl.an.value)) { fEl.anBanner.innerHTML = ""; runLookup.cancel(); return; }
    runLookup();
  });
  fEl.ward.addEventListener("change", () => { if (fEl.ward.value) setLastWard(fEl.ward.value); });

  document.getElementById("quickLogForm").addEventListener("submit", (e) => { e.preventDefault(); submit("primary"); });
  document.getElementById("qlSubmitNext").addEventListener("click", () => submit("next"));
  document.getElementById("qlResetBtn").addEventListener("click", () => { form.reset({ keepContext: false }); toast("ล้างฟอร์มแล้ว", "info", { duration: 1200 }); });

  on("master", () => form?.renderMasterOptions());
  on("profile", () => { form?.renderMasterOptions(); applyDefaults({ onlyEmpty: true }); });
  ctx.prefillQuickLog = prefillFromLog;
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
  }
}

export function onSessionStart() {
  if (!form) return;
  form.setValues({});
  applyDefaults();
}
export function onSessionEnd() {
  lookupSeq++;
  if (!form) return;
  form.setValues({});
  form.el.anBanner.innerHTML = "";
  unlock("quicklog");
  setButtonLoading(document.getElementById("qlSubmitPrimary"), false);
  setButtonLoading(document.getElementById("qlSubmitNext"), false);
}
export function onShow() {
  // วันที่ default ต้องเป็นวันปัจจุบันเสมอ หากแอปเปิดค้างข้ามเที่ยงคืนและฟอร์มยังว่าง
  if (form && !form.el.an.value && !form.el.drug.value) form.el.date.value = getTodayLocalDateString();
}
export function onProfileChanged() { form?.renderMasterOptions(); }

/** เติม AN/Ward จากบันทึกเดิม (ใช้ "บันทึกปัญหาเพิ่มของ AN นี้" จาก History/AN Thread) */
export function prefillFromLog(log) {
  if (!form || !log) return;
  form.reset({ keepContext: false });
  form.el.an.value = log.an ?? "";
  if (log.ward && isWardAllowed(log.ward)) { form.el.ward.dataset.pending = log.ward; form.renderMasterOptions(); }
  form.el.an.dispatchEvent(new Event("input"));
  ctx.switchTab?.("log");
  setTimeout(() => form.el.drug.focus(), 60);
  toast(`พร้อมบันทึกปัญหาใหม่ของ AN ${log.an}`, "info");
}

async function lookupAn() {
  const an = normalizeAn(form.el.an.value);
  const seq = ++lookupSeq;
  const banner = form.el.anBanner;
  if (!an) { banner.innerHTML = ""; return; }
  banner.innerHTML = `<div class="skeleton h-12 w-full"></div>`;
  let logs = [];
  try { logs = await fetchLogsByAn(an); } catch (err) { logs = []; }
  if (seq !== lookupSeq || normalizeAn(form.el.an.value) !== an) return; // ผลลัพธ์เก่า
  if (!logs.length) {
    banner.innerHTML = `<p class="text-xs text-slate-500 px-1">🆕 ยังไม่มีประวัติการบริบาลของ AN นี้</p>`;
    return;
  }
  const latest = logs[logs.length - 1];
  const pending = logs.filter((l) => l.outcomeStatus === "Pending").length;
  const today = getTodayLocalDateString();
  const todayCount = logs.filter((l) => l.serviceDate === today).length;
  const om = outcomeMeta(latest.outcomeStatus);
  banner.innerHTML = `
    <div class="rounded-2xl border border-amber-200 bg-amber-50 p-3 anim-in" role="status">
      <div class="flex items-start gap-2">
        <span aria-hidden="true" class="text-lg leading-none">⚠️</span>
        <div class="min-w-0 flex-1 text-sm">
          <p class="font-bold text-amber-900">พบประวัติ AN ${escapeHtml(an)} แล้ว ${logs.length} รายการ${todayCount ? ` (วันนี้ ${todayCount})` : ""}${pending ? ` • รอติดตาม ${pending}` : ""}</p>
          <p class="text-amber-900/90 mt-0.5 leading-relaxed">
            ล่าสุด ${escapeHtml(formatServiceDate(latest.serviceDate))} • ${escapeHtml(latest.ward || "-")} • ${escapeHtml(latest.pharmacistName || "-")}<br />
            ${escapeHtml(latest.drugName || "-")} — ${escapeHtml(latest.drpCategories.join(", ") || "-")}
            <span class="badge ${om.badge} ml-1">${escapeHtml(om.short)}</span>
          </p>
        </div>
      </div>
      <div class="mt-2 flex flex-wrap gap-2">
        <button type="button" class="btn btn-amber btn-sm" data-act="thread">🧵 ดูประวัติเคสนี้ (AN Thread)</button>
        ${latest.ward && !form.el.ward.value && isWardAllowed(latest.ward) ? `<button type="button" class="btn btn-ghost btn-sm" data-act="ward">ใช้ Ward เดิม: ${escapeHtml(latest.ward)}</button>` : ""}
      </div>
    </div>`;
  banner.querySelector('[data-act="thread"]')?.addEventListener("click", () => ctx.openAnThread?.(an));
  banner.querySelector('[data-act="ward"]')?.addEventListener("click", (e) => {
    form.el.ward.dataset.pending = latest.ward;
    form.renderMasterOptions();
    setLastWard(latest.ward);
    e.currentTarget.remove();
  });
}

async function submit(mode) {
  if (!form) return;
  if (!isActive()) { toast("บัญชีของคุณยังไม่ได้รับสิทธิ์บันทึกข้อมูล", "error"); return; }
  if (!lock("quicklog")) return; // กันกดซ้ำ
  const primary = document.getElementById("qlSubmitPrimary");
  const next = document.getElementById("qlSubmitNext");
  const btn = mode === "primary" ? primary : next;
  try {
    const v = form.validate();
    if (!v.ok) {
      toast(`กรุณาระบุ: ${v.errors.join(", ")}`, "warn");
      v.first?.scrollIntoView({ behavior: "smooth", block: "center" });
      if (v.first && ["INPUT", "SELECT", "TEXTAREA"].includes(v.first.tagName)) setTimeout(() => v.first.focus({ preventScroll: true }), 250);
      return;
    }
    const payload = form.read();
    if (!isWardAllowed(payload.ward)) { toast("คุณไม่มีสิทธิ์บันทึกข้อมูลของหอผู้ป่วยนี้", "error"); return; }
    setButtonLoading(btn, true);
    (btn === primary ? next : primary).disabled = true;
    const res = await createLog(payload);
    setLastWard(payload.ward);
    if (mode === "primary") {
      form.reset({ keepContext: false });
      openSummaryModal(payload, res);
    } else {
      form.reset({ keepContext: true });
      toast(res.status === "local" ? "บันทึกในเครื่องแล้ว (รอซิงค์) — เพิ่มปัญหาถัดไปของ AN เดิมได้เลย" : "บันทึกแล้ว — เพิ่มปัญหาถัดไปของ AN เดิมได้เลย", res.status === "local" ? "warn" : "success");
      form.el.an.dispatchEvent(new Event("input"));
      setTimeout(() => form.el.drug.focus(), 50);
    }
  } catch (err) {
    toast(mapFirebaseError(err, "บันทึกไม่สำเร็จ"), "error");
  } finally {
    setButtonLoading(btn, false);
    primary.disabled = false;
    next.disabled = false;
    unlock("quicklog");
  }
}

/** Modal สรุปหลังบันทึก พร้อม toggle 2 รูปแบบ + คัดลอก */
export function openSummaryModal(log, res = { status: "synced" }) {
  let mode = "general";
  const text = () => (mode === "general" ? formatGeneralLogText(log) : formatHandoverLogText(log));
  const statusHtml = res.status === "local"
    ? `<span class="badge badge-sync">⏳ บันทึกในเครื่องแล้ว — รอซิงค์ขึ้นระบบ</span>`
    : `<span class="badge badge-accepted">✓ บันทึกขึ้นระบบแล้ว${isDemo() ? " (Demo)" : ""}</span>`;
  const m = openModal({
    title: "บันทึกเคสเรียบร้อย",
    subtitle: `AN ${log.an} • ${log.ward}`,
    body: `
      <div class="space-y-3">
        <div>${statusHtml}</div>
        <div id="sumSeg" class="seg"></div>
        <pre id="sumPreview" class="copy-preview"></pre>
      </div>`,
    footer: `
      <button type="button" class="btn btn-ghost" data-close>ปิด</button>
      <button type="button" class="btn btn-primary" id="sumCopy" autofocus>📋 คัดลอกข้อความ</button>`,
  });
  const preview = m.body.querySelector("#sumPreview");
  const refresh = () => { preview.textContent = text(); };
  renderSegmented(m.body.querySelector("#sumSeg"), [
    { value: "general", label: "รูปแบบบันทึกทั่วไป" },
    { value: "handover", label: "รูปแบบสรุปส่งต่อ/ปรึกษาทีม" },
  ], mode, (v) => { mode = v; refresh(); });
  refresh();
  m.footer.querySelector("#sumCopy").addEventListener("click", (e) => copyTextWithFeedback(text(), e.currentTarget, toast));
}
