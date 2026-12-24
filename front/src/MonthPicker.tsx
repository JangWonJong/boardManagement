import { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { storeToday } from './operations'
import './month-picker.css'

type Props = { label:string; value:string; disabled?:boolean; onChange:(month:string)=>void }

export function MonthPicker({label,value,disabled,onChange}:Props){
  const id=useId()
  const trigger=useRef<HTMLButtonElement>(null)
  const dialog=useRef<HTMLDialogElement>(null)
  const [year,setYear]=useState<number|null>(null)
  const [selectedYear,selectedMonth]=value.split('-').map(Number)
  const current=storeToday().slice(0,7)
  const open=year!==null

  useLayoutEffect(()=>{
    if(!open) return
    const panel=dialog.current!
    const button=trigger.current!
    function position(){
      const rect=button.getBoundingClientRect()
      const compact=window.innerWidth<600
      const left=compact?(innerWidth-panel.offsetWidth)/2:rect.left
      const top=compact?(innerHeight-panel.offsetHeight)/2:rect.bottom+8
      panel.style.left=Math.max(12,Math.min(left,innerWidth-panel.offsetWidth-12))+'px'
      panel.style.top=Math.max(12,Math.min(top,innerHeight-panel.offsetHeight-12))+'px'
    }
    panel.showModal()
    position()
    panel.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({preventScroll:true})
    window.addEventListener('resize',position)
    return ()=>{
      window.removeEventListener('resize',position)
      panel.close()
    }
  },[open])

  function choose(month:string){
    dialog.current?.close()
    if(month!==value && !disabled) onChange(month)
  }

  return <>
    <button type="button" className="month-trigger" ref={trigger} disabled={disabled}
      aria-label={label+' '+selectedYear+'년 '+selectedMonth+'월'} aria-haspopup="dialog"
      aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>setYear(selectedYear)}>
      <CalendarDays size={17}/>{selectedYear}년 {selectedMonth}월<ChevronDown size={15}/>
    </button>
    {year!==null && createPortal(<dialog className="month-picker" id={id} ref={dialog} aria-label={label+' 선택'}
      onClose={()=>setYear(null)} onClick={e=>{if(e.target===e.currentTarget) dialog.current?.close()}}>
      <div className="month-sheet">
        <div className="year-step">
          <button aria-label="이전 연도" disabled={year<=1} onClick={()=>setYear(year-1)}><ChevronLeft size={18}/></button>
          <strong aria-live="polite">{year}년</strong>
          <button aria-label="다음 연도" disabled={year>=9999} onClick={()=>setYear(year+1)}><ChevronRight size={18}/></button>
        </div>
        <div className="month-grid" onKeyDown={e=>{
          const step:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-3,ArrowDown:3}
          if(!step[e.key]) return
          e.preventDefault()
          const cells=Array.from(e.currentTarget.querySelectorAll('button'))
          cells[cells.indexOf(e.target as HTMLButtonElement)+step[e.key]]?.focus()
        }}>
          {Array.from({length:12},(_,i)=>{
            const month=String(year).padStart(4,'0')+'-'+String(i+1).padStart(2,'0')
            return <button key={i} aria-pressed={month===value} aria-current={month===current?'date':undefined}
              onClick={()=>choose(month)}>{i+1}월</button>
          })}
        </div>
        <div className="month-footer">
          <button onClick={()=>choose(current)}><CalendarDays size={15}/>이번 달</button>
          <button onClick={()=>dialog.current?.close()}><X size={15}/>닫기</button>
        </div>
      </div>
    </dialog>,document.body)}
  </>
}
