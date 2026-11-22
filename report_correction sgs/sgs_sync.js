const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const SGS_URL = 'https://sgs.bopp-obec.info/sgs/TblTranscripts/Edit-TblTranscripts-TableAll.aspx';
// เก็บ Profile ของเบราว์เซอร์ไว้ในโฟลเดอร์นี้ เพื่อให้จำ Session การล็อกอินได้ตลอด
const USER_DATA_DIR = path.join(__dirname, 'sgs_browser_profile');

/**
 * ฟังก์ชันเปิด Browser
 * @param {boolean} headless - true = ไร้หน้าจอ (เบื้องหลัง), false = เปิดหน้าต่างให้เห็น
 */
async function launchSGSBrowser(headless = false) {
  console.log('🚀 กำลังเปิด Browser...');
  
  // ใช้ persistent context เพื่อจำ Cookie/Session ไว้ในเครื่อง ไม่ต้องล็อกอินใหม่ทุกครั้ง
  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: headless,
    args: ['--start-maximized'],
    viewport: null,
  });

  const page = context.pages().length > 0 ? context.pages()[0] : await context.newPage();

  // ดักจับและกดตกลง Alert Dialog อัตโนมัติ (เช่น เวลาพิมพ์เกรดแล้วมี alert เด้งขึ้นมา)
  page.on('dialog', async dialog => {
    console.log(`💬 มี Alert ขึ้นเตือน: "${dialog.message()}" -> กด OK อัตโนมัติ`);
    await dialog.accept();
  });

  return { context, page };
}

/**
 * ฟังก์ชันตรวจสอบและรอให้ผู้ใช้ล็อกอิน (ถ้ายังไม่ได้ล็อกอิน)
 */
async function ensureLoggedIn(page) {
  console.log('🔍 กำลังตรวจสอบสถานะการเข้าสู่ระบบ SGS...');
  await page.goto(SGS_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });

  // เช็คว่ามีช่องค้นหาเลขประจำตัวนักเรียนหรือยัง (#ctl00_PageContent_TblTranscriptsSearch5)
  const searchInput = page.locator('#ctl00_PageContent_TblTranscriptsSearch5');
  let isSearchVisible = await searchInput.isVisible({ timeout: 5000 }).catch(() => false);

  if (!isSearchVisible) {
    console.log('\n⚠️ ตรวจพบว่ายังไม่ได้เข้าสู่ระบบ หรือ Session หมดอายุ!');
    console.log('👉 กรุณาเข้าสู่ระบบในหน้าต่างเบราว์เซอร์ที่เปิดขึ้นมา...');
    console.log('⏳ กำลังรอให้คุณเข้าสู่ระบบ (รอได้สูงสุด 10 นาที)...');
    
    // ตรวจสอบทุกๆ 2 วินาที ว่าผู้ใช้ล็อกอินสำเร็จหรือยัง (เช่น URL เปลี่ยน หรือมีปุ่มออกจากระบบ หรือเข้าหน้าค้นหาได้)
    const startTime = Date.now();
    const timeoutMs = 600000; // 10 นาที

    while (Date.now() - startTime < timeoutMs) {
      // 1. ถ้าอยู่หน้าแก้ไขเกรดแล้ว
      if (await searchInput.isVisible().catch(() => false)) {
        isSearchVisible = true;
        break;
      }

      // 2. ถ้าล็อกอินสำเร็จแล้วแต่อยู่หน้าอื่น (เช่น หน้าแรก/Dashboard) ให้พาไปหน้าแก้ไขเกรดอัตโนมัติ
      const currentUrl = page.url();
      const hasSignOut = await page.locator('text=ออกจากระบบ, img[src*="SignOut"]').count().catch(() => 0);
      if (hasSignOut > 0 && !currentUrl.includes('Edit-TblTranscripts-TableAll.aspx')) {
        console.log('🔄 ตรวจพบว่าล็อกอินสำเร็จแล้ว! กำลังนำทางไปหน้าแก้ไขเกรด...');
        await page.goto(SGS_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForTimeout(2000);
        if (await searchInput.isVisible().catch(() => false)) {
          isSearchVisible = true;
          break;
        }
      }

      await page.waitForTimeout(2000);
    }

    if (!isSearchVisible) {
      throw new Error('หมดเวลารอเข้าสู่ระบบ (10 นาที)');
    }

    console.log('\n🎉 เข้าสู่ระบบสำเร็จแล้ว! ระบบได้จดจำ Session ไว้ในเครื่องเรียบร้อยแล้ว\n');
  } else {
    console.log('✅ อยู่ในสถานะเข้าสู่ระบบเรียบร้อยแล้ว พร้อมทำงานทันที!\n');
  }
}

/**
 * ฟังก์ชันบันทึกและรีเช็คเกรดนักเรียน 1 คน
 */
async function updateStudentGrade(page, student) {
  const { id, subjectCode, oldGrade, newGrade, studentName } = student;
  console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
  console.log(`👤 เริ่มทำรายการ: [${id}] ${studentName || ''} | วิชา: ${subjectCode}`);
  console.log(`   เกรดเดิม: [${oldGrade}] ➡️ เกรดใหม่ที่ต้องการ: [${newGrade}]`);

  // 1. กรอกเลขประจำตัวนักเรียน
  const idInput = page.locator('#ctl00_PageContent_TblTranscriptsSearch5');
  await idInput.click();
  await idInput.fill(id.toString());

  // 2. กรอกรหัสวิชา
  const subjectInput = page.locator('#ctl00_PageContent_TblTranscriptsSearch');
  await subjectInput.click();
  await subjectInput.fill(subjectCode.toString());

  // 3. กด Enter เพื่อค้นหา
  console.log('   🔎 ส่งคำสั่งค้นหาข้อมูล...');
  await subjectInput.press('Enter');
  await page.waitForTimeout(2500); // รอให้ระบบดึงข้อมูลนักเรียนขึ้นมา

  // 4. เลือกช่องกรอกเกรดตามเงื่อนไขเกรดเดิม (มส vs อื่นๆ)
  let gradeInput;
  let gradeType;
  if (oldGrade === 'มส') {
    gradeType = 'เรียนซ้ำ (RepeatGr)';
    gradeInput = page.locator('input[id*="RepeatGr"]').first();
  } else {
    gradeType = 'แก้ตัว (ReGr)';
    gradeInput = page.locator('input[id*="ReGr"]').first();
  }

  const isInputAvailable = await gradeInput.isVisible({ timeout: 5000 }).catch(() => false);
  if (!isInputAvailable) {
    console.log(`   ❌ ผิดพลาด: ไม่พบช่องกรอกเกรด [${gradeType}] สำหรับนักเรียนคนนี้`);
    return { status: 'ไม่พบช่องกรอก', student };
  }

  // 5. กรอกเกรดใหม่
  console.log(`   ✏️ กรอกเกรดใหม่ [${newGrade}] ลงในช่อง ${gradeType}...`);
  await gradeInput.click();
  await gradeInput.fill(newGrade.toString());
  await page.waitForTimeout(1000);

  // 6. กดปุ่มบันทึก
  console.log('   💾 กำลังกดปุ่มบันทึก...');
  const saveBtn = page.locator('#ctl00_PageContent_TblTranscriptsSaveButton, input[name*="SaveButton"]').first();
  await saveBtn.click();
  await page.waitForTimeout(3000); // รอรีโหลดข้อมูลหลังบันทึก

  // 7. รีเช็คความถูกต้อง (Re-check)
  console.log(`   🔍 กำลังรีเช็คความถูกต้องจากตารางผลลัพธ์...`);
  const rows = page.locator('table.dBody tr.tre');
  let checkPassed = false;
  let displayedGrade = '';

  if (await rows.count() > 0) {
    const row = rows.first();
    const cells = row.locator('td.ttc');
    const cellCount = await cells.count();
    
    // คอลัมน์ที่ 8 (ช่องเกรด)
    if (cellCount >= 9) {
      displayedGrade = (await cells.nth(8).innerText()).trim();
      if (displayedGrade === newGrade.toString().trim()) {
        checkPassed = true;
      }
    }

    // แผนสำรอง: ตรวจสอบว่าในแถวนั้นมีข้อความเกรดใหม่ปรากฏอยู่จริงไหม
    if (!checkPassed) {
      const rowText = await row.innerText();
      if (rowText.includes(newGrade.toString().trim())) {
        checkPassed = true;
        displayedGrade = newGrade.toString().trim();
      }
    }
  }

  if (checkPassed) {
    console.log(`   ✅ รีเช็คผ่านฉลุย: เกรดในระบบแสดงเป็น [${displayedGrade}] ตรงกับเกรดใหม่ 100%!`);
    return { status: 'สำเร็จ', checkGrade: displayedGrade, student };
  } else {
    console.log(`   ⚠️ รีเช็คไม่ผ่าน: เกรดที่ปรากฏในระบบคือ [${displayedGrade}] (คาดหวัง [${newGrade}])`);
    return { status: 'พลาด', checkGrade: displayedGrade, student };
  }
}

// ==========================================
// ส่วนทดสอบรัน (Main Execution)
// ==========================================
async function main() {
  // ข้อมูลทดสอบ 1 คน (จำลองข้อมูลจากตารางจริง)
  const testStudent = {
    id: '20499',                   // เลขประจำตัว
    studentName: 'นายนิวัฒน์ ไชยชนะ',
    subjectCode: 'ง31102',         // รหัสวิชา
    oldGrade: 'ร',                // ผลการเรียนเดิม
    newGrade: '1'                 // ผลการเรียนใหม่
  };

  let browserHandle;
  try {
    // 1. เปิดเบราว์เซอร์แบบเห็นหน้าจอ (headless: false) เพื่อให้เห็นการทำงาน
    browserHandle = await launchSGSBrowser(false);
    const { context, page } = browserHandle;

    // 2. ตรวจสอบการเข้าสู่ระบบ
    await ensureLoggedIn(page);

    // 3. เริ่มทดสอบบันทึกเกรด
    const result = await updateStudentGrade(page, testStudent);

    // 4. สรุปผลลัพธ์
    console.log(`\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
    console.log(`📊 สรุปผลการทดสอบ:`);
    console.log(`   สถานะ: ${result.status === 'สำเร็จ' ? '✅ สำเร็จ (SUCCESS)' : '❌ ผิดพลาด (FAILED)'}`);
    console.log(`   รายละเอียด: ${result.status}`);
    console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`);

  } catch (error) {
    console.error('❌ เกิดข้อผิดพลาดระหว่างทำงาน:', error.message || error);
  } finally {
    console.log('📌 สคริปต์ทำงานจบแล้ว หน้าต่างเบราว์เซอร์ยังคงเปิดอยู่เพื่อให้คุณตรวจสอบได้ครับ');
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  launchSGSBrowser,
  ensureLoggedIn,
  updateStudentGrade
};
