# SPEC_AGY_DEPLOY — ขึ้นระบบจัดสอบบน Firebase จริง (tradesimschool)

ผู้ทำ: Antigravity · ผู้ตรวจ: Claude · เป้าหมายเสร็จ: 5 ธ.ค. 2569
รายงานผลที่: `exam-tracker/docs/REPORT_AGY_DEPLOY.md`

## กฎเหล็ก
- **ห้ามอ่าน แก้ คัดลอก หรือพิมพ์** เนื้อหาไฟล์ `.env*`, `*credentials*.json`, service-account key ใด ๆ — ตั้งค่าลับผ่านคอนโซล/คำสั่งที่รับค่าจากครูเท่านั้น
- ห้ามแตะ billing (เปลี่ยนแพ็กเกจ/ผูกบัตร) — ครูทำเอง
- ทุกขั้นที่เปลี่ยนระบบจริง (deploy, IAM, เขียนข้อมูล) ให้ **แจ้งครูและรอคำยืนยันก่อน**
- ห้ามขยายขอบเขตเกินเอกสารนี้

## ขั้นที่ 0 — ครูทำเอง (ก่อนเริ่ม)
- อัปเกรด `tradesimschool` เป็น Blaze, ผูก billing account ที่มีเครดิต, ตรวจว่าเครดิตใช้กับ Firestore ได้
- ตั้ง Budget alert (เช่น 300 บาท) แจ้งทางอีเมล

## ขั้นที่ 1 — สำรองกฎเดิม
1. ดาวน์โหลด Firestore rules ที่ใช้งานอยู่ตอนนี้ (Console → Firestore → Rules) บันทึกเป็น `scratch/firestore.rules.live-backup` (gitignored)
2. diff กับ `AssessmentHub/firestore.rules` แล้วระบุในรายงาน: มี collection ไหนในกฎเดิมที่ **ไม่มี** ในไฟล์ใหม่บ้าง → ถ้ามี **หยุดและแจ้ง Claude** ห้าม deploy

## ขั้นที่ 2 — IAM สำหรับออก token
1. หา service account ของ Firebase Admin SDK ใน project `tradesimschool`
2. หา service account ที่รัน Cloud Run `teacherhub-backend` (project 324760995892)
3. ให้ข้อ 2 มีบทบาท **Service Account Token Creator** บนข้อ 1 (ยืนยันกับครูก่อนกด)

## ขั้นที่ 3 — Backend
1. merge branch `feat/exam-firebase-token` ของ `TeacherHub-Backend` ตามที่ครูอนุมัติ
2. Cloud Run env: `FIREBASE_PROJECT_ID=tradesimschool`, `FIREBASE_SIGNER_SA=<อีเมล SA ขั้น 2.1>`, `EXAM_CENTER_TEACCODES=<รหัสครูกองกลาง ครูกำหนด>`
3. ตรวจว่า `JWT_SECRET_KEY` ตั้งไว้แล้ว (ดูแค่ว่ามี/ไม่มี ห้ามพิมพ์ค่า)
4. deploy แล้วทดสอบ: `POST /api/exam/firebase-token` ไม่มี token → ต้องได้ 401

## ขั้นที่ 4 — Rules
1. ก่อน deploy รันเทสต์ (ต้องผ่าน 16/16):
   `firebase emulators:exec --only firestore --project demo-ptnk-exam "node --test exam-tracker/tests/rules/rules.test.mjs"`
2. จากโฟลเดอร์ `AssessmentHub/` เท่านั้น: `firebase deploy --only firestore:rules --project tradesimschool`
3. เปิดระบบเดิมเช็กว่ายังทำงาน: แบบประเมินการจัดสอบ, TestBlueprint, Asset Allocation (บันทึกผลในรายงาน)

## ขั้นที่ 5 — ข้อมูลทดสอบ + smoke test
1. ครู (แอดมิน) นำเข้าข้อมูลภาค **691 (ข้อมูลเก่า 1/69)** ผ่าน `exam-tracker/admin-import.html` บนเว็บจริง
2. ทดสอบตามลำดับ บันทึกภาพหน้าจอทุกข้อ:
   - `submit.html?term=691` ล็อกอินครูทั่วไป → ส่ง 1 วิชา → สถานะเปลี่ยน
   - `scan.html?step=dispatch&term=691` บัญชีกองกลาง → สแกน QR จากใบปะหน้า → จ่ายซอง → ยกเลิกล่าสุด
   - ครูทั่วไปเปิด `scan.html?step=dispatch` → ต้องถูกปฏิเสธ
   - `cover.html?term=691` พิมพ์ 1 แผ่นเป็น PDF
3. ดูการใช้งาน Firestore (reads/writes) ใน Console หลังทดสอบ แนบตัวเลขในรายงาน
4. ลบข้อมูลภาค 691 หลังทดสอบเสร็จ (ถามครูก่อน)

## เกณฑ์ผ่าน
- รายงานมี: diff กฎ, ผลเทสต์ 16/16, ผล 401, ภาพหน้าจอขั้น 5 ครบ, ตัวเลขการใช้งาน
- ระบบเดิมทั้ง 3 ตัวยังใช้งานได้หลัง deploy rules
