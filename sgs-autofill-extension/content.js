// content.js - NextSGS Patthananikhon (AssessmentHub) v3.8.0
// Features: Multi-Mode (Academic Grades + Desirable Characteristics + Reading/Thinking) + Schoolen Ctrl+V Paste
console.log('[NextSGS-Patthananikhon] v3.8.0 Loaded');

let pasteEngineInitialized = false;
  let currentExcelRows = null;
  let currentExcelHeaders = [];
  let currentExcelColMap = {};
  
  const DEFAULT_POLICY = {
    mode4: 3, mode2: 2, mode1: 1, mode0: 1,
    q1Force: true, rUseTotal: true, distribute: true
  };
  let currentPolicy = { ...DEFAULT_POLICY };

  function loadPolicy() {
    try {
      const p = JSON.parse(localStorage.getItem("nextsgs_policy"));
      if (p) currentPolicy = { ...DEFAULT_POLICY, ...p };
    } catch(e){}
  }
  function savePolicy() {
    localStorage.setItem("nextsgs_policy", JSON.stringify(currentPolicy));
  }
  loadPolicy();


// ตรวจสอบโหมดหน้าเว็บ SGS (คะแนนรายวิชา, คุณลักษณะฯ, อ่านคิดวิเคราะห์)
function detectPageMode() {
  const url = window.location.href;
  // ยกเว้นหน้าแก้ไขผลการเรียน (0, ร, มส, มผ) Edit-TblTranscripts-TableAll.aspx ไม่ให้แสดง NextSGS 3.1.0
  if (/edit-?tbltranscripts-?tableall/i.test(url)) {
    return 'UNKNOWN';
  }
  // 1. หน้าประเมินการอ่าน คิดวิเคราะห์ และเขียน (5 ข้อ)
  if (/tbltranscriptsl/i.test(url)) {
    return 'LITERACY';
  }
  // 2. หน้าประเมินคุณลักษณะอันพึงประสงค์ (8 ข้อ)
  if (/tbltranscriptsq/i.test(url)) {
    return 'QUALITIES';
  }
  // 3. หน้าบันทึกผลการเรียนรายวิชา (ตลอดภาค / ก่อนกลางภาค / หลังกลางภาค)
  if (/edit-?tbltranscripts/i.test(url)) {
    return 'ACADEMIC';
  }
  // หน้าอื่นๆ ใน SGS (หน้าแรก, ล็อกอิน, บันทึกเวลาเรียน, รายงาน ฯลฯ) -> ไม่ให้โปรแกรมทำงาน
  return 'UNKNOWN';
}

function tryRestoreSgsSelections() {
  const savedSubj = sessionStorage.getItem('nextsgs_auto_subject');
  const savedClass = sessionStorage.getItem('nextsgs_auto_class');
  if (!savedSubj && !savedClass) return;

  const subjDd = document.querySelector('select[name*="ClassSubjectIDFilter"]');
  const classDd = document.querySelector('select[name*="ClassSectionNoFilter"]');
  
  if (subjDd && savedSubj && subjDd.value !== savedSubj) {
    let hasOpt = Array.from(subjDd.options).some(o => o.value === savedSubj);
    if (hasOpt) {
      subjDd.value = savedSubj;
      subjDd.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    } else {
      sessionStorage.removeItem('nextsgs_auto_subject');
      sessionStorage.removeItem('nextsgs_auto_class');
    }
  }

  if (classDd && savedClass && classDd.value !== savedClass) {
    let hasOpt = Array.from(classDd.options).some(o => o.value === savedClass);
    if (hasOpt) {
      classDd.value = savedClass;
      classDd.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
  }

  sessionStorage.removeItem('nextsgs_auto_subject');
  sessionStorage.removeItem('nextsgs_auto_class');
}

function initAutoFill() {
  if (!document.querySelector('form')) return;
  const href = window.location.href.toLowerCase();
  if (!href.includes('sgs') && !href.includes('bopp-obec.info')) return;

  const mode = detectPageMode();
  if (mode === 'UNKNOWN') {
    const panel = document.getElementById('sgs-autofill-panel');
    const launcher = document.getElementById('sgs-launcher-btn');
    if (panel) panel.style.display = 'none';
    if (launcher) launcher.style.display = 'none';
    return;
  }

  tryRestoreSgsSelections();

  // Initialize Schoolen-Style Paste Engine on supported pages
  initSchoolenPasteEngine();

  // Initialize Floating Panel
  if (!document.getElementById('sgs-autofill-panel')) {
    createNextSGSPanel();
  } else {
    if (typeof applyCurrentPageModeUI === 'function') {
      applyCurrentPageModeUI();
    }
    // ฟื้นคืนสถานะการแสดงผลตามที่ผู้ใช้เคยตั้งค่าไว้
    const panel = document.getElementById('sgs-autofill-panel');
    const launcher = document.getElementById('sgs-launcher-btn');
    const isHidden = localStorage.getItem('nextsgs_panel_hidden') === 'true';
    if (isHidden) {
      if (panel) panel.style.display = 'none';
      if (launcher) launcher.style.display = 'flex';
    } else {
      if (panel) panel.style.display = 'block';
      if (launcher) launcher.style.display = 'none';
    }
  }
}

// -------------------------------------------------------------
// ENGINE 1: Schoolen-Style Ctrl+V Clipboard Paste Handler
// -------------------------------------------------------------
function initSchoolenPasteEngine() {
  if (pasteEngineInitialized) return;
  pasteEngineInitialized = true;

  document.addEventListener('paste', (event) => {
    const el = event.target;
    if (!el || el.tagName !== 'INPUT') return;

    // Matches Schoolen classes and all standard SGS score inputs (strictly excluding Remark and calculated totals)
    const isScoreInput = el.matches(
      'input[type="text"].field_input, input[type="text"].inputscore, input[type="text"].inputscore2, ' +
      'input[name*="$S"], input[name*="$Midterm"], input[name*="$Final"], input[name*="$ScoreFinal"], input[name*="$Gr"]'
    ) && !el.name.includes('Remark') && !el.name.includes('ScoreTotal') && !el.name.includes('TotalPercent');

    if (!isScoreInput) return;

    const clipboardData = event.clipboardData || window.clipboardData;
    if (!clipboardData) return;
    let pastedData = clipboardData.getData('text/plain');
    if (!pastedData || !pastedData.trim()) return;

    // Check if pasted data contains multiple items (separated by newline, tab, or comma)
    const rawTokens = pastedData.replace(/[\r\n\t]/g, ',').split(',');
    const tokens = rawTokens.map(t => t.trim()).filter(t => t !== '');

    // If only 1 single value, allow normal paste
    if (tokens.length <= 1) return;

    event.preventDefault();

    // Determine target column suffix from current input name (e.g. "Midterm" or "S1")
    const parts = (el.name || '').split('$');
    const targetSuffix = parts[parts.length - 1];

    // Find all student rows
    const allStudentRows = findAllStudentRows();
    const currentRow = el.closest('tr');
    const startRowIndex = allStudentRows.indexOf(currentRow);

    const inputEvent = new Event('input', { bubbles: true });
    const changeEvent = new Event('change', { bubbles: true });
    const tabKeyEvent = new KeyboardEvent('keydown', {
      key: 'Tab', code: 'Tab', keyCode: 9, charCode: 9, bubbles: true, cancelable: true
    });

    let filledCount = 0;
    let overCount = 0;

    // Strategy A: If pasted inside a specific student row column, paste DOWN that exact column
    if (startRowIndex !== -1 && targetSuffix) {
      const hInfo = getHeaderInfoFor(targetSuffix);
      const maxScore = parseFloat(hInfo.maxScore);

      for (let r = startRowIndex; r < allStudentRows.length; r++) {
        if (filledCount >= tokens.length) break;
        const row = allStudentRows[r];
        const val = tokens[filledCount];

        let targetInp = row.querySelector(`input[name$="$${targetSuffix}"]`) ||
                        row.querySelector(`input[name$="_${targetSuffix}"]`) ||
                        row.querySelector(`input[id$="_${targetSuffix}"]`);

        if (targetInp) {
          targetInp.disabled = false;
          targetInp.readOnly = false;
          const numVal = parseFloat(val);
          if (!isNaN(maxScore) && !isNaN(numVal) && numVal > maxScore) {
            targetInp.style.backgroundColor = '#fed7aa'; // Soft orange alert
            targetInp.title = `⚠️ คะแนน (${numVal}) เกินคะแนนเต็มที่ตั้งไว้ (${maxScore})`;
            overCount++;
          } else {
            targetInp.style.backgroundColor = 'MintCream';
            targetInp.title = '';
          }
          targetInp.value = val;
          targetInp.dispatchEvent(changeEvent);
          targetInp.dispatchEvent(inputEvent);
          targetInp.dispatchEvent(tabKeyEvent);
          activateHeaderCheckboxFor(targetSuffix);
          filledCount++;
        }
      }
    } else {
      // Strategy B: General Schoolen Sequential Forward Filling (skips readOnly/disabled, strictly excluding Remark & Totals)
      const inputs = Array.from(document.querySelectorAll(
        'input[type="text"].field_input, input[type="text"].inputscore, input[type="text"].inputscore2, input[name*="$"]'
      )).filter(inp => {
        const name = inp.name || '';
        return !name.includes('Remark') && !name.includes('ScoreTotal') && !name.includes('TotalPercent');
      });
      const startIndex = inputs.findIndex(inp => inp === el);
      if (startIndex !== -1) {
        for (let i = startIndex; i < inputs.length; i++) {
          if (filledCount >= tokens.length) break;
          const input = inputs[i];
          if (input.readOnly || input.disabled) continue;

          input.value = tokens[filledCount];
          input.dispatchEvent(changeEvent);
          input.dispatchEvent(inputEvent);
          input.dispatchEvent(tabKeyEvent);
          filledCount++;
        }
      }
    }

    if (overCount > 0) {
      showToast(`📋 วางสำเร็จ ${filledCount} ช่อง (⚠️ พบ ${overCount} ช่องเกินคะแนนเต็ม!)`);
    } else {
      showToast(`📋 วางคะแนนจาก Clipboard สำเร็จ ${filledCount} ช่อง!`);
    }
  });
}

function showToast(msg) {
  let toast = document.getElementById('sgs-toast-msg');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'sgs-toast-msg';
    toast.style.cssText = 'position:fixed; bottom:28px; right:28px; z-index:9999999; background:rgba(15, 23, 42, 0.92); backdrop-filter:blur(10px); color:#ffffff; padding:10px 18px; border-radius:9999px; font-size:12px; font-weight:600; box-shadow:0 12px 30px rgba(0,0,0,0.25); font-family:"Prompt", "Sarabun", -apple-system, sans-serif; transition:all 0.3s cubic-bezier(0.4,0,0.2,1); transform:translateY(10px); opacity:0; pointer-events:none; border:1px solid rgba(255,255,255,0.15); display:flex; align-items:center; gap:8px;';
    document.body.appendChild(toast);
  }
  toast.innerHTML = msg;
  toast.style.opacity = '1';
  toast.style.transform = 'translateY(0)';
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
  }, 3200);
}

// -------------------------------------------------------------
// ENGINE 2: NextSchool Excel AutoFill
// -------------------------------------------------------------
// Standard Thai MOE Grade Calculator
function calculateGrade(total) {
  if (total === null || total === undefined || isNaN(total)) return '';
  const score = parseFloat(total);
  if (score >= 80) return '4';
  if (score >= 75) return '3.5';
  if (score >= 70) return '3';
  if (score >= 65) return '2.5';
  if (score >= 60) return '2';
  if (score >= 55) return '1.5';
  if (score >= 50) return '1';
  return '0';
}

function isSpecialStatus(grade) {
  if (!grade) return false;
  const g = String(grade).trim();
  return ['ร', 'มส', 'มผ', 'ผ', 'ขส'].includes(g);
}

function extractStudentId(text) {
  if (!text) return null;
  const clean = String(text).replace(/<[^>]+>/g, '').replace(/[\s\u00a0]+/g, ' ').trim();
  if (/^\d{4,6}$/.test(clean)) return clean;
  if (clean.length <= 25) {
    const match = clean.match(/\b\d{4,6}\b/);
    if (match) return match[0];
  }
  return null;
}

function extractStudentInfoFromRow(tr) {
  if (!tr) return { studentId: null, sgsName: '' };
  const directTds = Array.from(tr.children).filter(el => el.tagName === 'TD');
  let studentId = null;
  let idIndex = -1;

  for (let i = 0; i < directTds.length; i++) {
    const text = (directTds[i].innerText || directTds[i].textContent || '').trim();
    const id = extractStudentId(text);
    if (id) {
      studentId = id;
      idIndex = i;
      break;
    }
  }

  let sgsName = '';
  if (idIndex !== -1 && idIndex + 1 < directTds.length) {
    const nextTd = directTds[idIndex + 1];
    if (!nextTd.querySelector('input, select')) {
      const text = (nextTd.innerText || nextTd.textContent || '').replace(/[\s\u00a0]+/g, ' ').trim();
      if (/[ก-๙]/.test(text)) {
        sgsName = text;
      }
    }
  }

  if (!sgsName) {
    for (let i = 0; i < Math.min(5, directTds.length); i++) {
      if (i === idIndex) continue;
      const td = directTds[i];
      if (td.querySelector('input, select')) continue;
      const text = (td.innerText || td.textContent || '').replace(/[\s\u00a0]+/g, ' ').trim();
      if (/[ก-๙]{3,}/.test(text) && !/^\d+$/.test(text)) {
        sgsName = text;
        break;
      }
    }
  }

  // Collect ALL candidates from the row (robust against unexpected SGS layouts)
  const allIds = [];
  const thaiCells = [];
  directTds.forEach(td => {
    if (td.querySelector('input:not([type="hidden"]), select, textarea')) { thaiCells.push(null); return; }
    const text = (td.innerText || td.textContent || '').replace(/[\s\u00a0]+/g, ' ').trim();
    (text.match(/(?<!\d)\d{4,6}(?!\d)/g) || []).forEach(t => { if (!allIds.includes(t)) allIds.push(t); });
    const thaiPart = text.replace(/\d+/g, ' ').replace(/\s+/g, ' ').trim();
    thaiCells.push(/[ก-๙]{2,}/.test(thaiPart) ? thaiPart : null);
  });
  const allNames = buildNameCandidates(thaiCells);
  if (sgsName && !allNames.includes(sgsName)) allNames.unshift(sgsName);

  return { studentId, sgsName, allIds, allNames };
}

// From a list of cell texts (null = break), build name candidates:
// each Thai cell alone + 2/3 adjacent Thai cells joined (handles คำนำหน้า | ชื่อ | สกุล split columns)
function buildNameCandidates(cells) {
  const out = [];
  for (let i = 0; i < cells.length; i++) {
    if (!cells[i]) continue;
    out.push(cells[i]);
    if (cells[i + 1]) out.push(cells[i] + ' ' + cells[i + 1]);
    if (cells[i + 1] && cells[i + 2]) out.push(cells[i] + ' ' + cells[i + 1] + ' ' + cells[i + 2]);
  }
  return out.filter(n => normalizeThaiName(n).length >= 4);
}

function normalizeThaiName(str) {
  if (!str) return '';
  return String(str)
    .normalize('NFC')
    .replace(/<[^>]+>/g, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')               // zero-width chars
    .replace(/\u0E4D([\u0E48-\u0E4B]?)\u0E32/g, '$1\u0E33') // ํ + (วรรณยุกต์) + า  -> ำ
    .replace(/\u0E33([\u0E48-\u0E4B])/g, '$1\u0E33')        // ำ่ -> ่ำ
    .replace(/([\u0E48-\u0E4C])([\u0E31\u0E34-\u0E37\u0E47])/g, '$2$1') // วรรณยุกต์ก่อนสระบน -> สระบนก่อน
    .replace(/^[\s\u00a0]*(เด็กชาย|เด็กหญิง|ด\.?\s*ช\.?|ด\.?\s*ญ\.?|นางสาว|น\.?\s*ส\.?|นาย|นาง|สามเณร|ส\.?\s*ณ\.?)[\s\u00a0]*/i, '')
    .replace(/[\s\u00a0\.\,\-\_\(\)]+/g, '')
    .trim();
}

function stripThaiMarks(str) {
  return String(str || '').replace(/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g, '');
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

function cleanStudentIdValue(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim().replace(/\.0+$/, '').replace(/[\s\u00a0]/g, '');
  return /^\d{3,10}$/.test(s) ? s : null;
}

function isNameMismatch(sgsName, excelName) {
  if (!sgsName || !excelName) return false;
  const n1 = normalizeThaiName(sgsName);
  const n2 = normalizeThaiName(excelName);
  if (!n1 || !n2) return false;
  if (n1 === n2) return false;
  if (n1.length >= 6 && n2.length >= 6 && (n1.includes(n2) || n2.includes(n1))) return false;
  return true;
}

function findStudentInExcel(info, parsed, usedIds) {
  if (!parsed || !parsed.students || !info) return null;
  const students = parsed.students;
  const isFree = (sid) => !usedIds || !usedIds.has(sid);

  // 1. Direct ID match
  if (info.studentId && students[info.studentId] && isFree(info.studentId)) {
    return students[info.studentId];
  }

  // 2. ID match ignoring leading zeroes / ".0"
  if (info.studentId) {
    const cleanId = String(info.studentId).replace(/^0+/, '').trim();
    for (const sid in students) {
      if (!isFree(sid)) continue;
      if (String(sid).replace(/\.0+$/, '').replace(/^0+/, '').trim() === cleanId) {
        return students[sid];
      }
    }
  }

  // 3. Exact normalized Thai name match (unique)
  if (info.sgsName) {
    const normSgs = normalizeThaiName(info.sgsName);
    if (normSgs && normSgs.length >= 4) {
      const hits = [];
      for (const sid in students) {
        if (!isFree(sid)) continue;
        const normEx = normalizeThaiName(students[sid].name);
        if (normEx && normEx === normSgs) hits.push(sid);
      }
      if (hits.length === 1) return students[hits[0]];

      // 4. Same name ignoring vowel/tone marks (typing variants), unique only
      const bareSgs = stripThaiMarks(normSgs);
      const bareHits = [];
      for (const sid in students) {
        if (!isFree(sid)) continue;
        const bareEx = stripThaiMarks(normalizeThaiName(students[sid].name));
        if (bareEx && bareEx === bareSgs) bareHits.push(sid);
      }
      if (bareHits.length === 1) return students[bareHits[0]];
    }
  }

  return null;
}

// Fuzzy fallback for a single row: accept only a clearly unique close name (≤2 typos)
function findStudentFuzzy(info, parsed, usedIds) {
  if (!parsed || !parsed.students || !info || !info.sgsName) return null;
  const normSgs = normalizeThaiName(info.sgsName);
  if (!normSgs || normSgs.length < 6) return null;
  let best = null, bestD = Infinity, secondD = Infinity;
  for (const sid in parsed.students) {
    if (usedIds && usedIds.has(sid)) continue;
    const normEx = normalizeThaiName(parsed.students[sid].name);
    if (!normEx) continue;
    const d = levenshtein(normSgs, normEx);
    if (d < bestD) { secondD = bestD; bestD = d; best = sid; }
    else if (d < secondD) { secondD = d; }
  }
  const maxD = normSgs.length >= 12 ? 2 : 1;
  if (best && bestD <= maxD && secondD > bestD + 1) return parsed.students[best];
  return null;
}

// Match every SGS row against Excel so nobody gets lost.
// Uses ALL candidate IDs / names on both sides, accepting only UNIQUE hits.
function matchAllStudentRows(trs, parsed) {
  const results = trs.map(tr => ({ tr, info: extractStudentInfoFromRow(tr), data: null, how: null }));
  if (!parsed || !parsed.students) return results;
  const students = parsed.students;
  const used = new Set();
  const zid = (t) => String(t).replace(/\.0+$/, '').replace(/^0+/, '');

  const idIdx = new Map(), nameIdx = new Map(), bareIdx = new Map();
  const add = (map, key, sid) => { if (!key) return; if (!map.has(key)) map.set(key, new Set()); map.get(key).add(sid); };
  const exNames = {};
  for (const sid in students) {
    const s = students[sid];
    add(idIdx, zid(sid), sid);
    (s._ids || []).forEach(t => add(idIdx, zid(t), sid));
    const names = (s._names && s._names.length ? s._names : [s.name]).map(normalizeThaiName).filter(n => n.length >= 4);
    exNames[sid] = names;
    names.forEach(n => { add(nameIdx, n, sid); add(bareIdx, stripThaiMarks(n), sid); });
  }
  const uniqueFree = (map, key) => {
    const set = map.get(key);
    if (!set || set.size !== 1) return null;
    const sid = [...set][0];
    return used.has(sid) ? null : sid;
  };
  const rowIds = (info) => [info.studentId, ...(info.allIds || [])].filter(Boolean).map(zid);
  const rowNames = (info) => [info.sgsName, ...(info.allNames || [])].filter(Boolean).map(normalizeThaiName).filter(n => n.length >= 4);
  const take = (r, sid, how) => { r.data = students[sid]; r.how = how; used.add(sid); };

  // Pass 1: unique ID token
  results.forEach(r => {
    for (const t of rowIds(r.info)) { const sid = uniqueFree(idIdx, t); if (sid) { take(r, sid, 'id'); return; } }
  });
  // Pass 2: unique exact normalized name, then unique name ignoring vowel/tone marks
  results.forEach(r => {
    if (r.data) return;
    const names = rowNames(r.info);
    for (const n of names) { const sid = uniqueFree(nameIdx, n); if (sid) { take(r, sid, 'name'); return; } }
    for (const n of names) { const sid = uniqueFree(bareIdx, stripThaiMarks(n)); if (sid) { take(r, sid, 'name'); return; } }
  });
  // Pass 3: strict fuzzy (1–2 typos) — only if one clear winner
  results.forEach(r => {
    if (r.data) return;
    let best = null, bestD = Infinity, secondD = Infinity;
    const names = rowNames(r.info).filter(n => n.length >= 6);
    for (const sid in students) {
      if (used.has(sid)) continue;
      let d = Infinity;
      for (const a of names) for (const b of exNames[sid]) d = Math.min(d, levenshtein(a, b));
      if (d < bestD) { secondD = bestD; bestD = d; best = sid; } else if (d < secondD) secondD = d;
    }
    const maxD = names.some(n => n.length >= 12) ? 2 : 1;
    if (best && bestD <= maxD && secondD > bestD + 1) take(r, best, 'fuzzy');
  });
  return results;
}

function isStudentRow(tr) {
  if (!tr) return false;
  if (tr.querySelector('th, input[name*="_PageHeader"], input[name*="Filter"]')) {
    return false;
  }
  const directTds = Array.from(tr.children).filter(el => el.tagName === 'TD');
  if (directTds.length < 3) return false;

  const hasInput = tr.querySelector('input[type="text"], input[type="number"], input[name*="$S"], input[name*="$Midterm"], input[name*="$Gr"], input[name*="$Q"], input[name*="$L"]');
  if (!hasInput) return false;

  return directTds.some(td => extractStudentId(td.innerText || td.textContent) !== null);
}

function findFirstStudentRow() {
  const trs = document.querySelectorAll('tr');
  for (const tr of trs) {
    if (isStudentRow(tr)) return tr;
  }
  return null;
}

function findAllStudentRows() {
  const trs = document.querySelectorAll('tr');
  const rows = [];
  for (const tr of trs) {
    if (isStudentRow(tr)) rows.push(tr);
  }
  return rows;
}

function getHeaderInfoFor(suffix) {
  const ths = Array.from(document.querySelectorAll('th'));
  for (const th of ths) {
    let hasCb = th.querySelector(`input[onclick*="'${suffix}'"]`) ||
                th.querySelector(`input[id*="Check${suffix.replace('S', '')}"]`);
    if (!hasCb) {
      if (suffix === 'Midterm') hasCb = th.querySelector('input[id*="CheckM"]');
      else if (suffix === 'Final' || suffix === 'ScoreFinal') hasCb = th.querySelector('input[id*="CheckF"]');
    }
    const hasLink = th.querySelector(`a[title*="${suffix}"]`) ||
                    th.querySelector(`a[id*="${suffix}Label"]`) ||
                    (suffix === 'Midterm' && (th.innerText.includes('กลางภาค') && !th.innerText.includes('ก่อน') && !th.innerText.includes('หลัง'))) ||
                    ((suffix === 'Final' || suffix === 'ScoreFinal') && th.innerText.includes('ปลายภาค'));
    if (hasCb || hasLink) {
      const txt = (th.innerText || th.textContent || '').replace(/[\s\u00a0]+/g, ' ').trim();
      const nums = txt.match(/\d+(\.\d+)?/g);
      const maxScore = (nums && nums.length > 0) ? nums[nums.length - 1] : '';
      return { text: txt, maxScore: maxScore };
    }
  }
  return { text: '', maxScore: '' };
}

function scanAllColumnsInRow(tr) {
  if (!tr) return [];
  const inps = Array.from(tr.querySelectorAll('input[type="text"], input[type="number"], select'));
  const seen = new Set();
  const cols = [];

  const ignored = [
    'TblTranscriptsSearch', '_CurrentPage', '_PageSize', 'LanguageSelector',
    'ClassSubjectIDFilter', 'ClassSectionNoFilter', '_DropDownListYr', '_DropDownListTr', '_DropDownListLevel'
  ];

  inps.forEach(inp => {
    if (!inp.name) return;
    const parts = inp.name.split('$');
    const suffix = parts[parts.length - 1];
    if (ignored.includes(suffix) || suffix.startsWith('_DropDownList') || suffix.includes('Filter')) return;

    if (!seen.has(suffix)) {
      seen.add(suffix);
      const hInfo = getHeaderInfoFor(suffix);
      cols.push({
        suffix: suffix,
        fullName: inp.name,
        isLocked: inp.disabled || inp.readOnly,
        value: inp.value,
        headerText: hInfo.text,
        maxScore: hInfo.maxScore
      });
    }
  });
  return cols;
}

function detectSgsPageSubMode(cols = []) {
  const url = window.location.href;
  if (/edit-?tbltranscripts1/i.test(url)) {
    return { id: 'PRE_MID', label: 'ก่อนกลางภาค', badgeText: '📝 บันทึกก่อนกลางภาค' };
  }
  if (/edit-?tbltranscripts2/i.test(url)) {
    return { id: 'POST_MID', label: 'หลังกลางภาค', badgeText: '🏁 บันทึกหลังกลางภาค' };
  }
  if (/edit-?tbltranscripts/i.test(url)) {
    return { id: 'ALL_TERM', label: 'ตลอดภาคเรียน', badgeText: '🌟 บันทึกตลอดภาคเรียน' };
  }

  // Fallback heuristic based on detected table columns
  if (cols && cols.length > 0) {
    const hasMid = cols.some(c => c.suffix === 'Midterm');
    const hasFinal = cols.some(c => ['Final', 'ScoreFinal'].includes(c.suffix));
    if (hasMid && !hasFinal) {
      return { id: 'PRE_MID', label: 'ก่อนกลางภาค', badgeText: '📝 บันทึกก่อนกลางภาค' };
    }
    if (!hasMid && hasFinal) {
      return { id: 'POST_MID', label: 'หลังกลางภาค', badgeText: '🏁 บันทึกหลังกลางภาค' };
    }
  }

  return { id: 'ALL_TERM', label: 'ตลอดภาคเรียน', badgeText: '🌟 บันทึกตลอดภาคเรียน' };
}

function categorizeColumns(cols) {
  const mode = detectSgsPageSubMode(cols);
  const midIdx = cols.findIndex(c => c.suffix === 'Midterm');
  const finalIdx = cols.findIndex(c => ['Final', 'ScoreFinal'].includes(c.suffix));

  const preMidCols = [];
  const postMidCols = [];
  let midCol = (midIdx !== -1) ? 'Midterm' : '';
  let finalCol = (finalIdx !== -1) ? cols[finalIdx].suffix : '';
  let gradeCol = 'Gr';

  cols.forEach((c, idx) => {
    if (['ScoreTotal', 'TotalPercent', 'Gr', 'ReGr', 'RepeatGr', 'Remark'].includes(c.suffix)) {
      if (['Gr', 'Grade'].includes(c.suffix)) gradeCol = c.suffix;
      return;
    }
    if (c.suffix === 'Midterm') {
      midCol = c.suffix;
      return;
    }
    if (c.suffix === 'Final' || c.suffix === 'ScoreFinal') {
      finalCol = c.suffix;
      return;
    }

    if (mode.id === 'PRE_MID') {
      // หน้าก่อนกลางภาค: คอลัมน์ S ทั้งหมดคือคะแนนก่อนกลางภาค
      preMidCols.push(c);
    } else if (mode.id === 'POST_MID') {
      // หน้าหลังกลางภาค: คอลัมน์ S ทั้งหมดคือคะแนนหลังกลางภาค
      postMidCols.push(c);
    } else {
      // หน้าตลอดภาคเรียน: แบ่งตามตำแหน่งก่อน/หลัง Midterm
      if (midIdx !== -1) {
        if (idx < midIdx) {
          preMidCols.push(c);
        } else if (finalIdx === -1 || idx < finalIdx) {
          postMidCols.push(c);
        }
      } else {
        if (c.suffix.startsWith('S')) {
          const num = parseInt(c.suffix.replace('S', ''), 10);
          if (num < 10) preMidCols.push(c);
          else postMidCols.push(c);
        }
      }
    }
  });

  return { preMidCols, midCol, postMidCols, finalCol, gradeCol };
}

function activateHeaderCheckboxFor(fieldName) {
  let cb = document.querySelector(`input[type="checkbox"][onclick*="'${fieldName}'"]`);
  if (!cb) {
    if (fieldName === 'Final' || fieldName === 'ScoreFinal') cb = document.querySelector('input[id*="CheckF"]');
    else if (fieldName === 'Midterm') cb = document.querySelector('input[id*="CheckM"]');
    else if (fieldName === 'Remark') cb = document.querySelector('input[id*="CheckR"]');
    else if (fieldName === 'ReGr') cb = document.querySelector('input[id*="CheckRG"]');
    else if (fieldName === 'RepeatGr') cb = document.querySelector('input[id*="CheckRpG"]');
    else if (fieldName.startsWith('S')) {
      const num = fieldName.replace('S', '');
      cb = document.querySelector(`input[id*="Check${num}"]`);
    } else if (fieldName.startsWith('Q')) {
      const num = fieldName.replace('Q', '');
      cb = document.querySelector(`input[id*="CheckBox${num}"], input[name*="CheckBox${num}"]`);
    } else if (fieldName.startsWith('L')) {
      const num = fieldName.replace('L', '');
      cb = document.querySelector(`input[id*="Check${num}"], input[name*="Check${num}"]`);
    }
  }
  if (cb && !cb.checked) {
    cb.checked = true;
    try { cb.dispatchEvent(new Event('click', { bubbles: true })); } catch (e) {}
    try { cb.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
  }
}

function makeDraggable(panel, handle) {
  let isDragging = false, startX, startY, startLeft, startTop;
  handle.style.cursor = 'move';
  handle.addEventListener('mousedown', (e) => {
    if (e.target.tagName === 'BUTTON' || e.target.closest('button')) return;
    isDragging = true;
    startX = e.clientX;
    startY = e.clientY;
    const rect = panel.getBoundingClientRect();
    startLeft = rect.left;
    startTop = rect.top;
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    e.preventDefault();
  });

  function onMouseMove(e) {
    if (!isDragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    const maxLeft = window.innerWidth - panel.offsetWidth - 10;
    const maxTop = window.innerHeight - panel.offsetHeight - 10;
    panel.style.left = `${Math.max(10, Math.min(maxLeft, startLeft + dx))}px`;
    panel.style.top = `${Math.max(10, Math.min(maxTop, startTop + dy))}px`;
    panel.style.right = 'auto';
  }

  function onMouseUp() {
    isDragging = false;
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
  }
}

function makeDraggableLauncher(btn, onClick) {
  let isDragging = false, startX, startY, startLeft, startTop;
  let hasMoved = false;
  btn.style.cursor = 'move';

  btn.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    isDragging = true;
    hasMoved = false;
    startX = e.clientX;
    startY = e.clientY;
    const rect = btn.getBoundingClientRect();
    startLeft = rect.left;
    startTop = rect.top;
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    e.preventDefault();
  });

  function onMouseMove(e) {
    if (!isDragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      hasMoved = true;
    }
    const maxLeft = window.innerWidth - btn.offsetWidth - 10;
    const maxTop = window.innerHeight - btn.offsetHeight - 10;
    btn.style.left = `${Math.max(10, Math.min(maxLeft, startLeft + dx))}px`;
    btn.style.top = `${Math.max(10, Math.min(maxTop, startTop + dy))}px`;
    btn.style.right = 'auto';
  }

  function onMouseUp() {
    if (!isDragging) return;
    isDragging = false;
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
    if (!hasMoved && typeof onClick === 'function') {
      onClick();
    }
  }
}

// -------------------------------------------------------------
// UI CREATION (Focused, Sleek & Easy to Use)
// -------------------------------------------------------------
function createNextSGSPanel() {
  const panel = document.createElement('div');
  panel.id = 'sgs-autofill-panel';

  panel.innerHTML = `
    <style>
      @import url('https://fonts.googleapis.com/css2?family=Prompt:wght@300;400;500;600;700&display=swap');

      #sgs-autofill-panel {
        position: fixed;
        top: 20px;
        right: 20px;
        z-index: 999999;
        width: 420px;
        background: #ffffff;
        border-radius: 18px;
        box-shadow: 0 20px 45px -10px rgba(15, 23, 42, 0.22), 0 8px 20px -6px rgba(15, 23, 42, 0.12);
        font-family: 'Prompt', 'Sarabun', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        border: 1px solid rgba(226, 232, 240, 0.95);
        overflow: hidden;
        transition: box-shadow 0.25s ease, width 0.25s ease;
      }
      #sgs-autofill-panel:hover {
        box-shadow: 0 25px 50px -12px rgba(15, 23, 42, 0.28), 0 10px 24px -8px rgba(15, 23, 42, 0.15);
      }
      #sgs-launcher-btn {
        position: fixed;
        top: 20px;
        right: 20px;
        z-index: 999998;
        background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 52%, #2563eb 100%);
        color: #ffffff;
        padding: 7px 15px;
        border-radius: 9999px;
        box-shadow: 0 10px 25px -5px rgba(15, 23, 42, 0.3), 0 4px 10px -2px rgba(15, 23, 42, 0.15);
        border: 1px solid rgba(255, 255, 255, 0.25);
        cursor: pointer;
        font-family: 'Prompt', 'Sarabun', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        font-size: 13px;
        font-weight: 600;
        display: none;
        align-items: center;
        gap: 8px;
        user-select: none;
        transition: transform 0.15s ease, box-shadow 0.15s ease;
      }
      #sgs-launcher-btn:hover {
        transform: translateY(-2px);
        box-shadow: 0 14px 28px -6px rgba(15, 23, 42, 0.4), 0 6px 14px -3px rgba(15, 23, 42, 0.2);
      }
      #sgs-launcher-btn:active {
        transform: translateY(0);
      }
      .sgs-header {
        background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 52%, #2563eb 100%);
        color: white;
        padding: 12px 16px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        user-select: none;
        cursor: grab;
      }
      .sgs-header:active {
        cursor: grabbing;
      }
      .sgs-header-title {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .sgs-title-main {
        font-size: 13.5px;
        font-weight: 700;
        letter-spacing: -0.2px;
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .sgs-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 3px 8px;
        border-radius: 9999px;
        font-weight: 600;
        font-size: 10px;
        letter-spacing: 0.2px;
        line-height: 1.2;
      }
      .sgs-badge-mode {
        background: rgba(255, 255, 255, 0.18);
        color: #ffffff;
        backdrop-filter: blur(8px);
        border: 1px solid rgba(255, 255, 255, 0.25);
      }
      .sgs-badge-success {
        background: #ecfdf5;
        color: #047857;
        border: 1px solid #a7f3d0;
      }
      .sgs-badge-danger {
        background: #fef2f2;
        color: #b91c1c;
        border: 1px solid #fecaca;
      }
      .sgs-ver-tag {
        font-size: 10px;
        font-weight: 700;
        background: rgba(255, 255, 255, 0.22);
        border: 1px solid rgba(255, 255, 255, 0.35);
        padding: 1.5px 6.5px;
        border-radius: 9999px;
        letter-spacing: 0.3px;
        color: #ffffff;
        display: inline-block;
        vertical-align: middle;
      }
      .sgs-icon-btn {
        background: rgba(255, 255, 255, 0.15);
        border: 1px solid rgba(255, 255, 255, 0.25);
        color: white;
        width: 26px;
        height: 26px;
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        font-size: 14px;
        font-weight: bold;
        transition: all 0.2s;
        line-height: 1;
      }
      .sgs-icon-btn:hover {
        background: rgba(255, 255, 255, 0.3);
        transform: scale(1.06);
      }
      .sgs-body {
        padding: 13px 14px;
        font-size: 12px;
        color: #334155;
        max-height: 82vh;
        overflow-y: auto;
        background: #f8fafc;
      }
      .sgs-body::-webkit-scrollbar {
        width: 6px;
      }
      .sgs-body::-webkit-scrollbar-track {
        background: #f1f5f9;
      }
      .sgs-body::-webkit-scrollbar-thumb {
        background: #cbd5e1;
        border-radius: 4px;
      }
      .sgs-status-bar {
        font-size: 11.5px;
        padding: 8px 12px;
        background: #fffbeb;
        color: #92400e;
        border-radius: 11px;
        margin-bottom: 10px;
        line-height: 1.45;
        font-weight: 500;
        border: 1px solid #fde68a;
        display: flex;
        align-items: center;
        gap: 7px;
        transition: all 0.3s;
      }
      .sgs-open-indicator-card {
        font-size: 11px;
        background: #ffffff;
        border: 1px solid #bbf7d0;
        border-radius: 11px;
        padding: 8px 11px;
        margin-bottom: 10px;
        box-shadow: 0 1px 3px rgba(16, 185, 129, 0.06);
      }
      .sgs-chip-container {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        margin-top: 5px;
      }
      .sgs-chip {
        display: inline-flex;
        align-items: center;
        padding: 2.5px 8.5px;
        background: #ecfdf5;
        color: #065f46;
        border: 1px solid #a7f3d0;
        border-radius: 9999px;
        font-size: 10px;
        font-weight: 600;
      }
      .sgs-dropzone {
        border: 2px dashed #93c5fd;
        background: #ffffff;
        border-radius: 13px;
        padding: 14px 10px;
        text-align: center;
        cursor: pointer;
        transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
        margin-bottom: 10px;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.02);
      }
      .sgs-dropzone:hover, .sgs-dropzone.dragover {
        border-color: #2563eb;
        background: #eff6ff;
        transform: translateY(-2px);
        box-shadow: 0 6px 16px rgba(37, 99, 235, 0.12);
      }
      .sgs-drop-icon {
        font-size: 26px;
        line-height: 1;
        margin-bottom: 4px;
        filter: drop-shadow(0 2px 4px rgba(37, 99, 235, 0.2));
      }
      .sgs-schoolen-tip {
        background: #eff6ff;
        border: 1px solid #bfdbfe;
        border-radius: 11px;
        padding: 8px 11px;
        font-size: 10.5px;
        color: #1e40af;
        margin-bottom: 10px;
        line-height: 1.45;
        display: flex;
        align-items: flex-start;
        gap: 7px;
      }
      .sgs-box {
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 13px;
        padding: 12px 13px;
        margin-bottom: 10px;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.03);
      }
      .sgs-section-title {
        font-weight: 700;
        color: #0f172a;
        margin-bottom: 8px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 12px;
      }
      .sgs-refresh-link {
        color: #2563eb;
        text-decoration: none;
        font-size: 10.5px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        gap: 3px;
        padding: 2px 7px;
        border-radius: 6px;
        transition: background 0.15s;
      }
      .sgs-refresh-link:hover {
        background: #dbeafe;
      }
      .sgs-map-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 6px 0;
        border-bottom: 1px solid #f1f5f9;
        transition: background 0.15s;
      }
      .sgs-map-row:last-child {
        border-bottom: none;
      }
      .sgs-map-row label {
        font-weight: 600;
        font-size: 11px;
        display: flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        color: #334155;
        user-select: none;
      }
      .sgs-map-row input[type="checkbox"] {
        accent-color: #2563eb;
        width: 15px;
        height: 15px;
        cursor: pointer;
        border-radius: 4px;
      }
      .sgs-map-row select {
        padding: 4px 8px;
        border-radius: 7px;
        border: 1px solid #cbd5e1;
        font-size: 11px;
        max-width: 185px;
        background: #ffffff;
        color: #1e293b;
        font-family: inherit;
        outline: none;
        transition: all 0.15s;
      }
      .sgs-map-row select:focus {
        border-color: #3b82f6;
        box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.2);
      }
      .sgs-sub-options {
        margin: 4px 0 8px 22px;
        padding: 8px 10px;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 9px;
        font-size: 10.5px;
      }
      .sgs-sub-options label {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        margin-right: 12px;
        cursor: pointer;
        margin-bottom: 4px;
        font-weight: 500;
      }
      .sgs-sub-options input[type="radio"] {
        accent-color: #2563eb;
        cursor: pointer;
      }
      .sgs-btn {
        width: 100%;
        padding: 10px 12px;
        border: none;
        border-radius: 11px;
        font-weight: 700;
        font-size: 12.5px;
        cursor: pointer;
        transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        font-family: inherit;
        letter-spacing: -0.1px;
      }
      .sgs-btn:active {
        transform: scale(0.98);
      }
      .sgs-btn-all {
        background: linear-gradient(135deg, #10b981 0%, #059669 100%);
        color: white;
        margin-bottom: 7px;
        box-shadow: 0 4px 14px rgba(16, 185, 129, 0.3);
      }
      .sgs-btn-all:hover {
        background: linear-gradient(135deg, #059669 0%, #047857 100%);
        box-shadow: 0 6px 18px rgba(16, 185, 129, 0.38);
        transform: translateY(-1px);
      }
      .sgs-btn-step {
        background: #ffffff;
        color: #0f172a;
        border: 1px solid #cbd5e1;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
        margin-bottom: 6px;
      }
      .sgs-btn-step:hover {
        background: #f1f5f9;
        border-color: #94a3b8;
      }
      .sgs-info {
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 11px;
        padding: 11px 13px;
        font-size: 11px;
        line-height: 1.5;
        max-height: 190px;
        overflow-y: auto;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.03);
      }
      .sgs-highlight-row { animation: sgsFlash 1.6s ease-out; }
      @keyframes sgsFlash {
        0% { background-color: #fef08a !important; }
        50% { background-color: #bbf7d0 !important; }
        100% { background-color: transparent; }
      }
    </style>

    <div class="sgs-header" id="sgs-drag-header">
      <div class="sgs-header-title">
        <span style="font-size:16px;">⚡</span>
        <div class="sgs-title-main">NextSGS <span style="font-weight:400; font-size:11.5px; opacity:0.85;">พัฒนานิคม</span> <span class="sgs-ver-tag">v3.1.0</span></div>
        <span class="sgs-badge sgs-badge-mode" id="sgs-mode-badge">AssessmentHub</span>
      </div>
      <div style="display:flex; align-items:center; gap:6px;">
        <button class="sgs-icon-btn" id="sgs-min-btn" title="ย่อ/ขยายเนื้อหา">−</button>
        <button class="sgs-icon-btn" id="sgs-close-btn" title="ซ่อนหน้าต่าง (เปิดใหม่ด้วยปุ่มลอย หรือกด Alt+S)" style="font-size:12px; font-weight:700;">✕</button>
      </div>
    </div>

    <div class="sgs-body" id="sgs-body-content">
      <div class="sgs-status-bar" id="sgs-table-status">
        <span style="font-size:14px;">📋</span>
        <div style="flex:1;"><b>สถานะ:</b> โปรดเลือก "รายวิชา" และ "กลุ่มเรียน" ใน SGS</div>
        <span style="font-size:9.5px; color:#64748b; font-weight:600;">v3.1.0</span>
      </div>

      <div class="sgs-open-indicator-card" id="sgs-open-cols-indicator" style="display:none;">
        <div style="font-weight:600; color:#0f172a; display:flex; align-items:center; gap:5px;">
          <span>🟢</span> <span>ช่องที่เปิดให้กรอกตอนนี้:</span>
        </div>
        <div id="sgs-open-cols-list">-</div>
      </div>

      <div class="sgs-dropzone" id="sgs-drop-area">
        <div class="sgs-drop-icon">📂</div>
        <div style="font-weight: 700; color: #1e3a8a; font-size: 12.5px; letter-spacing:-0.1px;">คลิกเลือกไฟล์ หรือลากไฟล์ ปพ.5 มาวาง</div>
        <div style="font-size: 10.5px; color: #64748b; margin-top: 2px;">รองรับไฟล์ส่งออกจาก NextSchool (.xlsx, .xls)</div>
        <input type="file" id="sgs-file-input" accept=".xlsx,.xls" style="display:none;" />
      </div>

      <div class="sgs-schoolen-tip">
        <span style="font-size:14px; line-height:1;">⚡</span>
        <div><b>วางคะแนนแบบ Schoolen:</b> ก๊อปปี้คอลัมน์จาก Excel แล้วคลิกช่องแรกใน SGS กด <b>Ctrl+V</b> คะแนนจะไหลลงมาทันที!</div>
      </div>

      <!-- ACADEMIC PANEL -->
      <div id="sgs-academic-panel">
        <div id="sgs-fast-switch-box" style="display:none; margin-bottom:10px; background:#eff6ff; border:1px solid #bfdbfe; border-radius:11px; padding:10px;">
          <div style="font-size:11px; color:#1e40af; margin-bottom:6px; font-weight:600; display:flex; align-items:center; gap:5px;">
            <span>🚀</span> <span>สลับหน้าไว (ดึงวิชาเดิมให้อัตโนมัติ):</span>
          </div>
          <button id="sgs-btn-switch-postmid" class="sgs-btn" style="background:linear-gradient(135deg, #3b82f6 0%, #2563eb 100%); color:white; padding:7px; font-size:11.5px; display:none; margin-bottom:4px; box-shadow:0 2px 5px rgba(37,99,235,0.2);">
            ไปหน้าหลังกลางภาค (Post-Mid) ➔
          </button>
          <div style="font-size:9px; color:#60a5fa; text-align:center;">* ระบบจะโหลดหน้าใหม่ และเลือกวิชา/กลุ่มเรียนเดิมให้อัตโนมัติ</div>
        </div>
        <div class="sgs-box">
          <div class="sgs-section-title">
            <span>⚙️ กำหนดช่องคะแนนที่ต้องการหยอด:</span>
            <a href="#" id="sgs-refresh-cols" class="sgs-refresh-link">🔄 สแกนตาราง</a>
          </div>

          <!-- ก่อนกลางภาค (เก็บ) -->
          <div id="row-premid-wrap">
            <div class="sgs-map-row" style="border-bottom:none; padding-bottom:0;">
              <label><input type="checkbox" id="chk-premid" checked /> 📝 ก่อนกลางภาค (เก็บ):</label>
              <span class="sgs-badge sgs-badge-success">พร้อมหยอด</span>
            </div>
            <div class="sgs-sub-options" id="premid-options-box">
              <div style="margin-bottom:4px; font-weight:700; color:#1e3a8a;">รูปแบบคะแนนเก็บก่อนกลางภาค:</div>
              <label>
                <input type="radio" name="rad-premid-mode" value="SINGLE" checked />
                <span><b>รวมก้อนเดียว</b> ➔ หยอดลง:</span>
              </label>
              <select id="map-premid-single" style="font-size:10px; padding:2px 5px;">
                <option value="S1">S1</option>
              </select>
              <div style="margin-top:4px;">
                <label>
                  <input type="radio" name="rad-premid-mode" value="UNITS" />
                  <span><b>แยกรายหน่วยย่อย</b> (หน่วย 1➔S1, 2➔S2, 3➔S3...)</span>
                </label>
              </div>
              <div id="premid-units-info" style="font-size:9.5px; color:#475569; margin-top:3px; display:none;">
                • ดึงคะแนนหน่วยย่อยจาก Excel มาใส่ช่อง S1, S2, S3 ตามลำดับ
              </div>
            </div>
          </div>

          <!-- กลางภาค (สอบ) -->
          <div class="sgs-map-row" id="row-midterm-wrap">
            <label><input type="checkbox" id="chk-midterm" checked /> 🎯 กลางภาค (สอบ):</label>
            <select id="map-midterm"><option value="Midterm">Midterm</option></select>
          </div>

          <!-- หลังกลางภาค (เก็บ) -->
          <div class="sgs-map-group" id="row-postmid-wrap">
            <div class="sgs-map-row" style="border-bottom:none; padding-bottom:0;">
              <label><input type="checkbox" id="chk-postmid" /> 📝 หลังกลางภาค (เก็บ):</label>
              <span class="sgs-badge sgs-badge-success">พร้อมหยอด</span>
            </div>
            <div class="sgs-sub-options" id="postmid-options-box">
              <div style="margin-bottom:4px; font-weight:700; color:#1e3a8a;">รูปแบบคะแนนเก็บหลังกลางภาค:</div>
              <label>
                <input type="radio" name="rad-postmid-mode" value="SINGLE" checked />
                <span><b>รวมก้อนเดียว</b> ➔ หยอดลง:</span>
              </label>
              <select id="map-postmid" style="font-size:10px; padding:2px 5px;"><option value="">-- ไม่กรอกช่องนี้ --</option></select>
              <div style="margin-top:4px;">
                <label>
                  <input type="radio" name="rad-postmid-mode" value="UNITS" />
                  <span><b>แยกรายหน่วยย่อย</b> (หน่วยย่อยหลังกลางภาค ➔ S...)</span>
                </label>
              </div>
              <div id="postmid-units-info" style="font-size:9.5px; color:#475569; margin-top:3px; display:none;">
                • ดึงคะแนนหน่วยย่อยหลังกลางภาคจาก Excel มาใส่ช่องคะแนนเก็บตามลำดับ
              </div>
            </div>
          </div>

          <!-- ปลายภาค (สอบ) -->
          <div class="sgs-map-row" id="row-final-wrap">
            <label><input type="checkbox" id="chk-final" /> 🏁 ปลายภาค (สอบ):</label>
            <select id="map-final"><option value="">-- ไม่กรอกช่องนี้ --</option></select>
          </div>

          <!-- หมายเหตุ ร, มส -->
          <div class="sgs-map-row" id="row-remark-wrap">
            <label><input type="checkbox" id="chk-remark" checked /> ⚠️ กรณีติด ร, มส (ลงช่อง Remark):</label>
            <span class="sgs-badge sgs-badge-success" style="font-size:9px;">เฉพาะคนที่มี ร/มส</span>
          </div>
        </div>
      </div>

      <!-- QUALITIES PANEL (คุณลักษณะอันพึงประสงค์ 8 ข้อ) -->
      <div id="sgs-qualities-panel" style="display:none;">
        <div class="sgs-box">
          <div class="sgs-section-title">
            <span>🌟 ประเมินคุณลักษณะอันพึงประสงค์:</span>
            <button id="btn-open-settings-qual" style="background:none; border:none; color:#2563eb; font-size:10.5px; font-weight:700; cursor:pointer; text-decoration:underline;">⚙️ ตั้งค่านโยบาย</button>
            <span class="sgs-badge sgs-badge-success">พร้อมหยอด</span>
          </div>
          <div style="font-size:10.5px; color:#475569; margin-bottom:8px; line-height:1.45;">
            • หยอดคะแนนระดับ 1 - 3 ลงช่อง <b>Q1 ถึง Q8</b> และสรุปผล <b>QGrade</b> ให้อัตโนมัติ<br>
            • <b>เนียนตาเป็นธรรมชาติ:</b> สุ่มกระจายข้อ 2–3 ตามเกรดจริง ไม่เป็นแถบซ้ำเหมือนกันทั้งห้อง<br>
            • <b>ข้อ 1 รักชาติฯ:</b> เริ่มต้นที่ระดับ 3 เสมอ (ยกเว้นกรณีพิเศษ) | <b>กรณีติด ร:</b> คำนวณจากคะแนนรวม
          </div>
          <div class="sgs-map-row" style="margin-bottom:6px;">
            <label style="font-weight:600;">🎯 เกณฑ์การประเมิน:</label>
            <select id="sgs-qual-rule" style="font-size:11px; padding:3px 6px;">
              <option value="BY_GRADE_NATURAL" selected>✨ คำนวณตามเกรดแบบเนียนตา (กระจายธรรมชาติ ไม่ดูรูด) [แนะนำ]</option>
              <option value="BY_GRADE_FIXED">📐 คำนวณตามเกรดแบบคงที่ (สูตรเดียวกันทั้งห้อง)</option>
              <option value="ALL_3">ให้ระดับ 3 (ดีเยี่ยม) ทุกข้อทุกคน</option>
              <option value="ALL_2">ให้ระดับ 2 (ดี) ทุกข้อทุกคน</option>
            </select>
          </div>
          <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:7px; padding:7px 9px; margin-bottom:8px;">
            <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; margin-bottom:4px;">
              <span style="font-weight:600; color:#1e293b;">🇹🇭 ข้อ 1 รักชาติ ศาสน์ กษัตริย์:</span>
              <select id="sgs-qual-q1-base" style="font-size:11px; padding:2px 6px; border-radius:5px; border:1px solid #cbd5e1;">
                <option value="3" selected>เริ่มที่ 3 (ดีเยี่ยม) [แนะนำ]</option>
                <option value="2">เริ่มที่ 2 (ดี)</option>
              </select>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; font-size:10.5px; color:#64748b;">
              <span>⚠️ กรณีพิเศษ (ติด 0, มส, มผ):</span>
              <span style="font-weight:600; color:#dc2626;">ให้ระดับ 1 ทั้งหมดทุกข้อ</span>
            </div>
          </div>
          <div style="display:flex; gap:6px;">
            <button class="sgs-btn sgs-btn-all" id="sgs-btn-qual-quickfill" style="flex:1; padding:7px 10px; font-size:11px; justify-content:center;">
              <span>⚡ ประเมินคุณลักษณะทั้งห้องทันที</span>
            </button>
          </div>
        </div>
      </div>

      <!-- LITERACY PANEL (การอ่าน คิดวิเคราะห์ และเขียน 5 ข้อ) -->
      <div id="sgs-literacy-panel" style="display:none;">
        <div class="sgs-box">
          <div class="sgs-section-title">
            <span>📖 ประเมินการอ่าน คิดวิเคราะห์ฯ:</span>
            <button id="btn-open-settings-lit" style="background:none; border:none; color:#2563eb; font-size:10.5px; font-weight:700; cursor:pointer; text-decoration:underline;">⚙️ ตั้งค่านโยบาย</button>
            <span class="sgs-badge sgs-badge-success">พร้อมหยอด</span>
          </div>
          <div style="font-size:10.5px; color:#475569; margin-bottom:8px; line-height:1.45;">
            • หยอดคะแนนระดับ 1 - 3 ลงช่อง <b>L1 ถึง L5</b> และสรุปผล <b>LGrade</b> ให้อัตโนมัติ<br>
            • <b>เนียนตาเป็นธรรมชาติ:</b> สุ่มกระจายข้อ 2 และ 3 ตามเกรดจริง ไม่เป็นแพทเทิร์นแถบเดียวกันทั้งห้อง<br>
            • <b>กรณีติด ร:</b> คำนวณจากคะแนนรวมจริง (ใช้กฎเดียวกับเกรด 1–4 ไม่ถูกตัดเป็น 1)
          </div>
          <div class="sgs-map-row" style="margin-bottom:6px;">
            <label style="font-weight:600;">🎯 เกณฑ์การประเมิน:</label>
            <select id="sgs-lit-rule" style="font-size:11px; padding:3px 6px;">
              <option value="BY_GRADE_NATURAL" selected>✨ คำนวณตามเกรดแบบเนียนตา (กระจายธรรมชาติ ไม่ดูรูด) [แนะนำ]</option>
              <option value="BY_GRADE_FIXED">📐 คำนวณตามเกรดแบบคงที่ (สูตรเดียวกันทั้งห้อง)</option>
              <option value="ALL_3">ให้ระดับ 3 (ดีเยี่ยม) ทุกคน</option>
              <option value="ALL_2">ให้ระดับ 2 (ดี) ทุกคน</option>
            </select>
          </div>
          <div style="display:flex; gap:6px;">
            <button class="sgs-btn sgs-btn-all" id="sgs-btn-lit-quickfill" style="flex:1; padding:7px 10px; font-size:11px; justify-content:center;">
              <span>⚡ ประเมินการอ่านคิดฯ ทั้งห้องทันที</span>
            </button>
          </div>
        </div>
      </div>

      <div id="sgs-action-buttons" style="display:none; margin-top:8px;">
        <button class="sgs-btn sgs-btn-all" id="sgs-fill-all-btn">
          <span>🚀 หยอดทุกคนทั้งห้องพร้อมกัน</span>
        </button>
        <button class="sgs-btn sgs-btn-step" id="sgs-fill-step-btn">
          <span>⏭️ หยอดทีละคน / ตรวจดูทีละแถว</span>
        </button>
      </div>

      <div class="sgs-info" id="sgs-info-box" style="display:none; margin-top:8px;"></div>


      <!-- MODALS -->
      <div id="sgs-mapping-modal" style="display:none; position:fixed; inset:0; background:rgba(15,23,42,0.6); z-index:9999999; align-items:center; justify-content:center; backdrop-filter:blur(2px);">
        <div style="background:#ffffff; width:380px; max-height:90vh; overflow-y:auto; border-radius:16px; padding:18px; box-shadow:0 20px 40px rgba(0,0,0,0.2); border:1px solid #e2e8f0;">
          <h3 style="margin:0 0 10px 0; font-size:14.5px; display:flex; justify-content:space-between; align-items:center; color:#0f172a;">
            <span>🛠️ จับคู่คอลัมน์ Excel อิสระ</span>
            <span style="cursor:pointer; color:#ef4444; font-size:16px;" id="sgs-close-mapping">✕</span>
          </h3>
          <div style="font-size:10.5px; color:#64748b; margin-bottom:12px; line-height:1.4;">ตรวจสอบและปรับแต่งคอลัมน์ได้เอง หากไฟล์ Excel ไม่ใช่รูปแบบมาตรฐาน</div>
          <div id="sgs-mapping-fields" style="font-size:11.5px; display:flex; flex-direction:column; gap:8px;"></div>
          <button class="sgs-btn sgs-btn-all" id="sgs-save-mapping-btn" style="margin-top:15px; border-radius:99px;">✅ บันทึกและนำไปใช้งาน</button>
        </div>
      </div>

      <div id="sgs-settings-modal" style="display:none; position:fixed; inset:0; background:rgba(15,23,42,0.6); z-index:9999999; align-items:center; justify-content:center; backdrop-filter:blur(2px);">
        <div style="background:#ffffff; width:380px; max-height:90vh; overflow-y:auto; border-radius:16px; padding:18px; box-shadow:0 20px 40px rgba(0,0,0,0.2); border:1px solid #e2e8f0;">
          <h3 style="margin:0 0 10px 0; font-size:14.5px; display:flex; justify-content:space-between; align-items:center; color:#0f172a;">
            <span>⚙️ ตั้งค่านโยบายส่วนตัว (Policy)</span>
            <span style="cursor:pointer; color:#ef4444; font-size:16px;" id="sgs-close-settings">✕</span>
          </h3>
          <div style="font-size:11.5px; color:#0f172a; margin-bottom:10px;"><b>🎯 ฐานนิยมระดับคะแนน (Mode) ตามช่วงเกรด:</b></div>
          <div style="font-size:11px; background:#f8fafc; border:1px solid #e2e8f0; padding:10px; border-radius:8px; display:flex; flex-direction:column; gap:6px;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span>เกรด 3.0 - 4.0</span> 
              <select id="cfg-mode-4" style="padding:2px 8px; border-radius:4px; border:1px solid #cbd5e1;"><option value="3" selected>ระดับ 3</option><option value="2">ระดับ 2</option><option value="1">ระดับ 1</option></select>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span>เกรด 2.0 - 2.5</span> 
              <select id="cfg-mode-2" style="padding:2px 8px; border-radius:4px; border:1px solid #cbd5e1;"><option value="3">ระดับ 3</option><option value="2" selected>ระดับ 2</option><option value="1">ระดับ 1</option></select>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span>เกรด 1.0 - 1.5</span> 
              <select id="cfg-mode-1" style="padding:2px 8px; border-radius:4px; border:1px solid #cbd5e1;"><option value="3">ระดับ 3</option><option value="2" selected>ระดับ 2</option><option value="1">ระดับ 1</option></select>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span>เกรด 0, ร, มส, มผ</span> 
              <select id="cfg-mode-0" style="padding:2px 8px; border-radius:4px; border:1px solid #cbd5e1;"><option value="3">ระดับ 3</option><option value="2">ระดับ 2</option><option value="1" selected>ระดับ 1</option></select>
            </div>
          </div>
          <div style="font-size:11.5px; color:#0f172a; margin-top:12px; margin-bottom:6px;"><b>🛡️ นโยบายพิเศษ:</b></div>
          <div style="font-size:10.5px; color:#334155; display:flex; flex-direction:column; gap:6px;">
            <label style="display:flex; align-items:flex-start; gap:6px; cursor:pointer;">
              <input type="checkbox" id="cfg-q1-force" checked style="margin-top:2px;"> 
              <span>บังคับคุณลักษณะข้อ 1 (รักชาติฯ) เป็นระดับ 3 เสมอ (ยกเว้นกรณีพิเศษ)</span>
            </label>
            <label style="display:flex; align-items:flex-start; gap:6px; cursor:pointer;">
              <input type="checkbox" id="cfg-r-use-total" checked style="margin-top:2px;"> 
              <span>เด็กติด "ร" ให้ประเมินโดยดึงคะแนนรวมมาคำนวณแทน (ไม่ฟิกซ์เป็น 1)</span>
            </label>
            <label style="display:flex; align-items:flex-start; gap:6px; cursor:pointer;">
              <input type="checkbox" id="cfg-distribute" checked style="margin-top:2px;"> 
              <span>เปิดใช้การสุ่มกระจายตัวแบบธรรมชาติ (ไม่ดูซ้ำซากเป็นแถบ)</span>
            </label>
          </div>
          <button class="sgs-btn sgs-btn-all" id="sgs-save-settings-btn" style="margin-top:15px; border-radius:99px;">💾 บันทึกการตั้งค่า</button>
        </div>
      </div>

      <div style="text-align:center; padding: 7px 2px 2px 2px; font-size: 10px; color: #94a3b8; border-top: 1px solid #e2e8f0; margin-top: 10px; display:flex; justify-content:space-between; align-items:center;">
        <span>NextSGS พัฒนานิคม</span>
        <span style="font-weight:700; color:#475569; background:#f1f5f9; border:1px solid #e2e8f0; padding:1px 6px; border-radius:4px;">Version 3.1.0</span>
      </div>
    </div>
  `;

  document.body.appendChild(panel);

  const dragHeader = document.getElementById('sgs-drag-header');
  makeDraggable(panel, dragHeader);

  // Floating Capsule Launcher (displayed when the main panel is hidden)
  let launcherBtn = document.getElementById('sgs-launcher-btn');
  if (!launcherBtn) {
    launcherBtn = document.createElement('div');
    launcherBtn.id = 'sgs-launcher-btn';
    launcherBtn.innerHTML = `
      <span style="font-size:15px; line-height:1;">⚡</span>
      <span style="font-weight:700; letter-spacing:-0.2px;">NextSGS</span>
      <span style="font-size:9.5px; opacity:0.95; background:rgba(255,255,255,0.22); padding:1.5px 6px; border-radius:6px; font-weight:600;">v3.1.0</span>
      <span style="font-size:9.5px; opacity:0.75; font-weight:400;">Alt+S</span>
    `;
    launcherBtn.title = 'คลิกเพื่อเปิด NextSGS (หรือกดคีย์ลัด Alt+S) / ลากเพื่อย้ายตำแหน่ง';
    document.body.appendChild(launcherBtn);
  }

  const minBtn = document.getElementById('sgs-min-btn');
  const closeBtn = document.getElementById('sgs-close-btn');
  const bodyContent = document.getElementById('sgs-body-content');

  function openPanel() {
    panel.style.display = 'block';
    if (launcherBtn) launcherBtn.style.display = 'none';
    try { localStorage.setItem('nextsgs_panel_hidden', 'false'); } catch (e) {}
  }

  function closePanel() {
    panel.style.display = 'none';
    if (launcherBtn) launcherBtn.style.display = 'flex';
    try { localStorage.setItem('nextsgs_panel_hidden', 'true'); } catch (e) {}
  }

  function togglePanel() {
    if (panel.style.display === 'none') {
      openPanel();
    } else {
      closePanel();
    }
  }

  // Draggable capsule with smart click detection (doesn't trigger click if dragged)
  makeDraggableLauncher(launcherBtn, openPanel);

  if (closeBtn) {
    closeBtn.onclick = (e) => {
      e.stopPropagation();
      closePanel();
    };
  }

  if (minBtn) {
    minBtn.onclick = (e) => {
      e.stopPropagation();
      if (bodyContent.style.display === 'none') {
        bodyContent.style.display = 'block';
        minBtn.innerText = '−';
        minBtn.title = 'ย่อเนื้อหา';
      } else {
        bodyContent.style.display = 'none';
        minBtn.innerText = '+';
        minBtn.title = 'ขยายเนื้อหา';
      }
    };
  }

  // Keyboard shortcut: Alt + S (support both English and Thai keyboard layout)
  document.addEventListener('keydown', (e) => {
    if (e.altKey && (e.code === 'KeyS' || e.key.toLowerCase() === 's')) {
      e.preventDefault();
      togglePanel();
    }
  });

  // Restore user's saved preference (hidden or visible)
  try {
    const isHidden = localStorage.getItem('nextsgs_panel_hidden') === 'true';
    if (isHidden) {
      closePanel();
    } else {
      openPanel();
    }
  } catch (e) {}

  initPanelLogic();
}

function initPanelLogic() {
  const dropArea = document.getElementById('sgs-drop-area');
  const fileInput = document.getElementById('sgs-file-input');
  const actions = document.getElementById('sgs-action-buttons');
  const fillAllBtn = document.getElementById('sgs-fill-all-btn');
  const fillStepBtn = document.getElementById('sgs-fill-step-btn');
  const qualQuickBtn = document.getElementById('sgs-btn-qual-quickfill');
  const litQuickBtn = document.getElementById('sgs-btn-lit-quickfill');
  const infoBox = document.getElementById('sgs-info-box');
  const refreshColsLink = document.getElementById('sgs-refresh-cols');
  const tableStatus = document.getElementById('sgs-table-status');

  let parsedData = null;
  let currentFileName = null;
  let sgsMatchedRows = [];
  let currentStepIndex = 0;
  let categorizedSgsCols = { preMidCols: [], midCol: 'Midterm', postMidCols: [], finalCol: 'Final', gradeCol: 'Gr' };
  let lastAppliedModeId = null;

  
    const settingsModal = document.getElementById("sgs-settings-modal");
    const closeSettings = document.getElementById("sgs-close-settings");
    const saveSettings = document.getElementById("sgs-save-settings-btn");
    const btnOpenQual = document.getElementById("btn-open-settings-qual");
    const btnOpenLit = document.getElementById("btn-open-settings-lit");

    function openSettings() {
      document.getElementById("cfg-mode-4").value = currentPolicy.mode4;
      document.getElementById("cfg-mode-2").value = currentPolicy.mode2;
      document.getElementById("cfg-mode-1").value = currentPolicy.mode1;
      document.getElementById("cfg-mode-0").value = currentPolicy.mode0;
      document.getElementById("cfg-q1-force").checked = currentPolicy.q1Force;
      document.getElementById("cfg-r-use-total").checked = currentPolicy.rUseTotal;
      document.getElementById("cfg-distribute").checked = currentPolicy.distribute;
      settingsModal.style.display = "flex";
    }

    if (btnOpenQual) btnOpenQual.onclick = openSettings;
    if (btnOpenLit) btnOpenLit.onclick = openSettings;
    if (closeSettings) closeSettings.onclick = () => settingsModal.style.display = "none";
    if (saveSettings) saveSettings.onclick = () => {
      currentPolicy.mode4 = parseInt(document.getElementById("cfg-mode-4").value, 10);
      currentPolicy.mode2 = parseInt(document.getElementById("cfg-mode-2").value, 10);
      currentPolicy.mode1 = parseInt(document.getElementById("cfg-mode-1").value, 10);
      currentPolicy.mode0 = parseInt(document.getElementById("cfg-mode-0").value, 10);
      currentPolicy.q1Force = document.getElementById("cfg-q1-force").checked;
      currentPolicy.rUseTotal = document.getElementById("cfg-r-use-total").checked;
      currentPolicy.distribute = document.getElementById("cfg-distribute").checked;
      savePolicy();
      settingsModal.style.display = "none";
      showToast("บันทึกการตั้งค่านโยบายเรียบร้อยแล้ว");
    };

    const mappingModal = document.getElementById("sgs-mapping-modal");
    const closeMapping = document.getElementById("sgs-close-mapping");
    const saveMapping = document.getElementById("sgs-save-mapping-btn");
    const btnOpenMapping = document.getElementById("btn-open-excel-map");

    function renderMappingUI() {
      if (!currentExcelHeaders || currentExcelHeaders.length === 0) return;
      const fields = [
        { key: "student_id", label: "รหัสประจำตัว" },
        { key: "name", label: "ชื่อ-สกุล" },
        { key: "pre_total", label: "ก่อนกลางภาค (รวมก้อนเดียว)" },
        { key: "midterm", label: "กลางภาค (สอบ)" },
        { key: "post_total", label: "หลังกลางภาค (รวมก้อนเดียว)" },
        { key: "final", label: "ปลายภาค (สอบ)" },
        { key: "total", label: "รวมคะแนนทั้งสิ้น" },
        { key: "grade", label: "เกรด" }
      ];
      const container = document.getElementById("sgs-mapping-fields");
      container.innerHTML = "";
      fields.forEach(f => {
        const div = document.createElement("div");
        div.style.display = "flex";
        div.style.justifyContent = "space-between";
        div.style.alignItems = "center";
        div.innerHTML = `<span>${f.label}:</span> <select id="map-sel-${f.key}" style="padding:2px; max-width:180px;"></select>`;
        const sel = div.querySelector("select");
        const optNone = document.createElement("option");
        optNone.value = "-1";
        optNone.text = "-- ไม่พบ / ไม่ใช้ --";
        sel.appendChild(optNone);
        currentExcelHeaders.forEach((h, idx) => {
          const opt = document.createElement("option");
          opt.value = idx;
          let letter = "";
          let temp = idx;
          while (temp >= 0) {
            letter = String.fromCharCode((temp % 26) + 65) + letter;
            temp = Math.floor(temp / 26) - 1;
          }
          opt.text = `คอลัมน์ ${letter} (${h ? h.substring(0, 15) : "ว่าง"})`;
          sel.appendChild(opt);
        });
        sel.value = currentExcelColMap[f.key];
        container.appendChild(div);
      });

      // หน่วยย่อยก่อนกลางภาค (Pre-mid Units)
      const preUnitsDiv = document.createElement("div");
      preUnitsDiv.style.marginTop = "10px";
      preUnitsDiv.style.background = "#f8fafc";
      preUnitsDiv.style.border = "1px solid #e2e8f0";
      preUnitsDiv.style.borderRadius = "8px";
      preUnitsDiv.style.padding = "8px 10px";
      preUnitsDiv.innerHTML = `
        <div style="font-weight:700; color:#1e293b; margin-bottom:4px; display:flex; justify-content:space-between; align-items:center;">
          <span>📦 คอลัมน์หน่วยย่อยก่อนกลางภาค:</span>
          <span id="map-pre-units-badge" style="color:#2563eb; font-weight:600; font-size:10px;"></span>
        </div>
        <div style="font-size:10px; color:#64748b; margin-bottom:6px;">ติ๊กคอลัมน์ใน Excel ที่เป็นคะแนนเก็บหน่วยย่อยก่อนกลางภาค:</div>
        <div id="map-pre-units-box" style="max-height:100px; overflow-y:auto; display:flex; flex-direction:column; gap:4px; background:#fff; border:1px solid #cbd5e1; border-radius:6px; padding:5px 8px;"></div>
      `;
      container.appendChild(preUnitsDiv);

      const preBox = preUnitsDiv.querySelector("#map-pre-units-box");
      const currentPre = new Set(currentExcelColMap.pre_units || []);
      currentExcelHeaders.forEach((h, idx) => {
        let letter = "";
        let temp = idx;
        while (temp >= 0) {
          letter = String.fromCharCode((temp % 26) + 65) + letter;
          temp = Math.floor(temp / 26) - 1;
        }
        const lbl = document.createElement("label");
        lbl.style.display = "flex";
        lbl.style.alignItems = "center";
        lbl.style.gap = "6px";
        lbl.style.cursor = "pointer";
        lbl.innerHTML = `<input type="checkbox" class="map-pre-unit-chk" value="${idx}" ${currentPre.has(idx) ? 'checked' : ''} /> <span><b>${letter}:</b> ${h ? h.substring(0, 25) : 'ว่าง'}</span>`;
        preBox.appendChild(lbl);
      });

      // หน่วยย่อยหลังกลางภาค (Post-mid Units)
      const postUnitsDiv = document.createElement("div");
      postUnitsDiv.style.marginTop = "8px";
      postUnitsDiv.style.background = "#f8fafc";
      postUnitsDiv.style.border = "1px solid #e2e8f0";
      postUnitsDiv.style.borderRadius = "8px";
      postUnitsDiv.style.padding = "8px 10px";
      postUnitsDiv.innerHTML = `
        <div style="font-weight:700; color:#1e293b; margin-bottom:4px; display:flex; justify-content:space-between; align-items:center;">
          <span>📦 คอลัมน์หน่วยย่อยหลังกลางภาค:</span>
          <span id="map-post-units-badge" style="color:#2563eb; font-weight:600; font-size:10px;"></span>
        </div>
        <div style="font-size:10px; color:#64748b; margin-bottom:6px;">ติ๊กคอลัมน์ใน Excel ที่เป็นคะแนนเก็บหน่วยย่อยหลังกลางภาค:</div>
        <div id="map-post-units-box" style="max-height:100px; overflow-y:auto; display:flex; flex-direction:column; gap:4px; background:#fff; border:1px solid #cbd5e1; border-radius:6px; padding:5px 8px;"></div>
      `;
      container.appendChild(postUnitsDiv);

      const postBox = postUnitsDiv.querySelector("#map-post-units-box");
      const currentPost = new Set(currentExcelColMap.post_units || []);
      currentExcelHeaders.forEach((h, idx) => {
        let letter = "";
        let temp = idx;
        while (temp >= 0) {
          letter = String.fromCharCode((temp % 26) + 65) + letter;
          temp = Math.floor(temp / 26) - 1;
        }
        const lbl = document.createElement("label");
        lbl.style.display = "flex";
        lbl.style.alignItems = "center";
        lbl.style.gap = "6px";
        lbl.style.cursor = "pointer";
        lbl.innerHTML = `<input type="checkbox" class="map-post-unit-chk" value="${idx}" ${currentPost.has(idx) ? 'checked' : ''} /> <span><b>${letter}:</b> ${h ? h.substring(0, 25) : 'ว่าง'}</span>`;
        postBox.appendChild(lbl);
      });

      const updateBadges = () => {
        const cPre = container.querySelectorAll('.map-pre-unit-chk:checked').length;
        const cPost = container.querySelectorAll('.map-post-unit-chk:checked').length;
        const bPre = preUnitsDiv.querySelector('#map-pre-units-badge');
        const bPost = postUnitsDiv.querySelector('#map-post-units-badge');
        if (bPre) bPre.innerText = `(เลือก ${cPre} คอลัมน์)`;
        if (bPost) bPost.innerText = `(เลือก ${cPost} คอลัมน์)`;
      };
      container.querySelectorAll('.map-pre-unit-chk, .map-post-unit-chk').forEach(cb => cb.onchange = updateBadges);
      updateBadges();

      mappingModal.style.display = "flex";
    }

    if (btnOpenMapping) btnOpenMapping.onclick = renderMappingUI;
    if (closeMapping) closeMapping.onclick = () => mappingModal.style.display = "none";
    if (saveMapping) saveMapping.onclick = () => {
      const keys = ["student_id", "name", "pre_total", "midterm", "post_total", "final", "total", "grade"];
      keys.forEach(k => {
        currentExcelColMap[k] = parseInt(document.getElementById(`map-sel-${k}`).value, 10);
      });
      currentExcelColMap.pre_units = Array.from(document.querySelectorAll('.map-pre-unit-chk:checked')).map(el => parseInt(el.value, 10));
      currentExcelColMap.post_units = Array.from(document.querySelectorAll('.map-post-unit-chk:checked')).map(el => parseInt(el.value, 10));

      parsedData = extractExcelData(currentExcelRows, currentExcelColMap);
      try {
        sessionStorage.setItem("nextsgs_cached_excel", JSON.stringify({
          filename: currentFileName,
          parsedData: parsedData,
          customMap: currentExcelColMap,
          rawRows: currentExcelRows,
          headers: currentExcelHeaders
        }));
      } catch(e) {}
      prepareSGSMapping(currentFileName, parsedData);
      mappingModal.style.display = "none";
      showToast("บันทึกการจับคู่คอลัมน์และหน่วยย่อยเรียบร้อยแล้ว");
    };

    if (qualQuickBtn) qualQuickBtn.onclick = () => quickFillActivePageMode();
  if (litQuickBtn) litQuickBtn.onclick = () => quickFillActivePageMode();

  function triggerFastSwitch(targetPage) {
    const subjDd = document.querySelector('select[name*="ClassSubjectIDFilter"]');
    const classDd = document.querySelector('select[name*="ClassSectionNoFilter"]');
    if (subjDd) sessionStorage.setItem('nextsgs_auto_subject', subjDd.value);
    if (classDd) sessionStorage.setItem('nextsgs_auto_class', classDd.value);
    window.location.href = targetPage;
  }

  const btnSwitchPostMid = document.getElementById('sgs-btn-switch-postmid');
  if (btnSwitchPostMid) btnSwitchPostMid.onclick = () => triggerFastSwitch('EditTblTranscripts2.aspx');

  window.applyCurrentPageModeUI = function() {
    const pageMode = detectPageMode();
    const badge = document.getElementById('sgs-mode-badge');
    const academicPanel = document.getElementById('sgs-academic-panel');
    const qualPanel = document.getElementById('sgs-qualities-panel');
    const litPanel = document.getElementById('sgs-literacy-panel');
    const openBox = document.getElementById('sgs-open-cols-indicator');

    if (pageMode === 'QUALITIES') {
      if (badge) badge.innerText = '🌟 คุณลักษณะอันพึงประสงค์ (8 ข้อ)';
      if (academicPanel) academicPanel.style.display = 'none';
      if (qualPanel) qualPanel.style.display = 'block';
      if (litPanel) litPanel.style.display = 'none';
      if (openBox) openBox.style.display = 'none';
      return;
    }

    if (pageMode === 'LITERACY') {
      if (badge) badge.innerText = '📖 อ่าน คิดวิเคราะห์ และเขียน (5 ข้อ)';
      if (academicPanel) academicPanel.style.display = 'none';
      if (qualPanel) qualPanel.style.display = 'none';
      if (litPanel) litPanel.style.display = 'block';
      if (openBox) openBox.style.display = 'none';
      return;
    }

    // ACADEMIC Mode
    if (academicPanel) academicPanel.style.display = 'block';
    if (qualPanel) qualPanel.style.display = 'none';
    if (litPanel) litPanel.style.display = 'none';
    const subMode = detectSgsPageSubMode();
    applyPageModeUI(subMode);
  };

  function applyPageModeUI(mode) {
    const badge = document.getElementById('sgs-mode-badge');
    if (badge) {
      badge.innerText = mode.badgeText;
    }

    const switchBox = document.getElementById('sgs-fast-switch-box');
    const btnSwitchPostMid = document.getElementById('sgs-btn-switch-postmid');

    if (switchBox) {
      if (mode.id === 'PRE_MID') {
        switchBox.style.display = 'block';
        if (btnSwitchPostMid) btnSwitchPostMid.style.display = 'flex';
      } else {
        switchBox.style.display = 'none';
      }
    }

    const rowPre = document.getElementById('row-premid-wrap');
    const rowMid = document.getElementById('row-midterm-wrap');
    const rowPost = document.getElementById('row-postmid-wrap');
    const rowFinal = document.getElementById('row-final-wrap');
    const rowRemark = document.getElementById('row-remark-wrap');

    // Show/hide rows appropriate for this mode
    if (mode.id === 'PRE_MID') {
      if (rowPre) rowPre.style.display = 'block';
      if (rowMid) rowMid.style.display = 'flex';
      if (rowPost) rowPost.style.display = 'none';
      if (rowFinal) rowFinal.style.display = 'none';
      if (rowRemark) rowRemark.style.display = 'none';
    } else if (mode.id === 'POST_MID') {
      if (rowPre) rowPre.style.display = 'none';
      if (rowMid) rowMid.style.display = 'none';
      if (rowPost) rowPost.style.display = 'block';
      if (rowFinal) rowFinal.style.display = 'flex';
      if (rowRemark) rowRemark.style.display = 'flex';
    } else {
      if (rowPre) rowPre.style.display = 'block';
      if (rowMid) rowMid.style.display = 'flex';
      if (rowPost) rowPost.style.display = 'block';
      if (rowFinal) rowFinal.style.display = 'flex';
      if (rowRemark) rowRemark.style.display = 'flex';
    }

    // Set default check states when mode changes or first time
    if (lastAppliedModeId !== mode.id) {
      lastAppliedModeId = mode.id;
      const chkPre = document.getElementById('chk-premid');
      const chkMid = document.getElementById('chk-midterm');
      const chkPost = document.getElementById('chk-postmid');
      const chkFinal = document.getElementById('chk-final');
      const chkRemark = document.getElementById('chk-remark');

      if (mode.id === 'PRE_MID') {
        if (chkPre) chkPre.checked = true;
        if (chkMid) chkMid.checked = true;
        if (chkPost) chkPost.checked = false;
        if (chkFinal) chkFinal.checked = false;
        if (chkRemark) chkRemark.checked = false;
      } else if (mode.id === 'POST_MID') {
        if (chkPre) chkPre.checked = false;
        if (chkMid) chkMid.checked = false;
        if (chkPost) chkPost.checked = true;
        if (chkFinal) chkFinal.checked = true;
        if (chkRemark) chkRemark.checked = true; // Auto fill ร, มส
      } else {
        if (chkPre) chkPre.checked = true;
        if (chkMid) chkMid.checked = true;
        if (chkPost) chkPost.checked = true;
        if (chkFinal) chkFinal.checked = true;
        if (chkRemark) chkRemark.checked = true; // Auto fill ร, มส
      }
    }
  }

  function scanAndPopulateDropdowns() {
    const pageMode = detectPageMode();
    window.applyCurrentPageModeUI();

    const studentRows = findAllStudentRows();
    const openBox = document.getElementById('sgs-open-cols-indicator');
    const openList = document.getElementById('sgs-open-cols-list');

    if (pageMode !== 'ACADEMIC') {
      if (openBox) openBox.style.display = 'none';
      if (tableStatus) {
        if (studentRows.length === 0) {
          const modName = pageMode === 'QUALITIES' ? 'คุณลักษณะอันพึงประสงค์' : 'การอ่าน คิดวิเคราะห์';
          tableStatus.innerHTML = `<span style="font-size:14px;">📋</span> <div><b>สถานะ:</b> โปรดเลือก "รายวิชา" และ "กลุ่มเรียน" ใน SGS เพื่อประเมิน${modName}</div>`;
          tableStatus.style.background = '#fffbeb';
          tableStatus.style.color = '#92400e';
          tableStatus.style.borderColor = '#fde68a';
          if (actions) actions.style.display = 'none';
        } else {
          const modName = pageMode === 'QUALITIES' ? 'คุณลักษณะอันพึงประสงค์ (Q1 - Q8)' : 'การอ่าน คิดวิเคราะห์ (L1 - L5)';
          tableStatus.innerHTML = `<span style="font-size:14px;">🟢</span> <div><b>ตาราง SGS พร้อม:</b> พบนักเรียน <b>${studentRows.length} คน</b> ในระบบ SGS พร้อมประเมิน${modName}</div>`;
          tableStatus.style.background = '#ecfdf5';
          tableStatus.style.color = '#065f46';
          tableStatus.style.borderColor = '#a7f3d0';
          if (actions) actions.style.display = 'block';
          if (fillStepBtn) fillStepBtn.innerText = `⏭️ หยอดทีละคน (คนที่ 1/${studentRows.length})`;
          if (fillAllBtn) fillAllBtn.onclick = () => fillAllRows();
          if (fillStepBtn) fillStepBtn.onclick = () => fillNextRow();
        }
      }
      return;
    }

    const initialMode = detectSgsPageSubMode();
    applyPageModeUI(initialMode);

    if (studentRows.length === 0) {
      if (tableStatus) {
        tableStatus.innerHTML = `<span style="font-size:14px;">📋</span> <div><b>สถานะ:</b> <span class="sgs-badge" style="background:#fef3c7; color:#92400e; border:1px solid #fde68a; font-size:9.5px; margin:0 2px;">${initialMode.label}</span> โปรดเลือก "รายวิชา" และ "กลุ่มเรียน" ใน SGS</div>`;
        tableStatus.style.background = '#fffbeb';
        tableStatus.style.color = '#92400e';
        tableStatus.style.borderColor = '#fde68a';
      }
      if (openBox) openBox.style.display = 'none';
      return;
    }

    const firstRow = studentRows[0];
    const availableCols = scanAllColumnsInRow(firstRow);
    const mode = detectSgsPageSubMode(availableCols);
    applyPageModeUI(mode);
    categorizedSgsCols = categorizeColumns(availableCols);

    if (tableStatus) {
      tableStatus.innerHTML = `<span style="font-size:14px;">✅</span> <div><b>พร้อมทำงาน:</b> <span class="sgs-badge sgs-badge-success" style="font-size:9.5px; margin:0 2px;">${mode.label}</span> ตรวจพบนักเรียน <b>${studentRows.length} คน</b> ในระบบ SGS</div>`;
      tableStatus.style.background = '#ecfdf5';
      tableStatus.style.color = '#065f46';
      tableStatus.style.borderColor = '#a7f3d0';
    }

    const openCols = availableCols.filter(c => !c.isLocked).map(c => `${c.suffix}${c.maxScore ? ` (เต็ม ${c.maxScore})` : ''}`);
    if (openBox && openList) {
      openBox.style.display = 'block';
      if (openCols.length > 0) {
        openList.innerHTML = `<div class="sgs-chip-container">${openCols.map(c => `<span class="sgs-chip">🟢 ${c}</span>`).join('')}</div>`;
        openBox.style.background = '#ffffff';
        openBox.style.borderColor = '#bbf7d0';
      } else {
        openList.innerHTML = '<div style="color:#b45309; font-size:10.5px; margin-top:3px;">🔒 ทุกช่องล็อกอยู่ (ระบบจะปลดล็อกหัวตารางให้อัตโนมัติเมื่อเริ่มหยอด)</div>';
        openBox.style.background = '#fffbeb';
        openBox.style.borderColor = '#fde68a';
      }
    }

    populateAcademicDropdowns(availableCols);
  }

  function populateAcademicDropdowns(cols) {
    const { preMidCols, midCol, postMidCols, finalCol, gradeCol } = categorizedSgsCols;

    const selMid = document.getElementById('map-midterm');
    if (selMid) {
      selMid.innerHTML = '';
      cols.filter(c => c.suffix === 'Midterm' || c.suffix.startsWith('S')).forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.suffix;
        opt.innerText = `${c.suffix}${c.maxScore ? ` (เต็ม ${c.maxScore})` : ''} ${c.isLocked ? '[🔒]' : '[🟢]'}`;
        selMid.appendChild(opt);
      });
      if (midCol) selMid.value = midCol;
    }

    const selPreSingle = document.getElementById('map-premid-single');
    if (selPreSingle) {
      selPreSingle.innerHTML = '';
      preMidCols.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.suffix;
        opt.innerText = `${c.suffix}${c.maxScore ? ` (เต็ม ${c.maxScore})` : ''} ${c.isLocked ? '[🔒]' : '[🟢]'}`;
        selPreSingle.appendChild(opt);
      });
      if (preMidCols.length > 0) selPreSingle.value = preMidCols[0].suffix;
    }

    const selPost = document.getElementById('map-postmid');
    if (selPost) {
      selPost.innerHTML = '<option value="">-- ไม่กรอกช่องนี้ --</option>';
      postMidCols.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.suffix;
        opt.innerText = `${c.suffix}${c.maxScore ? ` (เต็ม ${c.maxScore})` : ''} ${c.isLocked ? '[🔒]' : '[🟢]'}`;
        selPost.appendChild(opt);
      });
      if (postMidCols.length > 0) selPost.value = postMidCols[0].suffix;
    }

    const selFin = document.getElementById('map-final');
    if (selFin) {
      selFin.innerHTML = '<option value="">-- ไม่กรอกช่องนี้ --</option>';
      cols.filter(c => c.suffix === 'Final' || c.suffix.startsWith('S')).forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.suffix;
        opt.innerText = `${c.suffix}${c.maxScore ? ` (เต็ม ${c.maxScore})` : ''} ${c.isLocked ? '[🔒]' : '[🟢]'}`;
        selFin.appendChild(opt);
      });
      if (finalCol) selFin.value = finalCol;
    }
  }

  const radPreModes = document.querySelectorAll('input[name="rad-premid-mode"]');
  radPreModes.forEach(rad => {
    rad.onchange = () => {
      const unitsInfo = document.getElementById('premid-units-info');
      const selPreSingle = document.getElementById('map-premid-single');
      if (rad.value === 'UNITS') {
        if (unitsInfo) unitsInfo.style.display = 'block';
        if (selPreSingle) selPreSingle.disabled = true;
      } else {
        if (unitsInfo) unitsInfo.style.display = 'none';
        if (selPreSingle) selPreSingle.disabled = false;
      }
    };
  });

  const radPostModes = document.querySelectorAll('input[name="rad-postmid-mode"]');
  radPostModes.forEach(rad => {
    rad.onchange = () => {
      const unitsInfo = document.getElementById('postmid-units-info');
      const selPost = document.getElementById('map-postmid');
      if (rad.value === 'UNITS') {
        if (unitsInfo) unitsInfo.style.display = 'block';
        if (selPost) selPost.disabled = true;
      } else {
        if (unitsInfo) unitsInfo.style.display = 'none';
        if (selPost) selPost.disabled = false;
      }
    };
  });

  // Restore cached Excel data from sessionStorage across page loads in SGS
  try {
    const cachedStr = sessionStorage.getItem('nextsgs_cached_excel');
    if (cachedStr) {
      const cachedObj = JSON.parse(cachedStr);
      if (cachedObj && cachedObj.parsedData && cachedObj.parsedData.students &&
          cachedObj.parsedData.meta && cachedObj.parsedData.meta.parserVersion === 3) {
        parsedData = cachedObj.parsedData;
        currentFileName = cachedObj.filename || 'ไฟล์ ปพ.5 (จากหน้าที่แล้ว)';
      }
    }
  } catch (e) {}

  scanAndPopulateDropdowns();
  if (parsedData && currentFileName) {
    prepareSGSMapping(currentFileName, parsedData);
  }
  if (refreshColsLink) {
    refreshColsLink.onclick = (e) => {
      e.preventDefault();
      scanAndPopulateDropdowns();
    };
  }

  // Smart Auto-Watcher: Updates immediately when teacher changes class/section in SGS
  let lastKnownFingerprint = '';
  setInterval(() => {
    const currentRows = findAllStudentRows();
    const fp = currentRows.length === 0 ? 'EMPTY' : (currentRows.length + ':' + currentRows.slice(0, 3).map(r => {
      const info = extractStudentInfoFromRow(r);
      return (info.studentId || '') + '_' + (info.sgsName || '');
    }).join(';'));

    if (fp !== lastKnownFingerprint) {
      lastKnownFingerprint = fp;
      scanAndPopulateDropdowns();
      if (parsedData && currentFileName) {
        prepareSGSMapping(currentFileName, parsedData);
      }
    }
  }, 1000);

  dropArea.onclick = () => fileInput.click();
  ['dragenter', 'dragover'].forEach(n => {
    dropArea.addEventListener(n, (e) => { e.preventDefault(); dropArea.classList.add('dragover'); }, false);
  });
  ['dragleave', 'drop'].forEach(n => {
    dropArea.addEventListener(n, (e) => { e.preventDefault(); dropArea.classList.remove('dragover'); }, false);
  });
  dropArea.addEventListener('drop', (e) => {
    const files = e.dataTransfer.files;
    if (files.length > 0) handleFile(files[0]);
  }, false);
  fileInput.onchange = (e) => {
    if (e.target.files.length > 0) handleFile(e.target.files[0]);
  };

  function handleFile(file) {
      currentFileName = file.name;
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const data = new Uint8Array(e.target.result);
          const workbook = XLSX.read(data, { type: 'array' });
          const sheet = workbook.Sheets[workbook.SheetNames[0]];
          currentExcelRows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null });
          
          const guess = guessExcelColumns(currentExcelRows);
          currentExcelColMap = guess.colMap;
          currentExcelHeaders = guess.headers;
          
          parsedData = extractExcelData(currentExcelRows, currentExcelColMap);
          
          try {
            sessionStorage.setItem('nextsgs_cached_excel', JSON.stringify({
              filename: file.name,
              parsedData: parsedData,
              customMap: currentExcelColMap,
              rawRows: currentExcelRows,
              headers: currentExcelHeaders
            }));
          } catch (storageErr) {}
          prepareSGSMapping(file.name, parsedData);
          
          const btnOpenMapping = document.getElementById('btn-open-excel-map');
          if (btnOpenMapping) btnOpenMapping.style.display = 'inline-flex';
          
        } catch (err) {
          alert('อ่านไฟล์ล้มเหลว: ' + err.message);
        }
      };
      reader.readAsArrayBuffer(file);
    }
  function extractExcelData(rows, colMap) {
    const students = {};
    const hIdx = rows.findIndex(r => r && r.some(c => String(c).includes('เลขประจำตัว') || String(c).includes('รหัส')));
    const startRow = hIdx >= 0 ? hIdx + 1 : 1;

    for (let r = startRow; r < rows.length; r++) {
      const row = rows[r];
      if (!row) continue;
      const sid = cleanStudentIdValue(row[colMap.student_id]);
      if (sid && sid.length >= 4 && sid.length <= 6 && !isNaN(parseInt(sid, 10))) {
        let nameStr = String(row[colMap.name] || '').trim();
        let pre_total = (colMap.pre_total >= 0) ? String(row[colMap.pre_total] || '').trim() : '';
        let midterm = (colMap.midterm >= 0) ? String(row[colMap.midterm] || '').trim() : '';
        let post_total = (colMap.post_total >= 0) ? String(row[colMap.post_total] || '').trim() : '';
        let final = (colMap.final >= 0) ? String(row[colMap.final] || '').trim() : '';
        let total = (colMap.total >= 0) ? String(row[colMap.total] || '').trim() : '';
        let grade = (colMap.grade >= 0) ? String(row[colMap.grade] || '').trim() : '';

        const cleanScore = (val) => String(val === null || val === undefined ? '' : val).replace(/[^0-9.]/g, '');
        pre_total = cleanScore(pre_total);
        midterm = cleanScore(midterm);
        post_total = cleanScore(post_total);
        final = cleanScore(final);
        total = cleanScore(total);

        nameStr = nameStr.replace(/^(เด็กชาย|เด็กหญิง|นาย|นางสาว|ด\.ช\.|ด\.ญ\.)\s*/, '').trim();

        const preUnits = (colMap.pre_units || []).map((u, i) => {
          const colIdx = typeof u === 'object' ? u.col : u;
          const colName = typeof u === 'object' ? u.name : `หน่วยที่ ${i+1}`;
          return { name: colName, col: colIdx, val: cleanScore(row[colIdx]) };
        });

        const postUnits = (colMap.post_units || []).map((u, i) => {
          const colIdx = typeof u === 'object' ? u.col : u;
          const colName = typeof u === 'object' ? u.name : `หน่วยที่ ${i+1}`;
          return { name: colName, col: colIdx, val: cleanScore(row[colIdx]) };
        });

        // Smart Auto-Sum: ถ้าไม่มีช่องรวมใน Excel แต่มีหน่วยย่อย ระบบจะบวกรวมให้อัตโนมัติ
        if (!pre_total && preUnits.length > 0) {
          const sumPre = preUnits.reduce((acc, u) => acc + (parseFloat(u.val) || 0), 0);
          if (sumPre > 0) pre_total = String(sumPre);
        }
        if (!post_total && postUnits.length > 0) {
          const sumPost = postUnits.reduce((acc, u) => acc + (parseFloat(u.val) || 0), 0);
          if (sumPost > 0) post_total = String(sumPost);
        }
        if (!total) {
          const p = parseFloat(pre_total) || 0;
          const m = parseFloat(midterm) || 0;
          const po = parseFloat(post_total) || 0;
          const f = parseFloat(final) || 0;
          const sumAll = p + m + po + f;
          if (sumAll > 0) total = String(sumAll);
        }

        students[sid] = {
          id: sid,
          studentId: sid,
          name: nameStr,
          _ids: [sid],
          _names: [nameStr],
          pre_units: preUnits,
          pre_mid: pre_total,
          midterm: midterm,
          post_units: postUnits,
          post_mid: post_total,
          final: final,
          total: total,
          grade: grade
        };
      }
    }
    return {
      meta: {
        parserVersion: 3,
        colMap: colMap,
        headerRow: (rows[0] || []).slice(0, 25).map(v => (v === null || v === undefined) ? '' : String(v)),
        pre_units: colMap.pre_units || [],
        post_units: colMap.post_units || []
      },
      students: students
    };
  }

  function guessExcelColumns(rows) {
    if (rows.length < 4) return { colMap: {}, headers: [] };
    let hIdx = 0;
    for (let r = 0; r < Math.min(6, rows.length); r++) {
      const cells = (rows[r] || []).map(v => String(v === null || v === undefined ? '' : v).trim());
      if (cells.some(s => s.length < 30 && /เลขประจำตัว|ชื่อ\s*-?\s*(สกุล|นามสกุล)?$|^ชื่อ/.test(s))) { hIdx = r; break; }
    }
    const r1 = rows[hIdx] || [];
    const r2 = rows[hIdx + 1] || [];
    
    let currentH1 = null;
    const fullH1 = [];
    for (let i = 0; i < r1.length; i++) {
      const v = r1[i];
      if (v !== null && v !== undefined && String(v).trim()) currentH1 = String(v).trim();
      fullH1.push(currentH1 || '');
    }

    let colMap = {
      student_id: 1,
      name: 2,
      pre_units: [],
      pre_total: -1,
      midterm: -1,
      post_units: [],
      post_total: -1,
      final: -1,
      total: -1,
      grade: -1
    };

    let idSet = false, nameSet = false;
    for (let c = 0; c < fullH1.length; c++) {
      const h1 = fullH1[c] || '';
      const raw = String(r1[c] || '').trim();
      const h2 = String(r2[c] || '').trim();

      if (raw && raw.length < 30 && (/เลขประจำตัว/.test(raw) || (/รหัส/.test(raw) && !/วิชา/.test(raw)))) {
        if (!idSet) { colMap.student_id = c; idSet = true; }
      } else if (raw && raw.length < 30 && /ชื่อ/.test(raw) && !/วิชา|ครู/.test(raw)) {
        if (!nameSet) { colMap.name = c; nameSet = true; }
      } else if (h1.includes('ก่อนกลางภาค')) {
        if (h2.includes('รวม')) {
          colMap.pre_total = c;
        } else if (h2.includes('หน่วย') || h2.includes('ที่') || (h2 && !h2.includes('สอบ'))) {
          colMap.pre_units.push(c);
        }
      } else if (h1.includes('กลางภาค') && !h1.includes('ก่อน') && !h1.includes('หลัง')) {
        if (h2.includes('สอบ') || h2.includes('รวม') || colMap.midterm === -1) {
          colMap.midterm = c;
        }
      } else if (h1.includes('หลังกลางภาค')) {
        if (h2.includes('รวม')) {
          colMap.post_total = c;
        } else if (h2.includes('หน่วย') || h2.includes('ที่') || (h2 && !h2.includes('สอบ'))) {
          colMap.post_units.push(c);
        }
      } else if (h1.includes('ปลายภาค')) {
        if (h2.includes('สอบ') || h2.includes('รวม') || colMap.final === -1) {
          colMap.final = c;
        }
      } else if ((h1.includes('รวม') || h1.includes('คะแนนรวม') || h1.includes('รวมทั้งสิ้น')) && !h2 && !h1.includes('คุณลักษณะ') && !h1.includes('อ่าน') && !h1.includes('ก่อน') && !h1.includes('หลัง')) {
        colMap.total = c;
      } else if ((h1.includes('เกรด') || h1.includes('ระดับผลการเรียน') || h1.includes('ผลการเรียน') || h1.toLowerCase().includes('grade')) && !h1.includes('คุณลักษณะ') && !h1.includes('อ่าน')) {
        colMap.grade = c;
      }
    }

    if (colMap.grade === -1) {
      for (let c = fullH1.length - 1; c >= 0; c--) {
        if ((fullH1[c] || '').toLowerCase().includes('เกรด')) { colMap.grade = c; break; }
      }
    }
    if (colMap.total === -1) {
      for (let c = (colMap.grade > 0 ? colMap.grade - 1 : fullH1.length - 1); c >= 0; c--) {
        if ((fullH1[c] || '').toLowerCase().includes('รวม') && !fullH1[c].includes('ก่อน') && !fullH1[c].includes('หลัง') && !fullH1[c].includes('คุณลักษณะ') && !fullH1[c].includes('อ่าน')) { colMap.total = c; break; }
      }
    }

    if (colMap.pre_total === -1 && colMap.pre_units.length > 0) colMap.pre_total = 7;
    if (colMap.midterm === -1) colMap.midterm = 9;
    if (colMap.post_total === -1 && colMap.post_units.length > 0) colMap.post_total = 13;
    if (colMap.final === -1) colMap.final = 15;
    if (colMap.total === -1) colMap.total = 16;
    if (colMap.grade === -1) colMap.grade = 17;

    const countIds = (c) => {
      let count = 0;
      for (let r = hIdx + 1; r < rows.length; r++) {
        const v = rows[r] ? cleanStudentIdValue(rows[r][c]) : null;
        if (v && v.length >= 4 && v.length <= 6) count++;
      }
      return count;
    };
    
    let bestIdCol = colMap.student_id, bestIdCount = countIds(colMap.student_id);
    for (let c = 0; c < 15; c++) {
      const n = countIds(c);
      if (n > bestIdCount * 1.5 && n >= 3) { bestIdCol = c; bestIdCount = n; }
    }
    if (bestIdCol !== colMap.student_id) {
      colMap.student_id = bestIdCol;
      colMap.name = bestIdCol + 1;
    }

    const finalHeaders = r1.map((h, i) => {
       const h2 = r2[i] ? ' ' + r2[i] : '';
       return (h || fullH1[i] || '') + h2;
    });

    return { colMap, headers: finalHeaders };
  }
  function prepareSGSMapping(filename, parsed) {
    const students = parsed.students;
    sgsMatchedRows = [];
    currentStepIndex = 0;

    const trs = findAllStudentRows();
    const sgsStudentsFound = [];
    const nameMismatches = [];
    const matchedStudentIds = new Set();
    const sgsOnlyStudents = [];

    matchAllStudentRows(trs, parsed).forEach(({ tr, info, data: excelData, how }) => {
      if (info.studentId || info.sgsName) {
        sgsStudentsFound.push(info);
        if (excelData) {
          const hasMismatch = isNameMismatch(info.sgsName, excelData.name);
          if (hasMismatch) {
            nameMismatches.push({
              studentId: info.studentId || excelData.id,
              sgsName: info.sgsName,
              excelName: excelData.name,
              tr: tr
            });
            tr.style.backgroundColor = '#fef2f2'; // Soft pink alert
            tr.title = `⚠️ ${how === 'fuzzy' ? 'จับคู่จากชื่อที่ใกล้เคียง' : 'ชื่อไม่ตรงกัน'}: ใน SGS คือ "${info.sgsName}" แต่ใน Excel คือ "${excelData.name}" (รหัส ${excelData.id})`;
          } else {
            tr.style.backgroundColor = '';
            tr.title = '';
          }
          sgsMatchedRows.push({ tr, studentId: info.studentId || excelData.id, data: excelData, sgsName: info.sgsName, nameMismatch: hasMismatch });
          matchedStudentIds.add(excelData.id);
        } else {
          sgsOnlyStudents.push(info);
          tr.style.backgroundColor = '#fffbeb';
          tr.title = `⚠️ ไม่พบ [${info.studentId || '-'}] ${info.sgsName || ''} ในไฟล์ Excel`;
        }
      }
    });

    const excelStudentIds = Object.keys(students);
    const excelOnlyStudents = excelStudentIds
      .filter(id => !matchedStudentIds.has(id))
      .map(id => ({ studentId: id, name: students[id].name }));

    // Pre-flight Score Audit
    const chkMidterm = document.getElementById('chk-midterm')?.checked;
    const chkPreMid = document.getElementById('chk-premid')?.checked;
    const chkPostMid = document.getElementById('chk-postmid')?.checked;
    const chkFinal = document.getElementById('chk-final')?.checked;

    const midtermTarget = document.getElementById('map-midterm')?.value || 'Midterm';
    const preMidSingleTarget = document.getElementById('map-premid-single')?.value || 'S1';
    const postMidTarget = document.getElementById('map-postmid')?.value;
    const finalTarget = document.getElementById('map-final')?.value || 'Final';

    const maxMid = parseFloat(getHeaderInfoFor(midtermTarget).maxScore);
    const maxPre = parseFloat(getHeaderInfoFor(preMidSingleTarget).maxScore);
    const maxPost = postMidTarget ? parseFloat(getHeaderInfoFor(postMidTarget).maxScore) : NaN;
    const maxFin = parseFloat(getHeaderInfoFor(finalTarget).maxScore);

    const overScores = [];
    const missingScores = [];

    const activePageMode = detectPageMode();
    if (activePageMode === 'ACADEMIC') {
      sgsMatchedRows.forEach(item => {
        const stu = item.data;
        const sName = stu.name || item.sgsName || item.studentId;

        if (chkMidterm) {
          if (stu.midterm === null || stu.midterm === undefined || String(stu.midterm).trim() === '') {
            missingScores.push({ id: item.studentId, name: sName, col: 'กลางภาค (สอบ)' });
          } else if (!isNaN(maxMid) && parseFloat(stu.midterm) > maxMid) {
            overScores.push({ id: item.studentId, name: sName, col: `กลางภาค (กรอก ${stu.midterm} / เต็ม ${maxMid})` });
          }
        }

        if (chkPreMid) {
          if (stu.pre_mid === null || stu.pre_mid === undefined || String(stu.pre_mid).trim() === '') {
            missingScores.push({ id: item.studentId, name: sName, col: 'ก่อนกลางภาค (เก็บ)' });
          } else if (!isNaN(maxPre) && parseFloat(stu.pre_mid) > maxPre) {
            overScores.push({ id: item.studentId, name: sName, col: `ก่อนกลางภาค (กรอก ${stu.pre_mid} / เต็ม ${maxPre})` });
          }
        }

        if (chkPostMid && postMidTarget) {
          if (stu.post_mid === null || stu.post_mid === undefined || String(stu.post_mid).trim() === '') {
            missingScores.push({ id: item.studentId, name: sName, col: 'หลังกลางภาค (เก็บ)' });
          } else if (!isNaN(maxPost) && parseFloat(stu.post_mid) > maxPost) {
            overScores.push({ id: item.studentId, name: sName, col: `หลังกลางภาค (${stu.post_mid} / เต็ม ${maxPost})` });
          }
        }

        if (chkFinal) {
          if (stu.final === null || stu.final === undefined || String(stu.final).trim() === '') {
            missingScores.push({ id: item.studentId, name: sName, col: 'ปลายภาค (สอบ)' });
          } else if (!isNaN(maxFin) && parseFloat(stu.final) > maxFin) {
            overScores.push({ id: item.studentId, name: sName, col: `ปลายภาค (${stu.final} / เต็ม ${maxFin})` });
          }
        }
      });
    }

    const totalInExcel = Object.keys(students).length;
    const totalInSgs = sgsMatchedRows.length;
    actions.style.display = 'block';
    infoBox.style.display = 'block';

    const statusBadge = totalInSgs > 0 ? 'sgs-badge-success' : 'sgs-badge-danger';
    const preUnitsCount = parsed.meta.pre_units.length;
    let modeFeatureDesc = '';
    if (activePageMode === 'QUALITIES') {
      modeFeatureDesc = '• โหมด: คุณลักษณะอันพึงประสงค์ (8 ข้อ: วินัย, ใฝ่เรียนรู้, มุ่งมั่น, คุณธรรม)';
    } else if (activePageMode === 'LITERACY') {
      modeFeatureDesc = '• โหมด: การอ่าน คิดวิเคราะห์ และเขียน (5 ข้อ)';
    } else {
      const currentMode = detectSgsPageSubMode();
      if (currentMode.id === 'PRE_MID') {
        modeFeatureDesc = `• โหมด: ก่อนกลางภาค (คะแนนเก็บ ${preUnitsCount} หน่วย, สอบกลางภาคพร้อมหยอด)`;
      } else if (currentMode.id === 'POST_MID') {
        modeFeatureDesc = `• โหมด: หลังกลางภาค & ปลายภาค (คะแนนเก็บหลังกลางภาค, สอบปลายภาค, ร/มส พร้อมหยอด)`;
      } else {
        modeFeatureDesc = `• โหมด: ตลอดภาคเรียน (คะแนนเก็บ, สอบกลางภาค, สอบปลายภาค, ร/มส พร้อมหยอด)`;
      }
    }

    // Build Audit Summary Alerts
    let auditAlertsHtml = '';
    const hasAnyIssues = nameMismatches.length > 0 || overScores.length > 0 || sgsOnlyStudents.length > 0 || excelOnlyStudents.length > 0;

    if (!hasAnyIssues && totalInSgs > 0) {
      auditAlertsHtml = `
        <div style="margin-top:6px; padding:6px 9px; background:#ecfdf5; border:1px solid #a7f3d0; border-radius:8px; color:#065f46; font-size:10.5px; display:flex; align-items:center; gap:6px;">
          <span>✅</span> <div><b>ตรวจสอบผ่าน 100%:</b> รหัสนักเรียน ชื่อ-สกุล และคะแนนตรงกันสมบูรณ์</div>
        </div>
      `;
    } else {
      if (nameMismatches.length > 0) {
        auditAlertsHtml += `
          <div style="margin-top:5px; padding:6px 9px; background:#fef2f2; border:1px solid #fecaca; border-radius:8px; color:#991b1b; font-size:10.5px; display:flex; align-items:center; gap:6px;">
            <span>🚨</span> <div><b>พบชื่อไม่ตรงกัน ${nameMismatches.length} คน:</b> รหัสตรงกันแต่ชื่อใน SGS ไม่ตรงกับ Excel (แถวถูกไฮไลต์สีชมพู)</div>
          </div>
        `;
      }
      if (overScores.length > 0) {
        auditAlertsHtml += `
          <div style="margin-top:5px; padding:6px 9px; background:#fff7ed; border:1px solid #fed7aa; border-radius:8px; color:#9a3412; font-size:10.5px; display:flex; align-items:center; gap:6px;">
            <span>⚠️</span> <div><b>พบคะแนนเกินคะแนนเต็ม ${overScores.length} รายการ:</b> มีคะแนนสูงกว่าคะแนนเต็มของ SGS</div>
          </div>
        `;
      }
      if (sgsOnlyStudents.length > 0) {
        auditAlertsHtml += `
          <div style="margin-top:5px; padding:6px 9px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; color:#475569; font-size:10.5px;">
            👥 มีใน SGS แต่ไม่มีใน Excel: <b>${sgsOnlyStudents.length} คน</b>
          </div>
        `;
      }
      if (excelOnlyStudents.length > 0) {
        auditAlertsHtml += `
          <div style="margin-top:5px; padding:6px 9px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; color:#475569; font-size:10.5px;">
            📄 มีใน Excel แต่ไม่มีใน SGS: <b>${excelOnlyStudents.length} คน</b>
          </div>
        `;
      }
      if (missingScores.length > 0) {
        auditAlertsHtml += `
          <div style="margin-top:5px; padding:6px 9px; background:#eff6ff; border:1px solid #bfdbfe; border-radius:8px; color:#1e40af; font-size:10.5px;">
            ℹ️ พบช่องคะแนนว่าง (เช่น ขาดสอบ/ไม่มีคะแนน): <b>${missingScores.length} รายการ</b>
          </div>
        `;
      }
    }

    // Build Details Collapsible Section
    let detailsListHtml = '';
    if (nameMismatches.length > 0) {
      detailsListHtml += `<div style="font-weight:700; color:#991b1b; margin-top:4px;">🚨 รายชื่อที่ชื่อไม่ตรงกัน (${nameMismatches.length}):</div>`;
      nameMismatches.forEach(m => {
        detailsListHtml += `<div style="color:#7f1d1d; margin-left:8px;">• [${m.studentId}] SGS: <b>${m.sgsName || '-'}</b> ➔ Excel: <b>${m.excelName || '-'}</b></div>`;
      });
    }
    if (overScores.length > 0) {
      detailsListHtml += `<div style="font-weight:700; color:#9a3412; margin-top:6px;">⚠️ คะแนนที่เกินคะแนนเต็ม (${overScores.length}):</div>`;
      overScores.forEach(o => {
        detailsListHtml += `<div style="color:#7c2d12; margin-left:8px;">• [${o.id}] ${o.name}: ${o.col}</div>`;
      });
    }
    if (sgsOnlyStudents.length > 0) {
      detailsListHtml += `<div style="font-weight:700; color:#475569; margin-top:6px;">👥 นักเรียนที่มีใน SGS แต่ไม่มีใน Excel (${sgsOnlyStudents.length}):</div>`;
      sgsOnlyStudents.forEach(s => {
        detailsListHtml += `<div style="color:#334155; margin-left:8px;">• [${s.studentId}] ${s.sgsName || '-'}</div>`;
      });
    }
    if (excelOnlyStudents.length > 0) {
      detailsListHtml += `<div style="font-weight:700; color:#475569; margin-top:6px;">📄 นักเรียนที่มีใน Excel แต่ไม่มีใน SGS (${excelOnlyStudents.length}):</div>`;
      excelOnlyStudents.forEach(s => {
        detailsListHtml += `<div style="color:#334155; margin-left:8px;">• [${s.studentId}] ${s.name || '-'}</div>`;
      });
    }

    let detailsAccordionHtml = '';
    if (detailsListHtml) {
      detailsAccordionHtml = `
        <details style="margin-top:7px; background:#ffffff; border:1px solid #cbd5e1; border-radius:8px; padding:6px 9px; font-size:10.5px;">
          <summary style="font-weight:600; cursor:pointer; color:#2563eb; user-select:none;">
            🔍 คลิกดูรายชื่อและรายละเอียดข้อผิดพลาด
          </summary>
          <div style="margin-top:6px; max-height:160px; overflow-y:auto; line-height:1.45;">
            ${detailsListHtml}
          </div>
        </details>
      `;
    }

    infoBox.innerHTML = `
      <div style="font-weight:700; font-size:12px; margin-bottom: 7px; color:#0f172a; display:flex; align-items:center; justify-content:space-between;">
        <div style="display:flex; align-items:center; gap:6px;">
          <span>📊</span> <span title="${filename}">${filename.length > 25 ? filename.substring(0, 22) + '...' : filename}</span>
        </div>
        <button id="btn-open-excel-map" style="background:#e2e8f0; border:1px solid #cbd5e1; border-radius:6px; color:#0f172a; padding:3px 8px; font-size:10.5px; font-weight:600; cursor:pointer; margin-left:6px; display:inline-flex; align-items:center; gap:4px;">🛠️ ปรับคอลัมน์ Excel</button>
        <button id="sgs-clear-cache-btn" style="background:none; border:none; color:#ef4444; font-size:10px; cursor:pointer; text-decoration:underline; font-weight:600;">✕ นำไฟล์ออก</button>
      </div>
      <div style="display:grid; grid-template-columns: 1fr 1fr; gap:6px; margin-bottom:7px;">
        <div style="background:#f1f5f9; padding:6px 9px; border-radius:8px; font-size:10.5px; border:1px solid #e2e8f0;">
          👥 ใน Excel: <b style="color:#0f172a;">${totalInExcel} คน</b>
        </div>
        <div style="background:#f1f5f9; padding:6px 9px; border-radius:8px; font-size:10.5px; border:1px solid #e2e8f0;">
          🎯 ใน SGS: <b style="color:#0f172a;">${totalInSgs} คน</b>
        </div>
      </div>
      <div style="margin-bottom:5px; font-size:11px;">
        • จับคู่ตรงกัน: <span class="sgs-badge ${statusBadge}">${totalInSgs} คน</span>
      </div>
      <div style="font-size:10.5px; color:#475569; line-height:1.45; background:#f8fafc; padding:6px 8px; border-radius:7px; border:1px solid #e2e8f0;">
        ${modeFeatureDesc}
      </div>
      ${auditAlertsHtml}
      ${detailsAccordionHtml}
    `;

    const mapBtn = document.getElementById('btn-open-excel-map');
    if (mapBtn) {
      mapBtn.onclick = (e) => {
        e.stopPropagation();
        renderMappingUI();
      };
    }

    const clearBtn = document.getElementById('sgs-clear-cache-btn');
    if (clearBtn) {
      clearBtn.onclick = (e) => {
        e.stopPropagation();
        parsedData = null;
        currentFileName = null;
        sgsMatchedRows = [];
        try { sessionStorage.removeItem('nextsgs_cached_excel'); } catch (err) {}
        infoBox.style.display = 'none';
        actions.style.display = 'none';
        scanAndPopulateDropdowns();
        showToast('🗑️ นำไฟล์ออกเรียบร้อยแล้ว');
      };
    }

    if (totalInSgs === 0) {
      infoBox.insertAdjacentHTML('beforeend', `
        <div style="color:#b91c1c; background:#fef2f2; border:1px solid #fecaca; border-radius:8px; padding:8px 10px; margin-top:6px; font-size:11px; line-height:1.45;">
          <div style="font-weight:700; display:flex; align-items:center; gap:5px; margin-bottom:3px;">
            <span>⚠️</span> ไฟล์ ปพ.5 ไม่ตรงกับห้องเรียนนี้! (ตรงกัน 0/${trs.length} คน)
          </div>
          <div style="color:#7f1d1d;">ไฟล์ในระบบคือ: <b>${filename}</b></div>
          <div style="margin-top:4px;">กรุณาลากไฟล์ ปพ.5 ของห้องนี้มาวางแทน หรือกด <button id="sgs-prompt-clear-btn" style="background:#fee2e2; border:1px solid #fca5a5; border-radius:5px; color:#991b1b; padding:1.5px 7px; font-size:10.5px; font-weight:700; cursor:pointer;">✕ นำไฟล์นี้ออก</button> เพื่อเริ่มต้นใหม่ครับ</div>
        </div>
      `);
      const promptClear = document.getElementById('sgs-prompt-clear-btn');
      if (promptClear && clearBtn) {
        promptClear.onclick = clearBtn.onclick;
      }
    }

    fillStepBtn.innerText = `⏭️ หยอดทีละคน (คนที่ 1/${totalInSgs})`;

    // Diagnostic: show what the program actually read from both sides when matching is poor
    if (trs.length > 0 && totalInSgs < trs.length * 0.5) {
      const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
      const sgsSample = sgsStudentsFound.slice(0, 3).map(i =>
        `• รหัส <b>${esc(i.studentId || '-')}</b> | ชื่อ <b>${esc(i.sgsName || '-')}</b><br><span style="color:#94a3b8;">&nbsp;&nbsp;เลขในแถว: ${esc((i.allIds || []).join(', ') || '-')}</span>`).join('<br>');
      const exSample = Object.values(students).slice(0, 3).map(s =>
        `• รหัส <b>${esc(s.id)}</b> | ชื่อ <b>${esc(s.name || '-')}</b>`).join('<br>');
      const cm = (parsed.meta && parsed.meta.colMap) || {};
      const hdr = (parsed.meta && parsed.meta.headerRow) || [];
      const colLabel = (c) => (c >= 0 ? `คอลัมน์ ${String.fromCharCode(65 + c)}${hdr[c] ? ' "' + esc(hdr[c]).slice(0, 20) + '"' : ''}` : '-');
      infoBox.insertAdjacentHTML('beforeend', `
        <details open style="margin-top:7px; background:#f8fafc; border:1px dashed #94a3b8; border-radius:8px; padding:6px 9px; font-size:10.5px; line-height:1.45;">
          <summary style="font-weight:700; cursor:pointer; color:#334155;">🔎 ข้อมูลที่ระบบอ่านได้ (แคปหน้าจอส่วนนี้ส่งให้ผู้พัฒนาได้)</summary>
          <div style="margin-top:5px; color:#0f172a;"><b>จาก SGS</b> (${trs.length} แถว)</div>
          <div style="color:#334155;">${sgsSample || '-'}</div>
          <div style="margin-top:5px; color:#0f172a;"><b>จาก Excel</b> (${Object.keys(students).length} คน)</div>
          <div style="color:#334155;">${exSample || '-'}</div>
          <div style="margin-top:5px; color:#64748b;">เลขประจำตัว: ${colLabel(cm.student_id)} · ชื่อ: ${colLabel(cm.name)} · เกรด: ${colLabel(cm.grade)}</div>
        </details>
      `);
    }
    fillAllBtn.onclick = () => fillAllRows();
    fillStepBtn.onclick = () => fillNextRow();
  }

  let globalOverScoreCount = 0;

  function writeField(tr, targetSuffix, val) {
    if (!targetSuffix || val === null || val === undefined) {
      return { success: false, reason: 'ค่าคะแนนว่างหรือไม่ได้เลือกช่อง' };
    }

    let inp = tr.querySelector(`input[name$="$${targetSuffix}"]`) ||
              tr.querySelector(`input[name$="_${targetSuffix}"]`) ||
              tr.querySelector(`input[id$="_${targetSuffix}"]`);

    if (!inp) {
      const inps = Array.from(tr.querySelectorAll('input[type="text"], input[type="number"], select'));
      inp = inps.find(i => i.name && i.name.endsWith(targetSuffix));
    }

    if (!inp) {
      return { success: false, reason: `ไม่พบช่อง "${targetSuffix}" ในแถว` };
    }

    inp.disabled = false;
    inp.readOnly = false;

    // Check max score for academic columns
    if (!['ScoreTotal', 'TotalPercent', 'Gr', 'Grade', 'ReGr', 'RepeatGr', 'Remark'].includes(targetSuffix)) {
      const hInfo = getHeaderInfoFor(targetSuffix);
      const maxScore = parseFloat(hInfo.maxScore);
      const numVal = parseFloat(val);
      if (!isNaN(maxScore) && !isNaN(numVal) && numVal > maxScore) {
        inp.style.backgroundColor = '#fed7aa'; // Soft orange warning
        inp.title = `⚠️ คะแนน (${numVal}) เกินคะแนนเต็มที่ตั้งไว้ (${maxScore})`;
        globalOverScoreCount++;
      } else {
        inp.style.backgroundColor = 'MintCream';
        inp.title = '';
      }
    } else {
      inp.style.backgroundColor = 'MintCream';
      inp.title = '';
    }

    inp.value = val;
    try { inp.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
    try { inp.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}

    activateHeaderCheckboxFor(targetSuffix);
    return { success: true };
  }

  function fillAcademicRow(tr, stu) {
    const chkMidterm = document.getElementById('chk-midterm')?.checked;
    const chkPreMid = document.getElementById('chk-premid')?.checked;
    const chkPostMid = document.getElementById('chk-postmid')?.checked;
    const chkFinal = document.getElementById('chk-final')?.checked;

    const midtermTarget = document.getElementById('map-midterm')?.value || 'Midterm';
    const preMidMode = document.querySelector('input[name="rad-premid-mode"]:checked')?.value || 'SINGLE';
    const preMidSingleTarget = document.getElementById('map-premid-single')?.value || 'S1';
    const postMidTarget = document.getElementById('map-postmid')?.value;
    const finalTarget = document.getElementById('map-final')?.value || 'Final';

    const isSpecial = isSpecialStatus(stu.grade);
    let anyWritten = false;

    // 1. กลางภาค (สอบ)
    if (chkMidterm && midtermTarget) {
      const res = writeField(tr, midtermTarget, stu.midterm);
      if (res.success) anyWritten = true;
    }

    // 2. ก่อนกลางภาค (เก็บ)
    if (chkPreMid) {
      if (preMidMode === 'SINGLE') {
        const res = writeField(tr, preMidSingleTarget, stu.pre_mid);
        if (res.success) anyWritten = true;
      } else {
        const availableSgsPreCols = categorizedSgsCols.preMidCols;
        if (stu.pre_units && stu.pre_units.length > 0) {
          stu.pre_units.forEach((u, idx) => {
            if (idx < availableSgsPreCols.length) {
              const targetCol = availableSgsPreCols[idx].suffix;
              const res = writeField(tr, targetCol, u.val);
              if (res.success) anyWritten = true;
            }
          });
        }
      }
    }

    // 3. หลังกลางภาค (เก็บ)
    if (chkPostMid) {
      const postMidMode = document.querySelector('input[name="rad-postmid-mode"]:checked')?.value || 'SINGLE';
      if (postMidMode === 'SINGLE') {
        if (postMidTarget) {
          const res = writeField(tr, postMidTarget, stu.post_mid);
          if (res.success) anyWritten = true;
        }
      } else {
        const availableSgsPostCols = categorizedSgsCols.postMidCols;
        if (stu.post_units && stu.post_units.length > 0) {
          stu.post_units.forEach((u, idx) => {
            if (idx < availableSgsPostCols.length) {
              const targetCol = availableSgsPostCols[idx].suffix;
              const res = writeField(tr, targetCol, u.val);
              if (res.success) anyWritten = true;
            }
          });
        }
      }
    }

    // 4. ปลายภาค (สอบ)
    if (chkFinal && finalTarget) {
      const res = writeField(tr, finalTarget, stu.final);
      if (res.success) anyWritten = true;
    }

    // 5. หมายเหตุ ร, มส (ลงเฉพาะนักเรียนที่ติด ร หรือ มส เท่านั้น ไม่แตะต้องคนปกติ)
    const chkRemark = document.getElementById('chk-remark')?.checked;
    if (chkRemark && isSpecial) {
      const rawGradeStr = String(stu.grade || '').trim();
      const res = writeField(tr, 'Remark', rawGradeStr);
      if (res.success) anyWritten = true;
    }

    tr.classList.remove('sgs-highlight-row');
    void tr.offsetWidth;
    tr.classList.add('sgs-highlight-row');
    try {
      if (typeof tr.scrollIntoView === 'function') {
        tr.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } catch (e) {}
    return anyWritten;
  }

  function getStudentSeed(id) {
    let hash = 0;
    const str = String(id || '12345');
    for (let i = 0; i < str.length; i++) {
      hash = (hash * 31 + str.charCodeAt(i)) & 0xffffffff;
    }
    return Math.abs(hash);
  }

  function pseudoRand(seed, idx) {
    const x = Math.sin(seed + idx * 9973) * 10000;
    return x - Math.floor(x);
  }

  function calcMode(arr) {
    const counts = {};
    let maxCount = 0;
    let mode = arr[0];
    for (const v of arr) {
      counts[v] = (counts[v] || 0) + 1;
      if (counts[v] > maxCount || (counts[v] === maxCount && v > mode)) {
        maxCount = counts[v];
        mode = v;
      }
    }
    return mode;
  }

  function fillQualitiesRow(tr, stu) {
    const rawGrade = String((stu && stu.grade !== null && stu.grade !== undefined) ? stu.grade : '').trim();
    const studentId = (stu && stu.studentId) || (stu && stu.id) || '';
    const seed = getStudentSeed(studentId);
    
    let totalScore = stu ? stu.total : null;
    if (totalScore === null || totalScore === undefined || totalScore === '' || isNaN(totalScore)) {
      if (stu) {
        const sum = (parseFloat(stu.pre_mid) || 0) + (parseFloat(stu.midterm) || 0) + (parseFloat(stu.post_mid) || 0) + (parseFloat(stu.final) || 0);
        if (sum > 0) totalScore = sum;
      }
    }

    let effectiveGrade = rawGrade;
    if (rawGrade === 'ร' && currentPolicy.rUseTotal) {
      if (totalScore !== null && totalScore !== undefined && totalScore !== '' && !isNaN(totalScore)) {
        const calcG = calculateGrade(totalScore);
        if (calcG) effectiveGrade = calcG;
      }
    }

    let mode = currentPolicy.mode0;
    const gNum = parseFloat(effectiveGrade);
    if (!isNaN(gNum)) {
      if (gNum >= 3.0) mode = currentPolicy.mode4;
      else if (gNum >= 2.0) mode = currentPolicy.mode2;
      else if (gNum >= 1.0) mode = currentPolicy.mode1;
      else mode = currentPolicy.mode0;
    } else if (effectiveGrade === 'มส' || effectiveGrade === 'ขส' || effectiveGrade === 'มผ' || effectiveGrade === 'ร') {
      mode = currentPolicy.mode0;
    }

    const distribute = currentPolicy.distribute;
    let scores = Array(8).fill(mode);
    
    if (distribute && !isNaN(gNum) && gNum > 0) {
      const isMix = pseudoRandom(seed + 1) > 0.4;
      if (isMix) {
        let sprinkle = pseudoRandom(seed + 2) > 0.5 ? 2 : 1;
        const targetVal = Math.max(1, mode - 1);
        if (mode === 3 && gNum >= 3.5) sprinkle = 1;
        if (mode > 1 && sprinkle > 0) {
          let pos1 = Math.floor(pseudoRandom(seed + 3) * 7) + 1;
          scores[pos1] = targetVal;
          if (sprinkle > 1) {
            let pos2 = (pos1 + 2 + Math.floor(pseudoRandom(seed + 4) * 3)) % 7 + 1;
            scores[pos2] = targetVal;
          }
        }
      }
    }

    if (currentPolicy.q1Force) {
      const gStr = String(effectiveGrade).trim();
      if (gStr === '0' || gStr === 'มส' || gStr === 'ขส' || gStr === 'มผ') {
         scores[0] = currentPolicy.mode0;
      } else {
         scores[0] = 3;
      }
    }

    const inputs = tr.querySelectorAll('input[type="text"]:not([readonly]):not([disabled])');
    if (inputs.length === 8) {
      inputs.forEach((inp, i) => {
        inp.disabled = false;
        inp.readOnly = false;
        inp.value = scores[i];
      });
      return { success: true, count: 8 };
    }
    return { success: false, reason: 'NOT_FOUND' };
  }
  function fillLiteracyRow(tr, stu) {
    const rule = document.getElementById('sgs-lit-rule')?.value || 'BY_GRADE_NATURAL';
    const rawGrade = String((stu && stu.grade !== null && stu.grade !== undefined) ? stu.grade : '').trim();
    const studentId = (stu && stu.studentId) || (stu && stu.id) || '';
    const seed = getStudentSeed(studentId);
    const isNatural = rule === 'BY_GRADE_NATURAL' || rule === 'BY_GRADE';

    // หาคะแนนรวม (total score) สำหรับกรณีติด ร หรือกรณีไม่มีเกรด
    let totalScore = stu ? stu.total : null;
    if (totalScore === null || totalScore === undefined || totalScore === '' || isNaN(totalScore)) {
      if (stu) {
        const sum = (parseFloat(stu.pre_mid) || 0) +
                    (parseFloat(stu.midterm) || 0) +
                    (parseFloat(stu.post_mid) || 0) +
                    (parseFloat(stu.final) || 0);
        if (sum > 0) totalScore = sum;
      }
    }

    // กรณีติด "ร": ดูจากคะแนนรวมแทน โดยไม่บังคับเป็น 1 แต่ใช้กฎเดียวกับ 1 - 4
    let effectiveGrade = rawGrade;
    let isRWithScore = false;
    if (rawGrade === 'ร') {
      if (totalScore !== null && totalScore !== undefined && totalScore !== '' && !isNaN(totalScore)) {
        const calcG = calculateGrade(totalScore);
        if (calcG) {
          effectiveGrade = calcG;
          isRWithScore = true;
        }
      }
    } else if (!effectiveGrade || isNaN(parseFloat(effectiveGrade))) {
      // ถ้าไม่มีเกรด หรือเกรดไม่ใช่ตัวเลข (และไม่ใช่สถานะพิเศษ) ให้คำนวณจากคะแนนรวม
      if (totalScore !== null && totalScore !== undefined && totalScore !== '' && !isNaN(totalScore)) {
        const calcG = calculateGrade(totalScore);
        if (calcG) effectiveGrade = calcG;
      }
    }

    const remarkInp = tr.querySelector('input[name*="Remark"]') || tr.querySelector('input[id*="Remark"]');
    const remarkVal = (remarkInp ? remarkInp.value : '').trim();
    const isSpecial = (!isRWithScore && (rawGrade === 'ร' || remarkVal === 'ร')) ||
                      ['0', 'มส', 'มผ', 'ขส'].includes(effectiveGrade) ||
                      ['0', 'มส', 'มผ', 'ขส'].includes(remarkVal) ||
                      (parseFloat(effectiveGrade) === 0);

    let scores = {};
    if (rule === 'ALL_3') {
      for (let i = 1; i <= 5; i++) scores[i] = 3;
      scores['grade'] = 3;
    } else if (rule === 'ALL_2') {
      for (let i = 1; i <= 5; i++) scores[i] = 2;
      scores['grade'] = 2;
    } else {
      if (isSpecial) {
        // กรณีพิเศษ (ติด 0, มส, มผ, ขส หรือ ร ที่ไม่มีคะแนนรวม): ทุกข้อได้ 1 หมดทุกช่อง!
        for (let i = 1; i <= 5; i++) scores[i] = 1;
        scores['grade'] = (effectiveGrade === 'มผ' || remarkVal === 'มผ') ? 0 : 1;
      } else {
        const numG = parseFloat(effectiveGrade);
        if (!isNaN(numG)) {
          if (numG >= 4.0) {
            // เกรด 4.0: ได้ 3 เป็นหลัก (3-4 ข้อ), มี 2 ปน 1-2 ข้อ (ฐานนิยม = 3 ชัดเจน ไม่ดูรูด 3 ล้วน)
            for (let i = 1; i <= 5; i++) scores[i] = 3;
            if (isNatural) {
              const totalNum = parseFloat(totalScore) || 80;
              if (totalNum >= 92) {
                if (pseudoRand(seed, 70) < 0.4) {
                  scores[pseudoRand(seed, 71) < 0.5 ? 3 : 4] = 2;
                }
              } else {
                scores[pseudoRand(seed, 72) < 0.5 ? 3 : 4] = 2;
                if (pseudoRand(seed, 73) < 0.45) {
                  scores[pseudoRand(seed, 74) < 0.5 ? 2 : 5] = 2;
                }
              }
            }
          } else if (numG >= 3.5) {
            // เกรด 3.5: ได้ 3 จำนวน 3-4 ข้อ, มี 2 ปน 1-2 ข้อ (ฐานนิยม = 3 ชัดเจน)
            for (let i = 1; i <= 5; i++) scores[i] = 3;
            if (isNatural) {
              scores[3] = 2;
              if (pseudoRand(seed, 81) < 0.6) {
                scores[4] = 2;
              }
            } else {
              scores[3] = 2;
            }
          } else if (numG >= 3.0) {
            // เกรด 3.0: ได้ 3 จำนวน 3 ข้อ, มี 2 ปน 2 ข้อ (ฐานนิยม = 3 ชัดเจน ไม่หนัก 3 เกินไป)
            for (let i = 1; i <= 5; i++) scores[i] = 3;
            if (isNatural) {
              scores[3] = 2;
              scores[4] = 2;
            } else {
              scores[3] = 2;
              scores[4] = 2;
            }
          } else if (numG >= 2.5) {
            // เกรด 2.5: ส่วนใหญ่ 2 (ฐานนิยม = 2)
            for (let i = 1; i <= 5; i++) scores[i] = 2;
            if (isNatural) {
              if (pseudoRand(seed, 101) < 0.5) scores[1] = 3;
              if (pseudoRand(seed, 102) < 0.4) scores[5] = 3;
            } else {
              scores[1] = 3;
            }
          } else if (numG >= 2.0) {
            // เกรด 2.0: ฐานนิยม = 2
            for (let i = 1; i <= 5; i++) scores[i] = 2;
            if (isNatural && pseudoRand(seed, 111) < 0.25) {
              scores[1] = 3;
            }
          } else if (numG >= 1.0) {
            // เกรด 1.0 - 1.5: ฐานนิยม = 2
            for (let i = 1; i <= 5; i++) scores[i] = 2;
            if (isNatural && numG === 1.0 && pseudoRand(seed, 121) < 0.35) {
              scores[3] = 1;
            }
          } else {
            // เกรด 0: ได้ 1 หมดทุกข้อทุกช่อง!
            for (let i = 1; i <= 5; i++) scores[i] = 1;
          }
          scores['grade'] = calcMode([scores[1], scores[2], scores[3], scores[4], scores[5]]);
        } else {
          for (let i = 1; i <= 5; i++) scores[i] = 3;
          scores['grade'] = 3;
        }
      }
    }

    let anyWritten = false;
    for (let i = 1; i <= 5; i++) {
      const res = writeField(tr, `L${i}`, scores[i]);
      if (res.success) anyWritten = true;
    }
    const resG = writeField(tr, 'LGrade', scores['grade']);
    if (resG.success) anyWritten = true;

    tr.classList.remove('sgs-highlight-row');
    void tr.offsetWidth;
    tr.classList.add('sgs-highlight-row');
    try {
      if (typeof tr.scrollIntoView === 'function') {
        tr.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } catch (e) {}
    return anyWritten;
  }

  function ensureMatchedRowsForActiveMode() {
    const pageMode = detectPageMode();
    if (pageMode === 'QUALITIES' || pageMode === 'LITERACY') {
      const studentRows = findAllStudentRows();
      const hasExcelData = parsedData && parsedData.students && Object.keys(parsedData.students).length > 0;
      const rule = pageMode === 'QUALITIES' 
        ? (document.getElementById('sgs-qual-rule')?.value || 'BY_GRADE_NATURAL')
        : (document.getElementById('sgs-lit-rule')?.value || 'BY_GRADE_NATURAL');

      sgsMatchedRows = [];
      const matched = hasExcelData ? matchAllStudentRows(studentRows, parsedData) : studentRows.map(tr => ({ tr, info: extractStudentInfoFromRow(tr), data: null }));
      matched.forEach(({ tr, info, data }) => {
        let stuData = data || null;
        if (!stuData && (rule === 'ALL_3' || rule === 'ALL_2')) {
          stuData = { studentId: info.studentId, name: info.sgsName, grade: rule === 'ALL_3' ? '4' : '2' };
        }
        if (stuData) {
          sgsMatchedRows.push({
            tr: tr,
            studentId: info.studentId || stuData.id,
            sgsName: info.sgsName || stuData.name,
            data: stuData
          });
        } else {
          tr.style.backgroundColor = '#fffbeb';
          tr.title = `⚠️ ข้าม: ไม่พบรายชื่อ [${info.studentId || ''}] ${info.sgsName || ''} ในไฟล์ Excel ปพ.5`;
        }
      });
      currentStepIndex = 0;
    }
  }

  function quickFillActivePageMode() {
    const pageMode = detectPageMode();
    if (pageMode !== 'QUALITIES' && pageMode !== 'LITERACY') return;

    const studentRows = findAllStudentRows();
    if (studentRows.length === 0) {
      alert('ไม่พบแถวนักเรียนในตาราง SGS กรุณาเลือกรายวิชาและกลุ่มเรียนก่อนครับ');
      return;
    }

    const rule = pageMode === 'QUALITIES' 
      ? (document.getElementById('sgs-qual-rule')?.value || 'BY_GRADE_NATURAL')
      : (document.getElementById('sgs-lit-rule')?.value || 'BY_GRADE_NATURAL');

    const hasExcelData = parsedData && parsedData.students && Object.keys(parsedData.students).length > 0;

    if (rule.startsWith('BY_GRADE') && !hasExcelData) {
      alert('⚠️ ยังไม่มีข้อมูลเกรดจากไฟล์ NextSchool (Excel)!\n\nในหน้า SGS หน้านี้มีเฉพาะช่องประเมิน แต่ไม่มีข้อมูลคะแนนหรือเกรดของนักเรียนอยู่ในระบบ SGS\n\n💡 วิธีแก้ไข:\n1. ลากไฟล์ ปพ.5 (Excel) จาก NextSchool มาวางในกรอบ "คลิกเลือกไฟล์ หรือลากไฟล์ ปพ.5 มาวาง" ด้านบน เพื่อให้ระบบนำเกรดจริงมาประเมินแยก 3, 2, 1 ตามรายคน\n2. หรือหากต้องการให้ทุกคนได้ระดับเดียวกันทันทีโดยไม่ต้องใช้ไฟล์ ให้เปลี่ยนตัวเลือกเกณฑ์ประเมินด้านบนเป็น "ให้ระดับ 3 ทุกข้อทุกคน" หรือ "ให้ระดับ 2 ทุกข้อทุกคน" ครับ');
      return;
    }

    // Separate matched and unmatched students
    const matchedItems = [];
    const skippedItems = [];

    const matchedList = hasExcelData ? matchAllStudentRows(studentRows, parsedData) : studentRows.map(tr => ({ tr, info: extractStudentInfoFromRow(tr), data: null }));
    matchedList.forEach(({ tr, info, data }) => {
      let stuData = data || null;

      // Only synthesize if user explicitly chose pure ALL_3 or ALL_2 without Excel
      if (!stuData && (rule === 'ALL_3' || rule === 'ALL_2')) {
        stuData = { studentId: info.studentId, name: info.sgsName, grade: rule === 'ALL_3' ? '4' : '2' };
      }

      if (stuData) {
        matchedItems.push({ tr, info, stuData });
      } else {
        skippedItems.push({ tr, info });
      }
    });

    if (hasExcelData && matchedItems.length === 0) {
      alert(`⚠️ ไม่พบรายชื่อนักเรียนที่ตรงกับไฟล์ Excel ในห้องนี้เลย!\n\nไฟล์ ปพ.5 ในระบบคือ: "${currentFileName || 'ไม่ระบุชื่อ'}"\nซึ่งอาจเป็นคนละห้องกับที่เลือกไว้ใน SGS\n\n💡 กรุณาลากไฟล์ ปพ.5 ของห้องนี้มาวางใหม่ หรือกดปุ่ม "✕ นำไฟล์ออก" ด้านบนครับ`);
      return;
    }

    if (hasExcelData && studentRows.length >= 5 && (matchedItems.length / studentRows.length) < 0.3) {
      const pct = Math.round((matchedItems.length / studentRows.length) * 100);
      const proceed = confirm(`⚠️ พบนักเรียนตรงกับไฟล์เพียง ${matchedItems.length} จาก ${studentRows.length} คน (${pct}%)\n\nไฟล์ "${currentFileName || ''}" อาจเป็นของห้องอื่น คุณต้องการหยอดเฉพาะคนที่ตรงกัน หรือยกเลิกเพื่อเปลี่ยนไฟล์?`);
      if (!proceed) return;
    }

    let successCount = 0;
    matchedItems.forEach(item => {
      let ok = false;
      if (pageMode === 'QUALITIES') ok = fillQualitiesRow(item.tr, item.stuData);
      else if (pageMode === 'LITERACY') ok = fillLiteracyRow(item.tr, item.stuData);
      if (ok) successCount++;
    });

    // Handle skipped students: DO NOT TOUCH inputs, highlight warning, add tooltip
    skippedItems.forEach(item => {
      item.tr.style.backgroundColor = '#fffbeb'; // soft amber
      item.tr.title = `⚠️ ข้าม: ไม่พบรายชื่อ [${item.info.studentId || ''}] ${item.info.sgsName || ''} ในไฟล์ Excel ปพ.5`;
      item.tr.classList.remove('sgs-highlight-row');
    });

    const modeName = pageMode === 'QUALITIES' ? 'คุณลักษณะอันพึงประสงค์ (8 ข้อ)' : 'การอ่าน คิดวิเคราะห์ (5 ข้อ)';
    const skipMsg = skippedItems.length > 0 ? ` (ข้าม ${skippedItems.length} คนที่ไม่พบใน Excel)` : '';
    showToast(`🎉 หยอด${modeName} สำเร็จ ${successCount} / ${studentRows.length} คน!${skipMsg}`);

    if (infoBox) {
      infoBox.style.display = 'block';
      const q1BaseVal = document.getElementById('sgs-qual-q1-base')?.value || '3';
      const q1SpecialVal = document.getElementById('sgs-qual-q1-special')?.value || '2';
      const isNat = rule.includes('NATURAL');
      const ruleText = pageMode === 'QUALITIES'
        ? `• <b>เกณฑ์:</b> ${isNat ? 'กระจายคะแนนธรรมชาติเนียนตา (ไม่ดูรูด)' : 'คำนวณตามเกรด'}<br>• <b>ข้อ 1 รักชาติ:</b> ได้ระดับ ${q1BaseVal} เสมอ รวมถึงคนติด ร (ยกเว้น 0 / มส / ขส ได้ 1)<br>• <b>กรณีติด ร:</b> คำนวณจากคะแนนรวมจริงตามเกณฑ์ 1–4<br>• สรุปผล QGrade และติ๊กหัวตารางเรียบร้อย`
        : `• <b>เกณฑ์:</b> ${isNat ? 'กระจายคะแนนธรรมชาติเนียนตา (ไม่ดูรูด)' : 'คำนวณตามเกรด'}<br>• <b>กรณีติด ร:</b> คำนวณจากคะแนนรวมจริงตามเกณฑ์ 1–4<br>• สรุปผล LGrade และติ๊กหัวตารางเรียบร้อย`;

      let skippedSectionHtml = '';
      if (skippedItems.length > 0) {
        skippedSectionHtml = `
          <div style="margin-top:6px; padding:6px 9px; background:#fffbeb; border:1px solid #fde68a; border-radius:8px; color:#92400e; font-size:10.5px;">
            ⚠️ <b>ข้ามไม่หยอด ${skippedItems.length} คน:</b> ไม่พบรายชื่อในไฟล์ Excel ปพ.5 (แถวถูกมาร์กสีเหลืองอ่อนเพื่อความปลอดภัย ไม่ถูกแตะต้อง)
            <details style="margin-top:4px;">
              <summary style="cursor:pointer; font-weight:600; color:#b45309;">คลิกดูรายชื่อที่ถูกข้าม (${skippedItems.length} คน)</summary>
              <div style="margin-top:4px; max-height:80px; overflow-y:auto; line-height:1.45; color:#78350f;">
                ${skippedItems.map(s => `• [${s.info.studentId || '-'}] ${s.info.sgsName || 'ไม่ทราบชื่อ'}`).join('<br>')}
              </div>
            </details>
          </div>
        `;
      }

      infoBox.innerHTML = `
        <div style="margin-top: 6px; padding: 10px 12px; background: linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%); border: 1px solid #a7f3d0; border-radius: 10px; color: #065f46;">
          <div style="font-weight: 700; font-size: 12px; display:flex; align-items:center; gap:6px;">
            <span>🎉</span> หยอด${modeName} สำเร็จ ${successCount} คน (จากทั้งหมด ${studentRows.length} คน)
          </div>
          <div style="font-size: 10.5px; font-weight: 500; color: #047857; margin-top: 4px; line-height: 1.45;">
            ${ruleText}<br>
            • ตรวจทานความถูกต้อง แล้วกด <b>"บันทึกข้อมูล"</b> ใน SGS ได้ทันทีครับ
          </div>
        </div>
        ${skippedSectionHtml}
      `;
    }
  }

  function fillAllRows() {
    const pageMode = detectPageMode();
    globalOverScoreCount = 0;
    let successCount = 0;

    if (pageMode === 'QUALITIES' || pageMode === 'LITERACY') {
      quickFillActivePageMode();
      return;
    }

    if (sgsMatchedRows.length === 0) {
      alert(`⚠️ ไม่พบนักเรียนที่ตรงกับไฟล์ Excel ในห้องนี้เลย!\n\nไฟล์ ปพ.5 ในระบบคือ: "${currentFileName || ''}"\nอาจเป็นไฟล์ของห้องอื่น กรุณาวางไฟล์ ปพ.5 ของห้องนี้ก่อนกดหยอดครับ`);
      return;
    }

    sgsMatchedRows.forEach(item => {
      let ok = false;
      if (pageMode === 'ACADEMIC') ok = fillAcademicRow(item.tr, item.data);
      if (ok) successCount++;
    });

    let warningHtml = '';
    if (globalOverScoreCount > 0) {
      warningHtml = `
        <div style="margin-top:7px; padding:8px 10px; background:#fff7ed; border:1px solid #fdba74; border-radius:9px; color:#c2410c; font-size:10.5px; line-height:1.4;">
          ⚠️ <b>แจ้งเตือนคะแนนเกิน:</b> พบ <b>${globalOverScoreCount} ช่อง</b> ที่มีคะแนนเกินคะแนนเต็มของ SGS (ช่องถูกไฮไลต์สีส้ม) โปรดตรวจทานก่อนกดบันทึก
        </div>
      `;
    }

    const modeName = pageMode === 'QUALITIES' ? 'คุณลักษณะอันพึงประสงค์ (8 ข้อ)' : (pageMode === 'LITERACY' ? 'การอ่าน คิดวิเคราะห์ (5 ข้อ)' : 'คะแนนรายวิชา');

    infoBox.innerHTML += `
      <div style="margin-top: 9px; padding: 10px 12px; background: linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%); border: 1px solid #a7f3d0; border-radius: 10px; color: #065f46;">
        <div style="font-weight: 700; font-size: 12px; display:flex; align-items:center; gap:6px;">
          <span>🎉</span> หยอด${modeName}สำเร็จ ${successCount} / ${sgsMatchedRows.length} คน!
        </div>
        <div style="font-size: 10.5px; font-weight: 500; color: #047857; margin-top: 4px; line-height: 1.45;">
          • ติ๊กเลือกหัวตารางและใส่คะแนนเรียบร้อย<br>
          • ตรวจสอบความถูกต้อง แล้วกด <b>"บันทึกข้อมูล"</b> ใน SGS ได้เลยครับ
        </div>
      </div>
      ${warningHtml}
    `;
  }

  function fillNextRow() {
    const pageMode = detectPageMode();
    if ((pageMode === 'QUALITIES' || pageMode === 'LITERACY') && sgsMatchedRows.length === 0) {
      ensureMatchedRowsForActiveMode();
    }
    if (sgsMatchedRows.length === 0) {
      alert('⚠️ ไม่พบรายชื่อนักเรียนที่ตรงกับไฟล์ Excel ในห้องนี้เลย!\n\nกรุณาวางไฟล์ ปพ.5 ของห้องนี้ก่อนครับ');
      return;
    }
    if (currentStepIndex >= sgsMatchedRows.length) {
      alert('หยอดครบทุกคนที่ตรงกับไฟล์แล้ว!');
      return;
    }
    const currentItem = sgsMatchedRows[currentStepIndex];
    if (pageMode === 'ACADEMIC') fillAcademicRow(currentItem.tr, currentItem.data);
    else if (pageMode === 'QUALITIES') fillQualitiesRow(currentItem.tr, currentItem.data);
    else if (pageMode === 'LITERACY') fillLiteracyRow(currentItem.tr, currentItem.data);
    currentStepIndex++;
    if (currentStepIndex < sgsMatchedRows.length) {
      const nextStudent = sgsMatchedRows[currentStepIndex];
      const sName = (nextStudent.data && nextStudent.data.name) || nextStudent.sgsName || '';
      fillStepBtn.innerText = `⏭️ หยอดคนถัดไป (${currentStepIndex + 1}/${sgsMatchedRows.length}) : ${sName.substring(0, 15)}...`;
    } else {
      fillStepBtn.innerText = '🎉 หยอดครบ 100% แล้ว!';
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAutoFill);
} else {
  initAutoFill();
}

// ตรวจสอบสถานะหน้าแบบต่อเนื่อง (รองรับกรณีเปลี่ยนหน้าแบบ AJAX หรือ SPA ภายใน SGS)
setInterval(() => {
  const mode = detectPageMode();
  const panel = document.getElementById('sgs-autofill-panel');
  const launcher = document.getElementById('sgs-launcher-btn');

  if (mode === 'UNKNOWN') {
    // ถ้าออกจากหน้ากรอกเกรด ให้ซ่อนหน้าต่างและปุ่มลอยทั้งหมดทันที
    if (panel && panel.style.display !== 'none') {
      panel.style.display = 'none';
    }
    if (launcher && launcher.style.display !== 'none') {
      launcher.style.display = 'none';
    }
  } else {
    if (!panel) {
      initAutoFill();
    } else {
      const isHidden = localStorage.getItem('nextsgs_panel_hidden') === 'true';
      if (panel.style.display === 'none' && (!launcher || launcher.style.display === 'none')) {
        if (isHidden) {
          if (launcher) launcher.style.display = 'flex';
        } else {
          panel.style.display = 'block';
        }
      }
      if (typeof window.applyCurrentPageModeUI === 'function') {
        window.applyCurrentPageModeUI();
      }
    }
  }
}, 1000);
