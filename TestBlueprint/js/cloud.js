(function (root, factory) {
  let configMod, modelMod;
  if (typeof module !== 'undefined' && module.exports) {
    configMod = require('./config.js');
    modelMod = require('./model.js');
  } else {
    configMod = root.WP29;
    modelMod = root.WP29;
  }
  const api = factory(configMod, modelMod);
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.WP29 = root.WP29 || {};
    root.WP29.cloud = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (configMod, modelMod) {
  const COLLECTION = 'test_blueprints';
  const { DEFAULT_TERM, DEFAULT_YEAR } = configMod || { DEFAULT_TERM: '2', DEFAULT_YEAR: '2569' };
  const { calcDraftSummary, calcBloomSummary, validate } = modelMod || {};

  const FIREBASE_CONFIG = {
    apiKey: 'AIzaSyCGjC6w1a795yZ858-V3q9-wD2_8zH1770',
    authDomain: 'tradesimschool.firebaseapp.com',
    projectId: 'tradesimschool',
    storageBucket: 'tradesimschool.firebasestorage.app',
    messagingSenderId: '903283363810',
    appId: '1:903283363810:web:5cb5c8e5898ab114284e77',
  };

  let dbInstance = null;

  function getDb() {
    if (dbInstance) return dbInstance;
    if (typeof firebase === 'undefined' || !firebase || typeof firebase.firestore !== 'function') {
      return null;
    }
    try {
      if (!firebase.apps || firebase.apps.length === 0) {
        firebase.initializeApp(FIREBASE_CONFIG);
      }
      dbInstance = firebase.firestore();
      return dbInstance;
    } catch (_) {
      return null;
    }
  }

  function docIdFor(courseCode, examType, term = DEFAULT_TERM, year = DEFAULT_YEAR) {
    const safeYear = String(year || DEFAULT_YEAR).replace(/[^\dA-Za-zก-๙_-]+/g, '');
    const safeTerm = String(term || DEFAULT_TERM).replace(/[^\dA-Za-zก-๙_-]+/g, '');
    const safeCode = String(courseCode || '').trim().replace(/[\\/\s]+/g, '_');
    const safeExam = String(examType || 'MID').toUpperCase() === 'FINAL' ? 'FINAL' : 'MID';
    if (!safeCode) return '';
    return `${safeYear}_${safeTerm}_${safeCode}_${safeExam}`;
  }

  function buildBlueprintPayload(draft, course) {
    const summary = typeof calcDraftSummary === 'function' ? calcDraftSummary(draft) : { totalItems: 0, grandTotal: 0 };
    const nowIso = new Date().toISOString();
    const term = String(draft?.term || DEFAULT_TERM);
    const year = String(draft?.year || DEFAULT_YEAR);
    const examType = String(draft?.exam_type || 'MID').toUpperCase() === 'FINAL' ? 'FINAL' : 'MID';
    const courseCode = String(course?.course_code || draft?.course_code || '').trim();
    let issues = [];
    try { issues = typeof validate === 'function' ? validate(draft, course) || [] : []; } catch (_) { issues = []; }
    const errorCount = issues.filter(i => i && i.level === 'error').length;
    const warnCount = issues.filter(i => i && i.level === 'warn').length;
    let bloomPct = [];
    try {
      bloomPct = typeof calcBloomSummary === 'function'
        ? calcBloomSummary(draft).levels.map(l => Math.round((Number(l.pct) || 0) * 10) / 10)
        : [];
    } catch (_) { bloomPct = []; }

    return {
      v: 1,
      type: `wp29_blueprint_${term}_${year}`,
      term,
      year,
      course_code: courseCode,
      course_name: String(course?.course_name || ''),
      grade_level: String(course?.grade_level || ''),
      learning_area: String(draft?.learning_area || course?.learning_area || ''),
      exam_type: examType,
      teacher_name: String(draft?.teacher_name || '').trim(),
      teacher_custom: Boolean(draft?.teacher_custom),
      objective: {
        count: Math.max(0, Math.floor(Number(draft?.objective?.count) || 0)),
        points_each: Number(draft?.objective?.points_each) || 0,
      },
      subjective: {
        count: Math.max(0, Math.floor(Number(draft?.subjective?.count) || 0)),
        points: Array.isArray(draft?.subjective?.points)
          ? draft.subjective.points.map(p => Number(p) || 0)
          : [],
      },
      v: Number(draft?.v) || 1,
      standard_text: String(draft?.standard_text || ''),
      indicator_text: String(draft?.indicator_text || ''),
      rows: Array.isArray(draft?.rows)
        ? draft.rows.map(r => ({
            unit_no: String(r?.unit_no || ''),
            unit_name: String(r?.unit_name || ''),
            indicator: String(r?.indicator || ''),
            indicator_custom: Boolean(r?.indicator_custom),
            bloom: Number(r?.bloom) || 1,
            obj_items: String(r?.obj_items || ''),
            subj_items: String(r?.subj_items || ''),
          }))
        : [],
      total_items: summary.totalItems,
      total_score: summary.grandTotal,
      error_count: errorCount,
      warn_count: warnCount,
      status: errorCount === 0 && summary.totalItems > 0 ? 'complete' : 'draft',
      bloom_pct: bloomPct,
      updated_at: nowIso,
      saved_by: String(draft?.teacher_name || '').trim(),
    };
  }

  async function loadBlueprint(courseCode, examType, term = DEFAULT_TERM, year = DEFAULT_YEAR) {
    const docId = docIdFor(courseCode, examType, term, year);
    if (!docId) return { ok: false, code: 'invalid-id', error: 'ยังไม่ได้เลือกรายวิชา' };
    const db = getDb();
    if (!db) return { ok: false, code: 'offline', error: 'ไม่สามารถเชื่อมต่อ Firebase SDK ได้' };
    try {
      const snap = await db.collection(COLLECTION).doc(docId).get();
      if (!snap.exists) {
        return { ok: true, exists: false, docId, data: null };
      }
      return { ok: true, exists: true, docId, data: snap.data() };
    } catch (err) {
      return {
        ok: false,
        docId,
        code: (err && err.code) || 'unknown',
        error: (err && err.message) || String(err),
      };
    }
  }

  async function saveBlueprint(draft, course) {
    const payload = buildBlueprintPayload(draft, course);
    const docId = docIdFor(payload.course_code, payload.exam_type, payload.term, payload.year);
    if (!docId) return { ok: false, code: 'invalid-id', error: 'ยังไม่ได้เลือกรายวิชา' };
    const db = getDb();
    if (!db) return { ok: false, code: 'offline', error: 'ไม่สามารถเชื่อมต่อ Firebase SDK ได้' };
    try {
      await db.collection(COLLECTION).doc(docId).set(payload, { merge: true });
      return { ok: true, docId, updated_at: payload.updated_at, data: payload };
    } catch (err) {
      return {
        ok: false,
        docId,
        code: (err && err.code) || 'unknown',
        error: (err && err.message) || String(err),
      };
    }
  }

  return {
    COLLECTION,
    docIdFor,
    buildBlueprintPayload,
    loadBlueprint,
    saveBlueprint,
    isAvailable: () => Boolean(getDb()),
  };
});
