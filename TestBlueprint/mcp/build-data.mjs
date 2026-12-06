// สร้าง mcp/data/courses.json จากข้อมูลชุดเดียวกับเว็บ วผ.29 — ส่งออกเฉพาะฟิลด์ใน allowlist
// (ไม่มีชื่อครู / ผู้ยืนยัน / ข้อมูลบุคคล)   รัน: node mcp/build-data.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const HERE = dirname(fileURLToPath(import.meta.url));
const TB = join(HERE, '..');
const courses = require('../js/courses.js');

export const COURSE_FIELDS = ['course_code', 'course_name', 'grade_level', 'learning_area',
  'mid_exam', 'fin_exam', 'midterm_cutoff', 'indicators'];
export const UNIT_FIELDS = ['unit_no', 'unit_name', 'score_total', 'indicators', 'outcome_nos'];

function loadWindowVar(file, name) {
  const ctx = { window: {} };
  vm.runInNewContext(readFileSync(file, 'utf8'), ctx, { filename: file });
  return ctx.window[name] || {};
}

function pick(obj, fields) {
  const out = {};
  for (const f of fields) if (obj[f] !== undefined) out[f] = obj[f];
  return out;
}

export function buildCourses() {
  const raw = JSON.parse(readFileSync(join(TB, '..', 'assessment-plan', 'data', 'courses_2_2569.json'), 'utf8'));
  const sync = loadWindowVar(join(TB, 'data', 'assessment_plan_sync.js'), 'ASSESSMENT_PLAN_SYNC');
  const merged = courses.mergeAssessmentPlanOverrides(raw, sync);
  const out = {};
  for (const [code, c] of Object.entries(merged)) {
    const rec = pick(c, COURSE_FIELDS);
    rec.units = (c.units || []).map(u => pick(u, UNIT_FIELDS));
    out[code] = rec;
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const data = buildCourses();
  mkdirSync(join(HERE, 'data'), { recursive: true });
  writeFileSync(join(HERE, 'data', 'courses.json'), JSON.stringify(data));
  console.log(`courses.json: ${Object.keys(data).length} วิชา`);
}
