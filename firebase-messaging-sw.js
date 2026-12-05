/* BY HIM · Service Worker للإشعارات (FCM)
   لازم يتحط في نفس فولدر index.html / lectures.html / teacher.html على GitHub Pages.
   الرسائل data-only، فالـ SW هو اللي بيعرض الإشعار (ومن غير تكرار). */
importScripts('https://www.gstatic.com/firebasejs/9.17.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/9.17.1/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyDD7qteBijzuhKLqZuxUt0NAGNz9t3Mf5U',
  authDomain: 'omqr-8a2ba.firebaseapp.com',
  databaseURL: 'https://omqr-8a2ba-default-rtdb.firebaseio.com',
  projectId: 'omqr-8a2ba',
  storageBucket: 'omqr-8a2ba.firebasestorage.app',
  messagingSenderId: '59834457864',
  appId: '1:59834457864:web:57963a63081f33f09e96bd'
});
const messaging = firebase.messaging();

const ICON = new URL('favicon-192.png', self.registration.scope).href;
const BADGE = new URL('badge-96.png', self.registration.scope).href;

/* التطبيق مقفول أو في الخلفية */
messaging.onBackgroundMessage((payload) => {
  const d = (payload && payload.data) || {};
  if (!d.title && !d.body) return;
  const call = d.type === 'call';
  return self.registration.showNotification(d.title || 'BY HIM', {
    body: d.body || '',
    icon: ICON,
    badge: BADGE,
    tag: d.tag || d.id || 'byhim',          // نفس الـ tag = إشعار واحد بيتحدّث (مفيش تكرار)
    renotify: true,                          // كل رسالة جديدة بتنبّه (حتى لو نفس الـ tag)
    requireInteraction: call,
    vibrate: call ? [400, 200, 400, 200, 400] : [160, 80, 160],
    dir: 'rtl',
    lang: 'ar',
    timestamp: +d.ts || Date.now(),
    data: { url: d.url || '', type: d.type || '', id: d.id || '' }
  });
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const d = e.notification.data || {};
  let target;
  try { target = new URL(d.url || './', self.registration.scope); } catch (x) { target = new URL('./', self.registration.scope); }
  if (target.origin !== self.location.origin) target = new URL('./', self.registration.scope);
  const base = target.origin + target.pathname;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        let cu; try { cu = new URL(c.url); } catch (x) { continue; }
        if (cu.origin + cu.pathname === base && 'focus' in c) {
          c.postMessage({ byhimPush: 'click', data: d });
          return c.focus();
        }
      }
      return self.clients.openWindow(target.href);
    })
  );
});

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
