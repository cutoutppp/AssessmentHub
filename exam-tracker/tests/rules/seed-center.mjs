// ใส่ข้อมูลทดสอบจอวันสอบ (center.html) ลง Firestore emulator เท่านั้น — ห้ามชี้ไประบบจริง
// รัน (ขณะ emulator เปิดอยู่): node exam-tracker/tests/rules/seed-center.mjs
// ภาคทดสอบ 691 = ตารางสอบ 1/2569 จาก record.html, วันแรก ซองมีสถานะปนกันแบบสุ่มคงที่
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, writeBatch } from 'firebase/firestore';

const here = path.dirname(fileURLToPath(import.meta.url));
const C = createRequire(import.meta.url)('../../exam-core.js');
const html = readFileSync(path.join(here, '../../record.html'), 'utf8');
const legacy = JSON.parse(html.match(/const examDb = (\[[\s\S]*?\]);/)[1]);
const rows = C.fromLegacyExamDb(legacy);
const res = C.build(rows, '691', {});
const doc0 = C.toSessionDoc({ ...res, term: '691' });

const day = [...doc0.dates].sort()[0];
let n = 0;
const rnd = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
const pick = p => {
  if (p.date !== day) return 'SUBMITTED';
  const [h] = p.end.split(':').map(Number), r = rnd();
  if (h < 12) return r < .5 ? 'RETURNED_CENTER' : r < .75 ? 'DISPATCHED' : r < .85 ? 'VERIFIED' : r < .9 ? 'FLAGGED' : 'SUBMITTED';
  return r < .55 ? 'SUBMITTED' : 'DISPATCHED';
};

const env = await initializeTestEnvironment({ projectId: 'demo-ptnk-exam', firestore: { host: '127.0.0.1', port: 8080 } });
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  let b = writeBatch(db), k = 0;
  const put = async (p, d) => { b.set(doc(db, p), d); if (++k % 400 === 0) { await b.commit(); b = writeBatch(db); } };
  await put('exam_sessions/691', { term: '691', exam_kind: 'mid', dates: doc0.dates, states: doc0.states });
  for (const x of doc0.packets) await put(`exam_sessions/691/packets/${x.id}`, { ...x, state: pick(x) });
  await b.commit();
});
console.log('seeded', doc0.packets.length, 'packets · day', day);
await env.cleanup();
