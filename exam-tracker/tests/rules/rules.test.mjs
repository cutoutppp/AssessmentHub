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

test('ใครก็อ่านสถานะซองได้ (จอกองกลาง)', async () => {
  await assertSucceeds(getDoc(doc(anon(), `exam_sessions/${T}/packets/${PKT}`)));
});
test('คนไม่ล็อกอินเปลี่ยนสถานะไม่ได้', async () => {
  await assertFails(move(anon(), '', `packets/${PKT}`, 'DISPATCHED'));
});
test('กองกลางเดินหน้า 1 ขั้นได้', async () => {
  await assertSucceeds(move(as('440', 'center'), '440', `packets/${PKT}`, 'DISPATCHED'));
});
test('กองกลางข้ามขั้นไม่ได้', async () => {
  await assertFails(move(as('440', 'center'), '440', `packets/${PKT}`, 'ARRIVED_ROOM'));
});
test('เปลี่ยนสถานะโดยไม่เขียน event ไม่ได้', async () => {
  const db = as('440', 'center');
  await assertFails(updateDoc(doc(db, `exam_sessions/${T}/packets/${PKT}`),
    { state: 'DISPATCHED', updated_by: '440', updated_at: serverTimestamp(), last_event_id: 'x1' }));
});
test('ปลอมชื่อผู้บันทึกไม่ได้', async () => {
  await assertFails(move(as('440', 'center'), '999', `packets/${PKT}`, 'DISPATCHED'));
});
test('กองกลางแก้ฟิลด์อื่นนอกจากสถานะไม่ได้', async () => {
  const db = as('440', 'center');
  await assertFails(updateDoc(doc(db, `exam_sessions/${T}/packets/${PKT}`), { room: '9999' }));
});
test('กรรมการของห้องบันทึก "ถึงห้อง" ได้ / กรรมการห้องอื่นไม่ได้', async () => {
  await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), `exam_sessions/${T}/packets/${PKT}`), { state: 'DISPATCHED' }));
  await assertFails(move(as('502'), '502', `packets/${PKT}`, 'ARRIVED_ROOM'));
  await assertSucceeds(move(as('501'), '501', `packets/${PKT}`, 'ARRIVED_ROOM'));
});
test('กรรมการบันทึกสถานะของกองกลาง (ส่งซอง) ไม่ได้', async () => {
  await assertFails(move(as('501'), '501', `packets/${PKT}`, 'DISPATCHED'));
});
test('ครูผู้สอนรับซองไปตรวจได้เฉพาะวิชาตน', async () => {
  await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), `exam_sessions/${T}/packets/${PKT}`), { state: 'STORED_CABINET' }));
  await assertFails(move(as('602'), '602', `packets/${PKT}`, 'DELIVERED_TEACHER'));
  await assertSucceeds(move(as('601'), '601', `packets/${PKT}`, 'DELIVERED_TEACHER'));
});
test('ครูทั่วไปบันทึกรับมัดรายวิชาไม่ได้ / กองกลางได้', async () => {
  await assertFails(move(as('601'), '601', `bundles/${BND}`, 'SUBMITTED'));
  await assertSucceeds(move(as('440', 'center'), '440', `bundles/${BND}`, 'SUBMITTED'));
});
test('event แก้/ลบไม่ได้', async () => {
  const db = as('440', 'center');
  await move(db, '440', `packets/${PKT}`, 'DISPATCHED', 'evfix');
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
  await assertSucceeds(setDoc(doc(db, 'test_blueprints/x'), { a: 1 }));
  await assertSucceeds(setDoc(doc(db, 'asset_allocation_teams/x'), { a: 1 }));
  await assertSucceeds(getDoc(doc(db, 'student_list/x')));
});
