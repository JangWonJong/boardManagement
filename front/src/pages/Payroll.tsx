import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import {MonthPicker} from '../MonthPicker'
import {Loading} from '../Loading'
import { HolidayReview } from './HolidayReview'

import { useFeedback } from '../Feedback'
import { PayStatement, duration, dateTime, periodLabel } from './PayStatement'
import { api, holidayPay, needsReview, isDemo, storeToday, money, paidMinutes, shiftPay, type PayrollRow } from '../operations'

type Revision = { id:number; closedAt:string; closedBy:string; reopenedAt:string|null; reopenedBy:string|null; reopenReason:string|null }
type Payment = {id:number;staffId:number;paid:boolean;recordedAt:string;recordedBy:string;reason?:string}
type Review = { payments?:Payment[]; rows:PayrollRow[]; pending:number; unfinished:number; revisions:Revision[] }

import {download} from '../download'
import {Link,useSearchParams} from 'react-router-dom'
export function Payroll() {
  const [params]=useSearchParams()
  const {ask,toast} = useFeedback()
  const [month,setMonth] = useState(()=>storeToday().slice(0,7))
  const [result,setResult] = useState<Review & {month:string}>()
  const [error,setError] = useState('')
  const [editing,setEditing]=useState<number>()
  const [busy,setBusy] = useState(false)
  const [refresh,setRefresh] = useState(0)
  const data = result?.month === month ? result : undefined
  const ready = !!data
  const totals = data?.rows ?? []
  const latest = data?.revisions[0]
  const closedAt = latest && !latest.reopenedAt ? latest.closedAt : null
  const amount = totals.reduce((n,r)=>n+r.pay,0)
  const people = totals.filter(r=>r.pay>0).length
  const unreviewed=totals.filter(needsReview).length
  const allowance=totals.reduce((sum,row)=>sum+holidayPay(row),0)
  const payments = data?.payments ?? []
  const paidCount = totals.filter(row=>payments.find(p=>p.staffId===row.person.id)?.paid).length
  const lastEnd=totals.flatMap(r=>r.entries.map(s=>{
    const day=new Date(Date.parse(s.date)+(s.end<=s.start?86400000:0))
    return day.toISOString().slice(0,10)+' '+s.end
  })).sort().at(-1)
  const blocks = [unreviewed && '주휴 검토 필요 '+unreviewed+'명',!people && '등록된 근무가 없습니다.', data?.pending && '승인 대기 '+data.pending+'건',
    data?.unfinished && '끝나지 않은 근무 '+data.unfinished+'건'+(lastEnd?' · 마지막 퇴근 '+lastEnd:'')].filter(Boolean).join(' · ')

  useEffect(()=>{
    let active = true
    setResult(undefined)
    setError('')
    const request = isDemo ? api<PayrollRow[]>('/payroll?month='+month)
      .then(rows=>({rows,pending:0,unfinished:0,revisions:[]})) : api<Review>('/payroll/review?month='+month)
    request.then(review=>{ if(active) setResult({...review,month}) })
      .catch(()=>{ if(active) setError('급여 집계를 불러올 수 없습니다. 다시 시도해 주세요.') })
    return ()=>{active=false}
  },[month,refresh])

  async function changeClosing() {
    if (!data || busy || isDemo) return
    const action = closedAt ? '확정 해제' : '정산 확정'
    const answer = await ask({
      title:periodLabel(month)+' '+action,
      detail: closedAt ? '이 달의 근무와 시급을 다시 수정할 수 있습니다. 기존 확정 내용과 해제 사유는 기록에 남습니다.' :
        people+'명 · 기본급과 주휴수당 '+money(amount)+'\n확정 후 이 달의 근무 등록·수정·삭제와 급여에 영향을 주는 시급 변경이 제한됩니다.',
      action, danger:!!closedAt, reason:!!closedAt, reasonLabel:'확정 해제 사유'
    })
    if(!answer) return
    setBusy(true)
    const revision = latest?.id ?? 0
    try {
      await api('/payroll/'+(closedAt?'reopen':'close')+'?month='+month,'POST',
        closedAt ? {revision,reason:answer} : {revision,rows:totals})
      toast(periodLabel(month)+' '+action+' 완료')
      setRefresh(n=>n+1)
    } catch(e) {
      setError(e instanceof Error ? e.message : '처리하지 못했습니다. 다시 조회해 주세요.')
    } finally { setBusy(false) }
  }

  async function recordPayment(row:PayrollRow, last?:Payment) {
    if (!closedAt || !latest || busy || isDemo) return
    const paid=!last?.paid
    const action=paid?'지급 완료로 기록':'지급 기록 취소'
    const answer=await ask({
      title:row.person.name+' · '+action,
      detail:periodLabel(month)+' 확정 급여 '+money(row.pay)+'\n'+(paid
        ? '실제 지급을 마친 경우에만 기록하세요. 이 버튼으로 송금되지는 않습니다.'
        : '기록을 지급 대기로 되돌립니다. 실제 송금은 취소되지 않습니다.'),
      action,reason:!paid,reasonLabel:'기록 취소 사유',danger:!paid
    })
    if(!answer) return
    setBusy(true)
    try {
      await api('/payroll/payment?month='+month,'POST',{revision:latest.id,staffId:row.person.id,
        paid,previousId:last?.id??0,reason:paid?null:answer})
      toast(row.person.name+' · '+action+' 처리했습니다.')
      setRefresh(v=>v+1)
    } catch(e) {
      const message=e instanceof Error?e.message:'지급 상태를 저장하지 못했습니다.'
      setError(message)
      toast(message,true)
    } finally {setBusy(false)}
  }

  function exportCsv() {
    const rows = [
      ['직원', '근무 횟수', '유급 근무시간', '기본급(원)','주휴수당(원)','주휴 검토',closedAt ? '확정 급여(원)' : '예상 급여(원)', '지급 상태'],
      ...totals.map(row => { const {person,entries,minutes,pay}=row; return [
        /^[\s]*[=+@-]/.test(person.name) ? "'" + person.name : person.name,
        entries.length, (minutes / 60).toFixed(2), pay-holidayPay(row), holidayPay(row), row.holiday && !needsReview(row)?'검토 완료':closedAt?'기존 정산':needsReview(row)?'검토 필요':'-',pay, !pay?'대상 없음':!closedAt?'미확정':payments.find(p=>p.staffId===person.id)?.paid?'지급 완료':'지급 대기',
      ]}),
    ]
    const csv = rows.map(row => row.map(value => '"' + String(value).replace(/"/g, '""') + '"').join(',')).join('\r\n')
    download('\uFEFF' + csv, 'text/csv;charset=utf-8', '급여집계_' + month + '.csv')
  }

  return (
    <>
      <div className="line management-heading">
        <h2>급여 관리</h2>
        <div className="operation-month">집계 월<MonthPicker label="집계 월" disabled={busy || !!editing} value={month} onChange={setMonth}/></div>
      </div>
      {!ready && !error ? <Loading compact label="급여 집계 중"/> : <div className="plan-stats">
        <div><span>근무 직원</span><strong>{ready ? totals.filter(row => row.entries.length).length+'명' : '–'}</strong></div>
        <div><span>근무 횟수</span><strong>{ready ? totals.reduce((n, row) => n + row.entries.length, 0)+'회' : '–'}</strong></div>
        <div><span>유급 근무시간</span><strong>{ready ? duration(totals.reduce((n, row) => n + row.minutes, 0)) : '–'}</strong></div>
        <div><span>{closedAt?'확정 급여 합계':'예상 급여 합계'}</span><strong>{ready ? money(amount) : error || '집계 불러오는 중…'}</strong></div>
      </div>}
      {!isDemo && ready && <p className="holiday-total">기본급 {money(amount-allowance)} · 주휴수당 {money(allowance)}
        {!closedAt && unreviewed>0 && <strong> · 미검토분 제외</strong>}
        {closedAt && !totals.some(r=>r.holiday) && ' · 주휴 도입 전 기본급 정산'}
      </p>}
      <div className="paper-tools">
        <Link to={'/schedule?date='+month+'-01'}>근무표 확인</Link>
        <button className="secondary" disabled={!ready} onClick={exportCsv}><Download size={16}/> 급여표 다운로드</button>
      </div>
      {!isDemo && ready && <ol className="pay-steps">
        {['근무 확인','주휴 검토','정산 확정','명세서·지급'].map((name,i)=><li key={name} aria-current={(closedAt?3:!people||data?.pending||data?.unfinished?0:unreviewed?1:2)===i?'step':undefined}>{i+1} {name}</li>)}
      </ol>}
      {!isDemo && <section className="panel pay-close">
        <div className="pay-status">
          <div>
            <h3>{periodLabel(month)} 정산 <span data-closed={!!closedAt}>{closedAt?'확정':ready?'미확정':'조회 중'}</span></h3>
            <p>{closedAt ? dateTime(closedAt)+' 확정 · 근무 기록이 잠겨 있습니다.' :
              blocks && ready ? blocks : '정산을 확정하면 근무 내역이 잠깁니다. 실제 급여 지급은 별도로 진행하세요.'}</p>
          </div>
          <div className="pay-buttons">
            <button type="button" className="pay-action" disabled={busy || !!editing} onClick={()=>setRefresh(n=>n+1)}>새로고침</button>
            <button type="button" className={closedAt?'pay-action':'operation-primary'}
              disabled={!ready || busy || !!error || !!editing || paidCount>0 || (!closedAt && !!blocks)} onClick={changeClosing}>
              {busy?'처리 중…':closedAt?'확정 해제':'정산 확정'}
            </button>
          </div>
        </div>
        {!closedAt && !!data?.pending && <Link to="/">홈에서 근무 변경 요청 검토 →</Link>}
          {closedAt && <div className="payment-progress">
          <strong>지급 완료 {paidCount}명 · 지급 대기 {people-paidCount}명</strong>
          <p>{paidCount?'지급 완료 기록이 있는 동안 정산을 해제할 수 없습니다.':'실제 송금 후 직원별 내역에서 지급 완료를 기록하세요.'}</p>
        </div>}
        {error && <p role="alert">{error}</p>}
        {data && data.revisions.length>0 && <details>
          <summary>정산 이력 · {data.revisions.length}회</summary>
          {data.revisions.map(r=><div className="pay-log" key={r.id}>
            <b>{dateTime(r.closedAt)} 확정 · {r.closedBy}</b>
            {r.reopenedAt && <p>{dateTime(r.reopenedAt)} 해제 · {r.reopenedBy}<br/>{r.reopenReason}</p>}
          </div>)}
        </details>}
      </section>}
      <section className="panel">
        <h3>직원별 {closedAt?'확정 급여':'예상 급여'}</h3>
        {ready && totals.length>0 && <p className="muted">직원 이름을 눌러 주휴수당과 명세서를 확인하세요. 지난달에 일하고 이달에 주휴일이 오는 직원도 확인하세요.</p>}
        {ready && totals.length === 0 && <p className="empty">등록된 직원이 없습니다.</p>}
        {totals.map(row => {
          const {person,entries,minutes,pay}=row
          const log=payments.filter(p=>p.staffId===person.id)
          const last=log[0]
          return (
          <details className="payroll-person" key={person.id} open={params.get("staff")===String(person.id)||undefined}>
            <summary>{person.name} · {entries.length}회 · {duration(minutes)} · <strong>{money(pay)}</strong>
              {!closedAt && !isDemo && needsReview(row) && <span className="payment-badge">{row.holiday?.stale?'주휴 재검토':'주휴 검토 필요'}</span>}
              {closedAt && pay>0 && <span className="payment-badge" data-paid={!!last?.paid}>{last?.paid?'지급 완료':'지급 대기'}</span>}
            </summary>
            {!isDemo && <div className="holiday-status">
              <span>기본급 {money(pay-holidayPay(row))} · 주휴수당 {money(holidayPay(row))}</span>
              {!closedAt && <button className="secondary" disabled={busy || (!!editing && editing!==person.id)}
                onClick={()=>setEditing(editing===person.id?undefined:person.id)}>{editing===person.id?'검토 닫기':'주휴수당 검토'}</button>}
            </div>}
            {!closedAt && editing===person.id && <HolidayReview row={row} month={month} done={()=>{setEditing(undefined);setRefresh(n=>n+1)}}/>}
            {closedAt && pay>0 && <div className="payment-controls">
              <button className={last?.paid?'pay-action':'operation-primary'} disabled={busy || !!error} onClick={()=>recordPayment(row,last)}>
                {last?.paid?'지급 기록 취소':'지급 완료로 기록'}
              </button>
              {log.map(p=><small key={p.id}>{dateTime(p.recordedAt)} · {p.recordedBy} · {p.paid?'지급 완료 기록':'기록 취소 · '+p.reason}</small>)}
            </div>}
            {(!!entries.length || pay>0) && <PayStatement row={row} month={month} closedAt={closedAt}/>}
            {entries.length === 0 && <p className="muted">선택한 달의 근무 기록이 없습니다.</p>}
            {entries.map(shift => (
              <div className="operation-row" key={shift.id}>
                <span>{closedAt?shift.date:<Link to={'/schedule?date='+shift.date+'&staff='+person.id}>{shift.date}</Link>}{shift.approvalId?' · 변경 승인':''} · {shift.start}–{shift.end<=shift.start?'익일 ':''}{shift.end}<small>{duration(shift.minutes ?? paidMinutes(shift))} · 적용 시급 {money(shift.wage)}</small></span>
                <strong>{money(shift.pay ?? shiftPay(shift))}</strong>
              </div>
            ))}
          </details>
        )})}
        <p className="muted">출근일 기준 기본급과 주휴일 기준 검토된 주휴수당입니다. 그 외 수당과 공제는 제외됩니다.</p>
      </section>
    </>
  )
}
