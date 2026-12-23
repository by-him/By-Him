/* BY HIM · مولّد index.html + app.js من index.src.html
   التشغيل:  cd build && npm ci && node minify.mjs      (أو npm run build)
   بيقرا  index.src.html  (الملف المقروء اللي بنعدّل فيه)
   بيكتب index.html       (مضغوط — متعدّلوش بإيدك)
   و      app.js          (كل جافاسكريبت التطبيق، بيتحمّل defer)
   سبب فصل app.js: الصفحة كانت ١ ميجا، والفايرست باينت مستني الملف كله ينزل.
   الكود اللي قبل شاشة الدخول فضل جوه الصفحة زي ما هو، والباقي بقى ملف منفصل. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { minify as terserMinify } from 'terser';

/* الملف ده ممكن يكون في جذر الريبو أو في build/ — بنلاقي index.src.html جنبه أو فوقه */
const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = fs.existsSync(path.join(HERE, 'index.src.html')) ? HERE : path.resolve(HERE, '..');
const SRC = path.join(ROOT, 'index.src.html');
const OUT = path.join(ROOT, 'index.html');
const APP = path.join(ROOT, 'app.js');
const LATE = path.join(ROOT, 'late.css');
const SPLIT_ID = 'byhim-app';
/* ستايلات الشاشات اللي بعد الدخول (امتحانات، شات، مكالمات، شهادات، جين، ديسكتوب)
   بتتحمّل في ملف لوحدها بعد أول رسم — الطالب مش بيشوفها غير بعد ما يدخل. */
const LATE_IDS = new Set([
  'calls-fix','exs-fix','jin-v4','jin-pro','jin-map-pos','chat-more-css','ex-polish',
  'jinfix','pgdesign','pghero','mp-fix','mp-fix2','mp-fix3','mp-card','mp-fix4',
  'cert-print','ec-polish','rz-cert2','cert-img','res-prof-fix','slider-gate-v2',
  'slider-jin-v3','v4-jin-prof','top3','slider-ads-v5','solve-fill','jin-v5','wide-v1',
  'perf-anim','xq-ui','paper-css','exs-dots-fill','jin-pulse-opacity','ec-glass-static',
  'jin-shimmer-transform','dx-desktop','rv-clean','rv-tokens','essay-paper','essay-papers',
  'xpfix','xpCamCss','xpPrint','xpHard','mtnav-css','chat-more','rx-style'
]);
   // من السكريبت ده وطالع: كله على app.js

/* تقسيم app-css: الملفات build/app-css-early.css و build/app-css-late.css.
   الاتنين طلعوا بالقياس: كل قاعدة اتجربت على شاشة الدخول (شوف BUILD.md). */
const EARLY_FILE = path.join(ROOT, 'build/app-css-early.css');
const LATE_FILE = path.join(ROOT, 'build/app-css-late.css');
const SPLIT_APP = fs.existsSync(EARLY_FILE) && fs.existsSync(LATE_FILE);

/* ── CSS: شيل الكومنتات والمسافات الزايدة بس، من غير أي لمس للمعنى ── */
function minCss(css) {
  let out = '', i = 0, n = css.length, quote = null;
  while (i < n) {
    const c = css[i];
    if (quote) {
      out += c;
      if (c === '\\') { out += css[i + 1] || ''; i += 2; continue; }
      if (c === quote) quote = null;
      i++; continue;
    }
    if (c === '"' || c === "'") { quote = c; out += c; i++; continue; }
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end < 0 ? n : end + 2;
      out += ' ';
      continue;
    }
    out += c; i++;
  }
  out = out.replace(/\s+/g, ' ')
           .replace(/\s*([{};,])\s*/g, '$1')
           .replace(/;}/g, '}')
           .replace(/\s*!\s*important/gi, '!important');
  let prev;
  do { prev = out; out = out.replace(/[^{}]+\{\}/g, ''); } while (out !== prev);
  return out.trim();
}

/* الخط العربي: أول نص على الشاشة بيتكتب بيه، فبنحطه جوه الصفحة نفسه (base64)
   بدل ما يبقى طلب شبكة تاني — كان هو اللي بيأخّر أكبر رسم (LCP).
   الملف النصي fonts/readex-arabic.b64 هو نفس ملف الخط من Google. */
const ARABIC_URL = 'https://fonts.gstatic.com/s/readexpro/v27/SLXYc1bJ7HE5YDoGPuzj_dh8uc7wUy8ZQQyX2IwwZEzehiB9.woff2';
let html = fs.readFileSync(SRC, 'utf8');
const FONT_FACES = [
  ['fonts/readex-arabic.b64', 'https://fonts.gstatic.com/s/readexpro/v27/SLXYc1bJ7HE5YDoGPuzj_dh8uc7wUy8ZQQyX2IwwZEzehiB9.woff2'],
  ['fonts/readex-latin.b64',  'https://fonts.gstatic.com/s/readexpro/v27/SLXYc1bJ7HE5YDoGPuzj_dh8uc7wUy8ZQQyX2Iw1ZEzehiB9Q1U.woff2']
];
for (const [rel, url] of FONT_FACES) {
  const f = path.join(ROOT, rel);
  if (fs.existsSync(f) && html.includes(url)) {
    html = html.split(url).join('data:font/woff2;base64,' + fs.readFileSync(f, 'utf8').trim());
  }
}

const before = Buffer.byteLength(html);

/* 1) CSS */
let cssIn = 0, cssOut = 0, lateMarker = false;
const lateCss = [];
{
  let i = 0, out = '';
  const open = '<style', close = '</style>';
  while (i < html.length) {
    const s = html.indexOf(open, i);
    if (s < 0) { out += html.slice(i); break; }
    if (!(html[s + open.length] === '>' || /\s/.test(html[s + open.length]))) {
      out += html.slice(i, s + open.length); i = s + open.length; continue;
    }
    const gt = html.indexOf('>', s);
    if (gt < 0) { out += html.slice(i); break; }
    const e = html.indexOf(close, gt + 1);
    if (e < 0) { out += html.slice(i); break; }
    const body = html.slice(gt + 1, e);
    cssIn += body.length;
    const m = minCss(body);
    cssOut += m.length;
    const idm = /id="([^"]+)"/.exec(html.slice(s, gt + 1));
    if (idm && idm[1] === 'app-css' && SPLIT_APP) {
      const early = minCss(fs.readFileSync(EARLY_FILE, 'utf8'));
      lateCss.push(minCss(fs.readFileSync(LATE_FILE, 'utf8')));
      out += html.slice(i, gt + 1) + early + close;
      i = e + close.length;
      continue;
    }
    if (false) {
      let early = '', late = '';
      for (const r of cssRules(m)) {
        const sel = r.slice(0, r.indexOf('{')).trim();
        if (SPLIT_CSS.has(sel)) late += r; else early += r;
      }
      if (late) lateCss.push(late);
      out += html.slice(i, gt + 1) + early + close;
      i = e + close.length;
      continue;
    }
    if (idm && LATE_IDS.has(idm[1])) {
      lateCss.push(m);
      out += html.slice(i, s);
      if (!lateMarker) { out += '\u0000LATE\u0000'; lateMarker = true; }
      i = e + close.length;
      continue;
    }
    out += html.slice(i, gt + 1) + m + close;
    i = e + close.length;
  }
  html = out;
}

/* 2) سكريبتات: JSON-LD كـ JSON، والباقي terser، والبعد عن byhim-app لملف app.js */
const parts = [];
{
  let i = 0, out = '', split = false;
  const open = '<script', close = '</script>';
  while (i < html.length) {
    const s = html.indexOf(open, i);
    if (s < 0) { out += html.slice(i); break; }
    if (!(html[s + open.length] === '>' || /\s/.test(html[s + open.length]))) {
      out += html.slice(i, s + open.length); i = s + open.length; continue;
    }
    const gt = html.indexOf('>', s);
    if (gt < 0) { out += html.slice(i); break; }
    const attrs = html.slice(s, gt + 1);
    const e = html.indexOf(close, gt + 1);
    if (e < 0) { out += html.slice(i); break; }
    const body = html.slice(gt + 1, e);

    if (/application\/ld\+json/.test(attrs)) {
      out += html.slice(i, gt + 1) + JSON.stringify(JSON.parse(body)) + close;
      i = e + close.length; continue;
    }
    const external = /\ssrc=/.test(attrs);
    if (new RegExp('id="' + SPLIT_ID + '"').test(attrs)) split = true;

    if (!external && !/type="module"/.test(attrs) && body.trim()) {
      if (split) {
        parts.push({ body, bundle: true });
        out += html.slice(i, s) + '\u0000APP\u0000';
        i = e + close.length; continue;
      }
      parts.push({ body, bundle: false });
      out += html.slice(i, gt + 1) + '\u0000JS' + (parts.length - 1) + '\u0000' + close;
      i = e + close.length; continue;
    }
    out += html.slice(i, gt + 1) + body + close;
    i = e + close.length;
  }
  html = out;
}

const failed = [];
const results = await Promise.all(parts.map((p, idx) =>
  terserMinify(p.body, {
    ecma: 2020,
    compress: { passes: 2, drop_debugger: true, unused: false, toplevel: false, pure_getters: false },
    mangle: { toplevel: false },
    format: { comments: false, inline_script: true, ascii_only: false }
  }).then(r => ({ idx, code: r.code })).catch(err => ({ idx, err }))
));

const bundle = [];
let jsIn = 0, jsOut = 0;
for (const r of results) {
  const p = parts[r.idx];
  if (r.err) { failed.push(r.idx + ': ' + r.err.message); continue; }
  jsIn += p.body.length; jsOut += r.code.length;
  if (p.bundle) bundle.push(r.code);
  else html = html.replace('\u0000JS' + r.idx + '\u0000', () => r.code);
}

/* 3) ملف التطبيق + وسم واحد مكان أول سكريبت اتفصل */
/* ملف الستايلات المتأخرة */
const lateCode = lateCss.join('\n');
const lateHash = crypto.createHash('sha1').update(lateCode).digest('hex').slice(0, 8);
fs.writeFileSync(LATE, lateCode);
html = html.replace('\u0000LATE\u0000', () =>
  '<script>(function(){function go(){var l=document.createElement("link");l.rel="stylesheet";l.href="late.css?v=' + lateHash + '";document.head.appendChild(l)}' +
  'if(document.readyState==="complete")go();else addEventListener("load",go)})()</script>');

const appCode = bundle.join('\n;\n');
const hash = crypto.createHash('sha1').update(appCode).digest('hex').slice(0, 8);
html = html.replace('\u0000APP\u0000', () => '<script src="app.js?v=' + hash + '" defer></script>');
fs.writeFileSync(APP, appCode);

/* 4) كومنتات HTML */
html = html.replace(/<!--(?!\[if)[\s\S]*?-->/g, '');

fs.writeFileSync(OUT, html);
const after = Buffer.byteLength(html);
console.log('CSS   ', (cssIn / 1024).toFixed(0) + 'K →', (cssOut / 1024).toFixed(0) + 'K');
console.log('JS    ', (jsIn / 1024).toFixed(0) + 'K →', (jsOut / 1024).toFixed(0) + 'K  (app.js ' + (appCode.length / 1024).toFixed(0) + 'K)');
console.log('LATE  ', (lateCode.length / 1024).toFixed(0) + 'K في late.css');
console.log('HTML  ', (before / 1024).toFixed(0) + 'K →', (after / 1024).toFixed(0) + 'K');
if (failed.length) { console.error('فشل ضغط سكريبتات:', failed); process.exit(1); }
