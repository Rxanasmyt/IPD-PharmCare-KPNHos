// สร้าง css/dark.css (โหมดมืด) อัตโนมัติจาก css/tailwind.css + styles.css
// ใช้: npm run build:dark — รันใหม่ทุกครั้งที่แก้สีใน styles.css หรือ build:css
//
// หลักการแปลงสี (รักษาเฉดสีเดิม เปลี่ยนเฉพาะความสว่าง):
//  - พื้นหลัง/เส้นขอบสีอ่อน (พื้นขาว การ์ด แถบสีอ่อน) → พื้นเข้ม โทนเดิม
//  - ตัวอักษร/เส้นขอบสีเข้ม → สีอ่อน อ่านได้บนพื้นเข้ม
//  - ปุ่มสีเข้ม-อิ่มตัว (เช่น ปุ่มหลักสีเขียวน้ำทะเล) ตัวอักษรขาว และเงา → คงเดิม
import fs from "node:fs";
import postcss from "postcss";
import valueParser from "postcss-value-parser";

const ROOT = new URL("..", import.meta.url);
const SOURCES = ["css/tailwind.css", "styles.css"];
const OUT = "css/dark.css";

const BG_PROPS = /^(background|background-color|background-image|fill|--tw-gradient-from|--tw-gradient-to|--tw-gradient-stops)$/;
const FG_PROPS = /^(color|caret-color|stroke|outline-color|text-decoration-color|accent-color|-webkit-text-fill-color)$/;
const BORDER_PROPS = /^(border|border-color|border-(top|right|bottom|left)(-color)?|--tw-ring-color|--tw-divide-opacity|outline|border-(block|inline)(-start|-end)?(-color)?)$/;

/* ---------- แปลงสี ---------- */
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hslToRgb(h, s, l) {
  if (!s) return [l, l, l].map((v) => Math.round(v * 255));
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((v) => Math.round(v * 255));
}
/** kind: bg | fg | border → [r,g,b] ใหม่ หรือ null = คงเดิม */
function mapRgb([r, g, b], kind) {
  const [h, s, l] = rgbToHsl(r, g, b);
  // ขาว/เทา (รวมเทาอมฟ้า slate) → โทนน้ำทะเลเข้มชุดเดียวกันทั้งแอป · ห้ามรวมแดง/อำพัน/ฟ้าอ่อน เพราะเป็นสีคำเตือนทางคลินิก
  const neutral = Math.max(r, g, b) - Math.min(r, g, b) < 6 || (h > 0.47 && h < 0.67 && s < 0.45);
  if (kind === "bg") {
    if (l <= 0.6) return null; // ปุ่ม/แถบสีเข้มอิ่มตัว คงเดิม
    if (neutral) return hslToRgb(190 / 360, 0.28, 0.105 + (1 - l) * 0.62);
    return hslToRgb(h, s * 0.55, 0.095 + (1 - l) * 0.62);
  }
  if (kind === "border") {
    if (l > 0.6 && neutral) return hslToRgb(190 / 360, 0.2, 0.2 + (1 - l) * 0.45);
    if (l > 0.6) return hslToRgb(h, s * 0.45, 0.2 + (1 - l) * 0.45);
    return hslToRgb(h, s * 0.9, clamp(1 - l * 0.8, 0.55, 0.9));
  }
  // ตัวอักษร: สีเข้ม → สีอ่อน · สีขาว/สีอ่อนอยู่แล้ว คงเดิม
  if (l >= 0.6) return null;
  return hslToRgb(h, s * 0.75, clamp(1 - l * 0.82, 0.6, 0.93));
}
const hex2 = (n) => n.toString(16).padStart(2, "0");
const COLOR_RE = /#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*([,/][^)]*)?\)|\b(white|black)\b/g;
const HAS_COLOR = new RegExp(COLOR_RE.source);
/** ตัวแปรสีใน :root (เช่น --c-primary-2) → ค่าสีจริง ใช้แปลง var(--x) ตามบริบทที่ใช้ (ตัวอักษร/พื้น/เส้น) */
const ROOT_VARS = new Map();
/** แทนที่สีทุกตัวในค่า CSS → [ค่าใหม่, เปลี่ยนหรือไม่] */
let keep = false; // กฎปัจจุบันคงสีเดิม ไม่แปลง
function mapValue(value, kind) {
  if (keep) return [value, false];
  let changed = false;
  const src = value.replace(/var\((--[\w-]+)\)/g, (m, name) => (ROOT_VARS.has(name) ? ROOT_VARS.get(name) : m));
  const out0 = src.replace(COLOR_RE, (m, hex, r, g, b, alpha, named) => {
    let rgb, tail = "";
    if (hex) {
      const h = hex.length <= 4 ? [...hex].map((c) => c + c).join("") : hex;
      rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
      if (h.length === 8) tail = `/${(parseInt(h.slice(6, 8), 16) / 255).toFixed(3)}`;
    } else if (named) {
      rgb = named === "white" ? [255, 255, 255] : [0, 0, 0];
    } else {
      rgb = [r, g, b].map(Number);
      if (alpha) tail = `/${alpha.replace(/^[,/]\s*/, "").trim()}`;
    }
    const n = mapRgb(rgb, kind);
    if (!n) return m;
    changed = true;
    return tail ? `rgb(${n.join(" ")} ${tail})` : `#${n.map(hex2).join("")}`;
  });
  // ตัวแปรที่ไม่ต้องเปลี่ยนสี → คงรูป var() เดิม
  return changed ? [out0, true] : [value, false];
}

/** background แบบย่อ → { image: รายการ gradient ต่อชั้น | null, color: สีพื้น | null } */
function splitBackground(value) {
  const layers = [[]];
  for (const n of valueParser(value).nodes) {
    if (n.type === "div" && n.value === ",") layers.push([]);
    else layers[layers.length - 1].push(n);
  }
  let hasImg = false;
  const imgs = layers.map((ns) => {
    const g = ns.find((n) => n.type === "function" && /gradient$/i.test(n.value));
    if (g) { hasImg = true; return valueParser.stringify(g); }
    return "none";
  });
  const last = layers[layers.length - 1];
  const c = last.find((n) => (n.type === "word" && (HAS_COLOR.test(n.value) || /^(transparent|currentcolor)$/i.test(n.value))) || (n.type === "function" && /^rgba?$/i.test(n.value)));
  // shorthand ตั้ง image เป็น none เสมอเมื่อไม่มี gradient → ส่ง none ด้วย ให้ลำดับการทับเหมือนต้นฉบับ
  return { image: hasImg ? imgs.join(", ") : "none", color: c ? valueParser.stringify(c) : "transparent" };
}

/* ---------- ตัวเลือก (selector) ---------- */
function darkSelector(sel) {
  return sel.split(",").map((s) => {
    s = s.trim();
    if (/^:root\b/.test(s)) return s.replace(/^:root/, ":root.dark");
    if (/^html\b/.test(s)) return s.replace(/^html/, "html.dark");
    return `html.dark ${s}`;
  }).join(",\n");
}

/* ---------- สร้างไฟล์ ---------- */
postcss.parse(fs.readFileSync(new URL("styles.css", ROOT), "utf8")).walkRules(":root", (r) => r.walkDecls(/^--c-/, (d) => { if (HAS_COLOR.test(d.value) && !/var\(/.test(d.value)) ROOT_VARS.set(d.prop, d.value.trim()); }));
const out = postcss.root();
let rules = 0, decls = 0;
for (const file of SOURCES) {
  const css = fs.readFileSync(new URL(file, ROOT), "utf8");
  const root = postcss.parse(css, { from: file });
  root.walkRules((rule) => {
    if (rule.parent?.type === "atrule" && /keyframes$/i.test(rule.parent.name)) return;
    // คงสีตามที่เขียน: หน้าเข้าสู่ระบบ (พื้นเข้มอยู่แล้ว แปลงซ้ำแล้วชื่อโรงพยาบาลอ่านไม่ออก) และส่วนที่ปรับมือด้วย html.dark
    keep = /\.lx-|^html\.dark\b/.test(rule.selector);
    if (/^@?(page)|print/.test(rule.parent?.params ?? "")) return; // หน้าพิมพ์ = สว่างเสมอ
    // ส่งออก "ทุก" การประกาศสีของกฎนี้ (ทั้งที่แปลงและไม่แปลง) ตามลำดับเดิม → ลำดับการทับกันของกฎยังเหมือนต้นฉบับ
    const nd = [];
    let any = false;
    rule.each((d) => {
      if (d.type !== "decl" || /url\(/.test(d.value)) return;
      let prop = d.prop.toLowerCase();
      const kind = BG_PROPS.test(prop) ? "bg" : FG_PROPS.test(prop) ? "fg" : BORDER_PROPS.test(prop) ? "border" : null;
      if (!kind) return;
      let value = d.value;
      // background แบบย่อ → แยกเป็น background-image / background-color (ไม่ทับ background-clip:text, ขนาด, ตำแหน่ง)
      if (prop === "background") {
        const vnodes = valueParser(value).nodes.filter((n) => n.type !== "space");
        // ค่าเป็นตัวแปรตัวเดียว (เช่น var(--c-ok)) → ถือเป็นสีพื้น
        if (vnodes.length === 1 && vnodes[0].type === "function" && vnodes[0].value === "var") {
          nd.push(postcss.decl({ prop: "background-image", value: "none", important: d.important }));
          const [v2, ch] = mapValue(value, "bg");
          any = any || ch;
          nd.push(postcss.decl({ prop: "background-color", value: v2, important: d.important }));
          return;
        }
        // ค่าซับซ้อนที่มีตัวแปร แยกไม่ได้ → ส่ง shorthand แล้วส่ง clip/size/position ของกฎเดิมตามหลัง (กันถูกรีเซ็ต)
        if (/var\(/.test(value)) {
          const [v2, ch] = mapValue(value, "bg");
          any = any || ch;
          nd.push(postcss.decl({ prop: "background", value: v2, important: d.important }));
          rule.each((x) => { if (x.type === "decl" && /^(-webkit-)?background-(clip|size|position|repeat|origin|attachment)$/i.test(x.prop)) nd.push(postcss.decl({ prop: x.prop, value: x.value, important: x.important })); });
          return;
        }
        const { image, color } = splitBackground(value);
        for (const [pp, vv] of [["background-image", image], ["background-color", color]]) {
          if (!vv) continue;
          const [v2, ch] = mapValue(vv, "bg");
          any = any || ch;
          nd.push(postcss.decl({ prop: pp, value: v2, important: d.important }));
        }
        return;
      }
      // border/outline แบบย่อ → ส่งเฉพาะสี (ไม่ทับความหนา/รูปแบบเส้น)
      if (/^(border(-(top|right|bottom|left|block|inline)(-start|-end)?)?|outline)$/.test(prop)) {
        const c = value.match(COLOR_RE) || value.match(/\b(transparent|currentcolor)\b/i);
        if (!c) return;
        prop = `${prop}-color`;
        value = c[0];
      }
      const [v, changed] = mapValue(value, kind);
      any = any || changed;
      nd.push(postcss.decl({ prop, value: v, important: d.important }));
    });
    if (!nd.length) return;
    if (!any && !nd.some((d) => /transparent|currentcolor|inherit|var\(/i.test(d.value) || HAS_COLOR.test(d.value))) return;
    const r = postcss.rule({ selector: darkSelector(rule.selector), nodes: nd });
    // คง @media / @supports เดิม
    let node = r;
    for (let p = rule.parent; p && p.type === "atrule"; p = p.parent) {
      if (/print/.test(p.params)) return;
      node = postcss.atRule({ name: p.name, params: p.params, nodes: [node] });
    }
    out.append(node);
    rules++; decls += nd.length;
  });
}
const head = `/* โหมดมืด — สร้างอัตโนมัติด้วย scripts/build-dark-css.mjs จาก ${SOURCES.join(" + ")} ห้ามแก้ไฟล์นี้ด้วยมือ (แก้ที่ต้นฉบับแล้วรัน npm run build:dark)
 * ปรับเฉพาะจุดที่การแปลงอัตโนมัติไม่พอ: ส่วน "ปรับมือ" ใน styles.css (ค้นคำว่า html.dark) */
@media screen { html.dark { color-scheme: dark; background: #0a1214; } }
`;
// ทั้งไฟล์อยู่ใน @media screen → พิมพ์รายงานเป็นพื้นขาวเสมอ แม้เปิดโหมดมืด
fs.writeFileSync(new URL(OUT, ROOT), head + "@media screen {\n" + out.toResult().css.replace(/\n{3,}/g, "\n\n") + "\n}\n");
console.log(`✅ ${OUT}: ${rules} rules, ${decls} declarations`);
