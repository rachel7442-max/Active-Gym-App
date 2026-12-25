// Active Gymnastics – offline support + daily notifications
const CACHE = 'active-gym-v27';
const FILES = ['./', 'index.html', 'config.js', 'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-maskable.png', 'apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Use the network when it answers quickly (to get updates). If it takes more than 3 seconds
// (weak signal) or fails (offline), open the copy saved on the phone instead – the download
// keeps going in the background, so the next open has the newest version.
const QUICK = 3000;
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== self.location.origin) return;   // never cache Supabase / other sites
  const req = e.request;
  const net = fetch(req).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return r;
  });
  e.waitUntil(net.then(() => {}, () => {}));   // let the background download finish
  const saved = () => caches.match(req).then(r => r || (req.mode === 'navigate' ? caches.match('index.html') : undefined));
  e.respondWith(new Promise(resolve => {
    let done = false;
    const give = r => { if (!done && r) { done = true; resolve(r); } };
    // the page itself waits up to 3 s for the newest version; small extra files (settings, icons) use the saved copy straight away
    const timer = setTimeout(() => saved().then(give), req.mode === 'navigate' ? QUICK : 0);   // (no saved copy yet: keep waiting for the network)
    net.then(r => { clearTimeout(timer); give(r); },
             () => { clearTimeout(timer); saved().then(r => { if (r) give(r); else if (!done) { done = true; resolve(Response.error()); } }); });
  }));
});

// ---- daily summary notification ----
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function readAll(db, store) {
  return new Promise(res => { const q = db.transaction(store).objectStore(store).getAll(); q.onsuccess = () => res(q.result); q.onerror = () => res([]); });
}
function openDB() {
  return new Promise((res, rej) => { const r = indexedDB.open('active-gymnastics'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onupgradeneeded = () => { r.transaction.abort(); }; });
}
async function summary() {
  const db = await openDB();
  const [classes, todos, att] = await Promise.all([readAll(db, 'classes'), readAll(db, 'todos'), readAll(db, 'att')]);
  const now = new Date(), t = iso(now), dow = now.getDay(), hm = pad(now.getHours()) + ':' + pad(now.getMinutes());
  const today = classes.filter(c => c.day === dow && (!c.since || c.since <= t)).sort((a, b) => a.start.localeCompare(b.start));
  const due = todos.filter(x => !x.done && x.due && x.due <= t);
  if (now.getHours() < 14) {
    const cl = today.length ? today.map(c => `${c.start} ${c.name} (${c.location})`).join('\n') : 'No classes today';
    return { title: '☀️ Good morning!', body: `${cl}\n${due.length ? due.length + ' to-do' + (due.length > 1 ? 's' : '') + ' for today' : 'Nothing due today'}` };
  }
  const missing = today.filter(c => c.end <= hm && !att.some(a => a.id === c.id + '|' + t));
  const items = [];
  if (missing.length) items.push('Take attendance: ' + missing.map(c => c.name).join(', '));
  if (due.length) items.push(due.length + ' to-do' + (due.length > 1 ? 's' : '') + ' still open');
  return items.length ? { title: '🌙 Before you finish today', body: items.join('\n') } : { title: '🎉 Yay, all done for today!', body: 'No reminders' };
}
self.addEventListener('periodicsync', e => {
  if (e.tag !== 'daily-summary') return;
  e.waitUntil(summary().then(s => self.registration.showNotification(s.title, { body: s.body, icon: 'icon-192.png', badge: 'icon-192.png', tag: 'daily' })).catch(() => {}));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window' }).then(list => list.length ? list[0].focus() : clients.openWindow('./')));
});
