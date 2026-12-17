// Thư viện trong vendor/ lấy từ bộ nhớ đệm trước; đổi VERSION khi cập nhật vendor.
// File của app lấy từ mạng trước, mất mạng thì dùng bản đã lưu.
const VERSION = 'v1';
const FILES = [
  './', 'style.css', 'app.js', 'ui.js', 'store.js', 'db.js', 'scan.js', 'scan-worker.js', 'pdf.js', 'ocr.js',
  'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
  'vendor/opencv.js', 'vendor/pdf-lib.esm.min.js', 'vendor/fontkit.js', 'vendor/NotoSans_400Regular.ttf',
  'vendor/tesseract.esm.min.js', 'vendor/worker.min.js', 'vendor/tesseract-core-simd-lstm.wasm.js',
  'vendor/vie.traineddata.gz', 'vendor/eng.traineddata.gz',
];

self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) =>
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(url.pathname.includes('/vendor/') ? fromCache(e.request).then((hit) => hit ?? fetch(e.request)) : fromNetwork(e.request));
});

const fromCache = (req) => caches.open(VERSION).then((c) => c.match(req, { ignoreSearch: true }));

async function fromNetwork(req) {
  try {
    const res = await fetch(req);
    if (res.ok) (await caches.open(VERSION)).put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await fromCache(req);
    if (hit) return hit;
    throw err;
  }
}
