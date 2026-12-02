// รัน: node --test exam-tracker/tests/
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const C = require('../exam-core.js');
const dirSrc = fs.readFileSync(path.join(__dirname, '../../assessment-plan/data/teacher_directory.js'), 'utf8');
const sb = { window: {} }; vm.runInNewContext(dirSrc, sb); const DIR = sb.window.TEACHER_CODE_MAP;

test('subject code → ASCII', () => {
  assert.equal(C.subjAscii('ว21101'), 'SC21101');
  assert.equal(C.subjAscii('ท21101 '), 'TH21101');
  assert.equal(C.subjAscii('I30201'), 'IS30201');
});
test('room parsing', () => {
  assert.deepEqual(C.parseRoom('3208'), { ok: true, code: '3208', label: '3208', building: '3', floor: '2' });
  assert.equal(C.parseRoom('2103–4').code, '2103_4');
  assert.equal(C.parseRoom('ชค.1').code, 'CK1');
  assert.equal(C.parseRoom('').ok, false);
  assert.equal(C.parseRoom('9101').ok, false);
});
test('IDs are ASCII only', () => {
  const r = C.build([{ date: '2569-12-21', start: '08:30', end: '09:30', room: '3208', class_name: 'ม.1/1', subj_code: 'ว21102', subj_name: 'x', teachers: '', proctors: 'ครูก' }], '692', {});
  assert.equal(r.packets[0].id, 'P692-SC21102-M1-1');
  assert.equal(r.packets[0].bundle_id, 'B692-SC21102');
  assert.match(r.packets[0].id, /^[\x20-\x7e]+$/);
});
test('proctor double-booking is an error', () => {
  const base = { date: '2026-12-21', start: '08:30', end: '09:30', subj_code: 'ว21102', proctors: 'ครูก' };
  const r = C.build([{ ...base, room: '3208' }, { ...base, room: '3209', start: '09:00', end: '10:00' }], '692', {});
  assert.ok(r.issues.some(i => i.kind === 'กรรมการชนเวลา' && i.level === 'err'));
});
test('real 1/69 data imports', () => {
  const html = fs.readFileSync(path.join(__dirname, '../record.html'), 'utf8');
  const db = JSON.parse(html.match(/const examDb = (\[[\s\S]*?\]);/)[1]);
  const r = C.build(C.fromLegacyExamDb(db), '691', DIR);
  const ids = r.packets.map(p => p.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every(id => /^[\x20-\x7e]+$/.test(id)));
  const kinds = {}; r.issues.forEach(i => kinds[i.level + ':' + i.kind] = (kinds[i.level + ':' + i.kind] || 0) + 1);
  console.log('summary', r.summary, kinds);
});

test('packet ID stays the same when date/room/proctor change', () => {
  const row = { date: '2569-12-21', start: '08:30', end: '09:30', room: '3208', class_name: 'ม.3/2', subj_code: 'ว23102', subj_name: 'x', teachers: '', proctors: 'ก' };
  const a = C.build([row], '692', {}).packets[0].id;
  const b = C.build([{ ...row, date: '2569-12-22', start: '13:00', end: '14:00', room: '2101', proctors: 'ข' }], '692', {}).packets[0].id;
  assert.equal(a, 'P692-SC23102-M3-2'); assert.equal(a, b);
});
test('two classes in one room = one envelope', () => {
  const row = { date: '2569-12-21', start: '08:30', end: '09:30', room: '3208', subj_code: 'ว20201', subj_name: 'x', teachers: '', proctors: 'ก' };
  const r = C.build([{ ...row, class_name: 'ม.1/1' }, { ...row, class_name: 'ม.1/2' }], '692', {});
  assert.equal(r.packets.length, 1); assert.equal(r.packets[0].id, 'P692-SC20201-M1-1_M1-2');
});

test('normDate: ISO, พ.ศ., วัน/เดือน/ปี แบบไทย, ค่าผิด', () => {
  assert.equal(C.normDate('2026-09-28'), '2026-09-28');
  assert.equal(C.normDate('2569-9-28'), '2026-09-28');
  assert.equal(C.normDate('28/9/2569'), '2026-09-28');
  assert.equal(C.normDate('21/12/2026'), '2026-12-21');
  assert.equal(C.normDate('9/28/69'), '');      // รูปแบบกำกวมจาก SheetJS → ให้ขึ้น error แทนเดาผิด
  assert.equal(C.normDate('31/13/2569'), '');
});

test('bundlesFromPlan: รายวิชาจากแผนวัดผล 2/2569 (ไม่ต้องรอตารางสอบ)', () => {
  const w = {}; vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../TestBlueprint/data/assessment_plan_sync.js'), 'utf8'), { window: w });
  const c = {}; vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../assessment-plan/data/courses_2_2569.js'), 'utf8'), { window: c });
  const { bundles, issues } = C.bundlesFromPlan(w.ASSESSMENT_PLAN_SYNC, c.COURSES_2_2569, '692', DIR);
  assert.equal(bundles.length, 218);
  const b = bundles.find(x => x.subj_code === 'ค20206');
  assert.equal(b.id, 'B692-MA20206');                  // ID เดียวกับที่ build() ตั้งจากตารางสอบ
  assert.ok(b.subj_name && b.teacher_codes.length && !b.teacher_codes[0].startsWith('N:'));
  assert.equal(b.state, 'PENDING');
  assert.ok(issues.length <= 2, 'ชื่อครูที่หาไม่เจอ: ' + issues.map(i => i.msg).join(', '));
});

test('keepState: นำเข้าซ้ำไม่ทับสถานะ / จำนวนซอง', () => {
  const row = { id: 'x', subj_name: 'ใหม่', state: 'PENDING' };
  assert.deepEqual(C.keepState(row, null), row);
  const kept = C.keepState(row, { state: 'SUBMITTED', updated_by: '444', envelope_count: 5, subj_name: 'เก่า' });
  assert.equal(kept.state, 'SUBMITTED'); assert.equal(kept.envelope_count, 5); assert.equal(kept.subj_name, 'ใหม่');
});

test('bundlesFromPlan maps typo code ว22320 to SGS code ว23220 without duplicates', () => {
  const plan = { 'ว22320': { course_code: 'ว22320', teachers: [] }, 'ว23220': { course_code: 'ว23220', teachers: ['x'] } };
  const courses = { 'ว22320': { course_name: 'วิทยาศาสตร์พลังสิบ 6', grade_level: 'ม.3' } };
  const { bundles } = C.bundlesFromPlan(plan, courses, '692', {});
  assert.equal(bundles.length, 1);
  assert.equal(bundles[0].subj_code, 'ว23220');
  assert.equal(bundles[0].subj_name, 'วิทยาศาสตร์พลังสิบ 6');
  assert.equal(bundles[0].teacher_names[0], 'x');
});

test('build (ตารางสอบ) แก้รหัส ว22320 → ว23220 ให้ต่อกับวิชาที่ครูส่งแล้ว', () => {
  const rows = [{ date: '2026-12-21', start: '08:30', end: '09:30', room: '3208', class_name: 'ม.3/1', subj_code: 'ว22320', subj_name: 'พลังสิบ 6', teachers: '', proctors: 'x' }];
  const r = C.build(rows, '692', {});
  assert.equal(r.packets[0].subj_code, 'ว23220');
  assert.equal(r.packets[0].bundle_id, 'B692-SC23220');
});
