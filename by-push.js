/* ═══════════════════════════════════════════════════════════════
   BY HIM · Push client (مشترك بين index.html / lectures.html / teacher.html)
   - تسجيل جهاز الطالب/المعلم على FCM وحفظه عن طريق الـ Worker
   - عرض إشعار داخل الصفحة لو الموقع مفتوح
   - مفيش أي مفتاح سري هنا: VAPID Public Key + رابط الـ Worker بس
   ═══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  if (window.BYPush) return;

  /* ⚙️ غيّر السطر ده بعد ما تنشر الـ Worker لو اسمه/رابطه مختلف */
  var API = 'https://by-him-push.omarkakrotot.workers.dev';
  var VAPID = 'BMUo5GVF3jFTVCXljIp2jOz5UMS6LTb2M2PwfQlcwBphk-0VwzqppCgvVHBu6jwwUvpcnlpf_iXpMfLRYzTXx40';
  var SW_URL = new URL('firebase-messaging-sw.js', location.href).href;
  var SCOPE = new URL('./', location.href).pathname;

  var ctx = { uid: null, role: null, quiet: ['call'], accent: '#8a5cff', prompt: true };
  var state = { listening: false, regBusy: null };

  var ls = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  /* ───────── دعم المتصفح ───────── */
  var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  function supported() {
    try {
      return !!(window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window &&
        window.firebase && firebase.messaging && firebase.messaging.isSupported());
    } catch (e) { return false; }
  }
  function perm() { return 'Notification' in window ? Notification.permission : 'denied'; }

  /* ───────── Service Worker + Token ───────── */
  async function swReg() {
    var r = await navigator.serviceWorker.register(SW_URL, { scope: SCOPE });
    if (r.active) return r;
    var w = r.installing || r.waiting;
    if (w && w.state !== 'activated') {
      await new Promise(function (res) {
        w.addEventListener('statechange', function () { if (w.state === 'activated') res(); });
        setTimeout(res, 8000);
      });
    }
    return r;
  }
  async function getTok() {
    var reg = await swReg();
    return firebase.messaging().getToken({ vapidKey: VAPID, serviceWorkerRegistration: reg });
  }

  /* ───────── الاتصال بالـ Worker ───────── */
  async function call(path, body, opt) {
    opt = opt || {};
    var h = { 'Content-Type': 'application/json' };
    if (opt.admin) { var k = adminKey(); if (!k) return { ok: false, error: 'nokey' }; h['X-Admin-Key'] = k; }
    try {
      var r = await fetch(API + path, { method: opt.method || 'POST', headers: h, body: opt.method === 'GET' ? undefined : JSON.stringify(body || {}) });
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok && j.ok === undefined) j.ok = false;
      if (r.status === 401) j.error = 'unauthorized';
      return j;
    } catch (e) { return { ok: false, error: 'network' }; }
  }
  var adminKey = function () { return ls.get('byhim_push_key') || ''; };

  /* ───────── تسجيل الجهاز ───────── */
  async function sync(force) {
    if (!ctx.uid || perm() !== 'granted' || !supported()) return { ok: false, error: 'not-ready' };
    if (state.regBusy) return state.regBusy;
    state.regBusy = (async function () {
      try {
        var tk = await getTok();
        if (!tk) return { ok: false, error: 'no-token' };
        var key = 'byhim_push_reg_' + ctx.role + '_' + ctx.uid;
        var last = ls.get(key) || '';
        var parts = last.split('|');
        var fresh = parts[0] === tk && Date.now() - (+parts[1] || 0) < 2 * 864e5;
        if (fresh && !force) return { ok: true, cached: true };
        var r = await call('/register', { uid: ctx.uid, role: ctx.role, token: tk, ua: navigator.userAgent.slice(0, 80) }, { admin: ctx.role === 'teacher' });
        if (r.ok) ls.set(key, tk + '|' + Date.now());
        return r;
      } catch (e) {
        console.warn('[BYPush]', e && (e.code || e.message));
        return { ok: false, error: (e && (e.code || e.message)) || 'error' };
      } finally { state.regBusy = null; }
    })();
    return state.regBusy;
  }

  /* لازم تتنادى من ضغطة زرار (شرط المتصفحات) */
  async function enable() {
    if (!supported()) return { ok: false, error: 'unsupported' };
    var p = perm();
    if (p === 'denied') return { ok: false, error: 'denied' };
    if (p !== 'granted') {
      try { p = await Notification.requestPermission(); } catch (e) { p = 'default'; }
      if (p !== 'granted') { paintRows(); return { ok: false, error: p === 'denied' ? 'denied' : 'dismissed' }; }
    }
    var r = await sync(true);
    paintRows();
    return r;
  }

  /* ───────── استقبال والموقع مفتوح ───────── */
  function listen() {
    if (state.listening || !supported()) return;
    state.listening = true;
    try {
      firebase.messaging().onMessage(function (p) { foreground((p && p.data) || {}); });
    } catch (e) {}
    try {
      navigator.serviceWorker.addEventListener('message', function (e) {
        var m = e.data || {};
        if (m.byhimPush === 'click' && m.data && typeof window.onBYPushClick === 'function') window.onBYPushClick(m.data);
      });
    } catch (e) {}
  }
  var lastTag = {};
  function foreground(d) {
    if (!d.title && !d.body) return;
    if (ctx.quiet.indexOf(d.type) > -1) return;
    var t = d.tag || d.id || d.title;
    if (lastTag[t] && Date.now() - lastTag[t] < 3000) return;
    lastTag[t] = Date.now();
    toast(d.title, d.body, d.url);
  }

  /* ───────── واجهة: Toast + Sheet + Row ───────── */
  function css() {
    if ($('#byp-css')) return;
    var s = document.createElement('style');
    s.id = 'byp-css';
    s.textContent =
      ':root{--byp:' + ctx.accent + '}' +
      '.byp-t{position:fixed;z-index:2147483000;inset-inline:0;top:max(10px,env(safe-area-inset-top));margin-inline:auto;width:min(420px,calc(100vw - 20px));display:flex;gap:12px;align-items:center;padding:12px 14px;border-radius:20px;background:rgba(20,24,51,.92);color:#f1f3ff;-webkit-backdrop-filter:blur(18px) saturate(1.4);backdrop-filter:blur(18px) saturate(1.4);border:1px solid rgba(255,255,255,.14);box-shadow:0 18px 44px -12px #000a;direction:rtl;font-family:"Readex Pro",system-ui,sans-serif;transform:translateY(-140%);opacity:0;transition:transform .45s cubic-bezier(.2,.9,.25,1.1),opacity .3s;cursor:pointer}' +
      '.byp-t.on{transform:none;opacity:1}' +
      '.byp-t i{flex:none;width:38px;height:38px;border-radius:13px;display:grid;place-items:center;background:linear-gradient(135deg,var(--byp),#ff5fa8);box-shadow:0 8px 18px -8px var(--byp)}' +
      '.byp-t svg,.byp-s svg,.byp-r svg{width:20px;height:20px;fill:none;stroke:#fff;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}' +
      '.byp-t b{display:block;font-size:14px;line-height:1.4}.byp-t span{display:block;font-size:12.5px;opacity:.82;line-height:1.5;overflow-wrap:anywhere;max-height:3em;overflow:hidden}' +
      '.byp-s{position:fixed;z-index:2147482990;inset-inline:0;bottom:0;display:flex;justify-content:center;padding:0 10px max(10px,env(safe-area-inset-bottom));pointer-events:none;direction:rtl;font-family:"Readex Pro",system-ui,sans-serif}' +
      '.byp-s>div{pointer-events:auto;width:min(440px,100%);padding:20px 18px 16px;border-radius:28px;background:linear-gradient(160deg,rgba(33,28,78,.96),rgba(14,18,44,.97));color:#f1f3ff;border:1px solid rgba(255,255,255,.14);box-shadow:0 -10px 60px -10px color-mix(in srgb,var(--byp) 60%,transparent),0 30px 60px -20px #000;-webkit-backdrop-filter:blur(22px);backdrop-filter:blur(22px);transform:translateY(120%);transition:transform .55s cubic-bezier(.2,.9,.25,1.05)}' +
      '.byp-s.on>div{transform:none}' +
      '.byp-s:before{content:"";position:fixed;inset:0;background:rgba(8,10,30,.5);opacity:0;transition:opacity .45s;pointer-events:none;z-index:-1}.byp-s.on:before{opacity:1}' +
      '.byp-s i{width:50px;height:50px;border-radius:17px;display:grid;place-items:center;background:linear-gradient(135deg,var(--byp),#ff5fa8);box-shadow:0 12px 26px -10px var(--byp);margin-bottom:12px}' +
      '.byp-s i svg{width:25px;height:25px}.byp-s h4{margin:0 0 6px;font-size:17px;font-weight:800}.byp-s p{margin:0 0 16px;font-size:13px;line-height:1.8;opacity:.82}' +
      '.byp-s .bb{display:flex;gap:8px}.byp-s button,.byp-r button{font:inherit;cursor:pointer;border:0;border-radius:15px;height:46px;padding:0 16px;font-weight:700;font-size:14px;transition:transform .15s,opacity .2s}' +
      '.byp-s button:active,.byp-r button:active{transform:scale(.96)}' +
      '.byp-s .go{flex:1;color:#fff;background:linear-gradient(135deg,var(--byp),#ff5fa8);box-shadow:0 10px 24px -10px var(--byp)}.byp-s .no{background:rgba(255,255,255,.09);color:#d9ddff}' +
      '.byp-s button[disabled]{opacity:.6}' +
      '.byp-r{display:flex;align-items:center;gap:10px;margin-top:8px;padding:10px;border-radius:14px;background:color-mix(in srgb,var(--byp) 13%,transparent);border:1px solid color-mix(in srgb,var(--byp) 30%,transparent);font-size:12.5px;line-height:1.6}' +
      '.byp-r i{flex:none;width:30px;height:30px;border-radius:10px;display:grid;place-items:center;background:var(--byp)}.byp-r i svg{width:16px;height:16px}' +
      '.byp-r span{flex:1;min-width:0}.byp-r button{height:34px;border-radius:11px;padding:0 12px;font-size:12px;color:#fff;background:var(--byp)}' +
      '.byp-r.ok i{background:#22b573}';
    document.head.appendChild(s);
  }
  var BELL = '<svg viewBox="0 0 24 24"><path d="M6 8a6 6 0 0112 0c0 7 3 8 3 8H3s3-1 3-8M10 21a2 2 0 004 0"/></svg>';

  function toast(title, body, url) {
    css();
    var old = $('.byp-t'); if (old) old.remove();
    var e = document.createElement('div');
    e.className = 'byp-t'; e.setAttribute('role', 'status');
    e.innerHTML = '<i>' + BELL + '</i><div><b>' + esc(title) + '</b><span>' + esc(body) + '</span></div>';
    document.body.appendChild(e);
    requestAnimationFrame(function () { requestAnimationFrame(function () { e.classList.add('on'); }); });
    var done = function () { e.classList.remove('on'); setTimeout(function () { e.remove(); }, 450); };
    var t = setTimeout(done, 6500);
    e.onclick = function () {
      clearTimeout(t); done();
      try { if (url) { var u = new URL(url, location.href); if (u.origin === location.origin && u.pathname !== location.pathname) location.href = u.href; else if (u.hash) location.hash = u.hash; } } catch (x) {}
    };
  }

  function sheet() {
    if (!ctx.prompt || ctx.role !== 'student' || $('.byp-s')) return;
    if (perm() !== 'default' && !(isIOS && !standalone)) return;
    var dis = +ls.get('byhim_push_dis') || 0;
    if (Date.now() - dis < 12 * 36e5) return;
    var ios = isIOS && !standalone;
    if (!ios && !supported()) return;
    css();
    var s = document.createElement('div');
    s.className = 'byp-s'; s.setAttribute('role', 'dialog'); s.setAttribute('aria-label', 'تفعيل الإشعارات');
    s.innerHTML = '<div><i>' + BELL + '</i><h4>' + (ios ? 'فعّل الإشعارات على الآيفون' : 'فعّل إشعارات BY HIM') + '</h4><p>' +
      (ios ? 'علشان الإشعارات تشتغل على الآيفون: افتح الموقع من Safari ← زر المشاركة ← «إضافة إلى الشاشة الرئيسية»، وبعدها افتحه من الأيقونة وفعّل الإشعارات.'
        : 'هتوصلك فوراً: محاضرة جديدة، امتحان، نتيجتك، رنّة المعلم ورسايل الشات، حتى لو الموقع مقفول.') +
      '</p><div class="bb">' + (ios ? '' : '<button class="go" type="button">فعّل الإشعارات</button>') + '<button class="no" type="button">' + (ios ? 'تمام' : 'مش دلوقتي') + '</button></div></div>';
    document.body.appendChild(s);
    requestAnimationFrame(function () { requestAnimationFrame(function () { s.classList.add('on'); }); });
    var close = function () { s.classList.remove('on'); setTimeout(function () { s.remove(); }, 600); };
    s.querySelector('.no').onclick = function () { ls.set('byhim_push_dis', String(Date.now())); close(); };
    var g = s.querySelector('.go');
    if (g) g.onclick = async function () {
      g.disabled = true; g.textContent = 'ثواني...';
      var r = await enable();
      if (r.ok) { close(); toast('الإشعارات اتفعّلت ✓', 'هتوصلك أي حاجة جديدة على جهازك.'); }
      else { close(); if (r.error === 'denied') toast('الإشعارات متمنوعة', 'فعّلها من إعدادات الموقع في المتصفح.'); else toast('التفعيل ما نجحش', failMsg(r.error)); }
    };
  }

  /* صف الحالة جوّه قائمة الجرس (#bypop) */
  function rowHTML() {
    var p = perm(), ok = p === 'granted' && ls.get('byhim_push_reg_' + ctx.role + '_' + ctx.uid);
    if (isIOS && !standalone) return { cls: '', t: 'على الآيفون: ضيف الموقع للشاشة الرئيسية الأول، وبعدها فعّل إشعارات الجهاز.', b: '' };
    if (!supported()) return { cls: '', t: 'المتصفح ده مش بيدعم إشعارات الجهاز.', b: '' };
    if (p === 'denied') return { cls: '', t: 'إشعارات الجهاز متمنوعة، فعّلها من إعدادات الموقع في المتصفح.', b: '' };
    if (ok) return { cls: ' ok', t: 'إشعارات الجهاز شغّالة ✓', b: '' };
    return { cls: '', t: 'فعّل إشعارات الجهاز عشان توصلك حتى والموقع مقفول.', b: 'تفعيل' };
  }
  function failMsg(e) {
    var m = {
      'unsupported': 'المتصفح ده مش بيدعم الإشعارات',
      'denied': 'الإشعارات متمنوعة من إعدادات الموقع',
      'dismissed': 'لازم تدوس «سماح» في نافذة الإذن',
      'network': 'مفيش اتصال بالـ Worker (راجع رابطه أو الإنترنت)',
      'unknown student': 'الطالب مش متسجل في قاعدة البيانات',
      'origin not allowed': 'دومين الموقع مش مسموح في ALLOWED_ORIGINS',
      'bad uid': 'رقم الطالب غير صالح',
      'bad token': 'التوكن غير صالح',
      'no-token': 'مجاش توكن من Firebase',
      'not-ready': 'الإشعارات مش جاهزة، سجّل دخول وجرّب تاني'
    };
    return m[e] || ('كود الخطأ: ' + e);
  }
  function row(pop) {
    if (!pop || !ctx.uid) return;
    css();
    var d = rowHTML(), r = document.createElement('div');
    r.className = 'byp-r' + d.cls; r.setAttribute('data-byp-row', '1');
    r.innerHTML = '<i>' + BELL + '</i><span>' + esc(d.t) + '</span>' + (d.b ? '<button type="button">' + d.b + '</button>' : '');
    var f = pop.firstElementChild; if (f) f.after(r); else pop.prepend(r);
    var b = r.querySelector('button');
    if (b) b.onclick = async function () {
      b.disabled = true; b.textContent = '...';
      var x = await enable();
      if (x.ok) toast('الإشعارات اتفعّلت ✓', 'هتوصلك أي حاجة جديدة على جهازك.');
      else toast('التفعيل ما نجحش', failMsg(x.error));
    };
  }
  function paintRows() {
    document.querySelectorAll('[data-byp-row]').forEach(function (r) {
      var p = r.parentNode; r.remove(); row(p);
    });
  }

  /* ───────── تذكير الوحدات (زر «ذكرني») ───────── */
  function remKey() { return 'byhim_rem_' + ctx.uid; }
  function remSet() { try { return JSON.parse(ls.get(remKey())) || {}; } catch (e) { return {}; } }
  function isRem(id) { return !!remSet()[id]; }
  async function remind(unitId, on) {
    if (!ctx.uid) return { ok: false, error: 'nouser' };
    if (on === undefined) on = !isRem(unitId);
    if (on) {
      if (!supported()) return { ok: false, error: isIOS && !standalone ? 'ios' : 'unsupported' };
      var e = await enable();
      if (!e.ok) return { ok: false, error: e.error };
    }
    var r = await call('/remind', { uid: ctx.uid, unitId: unitId, on: !!on });
    if (r.ok) { var m = remSet(); if (on) m[unitId] = 1; else delete m[unitId]; ls.set(remKey(), JSON.stringify(m)); }
    return r.ok ? { ok: true, on: !!on } : { ok: false, error: r.error || 'error' };
  }

  /* ───────── أحداث الشات والمكالمات (الطالب والمعلم) ───────── */
  async function drive(res) {          // يكمّل أي إرسال لسه فيه دفعات
    var list = [];
    (function walk(o) { if (!o || typeof o !== 'object') return; if (o.id && o.done === false) list.push(o.id); Object.keys(o).forEach(function (k) { if (typeof o[k] === 'object') walk(o[k]); }); })(res);
    for (var i = 0; i < list.length; i++) {
      for (var n = 0; n < 80; n++) {
        var r = await call('/continue', { id: list[i] });
        if (r.busy) { await new Promise(function (s) { setTimeout(s, 1500); }); continue; }
        if (!r.ok || r.done) break;
      }
    }
  }
  function event(kind, data) {
    return call('/event', Object.assign({ kind: kind }, data || {})).then(function (r) { drive(r); return r; }).catch(function () {});
  }

  /* ───────── المعلم: إرسال + سجل ───────── */
  var hash = function (s) { var h = 5381; s = String(s); for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); };
  async function send(o, progress) {
    o = o || {};
    if (!o.dedupe) o.dedupe = (o.type || 'g') + ':' + hash((o.title || '') + '|' + (o.body || '') + '|' + (o.all ? 'all' : (o.uids || []).join(',')) + '|' + (o.unitId || '')) + ':' + Math.floor(Date.now() / 10000);
    var r = await call('/admin/send', o, { admin: true });
    if (r.ok && r.id && r.done === false) {
      for (var n = 0; n < 200 && r.done === false; n++) {
        var c = await call('/continue', { id: r.id });
        if (c.busy) { await new Promise(function (s) { setTimeout(s, 1500); }); continue; }
        if (!c.ok) break;
        r = Object.assign(r, c);
        if (progress) try { progress(r); } catch (e) {}
      }
    }
    return r;
  }
  function setKey(k) { if (k) ls.set('byhim_push_key', String(k).trim()); else ls.del('byhim_push_key'); }

  /* ───────── تشغيل ───────── */
  function init(o) {
    o = o || {};
    if (o.uid) ctx.uid = String(o.uid);
    if (o.role) ctx.role = o.role === 'teacher' ? 'teacher' : 'student';
    if (o.quiet) ctx.quiet = o.quiet;
    if (o.accent) ctx.accent = o.accent;
    if (o.prompt === false) ctx.prompt = false;
    if (ctx.role === 'teacher' && !ctx.uid) ctx.uid = 'teacher';
    css();
    listen();
    if (perm() === 'granted') sync(false);
    else if (ctx.role === 'student') setTimeout(sheet, 2200);
  }

  window.BYPush = {
    init: init, enable: enable, sync: sync, supported: supported, permission: perm,
    toast: toast, row: row, remind: remind, isRem: isRem, event: event, send: send,
    setKey: setKey, hasKey: function () { return !!adminKey(); },
    log: function () { return call('/admin/log', null, { admin: true, method: 'GET' }); },
    cleanup: function () { return call('/admin/cleanup', {}, { admin: true }); },
    ios: function () { return isIOS && !standalone; },
    registered: function () { return perm() === 'granted' && !!ls.get('byhim_push_reg_' + ctx.role + '_' + ctx.uid); },
    ui: { row: row, sheet: sheet }
  };
})();
