/* =====================================================================
 * audit-view.js — หน้าต่าง "ประวัติการแก้ไข" ของบันทึก DRP / SOAP Note
 * ===================================================================== */
import { openModal, toast } from "./ui.js";
import { escapeHtml, mapFirebaseError, formatTechCheckLines, formatDrpDetailLines } from "./utils.js";
import { fetchAudit } from "./data-service.js";

const ACTION_LABEL = {
  create: { text: "สร้างรายการ", icon: "🆕", cls: "bg-emerald-50 text-emerald-700" },
  update: { text: "แก้ไข", icon: "✏️", cls: "bg-sky-50 text-sky-700" },
  resolve: { text: "อัปเดตผล Pending", icon: "✅", cls: "bg-violet-50 text-violet-700" },
  delete: { text: "ลบรายการ", icon: "🗑️", cls: "bg-rose-50 text-rose-700" },
};
const FIELD_LABEL = {
  serviceDate: "วันที่ให้บริการ", an: "AN", ward: "หอผู้ป่วย", pharmacistName: "เภสัชกร",
  detectionSource: "แหล่งที่พบ", drugName: "ยา", riskTags: "กลุ่มยาเสี่ยง", drpCategories: "ประเภท DRP",
  interventions: "Intervention", clinicalValues: "ค่าทางคลินิก", clinicalNote: "บันทึกทางคลินิก",
  drpDetails: "รายละเอียด DRP", techChecks: "ประเมินเทคนิคการใช้ยา", outcomeStatus: "ผลลัพธ์", severityLevel: "ระดับความรุนแรง", isHighlight: "เคสเด่น",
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
const clip = (s, n = 400) => (s.length > n ? `${s.slice(0, n)}…` : s);
const fmtTime = (ms) => (ms ? new Date(ms).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }) : "กำลังบันทึก…");

function entryHtml(a) {
  const meta = ACTION_LABEL[a.action] ?? { text: a.action, icon: "•", cls: "bg-slate-100 text-slate-700" };
  const changes = Object.entries(a.changes ?? {});
  const rows = changes.map(([k, c]) => `
    <li class="text-xs leading-relaxed"><span class="font-semibold text-slate-700">${escapeHtml(FIELD_LABEL[k] ?? k)}:</span>
      <span class="text-rose-700 line-through decoration-rose-300">${escapeHtml(clip(fmtVal(c?.from, k)))}</span>
      <span class="text-slate-400">→</span>
      <span class="text-emerald-700">${escapeHtml(clip(fmtVal(c?.to, k)))}</span></li>`).join("");
  const snap = a.action === "delete" && a.snapshot && Object.keys(a.snapshot).length
    ? `<details class="mt-1"><summary class="text-xs text-slate-500 cursor-pointer">ข้อมูลก่อนลบ</summary>
        <ul class="mt-1 space-y-0.5">${Object.entries(a.snapshot).map(([k, v]) => `<li class="text-xs"><span class="font-semibold">${escapeHtml(FIELD_LABEL[k] ?? k)}:</span> ${escapeHtml(clip(fmtVal(v, k)))}</li>`).join("")}</ul></details>`
    : "";
  return `<li class="audit-item">
    <div class="flex flex-wrap items-center gap-2">
      <span class="badge ${meta.cls}">${meta.icon} ${escapeHtml(meta.text)}</span>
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
      ? `<ol class="audit-list">${list.map(entryHtml).join("")}</ol>`
      : `<p class="text-sm text-slate-500">ยังไม่มีประวัติการแก้ไข (ระบบเริ่มเก็บประวัติตั้งแต่เวอร์ชันนี้เป็นต้นไป)</p>`;
  } catch (err) {
    if (m.closed) return;
    m.body.innerHTML = `<p class="text-sm text-rose-700">${escapeHtml(mapFirebaseError(err, "โหลดประวัติไม่สำเร็จ"))}</p>
      <p class="text-xs text-slate-500 mt-1">ถ้าเพิ่งอัปเดตแอป ผู้ดูแลต้อง Publish firestore.rules ฉบับล่าสุดก่อน</p>`;
    toast("โหลดประวัติการแก้ไขไม่สำเร็จ", "error");
  }
}
