/* ExamCore — ตรรกะข้อมูลกลางระบบจัดสอบ (SPEC_EXAM_R1)
 * ใช้ได้ทั้งในเบราว์เซอร์ (window.ExamCore) และ Node (require) เพื่อเทสต์
 */
(function (root) {
  'use strict';

  // ตัวอักษรนำหน้ารหัสวิชา → ASCII (เครื่องสแกนแบบคีย์บอร์ดอ่านไทยไม่ได้)
  const SUBJ_PREFIX = { 'ท': 'TH', 'ค': 'MA', 'ว': 'SC', 'ส': 'SO', 'พ': 'PE', 'ศ': 'AR', 'ง': 'OC',
    'อ': 'EN', 'จ': 'CN', 'ญ': 'JP', 'ก': 'KR', 'ฝ': 'FR', 'ร': 'RU', 'I': 'IS' };
  // ห้องพิเศษที่ไม่ใช่รหัส 4 หลัก
  const SPECIAL_ROOMS = { 'ชค': { code: 'CK', building: 'ชค' }, 'ฝ': { code: 'FW', building: 'ฝ' } };
  const KNOWN_BUILDINGS = ['1', '2', '3', '4'];
  const STATES = ['PENDING', 'SUBMITTED', 'DISPATCHED', 'ARRIVED_ROOM', 'RETURNED_CENTER', 'FLAGGED', 'VERIFIED', 'DELIVERED_TEACHER'];
  const THAI_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม',
    'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

  const norm = s => String(s ?? '').replace(/[ \s]+/g, ' ').trim();
  const nameKey = s => norm(s).replace(/[\s​-‍﻿.]/g, '');
  const thaiDigits = s => String(s ?? '').replace(/[๐-๙]/g, d => '๐๑๒๓๔๕๖๗๘๙'.indexOf(d));

  function subjAscii(code) {
    const c = norm(code).replace(/\s/g, '');
    if (!c) return '';
    const p = SUBJ_PREFIX[c[0]];
    return (p || 'X' + c.charCodeAt(0).toString(16).toUpperCase()) + c.slice(1).replace(/[^A-Za-z0-9]/g, '');
  }

  // คืน {ok, code(ASCII ใช้ใน ID), label(แสดงผล), building, floor}
  function parseRoom(raw) {
    const r = thaiDigits(norm(raw)).replace(/\s/g, '');
    let m = r.match(/^(\d)(\d)(\d{2})$/);
    if (m) return { ok: KNOWN_BUILDINGS.includes(m[1]), code: r, label: r, building: m[1], floor: m[2] };
    m = r.match(/^(\d)(\d)(\d{2})[–\-+\/,](\d{1,2})$/);          // ห้องรวม 2103–4
    if (m) return { ok: KNOWN_BUILDINGS.includes(m[1]), code: `${m[1]}${m[2]}${m[3]}_${m[4]}`, label: r.replace(/[\-+\/,]/, '–'), building: m[1], floor: m[2] };
    m = r.match(/^(ชค|ฝ)\.?(\d+)$/);
    if (m) { const sp = SPECIAL_ROOMS[m[1]]; return { ok: true, code: sp.code + m[2], label: `${m[1]}.${m[2]}`, building: sp.building, floor: '1' }; }
    return { ok: false, code: '', label: r, building: '', floor: '' };
  }

  function toMin(t) {
    const m = thaiDigits(norm(t)).match(/^(\d{1,2})[.:](\d{2})/);
    return m ? (+m[1]) * 60 + (+m[2]) : NaN;
  }
  const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

  // รับ 'YYYY-MM-DD' (พ.ศ. หรือ ค.ศ.) หรือ Date → 'YYYY-MM-DD' ค.ศ.
  function normDate(v) {
    if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
    const s = thaiDigits(norm(v));
    let y, mo, d, m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) [y, mo, d] = [+m[1], +m[2], +m[3]];
    else if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) [d, mo, y] = [+m[1], +m[2], +m[3]]; // 28/9/2569 แบบไทย (วัน/เดือน/ปี)
    else return '';
    if (y > 2400) y -= 543;
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  function splitPeople(v) {
    return norm(v).split(/[;\n]|,(?!\d)/).map(norm).filter(Boolean);
  }

  // แปลง examDb เดิม (1/2569) → แถวตาม template
  function fromLegacyExamDb(db) {
    return db.map(x => {
      const mi = THAI_MONTHS.indexOf(norm(x.date_m)) + 1;
      return {
        date: `${x.date_y}-${String(mi).padStart(2, '0')}-${String(x.date_d).padStart(2, '0')}`,
        start: x.start_time, end: x.end_time, room: x.room, class_name: x.class_name,
        subj_code: x.subj_code, subj_name: x.subj_name, teachers: x.teacher_name,
        proctors: [x.proctor1, x.proctor2].filter(Boolean).join('; '),
      };
    });
  }

  function build(rows, term, directory) {
    const issues = [];
    const add = (level, kind, msg) => issues.push({ level, kind, msg });
    const byName = {}, byCode = {};
    Object.values(directory || {}).forEach(t => { byName[nameKey(t.name)] = t; byCode[String(t.code)] = t; });

    function resolvePerson(v, ctx) {
      const k = norm(v);
      if (byCode[k]) return { code: byCode[k].code, name: byCode[k].name };
      const t = byName[nameKey(k)];
      if (t) return { code: t.code, name: t.name };
      add('warn', 'ไม่พบชื่อครูในทะเบียน', `"${k}" (${ctx}) — จะเก็บเป็นชื่อแทนรหัส`);
      return { code: 'N:' + nameKey(k), name: k };
    }

    const packets = [];
    const seenId = new Set();
    rows.forEach((r, i) => {
      const line = `แถว ${i + 2}`;
      const date = normDate(r.date), s = toMin(r.start), e = toMin(r.end);
      const room = parseRoom(r.room);
      const raw = norm(r.subj_code).replace(/\s/g, ''), subj = CODE_FIX[raw] || raw;
      if (!date) return add('err', 'วันที่ไม่ถูกต้อง', `${line}: "${r.date}"`);
      if (isNaN(s) || isNaN(e) || e <= s) return add('err', 'เวลาไม่ถูกต้อง', `${line}: "${r.start}"–"${r.end}"`);
      if (!subj) return add('err', 'ไม่มีรหัสวิชา', line);
      if (!room.ok) add('err', 'รหัสห้องไม่ถูกต้อง', `${line}: ห้อง "${room.label || '(ว่าง)'}" ${subj} ${norm(r.class_name)} — ต้องเป็นรหัส 4 หลักในอาคาร 1–4 หรือห้องพิเศษ (ชค./ฝ.)`);
      const ctx = `${subj} ${norm(r.class_name)} ห้อง ${room.label}`;
      const teachers = splitPeople(r.teachers).map(p => resolvePerson(p, ctx));
      const proctors = splitPeople(r.proctors).map(p => resolvePerson(p, ctx));
      if (!proctors.length) add('warn', 'ไม่มีกรรมการคุมสอบ', `${line}: ${ctx}`);
      packets.push({
        row: i + 2, date, start: hhmm(s), end: hhmm(e), start_min: s, end_min: e,
        room: room.code, room_label: room.label, building: room.building, floor: room.floor,
        class_name: norm(r.class_name), subj_code: subj, subj_ascii: subjAscii(subj), subj_name: norm(r.subj_name),
        teacher_codes: teachers.map(t => t.code), teacher_names: teachers.map(t => t.name),
        proctor_codes: proctors.map(t => t.code), proctor_names: proctors.map(t => t.name),
      });
    });

    // คาบ: A, B, C… ตามลำดับเวลาเริ่มในแต่ละวัน
    const slotsByDate = {};
    packets.forEach(p => (slotsByDate[p.date] ||= new Set()).add(p.start_min));
    const slotLetter = {};
    Object.entries(slotsByDate).forEach(([d, set]) =>
      [...set].sort((a, b) => a - b).forEach((m, i) => slotLetter[d + '|' + m] = String.fromCharCode(65 + i)));

    packets.forEach(p => {
      p.slot = slotLetter[p.date + '|' + p.start_min];
      p.bundle_id = `B${term}-${p.subj_ascii}`;
      // ซองจริง 1 ซอง = ห้องสอบ × เวลา × วิชา (ใช้รวมแถว) — แต่ "รหัสซอง" ผูกกับวิชา+ห้องเรียนเท่านั้น
      p.envelope_key = `${p.date}|${p.slot}|${p.room}|${p.subj_code}`;
      p.state = 'PENDING';
    });
    const overlap = (a, b) => a.date === b.date && a.start_min < b.end_min && b.start_min < a.end_min;

    // ตรวจชน: กรรมการคุมสองห้องเวลาเดียวกัน
    const byProctor = {};
    packets.forEach(p => p.proctor_codes.forEach((c, i) => (byProctor[c] ||= []).push({ p, name: p.proctor_names[i] })));
    Object.values(byProctor).forEach(list => {
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i].p, b = list[j].p;
        if (a.room !== b.room && overlap(a, b))
          add('err', 'กรรมการชนเวลา', `${list[i].name}: ${a.date} ${a.start}–${a.end} ห้อง ${a.room_label} ชนกับ ห้อง ${b.room_label} ${b.start}–${b.end}`);
      }
    });
    // ห้องเดียวกันเวลาซ้อน แต่วิชาต่างกัน
    const byRoom = {};
    packets.forEach(p => p.room && (byRoom[p.room] ||= []).push(p));
    Object.values(byRoom).forEach(list => {
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (overlap(a, b) && (a.start_min !== b.start_min || a.end_min !== b.end_min))
          add('warn', 'ห้องเวลาซ้อน', `ห้อง ${a.room_label} ${a.date}: ${a.subj_code} ${a.start}–${a.end} กับ ${b.subj_code} ${b.start}–${b.end}`);
      }
    });
    // กรรมการคุมวิชาที่ตนสอน
    packets.forEach(p => p.proctor_codes.forEach((c, i) => {
      if (p.teacher_codes.includes(c)) add('warn', 'คุมวิชาที่ตนสอน', `${p.proctor_names[i]} คุม ${p.subj_code} ห้อง ${p.room_label} ${p.date} ${p.start}`);
    }));

    // รวมแถวที่เป็นซองเดียวกัน (หลายห้องเรียนสอบรวมห้อง) + สร้างมัดรายวิชา
    const merged = {};
    packets.forEach(p => {
      const m = merged[p.envelope_key];
      if (!m) return merged[p.envelope_key] = { ...p, class_names: [p.class_name] };
      if (!m.class_names.includes(p.class_name)) m.class_names.push(p.class_name);
      m.teacher_codes = [...new Set([...m.teacher_codes, ...p.teacher_codes])];
      m.teacher_names = [...new Set([...m.teacher_names, ...p.teacher_names])];
      m.proctor_codes = [...new Set([...m.proctor_codes, ...p.proctor_codes])];
      m.proctor_names = [...new Set([...m.proctor_names, ...p.proctor_names])];
    });
    const finalPackets = Object.values(merged).map(p => ({ ...p, class_name: p.class_names.join(', ') }))
      .sort((a, b) => (a.date + a.start + a.room).localeCompare(b.date + b.start + b.room));
    // รหัสซองคงที่: ไม่ขึ้นกับวัน/เวลา/ห้องสอบ → แก้ตารางหลังพิมพ์ใบปะหน้าได้โดย QR ไม่พัง
    const idCount = {};
    finalPackets.forEach(p => {
      const cls = p.class_names.map(classKey).filter(Boolean).sort().join('_') || 'R' + (p.room || 'X');
      let id = `P${term}-${p.subj_ascii}-${cls}`;
      idCount[id] = (idCount[id] || 0) + 1;
      if (idCount[id] > 1) {
        add('warn', 'ห้องเรียนเดียวแยกหลายซอง', `${p.subj_code} ${p.class_name} มีมากกว่า 1 ซอง (ห้อง ${p.room_label}) — ใช้รหัส ${id}-${idCount[id]}`);
        id += '-' + idCount[id];
      }
      p.id = id;
    });
    const bundles = {};
    finalPackets.forEach(p => {
      const b = bundles[p.bundle_id] ||= { id: p.bundle_id, subj_code: p.subj_code, subj_name: p.subj_name,
        teacher_codes: [], teacher_names: [], packet_count: 0, state: 'PENDING' };
      b.packet_count++;
      p.teacher_codes.forEach((c, i) => { if (!b.teacher_codes.includes(c)) { b.teacher_codes.push(c); b.teacher_names.push(p.teacher_names[i]); } });
    });

    const errors = issues.filter(i => i.level === 'err').length;
    return {
      term, issues, packets: finalPackets, bundles: Object.values(bundles),
      summary: { rows: rows.length, packets: finalPackets.length, bundles: Object.keys(bundles).length,
        rooms: new Set(finalPackets.map(p => p.room).filter(Boolean)).size, errors, warnings: issues.length - errors },
    };
  }

  // รายวิชาจากแผนวัดผลที่ครูยืนยัน (survey_config type sgs_confirmation_*) → มัดรายวิชา สำหรับรอบส่งข้อสอบ
  // ไม่ต้องรอตารางสอบ: ID เดียวกับที่ build() ใช้ (B{term}-{subj}) ตารางสอบที่นำเข้าทีหลังจะต่อกันได้
  // รหัสวิชาที่ระบบหลักสูตร/แผนวัดผลพิมพ์ผิด → รหัสจริงใน SGS (View_ClassTeacher 2/2569)
  const CODE_FIX = { 'ว22320': 'ว23220' };
  function bundlesFromPlan(plan, courses, term, directory) {
    const byName = {};
    Object.values(directory || {}).forEach(t => { byName[nameKey(t.name)] = t; });
    const issues = [], bundles = [], seen = new Set();
    for (const p of Object.values(plan || {})) {
      const raw = norm(p.course_code); if (!raw) continue;
      const code = CODE_FIX[raw] || raw;
      const teacher_codes = [], teacher_names = [];
      (p.teachers || []).forEach(n => {
        const t = byName[nameKey(n)];
        if (t) { teacher_codes.push(String(t.code)); teacher_names.push(t.name); }
        else { teacher_codes.push('N:' + norm(n)); teacher_names.push(norm(n)); issues.push({ level: 'warn', kind: 'ไม่พบชื่อครู', msg: `${code}: ${n}` }); }
      });
      const old = Object.keys(CODE_FIX).find(k => CODE_FIX[k] === code);
      const c = (courses || {})[code] || (courses || {})[raw] || (courses || {})[old] || {};
      if (seen.has(code)) bundles.splice(bundles.findIndex(b => b.subj_code === code), 1);
      seen.add(code);
      bundles.push({ id: `B${term}-${subjAscii(code)}`, subj_code: code, subj_name: c.course_name || '', grade: c.grade_level || '',
        classrooms: p.classrooms || '', teacher_codes, teacher_names, state: 'PENDING', source: 'plan' });
    }
    bundles.sort((a, b) => a.subj_code.localeCompare(b.subj_code, 'th'));
    return { bundles, issues };
  }

  // "ม.3/2" → "M3-2", "ม.4/1-3" → "M4-1-3"
  function classKey(c) {
    return thaiDigits(norm(c)).replace(/^ม\.?\s*/, 'M').replace(/\//g, '-').replace(/[^A-Za-z0-9-]/g, '');
  }

  function toTemplateRows(packets) {
    return packets.map(p => ({ date: p.date, start: p.start, end: p.end, room: p.room_label, class_name: p.class_name,
      subj_code: p.subj_code, subj_name: p.subj_name, teachers: p.teacher_names.join('; '), proctors: p.proctor_names.join('; ') }));
  }

  function toSessionDoc(res) {
    const strip = ({ row, start_min, end_min, class_names, subj_ascii, envelope_key, ...rest }) => rest;
    return { term: res.term, generated_at: new Date().toISOString(), states: STATES,
      dates: [...new Set(res.packets.map(p => p.date))], bundles: res.bundles, packets: res.packets.map(strip) };
  }

  // เปิดจาก localhost → ใช้ Firebase Emulator + Backend ในเครื่อง (ไม่แตะข้อมูลจริง)
  const LOCAL = typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const BACKEND = LOCAL ? 'http://127.0.0.1:8000' : 'https://teacherhub-backend-324760995892.asia-southeast1.run.app';
  const FB_CONFIG = LOCAL
    ? { apiKey: 'demo-key', projectId: 'demo-ptnk-exam' }
    : { apiKey: 'AIzaSyC2E6tJKGhq07Useb5rF_xyAq46LFbFtd0', authDomain: 'tradesimschool.firebaseapp.com', projectId: 'tradesimschool' };

  // เชื่อม Firestore แบบแอดมิน: ต้องมี sgs_token (ล็อกอิน AssessmentHub) และ Backend ออก custom token ให้
  async function adminDb() {
    const sgs = root.localStorage && localStorage.getItem('sgs_token');
    if (!sgs) throw new Error('ยังไม่ได้ล็อกอิน AssessmentHub');
    const tr = await fetch(BACKEND + '/api/exam/firebase-token', { method: 'POST', headers: { Authorization: 'Bearer ' + sgs } });
    if (!tr.ok) throw new Error('ขอสิทธิ์ไม่สำเร็จ (' + tr.status + ')');
    const tok = await tr.json();
    if (tok.exam_role !== 'admin') throw new Error('ต้องเป็นแอดมินงานวัดผล');
    const { initializeApp, getApps } = await import('https://www.gstatic.com/firebasejs/10.9.0/firebase-app.js');
    const { getAuth, signInWithCustomToken, connectAuthEmulator } = await import('https://www.gstatic.com/firebasejs/10.9.0/firebase-auth.js');
    const fs = await import('https://www.gstatic.com/firebasejs/10.9.0/firebase-firestore.js');
    let app = getApps().find(a => a.name === 'exam');
    const fresh = !app;
    if (fresh) app = initializeApp(FB_CONFIG, 'exam');
    const auth = getAuth(app), db = fs.getFirestore(app);
    if (fresh && LOCAL) {
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      fs.connectFirestoreEmulator(db, '127.0.0.1', 8080);
    }
    await signInWithCustomToken(auth, tok.firebase_token);
    return { fs, db, tok };
  }
  const KEEP = ['state', 'updated_at', 'updated_by', 'last_event_id', 'envelope_count'];   // ห้ามนำเข้าซ้ำทับ
  async function existing(fs, db, term, sub) {
    const snap = await fs.getDocs(fs.collection(db, 'exam_sessions', term, sub));
    return Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
  }
  const keepState = (row, old) => { const out = { ...row }; if (old) KEEP.forEach(k => { if (k in old) out[k] = old[k]; else delete out[k]; }); return out; };
  async function commitAll(fs, db, writes) {
    for (let i = 0; i < writes.length; i += 400) {
      const batch = fs.writeBatch(db);
      writes.slice(i, i + 400).forEach(([path, data, merge]) => data === null ? batch.delete(fs.doc(db, ...path))
        : batch.set(fs.doc(db, ...path), data, merge ? { merge: true } : {}));
      await batch.commit();
    }
  }

  // นำเข้ารายวิชาจากแผนวัดผล: วิชาใหม่ = ยังไม่ส่ง · วิชาเดิมอัปเดตชื่อครูแต่สถานะคงเดิม
  async function uploadBundles(term, bundles, kind = 'mid') {
    const { fs, db, tok } = await adminDb();
    const old = await existing(fs, db, term, 'bundles');
    const writes = [[['exam_sessions', term], { term, exam_kind: kind, states: STATES, bundles_imported_at: fs.serverTimestamp(), imported_by: tok.teaccode }, true]];
    bundles.forEach(b => writes.push([['exam_sessions', term, 'bundles', b.id], keepState(b, old[b.id]), true]));
    await commitAll(fs, db, writes);
    return { total: bundles.length, added: bundles.filter(b => !old[b.id]).length };
  }

  // นำเข้าตารางสอบ: ซองเดิมคงสถานะ · ซองใหม่ของวิชาที่ส่งเข้าตู้แล้ว = ส่งเข้าตู้แล้ว
  async function upload(res, kind = 'mid') {
    const { fs, db, tok } = await adminDb();
    const doc = toSessionDoc(res);
    const oldB = await existing(fs, db, res.term, 'bundles'), oldP = await existing(fs, db, res.term, 'packets');
    const writes = [[['exam_sessions', res.term], { term: res.term, exam_kind: kind, dates: doc.dates, states: STATES, imported_at: fs.serverTimestamp(), imported_by: tok.teaccode }, true]];
    doc.bundles.forEach(b => writes.push([['exam_sessions', res.term, 'bundles', b.id], keepState(b, oldB[b.id]), true]));
    doc.packets.forEach(p => {
      const row = keepState(p, oldP[p.id]);
      // วิชาที่ครูส่งเข้าตู้แล้ว: ซองที่ยังไม่ส่ง (ใหม่ หรือค้างจากก่อนแก้) = ส่งแล้ว
      if (oldB[p.bundle_id]?.state === 'SUBMITTED' && (row.state || 'PENDING') === 'PENDING') row.state = 'SUBMITTED';
      writes.push([['exam_sessions', res.term, 'packets', p.id], row]);
    });
    // ซองที่ไม่อยู่ในตารางใหม่แล้ว: ยังไม่ออกจากตู้ = ลบ · ออกจากตู้ไปแล้ว = เก็บไว้ (ซองจริงยังอยู่) และรายงาน
    const now = new Set(doc.packets.map(p => p.id)), gone = Object.keys(oldP).filter(id => !now.has(id));
    const removed = gone.filter(id => ['PENDING', 'SUBMITTED', undefined].includes(oldP[id].state));
    const kept = gone.filter(id => !removed.includes(id));
    removed.forEach(id => writes.push([['exam_sessions', res.term, 'packets', id], null]));
    await commitAll(fs, db, writes);
    return { writes: writes.length, removed: removed.length, kept };
  }

  const api = { CODE_FIX, LOCAL, BACKEND, SUBJ_PREFIX, STATES, subjAscii, parseRoom, normDate, fromLegacyExamDb, build, bundlesFromPlan, toTemplateRows, toSessionDoc, upload, uploadBundles, keepState };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ExamCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
