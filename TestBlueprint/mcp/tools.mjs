// ฟังก์ชันของ MCP — บริสุทธิ์ ไม่มี side effect ไม่เรียก AI ไม่เขียนไฟล์/ฐานข้อมูล
// กฎทั้งหมดมาจาก ../js/*.js ชุดเดียวกับเว็บ วผ.29 (ห้ามเขียนกฎซ้ำที่นี่)
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = dirname(fileURLToPath(import.meta.url));
const config = require('../js/config.js');
const courses = require('../js/courses.js');
const model = require('../js/model.js');
const QC = require('../js/qc.js');
const { BLOOM_GUIDE } = require('../js/bloom_guide.js');

export const MAX_DOCX_BYTES = 5 * 1024 * 1024;
export const WEB_URL = process.env.WP29_WEB_URL || 'https://cutoutppp.github.io/AssessmentHub/TestBlueprint/';
export const CODE_PREFIX = 'WP29:1:';

export class ToolError extends Error {}

let COURSES = null;
export function loadCourses() {
  if (COURSES) return COURSES;
  const file = join(HERE, 'data', 'courses.json');
  if (!existsSync(file)) throw new ToolError('ยังไม่มีข้อมูลรายวิชา (รัน node mcp/build-data.mjs ก่อน)');
  COURSES = JSON.parse(readFileSync(file, 'utf8'));
  return COURSES;
}
export function setCourses(data) { COURSES = data; }

const examTypeOf = t => (String(t || 'MID').toUpperCase() === 'FINAL' ? 'FINAL' : 'MID');
const examLabel = t => (examTypeOf(t) === 'FINAL' ? 'ปลายภาค' : 'กลางภาค');

function requireCourse(code) {
  const c = loadCourses()[String(code || '').trim().toUpperCase()] || loadCourses()[String(code || '').trim()];
  if (!c) throw new ToolError(`ไม่พบรายวิชา "${code}" — ใช้ find_course ค้นหารหัสที่ถูกต้องก่อน`);
  return c;
}

// ---------------------------------------------------------------- find_course
export function findCourse({ query }) {
  const q = String(query || '').trim().toLowerCase().replace(/\s+/g, '');
  if (!q) throw new ToolError('ระบุรหัสวิชาหรือชื่อวิชา');
  const hits = Object.values(loadCourses()).filter(c =>
    c.course_code.toLowerCase().includes(q) || String(c.course_name || '').replace(/\s+/g, '').toLowerCase().includes(q));
  return {
    count: hits.length,
    courses: hits.slice(0, 10).map(c => ({ course_code: c.course_code, course_name: c.course_name, grade_level: c.grade_level, learning_area: c.learning_area })),
  };
}

// ---------------------------------------------------------------- get_course
export function unitPlan(course, examType) {
  const units = courses.unitsInRange(course, examType);
  const sum = units.reduce((a, u) => a + (Number(u.score_total) || 0), 0);
  return {
    missingCutoff: Boolean(units.missingCutoff),
    units: units.map(u => ({
      unit_no: u.unit_no,
      unit_name: u.unit_name || '',
      score_total: Number(u.score_total) || 0,
      expected_share_pct: sum > 0 ? Math.round((Number(u.score_total) || 0) / sum * 1000) / 10 : null,
      indicators: courses.indicatorsForUnit(course, u).map(text => {
        const p = courses.parseIndicator(text);
        return { code: p.code || null, text };
      }),
    })),
  };
}

export function getCourse({ course_code, exam_type }) {
  const c = requireCourse(course_code);
  const type = examTypeOf(exam_type);
  const plan = unitPlan(c, type);
  return {
    course_code: c.course_code,
    course_name: c.course_name,
    grade_level: c.grade_level,
    learning_area: c.learning_area,
    exam_type: type,
    exam_label: examLabel(type),
    exam_score: courses.getCourseExamTotal(c, type),
    units: plan.units,
    notes: [
      plan.missingCutoff ? 'วิชานี้ไม่ได้กำหนดว่าหน่วยใดสอบกลางภาค — แสดงทุกหน่วย ให้ถามครูว่าออกหน่วยใดบ้าง' : null,
      'expected_share_pct = สัดส่วนคะแนนหน่วยในช่วงสอบ ใช้เป็นแนวทางว่าหน่วยไหนควรได้ประมาณกี่ข้อ (ไม่ใช่กฎบังคับ)',
    ].filter(Boolean),
  };
}

// ---------------------------------------------------------------- bloom_reference
// ข้อความต้อนรับ — ให้ AI ส่งต่อครูตามนี้ (ยืนยันว่าเชื่อมต่อได้ + บอกขั้นต่อไป)
export function startHere() {
  return {
    connected: true,
    show_to_teacher: [
      '✅ เชื่อมต่อเครื่องมือ วผ.29 ของโรงเรียนสำเร็จ',
      '',
      'ขั้นต่อไป:',
      '1) แนบไฟล์ข้อสอบ (Word .docx ดีที่สุด · แนบฉบับเฉลยได้ ทำตัวหนา/ไฮไลต์ตัวเลือกที่ถูก จะได้ตรวจการกระจายเฉลยด้วย)',
      '2) พิมพ์ "ทำ วผ.29"',
      '3) ตรวจตารางที่สรุปให้ (หน่วย · ตัวชี้วัด · ระดับบลูม · ข้อ) แล้วพิมพ์ "ยืนยัน" หรือบอกสิ่งที่ต้องแก้',
      '4) คลิกลิงก์ที่ได้ → เว็บ วผ.29 เปิดพร้อมร่าง → ตรวจ แล้วกด "☁ บันทึกขึ้นฐานข้อมูล"',
      '',
      '⚠ ห้ามส่งข้อมูลนักเรียน (ชื่อ เลขประจำตัว คะแนน) · ไฟล์ฉบับเฉลยห้ามส่งพิมพ์ · AI ร่างให้เท่านั้น ครูเป็นผู้ตัดสิน',
    ].join('\n'),
    note_for_ai: 'แสดง show_to_teacher ให้ครูตามนี้ (ปรับถ้อยคำได้เล็กน้อย ห้ามตัดคำเตือน) แล้วรอไฟล์ข้อสอบ',
  };
}

export function bloomReference() {
  return {
    levels: BLOOM_GUIDE.map(l => ({ level: l.n, name: l.name, required: l.must, note: l.note, meaning: l.mean, keywords: l.kw, question_patterns: l.stems })),
    rules: {
      remember_max_pct: config.BLOOM_RULES.rememberMaxPct,
      required_levels: config.BLOOM_RULES.requiredLevels,
      text: `ระดับ 1 ไม่บังคับ ถ้ามีต้องไม่เกินร้อยละ ${config.BLOOM_RULES.rememberMaxPct} ของจำนวนข้อทั้งฉบับ · ต้องมีระดับ ${config.BLOOM_RULES.requiredLevels.join(' และ ')}`,
    },
  };
}

// ---------------------------------------------------------------- check_exam
async function docxToParas(b64) {
  const buf = Buffer.from(String(b64 || ''), 'base64');
  if (!buf.length) throw new ToolError('ไฟล์ docx ว่าง หรือ base64 ไม่ถูกต้อง');
  if (buf.length > MAX_DOCX_BYTES) throw new ToolError(`ไฟล์ใหญ่เกิน ${MAX_DOCX_BYTES / 1024 / 1024} MB`);
  const JSZip = (await import('jszip')).default;
  let zip;
  try { zip = await JSZip.loadAsync(buf); } catch { throw new ToolError('เปิดไฟล์ไม่ได้ — ต้องเป็น .docx (Word)'); }
  const doc = zip.file('word/document.xml');
  if (!doc) throw new ToolError('ไม่พบเนื้อหา Word ในไฟล์ — ต้องเป็น .docx');
  const num = zip.file('word/numbering.xml');
  return QC.docxXmlToParas(await doc.async('string'), num ? await num.async('string') : '');
}

// ---------------------------------------------------------------- จำนวนข้อจากไฟล์จริง
// check_exam ออก count_token (จำนวนปรนัย/อัตนัยที่นับได้ + ลายนิ้วมือเนื้อหา + checksum)
// validate_draft บังคับให้จำนวนข้อในร่างตรงกับ token — กัน AI อ่านตกแล้วร่าง "ครบ" แค่ส่วนที่อ่านได้
// checksum กันพิมพ์/คัดลอกตัวเลขผิด ไม่ใช่ลายเซ็นกันปลอม (ไม่มี secret ใน server โดยเจตนา)
const sha = (s) => createHash('sha256').update(s).digest('hex');
export function makeCountToken(obj, subj, contentHash) {
  return `CNT1.${obj}.${subj}.${contentHash}.${sha(`wp29cnt|${obj}|${subj}|${contentHash}`).slice(0, 6)}`;
}
export function readCountToken(token) {
  const m = /^CNT1\.(\d+)\.(\d+)\.([0-9a-f]{8})\.([0-9a-f]{6})$/.exec(String(token || '').trim());
  if (!m || makeCountToken(+m[1], +m[2], m[3]) !== m[0]) return null;
  return { objective: +m[1], subjective: +m[2] };
}

export async function checkExam({ docx_base64, text, mode, key, expected }) {
  if (!docx_base64 && !text) throw new ToolError('ส่ง docx_base64 หรือ text อย่างใดอย่างหนึ่ง');
  if (text && Buffer.byteLength(text) > MAX_DOCX_BYTES) throw new ToolError('ข้อความยาวเกินไป');
  const paras = docx_base64 ? await docxToParas(docx_base64) : String(text).split(/\r?\n/).map(t => ({ text: t, emph: [] }));
  const exam = QC.parseExam(paras);
  const opt = {};
  if (mode === 'answer') opt.mode = 'answer';
  if (key) opt.key = String(key);
  if (expected && (expected.obj_count != null || expected.subj_count != null))
    opt.blueprint = { objective: expected.obj_count ?? null, subjective: expected.subj_count ?? null };
  const findings = QC.checkExam(exam, opt).map(f => ({ lvl: f.lvl === 'red' ? 'error' : 'warn', no: f.no ?? null, msg: f.msg }));
  const obj = exam.items.filter(x => x.choices.length);
  const nChoices = obj.length ? Math.max(...obj.map(x => x.choices.length)) : 4;
  const fileKey = QC.extractKey(exam);
  const answerDetected = exam.header.answerKeyLike || (fileKey.source === 'marks' && fileKey.key.filter(k => k != null).length >= 3);
  const usedKey = opt.key ? QC.parseKey(opt.key, obj.length) : (opt.mode === 'answer' ? fileKey.key : null);
  const contentHash = sha(exam.items.map(x => `${x.no}|${x.stem}`).join('\n')).slice(0, 8);
  return {
    mode: opt.mode || 'print',
    count_token: makeCountToken(obj.length, exam.items.length - obj.length, contentHash),
    answer_detected: Boolean(answerDetected),
    header: exam.header.text ? exam.header.text.slice(0, 300) : '',
    counts: { items: exam.items.length, objective: obj.length, subjective: exam.items.length - obj.length },
    items: exam.items.map(x => ({ no: x.no, section: x.sec, stem_preview: x.stem.slice(0, 60), choices: x.choices.length, has_image: Boolean(x.img) })),
    findings,
    key_source: opt.key ? 'given' : (opt.mode === 'answer' ? fileKey.source : null),
    key_distribution: usedKey ? QC.keyDistribution(usedKey, nChoices, obj[0]?.style) : null,
    warnings: [
      text && !docx_base64 ? 'ตรวจจากข้อความ: ตรวจตัวเน้นคำปฏิเสธ รูปภาพ และเฉลยจากตัวหนา/ไฮไลต์ไม่ได้' : null,
      exam.hasMath ? 'มีสมการ Word — ข้อที่มีสมการให้ครูตรวจด้วยตา' : null,
      answerDetected && opt.mode !== 'answer' ? 'ไฟล์นี้ดูเหมือนฉบับเฉลย — ถามครูว่าใช่หรือไม่ ถ้าใช่ให้เรียกซ้ำด้วย mode="answer"' : null,
    ].filter(Boolean),
  };
}

// ---------------------------------------------------------------- validate_draft
function resolveIndicator(course, unit, raw) {
  const want = String(raw || '').trim();
  if (!want) return { text: '' };
  const list = courses.indicatorsForUnit(course, unit);
  const exact = list.find(t => t === want || courses.cleanIndicatorText(t) === courses.cleanIndicatorText(want));
  if (exact) return { text: exact };
  const code = courses.parseIndicator(want).code || courses.normalizeIndicatorCode?.(want);
  if (code) {
    const hit = list.find(t => courses.parseIndicator(t).code === code);
    if (hit) return { text: hit };
  }
  return { text: want, unknown: true };
}

/** แปลงร่างแบบย่อจาก AI → draft เต็มของเว็บ (v:1) พร้อมรายการปัญหาการแปลง */
export function buildDraft(input) {
  const c = requireCourse(input.course_code);
  const type = examTypeOf(input.exam_type);
  const plan = courses.unitsInRange(c, type);
  const draft = model.createDefaultDraft(c, type);
  const problems = [];
  draft.objective = { count: Math.max(0, Math.floor(Number(input.objective?.count) || 0)), points_each: Number(input.objective?.points_each) || 1 };
  const sp = Array.isArray(input.subjective?.points) ? input.subjective.points.map(Number) : [];
  draft.subjective = { count: Math.max(0, Math.floor(Number(input.subjective?.count ?? sp.length) || 0)), points: sp };
  draft.rows = (input.rows || []).map((r, i) => {
    const unit = plan.find(u => String(u.unit_no) === String(r.unit_no).trim());
    if (!unit) problems.push({ level: 'error', code: 'UNIT_UNKNOWN', msg: `แถว ${i + 1}: ไม่มีหน่วย ${r.unit_no} ในช่วงสอบ${examLabel(type)}ของวิชานี้` });
    const ind = unit ? resolveIndicator(c, unit, r.indicator) : { text: String(r.indicator || '') };
    if (ind.unknown) problems.push({ level: 'error', code: 'INDICATOR_UNKNOWN', msg: `แถว ${i + 1}: ตัวชี้วัด "${r.indicator}" ไม่อยู่ในหน่วย ${r.unit_no} — ใช้ข้อความหรือรหัสจาก get_course เท่านั้น` });
    return model.createEmptyRow({
      unit_no: unit ? unit.unit_no : String(r.unit_no || ''),
      unit_name: unit ? unit.unit_name : '',
      indicator: ind.text,
      bloom: Number(r.bloom) || 1,
      obj_items: String(r.obj_items || '').trim(),
      subj_items: String(r.subj_items || '').trim(),
    });
  });
  if (!draft.rows.length) draft.rows = [model.createEmptyRow()];
  return { draft, course: c, problems };
}

export function unitBalance(draft, course) {
  const plan = unitPlan(course, draft.exam_type);
  const total = draft.rows.reduce((a, r) => a + model.calcRowMetrics(r, draft).objCount + model.calcRowMetrics(r, draft).subjCount, 0);
  return plan.units.map(u => {
    const actual = draft.rows.filter(r => String(r.unit_no) === String(u.unit_no))
      .reduce((a, r) => { const m = model.calcRowMetrics(r, draft); return a + m.objCount + m.subjCount; }, 0);
    const expected = u.expected_share_pct == null ? null : Math.round(total * u.expected_share_pct / 100 * 10) / 10;
    const off = expected != null && total > 0 && Math.abs(actual - expected) > Math.max(1, expected * 0.3);
    return { unit_no: u.unit_no, unit_name: u.unit_name, expected_items: expected, actual_items: actual, off_balance: off };
  });
}

export function encodeDraft(draft) {
  const json = JSON.stringify(draft);
  return CODE_PREFIX + deflateRawSync(Buffer.from(json, 'utf8')).toString('base64url');
}
export function decodeDraft(code) {
  const s = String(code || '').trim();
  if (!s.startsWith(CODE_PREFIX)) throw new ToolError('รหัสร่างไม่ถูกต้อง');
  return JSON.parse(inflateRawSync(Buffer.from(s.slice(CODE_PREFIX.length), 'base64url')).toString('utf8'));
}

function countCheck(input, cc) {
  const nObj = input.objective?.count ?? 0, nSubj = input.subjective?.count ?? 0;
  if (cc?.token) {
    const t = readCountToken(cc.token);
    if (!t) return [{ level: 'error', code: 'COUNT_TOKEN_INVALID', msg: 'count_token ไม่ถูกต้อง — ใช้ค่าจาก check_exam ตามจริง ห้ามแต่งเอง' }];
    if (t.objective !== nObj || t.subjective !== nSubj)
      return [{ level: 'error', code: 'COUNT_MISMATCH', msg: `จำนวนข้อในร่าง (ปรนัย ${nObj} อัตนัย ${nSubj}) ไม่ตรงกับไฟล์ข้อสอบ (ปรนัย ${t.objective} อัตนัย ${t.subjective}) — ตรวจว่าอ่านข้อตกหรือไม่ แล้วถามครู` }];
    return [];
  }
  if (cc?.teacher_confirmed === true)
    return [{ level: 'warn', code: 'COUNT_TEACHER_CONFIRMED', msg: `จำนวนข้อ (ปรนัย ${nObj} อัตนัย ${nSubj}) ครูยืนยันเอง ไม่ได้นับจากไฟล์ — ครูตรวจจำนวนข้ออีกครั้งในเว็บ` }];
  return [{ level: 'error', code: 'COUNT_UNVERIFIED', msg: 'ยังไม่ได้ยืนยันจำนวนข้อ — ส่ง count_check.token จาก check_exam หรือถามจำนวนข้อจากครูแล้วส่ง count_check.teacher_confirmed=true' }];
}

export function validateDraft({ draft: input, count_check }) {
  if (!input || typeof input !== 'object') throw new ToolError('ส่ง draft');
  const { draft, course, problems } = buildDraft(input);
  const issues = [...countCheck(input, count_check), ...problems, ...model.validate(draft, course)];
  const errors = issues.filter(i => i.level === 'error').map(({ code, msg }) => ({ code, msg }));
  const warnings = issues.filter(i => i.level !== 'error').map(({ code, msg }) => ({ code, msg }));
  const balance = unitBalance(draft, course);
  balance.filter(b => b.off_balance).forEach(b => warnings.push({
    code: 'UNIT_BALANCE', msg: `หน่วย ${b.unit_no} มี ${b.actual_items} ข้อ ห่างจากสัดส่วนคะแนน วผ.19 (~${b.expected_items} ข้อ) — ตรวจว่าตั้งใจหรือไม่`,
  }));
  const summary = model.calcDraftSummary(draft);
  const bloom = model.calcBloomSummary(draft);
  const ok = errors.length === 0;
  const out = {
    ok,
    errors,
    warnings,
    summary: { total_score: summary.grandTotal, exam_score: courses.getCourseExamTotal(course, draft.exam_type), objective_items: summary.objCount, subjective_items: summary.subjCount },
    bloom: bloom.levels.map(l => ({ level: l.level ?? undefined, name: l.name, count: l.count, pct: l.pct })),
    unit_balance: balance,
  };
  if (ok) {
    const code = encodeDraft(draft);
    out.import_link = `${WEB_URL}#import=${code}`;
    out.draft_code = code;
    out.next = 'ให้ครูคลิก import_link เพื่อเปิดร่างในเว็บ วผ.29 ตรวจ แล้วกด "บันทึกขึ้นฐานข้อมูล" เอง (ถ้าลิงก์ยาวเกิน ให้คัดลอก draft_code ไปวางที่ปุ่ม "นำเข้าร่าง")';
  } else {
    out.next = 'ยังมีข้อผิดพลาด (errors) — แจ้งครูตามจริง แก้ แล้วเรียก validate_draft ใหม่ ห้ามสร้างรหัสร่างเอง';
  }
  return out;
}
