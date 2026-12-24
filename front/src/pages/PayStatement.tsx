import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FileText, Printer, X } from 'lucide-react'
import { money, paidMinutes, shiftPay, type PayrollRow } from '../operations'
import './payroll.css'

export function duration(minutes:number) {
  const h=Math.floor(minutes/60), m=minutes%60
  return [h ? h+'시간' : '', m ? m+'분' : ''].filter(Boolean).join(' ') || '0분'
}
export const periodLabel=(month:string)=>month.slice(0,4)+'년 '+Number(month.slice(5))+'월'
export const dateTime=(iso:string)=>new Date(iso).toLocaleString('ko-KR',{
  timeZone:'Asia/Seoul',year:'numeric',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'
})

type Props={row:PayrollRow;month:string;closedAt?:string|null}

export function PayStatement(props:Props) {
  const [open,setOpen]=useState(false)
  return <>
    <button type="button" className="pay-action" onClick={()=>setOpen(true)}>
      <FileText size={16}/>{props.closedAt?'기본급 명세서':'명세서 미리보기'}
    </button>
    {open && <StatementDialog {...props} close={()=>setOpen(false)}/>}
  </>
}

function StatementDialog({row,month,closedAt,close}:Props & {close:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const node=dialog.current!
    node.showModal()
    return ()=>node.close()
  },[])
  const rates=new Map<number,{minutes:number;pay:number}>()
  for (const shift of row.entries) {
    const group=rates.get(shift.wage) ?? {minutes:0,pay:0}
    group.minutes+=shift.minutes ?? paidMinutes(shift)
    group.pay+=shift.pay ?? shiftPay(shift)
    rates.set(shift.wage,group)
  }
  const sheet=<div className="statement-sheet">
    <div className="pay-kicker">{periodLabel(month)} · {closedAt?'정산 확정':'미확정 · 미리보기'}</div>
    <h2>{row.person.name}님의 기본급 명세서</h2>
    <div className="pay-total">
      <span>{row.entries.length}회 근무 · 유급 {duration(row.minutes)}</span>
      <strong>{money(row.pay)}</strong>
    </div>
    <h3>시급별 계산 내역</h3>
    {[...rates].map(([rate,group])=><div className="pay-detail" key={rate}>
      <span>{money(rate)} × {duration(group.minutes)}</span><b>{money(group.pay)}</b>
    </div>)}
    <h3>일별 근무 내역</h3>
    {row.entries.map(s=><div key={s.id} className="pay-detail">
      <span><b>{s.date.slice(5).replace('-','/')}</b>　{s.start}–{s.end<=s.start?'익일 ':''}{s.end}
        <small>휴게 {s.breakMinutes}분 · 시급 {money(s.wage)}{s.approvalId?' · 변경 승인':''}</small></span>
      <span><b>{money(s.pay ?? shiftPay(s))}</b><small>{duration(s.minutes ?? paidMinutes(s))}</small></span>
    </div>)}
    <p>휴게시간을 제외하고 근무별로 원 단위 반올림한 기본급 합계입니다. 수당·공제 및 실지급액은 포함하지 않습니다.</p>
    {closedAt && <small>확정일 · {dateTime(closedAt)} (한국 시간)</small>}
  </div>
  return createPortal(<>
    <dialog className="statement-dialog" ref={dialog} onCancel={close} aria-label="기본급 명세서">
      <div className="statement-tools">
        <button type="button" className="pay-action" onClick={()=>window.print()}><Printer size={16}/>인쇄 · PDF 저장</button>
        <button type="button" aria-label="명세서 닫기" className="pay-action" onClick={close}><X size={18}/></button>
      </div>
      {sheet}
    </dialog>
    <div className="statement-print" aria-hidden="true">{sheet}</div>
  </>,document.body)
}
