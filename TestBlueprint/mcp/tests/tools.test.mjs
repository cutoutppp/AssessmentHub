// เทสต์ tools.mjs — ใช้รายวิชาสังเคราะห์ + ตรวจ allowlist กับข้อมูลจริงทุกวิชา (ไม่มีชื่อคน)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import JSZip from 'jszip';
import * as T from '../tools.mjs';
import { buildCourses, COURSE_FIELDS, UNIT_FIELDS } from '../build-data.mjs';

const require = createRequire(import.meta.url);
const model = require('../../js/model.js');

const FAKE = {
  TST101: {
    course_code: 'TST101', course_name: 'วิชาทดสอบ', grade_level: 'ม.1', learning_area: 'ทดสอบ',
    mid_exam: 20, fin_exam: 20, midterm_cutoff: 2,
    units: [
      { unit_no: '1', unit_name: 'หน่วยหนึ่ง', score_total: 10, indicators: ['ว 1.1 ม.1/1 อธิบายเรื่องหนึ่ง', 'ว 1.1 ม.1/2 คำนวณเรื่องสอง'] },
      { unit_no: '2', unit_name: 'หน่วยสอง', score_total: 30, indicators: ['ว 1.2 ม.1/1 วิเคราะห์เรื่องสาม'] },
      { unit_no: '3', unit_name: 'หน่วยสาม', score_total: 20, indicators: ['ว 1.2 ม.1/2 ประเมินเรื่องสี่'] },
    ],
  },
};
const good = () => ({
  course_code: 'TST101', exam_type: 'MID',
  objective: { count: 16, points_each: 1 }, subjective: { count: 1, points: [4] },
  rows: [
    { unit_no: '1', indicator: 'ว 1.1 ม.1/1', bloom: 1, obj_items: '1-3' },
    { unit_no: '1', indicator: 'ว 1.1 ม.1/2', bloom: 3, obj_items: '4' },
    { unit_no: '2', indicator: 'ว 1.2 ม.1/1 วิเคราะห์เรื่องสาม', bloom: 2, obj_items: '5-12' },
    { unit_no: '2', indicator: 'ว 1.2 ม.1/1', bloom: 4, obj_items: '13-16', subj_items: '1' },
  ],
});

const TC = { teacher_confirmed: true };

test.beforeEach(() => T.setCourses(FAKE));

test('จำนวนข้อ: ไม่ยืนยัน → error ไม่ออกรหัส', () => {
  const r = T.validateDraft({ draft: good() });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some(e => e.code === 'COUNT_UNVERIFIED'));
  assert.equal(r.draft_code, undefined);
});

test('จำนวนข้อ: token จาก check_exam ตรง → ผ่าน, AI อ่านตก (ไฟล์มากกว่าร่าง) → COUNT_MISMATCH', async () => {
  const mk = (n) => Array.from({ length: n }, (_, i) => `${i + 1}. ข้อที่ ${i + 1}\nก. หนึ่ง\nข. สอง\nค. สาม\nง. สี่`).join('\n') + `\n${n + 1}. จงอธิบาย`;
  const ok = await T.checkExam({ text: mk(16) });
  assert.deepEqual([ok.counts.objective, ok.counts.subjective], [16, 1]);
  const r1 = T.validateDraft({ draft: good(), count_check: { token: ok.count_token } });
  assert.equal(r1.ok, true, JSON.stringify(r1.errors));
  assert.ok(!r1.warnings.some(w => w.code === 'COUNT_TEACHER_CONFIRMED'));
  const more = await T.checkExam({ text: mk(18) });
  const r2 = T.validateDraft({ draft: good(), count_check: { token: more.count_token } });
  assert.ok(r2.errors.some(e => e.code === 'COUNT_MISMATCH' && /ปรนัย 18/.test(e.msg)));
  assert.equal(r2.draft_code, undefined);
});

test('จำนวนข้อ: token ที่แก้ตัวเลขเอง → COUNT_TOKEN_INVALID', async () => {
  const t = (await T.checkExam({ text: '1. ก\nก. 1\nข. 2\nค. 3\nง. 4'})).count_token;
  const forged = t.replace(/^CNT1\.1\./, 'CNT1.16.');
  const r = T.validateDraft({ draft: good(), count_check: { token: forged } });
  assert.ok(r.errors.some(e => e.code === 'COUNT_TOKEN_INVALID'));
});

test('จำนวนข้อ: ครูยืนยันเอง → ผ่านพร้อมคำเตือน', () => {
  const r = T.validateDraft({ draft: good(), count_check: TC });
  assert.equal(r.ok, true);
  assert.ok(r.warnings.some(w => w.code === 'COUNT_TEACHER_CONFIRMED'));
});

test('allowlist: ข้อมูลจริงทุกวิชาไม่มีฟิลด์นอก allowlist และไม่มีชื่อครู', () => {
  const data = buildCourses();
  assert.ok(Object.keys(data).length > 100);
  const ctx = { window: {} };
  vm.runInNewContext(readFileSync(new URL('../../../assessment-plan/data/teacher_directory.js', import.meta.url), 'utf8'), ctx);
  const dirText = JSON.stringify(ctx.window);
  const names = new Set((dirText.match(/(?:นาย|นางสาว|นาง)\s*[ก-๙]+\s+[ก-๙]+/g) || []).map(s => s.replace(/\s+/g, ' ')));
  assert.ok(names.size > 10, 'ควรอ่านรายชื่อครูได้เพื่อใช้ตรวจ');
  T.setCourses(data);
  for (const c of Object.values(data)) {
    for (const k of Object.keys(c)) assert.ok(k === 'units' || COURSE_FIELDS.includes(k), `ฟิลด์ ${k}`);
    for (const u of c.units) for (const k of Object.keys(u)) assert.ok(UNIT_FIELDS.includes(k), `ฟิลด์หน่วย ${k}`);
    const out = JSON.stringify([T.getCourse({ course_code: c.course_code, exam_type: 'MID' }), T.getCourse({ course_code: c.course_code, exam_type: 'FINAL' })]);
    for (const n of names) assert.ok(!out.includes(n), `${c.course_code} มีชื่อครูหลุด`);
  }
});

test('find_course / get_course', () => {
  assert.equal(T.findCourse({ query: 'tst' }).courses[0].course_code, 'TST101');
  assert.equal(T.findCourse({ query: 'วิชาทดสอบ' }).count, 1);
  const c = T.getCourse({ course_code: 'TST101', exam_type: 'MID' });
  assert.equal(c.exam_score, 20);
  assert.deepEqual(c.units.map(u => u.unit_no), ['1', '2']);
  assert.deepEqual(c.units.map(u => u.expected_share_pct), [25, 75]);
  assert.equal(c.units[0].indicators[0].code, 'ว 1.1 ม.1/1');
  assert.deepEqual(T.getCourse({ course_code: 'TST101', exam_type: 'FINAL' }).units.map(u => u.unit_no), ['3']);
  assert.throws(() => T.getCourse({ course_code: 'NOPE' }), /ไม่พบรายวิชา/);
});

test('bloom_reference มี 6 ระดับ + กฎ', () => {
  const b = T.bloomReference();
  assert.equal(b.levels.length, 6);
  assert.ok(b.levels[0].keywords.length > 3);
  assert.deepEqual(b.rules.required_levels, [2, 3]);
});

test('validate_draft ผ่าน → ได้ลิงก์นำเข้า และถอดกลับได้ draft ที่ model.validate ไม่มี error', () => {
  const r = T.validateDraft({ draft: good(), count_check: TC });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.ok(r.import_link.includes('#import=WP29:1:'));
  const d = T.decodeDraft(r.draft_code);
  assert.equal(d.course_code, 'TST101');
  assert.ok(model.SUPPORTED_DRAFT_VERSIONS.includes(d.v), `เว็บต้องรับร่าง v${d.v} ที่ MCP ออก`);
  assert.equal(d.rows[0].indicator, 'ว 1.1 ม.1/1 อธิบายเรื่องหนึ่ง');
  assert.equal(d.rows[0].unit_name, 'หน่วยหนึ่ง');
  assert.equal(model.validate(d, FAKE.TST101).filter(i => i.level === 'error').length, 0);
});

test('validate_draft ผลเท่ากับ model.validate และไม่ออกรหัสเมื่อมี error', () => {
  const bad = good();
  bad.rows[2].bloom = 1; bad.rows[0].obj_items = '1-3'; // ความจำ 11/17 > 30%
  const r = T.validateDraft({ draft: bad, count_check: TC });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some(e => e.code === 'BLOOM_REMEMBER_MAX'));
  assert.equal(r.draft_code, undefined);
  assert.equal(r.import_link, undefined);
  const { draft, course } = T.buildDraft(bad);
  const expected = model.validate(draft, course).filter(i => i.level === 'error').map(i => i.code).sort();
  assert.deepEqual(r.errors.map(e => e.code).sort(), expected);
});

test('หน่วย/ตัวชี้วัดที่ไม่มีจริง → error (กัน AI แต่งตัวชี้วัด)', () => {
  const d = good();
  d.rows[0].indicator = 'ว 9.9 ม.1/9';
  d.rows[1].unit_no = '3';
  const r = T.validateDraft({ draft: d, count_check: TC });
  assert.ok(r.errors.some(e => e.code === 'INDICATOR_UNKNOWN'));
  assert.ok(r.errors.some(e => e.code === 'UNIT_UNKNOWN'));
  assert.equal(r.draft_code, undefined);
});

test('สัดส่วนรายหน่วยห่างจาก วผ.19 → เตือน (ไม่บล็อก)', () => {
  const d = good();
  d.rows = [
    { unit_no: '1', indicator: 'ว 1.1 ม.1/1', bloom: 2, obj_items: '1-12' },
    { unit_no: '1', indicator: 'ว 1.1 ม.1/2', bloom: 3, obj_items: '13-14' },
    { unit_no: '2', indicator: 'ว 1.2 ม.1/1', bloom: 4, obj_items: '15-16', subj_items: '1' },
  ];
  const r = T.validateDraft({ draft: d, count_check: TC });
  assert.ok(r.warnings.some(w => w.code === 'UNIT_BALANCE'));
  assert.equal(r.unit_balance.find(u => u.unit_no === '1').off_balance, true);
});

const mkDocx = async (body) => {
  const z = new JSZip();
  z.file('word/document.xml', `<w:document><w:body>${body}</w:body></w:document>`);
  return (await z.generateAsync({ type: 'nodebuffer' })).toString('base64');
};
const p = (t, rpr = '') => `<w:p><w:r>${rpr}<w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
const item = (no, ans) => p(`${no}. คำถาม ${no}`) + ['แมว', 'หมา', 'ไก่', 'ปลา'].map((c, k) => p(`${'กขคง'[k]}. ${c}`, k === ans ? '<w:rPr><w:b/></w:rPr>' : '')).join('');

test('check_exam: docx ฉบับเฉลย → แนะนำ mode=answer แล้วได้การกระจายเฉลย', async () => {
  const b64 = await mkDocx([0, 1, 2, 3, 0, 1].map((a, i) => item(i + 1, a)).join(''));
  const r1 = await T.checkExam({ docx_base64: b64 });
  assert.equal(r1.answer_detected, true);
  assert.ok(r1.warnings.some(w => /mode="answer"/.test(w)));
  const r2 = await T.checkExam({ docx_base64: b64, mode: 'answer', expected: { obj_count: 6 } });
  assert.equal(r2.counts.objective, 6);
  assert.equal(r2.key_source, 'marks');
  assert.deepEqual(r2.key_distribution.map(d => d.count), [2, 2, 1, 1]);
  assert.ok(r2.findings.some(f => /ห้ามนำไฟล์นี้ไปพิมพ์/.test(f.msg)));
});

test('check_exam: text + input ผิดรูป → error ภาษาไทย ไม่ crash', async () => {
  const r = await T.checkExam({ text: '1. ข้อแรก\nก. หนึ่ง\nข. สอง\nค. สาม\nง. สี่' });
  assert.equal(r.counts.objective, 1);
  assert.ok(r.warnings.some(w => /ตรวจจากข้อความ/.test(w)));
  await assert.rejects(T.checkExam({}), /ส่ง docx_base64 หรือ text/);
  await assert.rejects(T.checkExam({ docx_base64: 'bm90IGEgemlw' }), /เปิดไฟล์ไม่ได้/);
  await assert.rejects(T.checkExam({ docx_base64: Buffer.alloc(T.MAX_DOCX_BYTES + 10).toString('base64') }), /ใหญ่เกิน/);
});
