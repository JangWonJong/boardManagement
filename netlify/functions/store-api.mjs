// Only the production deployment may forward requests to the store.
export const config = { path: '/api/v1/*' }

const error = (status) => Response.json({ detail: '매장 서버 연결을 확인해 주세요.' }, {
  status, headers: { 'Cache-Control': 'private, no-store' },
})

export default async function handler(request) {
  const url = new URL(request.url)
  const origin = process.env.BOARDGAME_API_ORIGIN
  const secret = process.env.BOARDGAME_GATEWAY_SECRET
  if (!origin || !secret || secret.length < 32 || !process.env.BOARDGAME_PUBLIC_ORIGIN ||
      url.origin !== process.env.BOARDGAME_PUBLIC_ORIGIN) return error(503)
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin)) return error(503)
  if (!/^\/api\/v1\/[a-z0-9/-]+$/.test(url.pathname) || url.pathname.includes('//')) return error(404)
  if (!['GET','POST','PUT','DELETE'].includes(request.method)) return error(405)
  if (request.method !== 'GET' && request.headers.get('origin') !== url.origin) return error(403)

  const headers = new Headers({ 'X-Store-Gateway': secret })
  for (const key of ['content-type','x-csrf-token']) {
    if (request.headers.has(key)) headers.set(key, request.headers.get(key))
  }
  const session = request.headers.get('cookie')?.split(/;\s*/).find(c => c.startsWith('__Host-cafe='))
  if (session) headers.set('cookie', session)
  try {
    const upstream = await fetch(origin + url.pathname + url.search, {
      method: request.method, headers, redirect: 'error', signal: AbortSignal.timeout(20000),
      body: request.method === 'GET' ? undefined : await request.arrayBuffer(),
    })
    const result = new Headers({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' })
    if (upstream.headers.has('content-type')) result.set('Content-Type', upstream.headers.get('content-type'))
    for (const cookie of upstream.headers.getSetCookie()) {
      if (cookie.startsWith('__Host-cafe=')) result.append('Set-Cookie', cookie)
    }
    return new Response(upstream.body, { status: upstream.status, headers: result })
  } catch {
    return error(502)
  }
}
