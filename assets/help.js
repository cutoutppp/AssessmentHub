/*
 * ปุ่ม "❓ วิธีใช้" มุมจอ — ใช้ร่วมทุกหน้าที่ครูใช้
 * ใส่ในหน้า:  <script src="../assets/help.js" data-page="wp29" defer></script>
 *
 * ★ ใส่คลิป: วางลิงก์ YouTube / Google Drive แบบแชร์ หรือไฟล์ .mp4 ใน assets/clips/ ในช่อง video ของหน้านั้น — ว่างไว้ = ขึ้น "คลิปกำลังจัดทำ"
 */
(function () {
  const PAGES = {
    wp29: {
      title: 'ทำ วผ.29 (โครงสร้างแบบทดสอบ)',
      video: '',
      steps: [
        'เลือก <b>กลุ่มสาระ → ชื่อครู → รายวิชา</b> แล้วเลือก <b>กลางภาค / ปลายภาค</b>',
        'กด <b>“ดึงหน่วยในช่วงสอบใส่ตารางอัตโนมัติ”</b> ระบบใส่หน่วยและตัวชี้วัดให้',
        'กรอก <b>จำนวนข้อ</b> ของแต่ละตัวชี้วัด และเลือกระดับพฤติกรรม',
        'ดูกล่อง <b>“ผลการตรวจ”</b> — ถ้ามีสีแดงให้แก้ก่อน (เช่น คะแนนรวมไม่ตรง)',
        'กด <b>☁ บันทึกขึ้นฐานข้อมูล</b> แล้ว <b>ดาวน์โหลด วผ.29 (.docx)</b>',
      ],
      tip: 'ระบบจำงานไว้ในเครื่อง ปิดหน้าแล้วกลับมาทำต่อได้',
      tour: '#startTourBtn',
    },
    qc: {
      title: 'ตรวจความเรียบร้อยข้อสอบ',
      video: '',
      steps: [
        '<b>ลากไฟล์ข้อสอบ .docx</b> มาวางในกรอบ (หรือคลิกเพื่อเลือกไฟล์)',
        'ดู <b>🔴 ควรแก้</b> ก่อน แล้วค่อยดู <b>🟡 ให้พิจารณา</b> — คลิก “ข้อ X” เพื่อเลื่อนไปดูข้อนั้น',
        'แก้ในไฟล์ Word แล้ว <b>ลากไฟล์มาตรวจซ้ำ</b> จนไม่มีสีแดง',
        '(ไม่บังคับ) วางเฉลยในช่อง เพื่อตรวจว่าเฉลยกระจายดีไหม',
      ],
      tip: 'ไฟล์ข้อสอบตรวจในเครื่องนี้ ไม่ถูกส่งไปที่ไหน · ตรวจได้เฉพาะความเรียบร้อย ไม่ได้ตรวจเนื้อหาว่าถูกต้อง',
    },
    submit: {
      title: 'ส่งข้อสอบเข้าตู้',
      video: '',
      steps: [
        'พิมพ์ชื่อ 2–3 ตัว แล้ว<b>แตะชื่อของคุณครู</b> (ครั้งแรกครั้งเดียว เครื่องจะจำไว้)',
        'แตะ <b>วิชาที่จะส่ง</b> ในรายการ “วิชาของฉัน”',
        'ใส่ <b>จำนวนซอง</b> แล้วติ๊กว่า ซองครบทุกห้อง และเย็บ/ปิดซองแล้ว',
        '<b>วางซองในตู้</b> แล้วกด <b>ยืนยันส่งเข้าตู้</b> ที่หน้าตู้ · ถ้าเครื่องถามเรื่องตำแหน่ง ให้กด <b>อนุญาต</b>',
      ],
      tip: 'ส่งแทนเพื่อนครูได้ที่ “ฝากส่งแทนครูท่านอื่น” ด้านล่าง',
    },
    cover: {
      title: 'พิมพ์ใบปะหน้าซองข้อสอบ',
      video: '../assets/clips/cover.mp4',
      steps: [
        'พิมพ์ชื่อครู 2–3 ตัว แล้ว<b>เลือกชื่อจากรายการ</b> — หรือเลือก <b>ระดับชั้น → รายวิชา</b>',
        'ตรวจใบปะหน้า: <b>1 ห้อง = 1 แผ่น</b> มีวัน เวลา ห้อง และ QR',
        'ใส่ <b>📞 เบอร์ผู้สอน</b> แล้วกด <b>🖨 พิมพ์</b> (A4) หรือ <b>⬇ ดาวน์โหลด PDF</b> เก็บไว้พิมพ์ทีหลัง',
      ],
      tip: 'งานวัดผล: กด <b>📦 แสดงทั้งชุด</b> = ทุกซองทั้งภาค (หรือเลือกวันสอบใน “ตัวกรองเพิ่มเติม” ก่อน) · เก็บเป็นไฟล์: 🖨 พิมพ์ → บันทึกเป็น PDF',
    },
  };

  const me = document.currentScript;
  const cfg = PAGES[me && me.dataset.page];
  if (!cfg) return;

  const css = `
  .hlp-btn{position:fixed;left:16px;bottom:16px;z-index:9990;font:700 19px 'Sarabun',system-ui,sans-serif;background:#1e40af;color:#fff;border:3px solid #fff;border-radius:999px;padding:12px 22px;box-shadow:0 4px 14px rgba(0,0,0,.25);cursor:pointer}
  .hlp-btn:hover{background:#1e3a8a}
  .hlp-dlg{box-sizing:border-box;margin:auto;border:0;border-radius:16px;padding:0;max-width:560px;width:calc(100% - 24px);font:16px/1.6 'Sarabun',system-ui,sans-serif;color:#0f172a;box-shadow:0 20px 60px rgba(0,0,0,.35)}
  .hlp-dlg::backdrop{background:rgba(15,23,42,.55)}
  .hlp-hd{background:#1e40af;color:#fff;padding:12px 16px;display:flex;justify-content:space-between;align-items:center;gap:8px}
  .hlp-hd b{font-size:18px} .hlp-x{background:transparent;border:0;color:#fff;font-size:22px;cursor:pointer;line-height:1}
  .hlp-bd{padding:14px 18px 18px;max-height:75vh;overflow:auto}
  .hlp-vid{aspect-ratio:16/9;width:100%;border:0;border-radius:10px;background:#0f172a}
  .hlp-novid{border:2px dashed #cbd5e1;border-radius:10px;padding:14px;text-align:center;color:#64748b;font-size:14px}
  .hlp-bd ol{list-style:decimal;padding-left:24px;margin:12px 0} .hlp-bd li{margin:6px 0}
  .hlp-tip{background:#eff6ff;border-radius:10px;padding:8px 12px;font-size:14px;color:#1e3a8a}
  .hlp-tour{margin-top:12px;font:inherit;font-weight:600;background:#eef2ff;color:#3730a3;border:1px solid #c7d2fe;border-radius:10px;padding:8px 14px;cursor:pointer}
  @media print{.hlp-btn,.hlp-dlg{display:none!important}}`;
  const embed = u => {
    const yt = String(u).match(/(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{11})/);
    if (yt) return 'https://www.youtube-nocookie.com/embed/' + yt[1];
    const gd = String(u).match(/drive\.google\.com\/file\/d\/([\w-]+)/);
    if (gd) return 'https://drive.google.com/file/d/' + gd[1] + '/preview';
    return u;
  };

  function mount() {
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'hlp-btn'; btn.textContent = '❓ วิธีใช้'; btn.setAttribute('aria-haspopup', 'dialog');
    const dlg = document.createElement('dialog'); dlg.className = 'hlp-dlg';
    dlg.innerHTML = `<div class="hlp-hd"><b>❓ ${cfg.title}</b><button type="button" class="hlp-x" aria-label="ปิด">✕</button></div>
      <div class="hlp-bd">
        ${/\.(mp4|webm)(\?|$)/i.test(cfg.video || '') ? `<video class="hlp-vid" data-src="${cfg.video}" controls playsinline preload="none" title="คลิปวิธีใช้"></video>`
          : cfg.video ? `<iframe class="hlp-vid" data-src="${embed(cfg.video)}" allow="encrypted-media; fullscreen" allowfullscreen title="คลิปวิธีใช้"></iframe>`
                    : '<div class="hlp-novid">🎬 คลิปสั้นวิธีใช้ กำลังจัดทำ</div>'}
        <ol>${cfg.steps.map(s => `<li>${s}</li>`).join('')}</ol>
        ${cfg.tip ? `<div class="hlp-tip">💡 ${cfg.tip}</div>` : ''}
        ${cfg.tour && document.querySelector(cfg.tour) ? '<button type="button" class="hlp-tour">▶ พาทัวร์ทีละขั้นบนหน้าจอ</button>' : ''}
      </div>`;
    document.body.append(btn, dlg);
    const vid = dlg.querySelector('.hlp-vid');
    const isV = vid && vid.tagName === 'VIDEO';
    btn.onclick = () => { if (vid && !vid.getAttribute('src')) vid.src = vid.dataset.src; dlg.showModal(); if (isV) vid.play().catch(() => {}); };   // โหลดคลิปเมื่อเปิดเท่านั้น
    const close = () => { dlg.close(); if (isV) vid.pause(); else if (vid) vid.removeAttribute('src'); };   // ปิดแล้วหยุดเล่น
    dlg.querySelector('.hlp-x').onclick = close;
    dlg.addEventListener('click', e => { if (e.target === dlg) close(); });
    dlg.addEventListener('cancel', () => { if (isV) vid.pause(); else if (vid) vid.removeAttribute('src'); });
    const tour = dlg.querySelector('.hlp-tour');
    if (tour) tour.onclick = () => { close(); document.querySelector(cfg.tour).click(); };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
