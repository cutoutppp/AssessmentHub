import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const cloud = require('../js/cloud.js');

test('cloud.docIdFor builds deterministic Firestore document IDs in test_blueprints', () => {
  assert.equal(cloud.COLLECTION, 'test_blueprints');
  assert.equal(cloud.docIdFor('ค21102', 'MID', '2', '2569'), '2569_2_ค21102_MID');
  assert.equal(cloud.docIdFor('I30202', 'final', '2', '2569'), '2569_2_I30202_FINAL');
  assert.equal(cloud.docIdFor('', 'MID'), '');
});

test('cloud.buildBlueprintPayload serializes complete blueprint metadata and totals', () => {
  const draft = {
    course_code: 'ค21102',
    exam_type: 'MID',
    term: '2',
    year: '2569',
    learning_area: 'คณิตศาสตร์',
    teacher_name: 'นางสาวรัศมี เฮงอรุณ, นางประพาฬรัตน์ เอี่ยมโซ้',
    objective: { count: 20, points_each: 0.5 },
    subjective: { count: 2, points: [2, 3] },
    rows: [
      { unit_no: '1', unit_name: 'สมการ', indicator: 'ค 1.3 ม.1/1', bloom: 2, obj_items: '1-10', subj_items: '21' },
      { unit_no: '2', unit_name: 'อัตราส่วน', indicator: 'ค 1.1 ม.1/3', bloom: 3, obj_items: '11-20', subj_items: '22' },
    ],
  };
  const course = {
    course_code: 'ค21102',
    course_name: 'คณิตศาสตร์ 2',
    grade_level: 'ม.1',
    learning_area: 'คณิตศาสตร์',
  };

  const payload = cloud.buildBlueprintPayload(draft, course);
  assert.equal(payload.type, 'wp29_blueprint_2_2569');
  assert.equal(payload.course_code, 'ค21102');
  assert.equal(payload.course_name, 'คณิตศาสตร์ 2');
  assert.equal(payload.total_items, 22);
  assert.equal(payload.total_score, 15);
  assert.equal(payload.rows.length, 2);
  assert.equal(payload.saved_by, 'นางสาวรัศมี เฮงอรุณ, นางประพาฬรัตน์ เอี่ยมโซ้');
  assert.ok(typeof payload.updated_at === 'string' && payload.updated_at.length > 10);
});
