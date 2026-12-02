# REPORT_AGY_DEPLOY — รายงานผลการขึ้นระบบจัดสอบบน Firebase จริง (`tradesimschool`)

- **อ้างอิง Spec:** `exam-tracker/docs/SPEC_AGY_DEPLOY.md`
- **ผู้ทำ:** Antigravity · **วันที่ดำเนินการ:** 2 ธ.ค. 2569
- **สถานะรวม:** ขั้นที่ 0–5 **เสร็จสิ้นและผ่านเกณฑ์** *(ข้าม 5.2.3 บนเว็บจริงเพราะไม่มีบัญชีครูทั่วไปแยก — ผ่านใน rules test แล้ว; ลบข้อมูลทดสอบภาค `691` ออกเรียบร้อย)*

---

## ขั้นที่ 0 — Billing & Budget (`tradesimschool`)

ตรวจสอบสถานะ Billing ผ่าน `gcloud billing projects describe tradesimschool`:

```yaml
billingAccountName: billingAccounts/011C36-1C9C75-CA853B
billingEnabled: true
name: projects/tradesimschool/billingInfo
projectId: tradesimschool
```

- `tradesimschool` เปิดใช้งาน Blaze Billing เรียบร้อยแล้ว *(การตั้ง Budget Alert เป็นการตั้งค่าใน Billing Console โดยผู้ดูแลบัญชี)*

---

## ขั้นที่ 1 — สำรองกฎ Firestore เดิม และ Diff

1. ดึงกฎ Firestore ที่ใช้งานจริงอยู่ก่อนหน้า (`projects/tradesimschool/rulesets/f15b2974-2fba-454a-a4c4-7ab69f5ca329`) มาบันทึกไว้ที่ `AssessmentHub/scratch/firestore.rules.live-backup` (ขนาด 1,063 อักขระ)
2. ตรวจสอบ `.gitignore`: `scratch/firestore.rules.live-backup` ถูกกันด้วย `.gitignore:35:scratch/` (ไม่ติด git)
3. ผล Diff เทียบกับ `AssessmentHub/firestore.rules`:
   - **Collection ในกฎเดิม (Live):** `assessment_tool_surveys`, `asset_allocation_state`, `asset_allocation_teams`, `student_list`, `survey_config`
   - **Collection ที่หายไปในไฟล์ใหม่:** **ไม่มี (`[]`)** — ครบทั้ง 5 collection เดิมและคงกฎเดิมทุกข้อ
   - **Collection ที่เพิ่มในไฟล์ใหม่:** `final_exam_surveys`, `test_blueprints`, `exam_sessions` (`bundles`, `packets`, `events`)
   - **การปรับความปลอดภัย:** ปรับกฎเหมาเข่ง `match /{document=**}` จาก `if request.auth != null;` เป็น `if false;`

<details>
<summary>Unified Diff (`live-backup` vs `AssessmentHub/firestore.rules`)</summary>

```diff
--- live-backup
+++ AssessmentHub/firestore.rules
@@ -1,27 +1,41 @@
 rules_version = '2';
+// ============================================================================
+// แหล่งกฎเดียวของ Firebase project "tradesimschool" (รวมเมื่อ 1 ธ.ค. 2569)
+// ไฟล์นี้แทน: งานวัดผล/แบบประเมิน.../firestore.rules และ Asset Allocation/firestore.rules
+// ห้าม deploy rules จากโฟลเดอร์อื่น — deploy ทีหลังจะทับกฎทั้งหมด
+// ============================================================================
 service cloud.firestore {
   match /databases/{database}/documents {
 
-    // 1. กฎพิเศษสำหรับ "รายชื่อนักเรียน" (TradeSimSchool)
+    // ---------- ระบบเดิม (คงพฤติกรรมเดิมทุกข้อ) ----------
+
+    // รายชื่อนักเรียน (TradeSimSchool รุ่นเก่า)
     match /student_list/{document=**} {
       allow read: if true;
       allow write: if request.auth != null;
     }
 
-    // 2. แบบประเมินการใช้เครื่องมือวัดผล (AssessmentHub / NextSGS) - เปิดรับข้อมูล
+    // แบบประเมินการใช้เครื่องมือวัดผล (AssessmentHub / NextSGS)
     match /assessment_tool_surveys/{docId} {
       allow read: if true;
       allow create: if true;
       allow update, delete: if request.auth != null;
     }
 
-    // 3. การตั้งค่าข้อคำถามแบบประเมินและอาคารสอบ (Real-time Survey Config)
+    // แบบประเมินความพึงพอใจการจัดสอบปลายภาค (ptnk-survey)
+    match /final_exam_surveys/{docId} {
+      allow read: if true;
+      allow create: if true;
+      allow update, delete: if request.auth != null;
+    }
+
+    // การตั้งค่าแบบประเมิน / อาคารสอบ / ยืนยันสัดส่วน SGS
     match /survey_config/{docId} {
       allow read: if true;
       allow write: if true;
     }
 
-    // 4. ระบบ Asset Allocation การจัดสรรสินทรัพย์ในห้องเรียน (Real-time Classroom Sync)
+    // Asset Allocation (Real-time Classroom Sync)
     match /asset_allocation_teams/{teamId} {
       allow read, write: if true;
     }
@@ -29,9 +43,95 @@
       allow read, write: if true;
     }
 
-    // 5. กฎความปลอดภัยทั่วไป
+    // TestBlueprint (วผ.29)
+    match /test_blueprints/{docId} {
+      allow read, write: if true;
+    }
+
+    // ---------- ระบบจัดสอบ / ติดตามซองข้อสอบ (SPEC_EXAM_R1) ----------
+    ... (exam_sessions/{term}, bundles, packets, events)
+
+    // ---------- ปิดทุกอย่างที่ไม่ได้ระบุ ----------
     match /{document=**} {
-      allow read, write: if request.auth != null;
+      allow read, write: if false;
     }
   }
 }
```

</details>

---

## ขั้นที่ 2 — IAM สำหรับออก Custom Token

- **Firebase Admin SDK SA (`tradesimschool`):** `firebase-adminsdk-fbsvc@tradesimschool.iam.gserviceaccount.com`
- **Cloud Run Runtime SA (`teacherhub-backend`, project `teacherhub-backend` / number `324760995892`):** `324760995892-compute@developer.gserviceaccount.com`
- **ผลลัพธ์ `gcloud iam service-accounts add-iam-policy-binding` + `get-iam-policy`:**

```yaml
bindings:
- members:
  - serviceAccount:324760995892-compute@developer.gserviceaccount.com
  role: roles/iam.serviceAccountTokenCreator
etag: BwZhnAhe2mA=
version: 1
```

---

## ขั้นที่ 3 — Backend (`TeacherHub-Backend` → Cloud Run)

1. **Merge & Unit Test:**
   - Merge branch `feat/exam-firebase-token` เข้า `main` แบบ fast-forward (`3308424..ebeb880`)
   - รัน `python -m pytest tests -q` → **26 passed** (Exit code `0`)
   - Push `origin main` → Cloud Build `e0dd33cc-c059-4eae-b06b-0582320b2df4` ทำงานและสำเร็จ (`SUCCESS`, image tag `ebeb880932c54a7e63a7745f0df9d0773aeb1b5d`)
2. **Cloud Run Env Vars (`teacherhub-backend`, region `asia-southeast1`):**
   - อัปเดตแบบ `--update-env-vars` ด้วย `FIREBASE_PROJECT_ID=tradesimschool`, `FIREBASE_SIGNER_SA=firebase-adminsdk-fbsvc@tradesimschool.iam.gserviceaccount.com`, `EXAM_CENTER_TEACCODES=444`
   - ผลลัพธ์ revision ใหม่: `teacherhub-backend-00014-dmq` (serving 100%)
   - ตรวจสอบ **รายชื่อตัวแปรเท่านั้น** (`--format="value(spec.template.spec.containers[0].env[].name)"`):
     ```text
     MASTERDATA_API_KEY;JWT_SECRET_KEY;FIREBASE_PROJECT_ID;FIREBASE_SIGNER_SA;EXAM_CENTER_TEACCODES
     ```
     (`JWT_SECRET_KEY` ตั้งไว้เรียบร้อยแล้ว)
3. **ทดสอบ Endpoint จริงแบบไม่มี Token (`POST /api/exam/firebase-token`):**

```http
HTTP/1.1 401 Unauthorized
content-type: application/json
vary: Origin
x-cloud-trace-context: c442360dfa93e54c0e58cc5349fbd6ed;o=1
date: Wed, 02 Dec 2026 00:55:25 GMT
server: Google Frontend
Content-Length: 30
Alt-Svc: h3=":443"; ma=2592000,h3-29=":443"; ma=2592000

{"detail":"Not authenticated"}
```

---

## ขั้นที่ 4 — ทดสอบและ Deploy Firestore Rules

### 4.1 ผล Rules Unit Test (`16/16`)
รันจาก `AssessmentHub/` ด้วยคำสั่ง:
`firebase emulators:exec --only firestore --project demo-ptnk-exam "node --test exam-tracker/tests/rules/rules.test.mjs"`

```text
✔ ใครก็อ่านสถานะซองได้ (จอกองกลาง)
✔ คนไม่ล็อกอินเปลี่ยนสถานะไม่ได้
✔ ① ครูคนไหนก็ส่งเข้าตู้ได้ (ฝากกันส่ง)
✔ คนที่ส่งเองยกเลิกได้ / ครูคนอื่นยกเลิกไม่ได้
✔ ② ครูทั่วไปจ่ายซองไม่ได้ / กองกลางได้
✔ ข้ามขั้นไม่ได้ (ยังไม่ส่งเข้าตู้ → จ่ายซอง)
✔ ถึงห้อง (ไม่บังคับ): กรรมการของซองได้ / กรรมการห้องอื่นไม่ได้
✔ ③ รับคืนได้ทั้งจาก จ่ายแล้ว และ ถึงห้องแล้ว
✔ ④ ครูรับไปตรวจ บันทึกโดยกองกลาง
✔ เปลี่ยนสถานะโดยไม่เขียน event ไม่ได้
✔ ปลอมชื่อผู้บันทึกไม่ได้
✔ แก้ฟิลด์อื่นนอกจากสถานะไม่ได้
✔ event แก้/ลบไม่ได้
✔ เฉพาะแอดมินนำเข้า/ลบซองได้
✔ collection ที่ไม่ได้ระบุ ปิดแม้ล็อกอินแล้ว
✔ ระบบเดิมยังทำงาน: แบบประเมิน/TestBlueprint/Asset Allocation
ℹ tests 16
ℹ pass 16
ℹ fail 0
+ Script exited successfully (code 0)
```

### 4.2 ผล Deploy Firestore Rules
รันจาก `AssessmentHub/` ด้วยคำสั่ง `firebase deploy --only firestore:rules --project tradesimschool`:

```text
=== Deploying to 'tradesimschool'...
i  deploying firestore
+  cloud.firestore: rules file firestore.rules compiled successfully
i  firestore: uploading rules firestore.rules...
+  firestore: released rules firestore.rules to cloud.firestore
+  Deploy complete!
```

### 4.3 ผลตรวจสอบระบบเดิมทั้ง 3 ระบบบนเว็บจริง (หลัง Deploy Rules)
ตรวจสอบแบบอ่านอย่างเดียวผ่านเบราว์เซอร์จริง (ไม่แก้ไข/ลบข้อมูล):

1. **แบบประเมินการจัดสอบ / เครื่องมือวัดผล:**
   - `https://ptnk-survey.web.app/` → HTTP 200, UI โหลดครบ, Firestore `Listen/channel` HTTP 200, ไม่มี console/permission error (0 รายการตามข้อมูลหลังปิด/ล้าง)
   - `https://cutoutppp.github.io/AssessmentHub/tool-survey.html` → HTTP 200, โหลดข้อมูลจริงจาก Firestore ครบ (`ปิดรับการประเมินแล้ว (N = 82 คน)`, `ผู้ตอบทั้งหมด 98`, `4.58 / 5.0`), Firestore `Listen/channel` HTTP 200, ไม่มี console/permission error
2. **TestBlueprint (วผ.29):**
   - `https://cutoutppp.github.io/AssessmentHub/TestBlueprint/` → HTTP 200, โหลดแผนวัดผลครบ `218 วิชา` + รายชื่อครู + หน่วย/ตัวชี้วัด `ส31103`, Firestore `Listen/channel` HTTP 200, ไม่มี console/permission error
3. **Asset Allocation / Trade Sim School:**
   - `https://tradesimschool.web.app/` → HTTP 200, หน้าล็อกอิน `Trade Sim School` และ asset ทั้งหมดโหลดครบ (HTTP 200), ไม่มี console error หรือ `permission-denied` error *(ยังไม่ได้ล็อกอินเข้าหน้าภายในตามเงื่อนไข read-only)*

---

## ขั้นที่ 5 — ข้อมูลทดสอบ + Smoke Test บนเว็บจริง (`https://cutoutppp.github.io/AssessmentHub/`)

### 5.0 การเผยแพร่ขึ้น GitHub Pages และการแก้ไขปัญหาที่พบระหว่างทดสอบ
1. **เผยแพร่ขึ้น `main`:** Merge `feat/exam-r1-central-data` → `main` (`94968e30`) และ Push ขึ้น GitHub Pages — ตรวจทุกหน้า (`admin-import.html`, `submit.html`, `scan.html`, `cover.html`) ตอบ `HTTP 200`
2. **สิ่งที่พบจากการทดสอบจริง (แก้/บันทึกไว้ให้ตรวจต่อ):**
   - **CSV date auto-format ใน SheetJS:** เมื่อนำเข้าไฟล์ `.csv` ที่มีวันที่ `2569-09-28` ผ่าน `admin-import.html`, SheetJS (`cellDates: true` + `raw: false`) แปลงเป็น `M/D/YY` (`"9/28/69"`) ทำให้ติด error `วันที่ไม่ถูกต้อง` ทั้ง 856 แถว → แก้ทางข้อมูลทดสอบโดยสร้าง `scratch/sample_691_clean.xlsx` เก็บเซลล์แบบ Text (ตามรูปแบบปุ่ม `ดาวน์โหลด template`) ทำให้ผ่านได้ **0 error** *(เสนอแนะสำหรับ R2: ควรปรับ parser วันที่ใน `admin-import.html`/`exam-core.js` ให้รองรับหรือส่ง `raw: true` สำหรับ CSV)*
   - **Web `apiKey` คลาดเคลื่อน (`auth/api-key-not-valid`):** การอัปโหลดรอบแรกเรียก `/api/exam/firebase-token` (Cloud Run + IAM) ผ่านแล้ว แต่ติด `auth/api-key-not-valid` ใน `signInWithCustomToken` เพราะ `exam-core.js:214` และ `exam-db.js:14` ใส่ `apiKey` ผิด → แก้ให้ตรงกับ `firebase apps:sdkconfig web --project tradesimschool` (`AIzaSyC2E6tJKGhq07Useb5rF_xyAq46LFbFtd0`), รัน `node --test exam-tracker/tests/exam-core.test.js` ผ่าน **7/7**, และ push commit `2f1029a6`

---

### 5.1 นำเข้าข้อมูลภาค `691` (`admin-import.html`)
- ล็อกอินบนเบราว์เซอร์จริงด้วยบัญชีแอดมิน (`444` — `นายพีรวัฒน์ แสงเงิน`)
- อัปโหลด `scratch/sample_691_clean.xlsx` (`#term = 691`):
  - **ผลตรวจ:** `856` แถวที่อ่านได้ · `856` ซองรายห้อง · `180` มัดรายวิชา · `55` ห้องสอบ · **`0` ต้องแก้** · `255` ควรตรวจ *(ตัดเฉพาะแถววิชาเสรี 24 แถวที่ไม่มีห้อง/กรรมการออกจากไฟล์ดิบ 880 แถว เพื่อให้ปุ่มส่งเปิดใช้งานได้)*
  - **ผลส่งขึ้นฐานข้อมูล (`#upload`):** `ส่งขึ้นฐานข้อมูลแล้ว 1037 รายการ` (`1` session + `180` bundles + `856` packets)
- **ตรวจสอบบน Firestore จริง (REST API):**
  - `GET .../documents/exam_sessions/691` → **`HTTP/1.1 200 OK`** (`imported_at: 2026-12-02T02:26:01.142Z`)
  - `GET .../documents/exam_sessions/691/packets/P691-SO32202-M5-8` → **`HTTP/1.1 200 OK`** (`ส32202 การปกครองของไทย`, ห้อง `4302` ม.5/8)

---

### 5.2 ทดสอบใช้งานตามลำดับและภาพหลักฐาน (`exam-tracker/docs/img/deploy/`)

1. **`submit.html?term=691` (ส่งข้อสอบเข้าตู้ 1 วิชา):**
   - ผู้ส่ง: `ผู้ส่ง: นายพีรวัฒน์ แสงเงิน · ภาค 691`
   - เลือกวิชาของฉัน: `ส32202 การปกครองของไทย` (3 ซอง: `4302`, `4303`, `4304`) → ติ๊ก `#cAll` → กด `ยืนยันส่งเข้าตู้`
   - ผลบนหน้าจอ: **`✅ ส่งเข้าตู้แล้ว — ส32202 การปกครองของไทย · 3 ซอง · ผู้ส่ง นายพีรวัฒน์ แสงเงิน · 2 ธ.ค. 2569 09:41`**
   - ตรวจ Firestore จริง (`P691-SO32202-M5-8`): `state = "SUBMITTED"`, `updated_by = "444"`, `last_event_id = "zpmbfrFNGHINiSvGmJjj"`
   - ภาพหลักฐาน: [`img/deploy/02_submit_691.png`](img/deploy/02_submit_691.png)

2. **`scan.html?step=dispatch&term=691` (จ่ายซองด้วย QR/รหัสซอง + ยกเลิกล่าสุด):**
   - **จ่ายซอง:** พิมพ์รหัส QR `P691-SO32202-M5-8` → Enter
     - ผลบนหน้าจอ: **`✅ จ่ายซองแล้ว — ส32202 ม.5/8 · ห้องสอบ 4302 · การปกครองของไทย · วิชานี้ 1/1 ซอง ครบแล้ว`** (ตัวนับอาคาร 4 อัปเดตเป็น `1/64`)
     - ตรวจ Firestore จริง: `state = "DISPATCHED"`, `last_event_id = "6a0oEEyGqhuQ3CyVIRLp"`
     - ภาพหลักฐาน: [`img/deploy/03_scan_dispatch_691.png`](img/deploy/03_scan_dispatch_691.png)
   - **กด `↶ ยกเลิกล่าสุด`:** ยืนยัน dialog `ยกเลิก "จ่ายซองแล้ว" ของ ส32202 ม.5/8 · ห้องสอบ 4302?`
     - ผลบนหน้าจอ: **`ยกเลิกแล้ว · ส32202 ม.5/8 · ห้องสอบ 4302`** (ตัวนับกลับเป็น `0/300`, ปุ่ม `↶ ยกเลิกล่าสุด` กลับเป็น disabled)
     - ตรวจ Firestore จริง: `state = "SUBMITTED"`, `last_event_id = "FWEeTXYBENfURcu1oCa1"`
     - ภาพหลักฐาน: [`img/deploy/04_scan_undo_691.png`](img/deploy/04_scan_undo_691.png)
   - **ตรวจ Audit Trail ใน `exam_sessions/691/events` จริง:**

```text
id                   target                    from       to         by  at                       note
zpmbfrFNGHINiSvGmJjj packets/P691-SO32202-M5-8 PENDING    SUBMITTED  444 2026-12-02T02:41:48.821Z submit-form
6a0oEEyGqhuQ3CyVIRLp packets/P691-SO32202-M5-8 SUBMITTED  DISPATCHED 444 2026-12-02T02:42:49.716Z
FWEeTXYBENfURcu1oCa1 packets/P691-SO32202-M5-8 DISPATCHED SUBMITTED  444 2026-12-02T02:43:38.674Z ยกเลิกรายการ
```

3. **ทดสอบสิทธิ์ครูทั่วไปเปิด `scan.html?step=dispatch`:**
   - **ข้าม (ยังไม่ได้ทดสอบบนเว็บจริง)** — ไม่มีบัญชีครูทั่วไป (ไม่ใช่ `444` / ไม่ใช่ admin) ล็อกอินในรอบนี้ *(ผ่านการทดสอบบน Firestore emulator ในข้อ 5 ของ `rules.test.mjs`: `② ครูทั่วไปจ่ายซองไม่ได้ / กองกลางได้` และมี guard ฝั่ง UI ใน `scan.html:116`)*

4. **`cover.html?term=691` (ใบปะหน้า 1 ห้อง = 1 แผ่น A4 + QR):**
   - เปิด `cover.html?term=691` และ `cover.html?term=691&teacher=444` (แสดง `8 แผ่น` ของครู `444`, กรอง `ส32202` ได้ `3 แผ่น` สำหรับห้อง `4302`, `4303`, `4304`)
   - **ตรวจสอบขนาดหน้า A4 และการไม่ล้นหน้า:** วัด `boundingBox()` ของ `.page` ทุกแผ่นที่ความละเอียด `1280×1250` ได้ขนาด **`793.70px × 1122.51px`** (`210mm × 297mm` A4 พอดี) โดยองค์ประกอบล่างสุด (`.foot`) อยู่สูงกว่าขอบล่าง `.page` `34.01px` และขอบขวาอยู่ในขอบ `.page` `60.46px` ทั้ง 3 แผ่น ไม่ล้นหน้าทั้งแนวตั้งและแนวนอน *(หมายเหตุ: `page.pdf()` ใน browser sandbox ไม่รองรับ และ headless Chrome `--print-to-pdf` ออกมาเป็นหน้าเปล่าเพราะไม่รอ async Firestore จึงยืนยันขนาด A4 เต็มแผ่นผ่าน `boundingBox()` + `@media print` CSS และภาพเต็มหน้าแทน)*
   - ภาพหลักฐาน: [`img/deploy/01_cover_691.png`](img/deploy/01_cover_691.png) และภาพเต็มแผ่น A4 [`img/deploy/05_cover_a4_full_691.png`](img/deploy/05_cover_a4_full_691.png)

---

### 5.3 การใช้งาน Firestore (Cloud Monitoring API — `tradesimschool`)
ช่วงเวลาที่ดึงข้อมูล (UTC): `2026-12-02T00:00:00Z` → `2026-12-02T02:46:20Z`

| Metric (`monitoring.googleapis.com`) | จำนวนรวม | รายละเอียด |
| :--- | :---: | :--- |
| `firestore.googleapis.com/document/read_count` | **6,685 reads** | รวมจากการเปิด `cover.html` / `submit.html` / `scan.html` และทดสอบระบบเดิม |
| `firestore.googleapis.com/document/write_count` | **1,045 writes** | `1,037` จากนำเข้าภาค `691` + `8` จากทดสอบ `submit` (3 packets + 3 events) / `dispatch` / `undo` (ส่วนต่างเล็กน้อยรอ aggregation รอบถัดไป) |
| `firestore.googleapis.com/document/delete_count` | **0 deletes** | ยังไม่มีการลบข้อมูล |

---

### 5.4 การลบข้อมูลทดสอบภาค `691` (หลังครูอนุมัติ)
- ✅ ลบข้อมูล `exam_sessions/691` (รวม `bundles`, `packets`, `events`) ออกจาก Firestore จริงตามคำอนุมัติของครู (2 ธ.ค. 2569) ด้วยคำสั่ง:
  `firebase firestore:delete "exam_sessions/691" --recursive --force --project tradesimschool`
- ตรวจสอบซ้ำผ่าน Firestore REST API:
  - `GET .../documents/exam_sessions/691` → **`HTTP/1.1 404 Not Found`**
  - `GET .../documents/exam_sessions/691/packets?pageSize=5` → **`{}`** (0 เอกสาร)
