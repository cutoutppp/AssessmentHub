/* ExamDB — เชื่อม Firestore สำหรับหน้าสแกน / จอกองกลาง (ES module)
 * localhost → Emulator + Backend ในเครื่อง · อื่นๆ → tradesimschool + Cloud Run
 */
import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/10.9.0/firebase-app.js';
import { getAuth, initializeAuth, inMemoryPersistence, signInWithCustomToken, connectAuthEmulator } from 'https://www.gstatic.com/firebasejs/10.9.0/firebase-auth.js';
import {
  getFirestore, initializeFirestore, connectFirestoreEmulator, query, where, orderBy, documentId, startAfter, limit, collection, doc, onSnapshot, writeBatch, serverTimestamp, getDoc, getDocs, getDocsFromServer,
} from 'https://www.gstatic.com/firebasejs/10.9.0/firebase-firestore.js';

export const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const BACKEND = LOCAL ? 'http://127.0.0.1:8000' : 'https://teacherhub-backend-324760995892.asia-southeast1.run.app';
const CONFIG = LOCAL
  ? { apiKey: 'demo-key', projectId: 'demo-ptnk-exam' }
  : { apiKey: 'AIzaSyC2E6tJKGhq07Useb5rF_xyAq46LFbFtd0', authDomain: 'tradesimschool.firebaseapp.com', projectId: 'tradesimschool' };

// ลำดับใช้นับความคืบหน้า: FLAGGED (ตรวจไม่ผ่าน) อยู่ก่อน VERIFIED
export const STATES = ['PENDING', 'SUBMITTED', 'DISPATCHED', 'ARRIVED_ROOM', 'RETURNED_CENTER', 'FLAGGED', 'VERIFIED', 'DELIVERED_TEACHER'];
export const STATE_TH = {
  PENDING: 'ยังไม่ส่ง', SUBMITTED: 'ส่งเข้าตู้แล้ว', DISPATCHED: 'จ่ายซองแล้ว', ARRIVED_ROOM: 'ถึงห้องสอบ',
  RETURNED_CENTER: 'รับคืนแล้ว', FLAGGED: 'ตรวจไม่ผ่าน', VERIFIED: 'ตรวจสอบผ่าน รอครูรับ', DELIVERED_TEACHER: 'ครูรับไปตรวจแล้ว',
};

let app = getApps().find(a => a.name === 'exam-live');
const fresh = !app;
if (fresh) app = initializeApp(CONFIG, 'exam-live');
// ไม่จำการล็อกอินไว้ในเบราว์เซอร์: ทุกหน้าล็อกอินใหม่เองตอนเปิด (ลิงก์ / sgs_token)
// การล็อกอินค้างจากหน้าอื่น (เช่น ลิงก์ส่งข้อสอบ) ทำให้หน้าที่อ่านอย่างเดียวค้าง
const auth = fresh ? initializeAuth(app, { persistence: inMemoryPersistence }) : getAuth(app);
// Emulator ในเครื่อง: ช่อง WebChannel ของเบราว์เซอร์ค้างบ่อย → บังคับ long-polling (เฉพาะในเครื่อง; ระบบจริงใช้ค่าปกติ)
export const db = fresh && LOCAL ? initializeFirestore(app, { experimentalForceLongPolling: true }) : getFirestore(app);
if (fresh && LOCAL) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

export let me = null; // { teaccode, exam_role, name }

// ลิงก์จุดสแกน: ?key=… ใช้ครั้งแรกแล้วจำไว้ในเครื่อง (ลบออกจากแถบที่อยู่ ไม่ให้ติดไปกับภาพหน้าจอ)
// เก็บแยกตามหน้า: ลิงก์ส่งข้อสอบ (submit.html) กับลิงก์จุดสแกน (scan.html) ไม่ทับกัน
// เครื่องจุดกองกลางที่เผลอสแกนโปสเตอร์ส่งข้อสอบ จะไม่เสียสิทธิ์กองกลาง
const PAGE_KIND = /submit\.html$/.test(location.pathname) ? 'submit' : 'center';
const SLOT = 'exam_station_key_' + PAGE_KIND, LEGACY = 'exam_station_key';
const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }, del: k => { try { localStorage.removeItem(k); } catch {} } };
// จุดสแกนแยกหน้าที่: ลิงก์มี &steps=dispatch,return → เครื่องนั้นเห็นเฉพาะขั้นเหล่านั้น (กันกดผิดขั้น ไม่ใช่ระบบสิทธิ์)
// ลิงก์ใหม่ทุกครั้งเขียนทับ · ลิงก์ไม่มี steps (โปสเตอร์รุ่นเก่า) = ทุกขั้นเหมือนเดิม
const STEPS_SLOT = 'exam_station_steps';
const urlP = new URLSearchParams(location.search), urlKey = urlP.get('key');
if (urlKey) {
  ls.set(SLOT, urlKey);
  if (PAGE_KIND === 'center') { if (urlP.get('steps')) ls.set(STEPS_SLOT, urlP.get('steps')); else ls.del(STEPS_SLOT); }
  const u = new URL(location.href); u.searchParams.delete('key'); u.searchParams.delete('steps'); history.replaceState(null, '', u);
}
export const stationKey = () => ls.get(SLOT) || ls.get(LEGACY);
export const stationSteps = () => (ls.get(STEPS_SLOT) || '').split(',').map(s => s.trim()).filter(Boolean);
export function leaveStation() { ls.del(SLOT); if (PAGE_KIND === 'center') ls.del(STEPS_SLOT); }

/** ล็อกอิน: ลิงก์จุดสแกน (ไม่ต้องล็อกอิน) หรือ token ของ AssessmentHub (localStorage.sgs_token) */
export async function login({ allowStation = false } = {}) {
  const key = allowStation && stationKey();
  if (key) {
    const legacy = !ls.get(SLOT);   // กุญแจรุ่นเก่า (ช่องรวม) ใช้ได้เฉพาะถ้าเป็นประเภทของหน้านี้
    const r = await fetch(BACKEND + '/api/exam/station-token', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) });
    if (r.status === 401) { ls.del(legacy ? LEGACY : SLOT); throw new Error('STATION_LINK_INVALID'); }
    if (!r.ok) throw new Error('TOKEN_FAILED_' + r.status);
    const t = await r.json();
    if ((t.kind || 'center') !== PAGE_KIND) {
      if (!legacy) { ls.del(SLOT); throw new Error('STATION_LINK_WRONG_PAGE'); }
      return login({ allowStation: false });   // กุญแจเก่าเป็นของอีกหน้า: ไม่ใช้ ไม่ลบ
    }
    if (legacy) { ls.set(SLOT, key); ls.del(LEGACY); }
    await signInWithCustomToken(auth, t.firebase_token);
    me = { teaccode: t.teaccode, exam_role: t.exam_role, name: t.name, station: t.name, kind: t.kind || 'center' };
    return me;
  }
  const sgs = localStorage.getItem('sgs_token');
  if (!sgs) throw new Error('NO_HUB_LOGIN');
  const r = await fetch(BACKEND + '/api/exam/firebase-token', { method: 'POST', headers: { Authorization: 'Bearer ' + sgs } });
  if (r.status === 401) throw new Error('HUB_LOGIN_EXPIRED');
  if (!r.ok) throw new Error('TOKEN_FAILED_' + r.status);
  const t = await r.json();
  await signInWithCustomToken(auth, t.firebase_token);
  me = { teaccode: t.teaccode, exam_role: t.exam_role, name: t.name };
  return me;
}

/** ฟังสด — ซองรายห้องให้ระบุวัน (date) เสมอ: ~150–300 ซอง/วัน แทนทั้งภาค */
export function watch(term, sub, cb, date = null) {
  const ref = collection(db, 'exam_sessions', term, sub);
  return onSnapshot(date ? query(ref, where('date', '==', date)) : ref, snap => {
    const map = {};
    snap.forEach(d => (map[d.id] = { id: d.id, ...d.data() }));
    cb(map, snap.metadata);
  });
}

/** อ่านครั้งเดียว (หน้าพิมพ์ ไม่ต้องอัปเดตสด) */
export async function list(term, sub, date = null, teacher = null) {
  const ref = collection(db, 'exam_sessions', term, sub);
  const base = teacher ? [where('teacher_codes', 'array-contains', teacher)]
    : date ? [where('date', '==', date)] : [];
  // อ่านทีละหน้า 150 รายการ: คำตอบชุดใหญ่ (~900 ซอง) ค้างบนเบราว์เซอร์ จึงแบ่งย่อย
  const out = [];
  let last = null;
  for (;;) {
    const q = query(ref, ...base, orderBy(documentId()), ...(last ? [startAfter(last)] : []), limit(150));
    // การเชื่อมต่อบางครั้งค้าง → ลองใหม่ 1 ครั้งก่อนแจ้งผิดพลาด
    // อ่านจากเซิร์ฟเวอร์เท่านั้น: ถ้าเน็ตหลุด getDocs จะคืนข้อมูลในเครื่องที่อาจมีแค่บางซอง (ตัวเลขผิดแบบเงียบ)
    let snap;
    try { snap = await withTimeout(getDocsFromServer(q), 8000); }
    catch { if (!LOCAL) return restQuery(term, sub, base.length ? (teacher ? ['teacher_codes', 'array-contains', teacher] : ['date', '==', date]) : null); snap = await withTimeout(getDocsFromServer(q)); }
    snap.docs.forEach(d => out.push({ id: d.id, ...d.data() }));
    if (snap.size < 150) return out;
    last = snap.docs[snap.size - 1].id;
  }
}

const withTimeout = (p, ms = 15000) => Promise.race([p,
  new Promise((_, rej) => setTimeout(() => rej(new Error('เชื่อมต่อฐานข้อมูลไม่ได้ (หมดเวลา) — ตรวจอินเทอร์เน็ตแล้วรีเฟรช')), ms))]);

/** อ่านตามเงื่อนไขเดียว เช่น ('subj_code','==','ว23101') หรือ ('state','==','PENDING') */
export async function listWhere(term, sub, field, op, value) {
  const q = query(collection(db, 'exam_sessions', term, sub), where(field, op, value));
  const snap = await withTimeout(getDocs(q), 8000).catch(e => { if (LOCAL) throw e; return null; });
  return snap ? snap.docs.map(d => ({ id: d.id, ...d.data() })) : restQuery(term, sub, [field, op, value]);
}

export async function getOne(term, sub, id) {
  const ref = doc(db, 'exam_sessions', term, sub, id);
  const s = await withTimeout(getDoc(ref), 8000).catch(e => { if (LOCAL) throw e; return null; });
  if (!s) { const d = await restGet(`exam_sessions/${term}/${sub}/${encodeURIComponent(id)}`); return d && { id, ...d }; }
  return s.exists() ? { id: s.id, ...s.data() } : null;
}

export async function getSession(term) {
  const ref = doc(db, 'exam_sessions', term);
  const s = await withTimeout(getDoc(ref), 8000).catch(e => { if (LOCAL) throw e; return null; });
  if (!s) return restGet(`exam_sessions/${term}`);
  return s.exists() ? s.data() : null;
}

/* ทางสำรองสำหรับ "อ่าน": ช่องเชื่อมต่อของ Firestore SDK (WebChannel) บางเครือข่าย/บางครั้งต่อไม่ติด
 * → อ่านผ่าน REST แบบ fetch ธรรมดาแทน (ข้อมูลจัดสอบเปิดอ่านได้ทุกคนตาม firestore.rules) · การเขียนยังใช้ SDK เท่านั้น */
const REST = `https://firestore.googleapis.com/v1/projects/${CONFIG.projectId}/databases/(default)/documents`;
const restTs = v => { const ms = Date.parse(v); return { toDate: () => new Date(ms), toMillis: () => ms, seconds: Math.floor(ms / 1000) }; };
function restVal(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return restTs(v.timestampValue);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(restVal);
  if ('mapValue' in v) return restFields(v.mapValue.fields);
  if ('referenceValue' in v) return v.referenceValue;
  return null;
}
const restFields = f => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, restVal(v)]));
const toRest = x => typeof x === 'number' ? (Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x })
  : typeof x === 'boolean' ? { booleanValue: x } : Array.isArray(x) ? { arrayValue: { values: x.map(toRest) } } : { stringValue: String(x) };
const REST_OP = { '==': 'EQUAL', 'array-contains': 'ARRAY_CONTAINS', 'in': 'IN', '!=': 'NOT_EQUAL', '<': 'LESS_THAN', '<=': 'LESS_THAN_OR_EQUAL', '>': 'GREATER_THAN', '>=': 'GREATER_THAN_OR_EQUAL' };
const restFetch = (url, init) => withTimeout(fetch(url, init).then(r => {
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('อ่านข้อมูลไม่สำเร็จ (' + r.status + ') — รีเฟรชอีกครั้ง');
  return r.json();
}), 20000);
async function restGet(path) {
  const d = await restFetch(`${REST}/${path}`);
  return d ? restFields(d.fields) : null;
}
async function restQuery(term, sub, filter) {
  const structuredQuery = { from: [{ collectionId: sub }], orderBy: [{ field: { fieldPath: '__name__' } }] };
  if (filter) structuredQuery.where = { fieldFilter: { field: { fieldPath: filter[0] }, op: REST_OP[filter[1]], value: toRest(filter[2]) } };
  const rows = await restFetch(`${REST}/exam_sessions/${term}:runQuery`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredQuery }) });
  return (rows || []).filter(r => r.document).map(r => ({ id: r.document.name.split('/').pop(), ...restFields(r.document.fields) }));
}

/** เปลี่ยนสถานะ 1 รายการ + เขียน event ใน batch เดียว (ตาม firestore.rules) */
export async function transition(term, kind, item, to, note = '', byName = null, extra = {}, also = []) {
  if (!me) throw new Error('NOT_LOGGED_IN');
  const evRef = doc(collection(db, 'exam_sessions', term, 'events'));
  const b = writeBatch(db);
  b.update(doc(db, 'exam_sessions', term, kind, item.id),
    { state: to, updated_by: me.teaccode, updated_at: serverTimestamp(), last_event_id: evRef.id, ...extra });
  // also = [[sub, id], ...] เปลี่ยนสถานะพร้อมกันด้วย event เดียว (เช่น ส่งวิชา -> ซองรายห้องของวิชานั้น)
  also.forEach(([sub, id]) => b.update(doc(db, 'exam_sessions', term, sub, id),
    { state: to, updated_by: me.teaccode, updated_at: serverTimestamp(), last_event_id: evRef.id }));
  b.set(evRef, { target_id: `${kind}/${item.id}`, from: item.state, to, by_teaccode: me.teaccode,
    by_name: byName || me.name || '', at: serverTimestamp(), device: navigator.userAgent.slice(0, 120), note,
    ...(also.length ? { also: also.map(([sub, id]) => `${sub}/${id}`) } : {}) });
  await b.commit();
}

/** กองกลางโยกกรรมการคุมสอบ: แทน fromCode ด้วย toCode ในซองนี้ (สถานะซองไม่เปลี่ยน) + event + ประวัติการแทนในซอง */
export async function swapProctor(term, packet, fromCode, toCode, note = '') {
  if (!me) throw new Error('NOT_LOGGED_IN');
  const codes = (packet.proctor_codes || []).map(c => c === fromCode ? toCode : c);
  if (!codes.includes(toCode)) codes.push(toCode);
  const evRef = doc(collection(db, 'exam_sessions', term, 'events'));
  const b = writeBatch(db);
  b.update(doc(db, 'exam_sessions', term, 'packets', packet.id), {
    proctor_codes: codes, updated_by: me.teaccode, updated_at: serverTimestamp(), last_event_id: evRef.id,
    proctor_swaps: [...(packet.proctor_swaps || []), { from: fromCode, to: toCode, at: new Date().toISOString(), by: me.teaccode, note }] });
  b.set(evRef, { target_id: `packets/${packet.id}`, from: packet.state, to: packet.state, kind: 'PROCTOR_SWAP',
    swap_from: fromCode, swap_to: toCode, by_teaccode: me.teaccode, by_name: me.name || '', at: serverTimestamp(),
    device: navigator.userAgent.slice(0, 120), note });
  await b.commit();
  return codes;
}

/** กองกลางดึงกรรมการออกจากซองที่มีกรรมการเกิน 2 คน (ไปคุมแทนห้องอื่น) — บันทึกใน proctor_swaps เป็น moved: true */
export async function removeProctor(term, packet, code, note = '') {
  if (!me) throw new Error('NOT_LOGGED_IN');
  const codes = (packet.proctor_codes || []).filter(c => c !== code);
  if (codes.length < 2) throw new Error('ห้องนี้จะเหลือกรรมการไม่ถึง 2 คน');
  const evRef = doc(collection(db, 'exam_sessions', term, 'events'));
  const b = writeBatch(db);
  b.update(doc(db, 'exam_sessions', term, 'packets', packet.id), {
    proctor_codes: codes, updated_by: me.teaccode, updated_at: serverTimestamp(), last_event_id: evRef.id,
    proctor_swaps: [...(packet.proctor_swaps || []), { from: code, to: '', moved: true, at: new Date().toISOString(), by: me.teaccode, note }] });
  b.set(evRef, { target_id: `packets/${packet.id}`, from: packet.state, to: packet.state, kind: 'PROCTOR_MOVE',
    swap_from: code, swap_to: '', by_teaccode: me.teaccode, by_name: me.name || '', at: serverTimestamp(),
    device: navigator.userAgent.slice(0, 120), note });
  await b.commit();
  return codes;
}

/** ฟังประวัติล่าสุด n รายการ (จอกองกลาง) */
export function watchRecent(term, cb, n = 15) {
  const q = query(collection(db, 'exam_sessions', term, 'events'), orderBy('at', 'desc'), limit(n));
  return onSnapshot(q, snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))), () => cb(null));
}
