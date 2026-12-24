// รายการภาพประกอบคู่มือ — ใช้กับ scripts/manual-shots.mjs
//   id    ชื่อไฟล์ภาพ      at    รหัสหัวข้อใน manual.html ที่จะวางภาพ (ใต้หัวข้อ)
//   W/H   ขนาดจอ (ค่าเริ่มต้น 390 = มือถือ)      chrome = เห็นหัวแอป/เมนูล่างด้วย
//   run   เตรียมหน้าจอ     clip  ส่วนที่ถ่าย (ว่าง = ทั้งจอ)
//   marks [ตัวเลือก CSS, คำอธิบาย] เรียงตามหมายเลข 1, 2, 3 …
// ทุกภาพถ่ายจาก Demo Mode: ชื่อ เลข AN และผลแล็บเป็นข้อมูลสมมติ

const SOAP_CASE = async (p, u) => {
  await u.an("690004948");
  await p.selectOption("#lf1-ward", { label: "อายุรกรรมชาย" }).catch(() => {});
  await u.fill("#lf1-soap-subjective", "ผู้ป่วยมีเลือดออกตามไรฟัน");
  await u.fill("#lf1-soap-objective", "warfarin 3 mg INR 4.8 SCr 1.8");
  await u.fill("#lf1-soap-assessment", "warfarin ขนาดสูงเกิน");
  await u.fill("#lf1-soap-plan", "เสนอหยุดยา 1 วัน แพทย์ยอมรับ");
  await u.wait(1300);
};
const DRP_CASE = async (p, u) => {
  await u.work("drp");
  await u.an("690004948");
  await p.selectOption("#lf1-ward", { label: "อายุรกรรมชาย" }).catch(() => {});
  await u.drug("Enoxaparin");
};
/** ข้อมูลตัวอย่างใช้ AN 7 หลัก แอปจึงเตือนความยาว AN 9 หลักจริง — ในฐานข้อมูลจริงไม่มีคำเตือนนี้ */
const noAnWarn = async (p, u) => { await p.evaluate(() => { let e = [...document.querySelectorAll("#lf1-an-banner *")].find((x) => /หลัก แต่ AN/.test(x.textContent) && ![...x.children].some((c) => /หลัก แต่ AN/.test(c.textContent))); while (e && e.parentElement.id !== "lf1-an-banner" && e.parentElement.textContent.trim() === e.textContent.trim()) e = e.parentElement; if (e) e.style.display = "none"; }); await u.wait(100); };
const put = (p, vals) => p.evaluate((o) => { for (const [k, v] of Object.entries(o)) { const e = document.getElementById(`lf1-${k}`); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); } }, vals);
const drp = (u, t) => u.tap("#lf1-drp .chip", t);

export const FIGURES = [
  /* ---------- เริ่มต้น ---------- */
  { id: "login", at: "login", login: true, title: "หน้าเข้าสู่ระบบ", clip: "#loginForm", pad: 14, marks: [
    ["#loginEmail", "พิมพ์<b>ชื่อผู้ใช้</b>ที่สมัครไว้ (ไม่ต้องพิมพ์ @…)"],
    ["#loginPassword", "พิมพ์<b>รหัสผ่าน</b>"],
    ["label:has(#loginRemember)", "ติ๊ก<b>จดจำ</b>เฉพาะเครื่องส่วนตัว — เครื่องส่วนกลางของวอร์ด<b>ไม่ต้องติ๊ก</b>"],
    ["#loginSubmit", "แตะ<b>เข้าสู่ระบบ</b>"],
    ["#signupBtn", "ยังไม่มีบัญชี ให้แตะที่นี่เพื่อ<b>สมัคร</b>"],
  ] },
  { id: "signup", at: "signup", login: true, title: "แบบฟอร์มสมัครบัญชี", run: async (p, u) => { await u.tap("#signupBtn"); await u.wait(500); }, H: 1000, clip: ".modal-root .modal-panel", pad: 0, marks: [
    [".modal-root form", "กรอก<b>ชื่อ-สกุล ชื่อผู้ใช้ และรหัสผ่าน</b> แล้วส่งคำขอ จากนั้นรอผู้ดูแลระบบอนุมัติ"],
  ] },
  { id: "screen", at: "screen", chrome: true, title: "หน้าจอบนมือถือ", run: async (p, u) => { await u.an("690004948"); await noAnWarn(p, u); }, marks: [
    ["#syncStatus", "<b>สถานะการเชื่อมต่อ</b> — บอกว่าข้อมูลขึ้นระบบแล้ว หรือยังรอซิงค์"],
    ["#quickFindBtn", "<b>ค้นหาด่วน</b> — หาผู้ป่วยหรือเริ่มงานได้จากทุกหน้า"],
    ["#resyncBtn", "<b>รีเฟรช</b> — ใช้เมื่อข้อมูลดูไม่อัปเดต"],
    ["#accountBtn", "<b>บัญชีของฉัน</b> — โปรไฟล์ ธีมมืด/สว่าง ออกจากระบบ"],
    [".action-bar", "<b>แถบบันทึก</b> — บอกช่องที่ยังขาด แตะชื่อช่องเพื่อไปกรอก แล้วแตะ <b>บันทึกเคส</b>"],
    ["#tabNav", "<b>เมนูหลัก</b> — ตัวเลขสีเหลืองคือจำนวนงานที่รอติดตาม"],
  ] },
  { id: "screen-wide", at: "screen", W: 1280, H: 720, chrome: true, title: "หน้าจอบนคอมพิวเตอร์", marks: [
    ["#tabNav", "<b>เมนูหลัก</b> อยู่ใต้ชื่อแอป"],
    ["#headerPharmacist", "<b>ชื่อเภสัชกร</b>ที่กำลังใช้เครื่องนี้ ระบบเติมในแบบบันทึกให้"],
    ["#quickFindBtn", "<b>ค้นหาด่วน</b> หรือกด <kbd>Ctrl</kbd> + <kbd>K</kbd>"],
    [".action-bar", "<b>แถบบันทึก</b> อยู่ล่างจอเสมอ กด <kbd>Ctrl</kbd> + <kbd>Enter</kbd> เพื่อบันทึกได้"],
  ] },
  { id: "quick-find", at: "quick-find", chrome: true, title: "ค้นหาด่วน: พิมพ์ AN หรือชื่อยา", run: async (p, u) => { await p.click("#quickFindBtn"); await u.wait(400); await p.fill("#qfInput", "warfarin"); await u.wait(300); await p.click(".qf-row"); await u.wait(500); }, clip: ".modal-root .modal-panel", pad: 6, marks: [
    ["#qfInput", "พิมพ์ <b>AN</b> · <b>เลขท้าย AN</b> · <b>ชื่อยา</b> หรือชื่อเมนู"],
    [".qf-item:first-child .qf-row", "แตะ<b>ผู้ป่วย</b> เพื่อเปิดปุ่มงาน"],
    [".qf-item.is-open .qf-tray", "เลือก<b>งาน</b>ที่จะทำกับผู้ป่วยรายนี้ ระบบเติม AN และหอผู้ป่วยให้"],
  ] },

  /* ---------- บันทึก ---------- */
  { id: "work", at: "log-work", title: "เลือกงานที่จะทำ", clip: "#qlWork", marks: [
    ['[data-work="tech"]', "<b>เทคนิคพิเศษ</b> — ประเมินการใช้ยาพ่น อินซูลิน ฯลฯ"],
    ['[data-work="adr"]', "<b>ประเมินแพ้ยา</b> — แบบประเมิน ADR และ Naranjo"],
    ['[data-work="drp"]', "<b>ทบทวนยา / DRP</b> — พบปัญหาจากการใช้ยา"],
    ['.wk-btn[data-work="full"]', "<b>บันทึกแบบเต็ม</b> — เห็นทุกส่วน เริ่มจาก SOAP ได้"],
  ] },
  { id: "follow", at: "log-follow", title: "แถบผู้ป่วยที่ต้องติดตามวันนี้", clip: "#qlFollow", marks: [
    [".ql-follow-chip", "แตะ <b>AN</b> เพื่อเริ่มบันทึกรายนั้น (ปัดซ้าย–ขวาดูรายอื่น)"],
    [".ql-follow-all", "แตะ <b>ดูทั้งหมด</b> เพื่อไปหน้างานวันนี้"],
  ] },
  { id: "soap", at: "log-smart", title: "พิมพ์ SOAP แล้วระบบเติมฟอร์มให้", run: SOAP_CASE, clip: ".soap-entry", marks: [
    [".soap-grid", "พิมพ์หรือวาง <b>S · O · A · P</b> ตามที่เขียนปกติ"],
    [".soap-follow", "ตั้ง<b>วันนัดติดตาม</b> แตะ +1 ถึง +7 วันได้"],
    ["#lf1-se-mic", "แตะ<b>ไมค์</b>เพื่อพูดแทนการพิมพ์"],
    ["#lf1-soap-copy", "<b>คัดลอก SOAP</b> ไปวางใน HOSxP"],
    ["#lf1-soap-only", "<b>บันทึกเฉพาะ SOAP</b> เมื่อไม่พบปัญหาจากยา"],
    ["#lf1-se-chips", "<b>สิ่งที่ระบบอ่านได้</b> ถูกเติมลงฟอร์มแล้ว แตะชิปเพื่อดูที่มา ถ้าอ่านผิดกด <b>เอาออก</b>"],
  ] },
  { id: "patient", at: "log-steps", title: "ขั้นที่ 1: ระบุผู้ป่วย", run: async (p, u) => { await u.an("690004948"); await p.selectOption("#lf1-ward", { label: "อายุรกรรมชาย" }).catch(() => {}); await u.wait(200); await noAnWarn(p, u); }, clip: '[data-sec="ctx"]', marks: [
    ["#lf1-date", "<b>วันที่ให้บริการ</b> ระบบใส่วันนี้ให้ แก้ย้อนหลังได้"],
    ["#lf1-an", "พิมพ์ <b>AN</b> แบบย่อ <code>69/4948</code> ได้ ระบบเติมเป็น 690004948"],
    ["#lf1-ward", "เลือก<b>หอผู้ป่วย</b>"],
    ["#lf1-pharm", "<b>เภสัชกรผู้บันทึก</b> ระบบเติมชื่อผู้ใช้ให้"],
    ["#lf1-source", "<b>พบปัญหาจากทางไหน</b>: ทบทวนเอง · มีผู้ปรึกษา · จาก Med Rec"],
  ] },
  { id: "drug-card", at: "log-steps", title: "ขั้นที่ 2: ชื่อยาและแท็กความเสี่ยง", run: async (p, u) => { await u.an("690004948"); await u.drug("Enoxaparin"); await u.tap("#lf1-risk .chip", "Renal Dose"); }, clip: '[data-sec="drug"]', marks: [
    ["#lf1-drug", "พิมพ์<b>ชื่อยา</b>บางส่วน แล้วเลือกจากรายการ"],
    ["#lf1-had", "ป้าย <b>HAD</b> ขึ้นเองเมื่อเป็นยาเสี่ยงสูง"],
    ["#lf1-xdrug-add", "ปัญหาเดียวกันมี<b>ยาหลายตัว</b> แตะเพิ่มที่นี่"],
    ["#lf1-fav", "<b>ยาที่ใช้บ่อย</b> แตะครั้งเดียวไม่ต้องพิมพ์"],
    ["#lf1-risk", "แตะ<b>แท็กความเสี่ยง</b>ของผู้ป่วย เลือกได้หลายข้อ ✦ คือข้อที่ระบบแนะนำ"],
  ] },
  { id: "drp-card", at: "log-steps", title: "ขั้นที่ 3: ปัญหาและการจัดการ", run: async (p, u) => { await DRP_CASE(p, u); await drp(u, "Overdose"); await u.tap("#lf1-int .chip", "คำนวณปรับขนาด"); }, clip: ["#lf1-drp", "#lf1-int"], maxH: 1500, css: "#lf1-drpdet, #lf1-rules { display: none !important; }", marks: [
    ["#lf1-drp", "แตะ<b>ประเภทปัญหา (DRP)</b> ที่พบ เลือกได้มากกว่า 1"],
    ["#lf1-int", "แตะ<b>สิ่งที่เภสัชกรทำ</b> เลือกได้หลายข้อ"],
  ] },
  { id: "outcome", at: "log-outcome", title: "ขั้นที่ 4: ผลลัพธ์และความรุนแรง", run: async (p, u) => { await p.evaluate(() => { document.querySelector("#lf1-co").open = true; }); await u.wait(400); }, clip: '[data-sec="out"]', marks: [
    ["#lf1-outcome", "<b>แพทย์ตอบรับอย่างไร</b> — ยังไม่รู้ผลให้เลือก <b>รอติดตามผล</b> แล้วกลับมาอัปเดตได้"],
    ["#lf1-sev", "<b>ระดับความรุนแรง</b>ที่ป้องกันได้"],
    ["#lf1-cout", "ผู้ป่วย<b>ดีขึ้นจริงไหม</b> (กรอกภายหลังได้)"],
    ["#lf1-cost", "<b>มูลค่าที่ประหยัด</b> ถ้ามี"],
  ] },
  { id: "stepper", at: "log-steps", title: "โหมด “ทีละขั้น” สำหรับผู้เริ่มใช้", run: async (p, u) => { await u.tap("#qlStepToggle"); await u.an("690004948"); await p.selectOption("#lf1-ward", { label: "อายุรกรรมชาย" }); await u.tap("#qlStepDots [data-goto='2']"); await u.drug("Warfarin"); }, clip: ["#qlStepDots", "#qlStepNav"], marks: [
    ["#qlStepDots", "<b>4 ขั้น</b>: ผู้ป่วย → ยา → ปัญหาและการจัดการ → ผลลัพธ์ แตะเลขเพื่อย้อนไปแก้ได้"],
    ["#qlStepNext", "กรอกขั้นนี้เสร็จ แตะ <b>ถัดไป</b> (<b>ย้อนกลับ</b> อยู่ด้านซ้าย)"],
  ] },
  { id: "an-history", at: "log-an", title: "พิมพ์ AN แล้วเห็นประวัติเดิมทันที", run: async (p, u) => { await u.an("6910234"); }, clip: ["#lf1-an", "#lf1-an-banner", "#lf1-pend"], marks: [
    ["#lf1-an", "พิมพ์ <b>AN</b>"],
    ["#lf1-an-banner .an-acts", "ดู<b>ประวัติทั้งหมด</b> เขียน SOAP หรือ<b>ใช้ข้อมูลเดิม</b>ได้เลย"],
    ["#lf1-pend", "<b>เคสที่ยังรอผล</b>ของผู้ป่วยรายนี้ แตะเพื่ออัปเดตผลได้จากตรงนี้"],
  ] },
  { id: "allergy", at: "log-allergy", title: "เตือนประวัติแพ้ยา", run: async (p, u) => { await u.an("6910092"); }, clip: ["#lf1-an", ".adr-alert"], marks: [
    [".adr-alert", "กล่องแดงบอก<b>ยาที่เคยแพ้และอาการ</b> ตรวจทุกครั้งก่อนแนะนำยา"],
  ] },
  { id: "drug-list", at: "log-drug", title: "พิมพ์ชื่อยาผิด ระบบถามให้", run: async (p, u) => { await u.drug("warfarn"); }, clip: ["#lf1-drug", "#lf1-drug-dym"], pad: 14, marks: [
    ["#lf1-drug", "พิมพ์ชื่อยา 2–4 ตัวอักษร จะมีรายการให้เลือก"],
    ["#lf1-drug-dym", "ถ้าสะกดผิด ระบบถามว่า <b>หมายถึงยาใด</b> แตะชื่อที่ถูกเพื่อแก้"],
  ] },
  { id: "preset", at: "log-preset", title: "Preset ด่วน", clip: "section:has(> #lf1-presets), .card:has(#lf1-presets)", marks: [
    ["#lf1-presets", "แตะ 1 ครั้ง ระบบเติม<b>แท็ก ปัญหา และการจัดการ</b>ของงานที่พบบ่อยให้"],
    ["#lf1-mypreset-save", "บันทึกชุดที่คุณเลือกบ่อยเป็น <b>Preset ของฉัน</b>"],
  ] },
  { id: "drp-form", at: "log-drp-form", title: "แบบฟอร์มสั้นของแต่ละ DRP", run: async (p, u) => { await DRP_CASE(p, u); await drp(u, "Overdose"); await u.wait(400); }, clip: '[data-detail="OVERDOSE"]', marks: [
    [".det-wiz", "<b>ถามทีละขั้น</b> — ตอบ 2–4 ข้อ ระบบเติมรายละเอียดให้"],
    [".det-case", "<b>ปัญหาที่พบบ่อย</b> แตะเพื่อเติมทั้งชุด"],
    ["#lf1-d-OVERDOSE-ordered", "<b>ขนาดที่แพทย์สั่ง</b>"],
    ["#lf1-d-OVERDOSE-recommended", "<b>ขนาดที่แนะนำ</b> เภสัชกรกรอกเอง ระบบไม่เดาขนาดยาให้"],
    ['[data-detail="OVERDOSE"] [data-df="causes"]', "แตะ<b>สาเหตุ</b>ที่พบ"],
  ] },
  { id: "naranjo", at: "log-drp-form", title: "Naranjo แบบตอบเร็ว", run: async (p, u) => { await u.work("full"); await drp(u, "ADR"); await p.evaluate(() => { document.querySelector(".naranjo").open = true; }); await u.wait(300); await p.click('[data-nq="1"][data-na="Y"]'); await p.click('[data-nq="2"][data-na="Y"]'); await u.wait(300); }, clip: ".naranjo", marks: [
    [".naranjo-sum", "<b>คะแนนและการแปลผล</b> คิดให้ทันทีที่ตอบ"],
    [".naranjo-list", "แตะตอบ <b>ใช่ / ไม่ใช่ / ไม่ทราบ</b> ทีละข้อ"],
    ["[data-naranjo-rest]", "ตอบข้อที่รู้แล้ว แตะ <b>ข้อที่เหลือ = ไม่ทราบ</b> เพื่อให้ครบ 10 ข้อ (ข้อที่ตอบไว้ไม่ถูกแก้)"],
    ["[data-naranjo-clear]", "<b>ล้างคำตอบ</b>เพื่อเริ่มใหม่"],
  ] },
  { id: "adr-form", at: "log-adr-form", title: "แบบประเมินแพ้ยา", H: 1900, run: async (p, u) => { await u.work("adr"); await u.an("690004948"); await u.drug("Ceftriaxone"); await p.click("[data-adr-open], [data-adr]"); await u.wait(800); }, clip: ".modal-root .modal-panel", pad: 0, marks: [
    [".adrf-tabs", "สลับ <b>กรอกข้อมูล</b> กับ<b>ใบประเมิน A4</b> ที่จะพิมพ์"],
    ['[data-live="miss"]', "บอก<b>ช่องที่ยังขาด</b> แตะเพื่อไปกรอก"],
    [".adrf-item.is-suspect", "<b>ยาที่สงสัย</b> พร้อมวันที่เริ่มและหยุดยา"],
    [".adrf-item.is-event", "<b>อาการที่เกิด</b>และวันที่เริ่มมีอาการ"],
    ['[data-live="tl"]', "<b>ไทม์ไลน์</b>วาดให้เองจากวันที่ที่กรอก"],
    [".adrf-foot", "<b>คะแนนสรุป</b> · คัดลอก HOSxP · พิมพ์ · <b>ใช้ผลประเมิน</b> เพื่อนำกลับไปที่แบบบันทึก"],
  ] },
  { id: "tech", at: "log-tech", title: "เช็กลิสต์เทคนิคการใช้ยา", run: async (p, u) => { await u.work("tech"); await u.an("690004948"); await u.drug("Seretide MDI"); await p.click('[data-tpick="PMDI"]'); await u.wait(600); await p.evaluate(() => { document.querySelectorAll(".guide-tech").forEach((d) => { d.open = false; }); }); await u.wait(300); }, clip: '[data-sec="tech"]', maxH: 1200, marks: [
    ["#lf1-tech-pick", "ระบบ<b>เลือกอุปกรณ์จากชื่อยา</b>ให้ ถ้าไม่ตรงแตะ ＋ อุปกรณ์อื่น"],
    ["#lf1-tech-list .tech-panel, #lf1-tech-list > *", "ให้ผู้ป่วยสาธิต แล้วแตะช่อง<b>ก่อนสอน</b>และ<b>หลังสอน</b> วนจาก ว่าง → ✓ → ✗"],
  ] },
  { id: "print-form", at: "log-print-form", W: 1000, H: 1500, title: "ตัวอย่างแบบฟอร์มก่อนพิมพ์", run: async (p, u) => { await u.work("adr"); await u.an("690004948"); await u.drug("Ceftriaxone"); await p.click("[data-adr-open], [data-adr]"); await u.wait(700); await u.tap(".modal-root button", "พิมพ์"); await u.wait(900); }, clip: ".modal-panel:has(.pf)", pad: 0, marks: [
    [".pf-tabs", "เลือก<b>แบบฟอร์ม</b> มีทั้งใบที่กรอกแล้วและ<b>ฟอร์มเปล่า</b>"],
    [".pf-pt", "ใส่<b>ชื่อ-สกุล / HN</b> เฉพาะบนกระดาษ ไม่ถูกบันทึกในระบบ"],
    [".pf-host", "<b>ตัวอย่างกระดาษ A4</b> ตรวจให้ถูกต้องก่อนพิมพ์"],
    ["[data-print]", "กด <b>พิมพ์ / บันทึก PDF</b>"],
  ] },
  { id: "wizard", at: "log-wizard", title: "ตัวช่วยถามทีละขั้น", run: async (p, u) => { await DRP_CASE(p, u); await drp(u, "Overdose"); await p.click('[data-wiz="OVERDOSE"]'); await u.wait(600); }, clip: ".modal-root .modal-panel", pad: 0, marks: [
    [".modal-root .modal-body, .modal-root .modal-panel > div:nth-child(2)", "ตอบคำถามโดยแตะตัวเลือก หรือ<b>ข้าม</b>ข้อที่ไม่ทราบ ระบบเติมลงแบบฟอร์มให้ตอนจบ"],
  ] },
  { id: "kb", at: "log-kb", title: "ข้อมูลยาที่เกี่ยวกับผู้ป่วยรายนี้", run: async (p, u) => { await put(p, { age: "82", crcl: "25" }); await u.drug("Digoxin"); await u.wait(500); }, clip: ["#lf1-drug", "#lf1-drug-info", "#lf1-renal", "#lf1-kb"], marks: [
    ["#lf1-drug-info", "<b>ความแรงที่มีใน รพ.</b> แตะเพื่อเลือก"],
    ["#lf1-renal", "<b>ขนาดยาตามการทำงานของไต</b> ขึ้นเมื่อกรอก CrCl หรือเลือกแท็ก Renal Dose"],
    ["#lf1-kb", "<b>ข้อควรระวัง</b>ในผู้สูงอายุ โรคตับ ตั้งครรภ์ หรือสายให้อาหาร — ใช้ประกอบการตัดสินใจเท่านั้น"],
  ] },
  { id: "similar", at: "log-similar", title: "ทีมเคยพบอะไรกับยานี้", run: async (p, u) => { await u.drug("Warfarin"); }, clip: "#lf1-team", marks: [
    ["#lf1-team", "ปัญหาที่ทีมเคยบันทึกกับยานี้ พร้อมจำนวนครั้ง <b>แตะเพื่อเลือก DRP นั้น</b>"],
  ] },
  { id: "values", at: "log-patient", title: "ค่าแล็บ อายุ น้ำหนัก และ CrCl", run: async (p, u) => { await SOAP_CASE(p, u); await p.evaluate(() => { const s = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); }; s("lf1-age", "72"); s("lf1-wt", "52"); }); await u.wait(500); }, clip: "#lf1-val-sec", marks: [
    ["#lf1-values", "<b>ค่าที่ใช้ประเมิน</b> เช่น INR, SCr, K"],
    ["#lf1-age", "<b>อายุ</b>"], ["#lf1-wt", "<b>น้ำหนัก</b>"],
    ["#lf1-crcl", "<b>CrCl</b> กรอกเอง หรือให้ระบบคำนวณจากอายุ น้ำหนัก และ SCr"],
  ] },
  { id: "trend", at: "log-trend", title: "ค่าแล็บเดิมของ AN นี้", run: async (p, u) => { await u.an("6910234"); await u.wait(700); }, clip: "#lf1-trend", marks: [
    ["#lf1-trend", "ค่าที่ทีมเคยบันทึกไว้ เรียงตามวันที่ ช่วยดูว่า<b>ขึ้นหรือลง</b>"],
  ] },
  { id: "rules", at: "log-rules", title: "กล่องตรวจกฎทางคลินิก", run: async (p, u) => { await u.drug("Warfarin"); await put(p, { values: "INR 5.2, K 6.1", crcl: "22" }); await u.wait(900); }, clip: "#lf1-rules", marks: [
    [".rule-lv", "ระดับ: <b>ควรแก้ไข</b> หรือ <b>ควรทบทวน</b>"],
    [".rule-msg", "<b>สิ่งที่พบ</b>และสิ่งที่ควรทำ"],
    [".rule-acts", "แตะ <b>ทบทวนแล้ว</b> เพื่อเก็บข้อนั้น — เป็นคำเตือน ไม่ห้ามบันทึก"],
  ] },
  { id: "save-bar", at: "log-save", chrome: true, title: "แถบบันทึกบอกช่องที่ยังขาด", run: async (p, u) => { await u.an("690004948"); await p.selectOption("#lf1-ward", { label: "อายุรกรรมชาย" }).catch(() => {}); await u.wait(400); }, clip: ".action-bar", pad: 6, marks: [
    [".ql-progress", "<b>ความครบถ้วน</b> และช่องที่ยังขาด แตะชื่อช่องเพื่อไปกรอก"],
    ["#qlSubmitPrimary", "แตะ<b>บันทึกเคส</b>เมื่อครบ"],
  ] },
  { id: "check", at: "log-check", title: "ตรวจสอบก่อนบันทึก", run: async (p, u) => { await SOAP_CASE(p, u); await u.an("6910234"); await u.wait(500); await p.evaluate(() => document.querySelector("#qlSubmitPrimary").click()); await u.wait(900); }, clip: ".modal-root .modal-panel", pad: 0, marks: [
    [".fix-item", "<b>จุดที่ควรดู</b> แตะเพื่อไปแก้ช่องนั้น"],
    ['.modal-root [data-act="cancel"]', "<b>กลับไปแก้ไข</b>"],
    ['.modal-root [data-act="ok"]', "ถูกต้องแล้ว แตะ<b>บันทึกตามนี้</b>"],
  ] },
  { id: "hosxp", at: "log-hosxp", title: "หลังบันทึก: คัดลอกไปวางใน HOSxP", run: async (p, u) => { await SOAP_CASE(p, u); await p.evaluate(() => document.querySelector("#qlSubmitPrimary").click()); for (let i = 0; i < 4 && !(await p.$("#sumPreview")); i++) { await u.wait(700); await u.ok(); } await p.waitForSelector("#sumPreview"); await u.wait(600); await u.tap("#sumSeg .seg-btn", "สำหรับ HOSxP"); }, clip: ".modal-root .modal-panel", pad: 0, marks: [
    ["#sumSeg", "เลือก<b>รูปแบบข้อความ</b>"],
    ["#sumPreview", "ตรวจข้อความก่อนนำไปใช้"],
    [".undo-btn", "บันทึกผิด แตะ<b>เลิกทำ</b>ได้ภายในไม่กี่วินาที"],
    ["#sumMore", "ผู้ป่วยรายเดิม<b>มีปัญหาอื่นอีก</b>"],
    ["#sumCopy", "<b>คัดลอก</b> แล้วไปวางใน HOSxP"],
  ] },

  /* ---------- ติดตาม ---------- */
  { id: "today", at: "today", title: "หน้างานวันนี้", run: async (p, u) => { await u.tab("today"); }, clip: "#tab-today", maxH: 1150, pad: 0, marks: [
    ["#tdCopy", "<b>คัดลอกรายการส่งเวร</b> ไปวางใน LINE หรือเอกสาร"],
    ["#tdStats", "<b>จำนวนงาน</b>แต่ละแบบของวันนี้ (เลือกหอผู้ป่วยด้านบนเพื่อดูเฉพาะหอ)"],
    ["#tdBody .td-seen", "แตะ<b>วงกลม</b>เมื่อเยี่ยมแล้ว การ์ดจะย่อและลงท้ายหอ"],
    ["#tdBody .an-link", "แตะ <b>AN</b> เพื่อดูประวัติผู้ป่วย"],
    ['#tdBody [data-tact="more"]', "ปุ่ม <b>＋</b> เปิดเมนูงานอื่นของผู้ป่วยรายนี้"],
    ['#tdBody div:has(> [data-tact="resolve"])', "รู้ผลแล้ว แตะ <b>Accepted / Modified / Rejected</b> ได้เลย"],
  ] },
  { id: "hist-filter", at: "history-filter", title: "ค้นหาและกรองประวัติ", run: async (p, u) => { await u.tab("history"); }, clip: "#tab-history > .card, #tab-history .card.card-pad", maxH: 420, marks: [
    ["#hScope", "ดู<b>ทั้งฝ่าย</b> หรือ<b>เฉพาะของฉัน</b>"],
    ["#hSearch", "ค้นด้วย <b>AN ชื่อยา หรือชื่อเภสัชกร</b>"],
    ["#hWard", "กรอง<b>หอผู้ป่วย</b>"],
    ["#hMonth", "เลือก<b>เดือนย้อนหลัง</b>"],
    ["#hQuick", "<b>ปุ่มกรองด่วน</b> เช่น รอติดตามผล · ข้อมูลไม่ครบ"],
  ] },
  { id: "hist-compact", at: "history-view", title: "มุมมองกระชับ เห็นหลายรายการในจอเดียว", run: async (p, u) => { await u.tab("history"); await p.click('#hView button:last-child'); await u.wait(500); }, clip: ["#hView", "#hList .day-head", "#hList .day-group:nth-child(2) .log-card"], marks: [
    ["#hView", "สลับ <b>เต็ม / กระชับ</b>"],
    ["#hList .day-pill", "<b>หัวแบ่งวัน</b> พร้อมจำนวนรายการ"],
    ["#hList .is-mini .mini-side", "<b>ผลการตอบรับ</b>และ<b>ความรุนแรง</b>"],
    ["#hList .is-mini .rec-fold", "แตะแถวหรือลูกศรเพื่อ<b>กางรายละเอียด</b>"],
  ] },
  { id: "hist-card", at: "history-card", title: "การ์ดประวัติ 1 รายการ", run: async (p, u) => { await u.tab("history"); }, clip: "#hList .log-card", marks: [
    ["#hList .log-card .an-link", "แตะ <b>AN</b> ดูประวัติทั้งหมดของผู้ป่วย"],
    ["#hList .log-card .rec-badges", "<b>ความรุนแรง</b>และ<b>ผลการตอบรับ</b>"],
    ["#hList .log-card .rec-chips", "ความเสี่ยง ปัญหา และสิ่งที่ทำ"],
    ["#hList .log-card .card-actions", "คัดลอก แก้ไข เพิ่มผลลัพธ์ หรือดูประวัติการแก้ไข"],
  ] },
  { id: "resolve", at: "history-pending", title: "อัปเดตผลเคสที่รอแพทย์ตอบ", run: async (p, u) => { await u.tab("history"); await p.click('#hList [data-act="resolve"][data-status="Rejected"]'); await u.wait(600); }, clip: ".modal-root .modal-panel", pad: 0, marks: [
    [".modal-root [data-rr]", "แตะ<b>เหตุผล</b>ที่แพทย์ไม่ยอมรับ"],
    ["#rr-text", "หรือ<b>พิมพ์เพิ่ม</b>"],
    [".modal-root .modal-foot, .modal-root [data-act]", "บันทึกผล (ข้ามเหตุผลได้)"],
  ] },
  { id: "thread", at: "history-card", title: "ภาพรวมผู้ป่วย 1 ราย (AN Thread)", run: async (p, u) => { await u.tab("history"); await p.evaluate(() => { [...document.querySelectorAll("#hList .an-link")].find((x) => x.textContent.includes("6910234"))?.click(); }); if (!(await p.$(".modal-root"))) await p.click("#hList .an-link"); await u.wait(900); }, H: 1250, clip: ".modal-root .modal-panel", pad: 0, marks: [
    [".modal-root .seg", "สลับดู <b>ภาพรวม · บันทึก DRP · SOAP</b>"],
    [".th-start", "<b>เริ่มงานใหม่</b>กับผู้ป่วยรายนี้ได้ทันที"],
    [".modal-root .timeline-item, .modal-root .timeline", "<b>ไทม์ไลน์</b>จากเก่าไปใหม่ ของเภสัชกรทุกคน"],
  ] },
  { id: "soap-list", at: "soap-list", title: "หน้ารวม SOAP Note", run: async (p, u) => { await u.tab("soap"); }, clip: "#tab-soap", maxH: 880, pad: 0, marks: [
    ["#sNew", "<b>เขียน SOAP ใหม่</b>"],
    ["#sDue", "ดูเฉพาะรายที่<b>ถึงกำหนดติดตาม</b>"],
    ["#sSearch", "ค้นด้วย <b>AN ปัญหา หรือข้อความ</b>"],
    ["#sMonth", "เลือก<b>เดือนย้อนหลัง</b>"],
    ["#tab-soap .soap-card", "การ์ด SOAP แต่ละครั้ง แบ่งเป็นวัน · <b>ติดตามต่อ</b> เพื่อเขียน SOAP ครั้งถัดไป"],
  ] },

  /* ---------- Dashboard ---------- */
  { id: "dash-top", at: "dash-filter", title: "Dashboard: เลือกช่วงเวลาและไปยังส่วนที่ต้องการ", run: async (p, u) => { await u.tab("dashboard"); }, clip: ["#tab-dashboard .dash-actions", "#dNav", "#tab-dashboard .card"], maxH: 420, marks: [
    [".dash-actions", "คัดลอกสรุป · รายงาน PDF · โหมดนำเสนอ · พิมพ์"],
    ["#tab-dashboard .card .seg", "เลือก <b>เดือน · ไตรมาส · ปีงบฯ · ปีปฏิทิน</b>"],
    ["#dNav", "<b>แถบทางลัด</b> ตามจอลงมา แตะเพื่อไปส่วนนั้นทันที"],
  ] },
  { id: "dash-roles", css: "#dNav { display: none !important; }", at: "dash-roles", W: 1100, H: 800, title: "ผลงานตามบทบาท", run: async (p, u) => { await u.tab("dashboard"); }, clip: "#dRoles", marks: [
    ['.role-card[data-role="tech"]', "<b>งานเชิงรุก</b>: เทคนิคพิเศษ แพ้ยา และตรวจ DRP"],
    ['.role-card[data-role="consult"]', "<b>งานรับปรึกษา</b>จากทีม"],
    [".role-by", "ดูแยก<b>รายเดือน · รายหอ · รายเภสัชกร</b>"],
  ] },
  { id: "dash-compare", css: "#dNav { display: none !important; }", at: "dash-compare", W: 1100, H: 800, title: "เทียบกับช่วงก่อนหน้า", run: async (p, u) => { await u.tab("dashboard"); await p.click("#dCmp [data-cmp]"); await u.wait(1200); }, clip: "#dCmp", marks: [
    ["#dCmp .cmp-note", "บอก<b>ช่วงวันที่ที่เทียบ</b> — ช่วงที่ยังไม่จบเทียบถึงวันเดียวกัน"],
    ["#dCmp .cmp-i", "ตัวเลขช่วงนี้ · เพิ่ม/ลดเท่าไร · แถบเขียว = ช่วงนี้ แถบเทา = ช่วงก่อน"],
  ] },
  { id: "dash-kpi", css: "#dNav { display: none !important; }", at: "dash-kpi", title: "ตัวชี้วัดหลัก", run: async (p, u) => { await u.tab("dashboard"); }, clip: "#dKpi", marks: [
    ["#dKpi > :nth-child(1)", "จำนวน<b>การบริบาลทั้งหมด</b>ในช่วงที่เลือก"],
    ["#dKpi > :nth-child(2)", "<b>อัตราที่แพทย์ยอมรับ</b> (ไม่นับเคสรอผล)"],
    ["#dKpi > :nth-child(3)", "<b>ยาเสี่ยงสูง</b> / <b>ปรับขนาดตามไต</b>"],
    ["#dKpi > :nth-child(4)", "<b>อันตรายรุนแรงที่ป้องกันได้</b>"],
  ] },
  { id: "dash-charts", css: "#dNav { display: none !important; }", at: "dash-kpi", W: 1100, H: 900, title: "กราฟพร้อมตัวเลขกำกับ", run: async (p, u) => { await u.tab("dashboard"); }, clip: "#dCharts", marks: [
    ["#dCharts > .card:nth-child(1)", "เปรียบเทียบ<b>รายหอผู้ป่วย</b>"],
    ["#dCharts .lg", "จำนวนและร้อยละของ<b>แต่ละประเภทปัญหา</b> แตะแถวเพื่อเน้นในกราฟ"],
    ["#dCharts > .card:nth-child(3)", "<b>สิ่งที่เภสัชกรทำ</b> มีตัวเลขที่ปลายแท่ง"],
    ["#dCharts > .card:nth-child(4)", "<b>ภาระงานและผลตอบรับ</b>รายเภสัชกร"],
  ] },
  { id: "report", at: "dash-actions", W: 1240, H: 900, title: "รายงานพร้อมพิมพ์", run: async (p, u) => { await u.tab("dashboard"); await p.click("#dReport"); await u.wait(1000); }, marks: [
    ['[data-rp="copy"]', "<b>คัดลอกข้อความ</b>ไปวางในเอกสารอื่น"],
    ['[data-rp="print"]', "<b>พิมพ์</b> หรือเลือกปลายทางเป็น <b>PDF</b>"],
    ['[data-rp="close"]', "<b>ปิด</b>รายงาน"],
  ] },

  /* ---------- บัญชีและผู้ดูแล ---------- */
  { id: "account", at: "settings", title: "เมนูบัญชีของฉัน", run: async (p, u) => { await u.tap("#accountBtn"); await u.wait(300); }, clip: ".modal-root .modal-panel", pad: 0, marks: [
    ["#acctPharmacist", "<b>เภสัชกรที่ใช้เครื่องนี้</b>"],
    ["#acctMe form", "แก้<b>ชื่อที่แสดง</b>"],
    [".modal-root .notify-box", "เปิด<b>แจ้งเตือน</b>เคสค้างติดตาม"],
  ] },
  { id: "medrec", at: "log-activity", title: "แบบบันทึก Med Rec", run: async (p, u) => { await u.tap("#lf1-source .seg-btn, #lf1-source button", "Med Rec"); await u.wait(500); }, clip: '[data-detail="MEDREC"]', marks: [
    ['[data-detail="MEDREC"]', "เปิดให้เองเมื่อเลือก<b>ที่มา = พบต่อเนื่องจาก Med Rec</b> กรอกจำนวนยาเดิม จุดที่ไม่ตรง และสาเหตุ"],
  ] },
  { id: "dark", at: "settings", dark: true, chrome: true, title: "ธีมมืด สบายตาตอนเวรดึก", run: async (p, u) => { await u.tab("today"); }, marks: [
    ["#accountBtn", "เปลี่ยนธีมได้ที่<b>เมนูบัญชี</b>"],
  ] },
  { id: "admin-users", at: "admin-users", title: "จัดการผู้ใช้ (เฉพาะ Admin)", run: async (p, u) => { await u.tab("settings"); }, clip: "#sUsersSection", maxH: 620, marks: [
    ["#sUsersList > :nth-child(1)", "แต่ละกล่องคือ<b>ผู้ใช้ 1 คน</b> บอกบทบาทและสถานะ ปุ่มด้านในใช้อนุมัติ แก้สิทธิ์ หรือระงับ"],
  ] },
  { id: "admin-master", at: "admin-master", title: "ข้อมูลมาตรฐาน (เฉพาะ Admin)", run: async (p, u) => { await u.tab("settings"); await u.tap("#sMasterSeg .seg-btn", "ยา"); }, clip: ".card:has(#sMasterSeg)", maxH: 620, marks: [
    ["#sMasterSeg", "เลือก<b>หอผู้ป่วย · เภสัชกร · ยา · ยอดผู้ป่วยรับใหม่</b>"],
    ["#sMasterBody form", "พิมพ์แล้วกด<b>เพิ่ม</b>"],
  ] },
];
