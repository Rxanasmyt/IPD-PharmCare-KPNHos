#!/usr/bin/env node
// สร้าง changelog.json สำหรับหัวข้อ "มีอะไรใหม่" ในคู่มือ (manual.html) — รันตอน deploy
//   node scripts/build-changelog.mjs <เวอร์ชัน> > _site/changelog.json
// อ่านจากประวัติ git ของ main: merge commit ของแต่ละ Pull Request
//   - หัวข้อ = ชื่อ PR (บรรทัดแรกของ body ใน merge commit)
//   - รายการย่อย = ข้อความ commit ใน PR นั้น
// แก้ข้อความของ PR เก่าได้ที่ docs/changelog-overrides.json  { "<เลข PR>": { "title": "...", "items": ["..."] } }
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";

const version = process.argv[2] || "";
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
const US = "\x1f", RS = "\x1e";
const MAX_ENTRIES = 60;
const SKIP = /^(Merge |Revert "Merge)/;

let overrides = {};
const ovPath = new URL("../docs/changelog-overrides.json", import.meta.url);
if (existsSync(ovPath)) overrides = JSON.parse(readFileSync(ovPath, "utf8"));

const raw = git("log", "--first-parent", "--merges", `--format=%H${US}%P${US}%s${US}%b${US}%cI${RS}`, "HEAD");
const entries = [];
for (const rec of raw.split(RS)) {
  const [hash, parents, subject, body, date] = rec.replace(/^\s+/, "").split(US);
  if (!hash) continue;
  const pr = (subject.match(/#(\d+)/) || [])[1] || "";
  const [p1, p2] = (parents || "").trim().split(/\s+/);
  let items = [];
  if (p1 && p2) {
    items = git("log", "--no-merges", "--format=%s", `${p1}..${p2}`).split("\n").map((s) => s.trim()).filter((s) => s && !SKIP.test(s));
  }
  const title = (body || "").trim().split("\n")[0].trim() || subject.trim();
  const ov = overrides[pr] || {};
  entries.push({ pr, date: (date || "").trim(), title: ov.title || title, items: ov.items || items.reverse() });
  if (entries.length >= MAX_ENTRIES) break;
}

process.stdout.write(JSON.stringify({ version, generatedAt: new Date().toISOString(), entries }, null, 2) + "\n");
