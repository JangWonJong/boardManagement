import { useFeedback } from './Feedback'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Dice5 } from 'lucide-react'
import { api, dateKey, hours, isDemo, money, setCsrf, shiftPay, type PayrollRow } from './operations'
import './access.css'
import { WorkChanges } from './WorkChanges'

type Role = 'OWNER' | 'EMPLOYEE'
type Session = { role: Role | null; csrf: string; initialPassword?: boolean }
const demoKey = 'cafe.demo.role'
const base = import.meta.env.BASE_URL

async function session(): Promise<Session> {
  if (isDemo) return { role: sessionStorage.getItem(demoKey) as Role | null, csrf: '' }
  const response = await fetch('/api/v1/session', { cache: 'no-store' })
  if (!response.ok) throw new Error()
  const data: Session = await response.json()
  setCsrf(data.csrf)
  return data
}

export function AccountBar({ employee = false }) {
  const { toast } = useFeedback()
  async function logout() {
    try {
      if (isDemo) sessionStorage.removeItem(demoKey)
      else await api('/logout', 'POST')
      location.replace(base)
    } catch { toast('로그아웃에 실패했습니다. 연결을 확인해 주세요.',true) }
  }
  return <div className="account-bar">
    <strong>{employee ? '직원' : '사장님'}{isDemo && ' · 체험용'}</strong>
    {isDemo && <a href="/staff-demo/">직원 요청 승인함</a>}
    <button onClick={logout}>로그아웃</button>
  </div>
}

export function Access({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<Session>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    session().then(data => {
      if (isDemo && data.role === 'EMPLOYEE') location.replace('/staff-demo/')
      else setCurrent(data)
    }).catch(() => setError('저장 서버에 연결할 수 없습니다. 연결 후 새로고침해 주세요.'))
    const restore = (event: PageTransitionEvent) => { if (event.persisted) location.reload() }
    window.addEventListener('pageshow', restore)
    return () => window.removeEventListener('pageshow', restore)
  }, [])

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!current || busy) return
    const fields = new FormData(event.currentTarget)
    const username = String(fields.get('username')).trim()
    const password = String(fields.get('password'))
    const invalid = '아이디와 비밀번호를 확인해 주세요.'
    setBusy(true)
    setError('')
    try {
      if (isDemo) {
        // Public sample selector only. Never send demo credentials to the backend.
        if (password !== '0000' || !['kayooni', 'suzi'].includes(username)) return setError(invalid)
        sessionStorage.setItem(demoKey, username === 'kayooni' ? 'OWNER' : 'EMPLOYEE')
        location.replace(username === 'kayooni' ? base : '/staff-demo/')
      } else {
        const res = await fetch('/api/v1/login', {
          method: 'POST', headers: { 'X-CSRF-TOKEN': current.csrf },
          body: new URLSearchParams({ username, password }),
        })
        if (res.status === 401) return setError(invalid)
        if (!res.ok) throw new Error()
        location.replace(base)
      }
    } catch { setError('연결을 확인하고 새로고침해 주세요.') }
    finally { setBusy(false) }
  }

  if (current?.role === 'OWNER') return <>{children}</>
  if (current?.role === 'EMPLOYEE') return <EmployeeHome initialPassword={!!current.initialPassword} />
  return <main className="access-page"><form className="access-card" onSubmit={login}>
    <Dice5 size={38} color="#18634e" />
    <h1>보드게임 카페</h1>
    <p>{isDemo ? '사장님과 직원 화면을 체험해 보세요.' : '직원은 등록된 이름을 아이디로 사용하세요.'}</p>
    <label>아이디<input disabled={!current} name="username" autoComplete="username" required /></label>
    <label>비밀번호<input disabled={!current} name="password" type="password" autoComplete="current-password" required /></label>
    {error && <p role="alert">{error}</p>}
    <button disabled={!current || busy}>{busy ? '확인 중…' : '로그인'}</button>
    {isDemo && <aside>공개 체험용입니다. 실제 매장 정보는 입력하지 마세요.<br />요청과 승인은 같은 탭에서만 이어집니다.</aside>}
  </form></main>
}

function PasswordSettings({ initial }: { initial: boolean }) {
  const [open, setOpen] = useState(false)
  const [notice, setNotice] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    const currentPassword = String(fields.get('currentPassword'))
    const newPassword = String(fields.get('newPassword'))
    if (newPassword !== fields.get('confirmPassword')) return setMessage('새 비밀번호가 서로 다릅니다.')
    setBusy(true)
    setMessage('')
    try {
      await api('/me/password', 'POST', { currentPassword, newPassword })
      setNotice(false)
      setOpen(false)
      setMessage('비밀번호를 변경했습니다. 다른 기기에서는 다시 로그인해 주세요.')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '비밀번호를 변경하지 못했습니다.')
    } finally { setBusy(false) }
  }
  return <div className="password-settings">
    {notice && <p>초기 비밀번호를 사용 중입니다. 내 급여를 보호하려면 비밀번호를 변경해 주세요.</p>}
    <button type="button" disabled={busy} onClick={() => { setOpen(!open); setMessage('') }}>{open ? '취소' : '비밀번호 변경'}</button>
    {open && <form onSubmit={change}>
      <label>현재 비밀번호<input name="currentPassword" autoComplete="current-password" type="password" required /></label>
      <label>새 비밀번호 (8자 이상)<input name="newPassword" autoComplete="new-password" type="password" minLength={8} maxLength={72} required /></label>
      <label>새 비밀번호 확인<input name="confirmPassword" autoComplete="new-password" type="password" required /></label>
      <button disabled={busy}>{busy ? '저장 중…' : '변경 저장'}</button>
    </form>}
    {message && <p role="status">{message}</p>}
  </div>
}

function EmployeeHome({ initialPassword }: { initialPassword: boolean }) {
  const [revision, setRevision] = useState(0)
  const [month, setMonth] = useState(dateKey(new Date()).slice(0, 7))
  const [row, setRow] = useState<PayrollRow>()
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    setRow(undefined)
    setError(false)
    api<PayrollRow>('/me/payroll?month=' + month)
      .then(data => { if (active) setRow(data) })
      .catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [month, revision])
  return <main className="personal">
    <AccountBar employee />
    <PasswordSettings initial={initialPassword} />
    <WorkChanges entries={row?.entries ?? []} refresh={() => setRevision(v => v + 1)} />
    <label>조회 월 <input type="month" required value={month} onChange={e => { if (e.target.value) setMonth(e.target.value) }} /></label>
    {error && <p role="alert">근무 내역을 불러올 수 없습니다.</p>}
    {row && <>
      <h1>{row.person.name}님, 안녕하세요!</h1>
      <section><span>예상 기본급 · 수당 및 공제 전</span><h2>{money(row.pay)}</h2>
        {hours(row.minutes)} · 현재 시급 {money(row.person.wage)}</section>
      <h2>내 근무표</h2>
      {!row.entries.length && <p>이번 달에 등록된 근무가 없습니다.</p>}
      {row.entries.map(s => <div className="line item" key={s.id}>
        <span>{s.date}<br />{s.start} ~ {s.end} · 휴게 {s.breakMinutes}분</span><b>{money(shiftPay(s))}</b>
      </div>)}
    </>}
  </main>
}
