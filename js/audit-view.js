/* =====================================================================
 * audit-view.js — หน้าต่าง "ประวัติการแก้ไข" ของบันทึก DRP / SOAP Note
 * ===================================================================== */
import { openModal, toast, confirmDialog, setButtonLoading } from "./ui.js";
import { escapeHtml, mapFirebaseError, formatTechCheckLines, formatDrpDetailLines, formatServiceDate } from "./utils.js";
import { fetchAudit, fetchDeletedByAn, canRestore, restoreDeleted } from "./data-service.js";
import { ico, emo } from "./icons.js";

const ACTION_LABEL = {
  create: { text: "สร้างรายการ", icon: "badge", cls: "bg-emerald-50 text-emerald-700" },
  update: { text: "แก้ไข", icon: "edit", cls: "bg-sky-50 text-sky-700" },
  resolve: { text: "อัปเดตผล Pending", icon: "check", cls: "bg-violet-50 text-violet-700" },
  delete: { text: "ลบรายการ", icon: "trash", cls: "bg-rose-50 text-rose-700" },
};
const FIELD_LABEL = {
  serviceDate: "วันที่ให้บริการ", an: "AN", ward: "หอผู้ป่วย", pharmacistName: "เภสัชกร",
  detectionSource: "แหล่งที่พบ", drugName: "ยา", riskTags: "กลุ่มยาเสี่ยง", drpCategories: "ประเภท DRP",
  interventions: "Intervention", clinicalValues: "ค่าทางคลินิก", clinicalNote: "บันทึกทางคลินิก",
  drpDetails: "รายละเอียด DRP", techChecks: "ประเมินเทคนิคการใช้ยา", outcomeStatus: "ผลลัพธ์", severityLevel: "ระดับความรุนแรง", isHighlight: "เคสเด่น",
  patientAge: "อายุ (ปี)", patientWeight: "น้ำหนัก (kg)", crcl: "CrCl", clinicalOutcome: "ผลลัพธ์ทางคลินิก", clinicalOutcomeNote: "หมายเหตุผลลัพธ์", costSaving: "มูลค่าที่ประหยัดได้ (บาท)", costType: "ประเภทมูลค่า", resolvedAt: "เวลาที่ได้ผลตอบรับ", _resolvedMs: "เวลาที่ได้ผลตอบรับ",
  problem: "ปัญหา", subjective: "S", objective: "O", assessment: "A", plan: "P", followUpDate: "วันนัดติดตาม",
};

function fmtVal(v, key = "") {
  if (v === null || v === undefined || v === "") return "—";
  if (key === "techChecks") return formatTechCheckLines({ techChecks: v }).join(" | ") || "—";
  if (key === "drpDetails") return formatDrpDetailLines({ drpDetails: v }).join(" | ") || "—";
  if (Array.isArray(v)) return v.length ? v.map((x) => (x && typeof x === "object" ? JSON.stringify(x) : x)).join(", ") : "—";
  if (typeof v === "boolean") return v ? "ใช่" : "ไม่ใช่";
  if (typeof v === "object") {
    const s = JSON.stringify(v);
    return s === "{}" ? "—" : s;
  }
  return String(v);
}
/** ข้อความล้วนของช่องที่มีค่า สำหรับคัดลอกไปพิมพ์ใหม่ */
export const fieldLines = (d) => Object.entries(d ?? {}).filter(([k, v]) => FIELD_LABEL[k] && fmtVal(v, k) !== "—").map(([k, v]) => `${FIELD_LABEL[k]}: ${fmtVal(v, k)}`);
const clip = (s, n = 400) => (s.length > n ? `${s.slice(0, n)}…` : s);
const fmtTime = (ms) => (ms ? new Date(ms).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }) : "กำลังบันทึก…");

/**
 * มีคนอื่นแก้ช่องเดียวกันระหว่างที่หน้าต่างแก้ไขเปิดอยู่ → ถามก่อนทับ (คืน false = ไม่บันทึก)
 * opened = ข้อมูลตอนเปิด, current = ข้อมูลล่าสุด, changes = ช่องที่กำลังจะบันทึก
 */
export async function confirmOverwrite(opened, current, changes) {
  const hit = Object.keys(changes).filter((k) => JSON.stringify(opened?.[k] ?? null) !== JSON.stringify(current?.[k] ?? null));
  if (!hit.length) return true;
  return confirmDialog({
    title: "⚠️ มีผู้แก้ช่องเดียวกันไปแล้ว",
    message: `${current.updatedByName || "ผู้ใช้อื่น"} แก้รายการนี้ระหว่างที่คุณเปิดหน้าต่างอยู่\n${hit.map((k) => `• ${FIELD_LABEL[k] ?? k} ตอนนี้เป็น: ${clip(fmtVal(current[k], k), 160)}`).join("\n")}\n\nบันทึกของคุณทับ หรือกลับไปตรวจก่อน? (ค่าเดิมดูได้ในประวัติการแก้ไข)`,
    confirmText: "บันทึกทับ", cancelText: "กลับไปตรวจ", danger: true,
  });
}

function entryHtml(a) {
  const restored = a.action === "create" && a.changes?.restored;
  const meta = restored ? { text: "กู้คืนรายการที่ลบ", icon: "restore", cls: "bg-emerald-50 text-emerald-700" } : ACTION_LABEL[a.action] ?? { text: a.action, icon: "•", cls: "bg-slate-100 text-slate-700" };
  const changes = restored ? [] : Object.entries(a.changes ?? {});
  const rows = changes.map(([k, c]) => `
    <li class="text-xs leading-relaxed"><span class="font-semibold text-slate-700">${escapeHtml(FIELD_LABEL[k] ?? k)}:</span>
      <span class="text-rose-700 line-through decoration-rose-300">${escapeHtml(clip(fmtVal(c?.from, k)))}</span>
      <span class="text-slate-400">→</span>
      <span class="text-emerald-700">${escapeHtml(clip(fmtVal(c?.to, k)))}</span></li>`).join("");
  const snap = a.action === "delete" && a.snapshot && Object.keys(a.snapshot).length
    ? `<details class="mt-1"><summary class="text-xs text-slate-500 cursor-pointer">ข้อมูลก่อนลบ</summary>
        <ul class="mt-1 space-y-0.5">${Object.entries(a.snapshot).filter(([k, v]) => FIELD_LABEL[k] && fmtVal(v, k) !== "—").map(([k, v]) => `<li class="text-xs"><span class="font-semibold">${escapeHtml(FIELD_LABEL[k] ?? k)}:</span> ${escapeHtml(clip(fmtVal(v, k)))}</li>`).join("")}</ul></details>`
    : "";
  return `<li class="audit-item">
    <div class="flex flex-wrap items-center gap-2">
      <span class="badge ${meta.cls}">${emo(meta.icon)} ${escapeHtml(meta.text)}</span>
      <span class="text-xs text-slate-500">${escapeHtml(fmtTime(a._ms))}</span>
      <span class="text-xs font-semibold text-slate-700">โดย ${escapeHtml(a.byName || "—")}</span>
    </div>
    ${rows ? `<ul class="mt-1.5 space-y-0.5">${rows}</ul>` : ""}
    ${snap}
  </li>`;
}

/** เปิดหน้าต่างประวัติการแก้ไขของรายการ */
export async function openAuditHistory(rec, kind = "DRP") {
  if (!rec?.id) return;
  const m = openModal({
    title: "🕘 ประวัติการแก้ไข",
    subtitle: `${kind} • AN ${rec.an ?? ""}`,
    body: `<p class="text-sm text-slate-500">กำลังโหลด…</p>`,
  });
  try {
    const list = await fetchAudit(rec.id);
    if (m.closed) return;
    m.body.innerHTML = list.length
      ? `${list.partial ? `<p class="text-xs text-amber-800 mb-2">ออฟไลน์อยู่ — แสดงเฉพาะที่มีในเครื่อง อาจไม่ครบ</p>` : ""}<ol class="audit-list">${list.map(entryHtml).join("")}</ol>`
      : `<p class="text-sm text-slate-500">ยังไม่มีประวัติการแก้ไข (ระบบเริ่มเก็บประวัติตั้งแต่เวอร์ชันนี้เป็นต้นไป)</p>`;
  } catch (err) {
    if (m.closed) return;
    m.body.innerHTML = `<p class="text-sm text-rose-700">${escapeHtml(mapFirebaseError(err, "โหลดประวัติไม่สำเร็จ"))}</p>
      ${err?.code === "permission-denied" ? `<p class="text-xs text-slate-500 mt-1">ถ้าเพิ่งอัปเดตแอป ผู้ดูแลต้อง Publish firestore.rules ฉบับล่าสุดก่อน</p>` : ""}`;
    toast("โหลดประวัติการแก้ไขไม่สำเร็จ", "error");
  }
}

/** แถบ "รายการที่ถูกลบ" ใน AN Thread — ตามรอยได้ว่าใครลบ เมื่อไร และข้อมูลเดิมคืออะไร (ไม่มี = ไม่แสดง) */
export async function mountDeleted(box, an) {
  if (!box) return;
  let list = [];
  try { list = await fetchDeletedByAn(an); } catch { return; }
  if (!list.length || !box.isConnected) return;
  box.innerHTML = `<details class="th-deleted"><summary>${ico("trash")} รายการที่ถูกลบของ AN นี้ (${list.length})</summary><ol class="audit-list mt-2">${list.map((a) => {
    const s = a.snapshot ?? {};
    return entryHtml(a).replace('<details class="mt-1">', `<p class="text-sm font-semibold mt-1">${a.col === "soap" ? `${ico("soap")} SOAP Note` : `${ico("pill")} ${escapeHtml(s.drugName || "บันทึก DRP")}`}${s.serviceDate ? ` <span class="font-normal text-slate-500">• ${escapeHtml(formatServiceDate(s.serviceDate))} • ${escapeHtml(s.pharmacistName || "-")}</span>` : ""}</p><details class="mt-1">`);
  }).join("")}</ol></details>`;
  box.hidden = false;
  list.forEach((a, i) => {
    const li = box.querySelectorAll(".audit-list > .audit-item")[i];
    const latest = list.findIndex((x) => x.targetId === a.targetId) === i;
    if (a.restored) { li.insertAdjacentHTML("beforeend", `<p class="th-restored">${ico("check")} กู้คืนแล้ว</p>`); return; }
    if (!latest || !a.snapshot || !canRestore(a.owner)) return;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-soft btn-sm th-restore";
    b.innerHTML = `${ico("undo")} กู้คืนรายการนี้`;
    b.addEventListener("click", async () => {
      setButtonLoading(b, true, "กำลังกู้คืน…");
      if (await runRestore(a.col, a.targetId, a.snapshot, a.owner)) { const p = document.createElement("p"); p.className = "th-restored"; p.tabIndex = -1; p.innerHTML = `${ico("check")} กู้คืนแล้ว`; b.replaceWith(p); p.focus(); }
      else setButtonLoading(b, false);
    });
    li.appendChild(b);
  });
}
async function runRestore(col, id, snapshot, owner) {
  try {
    const res = await restoreDeleted(col, id, snapshot, owner);
    toast(res.status === "local" ? "กู้คืนในเครื่องแล้ว (รอซิงค์)" : "กู้คืนรายการแล้ว", res.status === "local" ? "warn" : "success");
    return true;
  } catch (err) {
    toast(mapFirebaseError(err, "กู้คืนไม่สำเร็จ"), err?.code === "already-restored" ? "info" : "error");
    return err?.code === "already-restored";
  }
}
/** แจ้งหลังลบ พร้อมปุ่มเลิกทำ (เฉพาะผู้ที่กู้คืนได้ และเมื่อการลบถึงระบบแล้ว) */
export function toastDeleted(res, rec, col) {
  const name = col === "soap" ? "ลบ SOAP Note แล้ว" : "ลบรายการแล้ว";
  if (res.status === "local") { toast("ลบในเครื่องแล้ว (รอซิงค์)", "warn"); return; }
  const owner = { uid: rec.recordedByUid, email: rec.recordedByEmail, at: rec._createdMs };
  toast(name, "success", canRestore(owner) ? { duration: 10000, action: { label: "เลิกทำ", run: () => runRestore(col, rec.id, rec, owner) } } : {});
}
/** ข้อความท้ายหน้าต่างยืนยันการลบ */
export const deleteHint = (rec) => (canRestore({ uid: rec.recordedByUid }) ? "กู้คืนได้ภายหลังจากประวัติของ AN นี้" : "ถ้าลบผิด ต้องให้เจ้าของรายการหรือ Admin กู้คืน");
