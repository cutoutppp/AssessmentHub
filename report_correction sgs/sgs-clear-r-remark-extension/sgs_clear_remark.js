// sgs_clear_remark.js - ระบบลบช่อง Remark แก้ "ร" ใน SGS อัตโนมัติ + ตัดสินสถานะตามเกรดช่อง 8 (มีเกรด -> ซิงค์แล้ว / ได้ 0 -> รอแก้ไข)
// ดึงข้อมูลจากชีต นักเรียนติด_ร (gid=987654321) | สำหรับโรงเรียนพัฒนานิคม

(function () {
  if (window !== window.top) return;
  if (window.__NEXTSGS_CLEAR_REMARK_INITIALIZED__) {
    if (typeof window.openNextSgsClearRemarkModal === 'function') {
      window.openNextSgsClearRemarkModal();
    }
    return;
  }
  window.__NEXTSGS_CLEAR_REMARK_INITIALIZED__ = true;

  const DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbx8fjFhCFgUpyrU05_xAon8yan5bOmHK-tardnunLyWJMOrGepFBtrjhCe3vw4cqq3ZFg/exec';
  const SHEET_ID = '1vfAjcf9whhVHVu_u4d-6yxyFNKIiTQ715Stz-yfRA4M';
  const R_RECORDS_GID = '987654321';
  const SGS_LOG_GID = '655756370';
  const LOCAL_CLEARED_CACHE_KEY = 'nextsgs_clear_r_done_keys_v1';
  const SGS_EDIT_ALL_PATH = '/sgs/TblTranscripts/Edit-TblTranscripts-TableAll.aspx';

  let allSheetTasks = [];
  let filteredQueue = [];
  let isSyncRunning = false;
  let stopRequested = false;
  let currentSyncIndex = -1;
  let lastAlertMsg = '';

  function cleanStr(v) {
    return v == null ? '' : String(v).trim();
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function getGasUrl() {
    try {
      return localStorage.getItem('nextsgs_grade_sync_gas_url') || DEFAULT_GAS_URL;
    } catch (e) {
      return DEFAULT_GAS_URL;
    }
  }

  // แยกแถวและคอลัมน์จาก Google Sheets TSV Export (ทุกแถวถูกจัดบรรทัดเดียวและคั่นด้วย Tab)
  function parseTsv(text) {
    return String(text || '')
      .split(/\r?\n/)
      .filter(line => line.length > 0)
      .map(line => line.split('\t'));
  }

  // จำแนกผลเกรดหลังลบ Remark ออกจากช่องที่ 8 (Grade) ใน SGS
  // - มีเกรด (1, 1.5, 2, 2.5, 3, 3.5, 4, ผ) -> PASSED_SYNCED (สถานะชีต: 'ซิงค์แล้ว')
  // - ได้ 0 (หรือ มผ) -> ZERO_WAIT (ปรับเป็น 0 + สถานะชีต: 'รอแก้ไข')
  // - ยังเป็น ร / มส / ว่าง / ไม่ชัดเจน -> STILL_R (ไม่เปลี่ยนสถานะชีต)
  function classifyGradeAfterRemarkClear(gradeVal) {
    const g = cleanStr(gradeVal);
    if (!g || g === 'ร' || g === 'มส' || g === 'ขร' || g === 'ขส') {
      return {
        outcome: 'STILL_R',
        targetSheetStatus: null,
        nextOldGrade: null,
        newGrade: ''
      };
    }
    if (g === 'มผ' || (!isNaN(Number(g)) && Number(g) === 0)) {
      const zeroLabel = g === 'มผ' ? 'มผ' : '0';
      return {
        outcome: 'ZERO_WAIT',
        targetSheetStatus: 'รอแก้ไข',
        nextOldGrade: zeroLabel,
        newGrade: ''
      };
    }
    if (g === 'ผ' || (!isNaN(Number(g)) && Number(g) > 0)) {
      return {
        outcome: 'PASSED_SYNCED',
        targetSheetStatus: 'ซิงค์แล้ว',
        nextOldGrade: null,
        newGrade: g
      };
    }
    return {
      outcome: 'STILL_R',
      targetSheetStatus: null,
      nextOldGrade: null,
      newGrade: ''
    };
  }

  // รหัสนักเรียนที่ลาออก/ขาดนานแล้ว ให้ตัดออกจากคิวอัตโนมัติ
  const EXCLUDED_INACTIVE_STUIDS = new Set(['20221', '20383', '19248', '19756']);

  // ตัวกรองล็อกขอบเขตงาน:
  // - ไม่เอาสถานะ "ซิงค์แล้ว" และไม่เอานักเรียนลาออก/ขาดนาน 4 คน (20221, 20383, 19248, 19756)
  // - ม.2, ม.5 เฉพาะปี 2568 (ไม่เอาปี 2567 และ 2569)
  // - ม.3, ม.6 เฉพาะปี 2567, 2568 (ไม่เอาปี 2569)
  function isAllowedTargetTask(task) {
    const stuId = cleanStr(task && task.stuId).replace(/^0+/, '');
    if (EXCLUDED_INACTIVE_STUIDS.has(stuId)) return false;
    const st = cleanStr(task && task.sheetStatus);
    if (st === 'ซิงค์แล้ว') return false;
    const g = cleanStr(task && task.grade);
    const y = cleanStr(task && task.year).replace(/\.0+$/, '');
    if ((g === 'ม.2' || g === 'ม.5') && y === '2568') return true;
    if ((g === 'ม.3' || g === 'ม.6') && (y === '2567' || y === '2568')) return true;
    return false;
  }

  function makeTaskKey(subjCode, stuId) {
    return `${cleanStr(subjCode)}|${cleanStr(stuId).replace(/^0+/, '')}`;
  }

  function loadLocalClearedMap() {
    try {
      const raw = localStorage.getItem(LOCAL_CLEARED_CACHE_KEY);
      const obj = raw ? JSON.parse(raw) : {};
      return (obj && typeof obj === 'object') ? obj : {};
    } catch (e) {
      return {};
    }
  }

  function saveLocalClearedItem(subjCode, stuId, verifiedGrade, statusLabel) {
    try {
      const map = loadLocalClearedMap();
      map[makeTaskKey(subjCode, stuId)] = {
        grade: cleanStr(verifiedGrade),
        status: cleanStr(statusLabel),
        ts: Date.now()
      };
      localStorage.setItem(LOCAL_CLEARED_CACHE_KEY, JSON.stringify(map));
    } catch (e) {}
  }

  // ดึงประวัติรายการที่เคยลบ Remark สำเร็จแล้ว (ทั้งได้เกรดและได้ 0) จากแท็บ SGS_Log เพื่อไม่ให้โผล่มาทำซ้ำอีก
  async function fetchClearedLogMap() {
    const map = loadLocalClearedMap();
    try {
      const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=tsv&gid=${SGS_LOG_GID}&_t=${Date.now()}`;
      const res = await fetch(url, { method: 'GET', credentials: 'omit' });
      if (res.ok) {
        const text = await res.text();
        const rows = parseTsv(text);
        if (rows.length >= 2) {
          const cols = rows[0].map(c => cleanStr(c));
          const iStuId = cols.indexOf('เลขประจำตัว');
          const iSubj = cols.indexOf('รหัสวิชา');
          const iVerGrade = cols.indexOf('ค่าที่รีเช็คใน SGS');
          const iSyncSt = cols.indexOf('ผลการซิงค์');
          const iMsg = cols.indexOf('รายละเอียด/สาเหตุ');
          for (let i = 1; i < rows.length; i++) {
            const c = rows[i];
            const msg = iMsg >= 0 ? cleanStr(c[iMsg]) : '';
            if (!msg.includes('[ลบ Remark]')) continue;
            const syncSt = iSyncSt >= 0 ? cleanStr(c[iSyncSt]) : '';
            if (syncSt === 'สำเร็จ' || msg.includes('ซิงค์แล้ว') || msg.includes('รอแก้ไข')) {
              const k = makeTaskKey(iSubj >= 0 ? c[iSubj] : '', iStuId >= 0 ? c[iStuId] : '');
              if (k !== '|') {
                map[k] = {
                  grade: iVerGrade >= 0 ? cleanStr(c[iVerGrade]) : '',
                  status: syncSt === 'สำเร็จ' ? 'ซิงค์แล้ว' : 'ได้ 0 (ทำแล้ว)',
                  fromLog: true
                };
              }
            }
          }
          return map;
        }
      }
    } catch (e) {}
    return map;
  }

  // ดึงข้อมูลทั้งหมดจากชีต นักเรียนติด_ร (gid=987654321) พร้อมเทียบกับ SGS_Log
  async function fetchRTasksDirectFromSheet() {
    const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=tsv&gid=${R_RECORDS_GID}&_t=${Date.now()}`;
    const [res, clearedMap] = await Promise.all([
      fetch(url, { method: 'GET', credentials: 'omit' }),
      fetchClearedLogMap()
    ]);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} จาก Google Sheets`);
    }
    const text = await res.text();
    const parsedRows = parseTsv(text);
    if (parsedRows.length < 2) {
      return { status: 'success', success: true, count: 0, tasks: [] };
    }

    const cols = parsedRows[0].map(c => cleanStr(c));
    const idx = name => cols.indexOf(name);
    const iSubjCode = idx('รหัสวิชา'),
          iSubjName = idx('ชื่อวิชา'),
          iRoom = idx('ห้อง'),
          iGrade = idx('ชั้น'),
          iTeacher = idx('ครูผู้สอน'),
          iStuId = idx('เลขประจำตัว'),
          iStuName = idx('ชื่อ-นามสกุล'),
          iYear = idx('ปีการศึกษา'),
          iTerm = idx('ภาคเรียนที่'),
          iOldScore = idx('คะแนนเดิม'),
          iOldGrade = idx('ผลการเรียนเดิม'),
          iNewGrade = idx('ผลการเรียนใหม่'),
          iStatus = idx('สถานะระบบ'),
          iSpecialId = idx('เลขเฉพาะ');

    const getVal = (cells, cIdx) => {
      if (cIdx < 0 || !cells || cIdx >= cells.length || cells[cIdx] === undefined) return '';
      return cleanStr(cells[cIdx]);
    };

    const tasks = [];
    for (let i = 1; i < parsedRows.length; i++) {
      const cells = parsedRows[i];
      if (!cells || cells.length < 4) continue;

      const subjCode = getVal(cells, iSubjCode);
      const specialId = getVal(cells, iSpecialId);
      let stuId = getVal(cells, iStuId);
      if (!stuId && specialId && subjCode && specialId.startsWith(subjCode)) {
        stuId = cleanStr(specialId.slice(subjCode.length));
      }
      if (!stuId || !subjCode) continue;

      const gradeStr = getVal(cells, iGrade);
      const yearStr = getVal(cells, iYear).replace(/\.0+$/, '');
      const status = getVal(cells, iStatus) || 'รอแก้ไข';
      if (!isAllowedTargetTask({ stuId, grade: gradeStr, year: yearStr, sheetStatus: status })) continue;

      const oldGrade = getVal(cells, iOldGrade) || 'ร';
      const newGrade = getVal(cells, iNewGrade);
      const roomRaw = getVal(cells, iRoom);
      const roomStr = roomRaw ? roomRaw.replace(/\.0+$/, '') : '';
      const loggedInfo = clearedMap[makeTaskKey(subjCode, stuId)] || null;

      tasks.push({
        uid: `${i + 1}_${specialId || (subjCode + stuId)}`,
        rowId: i + 1,
        specialId: specialId || (subjCode + stuId),
        stuId,
        stuName: getVal(cells, iStuName),
        grade: gradeStr,
        room: roomStr,
        gradeRoom: gradeStr + (roomStr ? '/' + roomStr : ''),
        subjCode,
        subjName: getVal(cells, iSubjName),
        teacher: getVal(cells, iTeacher),
        year: yearStr,
        term: getVal(cells, iTerm).replace(/\.0+$/, ''),
        oldScore: getVal(cells, iOldScore),
        oldGrade,
        newGrade,
        sheetStatus: status,
        alreadyClearedInLog: Boolean(loggedInfo),
        loggedGrade: loggedInfo ? loggedInfo.grade : '',
        selected: false,
        syncStatus: 'pending', // pending | running | success | zero_wait | error
        outcomeType: null, // PASSED_SYNCED | ZERO_WAIT | STILL_R
        targetSheetStatus: null,
        nextOldGrade: null,
        resolvedNewGrade: '',
        sheetUpdated: null,
        sheetError: '',
        oldRemark: '-',
        verifiedRemark: '-',
        verifiedGrade: loggedInfo ? (loggedInfo.grade || '-') : '-',
        statusMessage: loggedInfo ? `⏭️ เคยลบ Remark แล้ว (${loggedInfo.status})` : '⏳ รอลบ Remark'
      });
    }
    return { status: 'success', success: true, count: tasks.length, tasks };
  }

  // เรียก API ไปยัง Google Apps Script (Code.gs)
  async function callGasApi(action, payload = {}, method = 'POST') {
    const baseUrl = getGasUrl();
    let lastErr = null;

    if (method === 'POST') {
      try {
        const res = await fetch(baseUrl, {
          method: 'POST',
          credentials: 'omit',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action, ...payload })
        });
        const resData = await res.json();
        if (resData && (resData.success === true || resData.status === 'success')) {
          return resData;
        }
        if (resData && (resData.success === false || resData.status === 'error')) {
          lastErr = new Error(resData.message || resData.error || 'เซิร์ฟเวอร์แจ้งข้อผิดพลาด');
        }
      } catch (err) {
        lastErr = err;
      }
    }

    try {
      const url = new URL(baseUrl);
      url.searchParams.set('action', action);
      if (typeof payload === 'object' && payload !== null) {
        url.searchParams.set('payload', JSON.stringify(payload));
        Object.entries(payload).forEach(([k, v]) => {
          if (v !== undefined && v !== null && typeof v !== 'object') {
            url.searchParams.set(k, String(v));
          }
        });
      }
      url.searchParams.set('_t', Date.now());
      const res = await fetch(url.toString(), { method: 'GET', credentials: 'omit' });
      const resData = await res.json();
      if (resData && (resData.success === true || resData.status === 'success')) {
        return resData;
      }
      if (resData && (resData.success === false || resData.status === 'error')) {
        throw new Error(resData.message || resData.error || 'เซิร์ฟเวอร์แจ้งข้อผิดพลาด');
      }
      return resData;
    } catch (err) {
      throw lastErr || err;
    }
  }

  function isSgsDomain() {
    const h = window.location.hostname.toLowerCase();
    return h.includes('bopp-obec.info') || h.includes('sgs');
  }

  function isGradeCorrectionPage() {
    return /edit-?tbltranscripts-?tableall/i.test(window.location.href);
  }

  function createFloatingLauncher() {
    if (!isSgsDomain() || !isGradeCorrectionPage()) return;
    if (document.getElementById('nextsgs-clear-remark-fab')) return;

    const fab = document.createElement('button');
    fab.id = 'nextsgs-clear-remark-fab';
    fab.type = 'button';
    fab.innerHTML = `
      <span style="font-size:16px;">🧹</span>
      <span>ลบ Remark แก้ ร (อย่างเดียว)</span>
      <span id="ncr-fab-ready-badge" style="display:none; background:#1e293b; color:#fff; padding:1px 7px; border-radius:999px; font-size:11px; font-weight:800;">0</span>
    `;
    fab.style.cssText = `
      position: fixed;
      bottom: 72px;
      left: 20px;
      z-index: 999998;
      background: linear-gradient(135deg, #d97706 0%, #ea580c 100%);
      color: #ffffff;
      border: 2px solid rgba(255,255,255,0.3);
      border-radius: 999px;
      padding: 10px 18px;
      font-family: 'Prompt', 'Sarabun', sans-serif;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 10px 25px -5px rgba(234, 88, 12, 0.55);
      display: flex;
      align-items: center;
      gap: 8px;
      transition: all 0.2s ease;
    `;
    fab.onmouseenter = () => { fab.style.transform = 'translateY(-2px) scale(1.02)'; };
    fab.onmouseleave = () => { fab.style.transform = 'translateY(0) scale(1)'; };
    fab.onclick = () => openNextSgsClearRemarkModal();

    document.body.appendChild(fab);

    if (isGradeCorrectionPage()) {
      fetchRTasksDirectFromSheet()
        .then(res => {
          if (res && res.success && Array.isArray(res.tasks)) {
            const unsyncedCount = res.tasks.filter(t => t.sheetStatus !== 'ซิงค์แล้ว' && !t.alreadyClearedInLog).length;
            const badge = document.getElementById('ncr-fab-ready-badge');
            if (badge) {
              badge.style.display = 'inline-block';
              badge.textContent = unsyncedCount + ' เหลือทำ';
            }
          }
        })
        .catch(() => {});
    }
  }

  function openNextSgsClearRemarkModal() {
    let modal = document.getElementById('nextsgs-clear-remark-modal');
    if (modal) {
      modal.style.display = 'flex';
      if (allSheetTasks.length === 0 && !isSyncRunning) {
        loadSheetData();
      }
      return;
    }

    modal = document.createElement('div');
    modal.id = 'nextsgs-clear-remark-modal';
    modal.style.cssText = `
      position: fixed;
      inset: 0;
      z-index: 999999;
      background: rgba(15, 23, 42, 0.72);
      backdrop-filter: blur(4px);
      display: flex;
      flex-direction: column;
      padding: 6px;
      font-family: 'Prompt', 'Sarabun', -apple-system, BlinkMacSystemFont, sans-serif;
      box-sizing: border-box;
    `;

    modal.innerHTML = `
      <div style="background:#ffffff; border-radius:16px; width:100%; height:100%; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 25px 50px -12px rgba(0,0,0,0.45); border:1px solid #cbd5e1;">
        <!-- Header -->
        <div style="background:linear-gradient(135deg, #7c2d12 0%, #c2410c 50%, #ea580c 100%); color:#fff; padding:10px 16px; display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px; flex-shrink:0;">
          <div style="display:flex; align-items:center; gap:10px;">
            <span style="font-size:20px;">🧹</span>
            <div>
              <div style="font-size:14.5px; font-weight:800; letter-spacing:0.2px;">ระบบลบ Remark แก้ "ร" — ล็อกเฉพาะ ม.2,5 (ปี 68) และ ม.3,6 (ปี 67–68)</div>
              <div style="font-size:11px; color:#fed7aa;">ตัดปี 69 และ ม.2 ปี 67 (10) ออกแล้ว | มีเกรด ➡️ "ซิงค์แล้ว" / ได้ 0 ➡️ คง "รอแก้ไข" + ลง SGS_Log</div>
            </div>
          </div>
          <div style="display:flex; flex-wrap:wrap; align-items:center; gap:6px;">
            <button id="ncr-btn-view-log" type="button" style="background:linear-gradient(135deg, #475569 0%, #334155 100%); color:#fff; border:1px solid rgba(255,255,255,0.25); border-radius:9px; padding:7px 12px; font-size:12px; font-weight:800; cursor:pointer; display:flex; align-items:center; gap:5px;" title="ดึงประวัติจากแท็บ SGS_Log ใน Google Sheets มาดูทันที">
              📜 ดู Log (SGS_Log)
            </button>
            <button id="ncr-btn-line-summary" type="button" style="background:linear-gradient(135deg, #059669 0%, #047857 100%); color:#fff; border:none; border-radius:9px; padding:7px 13px; font-size:12px; font-weight:800; cursor:pointer; box-shadow:0 3px 10px rgba(5,150,105,0.35); display:flex; align-items:center; gap:5px;">
              📋 สรุปส่ง LINE
            </button>
            <button id="ncr-btn-retry-sheet" type="button" style="display:none; background:linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%); color:#fff; border:none; border-radius:9px; padding:7px 13px; font-size:12px; font-weight:800; cursor:pointer; box-shadow:0 3px 10px rgba(59,130,246,0.35); align-items:center; gap:5px;">
              ⚡ ส่งผลลงชีตซ้ำ
            </button>
            <button id="ncr-btn-reload" type="button" style="background:rgba(255,255,255,0.16); color:#fff; border:1px solid rgba(255,255,255,0.35); border-radius:9px; padding:6px 12px; font-size:12px; font-weight:700; cursor:pointer; display:flex; align-items:center; gap:5px;">
              🔄 โหลดข้อมูลจากชีตใหม่
            </button>
            <button id="ncr-btn-start" type="button" style="background:linear-gradient(135deg, #10b981 0%, #059669 100%); color:#fff; border:none; border-radius:9px; padding:7px 15px; font-size:12.5px; font-weight:800; cursor:pointer; box-shadow:0 4px 12px rgba(16,185,129,0.4); display:flex; align-items:center; gap:6px;">
              ▶ เริ่มลบ Remark + รีเช็คอัตโนมัติ
            </button>
            <button id="ncr-btn-stop" type="button" style="display:none; background:linear-gradient(135deg, #f59e0b 0%, #d97706 100%); color:#fff; border:none; border-radius:9px; padding:7px 15px; font-size:12.5px; font-weight:800; cursor:pointer; align-items:center; gap:6px;">
              ⏸ หยุดพัก
            </button>
            <button id="ncr-btn-ratio" type="button" title="สลับสัดส่วนหน้าจอซ้าย-ขวา" style="background:rgba(255,255,255,0.14); color:#ffedd5; border:1px solid rgba(255,255,255,0.25); border-radius:9px; padding:6px 10px; font-size:11px; font-weight:700; cursor:pointer;">
              ⇄ สัดส่วน 50:50
            </button>
            <button id="ncr-btn-toggle-frame" type="button" style="background:rgba(255,255,255,0.14); color:#ffedd5; border:1px solid rgba(255,255,255,0.25); border-radius:9px; padding:6px 10px; font-size:11px; font-weight:600; cursor:pointer;">
              👁️ ซ่อน/แสดงจอ SGS
            </button>
            <button id="ncr-btn-close" type="button" style="background:rgba(0,0,0,0.25); color:#fecaca; border:1px solid rgba(255,255,255,0.25); border-radius:9px; padding:6px 11px; font-size:12px; font-weight:800; cursor:pointer;">
              ✕ ย่อหน้าต่าง
            </button>
          </div>
        </div>

        <!-- Status & Summary Bar -->
        <div style="background:#fff7ed; border-bottom:1px solid #fed7aa; padding:8px 16px; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; flex-shrink:0;">
          <div style="display:flex; flex-wrap:wrap; gap:7px; align-items:center;">
            <div style="background:#eff6ff; border:1px solid #bfdbfe; color:#1e40af; padding:4px 9px; border-radius:8px; font-size:11.5px; font-weight:700;">
              📋 ในตัวกรอง: <span id="ncr-stat-filtered">0</span> | เลือก: <span id="ncr-stat-selected">0</span>
            </div>
            <div style="background:#ecfdf5; border:1px solid #a7f3d0; color:#065f46; padding:4px 9px; border-radius:8px; font-size:11.5px; font-weight:700;">
              ✅ มีเกรด (ซิงค์แล้ว): <span id="ncr-stat-passed">0</span>
            </div>
            <div style="background:#fef3c7; border:1px solid #fcd34d; color:#92400e; padding:4px 9px; border-radius:8px; font-size:11.5px; font-weight:700;">
              🔄 ได้ 0 (รอแก้ไข): <span id="ncr-stat-zero">0</span>
            </div>
            <div style="background:#fef2f2; border:1px solid #fecaca; color:#991b1b; padding:4px 9px; border-radius:8px; font-size:11.5px; font-weight:700;">
              ❌ ผิดพลาด/ยังติด ร: <span id="ncr-stat-error">0</span>
            </div>
            <label style="display:inline-flex; align-items:center; gap:5px; font-size:11.5px; font-weight:700; color:#9a3412; background:#ffedd5; border:1px solid #fdba74; padding:4px 9px; border-radius:8px; cursor:pointer;" title="มีเกรด -> อัปเดตเป็น ซิงค์แล้ว | ได้ 0 -> เปลี่ยนเป็น 0 รอแก้ไข">
              <input type="checkbox" id="ncr-chk-update-sheet" checked style="cursor:pointer;" />
              <span>อัปเดตผลลงชีตอัตโนมัติ</span>
            </label>
          </div>
          <div id="ncr-live-status" style="font-size:12px; font-weight:700; color:#334155; background:#fff; border:1px solid #cbd5e1; padding:5px 14px; border-radius:999px; flex:1; min-width:210px; max-width:500px; text-align:center; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
            ⏳ กำลังเตรียมโหลดข้อมูลจากชีต นักเรียนติด_ร...
          </div>
        </div>

        <!-- Notice Bar for Google Apps Script -->
        <div id="ncr-gas-notice-bar" style="display:none; background:#fff7ed; border-bottom:1px solid #fdba74; padding:8px 16px; font-size:12px; color:#9a3412; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; flex-shrink:0;">
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="font-size:16px;">⚠️</span>
            <span id="ncr-gas-notice-text">บันทึกใน SGS สำเร็จแล้ว แต่ยังไม่สามารถส่งผลไปอัปเดต Google Sheets ได้</span>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <button id="ncr-btn-notice-retry" type="button" style="background:#2563eb; color:#fff; border:none; padding:5px 12px; border-radius:7px; font-weight:800; font-size:11.5px; cursor:pointer;">
              ⚡ ส่งผลลงชีตเดี๋ยวนี้
            </button>
          </div>
        </div>

        <!-- Filter Bar -->
        <div style="background:#f8fafc; border-bottom:1px solid #e2e8f0; padding:7px 14px; display:flex; flex-wrap:wrap; align-items:center; gap:8px; flex-shrink:0; font-size:11.5px;">
          <label style="display:flex; align-items:center; gap:4px; font-weight:700; color:#334155;">
            <span>สถานะชีต:</span>
            <select id="ncr-filter-status" style="padding:4px 8px; border-radius:7px; border:1px solid #cbd5e1; font-size:11.5px; font-weight:600; background:#fff;">
              <option value="UNSYNCED">ยังไม่ซิงค์ทั้งหมด (รอแก้ไข + พร้อมทำงาน)</option>
              <option value="รอแก้ไข">รอแก้ไข</option>
              <option value="พร้อมทำงาน">พร้อมทำงาน</option>
            </select>
          </label>
          <label style="display:flex; align-items:center; gap:4px; font-weight:700; color:#334155;">
            <span>ปี:</span>
            <select id="ncr-filter-year" style="padding:4px 7px; border-radius:7px; border:1px solid #cbd5e1; font-size:11.5px; background:#fff;">
              <option value="ALL">ทุกปี</option>
            </select>
          </label>
          <label style="display:flex; align-items:center; gap:4px; font-weight:700; color:#334155;">
            <span>เทอม:</span>
            <select id="ncr-filter-term" style="padding:4px 7px; border-radius:7px; border:1px solid #cbd5e1; font-size:11.5px; background:#fff;">
              <option value="ALL">ทุกเทอม</option>
            </select>
          </label>
          <label style="display:flex; align-items:center; gap:4px; font-weight:700; color:#334155;">
            <span>ชั้น:</span>
            <select id="ncr-filter-grade" style="padding:4px 7px; border-radius:7px; border:1px solid #cbd5e1; font-size:11.5px; background:#fff;">
              <option value="ALL">ทุกชั้น</option>
            </select>
          </label>
          <input id="ncr-filter-search" type="text" placeholder="🔍 ค้นหา รหัส นร. / ชื่อ / รหัสวิชา / ครู..." style="flex:1; min-width:150px; padding:4px 10px; border-radius:7px; border:1px solid #cbd5e1; font-size:11.5px; outline:none;" />
          <label style="display:inline-flex; align-items:center; gap:4px; background:#ecfdf5; color:#065f46; border:1px solid #a7f3d0; border-radius:7px; padding:4px 8px; font-size:11px; font-weight:700; cursor:pointer;" title="ซ่อนรายการที่ลบ Remark ไปแล้วใน SGS_Log (เช่น รายการที่ได้ 0 ซึ่งคงสถานะรอแก้ไขไว้)">
            <input type="checkbox" id="ncr-chk-hide-done-log" checked style="cursor:pointer;" />
            <span>ซ่อนที่ทำแล้ว (<span id="ncr-done-log-count">0</span>)</span>
          </label>
          <button id="ncr-btn-select-filtered" type="button" style="background:#e0f2fe; color:#0369a1; border:1px solid #bae6fd; border-radius:7px; padding:4px 9px; font-size:11px; font-weight:700; cursor:pointer;">☑️ เลือกทั้งหมดในตัวกรอง</button>
          <button id="ncr-btn-unselect-filtered" type="button" style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; border-radius:7px; padding:4px 9px; font-size:11px; font-weight:700; cursor:pointer;">⬜ ยกเลิกเลือก</button>
        </div>

        <!-- Main Body Split -->
        <div id="ncr-split-body" style="flex:1; display:flex; flex-direction:row; overflow:hidden; min-height:0; width:100%;">
          <!-- Left Half: Queue Table -->
          <div id="ncr-table-panel" style="width:50%; height:100%; overflow-y:auto; overflow-x:auto; padding:10px 12px; box-sizing:border-box; background:#ffffff;">
            <table style="width:100%; border-collapse:collapse; font-size:11.5px;">
              <thead>
                <tr style="background:#f1f5f9; color:#475569; text-align:left; border-bottom:2px solid #cbd5e1; position:sticky; top:0; z-index:2;">
                  <th style="padding:7px 5px; width:28px; text-align:center;"><input type="checkbox" id="ncr-chk-all" style="cursor:pointer;" /></th>
                  <th style="padding:7px 5px; width:34px; text-align:center;">#</th>
                  <th style="padding:7px 6px;">นักเรียน (รหัส / ชื่อ / ชั้น)</th>
                  <th style="padding:7px 6px;">วิชา (ปี/เทอม)</th>
                  <th style="padding:7px 6px; text-align:center;">สถานะชีต</th>
                  <th style="padding:7px 6px; text-align:center;">Remark / เกรดช่อง 8</th>
                  <th style="padding:7px 6px;">ผลการทำงาน / สถานะใหม่</th>
                </tr>
              </thead>
              <tbody id="ncr-queue-tbody">
                <tr>
                  <td colspan="7" style="padding:30px; text-align:center; color:#64748b;">กำลังโหลดข้อมูลจาก Google Sheets...</td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Right Half: Live SGS Worker Frame -->
          <div id="ncr-worker-container" style="width:50%; height:100%; border-left:3px solid #ea580c; display:flex; flex-direction:column; background:#0f172a; flex-shrink:0; box-sizing:border-box;">
            <div style="background:#1e293b; color:#cbd5e1; padding:6px 12px; font-size:11px; font-weight:600; display:flex; justify-content:space-between; align-items:center; flex-shrink:0;">
              <span>🖥️ หน้าจอ SGS สด (ค้นหา ➡️ ล้างช่อง Remark ➡️ บันทึก ➡️ รีเช็คเกรดช่อง 8)</span>
              <span style="color:#94a3b8; font-size:10px;">${SGS_EDIT_ALL_PATH}</span>
            </div>
            <iframe id="ncr-worker-frame" src="${SGS_EDIT_ALL_PATH}" style="width:100%; flex:1; height:100%; border:none; background:#fff;"></iframe>
          </div>
        </div>

        <!-- Modal Popup: สรุปรายงานสำหรับส่ง LINE -->
        <div id="ncr-line-summary-modal" style="display:none; position:fixed; inset:0; z-index:99999999; background:rgba(15,23,42,0.65); backdrop-filter:blur(5px); align-items:center; justify-content:center; padding:16px; box-sizing:border-box;">
          <div style="background:#ffffff; border-radius:18px; width:100%; max-width:640px; max-height:90vh; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 25px 50px -12px rgba(0,0,0,0.5); border:1px solid #cbd5e1;">
            <div style="background:linear-gradient(135deg, #065f46 0%, #047857 50%, #059669 100%); color:#fff; padding:14px 20px; display:flex; justify-content:space-between; align-items:center; flex-shrink:0;">
              <div style="display:flex; align-items:center; gap:10px;">
                <span style="font-size:22px;">📊</span>
                <div>
                  <div style="font-size:15px; font-weight:800;">สรุปรายงานผลการลบ Remark แก้ "ร" (พร้อมส่ง LINE)</div>
                  <div style="font-size:11px; color:#a7f3d0;">แยกกลุ่มผลลัพธ์: มีเกรด (ซิงค์แล้ว) และ ได้ 0 (รอแก้ไข)</div>
                </div>
              </div>
              <button id="ncr-btn-close-line-modal" type="button" style="background:rgba(255,255,255,0.2); color:#fff; border:none; border-radius:8px; padding:5px 11px; font-size:13px; font-weight:800; cursor:pointer;">✕</button>
            </div>
            <div style="padding:16px; flex:1; display:flex; flex-direction:column; gap:12px; overflow:hidden;">
              <textarea id="ncr-line-summary-textarea" readonly style="width:100%; flex:1; min-height:280px; font-family:'Sarabun', -apple-system, monospace; font-size:12.5px; line-height:1.55; padding:12px 14px; border-radius:10px; border:1px solid #cbd5e1; background:#f8fafc; color:#1e293b; resize:none; box-sizing:border-box; white-space:pre-wrap; outline:none;"></textarea>
              <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-shrink:0;">
                <span style="font-size:11.5px; color:#64748b; font-weight:600;">💡 ข้อความนี้จัดรูปแบบพร้อมส่งใน LINE ทันที</span>
                <button id="ncr-btn-copy-line" type="button" style="background:linear-gradient(135deg, #059669 0%, #10b981 100%); color:#fff; border:none; border-radius:10px; padding:9px 20px; font-size:13px; font-weight:800; cursor:pointer; box-shadow:0 4px 12px rgba(16,185,129,0.4); display:flex; align-items:center; gap:6px;">
                  <span>📲 คัดลอกข้อความส่ง LINE</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Modal Popup: ดูประวัติ SGS_Log จาก Google Sheets -->
        <div id="ncr-log-modal" style="display:none; position:fixed; inset:0; z-index:99999999; background:rgba(15,23,42,0.68); backdrop-filter:blur(5px); align-items:center; justify-content:center; padding:16px; box-sizing:border-box;">
          <div style="background:#ffffff; border-radius:18px; width:100%; max-width:980px; max-height:90vh; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 25px 50px -12px rgba(0,0,0,0.5); border:1px solid #cbd5e1;">
            <div style="background:linear-gradient(135deg, #1e293b 0%, #334155 100%); color:#fff; padding:14px 20px; display:flex; justify-content:space-between; align-items:center; flex-shrink:0; gap:10px; flex-wrap:wrap;">
              <div style="display:flex; align-items:center; gap:10px;">
                <span style="font-size:22px;">📜</span>
                <div>
                  <div style="font-size:15px; font-weight:800;">ประวัติการแก้ไขใน SGS_Log (150 รายการล่าสุดจาก Google Sheets)</div>
                  <div id="ncr-log-summary-line" style="font-size:11.5px; color:#cbd5e1;">กำลังโหลด...</div>
                </div>
              </div>
              <div style="display:flex; align-items:center; gap:8px;">
                <label style="font-size:11.5px; font-weight:700; display:flex; align-items:center; gap:5px; background:rgba(255,255,255,0.12); padding:5px 10px; border-radius:8px; cursor:pointer;">
                  <input type="checkbox" id="ncr-log-only-remark" checked style="cursor:pointer;" />
                  <span>เฉพาะ [ลบ Remark]</span>
                </label>
                <a href="https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit" target="_blank" style="background:#059669; color:#fff; text-decoration:none; border-radius:8px; padding:6px 11px; font-size:11.5px; font-weight:700;">🔗 เปิด Google Sheets</a>
                <button id="ncr-btn-refresh-log" type="button" style="background:#3b82f6; color:#fff; border:none; border-radius:8px; padding:6px 11px; font-size:11.5px; font-weight:700; cursor:pointer;">🔄 รีเฟรช</button>
                <button id="ncr-btn-close-log-modal" type="button" style="background:rgba(255,255,255,0.2); color:#fff; border:none; border-radius:8px; padding:5px 11px; font-size:13px; font-weight:800; cursor:pointer;">✕</button>
              </div>
            </div>
            <div style="padding:12px 16px; flex:1; overflow:auto;">
              <table style="width:100%; border-collapse:collapse; font-size:11.5px;">
                <thead>
                  <tr style="background:#f1f5f9; color:#334155; text-align:left; border-bottom:2px solid #cbd5e1;">
                    <th style="padding:7px 6px;">วัน-เวลา</th>
                    <th style="padding:7px 6px;">นักเรียน</th>
                    <th style="padding:7px 6px;">วิชา (ปี/เทอม)</th>
                    <th style="padding:7px 6px; text-align:center;">ผลเดิม ➡️ ช่อง 8</th>
                    <th style="padding:7px 6px; text-align:center;">ผลบันทึก Log</th>
                    <th style="padding:7px 6px;">รายละเอียด/สาเหตุ</th>
                  </tr>
                </thead>
                <tbody id="ncr-log-tbody">
                  <tr><td colspan="6" style="padding:24px; text-align:center; color:#64748b;">กำลังโหลดข้อมูลจาก SGS_Log...</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    document.getElementById('ncr-btn-reload').onclick = () => {
      if (isSyncRunning) {
        alert('กรุณาหยุดการทำงานก่อนโหลดข้อมูลใหม่ครับ');
        return;
      }
      loadSheetData();
    };

    document.getElementById('ncr-btn-start').onclick = () => startClearLoop();

    document.getElementById('ncr-btn-stop').onclick = () => {
      stopRequested = true;
      setLiveStatus('🛑 กำลังหยุดพักหลังจบนักเรียนคนปัจจุบัน...', '#b45309');
    };

    let currentRatioMode = 0;
    document.getElementById('ncr-btn-ratio').onclick = () => {
      const tp = document.getElementById('ncr-table-panel');
      const wc = document.getElementById('ncr-worker-container');
      const btn = document.getElementById('ncr-btn-ratio');
      if (!tp || !wc) return;
      wc.style.display = 'flex';
      currentRatioMode = (currentRatioMode + 1) % 3;
      if (currentRatioMode === 0) {
        tp.style.width = '50%';
        wc.style.width = '50%';
        if (btn) btn.textContent = '⇄ สัดส่วน 50:50';
      } else if (currentRatioMode === 1) {
        tp.style.width = '40%';
        wc.style.width = '60%';
        if (btn) btn.textContent = '⇄ สัดส่วน 40:60';
      } else {
        tp.style.width = '60%';
        wc.style.width = '40%';
        if (btn) btn.textContent = '⇄ สัดส่วน 60:40';
      }
    };

    document.getElementById('ncr-btn-toggle-frame').onclick = () => {
      const tp = document.getElementById('ncr-table-panel');
      const wc = document.getElementById('ncr-worker-container');
      if (!wc || !tp) return;
      if (wc.style.display === 'none') {
        wc.style.display = 'flex';
        tp.style.width = '50%';
        wc.style.width = '50%';
      } else {
        wc.style.display = 'none';
        tp.style.width = '100%';
      }
    };

    document.getElementById('ncr-btn-close').onclick = () => {
      modal.style.display = 'none';
    };

    ['ncr-filter-status', 'ncr-filter-year', 'ncr-filter-term', 'ncr-filter-grade', 'ncr-chk-hide-done-log'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.onchange = () => applyFilters(true);
    });
    const searchEl = document.getElementById('ncr-filter-search');
    if (searchEl) searchEl.oninput = () => applyFilters(false);

    const chkAll = document.getElementById('ncr-chk-all');
    if (chkAll) {
      chkAll.onchange = () => {
        const checked = chkAll.checked;
        filteredQueue.forEach(item => {
          if (!isDoneStatus(item.syncStatus)) {
            item.selected = checked;
          }
        });
        renderQueueTable();
        updateSummaryCounts();
      };
    }

    document.getElementById('ncr-btn-select-filtered').onclick = () => {
      filteredQueue.forEach(item => {
        if (!isDoneStatus(item.syncStatus)) item.selected = true;
      });
      renderQueueTable();
      updateSummaryCounts();
    };

    document.getElementById('ncr-btn-unselect-filtered').onclick = () => {
      filteredQueue.forEach(item => {
        item.selected = false;
      });
      renderQueueTable();
      updateSummaryCounts();
    };

    document.getElementById('ncr-btn-retry-sheet').onclick = () => retrySheetSync();
    document.getElementById('ncr-btn-notice-retry').onclick = () => retrySheetSync();
    document.getElementById('ncr-btn-view-log').onclick = () => openSgsLogModal();
    document.getElementById('ncr-btn-refresh-log').onclick = () => fetchAndRenderSgsLogs();
    document.getElementById('ncr-log-only-remark').onchange = () => renderSgsLogRows();
    document.getElementById('ncr-btn-close-log-modal').onclick = () => {
      const m = document.getElementById('ncr-log-modal');
      if (m) m.style.display = 'none';
    };
    document.getElementById('ncr-btn-line-summary').onclick = () => showLineSummaryModal();
    document.getElementById('ncr-btn-close-line-modal').onclick = () => hideLineSummaryModal();
    document.getElementById('ncr-btn-copy-line').onclick = () => copyLineSummaryToClipboard();

    loadSheetData();
  }

  function isDoneStatus(syncStatus) {
    return syncStatus === 'success' || syncStatus === 'zero_wait';
  }

  function setLiveStatus(text, color = '#334155') {
    const el = document.getElementById('ncr-live-status');
    if (el) {
      el.textContent = text;
      el.style.color = color;
    }
  }

  function updateSummaryCounts() {
    const selectedCount = filteredQueue.filter(x => x.selected && !isDoneStatus(x.syncStatus)).length;
    const passedCount = allSheetTasks.filter(x => x.syncStatus === 'success').length;
    const zeroCount = allSheetTasks.filter(x => x.syncStatus === 'zero_wait').length;
    const errorCount = allSheetTasks.filter(x => x.syncStatus === 'error').length;

    const fEl = document.getElementById('ncr-stat-filtered');
    const selEl = document.getElementById('ncr-stat-selected');
    const pEl = document.getElementById('ncr-stat-passed');
    const zEl = document.getElementById('ncr-stat-zero');
    const eEl = document.getElementById('ncr-stat-error');
    if (fEl) fEl.textContent = filteredQueue.length;
    if (selEl) selEl.textContent = selectedCount;
    if (pEl) pEl.textContent = passedCount;
    if (zEl) zEl.textContent = zeroCount;
    if (eEl) eEl.textContent = errorCount;

    const chkAll = document.getElementById('ncr-chk-all');
    if (chkAll) {
      const selectable = filteredQueue.filter(x => !isDoneStatus(x.syncStatus));
      chkAll.checked = selectable.length > 0 && selectable.every(x => x.selected);
    }
  }

  function populateFilterOptions() {
    const statusCounts = {};
    const years = new Set();
    const terms = new Set();
    const grades = new Set();

    allSheetTasks.forEach(t => {
      statusCounts[t.sheetStatus] = (statusCounts[t.sheetStatus] || 0) + 1;
      if (t.year) years.add(t.year);
      if (t.term) terms.add(t.term);
      if (t.grade) grades.add(t.grade);
    });

    const selStatus = document.getElementById('ncr-filter-status');
    if (selStatus) {
      const prev = selStatus.value;
      const readyN = statusCounts['พร้อมทำงาน'] || 0;
      const waitN = statusCounts['รอแก้ไข'] || 0;
      const unsyncedN = readyN + waitN;
      selStatus.innerHTML = `
        <option value="UNSYNCED">ยังไม่ซิงค์ทั้งหมด (${unsyncedN})</option>
        <option value="รอแก้ไข">รอแก้ไข (${waitN})</option>
        <option value="พร้อมทำงาน">พร้อมทำงาน (${readyN})</option>
      `;
      if (['UNSYNCED', 'พร้อมทำงาน', 'รอแก้ไข'].includes(prev)) {
        selStatus.value = prev;
      } else {
        selStatus.value = 'UNSYNCED';
      }
    }

    const fillSelect = (id, allLabel, values) => {
      const sel = document.getElementById(id);
      if (!sel) return;
      const prev = sel.value;
      sel.innerHTML = `<option value="ALL">${allLabel}</option>`;
      Array.from(values).sort().forEach(v => {
        const opt = document.createElement('option');
        opt.value = v;
        opt.textContent = v;
        sel.appendChild(opt);
      });
      if (Array.from(values).includes(prev)) sel.value = prev;
    };

    fillSelect('ncr-filter-year', 'ทุกปี', years);
    fillSelect('ncr-filter-term', 'ทุกเทอม', terms);
    fillSelect('ncr-filter-grade', 'ทุกชั้น', grades);
  }

  function applyFilters(autoCheckSmallBatch = false) {
    const fStatus = document.getElementById('ncr-filter-status')?.value || 'ALL';
    const fYear = document.getElementById('ncr-filter-year')?.value || 'ALL';
    const fTerm = document.getElementById('ncr-filter-term')?.value || 'ALL';
    const fGrade = document.getElementById('ncr-filter-grade')?.value || 'ALL';
    const hideDoneLog = Boolean(document.getElementById('ncr-chk-hide-done-log')?.checked);
    const q = cleanStr(document.getElementById('ncr-filter-search')?.value).toLowerCase();

    const doneLogEl = document.getElementById('ncr-done-log-count');
    if (doneLogEl) {
      doneLogEl.textContent = allSheetTasks.filter(t => t.alreadyClearedInLog).length;
    }

    filteredQueue = allSheetTasks.filter(t => {
      if (hideDoneLog && t.alreadyClearedInLog) return false;
      if (fStatus === 'UNSYNCED') {
        if (t.sheetStatus === 'ซิงค์แล้ว') return false;
      } else if (fStatus !== 'ALL' && t.sheetStatus !== fStatus) {
        return false;
      }
      if (fYear !== 'ALL' && t.year !== fYear) return false;
      if (fTerm !== 'ALL' && t.term !== fTerm) return false;
      if (fGrade !== 'ALL' && t.grade !== fGrade) return false;
      if (q) {
        const hay = `${t.stuId} ${t.stuName} ${t.subjCode} ${t.subjName} ${t.teacher} ${t.gradeRoom}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (autoCheckSmallBatch) {
      const shouldAutoSelect = filteredQueue.length > 0 && filteredQueue.length <= 50;
      filteredQueue.forEach(item => {
        if (!isDoneStatus(item.syncStatus)) {
          item.selected = shouldAutoSelect;
        }
      });
    }

    renderQueueTable();
    updateSummaryCounts();
  }

  async function loadSheetData() {
    setLiveStatus('🔄 กำลังดึงรายชื่อจากชีต นักเรียนติด_ร (gid=987654321)...', '#2563eb');
    const tbody = document.getElementById('ncr-queue-tbody');
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="7" style="padding:30px; text-align:center; color:#2563eb; font-weight:700;">🔄 กำลังเชื่อมต่อ Google Sheets (นักเรียนติด_ร)...</td></tr>`;
    }

    try {
      const res = await fetchRTasksDirectFromSheet();
      allSheetTasks = res.tasks || [];
      populateFilterOptions();
      applyFilters(true);

      const doneLogN = allSheetTasks.filter(t => t.alreadyClearedInLog).length;
      const remainN = allSheetTasks.length - doneLogN;
      if (filteredQueue.length === 0) {
        setLiveStatus(`โหลดในขอบเขต ${allSheetTasks.length} (ทำแล้ว ${doneLogN} / เหลือจริง ${remainN}) — ลองปรับตัวกรอง`, '#b45309');
      } else {
        setLiveStatus(`✅ เหลือค้างจริง ${remainN} รายการ (ซ่อนที่ทำแล้ว ${doneLogN} | ในตัวกรอง ${filteredQueue.length})`, '#059669');
      }
    } catch (err) {
      setLiveStatus('❌ โหลดข้อมูลไม่สำเร็จ: ' + err.message, '#dc2626');
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="7" style="padding:24px; text-align:center; color:#dc2626; font-weight:700;">❌ เกิดข้อผิดพลาด: ${escapeHtml(err.message)}</td></tr>`;
      }
    }
  }

  function renderQueueTable() {
    const tbody = document.getElementById('ncr-queue-tbody');
    if (!tbody) return;

    if (filteredQueue.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" style="padding:32px; text-align:center; color:#64748b; font-size:13px;">
            ไม่พบรายการที่ตรงกับตัวกรองในขณะนี้<br>
            <span style="font-size:11px; color:#94a3b8;">(ลองเปลี่ยน "สถานะชีต" เป็น "รอแก้ไข" หรือ "ทั้งหมดทุกสถานะ" เพื่อดูรายการทั้งหมด)</span>
          </td>
        </tr>
      `;
      return;
    }

    const displayLimit = 300;
    const slice = filteredQueue.slice(0, displayLimit);

    let html = slice.map((item, idx) => {
      let rowBg = '#ffffff';
      let statusBadge = `<span style="color:#64748b; font-weight:600;">${escapeHtml(item.statusMessage)}</span>`;

      if (item.syncStatus === 'running') {
        rowBg = '#eff6ff';
        statusBadge = `<span style="color:#2563eb; font-weight:800;">⚡ ${escapeHtml(item.statusMessage)}</span>`;
      } else if (item.syncStatus === 'success') {
        rowBg = '#f0fdf4';
        if (item.sheetUpdated === false) {
          statusBadge = `<span style="color:#b45309; font-weight:800;">⚠️ SGS ลบแล้ว (รออัปเดตชีต)</span><div style="font-size:10px; color:#dc2626; margin-top:2px;">${escapeHtml(item.sheetError || '')}</div>`;
        } else {
          statusBadge = `<span style="color:#15803d; font-weight:800;">✅ ${escapeHtml(item.statusMessage)}</span>`;
        }
      } else if (item.syncStatus === 'zero_wait') {
        rowBg = '#fffbeb';
        if (item.sheetUpdated === false) {
          statusBadge = `<span style="color:#b45309; font-weight:800;">⚠️ ได้ ${escapeHtml(item.verifiedGrade)} ใน SGS (รออัปเดตชีต)</span><div style="font-size:10px; color:#dc2626; margin-top:2px;">${escapeHtml(item.sheetError || '')}</div>`;
        } else {
          statusBadge = `<span style="color:#b45309; font-weight:800;">🔄 ${escapeHtml(item.statusMessage)}</span>`;
        }
      } else if (item.syncStatus === 'error') {
        rowBg = '#fef2f2';
        statusBadge = `<span style="color:#b91c1c; font-weight:800;">❌ ${escapeHtml(item.statusMessage)}</span>`;
      }

      const sheetBadgeBg = item.sheetStatus === 'พร้อมทำงาน'
        ? 'background:#dcfce7; color:#166534;'
        : (item.sheetStatus === 'ซิงค์แล้ว' ? 'background:#e0e7ff; color:#3730a3;' : 'background:#fef3c7; color:#92400e;');

      const remarkDisplay = isDoneStatus(item.syncStatus)
        ? `<span style="background:#dcfce7; color:#166534; padding:1px 6px; border-radius:4px; font-weight:800;">ว่าง ✅</span>`
        : `<span style="color:#64748b;">${escapeHtml(item.oldRemark || '-')}</span>`;

      const gradePillColor = item.syncStatus === 'success'
        ? '#15803d'
        : (item.syncStatus === 'zero_wait' ? '#b45309' : '#475569');

      return `
        <tr id="ncr-row-${idx}" style="background:${rowBg}; border-bottom:1px solid #e2e8f0; transition:background 0.2s;">
          <td style="padding:6px 4px; text-align:center;">
            <input type="checkbox" class="ncr-item-chk" data-idx="${idx}" ${item.selected ? 'checked' : ''} ${isDoneStatus(item.syncStatus) ? 'disabled' : ''} style="cursor:pointer;" />
          </td>
          <td style="padding:6px 4px; text-align:center; color:#64748b; font-weight:700;">${idx + 1}</td>
          <td style="padding:6px 6px;">
            <div style="font-weight:800; color:#1e293b;"><span style="font-family:monospace; color:#9a3412;">${escapeHtml(item.stuId)}</span> ${escapeHtml(item.stuName)}</div>
            <div style="font-size:10.5px; color:#64748b;">ชั้น ${escapeHtml(item.gradeRoom || '-')}</div>
          </td>
          <td style="padding:6px 6px;">
            <div><b style="color:#312e81;">${escapeHtml(item.subjCode)}</b> <span style="color:#475569; font-size:11px;">${escapeHtml(item.subjName || '')}</span></div>
            <div style="font-size:10.5px; color:#64748b;">ปี ${escapeHtml(item.year || '-')} / เทอม ${escapeHtml(item.term || '-')}</div>
          </td>
          <td style="padding:6px 6px; text-align:center; white-space:nowrap;">
            <span style="${sheetBadgeBg} padding:2px 7px; border-radius:999px; font-weight:700; font-size:10px;">${escapeHtml(item.sheetStatus)}</span>
          </td>
          <td style="padding:6px 6px; text-align:center; font-size:11.5px;">
            <div>${remarkDisplay}</div>
            <div style="font-size:11px; color:${gradePillColor}; margin-top:2px;">เกรด: <b>${escapeHtml(item.verifiedGrade || '-')}</b></div>
          </td>
          <td style="padding:6px 6px; font-size:11px; line-height:1.35;">${statusBadge}</td>
        </tr>
      `;
    }).join('');

    if (filteredQueue.length > displayLimit) {
      html += `
        <tr>
          <td colspan="7" style="padding:10px; text-align:center; background:#fffbeb; color:#92400e; font-size:11.5px; font-weight:700;">
            ⚠️ แสดง ${displayLimit} จากทั้งหมด ${filteredQueue.length} รายการ (กรุณาใช้ตัวกรอง ปี/เทอม/ชั้น หรือช่องค้นหา เพื่อจำกัดรายการ)
          </td>
        </tr>
      `;
    }

    tbody.innerHTML = html;

    tbody.querySelectorAll('.ncr-item-chk').forEach(cb => {
      cb.onchange = () => {
        const i = parseInt(cb.getAttribute('data-idx'), 10);
        if (slice[i]) slice[i].selected = cb.checked;
        updateSummaryCounts();
      };
    });
  }

  function generateLineSummaryText() {
    const passedTasks = allSheetTasks.filter(t => t.syncStatus === 'success');
    const zeroTasks = allSheetTasks.filter(t => t.syncStatus === 'zero_wait');
    const errorTasks = allSheetTasks.filter(t => t.syncStatus === 'error');
    const totalProcessed = passedTasks.length + zeroTasks.length + errorTasks.length;

    const now = new Date();
    const dateStr = now.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
    const timeStr = now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + ' น.';

    let text = `🧹 สรุปผลการลบ Remark แก้ "ร" ใน SGS\n`;
    text += `🏫 โรงเรียนพัฒนานิคม\n`;
    text += `🗓️ วันที่ ${dateStr} เวลา ${timeStr}\n`;
    text += `━━━━━━━━━━━━━━━━━━\n`;
    text += `✅ เปลี่ยนแล้วมีเกรด (ซิงค์แล้ว): ${passedTasks.length} รายการ\n`;
    text += `🔄 เปลี่ยนแล้วได้ 0/มผ (ปรับเป็นรอแก้ไข): ${zeroTasks.length} รายการ\n`;
    if (errorTasks.length > 0) {
      text += `❌ ไม่สำเร็จ/ยังติด ร: ${errorTasks.length} รายการ\n`;
    }
    text += `รวมดำเนินการ: ${totalProcessed} รายการ\n`;
    text += `━━━━━━━━━━━━━━━━━━\n\n`;

    if (passedTasks.length > 0) {
      text += `✅ รายชื่อที่ได้เกรดแล้ว (สถานะ: ซิงค์แล้ว):\n`;
      passedTasks.forEach((t, i) => {
        text += `${i + 1}. [${t.stuId}] ${t.stuName} (${t.gradeRoom || '-'})\n`;
        text += `   • วิชา: ${t.subjCode} ${t.subjName || ''} (${t.year || '-'}/${t.term || '-'})\n`;
        text += `   • ลบ Remark "${t.oldRemark || '-'}" ➡️ ได้เกรด ${t.verifiedGrade} ✅\n`;
      });
      text += `\n`;
    }

    if (zeroTasks.length > 0) {
      text += `🔄 รายชื่อที่ลบ Remark แล้วได้ 0/มผ (ปรับเป็น "รอแก้ไข"):\n`;
      zeroTasks.forEach((t, i) => {
        text += `${i + 1}. [${t.stuId}] ${t.stuName} (${t.gradeRoom || '-'})\n`;
        text += `   • วิชา: ${t.subjCode} ${t.subjName || ''} (${t.year || '-'}/${t.term || '-'})\n`;
        text += `   • เดิม ร ➡️ กลายเป็น ${t.verifiedGrade} (รอแก้ไขต่อไป)\n`;
      });
      text += `\n`;
    }

    if (errorTasks.length > 0) {
      text += `⚠️ รายการที่พบปัญหา/ยังติด ร:\n`;
      errorTasks.forEach((t, i) => {
        text += `${i + 1}. [${t.stuId}] ${t.stuName} (${t.subjCode}) — ${t.statusMessage}\n`;
      });
    }

    return text;
  }

  let cachedRecentLogs = [];

  function openSgsLogModal() {
    const m = document.getElementById('ncr-log-modal');
    if (m) m.style.display = 'flex';
    fetchAndRenderSgsLogs();
  }

  async function fetchAndRenderSgsLogs() {
    const tbody = document.getElementById('ncr-log-tbody');
    const summaryEl = document.getElementById('ncr-log-summary-line');
    if (tbody) tbody.innerHTML = '<tr><td colspan="6" style="padding:24px; text-align:center; color:#2563eb; font-weight:700;">🔄 กำลังโหลดประวัติจาก SGS_Log...</td></tr>';
    if (summaryEl) summaryEl.textContent = 'กำลังดึงข้อมูลล่าสุดจาก Google Sheets...';
    try {
      const res = await callGasApi('get-sgs-dashboard', {}, 'GET');
      cachedRecentLogs = Array.isArray(res && res.recentLogs) ? res.recentLogs : [];
      renderSgsLogRows();
    } catch (err) {
      if (tbody) tbody.innerHTML = `<tr><td colspan="6" style="padding:24px; text-align:center; color:#dc2626; font-weight:700;">❌ โหลด Log ไม่สำเร็จ: ${escapeHtml(err.message)}</td></tr>`;
      if (summaryEl) summaryEl.textContent = 'โหลดไม่สำเร็จ: ' + err.message;
    }
  }

  function renderSgsLogRows() {
    const tbody = document.getElementById('ncr-log-tbody');
    const summaryEl = document.getElementById('ncr-log-summary-line');
    const onlyRemark = Boolean(document.getElementById('ncr-log-only-remark')?.checked);
    if (!tbody) return;

    const list = onlyRemark
      ? cachedRecentLogs.filter(x => cleanStr(x.message).includes('[ลบ Remark]'))
      : cachedRecentLogs;

    const passedN = list.filter(x => x.status === 'สำเร็จ').length;
    const zeroN = list.filter(x => x.status !== 'สำเร็จ' && cleanStr(x.message).includes('รอแก้ไข')).length;
    const errN = list.length - passedN - zeroN;
    if (summaryEl) {
      summaryEl.textContent = `พบ ${list.length} รายการ (มีเกรดซิงค์แล้ว ${passedN} | ได้ 0 รอแก้ไข ${zeroN} | ผิดพลาด ${errN})`;
    }

    if (list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="padding:24px; text-align:center; color:#64748b;">ยังไม่มีรายการ Log ที่ตรงกับตัวกรองใน 150 รายการล่าสุด</td></tr>';
      return;
    }

    tbody.innerHTML = list.map(item => {
      const isOk = item.status === 'สำเร็จ';
      const isZero = !isOk && cleanStr(item.message).includes('รอแก้ไข');
      const bg = isOk ? '#f0fdf4' : (isZero ? '#fffbeb' : '#fef2f2');
      const pill = isOk
        ? '<span style="background:#dcfce7; color:#166534; padding:2px 7px; border-radius:999px; font-weight:700;">ซิงค์แล้ว</span>'
        : (isZero
            ? '<span style="background:#fef3c7; color:#92400e; padding:2px 7px; border-radius:999px; font-weight:700;">ได้ 0 (รอแก้ไข)</span>'
            : '<span style="background:#fee2e2; color:#991b1b; padding:2px 7px; border-radius:999px; font-weight:700;">ผิดพลาด</span>');
      return `
        <tr style="background:${bg}; border-bottom:1px solid #e2e8f0;">
          <td style="padding:6px; white-space:nowrap; font-size:11px; color:#475569;">${escapeHtml(item.timestamp)}</td>
          <td style="padding:6px;"><b>${escapeHtml(item.stuId)}</b> ${escapeHtml(item.stuName)} <span style="color:#64748b; font-size:10.5px;">(${escapeHtml(item.gradeRoom || '-')})</span></td>
          <td style="padding:6px;"><b>${escapeHtml(item.subjCode)}</b> ${escapeHtml(item.subjName)} <span style="color:#64748b; font-size:10.5px;">(${escapeHtml(item.yearTerm || '-')})</span></td>
          <td style="padding:6px; text-align:center; white-space:nowrap;">${escapeHtml(item.oldGrade || '-')} ➡️ <b>${escapeHtml(item.verifiedGrade || '-')}</b></td>
          <td style="padding:6px; text-align:center;">${pill}</td>
          <td style="padding:6px; font-size:11px; color:#334155;">${escapeHtml(item.message)}</td>
        </tr>
      `;
    }).join('');
  }

  function showLineSummaryModal() {
    const modal = document.getElementById('ncr-line-summary-modal');
    const textarea = document.getElementById('ncr-line-summary-textarea');
    const btnCopy = document.getElementById('ncr-btn-copy-line');
    if (!modal || !textarea) return;

    textarea.value = generateLineSummaryText();
    if (btnCopy) {
      btnCopy.innerHTML = `<span>📲 คัดลอกข้อความส่ง LINE</span>`;
      btnCopy.style.background = 'linear-gradient(135deg, #059669 0%, #10b981 100%)';
    }
    modal.style.display = 'flex';
  }

  function hideLineSummaryModal() {
    const modal = document.getElementById('ncr-line-summary-modal');
    if (modal) modal.style.display = 'none';
  }

  function copyLineSummaryToClipboard() {
    const textarea = document.getElementById('ncr-line-summary-textarea');
    const btnCopy = document.getElementById('ncr-btn-copy-line');
    const text = textarea ? textarea.value : '';
    if (!text) return;

    const setCopiedUI = () => {
      if (btnCopy) {
        btnCopy.innerHTML = `<span>✅ คัดลอกสำเร็จแล้ว!</span>`;
        btnCopy.style.background = 'linear-gradient(135deg, #15803d 0%, #16a34a 100%)';
        setTimeout(() => {
          if (btnCopy) {
            btnCopy.innerHTML = `<span>📲 คัดลอกข้อความส่ง LINE</span>`;
            btnCopy.style.background = 'linear-gradient(135deg, #059669 0%, #10b981 100%)';
          }
        }, 3000);
      }
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(setCopiedUI).catch(() => {
        textarea.focus();
        textarea.select();
        document.execCommand('copy');
        setCopiedUI();
      });
    } else {
      textarea.focus();
      textarea.select();
      document.execCommand('copy');
      setCopiedUI();
    }
  }

  function showGasDeployNotice(count, errMsg = '') {
    const bar = document.getElementById('ncr-gas-notice-bar');
    const txt = document.getElementById('ncr-gas-notice-text');
    const btnRetry = document.getElementById('ncr-btn-retry-sheet');
    if (bar) bar.style.display = 'flex';
    if (btnRetry) btnRetry.style.display = 'flex';
    if (txt) {
      txt.innerHTML = `บันทึกใน SGS แล้ว แต่ยังไม่อัปเดต Google Sheets <b>${count} รายการ</b>${errMsg ? ' (' + escapeHtml(errMsg) + ')' : ''}`;
    }
  }

  function hideGasDeployNotice() {
    const bar = document.getElementById('ncr-gas-notice-bar');
    const btnRetry = document.getElementById('ncr-btn-retry-sheet');
    if (bar) bar.style.display = 'none';
    if (btnRetry) btnRetry.style.display = 'none';
  }

  function buildGasUpdatePayload(task) {
    const isDone = isDoneStatus(task.syncStatus);
    const isPassed = task.outcomeType === 'PASSED_SYNCED';
    const cleanMsg = task.baseResultMessage || task.statusMessage;
    return {
      specialId: task.specialId,
      stuId: task.stuId,
      stuName: task.stuName,
      gradeRoom: task.gradeRoom,
      subjCode: task.subjCode,
      subjName: task.subjName,
      year: task.year,
      term: task.term,
      oldGrade: task.oldGrade,
      newGrade: isPassed ? (task.resolvedNewGrade || '') : '',
      verifiedGrade: task.verifiedGrade || '-',
      // สำคัญ: เฉพาะกรณี "มีเกรด" เท่านั้นที่ส่ง success:true เพื่อเปลี่ยนสถานะเป็น "ซิงค์แล้ว"
      // ส่วนกรณี "ได้ 0" หรือ error ส่ง success:false เพื่อคงสถานะ "รอแก้ไข" ไว้ที่เดิมในชีต และลง SGS_Log ให้ด้วย
      success: isDone && isPassed,
      status: isDone ? (isPassed ? 'สำเร็จ' : 'รอแก้ไข') : 'ผิดพลาด',
      message: `[ลบ Remark] ${cleanMsg}`
    };
  }

  // ส่งรายการลง Google Sheets แบบเรียงคิวทีละชุด (ไม่ยิงชน LockService พร้อมกัน) พร้อมลองซ้ำ 1 รอบหากติดล็อก
  async function flushSheetBatch(tasksBatch, chunkSize = 10) {
    if (!Array.isArray(tasksBatch) || tasksBatch.length === 0) return;

    for (let i = 0; i < tasksBatch.length; i += chunkSize) {
      const chunk = tasksBatch.slice(i, i + chunkSize);
      const items = chunk.map(buildGasUpdatePayload);
      let res = null;
      let lastErr = null;

      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          res = await callGasApi('update-sgs-sync', { items }, 'POST');
          if (res && (res.success || res.status === 'success')) {
            lastErr = null;
            break;
          }
          lastErr = new Error((res && res.message) || 'ไม่สามารถติดต่อ Google Apps Script ได้');
        } catch (err) {
          lastErr = err;
        }
        if (attempt === 0 && lastErr && /lock|ล็อก/i.test(String(lastErr.message))) {
          await sleep(3000);
        } else {
          break;
        }
      }

      if (!lastErr && res && (res.success || res.status === 'success')) {
        chunk.forEach(task => {
          if (isDoneStatus(task.syncStatus)) {
            task.sheetUpdated = true;
            const baseMsg = task.baseResultMessage || task.statusMessage;
            if (task.outcomeType === 'PASSED_SYNCED') {
              task.sheetStatus = 'ซิงค์แล้ว';
              task.statusMessage = `${baseMsg} (อัปเดตชีต "ซิงค์แล้ว" + Log ✅)`;
            } else {
              task.statusMessage = `${baseMsg} (คง "รอแก้ไข" + ลง Log ✅)`;
            }
          }
        });
      } else {
        const errMsg = (lastErr && lastErr.message) || 'อัปเดตชีตไม่สำเร็จ';
        chunk.forEach(task => {
          if (isDoneStatus(task.syncStatus)) {
            task.sheetUpdated = false;
            task.sheetError = errMsg;
            const baseMsg = task.baseResultMessage || task.statusMessage;
            task.statusMessage = `${baseMsg} (⚠️ อัปเดตชีตไม่สำเร็จ: ${errMsg})`;
          }
        });
      }
      renderQueueTable();
    }
  }

  async function retrySheetSync() {
    const needSync = allSheetTasks.filter(t => isDoneStatus(t.syncStatus) && t.sheetUpdated !== true);
    if (needSync.length === 0) {
      alert('ไม่มีรายการที่รออัปเดตลง Google Sheets');
      return;
    }

    setLiveStatus(`⏳ กำลังทยอยส่งผล ${needSync.length} รายการไปอัปเดต Google Sheets (ทีละชุด)...`, '#2563eb');
    await flushSheetBatch(needSync, 15);

    const stillFailed = needSync.filter(t => t.sheetUpdated === false);
    if (stillFailed.length === 0) {
      hideGasDeployNotice();
      setLiveStatus(`✅ อัปเดตผลลง Google Sheets ครบ ${needSync.length} รายการแล้ว!`, '#059669');
      alert(`✅ ส่งผลลง Google Sheets เรียบร้อยแล้ว ${needSync.length} รายการ!`);
    } else {
      showGasDeployNotice(stillFailed.length, stillFailed[0].sheetError || '');
      setLiveStatus(`⚠️ อัปเดตสำเร็จ ${needSync.length - stillFailed.length} / ค้าง ${stillFailed.length} รายการ`, '#dc2626');
    }
  }

  async function waitForWorkerReady(iframe, timeoutMs = 20000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        const win = iframe.contentWindow;
        const doc = iframe.contentDocument || (win && win.document);
        if (win && doc && doc.readyState === 'complete') {
          try {
            win.alert = function (msg) {
              console.log('[SGS ClearRemark Alert]', msg);
              lastAlertMsg = String(msg || '');
              return true;
            };
            win.confirm = function () { return true; };
            win.submitcount = 0;
          } catch (e) {}

          let inAsync = false;
          if (win.Sys && win.Sys.WebForms && win.Sys.WebForms.PageRequestManager) {
            const prm = win.Sys.WebForms.PageRequestManager.getInstance();
            if (prm && prm.get_isInAsyncPostBack()) {
              inAsync = true;
            }
          }
          if (!inAsync && doc.body) {
            return { win, doc };
          }
        }
      } catch (e) {}
      await sleep(120);
    }
    throw new Error('หน้าเว็บ SGS ใช้เวลาโหลดนานเกินกำหนด (Timeout)');
  }

  function setSgsSearchField(win, doc, inputId, watermarkId, clientStateId, value) {
    const strVal = cleanStr(value);
    const inp = doc.getElementById(inputId);
    if (!inp) return;

    try {
      inp.focus();
      inp.dispatchEvent(new Event('focus', { bubbles: false }));
      inp.dispatchEvent(new KeyboardEvent('keypress', { key: strVal[0] || '0', keyCode: 48, charCode: 48, bubbles: true }));
    } catch (e) {}

    try {
      if (win && typeof win.$find === 'function') {
        const wm = win.$find(watermarkId);
        if (wm && typeof wm.set_Text === 'function') {
          wm.set_Text(strVal);
        }
      }
    } catch (e) {}

    try {
      if (win && win.Sys && win.Sys.Extended && win.Sys.Extended.UI && win.Sys.Extended.UI.TextBoxWrapper) {
        const wrapper = win.Sys.Extended.UI.TextBoxWrapper.get_Wrapper(inp);
        if (wrapper) {
          wrapper.set_IsWatermarked(false);
          if (typeof wrapper.set_Current === 'function') wrapper.set_Current(strVal);
          if (typeof wrapper.set_Value === 'function') wrapper.set_Value(strVal);
        }
      }
    } catch (e) {}

    inp.classList.remove('Search_InputHint');
    inp.value = strVal;
    const cs = doc.getElementById(clientStateId);
    if (cs) cs.value = '';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function findMatchingStudentRowInDoc(doc, task) {
    const allRows = Array.from(doc.querySelectorAll('.tre table tr, table.dBody tr'));
    const dataRows = allRows.filter(tr => tr.querySelectorAll('td.ttc').length >= 9);
    if (dataRows.length === 0) return null;

    const targetStuId = cleanStr(task.stuId).replace(/^0+/, '');
    const targetSubj = cleanStr(task.subjCode);
    const targetYear = cleanStr(task.year);
    const targetTerm = cleanStr(task.term);

    const matches = dataRows.filter(tr => {
      const cells = tr.querySelectorAll('td.ttc');
      const cellSubj = cleanStr(cells[3] ? cells[3].innerText : '');
      const cellSubjCode = cellSubj.split(/[\s(]+/)[0];
      const cellStuId = cleanStr(cells[5] ? cells[5].innerText : '').replace(/^0+/, '');
      const stuOk = !targetStuId || cellStuId === targetStuId;
      const subjOk = !targetSubj || cellSubj === targetSubj || cellSubjCode === targetSubj;
      return stuOk && subjOk;
    });

    if (matches.length === 0) {
      if (dataRows.length === 1 && cleanStr(dataRows[0].innerText).includes(targetStuId) && cleanStr(dataRows[0].innerText).includes(targetSubj)) {
        return dataRows[0];
      }
      return null;
    }

    const normTargetYr = targetYear ? targetYear.split('/')[0].trim() : '';
    const exactTerm = matches.find(tr => {
      const cells = tr.querySelectorAll('td.ttc');
      const cellYr = cleanStr(cells[0] ? cells[0].innerText : '').split('/')[0].trim();
      const cellTr = cleanStr(cells[1] ? cells[1].innerText : '');
      const yrOk = !normTargetYr || cellYr === normTargetYr;
      const trOk = !targetTerm || cellTr === targetTerm;
      return yrOk && trOk;
    });

    if (exactTerm) return exactTerm;
    if (matches.length === 1 && !normTargetYr && !targetTerm) return matches[0];
    return null;
  }

  function diagnoseSgsSearchResult(doc, task) {
    const allRows = Array.from(doc.querySelectorAll('.tre table tr, table.dBody tr'));
    const dataRows = allRows.filter(tr => tr.querySelectorAll('td.ttc').length >= 9);
    const stuVal = cleanStr(doc.getElementById('ctl00_PageContent_TblTranscriptsSearch5')?.value);
    const subjVal = cleanStr(doc.getElementById('ctl00_PageContent_TblTranscriptsSearch')?.value);
    const yrVal = cleanStr(doc.getElementById('ctl00_PageContent_xYrFilter')?.value);
    const trVal = cleanStr(doc.getElementById('ctl00_PageContent_xTrFilter')?.value);

    if (dataRows.length === 0) {
      return `ไม่พบรายการใน SGS (${task.stuId} / ${task.subjCode} ปี ${task.year}/${task.term}) — ตาราง SGS คืน 0 แถว [ช่องค้นหา: "${stuVal}", "${subjVal}", ปี: ${yrVal || '-'}, เทอม: ${trVal || '-'}]`;
    }
    const samples = dataRows.slice(0, 2).map(tr => {
      const c = tr.querySelectorAll('td.ttc');
      return `${cleanStr(c[0]?.innerText)}/${cleanStr(c[1]?.innerText)} ${cleanStr(c[3]?.innerText)} (${cleanStr(c[5]?.innerText)})`;
    }).join(' | ');
    return `ไม่พบแถวที่ตรงกัน (${task.stuId} / ${task.subjCode} ปี ${task.year}/${task.term}) — SGS แสดง ${dataRows.length} แถว: [${samples}]`;
  }

  async function performSgsSearch(iframe, task) {
    let { win, doc } = await waitForWorkerReady(iframe);

    const searchStuInput = doc.getElementById('ctl00_PageContent_TblTranscriptsSearch5');
    const searchSubjInput = doc.getElementById('ctl00_PageContent_TblTranscriptsSearch');
    if (!searchStuInput || !searchSubjInput) {
      iframe.src = SGS_EDIT_ALL_PATH;
      await sleep(1500);
      ({ win, doc } = await waitForWorkerReady(iframe));
    }

    if (!doc.getElementById('ctl00_PageContent_TblTranscriptsSearch5')) {
      throw new Error('SESSION_EXPIRED: ไม่พบช่องค้นหาใน SGS (กรุณาตรวจสอบว่ายังล็อกอิน SGS อยู่)');
    }

    // ตรวจสอบให้ตัวกรองปี/เทอม/ระดับชั้น/กลุ่มสาระในหน้าค้นหาเป็น "--ANY--" (ทั้งหมด) เพื่อไม่ให้บังข้อมูลปี 67-68
    ['ctl00_PageContent_xYrFilter', 'ctl00_PageContent_xTrFilter', 'ctl00_PageContent_SubjectGroupIDFilter', 'ctl00_PageContent_xClassLevelIDFilter'].forEach(fId => {
      const sel = doc.getElementById(fId);
      if (sel && sel.value !== '--ANY--') {
        sel.value = '--ANY--';
      }
    });

    setSgsSearchField(
      win,
      doc,
      'ctl00_PageContent_TblTranscriptsSearch5',
      'ctl00_PageContent_TextBoxWatermark',
      'ctl00_PageContent_TextBoxWatermark_ClientState',
      task.stuId
    );
    setSgsSearchField(
      win,
      doc,
      'ctl00_PageContent_TblTranscriptsSearch',
      'ctl00_PageContent_TextBoxWatermark1',
      'ctl00_PageContent_TextBoxWatermark1_ClientState',
      task.subjCode
    );

    await sleep(100);

    const oldMarker = doc.getElementById('ctl00_PageContent_TblTranscriptsToggleAll') || doc.querySelector('.tre table');
    if (oldMarker) oldMarker.setAttribute('data-ncr-stale', '1');
    try { win.submitcount = 0; } catch (e) {}

    const searchBtn =
      doc.getElementById('ctl00_PageContent_TblTranscriptsSearchButton__Button') ||
      doc.getElementById('ctl00_PageContent_TblTranscriptsSearchButton_Button') ||
      doc.getElementById('ctl00_PageContent_TblTranscriptsSearchButton') ||
      doc.querySelector('a[id*="TblTranscriptsSearchButton"], input[id*="TblTranscriptsSearchButton"], a[href*="TblTranscriptsSearchButton"]');

    if (searchBtn) {
      searchBtn.click();
    } else if (win && typeof win.__doPostBack === 'function') {
      win.__doPostBack('ctl00$PageContent$TblTranscriptsSearchButton$_Button', '');
    } else {
      throw new Error('ไม่พบปุ่มค้นหา (#ctl00_PageContent_TblTranscriptsSearchButton__Button)');
    }

    const waitStart = Date.now();
    while (Date.now() - waitStart < 10000) {
      await sleep(120);
      ({ win, doc } = await waitForWorkerReady(iframe));
      const curMarker = doc.getElementById('ctl00_PageContent_TblTranscriptsToggleAll') || doc.querySelector('.tre table');
      if (curMarker && curMarker.getAttribute('data-ncr-stale') !== '1') {
        break;
      }
    }
    await sleep(150);
    return { win, doc };
  }

  function findRemarkControl(row, cells) {
    let inp = row.querySelector('input[id*="Remark"], input[name*="Remark"], select[id*="Remark"], select[name*="Remark"], textarea[id*="Remark"], textarea[name*="Remark"]');
    if (!inp && cells && cells[11]) {
      inp = cells[11].querySelector('input, select, textarea');
    }
    return inp;
  }

  function readRemarkValue(remarkCtrl, cells) {
    if (remarkCtrl) {
      return cleanStr(remarkCtrl.value);
    }
    if (cells && cells[11]) {
      return cleanStr(cells[11].innerText);
    }
    return '';
  }

  function buildOutcomeResult(oldRemark, verifiedGrade, alreadyEmpty, cells) {
    const cls = classifyGradeAfterRemarkClear(verifiedGrade);
    if (cls.outcome === 'PASSED_SYNCED') {
      if (cells && cells[11]) {
        cells[11].style.backgroundColor = '#86efac';
        cells[11].style.border = '2px solid #16a34a';
      }
      if (cells && cells[8]) {
        cells[8].style.backgroundColor = '#86efac';
        cells[8].style.fontWeight = '900';
        cells[8].style.border = '2px solid #16a34a';
      }
      return {
        success: true,
        outcome: 'PASSED_SYNCED',
        targetSheetStatus: 'ซิงค์แล้ว',
        nextOldGrade: null,
        resolvedNewGrade: cls.newGrade,
        oldRemark,
        verifiedRemark: '',
        verifiedGrade,
        message: `${alreadyEmpty ? 'Remark ว่างอยู่แล้ว' : `ลบ Remark "${oldRemark}" แล้ว`} ➡️ ได้เกรด ${verifiedGrade} (ซิงค์แล้ว)`
      };
    }

    if (cls.outcome === 'ZERO_WAIT') {
      if (cells && cells[11]) {
        cells[11].style.backgroundColor = '#fde68a';
        cells[11].style.border = '2px solid #d97706';
      }
      if (cells && cells[8]) {
        cells[8].style.backgroundColor = '#fef3c7';
        cells[8].style.fontWeight = '900';
        cells[8].style.border = '2px solid #d97706';
      }
      return {
        success: true,
        outcome: 'ZERO_WAIT',
        targetSheetStatus: 'รอแก้ไข',
        nextOldGrade: cls.nextOldGrade,
        resolvedNewGrade: '',
        oldRemark,
        verifiedRemark: '',
        verifiedGrade,
        message: `${alreadyEmpty ? 'Remark ว่างอยู่แล้ว' : `ลบ Remark "${oldRemark}" แล้ว`} ➡️ กลายเป็น ${verifiedGrade} (ปรับเป็นรอแก้ไข)`
      };
    }

    if (cells && cells[8]) {
      cells[8].style.backgroundColor = '#fca5a5';
      cells[8].style.border = '2px solid #dc2626';
    }
    return {
      success: false,
      outcome: 'STILL_R',
      targetSheetStatus: null,
      nextOldGrade: null,
      resolvedNewGrade: '',
      oldRemark,
      verifiedRemark: '',
      verifiedGrade: verifiedGrade || '-',
      message: `${alreadyEmpty ? 'Remark ว่างอยู่แล้ว' : `ลบ Remark "${oldRemark}" แล้ว`} แต่ช่อง 8 ยังแสดง "${verifiedGrade || 'ว่าง'}"`
    };
  }

  // ดำเนินการลบ Remark ออกอย่างเดียว + รีเช็คเกรดช่อง 8
  async function processSingleRemarkClearTask(iframe, task, idx, totalSelected) {
    lastAlertMsg = '';

    task.statusMessage = `กำลังค้นหา รหัส ${task.stuId} วิชา ${task.subjCode}...`;
    renderQueueTable();
    setLiveStatus(`🔎 [${idx + 1}/${totalSelected}] ค้นหา ${task.stuId} ${task.stuName} (${task.subjCode})...`, '#2563eb');

    let { win, doc } = await performSgsSearch(iframe, task);

    let row = findMatchingStudentRowInDoc(doc, task);
    if (!row) {
      return {
        success: false,
        outcome: 'ERROR',
        oldRemark: '-',
        verifiedRemark: '-',
        verifiedGrade: '-',
        message: diagnoseSgsSearchResult(doc, task)
      };
    }

    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const cellsBefore = row.querySelectorAll('td.ttc');
    const currentDisplayedGrade = cleanStr(cellsBefore[8] ? cellsBefore[8].innerText : '');
    const remarkCtrl = findRemarkControl(row, cellsBefore);
    const rawRemarkVal = remarkCtrl ? String(remarkCtrl.value || '') : '';
    const oldRemark = readRemarkValue(remarkCtrl, cellsBefore);
    task.oldRemark = oldRemark || '(ว่าง)';

    if (!remarkCtrl || remarkCtrl.disabled || remarkCtrl.readOnly) {
      if (!oldRemark) {
        return buildOutcomeResult('(ว่าง)', currentDisplayedGrade, true, cellsBefore);
      }
      return {
        success: false,
        outcome: 'ERROR',
        oldRemark,
        verifiedRemark: oldRemark,
        verifiedGrade: currentDisplayedGrade || '-',
        message: `ช่อง Remark ถูกล็อก/แก้ไขไม่ได้ (ค่าปัจจุบัน: "${oldRemark}")`
      };
    }

    if (rawRemarkVal === '') {
      return buildOutcomeResult('(ว่าง)', currentDisplayedGrade, true, cellsBefore);
    }

    // ลบค่าในช่อง Remark ให้ว่างเปล่าอย่างเดียว (ไม่แตะช่อง ReGr / RepeatGr)
    task.statusMessage = `กำลังลบ Remark "${oldRemark}" ออก...`;
    renderQueueTable();
    setLiveStatus(`🧹 [${idx + 1}/${totalSelected}] ล้างช่อง Remark ("${oldRemark}") ของ ${task.stuName}...`, '#ea580c');

    remarkCtrl.style.backgroundColor = '#fef08a';
    remarkCtrl.style.border = '2px solid #ca8a04';
    remarkCtrl.focus();
    remarkCtrl.value = '';
    remarkCtrl.dispatchEvent(new Event('input', { bubbles: true }));
    remarkCtrl.dispatchEvent(new Event('change', { bubbles: true }));
    remarkCtrl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', keyCode: 9, bubbles: true }));
    remarkCtrl.blur();

    await sleep(250);

    task.statusMessage = `กำลังกดบันทึกและรอรีเช็ค...`;
    renderQueueTable();
    setLiveStatus(`💾 [${idx + 1}/${totalSelected}] กำลังบันทึกข้อมูลของ ${task.stuName}...`, '#0284c7');

    const saveBtn = doc.getElementById('ctl00_PageContent_TblTranscriptsSaveButton') ||
                    doc.querySelector('input[id*="SaveButton"], input[name*="SaveButton"]');
    if (!saveBtn) {
      return {
        success: false,
        outcome: 'ERROR',
        oldRemark,
        verifiedRemark: oldRemark,
        verifiedGrade: currentDisplayedGrade || '-',
        message: 'ไม่พบปุ่มบันทึก (#ctl00_PageContent_TblTranscriptsSaveButton)'
      };
    }

    const oldSaveMarker = doc.getElementById('ctl00_PageContent_TblTranscriptsToggleAll') || doc.querySelector('.tre table');
    if (oldSaveMarker) oldSaveMarker.setAttribute('data-ncr-stale', '1');
    try { win.submitcount = 0; } catch (e) {}

    let frameReloaded = false;
    iframe.addEventListener('load', () => { frameReloaded = true; }, { once: true });

    saveBtn.click();

    const waitSaveStart = Date.now();
    while (Date.now() - waitSaveStart < 10000) {
      await sleep(150);
      if (frameReloaded) break;
      try {
        const curDoc = iframe.contentDocument || (iframe.contentWindow && iframe.contentWindow.document);
        const curMarker = curDoc && (curDoc.getElementById('ctl00_PageContent_TblTranscriptsToggleAll') || curDoc.querySelector('.tre table'));
        if (curMarker && curMarker.getAttribute('data-ncr-stale') !== '1') {
          break;
        }
      } catch (e) {}
    }
    await sleep(250);
    ({ win, doc } = await waitForWorkerReady(iframe));
    await sleep(200);

    // รีเช็คหลังบันทึกว่าช่อง Remark ว่างจริง และอ่านเกรดช่องที่ 8
    task.statusMessage = `กำลังรีเช็ค Remark และเกรดช่อง 8...`;
    renderQueueTable();
    setLiveStatus(`🔍 [${idx + 1}/${totalSelected}] รีเช็ค Remark และเกรดช่อง 8...`, '#7c3aed');

    let verifyRow = findMatchingStudentRowInDoc(doc, task);
    if (!verifyRow) {
      ({ win, doc } = await performSgsSearch(iframe, task));
      verifyRow = findMatchingStudentRowInDoc(doc, task);
    }

    if (!verifyRow) {
      return {
        success: false,
        outcome: 'ERROR',
        oldRemark,
        verifiedRemark: '-',
        verifiedGrade: '-',
        message: 'รีเช็คไม่ผ่าน: ไม่พบแถวนักเรียนหลังกดบันทึก'
      };
    }

    verifyRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const verifyCells = verifyRow.querySelectorAll('td.ttc');
    const verifyRemarkCtrl = findRemarkControl(verifyRow, verifyCells);
    const verifiedRemark = readRemarkValue(verifyRemarkCtrl, verifyCells);
    const verifiedGrade = cleanStr(verifyCells[8] ? verifyCells[8].innerText : '');

    if (verifiedRemark === '') {
      return buildOutcomeResult(oldRemark, verifiedGrade, false, verifyCells);
    } else {
      if (verifyCells[11]) {
        verifyCells[11].style.backgroundColor = '#fca5a5';
        verifyCells[11].style.border = '2px solid #dc2626';
      }
      return {
        success: false,
        outcome: 'ERROR',
        oldRemark,
        verifiedRemark,
        verifiedGrade: verifiedGrade || '-',
        message: `รีเช็คไม่ผ่าน: Remark ยังเหลือ "${verifiedRemark}"${lastAlertMsg ? ' [Alert: ' + lastAlertMsg + ']' : ''}`
      };
    }
  }

  async function startClearLoop() {
    if (isSyncRunning) return;

    const pendingItems = filteredQueue.filter(x => x.selected && !isDoneStatus(x.syncStatus));
    if (pendingItems.length === 0) {
      alert('กรุณาติ๊กเลือกรายการที่ต้องการลบ Remark อย่างน้อย 1 รายการครับ');
      return;
    }

    const iframe = document.getElementById('ncr-worker-frame');
    if (!iframe) return;

    const shouldUpdateSheet = Boolean(document.getElementById('ncr-chk-update-sheet')?.checked);

    isSyncRunning = true;
    stopRequested = false;

    const btnStart = document.getElementById('ncr-btn-start');
    const btnStop = document.getElementById('ncr-btn-stop');
    const btnReload = document.getElementById('ncr-btn-reload');
    if (btnStart) btnStart.style.display = 'none';
    if (btnStop) btnStop.style.display = 'flex';
    if (btnReload) btnReload.disabled = true;

    let donePassed = 0;
    let doneZero = 0;
    let doneError = 0;
    let sheetQueue = [];

    for (let i = 0; i < pendingItems.length; i++) {
      if (stopRequested) break;

      const task = pendingItems[i];
      currentSyncIndex = i;
      task.syncStatus = 'running';
      renderQueueTable();

      const rowIdxInFiltered = filteredQueue.indexOf(task);
      const rowEl = document.getElementById(`ncr-row-${rowIdxInFiltered}`);
      if (rowEl) rowEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

      try {
        const result = await processSingleRemarkClearTask(iframe, task, i, pendingItems.length);
        task.oldRemark = result.oldRemark;
        task.verifiedRemark = result.verifiedRemark;
        task.verifiedGrade = result.verifiedGrade;
        task.outcomeType = result.outcome;

        if (result.success) {
          task.selected = false;
          task.targetSheetStatus = result.targetSheetStatus;
          task.nextOldGrade = result.nextOldGrade;
          task.resolvedNewGrade = result.resolvedNewGrade;
          task.baseResultMessage = result.message;
          task.statusMessage = shouldUpdateSheet ? `${result.message} (รอบันทึกลงชีต...)` : result.message;
          task.alreadyClearedInLog = true;
          saveLocalClearedItem(task.subjCode, task.stuId, result.verifiedGrade, result.outcome === 'ZERO_WAIT' ? 'ได้ 0 (ทำแล้ว)' : 'ซิงค์แล้ว');

          if (result.outcome === 'ZERO_WAIT') {
            task.syncStatus = 'zero_wait';
            doneZero++;
          } else {
            task.syncStatus = 'success';
            donePassed++;
          }
          if (shouldUpdateSheet) sheetQueue.push(task);
        } else {
          task.syncStatus = 'error';
          task.baseResultMessage = result.message;
          task.statusMessage = result.message;
          doneError++;
          if (shouldUpdateSheet) sheetQueue.push(task);
        }
      } catch (err) {
        task.syncStatus = 'error';
        task.baseResultMessage = err.message || 'เกิดข้อผิดพลาดระหว่างทำงาน';
        task.statusMessage = task.baseResultMessage;
        doneError++;

        if (String(err.message || '').includes('SESSION_EXPIRED')) {
          renderQueueTable();
          updateSummaryCounts();
          alert('⚠️ เซสชันการล็อกอิน SGS หมดอายุ!\nกรุณาล็อกอินเข้าสู่ระบบ SGS ในหน้าจอด้านขวา แล้วกด "▶ เริ่มลบ Remark + รีเช็คอัตโนมัติ" อีกครั้งครับ');
          break;
        }
      }

      renderQueueTable();
      updateSummaryCounts();

      // ส่งอัปเดตลง Google Sheets เป็นชุดละ 10 รายการแบบเรียงคิว ป้องกันการแย่ง LockService พร้อมกัน
      if (shouldUpdateSheet && sheetQueue.length >= 10) {
        setLiveStatus('⏳ กำลังบันทึกผลชุดละ 10 รายการลง Google Sheets...', '#2563eb');
        const batch = sheetQueue.splice(0, sheetQueue.length);
        await flushSheetBatch(batch, 10);
      }

      await sleep(150);
    }

    if (shouldUpdateSheet && sheetQueue.length > 0) {
      setLiveStatus(`⏳ กำลังบันทึกผลที่เหลือ ${sheetQueue.length} รายการลง Google Sheets...`, '#2563eb');
      const batch = sheetQueue.splice(0, sheetQueue.length);
      await flushSheetBatch(batch, 10);
    }

    isSyncRunning = false;
    currentSyncIndex = -1;
    if (btnStart) btnStart.style.display = 'flex';
    if (btnStop) btnStop.style.display = 'none';
    if (btnReload) btnReload.disabled = false;

    const failedSheetTasks = allSheetTasks.filter(t => isDoneStatus(t.syncStatus) && t.sheetUpdated === false);
    if (failedSheetTasks.length > 0) {
      showGasDeployNotice(failedSheetTasks.length, failedSheetTasks[0].sheetError || '');
      setLiveStatus(`⚠️ ใน SGS ผ่านแล้ว แต่ยังไม่อัปเดตชีต ${failedSheetTasks.length} รายการ (กดปุ่ม "ส่งผลลงชีตซ้ำ" ได้)`, '#dc2626');
    } else {
      hideGasDeployNotice();
      if (stopRequested) {
        setLiveStatus(`⏸ หยุดพักแล้ว (มีเกรด ${donePassed} | ได้ 0 ${doneZero} | ผิดพลาด ${doneError})`, '#b45309');
      } else {
        setLiveStatus(`🎉 เสร็จสิ้น! มีเกรด(ซิงค์แล้ว) ${donePassed} | ได้ 0(รอแก้ไข) ${doneZero} | พลาด ${doneError}`, doneError > 0 ? '#b45309' : '#059669');
      }
    }

    if (!stopRequested && (donePassed + doneZero + doneError > 0)) {
      setTimeout(() => showLineSummaryModal(), 450);
    }
  }

  window.openNextSgsClearRemarkModal = openNextSgsClearRemarkModal;

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg && msg.action === 'OPEN_SGS_CLEAR_REMARK_MODAL') {
        openNextSgsClearRemarkModal();
        sendResponse({ ok: true });
      }
    });
  }

  function initOnLoad() {
    createFloatingLauncher();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initOnLoad);
  } else {
    initOnLoad();
  }
})();
