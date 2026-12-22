// From repository root: node backend/design/verify-work-change.mjs
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import pg from 'pg'
const db = new pg.Client('postgresql://boardgame:boardgame_local@127.0.0.1:54329/boardgame')
const query = async (sql, values) => (await db.query(sql, values)).rows
async function blocked(sql, pattern) {
  await query('SAVEPOINT negative_case')
  await assert.rejects(query(sql), pattern)
  await query('ROLLBACK TO negative_case')
}
await db.connect()
try {
  await query('BEGIN')
  const schema = 'check_work_' + Date.now()
  await query('CREATE SCHEMA ' + schema)
  await query('SET LOCAL search_path TO ' + schema)
  const migrations = new URL('../src/main/resources/db/migration/', import.meta.url)
  for (const file of (await readdir(migrations)).filter(f => /^V[1234]__/.test(f)).sort()) {
    await query(await readFile(new URL(file, migrations), 'utf8'))
  }
  await query("INSERT INTO employees(name,wage) VALUES ('A',12000),('B',12000)")
  await query("INSERT INTO accounts(username,password_hash,role,employee_id) VALUES ('a','x','EMPLOYEE',1),('b','x','EMPLOYEE',2),('owner','x','OWNER',NULL)")
  await query("INSERT INTO shifts(staff_id,work_date,start_time,end_time,break_minutes,wage) VALUES (1,'2025-01-31','17:00','23:00',30,12000),(1,'2025-02-01','01:00','04:00',0,12000)")
  async function check(minutes,pay) {
    const rows = await query("SELECT minutes,base_pay::int AS pay FROM work_settlement WHERE shift_id=1 AND work_date='2025-01-31' AND planned_end='2025-01-31 23:00'")
    assert.deepEqual(rows,[{minutes,pay}])
  }
  const request = (end,base='null',actor='a') => "SELECT request_change('"+actor+"',1,"+base+",'2025-01-31 17:00','"+end+"','마감') AS id"
  const ask = async (...args) => (await query(request(...args)))[0].id
  const decide = (id,action='APPROVED',actor='owner') => "SELECT decide_change('"+actor+"',"+id+",'"+action+"','확인')"
  await check(330,66000)
  await blocked(request('2025-01-31 23:30','null','b'),/not own shift/)
  for (const end of ['2025-01-31 23:00','2025-01-31 17:30','2025-01-31 16:00'])
    await blocked(request(end),/check constraint/)
  const first = await ask('2025-01-31 23:30')
  await blocked(request('2025-01-31 23:40'),/one_open_change/)
  await blocked("UPDATE shifts SET wage=1 WHERE id=1",/plan has/)
  await blocked(decide(first,'APPROVED','a'),/owner required/)
  await check(330,66000)
  await query(decide(first))
  await check(360,72000)
  await blocked(decide(first),/already decided/)
  await blocked(request('2025-01-31 22:30'),/stale base/)
  await query(decide(await ask('2025-01-31 22:30',first),'REJECTED'))
  await check(360,72000)
  const second = await ask('2025-01-31 22:30',first)
  await query(decide(second))
  await check(300,60000)
  const conflict = await ask('2025-02-01 01:15',second)
  await blocked(decide(conflict),/overlapping shift/)
  await query(decide(conflict,'CANCELLED','a'))
  await check(300,60000)
  await query(decide(await ask('2025-02-01 00:30',second)))
  await check(420,84000)
  console.log('PASS: base, pending, approval, rejection, cancellation, permissions, invalid time, duplicates, stale, overlap, midnight, payroll')
} finally {
  await db.query('ROLLBACK')
  await db.end()
}
