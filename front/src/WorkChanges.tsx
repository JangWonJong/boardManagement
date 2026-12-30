import { duration } from './pages/PayStatement'
import { approvalTime, useBeforeEnd } from './changeTiming'
import { Clocks, Reason } from './InputOptions'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useFeedback } from './Feedback'
import { ArrowRight, Clock3 } from 'lucide-react'
import { PersonalSchedule } from './PersonalSchedule'
import { api, money, paidMinutes, storeToday, shiftName, type PaidShift, type ShiftPreset } from './operations'

const statuses = { PENDING: '승인 대기', APPROVED: '승인', REJECTED: '반려', CANCELLED: '취소' }
export type Change = {
  id: number; shiftId: number; requestedBy: string; status: keyof typeof statuses
  requestedStart: string; requestedEnd: string; reason: string; decisionNote?: string
  baseApprovalId?: number | null; baseStart: string; baseEnd: string; deltaPay: number
  original:number; proposed:number; deltaMinutes:number; wage:number; breakMinutes:number
}

function interval(start: string, end: string) {
  return start.slice(11, 16) + ' – ' + (start.slice(0,10) === end.slice(0,10) ? '' : '익일 ') + end.slice(11,16)
}

function shiftInterval(date:string, start:string, end:string) {
  const finish=new Date(date+'T00:00:00Z')
  if (end<=start) finish.setUTCDate(finish.getUTCDate()+1)
  return {start:date+'T'+start, end:finish.toISOString().slice(0,10)+'T'+end}
}

type Draft = {start:string; end:string; reason:string}

function ChangeForm({shift, busy, send, draft, edit}:{
  shift:PaidShift; busy:boolean; send:(data:object)=>void
  draft?:Draft; edit:(draft:Draft)=>void
}) {
  const times=draft ?? {start:shift.start,end:shift.end,reason:''}
  const base=shiftInterval(shift.date,shift.start,shift.end)
  const target=shiftInterval(shift.date,times.start,times.end)
  const upcoming=useBeforeEnd(target.end)
  const original=paidMinutes(shift)
  const proposed=paidMinutes({...times,breakMinutes:shift.breakMinutes})
  const delta=proposed-original
  const amount=Math.round(proposed*shift.wage/60)-Math.round(original*shift.wage/60)
  const warning = !times.start || !times.end ? '출퇴근 시간을 24시간 형식으로 입력해 주세요.'
    : times.start===times.end ? '출근과 퇴근은 서로 다른 시각으로 입력해 주세요.'
    : proposed<=0 ? '근무시간이 휴게시간 '+shift.breakMinutes+'분보다 길어야 해요.'
    : target.start===base.start && target.end===base.end ? '출근이나 퇴근 시간을 바꾸면 신청할 수 있어요.'
    : (target.start<base.start && target.end<base.end) || (target.start>base.start && target.end>base.end)
      ? '근무시간을 늘리거나 줄일 때만 신청할 수 있어요. 시간대를 옮기려면 사장님께 문의하세요.' : ''

  function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || warning) return
    const reason=times.reason.trim()
    if (reason) send({shiftId:shift.id, baseApprovalId:shift.approvalId,
      requestedStart:target.start, requestedEnd:target.end, reason})
  }
  return <form onSubmit={submit}>
    <div className="operation-fields clock-fields">
      <Clocks times={times} update={part=>edit({...times,...part})} actual/>
    </div>
    <div className="request-impact" role="status">
      {warning || <>
        <strong>{delta>0?'연장':'단축'} {duration(Math.abs(delta))} · 기본급 차액 {amount>0?'+':''}{money(amount)}</strong>
        <small>유급 시간 {duration(original)} → {duration(proposed)} · {shift.breakMinutes?'휴게 '+shift.breakMinutes+'분 제외':'휴게 없음'}</small>
        {upcoming && <small>지금 신청하면 {approvalTime(target.end)}부터 사장님이 승인할 수 있어요.</small>}
      </>}
    </div>
    <Reason reason={times.reason} setReason={reason=>edit({...times,reason})}/>
    <button className="request-submit" type="submit" disabled={busy || !!warning}>{busy?'신청 중…':upcoming && !warning?'미리 신청하기':'변경 신청'}</button>
  </form>
}

function PendingNotice({end}: {end:string}) {
  const waiting = useBeforeEnd(end)
  return <p>{waiting && approvalTime(end)+'부터 승인 가능 · '}사장님 승인 후 급여에 반영돼요.</p>
}

export function EmployeeShifts({ month, presets, entries, refresh, closed, onPending }: {
  onPending:(info:{count:number;open:()=>void})=>void
  month:string; presets?:ShiftPreset[]; closed:boolean; entries:PaidShift[]; refresh:()=>void
}) {
  const path = '/me/work-changes'
  const [rows, setRows] = useState<Change[]>([])
  const {ask}=useFeedback()
  const history=useRef<HTMLDetailsElement>(null)
  const [filter,setFilter]=useState<Change['status']|'ALL'>('ALL')
  const [retry,setRetry]=useState(0)
  const filtered=rows.filter(c=>filter==='ALL'||c.status===filter)
  const showRequest=useCallback((id:number)=>{
    setFilter('PENDING')
    if(history.current)history.current.open=true
    requestAnimationFrame(()=>{
      const article=document.getElementById('change-'+id)
      article?.focus({preventScroll:true})
      article?.scrollIntoView({block:'center'})
    })
  },[])
  const [notice, setNotice] = useState('')
  const [loaded, setLoaded] = useState(false)
  useEffect(()=>{
    if(loaded && new URLSearchParams(location.search).get('workNotice')==='1'){
      const target=history.current??document.getElementById('shift-request')
      target?.scrollIntoView({block:'start'})
      window.history.replaceState(window.history.state,'',location.pathname)
    }
  },[loaded])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [id, setId] = useState(0)
  const [date,setDate] = useState<string>()
  // Keep unfinished edits separate while browsing shifts within the current month.
  const [drafts,setDrafts] = useState<Record<number,Draft>>({})
  const pending = new Map(rows.filter(c=>c.status==='PENDING').map(c=>[c.shiftId,c.id]))
  const available = entries.filter(s => !pending.has(s.id))
  useEffect(()=>{
    const mine=rows.filter(c=>c.status==='PENDING' && c.baseStart.startsWith(month))
    onPending({count:mine.length,open:()=>{if(mine.length)showRequest(mine[0].id)}})
  },[rows,month,onPending,showRequest])
  const selected = loaded && !closed ? available.find(s => s.id === id) : undefined
  useEffect(() => {
    let active = true
    api<Change[]>(path)
      .then(result => { if (active) { setRows(result); setLoaded(true);setError('') } })
      .catch(() => { if (active) setError('신청 내역을 불러오지 못했어요.') })
    return () => { active = false }
  }, [path,retry])

  function choose(day:string|undefined, shift?:PaidShift) {
    if (busy) return
    setDate(day)
    setId(shift?.id ?? 0)
    setNotice('')
    if (loaded) setError('')
  }

  function action(shift:PaidShift) {
    if (closed || !loaded) return null
    const request = pending.get(shift.id)
    const target = request ? 'change-'+request : 'shift-request'
    const label = request ? '승인 대기 내역 보기' : '근무 변경 신청'
    function open() {
      choose(shift.date,shift)
      if(request)return showRequest(request)
      // Scroll after the form mounts, without opening the mobile keyboard.
      requestAnimationFrame(()=>{
        const panel = document.getElementById(target)
        panel?.focus({preventScroll:true})
        panel?.scrollIntoView({block:'start'})
      })
    }
    return <button type="button" className="shift-change-link" disabled={busy}
      aria-label={shift.date.slice(5)+' '+shift.start+' '+label} aria-controls={target} onClick={open}>
      {request ? <><Clock3 size={15}/>승인 대기</> : '변경 신청'}<ArrowRight size={15}/>
    </button>
  }

  function reload() {
    setError('')
    if(!loaded || Object.keys(drafts).length) setRetry(n=>n+1)
    else refresh()
  }

  async function save(suffix: string, data?: object) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saved = await api<Change>(path + suffix, 'POST', data)
      // A pending or cancelled request leaves the pay statement unchanged.
      setRows(items => [saved, ...items.filter(c => c.id !== saved.id)])
      setFilter('ALL')
      if(history.current)history.current.open=true
      setDrafts(previous=>{
        const next={...previous}
        delete next[saved.shiftId]
        return next
      })
      setId(0)
      setNotice(suffix.endsWith('/cancel') ? '신청을 취소했어요.' : '근무 변경을 신청했어요.')
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장에 실패했습니다.')
    } finally { setBusy(false) }
  }

  const today=storeToday()
  const todays=entries.filter(s=>s.date===today).sort((a,b)=>a.start.localeCompare(b.start))
  return <>
    {todays.length>0 && <div className="my-today">
      {todays.map(s=><div key={s.id}>
        <div><span>{['오늘 근무',shiftName(s,presets ?? [])].filter(Boolean).join(' · ')}</span>
          <strong>{s.start} – {s.end<=s.start?'익일 ':''}{s.end}</strong>
          <small>휴게 {s.breakMinutes}분</small></div>
        {action(s)}
      </div>)}
    </div>}
    <PersonalSchedule month={month} entries={entries} presets={presets} date={date} closed={closed}
      action={action} onDay={(day,shifts)=>choose(day,shifts.length===1 ? shifts[0] : undefined)}/>
    <div className="changes" id="shift-request" tabIndex={-1} role="region" aria-labelledby="request-title">
    <div className="line"><strong id="request-title">근무시간 변경 신청</strong>
      <button disabled={busy} onClick={reload}>새로고침</button></div>
    {closed && <p>이달은 정산이 확정돼 근무 변경을 신청할 수 없어요.</p>}
    {!closed && loaded && <select disabled={busy || !available.length} aria-label="변경할 근무" value={selected?.id ?? 0} onChange={e => {
      const shift=available.find(s=>s.id===Number(e.target.value))
      choose(shift?.date ?? date,shift)
    }}>
      <option value="0">{available.length ? '변경할 근무 선택' : entries.length ? '모든 근무의 변경 신청이 승인 대기 중이에요' : '이달 등록된 근무 없음'}</option>
      {available?.map(s => <option key={s.id} value={s.id}>{Number(s.date.slice(5,7))}월 {Number(s.date.slice(-2))}일 · {s.start} ~ {s.end<=s.start?'익일 ':''}{s.end}</option>)}
    </select>}
    {selected && <ChangeForm key={selected.id} shift={selected} busy={busy} send={data=>void save('',data)}
      draft={drafts[selected.id]} edit={draft=>setDrafts(items=>({...items,[selected.id]:draft}))}/>}
    {error && <p role="alert">{error} <button type="button" disabled={busy} onClick={()=>setRetry(n=>n+1)}>다시 불러오기</button></p>}
    {notice && <p role="status" className="change-notice">{notice}</p>}
    {!!rows.length && <details className="request-history" ref={history} open>
    <summary>전체 신청 내역 · {rows.length}건</summary>
    <div className="history-filters" role="group" aria-label="신청 상태별 보기">
      {(['ALL','PENDING','APPROVED','REJECTED','CANCELLED'] as const).map(status=>
        <button type="button" key={status} aria-pressed={filter===status} onClick={()=>setFilter(status)}>
          {status==='ALL'?'전체':statuses[status]} {status==='ALL'?rows.length:rows.filter(c=>c.status===status).length}
        </button>)}
    </div>
    {!filtered.length && <p role="status">해당하는 신청 내역이 없어요.</p>}
    {filtered.map(c => <article key={c.id} id={'change-'+c.id} tabIndex={-1}>
      <div className="line"><b>{c.requestedStart.slice(0,10)}</b>{statuses[c.status]}</div>
      <div>{interval(c.baseStart,c.baseEnd)} → {interval(c.requestedStart,c.requestedEnd)}</div>
      <div className="change-pay">{c.status==='CANCELLED' || c.status==='REJECTED'
        ? '급여 변동 없음'
        : (c.status==='PENDING'?'승인 시 기본급 차액 ':'승인 당시 기본급 차액 ')+(c.deltaPay>0?'+':'')+money(c.deltaPay)}</div>
      <p>신청 사유 · {c.reason}</p>{c.decisionNote && <p>반려 사유 · {c.decisionNote}</p>}
      {c.status === 'PENDING' && <>
        <PendingNotice end={c.requestedEnd}/>
        <button disabled={busy} onClick={async()=>{
          if(await ask({title:'근무 변경 신청을 취소할까요?',detail:c.baseStart.slice(0,10)+' · '+interval(c.requestedStart,c.requestedEnd)+'\n신청만 취소되고 기존 근무시간과 급여는 유지돼요.',
            action:'신청 취소',cancel:'신청 유지',danger:true}))void save('/'+c.id+'/cancel')
        }}>신청 취소</button>
      </>}
    </article>)}
    </details>}
    </div>
  </>
}
