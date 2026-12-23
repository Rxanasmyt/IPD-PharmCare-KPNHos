/* =====================================================================
 * quick-find.js — "ค้นหาด่วน" จากทุกหน้า (ปุ่มแว่นขยายที่หัวแอป หรือ Ctrl/⌘ + K)
 *  พิมพ์ AN (เต็ม / ย่อ 69/4948 / เลขท้าย) ชื่อยา หรือหอผู้ป่วย → เลือกผู้ป่วย → เลือกงานต่อได้ทันที
 *  ค้นจากข้อมูลที่โหลดไว้ในเครื่องเท่านั้น (ไม่เขียนข้อมูล) · AN เต็มที่ไม่อยู่ในรายการ เปิดประวัติจากฐานข้อมูลได้
 * ===================================================================== */
import { state } from "./state.js";
import { openModal } from "./ui.js";
import { ico } from "./icons.js";
import { isActive, isAdmin } from "./auth-rbac.js";
import { escapeHtml, normalizeAn, formatServiceDate, adrAlerts, uniq } from "./utils.js";

const FULL_AN = /^(?=.*\d)[0-9A-Z./-]{6,}$/;
const MAX_EMPTY = 6, MAX_ROWS = 20;

/** งานที่เริ่มได้กับผู้ป่วย 1 ราย — ใช้ร่วมกันทั้งค้นหาด่วนและหน้าประวัติผู้ป่วย */
const PATIENT_ACTIONS = [
  { k: "thread", icon: "timeline", label: "ดูประวัติ" },
  { k: "drp", icon: "review", label: "DRP", write: true },
  { k: "tech", icon: "lungs", label: "เทคนิคยา", write: true },
  { k: "adr", icon: "allergy", label: "แพ้ยา", write: true },
  { k: "soap", icon: "soap", label: "SOAP", write: true },
];
const TITLES = { thread: "ดูประวัติทั้งหมดของ", drp: "บันทึก DRP ของ", tech: "ประเมินเทคนิคการใช้ยาพิเศษของ", adr: "ประเมินแพ้ยาของ", soap: "เขียน SOAP Note ของ" };
export function patientActionsHtml(an, { skip = [] } = {}) {
  return PATIENT_ACTIONS.filter((a) => !skip.includes(a.k) && (!a.write || isActive()))
    .map((a) => `<button type="button" class="qf-act" data-pt-act="${a.k}" title="${TITLES[a.k]} AN ${escapeHtml(an)}">${ico(a.icon)}<span>${a.label}</span></button>`).join("");
}
/** เริ่มงานกับ AN นี้ — ฟอร์มที่กรอกค้างของ AN อื่น ระบบถามก่อนล้างเสมอ (prefillQuickLog) */
export function runPatientAction(ctx, k, { an, ward = "", problem = "" }) {
  if (k === "thread") ctx.openAnThread?.(an);
  else if (k === "soap") ctx.openSoapForm?.({ preset: { an, ward, problem } });
  else ctx.prefillQuickLog?.({ an, ward, work: k });
}

const TASKS = [
  { k: "tech", icon: "lungs", label: "ประเมินเทคนิคยาพิเศษ", hay: "ประเมินเทคนิคยาพิเศษ พ่น inhaler อินซูลิน" },
  { k: "adr", icon: "allergy", label: "ประเมินแพ้ยา", hay: "ประเมินแพ้ยา adr naranjo" },
  { k: "drp", icon: "review", label: "ทบทวนยา / DRP", hay: "ทบทวนยา drp ปัญหา" },
  { k: "full", icon: "form", label: "บันทึกแบบเต็ม", hay: "บันทึกแบบเต็ม ฟอร์ม soap" },
];
const PAGES = [
  { k: "log", icon: "note", label: "บันทึก" }, { k: "today", icon: "rounds", label: "งานวันนี้" }, { k: "history", icon: "history", label: "ประวัติ & ติดตามผล" },
  { k: "soap", icon: "soap", label: "SOAP Note" }, { k: "dashboard", icon: "chart", label: "Dashboard" }, { k: "settings", icon: "sliders", label: "ตั้งค่า & บัญชี", admin: true },
];

/** รวมข้อมูลที่โหลดไว้เป็นรายผู้ป่วย (ใหม่ → เก่า) */
export function patientIndex(s = state) {
  const byAn = new Map(), seen = new Set();
  const get = (an) => { if (!byAn.has(an)) byAn.set(an, { an, ward: "", date: "", t: 0, logs: [], soaps: 0, problem: "", pending: 0 }); return byAn.get(an); };
  const touch = (g, x) => { const t = x._createdMs ?? 0; if (x.serviceDate > g.date || (x.serviceDate === g.date && t >= g.t)) { g.date = x.serviceDate; g.t = t; if (x.ward) g.ward = x.ward; } else if (!g.ward) g.ward = x.ward || ""; };
  for (const l of [...s.logs, ...s.pendingLogs, ...s.adrLogs]) {
    if (!l.an || seen.has(l.id)) continue;
    seen.add(l.id);
    const g = get(l.an);
    g.logs.push(l); touch(g, l);
    if (l.outcomeStatus === "Pending") g.pending++;
  }
  const newest = new Map();
  for (const n of [...s.soapNotes, ...s.soapRecent]) {
    if (!n.an || seen.has(`s:${n.id}`)) continue;
    seen.add(`s:${n.id}`);
    const g = get(n.an);
    g.soaps++; touch(g, n);
    if (!newest.has(n.an) || n.serviceDate >= newest.get(n.an)) { newest.set(n.an, n.serviceDate); g.problem = n.problem || ""; }
  }
  const list = [...byAn.values()];
  for (const g of list) {
    g.logs.sort((a, b) => b.serviceDate.localeCompare(a.serviceDate) || (b._createdMs ?? 0) - (a._createdMs ?? 0));
    g.drugs = uniq(g.logs.map((l) => l.drugName).filter(Boolean));
    g.alerts = adrAlerts(g.logs).map((a) => a.drug);
    g.hay = `${g.drugs.join(" ")} ${uniq(g.logs.map((l) => l.ward)).join(" ")} ${g.ward}`.toLowerCase();
  }
  return list.sort((a, b) => b.date.localeCompare(a.date) || b.t - a.t);
}
/** ค้นผู้ป่วย: AN ตรงกัน → ลงท้ายตรงกัน → มีเลขนี้อยู่ → ชื่อยา/หอผู้ป่วย */
export function findPatients(index, raw) {
  const q = String(raw ?? "").trim().toLowerCase().replace(/^an\s*[:.]?\s*(?=\d)/, "");
  if (!q) return index.slice(0, MAX_EMPTY);
  const an = normalizeAn(q).toLowerCase(), words = q.split(/\s+/).filter(Boolean);
  const rank = (g) => {
    const a = g.an.toLowerCase();
    if (a === an) return 0;
    if (/\d/.test(an) && a.endsWith(an)) return 1;
    if (/\d/.test(an) && a.includes(an)) return 2;
    return words.every((w) => g.hay.includes(w)) ? 3 : -1;
  };
  return index.map((g) => [rank(g), g]).filter(([r]) => r >= 0).sort((x, y) => x[0] - y[0]).map(([, g]) => g);
}

let openApi = null;
export function openQuickFind(ctx, { an = "" } = {}) {
  if (openApi && !openApi.closed) return;
  const index = patientIndex();
  const body = document.createElement("div");
  body.className = "qf";
  body.innerHTML = `
    <div class="qf-box">${ico("search")}
      <label class="sr-only" for="qfInput">ค้นหา AN ชื่อยา หอผู้ป่วย หรือเมนู</label>
      <input id="qfInput" type="text" class="field" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="search" maxlength="60" placeholder="AN, เลขท้าย AN หรือชื่อยา" value="${escapeHtml(an)}" ${an ? "" : "autofocus"} />
    </div>
    <div id="qfOut" class="qf-out"></div>
    <p class="sr-only" id="qfLive" role="status"></p>`;
  const m = openModal({ title: "🔎 ค้นหาด่วน", body, rootClass: "qf-root", onClose: () => { openApi = null; } });
  openApi = m;
  const input = body.querySelector("#qfInput"), out = body.querySelector("#qfOut"), live = body.querySelector("#qfLive");
  const go = (fn) => { m.close("go"); fn(); };

  const row = (g, i) => `<li class="qf-item" style="--i:${Math.min(i, 8)}"><button type="button" class="qf-row" data-qf-an="${escapeHtml(g.an)}" aria-expanded="false">
      <span class="qf-main"><b class="tabular-nums">AN ${escapeHtml(g.an)}</b>${g.isNew ? "" : `<small>${escapeHtml(g.ward || "-")} · ${escapeHtml(formatServiceDate(g.date))}</small>`}
        <span class="qf-sub">${g.isNew ? "ไม่อยู่ในรายการที่โหลดไว้ — เริ่มบันทึกรายใหม่ หรือดูประวัติจากฐานข้อมูล" : escapeHtml(g.drugs.slice(0, 3).join(", ") || (g.soaps ? `SOAP ${g.soaps} ครั้ง` : "-"))}</span></span>
      <span class="qf-tags">${g.alerts?.length ? `<span class="badge badge-sev3" title="แพ้/ADR: ${escapeHtml(g.alerts.join(", "))}">${ico("ban")} แพ้ยา</span>` : ""}${g.pending ? `<span class="badge badge-pending">รอผล ${g.pending}</span>` : ""}</span>
      <span class="qf-chev" aria-hidden="true">▾</span></button>
      <div class="qf-tray"><div role="group" aria-label="เริ่มงานกับ AN ${escapeHtml(g.an)}">${patientActionsHtml(g.an)}</div></div></li>`;
  const cmd = (attr, x, i) => `<button type="button" class="qf-cmd" ${attr}="${x.k}" style="--i:${Math.min(i, 8)}">${ico(x.icon)}<span>${escapeHtml(x.label)}</span></button>`;

  let shown = [];
  function render() {
    const q = input.value.trim(), lc = q.toLowerCase(), full = normalizeAn(q);
    const hits = findPatients(index, q);
    shown = hits.slice(0, MAX_ROWS);
    const fresh = FULL_AN.test(full) && /^\d/.test(full) && !index.some((g) => g.an === full);
    if (fresh) shown = [{ an: full, ward: "", drugs: [], alerts: [], pending: 0, isNew: true }, ...shown];
    const tasks = isActive() ? TASKS.filter((t) => !q || t.hay.toLowerCase().includes(lc)) : [];
    // สะกดชื่อยาผิด → เสนอชื่อที่ใกล้เคียง เฉพาะเมื่อมีผู้ป่วยที่ใช้ยานั้นจริง
    const near = q && !shown.length ? ctx.suggestDrug?.(q) ?? "" : "", sug = near && findPatients(index, near).length ? near : "";
    const pages = PAGES.filter((p) => (!p.admin || isAdmin()) && (!q || p.label.toLowerCase().includes(lc)));
    out.innerHTML = [
      shown.length ? `<h3 class="qf-h">${q ? `ผู้ป่วย${hits.length > MAX_ROWS ? ` <small>แสดง ${MAX_ROWS} จาก ${hits.length} ราย — พิมพ์เพิ่มเพื่อให้แคบลง</small>` : ""}` : "ผู้ป่วยล่าสุด"}</h3><ul class="qf-list">${shown.map(row).join("")}</ul>` : "",
      tasks.length ? `<h3 class="qf-h">เริ่มบันทึก</h3><div class="qf-cmds">${tasks.map((t, i) => cmd("data-qf-task", t, i)).join("")}</div>` : "",
      pages.length ? `<h3 class="qf-h">ไปที่หน้า</h3><div class="qf-cmds">${pages.map((p, i) => cmd("data-qf-page", p, i)).join("")}</div>` : "",
      !shown.length && !tasks.length && !pages.length ? `<p class="qf-none">ไม่พบ “${escapeHtml(q)}” ในผู้ป่วย ${index.length.toLocaleString("th-TH")} รายที่โหลดไว้<br><small>พิมพ์ AN ให้ครบเพื่อค้นทั้งฐานข้อมูล</small></p>` : "",
      sug ? `<p class="qf-none">หมายถึง <button type="button" class="drug-dym-btn" data-qf-sug="${escapeHtml(sug)}">${escapeHtml(sug)}</button> ใช่ไหม?</p>` : "",
    ].join("");
    live.textContent = q ? `พบผู้ป่วย ${hits.length} ราย` : "";
    // เหลือรายเดียว → เปิดปุ่มงานให้เลย
    if (q && shown.length === 1) toggle(out.querySelector(".qf-row"), true);
  }
  function toggle(btn, on = btn?.getAttribute("aria-expanded") !== "true") {
    if (!btn) return;
    out.querySelectorAll('.qf-row[aria-expanded="true"]').forEach((b) => { if (b !== btn) { b.setAttribute("aria-expanded", "false"); b.parentElement.classList.remove("is-open"); } });
    btn.setAttribute("aria-expanded", String(on));
    btn.parentElement.classList.toggle("is-open", on);
  }
  out.addEventListener("click", (e) => {
    const act = e.target.closest("[data-pt-act]"), r = e.target.closest(".qf-row"), t = e.target.closest("[data-qf-task]"), s = e.target.closest("[data-qf-sug]"), p = e.target.closest("[data-qf-page]");
    if (act) {
      const g = shown.find((x) => x.an === act.closest(".qf-item").querySelector(".qf-row").dataset.qfAn);
      if (g) go(() => runPatientAction(ctx, act.dataset.ptAct, g));
    } else if (s) { input.value = s.dataset.qfSug; render(); input.focus(); }
    else if (r) toggle(r);
    else if (t) go(() => ctx.startWork?.(t.dataset.qfTask));
    else if (p) go(() => ctx.switchTab?.(p.dataset.qfPage));
  });
  let timer = 0;
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(render, 60); });
  // คีย์บอร์ด: ↑ ↓ เลื่อนรายการ · Enter = เลือกรายแรก แล้วไปที่ปุ่มงาน
  body.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "Enter" && e.target === input) {
      e.preventDefault();
      clearTimeout(timer); render();
      const first = out.querySelector(".qf-row");
      if (first) { toggle(first, true); first.parentElement.querySelector("[data-pt-act]")?.focus(); }
      else out.querySelector(".drug-dym-btn, .qf-cmd")?.focus();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [input, ...[...out.querySelectorAll(".qf-row, .qf-item.is-open [data-pt-act], .drug-dym-btn, .qf-cmd")]];
    const i = items.indexOf(document.activeElement);
    const next = items[Math.min(items.length - 1, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)))];
    if (next) { e.preventDefault(); next.focus(); }
  });
  render();
  if (an) toggle(out.querySelector(".qf-row"), true);
}

/** ปุ่มที่หัวแอป + Ctrl/⌘ + K */
export function bindQuickFind(ctx, btn) {
  const ready = () => (state.mode === "firebase" || state.mode === "demo") && !!state.user && !document.querySelector(".modal-root") && !document.body.classList.contains("report-open");
  btn?.addEventListener("click", () => openQuickFind(ctx));
  document.addEventListener("keydown", (e) => {
    if (e.isComposing || e.altKey || e.shiftKey || !(e.ctrlKey || e.metaKey) || e.code !== "KeyK") return;
    if (!ready()) return;
    e.preventDefault();
    openQuickFind(ctx);
  });
  ctx.openQuickFind = (o) => openQuickFind(ctx, o);
}
