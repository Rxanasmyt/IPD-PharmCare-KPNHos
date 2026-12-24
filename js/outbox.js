/* =====================================================================
 * js/outbox.js — สำเนาของรายการที่บันทึกในเครื่องแล้วแต่เซิร์ฟเวอร์ยังไม่ยืนยัน
 *  - เซิร์ฟเวอร์รับแล้ว → ลบทิ้งทันที · ไม่รับ → เก็บไว้ให้เภสัชกรคัดลอกหรือส่งใหม่เอง
 *    (เดิมฟอร์มถูกล้างไปแล้ว ข้อความที่พิมพ์จึงหายพร้อมข้อความแจ้งเตือน)
 *  - ที่เก็บใช้นโยบายเดียวกับฉบับร่าง: เครื่องส่วนกลางเก็บเฉพาะแท็บนี้
 * ===================================================================== */
import { state, emit, lsGet, lsSet, ssGet, ssSet, LS_KEYS } from "./state.js";
import { arr, shortId } from "./utils.js";

const MAX = 100;
const key = (uid = state.user?.uid) => `wardrx_outbox_v1:${uid ?? "anon"}`;
const inLocal = () => lsGet(LS_KEYS.rememberSession, "0") === "1";

export function outboxList() {
  if (!state.user) return [];
  const read = (get) => { try { return arr(JSON.parse(get(key()) || "[]")); } catch { return []; } };
  const all = new Map([...read(lsGet), ...read(ssGet)].map((x) => [x.k, x]));
  return [...all.values()];
}
function write(list) {
  const text = list.length ? JSON.stringify(list.slice(-MAX)) : null;
  (inLocal() ? lsSet : ssSet)(key(), text);
  (inLocal() ? ssSet : lsSet)(key(), null);
  emit("outbox");
}
export const rejectedList = () => outboxList().filter((x) => x.state === "rejected");

/** entry: { col: "logs"|"soap", act: "create"|"update", id, an, label, data, was } → คืนรหัสของสำเนา */
export function outboxAdd(entry) {
  const k = shortId("ob");
  write([...outboxList(), { ...entry, k, at: Date.now(), state: "wait" }]);
  return k;
}
export function outboxDrop(k) {
  const list = outboxList(), next = list.filter((x) => x.k !== k);
  if (next.length !== list.length) write(next);
}
export function outboxReject(k, reason) {
  write(outboxList().map((x) => (x.k === k ? { ...x, state: "rejected", reason } : x)));
}
export function outboxClear(uid = state.user?.uid) {
  if (!uid) return;
  lsSet(key(uid), null); ssSet(key(uid), null);
}
