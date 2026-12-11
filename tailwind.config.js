/**
 * Tailwind CSS config — IPD PharmCare Log
 * คอมไพล์ล่วงหน้าเป็น ./css/tailwind.css (npm run build:css) เพื่อให้ทำงานแบบออฟไลน์ได้ใน PWA
 * ถ้าเพิ่ม class ใหม่ใน index.html หรือ js/*.js ให้รัน `npm run build:css` ใหม่ทุกครั้ง
 */
module.exports = {
  content: ["./index.html", "./js/**/*.js"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '"IBM Plex Sans Thai"', "system-ui", "-apple-system", "Segoe UI", "Tahoma", "sans-serif"],
        thai: ['"IBM Plex Sans Thai"', '"Plus Jakarta Sans"', "system-ui", "Tahoma", "sans-serif"],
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
