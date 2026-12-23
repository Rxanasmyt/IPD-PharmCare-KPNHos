// ถ่ายภาพประกอบคู่มือจากแอปจริง (ข้อมูลตัวอย่าง Demo เท่านั้น) แล้วใส่กรอบ + หมายเลขชี้จุดลงใน manual.html
//   node scripts/manual-shots.mjs              → ถ่ายใหม่ทุกภาพ
//   node scripts/manual-shots.mjs log-drug soap → ถ่ายเฉพาะภาพที่ระบุ
//   node scripts/manual-shots.mjs --text       → ไม่ถ่าย แก้เฉพาะคำอธิบายจากไฟล์ manual-figures.mjs
// รายการภาพ ขั้นตอนเตรียมหน้าจอ และคำอธิบาย อยู่ที่ scripts/manual-figures.mjs
// ผลลัพธ์: icons/manual/<รหัสภาพ>.webp + icons/manual/figures.json (ตำแหน่งกรอบ) + บล็อก <!-- fig:… --> ใน manual.html
import { createServer } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { FIGURES } from "./manual-figures.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "icons/manual"), META = join(OUT, "figures.json"), MANUAL = join(ROOT, "manual.html");
const args = process.argv.slice(2), textOnly = args.includes("--text"), only = args.filter((a) => !a.startsWith("--"));
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const plain = (s) => String(s).replace(/<[^>]+>/g, "");

const readJson = async (f) => { try { return JSON.parse(await readFile(f, "utf8")); } catch { return {}; } };
const meta = await readJson(META);

if (!textOnly) await shootAll(FIGURES.filter((f) => !only.length || only.includes(f.id)));
await inject();

async function shootAll(list) {
  await mkdir(OUT, { recursive: true });
  const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
    try {
      const body = await readFile(join(ROOT, path.endsWith("/") ? `${path}index.html` : path));
      res.writeHead(200, { "content-type": TYPES[extname(path)] ?? (path.endsWith("/") ? "text/html" : "application/octet-stream") }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://localhost:${server.address().port}`;
  const { chromium } = createRequire(import.meta.url)("playwright");
  const browser = await chromium.launch({ env: { ...process.env, LANG: "th_TH.UTF-8", LANGUAGE: "th", LC_ALL: "th_TH.UTF-8" } }); /* ช่องวันที่แสดงแบบ วัน/เดือน/ปี */;
  const tool = await browser.newPage(); // แปลง PNG → WebP ด้วย canvas ของเบราว์เซอร์ (ไม่ต้องติดตั้งโปรแกรมเพิ่ม)
  const queue = list.slice(), problems = [];
  await Promise.all([1, 2, 3].map(async () => { for (let f = queue.shift(); f; f = queue.shift()) try { await shoot(f); } catch (e) { problems.push(`${f.id}: ${e.message.split("\n")[0].slice(0, 200)}`); } }));
  await browser.close();
  server.close();
  await writeFile(META, `${JSON.stringify(Object.fromEntries(FIGURES.filter((f) => meta[f.id]).map((f) => [f.id, meta[f.id]])), null, 1)}\n`);
  console.log(`ถ่ายแล้ว ${list.length - problems.length}/${list.length} ภาพ`);
  if (problems.length) { console.log(problems.map((x) => `  ✗ ${x}`).join("\n")); process.exitCode = 1; }

  async function shoot(f) {
    const W = f.W ?? 390, phone = W < 640;
    const ctx = await browser.newContext({ serviceWorkers: "block", locale: "th-TH", timezoneId: "Asia/Bangkok", viewport: { width: W, height: f.H ?? 844 }, deviceScaleFactor: phone ? 2 : 1.5, hasTouch: phone, isMobile: phone, reducedMotion: "reduce", colorScheme: f.dark ? "dark" : "light" });
    try {
      await ctx.addInitScript(() => { try { Object.defineProperty(Notification, "permission", { get: () => "default" }); } catch { /* ไม่มี Notification */ } });
      const p = await ctx.newPage();
      p.setDefaultTimeout(8000);
      // หน้าเข้าสู่ระบบต้องโหลด Firebase SDK — เครื่องที่ออกเน็ตไม่ได้ ระบุโฟลเดอร์ SDK ด้วย FB_DIST
      if (process.env.FB_DIST) await ctx.route("https://www.gstatic.com/firebasejs/**", async (r) => r.fulfill({ status: 200, contentType: "application/javascript", body: await readFile(join(process.env.FB_DIST, r.request().url().split("/").pop())) }));
      const wait = (n) => p.waitForTimeout(n);
      if (f.login) { await p.goto(`${base}/`); await p.waitForSelector("#loginForm", { state: "visible" }); await wait(900); }
      else {
        await p.goto(`${base}/?demo`);
        await wait(700);
        if (await p.isVisible("#loginDemoBtn")) await p.click("#loginDemoBtn");
        await p.waitForSelector("#tabbtn-log", { state: "visible" });
        await wait(500);
      }
      // ซ่อนสิ่งที่ผู้ใช้จริงไม่เห็น (แถบ/ปุ่ม Demo) และข้อความแจ้งที่บังภาพ · ภาพเฉพาะส่วนไม่ต้องมีเมนูลอย
      await p.addStyleTag({ content: `#demoBanner, #demoToggle, #demoBadge, #toastContainer, #toTop, .to-top { display: none !important; } ${f.chrome ? "" : "#tabNav, .action-bar, #qlCtxBar, #appHeader { visibility: hidden !important; }"} ${f.css ?? ""}` });
      const u = helpers(p, wait);
      await f.run?.(p, u);
      await p.evaluate(() => { document.activeElement?.blur?.(); });
      if (f.focus) await p.focus(f.focus);
      // กรอบของชิ้นแรกที่มองเห็นของแต่ละตัวเลือก (หลายตัวเลือก = กรอบรวม)
      const boxOf = (sels, pad) => p.evaluate(([list, k]) => {
        const rs = list.map((s) => [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect()).find((r) => r.width && r.height)).filter(Boolean);
        if (!rs.length) return null;
        const x = Math.max(0, Math.min(...rs.map((r) => r.left)) - k), y = Math.min(...rs.map((r) => r.top)) - k;
        return { x, y, w: Math.min(innerWidth, Math.max(...rs.map((r) => r.right)) + k) - x, h: Math.max(...rs.map((r) => r.bottom)) + k - y };
      }, [sels, pad]);
      let clip;
      if (f.clip) {
        const sels = [f.clip].flat(), pad = f.pad ?? 8;
        let b = await boxOf(sels, pad);
        if (!b) throw new Error(`ไม่พบส่วนที่จะถ่าย ${sels}`);
        if (b.h + 40 > (f.H ?? 844)) { await p.setViewportSize({ width: W, height: Math.min(3000, Math.ceil(b.h + 260)) }); await wait(500); }
        await p.evaluate(([s, k]) => { if (!document.querySelector(".modal-root, #reportView")) { const r = document.querySelector(s).getBoundingClientRect(); scrollTo(0, Math.max(0, r.top + scrollY - k - 100)); } }, [sels[0], pad]);
        await wait(350);
        b = await boxOf(sels, pad);
        const vh = p.viewportSize().height, y = Math.max(0, b.y);
        clip = { x: b.x, y, width: b.w, height: Math.min(f.maxH ?? 1e4, b.y + b.h - y, vh - y) };
      } else clip = { x: 0, y: 0, width: W, height: p.viewportSize().height };
      const marks = [];
      for (const [i, [sel]] of f.marks.entries()) {
        const r = await boxOf([sel].flat(), 0);
        const x0 = r && Math.max(r.x, clip.x), y0 = r && Math.max(r.y, clip.y), x1 = r && Math.min(r.x + r.w, clip.x + clip.width), y1 = r && Math.min(r.y + r.h, clip.y + clip.height);
        if (!r || x1 - x0 < 4 || y1 - y0 < 4) { problems.push(`${f.id}: จุดที่ ${i + 1} ไม่อยู่ในภาพ (${sel})`); marks.push(null); continue; }
        const pc = (v, of) => Math.round((v / of) * 1e4) / 100;
        marks.push([pc(x0 - clip.x, clip.width), pc(y0 - clip.y, clip.height), pc(x1 - x0, clip.width), pc(y1 - y0, clip.height)]);
      }
      const png = await p.screenshot({ clip });
      const webp = await tool.evaluate(async (b64) => {
        const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
        const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; c.getContext("2d").drawImage(img, 0, 0);
        return c.toDataURL("image/webp", 0.8).split(",")[1];
      }, png.toString("base64"));
      await writeFile(join(OUT, `${f.id}.webp`), Buffer.from(webp, "base64"));
      meta[f.id] = { w: Math.round(clip.width), h: Math.round(clip.height), marks };
    } finally { await ctx.close(); }
  }
}

/** ขั้นตอนที่ใช้ซ้ำในหลายภาพ */
function helpers(p, wait) {
  const u = {
    wait,
    tab: async (t) => { await p.evaluate((x) => document.getElementById(`tabbtn-${x}`).click(), t); await wait(t === "dashboard" ? 1300 : 700); },
    work: async (k) => { await p.click(`[data-work="${k}"]`); await wait(350); },
    fill: async (sel, v) => { await p.fill(sel, v); await wait(120); },
    an: async (v) => { await p.fill("#lf1-an", v); await wait(600); },
    drug: async (v) => { await p.fill("#lf1-drug", v); await p.keyboard.press("Tab"); await wait(600); },
    /** กดชิป/ปุ่มจากข้อความที่ปรากฏ */
    tap: async (sel, text) => { await p.evaluate(([s, t]) => { const e = [...document.querySelectorAll(s)].find((x) => !t || x.textContent.includes(t)); if (!e) throw new Error(`ไม่พบ ${s} ${t}`); e.click(); }, [sel, text ?? ""]); await wait(450); },
    ok: async () => { if (await p.isVisible('.modal-root [data-act="ok"]')) { await p.click('.modal-root [data-act="ok"]'); await wait(500); } },
  };
  return u;
}

/** ใส่/แทนที่บล็อกภาพในคู่มือ แล้วเรียงเลขภาพใหม่ตามลำดับที่ปรากฏ */
async function inject() {
  let html = await readFile(MANUAL, "utf8");
  html = html.replace(/\n[ \t]*<!-- fig:[\w-]+ -->[\s\S]*?<!-- \/fig -->/g, "");
  const seen = new Map(); // ภาพหลายใบในหัวข้อเดียวกัน → ต่อท้ายใบก่อนหน้า
  for (const f of FIGURES) {
    const m = meta[f.id];
    if (!m) { console.log(`  ! ยังไม่มีภาพ ${f.id}`); continue; }
    // ภาพสูงมากย่อในหน้าให้สูงราว 700px (แตะเพื่อขยายเท่าจริง)
    const wide = m.w > 640, show = wide ? m.w : Math.round(Math.max(220, Math.min(m.w, (700 * m.w) / m.h)));
    const block = `\n        <!-- fig:${f.id} -->\n        <figure class="fig${wide ? " fig-w" : ""}" id="fig-${f.id}" style="--fw:${show}px">\n          <button type="button" class="fig-shot" aria-label="ขยายภาพ: ${esc(plain(f.title))}"><img src="./icons/manual/${f.id}.webp" width="${m.w}" height="${m.h}" alt="ภาพหน้าจอ: ${esc(plain(f.title))}" loading="lazy" decoding="async" />${m.marks.map((r, i) => (r ? `<i style="left:${r[0]}%;top:${r[1]}%;width:${r[2]}%;height:${r[3]}%"><b>${i + 1}</b></i>` : "")).join("")}</button>\n          <figcaption>\n            <p class="fig-t"><span class="fig-no"></span> ${f.title}</p>\n            <ol class="fig-l">${f.marks.map(([, t]) => `<li>${t}</li>`).join("")}</ol>${f.note ? `\n            <p class="fig-n">${f.note}</p>` : ""}\n          </figcaption>\n        </figure>\n        <!-- /fig -->`;
    const at = seen.get(f.at) ?? anchor(html, f.at);
    if (at < 0) throw new Error(`ไม่พบตำแหน่ง ${f.at} ในคู่มือ`);
    html = html.slice(0, at) + block + html.slice(at);
    for (const [k, v] of seen) if (v >= at) seen.set(k, v + block.length);
    seen.set(f.at, at + block.length);
  }
  let n = 0;
  html = html.replace(/<span class="fig-no">[^<]*<\/span>/g, () => `<span class="fig-no">ภาพที่ ${++n}</span>`);
  await writeFile(MANUAL, html);
  console.log(`ใส่ภาพในคู่มือ ${(html.match(/<!-- fig:/g) ?? []).length} ภาพ`);
}
/** หลังหัวข้อย่อย <h3 id> หรือหลังย่อหน้านำของ <section id> */
function anchor(html, id) {
  const h = html.search(new RegExp(`<h3 id="${id}"`));
  if (h >= 0) return html.indexOf("</h3>", h) + 5;
  const s = html.search(new RegExp(`<section class="m-sec" id="${id}"`));
  if (s < 0) return -1;
  const h2 = html.indexOf("</h2>", s) + 5, lead = html.slice(h2).match(/^\s*<p class="lead">[\s\S]*?<\/p>/);
  return h2 + (lead?.[0].length ?? 0);
}
