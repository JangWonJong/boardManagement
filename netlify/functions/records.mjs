import { createHash, timingSafeEqual } from 'node:crypto'
import pg from 'pg'

const { Pool } = pg
let pool

const json = (body, status = 200) => Response.json(body, {
  status,
  headers: { 'Cache-Control': 'no-store' },
})

const digest = value => createHash('sha256').update(value).digest()
const validId = value => Number.isSafeInteger(value) && value > 0
const validWage = value => typeof value === 'number' && Number.isFinite(value) && value > 0
const validTime = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function validRecords(data) {
  if (!Array.isArray(data?.staff) || !Array.isArray(data?.shifts)) return false
  if (!data.staff.every(person =>
    validId(person?.id) && typeof person.name === 'string' &&
    person.name.trim().length > 0 && person.name.length <= 30 && validWage(person.wage)
  )) return false

  const staffIds = new Set(data.staff.map(person => person.id))
  return staffIds.size === data.staff.length && data.shifts.every(shift =>
    validId(shift?.id) && staffIds.has(shift.staffId) && validDate(shift.date) &&
    validTime(shift.start) && validTime(shift.end) &&
    Number.isSafeInteger(shift.breakMinutes) && shift.breakMinutes >= 0 &&
    (shift.wage == null || validWage(shift.wage))
  ) && new Set(data.shifts.map(shift => shift.id)).size === data.shifts.length
}

export default async function handler(request) {
  const token = process.env.BOARDGAME_ACCESS_TOKEN
  const connectionString = process.env.BOARDGAME_DATABASE_URL || process.env.NETLIFY_DB_URL
  if (!token || token.length < 32 || !connectionString) {
    return json({ error: 'Server storage is not configured.' }, 503)
  }

  const authorization = request.headers.get('Authorization') ?? ''
  if (!timingSafeEqual(digest(authorization), digest('Bearer ' + token))) {
    return json({ error: 'Unauthorized.' }, 401)
  }
  if (!['GET', 'PUT'].includes(request.method)) {
    return new Response(null, { status: 405, headers: { Allow: 'GET, PUT' } })
  }

  try {
    pool ??= new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000 })
    if (request.method === 'GET') {
      const { rows: [row] } = await pool.query(
        'SELECT records, revision FROM boardgame_state WHERE id = 1',
      )
      if (!row) return json({ error: 'Server storage is not initialized.' }, 503)
      return json({ ...row.records, revision: row.revision })
    }

    if (!request.headers.get('Content-Type')?.startsWith('application/json')) {
      return json({ error: 'Expected application/json.' }, 415)
    }
    const raw = await request.text()
    if (Buffer.byteLength(raw) > 1_000_000) return json({ error: 'Payload too large.' }, 413)

    let data
    try {
      data = JSON.parse(raw)
    } catch {
      return json({ error: 'Invalid JSON.' }, 400)
    }
    if (!Number.isSafeInteger(data?.revision) || data.revision < 0 || !validRecords(data)) {
      return json({ error: 'Invalid records or revision.' }, 400)
    }

    const { staff, shifts, revision } = data
    const { rows: [row] } = await pool.query(
      'UPDATE boardgame_state SET records = $1, revision = revision + 1 WHERE id = 1 AND revision = $2 RETURNING revision',
      [JSON.stringify({ staff, shifts }), revision],
    )
    if (!row) return json({ error: 'Records changed. Reload before saving.' }, 409)
    return json(row)
  } catch (error) {
    console.error('Boardgame storage operation failed', error.code ?? error.name)
    return json({ error: 'Storage temporarily unavailable.' }, 503)
  }
}

export const config = { path: '/api/records' }
