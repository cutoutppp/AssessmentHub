// รันตัวตรวจกับไฟล์ใน samples/ (ในเครื่องเท่านั้น — ไฟล์ข้อสอบเป็นข้อมูลลับ ไม่ขึ้น git)
// node tools/qc_samples.mjs [ไฟล์.docx ...]   (ต้องมี python สำหรับแตก docx)
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const QC = createRequire(import.meta.url)('../js/qc.js');
const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '../samples');
const files = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(dir).filter(f => f.endsWith('.docx')).map(f => path.join(dir, f));
for (const f of files) {
  const xml = execFileSync('python', ['-X', 'utf8', '-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);n=z.namelist();sys.stdout.buffer.write(z.read("word/document.xml")+b"@@NUMXML@@"+(z.read("word/numbering.xml") if "word/numbering.xml" in n else b""))', f], { maxBuffer: 1 << 28 }).toString('utf8');
  const [doc, num] = xml.split('@@NUMXML@@');
  const exam = QC.parseExam(QC.docxXmlToParas(doc, num));
  const res = QC.checkExam(exam);
  console.log(`\n===== ${path.basename(f)}`);
  console.log(`ตอน ${exam.sections.length} · ข้อ ${exam.items.length} · ปรนัย ${exam.items.filter(x => x.choices.length).length} · หัว: ${JSON.stringify(exam.header.total)} ${JSON.stringify(exam.header.sectionsStated || [])}`);
  res.forEach(r => console.log(`${r.lvl === 'red' ? '🔴' : '🟡'} ${r.no ? 'ข้อ ' + r.no + ': ' : ''}${r.msg}`));
}
