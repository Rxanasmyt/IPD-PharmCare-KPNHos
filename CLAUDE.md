# กติกาของโปรเจกต์ IPD PharmCare Log

- **ห้าม merge เข้า `main` เอง** — ทุกครั้งที่ปรับปรุงเสร็จ ให้ถามผู้ใช้ก่อนทุกครั้ง แม้จะเป็นงานเล็ก (รวมถึงการสร้าง/merge Pull Request เข้า `main`)
- ไม่แก้ในส่วนที่ไม่ได้สั่ง
- ไม่ต้องแก้เลขเวอร์ชันด้วยมือ: เมื่อ merge เข้า `main` แล้ว `.github/workflows/deploy-pages.yml` จะ deploy ขึ้น GitHub Pages และประทับเวอร์ชัน (`CACHE_VERSION` ใน `sw.js`, `APP_VERSION` ใน `js/settings-admin.js`) ให้อัตโนมัติ
- ถ้าจะขึ้นเวอร์ชันหลัก/รอง (major/minor) ให้แก้ `version` ใน `package.json` เช่น `1.1.0` แล้วเลขท้ายจะนับต่อจากลำดับการ deploy
