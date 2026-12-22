// Run from the repository root after Maven package. Uses only an isolated schema.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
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
const schema = 'api_test_' + randomUUID().replaceAll('-', '')
const db = new pg.Client('postgresql://boardgame:boardgame_local@127.0.0.1:54329/boardgame')
const jar = process.env.TEST_JAR || 'backend/target/cafe-manager-0.1.0-SNAPSHOT.jar'
let server, url, logs = ''
async function start() {
  logs = ''
  server = spawn('java', ['-jar', jar, ...(hosted ? ['--spring.profiles.active=hosted'] : []),
    '--server.port=0', '--server.address=127.0.0.1',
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
async function login(username) {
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
  await call('/login',204,new URLSearchParams({username,password:'isolated-test-only'}))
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
  const extend = ask('2025-01-31T23:30')
  await other(mine,403,extend)
  await emp(inbox,403)
  await owner(mine,403,extend)
  await emp(mine,400,ask('2025-01-31T23:00'))
  await emp(mine,400,ask('2025-01-31T17:15'))
  await emp(mine,400,ask('2025-01-31T23:30:01'))
  const first = await emp(mine,201,extend)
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
  console.log('Concurrent approvals:',race)
  await payroll(360,72000,first.id)
  await emp(mine,409,ask('2025-01-31T22:30'))
  const shorten = ask('2025-01-31T22:30',first.id)
  const rejected = await emp(mine,201,shorten)
  await owner(reject(rejected.id),400,{note:' '})
  assert.equal((await owner(reject(rejected.id),200,{note:'재확인'})).status,'REJECTED')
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
  await start()
  emp=await login('a')
  owner=await login('boss')
  await payroll(420,84000,night.id)
  console.log('PASS including restart')
} catch (error) {
  console.error(logs.split('\n').filter(line=>/ERROR|Caused by:/.test(line)).slice(-6))
  throw error
} finally {
  await stop()
  if (created) await db.query('DROP SCHEMA '+schema+' CASCADE')
  await db.end()
}
