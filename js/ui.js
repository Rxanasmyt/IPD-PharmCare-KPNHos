/* =====================================================================
 * js/ui.js — UI primitives: toast, modal, confirm, chip groups,
 * segmented pills, skeletons, input clear (✕)
 * ===================================================================== */

import { escapeHtml, drugMatches, toLocalDateString, formatServiceDate } from "./utils.js";
import { CLINICAL_OUTCOMES } from "./constants.js";
import { ico, emo, icoText } from "./icons.js";
import { lastTap } from "./ui-motion.js";

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* ---------- Toast ---------- */
const TOAST_ICONS = { success: "tick", error: "alert", warn: "alert", info: "bulb" };
let lastToast = { msg: "", at: 0 };
/** action: { label, run } = ปุ่มในแถบแจ้งเตือน (กดได้ครั้งเดียว) */
export function toast(message, type = "info", { duration, action } = {}) {
  const container = document.getElementById("toastContainer");
  if (!container) return;
  const now = Date.now();
  if (lastToast.msg === message && now - lastToast.at < 1200) return; // กันซ้ำรัว ๆ
  lastToast = { msg: message, at: now };
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.setAttribute("role", type === "error" ? "alert" : "status");
  const ms = duration ?? (type === "error" ? 6000 : 3200);
  el.style.setProperty("--toast-dur", `${ms}ms`);
  el.innerHTML = `<span aria-hidden="true" class="toast-ico">${ico(TOAST_ICONS[type] ?? "bulb")}</span><span class="flex-1">${escapeHtml(message)}</span>${action ? `<button type="button" class="toast-act">${escapeHtml(action.label)}</button>` : ""}<button type="button" class="toast-x" aria-label="ปิดการแจ้งเตือน">${ico("x")}</button>`;
  const remove = () => {
    if (!el.isConnected) return;
    el.classList.add("leaving");
    setTimeout(() => el.remove(), 160);
  };
  el.querySelector(".toast-x").addEventListener("click", remove);
  el.querySelector(".toast-act")?.addEventListener("click", (e) => { e.currentTarget.disabled = true; remove(); action.run(); }, { once: true });
  container.appendChild(el);
  while (container.children.length > 4) container.firstElementChild.remove();
  setTimeout(remove, ms);
}

/* ---------- Modal ---------- */
const modalStack = [];
function focusables(root) {
  return $$('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', root)
    .filter((el) => el.offsetParent !== null || el === document.activeElement);
}
/**
 * openModal({ title, body: string|Node, footer?: string|Node, size?: "wide"|"narrow", onClose?, dismissible? })
 * คืน { root, body, footer, close }
 */
/** beforeClose: (reason) => boolean|Promise<boolean> — คืน false เพื่อไม่ปิด (เช่น มีการแก้ไขที่ยังไม่บันทึก) ใช้กับการปิดโดยผู้ใช้เท่านั้น */
/** guardDirty: true — ถ้าผู้ใช้แก้ช่องในหน้าต่างแล้วกดปิด/Esc/แตะพื้นหลัง → ถามก่อนทิ้ง (ใช้กับฟอร์มที่ไม่มีฉบับร่าง) */
/* ---------- คงตำแหน่งโฟกัสคีย์บอร์ดเมื่อส่วนของหน้าถูกวาดใหม่ ----------
 * เช่น กดชิปตัวกรอง / ปุ่มช่วงเวลา แล้วรายการถูกสร้างใหม่ทั้งชุด → ปุ่มเดิมหายไป โฟกัสหลุดไปบนสุดของหน้า
 * → ย้ายโฟกัสไปที่ปุ่มตัวใหม่ที่ตรงกัน (id เดียวกัน หรือ data-* และข้อความเดียวกัน) โดยไม่เลื่อนจอ */
const FOCUS_ATTRS = ["data-act", "data-sact", "data-id", "data-value", "data-status", "data-quick", "data-an", "data-tab", "data-view", "data-outcome"];
let lastFocusEl = null;
let lastFocusSig = null;
function focusSig(el) {
  if (!el || el === document.body || !el.closest?.("#mainContent")) return null; // เฉพาะเนื้อหาหลัก (หน้าต่างจัดการโฟกัสเอง)
  const attrs = FOCUS_ATTRS.filter((a) => el.hasAttribute(a)).map((a) => [a, el.getAttribute(a)]);
  if (!el.id && !attrs.length) return null;
  return { id: el.id, tag: el.tagName, attrs, text: el.textContent.trim().replace(/\s+/g, " ").slice(0, 60), panel: el.closest(".tab-panel")?.id || "" };
}
function findBySig(sig) {
  const usable = (e) => e && e.isConnected && !e.disabled && !e.closest("[inert], [hidden]") && e.getClientRects().length > 0;
  if (sig.id) { const e = document.getElementById(sig.id); return usable(e) ? e : null; }
  const scope = (sig.panel && document.getElementById(sig.panel)) || document.getElementById("mainContent");
  const sel = sig.tag.toLowerCase() + sig.attrs.map(([a, v]) => `[${a}="${CSS.escape(v)}"]`).join("");
  const all = [...scope.querySelectorAll(sel)].filter(usable);
  // ข้อความบนปุ่มเปลี่ยนได้ (เช่น ตัวเลขนับ) → ใช้เทียบเฉพาะเมื่อมีหลายตัวให้เลือก
  return all.length === 1 ? all[0] : all.find((e) => e.textContent.trim().replace(/\s+/g, " ").slice(0, 60) === sig.text) || null;
}
document.addEventListener("focusin", (e) => { lastFocusEl = e.target; lastFocusSig = focusSig(e.target); }, true);
if (typeof MutationObserver === "function") {
  new MutationObserver(() => {
    if (!lastFocusEl || lastFocusEl.isConnected || !lastFocusSig) return;
    const ae = document.activeElement;
    if (ae && ae !== document.body) return; // ผู้ใช้/โค้ดย้ายโฟกัสไปที่อื่นแล้ว
    const sig = lastFocusSig;
    lastFocusEl = null;
    const next = findBySig(sig);
    if (next) { try { next.focus({ preventScroll: true }); } catch { /* ignore */ } }
  }).observe(document.documentElement, { childList: true, subtree: true });
}

/* ---------- ปุ่มย้อนกลับของมือถือ (Android / ปัดย้อน) ----------
 * ระหว่างเปิดหน้าต่าง/รายงาน จะมีประวัติกันไว้ 1 ชั้น → กดย้อนกลับ = ปิดชั้นบนสุด (ยังถามก่อนทิ้งการแก้ไข)
 * แทนการหลุดออกจากแอป */
const backLayers = [];
let backGuard = false;
let ignorePop = null; // hash ที่ต้องคงไว้ตอนถอยประวัติกันเอง
let unguardTimer = 0;
/** สลับแท็บระหว่างที่กำลังถอยประวัติกันของเราเอง (ปิดหน้าต่างแล้วแตะแท็บทันที) → คงแท็บใหม่ไว้ ไม่เด้งกลับแท็บเดิม */
export function setTabHash(hash) {
  if (ignorePop !== null) ignorePop = hash;
  if (location.hash !== hash) history.replaceState(history.state, "", hash); // คงเครื่องหมายชั้นกันปุ่มย้อนกลับไว้
}
function guardHistory() {
  // กำลังถอยประวัติของเราเองอยู่ → รอ popstate ก่อน (เพิ่มตอนนี้จะถูกถอยทิ้ง แล้วครั้งต่อไปจะถอยหลุดออกจากแอป)
  if (backGuard || ignorePop !== null) return;
  try { history.pushState({ wrxBack: 1 }, ""); backGuard = true; } catch { /* ignore */ }
}
/** ลงทะเบียนชั้นที่ปิดได้ด้วยปุ่มย้อนกลับ — คืนฟังก์ชันถอนออก (เรียกตอนชั้นนั้นปิด) */
export function pushBackLayer(onBack) {
  const layer = { onBack };
  backLayers.push(layer);
  clearTimeout(unguardTimer);
  guardHistory();
  return () => {
    const i = backLayers.indexOf(layer);
    if (i >= 0) backLayers.splice(i, 1);
    if (backLayers.length || !backGuard) return;
    clearTimeout(unguardTimer);
    // รอเล็กน้อย: ปิดหน้าต่างหนึ่งแล้วเปิดอีกหน้าต่างต่อทันที (เช่น ยืนยัน → ฟอร์ม) จะใช้ประวัติกันชั้นเดิม
    unguardTimer = setTimeout(() => {
      if (backLayers.length || !backGuard) return;
      backGuard = false;
      if (!history.state?.wrxBack) return; // ไม่ได้อยู่บนชั้นที่เราเพิ่มไว้ → ห้ามถอย
      ignorePop = location.hash;
      try { history.back(); } catch { ignorePop = null; }
    }, 300);
  };
}
window.addEventListener("popstate", () => {
  if (ignorePop !== null) {
    // ถอยประวัติกันของเราเอง — คงแท็บปัจจุบันไว้ (ถ้าระหว่างนั้นสลับแท็บ) และกันใหม่ถ้ามีหน้าต่างเปิดขึ้นมาแล้ว
    if (location.hash !== ignorePop) history.replaceState(null, "", ignorePop || location.pathname + location.search);
    ignorePop = null;
    if (backLayers.length) guardHistory();
    return;
  }
  if (!backGuard) return;
  backGuard = false;
  const top = backLayers[backLayers.length - 1];
  if (!top) return;
  guardHistory(); // กันไว้ใหม่ก่อน — ถ้ายกเลิกการปิด/ยังเหลือชั้นอื่น กดย้อนครั้งต่อไปก็ยังไม่หลุดจากแอป
  try { top.onBack(); } catch (err) { console.error(err); }
});

/** ย้ายเคอร์เซอร์ให้หลังหน่วงสั้น ๆ — ถ้าระหว่างนั้นผู้ใช้แตะหรือพิมพ์ในช่องอื่นไปแล้ว ไม่ดึงกลับ (กันข้อความลงผิดช่อง) */
let userActAt = 0;
["pointerdown", "keydown"].forEach((t) => document.addEventListener(t, () => { userActAt = performance.now(); }, true));
export function focusSoon(el, ms, opts) {
  const asked = performance.now();
  setTimeout(() => {
    const now = document.activeElement, target = typeof el === "function" ? el() : el;
    if (userActAt > asked && now !== target && now?.matches?.("input, textarea, select")) return;
    target?.focus(opts);
  }, ms);
}

export function openModal({ title = "", subtitle = "", body = "", footer = "", size = "", onClose, dismissible = true, beforeClose, guardDirty = false, rootClass = "" } = {}) {
  const root = document.createElement("div");
  root.className = `modal-root ${rootClass}`.trim();
  const titleId = `mt_${Math.random().toString(36).slice(2, 8)}`;
  root.innerHTML = `
    <div class="modal-backdrop" data-close></div>
    <div class="modal-panel ${size}" role="dialog" aria-modal="true" aria-labelledby="${titleId}">
      <div class="modal-head">
        <div class="min-w-0">
          <h2 id="${titleId}" class="modal-title text-base sm:text-lg font-bold text-slate-900 truncate">${icoText(title)}</h2>
          ${subtitle ? `<p class="text-xs text-slate-500 mt-0.5">${escapeHtml(subtitle)}</p>` : ""}
        </div>
        ${dismissible ? `<button type="button" class="btn btn-ghost btn-icon shrink-0" data-close aria-label="ปิด">${ico("x")}</button>` : ""}
      </div>
      <div class="modal-body"></div>
      <div class="modal-foot" hidden></div>
    </div>`;
  const bodyEl = root.querySelector(".modal-body");
  const footEl = root.querySelector(".modal-foot");
  typeof body === "string" ? (bodyEl.innerHTML = body) : body && bodyEl.appendChild(body);
  if (footer) {
    footEl.hidden = false;
    typeof footer === "string" ? (footEl.innerHTML = footer) : footEl.appendChild(footer);
  }
  const previouslyFocused = document.activeElement;
  const openerSig = focusSig(previouslyFocused); // ปุ่มที่เปิดหน้าต่างอาจถูกวาดใหม่ระหว่างนั้น (ข้อมูล realtime) → หาตัวใหม่ตอนปิด
  let closed = false;
  const close = (reason) => {
    if (closed) return;
    closed = true;
    releaseBack();
    document.removeEventListener("keydown", onKey, true);
    const i = modalStack.indexOf(api);
    if (i >= 0) modalStack.splice(i, 1);
    // แอนิเมชันปิดสั้น ๆ: เปลี่ยนชื่อคลาสทันที (ไม่ให้ตัวเลือก .modal-root จับได้อีก) แล้วค่อยถอดออก
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) root.remove();
    else {
      root.className = `modal-closing ${rootClass}`.trim();
      root.setAttribute("aria-hidden", "true");
      root.inert = true;
      setTimeout(() => root.remove(), 170);
    }
    if (!modalStack.length) document.body.style.overflow = "";
    const backTo = () => {
      const t = previouslyFocused?.isConnected ? previouslyFocused : openerSig ? findBySig(openerSig) : null;
      try { t?.focus?.({ preventScroll: true }); } catch { /* ignore */ }
    };
    backTo();
    // บันทึกแล้วรายการวาดใหม่ตามมา (ปุ่มเดิมหาย) → ลองคืนโฟกัสอีกครั้ง ถ้ายังไม่มีใครรับโฟกัส
    if (openerSig) setTimeout(() => { if (!modalStack.length && (document.activeElement === document.body || !document.activeElement)) backTo(); }, 400);
    try { onClose?.(reason); } catch (err) { console.error(err); }
  };
  // ภาพรวมค่าทุกช่องในหน้าต่าง — เทียบกับตอนเปิด (ถ่ายหลังผู้เรียกเติมค่าเริ่มต้นเสร็จ)
  const snapshot = () => JSON.stringify([
    ...[...bodyEl.querySelectorAll("input, select, textarea")].filter((e) => e.type !== "file").map((e) => (e.type === "checkbox" || e.type === "radio" ? e.checked : e.value)),
    ...[...bodyEl.querySelectorAll("[aria-pressed], [role=switch][aria-checked]")].map((e) => e.getAttribute("aria-pressed") ?? e.getAttribute("aria-checked")),
  ]);
  let initialSnap = null;
  if (guardDirty) setTimeout(() => { if (!closed) initialSnap = snapshot(); }, 0);
  if (guardDirty && !beforeClose) {
    beforeClose = () => initialSnap === null || snapshot() === initialSnap || confirmDialog({
      title: "ทิ้งการแก้ไข?",
      message: "มีข้อมูลที่กรอก/แก้ไขแล้วยังไม่ได้บันทึก — ต้องการปิดโดยไม่บันทึกหรือไม่?",
      confirmText: "ทิ้งการแก้ไข", cancelText: "กลับไปแก้ไขต่อ", danger: true,
    });
  }
  // ปิดโดยผู้ใช้ (✕ / ยกเลิก / แตะพื้นหลัง / Esc) → ถาม beforeClose ก่อน
  let asking = false;
  const userClose = async (reason) => {
    if (closed || asking) return;
    if (beforeClose) {
      asking = true;
      let ok = true;
      try { ok = (await beforeClose(reason)) !== false; } catch { ok = true; }
      asking = false;
      if (!ok) return;
    }
    close(reason);
  };
  const onKey = (e) => {
    if (modalStack[modalStack.length - 1] !== api) return;
    if (e.key === "Escape" && dismissible) { e.preventDefault(); userClose("escape"); }
    if (e.key === "Tab") {
      const f = focusables(root);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  root.addEventListener("click", (e) => {
    if (dismissible && e.target.closest("[data-close]")) userClose("dismiss");
  });
  document.addEventListener("keydown", onKey, true);
  const api = { root, body: bodyEl, footer: footEl, close, get closed() { return closed; } };
  modalStack.push(api);
  const releaseBack = pushBackLayer(() => { if (dismissible && modalStack[modalStack.length - 1] === api) userClose("back"); });
  document.body.appendChild(root);
  const tap = lastTap(), panel = root.querySelector(".modal-panel");
  if (tap) panel.style.transformOrigin = `${Math.round(tap.x - panel.offsetLeft)}px ${Math.round(tap.y - panel.offsetTop)}px`;
  document.body.style.overflow = "hidden";
  requestAnimationFrame(() => {
    // หน้าต่างที่มีแต่ข้อความยาว (เช่น วิธีใช้) — ให้เลื่อนอ่านด้วยคีย์บอร์ดได้
    if (!focusables(bodyEl).length && bodyEl.scrollHeight > bodyEl.clientHeight) bodyEl.tabIndex = 0;
    const target = root.querySelector("[autofocus]") || focusables(bodyEl)[0] || root.querySelector(".modal-head [data-close]");
    try { target?.focus({ preventScroll: true }); } catch { /* ignore */ }
  });
  return api;
}
export function closeAllModals() {
  [...modalStack].reverse().forEach((m) => m.close("teardown"));
}

/** confirmDialog → Promise<boolean> */
export function confirmDialog({ title = "ยืนยันการทำรายการ", message = "", confirmText = "ยืนยัน", cancelText = "ยกเลิก", danger = false, items = null, onPick } = {}) {
  return new Promise((resolve) => {
    let result = false;
    const footer = document.createElement("div");
    footer.className = "flex flex-wrap gap-2 justify-end w-full";
    footer.innerHTML = `<button type="button" class="btn btn-ghost" data-act="cancel">${escapeHtml(cancelText)}</button>
      <button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"}" data-act="ok">${escapeHtml(confirmText)}</button>`;
    const m = openModal({
      title, size: "narrow",
      body: `${items?.length ? `<ul class="fix-list">${items.map((t, i) => `<li style="--i:${Math.min(i, 8)}"><button type="button" class="fix-item${/^(⛔|🚫|⚠️)/u.test(t) ? " is-high" : ""}" data-pick="${i}"><span class="fix-msg">${icoText(t)}</span><span class="fix-go">ไปแก้ <span aria-hidden="true">→</span></span></button></li>`).join("")}</ul>` : ""}<p class="text-sm text-slate-700 leading-relaxed whitespace-pre-line">${escapeHtml(message)}</p>`,
      footer, onClose: () => resolve(result),
    });
    // รายการที่แตะได้: ปิดหน้าต่าง (= ยังไม่ยืนยัน) แล้วพาไปยังข้อที่เลือก
    m.body.addEventListener("click", (e) => {
      const b = e.target.closest("[data-pick]");
      if (!b) return;
      onPick?.(Number(b.dataset.pick));
      m.close("pick");
    });
    footer.addEventListener("click", (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (!act) return;
      result = act === "ok";
      m.close(act);
    });
  });
}

/** ถามเหตุผลก่อนอัปเดตผลเคส Pending เป็น ≈ บางส่วน / ✕ ไม่ยอมรับ
 *  → Promise<string|null> (null = ยกเลิก, "" = บันทึกโดยไม่ระบุเหตุผล) */
const RESOLVE_REASONS = {
  Rejected: ["แพทย์ให้คงการรักษาเดิม", "มีข้อบ่งชี้เฉพาะของผู้ป่วย", "แพทย์จะติดตามอาการก่อน", "ผู้ป่วยจำหน่าย/ย้ายก่อนปรับยา", "ผู้ป่วย/ญาติไม่ประสงค์"],
  Modified: ["ปรับขนาดยาต่างจากที่เสนอ", "เปลี่ยนเป็นยาอื่น", "ยอมรับบางข้อ", "ปรับเวลา/วิธีให้ยา", "หยุดยาแทนการปรับขนาด"],
};
export function resolveReasonDialog({ status, drugName = "", an = "" } = {}) {
  const rej = status === "Rejected";
  return new Promise((resolve) => {
    let result = null;
    const body = document.createElement("div");
    body.className = "resolve-reason";
    body.innerHTML = `<p class="text-sm text-slate-700">${ico("pill")} <b>${escapeHtml(drugName || "-")}</b>${an ? ` <span class="text-slate-500">• AN ${escapeHtml(an)}</span>` : ""}</p>
      <label class="block text-sm font-semibold text-slate-800 mt-3" for="rr-text">${rej ? "เหตุผลที่แพทย์ไม่ยอมรับ" : "แพทย์ปรับอย่างไร"} <span class="font-normal text-slate-500">(แนะนำให้ระบุ)</span></label>
      <div class="rr-chips flex flex-wrap gap-1.5 mt-2" role="group" aria-label="เหตุผลที่พบบ่อย">${RESOLVE_REASONS[rej ? "Rejected" : "Modified"].map((r) => `<button type="button" class="chip" data-rr="${escapeHtml(r)}">${escapeHtml(r)}</button>`).join("")}</div>
      <textarea id="rr-text" class="field mt-2" rows="3" maxlength="300" placeholder="${rej ? "เช่น แพทย์ต้องการคงขนาดเดิมเพราะ…" : "เช่น ลดขนาดเป็น 2.5 mg แทน 5 mg"}" autofocus></textarea>
      <p class="text-xs text-slate-500 mt-1.5">ข้อความจะต่อท้ายรายละเอียดเดิมของเคส (ข้อความเดิมไม่ถูกแก้) — ถ้าไม่ระบุ เคสจะอยู่ในตัวกรอง “ข้อมูลไม่ครบ”</p>`;
    const footer = document.createElement("div");
    footer.className = "flex flex-wrap gap-2 justify-end w-full";
    footer.innerHTML = `<button type="button" class="btn btn-ghost" data-act="cancel">ยกเลิก</button>
      <button type="button" class="btn btn-ghost" data-act="skip">ข้าม ไม่ระบุ</button>
      <button type="button" class="btn ${rej ? "btn-danger" : "btn-primary"}" data-act="ok">${rej ? `${ico("x")} บันทึก ไม่ยอมรับ` : "≈ บันทึก บางส่วน"}</button>`;
    const m = openModal({ title: rej ? "อัปเดตผล: ไม่ยอมรับ" : "อัปเดตผล: ยอมรับบางส่วน", size: "narrow", body, footer, onClose: () => resolve(result) });
    const ta = body.querySelector("textarea");
    body.addEventListener("click", (e) => {
      const c = e.target.closest("[data-rr]");
      if (!c) return;
      const v = ta.value.trim();
      ta.value = v ? `${v.replace(/[,;\s]+$/, "")}, ${c.dataset.rr}` : c.dataset.rr;
      ta.focus();
    });
    ta.addEventListener("keydown", (e) => {
      // หยุดไม่ให้ Ctrl+Enter ไปถึงคีย์ลัด "บันทึกเคส" ของฟอร์มบันทึก (หน้าต่างปิดก่อน → คีย์ลัดจะเห็นว่าไม่มีหน้าต่างเปิด)
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); result = ta.value.trim(); m.close("ok"); }
    });
    footer.addEventListener("click", (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (!act) return;
      result = act === "ok" ? ta.value.trim() : act === "skip" ? "" : null;
      m.close(act);
    });
  });
}

/** บันทึก/แก้ไขผลลัพธ์ทางคลินิก (ผู้ป่วยดีขึ้นจริงไหม) → Promise<{clinicalOutcome, clinicalOutcomeNote}|null> */
export function clinicalOutcomeDialog({ drugName = "", an = "", current = "", note = "" } = {}) {
  return new Promise((resolve) => {
    let result = null;
    let pick = current;
    const body = document.createElement("div");
    body.innerHTML = `<p class="text-sm text-slate-700">${ico("pill")} <b>${escapeHtml(drugName || "-")}</b>${an ? ` <span class="text-slate-500">• AN ${escapeHtml(an)}</span>` : ""}</p>
      <p class="text-sm font-semibold text-slate-800 mt-3">หลังให้คำแนะนำ ผู้ป่วยดีขึ้นจริงไหม</p>
      <div class="grid grid-cols-2 gap-2 mt-2" role="group" aria-label="ผลลัพธ์ทางคลินิก">${CLINICAL_OUTCOMES.map((o) => `<button type="button" class="chip co-chip justify-center" data-co="${o.value}" aria-pressed="${o.value === current}">${emo(o.icon)} ${escapeHtml(o.label)}</button>`).join("")}</div>
      <label class="block text-sm font-semibold text-slate-800 mt-3" for="co-note">หลักฐาน / ค่าที่ติดตาม <span class="font-normal text-slate-500">(ไม่บังคับ)</span></label>
      <input id="co-note" class="field mt-1" maxlength="200" autocomplete="off" placeholder="เช่น INR 2.6 เข้าเป้า, DTX 140–180, ผื่นยุบใน 3 วัน" value="${escapeHtml(note)}" />
      <p class="text-xs text-slate-500 mt-1.5">ผู้ใช้ทุกคนบันทึกผลลัพธ์ทางคลินิกได้ (ไม่แก้ส่วนอื่นของเคส) — ใช้คำนวณตัวชี้วัด “ผู้ป่วยดีขึ้นหลังการบริบาล” ใน Dashboard</p>`;
    const footer = document.createElement("div");
    footer.className = "flex flex-wrap gap-2 justify-end w-full";
    footer.innerHTML = `<button type="button" class="btn btn-ghost" data-act="cancel">ยกเลิก</button>
      ${current || note ? `<button type="button" class="btn btn-ghost !text-rose-700" data-act="clear">ล้างผล</button>` : ""}
      <button type="button" class="btn btn-primary" data-act="ok">บันทึกผลลัพธ์</button>`;
    const m = openModal({ title: "📈 ผลลัพธ์ทางคลินิก", size: "narrow", body, footer, onClose: () => resolve(result) });
    const inp = body.querySelector("#co-note");
    body.addEventListener("click", (e) => {
      const b = e.target.closest("[data-co]");
      if (!b) return;
      pick = pick === b.dataset.co ? "" : b.dataset.co;
      body.querySelectorAll("[data-co]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.co === pick)));
    });
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); footer.querySelector('[data-act="ok"]').click(); } });
    footer.addEventListener("click", (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (!act) return;
      if (act === "ok" && !pick && !inp.value.trim()) { toast("เลือกผลลัพธ์ หรือระบุหลักฐานก่อนบันทึก", "warn"); return; }
      result = act === "ok" ? { clinicalOutcome: pick, clinicalOutcomeNote: inp.value.replace(/\s+/g, " ").trim().slice(0, 200) } : act === "clear" ? { clinicalOutcome: "", clinicalOutcomeNote: "" } : null;
      m.close(act);
    });
  });
}

/* ---------- Chip groups ---------- */
/**
 * renderChipGroup(container, options, selected, cfg)
 *  options: [{ value, label?, icon? }]
 *  selected: Set<string>
 *  cfg: { multi=true, variant: "risk"|"drp"|"int"|"", suggested: Set, onChange(selectedSet), sortSuggestedFirst }
 */
export function renderChipGroup(container, options, selected, cfg = {}) {
  if (!container) return;
  const { multi = true, variant = "", suggested = new Set(), onChange, sortSuggestedFirst = false } = cfg;
  container._chipCfg = { multi, onChange, selected };
  let list = [...options];
  if (sortSuggestedFirst && suggested.size) {
    list.sort((a, b) => Number(suggested.has(b.value)) - Number(suggested.has(a.value)));
  }
  const clsOf = (o) => `chip ${variant ? "chip-" + variant : ""} ${suggested.has(o.value) ? "chip-suggested" : ""}`;
  const keyOf = JSON.stringify(list.map((o) => [String(o.value), o.icon ?? "", String(o.label ?? o.value)]));
  const old = [...container.children];
  // ตัวเลือกชุดเดิม ลำดับเดิม → ปรับปุ่มเดิม ไม่สร้างใหม่ (สร้างใหม่ระหว่างนิ้วแตะอยู่ = การแตะหาย)
  if (container._chipKey === keyOf && old.length === list.length && old.every((b, i) => b.dataset.value === String(list[i].value))) {
    old.forEach((b, i) => { b.className = clsOf(list[i]); b.setAttribute("aria-pressed", String(selected.has(list[i].value))); });
  } else {
    container._chipKey = keyOf;
    container.innerHTML = list
      .map((o) => `<button type="button" class="${clsOf(o)}" data-value="${escapeHtml(o.value)}" aria-pressed="${selected.has(o.value)}">
        ${o.icon ? `<span class="chip-ico" aria-hidden="true">${emo(o.icon)}</span>` : ""}<span>${escapeHtml(o.label ?? o.value)}</span></button>`)
      .join("");
  }
  if (!container._chipBound) {
    container._chipBound = true;
    container.addEventListener("click", (e) => {
      const btn = e.target.closest(".chip[data-value]");
      if (!btn || !container.contains(btn)) return;
      const c = container._chipCfg;
      const v = btn.dataset.value;
      if (c.multi) {
        c.selected.has(v) ? c.selected.delete(v) : c.selected.add(v);
        btn.setAttribute("aria-pressed", String(c.selected.has(v)));
      } else {
        const was = c.selected.has(v);
        c.selected.clear();
        if (!was) c.selected.add(v);
        $$(".chip[data-value]", container).forEach((b) => b.setAttribute("aria-pressed", String(c.selected.has(b.dataset.value))));
      }
      c.onChange?.(c.selected);
    });
  }
}

/* ---------- Segmented pills ---------- */
/** renderSegmented(container, options[{value,label}], value, onChange) */
/** เน้นคำที่ค้นหาในข้อความ (escape แล้ว) */
export function hitHtml(text, query) {
  const s = String(text ?? ""), q = String(query ?? "").toLowerCase(), low = s.toLowerCase();
  if (!q || low.length !== s.length) return escapeHtml(s);
  let out = "", from = 0;
  for (let at = low.indexOf(q); at >= 0; at = low.indexOf(q, from)) {
    out += `${escapeHtml(s.slice(from, at))}<mark class="hit">${escapeHtml(s.slice(at, at + q.length))}</mark>`;
    from = at + q.length;
  }
  return out + escapeHtml(s.slice(from));
}
/** แบ่งรายการเป็นกลุ่มตามวัน — items ต้องเรียงให้วันเดียวกันติดกันแล้ว · all = รายการทั้งหมดที่ใช้นับจำนวน · note(วัน) = ข้อความเสริม */
export function dayGroups(items, all, dayOf, itemHtml, { note } = {}) {
  const back = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return toLocalDateString(d); };
  const near = { [back(0)]: "วันนี้", [back(1)]: "เมื่อวาน" }, n = new Map();
  for (const x of all) { const d = dayOf(x); n.set(d, (n.get(d) ?? 0) + 1); }
  let last = null;
  const html = items.map((x) => {
    const d = dayOf(x), name = note?.(d) ?? near[d];
    const head = d === last ? "" : `${last === null ? "" : "</section>"}<section class="day-group"><h3 class="day-head"><span class="day-pill">${name ? `<b>${escapeHtml(name)}</b> ` : ""}<span class="tabular-nums">${escapeHtml(formatServiceDate(d))}</span> <small class="tabular-nums">${n.get(d).toLocaleString("th-TH")} รายการ</small></span></h3>`;
    last = d;
    return head + itemHtml(x);
  }).join("");
  return html && `${html}</section>`;
}
/** ปุ่มลูกศร กาง/ย่อ ของแถวกระชับ */
export const foldButton = (attrs, open, name) => `<button type="button" class="btn btn-ghost btn-icon rec-fold no-present" ${attrs} aria-expanded="${open}" aria-label="${open ? "ย่อ" : "ดูรายละเอียด"} ${escapeHtml(name)}"><span aria-hidden="true"></span></button>`;
/** ความสูงหัวแอป → หัวแบ่งวันติดใต้หัวแอปพอดี */
export function syncHeaderHeight() {
  const h = document.getElementById("appHeader")?.getBoundingClientRect().height;
  if (h) document.documentElement.style.setProperty("--hdr-h", `${Math.round(h)}px`);
}

export function renderSegmented(container, options, value, onChange) {
  if (!container) return;
  container._segOnChange = onChange;
  container.setAttribute("role", "group");
  container.innerHTML = options
    .map((o) => `<button type="button" class="seg-btn" data-value="${escapeHtml(String(o.value))}" aria-pressed="${String(o.value) === String(value)}">${icoText(o.label)}</button>`)
    .join("");
  if (!container._segBound) {
    container._segBound = true;
    container.addEventListener("click", (e) => {
      const btn = e.target.closest(".seg-btn[data-value]");
      if (!btn || !container.contains(btn)) return;
      $$(".seg-btn", container).forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      container._segOnChange?.(btn.dataset.value);
    });
  }
}
export function setSegmentedValue(container, value) {
  $$(".seg-btn", container).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.value === String(value))));
}

/* ---------- Input clear (✕) ---------- */
/** ผูกปุ่ม ✕ ให้ input (แสดงเมื่อมีข้อความ) */
export function bindClearButton(input, button, onClear) {
  if (!input || !button) return;
  const sync = () => { button.hidden = !input.value; };
  input.addEventListener("input", sync);
  button.addEventListener("click", () => {
    input.value = "";
    sync();
    input.dispatchEvent(new Event("input", { bubbles: true }));
    onClear?.();
    input.focus();
  });
  sync();
  return sync;
}

/* ---------- Skeleton ---------- */
export function skeletonCards(n = 3) {
  return Array.from({ length: n }, () => `
    <div class="card card-pad space-y-3" aria-hidden="true">
      <div class="flex gap-2"><div class="skeleton h-5 w-28"></div><div class="skeleton h-5 w-20"></div><div class="skeleton h-5 w-16 ml-auto"></div></div>
      <div class="skeleton h-4 w-3/4"></div>
      <div class="flex gap-2"><div class="skeleton h-6 w-24"></div><div class="skeleton h-6 w-32"></div></div>
      <div class="skeleton h-4 w-1/2"></div>
    </div>`).join("");
}

/** ตั้งสถานะ loading บนปุ่ม (คืนฟังก์ชันคืนค่าเดิม) */
export function setButtonLoading(btn, loading, text = "กำลังบันทึก…") {
  if (!btn) return;
  if (loading) {
    if (!btn.dataset.idleHtml) btn.dataset.idleHtml = btn.innerHTML;
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    btn.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>${escapeHtml(text)}</span>`;
  } else {
    btn.disabled = false;
    btn.removeAttribute("aria-busy");
    if (btn.dataset.idleHtml) { btn.innerHTML = btn.dataset.idleHtml; delete btn.dataset.idleHtml; }
  }
}

/** HTML ของ badge ผลลัพธ์/ระดับ */
/** action: HTML ปุ่มทางลัด (เช่น ล้างตัวกรอง) — สร้างโดยโค้ดของแอปเท่านั้น */
export function emptyState(icon, title, hint = "", action = "") {
  return `<div class="card card-pad text-center py-10 anim-in empty-state">
    <div class="empty-ico" aria-hidden="true">${emo(icon)}</div>
    <p class="font-semibold text-slate-700">${escapeHtml(title)}</p>
    ${hint ? `<p class="text-sm text-slate-500 mt-1">${escapeHtml(hint)}</p>` : ""}
    ${action ? `<div class="mt-3">${action}</div>` : ""}
  </div>`;
}

/* ---------- แถบเตือนประวัติแพ้ยา / ADR ของผู้ป่วย ---------- */
/** ผู้แก้ล่าสุดเป็นคนเดียวกับผู้บันทึก → ไม่ซ้ำชื่อ */
export const editedBy = (r) => (r.updatedByName && r.updatedByName !== r.pharmacistName ? `แก้ไขล่าสุด: ${escapeHtml(r.updatedByName)} • ` : "ล่าสุด ");
/** ดึงประวัติของ AN ไม่ครบ — ห้ามเข้าใจว่าไม่มีประวัติ/ไม่แพ้ยา */
export const partialNoteHtml = (an, { retry = true } = {}) => `<div class="an-unsure anim-in" role="status"><span class="an-unsure-ico" aria-hidden="true">${ico("alert")}</span><p><b>ยังดึงประวัติของ AN ${escapeHtml(an)} ไม่ครบ</b><span>เน็ตช้าหรือออฟไลน์ ประวัติแพ้ยาอาจไม่ครบ กรุณาตรวจจาก HOSxP ก่อน</span></p>${retry ? `<button type="button" class="btn btn-amber btn-sm" data-an-retry>ลองใหม่</button>` : ""}</div>`;
/** alerts จาก adrAlerts(); highlightDrug = ชื่อยาที่กำลังบันทึก (ถ้าตรงกับยาที่แพ้ จะเน้นเป็นพิเศษ) */
export function adrAlertHtml(alerts, { highlightDrug = "", compact = false } = {}) {
  if (!alerts?.length) return "";
  const hl = String(highlightDrug || "").trim();
  const hit = hl && alerts.some((a) => drugMatches(a.drug, hl));
  const items = alerts.map((a) => {
    const same = hl && drugMatches(a.drug, hl);
    const meta = [a.kind ? a.kind.replace(/ \(.*\)$/, "") : "ADR", a.reaction, a.level ? `Naranjo ${a.score} = ${a.level.th}` : "", a.date ? `ล่าสุด ${a.date.split("-").reverse().join("/")}` : ""].filter(Boolean);
    return `<li class="${same ? "is-hit" : ""}"><b>${ico("pill")} ${escapeHtml(a.drug)}</b> <span>${escapeHtml(meta.join(" • "))}</span></li>`;
  }).join("");
  return `<div class="adr-alert ${hit ? "is-hit" : ""} ${compact ? "is-compact" : ""}" role="alert">
    <p class="adr-alert-title">${ico("ban")} ประวัติแพ้ยา / ADR ของผู้ป่วยรายนี้ (${alerts.length})${hit ? " — <u>ยาที่กำลังบันทึกตรงกับยาที่เคยแพ้/เกิด ADR</u>" : ""}</p>
    <ul>${items}</ul>
  </div>`;
}
