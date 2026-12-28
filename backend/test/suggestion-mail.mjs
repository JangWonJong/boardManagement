// Exercise the Apps Script entry point without authorizing Google or sending real mail.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { randomUUID, createHmac } from 'node:crypto'

const sent = []
const properties = new Map()
const context = vm.createContext({
  MailApp:{ getRemainingDailyQuota:()=>99, sendEmail:mail=>sent.push(mail) },
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
  ContentService:{createTextOutput:text=>text},
  Utilities:{
    Charset:{UTF_8:'utf8'}, getUuid:randomUUID, base64Encode:b=>b.toString('base64'),
    computeHmacSha256Signature:(text,key)=>createHmac('sha256',key).update(text).digest(),
  },
  PropertiesService:{getScriptProperties:()=>({
    getProperty:key=>properties.get(key),setProperty:(key,value)=>properties.set(key,value),
    getProperties:()=>Object.fromEntries(properties),deleteProperty:key=>properties.delete(key),
  })},
})
const template = readFileSync(new URL('../../deploy/SuggestionMail.gs',import.meta.url),'utf8')
vm.runInContext(template.replace('YOUR_EMAIL_ADDRESS','fixed@example.test'), context)
context.setup()
const key = randomUUID()
const post = (message, secret=properties.get('BOARDGAME_MAIL_SECRET')) => {
  const signature = createHmac('sha256',secret).update(message).digest('base64')
  return context.doPost({postData:{contents:JSON.stringify({message, signature, to:'ignored@example.test'})}})
}
const now = Math.floor(Date.now()/1000)
const msg = '51|BUG|' + key + '|'
assert.equal(post(msg+now,'unknown'),'denied')
assert.equal(post(msg+(now-500)),'denied')
assert.equal(post(msg+now),'sent:'+key)
assert.equal(post(msg+(now+1)),'sent:'+key)
assert.equal(sent.length,1)
assert.equal(sent[0].to,'fixed@example.test')
assert.ok(sent[0].subject.includes('오류 제보'))
assert.ok(sent[0].body.endsWith('/app/suggestions?post=51'))
console.log('PASS Apps Script signature, expiry, duplicate suppression, fixed recipient and link')
