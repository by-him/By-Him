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
  var API = '/api/push'; /* نفس الدومين عن طريق rewrite في Vercel — مش دومين workers.dev */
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
  /* حالة الجلسة: الكبسولة تطلع مرة واحدة بس في الجلسة */
  var ss = {
    get: function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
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
      '.byp-t svg,.byp-r svg{width:20px;height:20px;fill:none;stroke:#fff;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}' +
      '.byp-t b{display:block;font-size:14px;line-height:1.4}.byp-t span{display:block;font-size:12.5px;opacity:.82;line-height:1.5;overflow-wrap:anywhere;max-height:3em;overflow:hidden}' +
      '.byp-i{position:fixed;z-index:2147483000;top:max(9px,env(safe-area-inset-top,0px));left:50%;transform:translate(-50%,-190%) scale(.86);display:flex;align-items:center;gap:8px;height:36px;padding:0 15px;border-radius:99px;background:#07080d;color:#f1f3ff;font-family:"Readex Pro",system-ui,sans-serif;font-size:12.5px;font-weight:700;line-height:1;white-space:nowrap;overflow:hidden;direction:rtl;max-width:calc(100vw - 24px);box-shadow:0 14px 34px -16px #000d,inset 0 0 0 1px rgba(255,255,255,.07);transition:transform .52s cubic-bezier(.22,1,.3,1.06),height .42s cubic-bezier(.22,1,.3,1.06),padding .42s cubic-bezier(.22,1,.3,1.06),border-radius .42s,box-shadow .42s,opacity .24s;cursor:pointer;-webkit-tap-highlight-color:transparent}' +
      '.byp-i.on{transform:translate(-50%,0) scale(1)}' +
      '.byp-i.big{height:58px;padding:0 20px;gap:11px;border-radius:31px;font-size:13.5px;box-shadow:0 22px 48px -18px #000e,inset 0 0 0 1px rgba(255,255,255,.1),0 0 0 1px color-mix(in srgb,var(--byp) 34%,transparent),0 0 34px -6px color-mix(in srgb,var(--byp) 42%,transparent)}' +
      '.byp-i.huge{height:74px;padding:0 26px;gap:14px;border-radius:38px;font-size:15px}' +
      '.byp-i.huge svg{width:34px;height:34px}' +
      '.byp-i i{display:grid;place-items:center;flex:none}' +
      '.byp-i svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;transition:width .36s,height .36s}' +
      '.byp-i.big svg{width:27px;height:27px}' +
      '.byp-i .st{display:flex;align-items:center;gap:8px;transition:opacity .16s ease,transform .34s cubic-bezier(.22,1,.3,1.06)}' +
      '.byp-i .st.out{opacity:0;transform:scale(.84)}' +
      '.byp-i .st[hidden]{display:none}' +
      '.byp-i b{font:inherit}' +
      '.byp-i.done .x{display:none}' +
      '.byp-i .x{flex:none;width:26px;height:26px;margin-inline-start:3px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.1);color:#c3c8ef;cursor:pointer}' +
      '.byp-i .x svg{width:12px;height:12px;stroke-width:2.6}' +
      '.byp-i .fpw{position:relative;width:27px;height:27px;flex:none;display:grid;place-items:center}' +
      '.byp-i .fpw .fp{position:absolute;inset:0;display:grid;place-items:center;transition:opacity .16s,transform .3s,color .34s}' +
      '.byp-i.green .fp{color:#37d16b;transform:scale(1.1)}' +
      '.byp-i .fpw .okc{position:absolute;inset:0;display:grid;place-items:center;opacity:0;transform:scale(.3)}' +
      '.byp-i .okc svg{width:27px;height:27px}' +
      '.byp-i .okc .disc{fill:#2fbf62;stroke:none}' +
      '.byp-i .okc .tick{stroke:#fff;stroke-width:2.6;fill:none;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:22;stroke-dashoffset:22}' +
      '.byp-i.done .fp{opacity:0;transform:scale(.55)}' +
      '.byp-i.done .okc{opacity:1;transform:scale(1);transition:opacity .12s,transform .5s cubic-bezier(.2,1.6,.45,1)}' +
      '.byp-i.done .okc .tick{animation:bypTick .42s .1s cubic-bezier(.5,0,.3,1) forwards}' +
      '.byp-i.done{box-shadow:0 22px 48px -18px #000e,inset 0 0 0 1px rgba(255,255,255,.1),0 0 0 1px rgba(47,191,98,.45),0 0 34px -6px rgba(47,191,98,.55)}' +
      '@keyframes bypTick{to{stroke-dashoffset:0}}' +
      '.byp-i .fp{animation:bypFp 1.5s ease-in-out infinite}' +
      '@keyframes bypFp{0%,100%{opacity:.66;transform:scale(.96)}50%{opacity:1;transform:scale(1)}}' +
      '@media(prefers-reduced-motion:reduce){.byp-i,.byp-i .st,.byp-i svg{transition:none}.byp-i .fp{animation:none}}' +
      '.byp-r button{font:inherit;cursor:pointer;border:0;border-radius:15px;height:46px;padding:0 16px;font-weight:700;font-size:14px;transition:transform .15s,opacity .2s}' +
      '.byp-r button:active{transform:scale(.96)}' +
      '.byp-r{display:flex;align-items:center;gap:10px;margin-top:8px;padding:10px;border-radius:14px;background:color-mix(in srgb,var(--byp) 13%,transparent);border:1px solid color-mix(in srgb,var(--byp) 30%,transparent);font-size:12.5px;line-height:1.6}' +
      '.byp-r i{flex:none;width:30px;height:30px;border-radius:10px;display:grid;place-items:center;background:var(--byp)}.byp-r i svg{width:16px;height:16px}' +
      '.byp-r span{flex:1;min-width:0}.byp-r button{height:34px;border-radius:11px;padding:0 12px;font-size:12px;color:#fff;background:var(--byp)}' +
      '.byp-r.ok i{background:#22b573}';
    document.head.appendChild(s);
  }
  var BELL = '<svg viewBox="0 0 24 24"><path d="M6 8a6 6 0 0112 0c0 7 3 8 3 8H3s3-1 3-8M10 21a2 2 0 004 0"/></svg>';
  var FP = '<svg viewBox="0 0 24 24"><path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4"/><path d="M14 13.12c0 2.38 0 6.38-1 8.88"/><path d="M17.29 21.02c.12-.6.43-2.3.5-3.02"/><path d="M2 12a10 10 0 0 1 18-6"/><path d="M2 16h.01"/><path d="M21.8 16c.2-2 .131-5.354 0-6"/><path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2"/><path d="M8.65 22c.21-.66.45-1.32.57-2"/><path d="M9 6.8a6 6 0 0 1 9 5.2v2"/></svg>';
  var OKC = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  var XC = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  var OKSVG = '<svg viewBox="0 0 24 24"><circle class="disc" cx="12" cy="12" r="11"/><path class="tick" d="M6.8 12.4l3.4 3.4 7-7.4"/></svg>';

  /* كبسولة فوق زي الدايناميك آيلاند بدل الكارت اللي كان بيغطي المحتوى:
     تطلع بعد ما شاشة التحميل اللي بعد الدخول تخلص بـ٣ ثواني.
     الأول طلب البصمة جوّه الكبسولة (لو الجهاز بيدعمها والطالب لسه مفعّلهاش)،
     وبعدها طلب الإشعارات في نفس الكبسولة. الاتنين مرة واحدة في الجلسة،
     وكل واحد فيه × «مش دلوقتي». */
  function bioReady() {
    try { return !!(window.__bioCapsule && window.__bioCapsule.ready && window.__bioCapsule.ready()); } catch (e) { return false; }
  }
  function pushWanted() {
    if (ss.get('byhim_push_sess') === '1') return false;
    if (perm() !== 'default' && !(isIOS && !standalone)) return false;
    if (Date.now() - (+ls.get('byhim_push_dis') || 0) < 30 * 864e5) return false;
    if (!(isIOS && !standalone) && !supported()) return false;
    return true;
  }
  function island(o) {
    o = o || {};
    if (!ctx.prompt || ctx.role !== 'student') return;
    var bio = bioReady() && ss.get('byhim_bio_sess') !== '1';
    var push = pushWanted();
    if (!o.force) {
      if ($('.byp-i')) return;
      if (!bio && !push) return;
      var boot = document.getElementById('boot');
      if (boot && !boot.classList.contains('bye')) return;
      var ds = document.body.getAttribute('data-s');
      if (ds === 'solve' || ds === 'exam') return;
    }
    css();
    if ($('.byp-i')) return;
    if (push) ss.set('byhim_push_sess', '1');

    var ios = isIOS && !standalone;
    var e = document.createElement('div'), timers = [];
    e.className = 'byp-i';
    e.setAttribute('role', 'button');
    e.setAttribute('tabindex', '0');
    e.setAttribute('aria-label', bio ? 'فعّل الدخول بالبصمة' : (ios ? 'تفعيل الإشعارات على الآيفون' : 'فعّل إشعارات BY HIM'));
    e.innerHTML = bio
      ? '<span class="st"><i class="fpw"><span class="fp">' + FP + '</span></i><b>فعّل الدخول بالبصمة</b><span class="x" role="button" tabindex="0" aria-label="مش دلوقتي">' + XC + '</span></span>'
      : '<span class="st"><i>' + BELL + '</i><b>' + (ios ? 'فعّل الإشعارات على الآيفون' : 'فعّل إشعارات BY HIM') + '</b></span>';
    if (bio) e.classList.add('big');

    var T = function (fn, ms) { timers.push(setTimeout(fn, ms)); };
    var stop = function () { timers.forEach(clearTimeout); timers = []; };
    var hide = function () {
      stop();
      e.classList.remove('big');
      e.classList.remove('on');
      setTimeout(function () { if (e.parentNode) e.remove(); }, 560);
    };
    /* بيحوّل الكبسولة لحالة تانية (أيقونة + كلام) بنفس حركة التبديل */
    var say = function (icon, text, big) {
      stop();
      var cur = e.querySelector('.st:not([hidden])');
      if (cur) cur.classList.add('out');
      T(function () {
        Array.prototype.forEach.call(e.querySelectorAll('.st'), function (s) { s.hidden = true; });
        var n = document.createElement('span');
        n.className = 'st out';
        n.innerHTML = (icon ? '<i>' + icon + '</i>' : '') + '<b>' + esc(text) + '</b>';
        e.appendChild(n);
        if (big) e.classList.add('big'); else e.classList.remove('big');
        requestAnimationFrame(function () { requestAnimationFrame(function () { n.classList.remove('out'); }); });
      }, 160);
    };

    document.body.appendChild(e);
    requestAnimationFrame(function () { requestAnimationFrame(function () { e.classList.add('on'); }); });

    var pushStage = function () {
      var cur = e.querySelector('.st:not([hidden])');
      if (cur) cur.classList.add('out');
      T(function () {
        Array.prototype.forEach.call(e.querySelectorAll('.st'), function (s) { s.hidden = true; });
        var n = document.createElement('span');
        n.className = 'st out';
        n.innerHTML = '<i class="fpw"><span class="fp">' + FP + '</span></i><b>' + (ios ? 'من Safari: مشاركة ← إضافة للشاشة' : 'المس للتفعيل') + '</b>' +
          '<span class="x" role="button" tabindex="0" aria-label="مش دلوقتي">' + XC + '</span>';
        e.appendChild(n);
        e.classList.add('big');
        requestAnimationFrame(function () { requestAnimationFrame(function () { n.classList.remove('out'); }); });
        n.querySelector('.x').addEventListener('click', function (ev) {
          ev.stopPropagation();
          ls.set('byhim_push_dis', String(Date.now()));
          hide();
        });
        T(hide, 4200);
        if (!ios) autoAsk();
      }, 170);
    };
    /* البصمة خلصت (اتفعلت أو اتخطّت): نكمّل على الإشعارات في نفس الكبسولة */
    var nextPush = function () {
      if (!push) { hide(); return; }
      e.classList.remove('green');
      e.setAttribute('aria-label', ios ? 'تفعيل الإشعارات على الآيفون' : 'فعّل إشعارات BY HIM');
      say(BELL, ios ? 'فعّل الإشعارات على الآيفون' : 'فعّل إشعارات BY HIM', false);
      T(pushStage, 1500);
    };
    var bioEnd = function (txt, ok) {
      var b = e.querySelector('.st:not([hidden]) b');
      if (b) b.textContent = txt;
      if (ok) e.classList.add('green');
      ss.set('byhim_bio_sess', '1');
      T(nextPush, ok ? 1400 : 1800);
    };
    if (bio) {
      var xb = e.querySelector('.st:not([hidden]) .x');
      if (xb) xb.addEventListener('click', function (ev) {
        ev.stopPropagation();
        ss.set('byhim_bio_sess', '1');
        stop();
        nextPush();
      });
    } else {
      T(pushStage, 1500);
    }

    /* أول ما البصمة تظهر، نافذة الإذن تطلع لوحدها من غير ما يلمس حاجة */
    var asked = false;
    var autoAsk = function () {
      if (asked || e.dataset.busy) return;
      asked = true;
      if (perm() === 'granted') return done();
      if (perm() === 'denied') return fail('denied');
      var p;
      try { p = Notification.requestPermission(); } catch (x) { p = null; }
      Promise.resolve(p).then(function (v) {
        if (e.dataset.busy) return;
        if (v === 'granted') return done();
        if (v === 'denied') return fail('denied');
        keep();
      }).catch(function () { keep(); });
    };
    /* المستخدم قفل النافذة: الكبسولة تفضل قابلة للضغط شوية كمان */
    var keep = function () {
      stop();
      T(hide, 5000);
    };
    var done = function () {
      ls.del('byhim_push_dis');
      stop();
      var st = e.querySelector('.st:not([hidden])');
      if (!st || !st.querySelector('.fpw')) {
        if (st) st.classList.add('out');
        T(function () {
          Array.prototype.forEach.call(e.querySelectorAll('.st'), function (x) { x.hidden = true; });
          var n = document.createElement('span');
          n.className = 'st out';
          n.innerHTML = '<i class="fpw"><span class="fp">' + FP + '</span></i><b>المس للتفعيل</b>';
          e.appendChild(n);
          e.classList.add('big');
          requestAnimationFrame(function () { requestAnimationFrame(function () { n.classList.remove('out'); }); });
        }, 160);
      }
      T(function () {
        var fpw = e.querySelector('.st:not([hidden]) .fpw');
        if (fpw && !fpw.querySelector('.okc')) fpw.insertAdjacentHTML('beforeend', '<span class="okc">' + OKSVG + '</span>');
        e.classList.add('green');
      }, 420);
      T(function () {
        e.classList.add('done', 'huge');
        var b = e.querySelector('.st:not([hidden]) b');
        if (b) b.textContent = 'الإشعارات اتفعّلت';
      }, 900);
      sync(true);
      T(hide, 4200);
    };
    var fail = function (why) {
      stop();
      var b = e.querySelector('.st:not([hidden]) b');
      if (b) b.textContent = why === 'denied' ? 'الإشعارات متمنوعة من إعدادات المتصفح' : 'متمش، جرّب من قائمة الجرس';
      T(hide, 2800);
    };

    e.addEventListener('click', function () {
      if (e.dataset.busy) return;
      e.dataset.busy = '1';
      if (bio && !e.dataset.bio) {
        e.dataset.bio = '1';
        Promise.resolve(window.__bioCapsule && window.__bioCapsule.ask && window.__bioCapsule.ask()).then(function (ok) {
          e.dataset.busy = '';
          bioEnd(ok ? 'البصمة اتفعلت' : 'متمش، جرّب من حسابك', !!ok);
        }, function () { e.dataset.busy = ''; bioEnd('متمش، جرّب من حسابك', false); });
        return;
      }
      if (ios) { say(BELL, 'من Safari: مشاركة ← إضافة للشاشة الرئيسية', true); T(hide, 4200); return; }
      if (perm() === 'granted') { done(); return; }
      enable().then(function (r) {
        e.dataset.busy = '';
        if (r && r.ok) { done(); return; }
        if (r && r.error === 'denied') { fail('denied'); return; }
        if (r && r.error === 'dismissed') { say(BELL, 'لازم تدوس «سماح» في نافذة الإذن', true); T(hide, 2600); return; }
        fail('other');
      });
    });
    e.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); e.click(); }
    });
  }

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
    return island.apply(null, arguments);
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
    else if (ctx.role === 'student') (function go(nb) {
      var b2 = document.getElementById('boot2');
      if (b2 && b2.style.display !== 'none') { if (nb < 300) setTimeout(function () { go(nb + 1); }, 100); return; }
      setTimeout(function () { island(); }, nb ? 3000 : 2000);
    })(0);
  }

  window.BYPush = {
    init: init, enable: enable, sync: sync, supported: supported, permission: perm,
    toast: toast, row: row, remind: remind, isRem: isRem, event: event, send: send,
    setKey: setKey, hasKey: function () { return !!adminKey(); },
    log: function () { return call('/admin/log', null, { admin: true, method: 'GET' }); },
    cleanup: function () { return call('/admin/cleanup', {}, { admin: true }); },
    ios: function () { return isIOS && !standalone; },
    registered: function () { return perm() === 'granted' && !!ls.get('byhim_push_reg_' + ctx.role + '_' + ctx.uid); },
    ui: { row: row, sheet: island, island: island }
  };
})();

