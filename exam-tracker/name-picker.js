/** ช่องเลือกชื่อครูแบบพิมพ์หา (submit.html, scan.html)
 *  ต้องแตะเลือกจากรายการเท่านั้น พิมพ์ลอยๆ ไม่นับ · กด "เปลี่ยน" = ล้างชื่อเดิมทันที กันบันทึกในชื่อคนก่อนหน้า */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm = s => String(s ?? '').toLowerCase().replace(/[\s.]+/g, '');
const bare = s => norm(s).replace(/^(นางสาว|นส|นาง|นาย|ครู|mr|miss|mrs|ms)/, '');
const MAX = 8;

export function searchNames(items, text) {
  const full = norm(text), q = bare(text);
  if (!full) return [];
  if (!q) return items.filter(i => norm(i.name).startsWith(full));        // พิมพ์แค่คำนำหน้า
  if (/^\d+$/.test(q)) return items.filter(i => String(i.code ?? '').startsWith(q));
  const rank = i => { const n = bare(i.name); return n.startsWith(q) ? 0 : norm(i.name).includes(full) || n.includes(q) ? 1 : 9; };
  return items.map(i => [rank(i), i]).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0]).map(([, i]) => i);
}

/** items: [{ value, name, code }] · onPick(value) ได้ '' เมื่อกดเปลี่ยน · คืนค่าที่เลือกไว้เดิม ('' ถ้าไม่มีในรายการแล้ว) */
export function namePicker(el, { items, value = '', onPick }) {
  const style = 'display:block;width:100%;text-align:left;font:inherit;font-size:18px;padding:12px;margin-top:6px;border:1px solid var(--line);border-radius:10px;background:#fff;color:var(--ink);cursor:pointer';
  let hits = [];
  function picked(i) {
    el.innerHTML = `<div style="display:flex;gap:10px;align-items:center;justify-content:space-between">
      <b class="np-name" style="font-size:19px">${esc(i.name)}</b>
      <button type="button" class="np-change" style="font:inherit;padding:8px 14px;border:1px solid var(--line);border-radius:10px;background:#fff;cursor:pointer;white-space:nowrap">เปลี่ยน</button></div>`;
    el.querySelector('.np-change').addEventListener('click', () => { onPick(''); search(); el.querySelector('input').focus(); });
  }
  const pick = i => { picked(i); onPick(i.value); };
  function search() {
    el.innerHTML = `<input type="text" class="np-q" aria-label="พิมพ์ชื่อเพื่อค้นหา" placeholder="🔎 พิมพ์ชื่อ หรือนามสกุล" autocomplete="off" autocorrect="off" spellcheck="false"
      style="width:100%;font:inherit;font-size:18px;padding:12px;border:2px solid var(--accent);border-radius:10px;background:#fff"><div class="np-list" aria-live="polite"></div>`;
    const input = el.querySelector('input'), list = el.querySelector('.np-list');
    input.addEventListener('input', () => {
      hits = searchNames(items, input.value);
      const note = !input.value.trim() ? '' : !hits.length ? 'ไม่พบชื่อนี้ — ลองพิมพ์แค่ 2–3 ตัวแรก' : hits.length > MAX ? `มีอีก ${hits.length - MAX} ชื่อ — พิมพ์เพิ่มเพื่อให้แคบลง` : '';
      list.innerHTML = hits.slice(0, MAX).map((i, k) => `<button type="button" data-k="${k}" style="${style}">${esc(i.name)}</button>`).join('')
        + (note ? `<p style="margin:8px 2px 0;font-size:14px;color:var(--muted)">${note}</p>` : '');
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && hits.length === 1) pick(hits[0]); });
    list.addEventListener('click', e => { const b = e.target.closest('button'); if (b) pick(hits[+b.dataset.k]); });
  }
  const old = items.find(i => String(i.value) === String(value));
  old ? picked(old) : search();
  return old ? old.value : '';
}
