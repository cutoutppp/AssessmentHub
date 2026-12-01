/* ExamDB — เชื่อม Firestore สำหรับหน้าสแกน / จอกองกลาง (ES module)
 * localhost → Emulator + Backend ในเครื่อง · อื่นๆ → tradesimschool + Cloud Run
 */
import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/10.9.0/firebase-app.js';
import { getAuth, signInWithCustomToken, connectAuthEmulator } from 'https://www.gstatic.com/firebasejs/10.9.0/firebase-auth.js';
import {
  getFirestore, connectFirestoreEmulator, query, where, collection, doc, onSnapshot, writeBatch, serverTimestamp, getDoc, getDocs,
} from 'https://www.gstatic.com/firebasejs/10.9.0/firebase-firestore.js';

export const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const BACKEND = LOCAL ? 'http://127.0.0.1:8000' : 'https://teacherhub-backend-324760995892.asia-southeast1.run.app';
const CONFIG = LOCAL
  ? { apiKey: 'demo-key', projectId: 'demo-ptnk-exam' }
  : { apiKey: 'AIzaSyCGjC6w1a795yZ858-V3q9-wD2_8zH1770', authDomain: 'tradesimschool.firebaseapp.com', projectId: 'tradesimschool' };

export const STATES = ['PENDING', 'SUBMITTED', 'DISPATCHED', 'ARRIVED_ROOM', 'RETURNED_CENTER',
  'VERIFIED_CENTER', 'STORED_CABINET', 'DELIVERED_TEACHER'];
export const STATE_TH = {
  PENDING: 'ยังไม่ส่ง', SUBMITTED: 'ครูส่งต้นฉบับแล้ว', DISPATCHED: 'ส่งซองออกจากกองกลาง', ARRIVED_ROOM: 'ถึงห้องสอบ',
  RETURNED_CENTER: 'รับซองคืนแล้ว', VERIFIED_CENTER: 'ตรวจนับแล้ว', STORED_CABINET: 'เก็บเข้าตู้', DELIVERED_TEACHER: 'ครูรับไปตรวจแล้ว',
};

let app = getApps().find(a => a.name === 'exam-live');
const fresh = !app;
if (fresh) app = initializeApp(CONFIG, 'exam-live');
const auth = getAuth(app);
export const db = getFirestore(app);
if (fresh && LOCAL) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

export let me = null; // { teaccode, exam_role, name }

/** ล็อกอินด้วย token ของ AssessmentHub (localStorage.sgs_token) */
export async function login() {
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
  const q = teacher ? query(ref, where('teacher_codes', 'array-contains', teacher))
    : date ? query(ref, where('date', '==', date)) : ref;
  // การเชื่อมต่อครั้งแรกบางครั้งค้าง (พบบน emulator) → ลองใหม่ 1 ครั้งก่อนแจ้งผิดพลาด
  const snap = await withTimeout(getDocs(q), 8000).catch(() => withTimeout(getDocs(q)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

const withTimeout = (p, ms = 15000) => Promise.race([p,
  new Promise((_, rej) => setTimeout(() => rej(new Error('เชื่อมต่อฐานข้อมูลไม่ได้ (หมดเวลา) — ตรวจอินเทอร์เน็ตแล้วรีเฟรช')), ms))]);

export async function getSession(term) {
  const ref = doc(db, 'exam_sessions', term);
  const s = await withTimeout(getDoc(ref), 8000).catch(() => withTimeout(getDoc(ref)));
  return s.exists() ? s.data() : null;
}

/** เปลี่ยนสถานะ 1 รายการ + เขียน event ใน batch เดียว (ตาม firestore.rules) */
export async function transition(term, kind, item, to, note = '') {
  if (!me) throw new Error('NOT_LOGGED_IN');
  const evRef = doc(collection(db, 'exam_sessions', term, 'events'));
  const b = writeBatch(db);
  b.update(doc(db, 'exam_sessions', term, kind, item.id),
    { state: to, updated_by: me.teaccode, updated_at: serverTimestamp(), last_event_id: evRef.id });
  b.set(evRef, { target_id: `${kind}/${item.id}`, from: item.state, to, by_teaccode: me.teaccode,
    by_name: me.name || '', at: serverTimestamp(), device: navigator.userAgent.slice(0, 120), note });
  await b.commit();
}
