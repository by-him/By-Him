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
const SPLIT_ID = 'byhim-app';   // من السكريبت ده وطالع: كله على app.js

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

let html = fs.readFileSync(SRC, 'utf8');
const before = Buffer.byteLength(html);

/* 1) CSS */
let cssIn = 0, cssOut = 0;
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
console.log('HTML  ', (before / 1024).toFixed(0) + 'K →', (after / 1024).toFixed(0) + 'K');
if (failed.length) { console.error('فشل ضغط سكريبتات:', failed); process.exit(1); }
