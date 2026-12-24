/* =====================================================================
 * js/firebase.js — การเชื่อมต่อ Firebase (App / Auth / Firestore)
 *
 * ⚠️ ขั้นตอนสำคัญ: นำค่าจาก Firebase Console มาใส่ใน firebaseConfig ด้านล่าง
 *   Firebase Console → Project settings (⚙️) → General → Your apps → Web app → SDK setup and configuration → Config
 *   ถ้ายังเป็นค่า "YOUR_..." ระบบจะถือว่า "ยังไม่ได้ตั้งค่า" และเปิดใช้ได้เฉพาะ Demo Mode
 *
 * โหลด Firebase Modular SDK v10 แบบ dynamic import จาก gstatic CDN
 *  - ถ้าโหลด SDK ไม่ได้ (เช่น ออฟไลน์ครั้งแรก) แอปจะไม่ค้าง และยังเข้า Demo Mode ได้
 *  - Service Worker (sw.js) จะ cache ไฟล์ SDK ไว้หลังโหลดสำเร็จครั้งแรก
 * ===================================================================== */

// 🔧 ใส่ค่าคอนฟิกของโปรเจกต์ Firebase ของโรงพยาบาลที่นี่ (ค่าเหล่านี้ไม่ใช่ความลับ — ความปลอดภัยอยู่ที่ Security Rules)
export const firebaseConfig = {
  apiKey: "AIzaSyAdl3nvghpMB2YztFIs8jt7-hb1hxmXeAE",
  authDomain: "kpn-ipd-pharmcare.firebaseapp.com",
  projectId: "kpn-ipd-pharmcare",
  storageBucket: "kpn-ipd-pharmcare.firebasestorage.app",
  messagingSenderId: "805383104407",
  appId: "1:805383104407:web:2987127e7deeb8f6f946d2",
  measurementId: "G-8HMR7Q670Z",
};

// เวอร์ชัน SDK (ต้องตรงกับ URL ที่ sw.js อนุญาตให้ cache)
export const FIREBASE_SDK_VERSION = "10.14.1";
const SDK_BASE = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;

/**
 * ใช้ Firebase Emulator (สำหรับนักพัฒนา/ทดสอบ Security Rules ในเครื่อง)
 * เปิดเฉพาะเมื่อรันบน localhost และเปิด URL ด้วย ?emulator=1 เท่านั้น — ไม่มีผลกับการใช้งานจริง
 */
export const USE_EMULATOR = (() => {
  try {
    return ["localhost", "127.0.0.1"].includes(location.hostname) && new URLSearchParams(location.search).get("emulator") === "1";
  } catch { return false; }
})();

/** ตรวจว่า firebaseConfig ยังเป็นค่าตัวอย่าง (placeholder) อยู่หรือไม่ */
export function isFirebaseConfigured(config = firebaseConfig) {
  if (!config || typeof config !== "object") return false;
  const required = ["apiKey", "authDomain", "projectId", "appId"];
  return required.every((k) => {
    const v = String(config[k] ?? "").trim();
    return v !== "" && !/^YOUR_|YOUR_PROJECT_ID|^<|REPLACE|xxx/i.test(v);
  });
}

/**
 * fb — ตัวกลางเก็บ instance และฟังก์ชันของ SDK หลังโหลดเสร็จ
 *  fb.A = โมดูล firebase/auth, fb.F = โมดูล firebase/firestore
 */
export const fb = {
  ready: false,
  error: null,
  app: null,
  auth: null,
  db: null,
  A: null,
  F: null,
  cacheMode: "none", // "persistent" | "memory" | "none"
};

let initPromise = null;

/** โหลด SDK + initialize (เรียกซ้ำได้ — คืน promise เดิม) */
export function initFirebase() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    if (!isFirebaseConfigured()) {
      fb.error = new Error("firebase-not-configured");
      return fb;
    }
    try {
      const [appMod, authMod, fsMod] = await Promise.all([
        import(`${SDK_BASE}/firebase-app.js`),
        import(`${SDK_BASE}/firebase-auth.js`),
        import(`${SDK_BASE}/firebase-firestore.js`),
      ]);
      fb.A = authMod;
      fb.F = fsMod;
      fb.app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(firebaseConfig);
      fb.auth = authMod.getAuth(fb.app);
      try { fb.auth.languageCode = "th"; } catch { /* ไม่สำคัญ */ }
      if (USE_EMULATOR) authMod.connectAuthEmulator(fb.auth, "http://127.0.0.1:9099", { disableWarnings: true });

      // Firestore + persistent local cache (รองรับหลายแท็บ) → fallback เป็น getFirestore(app)
      // เบราว์เซอร์ห้ามเขียน localStorage → cache แบบหลายแท็บจะทำให้ Firestore ล้มทั้งตัว จึงใช้หน่วยความจำแทน
      try {
        localStorage.setItem("wardrx.probe", "1"); localStorage.removeItem("wardrx.probe");
        fb.db = fsMod.initializeFirestore(fb.app, {
          localCache: fsMod.persistentLocalCache({ tabManager: fsMod.persistentMultipleTabManager() }),
        });
        fb.cacheMode = "persistent";
      } catch (err) {
        console.warn("[firebase] persistentLocalCache ใช้ไม่ได้ → ใช้ getFirestore(app) แทน", err);
        fb.db = fsMod.getFirestore(fb.app);
        fb.cacheMode = "memory";
      }
      if (USE_EMULATOR) fsMod.connectFirestoreEmulator(fb.db, "127.0.0.1", 8080);
      fb.ready = true;
    } catch (err) {
      console.error("[firebase] โหลด/เริ่มต้น SDK ไม่สำเร็จ", err);
      fb.error = err;
      fb.ready = false;
    }
    return fb;
  })();
  return initPromise;
}

/**
 * แปลงค่าเวลาจาก Firestore ให้เป็น Date อย่างปลอดภัย
 *  - null (serverTimestamp ที่ยังรอเขียน) → null
 *  - Firestore Timestamp (มี toDate()) / {seconds, nanoseconds} / Date / string / number
 */
export function toDateSafe(value) {
  if (value === null || value === undefined || value === "") return null;
  try {
    if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
    if (typeof value?.toDate === "function") {
      const d = value.toDate();
      return d instanceof Date && !isNaN(d.getTime()) ? d : null;
    }
    if (typeof value === "object" && typeof value.seconds === "number") {
      return new Date(value.seconds * 1000 + Math.floor((value.nanoseconds ?? 0) / 1e6));
    }
    if (typeof value === "number") {
      const d = new Date(value);
      return isNaN(d.getTime()) ? null : d;
    }
    if (typeof value === "string") {
      // "YYYY-MM-DD" → ตีความเป็นวันที่ตามเวลาท้องถิ่น (ไม่ใช่ UTC)
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
      const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(value);
      return isNaN(d.getTime()) ? null : d;
    }
  } catch { /* ignore */ }
  return null;
}

/**
 * แสดงผลวันเวลาแบบไทย (พ.ศ.) — คืน fallback เมื่อยังไม่มีค่า (เช่น รอซิงค์)
 * @param {*} value
 * @param {{withTime?: boolean, fallback?: string, short?: boolean}} [opts]
 */
export function formatFirestoreDate(value, opts = {}) {
  const { withTime = true, fallback = "รอเวลาจากเซิร์ฟเวอร์", short = true } = opts;
  const d = toDateSafe(value);
  if (!d) return fallback;
  try {
    return d.toLocaleString("th-TH", {
      year: short ? "2-digit" : "numeric",
      month: "short",
      day: "numeric",
      ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    });
  } catch {
    return d.toISOString();
  }
}
