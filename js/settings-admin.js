/* =====================================================================
 * js/settings-admin.js — Tab 4: ตั้งค่าข้อมูลมาตรฐาน & จัดการบัญชี/สิทธิ์
 *  - โปรไฟล์ของฉัน (แก้ชื่อได้เฉพาะ fullName)
 *  - Master data: wards / pharmacists / drugs (isHad) → ipd_pharm_settings/master_data
 *  - Seed Default Master Data (เติมเฉพาะฟิลด์ที่ว่าง ไม่เขียนทับ)
 *  - Admin: จัดการผู้ใช้ ipd_pharm_users (role/status/permissions/allowedWards),
 *    เพิ่มผู้ใช้ (ด้วย uid หรือคำเชิญด้วยอีเมล), ส่งอีเมลรีเซ็ตรหัสผ่าน, คู่มือสร้างบัญชีใน Firebase Console
 *  - ข้อมูลวินิจฉัยระบบ + PWA
 * ===================================================================== */

import { FORMULARY } from "./formulary.js";
import { DEFAULT_PERMISSIONS } from "./constants.js";
import { state, on, lock, unlock, isDemo, activeListenerKeys, clearDiagnostics } from "./state.js";
import { escapeHtml, normalizeEmail, normalizeText, mapFirebaseError, copyTextWithFeedback, uniq, str, usernameToEmail, emailToUsername, isUsernameAccount, USERNAME_RE, currentFiscalYear, getCurrentLocalMonthString, fmtInt } from "./utils.js";
import { USERNAME_EMAIL_DOMAIN } from "./constants.js";
import { fb, isFirebaseConfigured, formatFirestoreDate, FIREBASE_SDK_VERSION } from "./firebase.js";
import { $, $$, toast, openModal, confirmDialog, renderSegmented, renderChipGroup, setButtonLoading, bindClearButton } from "./ui.js";
import { saveMasterData, seedMasterData, saveUserProfile, deleteUserDoc, updateOwnName, restoreFromBackup } from "./data-service.js";
import { isAdmin, canManageMaster, sendReset } from "./auth-rbac.js";
import { notifyPermission, isNotifyOn, setNotify, checkNow, pendingSummary } from "./notify.js";
import { motionPref, setMotionPref, isLite, isLowEndDevice } from "./ui-motion.js";
import { themePref, setThemePref, isDark, textPref, setTextPref } from "./theme.js";
import { ico, icoText } from "./icons.js";

let ctx = {};
let el = {};
let masterTab = "wards";
let drugQuery = "";
let admFy = 0; // ปีงบประมาณที่แสดงในแท็บยอดรับใหม่

const APP_VERSION = "1.0.0";
/** เลขเวอร์ชันที่ประทับตอน deploy — ใช้แสดงในหน้าเข้าสู่ระบบด้วย */
export const getAppVersion = () => APP_VERSION;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function init(appCtx) {
  ctx = appCtx;
  const panel = document.getElementById("tab-settings");
  panel.innerHTML = `
    <div class="mb-3">
      <h2 class="text-lg sm:text-xl font-extrabold tracking-tight">ตั้งค่าข้อมูลมาตรฐาน & จัดการบัญชี/สิทธิ์</h2>
      <p class="text-sm text-slate-500">ข้อมูลมาตรฐานใช้ร่วมกันทั้งฝ่าย • การจัดการผู้ใช้สำหรับผู้ดูแลระบบ (Admin)</p>
    </div>
    <div class="grid grid-cols-1 gap-3 lg:grid-cols-3 items-start">
      <div class="space-y-3 lg:col-span-2">
        <section class="card card-pad space-y-3" aria-labelledby="sMasterTitle">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 id="sMasterTitle" class="section-title">${ico("folder")} ข้อมูลมาตรฐาน (Master Data)</h3>
            <button type="button" id="sSeed" class="btn btn-soft btn-sm" hidden>${ico("sprout")} Seed Default Master Data</button>
          </div>
          <p id="sMasterReadonly" class="text-xs text-slate-500 bg-slate-50 rounded-xl px-3 py-2" hidden>${ico("lock")} ดูได้อย่างเดียว — เฉพาะผู้ดูแลระบบ (Admin) ที่แก้ไขข้อมูลมาตรฐานได้</p>
          <div id="sMasterSeg" class="seg"></div>
          <div id="sMasterBody"></div>
        </section>

        <section id="sUsersSection" class="card card-pad space-y-3" aria-labelledby="sUsersTitle" hidden>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 id="sUsersTitle" class="section-title">${ico("users")} จัดการบัญชีผู้ใช้ & สิทธิ์ <span class="badge badge-accepted">Admin</span></h3>
            <div class="flex gap-2">
              <button type="button" id="sGuide" class="btn btn-ghost btn-sm">${ico("book")} วิธีสร้างบัญชีใน Firebase</button>
              <button type="button" id="sAddUser" class="btn btn-primary btn-sm">${ico("plus")} เพิ่มผู้ใช้</button>
            </div>
          </div>
          <div id="sUsersList" class="grid gap-2"></div>
        </section>
      </div>

      <div class="space-y-3">
        <section class="card card-pad space-y-3" aria-labelledby="sMeTitle">
          <h3 id="sMeTitle" class="section-title">${ico("user")} โปรไฟล์ของฉัน</h3>
          <div id="sMe"></div>
        </section>
        <section id="sRestoreSection" class="card card-pad space-y-2" aria-labelledby="sRestoreTitle" hidden>
          <h3 id="sRestoreTitle" class="section-title">${ico("restore")} กู้คืนจากไฟล์สำรอง <span class="badge badge-accepted">Admin</span></h3>
          <p class="text-xs text-slate-500">เลือกไฟล์ JSON ที่ได้จาก “สำรองข้อมูล JSON” ในหน้า Dashboard — ระบบจะ<strong>เพิ่มเฉพาะรายการที่ยังไม่มี</strong> (ไม่เขียนทับข้อมูลปัจจุบัน) โดยคงผู้บันทึกและเวลาเดิมไว้</p>
          <input type="file" id="sRestoreFile" accept="application/json,.json" class="sr-only" aria-label="เลือกไฟล์สำรองข้อมูล JSON" tabindex="-1" />
          <button type="button" id="sRestoreBtn" class="btn btn-ghost btn-sm">${ico("folder")} เลือกไฟล์สำรอง…</button>
        </section>
        <section class="card card-pad space-y-2" aria-labelledby="sSysTitle">
          <h3 id="sSysTitle" class="section-title">${ico("wrench")} ระบบ & ข้อมูลวินิจฉัย</h3>
          <div id="sSys" class="text-sm space-y-2"></div>
          <div class="flex flex-wrap gap-2">
            <a href="./manual.html" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">${ico("book")} คู่มือการใช้งาน</a>
            <button type="button" id="sInstall" class="btn btn-ghost btn-sm">${ico("phone")} วิธีติดตั้งแอป</button>
            <button type="button" id="sDiagCopy" class="btn btn-ghost btn-sm">${ico("copy")} คัดลอกข้อมูลวินิจฉัย</button>
            <button type="button" id="sDiagClear" class="btn btn-ghost btn-sm">${ico("brush")} ล้าง</button>
          </div>
          <div id="sDiag" class="max-h-64 overflow-auto space-y-1.5"></div>
        </section>
      </div>
    </div>`;
  el = {
    seed: $("#sSeed"), readonly: $("#sMasterReadonly"), seg: $("#sMasterSeg"), masterBody: $("#sMasterBody"),
    usersSection: $("#sUsersSection"), usersList: $("#sUsersList"), addUser: $("#sAddUser"), guide: $("#sGuide"),
    me: $("#sMe"), sys: $("#sSys"), diag: $("#sDiag"),
  };
  renderSegmented(el.seg, [{ value: "wards", label: "🏥 หอผู้ป่วย" }, { value: "pharmacists", label: "👤 เภสัชกร" }, { value: "drugs", label: "💊 ยา" }, { value: "admissions", label: "📈 ยอดรับใหม่" }], masterTab, (v) => { masterTab = v; drugQuery = ""; renderMaster(); });
  el.seed.addEventListener("click", doSeed);
  el.addUser.addEventListener("click", () => openUserModal(null));
  el.guide.addEventListener("click", showFirebaseGuide);
  $("#sInstall").addEventListener("click", () => ctx.showInstallGuide?.());
  $("#sDiagCopy").addEventListener("click", (e) => copyTextWithFeedback(diagnosticText(), e.currentTarget, toast, "คัดลอกข้อมูลวินิจฉัยแล้ว"));
  $("#sDiagClear").addEventListener("click", () => { clearDiagnostics(); renderDiag(); });
  el.usersList.addEventListener("click", onUsersClick);
  $("#sRestoreBtn").addEventListener("click", () => { if (isAdmin()) $("#sRestoreFile").click(); });
  $("#sRestoreFile").addEventListener("change", onRestoreFile);
  el.masterBody.addEventListener("click", onMasterClick); // ผูกครั้งเดียว (event delegation)

  on("master", () => { if (state.activeTab === "settings") renderMaster(); });
  on("users", () => { if (state.activeTab === "settings") renderUsers(); });
  on("profile", () => { if (state.activeTab === "settings") renderAll(); });
  on("diagnostics", () => { if (state.activeTab === "settings") renderDiag(); });
  on("sync", () => { if (state.activeTab === "settings") renderSys(); });
}

export function onSessionStart() { masterTab = "wards"; drugQuery = ""; }
export function onSessionEnd() {
  if (el.usersList) el.usersList.innerHTML = "";
  if (el.masterBody) el.masterBody.innerHTML = "";
  unlock("master"); unlock("user"); unlock("seed");
}
export function onShow() { renderAll(); }
export function onProfileChanged() { if (state.activeTab === "settings") renderAll(); }

function renderAll() {
  renderSegmented(el.seg, [{ value: "wards", label: "🏥 หอผู้ป่วย" }, { value: "pharmacists", label: "👤 เภสัชกร" }, { value: "drugs", label: "💊 ยา" }, { value: "admissions", label: "📈 ยอดรับใหม่" }], masterTab, (v) => { masterTab = v; drugQuery = ""; renderMaster(); });
  renderMaster();
  renderUsers();
  renderMe();
  renderSys();
  renderDiag();
  $("#sRestoreSection").hidden = !isAdmin();
}

/* =====================================================================
 * Restore จากไฟล์สำรอง JSON (Admin)
 * ===================================================================== */
async function onRestoreFile(e) {
  const input = e.currentTarget;
  const file = input.files?.[0];
  input.value = "";
  if (!file || !isAdmin()) return;
  let data;
  try {
    if (file.size > 50 * 1024 * 1024) throw new Error("big");
    data = JSON.parse(await file.text());
  } catch {
    toast("อ่านไฟล์ไม่ได้ — ต้องเป็นไฟล์ JSON ที่ได้จากการสำรองข้อมูลของแอป", "error");
    return;
  }
  const logs = Array.isArray(data?.logs) ? data.logs : null;
  const soaps = Array.isArray(data?.soapNotes) ? data.soapNotes : [];
  if (!logs) { toast("ไฟล์นี้ไม่ใช่ไฟล์สำรองของ WardRx (ไม่พบรายการ logs)", "error"); return; }
  const when = data.exportedAt ? new Date(data.exportedAt).toLocaleString("th-TH") : "-";
  const ok = await confirmDialog({
    title: "กู้คืนข้อมูลจากไฟล์สำรอง?",
    message: `ไฟล์: ${file.name}\nสำรองเมื่อ: ${when}${data.demo ? " (ข้อมูลทดลอง)" : ""}\nบันทึก DRP ${logs.length} รายการ • SOAP ${soaps.length} รายการ\n\nจะเพิ่มเฉพาะรายการที่ยังไม่มีในระบบ ไม่เขียนทับข้อมูลปัจจุบัน`,
    confirmText: "กู้คืน",
  });
  if (!ok || !lock("restore")) return;
  const btn = $("#sRestoreBtn");
  setButtonLoading(btn, true, "กำลังกู้คืน…");
  try {
    const res = await restoreFromBackup(data);
    const line = (label, r) => `${label}: เพิ่ม ${r.added} • มีอยู่แล้ว ${r.exists}${r.invalid ? ` • ข้อมูลไม่ครบ ${r.invalid}` : ""}${r.failed ? ` • ไม่ผ่านสิทธิ์ ${r.failed}` : ""}`;
    const msg = `${line("บันทึก DRP", res.logs)}\n${line("SOAP Note", res.soap)}`;
    const failed = res.logs.failed + res.soap.failed;
    openModal({
      title: failed ? "⚠️ กู้คืนได้บางส่วน" : "✅ กู้คืนเสร็จแล้ว",
      body: `<p class="text-sm whitespace-pre-line">${escapeHtml(msg)}</p>${failed ? `<p class="text-xs text-rose-700 mt-2">รายการที่ไม่ผ่านสิทธิ์ อาจเพราะยังไม่ได้ Publish firestore.rules ฉบับล่าสุด</p>` : ""}`,
      size: "narrow",
    });
  } catch (err) {
    toast(mapFirebaseError(err, "กู้คืนข้อมูลไม่สำเร็จ"), "error");
  } finally {
    setButtonLoading(btn, false);
    unlock("restore");
  }
}

/* =====================================================================
 * Master data
 * ===================================================================== */
function renderMaster() {
  const editable = canManageMaster();
  el.seed.hidden = !editable;
  el.readonly.hidden = editable;
  const m = state.masterData;
  if (!state.masterLoaded) { el.masterBody.innerHTML = `<div class="skeleton h-24 w-full"></div>`; return; }
  const addRow = (placeholder, extra = "") => editable ? `
    <form class="flex gap-2" data-add-form>
      <label class="sr-only" for="sAddInput">${escapeHtml(placeholder)}</label>
      <input id="sAddInput" class="field flex-1" placeholder="${escapeHtml(placeholder)}" maxlength="120" autocomplete="off" />
      ${extra}
      <button type="submit" class="btn btn-primary shrink-0">เพิ่ม</button>
    </form>` : "";

  if (masterTab === "admissions") { renderAdmissions(editable); return; }
  if (masterTab === "drugs") {
    const q = drugQuery.toLowerCase();
    const list = m.drugs.filter((d) => !q || d.name.toLowerCase().includes(q));
    el.masterBody.innerHTML = `
      ${addRow("เพิ่มชื่อยา เช่น Meropenem 1 g inj.", `<label class="flex items-center gap-1.5 text-sm font-semibold text-rose-700 whitespace-nowrap px-1 min-h-[44px]"><input type="checkbox" id="sAddHad" class="w-5 h-5 accent-rose-600" /> HAD</label>`)}
      <div class="input-clear-wrap mt-2">
        <label class="sr-only" for="sDrugSearch">ค้นหายา</label>
        <input id="sDrugSearch" type="search" class="field" placeholder="ค้นหายาในรายการ (${m.drugs.length})" value="${escapeHtml(drugQuery)}" autocomplete="off" />
        <button type="button" id="sDrugSearchClear" class="input-clear" aria-label="ล้างคำค้นหา" hidden>${ico("x")}</button>
      </div>
      <p class="text-xs text-slate-500 mt-2 tabular-nums">ทั้งหมด ${m.drugs.length} รายการ • HAD ${m.drugs.filter((d) => d.isHad).length} รายการ</p>
      <p class="text-xs text-slate-500 mt-1">${ico("note")} = หมายเหตุข้อมูลยาของ รพ. (เช่น แนวทางเฉพาะ ขนาดที่ทีมใช้ ยาทดแทนเมื่อขาด) — แสดงในกล่อง “ข้อมูลยาที่เกี่ยวข้อง” ใต้ชื่อยาในหน้าบันทึก</p>
      <p class="text-xs text-slate-500 mt-1">${ico("bulb")} ช่องชื่อยาในแบบบันทึกแนะนำจาก<b>บัญชียา รพ.กรงปินัง</b> (${FORMULARY.length} ชื่อยา ฝังในระบบ) ร่วมกับรายการนี้ — เพิ่มยาที่นี่เมื่อต้องการยาที่ไม่มีในบัญชี หรือกำหนด HAD เอง (ค่าในรายการนี้ใช้ก่อน)</p>
      <ul class="divide-y divide-slate-100 mt-1 max-h-[28rem] overflow-auto" id="sDrugList">
        ${list.map((d) => `
          <li class="flex items-center gap-2 py-1.5" data-drug="${escapeHtml(d.name.toLowerCase())}">
            <span class="flex-1 min-w-0"><span class="block truncate">${escapeHtml(d.name)}</span>${d.note ? `<span class="block text-xs text-slate-500 truncate" title="${escapeHtml(d.note)}">${ico("note")} ${escapeHtml(d.note)}</span>` : ""}</span>
            ${editable ? `<button type="button" class="btn btn-ghost btn-icon !w-10 !h-10 !min-h-[40px]" data-note="${escapeHtml(d.name)}" aria-label="หมายเหตุข้อมูลยาของ ${escapeHtml(d.name)}" title="หมายเหตุข้อมูลยาของ รพ. (แสดงในหน้าบันทึกการบริบาล)">${ico("note")}</button>
              <label class="flex items-center gap-2 text-xs font-semibold ${d.isHad ? "text-rose-700" : "text-slate-400"}"><span>HAD</span><button type="button" role="switch" class="switch" aria-checked="${d.isHad}" data-had="${escapeHtml(d.name)}" aria-label="สลับ HAD ของ ${escapeHtml(d.name)}"></button></label>
              <button type="button" class="btn btn-ghost btn-icon !w-10 !h-10 !min-h-[40px] text-rose-600" data-remove="${escapeHtml(d.name)}" aria-label="ลบ ${escapeHtml(d.name)}">${ico("x")}</button>`
            : d.isHad ? `<span class="badge badge-had">HAD</span>` : ""}
          </li>`).join("") || `<li class="py-4 text-sm text-slate-500 text-center">${m.drugs.length ? "ไม่พบยาที่ค้นหา" : "ยังไม่มีรายการยา — กด Seed Default Master Data"}</li>`}
      </ul>`;
    const search = $("#sDrugSearch");
    const clear = $("#sDrugSearchClear");
    const filterList = () => {
      drugQuery = search.value;
      const qq = drugQuery.toLowerCase().trim();
      $$("#sDrugList li[data-drug]", el.masterBody).forEach((li) => {
        li.hidden = !!qq && !li.dataset.drug.includes(qq);
      });
    };
    search.addEventListener("input", filterList);
    bindClearButton(search, clear, filterList);
  } else {
    const key = masterTab;
    const items = m[key];
    el.masterBody.innerHTML = `
      ${addRow(key === "wards" ? "เพิ่มชื่อหอผู้ป่วย" : "เพิ่มชื่อเภสัชกร เช่น ภญ.สมหญิง ใจดี")}
      <div class="flex flex-wrap gap-2 mt-3">
        ${items.map((w) => `<span class="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white pl-3 ${editable ? "pr-1" : "pr-3"} py-1 text-sm min-h-[40px]">${escapeHtml(w)}${editable ? `<button type="button" class="w-8 h-8 rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-50" data-remove="${escapeHtml(w)}" aria-label="ลบ ${escapeHtml(w)}">${ico("x")}</button>` : ""}</span>`).join("") || `<p class="text-sm text-slate-500">ยังไม่มีข้อมูล${editable ? " — เพิ่มด้านบน หรือกด Seed Default Master Data" : ""}</p>`}
      </div>`;
  }
  if (!editable) return;
  el.masterBody.querySelector("[data-add-form]")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("#sAddInput");
    const value = normalizeText(input.value, 120);
    if (!value) { input.focus(); return; }
    const isHad = $("#sAddHad")?.checked === true;
    addMasterItem(value, isHad).then((ok) => { if (ok) { input.value = ""; input.focus(); } });
  });
}

/* ---------- ยอดผู้ป่วยรับใหม่รายเดือน (ใช้คำนวณความครอบคลุมการบริบาลใน Dashboard) ---------- */
const TH_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
function fyMonths(fy) {
  return Array.from({ length: 12 }, (_, i) => { const m = ((i + 9) % 12) + 1; const y = m >= 10 ? fy - 1 : fy; return { key: `${y}-${String(m).padStart(2, "0")}`, label: `${TH_MONTHS[m - 1]} ${String(y + 543).slice(-2)}` }; });
}
function renderAdmissions(editable) {
  const cur = currentFiscalYear();
  if (!admFy) admFy = cur;
  const adm = state.masterData.admissions ?? {};
  const now = getCurrentLocalMonthString();
  const months = fyMonths(admFy);
  const total = months.reduce((a, m) => a + (adm[m.key] ?? 0), 0);
  const filled = months.filter((m) => adm[m.key] !== undefined).length;
  el.masterBody.innerHTML = `
    <p class="text-sm text-slate-600">จำนวน<b>ผู้ป่วยรับใหม่ (admit)</b> ของโรงพยาบาลในแต่ละเดือน — ใช้คำนวณ <b>ความครอบคลุมการบริบาล</b> = ผู้ป่วย (AN) ที่เภสัชกรบริบาล ÷ ยอดรับใหม่ ในหน้า Dashboard${editable ? "" : " (ดูได้อย่างเดียว)"}</p>
    <div class="flex flex-wrap items-center gap-2 mt-3">
      <label class="sr-only" for="sAdmFy">ปีงบประมาณ</label>
      <select id="sAdmFy" class="field !w-auto">${Array.from({ length: 6 }, (_, i) => cur - i).map((fy) => `<option value="${fy}" ${fy === admFy ? "selected" : ""}>ปีงบประมาณ ${fy + 543}</option>`).join("")}</select>
      <span class="text-xs text-slate-500 tabular-nums">กรอกแล้ว ${filled}/12 เดือน • รวม ${fmtInt(total)} ราย</span>
    </div>
    <form id="sAdmForm" class="mt-3">
      <div class="adm-grid">${months.map((m) => `
        <label class="${m.key > now ? "is-future" : ""}">${escapeHtml(m.label)}
          <input type="text" inputmode="numeric" class="field tabular-nums" data-adm="${m.key}" maxlength="6" autocomplete="off" placeholder="${m.key > now ? "ยังไม่ถึง" : "ราย"}" value="${adm[m.key] ?? ""}" ${editable ? "" : "disabled"} aria-label="ยอดรับใหม่ ${escapeHtml(m.label)}" /></label>`).join("")}</div>
      ${editable ? `<div class="flex flex-wrap items-center gap-2 mt-3"><button type="submit" id="sAdmSave" class="btn btn-primary">${ico("save")} บันทึกยอดรับใหม่</button><span class="text-xs text-slate-500">เว้นว่าง = ยังไม่มีข้อมูล (ไม่นำเดือนนั้นมาคำนวณ)</span></div>` : ""}
    </form>`;
  $("#sAdmFy").addEventListener("change", (e) => { admFy = Number(e.target.value); renderAdmissions(editable); });
  if (!editable) return;
  $("#sAdmForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const next = structuredClone(state.masterData);
    next.admissions = { ...(next.admissions ?? {}) };
    let bad = null;
    $$("[data-adm]", el.masterBody).forEach((inp) => {
      const v = inp.value.replace(/[,\s]/g, "");
      inp.removeAttribute("aria-invalid");
      if (!v) { delete next.admissions[inp.dataset.adm]; return; }
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 100000) { inp.setAttribute("aria-invalid", "true"); bad ??= inp; return; }
      next.admissions[inp.dataset.adm] = n;
    });
    if (bad) { toast("ยอดรับใหม่ต้องเป็นจำนวนเต็ม 0–100,000", "warn"); bad.focus(); return; }
    await persistMaster(next, `บันทึกยอดรับใหม่ปีงบประมาณ ${admFy + 543} แล้ว`);
  });
}

function onMasterClick(e) {
  if (!canManageMaster()) return;
  const rm = e.target.closest("[data-remove]");
  const had = e.target.closest("[data-had]");
  const note = e.target.closest("[data-note]");
  if (rm) removeMasterItem(rm.dataset.remove);
  else if (had) toggleHad(had.dataset.had);
  else if (note) editDrugNote(note.dataset.note);
}
/** หมายเหตุข้อมูลยาของ รพ. (ไม่เกิน 300 ตัวอักษร) — ว่าง = ลบหมายเหตุ */
function editDrugNote(name) {
  const cur = state.masterData.drugs.find((x) => x.name === name)?.note ?? "";
  const m = openModal({
    title: `📝 หมายเหตุข้อมูลยา: ${name}`,
    subtitle: "แสดงให้เภสัชกรเห็นใต้ชื่อยาในหน้าบันทึกการบริบาล — เว้นว่างเพื่อลบ",
    body: `<label class="field-label" for="dnText">หมายเหตุ <span class="font-normal text-slate-500">(ไม่เกิน 300 ตัวอักษร)</span></label>
      <textarea id="dnText" class="field" rows="4" maxlength="300" placeholder="เช่น รพ.ใช้ขนาด ... · ยาขาด ใช้ ... แทน · ต้องขออนุมัติ ...">${escapeHtml(cur)}</textarea>`,
    footer: `<button type="button" class="btn btn-ghost" data-close>ยกเลิก</button><button type="button" class="btn btn-primary" id="dnSave">บันทึก</button>`,
    guardDirty: true,
  });
  m.footer.querySelector("#dnSave").addEventListener("click", async () => {
    const text = normalizeText(m.body.querySelector("#dnText").value, 300);
    const next = structuredClone(state.masterData);
    const d = next.drugs.find((x) => x.name === name);
    if (!d) { m.close("gone"); return; }
    if (text) d.note = text; else delete d.note;
    if (await persistMaster(next, text ? `บันทึกหมายเหตุของ ${name} แล้ว` : `ลบหมายเหตุของ ${name} แล้ว`)) m.close("saved");
  });
}

async function persistMaster(next, okMsg) {
  if (!canManageMaster()) { toast("เฉพาะผู้ดูแลระบบที่แก้ไขข้อมูลมาตรฐานได้", "error"); return false; }
  if (!lock("master")) return false;
  try {
    const res = await saveMasterData(next);
    toast(res.status === "local" ? `${okMsg} (รอซิงค์)` : okMsg, res.status === "local" ? "warn" : "success", { duration: 1800 });
    return true;
  } catch (err) {
    toast(mapFirebaseError(err, "บันทึกข้อมูลมาตรฐานไม่สำเร็จ"), "error");
    return false;
  } finally {
    unlock("master");
  }
}
async function addMasterItem(value, isHad) {
  const m = structuredClone(state.masterData);
  if (masterTab === "drugs") {
    if (m.drugs.some((d) => d.name.toLowerCase() === value.toLowerCase())) { toast("มียานี้ในรายการแล้ว", "warn"); return false; }
    m.drugs.push({ name: value, isHad });
    m.drugs.sort((a, b) => a.name.localeCompare(b.name));
  } else {
    if (m[masterTab].some((x) => x.toLowerCase() === value.toLowerCase())) { toast("มีรายการนี้แล้ว", "warn"); return false; }
    m[masterTab].push(value);
  }
  return persistMaster(m, `เพิ่ม “${value}” แล้ว`);
}
async function removeMasterItem(value) {
  const ok = await confirmDialog({ title: "ลบรายการ?", message: `ลบ “${value}” ออกจากข้อมูลมาตรฐาน\n(บันทึกเดิมที่ใช้ค่านี้จะไม่ถูกแก้ไข)`, confirmText: "ลบ", danger: true });
  if (!ok) return;
  const m = structuredClone(state.masterData);
  if (masterTab === "drugs") m.drugs = m.drugs.filter((d) => d.name !== value);
  else m[masterTab] = m[masterTab].filter((x) => x !== value);
  persistMaster(m, `ลบ “${value}” แล้ว`);
}
function toggleHad(name) {
  const m = structuredClone(state.masterData);
  const d = m.drugs.find((x) => x.name === name);
  if (!d) return;
  d.isHad = !d.isHad;
  persistMaster(m, `${name}: ${d.isHad ? "ตั้งเป็น HAD" : "ยกเลิก HAD"}`);
}
async function doSeed() {
  if (!canManageMaster()) return;
  const ok = await confirmDialog({
    title: "Seed Default Master Data?",
    message: "ระบบจะเติมรายการหอผู้ป่วย/ยาพื้นฐานของโรงพยาบาลชุมชน (รวมยา HAD) เฉพาะหมวดที่ยังว่างเท่านั้น\nรายการที่มีอยู่แล้วจะไม่ถูกเขียนทับ",
    confirmText: "Seed ข้อมูล",
  });
  if (!ok || !lock("seed")) return;
  setButtonLoading(el.seed, true, "กำลัง Seed…");
  try {
    const { seeded } = await seedMasterData();
    const names = { wards: "หอผู้ป่วย", drugs: "รายการยา", pharmacists: "เภสัชกร" };
    toast(seeded.length ? `Seed สำเร็จ: ${seeded.map((s) => names[s]).join(", ")}` : "ข้อมูลมาตรฐานมีครบแล้ว — ไม่มีการเขียนทับ", seeded.length ? "success" : "info");
  } catch (err) {
    toast(mapFirebaseError(err, "Seed ไม่สำเร็จ (ต้องออนไลน์)"), "error");
  } finally {
    setButtonLoading(el.seed, false);
    unlock("seed");
  }
}

/* =====================================================================
 * Users (Admin)
 * ===================================================================== */
function renderUsers() {
  const admin = isAdmin();
  el.usersSection.hidden = !admin;
  if (!admin) { el.usersList.innerHTML = ""; return; }
  if (!state.usersLoaded) { el.usersList.innerHTML = `<div class="skeleton h-16 w-full"></div><div class="skeleton h-16 w-full"></div>`; return; }
  if (!state.users.length) { el.usersList.innerHTML = `<p class="text-sm text-slate-500">ยังไม่มีผู้ใช้</p>`; return; }
  const me = state.user?.uid;
  el.usersList.innerHTML = state.users.map((u) => {
    const statusBadge = u.status === "active" ? "badge-accepted" : u.status === "suspended" ? "badge-rejected" : "badge-pending";
    const perms = [u.permissions.canEditOthers && "แก้ไขของผู้อื่น", u.permissions.canDeleteLogs && "ลบบันทึก", u.permissions.canExportData && "Export"].filter(Boolean);
    return `
    <div class="rounded-2xl border border-slate-200 p-3 flex flex-col sm:flex-row sm:items-center gap-2 ${u.status !== "active" ? "bg-slate-50" : ""}">
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="font-bold">${escapeHtml(u.fullName || "-")}</span>
          ${u.id === me ? `<span class="badge badge-modified">คุณ</span>` : ""}
          <span class="badge ${u.role === "admin" ? "badge-accepted" : "badge-sev1"}">${u.role === "admin" ? "Admin" : "Pharmacist"}</span>
          <span class="badge ${statusBadge}">${escapeHtml(u.status)}</span>
          ${u._invite ? `<span class="badge badge-sync" title="ผู้ใช้ยังไม่เคยเข้าสู่ระบบ — uid จะถูกผูกอัตโนมัติเมื่อเข้าสู่ระบบครั้งแรก">${ico("mail")} รอผูก uid</span>` : ""}
        </div>
        <p class="text-xs text-slate-500 break-all">${ico("user")} ${escapeHtml(emailToUsername(u.email) || "-")}${u.uid ? ` • uid: <code>${escapeHtml(u.uid.slice(0, 10))}…</code>` : ""}</p>
        <p class="text-xs text-slate-500">สิทธิ์ย่อย: ${perms.length ? escapeHtml(perms.join(", ")) : "-"} • วอร์ด: ${u.allowedWards.length ? escapeHtml(u.allowedWards.join(", ")) : "ทุกวอร์ด"}</p>
      </div>
      <div class="flex flex-wrap gap-1.5">
        <button type="button" class="btn btn-ghost btn-sm" data-user-act="edit" data-id="${escapeHtml(u.id)}">${ico("edit")} แก้ไข</button>
        ${u.email ? `<button type="button" class="btn btn-ghost btn-sm" data-user-act="reset" data-id="${escapeHtml(u.id)}" title="ตั้งรหัสผ่านใหม่">${ico("key")} รีเซ็ตรหัส</button>` : ""}
        ${u.id !== me ? (u.status === "active"
          ? `<button type="button" class="btn btn-danger btn-sm" data-user-act="suspend" data-id="${escapeHtml(u.id)}">${ico("stop")} ระงับ</button>`
          : `<button type="button" class="btn btn-soft btn-sm" data-user-act="activate" data-id="${escapeHtml(u.id)}">${ico("tick")} เปิดใช้งาน</button>`) : ""}
        ${u._invite ? `<button type="button" class="btn btn-danger btn-sm" data-user-act="delete" data-id="${escapeHtml(u.id)}" aria-label="ลบคำเชิญ">${ico("trash")}</button>` : ""}
      </div>
    </div>`;
  }).join("");
}

async function onUsersClick(e) {
  const btn = e.target.closest("[data-user-act]");
  if (!btn || !isAdmin()) return;
  const u = state.users.find((x) => x.id === btn.dataset.id);
  if (!u) return;
  const act = btn.dataset.userAct;
  if (act === "edit") return openUserModal(u);
  if (act === "reset") {
    if (isUsernameAccount(u.email)) return showUsernameResetGuide(u);
    const ok = await confirmDialog({ title: "ส่งอีเมลรีเซ็ตรหัสผ่าน?", message: `ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่\n${u.email}`, confirmText: "ส่งอีเมล" });
    if (!ok) return;
    if (isDemo()) { toast(`(Demo) จำลองการส่งอีเมลรีเซ็ตไปที่ ${u.email}`, "info"); return; }
    try { await sendReset(u.email); toast(`ส่งอีเมลรีเซ็ตรหัสผ่านไปที่ ${u.email} แล้ว`, "success"); }
    catch (err) { toast(mapFirebaseError(err, "ส่งอีเมลไม่สำเร็จ (ต้องมีบัญชีใน Firebase Authentication ก่อน)"), "error"); }
    return;
  }
  if (act === "suspend" || act === "activate") {
    const next = act === "suspend" ? "suspended" : "active";
    const ok = await confirmDialog({
      title: next === "suspended" ? "ระงับการใช้งานบัญชี?" : "เปิดใช้งานบัญชี?",
      message: next === "suspended" ? `${u.fullName} (${emailToUsername(u.email)}) จะถูกออกจากระบบอัตโนมัติและเข้าใช้งานไม่ได้` : `${u.fullName} (${emailToUsername(u.email)}) จะเข้าใช้งานได้ทันที`,
      confirmText: next === "suspended" ? "ระงับ" : "เปิดใช้งาน", danger: next === "suspended",
    });
    if (!ok) return;
    return saveUser(u.id, { ...u, status: next }, false, `${next === "suspended" ? "ระงับ" : "เปิดใช้งาน"} ${u.fullName} แล้ว`);
  }
  if (act === "delete") {
    const ok = await confirmDialog({ title: "ลบคำเชิญ?", message: `ลบคำเชิญของ ${emailToUsername(u.email)}`, confirmText: "ลบ", danger: true });
    if (!ok) return;
    try { await deleteUserDoc(u.id); toast("ลบคำเชิญแล้ว", "success"); } catch (err) { toast(mapFirebaseError(err), "error"); }
  }
}

async function saveUser(docId, data, isNew, okMsg) {
  if (!lock("user")) return false;
  try {
    const res = await saveUserProfile(docId, data, { isNew });
    toast(res.status === "local" ? `${okMsg} (รอซิงค์)` : okMsg, res.status === "local" ? "warn" : "success");
    return true;
  } catch (err) {
    toast(err?.code === "already-exists" ? "มีโปรไฟล์ของผู้ใช้นี้อยู่แล้ว" : mapFirebaseError(err, "บันทึกผู้ใช้ไม่สำเร็จ"), "error");
    return false;
  } finally {
    unlock("user");
  }
}

function openUserModal(user) {
  const isNew = !user;
  const self = !!user && user.id === state.user?.uid;
  const u = user ?? { email: "", fullName: "", uid: "", role: "pharmacist", status: "active", permissions: { ...DEFAULT_PERMISSIONS }, allowedWards: [] };
  const model = { role: u.role, status: u.status, perms: { ...u.permissions }, wards: new Set(u.allowedWards) };
  const body = document.createElement("div");
  body.className = "space-y-4";
  body.innerHTML = `
    ${isNew ? `<div class="rounded-xl bg-sky-50 border border-sky-200 p-3 text-xs text-sky-900 leading-relaxed">
      ขั้นตอน: (1) ใน <b>Firebase Console → Authentication → Users → Add user</b> ใส่ Email เป็น <b>username@${escapeHtml(USERNAME_EMAIL_DOMAIN)}</b> (เช่น somchai@${escapeHtml(USERNAME_EMAIL_DOMAIN)}) และรหัสผ่าน (2) เพิ่มโปรไฟล์ที่นี่ด้วย username เดียวกัน — ไม่ต้องใส่ uid ระบบจะผูกให้อัตโนมัติเมื่อผู้ใช้เข้าสู่ระบบครั้งแรก
    </div>` : ""}
    <div class="grid sm:grid-cols-2 gap-3">
      <div>
        <label class="field-label" for="uEmail">ชื่อผู้ใช้ (Username)<span class="req">*</span></label>
        <input id="uEmail" type="text" class="field" value="${escapeHtml(emailToUsername(u.email))}" ${isNew ? "" : "disabled"} autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="เช่น somchai" />
        <p id="uEmailHint" class="section-hint mt-1 break-all">${isNew ? `อีเมลในระบบ: -` : `อีเมลในระบบ: ${escapeHtml(u.email)}`}</p>
      </div>
      <div>
        <label class="field-label" for="uName">ชื่อ-สกุล (แสดงผล)<span class="req">*</span></label>
        <input id="uName" type="text" class="field" value="${escapeHtml(u.fullName)}" maxlength="120" autocomplete="off" />
      </div>
      ${isNew ? `<div class="sm:col-span-2">
        <label class="field-label" for="uUid">Firebase UID <span class="font-normal text-slate-400">(ไม่บังคับ — คัดลอกจาก Firebase Console)</span></label>
        <input id="uUid" type="text" class="field font-mono text-sm" maxlength="128" autocomplete="off" spellcheck="false" placeholder="เว้นว่าง = สร้างคำเชิญด้วยอีเมล" />
      </div>` : ""}
    </div>
    ${self ? `<p class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2">ป้องกันการล็อกตัวเองออก: ไม่สามารถเปลี่ยนบทบาท/สถานะ/สิทธิ์ของบัญชีตัวเองได้</p>` : ""}
    <div class="${self ? "opacity-50 pointer-events-none" : ""} space-y-4" ${self ? "inert" : ""}>
      <div><span class="field-label">บทบาท (role)</span><div id="uRole" class="seg"></div></div>
      <div><span class="field-label">สถานะ (status)</span><div id="uStatus" class="seg"></div></div>
      <div>
        <span class="field-label">สิทธิ์ย่อย (permissions) <span class="font-normal text-slate-400">— Admin มีทุกสิทธิ์อยู่แล้ว</span></span>
        <div class="rounded-xl border border-slate-200 divide-y divide-slate-100">
          ${[["canEditOthers", "แก้ไขบันทึกของเภสัชกรคนอื่น"], ["canDeleteLogs", "ลบบันทึกของผู้อื่น"], ["canExportData", "Export CSV / สำรองข้อมูล JSON"]].map(([k, label]) => `
            <div class="switch-row px-3"><span class="text-sm">${label} <code class="text-xs text-slate-500">${k}</code></span><button type="button" role="switch" class="switch" data-perm="${k}" aria-checked="${!!model.perms[k]}" aria-label="${label}"></button></div>`).join("")}
        </div>
      </div>
      <div>
        <span class="field-label">วอร์ดที่บันทึกได้ (allowedWards) <span class="font-normal text-slate-400">— ไม่เลือก = ทุกวอร์ด (ดูประวัติได้ทุกวอร์ดเสมอ)</span></span>
        <div id="uWards" class="flex flex-wrap gap-2"></div>
      </div>
    </div>`;
  const m = openModal({
    title: isNew ? "เพิ่มผู้ใช้ใหม่" : `แก้ไขผู้ใช้: ${u.fullName || u.email}`,
    size: "wide", body,
    guardDirty: true,
    footer: `<button type="button" class="btn btn-ghost" data-close>ยกเลิก</button><button type="button" class="btn btn-primary" id="uSave">${ico("save")} บันทึก</button>`,
  });
  if (isNew) {
    const inp = body.querySelector("#uEmail");
    inp.addEventListener("input", () => { body.querySelector("#uEmailHint").textContent = `อีเมลในระบบ: ${usernameToEmail(inp.value) || "-"} (ผู้ใช้สมัครเองด้วยชื่อนี้ได้ หรือสร้างใน Firebase Console)`; });
  }
  renderSegmented(body.querySelector("#uRole"), [{ value: "pharmacist", label: "Pharmacist" }, { value: "admin", label: "Admin" }], model.role, (v) => { model.role = v; });
  renderSegmented(body.querySelector("#uStatus"), [{ value: "active", label: "active" }, { value: "suspended", label: "suspended" }, ...(model.status === "pending" ? [{ value: "pending", label: "pending (รออนุมัติ)" }] : [])], model.status, (v) => { model.status = v; });
  body.addEventListener("click", (e) => {
    const sw = e.target.closest("[data-perm]");
    if (!sw) return;
    const k = sw.dataset.perm;
    model.perms[k] = !model.perms[k];
    sw.setAttribute("aria-checked", String(model.perms[k]));
  });
  const wardOptions = uniq([...state.masterData.wards, ...u.allowedWards]).map((w) => ({ value: w }));
  renderChipGroup(body.querySelector("#uWards"), wardOptions, model.wards, { multi: true });
  if (!wardOptions.length) body.querySelector("#uWards").innerHTML = `<p class="text-xs text-slate-500">ยังไม่มีรายการหอผู้ป่วยในข้อมูลมาตรฐาน</p>`;

  m.footer.querySelector("#uSave").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const rawUser = str(body.querySelector("#uEmail").value).trim().toLowerCase();
    const email = isNew ? usernameToEmail(rawUser) : u.email;
    if (isNew && !rawUser.includes("@") && !USERNAME_RE.test(rawUser)) { toast("Username ใช้ได้เฉพาะ a-z, 0-9, . _ - (2–40 ตัว ขึ้นต้นด้วยตัวอักษร/ตัวเลข)", "warn"); return; }
    const fullName = normalizeText(body.querySelector("#uName").value, 120);
    const uid = isNew ? str(body.querySelector("#uUid").value).trim() : u.uid;
    if (!EMAIL_RE.test(email)) { toast("รูปแบบชื่อผู้ใช้/อีเมลไม่ถูกต้อง", "warn"); return; }
    if (!fullName) { toast("กรุณากรอกชื่อ-สกุล", "warn"); return; }
    if (isNew && uid && !/^[A-Za-z0-9_-]{6,128}$/.test(uid)) { toast("รูปแบบ UID ไม่ถูกต้อง", "warn"); return; }
    if (isNew && state.users.some((x) => x.email === email)) { toast("มีผู้ใช้ที่ใช้ชื่อผู้ใช้นี้อยู่แล้ว", "warn"); return; }
    const data = self
      ? { ...u, fullName }
      : { uid, email, fullName, role: model.role, status: model.status, permissions: model.perms, allowedWards: [...model.wards] };
    const docId = isNew ? (uid || email) : u.id;
    setButtonLoading(btn, true);
    const ok = await saveUser(docId, data, isNew, isNew ? `เพิ่ม ${fullName} แล้ว${uid ? "" : " (คำเชิญรอผูก uid)"}` : `บันทึกข้อมูล ${fullName} แล้ว`);
    setButtonLoading(btn, false);
    if (ok) m.close();
  });
}

/**
 * บัญชีแบบ username ไม่มีกล่องจดหมาย และ Firebase Console ตั้งรหัสผ่านให้ผู้อื่นโดยตรงไม่ได้ (ส่งได้แค่อีเมลรีเซ็ต)
 * → ลบบัญชีใน Console แล้วสร้างใหม่ด้วย username เดิม + รหัสใหม่ → กด "ผูกบัญชีใหม่" ให้โปรไฟล์เดิม (สิทธิ์เดิม)
 *   กลายเป็นคำเชิญ ระบบจะผูก uid ใหม่ให้อัตโนมัติเมื่อผู้ใช้ล็อกอิน
 */
function showUsernameResetGuide(u) {
  const self = u.id === state.user?.uid;
  const username = emailToUsername(u.email);
  const m = openModal({
    title: `🔑 ตั้งรหัสผ่านใหม่ให้ ${u.fullName || username}`,
    size: "narrow",
    body: `
      ${self ? `<p class="text-sm text-slate-700">เปลี่ยนรหัสผ่านของตัวเองได้ที่เมนู <b>บัญชีผู้ใช้ (มุมขวาบน) → เปลี่ยนรหัสผ่าน</b></p>` : `
      <p class="text-sm text-slate-600 mb-2">บัญชีแบบ username ไม่มีอีเมลจริง และ Firebase Console ตั้งรหัสให้ผู้อื่นโดยตรงไม่ได้ จึงใช้วิธีสร้างบัญชีใหม่ (สิทธิ์และประวัติการบันทึกยังอยู่ครบ)</p>
      <ol class="list-decimal pl-5 space-y-1.5 text-sm text-slate-700 leading-relaxed">
        <li><b>Firebase Console → Authentication → Users</b> → ค้นหา <code class="break-all">${escapeHtml(u.email)}</code> → <b>⋮ → Delete account</b></li>
        <li><b>Add user</b> → Email: <code class="break-all">${escapeHtml(u.email)}</code> → ใส่รหัสผ่านใหม่ → Add user</li>
        <li>กลับมาที่นี่ กด <b>${ico("swap")} ผูกบัญชีใหม่</b> ด้านล่าง</li>
        <li>แจ้งผู้ใช้ล็อกอินด้วย username <b>${escapeHtml(username)}</b> + รหัสใหม่ แล้วให้เปลี่ยนรหัสเองที่เมนูบัญชีผู้ใช้</li>
      </ol>`}`,
    footer: self ? "" : `<button type="button" class="btn btn-ghost" data-close>ปิด</button><button type="button" class="btn btn-primary" id="rebindBtn">${ico("swap")} ผูกบัญชีใหม่</button>`,
  });
  m.footer.querySelector("#rebindBtn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    if (u._invite) { toast("บัญชีนี้เป็นคำเชิญอยู่แล้ว — ผู้ใช้ล็อกอินได้ทันที", "info"); m.close(); return; }
    if (!lock("user")) return;
    setButtonLoading(btn, true);
    try {
      // สร้างคำเชิญจากโปรไฟล์เดิม (สิทธิ์เดิม) แล้วลบโปรไฟล์ uid เก่า
      await saveUserProfile(u.email, { ...u, uid: "" }, { isNew: true });
      await deleteUserDoc(u.id);
      toast(`พร้อมแล้ว — ${username} ล็อกอินด้วยรหัสใหม่ได้เลย`, "success");
      m.close();
    } catch (err) {
      toast(err?.code === "already-exists" ? "มีคำเชิญของผู้ใช้นี้อยู่แล้ว" : mapFirebaseError(err, "ผูกบัญชีใหม่ไม่สำเร็จ"), "error");
    } finally {
      setButtonLoading(btn, false);
      unlock("user");
    }
  });
}

function showFirebaseGuide() {
  openModal({
    title: "📘 สร้างบัญชีผู้ใช้ใน Firebase Authentication",
    size: "wide",
    body: `
      <ol class="list-decimal pl-5 space-y-2 text-sm text-slate-700 leading-relaxed">
        <li>เปิด <b>Firebase Console</b> → เลือกโปรเจกต์ → <b>Build → Authentication</b></li>
        <li>แท็บ <b>Sign-in method</b> → เปิด <b>Email/Password</b> (ครั้งแรกครั้งเดียว)</li>
        <li>แท็บ <b>Users</b> → <b>Add user</b> → ช่อง Email ใส่ <b>username@${escapeHtml(USERNAME_EMAIL_DOMAIN)}</b> (เช่น <code>somchai@${escapeHtml(USERNAME_EMAIL_DOMAIN)}</code>) และรหัสผ่าน → <b>Add user</b></li>
        <li>คัดลอก <b>User UID</b> ของบัญชีที่สร้าง (ไม่บังคับ)</li>
        <li>กลับมาที่หน้านี้ → <b>${ico("plus")} เพิ่มผู้ใช้</b> → ใส่ username (เช่น <code>somchai</code>) ชื่อ และ UID (ถ้ามี) → กำหนดบทบาท/สิทธิ์/วอร์ด → บันทึก
          <ul class="list-disc pl-5 mt-1 text-xs text-slate-500">
            <li>ใส่ UID → สร้างโปรไฟล์ <code>ipd_pharm_users/{uid}</code> ทันที</li>
            <li>ไม่ใส่ UID → สร้างคำเชิญ <code>ipd_pharm_users/{อีเมล}</code> ระบบจะผูก uid ให้อัตโนมัติตอนเข้าสู่ระบบครั้งแรก</li>
          </ul>
        </li>
        <li>แจ้ง username และรหัสผ่านให้ผู้ใช้ → ผู้ใช้ล็อกอินด้วย <b>username</b> ได้ทันที (ไม่ต้องพิมพ์ @${escapeHtml(USERNAME_EMAIL_DOMAIN)})</li>
        <li>ผู้ใช้เปลี่ยนรหัสผ่านเองได้ที่ <b>เมนูบัญชีผู้ใช้ → เปลี่ยนรหัสผ่าน</b></li>
        <li>ลืมรหัสผ่าน: กด <b>${ico("key")} รีเซ็ตรหัส</b> ที่ผู้ใช้คนนั้น แล้วทำตามขั้นตอน (ลบและสร้างบัญชีใหม่ใน Console → กด “ผูกบัญชีใหม่”)</li>
        <li>ผู้ใช้ที่ล็อกอินโดยยังไม่มีโปรไฟล์/คำเชิญ จะได้สถานะ <b>pending</b> (ไม่มีสิทธิ์ใด ๆ) — Admin กด <b>✓ เปิดใช้งาน</b> เพื่ออนุมัติ</li>
        <li>ต้องการปิดบัญชีถาวร: ระงับ (suspended) ที่นี่ และ Disable ใน Firebase Console</li>
      </ol>
      <p class="mt-3 text-xs text-slate-500">อย่าลืมเพิ่มโดเมนที่ใช้ host แอปใน <b>Authentication → Settings → Authorized domains</b> (เช่น <code>yourname.github.io</code>)</p>`,
  });
}

/* =====================================================================
 * Me / System / Diagnostics
 * ===================================================================== */
/**
 * โปรไฟล์ของฉัน + แจ้งเตือนเคสค้าง — วาดลงกล่องใดก็ได้ (แท็บตั้งค่า: id ขึ้นต้น "s" · เมนูบัญชีมุมขวาบน: "acct")
 * ผู้ใช้ทั่วไปเข้าแท็บตั้งค่าไม่ได้ จึงแก้ชื่อ/เปิดแจ้งเตือนได้ที่เมนูบัญชี
 */
export function renderMeInto(root, pre = "acct") { renderMe(root, pre); }
function renderMe(root = el.me, pre = "s") {
  if (!root) return;
  const id = (k) => `${pre}${k}`;
  const p = state.profile ?? {};
  const perms = p.role === "admin" ? ["ทุกสิทธิ์ (Admin)"] : [p.permissions?.canEditOthers && "แก้ไขของผู้อื่น", p.permissions?.canDeleteLogs && "ลบบันทึก", p.permissions?.canExportData && "Export"].filter(Boolean);
  root.innerHTML = `
    <form id="${id("MeForm")}" class="space-y-2">
      <label class="field-label" for="${id("MeName")}">ชื่อที่แสดง</label>
      <div class="flex gap-2">
        <input id="${id("MeName")}" class="field flex-1" value="${escapeHtml(p.fullName ?? "")}" maxlength="120" autocomplete="name" />
        <button type="submit" class="btn btn-primary shrink-0">บันทึก</button>
      </div>
    </form>
    <dl class="grid grid-cols-3 gap-y-1.5 text-sm mt-3">
      <dt class="text-slate-500">ชื่อผู้ใช้</dt><dd class="col-span-2 break-all">${escapeHtml(emailToUsername(p.email || state.user?.email) || "-")}</dd>
      <dt class="text-slate-500">บทบาท</dt><dd class="col-span-2">${p.role === "admin" ? "Admin" : "Pharmacist"}</dd>
      <dt class="text-slate-500">สิทธิ์ย่อย</dt><dd class="col-span-2">${escapeHtml(perms.join(", ") || "-")}</dd>
      <dt class="text-slate-500">วอร์ด</dt><dd class="col-span-2">${escapeHtml(p.allowedWards?.length ? p.allowedWards.join(", ") : "ทุกวอร์ด")}</dd>
    </dl>`;
  renderNotify(root, pre);
  renderMotion(root, pre);
  renderTheme(root, pre);
  renderText(root, pre);
  root.querySelector(`#${id("MeForm")}`).addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = normalizeText(root.querySelector(`#${id("MeName")}`).value, 120);
    if (!name) { toast("กรุณากรอกชื่อ", "warn"); return; }
    if (name === p.fullName) return;
    if (!lock("me")) return;
    try { const res = await updateOwnName(name); toast(res.status === "local" ? "บันทึกชื่อแล้ว (รอซิงค์)" : "บันทึกชื่อแล้ว", "success"); }
    catch (err) { toast(mapFirebaseError(err), "error"); }
    finally { unlock("me"); }
  });
}
/* ---------- ความลื่นของการแสดงผล (เครื่องสเปกต่ำ) — เก็บในเครื่องนี้ ---------- */
function renderMotion(root = el.me, pre = "s") {
  const id = (k) => `${pre}${k}`;
  const box = document.createElement("div");
  box.className = "motion-box mt-3 pt-3 border-t border-slate-100 space-y-2";
  const cur = motionPref();
  const opts = [["auto", "อัตโนมัติ"], ["lite", "⚡ ลื่น"], ["full", "✨ เต็ม"]];
  box.innerHTML = `
    <p id="${id("MotionLabel")}" class="text-sm font-semibold">${ico("film")} เอฟเฟกต์และแอนิเมชัน</p>
    <div class="seg seg-3" role="group" aria-labelledby="${id("MotionLabel")}">${opts.map(([v, l]) => `<button type="button" class="seg-btn" data-motion="${v}" aria-pressed="${v === cur}">${icoText(l)}</button>`).join("")}</div>
    <p class="text-xs text-slate-500">โหมด <b>ลื่น</b> ปิดพื้นหลังเบลอ เงา และแอนิเมชัน ช่วยให้เครื่องรุ่นเก่า/RAM น้อยตอบสนองเร็วขึ้น · <b>อัตโนมัติ</b> = ใช้โหมดลื่นเมื่อเครื่องมี RAM ≤ 2 GB, CPU ≤ 2 คอร์ หรือเปิดประหยัดอินเทอร์เน็ต${cur === "auto" ? ` (เครื่องนี้: ${isLowEndDevice() ? "ใช้โหมดลื่น" : "ใช้เอฟเฟกต์เต็ม"})` : ""} · ตั้งค่าเฉพาะเครื่องนี้</p>`;
  root.appendChild(box);
  box.addEventListener("click", (e) => {
    const b = e.target.closest("[data-motion]");
    if (!b) return;
    setMotionPref(b.dataset.motion);
    toast(isLite() ? "ใช้โหมดลื่นแล้ว (ลดเอฟเฟกต์)" : "ใช้เอฟเฟกต์เต็มแล้ว", "success");
    box.remove();
    renderMotion(root, pre);
    root.querySelector(`[data-motion="${b.dataset.motion}"]`)?.focus({ preventScroll: true });
  });
}
/* ---------- ธีมสว่าง/มืด (เฉพาะเครื่องนี้) ---------- */
/* ---------- ขนาดตัวอักษร (เฉพาะเครื่องนี้) ---------- */
function renderText(root = el.me, pre = "s") {
  const id = `${pre}TextLabel`, cur = textPref();
  const box = document.createElement("div");
  box.className = "text-box mt-3 pt-3 border-t border-slate-100 space-y-2";
  const opts = [["", "ปกติ"], ["lg", "ใหญ่"], ["xl", "ใหญ่มาก"]];
  box.innerHTML = `
    <p id="${id}" class="text-sm font-semibold">${ico("eye")} ขนาดตัวอักษร</p>
    <div class="seg seg-3 text-seg" role="group" aria-labelledby="${id}">${opts.map(([v, l]) => `<button type="button" class="seg-btn" data-text="${v}" aria-pressed="${v === cur}"><span class="tx-a" aria-hidden="true">ก</span> ${l}</button>`).join("")}</div>
    <p class="text-xs text-slate-500">ขยายทั้งแอปเฉพาะเครื่องนี้ ไม่กระทบหน้าพิมพ์</p>`;
  root.appendChild(box);
  box.addEventListener("click", (e) => {
    const b = e.target.closest("[data-text]");
    if (!b) return;
    const top = b.getBoundingClientRect().top;
    setTextPref(b.dataset.text);
    document.querySelectorAll(".text-box [data-text]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.text === b.dataset.text))); // โปรไฟล์กับหน้าตั้งค่าแสดงตรงกัน
    // เนื้อหาด้านบนสูงขึ้น/เตี้ยลง → เลื่อนให้ปุ่มที่แตะอยู่ที่เดิมใต้นิ้ว
    const scroller = b.closest(".modal-body") ?? document.scrollingElement;
    scroller.scrollBy({ top: b.getBoundingClientRect().top - top, behavior: "instant" });
  });
}
function renderTheme(root = el.me, pre = "s") {
  const id = (k) => `${pre}${k}`;
  const box = document.createElement("div");
  box.className = "theme-box mt-3 pt-3 border-t border-slate-100 space-y-2";
  const cur = themePref();
  const opts = [["auto", "ตามเครื่อง"], ["light", "☀️ สว่าง"], ["dark", "🌙 มืด"]];
  box.innerHTML = `
    <p id="${id("ThemeLabel")}" class="text-sm font-semibold">${ico("contrast")} ธีมหน้าจอ</p>
    <div class="seg seg-3" role="group" aria-labelledby="${id("ThemeLabel")}">${opts.map(([v, l]) => `<button type="button" class="seg-btn" data-theme="${v}" aria-pressed="${v === cur}">${icoText(l)}</button>`).join("")}</div>
    <p class="text-xs text-slate-500"><b>มืด</b> ถนอมสายตาตอนเวรดึกในหอผู้ป่วยที่ปิดไฟ และไม่ส่องแสงรบกวนผู้ป่วย · <b>ตามเครื่อง</b> = เปลี่ยนเองตามโหมดมืดของโทรศัพท์/คอมพิวเตอร์${cur === "auto" ? ` (ตอนนี้: ${isDark() ? "มืด" : "สว่าง"})` : ""} · หน้าพิมพ์รายงานเป็นพื้นขาวเสมอ · ตั้งค่าเฉพาะเครื่องนี้</p>`;
  root.appendChild(box);
  box.addEventListener("click", (e) => {
    const b = e.target.closest("[data-theme]");
    if (!b) return;
    const r = b.getBoundingClientRect();
    setThemePref(b.dataset.theme, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
    toast(isDark() ? "ใช้ธีมมืดแล้ว" : "ใช้ธีมสว่างแล้ว", "success");
    document.querySelectorAll(".theme-box [data-theme]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.theme === b.dataset.theme))); // โปรไฟล์กับหน้าตั้งค่าแสดงตรงกัน
    box.remove();
    renderTheme(root, pre);
    root.querySelector(`[data-theme="${b.dataset.theme}"]`)?.focus({ preventScroll: true });
  });
}
/* ---------- แจ้งเตือนเคสค้างติดตาม ---------- */
function renderNotify(root = el.me, pre = "s") {
  const id = (k) => `${pre}${k}`;
  const box = document.createElement("div");
  box.className = "notify-box mt-3 pt-3 border-t border-slate-100 space-y-2";
  const perm = notifyPermission();
  const on = isNotifyOn();
  const ps = pendingSummary();
  box.innerHTML = `
    <div class="switch-row">
      <label id="${id("NotifyLabel")}" for="${id("Notify")}" class="text-sm font-semibold cursor-pointer">${ico("bell")} แจ้งเตือนเคสค้างติดตาม</label>
      <button id="${id("Notify")}" type="button" role="switch" class="switch" aria-checked="${on}" aria-labelledby="${id("NotifyLabel")}" ${perm === "unsupported" ? "disabled" : ""}></button>
    </div>
    <p class="text-xs text-slate-500">${perm === "unsupported" ? "อุปกรณ์/เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน (iPhone/iPad: ติดตั้งแอปลงหน้าจอโฮมก่อน — iOS 16.4 ขึ้นไป)"
      : perm === "denied" ? ico("alert") + " เบราว์เซอร์บล็อกการแจ้งเตือนของเว็บนี้ — เปิดอนุญาตในการตั้งค่าเว็บไซต์ของเบราว์เซอร์ แล้วกดสวิตช์อีกครั้ง"
      : `แจ้งเมื่อมีเคส Pending ค้างเกิน 24 ชม. (ตรวจเมื่อเปิดแอปและทุก 30 นาทีระหว่างที่แอปเปิดอยู่) • แสดงจำนวนเคสรอติดตามบนไอคอนแอป — ตอนนี้ Pending ${ps.total} • ค้าง > 24 ชม. ${ps.overdue}`}</p>
    ${on ? `<button type="button" id="${id("NotifyTest")}" class="btn btn-ghost btn-sm">${ico("bell")} ทดสอบการแจ้งเตือน</button>` : ""}`;
  root.appendChild(box);
  box.querySelector(`#${id("Notify")}`).addEventListener("click", async (e) => {
    if (!lock("notify")) return; // กดซ้ำระหว่างรอเบราว์เซอร์ถามสิทธิ์
    try {
      const want = e.currentTarget.getAttribute("aria-checked") !== "true";
      const res = await setNotify(want);
      if (want && !res) toast(notifyPermission() === "denied" ? "เบราว์เซอร์ไม่อนุญาตการแจ้งเตือน — เปิดอนุญาตในการตั้งค่าเว็บไซต์" : "เปิดการแจ้งเตือนไม่สำเร็จ", "warn");
      else toast(res ? "เปิดการแจ้งเตือนเคสค้างติดตามแล้ว" : "ปิดการแจ้งเตือนแล้ว", res ? "success" : "info");
    } finally { unlock("notify"); }
    renderMe(root, pre);
    root.querySelector(`#${id("Notify")}`)?.focus({ preventScroll: true }); // วาดใหม่แล้วโฟกัสกลับที่สวิตช์ (ผู้ใช้คีย์บอร์ดไม่หลุดตำแหน่ง)
  });
  box.querySelector(`#${id("NotifyTest")}`)?.addEventListener("click", async () => {
    const ok = await checkNow({ force: true });
    toast(ok ? "ส่งการแจ้งเตือนทดสอบแล้ว" : "ส่งการแจ้งเตือนไม่สำเร็จ", ok ? "success" : "warn");
  });
}
function renderSys() {
  if (!el.sys) return;
  el.sys.innerHTML = `
    <dl class="grid grid-cols-2 gap-y-1 text-xs">
      <dt class="text-slate-500">เวอร์ชันแอป</dt><dd class="tabular-nums">${APP_VERSION}</dd>
      <dt class="text-slate-500">โหมด</dt><dd>${isDemo() ? "Demo" : state.mode === "firebase" ? "Firebase" : "-"}</dd>
      <dt class="text-slate-500">firebaseConfig</dt><dd>${isFirebaseConfigured() ? `${ico("check")} ตั้งค่าแล้ว` : `${ico("alert")} ยังเป็นค่าตัวอย่าง`}</dd>
      <dt class="text-slate-500">Firebase SDK</dt><dd class="tabular-nums">v${FIREBASE_SDK_VERSION} ${fb.ready ? ico("check") : "–"}</dd>
      <dt class="text-slate-500">Offline cache</dt><dd>${fb.cacheMode}</dd>
      <dt class="text-slate-500">เครือข่าย</dt><dd>${state.network.online ? "ออนไลน์" : "ออฟไลน์"}</dd>
      <dt class="text-slate-500">Listener ที่ทำงาน</dt><dd class="break-all">${escapeHtml(activeListenerKeys().join(", ") || "-")}</dd>
      <dt class="text-slate-500">Service Worker</dt><dd>${"serviceWorker" in navigator && navigator.serviceWorker.controller ? `${ico("check")} ทำงาน` : "–"}</dd>
    </dl>`;
}
function renderDiag() {
  if (!el.diag) return;
  el.diag.innerHTML = state.diagnostics.length
    ? state.diagnostics.map((d) => `<div class="rounded-lg bg-slate-50 border border-slate-200 p-2 text-xs"><p class="font-semibold text-slate-700 tabular-nums">${escapeHtml(new Date(d.at).toLocaleString("th-TH", { dateStyle: "short", timeStyle: "medium" }))} • ${escapeHtml(d.source)} ${d.code ? `<code class="text-rose-700">${escapeHtml(d.code)}</code>` : ""}</p><p class="text-slate-600 break-words">${escapeHtml(d.message)}</p></div>`).join("")
    : `<p class="text-xs text-slate-500">ไม่มีข้อผิดพลาดที่บันทึกไว้ ✓</p>`;
}
function diagnosticText() {
  return [
    `WardRx v${APP_VERSION} • ${new Date().toISOString()}`,
    `mode=${state.mode} online=${state.network.online} cache=${fb.cacheMode} sdk=${FIREBASE_SDK_VERSION} configured=${isFirebaseConfigured()}`,
    `UA=${navigator.userAgent}`,
    ...state.diagnostics.map((d) => `[${d.at}] ${d.source} ${d.code} ${d.message}`),
  ].join("\n");
}
