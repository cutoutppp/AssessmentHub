/* ตรวจล็อกอินหมดอายุ ใช้ร่วมทุกหน้าของ AssessmentHub (วางใน <head> ก่อนสคริปต์อื่น)
 * - หน้าหลัก: หมดอายุแล้วล้างล็อกอินเก่าและพาไปหน้าใส่ PIN ทันที
 * - หน้าอื่น: หมดอายุตั้งแต่เปิดหน้า = พาไปล็อกอินแล้วพากลับมา / หมดอายุระหว่างทำงาน = ล็อกอินในแท็บใหม่ งานที่ค้างอยู่ไม่หาย
 * ไม่ใส่ในหน้าสแกนของ exam-tracker: หน้าเหล่านั้นตรวจล็อกอินเอง และห้ามมีหน้าต่างบังตอนสอบ */
(function () {
  'use strict';
  var HUB = '/AssessmentHub/index.html';
  var BACKEND = 'https://teacherhub-backend-324760995892.asia-southeast1.run.app';
  var TTL = 7 * 24 * 3600 * 1000;   // ต้องตรงกับ ACCESS_TOKEN_EXPIRE_MINUTES ใน auth_router.py
  var EARLY = 60 * 1000;           // ถือว่าหมดอายุก่อนจริง 1 นาที จะได้ไม่ชน 401 กลางคัน
  var RETURN = 'login_guard_return', NOTICE = 'login_guard_notice', VERIFIED = 'login_guard_verified', SKEW = 'login_guard_skew';
  var isHub = /^\/AssessmentHub\/(index\.html)?$/.test(location.pathname);
  var token = function () { return localStorage.getItem('sgs_token'); };
  var userId = function () { try { return String(JSON.parse(localStorage.getItem('sgs_user')).userid); } catch (e) { return ''; } };

  function expiresAt(t) {
    try {
      var p = t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      var exp = JSON.parse(atob(p + '==='.slice((p.length + 3) % 4))).exp;
      return exp ? exp * 1000 : Infinity;
    } catch (e) { return 0; }      // อ่านไม่ออก = ใช้ไม่ได้
  }
  // นาฬิกาเครื่องครูอาจตั้งผิด: ชดเชยด้วยค่าที่วัดไว้ตอนล็อกอิน
  function now() { return Date.now() + Number(localStorage.getItem(SKEW) || 0); }
  function expired(t) { return now() > expiresAt(t) - EARLY; }

  function clearLogin() { ['sgs_token', 'sgs_user', 'teacher_code'].forEach(function (k) { localStorage.removeItem(k); }); }

  function whenBody(fn) { document.body ? fn() : document.addEventListener('DOMContentLoaded', fn); }

  function showNotice() {
    whenBody(function () {
      if (document.getElementById('login-guard-notice')) return;
      var d = document.createElement('div');
      d.id = 'login-guard-notice';
      d.setAttribute('role', 'status');
      d.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483000;background:#fef3c7;color:#78350f;border-bottom:1px solid #fcd34d;padding:12px 16px;text-align:center;font:600 16px/1.5 "Noto Sans Thai",Sarabun,sans-serif';
      d.textContent = 'การเข้าสู่ระบบหมดอายุแล้ว กรุณาเข้าสู่ระบบใหม่';
      document.body.appendChild(d);
    });
  }
  function hideNotice() { sessionStorage.removeItem(NOTICE); var d = document.getElementById('login-guard-notice'); if (d) d.remove(); }

  var overlay = null, workingUser = '';
  function showOverlay(midWork) {
    whenBody(function () {
      if (overlay) return;
      overlay = document.createElement('div');
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-labelledby', 'login-guard-title');
      overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:' + (midWork ? 'rgba(15,23,42,.6)' : '#e2e8f0') + ';display:flex;align-items:center;justify-content:center;padding:16px;font:400 16px/1.6 "Noto Sans Thai",Sarabun,sans-serif';
      overlay.innerHTML = '<div style="background:#fff;color:#334155;border-radius:16px;max-width:420px;width:100%;padding:28px 24px;text-align:center">'
        + '<div id="login-guard-title" style="font-size:22px;font-weight:700;color:#0f172a;margin-bottom:8px">การเข้าสู่ระบบหมดอายุแล้ว</div>'
        + '<div style="margin-bottom:20px">' + (midWork
          ? 'กดปุ่มด้านล่างเพื่อเข้าสู่ระบบใหม่ในอีกแท็บ แล้วกลับมาทำต่อที่หน้านี้ งานที่ค้างอยู่ยังไม่หาย'
          : 'กรุณาเข้าสู่ระบบใหม่ เสร็จแล้วระบบจะพากลับมาที่หน้านี้') + '</div>'
        + '<button type="button" style="background:#4f46e5;color:#fff;border:0;border-radius:10px;padding:12px 24px;font:inherit;font-weight:700;cursor:pointer">เข้าสู่ระบบใหม่</button></div>';
      var b = overlay.querySelector('button');
      b.onclick = function () {
        if (midWork) { window.open(HUB, '_blank', 'noopener'); return; }
        sessionStorage.setItem(RETURN, location.pathname + location.search + location.hash);
        sessionStorage.setItem(NOTICE, '1');
        location.href = HUB;
      };
      document.body.appendChild(overlay);
      b.focus();
    });
  }

  var hadToken = false;
  function onExpired(midWork) {
    hadToken = false;
    clearLogin();
    if (isHub) {
      sessionStorage.setItem(NOTICE, '1');
      showNotice();
      if (location.hash !== '#/login') location.hash = '#/login';
    } else showOverlay(midWork);
  }

  function onLoggedIn() {
    var t = token();
    localStorage.removeItem(SKEW);
    if (expired(t)) localStorage.setItem(SKEW, String(expiresAt(t) - TTL - Date.now()));
    hadToken = true;
    if (isHub) {
      hideNotice();
      var back = sessionStorage.getItem(RETURN);
      sessionStorage.removeItem(RETURN);
      if (back && back.indexOf('/AssessmentHub/') === 0) location.replace(back);
    } else if (overlay) {
      if (workingUser && userId() !== workingUser) { location.reload(); return; }  // คนละคน: ไม่ใช้งานค้างของคนเดิม
      overlay.remove(); overlay = null;
    }
  }

  function check() {
    var t = token();
    if (t && !hadToken) return onLoggedIn();
    if (!t && hadToken) {                       // ออกจากระบบจากแท็บอื่น
      hadToken = false;
      if (!isHub) showOverlay(true);
      return;
    }
    if (t && expired(t)) onExpired(true);
  }

  // ถามเซิร์ฟเวอร์ครั้งเดียวต่อแท็บ: จับล็อกอินที่ยังไม่ถึงเวลาแต่เซิร์ฟเวอร์ไม่รับแล้ว (เช่น เปลี่ยนกุญแจ)
  function verifyOnce(t) {
    var id = t.slice(-24);
    if (sessionStorage.getItem(VERIFIED) === id) return;
    fetch(BACKEND + '/api/auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t }) })
      .then(function (r) {
        if (r.status === 401 && token() === t) onExpired(false);
        else if (r.ok) sessionStorage.setItem(VERIFIED, id);
      }).catch(function () {});                 // เน็ตหลุด ไม่ใช่ล็อกอินหมดอายุ
  }

  var first = token();
  if (first) {
    hadToken = true;
    workingUser = userId();
    if (expired(first)) onExpired(false); else verifyOnce(first);
  }
  if (isHub && !token() && sessionStorage.getItem(NOTICE)) showNotice();
  setInterval(check, 1000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
})();
