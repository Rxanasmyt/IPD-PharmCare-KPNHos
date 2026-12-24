/* =====================================================================
 * sw.js — Service Worker ของ IPD PharmCare Log
 *  - Precache app shell ด้วย relative path (ใช้ได้ทั้ง root และ subdirectory เช่น GitHub Pages)
 *  - CACHE_VERSION ถูกประทับอัตโนมัติตอน deploy (scripts/stamp-version.sh) → cache เก่าถูกลบตอน activate
 *  - ไม่แตะ request ที่ไม่ใช่ GET และไม่แตะ Firebase Auth / Firestore / googleapis
 *    (ข้อมูลออฟไลน์ของ Firestore ใช้ IndexedDB cache ของ SDK เอง)
 * ===================================================================== */
const CACHE_VERSION = "ipd-pharmcare-v1.0.0";
// ฉบับที่ deploy แล้ว: ไฟล์แอปมาจากชุดที่ติดตั้งพร้อมกันเท่านั้น (ไม่ให้หน้าใหม่ทำงานกับสคริปต์เก่า) — ตอนพัฒนาใช้ไฟล์ล่าสุดเสมอ
const VERSION = CACHE_VERSION.replace("ipd-pharmcare-v", "");
const PINNED = VERSION !== "1.0.0";
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const APP_SHELL = [
  "./",
  "./index.html",
  "./manual.html",
  "./manifest.webmanifest",
  "./styles.css",
  "./css/tailwind.css",
  "./css/dark.css",
  "./css/print-form.css",
  "./icons/kpn-logo.png",
  "./vendor/chart.umd.min.js",
  "./js/app.js",
  "./js/firebase.js",
  "./js/constants.js",
  "./js/utils.js",
  "./js/state.js",
  "./js/icons.js",
  "./js/icon-sprite.js",
  "./js/ui.js",
  "./js/data-service.js",
  "./js/auth-rbac.js",
  "./js/quick-log.js",
  "./js/prefs.js",
  "./js/outbox.js",
  "./js/formulary.js",
  "./js/smart-entry.js",
  "./js/soap-read.js",
  "./js/soap-autofill.js",
  "./js/adr-assess.js",
  "./js/adr-knowledge.js",
  "./js/adr-form.js",
  "./js/print-form.js",
  "./js/roles.js",
  "./js/soap-draft.js",
  "./js/work-mode.js",
  "./js/ddi.js",
  "./js/renal-dose.js",
  "./js/consistency.js",
  "./js/clinical-parse.js",
  "./js/lab-pad.js",
  "./js/detail-prefill.js",
  "./js/lab-trend.js",
  "./js/drug-knowledge.js",
  "./js/clinical-rules.js",
  "./js/similar-cases.js",
  "./js/ui-motion.js",
  "./js/theme.js",
  "./js/soap-check.js",
  "./js/voice.js",
  "./js/report.js",
  "./js/notify.js",
  "./js/history-handover.js",
  "./js/soap-notes.js",
  "./js/today.js",
  "./js/quick-find.js",
  "./js/audit-view.js",
  "./js/idle-logout.js",
  "./js/dashboard.js",
  "./js/settings-admin.js",
  "./icons/favicon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
];

// CDN ที่อนุญาตให้ cache (ไฟล์ versioned / ฟอนต์) — ห้ามใส่ googleapis ของ Auth/Firestore
const CDN_RULES = [
  { test: (u) => u.hostname === "www.gstatic.com" && u.pathname.startsWith("/firebasejs/"), strategy: "cache-first" },
  { test: (u) => u.hostname === "fonts.googleapis.com", strategy: "stale-while-revalidate" },
  { test: (u) => u.hostname === "fonts.gstatic.com", strategy: "cache-first" },
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      // cache: "reload" → ข้าม HTTP cache ให้ได้ไฟล์ใหม่จริงตอนติดตั้งเวอร์ชันใหม่
      Promise.all(APP_SHELL.map((url) =>
        // ?v= → เซิร์ฟเวอร์กลางทางของโฮสต์ (CDN) ไม่ส่งไฟล์รุ่นก่อนที่จำไว้มาปนในชุดใหม่
        fetch(new Request(PINNED ? `${url}?v=${VERSION}` : url, { cache: "reload" }))
          .then(async (res) => {
            if (!res.ok) throw new Error(`${url} → ${res.status}`);
            if (PINNED && url.endsWith("/settings-admin.js") && !(await res.clone().text()).includes(`"${VERSION}"`)) throw new Error("ไฟล์ยังไม่ใช่รุ่นนี้"); // ติดตั้งใหม่รอบหน้า
            return cache.put(url, res);
          })
      ))
    )
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("ipd-pharmcare-") && !k.startsWith(CACHE_VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

// แตะการแจ้งเตือนเคสค้างติดตาม → เปิด/โฟกัสแอปที่แท็บ "งานวันนี้"
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "./#today", self.registration.scope).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(self.registration.scope)) { await c.focus(); try { await c.navigate(url); } catch { /* ignore */ } return; }
    }
    await self.clients.openWindow(url);
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;                 // ไม่ยุ่งกับ POST/PUT/DELETE
  const url = new URL(req.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  if (url.origin === self.location.origin) {
    if (url.pathname.includes("/__/")) return;      // Firebase Hosting reserved (auth handler, init.js)
    if (req.mode === "navigate") {
      event.respondWith(networkFirstNavigation(req));
      return;
    }
    event.respondWith(staleWhileRevalidate(req, SHELL_CACHE));
    return;
  }
  const rule = CDN_RULES.find((r) => r.test(url));
  if (!rule) return;                                // googleapis (Auth/Firestore) และอื่น ๆ → ปล่อยผ่าน
  event.respondWith(rule.strategy === "cache-first" ? cacheFirst(req) : staleWhileRevalidate(req, RUNTIME_CACHE));
});

async function networkFirstNavigation(req) {
  // หน้าคู่มือเก็บแยกจากหน้าแอป (ไม่ให้ทับ index.html ใน cache)
  const page = new URL(req.url).pathname.endsWith("/manual.html") ? "./manual.html" : "./index.html";
  if (PINNED) {
    const own = await (await caches.open(SHELL_CACHE)).match(page);
    if (own) return own; // รุ่นใหม่มาทาง “มีเวอร์ชันใหม่ → อัปเดตเลย” ซึ่งเปลี่ยนทั้งชุดพร้อมกัน
  }
  try {
    const res = await fetch(req);
    if (res.ok) {
      const cache = await caches.open(SHELL_CACHE);
      cache.put(page, res.clone());
    }
    return res;
  } catch {
    const cache = await caches.open(SHELL_CACHE);
    return (await cache.match(page)) || (await cache.match("./index.html")) || (await cache.match("./")) || Response.error();
  }
}

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req, { ignoreSearch: cacheName === SHELL_CACHE });
  if (cached && PINNED && cacheName === SHELL_CACHE && !req.url.includes(".json")) return cached;
  const network = fetch(req)
    .then((res) => {
      if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone());
      return res;
    })
    .catch(() => null);
  if (cached) {
    network.catch(() => {});
    return cached;
  }
  const res = await network;
  return res || Response.error();
}

async function cacheFirst(req) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(req);
  if (cached) return cached;
  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone());
    return res;
  } catch {
    return Response.error();
  }
}
