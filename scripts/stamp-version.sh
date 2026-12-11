#!/usr/bin/env bash
# ประทับเลขเวอร์ชันลงไฟล์แอปตอน deploy (ใช้ใน GitHub Actions)
#   ./scripts/stamp-version.sh <โฟลเดอร์เว็บ> <เวอร์ชัน>
# - sw.js           → CACHE_VERSION = "ipd-pharmcare-v<เวอร์ชัน>"  (ผู้ใช้จะเห็นแจ้งเตือนอัปเดต)
# - settings-admin  → APP_VERSION = "<เวอร์ชัน>"                   (แสดงในแท็บตั้งค่า)
set -euo pipefail
DIR="$1"; VERSION="$2"
[[ "$VERSION" =~ ^[0-9A-Za-z.+-]+$ ]] || { echo "invalid version: $VERSION" >&2; exit 1; }
sed -i -E "s/^const CACHE_VERSION = \"[^\"]*\";/const CACHE_VERSION = \"ipd-pharmcare-v${VERSION}\";/" "$DIR/sw.js"
sed -i -E "s/^const APP_VERSION = \"[^\"]*\";/const APP_VERSION = \"${VERSION}\";/" "$DIR/js/settings-admin.js"
grep -q "^const CACHE_VERSION = \"ipd-pharmcare-v${VERSION}\";" "$DIR/sw.js" || { echo "stamp failed: sw.js" >&2; exit 1; }
grep -q "^const APP_VERSION = \"${VERSION}\";" "$DIR/js/settings-admin.js" || { echo "stamp failed: settings-admin.js" >&2; exit 1; }
echo "stamped version ${VERSION}"
