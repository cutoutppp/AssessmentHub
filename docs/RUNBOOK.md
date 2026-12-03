# 🆘 RUNBOOK — คู่มือฉุกเฉินระบบงานวัดผล โรงเรียนพัฒนานิคม

> สำหรับ: ผู้รับช่วงดูแลระบบ · ผู้ช่วยงานวัดผล · AI ตัวใดก็ได้ที่ถูกเรียกมาช่วยแก้
> ผู้สร้างระบบ: ครูรหัส 444 (งานวัดผล) · ร่างครั้งแรก 3 ธ.ค. 2569
> **ไฟล์นี้ห้ามมีรหัสผ่าน/คีย์ลับ** — บอกแค่ว่า "อยู่ที่ไหน ใครถือ"

---

## 0. อ่านก่อน (30 วินาที)

1. **ระบบทั้งหมดเป็นเว็บธรรมดา (HTML/JS) + ฐานข้อมูล Firebase** — ไม่ใช้ AI ตอนทำงาน ถ้า AI ล่ม ระบบยังใช้ได้
2. **วันสอบต้องเดินต่อได้ด้วยกระดาษเสมอ** — ระบบล่ม = ใช้ชุดกระดาษสำรอง (ข้อ 4) แล้วกรอกย้อนหลัง
3. **ห้ามแก้โค้ดในวันสอบ** — แก้หลังเลิกสอบเท่านั้น
4. ไม่แน่ใจ → **อย่ากดลบ อย่า deploy** ถามหัวหน้างานวัดผลก่อน

---

## 1. ระบบอยู่ที่ไหน

| อะไร | ที่อยู่ | เจ้าของบัญชี (ตอนนี้) |
|---|---|---|
| หน้าเว็บทั้งหมด (GitHub Pages) | https://cutoutppp.github.io/AssessmentHub/ | GitHub `cutoutppp` (ครู 444) |
| โค้ดหน้าเว็บ | https://github.com/cutoutppp/AssessmentHub | GitHub `cutoutppp` |
| Backend ล็อกอิน / มส. / T2G (FastAPI บน Cloud Run) | `teacherhub-backend` · asia-southeast1 · โค้ด https://github.com/cutoutppp/TeacherHub-Backend | Google Cloud project `tradesimschool` |
| ฐานข้อมูล (Firestore) | Firebase project `tradesimschool` | บัญชี Google ของครู 444 |
| ระบบที่อยู่บน Google Apps Script | ขอแก้ผลการเรียน 0/ร/มส (`Academic_report_correction/`), SGS-Nextschool (`SgsNextschool_GAS/`), แบบประเมิน (`survey-system/`) | บัญชี Google ของครู 444 |
| ส่วนขยาย Chrome กรอกคะแนน SGS | `sgs-autofill-extension/` (Manifest V3) | ติดตั้งแบบ unpacked ในเครื่องครู |

> ⚠️ **ความเสี่ยงใหญ่สุด:** ทุกบัญชีข้างบนเป็นของครูคนเดียว → ดูข้อ 7 "เพิ่มผู้ดูแลร่วม"

### หน้าที่ครูทั่วไปใช้ (เข้าจากหน้า Hub หลัก)
| หน้า | ไฟล์ | ใช้เมื่อ |
|---|---|---|
| หน้า Hub (ล็อกอิน) | `index.html` + `assets/index-*.js` (สร้างจาก `TeacherHubPortal/frontend`) | ทุกวัน |
| แผนวัดผล วผ.19 | `assessment-plan/` | ต้นภาค |
| โครงสร้างข้อสอบ วผ.29 | `TestBlueprint/index.html` | ก่อนออกข้อสอบ |
| ตรวจความเรียบร้อยข้อสอบ (ทดลอง · เห็นเฉพาะ 444) | `TestBlueprint/qc.html` | ก่อนส่งพิมพ์ |
| ส่งข้อสอบเข้าตู้ | `exam-tracker/submit.html` (ลิงก์/QR ที่ตู้) | ~1 สัปดาห์ก่อนสอบ |
| พิมพ์ใบปะหน้าซอง | `exam-tracker/cover.html` | ก่อนสอบ |
| คู่มือครูคุมสอบ (QR บนใบปะหน้า) | `exam-tracker/guide.html` | วันสอบ |
| ตรวจ มส. | `MoreSor/` (ผ่าน backend) | ปลายภาค |

### หน้าของงานวัดผล / กองกลาง
| หน้า | ไฟล์ | ใช้ทำอะไร |
|---|---|---|
| นำเข้าตารางสอบ | `exam-tracker/admin-import.html` | ต้นรอบสอบ (ต้องล็อกอินแอดมิน) |
| ติดตามส่งเข้าตู้ | `exam-tracker/handin.html` | ก่อนวันสอบ |
| จอกองกลาง (ห้องวิชาการ ตึก 1) | `exam-tracker/center.html` | วันสอบ · มีปุ่ม 🙋 ครูลา/คุมแทน |
| สแกนซอง จ่าย/รับคืน | `exam-tracker/scan.html` | วันสอบ |

ทุกหน้ามีปุ่ม **❓ วิธีใช้** มุมซ้ายล่าง (เนื้อหาแก้ได้ที่ `assets/help.js`)

---

## 2. ปฏิทินงานประจำ (ต่อภาคเรียน)

| เมื่อไร | ทำอะไร | ใคร | หน้า |
|---|---|---|---|
| ต้นภาค | แจ้งครูทำ วผ.19 | งานวัดผล | `assessment-plan/` |
| ~4 สัปดาห์ก่อนสอบ | แจ้งครูทำ วผ.29 | งานวัดผล | `TestBlueprint/` |
| ~3 สัปดาห์ก่อนสอบ | **เปลี่ยนรหัสภาค** ในโค้ด (ดูข้อ 5.1) | ผู้ดูแลระบบ | — |
| ~2 สัปดาห์ก่อนสอบ | นำเข้าตารางสอบ (template CSV) → ตรวจห้องชน/กรรมการชน | งานวัดผล | `admin-import.html` |
| ~1 สัปดาห์ก่อนสอบ | ครูส่งซองเข้าตู้ · ติดตามคนที่ยังไม่ส่ง | ครู / งานวัดผล | `submit.html`, `handin.html` |
| 2 วันก่อนสอบ | **backup ข้อมูล** (ข้อ 6) → **พิมพ์ชุดกระดาษสำรอง** (ข้อ 4) · ซ้อมเปิดจอกองกลาง | งานวัดผล | — |
| วันสอบ | เปิดจอกองกลาง · สแกนจ่าย/รับซอง · ครูลา → คุมแทน | กองกลาง | `center.html`, `scan.html` |
| หลังสอบ | backup ข้อมูลอีกรอบ · เก็บแบบประเมิน | งานวัดผล | — |

---

## 3. ปัญหาที่พบบ่อย

| อาการ | ลองก่อน |
|---|---|
| หน้าเว็บเป็นของเก่า / ปุ่มใหม่ไม่ขึ้น | กด **Ctrl+F5** · หลัง push รอ GitHub Pages 1–2 นาที |
| ล็อกอินไม่ได้ทุกคน | backend ล่ม → เปิด Google Cloud Console › Cloud Run › `teacherhub-backend` › Logs · ระหว่างนั้นใช้กระดาษ |
| ครูบอก "ไม่เห็นวิชาของฉัน" | ชื่อในตารางสอบสะกดต่างจากรายชื่อครู → แก้ชื่อในตาราง แล้วนำเข้าใหม่ (สถานะซองไม่หาย เพราะรหัสซองคงที่ `P{ภาค}-{วิชา}-{ห้อง}`) |
| จอกองกลางตัวเลขไม่ขยับ | รีเฟรชหน้า · เช็กเน็ต · ถ้ายังไม่ได้ ใช้กระดาษ |
| จอกองกลางล่มทั้งหมด | เปิดโหมดออฟไลน์จากไฟล์ backup ล่าสุด (อ่านอย่างเดียว) — วิธีเปิดดูข้อ 6 |
| "บันทึกไม่สำเร็จ" ตอนสแกน/คุมแทน | ต้องเปิดจากลิงก์กองกลาง หรือล็อกอินฝ่ายวัดผล · จดลงกระดาษไว้ก่อน |

---

## 4. ชุดกระดาษสำรองวันสอบ (พิมพ์เก็บที่กองกลาง 2 วันก่อนสอบ)

- [ ] ตารางสอบรายวัน (วิชา · เวลา · ห้อง)
- [ ] ตารางกรรมการคุมสอบรายห้อง + รายชื่อครูทั้งหมด (สำหรับหาคนคุมแทน)
- [ ] รายการซองทั้งหมด — พิมพ์ `ซองทั้งหมด.csv` จาก backup (ข้อ 6) มีช่อง ✓ จ่าย / ✓ รับคืน / ลายเซ็นให้แล้ว
- [ ] ใบปะหน้าทุกซอง (ติดซองแล้ว)
- [ ] เบอร์โทรผู้ดูแลระบบ + หัวหน้างานวัดผล
- [ ] ฮอตสปอตมือถือสำรองสำหรับจอกองกลาง

> TODO: ทำปุ่ม "พิมพ์ชุดสำรอง" ใน `center.html` ให้พิมพ์ 3 รายการแรกได้ในคลิกเดียว

---

## 5. งานผู้ดูแลระบบ (ต้องมีสิทธิ์ GitHub / Firebase)

### 5.1 ขึ้นภาคเรียนใหม่ — จุดที่ต้องเปลี่ยนรหัสภาค
รหัสภาค = ปีท้าย 2 หลัก + ภาค เช่น 2569 ภาค 2 = `692`
```powershell
# หาทุกจุดที่ฝังรหัสภาคไว้ (ตรวจผลด้วยตา แล้วเปลี่ยนทีละจุด)
git grep -n "692"
```
จุดที่รู้แน่ (ตรวจ 3 ธ.ค. 2569):
- `TeacherHubPortal/frontend/src/TeacherHub.tsx` — `EXAM_TERM` → ต้อง build Hub ใหม่ (ข้อ 5.3)
- ค่าเริ่มต้น `TERM` ใน `exam-tracker/`: `center.html`, `cover.html`, `handin.html`, `scan.html`, `submit.html`
- `exam-tracker/admin-import.html` — ช่องกรอกภาค (ค่าเริ่มต้น)

ระหว่างยังไม่เปลี่ยน ใช้ลิงก์ที่มี `?term=701` ต่อท้ายแทนได้ทุกหน้าใน `exam-tracker/`

### 5.2 แก้หน้าเว็บ
1. แก้ไฟล์ → รันเทสต์ (ข้อ 5.5) → `git commit` → `git push`
2. GitHub Pages ขึ้นเองใน 1–2 นาที (ดูสถานะ: `gh run list -L 1`)

### 5.3 แก้หน้า Hub (React)
```powershell
cd TeacherHubPortal/frontend; npm install; npm run build
```
คัดลอก `dist/assets/index-*.js` ไป `assets/` แล้วแก้ **เฉพาะ** `<script src>` ใน `index.html` ราก · **อย่าลบ bundle เก่า** (เครื่องที่ cache ไว้จะพัง)

### 5.4 แก้กฎฐานข้อมูล (firestore.rules)
- ⚠️ ไฟล์นี้ **ทับกฎทั้งโปรเจกต์** `tradesimschool` (ใช้ร่วมกับระบบอื่น) — deploy จากโฟลเดอร์ `AssessmentHub/` เท่านั้น
- รันเทสต์กฎก่อนทุกครั้ง แล้ว:
```powershell
firebase deploy --only firestore:rules --project tradesimschool
```

### 5.5 เทสต์
```powershell
node --test exam-tracker/tests/exam-core.test.js
cd TestBlueprint; node --test "tests/*.test.mjs"; cd ..   # ต้องรันจากในโฟลเดอร์ TestBlueprint
firebase emulators:exec --only firestore --project demo-ptnk-exam "node --test exam-tracker/tests/rules/rules.test.mjs"
```
Backend: `cd ../TeacherHub-Backend; python -m pytest tests -q`
ทดลองทั้งระบบในเครื่องโดยไม่แตะข้อมูลจริง: `exam-tracker/docs/LOCAL_DEV.md`

### 5.6 Backend (Cloud Run)
- push ขึ้น `main` ของ `TeacherHub-Backend` → Cloud Build deploy ให้เอง
- ตัวแปรสำคัญ (ค่าจริงอยู่ใน Cloud Run เท่านั้น): `JWT_SECRET_KEY`, `MASTERDATA_API_KEY`, `FIREBASE_PROJECT_ID`, `FIREBASE_SIGNER_SA`, `EXAM_CENTER_TEACCODES` (รหัสครูที่เป็นกองกลาง ตอนนี้ `444`)
- เพิ่มคนเป็นกองกลาง: แก้ `EXAM_CENTER_TEACCODES` ใน Cloud Run (คั่นด้วยจุลภาค)

---

## 6. Backup และกู้ข้อมูล

| ข้อมูล | ที่เก็บ | วิธี backup ตอนนี้ |
|---|---|---|
| ตารางสอบ ซอง ประวัติสแกน | Firestore `exam_sessions/{ภาค}/…` | `python tools/backup_exam.py 692` → `backup_exam/` (ดูข้างล่าง) |
| วผ.29 ของครู | Firestore `test_blueprints` + localStorage เครื่องครู | ⚠️ ยังไม่มี |
| แบบประเมินสอบ | Firestore `final_exam_surveys` | `python scratch/download_and_backup_surveys.py` → `backup_surveys/` |
| แบบประเมินระบบ | Firestore `assessment_tool_surveys` | มีสำเนา `survey_responses_dump.json` |
| ไฟล์นำเข้าตารางสอบ (CSV) | เครื่องครู | เก็บต้นฉบับไว้ใน Google Drive โรงเรียน |

### สำรองข้อมูลสอบ (ทำ 2 วันก่อนสอบ · ทุกเย็นวันสอบ · หลังสอบ)
```powershell
python tools/backup_exam.py 692
```
- อ่านอย่างเดียว ไม่แก้ฐานข้อมูล ไม่ต้องใช้รหัสใด ๆ
- ได้โฟลเดอร์ `backup_exam/692_วันที่-เวลา/`:
  - `ซองทั้งหมด.csv` — เปิดด้วย Excel แล้วพิมพ์เป็น **รายการซองในชุดกระดาษสำรอง** (มีช่อง ✓ จ่าย / ✓ รับคืน / ลายเซ็น)
  - `center_offline.json` — เปิด **จอกองกลางแบบออฟไลน์** เมื่อฐานข้อมูลล่ม:
    `exam-tracker/center.html?data=../backup_exam/<โฟลเดอร์>/center_offline.json` (ต้องเปิดผ่านเว็บเซิร์ฟเวอร์ในเครื่อง: `python -m http.server 8765` จากโฟลเดอร์ `AssessmentHub` แล้วเข้า `http://localhost:8765/...`)
  - `session.json`, `packets.json`, `bundles.json`, `events.json` — ข้อมูลดิบทั้งหมด
- ทดสอบกับ emulator: `python tools/backup_exam.py 691 --emulator`

ไฟล์ backup มีข้อมูลนักเรียน/ครู → **ห้ามขึ้น GitHub** (`.gitignore` กัน `*.csv`, `*.xlsx` ไว้แล้ว) เก็บใน Drive โรงเรียน

---

## 7. ความต่อเนื่อง (ทำครั้งเดียว — ครู 444 ต้องทำเอง เพราะต้องล็อกอินบัญชี)

- [ ] เพิ่มผู้ดูแลร่วม Firebase/Google Cloud `tradesimschool`: Console › IAM › Grant access › บทบาท **Owner**
- [ ] เพิ่ม collaborator ใน GitHub `AssessmentHub` และ `TeacherHub-Backend`: Settings › Collaborators
- [ ] แชร์โปรเจกต์ Apps Script ทั้ง 3 ตัวให้ผู้ดูแลร่วม (สิทธิ์แก้ไข)
- [ ] เปิดยืนยันตัวตน 2 ชั้นทุกบัญชี · เก็บรหัสกู้คืนนอกเครื่อง/นอกระบบ AI
- [ ] ตั้ง Budget alert ใน Google Cloud Billing (แจ้งเตือนถ้าค่าใช้จ่ายเกิน)
- [ ] ระยะยาว: ย้าย repo ไป GitHub Organization ของโรงเรียน · ย้าย Firebase ไปบัญชี Google Workspace ของโรงเรียน

รายชื่อผู้ดูแลร่วม:
| ชื่อ | บทบาท | ได้สิทธิ์อะไรแล้ว | วันที่ |
|---|---|---|---|
| | | | |

---

## 8. ถ้าต้องให้ AI ตัวอื่น (หรือคนใหม่) แก้ระบบ

ให้อ่านตามลำดับ:
1. ไฟล์นี้
2. `../CLAUDE.md` (กฎของเวิร์กสเปซ: UTF-8, ห้ามแตะไฟล์รหัส, ห้าม commit ข้อมูลนักเรียน)
3. `exam-tracker/docs/STATUS.md` (สถานะระบบสอบล่าสุด) · `TestBlueprint/docs/PLAN_MASTER.md` (แผน วผ.29 / ตรวจข้อสอบ)
4. `git log --oneline -30` (ทุก commit เขียนเหตุผลไว้)

กติกา:
- รันเทสต์ (ข้อ 5.5) ก่อนและหลังแก้ทุกครั้ง · ทดลองใน emulator ก่อนแตะข้อมูลจริง
- **เพิ่มของใหม่ได้เมื่อ "ลดงานครู" เท่านั้น และเมื่อเพิ่ม 1 ต้องเอาออกหรือรวม 1** (จากแบบประเมินครู 82 คน: ระบบเยอะ ซับซ้อน)
- ห้ามแก้ระหว่างช่วงสอบ
