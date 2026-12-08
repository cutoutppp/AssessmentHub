(function () {
  const WP29 = window.WP29;
  const RAW_COURSES = window.COURSES_2_2569 || {};
  const SYNC_SNAPSHOT = window.ASSESSMENT_PLAN_SYNC || {};
  const TEACHER_MAP = window.TEACHER_CODE_MAP || {};
  const TEACHERS_BY_AREA = window.SCHOOL_TEACHERS_BY_AREA || {};
  const SGS_STORAGE_KEY = 'sgs_confirmations_2_2569_v1';

  function loadSgsCache() {
    try {
      const raw = window.localStorage ? window.localStorage.getItem(SGS_STORAGE_KEY) : null;
      if (raw) return JSON.parse(raw) || {};
    } catch (_) {
      // Ignore
    }
    return {};
  }

  function buildMergedCourses() {
    const localEdits = loadSgsCache();
    const combined = { ...SYNC_SNAPSHOT };
    for (const [code, ov] of Object.entries(localEdits)) {
      combined[code] = combined[code] ? { ...combined[code], ...ov } : ov;
    }
    return WP29.mergeAssessmentPlanOverrides(RAW_COURSES, combined);
  }

  const COURSES = buildMergedCourses();
  const LAST_KEY = 'wp29:__last__';
  const UNIT_PLAN_SUFFIX = '::plan';

  // ---- แผนวัดผล (วผ.19) ล่าสุดจากฐานข้อมูล — อ่านอย่างเดียว ตอนเลือกวิชา ----
  // data/assessment_plan_sync.js เป็นสำเนาที่ตัดไว้ล่วงหน้า ถ้าครูแก้ วผ.19 ทีหลัง หน้านี้จะดึงของใหม่มาใช้แทน
  const LIVE_PLAN_URL = 'https://firestore.googleapis.com/v1/projects/tradesimschool/databases/(default)/documents/survey_config/sgs_2569_2_';
  const livePlanChecked = new Set();

  function decodeFirestoreValue(v) {
    if (!v || typeof v !== 'object') return null;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('booleanValue' in v) return v.booleanValue;
    if ('timestampValue' in v) return v.timestampValue;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeFirestoreValue);
    if ('mapValue' in v) {
      const out = {};
      for (const [k, x] of Object.entries(v.mapValue.fields || {})) out[k] = decodeFirestoreValue(x);
      return out;
    }
    return null;
  }

  async function fetchLivePlan(code) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
    try {
      const res = await fetch(LIVE_PLAN_URL + encodeURIComponent(code), { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) return null;
      const doc = await res.json();
      const out = {};
      for (const [k, v] of Object.entries(doc.fields || {})) out[k] = decodeFirestoreValue(v);
      return String(out.course_code || '') === code ? out : null;
    } catch (_) {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function courseStructureKey(c) {
    if (!c) return '';
    return JSON.stringify([c.units, c.midterm_cutoff, c.mid_exam, c.fin_exam, c.mid_exam_duration,
      c.fin_exam_duration, c.teachers, c.classrooms, c.confirmed_status, c.confirmed_by]);
  }

  async function refreshCourseFromLivePlan(course) {
    const code = course && course.course_code;
    if (!code || livePlanChecked.has(code) || !RAW_COURSES[code]) return;
    livePlanChecked.add(code);
    const live = await fetchLivePlan(code);
    if (!live) return;
    const local = loadSgsCache()[code];
    const liveTime = Date.parse(live.updated_at || '') || 0;
    const localTime = Date.parse((local && local.updated_at) || '') || 0;
    const ov = { ...(SYNC_SNAPSHOT[code] || {}), ...live, ...(local && localTime > liveTime ? local : {}) };
    const merged = WP29.mergeAssessmentPlanOverrides({ [code]: RAW_COURSES[code] }, { [code]: ov })[code];
    if (courseStructureKey(merged) === courseStructureKey(COURSES[code])) return;
    COURSES[code] = merged;
    if (currentCourse && currentCourse.course_code === code) {
      currentCourse = merged;
      populateTeacherSuggestions(merged);
      renderAll();
    }
  }

  function storageKey(courseCode, examType) {
    return `wp29:${courseCode}:${examType}`;
  }

  function safeGetItem(key) {
    try {
      return window.localStorage ? window.localStorage.getItem(key) : null;
    } catch (_) {
      return null;
    }
  }

  function safeSetItem(key, value) {
    try {
      if (window.localStorage) {
        window.localStorage.setItem(key, value);
        return true;
      }
    } catch (_) {
      // Ignore storage errors
    }
    return false;
  }

  function safeRemoveItem(key) {
    try {
      if (window.localStorage) window.localStorage.removeItem(key);
    } catch (_) {
      // Ignore
    }
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Application state
  let currentCourse = null;
  let currentDraft = null;
  let teacherManuallyEdited = false;
  let validateTimer = null;
  let pendingDownload = false;

  // DOM refs
  const els = {
    openAssessmentPlanLink: document.getElementById('openAssessmentPlanLink'),
    firebaseSyncBadge: document.getElementById('firebaseSyncBadge'),
    filterAreaSelect: document.getElementById('filterAreaSelect'),
    filterTeacherSelect: document.getElementById('filterTeacherSelect'),
    filterCourseSelect: document.getElementById('filterCourseSelect'),
    filteredCourseCountBadge: document.getElementById('filteredCourseCountBadge'),
    resetFiltersBtn: document.getElementById('resetFiltersBtn'),
    courseSearchInput: document.getElementById('courseSearchInput'),
    clearCourseSearchBtn: document.getElementById('clearCourseSearchBtn'),
    courseDropdown: document.getElementById('courseDropdown'),
    courseCountHint: document.getElementById('courseCountHint'),
    examMidBtn: document.getElementById('examMidBtn'),
    examFinalBtn: document.getElementById('examFinalBtn'),
    teacherNameInput: document.getElementById('teacherNameInput'),
    teacherSuggestions: document.getElementById('teacherSuggestions'),
    selectedCourseBox: document.getElementById('selectedCourseBox'),
    noCourseNotice: document.getElementById('noCourseNotice'),
    metaCourseTitle: document.getElementById('metaCourseTitle'),
    metaGradeScore: document.getElementById('metaGradeScore'),
    metaPlanExtra: document.getElementById('metaPlanExtra'),
    learningAreaInput: document.getElementById('learningAreaInput'),
    termInput: document.getElementById('termInput'),
    yearInput: document.getElementById('yearInput'),
    courseTeachersBar: document.getElementById('courseTeachersBar'),
    courseTeacherChips: document.getElementById('courseTeacherChips'),
    cutoffWarningBanner: document.getElementById('cutoffWarningBanner'),
    courseStructureMeta: document.getElementById('courseStructureMeta'),
    courseStructureUnits: document.getElementById('courseStructureUnits'),
    populateFromStructureBtn: document.getElementById('populateFromStructureBtn'),
    coursePlanDeepLink: document.getElementById('coursePlanDeepLink'),
    standardTextInput: document.getElementById('standardTextInput'),
    indicatorTextInput: document.getElementById('indicatorTextInput'),
    objCountInput: document.getElementById('objCountInput'),
    objEachInput: document.getElementById('objEachInput'),
    objSummaryBadge: document.getElementById('objSummaryBadge'),
    subjCountInput: document.getElementById('subjCountInput'),
    subjPointsContainer: document.getElementById('subjPointsContainer'),
    subjSummaryBadge: document.getElementById('subjSummaryBadge'),
    liveSummaryBar: document.getElementById('liveSummaryBar'),
    addRowBtn: document.getElementById('addRowBtn'),
    missingItemsBar: document.getElementById('missingItemsBar'),
    rowsContainer: document.getElementById('rowsContainer'),
    tableFooterTotals: document.getElementById('tableFooterTotals'),
    validatorBadge: document.getElementById('validatorBadge'),
    validatorList: document.getElementById('validatorList'),
    saveStatusBadge: document.getElementById('saveStatusBadge'),
    cloudStatusBadge: document.getElementById('cloudStatusBadge'),
    saveCloudBtn: document.getElementById('saveCloudBtn'),
    clearDraftBtn: document.getElementById('clearDraftBtn'),
    downloadDocxBtn: document.getElementById('downloadDocxBtn'),
    confirmModal: document.getElementById('confirmModal'),
    confirmModalMsg: document.getElementById('confirmModalMsg'),
    confirmCancelBtn: document.getElementById('confirmCancelBtn'),
    confirmProceedBtn: document.getElementById('confirmProceedBtn'),
  };

  function findTeacherCode(name) {
    const clean = String(name || '').trim();
    if (!clean) return null;
    for (const [code, info] of Object.entries(TEACHER_MAP)) {
      if (info && info.name === clean) return code;
    }
    return null;
  }

  function findTeacherArea(name) {
    const clean = String(name || '').trim();
    if (!clean) return '';
    for (const info of Object.values(TEACHER_MAP)) {
      if (info && info.name === clean && info.dept) return info.dept;
    }
    for (const [area, list] of Object.entries(TEACHERS_BY_AREA)) {
      if (Array.isArray(list) && list.includes(clean)) return area;
    }
    for (const c of Object.values(COURSES)) {
      if (WP29.validCourseTeachers(c).includes(clean)) return c.learning_area || '';
    }
    return '';
  }

  function buildAssessmentPlanHref(course, teacherName) {
    const base = '../assessment-plan/index.html';
    if (course && course.course_code) {
      return `${base}?code=${encodeURIComponent(course.course_code)}`;
    }
    if (teacherName) {
      const code = findTeacherCode(teacherName);
      if (code) return `${base}?teachcode=${encodeURIComponent(code)}`;
      return `${base}?teacher=${encodeURIComponent(teacherName)}`;
    }
    return base;
  }

  function updateAssessmentPlanLinks() {
    const teacher = els.filterTeacherSelect.value || (currentDraft ? currentDraft.teacher_name : '');
    const href = buildAssessmentPlanHref(currentCourse, teacher);
    if (els.openAssessmentPlanLink) els.openAssessmentPlanLink.href = href;
    if (els.coursePlanDeepLink) els.coursePlanDeepLink.href = href;
  }

  function populateAreaDropdown() {
    const areas = new Set();
    for (const c of Object.values(COURSES)) {
      if (c && c.is_scheduled_term2 && c.learning_area) areas.add(c.learning_area);
    }
    const sorted = Array.from(areas).sort((a, b) => a.localeCompare(b, 'th'));
    els.filterAreaSelect.innerHTML =
      '<option value="">-- ทุกกลุ่มสาระการเรียนรู้ --</option>' +
      sorted.map(a => `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`).join('');
  }

  function populateTeacherDropdown(selectedArea) {
    const prevVal = els.filterTeacherSelect.value;
    const teacherSet = new Set();

    if (selectedArea) {
      for (const info of Object.values(TEACHER_MAP)) {
        if (info && info.dept === selectedArea && info.name) teacherSet.add(info.name);
      }
      if (Array.isArray(TEACHERS_BY_AREA[selectedArea])) {
        for (const t of TEACHERS_BY_AREA[selectedArea]) teacherSet.add(t);
      }
      for (const c of Object.values(COURSES)) {
        if (c && c.learning_area === selectedArea) {
          for (const t of WP29.validCourseTeachers(c)) teacherSet.add(t);
        }
      }
    } else {
      for (const info of Object.values(TEACHER_MAP)) {
        if (info && info.name) teacherSet.add(info.name);
      }
      for (const list of Object.values(TEACHERS_BY_AREA)) {
        if (Array.isArray(list)) list.forEach(t => teacherSet.add(t));
      }
      for (const c of Object.values(COURSES)) {
        for (const t of WP29.validCourseTeachers(c)) teacherSet.add(t);
      }
    }

    const sorted = Array.from(teacherSet).filter(Boolean).sort((a, b) => a.localeCompare(b, 'th'));
    els.filterTeacherSelect.innerHTML =
      '<option value="">-- ครูผู้สอนทุกคน --</option>' +
      sorted.map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');

    if (prevVal && teacherSet.has(prevVal)) {
      els.filterTeacherSelect.value = prevVal;
    }
  }

  function updateFilteredCourseDropdown() {
    const area = els.filterAreaSelect.value;
    const teacher = els.filterTeacherSelect.value;
    // เลือกครูแล้ว ยึดรายวิชาที่ครูสอนทั้งหมด ไม่กรองกลุ่มสาระ
    // (ครูสอนข้ามกลุ่มได้ เช่น IS / ป้องกันการทุจริต — กลุ่มสาระที่เติมอัตโนมัติจากสังกัดครูเคยซ่อนวิชาเหล่านี้)
    const list = WP29.filterCourses(COURSES, {
      learningArea: teacher ? '' : area,
      teacherName: teacher,
      onlyTerm2: true,
    }).sort((a, b) => String(a.course_code || '').localeCompare(String(b.course_code || ''), 'th'));

    els.filteredCourseCountBadge.textContent = `${list.length} วิชา`;
    const curCode = currentCourse ? currentCourse.course_code : '';

    els.filterCourseSelect.innerHTML =
      `<option value="">-- เลือกรายวิชา (${list.length} วิชา) --</option>` +
      list.map(c => {
        const selected = c.course_code === curCode ? 'selected' : '';
        const mid = WP29.getCourseExamTotal(c, 'MID');
        const fin = WP29.getCourseExamTotal(c, 'FINAL');
        const scorePart = (mid != null || fin != null)
          ? ` · กลาง ${mid != null ? WP29.formatNumber(mid) : '-'} / ปลาย ${fin != null ? WP29.formatNumber(fin) : '-'}`
          : '';
        return `<option value="${escapeHtml(c.course_code)}" ${selected}>${escapeHtml(c.course_code)} — ${escapeHtml(c.course_name)} (${escapeHtml(c.grade_level || '-')}${escapeHtml(scorePart)})</option>`;
      }).join('');

    updateAssessmentPlanLinks();
    return list;
  }

  function populateTeacherSuggestions(course) {
    const names = new Set();
    for (const t of WP29.validCourseTeachers(course)) names.add(t);
    for (const entry of Object.values(TEACHER_MAP)) {
      if (entry && entry.name) names.add(String(entry.name).trim());
    }
    els.teacherSuggestions.innerHTML = Array.from(names)
      .map(n => `<option value="${escapeHtml(n)}">`)
      .join('');
  }

  let cloudSaveTimer = null;
  let cloudSaving = false;
  let cloudSavePending = false;
  let suppressCloudSave = false;

  // บันทึกขึ้นฐานข้อมูลเมื่อครูกดปุ่มเท่านั้น — ที่นี่แค่แจ้งว่ามีการแก้ไขที่ยังไม่ส่งขึ้น
  let cloudDirty = false;
  function scheduleCloudSave() {
    if (suppressCloudSave || !currentCourse) return;
    cloudDirty = true;
    setCloudStatus('● มีการแก้ไขที่ยังไม่บันทึกขึ้นฐานข้อมูล — กด "☁ บันทึกขึ้นฐานข้อมูล" เมื่อทำเสร็จ', 'amber');
  }

  window.addEventListener('beforeunload', e => {
    if (cloudDirty) { e.preventDefault(); e.returnValue = ''; }
  });

  async function doCloudSave(manual) {
    clearTimeout(cloudSaveTimer);
    cloudSaveTimer = null;
    if (!currentCourse || !currentDraft) return;
    if (!WP29.cloud || !WP29.cloud.isAvailable()) {
      setCloudStatus('⚠ ไม่สามารถเชื่อมต่อ Firebase ได้ในขณะนี้', 'amber');
      return;
    }
    if (cloudSaving) { cloudSavePending = true; return; }
    cloudSaving = true;
    if (els.saveCloudBtn && manual) {
      els.saveCloudBtn.disabled = true;
      els.saveCloudBtn.textContent = 'กำลังบันทึก...';
    }
    setCloudStatus('☁ กำลังบันทึกขึ้นฐานข้อมูล...', 'blue');
    try {
      const res = await WP29.cloud.saveBlueprint(currentDraft, currentCourse);
      if (res.ok) {
        currentDraft.updated_at = res.updated_at;
        cloudDirty = false;
        suppressCloudSave = true;
        try { saveDraft(); } finally { suppressCloudSave = false; }
        const t = formatThaiTime(res.updated_at);
        setCloudStatus(`☁ บันทึกขึ้นฐานข้อมูลแล้ว${t ? ` (${t})` : ''}`, 'emerald');
      } else if (res.code === 'permission-denied') {
        setCloudStatus('⚠ ยังไม่ได้เปิดสิทธิ์ collection test_blueprints ใน Firestore Rules', 'rose');
        if (manual) alert('บันทึกไม่สำเร็จ: กรุณา Publish กฎ collection test_blueprints ใน Firebase Console (firestore.rules) ก่อนครับ');
      } else {
        setCloudStatus(`⚠ บันทึกไม่สำเร็จ: ${res.error}`, 'rose');
        if (manual) alert(`บันทึกขึ้นฐานข้อมูลไม่สำเร็จ: ${res.error}`);
      }
    } finally {
      cloudSaving = false;
      if (els.saveCloudBtn) {
        els.saveCloudBtn.disabled = false;
        els.saveCloudBtn.textContent = '☁ บันทึกขึ้นฐานข้อมูล';
      }
      if (cloudSavePending) { cloudSavePending = false; doCloudSave(manual); }
    }
  }


  function saveDraft() {
    if (!currentDraft || !currentDraft.course_code) return;
    scheduleCloudSave();
    currentDraft.updated_at = new Date().toISOString();
    const ok = safeSetItem(
      storageKey(currentDraft.course_code, currentDraft.exam_type),
      JSON.stringify(currentDraft)
    );
    safeSetItem(
      LAST_KEY,
      JSON.stringify({
        course_code: currentDraft.course_code,
        exam_type: currentDraft.exam_type,
      })
    );
    els.saveStatusBadge.textContent = ok
      ? `บันทึกอัตโนมัติ ${new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
      : 'โหมดไม่บันทึกถาวร (localStorage ปิดอยู่)';
  }

  function buildStructureRows(course, examType) {
    if (!course) return [WP29.createEmptyRow()];
    const units = WP29.unitsInRange(course, examType);
    if (units.length === 0) return [WP29.createEmptyRow()];

    const newRows = [];
    for (const u of units) {
      const resolved = WP29.resolveUnitIndicators(course, u);
      if (resolved.indicators.length > 0) {
        for (const ind of resolved.indicators) {
          newRows.push(WP29.createEmptyRow({
            unit_no: u.unit_no,
            unit_name: u.unit_name,
            indicator: ind,
            bloom: 2,
          }));
        }
      } else {
        newRows.push(WP29.createEmptyRow({
          unit_no: u.unit_no,
          unit_name: u.unit_name,
          indicator: '',
          bloom: 2,
        }));
      }
    }
    return newRows.length > 0 ? newRows : [WP29.createEmptyRow()];
  }

  function loadDraft(course, examType) {
    if (!course) return WP29.createDefaultDraft(null, examType);
    const raw = safeGetItem(storageKey(course.course_code, examType));
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && Array.isArray(parsed.rows)) {
          return normalizeDraftShape(parsed, course, examType);
        }
      } catch (_) {
        // Fallback to default
      }
    }
    const fresh = WP29.createDefaultDraft(course, examType);
    const targetTotal = WP29.getCourseExamTotal(course, examType);
    const presets = targetTotal ? WP29.suggestRatioPresets(targetTotal) : [];
    if (presets.length > 0) {
      fresh.objective = { ...presets[0].objective };
      fresh.subjective = { count: presets[0].subjective.count, points: [...presets[0].subjective.points] };
    }
    fresh.rows = buildStructureRows(course, examType);
    return fresh;
  }

  function normalizeDraftShape(rawIn, course, examType) {
    // กันกรณีเบราว์เซอร์ยังแคช model.js รุ่นเก่า (ไม่มีฟังก์ชันนี้)
    const raw = (typeof WP29.migrateSubjNumbering === 'function' ? WP29.migrateSubjNumbering(rawIn) : rawIn) || {};
    const base = WP29.createDefaultDraft(course, examType || raw.exam_type || 'MID');
    const subjCount = Math.max(0, Math.floor(Number(raw.subjective?.count ?? base.subjective.count) || 0));
    const rawPts = Array.isArray(raw.subjective?.points) ? raw.subjective.points : [];
    const points = [];
    for (let i = 0; i < subjCount; i++) {
      const val = Number(rawPts[i]);
      points.push(Number.isFinite(val) && val > 0 ? val : 3);
    }

    return {
      ...base,
      ...raw,
      v: 2,
      course_code: course ? course.course_code : (raw.course_code || ''),
      exam_type: String(examType || raw.exam_type || 'MID').toUpperCase() === 'FINAL' ? 'FINAL' : 'MID',
      learning_area: raw.learning_area ?? base.learning_area,
      objective: {
        count: Math.max(0, Math.floor(Number(raw.objective?.count ?? base.objective.count) || 0)),
        points_each: Number(raw.objective?.points_each ?? base.objective.points_each) || 0,
      },
      subjective: {
        count: subjCount,
        points,
      },
      rows: Array.isArray(raw.rows) && raw.rows.length > 0
        ? raw.rows.map(r => WP29.createEmptyRow(r))
        : [WP29.createEmptyRow()],
    };
  }

  function renderCourseDropdown(query) {
    const results = WP29.filterCourses(COURSES, {
      query,
      learningArea: els.filterAreaSelect.value,
      teacherName: els.filterTeacherSelect.value,
      onlyTerm2: true,
    });
    if (results.length === 0) {
      els.courseDropdown.innerHTML = '<div class="px-3.5 py-3 text-xs text-slate-500">ไม่พบรายวิชาที่ตรงกับตัวกรองในภาคเรียนที่ 2</div>';
      els.courseDropdown.classList.remove('hidden');
      return;
    }
    const maxItems = 60;
    els.courseDropdown.innerHTML = results
      .slice(0, maxItems)
      .map(c => {
        const hasUnitInd = WP29.courseHasUnitIndicators(c);
        const teachers = WP29.validCourseTeachers(c);
        const teacherLabel = teachers.length > 0 ? ` · ครู: ${teachers.join(', ')}` : '';
        return `
          <button type="button" data-code="${escapeHtml(c.course_code)}"
            class="w-full text-left px-3.5 py-2.5 hover:bg-blue-50 transition-colors flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="text-sm font-bold text-slate-900 truncate">
                ${escapeHtml(c.course_code)} — ${escapeHtml(c.course_name)}
              </div>
              <div class="text-xs text-slate-500 truncate">
                ${escapeHtml(c.learning_area || '')} · ${escapeHtml(c.grade_level || '')} · กลางภาค ${c.mid_exam ?? '-'} / ปลายภาค ${c.fin_exam ?? '-'}${escapeHtml(teacherLabel)}
              </div>
            </div>
            <span class="shrink-0 text-[11px] px-2 py-0.5 rounded-full ${hasUnitInd ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}">
              ${hasUnitInd ? 'ผูกหน่วยแล้ว' : 'รวมทั้งวิชา'}
            </span>
          </button>`;
      })
      .join('');
    els.courseDropdown.classList.remove('hidden');
  }

  function parseTeacherList(str) {
    return String(str || '')
      .split(/[,،/\n]+/)
      .map(s => s.trim())
      .filter(Boolean);
  }

  function defaultTeachersForCourse(course, preferredTeacher) {
    const courseTeachers = course ? WP29.validCourseTeachers(course) : [];
    if (courseTeachers.length > 0) {
      return courseTeachers.join(', ');
    }
    const confirmedBy = course && !WP29.isPlaceholderTeacher(course.confirmed_by)
      ? String(course.confirmed_by).trim()
      : '';
    if (confirmedBy) return confirmedBy;
    return String(preferredTeacher || '').trim();
  }

  function selectCourse(course, examTypeOverride, teacherOverride) {
    cloudDirty = false;
    currentCourse = course;
    const examType = examTypeOverride || (currentDraft ? currentDraft.exam_type : 'MID');
    currentDraft = loadDraft(course, examType);
    teacherManuallyEdited = Boolean(currentDraft.teacher_custom);

    // Default to ALL teachers of the selected course; also upgrade legacy single-teacher
    // auto-filled drafts (unless user explicitly customized teacher_name)
    const preferredTeacher = teacherOverride || els.filterTeacherSelect.value;
    const courseTeachers = course ? WP29.validCourseTeachers(course) : [];
    const currentNames = parseTeacherList(currentDraft.teacher_name);
    const isLegacySingleAuto =
      !currentDraft.teacher_custom &&
      courseTeachers.length > 1 &&
      currentNames.length === 1 &&
      courseTeachers.includes(currentNames[0]);

    if (!String(currentDraft.teacher_name || '').trim() || isLegacySingleAuto) {
      currentDraft.teacher_name = defaultTeachersForCourse(course, preferredTeacher);
    }

    if (course) {
      els.courseSearchInput.value = `${course.course_code} ${course.course_name}`;
      els.clearCourseSearchBtn.classList.remove('hidden');
      if (els.filterCourseSelect.querySelector(`option[value="${CSS.escape(course.course_code)}"]`)) {
        els.filterCourseSelect.value = course.course_code;
      }
    }
    els.courseDropdown.classList.add('hidden');
    populateTeacherSuggestions(course);
    updateAssessmentPlanLinks();
    renderAll();
    suppressCloudSave = true;
    try { saveDraft(); } finally { suppressCloudSave = false; }
    syncFromCloud(course, examType);
    refreshCourseFromLivePlan(course);
  }

  let cloudLoadSeq = 0;

  function setCloudStatus(text, tone = 'slate') {
    if (!els.cloudStatusBadge) return;
    const toneClasses = {
      slate: 'bg-slate-100 text-slate-600',
      blue: 'bg-blue-50 text-blue-700 border border-blue-200',
      emerald: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
      amber: 'bg-amber-50 text-amber-800 border border-amber-200',
      rose: 'bg-rose-50 text-rose-800 border border-rose-200',
    };
    els.cloudStatusBadge.className = `text-xs px-2.5 py-1 rounded-full font-medium ${toneClasses[tone] || toneClasses.slate}`;
    els.cloudStatusBadge.textContent = text;
  }

  function formatThaiTime(isoStr) {
    try {
      const d = new Date(isoStr);
      if (Number.isNaN(d.getTime())) return '';
      return d.toLocaleString('th-TH', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    } catch (_) {
      return '';
    }
  }

  function draftHasAssignedItems(draft) {
    return Array.isArray(draft?.rows) && draft.rows.some(r => String(r?.obj_items || '').trim() || String(r?.subj_items || '').trim());
  }

  async function syncFromCloud(course, examType) {
    if (!course || !WP29.cloud || !WP29.cloud.isAvailable()) {
      setCloudStatus('☁ โหมดออฟไลน์ (บันทึกในเครื่อง)', 'slate');
      return;
    }
    const seq = ++cloudLoadSeq;
    setCloudStatus('☁ กำลังตรวจข้อมูลใน test_blueprints...', 'blue');
    const res = await WP29.cloud.loadBlueprint(
      course.course_code,
      examType,
      currentDraft?.term || WP29.DEFAULT_TERM,
      currentDraft?.year || WP29.DEFAULT_YEAR
    );
    if (seq !== cloudLoadSeq) return;
    if (!currentCourse || currentCourse.course_code !== course.course_code || currentDraft.exam_type !== examType) return;

    if (!res.ok) {
      if (res.code === 'permission-denied') {
        setCloudStatus('⚠ ยังไม่ได้เปิดสิทธิ์ collection test_blueprints ใน Firestore Rules', 'amber');
      } else {
        setCloudStatus('☁ เชื่อมฐานข้อมูลไม่สำเร็จ (ใช้ข้อมูลในเครื่อง)', 'amber');
      }
      return;
    }

    if (!res.exists || !res.data) {
      setCloudStatus('☁ ยังไม่เคยบันทึกขึ้นฐานข้อมูล (test_blueprints)', 'slate');
      return;
    }

    const cloudData = res.data;
    const cloudTime = Date.parse(cloudData.updated_at || '') || 0;
    const localTime = Date.parse(currentDraft?.updated_at || '') || 0;
    const localEmpty = !draftHasAssignedItems(currentDraft);
    const timeLabel = formatThaiTime(cloudData.updated_at);

    if (localEmpty || cloudTime > localTime) {
      currentDraft = normalizeDraftShape(cloudData, course, examType);
      if (!String(currentDraft.teacher_name || '').trim()) {
        currentDraft.teacher_name = defaultTeachersForCourse(course, els.filterTeacherSelect.value);
      }
      renderAll();
      suppressCloudSave = true;
      try { saveDraft(); } finally { suppressCloudSave = false; }
      setCloudStatus(`☁ โหลดจากฐานข้อมูลแล้ว${timeLabel ? ` (${timeLabel})` : ''}`, 'emerald');
    } else {
      setCloudStatus(`☁ มีข้อมูลในฐานข้อมูล${timeLabel ? ` (${timeLabel})` : ''} · เครื่องนี้ใหม่กว่า`, 'blue');
      scheduleCloudSave();
    }
  }

  function renderCourseStructurePreview() {
    if (!currentCourse) return;
    const units = WP29.unitsInRange(currentCourse, currentDraft.exam_type);
    const allUnits = Array.isArray(currentCourse.units) ? currentCourse.units : [];
    const cutoff = currentCourse.midterm_cutoff;
    const examLabel = currentDraft.exam_type === 'FINAL' ? 'ปลายภาค' : 'กลางภาค';

    els.courseStructureMeta.textContent =
      `ทั้งหมด ${allUnits.length} หน่วย · ช่วง${examLabel}: ${units.length} หน่วย` +
      (cutoff ? ` (ตัดกลางภาคที่หน่วย ${cutoff})` : '');

    if (units.length === 0) {
      els.courseStructureUnits.innerHTML =
        '<div class="col-span-full text-slate-500">ไม่พบหน่วยการเรียนรู้ในช่วงสอบนี้</div>';
      return;
    }

    els.courseStructureUnits.innerHTML = units.map(u => {
      const resolved = WP29.resolveUnitIndicators(currentCourse, u);
      const labels = resolved.indicators.map(ind => WP29.indicatorShortLabel(ind)).join(', ');
      let indInfo = 'ยังไม่มีตัวชี้วัดผูกกับหน่วย';
      if (resolved.source === 'unit') {
        indInfo = `ตัวชี้วัดที่ผูก: ${labels}`;
      } else if (resolved.source === 'plan_nos') {
        indInfo = `ผูกจากแผนวัดผล: ${labels}`;
      } else if (resolved.source === 'suggested') {
        indInfo = `แนะนำตามหน่วย: ${labels}`;
      }
      return `
        <div class="rounded-lg border border-slate-200 bg-slate-50/70 p-2 space-y-0.5">
          <div class="font-bold text-slate-900 truncate">หน่วยที่ ${escapeHtml(u.unit_no)}: ${escapeHtml(u.unit_name || '-')}</div>
          <div class="text-[11px] text-slate-600">
            ${u.hours ?? '-'} ชม. · คะแนนเก็บ ${u.score_total ?? '-'} (K ${u.score_k ?? '-'} / P ${u.score_p ?? '-'} / A ${u.score_a ?? '-'})
          </div>
          <div class="text-[11px] font-medium ${resolved.source === 'unit' || resolved.source === 'plan_nos' ? 'text-emerald-700' : 'text-blue-700'} truncate" title="${escapeHtml(indInfo)}">
            ${escapeHtml(indInfo)}
          </div>
        </div>`;
    }).join('');
  }

  function renderHeaderAndCourseMeta() {
    const isFinal = currentDraft.exam_type === 'FINAL';
    const midTotal = currentCourse ? WP29.getCourseExamTotal(currentCourse, 'MID') : null;
    const finTotal = currentCourse ? WP29.getCourseExamTotal(currentCourse, 'FINAL') : null;
    const fmtNum = WP29.formatNumber;

    const midBtnScore = midTotal != null ? ` (${fmtNum(midTotal)})` : '';
    const finBtnScore = finTotal != null ? ` (${fmtNum(finTotal)})` : '';
    els.examMidBtn.textContent = `${isFinal ? '☐' : '☑'} กลางภาค${midBtnScore}`;
    els.examFinalBtn.textContent = `${isFinal ? '☑' : '☐'} ปลายภาค${finBtnScore}`;
    els.examMidBtn.className = `py-1.5 px-2 rounded-lg text-sm font-semibold transition-colors ${
      !isFinal ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'
    }`;
    els.examFinalBtn.className = `py-1.5 px-2 rounded-lg text-sm font-semibold transition-colors ${
      isFinal ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'
    }`;

    els.teacherNameInput.value = currentDraft.teacher_name || '';
    els.learningAreaInput.value = currentDraft.learning_area || '';
    els.termInput.value = currentDraft.term || WP29.DEFAULT_TERM;
    els.yearInput.value = currentDraft.year || WP29.DEFAULT_YEAR;
    els.standardTextInput.value = currentDraft.standard_text || '';
    els.indicatorTextInput.value = currentDraft.indicator_text || '';

    if (currentCourse) {
      els.selectedCourseBox.classList.remove('hidden');
      els.noCourseNotice.classList.add('hidden');
      els.metaCourseTitle.textContent = `${currentCourse.course_code} ${currentCourse.course_name}`;
      const examDur = isFinal ? currentCourse.fin_exam_duration : currentCourse.mid_exam_duration;
      const midText = midTotal != null ? `${fmtNum(midTotal)} คะแนน` : 'ไม่ระบุ';
      const finText = finTotal != null ? `${fmtNum(finTotal)} คะแนน` : 'ไม่ระบุ';
      els.metaGradeScore.textContent =
        `${currentCourse.grade_level || '-'} · กลางภาค ${midText} / ปลายภาค ${finText}` +
        (examDur ? ` · เวลาสอบ ${examDur} นาที` : '');

      // Plan status, classrooms & term scores from Firebase / assessment-plan
      const extraBadges = [];
      if (midTotal != null) {
        const midDurText = currentCourse.mid_exam_duration ? ` (${currentCourse.mid_exam_duration} นาที)` : '';
        extraBadges.push(
          `<span class="px-2.5 py-0.5 rounded-full font-bold ${
            !isFinal ? 'bg-blue-700 text-white' : 'bg-white border border-blue-200 text-blue-900'
          }">สอบกลางภาค: ${fmtNum(midTotal)} คะแนน${escapeHtml(midDurText)}</span>`
        );
      }
      if (finTotal != null) {
        const finDurText = currentCourse.fin_exam_duration ? ` (${currentCourse.fin_exam_duration} นาที)` : '';
        extraBadges.push(
          `<span class="px-2.5 py-0.5 rounded-full font-bold ${
            isFinal ? 'bg-blue-700 text-white' : 'bg-white border border-blue-200 text-blue-900'
          }">สอบปลายภาค: ${fmtNum(finTotal)} คะแนน${escapeHtml(finDurText)}</span>`
        );
      }
      if (currentCourse.confirmed_status) {
        const isConfirmed = currentCourse.confirmed_status === 'ยืนยัน';
        extraBadges.push(
          `<span class="px-2 py-0.5 rounded-full font-semibold ${
            isConfirmed ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
          }">แผนวัดผล: ${isConfirmed ? '✓ ยืนยันแล้ว' : escapeHtml(currentCourse.confirmed_status)}${
            currentCourse.confirmed_by ? ` (${escapeHtml(currentCourse.confirmed_by)})` : ''
          }</span>`
        );
      }
      if (currentCourse.classrooms) {
        extraBadges.push(
          `<span class="px-2 py-0.5 rounded-full bg-white border border-blue-200 text-slate-700 font-medium">ห้องสอน: ${escapeHtml(currentCourse.classrooms)}</span>`
        );
      }
      if (currentCourse.pre_sum != null && currentCourse.post_sum != null && currentCourse.grand_total != null) {
        extraBadges.push(
          `<span class="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">คะแนนเก็บ: ก่อนกลางภาค ${currentCourse.pre_sum} + หลังกลางภาค ${currentCourse.post_sum} (รวมทั้งเทอม ${currentCourse.grand_total})</span>`
        );
      }
      if (extraBadges.length > 0) {
        els.metaPlanExtra.innerHTML = extraBadges.join('');
        els.metaPlanExtra.classList.remove('hidden');
      } else {
        els.metaPlanExtra.innerHTML = '';
        els.metaPlanExtra.classList.add('hidden');
      }

      const courseTeachers = WP29.validCourseTeachers(currentCourse);
      if (courseTeachers.length > 0) {
        els.courseTeachersBar.classList.remove('hidden');
        const selectedSet = new Set(parseTeacherList(currentDraft.teacher_name));
        const allSelected = courseTeachers.every(t => selectedSet.has(t));
        const allBtn = courseTeachers.length > 1
          ? `<button type="button" data-pick-all-teachers="1"
              class="px-2.5 py-0.5 rounded-full border text-xs font-semibold transition-colors ${
                allSelected
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
              }">เลือกทุกคน (${courseTeachers.length} คน)</button>`
          : '';
        els.courseTeacherChips.innerHTML = allBtn + courseTeachers.map(t => {
          const active = selectedSet.has(t);
          return `<button type="button" data-pick-teacher="${escapeHtml(t)}"
            class="px-2.5 py-0.5 rounded-full border text-xs font-medium transition-colors ${
              active
                ? 'bg-blue-700 text-white border-blue-700'
                : 'bg-white text-slate-700 border-blue-200 hover:bg-blue-100'
            }">${escapeHtml(t)}</button>`;
        }).join('');
      } else {
        els.courseTeachersBar.classList.add('hidden');
        els.courseTeacherChips.innerHTML = '';
      }

      const units = WP29.unitsInRange(currentCourse, currentDraft.exam_type);
      els.cutoffWarningBanner.classList.toggle('hidden', !units.missingCutoff);
      renderCourseStructurePreview();
    } else {
      els.selectedCourseBox.classList.add('hidden');
      els.noCourseNotice.classList.remove('hidden');
    }
    updateAssessmentPlanLinks();
  }

  function renderTestFormatInputs() {
    els.objCountInput.value = currentDraft.objective.count;
    els.objEachInput.value = currentDraft.objective.points_each;
    els.subjCountInput.value = currentDraft.subjective.count;
    renderSubjPointsInputs();
    updateSummaries();
  }

  function renderSubjPointsInputs() {
    const objCount = Math.max(0, Math.floor(Number(currentDraft.objective.count) || 0));
    const subjCount = Math.max(0, Math.floor(Number(currentDraft.subjective.count) || 0));
    if (subjCount === 0) {
      els.subjPointsContainer.innerHTML = '<span class="text-xs text-slate-400 py-1.5">ไม่มีข้ออัตนัย</span>';
      return;
    }
    const pts = currentDraft.subjective.points;
    els.subjPointsContainer.innerHTML = Array.from({ length: subjCount }, (_, i) => {
      const qNum = i + 1;
      const val = pts[i] != null ? pts[i] : '';
      return `
        <label class="inline-flex items-center gap-1 bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs">
          <span class="text-slate-500 font-semibold">ข้อ ${qNum}:</span>
          <input type="number" min="0.25" step="0.25" data-subj-idx="${i}" value="${escapeHtml(val)}"
            class="w-14 text-center font-semibold text-slate-800 focus:outline-none">
        </label>`;
    }).join('');
  }

  function updateSummaries() {
    const s = WP29.calcDraftSummary(currentDraft);
    const fmt = WP29.formatNumber;

    els.objSummaryBadge.textContent = `${fmt(s.objTotal)} คะแนน (${fmt(s.objPct)}%)`;
    els.subjSummaryBadge.textContent = `${fmt(s.subjTotal)} คะแนน (${fmt(s.subjPct)}%)`;

    const courseTotal = WP29.getCourseExamTotal(currentCourse, currentDraft.exam_type);
    const totalMatch = courseTotal == null || Math.abs(s.grandTotal - courseTotal) <= 1e-6;
    const ratioMatch = s.totalItems > 0 && s.objCount > s.subjCount;

    const totalChip = courseTotal != null
      ? `<span class="px-2.5 py-1 rounded-full text-xs font-bold ${totalMatch ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}">
           รวม ${fmt(s.grandTotal)} / ${fmt(courseTotal)} คะแนน ${totalMatch ? '✓' : '✗'}
         </span>`
      : `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-200 text-slate-700">
           รวม ${fmt(s.grandTotal)} คะแนน
         </span>`;

    const ratioChip = `<span class="px-2.5 py-1 rounded-full text-xs font-bold ${ratioMatch ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">
      ${ratioMatch
        ? `ปรนัย ${s.objCount} ข้อ > อัตนัย ${s.subjCount} ข้อ (${fmt(s.objPct)} : ${fmt(s.subjPct)}) ✓`
        : `ปรนัย ${s.objCount} ข้อ ≤ อัตนัย ${s.subjCount} ข้อ (ปรนัยต้องมากกว่าอัตนัย)`}
    </span>`;

    els.liveSummaryBar.innerHTML = `
      <div class="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
        <span><strong>รวมข้อสอบ:</strong> ${s.totalItems} ข้อ (ปรนัย ${s.objCount} + อัตนัย ${s.subjCount})</span>
        <span><strong>คะแนนรวม:</strong> ${fmt(s.grandTotal)} คะแนน</span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        ${totalChip}
        ${ratioChip}
      </div>
    `;

    // Missing items bar
    const missingParts = [];
    if (s.missingObj.length > 0) missingParts.push(`ปรนัย ${WP29.formatItemRange(s.missingObj)}`);
    if (s.missingSubj.length > 0) missingParts.push(`อัตนัย ${WP29.formatItemRange(s.missingSubj)}`);
    if (missingParts.length > 0) {
      els.missingItemsBar.className = 'rounded-xl px-3.5 py-2 text-xs sm:text-sm font-medium border bg-amber-50 border-amber-200 text-amber-900';
      els.missingItemsBar.textContent = `ยังไม่ได้ใส่: ${missingParts.join(' · ')}`;
    } else if (s.totalItems > 0) {
      els.missingItemsBar.className = 'rounded-xl px-3.5 py-2 text-xs sm:text-sm font-medium border bg-emerald-50 border-emerald-200 text-emerald-800';
      els.missingItemsBar.textContent = '✓ ใส่เลขข้อสอบครบทุกข้อแล้ว';
    } else {
      els.missingItemsBar.className = 'rounded-xl px-3.5 py-2 text-xs sm:text-sm font-medium border bg-slate-50 border-slate-200 text-slate-600';
      els.missingItemsBar.textContent = 'กำหนดจำนวนข้อปรนัย/อัตนัยด้านบน แล้วกรอกเลขข้อในตาราง';
    }

    // Table footer totals
    let assignedCount = 0;
    let assignedScore = 0;
    for (const row of currentDraft.rows) {
      const m = WP29.calcRowMetrics(row, currentDraft);
      assignedCount += m.totalCount;
      assignedScore += m.totalScore;
    }
    els.tableFooterTotals.innerHTML = `
      <span>รวมในตาราง: ${assignedCount} ข้อ</span>
      <span>รวมคะแนนในตาราง: ${fmt(assignedScore)} คะแนน</span>
    `;
    renderBloomSummary();
  }

  // สรุปร้อยละระดับ Bloom 6 ระดับ (กราฟแท่ง) — เกณฑ์: ความจำไม่บังคับแต่ ≤ RULES.rememberMaxPct, ต้องมีระดับใน RULES.requiredLevels
  function renderBloomSummary() {
    let box = document.getElementById('bloomSummaryBox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'bloomSummaryBox';
      box.className = 'rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2 text-sm';
      els.tableFooterTotals.insertAdjacentElement('afterend', box);
    }
    const rules = WP29.BLOOM_RULES || { rememberMaxPct: 30, requiredLevels: [2, 3] };
    const bs = WP29.calcBloomSummary(currentDraft);
    const bars = bs.levels.map(lv => {
      const required = rules.requiredLevels.includes(lv.level);
      const bad = (lv.level === 1 && lv.pct > rules.rememberMaxPct) || (required && lv.count === 0 && bs.base > 0);
      const color = bad ? 'bg-red-500' : lv.level <= 3 ? 'bg-blue-500' : 'bg-indigo-500';
      const width = Math.min(100, Math.max(0, lv.pct));
      const note = lv.level === 1 ? ` <span class="text-xs text-slate-500">(ไม่บังคับ · ถ้ามีไม่เกิน ${rules.rememberMaxPct}%)</span>` : (required ? ' <span class="text-xs text-slate-500">(ต้องมี)</span>' : '');
      return `
        <div class="space-y-1">
          <div class="flex items-baseline justify-between gap-2">
            <div class="${bad ? 'text-red-700 font-semibold' : 'text-slate-700'}">${lv.level}) ${escapeHtml(lv.name)}${note}</div>
            <div class="shrink-0 tabular-nums ${bad ? 'text-red-700 font-semibold' : 'text-slate-800'}">${lv.count} ข้อ · ${WP29.formatNumber(lv.pct)}%</div>
          </div>
          <div class="h-2.5 rounded-full bg-slate-200 overflow-hidden"><div class="h-2.5 ${color}" style="width:${width}%"></div></div>
        </div>`;
    }).join('');
    box.innerHTML = `
      <div class="font-bold text-slate-800">สรุประดับการวัด (Bloom) จากข้อสอบทั้งฉบับ ${bs.base} ข้อ</div>
      <div class="text-xs text-slate-500">เกณฑ์: ต้องมีความเข้าใจและประยุกต์ใช้ · ความจำออกหรือไม่ออกก็ได้ ถ้าออกไม่เกินร้อยละ ${rules.rememberMaxPct} · เน้นระดับสูง</div>${bs.base > 0 && bs.levels[0].count === 0 ? '<div class="text-xs rounded-lg bg-amber-50 border border-amber-200 text-amber-800 px-2.5 py-1.5">ไม่มีข้อสอบระดับความรู้-ความจำ — ไม่ต้องแก้ ถ้าตั้งใจเน้นระดับสูง</div>' : ''}
      ${bars}`;
  }

  function formatIndicatorOptionLabel(indText, idx) {
    const parsed = WP29.parseIndicator(indText);
    const prefix = parsed.code
      ? `${parsed.code}${parsed.type ? ` (${parsed.type})` : ''}`
      : WP29.indicatorShortLabel(indText, idx + 1);
    const body = parsed.text || indText;
    const full = parsed.code ? `${prefix}: ${body}` : `${prefix} — ${body}`;
    return full.length > 110 ? full.slice(0, 107) + '...' : full;
  }

  // หน่วยจากโครงสร้างรายวิชา + หน่วยที่ครูเพิ่มเองในแถวต่าง ๆ ของฉบับนี้
  function allUnitOptions(units) {
    const out = units.map(u => ({ unit_no: u.unit_no, unit_name: u.unit_name }));
    for (const r of currentDraft.rows) {
      if (r.unit_no && !out.some(u => u.unit_no === r.unit_no)) {
        out.push({ unit_no: r.unit_no, unit_name: r.unit_name || `หน่วยที่ ${r.unit_no}`, custom: true });
      }
    }
    return out;
  }

  function promptNewUnit(units) {
    const existing = allUnitOptions(units);
    const nums = existing.map(u => parseInt(u.unit_no, 10)).filter(n => !Number.isNaN(n));
    const suggest = String(nums.length ? Math.max(...nums) + 1 : 1);
    const noRaw = window.prompt('หน่วยการเรียนรู้ที่ (ตัวเลขหรือข้อความสั้น ๆ):', suggest);
    if (noRaw === null) return null;
    const unitNo = String(noRaw).trim();
    if (!unitNo) return null;
    const found = existing.find(u => u.unit_no === unitNo);
    if (found) return found;
    const nameRaw = window.prompt(`ชื่อหน่วยการเรียนรู้ที่ ${unitNo}:`, '');
    if (nameRaw === null) return null;
    return { unit_no: unitNo, unit_name: String(nameRaw).trim() };
  }

  function renderRows() {
    const units = currentCourse ? WP29.unitsInRange(currentCourse, currentDraft.exam_type) : [];
    const totalRows = currentDraft.rows.length;

    let unitNameMismatch = 0;
    els.rowsContainer.innerHTML = currentDraft.rows.map((row, idx) => {
      const matchedUnit = units.find(u => u.unit_no === row.unit_no) || null;
      const unitOptions = allUnitOptions(units);

      // ชื่อหน่วยที่จะพิมพ์ลง Word คือ row.unit_name — ให้ช่องเลือกแสดงชื่อนั้นจริง ๆ
      // ถ้าไม่ตรงกับแผน (เช่น ร่างทำไว้ก่อนแผนเปลี่ยน) ให้ครูเลือก "ใช้ชื่อตามแผน" ได้
      const planName = matchedUnit ? String(matchedUnit.unit_name || '').trim() : '';
      if (matchedUnit && planName && !String(row.unit_name || '').trim()) row.unit_name = planName;
      const rowName = String(row.unit_name || '').trim();
      const nameDiffers = Boolean(matchedUnit && planName && rowName !== planName);
      if (nameDiffers) unitNameMismatch++;

      const unitSelectHtml = `
        <option value="">-- เลือกหน่วย --</option>
        ${unitOptions.map(u => {
          const isRowUnit = u.unit_no === row.unit_no;
          const selected = isRowUnit ? 'selected' : '';
          const label = isRowUnit && nameDiffers ? rowName : u.unit_name;
          return `<option value="${escapeHtml(u.unit_no)}" ${selected}>หน่วยที่ ${escapeHtml(u.unit_no)}: ${escapeHtml(label)}${u.custom ? ' (เพิ่มเอง)' : ''}</option>`;
        }).join('')}
        ${nameDiffers ? `<option value="${escapeHtml(row.unit_no)}${UNIT_PLAN_SUFFIX}">↺ ใช้ชื่อตามแผน: หน่วยที่ ${escapeHtml(row.unit_no)}: ${escapeHtml(planName)}</option>` : ''}
        <option value="__NEW_UNIT__">+ เพิ่มหน่วยเอง...</option>
      `;

      const indicators = currentCourse ? WP29.indicatorsForUnit(currentCourse, matchedUnit) : [];
      const cleanedRowInd = WP29.cleanIndicatorText(row.indicator);
      const inList = cleanedRowInd && indicators.includes(cleanedRowInd);
      const isCustom = row.indicator_custom || (cleanedRowInd && !inList);

      const indSelectHtml = `
        <option value="">-- เลือกตัวชี้วัด/ผลการเรียนรู้ --</option>
        ${indicators.map((ind, i) => {
          const selected = !isCustom && ind === cleanedRowInd ? 'selected' : '';
          return `<option value="${escapeHtml(ind)}" ${selected}>${escapeHtml(formatIndicatorOptionLabel(ind, i))}</option>`;
        }).join('')}
        <option value="__CUSTOM__" ${isCustom ? 'selected' : ''}>✎ พิมพ์เอง...</option>
      `;

      const bloomOptionsHtml = Object.entries(WP29.BLOOM_LEVELS).map(([lvl, name]) => {
        const selected = Number(row.bloom) === Number(lvl) ? 'selected' : '';
        return `<option value="${lvl}" ${selected}>ระดับ ${lvl}: ${escapeHtml(name)}</option>`;
      }).join('');

      const metrics = WP29.calcRowMetrics(row, currentDraft);

      return `
        <div data-row-index="${idx}" class="border border-slate-200 rounded-xl p-3 bg-slate-50/50 grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-start">
          <div class="lg:col-span-2">
            <label class="block lg:hidden text-[11px] font-semibold text-slate-500 mb-0.5">แถวที่ ${idx + 1} · หน่วยการเรียนรู้</label>
            <select data-field="unit" class="w-full px-2.5 py-1.5 bg-white border ${nameDiffers ? 'border-amber-400' : 'border-slate-300'} rounded-lg text-xs sm:text-sm">
              ${unitSelectHtml}
            </select>
            ${nameDiffers ? `<div class="text-[11px] text-amber-700 mt-0.5">ชื่อหน่วยไม่ตรงกับแผน (แผน: ${escapeHtml(planName)})</div>` : ''}
          </div>

          <div class="lg:col-span-3 space-y-1.5">
            <label class="block lg:hidden text-[11px] font-semibold text-slate-500">ตัวชี้วัด / ผลการเรียนรู้</label>
            <select data-field="indicator_select" class="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs sm:text-sm">
              ${indSelectHtml}
            </select>
            <input type="text" data-field="indicator_custom_text" value="${escapeHtml(row.indicator || '')}"
              placeholder="พิมพ์ตัวชี้วัดหรือผลการเรียนรู้..."
              class="${isCustom ? '' : 'hidden'} w-full px-2.5 py-1.5 bg-white border border-blue-300 rounded-lg text-xs sm:text-sm">
          </div>

          <div class="lg:col-span-2">
            <label class="block lg:hidden text-[11px] font-semibold text-slate-500 mb-0.5">ระดับ Bloom</label>
            <select data-field="bloom" class="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs sm:text-sm">
              ${bloomOptionsHtml}
            </select>
          </div>

          <div class="grid grid-cols-2 lg:contents gap-2">
            <div class="lg:col-span-2">
              <label class="block lg:hidden text-[11px] font-semibold text-slate-500 mb-0.5">ปรนัย (ข้อที่)</label>
              <input type="text" data-field="obj_items" value="${escapeHtml(row.obj_items || '')}"
                placeholder="เช่น 1-5, 8"
                class="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs sm:text-sm">
            </div>
            <div class="lg:col-span-1">
              <label class="block lg:hidden text-[11px] font-semibold text-slate-500 mb-0.5">อัตนัย (ข้อที่)</label>
              <input type="text" data-field="subj_items" value="${escapeHtml(row.subj_items || '')}"
                placeholder="เช่น 21"
                class="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs sm:text-sm">
            </div>
          </div>

          <div class="lg:col-span-2 flex items-center justify-between lg:justify-end gap-2 pt-1 lg:pt-0">
            <div data-field="row_metrics" class="text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg px-2.5 py-1">
              ${metrics.totalCount} ข้อ · ${WP29.formatNumber(metrics.totalScore)} คะแนน
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <button type="button" data-action="up" ${idx === 0 ? 'disabled' : ''} title="ย้ายขึ้น"
                class="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs hover:bg-slate-100 disabled:opacity-40">↑</button>
              <button type="button" data-action="down" ${idx === totalRows - 1 ? 'disabled' : ''} title="ย้ายลง"
                class="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs hover:bg-slate-100 disabled:opacity-40">↓</button>
              <button type="button" data-action="delete" title="ลบแถว"
                class="px-2 py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs hover:bg-rose-100">✕</button>
            </div>
          </div>
        </div>
      `;
    }).join('');
    renderUnitNameNotice(unitNameMismatch);
  }

  // แจ้งเหนือตารางเมื่อมีแถวที่ชื่อหน่วยไม่ตรงกับแผน พร้อมปุ่มเปลี่ยนทุกแถวในครั้งเดียว
  function renderUnitNameNotice(count) {
    let box = document.getElementById('unitNameNotice');
    if (!box) {
      box = document.createElement('div');
      box.id = 'unitNameNotice';
      els.rowsContainer.parentNode.insertBefore(box, els.rowsContainer);
      box.addEventListener('click', e => {
        if (e.target.closest('button[data-action="use-plan-unit-names"]')) usePlanUnitNamesForAllRows();
      });
    }
    if (!count) {
      box.className = 'hidden';
      box.innerHTML = '';
      return;
    }
    box.className = 'mb-3 p-3 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2';
    box.innerHTML = `<span><strong>${count} แถว</strong> ใช้ชื่อหน่วยไม่ตรงกับแผนวัดผล (ชื่อนี้จะพิมพ์ลงไฟล์ Word)</span>
      <button type="button" data-action="use-plan-unit-names" class="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-lg shrink-0">ใช้ชื่อหน่วยตามแผนทุกแถว</button>`;
  }

  function usePlanUnitNamesForAllRows() {
    if (!currentCourse || !currentDraft) return;
    const units = WP29.unitsInRange(currentCourse, currentDraft.exam_type);
    for (const row of currentDraft.rows) {
      const u = units.find(x => x.unit_no === row.unit_no);
      if (u && String(u.unit_name || '').trim()) row.unit_name = String(u.unit_name).trim();
    }
    renderRows();
    updateSummaries();
    saveDraft();
  }

  function updateSingleRowMetricsDom(rowEl, idx) {
    const metricsEl = rowEl.querySelector('[data-field="row_metrics"]');
    if (!metricsEl) return;
    const m = WP29.calcRowMetrics(currentDraft.rows[idx], currentDraft);
    metricsEl.textContent = `${m.totalCount} ข้อ · ${WP29.formatNumber(m.totalScore)} คะแนน`;
  }

  function renderValidation() {
    const issues = WP29.validate(currentDraft, currentCourse);
    const errors = issues.filter(i => i.level === 'error');
    const warns = issues.filter(i => i.level === 'warn');

    if (errors.length === 0 && warns.length === 0) {
      els.validatorBadge.className = 'text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800';
      els.validatorBadge.textContent = '✓ ผ่านทุกเกณฑ์';
      els.validatorList.innerHTML = '<div class="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">ข้อมูลครบถ้วน ถูกต้องตามเกณฑ์พร้อมดาวน์โหลด วผ.29</div>';
      return issues;
    }

    if (errors.length > 0) {
      els.validatorBadge.className = 'text-xs font-bold px-2.5 py-1 rounded-full bg-rose-100 text-rose-800';
      els.validatorBadge.textContent = `ต้องแก้ไข ${errors.length} จุด` + (warns.length ? ` · เตือน ${warns.length}` : '');
    } else {
      els.validatorBadge.className = 'text-xs font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800';
      els.validatorBadge.textContent = `คำเตือน ${warns.length} จุด`;
    }

    els.validatorList.innerHTML = issues.map(issue => {
      const isErr = issue.level === 'error';
      const clickable = issue.rowIndex != null;
      return `
        <button type="button" ${clickable ? `data-jump-row="${issue.rowIndex}"` : ''}
          class="w-full text-left rounded-xl px-3.5 py-2 text-xs sm:text-sm border flex items-start gap-2 transition-colors ${
            isErr
              ? 'bg-rose-50 border-rose-200 text-rose-900 hover:bg-rose-100/70'
              : 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100/70'
          } ${clickable ? 'cursor-pointer' : 'cursor-default'}">
          <span class="font-bold shrink-0">${isErr ? '✕' : '⚠'}</span>
          <span class="flex-1">${escapeHtml(issue.msg)}</span>
          ${clickable ? '<span class="text-xs underline shrink-0">ไปที่แถว</span>' : ''}
        </button>`;
    }).join('');

    return issues;
  }

  function scheduleValidation() {
    clearTimeout(validateTimer);
    validateTimer = setTimeout(() => {
      renderValidation();
    }, 300);
  }

  function renderAll() {
    renderHeaderAndCourseMeta();
    renderTestFormatInputs();
    renderRows();
    renderValidation();
  }

  // ---- Event Listeners ----

  els.filterAreaSelect.addEventListener('change', () => {
    populateTeacherDropdown(els.filterAreaSelect.value);
    updateFilteredCourseDropdown();
  });

  els.filterTeacherSelect.addEventListener('change', () => {
    const teacherName = els.filterTeacherSelect.value;
    if (teacherName) {
      const area = findTeacherArea(teacherName);
      if (area && !els.filterAreaSelect.value) {
        els.filterAreaSelect.value = area;
        populateTeacherDropdown(area);
        els.filterTeacherSelect.value = teacherName;
      }
      if (currentDraft && !currentCourse) {
        currentDraft.teacher_name = teacherName;
        els.teacherNameInput.value = teacherName;
        saveDraft();
      }
    }
    const matching = updateFilteredCourseDropdown();
    if (teacherName && matching.length === 1) {
      selectCourse(matching[0], null, teacherName);
    }
    updateAssessmentPlanLinks();
  });

  els.filterCourseSelect.addEventListener('change', () => {
    const code = els.filterCourseSelect.value;
    if (code && COURSES[code]) {
      selectCourse(COURSES[code]);
    }
  });

  els.resetFiltersBtn.addEventListener('click', () => {
    els.filterAreaSelect.value = '';
    populateTeacherDropdown('');
    els.filterTeacherSelect.value = '';
    els.courseSearchInput.value = '';
    els.clearCourseSearchBtn.classList.add('hidden');
    updateFilteredCourseDropdown();
  });

  els.courseTeacherChips.addEventListener('click', e => {
    const allBtn = e.target.closest('button[data-pick-all-teachers]');
    if (allBtn && currentCourse) {
      currentDraft.teacher_name = WP29.validCourseTeachers(currentCourse).join(', ');
      currentDraft.teacher_custom = false;
      renderHeaderAndCourseMeta();
      saveDraft();
      return;
    }
    const btn = e.target.closest('button[data-pick-teacher]');
    if (!btn) return;
    const clicked = btn.dataset.pickTeacher;
    const courseTeachers = currentCourse ? WP29.validCourseTeachers(currentCourse) : [];
    const currentList = parseTeacherList(currentDraft.teacher_name);
    let nextList;
    if (currentList.includes(clicked)) {
      nextList = currentList.filter(t => t !== clicked);
    } else {
      const merged = new Set([...currentList, clicked]);
      nextList = [
        ...courseTeachers.filter(t => merged.has(t)),
        ...Array.from(merged).filter(t => !courseTeachers.includes(t)),
      ];
    }
    currentDraft.teacher_name = nextList.join(', ');
    currentDraft.teacher_custom = true;
    renderHeaderAndCourseMeta();
    saveDraft();
  });

  els.populateFromStructureBtn.addEventListener('click', () => {
    if (!currentCourse) return;
    const hasContent = currentDraft.rows.some(
      r => r.obj_items || r.subj_items
    );
    if (hasContent && !window.confirm('ต้องการดึงหน่วยและตัวชี้วัดในช่วงสอบมาสร้างแถวใหม่ (เลขข้อที่กรอกไว้จะถูกล้าง) หรือไม่?')) {
      return;
    }
    currentDraft.rows = buildStructureRows(currentCourse, currentDraft.exam_type);
    renderRows();
    updateSummaries();
    saveDraft();
    renderValidation();
  });

  els.courseSearchInput.addEventListener('focus', () => {
    const val = currentCourse && els.courseSearchInput.value === `${currentCourse.course_code} ${currentCourse.course_name}`
      ? ''
      : els.courseSearchInput.value;
    renderCourseDropdown(val);
  });

  els.courseSearchInput.addEventListener('input', () => {
    const q = els.courseSearchInput.value;
    els.clearCourseSearchBtn.classList.toggle('hidden', !q);
    renderCourseDropdown(q);
  });

  els.clearCourseSearchBtn.addEventListener('click', () => {
    els.courseSearchInput.value = '';
    els.clearCourseSearchBtn.classList.add('hidden');
    renderCourseDropdown('');
    els.courseSearchInput.focus();
  });

  els.courseDropdown.addEventListener('click', e => {
    const btn = e.target.closest('button[data-code]');
    if (!btn) return;
    const course = COURSES[btn.dataset.code];
    if (course) selectCourse(course);
  });

  document.addEventListener('click', e => {
    if (!els.courseSearchInput.contains(e.target) && !els.courseDropdown.contains(e.target) && !els.clearCourseSearchBtn.contains(e.target)) {
      els.courseDropdown.classList.add('hidden');
    }
  });

  [els.examMidBtn, els.examFinalBtn].forEach(btn => {
    btn.addEventListener('click', () => {
      const nextExam = btn.dataset.exam;
      if (currentDraft.exam_type === nextExam) return;
      if (currentCourse) {
        selectCourse(currentCourse, nextExam);
      } else {
        currentDraft.exam_type = nextExam;
        renderAll();
      }
    });
  });

  els.teacherNameInput.addEventListener('input', () => {
    teacherManuallyEdited = true;
    currentDraft.teacher_custom = true;
    currentDraft.teacher_name = els.teacherNameInput.value;
    updateAssessmentPlanLinks();
    saveDraft();
  });
  els.learningAreaInput.addEventListener('input', () => {
    currentDraft.learning_area = els.learningAreaInput.value;
    saveDraft();
  });
  els.termInput.addEventListener('input', () => {
    currentDraft.term = els.termInput.value;
    saveDraft();
  });
  els.yearInput.addEventListener('input', () => {
    currentDraft.year = els.yearInput.value;
    saveDraft();
  });
  els.standardTextInput.addEventListener('input', () => {
    currentDraft.standard_text = els.standardTextInput.value;
    saveDraft();
  });
  els.indicatorTextInput.addEventListener('input', () => {
    currentDraft.indicator_text = els.indicatorTextInput.value;
    saveDraft();
  });

  els.objCountInput.addEventListener('input', () => {
    currentDraft.objective.count = Math.max(0, Math.floor(Number(els.objCountInput.value) || 0));
    renderSubjPointsInputs();
    updateSummaries();
    Array.from(els.rowsContainer.children).forEach((el, idx) => updateSingleRowMetricsDom(el, idx));
    saveDraft();
    scheduleValidation();
  });

  els.objEachInput.addEventListener('input', () => {
    currentDraft.objective.points_each = Number(els.objEachInput.value) || 0;
    updateSummaries();
    Array.from(els.rowsContainer.children).forEach((el, idx) => updateSingleRowMetricsDom(el, idx));
    saveDraft();
    scheduleValidation();
  });

  els.subjCountInput.addEventListener('input', () => {
    const newCount = Math.min(30, Math.max(0, Math.floor(Number(els.subjCountInput.value) || 0)));
    const oldPts = currentDraft.subjective.points || [];
    const nextPts = [];
    for (let i = 0; i < newCount; i++) {
      nextPts.push(i < oldPts.length ? oldPts[i] : 3);
    }
    currentDraft.subjective.count = newCount;
    currentDraft.subjective.points = nextPts;
    renderSubjPointsInputs();
    updateSummaries();
    Array.from(els.rowsContainer.children).forEach((el, idx) => updateSingleRowMetricsDom(el, idx));
    saveDraft();
    scheduleValidation();
  });

  els.subjPointsContainer.addEventListener('input', e => {
    const inp = e.target.closest('input[data-subj-idx]');
    if (!inp) return;
    const idx = Number(inp.dataset.subjIdx);
    currentDraft.subjective.points[idx] = Number(inp.value) || 0;
    updateSummaries();
    Array.from(els.rowsContainer.children).forEach((el, rIdx) => updateSingleRowMetricsDom(el, rIdx));
    saveDraft();
    scheduleValidation();
  });

  els.addRowBtn.addEventListener('click', () => {
    const last = currentDraft.rows[currentDraft.rows.length - 1];
    currentDraft.rows.push(WP29.createEmptyRow(last ? { unit_no: last.unit_no, unit_name: last.unit_name, bloom: last.bloom } : {}));
    renderRows();
    updateSummaries();
    saveDraft();
    scheduleValidation();
  });

  els.rowsContainer.addEventListener('change', e => {
    const rowEl = e.target.closest('[data-row-index]');
    if (!rowEl) return;
    const idx = Number(rowEl.dataset.rowIndex);
    const row = currentDraft.rows[idx];
    const field = e.target.dataset.field;

    if (field === 'unit') {
      const units = currentCourse ? WP29.unitsInRange(currentCourse, currentDraft.exam_type) : [];
      if (e.target.value === '__NEW_UNIT__') {
        const nu = promptNewUnit(units);
        if (nu) {
          row.unit_no = nu.unit_no;
          row.unit_name = nu.unit_name;
          row.indicator_custom = !units.some(x => x.unit_no === nu.unit_no) || row.indicator_custom;
        }
        renderRows();
      } else if (e.target.value.endsWith(UNIT_PLAN_SUFFIX)) {
        const unitNo = e.target.value.slice(0, -UNIT_PLAN_SUFFIX.length);
        const u = units.find(x => x.unit_no === unitNo);
        row.unit_no = unitNo;
        if (u) row.unit_name = String(u.unit_name || '').trim();
        renderRows();
      } else {
        const unitNo = e.target.value;
        const u = allUnitOptions(units).find(x => x.unit_no === unitNo);
        row.unit_no = unitNo;
        row.unit_name = u ? u.unit_name : '';
        renderRows();
      }
    } else if (field === 'indicator_select') {
      const val = e.target.value;
      if (val === '__CUSTOM__') {
        row.indicator_custom = true;
        if (!row.indicator) row.indicator = '';
      } else {
        row.indicator_custom = false;
        row.indicator = val;
      }
      renderRows();
      if (val === '__CUSTOM__') {
        const customInput = els.rowsContainer.querySelector(`[data-row-index="${idx}"] [data-field="indicator_custom_text"]`);
        if (customInput) customInput.focus();
      }
    } else if (field === 'bloom') {
      row.bloom = Number(e.target.value);
    }

    updateSummaries();
    saveDraft();
    scheduleValidation();
  });

  els.rowsContainer.addEventListener('input', e => {
    const rowEl = e.target.closest('[data-row-index]');
    if (!rowEl) return;
    const idx = Number(rowEl.dataset.rowIndex);
    const row = currentDraft.rows[idx];
    const field = e.target.dataset.field;

    if (field === 'indicator_custom_text') {
      row.indicator = e.target.value;
      row.indicator_custom = true;
    } else if (field === 'obj_items') {
      row.obj_items = e.target.value;
    } else if (field === 'subj_items') {
      row.subj_items = e.target.value;
    }

    updateSingleRowMetricsDom(rowEl, idx);
    updateSummaries();
    saveDraft();
    scheduleValidation();
  });

  els.rowsContainer.addEventListener('click', e => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const rowEl = btn.closest('[data-row-index]');
    if (!rowEl) return;
    const idx = Number(rowEl.dataset.rowIndex);
    const action = btn.dataset.action;

    if (action === 'up' && idx > 0) {
      const tmp = currentDraft.rows[idx - 1];
      currentDraft.rows[idx - 1] = currentDraft.rows[idx];
      currentDraft.rows[idx] = tmp;
    } else if (action === 'down' && idx < currentDraft.rows.length - 1) {
      const tmp = currentDraft.rows[idx + 1];
      currentDraft.rows[idx + 1] = currentDraft.rows[idx];
      currentDraft.rows[idx] = tmp;
    } else if (action === 'delete') {
      if (currentDraft.rows.length === 1) {
        currentDraft.rows[0] = WP29.createEmptyRow();
      } else {
        currentDraft.rows.splice(idx, 1);
      }
    }

    renderRows();
    updateSummaries();
    saveDraft();
    scheduleValidation();
  });

  els.validatorList.addEventListener('click', e => {
    const btn = e.target.closest('button[data-jump-row]');
    if (!btn) return;
    const rowEl = els.rowsContainer.querySelector(`[data-row-index="${btn.dataset.jumpRow}"]`);
    if (!rowEl) return;
    rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    rowEl.classList.remove('row-highlight');
    void rowEl.offsetWidth;
    rowEl.classList.add('row-highlight');
  });

  els.clearDraftBtn.addEventListener('click', () => {
    if (!window.confirm('ต้องการล้างข้อมูลในฟอร์มปัจจุบันทั้งหมดหรือไม่?')) return;
    if (currentCourse) {
      safeRemoveItem(storageKey(currentCourse.course_code, currentDraft.exam_type));
      currentDraft = WP29.createDefaultDraft(currentCourse, currentDraft.exam_type);
      const targetTotal = WP29.getCourseExamTotal(currentCourse, currentDraft.exam_type);
      const presets = targetTotal ? WP29.suggestRatioPresets(targetTotal) : [];
      if (presets.length > 0) {
        currentDraft.objective = { ...presets[0].objective };
        currentDraft.subjective = { count: presets[0].subjective.count, points: [...presets[0].subjective.points] };
      }
      currentDraft.rows = buildStructureRows(currentCourse, currentDraft.exam_type);
      currentDraft.teacher_name = defaultTeachersForCourse(currentCourse, els.filterTeacherSelect.value);
      currentDraft.teacher_custom = false;
    } else {
      currentDraft = WP29.createDefaultDraft(null, currentDraft.exam_type);
    }
    renderAll();
    saveDraft();
  });

  if (els.saveCloudBtn) {
    els.saveCloudBtn.addEventListener('click', () => {
      if (!currentCourse) {
        alert('กรุณาเลือกรายวิชาก่อนบันทึกขึ้นฐานข้อมูล');
        return;
      }
      doCloudSave(true);
    });
  }

  async function executeDocxDownload() {
    try {
      els.downloadDocxBtn.disabled = true;
      els.downloadDocxBtn.textContent = 'กำลังสร้างไฟล์...';
      await WP29.downloadWp29Docx(currentDraft, currentCourse);
    } catch (err) {
      alert(`ไม่สามารถสร้างไฟล์ .docx ได้: ${err.message}`);
    } finally {
      els.downloadDocxBtn.disabled = false;
      els.downloadDocxBtn.textContent = 'ดาวน์โหลด วผ.29 (.docx)';
    }
  }

  // ---- ตัวตรวจข้อสอบ (ทดลอง · เฉพาะเครื่องที่เปิดไว้) ----
  (function setupQc() {
    const btn = document.getElementById('qcBtn');
    if (!btn) return;
    // เห็นเฉพาะครูรหัส 444 (รหัสจากหน้า Hub ที่ล็อกอินแล้ว หรือจากลิงก์ ?teaccode=)
    const P = new URLSearchParams(window.location.search);
    const me = String(P.get('teaccode') || P.get('teacher_code') || safeGetItem('teacher_code') || '').trim();
    btn.hidden = me !== '444';
    btn.addEventListener('click', () => {
      if (!currentCourse || !currentDraft) { alert('เลือกรายวิชาก่อน'); return; }
      const q = new URLSearchParams({
        code: currentCourse.course_code || '',
        name: currentCourse.course_name || currentCourse.name || '',
        exam: currentDraft.exam_type || 'MID',
        obj: String(Math.max(0, Math.floor(Number(currentDraft.objective?.count) || 0))),
        sub: String(Math.max(0, Math.floor(Number(currentDraft.subjective?.count) || 0))),
      });
      window.open('qc.html?' + q.toString(), '_blank', 'noopener');
    });
  })();

  els.downloadDocxBtn.addEventListener('click', () => {
    const issues = renderValidation();
    const errors = issues.filter(i => i.level === 'error');
    if (errors.length > 0) {
      els.confirmModalMsg.textContent = `ยังมี ${errors.length} จุดต้องแก้ ดาวน์โหลดต่อหรือไม่?`;
      els.confirmModal.classList.remove('hidden');
      pendingDownload = true;
    } else {
      executeDocxDownload();
    }
  });

  els.confirmCancelBtn.addEventListener('click', () => {
    pendingDownload = false;
    els.confirmModal.classList.add('hidden');
  });

  els.confirmProceedBtn.addEventListener('click', () => {
    els.confirmModal.classList.add('hidden');
    if (pendingDownload) {
      pendingDownload = false;
      executeDocxDownload();
    }
  });

  // ---- Init ----
  function resolveInitialSelection() {
    const params = new URLSearchParams(window.location.search);
    const paramCode = params.get('code') || params.get('course');
    const paramExam = params.get('exam') || 'MID';
    const paramTeacher =
      params.get('teachcode') ||
      params.get('teaccode') ||
      params.get('teacher_code') ||
      params.get('teacherCode') ||
      params.get('t') ||
      params.get('teacher');

    if (paramTeacher) {
      const resolved = WP29.resolveTeacher(paramTeacher, TEACHER_MAP);
      const tName = resolved ? resolved.name : paramTeacher;
      const tArea = (resolved && resolved.dept) || findTeacherArea(tName);
      if (tArea) {
        els.filterAreaSelect.value = tArea;
        populateTeacherDropdown(tArea);
      }
      if (els.filterTeacherSelect.querySelector(`option[value="${CSS.escape(tName)}"]`)) {
        els.filterTeacherSelect.value = tName;
      }
      const teacherCourses = updateFilteredCourseDropdown();
      if (paramCode && COURSES[paramCode]) {
        selectCourse(COURSES[paramCode], paramExam, tName);
        return;
      }
      if (teacherCourses.length === 1) {
        selectCourse(teacherCourses[0], paramExam, tName);
        return;
      }
      currentDraft = WP29.createDefaultDraft(null, paramExam);
      currentDraft.teacher_name = tName;
      renderAll();
      return;
    }

    updateFilteredCourseDropdown();

    if (paramCode && COURSES[paramCode]) {
      selectCourse(COURSES[paramCode], paramExam);
      return;
    }

    const lastRaw = safeGetItem(LAST_KEY);
    if (lastRaw) {
      try {
        const last = JSON.parse(lastRaw);
        if (last && last.course_code && COURSES[last.course_code]) {
          selectCourse(COURSES[last.course_code], last.exam_type || 'MID');
          return;
        }
      } catch (_) {
        // Ignore
      }
    }

    currentDraft = WP29.createDefaultDraft(null, 'MID');
    renderAll();
  }

  // ---------------------------------------------------------------- นำเข้าร่างจาก AI (MCP)
  // รหัส: "WP29:1:" + base64url(deflate-raw(JSON draft)) — ออกโดย mcp/tools.mjs หลังผ่าน validate เท่านั้น
  const DRAFT_CODE_PREFIX = 'WP29:1:';

  async function decodeDraftCode(code) {
    // ตัดอักขระที่ติดมาจากการคัดลอกในแชท: ช่องว่าง/ขึ้นบรรทัด, อักขระล่องหน, ` < > และ ) . ท้ายลิงก์
    let s = String(code || '');
    try { s = decodeURIComponent(s); } catch (_) { /* ใช้ตามเดิม */ }
    s = s.replace(/[\s\u200B-\u200D\u2060\uFEFF]+/g, '');
    s = s.replace(/^.*#import=/, '').replace(/^[`<]+/, '').replace(/[`>).,]+$/, '');
    if (!s.startsWith(DRAFT_CODE_PREFIX)) throw new Error('รหัสร่างไม่ถูกต้อง (ต้องขึ้นต้นด้วย WP29:1:)');
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('เบราว์เซอร์นี้เก่าเกินไป เปิดร่างไม่ได้ — ใช้ Chrome หรือ Edge รุ่นล่าสุด');
    }
    const b64 = s.slice(DRAFT_CODE_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/');
    if (!/^[A-Za-z0-9+/]+$/.test(b64) || b64.length % 4 === 1) {
      throw new Error('รหัสเสียหรือไม่ครบ — มักเกิดจาก AI พิมพ์รหัสยาวซ้ำเองแล้วพลาด หรือคัดลอกไม่ครบ ให้ AI ส่งลิงก์ใหม่จากเครื่องมือตามจริง แล้วคลิกลิงก์ (ไม่ต้องพิมพ์ตาม)');
    }
    const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    let draft;
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      draft = JSON.parse(await new Response(stream).text());
    } catch (_) {
      throw new Error('รหัสเสียหรือไม่ครบ — มักเกิดจาก AI พิมพ์รหัสยาวซ้ำเองแล้วพลาด หรือคัดลอกไม่ครบ ให้ AI ส่งลิงก์ใหม่จากเครื่องมือตามจริง แล้วคลิกลิงก์ (ไม่ต้องพิมพ์ตาม)');
    }
    if (!draft || !(WP29.SUPPORTED_DRAFT_VERSIONS || [1, 2]).includes(draft.v) || !Array.isArray(draft.rows)) {
      throw new Error('รูปแบบร่างไม่รองรับ — รีเฟรชหน้าเว็บ (Ctrl+F5) แล้วลองใหม่');
    }
    return draft;
  }

  async function importDraftCode(code) {
    let draft;
    try { draft = await decodeDraftCode(code); } catch (e) {
      alert(`นำเข้าร่างไม่สำเร็จ: ${/[ก-๙]/.test(e && e.message) ? e.message : 'รหัสเสียหรือไม่ครบ — คัดลอกใหม่ทั้งหมด'}`);
      return false;
    }
    const course = COURSES[draft.course_code];
    if (!course) { alert(`นำเข้าร่างไม่สำเร็จ: ไม่พบรายวิชา ${draft.course_code} ในระบบ`); return false; }
    const examType = String(draft.exam_type).toUpperCase() === 'FINAL' ? 'FINAL' : 'MID';
    const examLabel = examType === 'FINAL' ? 'ปลายภาค' : 'กลางภาค';
    const existing = loadDraft(course, examType);
    if (draftHasAssignedItems(existing) &&
        !confirm(`วิชา ${course.course_code} (${examLabel}) มีร่างในเครื่องนี้อยู่แล้ว
นำเข้าร่างจาก AI แทนที่ของเดิมหรือไม่?`)) return false;
    selectCourse(course, examType);
    cloudLoadSeq++; // ไม่ให้ผลโหลดจากฐานข้อมูลที่ค้างอยู่มาทับร่างที่นำเข้า
    currentDraft = normalizeDraftShape({ ...draft, teacher_name: '' }, course, examType);
    currentDraft.teacher_name = defaultTeachersForCourse(course, els.filterTeacherSelect.value);
    renderAll();
    saveDraft(); // บันทึกในเครื่อง + ทำเครื่องหมายว่ายังไม่บันทึกขึ้นฐานข้อมูล
    setCloudStatus('● นำเข้าร่างจาก AI แล้ว — ตรวจให้ถูกต้อง แล้วกด "☁ บันทึกขึ้นฐานข้อมูล"', 'amber');
    return true;
  }

  function importFromHash() {
    if (!/^#import=/.test(window.location.hash)) return;
    const code = window.location.hash.slice('#import='.length); // decodeDraftCode ถอด %xx เอง
    history.replaceState(null, '', window.location.pathname + window.location.search);
    importDraftCode(code);
  }

  const importBtn = document.getElementById('importDraftBtn');
  // กล่อง "ใช้ AI ช่วยทำ วผ.29": เลือก AI → ตั้งค่าครั้งแรก (จำไว้) → เปิดแชทพร้อมคำสั่ง → วางรหัส/ลิงก์กลับ
  const MCP_URL = 'https://wp29-mcp-324760995892.asia-southeast1.run.app/mcp';
  const AI_PREF_KEY = 'wp29_ai_pref_v1';
  const AI_SETUP_KEY = 'wp29_ai_setup_v1';
  const AI_PROVIDERS = {
    claude: {
      name: 'Claude',
      connectors: 'https://claude.ai/customize/connectors',
      chat: prompt => `https://claude.ai/new?q=${encodeURIComponent(prompt)}`,
      prompt: 'ตรวจข้อสอบและทำ วผ.29 จากไฟล์นี้',
      addSteps: 'กด <b>+ Add</b> → <b>Add custom connector</b> → คลิกช่อง URL แล้วกด <b>Ctrl+V</b> → <b>Add</b>',
      useSteps: 'ในแชทใหม่ กดปุ่ม <b>+</b> → <b>Connectors</b> → เปิดเครื่องมือ วผ.29 (ครั้งแรกของแต่ละแชท) → แนบไฟล์ข้อสอบ → ถ้าช่องพิมพ์ยังว่างให้กด <b>Ctrl+V</b> → Enter',
      note: 'ใช้บัญชี claude.ai ฟรีได้ (เพิ่มเครื่องมือได้ 1 ตัว)',
    },
    gemini: {
      name: 'Gemini',
      connectors: 'https://gemini.google.com/customize/connectors',
      chat: () => 'https://gemini.google.com/app',
      prompt: 'ใช้เครื่องมือ Wp29 Exam ตรวจข้อสอบและทำ วผ.29 จากไฟล์นี้',
      addSteps: 'กดปุ่ม <b>+</b> มุมขวาบน → คลิกช่อง URL แล้วกด <b>Ctrl+V</b> → <b>ถัดไป</b> → ติ๊กยอมรับ → <b>เชื่อมต่อ</b>',
      useSteps: 'แนบไฟล์ข้อสอบ → คลิกช่องพิมพ์แล้วกด <b>Ctrl+V</b> (คำสั่งมีชื่อเครื่องมือ "Wp29 Exam" อยู่แล้ว) → Enter',
      note: 'ใช้บัญชี Google ส่วนตัวได้ ไม่ต้องสมัครเพิ่ม · บัญชีโรงเรียนอาจถูกปิดเมนูนี้',
    },
  };
  const AI_TEST_PROMPT = 'เริ่มใช้ Wp29 Exam';
  const readPref = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (_) { return d; } };
  const writePref = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* ignore */ } };

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (_) {
      const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (__) { /* ignore */ }
      t.remove();
      return ok;
    }
  }
  function flash(btn, text) {
    const old = btn.dataset.label || btn.innerHTML; btn.dataset.label = old;
    btn.innerHTML = text;
    setTimeout(() => { btn.innerHTML = old; }, 2200);
  }

  function openImportDialog() {
    if (document.getElementById('aiImportDialog')) return;
    let ai = readPref(AI_PREF_KEY, null);
    const setup = readPref(AI_SETUP_KEY, {});
    const wrap = document.createElement('div');
    wrap.id = 'aiImportDialog';
    wrap.className = 'fixed inset-0 flex items-center justify-center p-3';
    wrap.style.background = 'rgba(15,23,42,.55)';
    wrap.style.zIndex = '10000'; // อยู่เหนือปุ่ม ❓ วิธีใช้

    const btnCls = 'px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-700';
    function render() {
      const P = ai && AI_PROVIDERS[ai];
      const done = Boolean(P && setup[ai]);
      wrap.innerHTML = `
      <div role="dialog" aria-modal="true" aria-labelledby="aiImportTitle"
        class="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[92vh] overflow-y-auto p-4 sm:p-5">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h3 id="aiImportTitle" class="text-base sm:text-lg font-bold text-slate-900">ใช้ AI ช่วยตรวจข้อสอบและทำ วผ.29</h3>
            <p class="text-xs text-slate-500 mt-0.5">ทางเลือก ไม่บังคับ — AI อ่านไฟล์ข้อสอบแล้วร่างตารางให้ ครูตรวจและกดบันทึกเองเสมอ</p>
          </div>
          <button type="button" data-act="close" class="text-slate-400 hover:text-slate-700 text-xl leading-none" aria-label="ปิด">×</button>
        </div>

        <div class="mt-4">
          <div class="text-xs font-semibold text-slate-500 mb-1.5">ใช้ AI ตัวไหน</div>
          <div class="grid grid-cols-2 gap-2">
            ${Object.entries(AI_PROVIDERS).map(([k, p]) => `
              <button type="button" data-act="pick" data-ai="${k}" aria-pressed="${ai === k}"
                class="rounded-xl border-2 px-3 py-2 text-left ${ai === k ? 'border-violet-600 bg-violet-50' : 'border-slate-200 hover:border-slate-300 bg-white'}">
                <div class="text-sm font-bold text-slate-900">${p.name}</div>
                <div class="text-[11px] text-slate-500 leading-snug">${p.note}</div>
              </button>`).join('')}
          </div>
        </div>

        ${!P ? `<p class="text-sm text-slate-500 mt-4">เลือก AI ที่ครูมีบัญชีอยู่แล้ว ระบบจะจำไว้ใช้ครั้งต่อไป</p>` : `
        <ol class="mt-4 space-y-3 text-sm">
          <li class="rounded-xl border ${done ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50'} p-3">
            <div class="flex items-center justify-between gap-2">
              <div class="font-bold text-slate-800">1. เชื่อม ${P.name} กับเครื่องมือของโรงเรียน <span class="text-xs font-semibold text-slate-500">(ครั้งแรกครั้งเดียว)</span></div>
              ${done ? '<button type="button" data-act="redo" class="text-xs text-slate-500 underline shrink-0">ดูอีกครั้ง</button>' : ''}
            </div>
            ${done ? `<p class="text-emerald-800 mt-1">✓ ตั้งค่าแล้ว</p><button type="button" data-act="test" class="mt-2 w-full px-3 py-1.5 rounded-lg bg-white border border-emerald-300 hover:bg-emerald-50 text-emerald-800 text-sm font-semibold">
              ทดสอบการเชื่อมต่อ (คัดลอก “${AI_TEST_PROMPT}” + เปิด ${P.name}) ↗</button>
            <p class="text-[11px] text-slate-500 mt-1">วางคำนี้ในแชทใหม่แล้วกด Enter — ถ้าเชื่อมต่อแล้ว AI จะตอบว่า ✅ สำเร็จ พร้อมบอกขั้นต่อไป</p>` : `
            <p class="text-slate-600 mt-1">ทำให้ ${P.name} เปิดดูหน่วย ตัวชี้วัด คะแนน และเกณฑ์ของโรงเรียนได้ จะได้ไม่เดาเอง
              (เครื่องมือนี้อ่านได้อย่างเดียว บันทึกอะไรไม่ได้)</p>
            <button type="button" data-act="setup" class="mt-2 w-full px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-sm font-bold">
              คัดลอกลิงก์เครื่องมือ + เปิดหน้าตั้งค่า ${P.name} ↗</button>
            <p class="text-slate-600 mt-2">ในหน้าที่เปิดขึ้น: ${P.addSteps}</p>
            <p class="text-[11px] text-slate-500 mt-1">ระบบใส่ลิงก์ลงช่องให้เองไม่ได้ (${P.name} ไม่อนุญาตเพื่อกันเว็บปลอม) จึงคัดลอกไว้ให้กด Ctrl+V วางแทน ·
              ลิงก์: <code class="break-all">${MCP_URL}</code></p>
            <button type="button" data-act="test" class="mt-2 w-full px-3 py-1.5 rounded-lg bg-white border border-emerald-300 hover:bg-emerald-50 text-emerald-800 text-sm font-semibold">
              ทดสอบการเชื่อมต่อ (คัดลอก “${AI_TEST_PROMPT}” + เปิด ${P.name}) ↗</button>
            <p class="text-[11px] text-slate-500 mt-1">วางคำนี้ในแชทใหม่แล้วกด Enter — ถ้าเชื่อมต่อแล้ว AI จะตอบว่า ✅ สำเร็จ พร้อมบอกขั้นต่อไป</p>
            <label class="flex items-center gap-2 mt-2 text-sm text-slate-700"><input type="checkbox" data-act="mark-done"> เพิ่มเรียบร้อยแล้ว (ไม่ต้องแสดงขั้นนี้อีก)</label>`}
          </li>

          <li class="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div class="font-bold text-slate-800">2. ให้ ${P.name} อ่านข้อสอบ</div>
            <button type="button" data-act="chat" class="mt-2 w-full px-3 py-2.5 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-sm font-bold">
              คัดลอกคำสั่ง + เปิด ${P.name} ↗</button>
            <p class="text-slate-600 mt-2">${P.useSteps}</p>
            <p class="text-slate-600 mt-1">AI จะสรุปเป็นตาราง (หน่วย · ตัวชี้วัด · ระดับบลูม · ข้อ) พร้อมผลตรวจข้อสอบ ตรวจแล้วพิมพ์ <b>ยืนยัน</b> หรือบอกสิ่งที่ต้องแก้</p>
            <p class="text-[11px] text-slate-500 mt-1">แนบ <b>ฉบับเฉลย</b> ได้ (ทำตัวหนา/ไฮไลต์ตัวเลือกที่ถูก) จะได้ตรวจการกระจายเฉลยด้วย · ไฟล์ Word (.docx) ได้ผลดีที่สุด ·
              คำสั่ง: “${P.prompt}”</p>
          </li>

          <li class="rounded-xl border border-violet-200 bg-violet-50 p-3">
            <div class="font-bold text-slate-800">3. นำร่างกลับมาที่หน้านี้</div>
            <p class="text-slate-600 mt-1">เมื่อยืนยันแล้ว AI จะให้ <b>ลิงก์</b> — คลิกได้เลย หน้านี้จะเปิดพร้อมร่าง ถ้าคลิกไม่ได้ ให้คัดลอกลิงก์หรือรหัส <code class="text-xs">WP29:1:…</code> มาวาง</p>
            <textarea data-field="code" rows="3" placeholder="วางลิงก์หรือรหัส WP29:1:… ที่ได้จาก AI"
              class="mt-2 w-full rounded-lg border border-slate-300 p-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-violet-300"></textarea>
            <div class="flex justify-end mt-2">
              <button type="button" data-act="import" class="px-4 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-sm font-bold">นำเข้าร่าง</button>
            </div>
          </li>
        </ol>`}
        <p class="text-xs text-slate-500 mt-3">นำเข้าแล้วระบบตรวจเกณฑ์ซ้ำ ตรวจให้ถูกต้อง แล้วกด <b>☁ บันทึกขึ้นฐานข้อมูล</b> · ห้ามส่งข้อมูลนักเรียน (ชื่อ เลขประจำตัว คะแนน) ให้ AI</p>
      </div>`;
    }

    const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    wrap.addEventListener('click', async e => {
      if (e.target === wrap) return close();
      const el = e.target.closest('[data-act]');
      if (!el) return;
      const act = el.dataset.act;
      const P = ai && AI_PROVIDERS[ai];
      if (act === 'close') close();
      else if (act === 'pick') { ai = el.dataset.ai; writePref(AI_PREF_KEY, ai); render(); }
      else if (act === 'redo') { delete setup[ai]; writePref(AI_SETUP_KEY, setup); render(); }
      else if (act === 'mark-done') { setup[ai] = true; writePref(AI_SETUP_KEY, setup); render(); }
      else if (act === 'test' && P) {
        const ok = await copyText(AI_TEST_PROMPT);
        window.open(P.chat(AI_TEST_PROMPT), '_blank', 'noopener');
        flash(el, ok ? '✓ คัดลอกแล้ว — ในแชทใหม่กด Ctrl+V แล้ว Enter' : 'คัดลอกไม่ได้ — พิมพ์ “' + AI_TEST_PROMPT + '” เอง');
      } else if (act === 'setup' && P) {
        const ok = await copyText(MCP_URL);
        window.open(P.connectors, '_blank', 'noopener');
        flash(el, ok ? '✓ คัดลอกลิงก์แล้ว — ไปที่แท็บใหม่แล้วกด Ctrl+V' : 'คัดลอกไม่ได้ — คัดลอกลิงก์ด้านล่างเอง');
      } else if (act === 'chat' && P) {
        const ok = await copyText(P.prompt);
        window.open(P.chat(P.prompt), '_blank', 'noopener');
        flash(el, ok ? '✓ คัดลอกคำสั่งแล้ว — แนบไฟล์แล้วกด Ctrl+V' : `คัดลอกไม่ได้ — พิมพ์: ${P.prompt}`);
      } else if (act === 'import') {
        const box = wrap.querySelector('[data-field="code"]');
        const code = box.value.trim();
        if (!code) { box.focus(); return; }
        if (await importDraftCode(code)) close();
      }
    });
    document.addEventListener('keydown', onKey);
    render();
    document.body.appendChild(wrap);
    wrap.querySelector('[data-act="close"]').focus();
  }

  if (importBtn) importBtn.addEventListener('click', openImportDialog);
  window.addEventListener('hashchange', importFromHash);

  function init() {
    const term2Count = WP29.searchCourses(COURSES, '', { onlyTerm2: true }).length;
    els.courseCountHint.textContent = `ภาคเรียนที่ 2: ${term2Count} รายวิชา`;

    const syncCount = Object.keys(SYNC_SNAPSHOT).length;
    if (els.firebaseSyncBadge && syncCount > 0) {
      els.firebaseSyncBadge.textContent = `✓ แผนวัดผลครบ ${syncCount} วิชา (พร้อมใช้ทันที)`;
    }

    populateAreaDropdown();
    populateTeacherDropdown('');
    populateTeacherSuggestions(null);
    resolveInitialSelection();
    importFromHash();
  }

  init();
})();
