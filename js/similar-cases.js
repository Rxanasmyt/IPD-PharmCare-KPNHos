/* =====================================================================
 * js/similar-cases.js — เคสคล้ายกันจากบันทึกของทีม (ยาเดียวกัน + DRP เดียวกัน)
 *   ฟังก์ชันล้วน (ไม่แตะ DOM) — ใช้ข้อมูลที่โหลดอยู่ในแอปแล้ว (state.logs) ไม่ส่งข้อมูลออกนอกระบบ
 *   เคสที่แพทย์ยอมรับ/ผู้ป่วยดีขึ้นจะถูกจัดอันดับก่อน
 * ===================================================================== */
import { DRP_CATEGORIES } from "./constants.js";

const KEY_OF = Object.fromEntries(DRP_CATEGORIES.map((d) => [d.value, d.key]));
const OUTCOME_SCORE = { Accepted: 3, Modified: 2, Pending: 0, Rejected: -1 };
const CLIN_SCORE = { Improved: 2, Unchanged: 0, Worsened: -1, Unknown: 0 };
const baseOf = (n) => String(n ?? "").trim().toLowerCase().split(/[\s(]/)[0];

/**
 * DRP ที่ทีมเคยพบกับยานี้ (นับจำนวนเคส)
 * @param {object[]} logs
 * @param {string} drug
 * @param {(a: string, b: string) => boolean} [match]
 * @returns {{key: string, value: string, n: number}[]}
 */
export function drugProblemStats(logs, drug, match) {
  const b = baseOf(drug);
  if (!b) return [];
  const same = match ? (x) => match(x, drug) : (x) => baseOf(x) === b;
  const count = new Map();
  for (const l of Array.isArray(logs) ? logs : []) {
    if (!l || !same(l.drugName)) continue;
    for (const v of Array.isArray(l.drpCategories) ? l.drpCategories : []) if (KEY_OF[v]) count.set(v, (count.get(v) ?? 0) + 1);
  }
  return [...count].map(([value, n]) => ({ key: KEY_OF[value], value, n })).sort((x, y) => y.n - x.n);
}

/**
 * เคสคล้ายกัน: ยาเดียวกัน + DRP เดียวกัน (ไม่รวมเคสที่กำลังแก้ไข)
 * @param {object[]} logs
 * @param {{drug: string, drp: string, excludeId?: string, match?: Function}} q drp = ค่า DRP (value)
 * @returns {object[]} บันทึกเรียงตามคะแนน (การตอบรับ ผลทางคลินิก ความครบถ้วน ความใหม่)
 */
export function similarCases(logs, { drug, drp, excludeId = "", match } = {}, limit = 3) {
  const b = baseOf(drug);
  if (!b || !drp) return [];
  const same = match ? (x) => match(x, drug) : (x) => baseOf(x) === b;
  const scored = [];
  for (const l of Array.isArray(logs) ? logs : []) {
    if (!l || l.id === excludeId || l._pending || !same(l.drugName) || !(Array.isArray(l.drpCategories) && l.drpCategories.includes(drp))) continue;
    if (!Array.isArray(l.interventions) || !l.interventions.length) continue;
    const det = l.drpDetails?.[KEY_OF[drp]] ?? {};
    const filled = Object.values(det).filter((v) => (Array.isArray(v) ? v.length : String(v ?? "").trim())).length;
    const score = (OUTCOME_SCORE[l.outcomeStatus] ?? 0) * 3 + (CLIN_SCORE[l.clinicalOutcome] ?? 0) * 2 + Math.min(filled, 4) + (l.clinicalNote ? 1 : 0) + (l._createdMs ?? 0) / 1e13;
    scored.push({ l, score });
  }
  // เคสที่ซ้ำแบบเดียวกัน (การจัดการชุดเดียวกัน) แสดงครั้งเดียว
  const seen = new Set();
  return scored.sort((x, y) => y.score - x.score).map((x) => x.l).filter((l) => {
    const sig = [...(l.interventions ?? [])].sort().join("|");
    if (seen.has(sig)) return false;
    seen.add(sig);
    return true;
  }).slice(0, limit);
}
