# REPORT_AGY_DEPLOY — รายงานผลการขึ้นระบบจัดสอบบน Firebase จริง (`tradesimschool`)

- **อ้างอิง Spec:** `exam-tracker/docs/SPEC_AGY_DEPLOY.md`
- **ผู้ทำ:** Antigravity · **วันที่ดำเนินการ:** 2 ธ.ค. 2569
- **สถานะรวม:** ขั้นที่ 0–4 **เสร็จสิ้นและผ่านเกณฑ์** · ขั้นที่ 5 **รอดำเนินการ** (รอ push `AssessmentHub` ขึ้น GitHub Pages และทดสอบบัญชีจริงกับครู)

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

## ขั้นที่ 5 — ข้อมูลทดสอบ + Smoke Test (⏳ รอดำเนินการ)

- ยังไม่ได้เริ่มขั้นที่ 5 เนื่องจากหน้าเว็บ `exam-tracker/*` บน GitHub Pages (`cutoutppp.github.io/AssessmentHub/exam-tracker/admin-import.html`) ปัจจุบันยังคืน `404` (โค้ดยังอยู่บน branch `feat/exam-r1-central-data` และไฟล์ `exam-tracker/submit.html` ยังไม่ถูก commit/push ขึ้น `main`)
- **สิ่งที่จะทำถัดไปเมื่อครูอนุญาต:**
  1. Commit + Merge/Push `AssessmentHub` (`feat/exam-r1-central-data` → `main`) ขึ้น GitHub Pages
  2. นำเข้าข้อมูลภาค `691` ผ่าน `admin-import.html` และทดสอบตามลำดับขั้นที่ 5 (`submit.html?term=691`, `scan.html?step=dispatch&term=691`, ทดสอบสิทธิ์ครูทั่วไปถูกปฏิเสธ, `cover.html?term=691` → PDF) พร้อมบันทึกภาพหน้าจอและตัวเลข reads/writes
