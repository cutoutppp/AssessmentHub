(function (root, factory) {
  let configMod, coursesMod, modelMod;
  if (typeof module !== 'undefined' && module.exports) {
    configMod = require('./config.js');
    coursesMod = require('./courses.js');
    modelMod = require('./model.js');
  } else {
    configMod = root.WP29;
    coursesMod = root.WP29;
    modelMod = root.WP29;
  }
  const api = factory(configMod, coursesMod, modelMod);
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.WP29 = root.WP29 || {};
    Object.assign(root.WP29, api);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (configMod, coursesMod, modelMod) {
  const { DEFAULT_TERM, DEFAULT_YEAR, formatBloom } = configMod;
  const { cleanIndicatorText, indicatorShortLabel, validCourseTeachers } = coursesMod;
  const { formatNumber, formatItemRange, calcRowMetrics, calcDraftSummary, calcBloomSummary } = modelMod;

  /** ย่อหน้าสรุปร้อยละระดับ Bloom 6 ระดับ (แทนย่อหน้า {{bloom_summary}} ในแม่แบบ) */
  function buildBloomSummaryXml(draft) {
    const bs = calcBloomSummary(draft);
    const rPr = (bold) =>
      '<w:rPr><w:rFonts w:ascii="TH SarabunPSK" w:hAnsi="TH SarabunPSK" w:cs="TH SarabunPSK" w:hint="cs"/>' +
      (bold ? '<w:b/><w:bCs/>' : '') + '<w:sz w:val="32"/><w:szCs w:val="32"/><w:cs/></w:rPr>';
    const para = (runs, before) =>
      `<w:p><w:pPr><w:keepNext/><w:tabs><w:tab w:val="left" w:pos="3402"/><w:tab w:val="left" w:pos="6521"/></w:tabs>` +
      `<w:spacing w:before="${before}" w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:left="284"/></w:pPr>${runs}</w:p>`;
    const run = (text, bold) => `<w:r>${rPr(bold)}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
    const tab = `<w:r>${rPr(false)}<w:tab/></w:r>`;
    const cell = (lv) => run(`${lv.level}) ${lv.name} ${lv.count} ข้อ (${formatNumber(lv.pct)}%)`, false);
    const L = bs.levels;
    return (
      para(run(`ระดับการวัดตามทฤษฎีของบลูม (จากข้อสอบทั้งฉบับ ${bs.base} ข้อ)`, false), 0) +
      para(cell(L[0]) + tab + cell(L[1]) + tab + cell(L[2]), 0) +
      para(cell(L[3]) + tab + cell(L[4]) + tab + cell(L[5]), 0)
    );
  }

  function escapeXml(str) {
    return String(str == null ? '' : str)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function formatSubjectiveEach(draft, subjCount) {
    if (subjCount <= 0) return '0';
    const pts = (Array.isArray(draft?.subjective?.points) ? draft.subjective.points : [])
      .slice(0, subjCount)
      .map(Number);
    if (pts.length === 0) return '';
    const first = pts[0];
    const allEqual = pts.every(p => Math.abs(p - first) < 1e-6);
    if (allEqual) return formatNumber(first);
    return pts.map(p => (Number.isFinite(p) ? formatNumber(p) : '0')).join(', ');
  }

  /** [{label, text}] ของตัวชี้วัดในตาราง (ไม่ซ้ำ ตามลำดับแถว) — label เช่น "ค 1.1 ม.1/1" หรือ "ผลการเรียนรู้ข้อ 2" */
  function indicatorEntriesFromRows(draft, course) {
    const rows = Array.isArray(draft?.rows) ? draft.rows : [];
    const courseInds = Array.isArray(course?.indicators) ? course.indicators.map(cleanIndicatorText) : [];
    const entries = [];
    const seen = new Set();

    rows.forEach((row, idx) => {
      const cleaned = cleanIndicatorText(row?.indicator);
      if (!cleaned) return;
      let fallbackNum = idx + 1;
      const courseIdx = courseInds.indexOf(cleaned);
      if (courseIdx >= 0) fallbackNum = courseIdx + 1;
      const label = indicatorShortLabel(cleaned, fallbackNum);
      if (label && !seen.has(label)) {
        seen.add(label);
        entries.push({ label, text: cleaned });
      }
    });
    return entries;
  }

  function summarizeIndicatorsFromRows(draft, course) {
    return indicatorEntriesFromRows(draft, course).map(e => e.label).join(', ');
  }

  /**
   * Auto text for the two lines above the table.
   * - Core course: standard = unique standard codes ("ค 1.1, ค 1.2"), indicator = indicator codes.
   * - Elective (ผลการเรียนรู้): standard = ข้อความเต็มของผลการเรียนรู้ที่ใช้ เรียงตามข้อ บรรทัดละข้อ, indicator = "-".
   */
  function autoStandardAndIndicator(draft, course) {
    const entries = indicatorEntriesFromRows(draft, course);
    if (entries.length === 0) return { standard: '', indicator: '' };
    const lrs = new Map(); // เลขข้อ → ข้อความเต็ม
    const standards = [];
    const codes = [];
    entries.forEach(({ label, text }) => {
      const lr = label.match(/^ผลการเรียนรู้ข้อ (\d+)$/);
      if (lr) {
        const n = Number(lr[1]);
        if (!lrs.has(n)) lrs.set(n, /^\s*[\d๐-๙]+\s*[.)]/.test(text) ? text : `${n}. ${text}`);
        return;
      }
      codes.push(label);
      const std = label.match(/^([ทควสพศงต] \d+\.\d+)/);
      if (std && !standards.includes(std[1])) standards.push(std[1]);
    });
    const parts = [];
    if (standards.length) parts.push(standards.join(', '));
    [...lrs.keys()].sort((a, b) => a - b).forEach(n => parts.push(lrs.get(n)));
    // มีข้อความผลการเรียนรู้ → บรรทัดละข้อ (\n แปลงเป็น <w:br/> ตอนเติมแม่แบบ)
    return { standard: parts.join(lrs.size ? '\n' : ', '), indicator: codes.length ? codes.join(', ') : '-' };
  }

  function sameUnit(a, b) {
    if (!a || !b) return false;
    const ua = `${String(a.unit_no || '').trim()}::${String(a.unit_name || '').trim()}`;
    const ub = `${String(b.unit_no || '').trim()}::${String(b.unit_name || '').trim()}`;
    return ua !== '::' && ua === ub;
  }

  /**
   * Inject <w:vMerge w:val="restart"/> or <w:vMerge/> into the N-th <w:tc> of a <w:tr> string.
   */
  function applyCellVMerge(trXml, cellIndices, mergeMode) {
    if (!mergeMode) return trXml;
    const vMergeTag = mergeMode === 'restart' ? '<w:vMerge w:val="restart"/>' : '<w:vMerge/>';
    let currentIdx = -1;
    return trXml.replace(/<w:tc\b[\s\S]*?<\/w:tc>/g, tcXml => {
      currentIdx += 1;
      if (!cellIndices.includes(currentIdx)) return tcXml;
      // Insert vMerge right after <w:tcW .../> inside <w:tcPr>
      if (/<w:tcW\b[^>]*\/>/.test(tcXml)) {
        return tcXml.replace(/(<w:tcW\b[^>]*\/>)/, `$1${vMergeTag}`);
      }
      return tcXml.replace('<w:tcPr>', `<w:tcPr>${vMergeTag}`);
    });
  }

  function parseTeacherNames(rawTeacherName, course) {
    const fromDraft = String(rawTeacherName || '')
      .split(/[,،/\n]+/)
      .map(s => s.trim())
      .filter(Boolean);
    if (fromDraft.length > 0) return fromDraft;
    if (typeof validCourseTeachers === 'function') {
      const fromCourse = validCourseTeachers(course);
      if (fromCourse.length > 0) return fromCourse;
    }
    return [];
  }

  function buildAuthorSignatureXml(teacherNames) {
    const names = Array.isArray(teacherNames) && teacherNames.length > 0 ? teacherNames : [''];
    const rPr =
      '<w:rPr><w:rFonts w:ascii="TH SarabunPSK" w:hAnsi="TH SarabunPSK" w:cs="TH SarabunPSK" w:hint="cs"/>' +
      '<w:sz w:val="32"/><w:szCs w:val="32"/><w:cs/></w:rPr>';
    return names
      .map((name, idx) => {
        const before = idx === 0 ? '360' : '80';
        const inner = name ? `  ${escapeXml(name)}  ` : '\u00A0'.repeat(46);
        const signLine =
          `<w:p><w:pPr><w:keepNext/><w:spacing w:before="${before}" w:after="0" w:line="240" w:lineRule="auto"/>` +
          `<w:rPr><w:rFonts w:ascii="TH SarabunPSK" w:hAnsi="TH SarabunPSK" w:cs="TH SarabunPSK"/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:pPr>` +
          `<w:r>${rPr}<w:t xml:space="preserve">ลงชื่อ ............................................................................................................................ ผู้ออกข้อสอบ</w:t></w:r></w:p>`;
        const parenLine =
          `<w:p><w:pPr><w:spacing w:after="40" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/>` +
          `<w:rPr><w:rFonts w:ascii="TH SarabunPSK" w:hAnsi="TH SarabunPSK" w:cs="TH SarabunPSK"/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:pPr>` +
          `<w:r>${rPr}<w:t xml:space="preserve">(${inner})</w:t></w:r></w:p>`;
        return signLine + parenLine;
      })
      .join('');
  }

  /**
   * Build the filled word/document.xml string from wp29_template.docx XML.
   * Pure function — works identically in Browser and Node.js.
   */
  function buildDocumentXml(templateDocXml, draft, course) {
    const summary = calcDraftSummary(draft);
    const isFinal = String(draft?.exam_type || 'MID').toUpperCase() === 'FINAL';
    const rows = Array.isArray(draft?.rows) ? draft.rows : [];

    const blankDots = '\u00A0'.repeat(50);
    const auto = autoStandardAndIndicator(draft, course);
    const standardText = String(draft?.standard_text || '').trim() || auto.standard || blankDots;
    const indicatorText = String(draft?.indicator_text || '').trim() || auto.indicator || blankDots;
    const teacherList = parseTeacherNames(draft?.teacher_name, course);
    const teacherName = teacherList.length > 0 ? teacherList.join(', ') : '\u00A0'.repeat(40);

    const globals = {
      learning_area: draft?.learning_area || course?.learning_area || '',
      course_code: course?.course_code || draft?.course_code || '',
      course_name: course?.course_name || '',
      grade_level: course?.grade_level || '',
      mid_box: isFinal ? '☐' : '☑',
      fin_box: isFinal ? '☑' : '☐',
      term: String(draft?.term || DEFAULT_TERM),
      year: String(draft?.year || DEFAULT_YEAR),
      teacher_name: teacherName,
      obj_count: String(summary.objCount),
      obj_each: formatNumber(summary.objEach),
      obj_total: formatNumber(summary.objTotal),
      obj_pct: formatNumber(summary.objPct),
      subj_count: String(summary.subjCount),
      subj_each: formatSubjectiveEach(draft, summary.subjCount),
      subj_total: formatNumber(summary.subjTotal),
      subj_pct: formatNumber(summary.subjPct),
      standard_text: standardText,
      indicator_text: indicatorText,
      total_count: String(summary.totalItems),
      total_score: formatNumber(summary.grandTotal),
    };

    // Locate template table row containing {{unit_no}}
    const rowMatch = templateDocXml.match(/<w:tr\b(?:(?!<w:tr\b)[\s\S])*?\{\{unit_no\}\}[\s\S]*?<\/w:tr>/);
    if (!rowMatch) {
      throw new Error('Template missing {{unit_no}} table row');
    }
    const templateRowXml = rowMatch[0];

    const effectiveRows = rows.length > 0 ? rows : [{}];
    const renderedRows = effectiveRows.map((row, i) => {
      const prevSame = i > 0 && sameUnit(row, effectiveRows[i - 1]);
      const nextSame = i + 1 < effectiveRows.length && sameUnit(row, effectiveRows[i + 1]);
      const mergeMode = prevSame ? 'continue' : nextSame ? 'restart' : null;

      const metrics = calcRowMetrics(row, draft);
      const rowValues = {
        unit_no: prevSame ? '' : String(row?.unit_no || '').trim(),
        unit_name: prevSame ? '' : String(row?.unit_name || '').trim(),
        row_indicator: cleanIndicatorText(row?.indicator || ''),
        row_bloom: formatBloom(row?.bloom),
        row_obj: metrics.objNums.length > 0 ? `ข้อที่ ${formatItemRange(metrics.objNums)}` : '',
        row_subj: metrics.subjNums.length > 0 ? `ข้อที่ ${formatItemRange(metrics.subjNums)}` : '',
        row_count: metrics.totalCount > 0 ? String(metrics.totalCount) : '',
        row_score: metrics.totalCount > 0 || metrics.totalScore > 0 ? formatNumber(metrics.totalScore) : '',
      };

      let trXml = applyCellVMerge(templateRowXml, [0, 1], mergeMode);
      for (const [key, val] of Object.entries(rowValues)) {
        if ((key === 'row_obj' || key === 'row_subj') && val.startsWith('ข้อที่ ')) {
          const rangePart = escapeXml(val.slice('ข้อที่ '.length));
          trXml = trXml.split(`{{${key}}}`).join(`ข้อที่</w:t><w:br/><w:t>${rangePart}`);
        } else {
          trXml = trXml.split(`{{${key}}}`).join(escapeXml(val));
        }
      }
      return trXml;
    });

    let outXml = templateDocXml.replace(templateRowXml, renderedRows.join(''));
    outXml = outXml.replace(
      /<w:p\b(?:(?!<\/w:p>)[\s\S])*?\{\{bloom_summary\}\}[\s\S]*?<\/w:p>/,
      () => buildBloomSummaryXml(draft)
    );
    const LINE_BREAK = '</w:t><w:br/><w:t xml:space="preserve">';
    for (const [key, val] of Object.entries(globals)) {
      let safe = escapeXml(val);
      if (key === 'standard_text' || key === 'indicator_text') safe = safe.split(/\r?\n/).join(LINE_BREAK);
      outXml = outXml.split(`{{${key}}}`).join(safe);
    }

    // Replace single ผู้ออกข้อสอบ signature + blank parentheses block with one per teacher
    const sigBlockRe =
      /<w:p\b[^>]*>(?:(?!<\/w:p>)[\s\S])*?ลงชื่อ[\s\S]*?ผู้ออกข้อสอบ(?:(?!<\/w:p>)[\s\S])*?<\/w:p>\s*<w:p\b[^>]*>(?:(?!<\/w:p>)[\s\S])*?\((?:(?!<\/w:p>)[\s\S])*?\)(?:(?!<\/w:p>)[\s\S])*?<\/w:p>/;
    if (sigBlockRe.test(outXml)) {
      outXml = outXml.replace(sigBlockRe, buildAuthorSignatureXml(teacherList));
    }

    return outXml;
  }

  function exportFilename(draft, course) {
    const code = String(course?.course_code || draft?.course_code || 'COURSE')
      .replace(/[\\/:*?"<>|\s]+/g, '_');
    const examLabel = String(draft?.exam_type || 'MID').toUpperCase() === 'FINAL' ? 'ปลายภาค' : 'กลางภาค';
    const term = String(draft?.term || DEFAULT_TERM).replace(/[\\/:*?"<>|\s]+/g, '');
    const year = String(draft?.year || DEFAULT_YEAR).replace(/[\\/:*?"<>|\s]+/g, '');
    return `วผ29_${code}_${examLabel}_${term}-${year}.docx`;
  }

  function base64ToUint8Array(b64) {
    if (typeof Buffer !== 'undefined' && typeof atob === 'undefined') {
      return new Uint8Array(Buffer.from(b64, 'base64'));
    }
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  /**
   * Generate .docx Blob (browser) or Uint8Array (node) using JSZip.
   */
  async function generateWp29Docx(draft, course, options = {}) {
    const JSZipLib = options.JSZipLib || (typeof JSZip !== 'undefined' ? JSZip : null);
    if (!JSZipLib) {
      throw new Error('JSZip is required to generate .docx');
    }
    const b64 = options.templateBase64 || (typeof WP29_TEMPLATE_B64 !== 'undefined' ? WP29_TEMPLATE_B64 : null);
    if (!b64) {
      throw new Error('WP29_TEMPLATE_B64 is not loaded');
    }

    const zip = await JSZipLib.loadAsync(base64ToUint8Array(b64));
    const docFile = zip.file('word/document.xml');
    if (!docFile) {
      throw new Error('Invalid template: missing word/document.xml');
    }
    const templateXml = await docFile.async('string');
    const filledXml = buildDocumentXml(templateXml, draft, course);
    zip.file('word/document.xml', filledXml);

    // Template's default language is en-US, so Thai runs without <w:cs/> get proofed as English.
    // Make Thai the default for all scripts.
    const stylesFile = zip.file('word/styles.xml');
    if (stylesFile) {
      const stylesXml = await stylesFile.async('string');
      zip.file('word/styles.xml', stylesXml.replace(
        /<w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="th-TH"\/>/g,
        '<w:lang w:val="th-TH" w:eastAsia="th-TH" w:bidi="th-TH"/>'
      ));
    }

    // Hide Word's red spell-check squiggles (Thai words are often flagged wrongly)
    const settingsFile = zip.file('word/settings.xml');
    if (settingsFile) {
      const settingsXml = await settingsFile.async('string');
      if (!settingsXml.includes('<w:hideSpellingErrors')) {
        zip.file('word/settings.xml', settingsXml.replace(
          '<w:defaultTabStop',
          '<w:hideSpellingErrors/><w:hideGrammaticalErrors/><w:defaultTabStop'
        ));
      }
    }

    const outputType = options.outputType || (typeof Blob !== 'undefined' ? 'blob' : 'uint8array');
    return zip.generateAsync({
      type: outputType,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      compression: 'DEFLATE',
    });
  }

  async function downloadWp29Docx(draft, course, options = {}) {
    const blob = await generateWp29Docx(draft, course, options);
    const filename = exportFilename(draft, course);
    if (typeof saveAs !== 'undefined') {
      saveAs(blob, filename);
    } else if (typeof document !== 'undefined') {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    return filename;
  }

  return {
    escapeXml,
    formatSubjectiveEach,
    summarizeIndicatorsFromRows,
    buildDocumentXml,
    exportFilename,
    generateWp29Docx,
    downloadWp29Docx,
  };
});
