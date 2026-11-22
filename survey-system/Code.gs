/**
 * Google Apps Script Web App: ระบบแบบประเมินการใช้งานเครื่องมือช่วยงานวัดผล
 * AssessmentHub / NextSGS Ecosystem
 */

const SHEET_NAME = 'ผลการประเมิน';

/**
 * ให้บริการหน้าเว็บแอปพลิเคชัน (Web App Entry Point)
 */
function doGet(e) {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('แบบประเมินการใช้งานระบบช่วยงานวัดผล (AssessmentHub)')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * บันทึกข้อมูลแบบสอบถามลง Google Sheet
 * @param {Object} data ข้อมูลที่ส่งมาจากหน้าเว็บ
 */
function submitSurvey(data) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName(SHEET_NAME);

    // หากยังไม่มีชีต ให้สร้างชีตใหม่พร้อมกำหนดหัวตารางอัตโนมัติ
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_NAME);
      const headers = [
        'วัน-เวลาที่ตอบ',
        // ตอนที่ 1
        'กลุ่มสาระการเรียนรู้',
        'ระดับชั้นที่สอน',
        'เครื่องมือที่เคยใช้งาน',
        // ตอนที่ 2 (5 ระดับ)
        'ข้อ 1 (ติดตั้ง/ใช้งานง่าย)',
        'ข้อ 2 (ลื่นไหล/รวดเร็ว)',
        'ข้อ 3 (หน้าตา/เมนูเข้าใจง่าย)',
        'ข้อ 4 (ระบบช่วยเตือน/กันกรอกผิด)',
        'ข้อ 5 (ลดขั้นตอนซ้ำซ้อน)',
        'ข้อ 6 (ลดข้อผิดพลาดกรอกข้อมูล)',
        'ข้อ 7 (ส่ง/ตรวจเสร็จเร็วกว่าเดิม)',
        'ข้อ 8 (ลดความเหนื่อยล้า)',
        'ข้อ 9 (มั่นใจความถูกต้อง)',
        'ข้อ 10 (ต้องการใช้ต่อเทอมหน้า)',
        'ข้อ 11 (พร้อมแนะนำเพื่อนครู)',
        'คะแนนเฉลี่ยตอนที่ 2',
        // ตอนที่ 3
        'เวลาจัดการคะแนน (ก่อนใช้)',
        'เวลาจัดการคะแนน (หลังใช้)',
        'ความถูกต้องของข้อมูลที่ได้รับ',
        'ข้อผิดพลาดที่ต้องส่งแก้ใหม่',
        // ตอนที่ 4
        'เหตุผลที่ยังไม่ได้ใช้บางเครื่องมือ',
        'ปัญหา/จุดที่ติดขัด',
        'ฟังก์ชันที่อยากให้พัฒนาเพิ่ม'
      ];

      sheet.appendRow(headers);
      
      // จัดรูปแบบหัวตารางให้สวยงาม
      const headerRange = sheet.getRange(1, 1, 1, headers.length);
      headerRange.setBackground('#4F46E5')
                 .setFontColor('#FFFFFF')
                 .setFontWeight('bold')
                 .setHorizontalAlignment('center');
      sheet.setFrozenRows(1);
    }

    // คำนวณคะแนนเฉลี่ยตอนที่ 2
    const likertKeys = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8', 'q9', 'q10', 'q11'];
    let likertSum = 0;
    let likertCount = 0;
    likertKeys.forEach(k => {
      const val = Number(data[k]);
      if (!isNaN(val) && val > 0) {
        likertSum += val;
        likertCount++;
      }
    });
    const avgScore = likertCount > 0 ? (likertSum / likertCount).toFixed(2) : '-';

    // แปลงอาร์เรย์เครื่องมือและเหตุผลเป็นข้อความ
    const toolsUsed = Array.isArray(data.tools) ? data.tools.join(', ') : (data.tools || '');
    const unusedReasons = Array.isArray(data.unusedReasons) ? data.unusedReasons.join(', ') : (data.unusedReasons || '');

    // แถวข้อมูลที่จะบันทึก
    const row = [
      new Date(),
      data.department || '',
      data.gradeLevel || '',
      toolsUsed,
      data.q1 || '',
      data.q2 || '',
      data.q3 || '',
      data.q4 || '',
      data.q5 || '',
      data.q6 || '',
      data.q7 || '',
      data.q8 || '',
      data.q9 || '',
      data.q10 || '',
      data.q11 || '',
      avgScore,
      data.timeBefore || '',
      data.timeAfter || '',
      data.accuracy || '',
      data.errorRate || '',
      unusedReasons,
      data.issues || '',
      data.suggestions || ''
    ];

    sheet.appendRow(row);

    return {
      success: true,
      message: 'บันทึกข้อมูลเรียบร้อยแล้ว ขอบพระคุณสำหรับข้อมูลอันมีค่ายิ่งครับ'
    };

  } catch (error) {
    return {
      success: false,
      message: 'เกิดข้อผิดพลาดในการบันทึกข้อมูล: ' + error.toString()
    };
  }
}
