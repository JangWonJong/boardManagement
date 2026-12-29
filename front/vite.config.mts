import { defineConfig } from 'vite'
import {readFileSync} from 'node:fs'
import {iconIds, defaultIcon, iconFile, installPath, manifestFile, type AppIcon} from './src/appIcons'

const target = process.env.BOARDGAME_API_ORIGIN ?? 'http://127.0.0.1:8080'
const proxy = { '/api/v1': { target } }

export default defineConfig(({ mode }) => {
  const base = mode === 'demo' ? '/preview/' : mode === 'hosted' ? '/app/' : '/'
  const manifest = JSON.parse(readFileSync(new URL('./public/manifest.webmanifest',import.meta.url),'utf8'))
  function variant(id:AppIcon) {
    return JSON.stringify({...manifest, start_url:'./?launchIcon='+id,
      icons:manifest.icons.map((entry:{src:string})=>({...entry,src:entry.src.replace('mint-',id+'-')}))})
  }
  return {
    base,
    server: { proxy },
    preview: { proxy },
    // The public demo must not advertise itself as the store's installable app.
    plugins: mode === 'demo' ? [] : [{
      name: 'cafe-home-screen',
      // Serve fixed install metadata even when the OS reads HTML without running React.
      configureServer(server) {
        server.middlewares.use((req,res,next)=>{
          const path=req.url?.split('?')[0]
          const id=iconIds.find(i=>i!==defaultIcon && path==='/'+manifestFile(i))
          if(!id) return next()
          res.setHeader('Content-Type','application/manifest+json')
          res.end(variant(id))
        })
      },
      generateBundle: {order:'post', handler(_,bundle) {
        const index=bundle['index.html']
        if (!index || index.type!=='asset') this.error('Missing PWA entry')
        for(const id of iconIds) {
          if(id!==defaultIcon) this.emitFile({type:'asset',fileName:manifestFile(id),source:variant(id)})
          const source=String(index.source).replace(manifestFile(defaultIcon),manifestFile(id))
            .replaceAll('icons/mint-', 'icons/'+id+'-')
          this.emitFile({type:'asset',fileName:installPath(id)+'index.html',source})
        }
      }},
      transformIndexHtml(_,ctx) {
        const path=ctx.originalUrl?.split('?')[0]
        const icon=iconIds.find(i=>path===base+installPath(i)) ?? defaultIcon
        return [
          { tag: 'link', attrs: { rel: 'manifest', href: base+manifestFile(icon), crossorigin: 'use-credentials' } },
          { tag: 'link', attrs: { rel: 'apple-touch-icon', sizes: '180x180', href: base+iconFile(icon,180) } },
          { tag: 'link', attrs: { rel: 'icon', type: 'image/png', sizes: '192x192', href: base+iconFile(icon,192) } },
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
