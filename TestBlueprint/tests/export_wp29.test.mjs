import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const exporter = require('../js/export_wp29.js');

const coursesJsPath = path.resolve(process.cwd(), '../assessment-plan/data/courses_2_2569.js');
const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(coursesJsPath, 'utf8'), sandbox);
const COURSES = sandbox.window.COURSES_2_2569;

/**
 * Minimal ZIP reader for extracting word/document.xml from templates/wp29_template.docx in Node without external npm deps.
 */
function readDocXmlFromDocx(docxPath) {
  const buf = fs.readFileSync(docxPath);
  const eocdOffset = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(eocdOffset >= 0, 'EOCD not found');
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  let pos = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    assert.equal(buf.readUInt32LE(pos), 0x02014b50);
    const compMethod = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    if (name === 'word/document.xml') {
      const lNameLen = buf.readUInt16LE(localHeaderOffset + 26);
      const lExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
      const raw = buf.subarray(dataStart, dataStart + compSize);
      return (compMethod === 8 ? zlib.inflateRawSync(raw) : raw).toString('utf8');
    }
    pos += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error('word/document.xml not found');
}

const TEMPLATE_XML = readDocXmlFromDocx(path.resolve(process.cwd(), 'templates/wp29_template.docx'));

test('buildDocumentXml fills all placeholders cleanly with XML escaping and vMerge', () => {
  const electiveDraft = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'tests/fixtures/elective_k20208_mid.json'), 'utf8')
  );
  // Inject XML special chars in teacher_name to verify escaping
  electiveDraft.teacher_name = 'ครูทดสอบ <A&B> "1"';
  const course = COURSES[electiveDraft.course_code];

  const outXml = exporter.buildDocumentXml(TEMPLATE_XML, electiveDraft, course);

  // No unreplaced placeholders
  assert.equal(outXml.includes('{{'), false, 'Should have no leftover {{ placeholders');
  assert.equal(outXml.includes('}}'), false, 'Should have no leftover }} placeholders');

  // XML escaping
  assert.ok(outXml.includes('ครูทดสอบ &lt;A&amp;B&gt; &quot;1&quot;'));

  // Checkboxes
  assert.ok(outXml.includes('☑'));
  assert.ok(outXml.includes('☐'));

  // Unequal subjective points formatting ("1, 1.5, 2")
  assert.ok(outXml.includes('1, 1.5, 2'));

  // Auto-summarized elective indicator labels
  // Elective: standard line lists learning outcomes (sorted), indicator line is "-"
  assert.ok(outXml.includes('>ผลการเรียนรู้ ข้อ 1–4<'), 'teacher-typed standard text wins');
  assert.ok(outXml.includes('>-<'));
  const autoXml = exporter.buildDocumentXml(TEMPLATE_XML, { ...electiveDraft, standard_text: '' }, course);
  // ข้อความเต็มของผลการเรียนรู้ เรียงตามข้อ บรรทัดละข้อ
  const br = '</w:t><w:br/><w:t xml:space="preserve">';
  assert.ok(autoXml.includes('>1. เปรียบเทียบทศนิยมและเศษส่วนได้' + br + '2. หาผลบวก'), 'outcome 1 then line break then outcome 2');
  assert.ok(autoXml.includes(br + '4. นำความรู้เรื่องทศนิยม'));

  // Core course: standard line = standard codes derived from indicator codes
  const mathDraft = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'tests/fixtures/math_k21101_mid.json'), 'utf8')
  );
  const mathXml = exporter.buildDocumentXml(TEMPLATE_XML, { ...mathDraft, standard_text: "" }, COURSES[mathDraft.course_code]);
  const stdMatch = mathXml.match(/มาตรฐานการเรียนรู้\/ผลการเรียนรู้[\s\S]*?<w:t[^>]*>([^<]*)<\/w:t>[\s\S]*?<\/w:p>/);
  assert.ok(stdMatch && /^ค \d+\.\d+/.test(stdMatch[1]), `standard line should start with a standard code, got ${stdMatch && stdMatch[1]}`);

  // vMerge restart & continue for grouped unit rows
  const restarts = outXml.match(/<w:vMerge w:val="restart"\/>/g) || [];
  const continues = outXml.match(/<w:vMerge\/>/g) || [];
  // Table header has 4 restart + 4 continue, plus 2 units x 2 cols = 4 restart + 4 continue
  assert.ok(restarts.length >= 8, `Expected >=8 vMerge restarts, got ${restarts.length}`);
  assert.ok(continues.length >= 8, `Expected >=8 vMerge continues, got ${continues.length}`);
});

test('buildDocumentXml includes all course teachers when teacher_name is blank or lists multiple teachers', () => {
  const mathDraft = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'tests/fixtures/math_k21101_mid.json'), 'utf8')
  );
  const multiTeacherCourse = COURSES['ค21102']; // has 2 teachers
  assert.ok(Array.isArray(multiTeacherCourse.teachers) && multiTeacherCourse.teachers.length >= 2);

  // Blank teacher_name falls back to all valid course teachers joined by ", "
  const blankDraft = structuredClone(mathDraft);
  blankDraft.course_code = 'ค21102';
  blankDraft.teacher_name = '';
  const xmlFallback = exporter.buildDocumentXml(TEMPLATE_XML, blankDraft, multiTeacherCourse);
  for (const t of multiTeacherCourse.teachers) {
    assert.ok(xmlFallback.includes(t), `Expected exported XML to include teacher "${t}"`);
    assert.ok(xmlFallback.includes(`(  ${t}  )`), `Expected signature line for teacher "${t}"`);
  }
  const sigCount = (xmlFallback.match(/ผู้ออกข้อสอบ/g) || []).length;
  assert.equal(sigCount, multiTeacherCourse.teachers.length, `Expected ${multiTeacherCourse.teachers.length} signature lines, got ${sigCount}`);

  // Explicit multi-teacher string renders every teacher cleanly
  const explicitDraft = structuredClone(blankDraft);
  explicitDraft.teacher_name = multiTeacherCourse.teachers.join(', ');
  const xmlExplicit = exporter.buildDocumentXml(TEMPLATE_XML, explicitDraft, multiTeacherCourse);
  assert.ok(xmlExplicit.includes(multiTeacherCourse.teachers.join(', ')));
  assert.equal((xmlExplicit.match(/ผู้ออกข้อสอบ/g) || []).length, multiTeacherCourse.teachers.length);
});

test('exportFilename follows วผ29_<code >_<exam>_<term>-<year>.docx format', () => {
  assert.equal(
    exporter.exportFilename({ course_code: 'ค21101', exam_type: 'MID', term: '2', year: '2569' }, COURSES['ค21101']),
    'วผ29_ค21101_กลางภาค_2-2569.docx'
  );
  assert.equal(
    exporter.exportFilename({ course_code: 'ค21101', exam_type: 'FINAL', term: '2', year: '2569' }, COURSES['ค21101']),
    'วผ29_ค21101_ปลายภาค_2-2569.docx'
  );
});
