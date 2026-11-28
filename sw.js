// meobooks service worker: cho phép mở app khi không có mạng.
// Tăng CACHE_VERSION mỗi khi đổi index.html để người dùng nhận bản mới.
const CACHE_VERSION = 'meobooks-v2';
const SHELL_CACHE = CACHE_VERSION + '-shell';
const CDN_CACHE = CACHE_VERSION + '-cdn';
const SHELL_FILES = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];

// Các địa chỉ dữ liệu cá nhân/động: KHÔNG cache, để luôn lấy từ mạng.
const NEVER_CACHE = ['supabase.co', 'api.anthropic.com', 'youtube.com', 'wiktionary.org', 'jotoba.de'];
// Thư viện và font: cache lâu dài (đã ghim phiên bản).
const CDN_HOSTS = ['cdn.jsdelivr.net', 'unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com', 'tailwindcss.com'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // Thêm từng file, bỏ qua file nào lỗi (ví dụ tên file khác khi chạy thử)
    await Promise.all(SHELL_FILES.map(f => cache.add(f).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(k => k.startsWith('meobooks-') && k !== SHELL_CACHE && k !== CDN_CACHE)
      .map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Dữ liệu động: đi thẳng ra mạng, không lưu
  if (NEVER_CACHE.some(h => url.hostname.endsWith(h))) return;

  // Mở trang: thử mạng trước, nếu mất mạng thì dùng bản đã lưu
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(SHELL_CACHE);
        cache.put('./index.html', fresh.clone()).catch(() => {});
        return fresh;
      } catch (e) {
        const cache = await caches.open(SHELL_CACHE);
        return (await cache.match('./index.html')) || (await cache.match('./')) ||
          new Response('Bạn đang offline và chưa có bản lưu của trang.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    })());
    return;
  }

  // Thư viện, font: lấy từ cache trước, chưa có thì tải và lưu
  if (CDN_HOSTS.some(h => url.hostname.endsWith(h))) {
    event.respondWith((async () => {
      const cache = await caches.open(CDN_CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()).catch(() => {});
        return res;
      } catch (e) {
        return new Response('', { status: 504 });
      }
    })());
    return;
  }

  // Các file cùng nguồn (icon, manifest...): cache trước, cập nhật nền
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const hit = await cache.match(req);
      const network = fetch(req).then(res => {
        if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
        return res;
      }).catch(() => hit);
      return hit || network;
    })());
  }
});
