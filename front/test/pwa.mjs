// After npm run build:netlify. No push service or customer accounts required.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const read = path => readFileSync(new URL('../../netlify-upload/'+path,import.meta.url))
const site='https://boardmanagement.netlify.app/app/'
assert.doesNotMatch(String(read('preview/index.html')), /apple-touch-icon|rel="manifest"/)
for(const id of ['mint','classic','cafe','glass']){
  const html=String(read('app/install/'+id+'/index.html'))
  assert.ok(html.includes('href="/app/icons/'+id+'-180.png"'))
  const manifest=JSON.parse(read(html.match(/rel="manifest" href="\/(.*?)"/)[1]))
  assert.equal(new URL(manifest.id,site).href,site)
  assert.equal(new URL(manifest.scope,site).href,site)
  assert.equal(new URL(manifest.start_url,site).href,site+(id==='mint'?'':'?launchIcon='+id))
  for (const size of [180,192,512]){
    const path='icons/'+id+'-'+size+'.png'
    if(size!==180)assert.ok(manifest.icons.some(icon=>icon.src===path && icon.sizes===size+'x'+size))
    const png=read('app/'+path)
    assert.equal(png.readUInt32BE(16),size)
    assert.equal(png.readUInt32BE(20),size)
  }
}
const listeners={}
const messages=[]
let opened
const self={
  addEventListener:(key,fn)=>listeners[key]=fn,
  registration:{scope:site,showNotification:async(title,args)=>messages.push([title,args.body])},
  clients:{openWindow:async url=>{opened=url}}
}
vm.runInNewContext(String(read('app/cafe-sw.js')),{self,URL})
for(const status of ['PENDING','APPROVED','REJECTED','unexpected details']){
  listeners.push({data:{text:()=>status},waitUntil:()=>{}})
}
assert.equal(messages.length,4)
assert.match(messages[0][1],/신청/)
assert.match(messages[1][1],/승인/)
assert.match(messages[2][1],/반려/)
assert.doesNotMatch(messages[3][1],/unexpected/)
listeners.notificationclick({notification:{close(){}},waitUntil:()=>{}})
assert.equal(opened,site+'?workNotice=1')
console.log('PASS install metadata, icon dimensions, demo separation, push display and destination')
