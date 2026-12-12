/**
 * Tailwind CSS config — IPD PharmCare Log
 * คอมไพล์ล่วงหน้าเป็น ./css/tailwind.css (npm run build:css) เพื่อให้ทำงานแบบออฟไลน์ได้ใน PWA
 * ถ้าเพิ่ม class ใหม่ใน index.html หรือ js/*.js ให้รัน `npm run build:css` ใหม่ทุกครั้ง
 */
module.exports = {
  content: ["./index.html", "./js/**/*.js"],
  // :hover เฉพาะอุปกรณ์ที่มีเมาส์ — กันสถานะ hover ค้างบนจอสัมผัสหลังแตะ
  future: { hoverOnlyWhenSupported: true },
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '"IBM Plex Sans Thai"', "system-ui", "-apple-system", "Segoe UI", "Tahoma", "sans-serif"],
        thai: ['"IBM Plex Sans Thai"', '"Plus Jakarta Sans"', "system-ui", "Tahoma", "sans-serif"],
        display: ['"Sora"', '"Bai Jamjuree"', '"IBM Plex Sans Thai"', "system-ui", "sans-serif"],
      },
      colors: {
        // teal โทนโลโก้ รพ.กรงปินัง — ใช้ 700 ขึ้นไปกับตัวหนังสือ/ปุ่มที่มีข้อความขาว (ผ่าน WCAG AA)
        brand: {
          50: "#E6F6F4", 100: "#C7ECE8", 200: "#A8DDD7", 300: "#6FC9C0", 400: "#35B6AC",
          500: "#10A79E", 600: "#0E8E88", 700: "#0E7C78", 800: "#0A6F6C", 900: "#0A5A57",
        },
        peach: { 100: "#FFE4D8", 300: "#F5A98C", 700: "#B4532F" },
      },
      transitionTimingFunction: {
        snappy: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      },
      boxShadow: {
        card: "0 1px 2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(15, 23, 42, 0.04)",
        lift: "0 8px 24px -12px rgba(15, 23, 42, 0.18)",
      },
    },
  },
  plugins: [],
};
