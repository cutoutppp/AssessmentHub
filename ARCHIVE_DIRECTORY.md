# สารบัญการจัดระเบียบโฟลเดอร์ AssessmentHub (Directory Map & Archive Log)
> **บันทึก ณ วันที่:** 6 ตุลาคม 2026  
> **จุดประสงค์:** บันทึกโครงสร้างโฟลเดอร์ปัจจุบัน, หมวดหมู่ที่ถูกจัดระเบียบ, และตำแหน่งของไฟล์ทั้งหมด เพื่อป้องกันการสูญหายและการลืมตำแหน่งไฟล์

---

## 1. โครงสร้างระบบหลักปัจจุบัน (Active Core Systems)
โฟลเดอร์และไฟล์ที่ใช้งานจริงในระบบ AssessmentHub (คงไว้ที่ตำแหน่งเดิม):

| โฟลเดอร์ / ไฟล์ | คำอธิบายและหน้าที่ |
|---|---|
| `index.html` | หน้าหลัก AssessmentHub Portal (หน้าเริ่มต้นที่โฮสต์บน GitHub Pages) |
| `assets/` | ไฟล์คอมไพล์ Frontend (JS/CSS) ของหน้า Portal หลัก |
| `favicon.ico`, `favicon.svg` | ไอคอน Favicon ของหน้าเว็บหลัก |
| `.gitignore`, `.nojekyll` | ไฟล์คอนฟิก Git และการตั้งค่าของ GitHub Pages |
| `exam-cover/` | ระบบจัดทำใบปะหน้าข้อสอบออนไลน์ (`exam-cover/index.html`) |
| `exam-tracker/` | ระบบติดตามสถานะการส่งข้อสอบและคะแนน (monitor, phase0, record, round0, teacher) |
| `ioc-system/` | ระบบประเมิน IOC (`ioc-system/index.html`, `app_v6.js`, template docx) |
| `MoreSor/` | ระบบงานวัดผล มส. (Next.js static export web app) |
| `SgsNextschool/` | ระบบตรวจสอบและรายงานเกรด SGS NextSchool (ตัวหลักพัฒนา backend + frontend) |
| `SgsNextschool_GAS/` | สคริปต์ Google Apps Script สำหรับเชื่อมต่อและซิงค์ข้อมูลลง Google Sheets |
| `T2G_Analyzer/` | ระบบวิเคราะห์เกรด ต.2ก (`T2G_Analyzer/index.html`) |
| `Academic_report_correction/` | ระบบรายงานและแก้ไขผลการเรียนตกค้าง (Google Apps Script) |
| `sgs-autofill-extension/` | ส่วนขยาย Chrome Extension SGS Autofill (เวอร์ชันปัจจุบัน 2.5.5) |
| `scratch/` | โฟลเดอร์รวมสคริปต์ทดสอบและ Scratchpad สำหรับดีบักงานต่าง ๆ |

---

## 2. แผนผังโฟลเดอร์ที่เก็บไฟล์สำรอง (`_archive/`)
ไฟล์ทั้งหมดที่ถูกย้ายออกจากหน้าหลัก ถูกจัดแยกหมวดหมู่ไว้อย่างเป็นระเบียบ ดังนี้:

### 2.1 ไฟล์ Release และแพ็กเกจ Zip (`_archive/releases_and_zips/`)
รวมไฟล์ ZIP และ CRX ทั้งหมดที่เคยกระจัดกระจายอยู่หน้า root:
* `NextSGS-Patthananikhon-v2.5.5.zip` : ส่วนขยาย Chrome Extension SGS Autofill เวอร์ชันล่าสุด 2.5.5
* `NextSGS-Patthananikhon-v2.5.4.zip` : ส่วนขยาย Chrome Extension เวอร์ชัน 2.5.4
* `schoolen_helper.crx` : ไฟล์ CRX ต้นฉบับดั้งเดิม
* `Academic_report_correction_updated.zip` : ไฟล์แพ็กเกจสำรองของระบบ Academic Report
* `MoreSor_Mode2_Update.zip` : แพตช์อัปเดตระบบ MoreSor Mode 2 (ส.ค. 2026)
* `MoreSor_Web_Update.zip` : แพตช์อัปเดตระบบ MoreSor Web (ส.ค. 2026)
* `hotfix_backend.zip` : แพตช์แก้ไข Backend ฉุกเฉิน (ส.ค. 2026)
* `Parser_Update_V5.zip` ถึง `Parser_Update_V9.zip` : แพตช์อัปเดตระบบพาร์เซอร์เวอร์ชัน 5 ถึง 9

### 2.2 ไฟล์สำรองและสคริปต์ใบปะหน้าข้อสอบ (`_archive/exam_cover_backups/`)
* `exam-cover.html` : ไฟล์หน้าใบปะหน้าข้อสอบเดิมที่หน้า root (เหมือนกับ `exam-cover/index.html` 100%)
* `exam-cover-backup.html` : ไฟล์สำรองใบปะหน้าข้อสอบเวอร์ชันเก่า (ขนาด 923 KB)
* `old_exam_cover.html` : ไฟล์สำรองใบปะหน้าข้อสอบเวอร์ชันก่อนหน้า (ขนาด 653 KB)
* `fix_word_export.py` : สคริปต์ที่เคยใช้แก้ไขการ Export Word
* `modify_cover.py` : สคริปต์ที่เคยใช้แก้ไขเลย์เอาต์ใบปะหน้า
* `remove_invig.py` : สคริปต์ที่เคยใช้ตัดช่องกรรมการคุมสอบ

### 2.3 โค้ด Extension ดั้งเดิม (`_archive/legacy_extension/`)
* `schoolen_helper_extracted/` : โฟลเดอร์แตกไฟล์ของ extension ตัวตั้งต้น ก่อนที่จะถูกยกเครื่องมาเป็น `sgs-autofill-extension`

### 2.4 ไฟล์ Build ของระบบ Portal เดิม (`_archive/legacy_builds/`)
เก็บเฉพาะไฟล์ผลลัพธ์ Production Build สำคัญ (ขนาดไม่กี่ KB) โดยไม่เก็บขยะ node_modules:
* `_archive/legacy_builds/TeacherHubPortal/dist/` : ไฟล์ build เก่าของ TeacherHubPortal
* `_archive/legacy_builds/AdminPortal/dist/` : ไฟล์ build เก่าของ AdminPortal

### 2.5 โค้ดและไลบรารีเก่า/ไฟล์ซ้ำซ้อน (`_archive/legacy_code/`)
* `app_v6_root_old.js` : ไฟล์ `app_v6.js` ตัวเก่าที่เคยวางไว้หน้า root (ตัวจริงที่ใช้งานล่าสุดอยู่ที่ `ioc-system/app_v6.js`)
* `SgsNextschool_GAS_Code.js` : โค้ด Google Apps Script หน้า root (คัดลอกสำรองไว้ใน `SgsNextschool_GAS/Code_root_backup.js` แล้วด้วย)
* `xlsx.full.min.js` : ไลบรารี SheetJS ที่เคยวางซ้ำหน้า root (ตัวจริงอยู่ที่ `sgs-autofill-extension/xlsx.full.min.js`)

### 2.6 SVG แม่แบบที่ไม่ได้ใช้งาน (`_archive/templates_svg/`)
* `file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg`, `icons.svg` : ไอคอนแม่แบบมาตรฐานของ Next.js ที่ไม่ได้ถูกเรียกใช้งานในหน้าเว็บหลัก

---

## 3. สคริปต์ทดสอบที่ย้ายเข้าโฟลเดอร์ `scratch/`
สคริปต์ Python และไฟล์ทดสอบชั่วคราวที่เคยอยู่หน้า root ถูกย้ายไปรวมไว้ในโฟลเดอร์ `scratch/` เพื่อให้เป็นที่เดียวกัน:
* `debug_wp16.py` : สคริปต์ดีบักระบบ วผ.16
* `fetch_gas.py` + `gas_output.json` : สคริปต์และผลลัพธ์การทดสอบดึงข้อมูลจาก Google Apps Script
* `resync_to_gas.py` : สคริปต์ซิงค์ข้อมูลชื่อไทยเข้า Google Sheets
* `test_api.py`, `test_api_full.py` : สคริปต์ทดสอบ FastAPI Backend
* `test_gas_fetch.py`, `test_get_pending.py` : สคริปต์ทดสอบฟังก์ชันดึงงานค้าง
* `verify_gas.py` : สคริปต์ตรวจสอบภาษาไทยบน Google Sheets
* `temp_parser.js` : สคริปต์ทดสอบโค้ดพาร์เซอร์ชั่วคราว

---

## 4. รายการที่ลบทิ้งอย่างปลอดภัย (Deleted Items)
รายการเหล่านี้ถูกตรวจสอบแล้วว่าไม่มีโค้ดหรือข้อมูลสำคัญ และเป็นภาระต่อพื้นที่จัดเก็บ:
1. **`auth.db`** (0 ไบต์) : ไฟล์ฐานข้อมูลว่างเปล่า ไม่ได้ใช้งาน
2. **`__pycache__/`** หน้า root : ไบนารีแคชของ Python (สร้างใหม่ได้อัตโนมัติ)
3. **`TeacherHub/`** (13 ไฟล์ / 0.15 MB) : โฟลเดอร์ร้างที่ไม่มีซอร์สโค้ด มีเพียงโฟลเดอร์ว่างและไฟล์ `.pyc`
4. **`TeacherHubPortal/`** (11,019 ไฟล์ / 246.5 MB) : ซอร์สโค้ดถูกนำออกไปแล้ว เหลือเพียงขยะ `node_modules` (ไฟล์ dist สำคัญได้สำรองไว้ใน `_archive/legacy_builds/TeacherHubPortal/` เรียบร้อยแล้ว)
5. **`AdminPortal/`** (3,306 ไฟล์ / 115.5 MB) : ซอร์สโค้ดถูกนำออกไปแล้ว เหลือเพียงขยะ `node_modules` (ไฟล์ dist สำคัญได้สำรองไว้ใน `_archive/legacy_builds/AdminPortal/` เรียบร้อยแล้ว)
6. **`SgsNextschool_backup_before_v1.5.0/`** (10,338 ไฟล์ / 161.5 MB) : โฟลเดอร์สำรองร้างที่มีเพียง `node_modules` เก่าค้างอยู่ ด้านในไม่มีโค้ดหรือไฟล์งานใดๆ

> **สรุปผลการประหยัดพื้นที่:** คืนพื้นที่จัดเก็บได้กว่า **523+ MB** และลดจำนวนไฟล์ส่วนเกินได้กว่า **24,676 ไฟล์** ทำให้ระบบเบาและทำงานได้รวดเร็วขึ้นทันที
