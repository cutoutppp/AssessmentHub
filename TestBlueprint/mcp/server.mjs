// MCP server (Streamable HTTP, stateless) — อ่านอย่างเดียว ไม่มี login ไม่มี secret
// รัน: node server.mjs   (PORT จาก env, ค่าเริ่ม 8080)   endpoint: POST /mcp
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import * as T from './tools.mjs';

const INSTRUCTIONS = readFileSync(new URL('./instructions.md', import.meta.url), 'utf8');
const RATE_PER_MIN = Number(process.env.RATE_PER_MIN || 60);
const MAX_BODY = 8 * 1024 * 1024;

// log เฉพาะ metadata — ห้าม log เนื้อหาข้อสอบ
export const log = (o) => process.stdout.write(JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n');

const asResult = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 1) }] });
const asError = (e) => ({ isError: true, content: [{ type: 'text', text: e instanceof T.ToolError ? e.message : 'เกิดข้อผิดพลาดภายในเครื่องมือ' }] });

function wrap(name, fn, meta = () => ({})) {
  return async (args) => {
    const t0 = Date.now();
    try {
      const out = await fn(args);
      log({ tool: name, ok: true, ms: Date.now() - t0, ...meta(args, out) });
      return asResult(out);
    } catch (e) {
      log({ tool: name, ok: false, ms: Date.now() - t0, err: e instanceof T.ToolError ? 'tool' : String(e && e.name) });
      return asError(e);
    }
  };
}

export function createServer() {
  const s = new McpServer({ name: 'wp29-exam', version: '0.1.0' }, { instructions: INSTRUCTIONS });
  const ro = { readOnlyHint: true, openWorldHint: false };

  s.registerTool('start_here', {
    title: 'เริ่มใช้งาน / วิธีใช้',
    description: 'เรียกเมื่อครูทัก พิมพ์ "เริ่มใช้ Wp29 Exam" ถามวิธีใช้ หรือพิมพ์มาโดยยังไม่แนบไฟล์ข้อสอบ — คืนข้อความยืนยันการเชื่อมต่อและขั้นต่อไปให้แสดงครู',
    inputSchema: {},
    annotations: ro,
  }, wrap('start_here', T.startHere));

  s.registerTool('find_course', {
    title: 'ค้นหารายวิชา',
    description: 'ค้นหารายวิชาด้วยรหัสหรือชื่อวิชา (สูงสุด 10 รายการ)',
    inputSchema: { query: z.string().min(1).max(100).describe('รหัสวิชา เช่น ส21102 หรือชื่อวิชา') },
    annotations: ro,
  }, wrap('find_course', T.findCourse, (a, o) => ({ hits: o.count })));

  s.registerTool('get_course', {
    title: 'ข้อมูลรายวิชาสำหรับ วผ.29',
    description: 'หน่วย ตัวชี้วัด คะแนนสอบ และสัดส่วนคะแนนรายหน่วย (วผ.19) ของช่วงสอบ — ใช้ค่านี้เท่านั้น ห้ามเดา',
    inputSchema: {
      course_code: z.string().min(2).max(20),
      exam_type: z.enum(['MID', 'FINAL']).describe('MID = กลางภาค, FINAL = ปลายภาค'),
    },
    annotations: ro,
  }, wrap('get_course', T.getCourse, (a) => ({ course: a.course_code, exam: a.exam_type })));

  s.registerTool('bloom_reference', {
    title: 'คำสำคัญและรูปแบบคำถามของบลูม',
    description: 'ระดับบลูม 6 ระดับ (คำสำคัญ รูปแบบคำถาม) และเกณฑ์ของโรงเรียน',
    inputSchema: {},
    annotations: ro,
  }, wrap('bloom_reference', T.bloomReference));

  s.registerTool('check_exam', {
    title: 'ตรวจข้อสอบ (กลไก)',
    description: 'ตรวจเลขข้อ ตัวเลือก คำปฏิเสธ คำผิด หัวกระดาษ และการกระจายเฉลย. ส่ง docx_base64 (แม่นกว่า) หรือ text. mode="answer" เมื่อเป็นไฟล์ฉบับเฉลย',
    inputSchema: {
      docx_base64: z.string().optional().describe('ไฟล์ .docx เข้ารหัส base64 (ไม่เกิน 5 MB)'),
      text: z.string().optional().describe('ข้อความข้อสอบ ถ้าส่งไฟล์ไม่ได้'),
      mode: z.enum(['print', 'answer']).optional().describe('print = ฉบับพิมพ์ (ค่าเริ่ม), answer = ฉบับเฉลย'),
      key: z.string().max(2000).optional().describe('เฉลย เช่น "ขกคง..." หรือ "1.ข 2.ก"'),
      expected: z.object({ obj_count: z.number().int().min(0).optional(), subj_count: z.number().int().min(0).optional() }).optional(),
    },
    annotations: ro,
  }, wrap('check_exam', T.checkExam, (a, o) => ({ src: a.docx_base64 ? 'docx' : 'text', mode: o.mode, items: o.counts.items, findings: o.findings.length })));

  s.registerTool('validate_draft', {
    title: 'ตรวจร่าง วผ.29',
    description: 'ตรวจร่างตามกฎเดียวกับเว็บ วผ.29. ถ้าไม่มี error จะได้ import_link ให้ครูคลิกเปิดในเว็บ. rows: หน่วย+ตัวชี้วัด(รหัสหรือข้อความจาก get_course)+ระดับบลูม+เลขข้อ (เช่น "1-5, 8"); เลขข้ออัตนัยนับใหม่เริ่มที่ 1 (subj_items เช่น "1, 2") แยกจากปรนัย. ต้องส่ง count_check.token จาก check_exam (จำนวนข้อต้องตรงกับไฟล์)',
    inputSchema: {
      draft: z.object({
        course_code: z.string(),
        exam_type: z.enum(['MID', 'FINAL']),
        objective: z.object({ count: z.number().int().min(0), points_each: z.number().positive() }),
        subjective: z.object({ count: z.number().int().min(0), points: z.array(z.number().positive()) }),
        rows: z.array(z.object({
          unit_no: z.string(),
          indicator: z.string(),
          bloom: z.number().int().min(1).max(6),
          obj_items: z.string().optional(),
          subj_items: z.string().optional(),
        })).min(1).max(80),
      }),
      count_check: z.object({
        token: z.string().max(80).optional().describe('count_token จาก check_exam (คัดลอกตามจริง)'),
        teacher_confirmed: z.boolean().optional().describe('true เฉพาะเมื่อส่งไฟล์ให้ check_exam ไม่ได้ และครูยืนยันจำนวนข้อเองในแชท'),
      }).optional().describe('ยืนยันว่าจำนวนข้อในร่างตรงกับไฟล์จริง — บังคับ'),
    },
    annotations: ro,
  }, wrap('validate_draft', T.validateDraft, (a, o) => ({ course: a.draft.course_code, ok: o.ok, errors: o.errors.length, cc: a.count_check?.token ? 'token' : (a.count_check?.teacher_confirmed ? 'teacher' : 'none') })));

  return s;
}

// ---------------------------------------------------------------- HTTP
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now(), win = 60_000;
  const arr = (hits.get(ip) || []).filter(t => now - t < win);
  arr.push(now); hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > RATE_PER_MIN;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined); } catch { reject(Object.assign(new Error('bad json'), { status: 400 })); } });
    req.on('error', reject);
  });
}

const json = (res, status, obj) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };

export function createHttpServer() {
  T.loadCourses();
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/healthz'))
      return json(res, 200, { ok: true, service: 'wp29-mcp', endpoint: '/mcp' });
    if (url.pathname !== '/mcp') return json(res, 404, { error: 'not found' });
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (rateLimited(ip)) return json(res, 429, { jsonrpc: '2.0', error: { code: -32000, message: 'เรียกถี่เกินไป รอสักครู่' }, id: null });
    if (req.method !== 'POST') return json(res, 405, { jsonrpc: '2.0', error: { code: -32000, message: 'ใช้ POST' }, id: null });
    let body;
    try { body = await readBody(req); } catch (e) { return json(res, e.status || 400, { jsonrpc: '2.0', error: { code: -32700, message: e.status === 413 ? 'ข้อมูลใหญ่เกินไป' : 'JSON ไม่ถูกต้อง' }, id: null }); }
    const server = createServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); server.close(); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (e) {
      log({ http: 'error', err: String(e && e.name) });
      if (!res.headersSent) json(res, 500, { jsonrpc: '2.0', error: { code: -32603, message: 'internal error' }, id: null });
    }
  });
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/').replace(/^([A-Za-z]):/, '/$1:')}` || process.argv[1]?.endsWith('server.mjs')) {
  const port = Number(process.env.PORT || 8080);
  createHttpServer().listen(port, () => log({ listening: port }));
}
