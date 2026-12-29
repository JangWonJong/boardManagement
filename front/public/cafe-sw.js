// Keep the server as the only source of app pages. No Cache Storage, API interception
// or background retries of writes. Only provide a static fallback on failed navigation.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))
const messages = {
  PENDING: '새 근무 변경 신청이 있어요. 검토해 주세요.',
  APPROVED: '근무 변경 신청이 승인됐어요.',
  REJECTED: '근무 변경 신청이 반려됐어요. 신청 내역을 확인해 주세요.'
}
self.addEventListener('push', event => {
  const status = event.data?.text()
  const body = Object.hasOwn(messages,status) ? messages[status] : '근무 변경 내역을 확인해 주세요.'
  event.waitUntil(self.registration.showNotification('보드카페', {
    body, icon: new URL('icons/mint-192.png',self.registration.scope).href
  }))
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow(new URL('?workNotice=1',self.registration.scope).href))
})
self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || request.mode !== 'navigate' || request.destination !== 'document') return
  const scope = self.registration.scope
  if (!request.url.startsWith(scope) || new URL(request.url).pathname.startsWith('/api/')) return
  event.respondWith(fetch(request).catch(() => new Response(`<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>보드카페 · 연결 확인</title>
<style>
  body{margin:0;display:grid;min-height:100dvh;place-items:center;background:#faf7ee;color:#153d33;font:16px system-ui;text-align:center}
  main{padding:24px;word-break:keep-all}h1{font-size:24px}p{line-height:1.6}a{display:inline-block;margin-top:12px;background:#155741;color:white;border-radius:24px;padding:13px 24px;text-decoration:none}
</style></head><body><main><strong>보드게임 카페 매니저</strong>
<h1>매장 서버에 연결할 수 없어요</h1><p>인터넷 연결을 확인하고 다시 시도해 주세요.</p>
<a href="">다시 연결</a></main></body></html>`, {
    status: 503, headers: {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}
  })))
})
