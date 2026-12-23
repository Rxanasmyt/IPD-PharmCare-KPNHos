/* =====================================================================
 * work-mode.js — แถบ "วันนี้จะทำอะไร" บนสุดของหน้าบันทึก
 *  เลือกงาน → ฟอร์มเหลือเฉพาะส่วนที่งานนั้นใช้ ส่วนอื่นพับไว้ (แตะเปิดได้ ข้อมูลไม่หาย) และ SOAP ย้ายไปท้ายฟอร์มเพื่อตรวจทาน
 *  "บันทึกแบบเต็ม" = หน้าเดิมทุกอย่าง · ข้อมูลที่บันทึกเหมือนกันทุกงาน
 * ===================================================================== */
import { RISK, DRP, INT } from "./constants.js";
import { escapeHtml } from "./utils.js";
import { ico } from "./icons.js";

/** fold = ส่วนที่พับไว้ · add = ชิปที่แปลตรงตัวจากงานที่เลือก (เอาออกให้เมื่อเปลี่ยนงานโดยยังไม่ได้กรอก) · few = แสดงเฉพาะตัวเลือกของงานนั้นก่อน · off = ปุ่มลัดของงานอื่น */
export const WORK_MODES = Object.freeze([
  { id: "tech", icon: "lungs", pre: "ประเมิน", label: "เทคนิคยาพิเศษ", hint: "ระบุผู้ป่วย → ยา → เลือกอุปกรณ์ → เช็กลิสต์ก่อน/หลังสอน", fold: ["drp", "out", "soap"], off: ["preset"], go: "tech", few: "tech",
    add: { risk: [RISK.TECH], drp: [], int: [] } },
  { id: "adr", icon: "allergy", label: "ประเมินแพ้ยา", hint: "ระบุผู้ป่วย → ยาที่สงสัย → แบบประเมินและไทม์ไลน์", fold: ["soap"], off: ["preset"], go: "drug", few: "adr",
    add: { risk: [RISK.ADR], drp: [DRP.ADR], int: [INT.NARANJO] } },
  { id: "drp", icon: "review", label: "ทบทวนยา / DRP", hint: "ระบุผู้ป่วย → ยา → ปัญหา → การจัดการ", fold: ["preset", "soap"], off: [], go: "drug", few: "",
    add: { risk: [], drp: [], int: [] } },
  { id: "full", icon: "form", label: "บันทึกแบบเต็ม", hint: "แสดงทุกส่วนของฟอร์ม เริ่มจาก SOAP ได้", fold: [], off: [], go: "", few: "", add: { risk: [], drp: [], int: [] } },
]);
const FULL = WORK_MODES.at(-1);
const KEYS = { risk: "riskTags", drp: "drpCategories", int: "interventions" };

export const workBarHtml = () => `<section id="qlWork" class="wk" aria-labelledby="qlWorkTitle">
  <p id="qlWorkTitle" class="wk-title">วันนี้จะทำอะไร</p>
  <div class="wk-row" role="group" aria-labelledby="qlWorkTitle">${WORK_MODES.map((m) => `<button type="button" class="wk-btn" data-work="${m.id}" aria-label="${escapeHtml((m.pre ?? "") + m.label)}" aria-pressed="${m === FULL}"><span class="wk-ico" aria-hidden="true">${ico(m.icon)}</span><span>${m.pre ? `<span class="wk-pre">${escapeHtml(m.pre)}</span>` : ""}${escapeHtml(m.label)}</span></button>`).join("")}</div>
  <p class="wk-hint" aria-live="polite" hidden></p>
</section>`;

/**
 * @param {object} form ฟอร์มหน้าบันทึก (createLogForm) @param {HTMLElement} bar กล่องจาก workBarHtml()
 * @param {{ onSet?: Function }} opts
 */
export function createWorkMode(form, bar, { onSet = () => {} } = {}) {
  const wrap = form.el.date.closest(".log-form"), soap = wrap.querySelector(".soap-entry"), ctx = wrap.querySelector('[data-sec="ctx"]');
  const secs = { preset: form.el.presets.closest("section"), drug: form.el.drug.closest("section"), tech: form.el.tech, drp: form.el.drp.closest("section"), out: form.el.outcome.closest("section"), soap };
  const soapHome = soap.previousElementSibling;
  let cur = FULL, mine = { risk: [], drp: [], int: [] };
  let midCase = false; // มีเคสอื่นกรอกค้างอยู่ก่อนเลือกงานนี้

  /* ---------- หัวของส่วนที่พับ ---------- */
  const NAMES = { preset: ["bolt", "Preset ด่วน"], drp: ["alert", "ปัญหา DRP & การจัดการ"], out: ["check", "ผลลัพธ์ & ความรุนแรง"], soap: ["note", "SOAP Note"] };
  for (const [k, [icon, name]] of Object.entries(NAMES)) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "wk-head"; b.dataset.wkHead = k; b.hidden = true;
    b.innerHTML = `<span class="wk-head-ico" aria-hidden="true">${ico(icon)}</span><span class="wk-head-txt"><b>${name}</b><small></small></span><span class="wk-head-act"></span>`;
    secs[k].prepend(b);
    b.addEventListener("click", () => { setFold(k, !secs[k].classList.contains("is-folded")); if (!secs[k].classList.contains("is-folded")) secs[k].scrollIntoView({ block: "nearest" }); });
  }
  const more = document.createElement("button");
  more.type = "button"; more.className = "wk-ctx"; more.hidden = true;
  form.el.source.parentElement.before(more);
  const extras = [form.el.date.parentElement, form.el.pharm.parentElement, form.el.source.parentElement];
  extras.forEach((n) => n.classList.add("wk-x"));
  more.addEventListener("click", () => { openCtx(!ctx.classList.contains("wk-open")); });
  function openCtx(on) { ctx.classList.toggle("wk-open", on); refresh(); }

  function setFold(k, on) {
    const sec = secs[k], b = sec.querySelector(":scope > .wk-head");
    if (!b) return;
    b.hidden = !cur.fold.includes(k);
    sec.classList.toggle("is-folded", on && !b.hidden);
    b.setAttribute("aria-expanded", String(!on));
    refresh();
  }
  /** สรุปในหัวที่พับ — ตรวจได้โดยไม่ต้องเปิด */
  function refresh() {
    if (cur === FULL) return;
    const sum = {
      preset: "ชุดชิปสำเร็จรูป",
      drp: secs.drp.querySelector('[data-sum="drp"]')?.textContent || (cur.id === "tech" ? "ระบบเลือกให้จากผลเช็กลิสต์ แก้เองได้" : "ยังไม่ได้เลือก"),
      out: secs.out.querySelector('[data-sum="out"]')?.textContent || "ยังไม่ได้เลือก",
      soap: (() => { const s = form.readSoap(), has = [["S", "subjective"], ["O", "objective"], ["A", "assessment"], ["P", "plan"]].filter(([, x]) => String(s[x] ?? "").trim()).map(([l]) => l); return has.length ? `มีข้อความใน ${has.join(" · ")} — แตะเพื่อตรวจทาน` : "ระบบเขียนให้จากที่กรอก หรือแตะเพื่อเขียนเอง"; })(),
    };
    for (const k of cur.fold) {
      const b = secs[k].querySelector(":scope > .wk-head"), shut = secs[k].classList.contains("is-folded"), s = b.querySelector("small"), t = shut ? sum[k] : "", a = shut ? "เปิด ▾" : "พับ ▴";
      if (s.textContent !== t) s.textContent = t;
      if (b.lastElementChild.textContent !== a) b.lastElementChild.textContent = a;
    }
    // คำเตือนที่อยู่ในส่วนที่พับ ต้องเห็นจากหัว
    const warn = { drp: form.el.rules, soap: soap.querySelector(".se-check") };
    for (const k of cur.fold) secs[k].querySelector(":scope > .wk-head").classList.toggle("has-warn", !!warn[k] && !warn[k].hidden && !!warn[k].textContent.trim() && secs[k].classList.contains("is-folded"));
    const f = form.el, bad = !f.date.value || !f.pharm.value.trim();
    if (bad) ctx.classList.add("wk-open");
    const open = ctx.classList.contains("wk-open"), src = f.source.querySelector('[aria-pressed="true"],[aria-checked="true"],.is-active')?.textContent.replace(/\s+/g, " ").trim() ?? "";
    const d = f.date.value.split("-"), t = open ? "พับ วันที่ · เภสัชกร · ที่มา ▴" : `${Number(d[2])}/${Number(d[1])}/${Number(d[0]) + 543} · ${f.pharm.value.trim()} · ${src} — แก้ไข ▾`;
    if (more.dataset.t !== t) { more.dataset.t = t; more.innerHTML = open ? escapeHtml(t) : `${ico("cal")} <span>${escapeHtml(t)}</span>`; }
    more.hidden = bad;
    more.setAttribute("aria-expanded", String(open));
  }

  /* ---------- ชิปของงาน ---------- */
  /** กรอกแบบประเมินของงานนี้ไปแล้ว → ชิปที่ใส่ให้เป็นข้อมูลจริง */
  const evaluated = (v) => (cur.id === "tech" ? v.techChecks.length > 0 : cur.id === "adr" ? Object.keys(v.drpDetails?.ADR ?? {}).length > 0 : false);
  const started = (v) => !!v.drugName || evaluated(v);
  /** ข้อมูลที่ไม่นับชิปซึ่งแถบงานใส่ให้เอง (ฟอร์มที่ยังไม่ได้กรอก = ว่าง) */
  function strip(v) {
    if (cur === FULL || started(form.read())) return v;
    const out = { ...v };
    for (const [k, f] of Object.entries(KEYS)) out[f] = (v[f] ?? []).filter((x) => !mine[k].includes(x));
    if (form.soapDraft()?.pure()) out.soap = {};
    return out;
  }
  function addChips() {
    const v = form.read();
    midCase = started(v);
    mine = Object.fromEntries(Object.entries(KEYS).map(([k, f]) => [k, cur.add[k].filter((x) => !v[f].includes(x))]));
    form.workChips({ add: mine, few: cur.few });
  }
  /** เปลี่ยนงาน → เอาชิปที่ใส่ให้ออก เว้นแต่เริ่มเคสนี้จากงานนี้ หรือกรอกแบบประเมินแล้ว (แตะดูเฉย ๆ ต้องไม่เปลี่ยนเคสที่กรอกค้างไว้) */
  function dropChips() {
    const v = form.read(), keep = evaluated(v) || (started(v) && !midCase);
    form.workChips({ drop: keep ? null : mine, few: "" });
    mine = { risk: [], drp: [], int: [] };
  }

  function layout() {
    const on = cur !== FULL;
    wrap.classList.toggle("is-work", on);
    wrap.dataset.work = cur.id;
    if (on) { if (wrap.lastElementChild !== soap) wrap.append(soap); }
    else if (soapHome.nextElementSibling !== soap) soapHome.after(soap);
    ctx.classList.remove("wk-open");
    more.hidden = !on;
    Object.entries(secs).forEach(([k, n]) => n.classList.toggle("wk-off", cur.off.includes(k)));
    Object.keys(NAMES).forEach((k) => setFold(k, cur.fold.includes(k)));
    bar.querySelectorAll("[data-work]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.work === cur.id)));
    const h = bar.querySelector(".wk-hint");
    h.hidden = !on; h.textContent = on ? cur.hint : "";
    refresh();
  }
  /** เปลี่ยนงาน — ข้อมูลที่กรอกไว้คงเดิมทั้งหมด · chips=false เมื่อกู้คืนฉบับร่าง (ข้อมูลมาครบแล้ว) */
  function set(id, { chips = true } = {}) {
    const next = WORK_MODES.find((m) => m.id === id) ?? FULL;
    if (next === cur) { layout(); return; }
    dropChips();
    cur = next;
    if (chips) addChips(); else form.workChips({ few: cur.few });
    layout();
    onSet(cur.id);
  }
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("[data-work]");
    if (!b) return;
    set(b.dataset.work);
    const an = form.el.an, calm = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    if (cur === FULL) return;
    if (!an.value.trim()) { an.focus({ preventScroll: true }); ctx.scrollIntoView({ block: "center", behavior: calm }); }
    else secs[cur.go]?.scrollIntoView({ block: "start", behavior: calm });
  });
  // สรุปของแต่ละส่วนวาดในเฟรมถัดไป → อ่านหลังจากนั้นอีกเฟรม
  let raf = 0;
  const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { raf = requestAnimationFrame(refresh); }); };
  ["click", "input", "change"].forEach((t) => wrap.addEventListener(t, later));

  return {
    set, strip, refresh, mode: () => cur.id,
    /** หลังล้างฟอร์ม → เตรียมรายต่อไปของงานเดิม */
    again: () => { if (cur !== FULL) { addChips(); layout(); } },
    /** เปิดส่วนที่พับซึ่งมีช่องนี้อยู่ ก่อนเลื่อนไปหา */
    reveal: (node) => {
      if (cur === FULL || !node) return;
      const k = Object.keys(NAMES).find((x) => secs[x].contains(node));
      if (k && secs[k].classList.contains("is-folded")) setFold(k, false);
      if (extras.some((x) => x.contains(node))) openCtx(true);
    },
  };
}
