import { defineConfig } from 'vite'

const target = process.env.BOARDGAME_API_ORIGIN ?? 'http://127.0.0.1:8080'
const proxy = { '/api/v1': { target } }

export default defineConfig(({ mode }) => {
  const base = mode === 'demo' ? '/preview/' : mode === 'hosted' ? '/app/' : '/'
  return {
    base,
    server: { proxy },
    preview: { proxy },
    // The public demo must not advertise itself as the store's installable app.
    plugins: mode === 'demo' ? [] : [{
      name: 'cafe-home-screen',
      transformIndexHtml() {
        return [
          { tag: 'link', attrs: { rel: 'manifest', href: base+'manifest.webmanifest', crossorigin: 'use-credentials' } },
          { tag: 'link', attrs: { rel: 'apple-touch-icon', sizes: '180x180', href: base+'cafe-180.png' } },
          { tag: 'link', attrs: { rel: 'icon', type: 'image/png', sizes: '192x192', href: base+'cafe-192.png' } },
          { tag: 'meta', attrs: { name: 'theme-color', content: '#faf7ee' } },
          { tag: 'meta', attrs: { name: 'mobile-web-app-capable', content: 'yes' } },
          { tag: 'meta', attrs: { name: 'apple-mobile-web-app-capable', content: 'yes' } },
          { tag: 'meta', attrs: { name: 'apple-mobile-web-app-title', content: '보드카페' } },
          { tag: 'meta', attrs: { name: 'apple-mobile-web-app-status-bar-style', content: 'default' } },
        ]
      },
    }],
  }
})
