import { MessageSquarePlus, CalendarDays, ChevronRight, Coins, Users, Clock3 } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { api, storeToday, holidayPay, needsReview, isDemo, money, useOperations, type PayrollRow } from '../operations'
import { ChangeReview } from '../ChangeReview'
import {Loading} from '../Loading'
import { DayTrack } from './DayTrack'
import { MintFriends } from '../MintFriends'
import { rateNotice,breakNotice } from '../checks'
import { duration } from './PayStatement'
import { HomeSalesTrend } from './SalesTrend'

export function Home(){
  const { staff, shifts, history, refresh }=useOperations()
  const navigate=useNavigate()
  const [now,setNow]=useState(new Date())
  useEffect(()=>{
    const update=()=>setNow(new Date())
    const id=setInterval(update,15000)
    document.addEventListener('visibilitychange',update)
    return ()=>{
      clearInterval(id)
      document.removeEventListener('visibilitychange',update)
    }
  },[])
  const today=storeToday()
  const month=today.slice(0,7)
  const [payroll,setPayroll]=useState<PayrollRow[]|null>()
  const [openPosts,setOpenPosts]=useState<number>()
  useEffect(()=>{
    if(isDemo)return
    let active=true
    api<{status:string}[]>('/suggestions')
      .then(posts=>{if(active)setOpenPosts(posts.filter(p=>p.status==='OPEN').length)})
      .catch(()=>{if(active)setOpenPosts(undefined)})
    return ()=>{active=false}
  },[])
  useEffect(()=>{
    let active=true
    setPayroll(undefined)
    const request=isDemo?api<PayrollRow[]>('/payroll?month='+month):api<{rows:PayrollRow[]}>('/payroll/review?month='+month).then(r=>r.rows)
    request.then(rows=>{if(active)setPayroll(rows)}).catch(()=>{if(active)setPayroll(null)})
    return ()=>{active=false}
  },[shifts,month])
  const total=payroll?.reduce((n,r)=>n+r.pay,0)??0
  const allowance=payroll?.reduce((n,r)=>n+holidayPay(r),0)??0
  const pending=payroll?.filter(needsReview).length
  const warnings=staff.filter(p=>rateNotice(p,history,today))
  const breaks=shifts.filter(s=>s.date.startsWith(month)&&breakNotice(s)).sort((a,b)=>a.date.localeCompare(b.date))
  return <div className="daily">
    <header className="cafe-hero">
      <h2>매장 <span>한눈에 보기</span></h2>
      <p>{now.toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'long',day:'numeric',weekday:'long'})}</p>
      <MintFriends/>
    </header>
    <div className="daily-overview">
    <section className="today-track">
      <div className="line"><h3>오늘의 근무표 <small>예정 시간</small></h3><Link to={'/schedule?date='+today}>근무표 보기 <ChevronRight/></Link></div>
      <DayTrack day={today} rows={shifts} now={now.toLocaleTimeString('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',second:'2-digit'})}
        onPick={s=>navigate('/schedule?date='+s.date+'&staff='+s.staffId)}/>
    </section>
    <div className="daily-columns">
      <section><h3>확인할 항목</h3>
        {!isDemo && <ChangeReview/>}
        <Link className="task" to="/pay"><Coins/>주휴수당 검토<b data-empty={pending===0}>{pending===undefined?'—':pending+'명'}</b><ChevronRight/></Link>
        <details className="inbox">
          <summary className="task"><Clock3/>이번 달 휴게시간 확인<b data-empty={!breaks.length}>{breaks.length}건</b><ChevronRight/></summary>
          <div className="check-list">
            {!breaks.length && <p>확인할 근무가 없습니다.</p>}
            {breaks.map(s=><Link key={s.id} to={'/schedule?date='+s.date+'&staff='+s.staffId}>
              {s.date.slice(5).replace('-','/')} · {staff.find(p=>p.id===s.staffId)?.name} · {s.start}–{s.end<=s.start?'익일 ':''}{s.end}
              <small>{breakNotice(s)}</small>
            </Link>)}
          </div>
        </details>
        <Link className="task" to="/staff"><Users/>올해·내년 최저시급 확인<b data-empty={!warnings.length}>{warnings.length}명</b><ChevronRight/></Link>
        {!isDemo && <Link className="task" to="/suggestions?status=OPEN"><MessageSquarePlus/>새로 접수된 건의<b data-empty={!openPosts}>{openPosts===undefined?'—':openPosts+'건'}</b><ChevronRight/></Link>}
      </section>
      <section>
        <div className="line"><h3>이번 달 예상 급여</h3><Link to="/pay">급여 보기 <ChevronRight/></Link></div>
        {payroll?<><div className="salary-graph">
          <div className="ring" data-filled={total>0} aria-hidden="true" style={{background:total?'conic-gradient(var(--holiday-color) '+allowance*100/total+'%, var(--base-color) 0)':'var(--line)'}}><Coins/></div>
          <div><strong>{money(total)}</strong><p>기본급 <b>{money(total-allowance)}</b></p><p>주휴수당 <b>{money(allowance)}</b></p></div>
        </div><p className="muted">총 {duration(payroll.reduce((n,r)=>n+r.minutes,0))}{pending?' · 검토를 마친 주휴수당만 포함':''}</p></>:payroll===null?<button className="secondary" onClick={()=>void refresh()}>급여 다시 불러오기</button>:<Loading compact label="급여 집계 중"/>}
      </section>
    </div>
    </div>
    <div className="paper-tools"><Link to="/schedule?add=1"><CalendarDays/>근무 등록</Link><Link to="/staff"><Users/>직원 관리</Link>{!isDemo && <Link to="/suggestions"><MessageSquarePlus/>건의 게시판</Link>}</div>
    {isDemo && <HomeSalesTrend/>}
  </div>
}
