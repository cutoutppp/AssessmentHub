// ตัวตรวจข้อสอบเชิงกลไก (js/qc.js) — ใช้ XML สังเคราะห์เท่านั้น ห้ามใช้ข้อสอบจริง (samples/ เป็นข้อมูลลับ)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const QC = createRequire(import.meta.url)('../js/qc.js');

const run = (t, extra = '') => `<w:r>${extra}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const para = (inner, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${inner}</w:p>`;
const doc = body => `<w:document><w:body>${body}</w:body></w:document>`;
const P = (...lines) => lines.map(t => ({ text: t }));
const ch4 = ['ก. แมว', 'ข. หมา', 'ค. ไก่', 'ง. ปลา'];
const msgs = (paras, opt) => QC.checkExam(QC.parseExam(paras), opt);
const has = (res, re, no) => res.some(r => re.test(r.msg) && (no == null || r.no === no));

test('อ่าน docx XML: ข้อความ ตัวหนา แท็บ ขึ้นบรรทัด', () => {
  const xml = doc(para(run('1. ข้อใด') + run('ไม่', '<w:rPr><w:b/></w:rPr>') + run('ใช่สัตว์') + '<w:r><w:br/></w:r>' + run('ก. แมว')));
  const [p] = QC.docxXmlToParas(xml);
  assert.equal(p.text, '1. ข้อใดไม่ใช่สัตว์\nก. แมว');
  assert.deepEqual(p.emph, [[8, 11]]);
});

test('เลขข้ออัตโนมัติของ Word (numbering.xml) + ตัวเลือกในย่อหน้าเดียวกัน', () => {
  const num = `<w:numbering><w:abstractNum w:abstractNumId="5"><w:lvl w:ilvl="0"><w:start w:val="3"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>
    <w:num w:numId="1"><w:abstractNumId w:val="5"/></w:num></w:numbering>`;
  const np = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>';
  const inline = (q) => para(run(q) + ['1. หนึ่ง', '2. สอง', '3. สาม', '4. สี่'].map(c => '<w:r><w:br/></w:r>' + run(c)).join(''), np);
  const xml = doc(para(run('1. ข้อแรก')) + ['1. ก', '2. ข', '3. ค', '4. ง'].map(c => para(run(c))).join('')
    + para(run('2. ข้อสอง')) + ['1. ก', '2. ข', '3. ค', '4. ง'].map(c => para(run(c))).join('')
    + inline('ข้อสาม') + inline('ข้อสี่'));
  const paras = QC.docxXmlToParas(xml, num);
  assert.ok(paras.some(p => p.text.startsWith('3. ข้อสาม')));
  const ex = QC.parseExam(paras);
  assert.deepEqual(ex.items.map(i => i.no), [1, 2, 3, 4]);
  assert.deepEqual(ex.items.map(i => i.choices.length), [4, 4, 4, 4]);
  assert.equal(QC.checkExam(ex).length, 0);
});

test('ข้อสอบสะอาด → ไม่มีข้อค้นพบ', () => {
  assert.deepEqual(msgs(P('1. สัตว์ใดร้องเหมียว', ...ch4, '2. สัตว์ใดเห่า', ...ch4)), []);
});

test('เลขข้อซ้ำ/ข้าม', () => {
  const r = msgs(P('1. ก', ...ch4, '3. ข', ...ch4, '3. ค', ...ch4));
  assert.ok(has(r, /กระโดด/), JSON.stringify(r));
  assert.ok(has(r, /ซ้ำ/), JSON.stringify(r));
});

test('จำนวนตัวเลือกไม่เท่ากัน และตัวเลือกซ้ำ', () => {
  const r = msgs(P('1. ก', ...ch4, '2. ข', ...ch4, '3. ค', 'ก. แมว', 'ข. แมว', 'ค. ไก่'));
  assert.ok(has(r, /ตัวเลือก/, 3), JSON.stringify(r));
});

test('คำปฏิเสธในคำถามต้องเน้น แต่ "ไม่" ในสถานการณ์ไม่ต้อง', () => {
  assert.ok(has(msgs(P('1. ข้อใดไม่ใช่ผลไม้', ...ch4)), /ปฏิเสธ/, 1));
  assert.ok(!has(QC.checkExam(QC.parseExam([{ text: '1. ข้อใดไม่ใช่ผลไม้', emph: [[8, 11]] }, ...P(...ch4)])), /ปฏิเสธ/));
  assert.ok(!has(msgs(P('1. เขาไม่ได้มาโรงเรียน ควรทำอย่างไร', ...ch4)), /ปฏิเสธ/));
  assert.ok(!has(msgs(P('1. “ลอกการบ้านไม่ผิด” ความคิดนี้เป็นอย่างไร', ...ch4)), /ปฏิเสธ/));
});

test('พบเฉลยปนในไฟล์ → แดง', () => {
  const r = msgs(P('1. ก', ...ch4, 'เฉลย', '1. ข'));
  assert.ok(r.some(x => x.lvl === 'red' && /เฉลย/.test(x.msg)), JSON.stringify(r));
});

test('หัวกระดาษบอกจำนวนข้อไม่ตรงกับที่พบ', () => {
  const r = msgs(P('ตอนที่ 1 แบบปรนัย 4 ตัวเลือก จำนวน 3 ข้อ', '1. ก', ...ch4, '2. ข', ...ch4));
  assert.ok(has(r, /หัวกระดาษ.*3 ข้อ.*2/), JSON.stringify(r));
});

test('เฉลย: รูปแบบที่รับได้ และการกระจาย', () => {
  assert.deepEqual(QC.parseKey('ขกคง'), [1, 0, 2, 3]);
  assert.deepEqual(QC.parseKey('1.ข 2.ก 3.ค'), [1, 0, 2]);
  const items = Array.from({ length: 8 }, (_, i) => [`${i + 1}. ข้อ${i + 1}`, ...ch4]).flat();
  const r = msgs(P(...items), { key: 'กกกกกกขข' });
  assert.ok(has(r, /ไม่สมดุล/), JSON.stringify(r));
  assert.ok(has(r, /ซ้ำกัน 4 ข้อติด/), JSON.stringify(r));
});

// ---------------------------------------------------------------- โหมดฉบับเฉลย
const B = '<w:rPr><w:b/></w:rPr>', HL = '<w:rPr><w:highlight w:val="yellow"/></w:rPr>', RED = '<w:rPr><w:color w:val="FF0000"/></w:rPr>';
const q = (no, ans, fmt) => para(run(`${no}. คำถามที่ ${no}`)) + ['แมว', 'หมา', 'ไก่', 'ปลา']
  .map((c, k) => para(run(`${'กขคง'[k]}. ${c}`, k === ans ? fmt : ''))).join('');
const examFrom = xml => QC.parseExam(QC.docxXmlToParas(doc(xml)));
const ANS = [1, 0, 2, 3, 1, 0, 2, 3];

for (const [label, fmt] of [['ตัวหนา', B], ['ไฮไลต์', HL], ['สีตัวอักษร', RED]]) {
  test(`ดึงเฉลยจากตัวเลือกที่ทำ${label}`, () => {
    const ex = examFrom(ANS.map((a, i) => q(i + 1, a, fmt)).join(''));
    const k = QC.extractKey(ex);
    assert.equal(k.source, 'marks');
    assert.deepEqual(k.key, ANS);
    assert.deepEqual(k.unreadable, []);
  });
}

test('ดึงเฉลยจากรายการท้ายไฟล์ และไม่นับรายการเฉลยเป็นข้อสอบ', () => {
  const xml = ANS.map((a, i) => q(i + 1, a, '')).join('') + para(run('เฉลย')) +
    para(run(ANS.map((a, i) => `${i + 1}. ${'กขคง'[a]}`).join('  ')));
  const ex = examFrom(xml);
  assert.equal(ex.items.length, 8);
  const k = QC.extractKey(ex);
  assert.equal(k.source, 'list');
  assert.deepEqual(k.key.slice(0, 8), ANS);
});

test('โหมดฉบับเฉลย: ไม่แดงเรื่องมีเฉลย + เตือนห้ามพิมพ์ + ตรวจการกระจายเฉลย', () => {
  const xml = Array.from({ length: 10 }, (_, i) => q(i + 1, 0, B)).join('') + para(run('เฉลย:'));
  const ex = examFrom(xml);
  const print = QC.checkExam(ex);
  assert.ok(has(print, /มี "เฉลย/));
  const ans = QC.checkExam(ex, { mode: 'answer' });
  assert.ok(!ans.some(r => r.lvl === 'red' && /เฉลย\/แนวคำตอบ/.test(r.msg)));
  assert.ok(has(ans, /ห้ามนำไฟล์นี้ไปพิมพ์/));
  assert.ok(has(ans, /การกระจายเฉลยไม่สมดุล/));
  assert.ok(has(ans, /ซ้ำกัน 4 ข้อติด/));
  const dist = QC.keyDistribution(QC.extractKey(ex).key, 4, 'thai');
  assert.deepEqual(dist.map(d => d.count), [10, 0, 0, 0]);
});

test('เครื่องหมายซ้อน/ไม่มี → เหลืองรายข้อ ไม่แดงเรื่องจำนวนเฉลย', () => {
  const both = para(run('3. คำถามที่ 3')) + ['แมว', 'หมา', 'ไก่', 'ปลา'].map((c, k) => para(run(`${'กขคง'[k]}. ${c}`, k < 2 ? B : ''))).join('');
  const ex = examFrom(q(1, 1, B) + q(2, 2, B) + both + q(4, 0, B));
  const res = QC.checkExam(ex, { mode: 'answer' });
  assert.ok(has(res, /อ่านเฉลยข้อนี้ไม่ได้/, 3));
  assert.ok(!has(res, /เฉลยมี \d+ ข้อ แต่/));
});

test('โหมดฉบับพิมพ์: ตัวเลือกทำตัวหนาตัวเดียวหลายข้อ → เตือนว่าอาจมีเฉลยติดมา', () => {
  const ex = examFrom(ANS.slice(0, 4).map((a, i) => q(i + 1, a, B)).join(''));
  assert.ok(has(QC.checkExam(ex), /อาจเป็นเฉลยติดมา/));
});
