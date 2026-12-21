// ทดสอบ AssessmentHub/firestore.rules บน Firestore emulator
// รันจากโฟลเดอร์ AssessmentHub:
//   firebase emulators:exec --only firestore --project demo-ptnk-exam "node --test exam-tracker/tests/rules/rules.test.mjs"
import test, { before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, collection } from 'firebase/firestore';

const here = path.dirname(fileURLToPath(import.meta.url));
const T = '692', PKT = 'P692-21A-3208-SC21102', BND = 'B692-SC21102';
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-ptnk-exam',
    firestore: { rules: readFileSync(path.join(here, '../../../firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, `exam_sessions/${T}`), { term: T });
    await setDoc(doc(db, `exam_sessions/${T}/packets/${PKT}`), {
      state: 'SUBMITTED', room: '3208', proctor_codes: ['501'], teacher_codes: ['601'] });
    await setDoc(doc(db, `exam_sessions/${T}/bundles/${BND}`), { state: 'PENDING', teacher_codes: ['601'] });
  });
});

const as = (code, role = '') => env.authenticatedContext('t_' + code, { teaccode: code, exam_role: role }).firestore();
const anon = () => env.unauthenticatedContext().firestore();

// เปลี่ยนสถานะแบบถูกต้อง: แก้ซอง + เขียน event ใน batch เดียว
function move(db, code, target, to, evId = 'ev' + Math.random().toString(36).slice(2)) {
  const b = writeBatch(db);
  b.update(doc(db, `exam_sessions/${T}/${target}`), { state: to, updated_by: code, updated_at: serverTimestamp(), last_event_id: evId });
  b.set(doc(db, `exam_sessions/${T}/events/${evId}`), { target_id: target, to, by_teaccode: code, at: serverTimestamp() });
  return b.commit();
}

const setState = s => env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), `exam_sessions/${T}/packets/${PKT}`), { state: s, updated_by: '000' }));

test('ใครก็อ่านสถานะซองได้ (จอกองกลาง)', async () => {
  await assertSucceeds(getDoc(doc(anon(), `exam_sessions/${T}/packets/${PKT}`)));
});
// มัดรายวิชา: ส่งเข้าตู้พร้อมจำนวนซอง
function moveB(db, code, to, extra = {}, evId = 'ev' + Math.random().toString(36).slice(2)) {
  const b = writeBatch(db);
  b.update(doc(db, `exam_sessions/${T}/bundles/${BND}`), { state: to, updated_by: code, updated_at: serverTimestamp(), last_event_id: evId, ...extra });
  b.set(doc(db, `exam_sessions/${T}/events/${evId}`), { target_id: `bundles/${BND}`, to, by_teaccode: code, at: serverTimestamp() });
  return b.commit();
}
test('ส่งรายวิชาเข้าตู้พร้อมจำนวนซอง (ลิงก์ส่งข้อสอบ ไม่มีสิทธิ์กองกลาง)', async () => {
  await assertSucceeds(moveB(as('SUB:ส่งข้อสอบ'), 'SUB:ส่งข้อสอบ', 'SUBMITTED', { envelope_count: 8 }));
});
test('จำนวนซองต้องเป็นเลข 1–200 และใส่ได้ตอนส่งเท่านั้น', async () => {
  await assertFails(moveB(as('999'), '999', 'SUBMITTED', { envelope_count: 0 }));
  await assertFails(moveB(as('999'), '999', 'SUBMITTED', { envelope_count: '8' }));
  await assertFails(moveB(as('999'), '999', 'SUBMITTED', { subj_name: 'แก้ชื่อ' }));
  await moveB(as('999'), '999', 'SUBMITTED', { envelope_count: 3 });
  await assertFails(moveB(as('999'), '999', 'PENDING', { envelope_count: 9 }));
  await assertSucceeds(moveB(as('999'), '999', 'PENDING'));   // ยกเลิกของตัวเอง
});
test('ลิงก์ส่งข้อสอบจ่ายซองไม่ได้', async () => {
  await setState('SUBMITTED');
  await assertFails(move(as('SUB:ส่งข้อสอบ'), 'SUB:ส่งข้อสอบ', `packets/${PKT}`, 'DISPATCHED'));
});
test('คนไม่ล็อกอินเปลี่ยนสถานะไม่ได้', async () => {
  await setState('PENDING');
  await assertFails(move(anon(), '', `packets/${PKT}`, 'SUBMITTED'));
});
test('① ครูคนไหนก็ส่งเข้าตู้ได้ (ฝากกันส่ง)', async () => {
  await setState('PENDING');
  await assertSucceeds(move(as('999'), '999', `packets/${PKT}`, 'SUBMITTED'));
});
test('คนที่ส่งเองยกเลิกได้ / ครูคนอื่นยกเลิกไม่ได้', async () => {
  await setState('PENDING');
  await move(as('999'), '999', `packets/${PKT}`, 'SUBMITTED');
  await assertFails(move(as('888'), '888', `packets/${PKT}`, 'PENDING'));
  await assertSucceeds(move(as('999'), '999', `packets/${PKT}`, 'PENDING'));
});
test('② ครูทั่วไปจ่ายซองไม่ได้ / กองกลางได้', async () => {
  await setState('SUBMITTED');
  await assertFails(move(as('601'), '601', `packets/${PKT}`, 'DISPATCHED'));
  await assertSucceeds(move(as('440', 'center'), '440', `packets/${PKT}`, 'DISPATCHED'));
});
test('ข้ามขั้นไม่ได้ (ยังไม่ส่งเข้าตู้ → จ่ายซอง)', async () => {
  await setState('PENDING');
  await assertFails(move(as('440', 'center'), '440', `packets/${PKT}`, 'DISPATCHED'));
});
test('ถึงห้อง (ไม่บังคับ): กรรมการของซองได้ / กรรมการห้องอื่นไม่ได้', async () => {
  await setState('DISPATCHED');
  await assertFails(move(as('502'), '502', `packets/${PKT}`, 'ARRIVED_ROOM'));
  await assertSucceeds(move(as('501'), '501', `packets/${PKT}`, 'ARRIVED_ROOM'));
});
test('③ รับคืนได้ทั้งจาก จ่ายแล้ว และ ถึงห้องแล้ว', async () => {
  await setState('DISPATCHED');
  await assertSucceeds(move(as('440', 'center'), '440', `packets/${PKT}`, 'RETURNED_CENTER'));
  await setState('ARRIVED_ROOM');
  await assertSucceeds(move(as('440', 'center'), '440', `packets/${PKT}`, 'RETURNED_CENTER'));
});
test('③.5 ตรวจสอบ: ผ่าน/ไม่ผ่าน โดยกองกลาง · ครูทั่วไปทำไม่ได้', async () => {
  await setState('RETURNED_CENTER');
  await assertFails(move(as('601'), '601', `packets/${PKT}`, 'VERIFIED'));
  await assertSucceeds(move(as('440', 'center'), '440', `packets/${PKT}`, 'FLAGGED'));
  await assertSucceeds(move(as('440', 'center'), '440', `packets/${PKT}`, 'VERIFIED'));   // แก้แล้ว
});
test('ยังไม่ตรวจสอบ → ครูรับไปตรวจไม่ได้', async () => {
  await setState('RETURNED_CENTER');
  await assertFails(move(as('440', 'center'), '440', `packets/${PKT}`, 'DELIVERED_TEACHER'));
  await setState('FLAGGED');
  await assertFails(move(as('440', 'center'), '440', `packets/${PKT}`, 'DELIVERED_TEACHER'));
});
test('ลิงก์จุดสแกน (ST:…) ทำหน้าที่กองกลางได้', async () => {
  await setState('SUBMITTED');
  await assertSucceeds(move(as('ST:กองกลาง1', 'center'), 'ST:กองกลาง1', `packets/${PKT}`, 'DISPATCHED'));
});
test('④ ครูรับไปตรวจ: ครูที่ล็อกอิน/ลิงก์ส่งข้อสอบกดรับเองได้ · กองกลางก็ได้ · ไม่ล็อกอินไม่ได้', async () => {
  await setState('VERIFIED');
  await assertFails(move(env.unauthenticatedContext().firestore(), '', `packets/${PKT}`, 'DELIVERED_TEACHER'));
  await assertSucceeds(move(as('SUB:ตู้ข้อสอบ'), 'SUB:ตู้ข้อสอบ', `packets/${PKT}`, 'DELIVERED_TEACHER'));
  await setState('VERIFIED');
  await assertSucceeds(move(as('601'), '601', `packets/${PKT}`, 'DELIVERED_TEACHER'));
  await setState('VERIFIED');
  await assertSucceeds(move(as('440', 'center'), '440', `packets/${PKT}`, 'DELIVERED_TEACHER'));
});
test('เปลี่ยนสถานะโดยไม่เขียน event ไม่ได้', async () => {
  await setState('PENDING');
  await assertFails(updateDoc(doc(as('999'), `exam_sessions/${T}/packets/${PKT}`),
    { state: 'SUBMITTED', updated_by: '999', updated_at: serverTimestamp(), last_event_id: 'x1' }));
});
test('ปลอมชื่อผู้บันทึกไม่ได้', async () => {
  await setState('PENDING');
  await assertFails(move(as('999'), '111', `packets/${PKT}`, 'SUBMITTED'));
});
test('แก้ฟิลด์อื่นนอกจากสถานะไม่ได้', async () => {
  await assertFails(updateDoc(doc(as('440', 'center'), `exam_sessions/${T}/packets/${PKT}`), { room: '9999' }));
});
test('event แก้/ลบไม่ได้', async () => {
  const db = as('440', 'center');
  await setState('SUBMITTED'); await move(db, '440', `packets/${PKT}`, 'DISPATCHED', 'evfix');
  await assertFails(updateDoc(doc(db, `exam_sessions/${T}/events/evfix`), { to: 'X' }));
  await assertFails(deleteDoc(doc(db, `exam_sessions/${T}/events/evfix`)));
});
test('เฉพาะแอดมินนำเข้า/ลบซองได้', async () => {
  await assertFails(setDoc(doc(as('440', 'center'), `exam_sessions/${T}/packets/NEW`), { state: 'PENDING' }));
  await assertSucceeds(setDoc(doc(as('444', 'admin'), `exam_sessions/${T}/packets/NEW`), { state: 'PENDING' }));
  await assertSucceeds(deleteDoc(doc(as('444', 'admin'), `exam_sessions/${T}/packets/NEW`)));
});
test('collection ที่ไม่ได้ระบุ ปิดแม้ล็อกอินแล้ว', async () => {
  await assertFails(setDoc(doc(as('444', 'admin'), 'random/x'), { a: 1 }));
});
test('ระบบเดิมยังทำงาน: แบบประเมิน/TestBlueprint/Asset Allocation', async () => {
  const db = anon();
  await assertSucceeds(setDoc(doc(collection(db, 'final_exam_surveys')), { a: 1 }));
  await assertSucceeds(setDoc(doc(collection(db, 'assessment_tool_surveys')), { a: 1 }));
  await assertSucceeds(setDoc(doc(db, 'survey_config/x'), { a: 1 }));
  // TestBlueprint: รูปแบบ วผ.29 ที่ถูกต้องเท่านั้น (กฎจาก 6c792b19) · ลบไม่ได้
  await assertSucceeds(setDoc(doc(db, 'test_blueprints/2569_2_ค20206_MID'),
    { course_code: 'ค20206', exam_type: 'MID', term: '2', year: '2569', rows: [], teacher_name: 'ครู' }));
  await assertFails(setDoc(doc(db, 'test_blueprints/x'), { a: 1 }));
  await assertFails(deleteDoc(doc(db, 'test_blueprints/2569_2_ค20206_MID')));
  await assertSucceeds(setDoc(doc(db, 'asset_allocation_teams/x'), { a: 1 }));
  await assertSucceeds(getDoc(doc(db, 'student_list/x')));
});

test('ส่งวิชา + ซองรายห้องของวิชานั้นพร้อมกันด้วย event เดียว (ลิงก์ส่งข้อสอบ)', async () => {
  await setState('PENDING');
  const db = as('SUB:ส่งข้อสอบ'), evId = 'evBoth', b = writeBatch(db);
  const f = { state: 'SUBMITTED', updated_by: 'SUB:ส่งข้อสอบ', updated_at: serverTimestamp(), last_event_id: evId };
  b.update(doc(db, `exam_sessions/${T}/bundles/${BND}`), { ...f, envelope_count: 3 });
  b.update(doc(db, `exam_sessions/${T}/packets/${PKT}`), f);
  b.set(doc(db, `exam_sessions/${T}/events/${evId}`), { target_id: `bundles/${BND}`, to: 'SUBMITTED', by_teaccode: 'SUB:ส่งข้อสอบ', at: serverTimestamp() });
  await assertSucceeds(b.commit());
});
test('ยกเลิกของตัวเองได้ภายใน 15 นาที · เกินแล้วต้องให้กองกลางยกเลิก', async () => {
  await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), `exam_sessions/${T}/bundles/${BND}`),
    { state: 'SUBMITTED', updated_by: 'SUB:ส่งข้อสอบ', updated_at: new Date(Date.now() - 20 * 60e3) }));
  await assertFails(moveB(as('SUB:ส่งข้อสอบ'), 'SUB:ส่งข้อสอบ', 'PENDING'));
  await assertSucceeds(moveB(as('440', 'center'), '440', 'PENDING'));
});

// กองกลางโยกกรรมการคุมสอบ (ครูลา)
function swap(db, code, codes, extra = {}, evId = 'ev' + Math.random().toString(36).slice(2)) {
  const b = writeBatch(db);
  b.update(doc(db, `exam_sessions/${T}/packets/${PKT}`), { proctor_codes: codes, updated_by: code, updated_at: serverTimestamp(), last_event_id: evId, ...extra });
  b.set(doc(db, `exam_sessions/${T}/events/${evId}`), { target_id: `packets/${PKT}`, kind: 'PROCTOR_SWAP', by_teaccode: code, at: serverTimestamp() });
  return b.commit();
}
test('โยกกรรมการ: กองกลางได้ · ครูทั่วไป/กรรมการเองไม่ได้', async () => {
  await assertFails(swap(as('999'), '999', ['777']));
  await assertFails(swap(as('501'), '501', ['777']));
  await assertSucceeds(swap(as('440', 'center'), '440', ['777'], { proctor_swaps: [{ from: '501', to: '777' }] }));
});
test('โยกกรรมการ: ต้องมี event · เปลี่ยนสถานะ/ห้องพร้อมกันไม่ได้ · รายชื่อว่างไม่ได้', async () => {
  await assertFails(updateDoc(doc(as('440', 'center'), `exam_sessions/${T}/packets/${PKT}`), { proctor_codes: ['777'] }));
  await assertFails(swap(as('440', 'center'), '440', ['777'], { state: 'DISPATCHED' }));
  await assertFails(swap(as('440', 'center'), '440', ['777'], { room: '1101' }));
  await assertFails(swap(as('440', 'center'), '440', []));
});
