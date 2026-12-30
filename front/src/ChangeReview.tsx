import { useEffect, useRef, useState } from 'react'
import { CalendarClock, Check, ChevronDown, ChevronRight, Clock3, Coins, RefreshCw, X } from 'lucide-react'
import { useFeedback } from './Feedback'
import { api, money, useOperations } from './operations'
import { duration } from './pages/PayStatement'
import type { Change } from './WorkChanges'
import { approvalTime, useBeforeEnd } from './changeTiming'
import './change-review.css'

function workDate(c:Change) {
  const date = new Date(c.baseStart.slice(0,10)+'T12:00:00')
  return `${date.getFullYear()}년 ${date.getMonth()+1}월 ${date.getDate()}일 (${'일월화수목금토'[date.getDay()]})`
}
const clock = (day: string, time: string) =>
  (day.slice(0,10) === time.slice(0,10) ? '' : '익일 ') + time.slice(11,16)
const sign = (value: number) => value > 0 ? '+' : value < 0 ? '−' : ''
const kind = (c: Change) => c.deltaMinutes > 0 ? '연장' : c.deltaMinutes < 0 ? '단축' : '시간 변경'

function intervalForPreview(c: Change) {
  const times=(start:string,end:string)=>clock(c.baseStart,start)+'–'+clock(c.baseStart,end)
  if(c.baseStart===c.requestedStart)return '퇴근 '+clock(c.baseStart,c.baseEnd)+' → '+clock(c.baseStart,c.requestedEnd)
  if(c.baseEnd===c.requestedEnd)return '출근 '+clock(c.baseStart,c.baseStart)+' → '+clock(c.baseStart,c.requestedStart)
  return times(c.baseStart,c.baseEnd)+' → '+times(c.requestedStart,c.requestedEnd)
}

function Comparison({change:c}: {change: Change}) {
  // Use the request snapshot and the API's difference of rounded shift amounts.
  const before = Math.round(c.original*c.wage/60)
  const fields = [
    ['출근', clock(c.baseStart,c.baseStart), clock(c.baseStart,c.requestedStart)],
    ['퇴근', clock(c.baseStart,c.baseEnd), clock(c.baseStart,c.requestedEnd)],
    ['유급 시간', duration(c.original), duration(c.proposed)],
    ['기본급', money(before), money(before+c.deltaPay)],
  ]
  return <>
    <div className="review-impact">
      <div><span><Clock3/>유급 시간 차이</span><strong>{sign(c.deltaMinutes)}{duration(Math.abs(c.deltaMinutes))}</strong></div>
      <div><span><Coins/>기본급 차액</span><strong>{sign(c.deltaPay)}{money(Math.abs(c.deltaPay))}</strong></div>
    </div>
    <table aria-label="승인 전후 근무와 기본급 비교">
      <thead><tr><th scope="col">구분</th><th scope="col">{c.baseApprovalId ? '직전 승인' : '기존 근무'}</th><th scope="col">승인 후</th></tr></thead>
      <tbody>{fields.map(([label, current, proposed]) =>
        <tr key={label}><th scope="row">{label}</th><td>{current}</td>
          <td className={current !== proposed ? 'review-changed' : ''}>{proposed}</td></tr>)}</tbody>
    </table>
    <p className="review-basis">시급 {money(c.wage)} · {c.breakMinutes ? '휴게 '+c.breakMinutes+'분 제외' : '휴게 없음'} · 주휴수당 별도</p>
    <div className="review-reason"><b>신청 사유</b><p>{c.reason}</p></div>
  </>
}

export function ChangeReview({month,onReviewed}:{month?:string;onReviewed?:()=>void}={}) {
  const changed=useRef(false)
  const { shifts, staff, refresh } = useOperations()
  const { ask, toast } = useFeedback()
  const dialog = useRef<HTMLDialogElement>(null)
  const [rows, setRows] = useState<Change[]>([])
  const [selected, setSelected] = useState<number>()
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const index = Math.max(0, rows.findIndex(c=>c.id===selected))
  const current = rows[index]
  const waiting = useBeforeEnd(current?.requestedEnd)
  useEffect(()=>{
    if(!month && new URLSearchParams(location.search).get('workNotice')==='1'){
      dialog.current?.showModal()
      window.history.replaceState(window.history.state,'',location.pathname)
    }
  },[month])
  function employee(c:Change) {
    const shift = shifts.find(s=>s.id===c.shiftId)
    return staff.find(s=>s.id===shift?.staffId)?.name ?? c.requestedBy
  }
  useEffect(()=>{
    let active = true
    api<Change[]>('/work-changes?status=PENDING')
      .then(items=>{if(active)setRows(month?items.filter(c=>c.baseStart.startsWith(month)):items)})
      .catch(()=>{if(active) setError('신청 내역을 불러오지 못했어요. 새로고침해 주세요.')})
      .finally(()=>{if(active) setLoading(false)})
    return ()=>{active=false}
  },[revision,month])

  function reload() {
    setError('')
    setNotice('')
    setLoading(true)
    setRevision(v=>v+1)
  }

  async function decide(c: Change, approve:boolean) {
    if (busy || loading || (approve && waiting)) return
    const name = employee(c)
    const note = approve ? null : await ask({title:'근무 변경 반려',detail:name+' · '+workDate(c),
      action:'반려하기',reason:true,danger:true})
    if (!approve && !note) return
    setBusy(true)
    setNotice('')
    try {
      await api('/work-changes/'+c.id+(approve?'/approve':'/reject'), 'POST', note ? {note} : undefined)
      const message = name+'님의 근무 변경을 '+(approve?'승인':'반려')+'했어요.'
      changed.current=true
      setRows(items=>items.filter(item=>item.id!==c.id))
      setSelected((rows[index+1] ?? rows[index-1])?.id)
      if (rows.length===1) {
        dialog.current?.close()
        toast(message)
      } else {
        setNotice(message)
        dialog.current?.querySelector<HTMLButtonElement>('.review-close')?.focus()
      }
      void refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : '처리하지 못했어요. 새로고침해 주세요.')
    } finally { setBusy(false) }
  }

  return <>
    <button className={month?'secondary':'task review-trigger'} aria-haspopup="dialog" onClick={()=>{
      setSelected(undefined)
      reload()
      dialog.current?.showModal()
    }}>{month?'신청 검토':<><CalendarClock/>근무 변경 신청<b data-empty={!error && !loading && !rows.length}>{error?'확인 필요':loading?'조회 중':rows.length+'건'}</b><ChevronRight/>
      {!loading && !error && rows[0] && <span className="request-preview">
        <span>{employee(rows[0])} · {rows[0].baseStart.slice(5,10).replace('-','/')} {kind(rows[0])}</span>
        <span>{intervalForPreview(rows[0])}</span>
        <strong>{sign(rows[0].deltaMinutes)}{duration(Math.abs(rows[0].deltaMinutes))}</strong>
        <strong>{sign(rows[0].deltaPay)}{money(Math.abs(rows[0].deltaPay))}</strong>
      </span>}
    </>}</button>
    <dialog ref={dialog} className="shift-review" aria-labelledby="review-title"
      onClose={()=>{if(changed.current){changed.current=false;onReviewed?.()}}}
      onCancel={e=>{if(busy) e.preventDefault()}}>
      <header>
        <h2 id="review-title">근무 변경 검토</h2>
        {!loading && !error && rows.length>1 && <label className="review-picker">
          <span aria-hidden="true">{index+1} / {rows.length}</span><ChevronDown size={15}/>
          <select aria-label="검토할 근무 변경 신청" disabled={busy} value={current.id}
            onChange={e=>{setSelected(Number(e.target.value));setNotice('')}}>
            {rows.map((c,i)=><option key={c.id} value={c.id}>{i+1}. {employee(c)} · {c.baseStart.slice(5,10).replace('-','/')} {c.baseStart.slice(11,16)} · {kind(c)}</option>)}
          </select>
        </label>}
        <button type="button" disabled={busy||loading} aria-label="신청 목록 새로고침" onClick={reload}><RefreshCw size={17}/></button>
        <button className="review-close" disabled={busy} aria-label="검토창 닫기" onClick={()=>dialog.current?.close()}><X size={20}/></button>
      </header>
      {loading ? <p className="review-state" role="status">신청 내역을 불러오는 중이에요.</p> :
        error ? <div className="review-state" role="alert">{error}<button className="secondary" onClick={reload}>새로고침</button></div> :
        !current ? <p className="review-state">승인을 기다리는 신청이 없어요.</p> :
        <>
          <div className="review-body" key={current.id} data-short={current.deltaMinutes<0}>
            {notice && <p role="status">{notice}</p>}
            <div className="review-person"><strong>{employee(current)}</strong><span>{kind(current)} 신청</span>
              <time dateTime={current.baseStart.slice(0,10)}>{workDate(current)}</time></div>
            <Comparison change={current}/>
          </div>
          <footer>
            {waiting && <span id="review-wait" role="status"><Clock3 size={15}/>{approvalTime(current.requestedEnd)}부터 승인 가능</span>}
            <button disabled={busy} className="secondary" onClick={()=>void decide(current,false)}>반려하기</button>
            <button disabled={busy || waiting} aria-describedby={waiting?'review-wait':undefined} className="operation-primary" onClick={()=>void decide(current,true)}>
              <Check size={18}/>{busy?'처리 중…':'근무 변경 승인'}</button>
          </footer>
        </>}
    </dialog>
  </>
}
