# SPEC_EXAM_R1 — ข้อมูลกลาง, รหัสซอง, สิทธิ์ และการนำเข้า (ภาค 2/2569)
**สถานะ:** ร่าง 1 ธ.ค. 2569 · ⚠️ หลายข้อถูกแทนแล้ว ดู **§7 ที่ใช้จริง (2 ธ.ค.)** · **เส้นตาย:** 5 ธ.ค. 2569 · อ้างอิง `งานวัดผล/EXAM_WORKFLOW_REVIEW_2569-2.md` (local)

## 1. ข้อเท็จจริงที่ตรวจแล้ว
| เรื่อง | ที่พบ |
|---|---|
| ล็อกอิน AssessmentHub | เลขบัตร + PIN → `POST {TeacherHub-Backend}/api/auth/login` → JWT เก็บใน `localStorage.sgs_token`, `teacher_code` · Backend อยู่บน Cloud Run (project number `324760995892`, asia-southeast1) |
| Firebase ที่ AssessmentHub ใช้ | project `tradesimschool` (sender `903283363810`) — **คนละ GCP project กับ Backend** |
| Firestore rules | มีอย่างน้อย 3 แหล่งที่ deploy ไป `tradesimschool`: `AssessmentHub/firestore.rules`, `งานวัดผล/แบบประเมิน.../firestore.rules`, `tradesimschool/` → deploy ทีหลังทับของก่อน |
| Catch-all rule | `match /{document=**} { allow read, write: if request.auth != null; }` — ผู้ใช้ที่ล็อกอิน Firebase ใดๆ เขียนได้ทุก collection |
| ข้อมูลวิชา 2/69 | `assessment-plan/data/courses_2_2569.js` มีรหัส/ชื่อวิชา/ระดับชั้น แต่ `teachers` ยังเป็น `"....."` → ยังใช้จับคู่ครูไม่ได้ |
| ข้อมูลห้อง/กรรมการ 1/69 | `examDb` ฝังใน `record.html` · ห้องอาคาร 1, 4 บางแถวไม่ใช่รหัส 4 หลัก |
| Excel ตารางสอบต้นฉบับ | เป็นแบบจัดหน้าพิมพ์ (หลายตารางในชีตเดียว, ห้องรวม `ม.1/1-7`) → แกะอัตโนมัติแบบทั่วไปเปราะ |

## 2. รหัส (ล็อกก่อนพิมพ์ใบปะหน้า 7 ธ.ค. — ห้ามเปลี่ยนหลังพิมพ์)
ASCII ล้วน เพื่อให้เครื่องสแกนแบบคีย์บอร์ดอ่านได้ทุกรุ่น ตัวอักษรนำหน้ารหัสวิชาไทยแปลงตามตาราง:

`ท→TH ค→MA ว→SC ส→SO พ→PE ศ→AR ง→OC อ→EN จ→CN ญ→JP ก→KR I→IS` (อื่นๆ → `X` + ลำดับ)

| หน่วย | รูปแบบ | ตัวอย่าง | ใช้ตอน |
|---|---|---|---|
| มัดรายวิชา (รอบ 0) | `B{ปีภาค}-{วิชา}` | `B692-SC21101` | ครูส่งต้นฉบับ 8–9 ธ.ค. |
| ซองรายห้อง | `P{ปีภาค}-{วัน}{คาบ}-{ห้อง}-{วิชา}` | `P692-21A-3208-SC21101` | วันสอบ |

`ปีภาค` = ปี 2 หลัก + ภาค 1 หลัก (`692`) · `21A` = วันที่ 21 คาบ A

## 3. Firestore schema
```
exam_sessions/{692}                  term meta: dates[], slots[], status
  bundles/{B692-SC21101}             subj_code, subj_name, grade, teacher_codes[], room_count, state, updated_at
  packets/{P692-...}                 bundle_id, date, slot, start, end, room, building, floor,
                                     class_name, subj_code, teacher_codes[], proctor_codes[], state, updated_at
  events/{auto}                      target_id, from, to, by_teaccode, by_name, at (serverTimestamp), device, note
```
สถานะ: `PENDING → SUBMITTED → DISPATCHED → ARRIVED_ROOM → RETURNED_CENTER → VERIFIED_CENTER → STORED_CABINET → DELIVERED_TEACHER`
ข้อมูลส่วนบุคคลเก็บเป็น **รหัสครู** (`teaccode`) ชื่อแสดงผ่าน `teacher_directory.js`

## 4. สิทธิ์ (ต้องการ auth bridge)
Backend เพิ่ม `POST /api/auth/firebase-token` (ตรวจ `sgs_token` → คืน Firebase custom token, claims `{teaccode, exam_role}`) · หน้าเว็บ `signInWithCustomToken`

| role | ได้ทำ |
|---|---|
| `admin` (`is_admin`) | นำเข้าข้อมูล, แก้ทุกสถานะ |
| `center` (รายชื่อกองกลาง ตั้งใน session) | สแกนทุกสถานะ |
| `proctor` | สแกน `ARRIVED_ROOM` / `RETURNED_CENTER` ของซองที่ตนคุม |
| `teacher` | อ่านสถานะวิชาตน, สแกน `DELIVERED_TEACHER` ของวิชาตน |

กฎ: เขียน `packets/bundles` ต้องเขียน `events` คู่กันใน batch เดียว; `events` create-only ห้าม update/delete

## 5. งาน R1 และเกณฑ์ผ่าน
| # | งาน | ผู้ทำ | ผ่านเมื่อ |
|---|---|---|---|
| 1 | หน้า `exam-tracker/admin-import.html`: รับ Excel/CSV แบบแบนตาม template (1 แถว = ห้อง×คาบ×วิชา) + ตัวตรวจ | Claude | นำเข้าข้อมูล 1/69 (แปลงจาก `examDb`) แล้วรายงาน: ห้องไม่ใช่ 4 หลัก/ไม่อยู่ในผัง, กรรมการชนเวลา, กรรมการคุมวิชาตน, ห้องซ้อนคาบ |
| 2 | Template Excel + ตัวอย่าง 1/69 | Claude | เปิดใน Excel ได้, นำเข้าซ้ำได้ผลเดิม |
| 3 | สคริปต์แปลง Excel ตารางสอบเดิม → template | Claude | ทำเมื่อได้ไฟล์ 2/69 |
| 4 | `firestore.rules` รวมเป็นแหล่งเดียว + rules unit test บน emulator | Claude | test ผ่าน; **deploy โดยครู** |
| 5 | Backend endpoint + pytest | Claude/AGY | pytest ผ่านในเครื่อง; **deploy + ตั้ง IAM โดยครู** |

## 5A. ผลการทำ R1 (1 ธ.ค. 2569)
| งาน | ไฟล์ | หลักฐาน |
|---|---|---|
| 1–2 หน้านำเข้า + ตัวตรวจ + template | `exam-tracker/admin-import.html`, `exam-tracker/exam-core.js` | `node --test exam-tracker/tests/exam-core.test.js` → 5/5 ผ่าน; เปิดในเบราว์เซอร์กับข้อมูล 1/69: 880 แถว, 55 ห้อง, 204 มัด, พบ 48 ต้องแก้ (วิชาเสรี 24 แถวไม่มีห้อง/กรรมการ) |
| 4 rules รวมแหล่งเดียว | `AssessmentHub/firestore.rules` | ⚠️ **ยังไม่ได้ทดสอบบน emulator** (เครื่องไม่มี Java) — ต้องทดสอบก่อน deploy |
| 5 Backend endpoint | `TeacherHub-Backend/exam_auth_router.py`, `tests/test_exam_auth.py` | `pytest tests -q` → 26 passed (ใหม่ 7) |
| 3 แปลง Excel ตารางสอบเดิม | — | รอไฟล์ 2/69 |

### ขั้นตอนที่ครูต้องทำเอง (deploy)
1. **Google Cloud (project ของ tradesimschool):** เลือก service account ของ Firebase Admin SDK → ให้ service account ที่รัน Cloud Run `teacherhub-backend` มีบทบาท *Service Account Token Creator* บน service account นั้น
2. **Cloud Run `teacherhub-backend`:** ตั้ง env `FIREBASE_PROJECT_ID=tradesimschool`, `FIREBASE_SIGNER_SA=<อีเมล service account ข้อ 1>`, `EXAM_CENTER_TEACCODES=<รหัสครูกองกลาง>` แล้ว deploy โค้ดใหม่
3. **Firestore rules:** deploy จาก `AssessmentHub/` เท่านั้น (`firebase deploy --only firestore:rules`) หลังผ่าน emulator test · ลบ/เลิกใช้ `firestore.rules` ในโฟลเดอร์แบบประเมินและ Asset Allocation

## 6. แผนสำรองถ้า auth bridge ไม่ทัน 8 ธ.ค.
รอบ 0 ใช้เครื่องเดียวที่โต๊ะวัดผล (แบบ 1/69) บันทึกลง localStorage แล้ว export → import เข้า Firestore ภายหลัง

## 7. ที่ใช้จริง (อัปเดต 2 ธ.ค. 2569) — แทน §2–§4 และ §6
| เรื่อง | เดิมในร่าง | ที่ใช้จริง |
|---|---|---|
| รหัสซองรายห้อง | `P{ปีภาค}-{วัน}{คาบ}-{ห้อง}-{วิชา}` | `P{ปีภาค}-{วิชา}-{ห้องเรียน}` เช่น `P692-SC21101-M1-3` — ไม่ผูกวัน/ห้องสอบ ตารางเปลี่ยนแล้วรหัสเดิม สถานะไม่หาย |
| มัดรายวิชา | จากตารางสอบ | `B{ปีภาค}-{วิชา}` สร้างจาก **วิชาที่สอนภาคนี้** (ภาระงานสอนภาค 2, 223 วิชา) + ครูจากแผนวัดผลที่ยืนยัน ไม่ต้องรอตารางสอบ · แก้รหัสผิด `ว22320→ว23220` ตอนนำเข้า (`CODE_FIX` ใน `exam-core.js`) |
| รอบส่งต้นฉบับ 8–9 ธ.ค. | รอบ 0 | **ตัดออก** — เหลือรอบส่งซองเข้าตู้ 17 ธ.ค. (`submit.html`, ใส่จำนวนซอง 1–200) |
| สถานะ | …→ VERIFIED_CENTER → STORED_CABINET → … | `PENDING → SUBMITTED → DISPATCHED → [ARRIVED_ROOM] → RETURNED_CENTER → VERIFIED (หรือ FLAGGED → VERIFIED) → DELIVERED_TEACHER` · ยกเลิกย้อนได้ 1 ขั้น |
| จุดสแกน | ① ส่ง ② จ่าย ③ รับคืน ④ ครูรับ | ① ส่งเข้าตู้ = หน้า `submit.html` แยก (ไม่สแกน) · ② จ่ายซอง · ถึงห้อง (ไม่บังคับ) · ③ รับคืน · **③.5 ตรวจสอบ ผ่าน/ไม่ผ่าน** · ④ ครูรับ (เฉพาะที่ตรวจผ่าน) |
| Endpoint | `/api/auth/firebase-token` | `POST /api/exam/firebase-token` (ล็อกอินปกติ) · `POST /api/exam/station-link` (แอดมินสร้างลิงก์) · `POST /api/exam/station-token` (ลิงก์ → Firebase token) |
| สิทธิ์ proctor/teacher แยก | ตาม role | ใช้ **ลิงก์ไม่ต้องล็อกอิน** 2 แบบแทน: ลิงก์ส่งข้อสอบ (`SUB:` ทำได้แค่ส่ง/ยกเลิกการส่ง) และลิงก์จุดสแกนกองกลาง (`ST:` = center) · ยกเลิกทุกลิงก์ด้วย `EXAM_STATION_EPOCH` |
| จอติดตาม | — | `handin.html` (ส่งเข้าตู้) · `center.html` (วันสอบ: ผังอาคาร/ชั้น/ห้อง + แจ้งเตือนยังไม่จ่าย/ไม่คืน) |
| แผนสำรอง §6 | localStorage | ไม่ใช้ — ระบบจริงขึ้นแล้ว 2 ธ.ค. |
