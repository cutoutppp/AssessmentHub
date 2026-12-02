# รันระบบจัดสอบในเครื่อง (ไม่แตะข้อมูลจริง)

ต้องมี: Java 21 (`winget install Microsoft.OpenJDK.21`), Firebase CLI (`npm i -g firebase-tools`), Python + `pip install -r TeacherHub-Backend/requirements.txt`

เปิด 3 หน้าต่าง PowerShell:

1. **Firebase Emulator** (Firestore :8080, Auth :9099) — จากโฟลเดอร์ `AssessmentHub`
   ```powershell
   firebase emulators:start --only "firestore,auth" --project demo-ptnk-exam
   ```
2. **Backend** — จากโฟลเดอร์ `TeacherHub-Backend`
   ```powershell
   $env:FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099'; $env:FIREBASE_PROJECT_ID='demo-ptnk-exam'; $env:EXAM_CENTER_TEACCODES='440'; python -m uvicorn main:app --port 8000
   ```
3. **เว็บ** — จากโฟลเดอร์ `AssessmentHub`
   ```powershell
   python -m http.server 8765
   ```
   เปิด <http://localhost:8765/exam-tracker/admin-import.html>

เมื่อเปิดจาก `localhost` หน้าเว็บจะต่อ Emulator + Backend ในเครื่องเอง (`ExamCore.LOCAL`) · project `demo-ptnk-exam` เป็นโปรเจกต์จำลอง ข้อมูลหายเมื่อปิด emulator

## หน้าเว็บ
| หน้า | ใช้ทำอะไร | สิทธิ์ |
|---|---|---|
| `admin-import.html` | นำเข้าตารางสอบ + ตรวจชน | แอดมิน |
| `intake.html?term=692` | รอบ 0 รับต้นฉบับ (สแกน/พิมพ์รหัสวิชา) | แอดมิน/กองกลาง |
| `cover.html?term=692` | พิมพ์ใบปกชุดข้อสอบ 1 ห้อง = 1 แผ่น A4 | ใครก็เปิดได้ (อ่านอย่างเดียว) |

> ⚠️ ทดสอบด้วย Chrome จริง — Browser pane ในแอป Claude ที่ถูกซ่อนจะทำให้ Firestore ค้าง (เป็นข้อจำกัดของ pane ไม่ใช่ของระบบ; Chrome โหลด 305 ซองใน 0.2 วินาที)
> ซองรายห้องโหลด**ทีละวัน**เสมอ — listener ทั้งภาค (880 ซอง) ค้างบน emulator

## เทสต์
```powershell
node --test exam-tracker/tests/exam-core.test.js
firebase emulators:exec --only firestore --project demo-ptnk-exam "node --test exam-tracker/tests/rules/rules.test.mjs"
```
(ครั้งแรก: `cd exam-tracker/tests/rules; npm install`)
Backend: `cd TeacherHub-Backend; python -m pytest tests -q`

## หน้าเว็บค้างกับ emulator
ใน emulator การเชื่อมต่อแบบ WebChannel ของ Firestore ค้างหลังคำสั่งแรก จึงตั้ง `experimentalForceLongPolling` เฉพาะตอนรันในเครื่อง (`exam-db.js`, ตัวแปร `LOCAL`) — ระบบจริงไม่ได้ใช้ค่านี้
