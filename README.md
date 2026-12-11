# IPD PharmCare Log

PWA สำหรับบันทึกการบริบาลทางเภสัชกรรมผู้ป่วยใน (Inpatient Pharmaceutical Care) และติดตามปัญหาจากการใช้ยา (DRP) ของฝ่ายเภสัชกรรม โรงพยาบาลชุมชน ติดตั้งบนมือถือ แท็บเล็ต และคอมพิวเตอร์ของโรงพยาบาลได้

- **Standalone**: ไม่เชื่อมต่อ HOSxP บันทึกเฉพาะเมื่อเกิดเหตุการณ์ (เดินวอร์ด / แพทย์-พยาบาลปรึกษา / Med Rec / ติดตามผล)
- **ใช้ข้อมูลร่วมกันในฝ่าย**: เภสัชกรทุกคนเห็นบันทึกของกันและกัน ใช้ส่งเวรและดูแลต่อเนื่องได้
- **ใช้งานออฟไลน์ได้**: Firestore offline cache + Service Worker บันทึกได้ขณะออฟไลน์ แล้วซิงค์อัตโนมัติเมื่อกลับมาออนไลน์
- **Demo Mode**: ใช้ข้อมูลตัวอย่างในหน่วยความจำเท่านั้น ไม่เขียนลงฐานข้อมูลจริง

---

## 1. โครงสร้างไฟล์

```
index.html               โครงหน้า, login, 4 แท็บ, header (สถานะซิงค์ / ⟳ / Demo / ติดตั้ง), toast
manifest.webmanifest     PWA manifest (ใช้ relative path ทั้งหมด)
sw.js                    Service Worker (precache app shell, ไม่แตะ Firebase Auth/Firestore)
styles.css               component styles, animation 150–240ms, print, presentation, reduced-motion
css/tailwind.css         Tailwind ที่คอมไพล์แล้ว (สร้างจาก tailwind.config.js + src/tailwind.input.css)
vendor/chart.umd.min.js  Chart.js 4.4.7 (เก็บไว้ในโปรเจกต์ ใช้ออฟไลน์ได้)
icons/                   icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png, favicon.svg
js/
  app.js                 entry: global error handler, SW, install prompt, online/offline, session lifecycle, tabs
  firebase.js            firebaseConfig, isFirebaseConfigured(), init App/Auth/Firestore (persistent cache), formatFirestoreDate()
  constants.js           แท็ก/DRP/การจัดการ/Preset/Snippet, INITIAL_ADMIN_EMAILS, ข้อมูลมาตรฐานเริ่มต้น
  utils.js               escapeHtml, วันที่ท้องถิ่น, normalize, debounce, copy, CSV/JSON, ข้อความสรุป, แปล error เป็นไทย
  state.js               state กลาง, event bus, ทะเบียน listener, lock กันกดซ้ำ, diagnostics, ข้อมูล Demo
  ui.js                  toast, modal, confirm, chip, segmented, skeleton
  data-service.js        ชั้นข้อมูล (Firestore ↔ Demo), onSnapshot ทั้งหมด, การเขียนแบบทนออฟไลน์
  auth-rbac.js           Login, จดจำเซสชัน, รีเซ็ตรหัสผ่าน, โปรไฟล์/ผูก uid, สิทธิ์ (isAdmin, canEditLog, ...)
  quick-log.js           แท็บ 1: บันทึกการบริบาล
  prefs.js               ค่าส่วนตัวในเครื่อง: ฉบับร่างอัตโนมัติ, ยาที่ใช้บ่อย, Preset ของฉัน
  history-handover.js    แท็บ 2: ประวัติ & ติดตามผล, AN Thread, แก้ไข/ลบ, CSV
  dashboard.js           แท็บ 3: Dashboard, กราฟ, โหมดนำเสนอ, JSON Backup
  settings-admin.js      แท็บ 4: ข้อมูลมาตรฐาน, Seed, จัดการผู้ใช้/สิทธิ์, ข้อมูลวินิจฉัย
firestore.rules          Security Rules
firestore.indexes.json   (ว่าง — ไม่ต้องใช้ Composite Index)
firebase.json            config สำหรับ Firebase Hosting / Emulator
```

ไม่ต้องมีขั้นตอน build ก่อนใช้งาน ไฟล์ทั้งหมดพร้อมวางบน static hosting ได้เลย ต้อง build ใหม่เฉพาะเมื่อแก้ class ของ Tailwind (ดูหัวข้อ 8)

---

## 2. ทดลองรันในเครื่อง

```bash
# ใช้ static server ตัวไหนก็ได้ (ห้ามเปิดไฟล์ตรง ๆ ด้วย file:// เพราะ ES Modules/Service Worker ใช้ไม่ได้)
python3 -m http.server 8080
# หรือ
npx http-server -p 8080 -c-1 .
```

เปิด `http://localhost:8080` แล้วกด **🧪 ทดลองใช้ Demo Mode** ได้เลย ยังไม่ต้องตั้งค่า Firebase

---

## 3. ตั้งค่า Firebase ทีละขั้นตอน

### 3.1 สร้างโปรเจกต์และ Web App
1. ไปที่ <https://console.firebase.google.com> → **Add project** (Google Analytics ไม่จำเป็น)
2. **Project settings (⚙️) → General → Your apps → Add app → Web (`</>`)** ตั้งชื่อ เช่น `ipd-pharmcare` (ไม่ต้องติ๊ก Firebase Hosting ก็ได้)
3. คัดลอกค่า `firebaseConfig` ไปใส่ใน **`js/firebase.js`** แทนค่า `YOUR_...` ทั้งหมด
   - ค่าเหล่านี้ไม่ใช่ความลับ ความปลอดภัยของข้อมูลมาจาก Security Rules
   - ถ้ายังเป็นค่าตัวอย่าง หน้า login จะแจ้ง “ยังไม่ได้ตั้งค่า Firebase” และใช้ได้เฉพาะ Demo Mode

### 3.2 เปิด Authentication แบบ Email/Password
1. **Build → Authentication → Get started**
2. แท็บ **Sign-in method** → **Email/Password** → Enable → Save (ไม่ต้องเปิด Email link)
3. แท็บ **Settings → Authorized domains** → เพิ่มโดเมนที่ใช้ host แอป เช่น `yourname.github.io` หรือโดเมนของโรงพยาบาล (`localhost` มีให้อยู่แล้ว)
4. **Settings → User actions** → ต้อง **เปิด** *Enable create (sign-up)* ไว้ เภสัชกรจึงจะกด “สมัครบัญชีเภสัชกร” ในแอปได้ (บัญชีที่สมัครเองโดยไม่มีคำเชิญจะเป็น `pending` ไม่มีสิทธิ์ใด ๆ จนกว่า Admin อนุมัติ) — ถ้าปิด Admin ต้องสร้างทุกบัญชีใน Console เอง

### 3.3 สร้าง Cloud Firestore
1. **Build → Firestore Database → Create database**
2. เลือก location ใกล้ประเทศไทย เช่น `asia-southeast1` (Singapore) หรือ `asia-southeast3` (Bangkok) (เปลี่ยนภายหลังไม่ได้)
3. เริ่มด้วย **Production mode**
4. แท็บ **Rules** → วางเนื้อหาทั้งหมดของไฟล์ **`firestore.rules`** → **Publish**
   - หรือใช้ CLI: `npx firebase-tools deploy --only firestore:rules --project <PROJECT_ID>`
5. **ไม่ต้องสร้าง Index** เพราะทุก query เป็นแบบ single-field (`orderBy createdAt`, ช่วง `serviceDate`, `an ==`) ซึ่ง Firestore สร้าง index ให้อัตโนมัติ

### 3.4 ตั้งผู้ดูแลระบบ (Admin) คนแรก
> แอปล็อกอินด้วย **Username + Password** — เบื้องหลังระบบแปลง username เป็นอีเมลภายใน `username@kpnpharm.local` (ไม่ใช่อีเมลจริง) เพราะ Firebase Auth แบบ Email/Password ต้องใช้รูปแบบอีเมล

1. Admin เริ่มต้นคือ username **`admin`** (= `admin@kpnpharm.local`) ตั้งไว้แล้วทั้ง `js/constants.js` → `INITIAL_ADMIN_EMAILS` และ `firestore.rules` → `initialAdminEmails()` (ถ้าจะเปลี่ยน ต้องแก้ให้ตรงกันทั้ง 2 ไฟล์ แล้ว Publish rules ใหม่)
2. **Authentication → Users → Add user** → Email: `admin@kpnpharm.local` + รหัสผ่าน (อย่างน้อย 6 ตัวอักษร)
   > สร้างบัญชีนี้ทันทีหลัง deploy rules เพราะอีเมลใน Firebase Auth ซ้ำกันไม่ได้ จึงไม่มีใครสมัครชื่อนี้แทนได้
3. เปิดแอป → ชื่อผู้ใช้ `admin` + รหัสผ่าน → ระบบสร้าง `ipd_pharm_users/{uid}` ให้อัตโนมัติด้วย `role: "admin"`, `status: "active"`
4. ไปแท็บ **⚙️ ตั้งค่า & บัญชี** → กด **🌱 Seed Default Master Data** เพื่อเติมรายการหอผู้ป่วยและยาพื้นฐาน (รวมยา HAD) ปุ่มนี้เติมเฉพาะหมวดที่ยังว่าง ไม่เขียนทับข้อมูลเดิม แล้วปรับชื่อวอร์ด/ยา/เภสัชกรให้ตรงกับโรงพยาบาล

**ทางเลือก (ตั้ง Admin ด้วยมือ):** ใน Firestore Console สร้างเอกสาร `ipd_pharm_users/{UID ของ Admin}` ดังนี้

```json
{
  "uid": "<UID>",
  "email": "admin@hospital.go.th",
  "fullName": "ภก.ผู้ดูแล ระบบ",
  "role": "admin",
  "status": "active",
  "permissions": { "canEditOthers": true, "canDeleteLogs": true, "canExportData": true },
  "allowedWards": []
}
```

### 3.5 ให้เภสัชกรสมัครบัญชีเอง (แนะนำ)
เภสัชกรกด **🆕 สมัครบัญชีเภสัชกร** ที่หน้าเข้าสู่ระบบ → ตั้ง username, ชื่อ-สกุล และรหัสผ่านเอง
- **Admin เพิ่ม username นั้นไว้ก่อน** (แท็บตั้งค่า → ➕ เพิ่มผู้ใช้ ไม่ต้องใส่ UID): สมัครแล้ว **ใช้งานได้ทันที** ด้วยสิทธิ์ที่ Admin กำหนด — ให้ผู้ใช้สมัครไม่นานหลังจาก Admin เพิ่ม เพราะใครสมัครด้วย username นั้นก่อนจะได้สิทธิ์นั้น
- **ไม่มีคำเชิญ**: บัญชีเป็น `pending` เห็นหน้า “รอผู้ดูแลอนุมัติ” → Admin ตรวจชื่อแล้วกด **✓ เปิดใช้งาน** หน้าจอของผู้ใช้จะเข้าระบบให้เอง (ถ้าไม่รู้จักบัญชีนั้น ให้กดลบ)

### 3.5 เพิ่มเภสัชกรและผูก `uid`
1. **Firebase Console → Authentication → Users → Add user** → Email: `<username>@kpnpharm.local` (เช่น `somchai@kpnpharm.local`) + รหัสผ่านชั่วคราว
   - username ใช้ได้เฉพาะ a-z, 0-9, `.` `_` `-` ยาว 2–40 ตัว (ตัวพิมพ์เล็ก)
2. ในแอป (Admin) → แท็บ **ตั้งค่า & บัญชี → ➕ เพิ่มผู้ใช้** → ใส่ username ชื่อ และกำหนดสิทธิ์ (แอปแสดงอีเมลระบบที่ต้องสร้างใน Console ให้ใต้ช่อง)
   - **ใส่ UID** (คัดลอกจากหน้า Users ใน Console) → สร้าง `ipd_pharm_users/{uid}` ทันที
   - **ไม่ใส่ UID** → สร้าง “คำเชิญ” `ipd_pharm_users/{อีเมลตัวเล็ก}` เมื่อผู้ใช้เข้าสู่ระบบครั้งแรก แอปจะ **ผูก uid อัตโนมัติ** (สร้าง `users/{uid}` ด้วยค่าเดียวกับคำเชิญแล้วลบคำเชิญใน batch เดียว) Rules บังคับให้ค่า role/status/permissions/allowedWards ต้องตรงกับคำเชิญทุกตัว
3. ผู้ใช้ล็อกอินด้วย username + รหัสชั่วคราว แล้วเปลี่ยนรหัสเองที่ **เมนูบัญชีผู้ใช้ (มุมขวาบน) → 🔒 เปลี่ยนรหัสผ่าน**
   - **ลืมรหัสผ่าน:** Firebase Console ตั้งรหัสให้ผู้อื่นโดยตรงไม่ได้ (ส่งได้แค่อีเมลรีเซ็ต ซึ่งบัญชี username ไม่มีกล่องจดหมาย) ให้ Admin ลบบัญชีนั้นใน Console → Add user ใหม่ด้วยอีเมลเดิม + รหัสใหม่ → ในแอปกด **🔑 รีเซ็ตรหัส → 🔁 ผูกบัญชีใหม่** โปรไฟล์และสิทธิ์เดิมจะกลายเป็นคำเชิญ และผูกกับบัญชีใหม่เมื่อผู้ใช้ล็อกอิน (ประวัติการบันทึกเดิมยังอยู่ครบ)
4. ผู้ใช้ที่เข้าสู่ระบบได้แต่ยังไม่มีโปรไฟล์หรือคำเชิญ จะได้โปรไฟล์ `status: "pending"` ที่ไม่มีสิทธิ์ใด ๆ และเห็นหน้า “รอผู้ดูแลอนุมัติ” Admin กด **✓ เปิดใช้งาน** แล้วหน้าจอของผู้ใช้จะเข้าระบบให้เอง

**บทบาทและสิทธิ์**

| ฟิลด์ | ความหมาย |
|---|---|
| `role: "admin"` | ทำได้ทุกอย่าง จัดการผู้ใช้และข้อมูลมาตรฐาน |
| `role: "pharmacist"` | บันทึก/ดูประวัติทั้งฝ่าย แก้ไข/ลบเฉพาะบันทึกของตัวเอง อัปเดตเคส Pending ของทุกคนได้ |
| `status` | `active` ใช้งานได้, `suspended` ถูกระงับ (ออกจากระบบอัตโนมัติทันที), `pending` รออนุมัติ |
| `permissions.canEditOthers` | แก้ไขบันทึกของผู้อื่น |
| `permissions.canDeleteLogs` | ลบบันทึกของผู้อื่น |
| `permissions.canExportData` | Export CSV / สำรองข้อมูล JSON |
| `allowedWards` | วอร์ดที่บันทึกได้ (ว่าง = ทุกวอร์ด) ส่วนประวัติยังดูได้ทุกวอร์ดเพื่อการส่งเวร |

ถ้าต้องปิดบัญชีถาวร ให้ตั้ง **suspended** ในแอปและ **Disable** บัญชีใน Firebase Console ด้วย

---

## 4. Firestore Security Rules (สรุป)

ไฟล์เต็มอยู่ที่ [`firestore.rules`](./firestore.rules)

- ทุก collection ต้องเข้าสู่ระบบ และมีโปรไฟล์ `ipd_pharm_users/{uid}` ที่ `status == "active"` จึงจะอ่านหรือเขียนได้
- **`ipd_pharm_users`**
  - อ่านได้เฉพาะเอกสารของตัวเอง (uid หรือคำเชิญด้วยอีเมลของตัวเอง) ส่วน Admin อ่านและ list ได้ทั้งหมด
  - เข้าสู่ระบบครั้งแรกสร้างโปรไฟล์ตัวเองได้ 3 แบบเท่านั้น: (1) ผูกจากคำเชิญโดยค่าต้องตรงคำเชิญ (2) อีเมลอยู่ใน `initialAdminEmails()` (3) `pharmacist` + `pending` โดยไม่มีสิทธิ์ใด ๆ
  - ผู้ใช้ทั่วไปแก้ได้เฉพาะ `fullName` / `updatedAt` / `updatedBy` ของตัวเอง **แก้ `role`, `status`, `permissions`, `allowedWards`, `uid`, `email` เองไม่ได้**
  - ตรวจ schema ทั้งหมด (`hasOnly`/`hasAll`, ชนิดข้อมูล, ค่าที่อนุญาต)
- **`ipd_pharm_care_logs`**
  - ผู้ใช้ active อ่านได้ทั้งหมด
  - สร้างได้เมื่อ `recordedByUid == auth.uid`, `createdAt`/`updatedAt == request.time` (`serverTimestamp()`), วอร์ดอยู่ใน `allowedWards` และข้อมูลผ่านการตรวจ schema
  - แก้ไขเต็มรูปแบบได้เมื่อเป็น Admin, เจ้าของบันทึก หรือมี `canEditOthers` และห้ามเปลี่ยน `recordedByUid` / `createdAt`
  - อัปเดตเคส Pending แบบแตะเดียว: ผู้ใช้ active ทุกคนเปลี่ยนได้เฉพาะ `outcomeStatus` เป็น Accepted/Modified/Rejected
  - ลบได้เมื่อเป็น Admin, เจ้าของบันทึก หรือมี `canDeleteLogs`
  - `drpDetails` (แบบฟอร์มตามประเภท DRP เช่น Naranjo) เป็น map ไม่เกิน 15 ประเภท
  - `techChecks` (เช็กลิสต์ประเมินเทคนิคการใช้ยาเทคนิคพิเศษ ก่อน/หลังสอน) เป็น list ไม่เกิน 4 อุปกรณ์
- **`ipd_pharm_soap_notes`** (SOAP Note)
  - ผู้ใช้ active อ่านได้ทั้งหมด · สร้างได้ด้วยเงื่อนไขเดียวกับบันทึก DRP (เจ้าของ, `serverTimestamp()`, วอร์ดที่มีสิทธิ์, ตรวจ schema: S/O/A/P ≤ 3,000 ตัวอักษร)
  - แก้ไขได้เมื่อเป็น Admin, เจ้าของ หรือมี `canEditOthers` (ห้ามเปลี่ยน `an` / `recordedByUid` / `createdAt`) · ลบได้เมื่อเป็น Admin, เจ้าของ หรือมี `canDeleteLogs`
- **กู้คืนจากไฟล์สำรอง**: Admin สร้างบันทึก DRP/SOAP ที่ยังไม่มีในระบบได้โดยคงผู้บันทึกและเวลาเดิม (ยังต้องผ่านการตรวจ schema)
- **`ipd_pharm_audit`** (ประวัติการแก้ไข): ผู้ใช้ active อ่านได้ · สร้างได้เฉพาะในนามตัวเอง (`byUid == auth.uid`, `at == request.time`) · **แก้/ลบไม่ได้** (append-only)
- **`ipd_pharm_settings/master_data`**: ผู้ใช้ active อ่านได้ เขียนได้เฉพาะ Admin
- collection อื่นถูกปฏิเสธทั้งหมด

ทุกกรณีข้างต้นทดสอบกับ Firebase Emulator แล้ว รวมถึงความพยายามยกระดับสิทธิ์ เช่น แก้ role ตัวเอง, ปลอม `recordedByUid`, ปลอมคำเชิญ, ผู้ใช้ pending อ่านข้อมูล และบันทึกลงวอร์ดที่ไม่มีสิทธิ์

---

## 5. Deploy

**GitHub Pages (อัตโนมัติด้วย GitHub Actions):**
1. Settings → Pages → **Source: GitHub Actions** (ตั้งครั้งเดียว)
2. ทุกครั้งที่ merge/push เข้า `main` → workflow `.github/workflows/deploy-pages.yml` จะ build CSS, ประทับเลขเวอร์ชัน และ deploy ให้เอง (ดูสถานะที่แท็บ **Actions**)
3. แอปอยู่ที่ `https://<user>.github.io/<repo>/` (ทุก path เป็น relative จึงใช้ใน subdirectory ได้) และต้องเพิ่ม `<user>.github.io` ใน Authorized domains

**Firestore Rules (อัตโนมัติด้วย GitHub Actions — ไม่บังคับ):**
workflow `.github/workflows/deploy-rules.yml` จะ deploy `firestore.rules` ทุกครั้งที่ไฟล์นี้เปลี่ยนใน `main` (หรือกดรันเองที่แท็บ Actions) — ถ้ายังไม่ตั้ง secret จะข้ามไปเฉย ๆ
1. Google Cloud Console (โปรเจกต์ Firebase เดียวกัน) → IAM & Admin → **Service Accounts** → Create service account
2. ให้ role **Firebase Rules Admin** (`roles/firebaserules.admin`) และ **Service Usage Consumer** (`roles/serviceusage.serviceUsageConsumer`)
3. แท็บ Keys → Add key → **JSON** → ดาวน์โหลดไฟล์
4. GitHub repo → Settings → Secrets and variables → Actions → **New repository secret** ชื่อ `FIREBASE_SERVICE_ACCOUNT` วางเนื้อหาไฟล์ JSON ทั้งหมด แล้วลบไฟล์ในเครื่องทิ้ง

**สำรองข้อมูลอัตโนมัติ (Firestore Scheduled Backup — ต้องใช้แพ็กเกจ Blaze):**
Firebase Console → Firestore Database → แท็บ **Disaster Recovery / Backups** → สร้าง backup schedule แบบ Daily (เก็บได้สูงสุด 7 วัน) หรือ Weekly (สูงสุด 14 สัปดาห์) — กู้คืนเป็นฐานข้อมูลใหม่ได้จากหน้าเดียวกัน
หรือใช้ CLI: `gcloud firestore backups schedules create --database='(default)' --recurrence=daily --retention=7d`
นอกจากนี้ Admin ยังส่งออก JSON (หน้าตั้งค่า → สำรองข้อมูล) และ **กู้คืนจากไฟล์ JSON** ได้ในแอป (เพิ่มเฉพาะรายการที่ยังไม่มี ไม่เขียนทับ)

**Firebase Hosting:**
```bash
npx firebase-tools login
npx firebase-tools deploy --only hosting,firestore:rules --project <PROJECT_ID>
```

ต้องเสิร์ฟผ่าน **HTTPS** (หรือ `localhost`) จึงจะติดตั้ง PWA และใช้ Service Worker ได้

**เลขเวอร์ชัน:** ไม่ต้องแก้ด้วยมือ — ตอน deploy ผ่าน GitHub Actions ระบบตั้งเวอร์ชันเป็น `<major.minor จาก package.json>.<ลำดับการ deploy>` (เช่น `1.0.7`) ลงใน `CACHE_VERSION` (`sw.js`) และ `APP_VERSION` (แท็บตั้งค่า) ผู้ใช้จะเห็นแจ้งเตือน “มีเวอร์ชันใหม่ → อัปเดตเลย” ถ้าจะขึ้นเวอร์ชันหลัก/รอง ให้แก้ `version` ใน `package.json` (Firebase Hosting ด้วยคำสั่งด้านบนไม่ประทับเวอร์ชันอัตโนมัติ)

---

## 6. ติดตั้งแอป (PWA)

- **Android (Chrome):** ปุ่ม 📲 ในแอป หรือเมนู ⋮ → ติดตั้งแอป
- **iPhone/iPad (Safari):** ปุ่มแชร์ → “เพิ่มไปยังหน้าจอโฮม”
- **Windows/macOS (Chrome/Edge):** ปุ่ม 📲 ในแอป หรือไอคอน ⊕ ที่แถบที่อยู่

**🖥️ คอมพิวเตอร์ส่วนกลางของโรงพยาบาล:** ไม่ต้องติ๊ก “จดจำการเข้าสู่ระบบ” (ระบบใช้ session ของแท็บนี้เท่านั้น) และกด **ออกจากระบบ** ทุกครั้งหลังเลิกเวร ตอนออกจากระบบ แอปจะล้าง Firestore cache ในเครื่องให้ด้วย

---

## 7. ฟีเจอร์ด้านความเสถียร

- จับ `error` / `unhandledrejection` ทั้งหมด แสดง toast ภาษาไทยและเก็บ log ล่าสุด 40 รายการไว้ที่แท็บตั้งค่า → ข้อมูลวินิจฉัย (คัดลอกส่งผู้ดูแลได้)
- แสดงสถานะ `navigator.onLine` + สถานะซิงค์ของ Firestore (`fromCache`, `hasPendingWrites`) บน header กดดูรายละเอียดได้ ปุ่ม ⟳ สั่งเชื่อมต่อใหม่ (`disableNetwork` → `enableNetwork` แล้ว subscribe ใหม่)
- การบันทึกขณะออฟไลน์ตอบสนองทันที แสดงป้าย “⏳ รอซิงค์ขึ้นระบบ” และกันการแก้ไข/ลบรายการที่ยังไม่ซิงค์
- `onSnapshot` เริ่มหลังยืนยันตัวตนและโปรไฟล์ active แล้วเท่านั้น และถูกยกเลิกทั้งหมดเมื่อออกจากระบบ สลับบัญชี หรือสลับ Demo Mode
- โปรไฟล์ถูกติดตามแบบ realtime: ถูกระงับแล้วออกจากระบบทันที เมื่อสิทธิ์เปลี่ยน UI ก็ปรับตาม (ไม่เชื่อค่าที่ยังไม่ได้ยืนยันจากเซิร์ฟเวอร์)
- วันที่ default ใช้เวลาเครื่อง (`getFullYear/getMonth/getDate`) ช่วง 00:00–06:59 น. จึงไม่บันทึกเป็นวันก่อนหน้า
- ทุกข้อความจากผู้ใช้ผ่าน `escapeHtml()` ก่อนแสดงผล และ CSV ป้องกัน formula injection
- กราฟถูก `destroy()` ก่อนสร้างใหม่ทุกครั้ง
- การหารทั้งหมดป้องกันการหารด้วยศูนย์ (แสดง “–”)

---

## 8. สำหรับนักพัฒนา

```bash
npm install            # tailwindcss + chart.js (dev เท่านั้น)
npm run build:css      # คอมไพล์ css/tailwind.css ใหม่ (ต้องรันทุกครั้งที่เพิ่ม class ใหม่ใน index.html หรือ js/*.js)
npm run vendor:chart   # คัดลอก Chart.js จาก node_modules ไปที่ vendor/
```

**ทดสอบกับ Firebase Emulator (ไม่แตะข้อมูลจริง):**
```bash
npx firebase-tools emulators:start --only auth,firestore --project demo-ipd
# ใส่ค่า firebaseConfig อะไรก็ได้ที่ไม่ใช่ placeholder (projectId: "demo-ipd") แล้วเปิด
# http://localhost:8080/?emulator=1   ← เชื่อม emulator เฉพาะ localhost + ?emulator=1 เท่านั้น
```

**การแก้ปัญหาที่พบบ่อย**

| อาการ | วิธีแก้ |
|---|---|
| `auth/unauthorized-domain` | เพิ่มโดเมนใน Authentication → Settings → Authorized domains |
| `auth/operation-not-allowed` | เปิด Email/Password ใน Sign-in method |
| ล็อกอินแล้วขึ้น “รอผู้ดูแลอนุมัติ” | Admin กด ✓ เปิดใช้งาน หรือสร้างคำเชิญด้วย username นั้นก่อน |
| `permission-denied` ตอนบันทึก | ตรวจ `status`, `allowedWards` และว่า Publish `firestore.rules` ล่าสุดแล้ว |
| Admin คนแรกไม่ได้สิทธิ์ admin | อีเมลใน `INITIAL_ADMIN_EMAILS` กับ `initialAdminEmails()` ต้องตรงกันและเป็นตัวพิมพ์เล็ก |
| ไม่เห็นเวอร์ชันใหม่ | เปลี่ยน `CACHE_VERSION` ใน `sw.js` แล้วกด “อัปเดตเลย” |
