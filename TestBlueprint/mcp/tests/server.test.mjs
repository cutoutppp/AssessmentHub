// เทสต์ server ผ่าน HTTP จริงด้วย MCP client ของ SDK
import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createHttpServer } from '../server.mjs';

let srv, base, logs = [];
const origWrite = process.stdout.write.bind(process.stdout);

test.before(async () => {
  process.stdout.write = (c, ...r) => { logs.push(String(c)); return origWrite(c, ...r); };
  srv = createHttpServer();
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
test.after(() => { process.stdout.write = origWrite; srv.close(); });

async function client() {
  const c = new Client({ name: 'test', version: '1' });
  await c.connect(new StreamableHTTPClientTransport(new URL(base + '/mcp')));
  return c;
}

test('health + 404', async () => {
  assert.equal((await fetch(base + '/healthz')).status, 200);
  assert.equal((await fetch(base + '/nope')).status, 404);
});

test('initialize ได้ instructions และ tools/list คืน 5 tools อ่านอย่างเดียว', async () => {
  const c = await client();
  assert.match(c.getInstructions() || '', /ขั้นตอนบังคับ/);
  const { tools } = await c.listTools();
  assert.deepEqual(tools.map(t => t.name).sort(), ['bloom_reference', 'check_exam', 'find_course', 'get_course', 'start_here', 'validate_draft']);
  assert.ok(tools.every(t => t.annotations?.readOnlyHint === true));
  await c.close();
});

test('เรียก tool จริง + error เป็นภาษาไทย + log ไม่มีเนื้อหาข้อสอบ', async () => {
  const c = await client();
  const hi = await c.callTool({ name: 'start_here', arguments: {} });
  assert.match(hi.content[0].text, /เชื่อมต่อเครื่องมือ วผ.29 ของโรงเรียนสำเร็จ/);
  assert.match(hi.content[0].text, /ห้ามส่งข้อมูลนักเรียน/);
  const found = await c.callTool({ name: 'find_course', arguments: { query: 'I30201' } });
  assert.match(found.content[0].text, /I30201/);
  const bad = await c.callTool({ name: 'get_course', arguments: { course_code: 'ZZZ999', exam_type: 'MID' } });
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /ไม่พบรายวิชา/);
  const MARKER = 'โจทย์ลับเฉพาะทดสอบล็อกXYZ';
  const r = await c.callTool({ name: 'check_exam', arguments: { text: `1. ${MARKER}\nก. หนึ่ง\nข. สอง\nค. สาม\nง. สี่` } });
  assert.match(r.content[0].text, /"objective": 1/);
  assert.ok(logs.some(l => l.includes('"tool":"check_exam"')));
  assert.ok(!logs.some(l => l.includes(MARKER)), 'log ต้องไม่มีข้อความข้อสอบ');
  await c.close();
});

test('body ไม่ใช่ JSON → 400, GET /mcp → 405', async () => {
  const r = await fetch(base + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{bad' });
  assert.equal(r.status, 400);
  assert.equal((await fetch(base + '/mcp')).status, 405);
});
