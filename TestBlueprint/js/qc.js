/**
 * ตัวตรวจข้อสอบเชิงกลไก (สาย B · R2 ชั้น 1) — ทำงานในเบราว์เซอร์ 100% ข้อสอบไม่ออกจากเครื่อง
 *  1) docxXmlToParas(xml)  : word/document.xml → ย่อหน้า {text, emph:[[s,e]], img, inTable}
 *  2) parseExam(paras)     : แยกหัวกระดาษ / ตอน / ข้อ / ตัวเลือก
 *  3) checkExam(exam, opt) : ตรวจ → [{lvl:'red'|'yellow', no, msg}]  (red = ต้องแก้ก่อนส่ง, yellow = ควรดู)
 * ไม่ใช้ AI · ข้อสอบที่มีสมการ (OMML/MathType) ยังอ่านไม่ได้ จะแจ้งให้ตรวจด้วยตา
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.QC = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ---------------------------------------------------------------- 1) docx XML → ย่อหน้า
  const decode = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');

  function docxXmlToParas(xml, numberingXml) {
    // กล่องข้อความมี 2 ชุด (mc:Choice + mc:Fallback) → ตัดชุดสำรองทิ้ง กันข้อความซ้ำ
    xml = String(xml).replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '');
    const TOK = /<(\/?)([a-zA-Z]+:[a-zA-Z]+)\b([^>]*?)(\/?)>|([^<]+)/g;
    const out = [], stack = [];
    let inT = false, inRPr = false, run = null, tbl = 0, math = 0, m;
    const cur = () => stack[stack.length - 1];
    while ((m = TOK.exec(xml))) {
      const [, close, tag, attrs, self, text] = m;
      if (text !== undefined) {
        if (inT && cur()) {
          const p = cur(), s = p.text.length, t = decode(text);
          p.text += t;
          if (run && (run.b || run.u)) p.emph.push([s, s + t.length]);
          if (run && run.mk) (p.mark ||= []).push([s, s + t.length]);
        }
        continue;
      }
      if (tag === 'w:p') {
        if (self) { out.push({ text: '', emph: [], img: false, inTable: tbl > 0, math: false }); continue; }
        if (!close) stack.push({ text: '', emph: [], img: false, inTable: tbl > 0, math: false });
        else if (stack.length) out.push(stack.pop());
      } else if (tag === 'w:ilvl' && cur()) (cur().num ||= {}).ilvl = +((attrs.match(/w:val="(\d+)"/) || [])[1] || 0);
      else if (tag === 'w:numId' && cur()) (cur().num ||= {}).numId = (attrs.match(/w:val="(\d+)"/) || [])[1];
      else if (tag === 'w:tbl') tbl += close ? -1 : (self ? 0 : 1);
      else if (tag === 'w:r') { if (!close && !self) run = { b: false, u: false, mk: false }; else if (close) run = null; }
      else if (tag === 'w:rPr') inRPr = !close && !self;
      else if (tag === 'w:b' && inRPr && run) run.b = !/w:val="(0|false)"/.test(attrs);
      else if (tag === 'w:u' && inRPr && run) run.u = !/w:val="none"/.test(attrs);
      else if (tag === 'w:highlight' && inRPr && run) run.mk = !/w:val="none"/.test(attrs);
      else if (tag === 'w:shd' && inRPr && run) run.mk = run.mk || /w:fill="(?!auto|FFFFFF|ffffff)[0-9A-Fa-f]{6}"/.test(attrs);
      else if (tag === 'w:color' && inRPr && run) run.mk = run.mk || /w:val="(?!auto|000000)[0-9A-Fa-f]{6}"/.test(attrs);
      else if (tag === 'w:t') inT = !close && !self;
      else if ((tag === 'w:tab' || tag === 'w:ptab') && cur() && !inRPr) cur().text += '\t';
      else if ((tag === 'w:br' || tag === 'w:cr') && cur()) cur().text += '\n';
      else if ((tag === 'w:drawing' || tag === 'w:pict' || tag === 'w:object') && cur() && !close) cur().img = true;
      else if ((tag === 'm:oMath' || tag === 'm:oMathPara') && cur() && !close && !self) { cur().math = true; math++; }
    }
    if (numberingXml) applyNumbering(out, numberingXml);
    return out;
  }

  // เลขข้อ/ตัวเลือกที่ Word ใส่ให้อัตโนมัติ (ไม่ได้พิมพ์เอง) → เติมหน้าย่อหน้าให้เหมือนที่เห็นบนกระดาษ
  const THAI_L = 'กขคงจฉชซฌญฎฏฐฑฒณดตถทธนบปผฝพฟภมยรลวศษสหฬอฮ';
  function fmtNum(n, f) {
    if (f === 'thaiNumbers' || f === 'thaiCounting') return String(n).replace(/\d/g, d => '๐๑๒๓๔๕๖๗๘๙'[d]);
    if (f === 'thaiLetters') return THAI_L[n - 1] || String(n);
    if (f === 'lowerLetter') return String.fromCharCode(96 + n);
    if (f === 'upperLetter') return String.fromCharCode(64 + n);
    return String(n);
  }
  function applyNumbering(paras, nx) {
    const abs = {}, nums = {};
    for (const a of nx.matchAll(/<w:abstractNum\b[^>]*w:abstractNumId="(\d+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g)) {
      const lv = {};
      for (const l of a[2].matchAll(/<w:lvl\b[^>]*w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvl>/g))
        lv[l[1]] = { fmt: (l[2].match(/<w:numFmt w:val="([^"]+)"/) || [])[1] || 'decimal', text: decode((l[2].match(/<w:lvlText w:val="([^"]*)"/) || [])[1] || ''),
                     start: +((l[2].match(/<w:start w:val="(\d+)"/) || [])[1] || 1) };
      abs[a[1]] = lv;
    }
    for (const n of nx.matchAll(/<w:num\b[^>]*w:numId="(\d+)"[^>]*>([\s\S]*?)<\/w:num>/g)) nums[n[1]] = (n[2].match(/<w:abstractNumId w:val="(\d+)"/) || [])[1];
    const cnt = {};
    paras.forEach(p => {
      if (!p.num || !p.num.numId || p.num.numId === '0') return;
      const aid = nums[p.num.numId], lv = abs[aid]; if (!lv) return;
      const il = p.num.ilvl || 0, def = lv[il]; if (!def || def.fmt === 'bullet' || def.fmt === 'none') return;
      const c = cnt[aid] ||= {};
      c[il] = (c[il] ?? (def.start - 1)) + 1;
      Object.keys(c).forEach(k => { if (+k > il) delete c[k]; });
      const label = def.text.replace(/%(\d)/g, (_, d) => { const L = lv[+d - 1]; return fmtNum(c[+d - 1] ?? (L ? L.start : 1), L ? L.fmt : 'decimal'); });
      if (!label) return;
      const pre = label + ' ';
      p.text = pre + p.text; p.emph = (p.emph || []).map(([a, b]) => [a + pre.length, b + pre.length]); p.mark = (p.mark || []).map(([a, b]) => [a + pre.length, b + pre.length]); p.autoNum = true;
    });
  }

  // ---------------------------------------------------------------- 2) แยกโครงสร้างข้อสอบ
  const CIRCLE = '①②③④⑤⑥';
  const THAI = 'กขคงจฉ';
  const norm = s => String(s || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
  const thaiNum = s => String(s).replace(/[๐-๙]/g, d => '๐๑๒๓๔๕๖๗๘๙'.indexOf(d));
  const isFiller = s => /^[.…_\-*=·\s]{5,}$/.test(s) || /^(…|\.){5,}/.test(s.trim());

  // แยกตัวเลือกในบรรทัด (ทั้งบรรทัดละตัว และหลายตัวคั่นด้วยแท็บ) → [{k: 0..5, text}] หรือ null
  // marker: ① … | ก. ก) (ก) | 1) (1) a) A.
  const MARK = /(^|[\s\t])(?:([①-⑥])|\(?([กขคงจ])\s*[.)]|\(([1-6])\)|([1-6])\)|\(?([a-eA-E])[.)])\s*/g;
  function splitChoices(line, style) {
    const hits = [];
    let m;
    MARK.lastIndex = 0;
    while ((m = MARK.exec(line))) {
      let k = -1, st = null;
      if (m[2]) { k = CIRCLE.indexOf(m[2]); st = 'circle'; }
      else if (m[3]) { k = THAI.indexOf(m[3]); st = 'thai'; }
      else if (m[4] || m[5]) { k = +(m[4] || m[5]) - 1; st = 'num'; }
      else if (m[6]) { k = 'abcde'.indexOf(m[6].toLowerCase()); st = 'latin'; }
      if (style && st !== style) continue;
      hits.push({ k, st, at: m.index + m[1].length, end: MARK.lastIndex });
    }
    if (!hits.length || hits[0].at !== line.search(/\S/)) return null;   // ต้องขึ้นต้นบรรทัดด้วย marker
    const st = hits[0].st;
    const same = hits.filter(h => h.st === st);
    return { style: st, list: same.map((h, i) => { const e = i + 1 < same.length ? same[i + 1].at : line.length; return { k: h.k, text: norm(line.slice(h.end, e)), s: h.at, e }; }) };
  }

  // ตัวเลือกที่ถูกทำเครื่องหมาย (ตัวหนา/ขีดเส้นใต้/ไฮไลต์/สี/✓) — ใช้ดึงเฉลยจากไฟล์ฉบับเฉลย
  const TICK = /\s*[✓✔☑]\s*/g;
  const isMarked = (L, s, e, text) => /[✓✔☑]/.test(text) ||
    [...(L.p.emph || []), ...(L.p.mark || [])].some(([a, b]) => a < e && b > s && (Math.min(b, e) - Math.max(a, s)) >= Math.max(1, norm(text).length * 0.5));
  function parseExam(paras) {
    const lines = [];
    paras.forEach((p, i) => {   // ขึ้นบรรทัดใหม่ในย่อหน้า (Shift+Enter) = คนละบรรทัด เช่น ตัวเลือกเรียงใต้โจทย์
      let off = 0;
      String(p.text || '').split('\n').forEach(part => {
        const cut = r => (r || []).map(([a, b]) => [a - off, b - off]).filter(([a, b]) => b > 0 && a < part.length);
        lines.push({ i, raw: thaiNum(part.replace(/ /g, ' ')), p: { ...p, emph: cut(p.emph), mark: cut(p.mark) } });
        off += part.length + 1;
      });
    });
    const exam = { header: { lines: [] }, sections: [], items: [], hasMath: paras.some(p => p.math), notes: [] };
    let sec = null, item = null, started = false, style = null, inKey = false;
    exam.keyLines = [];
    const newSec = (no, title) => { sec = { no, title, kind: /อัตนัย|เขียน|อธิบาย|ตอบคำถาม|แสดงวิธี/.test(title) ? 'subjective' : /ปรนัย|ตัวเลือก|ระบาย|เลือกคำตอบ/.test(title) ? 'objective' : '', stated: statedCount(title), items: [] }; exam.sections.push(sec); };
    const close = () => { item = null; };
    for (const L of lines) {
      const t = L.raw, n = norm(t);
      if (!n || isFiller(n)) continue;
      // ส่วนเฉลยท้ายไฟล์ (ฉบับเฉลย): เก็บแยก ไม่นับเป็นข้อสอบ
      if (started && /^(?:เฉลย|แนวคำตอบ|คำตอบที่ถูก)/.test(n)) { close(); inKey = true; exam.keyLines.push(n); continue; }
      if (inKey) { exam.keyLines.push(n); continue; }
      if (/^กระดาษคำตอบ/.test(n)) { close(); exam.notes.push({ i: L.i, kind: 'answersheet' }); continue; }
      const secM = n.match(/^(?:คำสั่ง\s*)?ตอนที่\s*(\d+)/);
      if (secM && (started || !exam.sections.some(s => s.no === +secM[1]))) {
        close();
        if (!started) { exam.header.sectionsStated = exam.header.sectionsStated || []; exam.header.sectionsStated.push({ no: +secM[1], text: n, ...statedCount(n) }); }
        else newSec(+secM[1], n);
        continue;
      }
      // ข้อใหม่: "12." / "12 ." / "12)" (แบบหลังต้องไม่ใช่ตัวเลือกของข้อที่ยังรับตัวเลือกอยู่)
      const itM = t.match(/^\s*(\d{1,3})\s*([.)])\s*(.*)$/);
      const choice = splitChoices(t, item && item.style);
      const takeChoice = choice && item && !(itM && itM[2] === '.' && choice.style !== 'num') &&
        !(itM && itM[2] === ')' && item.choices.length >= 4 && +itM[1] !== item.choices.length + 1);
      // ตัวเลือกแบบ "1. 2. 3. 4." (เลขเดียวกับเลขข้อ): ต่อจากโจทย์ที่ยังไม่มีตัวเลือก หรือเลขถัดไปของตัวเลือกชุดเดิม
      const nd = itM && itM[2] === '.' && item ? +itM[1] : 0;
      if (nd && nd <= 6 && itM[3].trim() && (
        (!item.choices.length && nd === 1 && item.no + 1 !== 1) ||
        (item.style === 'numdot' && item.choices.length < 6 && nd === item.choices.length + 1 && !(nd === item.no + 1 && item.choices.length >= 4)))) {
        item.style = 'numdot';
        item.choices.push({ k: nd - 1, text: norm(itM[3].replace(TICK, ' ')), i: L.i, marked: isMarked(L, t.indexOf(itM[3]), t.length, itM[3]) });
        if (L.p.img) item.img = true;
        continue;
      }
      // หลังหน้ากระดาษคำตอบ: ตารางระบายคำตอบ (เลขข้อเปล่าๆ) ไม่ใช่ข้อสอบ
      if (itM && exam.notes.some(x => x.kind === 'answersheet') && norm(itM[3]).length < 4) continue;
      if (takeChoice) {
        item.style = item.style || choice.style;
        choice.list.forEach(c => item.choices.push({ k: c.k, text: norm(c.text.replace(TICK, ' ')), i: L.i, marked: isMarked(L, c.s, c.e, t.slice(c.s, c.e)) }));
        if (L.p.img) item.img = true;
        continue;
      }
      if (itM && itM[2] === '.' || (itM && itM[2] === ')' && !(item && item.choices.length < 4))) {
        if (!started) { started = true; if (!sec) newSec(exam.header.sectionsStated?.[0]?.no || 1, exam.header.sectionsStated?.[0]?.text || ''); }
        item = { no: +itM[1], stem: norm(itM[3]), choices: [], style: null, img: !!L.p.img, i: L.i, emph: [], sec: sec.no };
        // ตำแหน่งตัวเน้นของบรรทัดโจทย์ (เลื่อนตามเลขข้อที่ตัดออก)
        const off = t.indexOf(itM[3]);
        item.stemRaw = t.slice(off); item.emph = (L.p.emph || []).map(([s, e]) => [s - off, e - off]);
        sec.items.push(item); exam.items.push(item);
        continue;
      }
      if (!started) { exam.header.lines.push(n); continue; }
      if (item && !item.choices.length) {   // โจทย์ต่อบรรทัด / รูป / ตาราง
        const off = item.stemRaw.length + 1;
        item.stemRaw += ' ' + t; item.stem = norm(item.stem + ' ' + n);
        (L.p.emph || []).forEach(([s, e]) => item.emph.push([s + off, e + off]));
        if (L.p.img || L.p.inTable) item.img = true;
        continue;
      }
      if (item && L.p.img) { item.img = true; continue; }
      exam.notes.push({ i: L.i, kind: 'text', text: n });
    }
    const h = exam.header.lines.join(' ');
    exam.header.total = statedCount(h);
    exam.header.text = h;
    exam.header.answerKeyLike = paras.some(p => /แนวคำตอบ|เฉลย\s*[:：]|^\s*เฉลย\s*$|คำตอบที่ถูก/.test(p.text || ''));
    return exam;
  }
  function statedCount(s) {
    const n = String(s || '');
    const q = n.match(/จำนวน\s*(\d+)\s*ข้อ/), sc = n.match(/(\d+(?:\.\d+)?)\s*คะแนน/);
    return { items: q ? +q[1] : null, score: sc ? +sc[1] : null };
  }

  // ---------------------------------------------------------------- 3) ตรวจ
  const IMG_REF = /(จาก|ใน|ตาม|ดู|พิจารณา)\s*(ภาพ|รูป|ตาราง|กราฟ|แผนภูมิ|แผนภาพ|แผนที่|ไดอะแกรม)/;
  const ALL_NONE = /^(ถูกทุกข้อ|ผิดทุกข้อ|ทุกข้อ|ถูกทั้ง|ไม่มีข้อใดถูก|ไม่มีข้อถูก|ข้อ\s*[กขคง1-4①-④].*และ.*ถูก|.*ทุกข้อที่กล่าวมา)/;
  const NEGQ = /(?:ข้อใด|สิ่งใด|อะไร|ใด)\s*(?:ที่|ซึ่ง)?\s*(ไม่)|(ไม่)(?=ใช่|ถูกต้อง|ควร|สอดคล้อง|เกี่ยวข้อง|เหมาะสม|ปรากฏ|จัดเป็น|เป็นไปตาม|จริง)|(ยกเว้น)/g;
  const cmpKey = s => norm(s).replace(/[\s"“”'‘’.,()]/g, '');

  function parseKey(str, nItems) {
    // รับ: "ขกคง..." / "2 1 3 4" / "1.ข 2.ก" / "①②" → [0..3] ตามลำดับข้อ
    const s = thaiNum(String(str || ''));
    if (!s.trim()) return null;
    const pairs = [...s.matchAll(/(\d{1,3})\s*[.)\-:=]\s*([กขคงจ①-⑤1-5a-eA-E])/g)];
    const toK = c => THAI.includes(c) ? THAI.indexOf(c) : CIRCLE.includes(c) ? CIRCLE.indexOf(c) : /[1-6]/.test(c) ? +c - 1 : 'abcde'.indexOf(c.toLowerCase());
    if (pairs.length >= Math.min(3, nItems || 3)) {
      const k = []; pairs.forEach(m => { k[+m[1] - 1] = toK(m[2]); }); return k;
    }
    return [...s.replace(/[^กขคงจ①-⑤1-5a-eA-E]/g, '')].map(toK);
  }

  /** ดึงเฉลยจากไฟล์: รายการเฉลยท้ายไฟล์ > ตัวเลือกที่ทำเครื่องหมาย → { key:[k|null], source, unreadable:[no] } */
  function extractKey(exam) {
    const obj = exam.items.filter(x => x.choices.length);
    const n = obj.length;
    if (exam.keyLines && exam.keyLines.length) {
      const txt = exam.keyLines.join(' ').replace(/^(?:เฉลย|แนวคำตอบ|คำตอบที่ถูก)[^\d]*/, '');
      const key = parseKey(txt, n);
      if (key && key.filter(k => k != null && k >= 0).length >= Math.max(1, Math.ceil(n * 0.8)))
        return { key, source: 'list', unreadable: [] };
    }
    const key = [], unreadable = [];
    let marked = 0;
    obj.forEach((x, j) => {
      const m = x.choices.filter(c => c.marked);
      if (m.length === 1) { key[j] = m[0].k; marked++; } else { key[j] = undefined; unreadable.push(x.no); }
    });
    return marked ? { key, source: 'marks', unreadable } : { key: null, source: null, unreadable: [] };
  }

  function keyDistribution(key, nChoices, style) {
    const cnt = Array(nChoices).fill(0);
    const valid = (key || []).filter(k => k != null && k >= 0 && k < nChoices);
    valid.forEach(k => cnt[k]++);
    return cnt.map((c, k) => ({ choice: markOf(style || 'thai', k), count: c, pct: valid.length ? Math.round(c / valid.length * 1000) / 10 : 0 }));
  }

  function checkExam(exam, opt = {}) {
    const out = [];
    const add = (lvl, no, msg) => out.push({ lvl, no, msg });
    const items = exam.items;
    const answerMode = opt.mode === 'answer';
    const fileKey = extractKey(exam);
    if (answerMode) add('yellow', null, 'ไฟล์ฉบับเฉลย — ห้ามนำไฟล์นี้ไปพิมพ์เป็นข้อสอบ');
    else {
      if (exam.header.answerKeyLike) add('red', null, 'ไฟล์นี้มี "เฉลย/แนวคำตอบ" ปนอยู่ — ตัดออกก่อนส่งพิมพ์ (เฉลยกรอกแยกในช่องด้านล่าง)');
      else if (fileKey.source === 'marks' && fileKey.key.filter(k => k != null).length >= 3)
        add('yellow', null, 'ตัวเลือกบางข้อทำตัวหนา/ขีดเส้นใต้/ไฮไลต์ไว้ตัวเดียว — อาจเป็นเฉลยติดมา ตรวจก่อนส่งพิมพ์ (ถ้าเป็นฉบับเฉลย เลือกโหมดฉบับเฉลย)');
    }
    if (exam.hasMath) add('yellow', null, 'มีสมการของ Word ในไฟล์ — ระบบยังอ่านสมการไม่ได้ ข้อที่มีสมการให้ตรวจด้วยตา');
    if (!items.length) { add('red', null, 'ไม่พบข้อสอบที่ขึ้นต้นด้วยเลขข้อ เช่น "1." — ตรวจรูปแบบไฟล์'); return out; }

    // --- เลขข้อ (แต่ละตอนอาจนับใหม่จาก 1)
    exam.sections.forEach(sec => {
      const nos = sec.items.map(x => x.no);
      if (!nos.length) return;
      const seen = new Set();
      nos.forEach((n, j) => {
        if (seen.has(n)) add('red', n, `เลขข้อ ${n} ซ้ำ`);
        seen.add(n);
        if (j && n !== nos[j - 1] && n !== nos[j - 1] + 1 && !seen.has(nos[j - 1] + 1)) add('red', n, `เลขข้อกระโดด: ต่อจากข้อ ${nos[j - 1]} เป็นข้อ ${n}`);
      });
    });

    // --- ตัวเลือก (ข้อปรนัย = มีตัวเลือกอย่างน้อย 1)
    const obj = items.filter(x => x.choices.length);
    const counts = {}; obj.forEach(x => counts[x.choices.length] = (counts[x.choices.length] || 0) + 1);
    const expect = opt.choices || +Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || 4;
    obj.forEach(x => {
      const ks = x.choices.map(c => c.k);
      if (x.choices.length !== expect) add('red', x.no, `มี ${x.choices.length} ตัวเลือก (ข้ออื่นมี ${expect})`);
      const bad = ks.some((k, j) => k !== j);
      if (bad) add('red', x.no, `ตัวเลือกเรียงผิด/ซ้ำ: ${x.choices.map(c => markOf(x.style, c.k)).join(' ')}`);
      x.choices.forEach(c => { if (!c.text) add('red', x.no, `ตัวเลือก ${markOf(x.style, c.k)} ว่าง`); });
      const dup = {};
      x.choices.forEach(c => { const key = cmpKey(c.text); if (key) (dup[key] ||= []).push(markOf(x.style, c.k)); });
      Object.values(dup).filter(v => v.length > 1).forEach(v => add('red', x.no, `ตัวเลือกซ้ำกัน: ${v.join(' กับ ')}`));
      x.choices.forEach(c => { if (ALL_NONE.test(norm(c.text))) add('yellow', x.no, `ตัวเลือก "${c.text}" — ตัวลวงแบบ "ทุกข้อ/ไม่มีข้อใด" ทำให้วัดได้ไม่ดี`); });
    });
    const styles = [...new Set(obj.map(x => x.style).filter(Boolean))];
    if (styles.length > 1) add('yellow', null, `ใช้สัญลักษณ์ตัวเลือกหลายแบบปนกัน (${styles.map(s => ({ circle: '①', thai: 'ก.', num: '1)', numdot: '1.', latin: 'a.' })[s]).join(', ')})`);

    // --- โจทย์
    const stems = {};
    items.forEach(x => {
      if (!x.stem) add('red', x.no, 'ไม่มีข้อความโจทย์');
      if (IMG_REF.test(x.stem) && !x.img) add('yellow', x.no, `โจทย์อ้าง "${x.stem.match(IMG_REF)[0]}" แต่ไม่พบรูป/ตารางในข้อนี้ — ตรวจว่าแนบแล้ว`);
      const k = cmpKey(x.stem); if (k.length > 15) (stems[k] ||= []).push(x.no);
      // คำปฏิเสธต้องเน้น (ตัวหนา/ขีดเส้นใต้)
      // ดูเฉพาะส่วนคำถาม (หลังข้อความในเครื่องหมายคำพูด/สถานการณ์) และเฉพาะรูป "ข้อใดไม่…/ไม่ถูกต้อง/ยกเว้น"
      {
        const raw = x.stemRaw || x.stem, cut = Math.max(raw.lastIndexOf('”'), raw.lastIndexOf('"')) + 1;
        let m, unemph = false; NEGQ.lastIndex = cut;
        while ((m = NEGQ.exec(raw))) { const w = m[1] || m[2] || m[3], a = m.index + m[0].lastIndexOf(w); if (!(x.emph || []).some(([s, e]) => s <= a && a + w.length <= e)) unemph = true; }
        if (unemph) add('yellow', x.no, 'โจทย์ถามเชิงปฏิเสธ — คำว่า "ไม่/ยกเว้น" ควรทำตัวหนาหรือขีดเส้นใต้');
      }
      // พิมพ์ผิดเชิงกลไก
      const all = [x.stem, ...x.choices.map(c => c.text)].join(' ');
      if (/ํา/.test(all)) add('yellow', x.no, 'สระอำพิมพ์แยก (ํ + า) — พิมพ์ใหม่เป็น "ำ"');
      if (/([่-๋])\1|[่-๋][่-๋]/.test(all)) add('red', x.no, 'วรรณยุกต์ซ้อน 2 ตัว');
      if (/([ัิ-ื็])\1/.test(all)) add('red', x.no, 'สระซ้ำ 2 ตัว');
      if (/(\b|\s)(\S{2,})\s+\2(\s|$)/.test(x.stem)) add('yellow', x.no, `คำซ้ำติดกัน: "${x.stem.match(/(\S{2,})\s+\1(\s|$)/)[1]}"`);
    });
    Object.values(stems).filter(v => v.length > 1).forEach(v => add('red', v[0], `โจทย์ซ้ำกัน: ข้อ ${v.join(', ')}`));

    // --- จำนวนข้อตามหัวกระดาษ
    const hs = exam.header.sectionsStated || [];
    hs.forEach(s => {
      const sec = exam.sections.find(x => x.no === s.no);
      const isObj = /ปรนัย|ตัวเลือก/.test(s.text);
      const got = isObj ? obj.length : sec ? sec.items.length : null;
      if (s.items != null && isObj && got !== s.items) add('red', null, `หัวกระดาษ ตอนที่ ${s.no} บอก ${s.items} ข้อ แต่พบข้อปรนัย ${got} ข้อ`);
    });
    const subjStated = hs.filter(s => !/ปรนัย|ตัวเลือก/.test(s.text)).reduce((a, s) => a + (s.items || 0), 0);
    if (exam.header.total.items != null) {
      const sumStated = hs.reduce((a, s) => a + (s.items || 0), 0);
      if (hs.length && sumStated && sumStated !== exam.header.total.items) add('red', null, `หัวกระดาษ: จำนวนข้อรวม ${exam.header.total.items} ≠ ผลรวมแต่ละตอน ${sumStated}`);
      if (!hs.length && obj.length && obj.length !== exam.header.total.items) add('red', null, `หัวกระดาษบอก ${exam.header.total.items} ข้อ แต่พบ ${obj.length} ข้อ`);
    }
    if (exam.header.total.score != null && hs.length) {
      const ss = hs.reduce((a, s) => a + (s.score || 0), 0);
      if (ss && Math.abs(ss - exam.header.total.score) > 1e-9) add('red', null, `หัวกระดาษ: คะแนนรวม ${exam.header.total.score} ≠ ผลรวมแต่ละตอน ${ss}`);
    }
    // --- เทียบ วผ.29 (ถ้ามี)
    if (opt.blueprint) {
      const b = opt.blueprint;
      if (b.objective != null && b.objective !== obj.length) add('red', null, `วผ.29 กำหนดปรนัย ${b.objective} ข้อ แต่ไฟล์มี ${obj.length} ข้อ`);
      if (b.subjective != null && subjStated && b.subjective !== subjStated) add('red', null, `วผ.29 กำหนดอัตนัย ${b.subjective} ข้อ แต่หัวกระดาษบอก ${subjStated} ข้อ`);
    }

    // --- เฉลย (ไม่บังคับ: ครูวางในช่อง)
    if (answerMode && !opt.key) {
      if (!fileKey.key) add('yellow', null, 'โหมดฉบับเฉลย: อ่านเฉลยจากไฟล์ไม่ได้ — ทำเครื่องหมายตัวเลือกที่ถูก (ตัวหนา/ไฮไลต์) หรือพิมพ์รายการเฉลยท้ายไฟล์');
      fileKey.unreadable.forEach(no => add('yellow', no, 'อ่านเฉลยข้อนี้ไม่ได้ (ทำเครื่องหมายไว้ 0 หรือหลายตัวเลือก)'));
    }
    const keySrc = opt.key ? parseKey(opt.key, obj.length) : (answerMode ? fileKey.key : null);
    if (keySrc) {
      const key = keySrc;
      if (key) {
        const n = obj.length;
        if ((opt.key || fileKey.source === 'list' || !answerMode) && key.filter(k => k != null).length !== n) add('red', null, `เฉลยมี ${key.filter(k => k != null).length} ข้อ แต่ข้อปรนัยมี ${n} ข้อ`);
        key.forEach((k, j) => { if (k != null && (k < 0 || k >= expect)) add('red', j + 1, `เฉลยข้อ ${j + 1} อยู่นอกตัวเลือก`); });
        const valid = key.filter(k => k != null && k >= 0 && k < expect), cnt = Array(expect).fill(0);
        valid.forEach(k => cnt[k]++);
        if (valid.length >= 8) cnt.forEach((c, k) => {
          const pct = c / valid.length;
          if (pct > 0.4 || pct < 0.1) add('yellow', null, `เฉลย ${markOf(styles[0] || 'thai', k)} มี ${c} ข้อ (${Math.round(pct * 100)}%) — การกระจายเฉลยไม่สมดุล`);
        });
        let run = 1; for (let j = 1; j < key.length; j++) { run = key[j] != null && key[j] === key[j - 1] ? run + 1 : 1; if (run === 4) add('yellow', j + 1, `เฉลยซ้ำกัน 4 ข้อติด (ถึงข้อ ${j + 1})`); }
      }
    }
    const rank = { red: 0, yellow: 1 };
    const seen = new Set();
    return out.filter(r => { const k = r.lvl + r.no + r.msg; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => rank[a.lvl] - rank[b.lvl] || (a.no ?? -1) - (b.no ?? -1));
  }
  function markOf(style, k) {
    return style === 'circle' ? CIRCLE[k] : style === 'numdot' ? `${k + 1}.` : style === 'num' ? `${k + 1})` : style === 'latin' ? 'abcde'[k] + '.' : (THAI[k] || '?') + '.';
  }

  return { docxXmlToParas, parseExam, checkExam, parseKey, splitChoices, extractKey, keyDistribution };
});
