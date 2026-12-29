// Run from the repository root after Maven package. Uses only an isolated schema.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID, createHmac, generateKeyPairSync, randomBytes } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { createServer } from 'node:http'
import pg from 'pg'
import gateway from '../../netlify/functions/store-api.mjs'

const hosted = process.argv.includes('--hosted')
const localFetch = globalThis.fetch
if (hosted) {
  Object.assign(process.env, {
    BOARDGAME_API_ORIGIN: 'https://api.test',
    BOARDGAME_PUBLIC_ORIGIN: 'https://store.test',
    BOARDGAME_GATEWAY_SECRET: randomUUID(),
    BOARDGAME_DB_USER: 'boardgame',
    BOARDGAME_DB_PASSWORD: 'boardgame_local',
  })
  // Exercise the deployed handler, substituting only the transport to the temporary server.
  globalThis.fetch = (target, options) => {
    assert.ok(target.startsWith('https://api.test/api/v1/'))
    return localFetch(target.replace('https://api.test/api/v1',url),options)
  }
}
async function send(target, options) {
  if (!hosted) return localFetch(target, options)
  const request = new Request(target.replace(url, 'https://store.test/api/v1'), options)
  request.headers.set('origin', 'https://store.test')
  return gateway(request)
}
// Always override inherited credentials. The test only talks to this loopback server.
const devPassword = randomUUID()
const keyPair = () => generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'})
process.env.BOARDGAME_VAPID_PRIVATE_KEY = keyPair().d
const pushRequests = []
const pushServer = createServer(async (req,res)=>{
  const chunks=[]
  for await (const chunk of req) chunks.push(chunk)
  pushRequests.push({path:req.url,headers:req.headers,body:Buffer.concat(chunks)})
  res.writeHead(req.url.endsWith('expired')?410:201).end()
})
pushServer.listen(0,'127.0.0.1')
await once(pushServer,'listening')
function device(name){
  const {x,y}=keyPair()
  return {endpoint:'http://127.0.0.1:'+pushServer.address().port+'/push/'+name,
    p256dh:Buffer.concat([Buffer.from([4]),Buffer.from(x,'base64url'),Buffer.from(y,'base64url')]).toString('base64url'),
    auth:randomBytes(16).toString('base64url')}
}
async function expectPush(name,n){
  const received=()=>pushRequests.filter(r=>r.path==='/push/'+name)
  for(let i=0;i<60 && received().length<n;i++) await wait(100)
  assert.equal(received().length,n,logs.split('\n').filter(l=>l.includes('WorkPush')).slice(-3).join('\n'))
  const {headers,body}=received().at(-1)
  assert.match(headers.authorization,/^vapid t=.+, k=.+/)
  assert.equal(headers['content-encoding'],'aes128gcm')
  assert.ok(body.length>100 && !body.includes('PENDING') && !body.includes('APPROVED'))
}
const mailRequests = []
const mailServer = createServer(async (req,res) => {
  let text = ''
  for await (const chunk of req) text += chunk
  const message = JSON.parse(text)
  const key = message.message.split('|')[2]
  const first = !mailRequests.some(item => item.key === key)
  mailRequests.push({message, path:req.url, key})
  const status = message.message.includes('|BUG|') ? 401 : first ? 503 : 200
  res.writeHead(status,{'Content-Type':'application/json'})
  res.end(status===200?'sent:'+key:'error')
})
mailServer.listen(0,'127.0.0.1')
await once(mailServer, 'listening')
Object.assign(process.env, {
  BOARDGAME_DEVELOPER_ID:'test-developer',BOARDGAME_DEVELOPER_PASSWORD:devPassword,
  BOARDGAME_MAIL_SECRET:'test-only',BOARDGAME_MAIL_URL:''
})
const schema = 'api_test_' + randomUUID().replaceAll('-', '')
const db = new pg.Client('postgresql://boardgame:boardgame_local@127.0.0.1:54329/boardgame')
const jar = process.env.TEST_JAR || 'backend/target/cafe-manager-0.1.0-SNAPSHOT.jar'
let server, url, logs = ''
async function start() {
  logs = ''
  server = spawn('java', ['-jar', jar, ...(hosted ? ['--spring.profiles.active=hosted'] : []),
    '--boardgame.push.test-port='+pushServer.address().port,
    '--boardgame.mail.test-port='+mailServer.address().port, '--server.port=0', '--server.address=127.0.0.1',
    '--spring.datasource.url=jdbc:postgresql://127.0.0.1:54329/boardgame?currentSchema=' + schema,
    '--spring.flyway.schemas=' + schema, '--spring.flyway.default-schema=' + schema])
  server.stdout.on('data', chunk => logs += chunk)
  server.stderr.on('data', chunk => logs += chunk)
  for (let i=0; i<150 && server.exitCode === null; i++) {
    const port = logs.match(/Tomcat started on port (\d+)/)
    if (port) {
      url = 'http://127.0.0.1:' + port[1] + '/api/v1'
      return
    }
    await wait(300)
  }
  throw Error(logs.slice(-2500))
}
async function stop() {
  if (server && server.exitCode === null && !server.signalCode) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
}
async function login(username,password='isolated-test-only',expected=204) {
  let cookie = '', csrf = ''
  async function call(path, status=200, data, method=data === undefined ? 'GET' : 'POST') {
    const form = data instanceof URLSearchParams
    const res = await send(url+path, {method, headers: {
      Cookie:cookie, 'X-CSRF-TOKEN':csrf, 'Content-Type':form?'application/x-www-form-urlencoded':'application/json'
    }, body:form?data:JSON.stringify(data)})
    const set = res.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0]
    const body = await res.text()
    if (status === null) return res.status
    assert.equal(res.status,status,method+' '+path+' '+res.status+' '+body.slice(0,350))
    return body && JSON.parse(body)
  }
  csrf = (await call('/session')).csrf
  await call('/login',expected,new URLSearchParams({username,password}))
  csrf = (await call('/session')).csrf
  return call
}
await db.connect()
let created = false
try {
  await db.query('CREATE SCHEMA '+schema)
  created = true
  await db.query('SET search_path TO '+schema)
  await start()
  if (hosted) {
    assert.equal((await localFetch(url+'/session')).status,403)
    assert.equal((await gateway(new Request('https://preview.test/api/v1/session'))).status,503)
    const cookie = (await send(url+'/session')).headers.get('set-cookie')
    assert.match(cookie,/__Host-cafe=.*Secure.*HttpOnly.*SameSite=Strict/i)
  }
  assert.equal((await db.query("SELECT count(*) FROM flyway_schema_history WHERE version='4' AND success")).rows[0].count,'1')
  await db.query("INSERT INTO employees(name,wage) VALUES ('A',12000),('B',15000)")
  await db.query("INSERT INTO accounts(username,password_hash,role,employee_id) VALUES ('a',$1,'EMPLOYEE',1),('b',$1,'EMPLOYEE',2),('boss',$1,'OWNER',NULL)",
    ['$2a$12$0rrLHHO.CWFOKDG0bq6mCuKcV5ZvcuF4pBAF9ODybtX6fdm5X2kWO'])
  let owner = await login('boss'), emp = await login('a')
  const other = await login('b'), secondOwner = await login('boss')
  {
    const board = '/suggestions'
    const post = {category:'IDEA',title:'  달력  ',body:'주말 강조'}
    assert.equal((await send(url+board)).status,401)
    await emp(board,400,{...post,title:'  '})
    await emp(board,400,{...post,body:'x'.repeat(1501)})
    await emp(board,400,{...post,category:'OTHER'})
    const suggestion = await emp(board,201,post)
    await owner(board,201,{...post,category:'BUG'})
    assert.equal((await owner(board)).length,2)
    assert.equal((await owner(board))[0].author,'사장님')
    assert.deepEqual(await other(board),[])
    assert.deepEqual((await emp(board)).map(p=>p.title),['달력'])
    const statusPath = board+'/'+suggestion+'/status'
    const change = {previous:'OPEN',status:'REVIEWING'}
    await emp(statusPath,403,change)
    await owner(statusPath,204,change)
    await secondOwner(statusPath,409,change)
    assert.equal((await emp(board))[0].status,'REVIEWING')
    await owner(statusPath,204,{previous:'REVIEWING',status:'DONE'})
    const developer = await login('test-developer',devPassword)
    await developer('/push/subscribe',403,device('dev'))
    const health='/developer/health'
    await emp(health,403)
    await owner(health,403)
    await developer('/activity?month=2025-01',403)
    await developer('/staff/1/reset-password',403,{name:'A'})
    assert.equal((await developer(health)).failures,0)
    // Fail one read in this disposable test schema only.
    await db.query('ALTER VIEW store_activity RENAME TO unavailable_activity')
    try {
      await owner('/activity?month=2025-01&private=omit-this',500)
    } finally {
      await db.query('ALTER VIEW unavailable_activity RENAME TO store_activity')
    }
    const stats=await developer(health)
    assert.equal(stats.failures,1)
    assert.equal(stats.recent[0].area,'activity')
    assert.ok(!JSON.stringify(stats).includes('omit-this'))
    console.log('PASS developer-only 5xx monitoring and redaction')
    assert.equal((await developer('/session')).role,'DEVELOPER')
    for (const path of ['/staff','/shifts','/payroll?month=2025-01','/me/payroll?month=2025-01','/staff-history']) {
      await developer(path,403)
    }
    await developer(board,403,post)
    await developer('/owner/password',403,{})
    await owner('/developer/mail',403)
    await emp('/developer/mail',403)
    await owner('/developer/password',403,{})
    await emp('/developer/password',403,{})
    await db.query("UPDATE accounts SET login_name='private-employee' WHERE username='a'")
    const devPosts=await developer(board)
    assert.equal(devPosts.length,2)
    assert.ok(!JSON.stringify(devPosts).includes('private-employee'))
    assert.equal((await owner(board))[1].author,'private-employee')
    await db.query("UPDATE accounts SET login_name=NULL WHERE username='a'")
    await developer(statusPath,204,{previous:'DONE',status:'REVIEWING'})
    assert.equal((await emp(board))[0].status,'REVIEWING')
    const changedPassword = randomUUID()
    await developer('/developer/password',204,{currentPassword:devPassword,newPassword:changedPassword})
    await login('test-developer',devPassword,401)
    await login('test-developer',changedPassword)
    for (let i=0;i<120 && (await developer('/developer/mail')).pending;i++) await wait(100)
    assert.deepEqual(await developer('/developer/mail'),{configured:true,pending:0,failed:1,sent:1})
    assert.equal(mailRequests.length,3)
    assert.match(logs, /Mail response HTTP 401 \(unexpected\)/)
    assert.match(logs, /Mail response HTTP 503 \(unexpected\)/)
    for (const {message} of mailRequests) assert.ok(!logs.includes(message.signature))
    const ideas = mailRequests.filter(r=>r.message.message.includes('|IDEA|'))
    assert.equal(ideas.length,2)
    assert.equal(ideas[0].key,ideas[1].key)
    assert.ok(ideas[0].message.message.startsWith(suggestion+'|IDEA|'))
    for(const request of mailRequests){
      assert.equal(request.message.signature,createHmac('sha256','test-only').update(request.message.message).digest('base64'))
      assert.equal(request.path,'/exec')
      assert.deepEqual(Object.keys(request.message).sort(),['message','signature'])
      assert.ok(!JSON.stringify(request.message).includes('달력'))
      assert.ok(!JSON.stringify(request.message).includes('주말 강조'))
    }
    console.log('PASS developer isolation, anonymization, password and mail acceptance, rejection, retry')
    await db.query("UPDATE suggestions SET created_at=CASE WHEN id=$1 THEN timestamptz '2026-12-25 08:59:59+09' ELSE timestamptz '2026-12-25 09:00:00+09' END",[suggestion])
    assert.deepEqual((await db.query('SELECT report_day::text,post_count::int FROM suggestion_daily_counts ORDER BY 1')).rows,
      [{report_day:'2026-12-25',post_count:1},{report_day:'2026-12-26',post_count:1}])
    await db.query("UPDATE suggestions SET created_at=CASE WHEN id=$1 THEN timestamptz '2026-12-21 09:00:00+09' ELSE timestamptz '2026-12-28 08:59:59+09' END",[suggestion])
    const weekly = async monday => (await db.query(`
      SELECT COALESCE(sum(post_count),0)::int AS total FROM suggestion_daily_counts
      WHERE report_day > $1::date - 7 AND report_day <= $1::date
    `,[monday])).rows[0].total
    assert.equal(await weekly('2026-12-21'),0)
    assert.equal(await weekly('2026-12-28'),2)
    assert.equal(await weekly('2027-01-04'),0)
    console.log('Suggestions: access, validation, status and weekly KST digest passed')
  }
  const plan = {staffId:1,date:'2025-01-31',start:'17:00',end:'23:00',breakMinutes:30}
  const [shift] = await owner('/shifts',201,plan)
  const mine = '/me/work-changes', inbox = '/work-changes'
  const ask = (end,baseApprovalId=null) => ({shiftId:shift.id,requestedStart:'2025-01-31T17:00',
    requestedEnd:end,baseApprovalId,reason:'마감 시간 변경'})
  const approve = id => inbox+'/'+id+'/approve'
  const reject = id => inbox+'/'+id+'/reject'
  async function payroll(minutes,pay,approvalId=null) {
    const row = await emp('/me/payroll?month=2025-01')
    const all = await owner('/payroll?month=2025-01')
    assert.deepEqual(row,all.find(r=>r.person.id===1))
    assert.deepEqual([row.minutes,row.pay,row.entries.length,row.entries[0].approvalId],[minutes,pay,1,approvalId])
    assert.equal((await owner('/shifts'))[0].end,'23:00')
    console.log('Both payrolls:',minutes,pay,'approval',approvalId)
  }
  await payroll(330,66000)
  const [upcoming] = await owner('/shifts',201,{...plan,date:'2099-01-31'})
  const advance = {shiftId:upcoming.id, requestedStart:'2099-01-31T15:00',
    requestedEnd:'2099-01-31T23:00', reason:'추가 근무'}
  const pending = await emp(mine,201,advance)
  assert.deepEqual([pending.status,pending.deltaMinutes,pending.deltaPay],['PENDING',120,24000])
  await emp(mine,409,advance)
  const blocked = await owner(approve(pending.id),409,{})
  assert.match(blocked.detail,/퇴근/)
  assert.equal((await owner(inbox+'?status=PENDING'))[0].id,pending.id)
  const unapproved = await emp('/me/payroll?month=2099-01')
  assert.deepEqual([unapproved.minutes,unapproved.pay],[330,66000])
  await emp(mine+'/'+pending.id+'/cancel',200,{})
  const earlyExit = await emp(mine,201,{...advance,requestedStart:'2099-01-31T17:00',requestedEnd:'2099-01-31T21:00'})
  assert.equal((await owner(reject(earlyExit.id),200,{note:'일정 유지'})).status,'REJECTED')
  const overnight = await emp(mine,201,{...advance,requestedEnd:'2099-02-01T00:30'})
  await owner(approve(overnight.id),409,{})
  await emp(mine+'/'+overnight.id+'/cancel',200,{})
  console.log('PASS advance requests, approval time guard, payroll, cancellation and rejection')
  const extend = ask('2025-01-31T23:30')
  await other(mine,403,extend)
  await emp(inbox,403)
  await owner(mine,403,extend)
  await emp(mine,400,ask('2025-01-31T23:00'))
  await emp(mine,400,ask('2025-01-31T17:15'))
  await emp(mine,400,ask('2025-01-31T23:30:01'))
  const phones = [device('owner'),device('employee'),device('other'),device('expired')]
  const initialSettings=await owner('/push/settings',200,undefined,'POST')
  assert.ok(initialSettings.publicKey && !initialSettings.enabled)
  const actors = [owner,emp,other,owner]
  for (const [i,phone] of phones.entries()) await actors[i]('/push/subscribe',204,phone)
  await emp('/push/subscribe',400,{...phones[1],endpoint:'http://localhost:8080/admin'})
  await emp('/push/subscribe',409,phones[0])
  await emp('/push/unsubscribe',204,{endpoint:phones[0].endpoint})
  const settings=await owner('/push/settings',200,{endpoint:phones[0].endpoint})
  assert.ok(settings.enabled && settings.publicKey.length===87)
  assert.equal((await other('/push/settings',200,{endpoint:phones[0].endpoint})).enabled,false)
  const first = await emp(mine,201,extend)
  await expectPush('owner',1)
  await expectPush('expired',1)
  assert.deepEqual([first.kind,first.deltaMinutes,first.deltaPay],['EXTEND',30,6000])
  await emp(mine,409,extend)
  await emp(approve(first.id),403,{})
  await other(mine+'/'+first.id+'/cancel',403,{})
  assert.equal((await other(mine)).length,0)
  assert.equal((await owner(inbox+'?status=PENDING')).length,1)
  await owner('/shifts/'+shift.id,409,{...plan,end:'22:00'},'PUT')
  await owner('/shifts/'+shift.id,409,undefined,'DELETE')
  await payroll(330,66000)
  const race = await Promise.all([owner,secondOwner].map(call=>call(approve(first.id),null,{})))
  assert.deepEqual(race.sort(),[200,409])
  await expectPush('employee',1)
  console.log('Concurrent approvals:',race)
  await payroll(360,72000,first.id)
  const activity='/activity?month=2025-01&staffId=1'
  await emp(activity,403)
  const approvedEvent=(await owner(activity)).items.find(r=>r.kind==='EXTEND')
  assert.deepEqual([approvedEvent.before.amount,approvedEvent.after.amount],[66000,72000])
  await emp(mine,409,ask('2025-01-31T22:30'))
  const shorten = ask('2025-01-31T22:30',first.id)
  const rejected = await emp(mine,201,shorten)
  await expectPush('owner',2)
  await owner(reject(rejected.id),400,{note:' '})
  assert.equal((await owner(reject(rejected.id),200,{note:'재확인'})).status,'REJECTED')
  await expectPush('employee',2)
  assert.equal(pushRequests.length,5)
  for (const [i,phone] of phones.entries()) if (i!==3) await actors[i]('/push/unsubscribe',204,{endpoint:phone.endpoint})
  assert.equal((await db.query('SELECT count(*) FROM work_push_devices')).rows[0].count,'0')
  console.log('PASS encrypted work pushes, account isolation, duplicate decisions, rejection, expired device and opt-out')
  await payroll(360,72000,first.id)
  const second = await emp(mine,201,shorten)
  assert.equal(second.kind,'SHORTEN')
  await owner(approve(second.id),200,{})
  await payroll(300,60000,second.id)
  await owner('/shifts',201,{...plan,date:'2025-02-01',start:'01:00',end:'04:00'})
  const overlap = await emp(mine,201,ask('2025-02-01T01:10',second.id))
  await owner(approve(overlap.id),409,{})
  await emp(mine+'/'+overlap.id+'/cancel',200,{})
  await payroll(300,60000,second.id)
  const night = await emp(mine,201,ask('2025-02-01T00:30',second.id))
  await owner(approve(night.id),200,{})
  await owner('/shifts',409,{...plan,date:'2025-02-01',start:'00:00',end:'01:00'})
  await payroll(420,84000,night.id)
  await stop()
  process.env.BOARDGAME_DEVELOPER_ID='bad-config-test'
  process.env.BOARDGAME_DEVELOPER_PASSWORD='too-short'
  await start()
  await login('bad-config-test','too-short',401)
  assert.match(logs, /Developer provisioning skipped/)
  emp=await login('a')
  owner=await login('boss')
  await payroll(420,84000,night.id)
  console.log('PASS including restart')
  const schedule={date:'2025-02-01',start:'17:00',end:'23:00',breakMinutes:30,repeat:true}
  const hire={name:'테스트',wage:12000,schedule}
  await owner('/staff',400,{...hire,schedule:{...schedule,breakMinutes:360}})
  const person=await owner('/staff',201,hire)
  await owner('/staff',409,hire)
  await owner('/staff',409,{...hire,name:'boss'})
  assert.equal((await owner('/staff')).length,3)
  const worker=await login(hire.name,'0000')
  const old=await login(hire.name,'0000')
  assert.equal((await worker('/session')).initialPassword,true)
  await worker('/staff',403)
  const feb=await worker('/me/payroll?month=2025-02')
  assert.deepEqual([feb.entries.length,feb.pay],[4,264000])
  const change={currentPassword:'0000',newPassword:randomUUID()}
  await worker('/me/password',400,{...change,currentPassword:'incorrect'})
  await worker('/me/password',204,change)
  assert.equal((await worker('/session')).initialPassword,false)
  await old('/me/payroll?month=2025-02',401)
  await login(hire.name,'0000',401)
  await owner('/staff/'+person.id,200,{name:'이름변경',wage:13500,wageFrom:'2025-03-01'},'PUT')
  await login(hire.name,change.newPassword,401)
  const renamed=await login('이름변경',change.newPassword)
  assert.equal((await renamed('/me/payroll?month=2025-02')).pay,264000)
  await owner('/staff/'+person.id,409,undefined,'DELETE')
  const batch = '/shifts/batch'
  const one = {...plan,staffId:person.id,date:'2025-03-01',start:'20:00',end:'02:00'}
  const two = {...one,date:'2025-03-02',start:'01:30',end:'05:00'}
  await renamed(batch,403,{rows:[one]})
  await owner(batch,409,{rows:[one,two]})
  await owner(batch,409,{rows:[one,{...one,date:'2025-02-01'}]})
  await owner(batch,400,{rows:[one,{...two,breakMinutes:-1}]})
  await owner(batch,409,{rows:[one,{...two,staffId:999999}]})
  assert.equal((await renamed('/me/payroll?month=2025-03')).entries.length,0)
  const saved=await owner(batch,201,{rows:[one,{...two,start:'02:00'},{...one,staffId:2}]})
  assert.equal(saved.length,3)
  assert.equal((await renamed('/me/payroll?month=2025-03')).pay,108000)
  const hireDays=await owner('/staff',201,{name:'선택근무',wage:12000,schedule:{...schedule,repeat:false,dates:['2025-04-01','2025-04-11']}})
  assert.equal((await owner('/shifts')).filter(r=>r.staffId===hireDays.id).length,2)
  console.log('PASS batch validation, rollback, multi-staff, overnight and payroll')
  const patterns='/patterns/'+person.id
  const sat={weekday:6,start:'20:00',end:'03:00',breakMinutes:30}
  await renamed('/patterns',403)
  await owner(patterns,204,{days:[sat]},'PUT')
  await owner(patterns,409,{days:[sat,{...sat,weekday:0,start:'02:00'}]},'PUT')
  assert.deepEqual(await owner('/patterns'),[{staffId:person.id,...sat}])
  await owner(patterns,204,{days:[]},'PUT')
  assert.equal((await owner('/patterns')).length,0)
  const selection='/shifts/selection'
  const picked=saved.filter(s=>s.date==='2025-03-01')
  const edit={rows:picked,action:'UPDATE',start:'19:00',end:'03:00',breakMinutes:30}
  await renamed(selection,403,edit)
  await owner(selection,409,edit)
  await owner(selection,204,{...edit,end:'01:00'})
  await owner(selection,409,{rows:picked,action:'DELETE'})
  const changed=(await owner('/shifts')).filter(s=>picked.some(p=>p.id===s.id))
  assert.equal(changed.length,2)
  assert(changed.every(s=>s.start==='19:00' && s.end==='01:00'))
  const guarded=(await owner('/shifts')).find(s=>s.id===shift.id)
  await owner(selection,409,{rows:[...changed,guarded],action:'DELETE'})
  await owner(selection,409,{...edit,rows:[...changed,guarded]})
  await owner(selection,204,{rows:changed,action:'DELETE'})
  assert.equal((await renamed('/me/payroll?month=2025-03')).pay,33750)
  console.log('PASS patterns, protected rows, batch update and delete')
  const midnight = {...plan,staffId:2,date:'2025-12-31',start:'18:00',end:'00:00',breakMinutes:0}
  const nextDay = {...midnight,date:'2026-01-01'}
  await owner('/shifts',201,midnight)
  await owner('/shifts',201,{...nextDay,start:'00:00',end:'02:00'})
  await owner('/shifts',201,nextDay)
  await owner('/shifts',409,{...nextDay,start:'01:59',end:'03:00'})
  await owner(batch,201,{rows:[{...nextDay,date:'2026-01-02'},{...nextDay,date:'2026-01-03',start:'00:00',end:'06:00'}]})
  const atZero = {...nextDay,start:'00:00',end:'05:00'}
  await owner(batch,201,{rows:[{...atZero,date:'2026-01-04'},{...atZero,date:'2026-01-05'}]})
  await owner(batch,201,{rows:[{...atZero,date:'2026-01-06'}]})
  await owner('/patterns/2',204,{days:[{...sat,end:'00:00'},{...sat,weekday:0,start:'00:00',end:'03:00'}]},'PUT')
  // Half-open intervals per employee, including shifts that cross midnight.
  const early = {...atZero,date:'2026-12-23'}
  const daytime = {...early,date:'2026-12-24',start:'10:00',end:'15:00'}
  await owner(batch,201,{rows:[early]})
  await owner(batch,201,{rows:[daytime]})
  await owner(batch,201,{rows:[{...daytime,start:'15:00',end:'18:00'}]})
  await owner(batch,409,{rows:[{...daytime,start:'14:59',end:'15:00'}]})
  await owner(batch,409,{rows:[{...daytime,start:'09:00',end:'19:00'}]})
  await owner(batch,201,{rows:[{...daytime,staffId:1}]})
  await owner(batch,201,{rows:[{...daytime,start:'22:00',end:'02:00'}]})
  await owner(batch,409,{rows:[{...daytime,date:'2026-12-25',start:'01:59',end:'05:00'}]})
  await owner(batch,201,{rows:[{...daytime,date:'2026-12-25',start:'02:00',end:'05:00'}]})
  console.log('PASS Dec 23 midnight, Dec 24 daytime, adjacent and overlapping intervals')
  console.log('PASS midnight boundaries in single shifts, batches and weekly patterns')
  const presets='/shift-presets'
  const defaults=await owner(presets)
  assert.deepEqual(defaults.map(p=>p.dayMask),[42,62,65,null,null])
  const nightPreset={name:'심야',start:'22:00',end:'02:00',breakMinutes:30}
  await emp(presets,403)
  await emp(presets,403,nightPreset)
  await owner(presets,400,{...nightPreset,breakMinutes:240})
  await owner(presets,400,{...nightPreset,dayMask:1})
  await owner(presets,400,{name:'빈 요일',dayMask:0})
  const savedNight=await owner(presets,201,nightPreset)
  await owner(presets,409,nightPreset)
  const savedDays=await owner(presets,201,{name:'화목토',dayMask:84})
  await owner(presets+'/'+savedDays.id,200,{name:'화목',dayMask:20},'PUT')
  assert.equal((await owner(presets)).find(p=>p.id===savedDays.id).dayMask,20)
  for (const p of [savedDays,savedNight]) await owner(presets+'/'+p.id,204,undefined,'DELETE')
  assert.deepEqual(await owner(presets),defaults)
  console.log('PASS shift presets, permissions, validation, overnight, edit and delete')
  await emp('/grades',403)
  await emp('/grades',403,{name:'매니저',wage:12000})
  await owner('/grades',400,{name:' ',wage:0})
  const grade=await owner('/grades',201,{name:'매니저',wage:12000})
  await owner('/grades',409,{name:' 매니저 ',wage:13000})
  await owner('/staff',404,{name:'잘못된직급',gradeId:grade.id+100,wage:12300})
  const graded=await owner('/staff',201,{name:'직급확인',gradeId:grade.id})
  assert.equal(graded.wage,12000)
  const hour={staffId:graded.id,date:'2027-02-01',start:'10:00',end:'11:00',breakMinutes:0}
  await owner('/shifts',201,hour)
  await owner('/grades/'+grade.id,200,{name:'점장',wage:14000},'PUT')
  assert.equal((await owner('/grades'))[0].wage,14000)
  assert.deepEqual((await owner('/staff')).find(p=>p.id===graded.id),graded)
  const override=await owner('/staff/'+graded.id,200,{name:graded.name,gradeId:grade.id,wage:15000,wageFrom:'2027-02-02'},'PUT')
  assert.equal(override.gradeId,grade.id)
  await owner('/shifts',201,{...hour,date:'2027-02-02'})
  const gradedPay=(await owner('/payroll?month=2027-02')).find(r=>r.person.id===graded.id)
  assert.equal(gradedPay.pay,27000)
  assert.deepEqual(gradedPay.entries.map(s=>s.wage).sort(),[12000,15000])
  console.log('PASS owner-only grade defaults, override, shift snapshots and payroll')
  const hr=await owner('/staff',201,{name:'근속확인',wage:11000,hiredOn:'2025-01-01'})
  const hpath='/staff/'+hr.id
  const state=(status,effectiveOn,code=204)=>owner(hpath+'/employment',code,{status,effectiveOn})
  const rate=(wage,wageFrom,code=200)=>owner(hpath,code,{name:hr.name,wage,wageFrom},'PUT')
  const hourRow=date=>({...hour,staffId:hr.id,date})
  const hpay=async()=> (await owner('/payroll?month=2025-01')).find(r=>r.person.id===hr.id)
  await owner('/shifts',409,hourRow('2024-12-31'))
  await owner(batch,201,{rows:['2025-01-01','2025-01-15','2025-01-31'].map(hourRow)})
  const hrUser=await login(hr.name,'0000')
  await hrUser('/staff-history',403)
  await hrUser(hpath+'/employment',403,{status:'LEFT',effectiveOn:'2025-02-01'})
  await rate(14000,'2025-01-31')
  await rate(12000,'2025-01-15')
  assert.equal((await hpay()).pay,37000)
  await rate(13000,'2025-01-15')
  assert.equal((await hpay()).pay,38000)
  const future=await rate(17000,'2099-01-01')
  assert.equal(future.wage,14000)
  await state('LEFT','2025-01-31',409)
  await state('LEAVE','2025-02-01')
  await hrUser('/me/payroll?month=2025-01',401)
  await login(hr.name,'0000',401)
  await state('ACTIVE','2025-02-10')
  await state('LEFT','2025-03-01')
  await login(hr.name,'0000',401)
  await owner(batch,409,{rows:[hourRow('2025-02-10'),hourRow('2025-03-01')]})
  await state('ACTIVE','2025-04-01')
  await owner('/shifts',409,hourRow('2025-02-07'))
  await owner('/shifts',201,hourRow('2025-04-01'))
  const rehired=await login(hr.name,'0000')
  assert.equal((await rehired('/me/payroll?month=2025-01')).pay,38000)
  assert.equal((await owner('/staff-history')).filter(h=>h.staffId===hr.id).length,8)
  const req=await rehired(mine,201,{shiftId:(await hpay()).entries[0].id,requestedStart:'2025-01-01T10:00',
    requestedEnd:'2025-01-01T12:00',baseApprovalId:null,reason:'추가 근무'})
  await rate(12000,'2025-01-01',409)
  assert.equal((await hpay()).pay,38000)
  await owner(approve(req.id),200,{})
  await rate(12000,'2025-01-01')
  assert.equal((await hpay()).pay,51000)
  console.log('PASS employment periods, session revocation, dated raises, pending and approved hours')
  const single=await owner('/staff',201,{name:'삭제확인',wage:12000})
  await owner('/staff/'+single.id,204,undefined,'DELETE')
  await login('삭제확인','0000',401)
  console.log('PASS staff signup, duplicate rollback, schedule, payroll, rename and password change')

  const reviewPath='/payroll/review?month=2025-01'
  const closePath='/payroll/close?month=2025-01'
  const reopenPath='/payroll/reopen?month=2025-01'
  const statement='/me/statement?month=2025-01'
  const holidayPath='/payroll/weekly-holidays?month=2025-01'
  const draft=(await owner(reviewPath)).rows
  await owner(closePath,409,{revision:0,rows:draft})
  const holidayRows=(row)=>({
    staffId:row.person.id,entries:row.entries,previousId:row.holiday?.id??0,
    weeks:['05','12','19','26'].map((d,i)=>({
      holiday:'2025-01-'+d,weekStart:['2024-12-30','2025-01-06','2025-01-13','2025-01-20'][i],
      contractMinutes:[3600,3599,5400,900][i],ordinaryDays:i===3?5:20,periodDays:i===3?7:28,
      wage:12000,attendance:row.person.id===hr.id?['NO_WEEK','ATTENDED','ABSENT','ATTENDED'][i]:'NO_WEEK'
    }))
  })
  const check=holidayRows(draft.find(r=>r.person.id===hr.id))
  await rehired(holidayPath,403,check)
  await owner(holidayPath,400,{...check,weeks:check.weeks.map(w=>({...w,ordinaryDays:0}))})
  await owner(holidayPath,400,{...check,weeks:check.weeks.map(w=>check.weeks[0])})
  for(const row of draft.filter(r=>r.entries.length)){
    const body=holidayRows(row)
    if(row.person.id===hr.id){
      body.weeks[0].attendance='ATTENDED'
      body.weeks[2].attendance='PENDING'
      await owner(holidayPath,204,body)
      const temp=await owner(reviewPath)
      const test=temp.rows.find(r=>r.person.id===hr.id)
      assert.deepEqual(test.holiday.weeks.map(w=>w.amount),[36000,0,0,36000])
      await owner(closePath,409,{revision:0,rows:temp.rows})
      await owner(holidayPath,409,check)
      await owner(holidayPath,204,holidayRows(test))
    }else await owner(holidayPath,204,body)
  }
  const monthData=await owner(reviewPath)
  const holiday=monthData.rows.find(r=>r.person.id===hr.id).holiday
  assert.deepEqual(holiday.weeks.map(w=>w.result),['NO_WEEK','UNDER_15','ABSENT','ELIGIBLE'])
  console.log('PASS weekly holiday 15-hour boundary, shortened period, attendance and review guard')
  const payload={revision:0,rows:monthData.rows}
  await rehired(reviewPath,403)
  await rehired(closePath,403,payload)
  await owner('/payroll/close?month=2022-01',409,{revision:0,rows:[]})
  await owner('/payroll/close?month=2027-02',409,{revision:0,rows:[]})
  await owner(closePath,409,{revision:0,rows:[]})
  const targetShift=(await hpay()).entries[1]
  const body={shiftId:targetShift.id,requestedStart:'2025-01-15T10:00',requestedEnd:'2025-01-15T11:30',reason:'연장'}
  const pendingClose=await rehired(mine,201,body)
  assert.equal((await owner(reviewPath)).pending,1)
  await owner(closePath,409,payload)
  await owner(reject(pendingClose.id),200,{note:'시간 확인'})
  const alsoOwner=await login('boss')
  const attempts=await Promise.all([owner,alsoOwner].map(call=>call(closePath,null,payload)))
  assert.deepEqual(attempts.sort(),[204,409])
  const frozen=await owner(reviewPath)
  const revision=frozen.revisions[0].id
  assert.deepEqual(frozen.rows,monthData.rows)
  const sampleEntry=(await rehired(statement)).row.entries[0]
  const testLabel=await owner(presets,201,{name:'오픈 테스트', start:sampleEntry.start, end:sampleEntry.end, breakMinutes:sampleEntry.breakMinutes})
  const ownStatement=await rehired(statement)
  assert(ownStatement.presets.some(p=>p.name==='오픈 테스트'))
  assert(ownStatement.presets.every(p=>p.dayMask===null && ownStatement.row.entries.some(s=>s.start===p.start && s.end===p.end && s.breakMinutes===p.breakMinutes)))
  await owner(presets+'/'+testLabel.id,204,undefined,'DELETE')
  assert.equal(ownStatement.closedAt,frozen.revisions[0].closedAt)
  assert.deepEqual(ownStatement.row,monthData.rows.find(row=>row.person.id===hr.id))
  assert.equal(ownStatement.row.pay,87000)
  await owner(holidayPath,409,check)
  assert.equal((await rehired(statement+'&staffId=1')).row.person.id,hr.id)
  await rehired(mine,409,body)
  await rate(15500,'2025-01-01',409)
  assert.equal((await owner('/staff-history')).filter(h=>h.staffId===hr.id && h.wage===15500).length,0)
  await owner('/shifts',409,hourRow('2025-01-20'))
  await owner('/shifts/'+targetShift.id,409,undefined,'DELETE')
  await owner('/shifts/'+targetShift.id,409,hourRow('2025-04-09'),'PUT')
  const [outside]=await owner('/shifts',201,hourRow('2025-04-10'))
  await owner('/shifts/'+outside.id,409,hourRow('2025-01-20'),'PUT')
  await owner('/shifts/selection',409,{action:'UPDATE',rows:[targetShift],start:'10:00',end:'12:30',breakMinutes:0})
  await owner(batch,409,{rows:[hourRow('2025-04-11'),hourRow('2025-01-20')]})
  assert(!(await owner('/shifts')).some(s=>s.staffId===hr.id && s.date==='2025-04-11'))
  await owner(hpath,200,{name:'근속변경',wage:14000},'PUT')
  assert.deepEqual((await owner(reviewPath)).rows,frozen.rows)
  const payment='/payroll/payment?month=2025-01'
  const mark={revision,staffId:hr.id,paid:true,previousId:0}
  await rehired(payment,403,mark)
  await owner(payment,409,{...mark,staffId:999999})
  await owner(payment.replace('2025-01','2025-02'),409,mark)
  assert.deepEqual((await Promise.all([owner,alsoOwner].map(call=>call(payment,null,mark)))).sort(),[204,409])
  const paid=(await owner(reviewPath)).payments[0]
  assert.equal(paid.paid,true)
  await owner(reopenPath,409,{revision,reason:'지급 기록 보호'})
  const undo={...mark,previousId:paid.id,paid:false}
  await owner(payment,400,undo)
  await owner(payment,204,{...undo,reason:'기록 정정'})
  await owner(payment,409,mark)
  assert.equal((await owner(reviewPath)).payments[0].reason,'기록 정정')
  await owner(reopenPath,400,{revision,reason:'  '})
  await owner(reopenPath,204,{revision,reason:'근무시간 정정'})
  await owner(closePath,409,payload)
  await owner('/shifts/'+targetShift.id,200,{...hourRow('2025-01-15'),end:'12:00'},'PUT')
  const corrected=await owner(reviewPath)
  assert.equal(corrected.revisions[0].reopenReason,'근무시간 정정')
  assert.equal(corrected.rows.find(r=>r.person.id===hr.id).pay,64000)
  const stale=corrected.rows.find(r=>r.person.id===hr.id)
  assert.equal(stale.holiday.stale,true)
  await owner(closePath,409,{revision,rows:corrected.rows})
  await owner(holidayPath,204,holidayRows(stale))
  await owner(closePath,204,{revision,rows:(await owner(reviewPath)).rows})
  await owner(reopenPath,409,{revision,reason:'오래된 화면'})
  assert.equal((await owner(reviewPath)).revisions.length,2)
  await owner(payment,409,mark)
  assert.equal((await owner(reviewPath)).payments.length,0)
  console.log('PASS manual payment permissions, duplicate prevention, correction, closing lock and reclose')
  const audit=(await owner('/activity?month=2025-01&payroll=true&staffId='+hr.id)).items
  for (const kind of ['PAID','UNPAID','CLOSE','REOPEN','HOLIDAY','UPDATE'])
    assert.ok(audit.some(item=>item.kind===kind),kind)
  assert.ok(audit.every(item=>item.after.staffId===hr.id))
  assert.equal(audit.find(item=>item.kind==='UNPAID').after.reason,'기록 정정')
  const resetPath='/staff/'+person.id+'/reset-password'
  const identity={name:'이름변경'}
  await renamed(resetPath,403,identity)
  await owner(resetPath,409,{name:hire.name})
  const {temporaryPassword}=await owner(resetPath,200,identity)
  assert.match(temporaryPassword,/^[A-Z2-9]{12}$/)
  await renamed('/me/payroll?month=2025-02',401)
  await login(identity.name,change.newPassword,401)
  const recovered=await login(identity.name,temporaryPassword)
  assert.equal((await recovered('/session')).initialPassword,true)
  assert.equal((await recovered('/me/payroll?month=2025-02')).pay,264000)
  const monthNow=(await db.query("SELECT to_char(store_today(),'YYYY-MM') AS month")).rows[0].month
  const resetLog=await owner('/activity?month='+monthNow+'&staffId='+person.id)
  assert.equal(resetLog.items[0].kind,'RESET')
  assert.ok(!JSON.stringify(resetLog).includes(temporaryPassword))
  console.log('PASS owner-only activity, password reset, existing session revocation and unchanged payroll')
  const ownPassword='/owner/password'
  const ownerChange={currentPassword:'isolated-test-only',newPassword:'temporary-test-2026'}
  const olderSession=await login('boss')
  await rehired(ownPassword,403,ownerChange)
  await owner('/me/password',403,ownerChange)
  await owner(ownPassword,400,{...ownerChange,currentPassword:'incorrect'})
  await owner(ownPassword,400,{...ownerChange,newPassword:'short'})
  await owner(ownPassword,400,{...ownerChange,newPassword:ownerChange.currentPassword})
  await owner(ownPassword,204,ownerChange)
  await owner('/staff',200)
  await olderSession('/staff',401)
  await login('boss',ownerChange.currentPassword,401)
  const changedOwner=await login('boss',ownerChange.newPassword)
  await changedOwner('/staff',200)
  console.log('PASS owner password, session revocation, employee isolation')
  console.log('PASS closing race, immutable snapshots, protected writes, personal statements, reopen and reclose')
} catch (error) {
  console.error(logs.split('\n').filter(line=>/ERROR|Caused by:/.test(line)).slice(-6))
  throw error
} finally {
  mailServer.close()
  pushServer.close()
  await stop()
  if (created) await db.query('DROP SCHEMA '+schema+' CASCADE')
  await db.end()
}
