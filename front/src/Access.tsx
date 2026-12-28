import { Link, Navigate, useLocation } from 'react-router-dom'
import { Suggestions } from './pages/Suggestions'
import { useFeedback } from './Feedback'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { MessageSquarePlus, ChevronLeft, ChevronRight, Dice5 } from 'lucide-react'
import { api, dateKey, storeToday, holidayPay, needsReview, isDemo, money, rosterFilterKey, setCsrf, type PayrollRow, type ShiftPreset } from './operations'
import './access.css'
import {MonthPicker} from './MonthPicker'
import {Loading} from './Loading'
import { PersonalSchedule } from './PersonalSchedule'
import { duration, PayStatement } from './pages/PayStatement'
import { WorkChanges } from './WorkChanges'

type Role = 'OWNER' | 'EMPLOYEE' | 'DEVELOPER'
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

export function AccountBar({ employee = false, developer = false }) {
  const { toast } = useFeedback()
  async function logout() {
    try {
      if (isDemo) sessionStorage.removeItem(demoKey)
      else await api('/logout', 'POST')
      sessionStorage.removeItem(rosterFilterKey)
      location.replace(base)
    } catch { toast('로그아웃에 실패했습니다. 연결을 확인해 주세요.',true) }
  }
  return <div className={employee || developer || isDemo ? "account-bar" : "account-bar owner-tools"}>
    <strong>{developer ? <><Dice5 size={19}/> 개발자 메뉴</> : employee ? <><Dice5 size={19}/> 직원 메뉴</> : '사장님'}{isDemo && ' · 체험용'}</strong>
    {isDemo && <a href="/staff-demo/">직원 요청 승인함</a>}
    {!employee && !developer && !isDemo && <PasswordSettings initial={false} owner/>}
    <button onClick={logout}>로그아웃</button>
  </div>
}

export function Access({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation()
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
        const post = new URLSearchParams(search).get('post')
        const destination = pathname === '/suggestions' || pathname === '/developer' ? pathname.slice(1) : ''
        location.replace(base + destination + (destination && post && /^\d+$/.test(post) ? '?post=' + post : ''))
      }
    } catch { setError('연결을 확인하고 새로고침해 주세요.') }
    finally { setBusy(false) }
  }

  if (!current && !error) return <main className="access-page"><Loading label="로그인 상태 확인 중" compact/></main>
  if (!isDemo && current?.role === 'DEVELOPER') {
    if (pathname !== '/developer') return <Navigate replace to={{ pathname:'/developer', search: pathname === '/suggestions' ? search : '' }}/>
    return <main className="personal developer-page">
      <div className="personal-tools">
        <PasswordSettings initial={false} developer/>
        <AccountBar developer/>
      </div>
      <Suggestions developer/>
    </main>
  }
  if (current?.role === 'OWNER') return <>{children}</>
  if (current?.role === 'EMPLOYEE' && pathname === '/suggestions') return <main className="personal"><Suggestions employee /></main>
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

function PasswordSettings({ initial, owner=false, developer=false }: { initial: boolean; owner?: boolean; developer?: boolean }) {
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
      await api(developer ? '/developer/password' : owner ? '/owner/password' : '/me/password', 'POST', { currentPassword, newPassword })
      setNotice(false)
      setOpen(false)
      setMessage('비밀번호를 변경했습니다. 다른 기기에서는 다시 로그인해 주세요.')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '비밀번호를 변경하지 못했습니다.')
    } finally { setBusy(false) }
  }
  return <div className="password-settings">
    {notice && <p>초기 비밀번호를 사용 중입니다. 내 급여를 보호하려면 비밀번호를 변경해 주세요.</p>}
    <button type="button" aria-expanded={open} disabled={busy} onClick={() => { setOpen(!open); setMessage('') }}>{open ? '취소' : '비밀번호 변경'}</button>
    {open && <form onSubmit={change}>
      {owner && <strong>사장님 비밀번호 변경</strong>}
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
  const [month, setMonth] = useState(storeToday().slice(0, 7))
  const [statement,setStatement] = useState<{row:PayrollRow;presets?:ShiftPreset[];closedAt:string|null;month:string}>()
  const row=statement?.month===month ? statement.row : undefined
  const closedAt=row && statement?.closedAt
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    setStatement(undefined)
    setError(false)
    api<{row:PayrollRow;presets?:ShiftPreset[];closedAt:string|null}>('/me/statement?month=' + month)
      .then(data => { if (active) setStatement({...data,month}) })
      .catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [month, revision])
  function moveMonth(delta: number) {
    const [year, n] = month.split('-').map(Number)
    setMonth(dateKey(new Date(year, n - 1 + delta, 1)).slice(0,7))
  }

  return <main className="personal">
    <div className="personal-tools">
      <PasswordSettings initial={initialPassword} />
      <AccountBar employee />
    </div>
    <Link className="suggest-link" to="/suggestions"><MessageSquarePlus size={17}/>건의 게시판</Link>
    <div className="personal-heading">
      <h1>{row ? row.person.name+'님의 근무와 급여' : '내 근무와 급여'}</h1>
      <div className="personal-month">
        <button aria-label="이전 달" onClick={() => moveMonth(-1)}><ChevronLeft size={18}/></button>
        <MonthPicker label="조회 월" value={month} onChange={setMonth}/>
        <button aria-label="다음 달" onClick={() => moveMonth(1)}><ChevronRight size={18}/></button>
        <button onClick={() => setMonth(storeToday().slice(0,7))}>이번 달</button>
      </div>
    </div>
    {error && <p role="alert">근무 내역을 불러올 수 없습니다. <button onClick={() => setRevision(v => v+1)}>다시 시도</button></p>}
    {!error && !row && <Loading label="근무 내역 불러오는 중"/>}
    {row && <div className="personal-grid">
      <section className="my-pay">
        <div>
          <span>{Number(month.slice(5))}월 {closedAt?'확정':'예상'} 급여</span>
          <h2>{money(row.pay)}</h2>
          <small>기본급 {money(row.pay-holidayPay(row))} · 주휴 {money(holidayPay(row))}</small>
          <br/><small>{!closedAt && needsReview(row)?'주휴 미검토분 제외':'기타 수당·공제 제외'}{!closedAt && ' · 현재 시급 '+money(row.person.wage)}</small>
        </div>
        <dl>
          <div><dt>근무일 수</dt><dd>{new Set(row.entries.map(s => s.date)).size}일</dd></div>
          <div><dt>총 근무시간</dt><dd>{duration(row.minutes)}</dd></div>
        </dl>
        {(!!row.entries.length || row.pay>0) && <PayStatement row={row} month={month} closedAt={closedAt}/>}
      </section>
      <PersonalSchedule key={month} month={month} presets={statement?.presets} entries={row.entries}/>
      <WorkChanges key={month} closed={!!closedAt} entries={row.entries} refresh={() => setRevision(v => v + 1)} />
    </div>}
  </main>
}
