import { Link, Navigate, useLocation } from 'react-router-dom'
import { Suggestions } from './pages/Suggestions'
import { useFeedback } from './Feedback'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Eye, EyeOff, MessageSquarePlus, ChevronLeft, ChevronRight, Dice5, House, CalendarDays, Coins, MessageSquareText } from 'lucide-react'
import { api, dateKey, storeToday, holidayPay, needsReview, isDemo, money, rosterFilterKey, setCsrf, type PayrollRow, type ShiftPreset } from './operations'
import './access.css'
import {MonthPicker} from './MonthPicker'
import {Loading} from './Loading'
import { duration, PayStatement } from './pages/PayStatement'
import { EmployeeShifts } from './WorkChanges'
import { OwnerDrafts, clearOwnerDrafts, useOwnerDrafts } from './OwnerDrafts'
import { ThemeButton } from './Theme'
import { MintFriends } from './MintFriends'
import { AppLogo, HomeScreenGuide } from './HomeScreen'
import { checkAlertAccount, disconnectAlerts, WorkAlerts } from './WorkAlerts'

type Role = 'OWNER' | 'EMPLOYEE' | 'DEVELOPER'
type Session = { username?:string; role: Role | null; csrf: string; initialPassword?: boolean }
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
  const { toast,ask } = useFeedback()
  const {items}=useOwnerDrafts()
  async function logout() {
    if(Object.keys(items).length && !await ask({title:'작성 중인 초안을 지우고 로그아웃할까요?',
      detail:'이 탭에서 임시 보관 중인 초안이 모두 삭제돼요. 서버에 저장한 기록은 유지됩니다.',
      action:'초안 삭제 후 로그아웃',cancel:'돌아가기',danger:true}))return
    try {
      if (isDemo) sessionStorage.removeItem(demoKey)
      else {
        if(!developer) await disconnectAlerts().catch(()=>{})
        await api('/logout', 'POST')
      }
      clearOwnerDrafts()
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
      if(!isDemo && data.role)void checkAlertAccount(data.role==='DEVELOPER').catch(()=>{})
      if(data.role!=='OWNER' && data.role!=='EMPLOYEE')clearOwnerDrafts()
      if (isDemo && data.role === 'EMPLOYEE') location.replace('/staff-demo/')
      else setCurrent(data)
    }).catch(() => setError('서버에 연결할 수 없어요. 인터넷 연결을 확인하고 ‘다시 연결’을 눌러 주세요.'))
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
        const notice=new URLSearchParams(search).get('workNotice')==='1'
        location.replace(base + destination + (destination && post && /^\d+$/.test(post) ? '?post=' + post : notice?'?workNotice=1':''))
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
      <ThemeButton/>
      <Suggestions developer/>
    </main>
  }
  if (current?.role === 'OWNER') return <OwnerDrafts owner={current.username ?? ''}>{children}</OwnerDrafts>
  if (current?.role === 'EMPLOYEE') return <OwnerDrafts owner={current.username?'employee:'+current.username:''}>
    {pathname === '/suggestions' ? <main className="personal"><Suggestions employee /></main>
      : <EmployeeHome initialPassword={!!current.initialPassword} />}
  </OwnerDrafts>
  return <main className="access-page"><form className="access-card" onSubmit={login}>
    {isDemo ? <Dice5 size={38} color="var(--pine)" /> : <AppLogo/>}
    <ThemeButton/>
    <h1>보드게임 카페</h1>
    <p>{isDemo ? '사장님과 직원 화면을 체험해 보세요.' : '직원은 사장님이 등록한 이름으로 로그인하세요.'}</p>
    <label>아이디<input disabled={!current} name="username" autoComplete="username" required /></label>
    <PasswordField label="비밀번호" name="password" disabled={!current}/>
    {error && <p role="alert">{error}</p>}
    {current ? <button disabled={busy}>{busy ? '확인 중…' : '로그인'}</button>
      : <button type="button" onClick={()=>location.reload()}>다시 연결</button>}
    {!isDemo && <small className="account-help">비밀번호를 잊은 직원은 사장님께 초기화를 요청하세요.</small>}
    {!isDemo && <HomeScreenGuide/>}
    {isDemo && <aside>공개 체험용입니다. 실제 매장 정보는 입력하지 마세요.<br />요청과 승인은 같은 탭에서만 이어집니다.</aside>}
  </form></main>
}

function PasswordField({label,name,disabled}:{label:string;name:string;disabled?:boolean}){
  const [shown,setShown]=useState(false)
  const Icon=shown?EyeOff:Eye
  return <div className="secret-field">
    <label htmlFor={name}>{label}</label>
    <div>
      <input id={name} name={name} type={shown?'text':'password'} disabled={disabled} required
        autoComplete={name==='newPassword'||name==='confirmPassword'?'new-password':'current-password'}
        minLength={name==='newPassword'?8:undefined} maxLength={name==='newPassword'?72:undefined}/>
      <button type="button" disabled={disabled} aria-label={label+' 보기'} aria-pressed={shown} onClick={()=>setShown(!shown)}><Icon size={18}/></button>
    </div>
  </div>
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
      window.dispatchEvent(new Event('cafe-password-changed'))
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
      <PasswordField name="currentPassword" label="현재 비밀번호"/>
      <PasswordField name="newPassword" label="새 비밀번호 (8자 이상)"/>
      <PasswordField name="confirmPassword" label="새 비밀번호 확인"/>
      <button disabled={busy}>{busy ? '저장 중…' : '변경 저장'}</button>
    </form>}
    {message && <p role="status">{message}</p>}
  </div>
}

const sections=[
  ['홈','employee-start',House],['내 근무','my-roster',CalendarDays],
  ['내 급여','my-earnings',Coins],['내 신청','shift-request',MessageSquareText],
] as const

function EmployeeNav(){
  const [current,setCurrent]=useState('employee-start')
  useEffect(()=>{
    function update(){
      if(!window.matchMedia('(max-width:900px)').matches)return
      const targets=sections.map(([,id])=>({id,y:document.getElementById(id)?.getBoundingClientRect().top ?? Infinity}))
      const last=window.scrollY>0 && window.scrollY+window.innerHeight>=document.documentElement.scrollHeight-2
      setCurrent(last?'shift-request':targets.filter(t=>t.y<90).sort((a,b)=>b.y-a.y)[0]?.id ?? 'employee-start')
    }
    update()
    window.addEventListener('scroll',update,{passive:true})
    window.addEventListener('resize',update)
    return ()=>{
      window.removeEventListener('scroll',update)
      window.removeEventListener('resize',update)
    }
  },[])
  return <nav className="employee-nav" aria-label="직원 바로가기">{sections.map(([label,id,Icon])=>
    <button key={id} aria-current={current===id?'location':undefined} onClick={()=>{
      const section=document.getElementById(id)
      section?.focus({preventScroll:true})
      section?.scrollIntoView({block:'start'})
    }}><Icon size={20}/>{label}</button>
  )}</nav>
}

function EmployeeHome({ initialPassword }: { initialPassword: boolean }) {
  const [pending,setPending]=useState<{count:number;open:()=>void}>()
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

  return <main className="personal employee-home" id="employee-start" tabIndex={-1}>
    <div className="personal-tools">
      <PasswordSettings initial={initialPassword} />
      <AccountBar employee />
    </div>
    <div className="line employee-links"><Link className="suggest-link" to="/suggestions"><MessageSquarePlus size={17}/>건의 게시판</Link><ThemeButton/></div>
    <div className="personal-heading">
      <h1>{row ? row.person.name+'님의 근무와 급여' : '내 근무와 급여'}</h1>
      <MintFriends/>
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
      <section className="my-pay" id="my-earnings" tabIndex={-1}>
        <div>
          <span>{Number(month.slice(5))}월 {closedAt?'확정':'예상'} 급여</span>
          <h2>{money(row.pay)}</h2>
          <small>기본급 {money(row.pay-holidayPay(row))} · 주휴수당 {money(holidayPay(row))}</small>
          <br/><small>{!closedAt && needsReview(row)?'검토한 주휴수당만 포함':'기타 수당·공제 제외'}{!closedAt && ' · 현재 시급 '+money(row.person.wage)}</small>
        </div>
        <dl>
          <div><dt>근무일 수</dt><dd>{new Set(row.entries.map(s => s.date)).size}일</dd></div>
          <div><dt>유급 근무시간</dt><dd>{duration(row.minutes)}</dd></div>
        </dl>
        {!!pending?.count && <button type="button" className="pending-link" onClick={pending.open}>
          승인 대기 {pending.count}건 <ChevronRight size={16}/></button>}
        {(!!row.entries.length || row.pay>0) && <PayStatement row={row} month={month} closedAt={closedAt}/>}
      </section>
      <EmployeeShifts key={month} month={month} presets={statement?.presets} onPending={setPending}
        closed={!!closedAt} entries={row.entries} refresh={() => setRevision(v => v + 1)} />
      <EmployeeNav/>
    </div>}
    {!isDemo && <WorkAlerts employee/>}
    {!isDemo && <HomeScreenGuide/>}
  </main>
}
