// ตัวช่วยแนะนำการใช้งานเครื่องมือ วผ.29 — ไฮไลต์ทีละส่วน พร้อมคำอธิบาย
// แสดงเองครั้งแรกที่เข้าใช้ (จำไว้ใน localStorage) และเปิดซ้ำได้จากปุ่ม "แนะนำการใช้งาน"
(function () {
  const DONE_KEY = 'wp29_tour_done_v1';

  const STEPS = [
    {
      target: null,
      title: 'ยินดีต้อนรับสู่เครื่องมือ วผ.29',
      body: 'เครื่องมือนี้ช่วยจัดทำโครงสร้างของแบบทดสอบ ตรวจเกณฑ์บลูมให้อัตโนมัติ และสร้างไฟล์ Word พร้อมส่ง ใช้เวลาแนะนำประมาณ 1 นาที',
    },
    {
      target: '#wp29Step1',
      title: '1. เลือกรายวิชา',
      body: 'เลือกกลุ่มสาระฯ และชื่อครู หรือพิมพ์รหัสวิชาในช่องค้นหา ระบบจะดึงหน่วยการเรียนรู้ ตัวชี้วัด และคะแนนสอบจากแผนวัดผล (วผ.19) มาให้',
    },
    {
      target: '#examMidBtn',
      fallback: '#wp29Step1',
      title: 'เลือกสอบกลางภาคหรือปลายภาค',
      body: 'แต่ละวิชาทำ วผ.29 แยกกันสำหรับสอบกลางภาคและปลายภาค ระบบจะแสดงเฉพาะหน่วยที่อยู่ในช่วงสอบนั้น',
    },
    {
      target: '#wp29Step2',
      title: '2. รูปแบบข้อสอบ',
      body: 'ใส่จำนวนข้อปรนัยและคะแนนต่อข้อ จำนวนข้ออัตนัยและคะแนนแต่ละข้อ คะแนนรวมต้องเท่ากับคะแนนสอบของวิชา และข้อปรนัยควรมากกว่าอัตนัย',
    },
    {
      target: '#wp29Step3',
      title: '3. ตารางรายข้อ',
      body: 'หนึ่งแถวคือ หน่วย + ตัวชี้วัด + ระดับบลูม แล้วใส่เลขข้อ เช่น 1-5, 8 ถ้าหน่วยไม่มีในรายการ เลือก "+ เพิ่มหน่วยเอง..." ในช่องหน่วย',
    },
    {
      target: '#addRowBtn',
      fallback: '#wp29Step3',
      title: 'เพิ่มแถว',
      body: 'ตัวชี้วัดเดียวกันมีข้อสอบหลายระดับบลูมได้ ให้เพิ่มแถวใหม่สำหรับแต่ละระดับ',
    },
    {
      target: '#bloomSummaryBox',
      fallback: '#wp29Step3',
      title: 'สรุประดับบลูม',
      body: 'ต้องมีระดับความเข้าใจและประยุกต์ใช้ ส่วนระดับความรู้-ความจำออกหรือไม่ออกก็ได้ ถ้าออกต้องไม่เกินร้อยละ 30 ของทั้งฉบับ ควรเน้นระดับสูง กราฟนี้อัปเดตทันทีที่กรอกเลขข้อ',
    },
    {
      target: '#wp29Step4',
      title: '4. ผลการตรวจ',
      body: 'รายการสีแดงต้องแก้ก่อนส่ง รายการสีเหลืองเป็นข้อสังเกต กดที่รายการเพื่อไปยังแถวที่มีปัญหา',
    },
    {
      target: '#saveCloudBtn',
      fallback: '#wp29Step5',
      title: 'บันทึกขึ้นฐานข้อมูล',
      body: 'ระหว่างทำ ระบบเก็บร่างไว้ในเครื่องให้เอง เมื่อทำเสร็จให้กดปุ่มนี้ งานวัดผลจะเห็นสถานะของวิชาหลังกดบันทึกเท่านั้น',
    },
    {
      target: '#downloadDocxBtn',
      fallback: '#wp29Step5',
      title: 'ดาวน์โหลดไฟล์ Word',
      body: 'ได้ไฟล์ วผ.29 ตามแบบฟอร์มของโรงเรียน พร้อมสรุประดับบลูม นำไปพิมพ์และลงนามได้เลย',
    },
    {
      target: '#openGuideLink',
      title: 'คู่มือและคำสำคัญบลูม',
      body: 'ดูคำสำคัญและตัวอย่างคำถามของบลูมทั้ง 6 ระดับได้ที่นี่ และกด "แนะนำการใช้งาน" เพื่อดูคำแนะนำนี้อีกครั้ง',
    },
  ];

  let idx = 0;
  let layer, spot, card;

  function el(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  function build() {
    layer = el('div');
    layer.id = 'wp29TourLayer';
    layer.style.cssText = 'position:fixed;inset:0;z-index:60;';
    layer.addEventListener('click', e => { if (e.target === layer) finish(); });

    spot = el('div');
    spot.style.cssText = 'position:fixed;border-radius:16px;box-shadow:0 0 0 9999px rgba(15,23,42,.55);transition:all .25s ease;pointer-events:none;';

    card = el('div', 'bg-white rounded-2xl shadow-xl border border-slate-200 p-4 sm:p-5');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-live', 'polite');
    card.style.cssText = 'position:fixed;width:min(360px, calc(100vw - 24px));transition:top .25s ease,left .25s ease;';

    layer.appendChild(spot);
    layer.appendChild(card);
    document.body.appendChild(layer);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
  }

  function onKey(e) {
    if (!layer) return;
    if (e.key === 'Escape') finish();
    else if (e.key === 'ArrowRight' || e.key === 'Enter') go(1);
    else if (e.key === 'ArrowLeft') go(-1);
  }

  function targetFor(step) {
    const t = step.target && document.querySelector(step.target);
    if (t && t.offsetParent !== null) return t;
    const f = step.fallback && document.querySelector(step.fallback);
    return f && f.offsetParent !== null ? f : null;
  }

  function render() {
    const step = STEPS[idx];
    const last = idx === STEPS.length - 1;
    card.innerHTML = `
      <div class="flex items-center justify-between gap-2 mb-1.5">
        <span class="text-[11px] font-bold text-blue-800 bg-blue-50 border border-blue-200 rounded-full px-2 py-0.5">ขั้นที่ ${idx + 1} / ${STEPS.length}</span>
        <button type="button" data-act="skip" class="text-xs text-slate-500 hover:text-slate-800">ข้ามคำแนะนำ</button>
      </div>
      <h3 class="text-base font-bold text-slate-900">${step.title}</h3>
      <p class="text-sm text-slate-600 mt-1 leading-relaxed">${step.body}</p>
      <div class="flex items-center justify-between gap-2 mt-4">
        <div class="flex gap-1">${STEPS.map((_, i) => `<span class="h-1.5 rounded-full ${i === idx ? 'w-5 bg-blue-700' : 'w-1.5 bg-slate-300'}"></span>`).join('')}</div>
        <div class="flex gap-2">
          ${idx > 0 ? '<button type="button" data-act="prev" class="px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700">ก่อนหน้า</button>' : ''}
          <button type="button" data-act="next" class="px-4 py-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-bold">${last ? 'เริ่มใช้งาน' : 'ถัดไป'}</button>
        </div>
      </div>`;
    card.querySelector('[data-act="next"]').onclick = () => go(1);
    const prev = card.querySelector('[data-act="prev"]');
    if (prev) prev.onclick = () => go(-1);
    card.querySelector('[data-act="skip"]').onclick = finish;

    const t = targetFor(step);
    if (t) t.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setTimeout(place, 320);
    place();
    card.querySelector('[data-act="next"]').focus({ preventScroll: true });
  }

  function place() {
    if (!layer) return;
    const step = STEPS[idx];
    const t = targetFor(step);
    const vw = window.innerWidth, vh = window.innerHeight;
    const cw = card.offsetWidth, ch = card.offsetHeight;
    layer.style.background = t ? 'transparent' : 'rgba(15,23,42,.55)';
    spot.style.display = t ? '' : 'none';
    if (!t) {
      card.style.left = Math.max(12, (vw - cw) / 2) + 'px';
      card.style.top = Math.max(12, (vh - ch) / 2) + 'px';
      return;
    }
    const r = t.getBoundingClientRect();
    const pad = 8;
    const top = Math.max(4, r.top - pad), left = Math.max(4, r.left - pad);
    const w = Math.min(vw - 8, r.width + pad * 2), h = Math.min(vh - 8, r.height + pad * 2);
    spot.style.top = top + 'px';
    spot.style.left = left + 'px';
    spot.style.width = w + 'px';
    spot.style.height = h + 'px';

    let cTop = top + h + 12;                      // ใต้เป้าหมาย
    if (cTop + ch > vh - 12) cTop = top - ch - 12; // ไม่พอ → เหนือเป้าหมาย
    if (cTop < 12) cTop = Math.max(12, vh - ch - 12); // ยังไม่พอ (เป้าสูง) → ชิดล่างจอ
    let cLeft = left + w / 2 - cw / 2;
    cLeft = Math.min(Math.max(12, cLeft), vw - cw - 12);
    card.style.top = cTop + 'px';
    card.style.left = cLeft + 'px';
  }

  function go(d) {
    const n = idx + d;
    if (n >= STEPS.length) return finish();
    if (n < 0) return;
    idx = n;
    render();
  }

  function finish() {
    try { localStorage.setItem(DONE_KEY, '1'); } catch (_) {}
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', place);
    window.removeEventListener('scroll', place, true);
    if (layer) layer.remove();
    layer = null;
  }

  function start() {
    if (layer) return;
    idx = 0;
    build();
    render();
  }

  window.WP29Tour = { start };
  const btn = document.getElementById('startTourBtn');
  if (btn) btn.addEventListener('click', start);

  let seen = false;
  try { seen = localStorage.getItem(DONE_KEY) === '1'; } catch (_) { seen = true; }
  const params = new URLSearchParams(location.search);
  if (!seen || params.get('tour') === '1') {
    window.addEventListener('load', () => setTimeout(start, 600));
  }
})();
