# SPEC_AGY_R3_STATION — ขึ้นระบบ: ลิงก์จุดสแกน + ขั้นตรวจสอบก่อนเก็บ

ผู้ทำ: Antigravity · ผู้ตรวจ: Claude · รายงานที่: `exam-tracker/docs/REPORT_AGY_R3_STATION.md`
กฎเหล็กเหมือน `SPEC_AGY_DEPLOY.md` (ห้ามอ่าน/พิมพ์ค่าลับ, ทุกขั้นที่เปลี่ยนระบบจริงถามครูก่อน)

## สิ่งที่เปลี่ยน (Claude ทำและทดสอบใน emulator แล้ว)
- สถานะใหม่: `RETURNED_CENTER → VERIFIED (ผ่าน) | FLAGGED (ไม่ผ่าน + เหตุผล)`, `FLAGGED → VERIFIED`, ครูรับไปตรวจได้เฉพาะ `VERIFIED`
- ลิงก์จุดสแกน: แอดมินสร้างใน `admin-import.html` → `scan.html?key=…` ไม่ต้องล็อกอิน ได้สิทธิ์กองกลางชื่อ `ST:<ชื่อจุด>` ผู้สแกนเลือกชื่อตัวเอง (บันทึกใน event)
- Backend: `POST /api/exam/station-link` (แอดมิน), `POST /api/exam/station-token` — branch `feat/exam-station-link` ของ TeacherHub-Backend

## ขั้นตอน
1. **Backend:** pytest ต้องผ่าน 31/31 → merge `feat/exam-station-link` → `main` → push (Cloud Build) → ทดสอบ `POST /api/exam/station-token` ด้วย `{"key":"xxxxxxxxxxxx"}` ต้องได้ 401
   - (ไม่บังคับ) ตั้ง env `EXAM_STATION_EPOCH=1` — ใช้ยกเลิกลิงก์ทุกอันโดยเปลี่ยนเป็นค่าใหม่
2. **Rules:** `firebase emulators:exec --only firestore --project demo-ptnk-exam "node --test exam-tracker/tests/rules/rules.test.mjs"` ต้องผ่าน 19/19 → `firebase deploy --only firestore:rules --project tradesimschool` (จาก `AssessmentHub/`)
   - ⚠️ deploy rules **หลัง** push เว็บ หรือพร้อมกัน — หน้าเว็บเก่าใช้ขั้น ④ จาก `RETURNED_CENTER` ซึ่งกฎใหม่ไม่อนุญาตแล้ว
3. **เว็บ:** push `main` ของ AssessmentHub (ครูอนุมัติก่อน)
4. **Smoke test บนเว็บจริง** (ภาค 691 ข้อมูลทดสอบ, ภาพหน้าจอลง `docs/img/r3/`):
   - แอดมินสร้างลิงก์จุด "ทดสอบ" อายุ 1 วัน
   - เปิดลิงก์ในหน้าต่างไม่ระบุตัวตน (ไม่ได้ล็อกอิน) → เลือกชื่อผู้สแกน → ② จ่ายซอง → ③ รับคืน → ③.5 ผ่าน 1 ซอง / ไม่ผ่าน 1 ซอง (ใส่เหตุผล) → ④ ซองที่ผ่านได้, ซองไม่ผ่านถูกปฏิเสธ
   - ดู `events` ว่า `by_teaccode = ST:ทดสอบ` และ `by_name` มีชื่อผู้สแกน
   - ลบข้อมูลภาค 691 หลังทดสอบ (ถามครูก่อน)
