import { InputSwitch, useDirect } from '../InputOptions'
import { useState } from 'react'
import { dateKey } from '../operations'
import {useFeedback} from '../Feedback'

import { ShiftPresets, weekdays } from './ShiftPresets'
export { weekdays }
export function MonthDays({ dates, onChange, initial, protectSelection=false }: {
  dates: string[]; onChange: (dates: string[]) => void; initial: string; protectSelection?:boolean
}) {
  const {ask}=useFeedback()
  const [month, setMonth] = useState(initial.slice(0,7))
  const [y,m] = month.split('-').map(Number)
  const days = Array.from({length:new Date(y,m,0).getDate()}, (_,i) => new Date(y,m-1,i+1))
  const selected = new Set(dates)
  const mode = useDirect('dates')
  const [raw,setRaw] = useState<string>()
  const listed = dates.filter(d=>d.startsWith(month+'-')).map(d=>Number(d.slice(-2))).join(', ')
  const [invalid,setInvalid] = useState(false)
  function enter(text:string) {
    setRaw(text)
    const next = new Set(dates.filter(d=>!d.startsWith(month+'-')))
    for(const item of text.trim() ? text.split(/[,，]/) : []) {
      const match = item.trim().match(/^(\d{1,2})(?:\s*[-~]\s*(\d{1,2}))?$/)
      const first=Number(match?.[1]), last=Number(match?.[2]??first)
      if(!match || first<1 || last>days.length || last<first){setInvalid(true);return}
      for(let n=first;n<=last;n++) next.add(dateKey(days[n-1]))
    }
    setInvalid(false)
    onChange([...next].sort())
  }
  function reset() {setRaw(undefined);setInvalid(false)}

  function toggle(list: Date[]) {
    const keys = list.map(dateKey)
    const remove = keys.every(key => selected.has(key))
    keys.forEach(key => remove ? selected.delete(key) : selected.add(key))
    onChange([...selected].sort())
  }
  const mask = weekdays.reduce((bits,_,i) => days.filter(d => d.getDay() === i)
    .every(d => selected.has(dateKey(d))) ? bits | (1 << i) : bits, 0)
  async function replaceDates(next:string[]){
    if(protectSelection && dates.some(date=>!next.includes(date)) && !await ask({
      title:'선택한 날짜를 바꿀까요?',detail:'기존 '+dates.length+'일 중 '+dates.filter(date=>!next.includes(date)).length+'일이 선택 해제돼요.',
      cancel:'기존 선택 유지',action:next.length?'날짜 변경':'모두 해제',danger:true}))return
    reset()
    onChange(next)
  }
  function applyWeek(mask: number) {
    const otherMonths = dates.filter(d => !d.startsWith(month+'-'))
    const matching = days.filter(d => mask & (1 << d.getDay())).map(dateKey)
    void replaceDates([...otherMonths, ...matching].sort())
  }
  return <div className="date-pick">
    <InputSwitch title="근무일" direct={mode.direct} choose={next=>{reset();mode.choose(next)}}/>
    <div className="line">
      <button type="button" disabled={invalid} aria-label="선택 달력 이전 달" onClick={() => setMonth(dateKey(new Date(y,m-2,1)).slice(0,7))}>‹</button>
      <strong>{y}년 {m}월</strong>
      <button type="button" disabled={invalid} aria-label="선택 달력 다음 달" onClick={() => setMonth(dateKey(new Date(y,m,1)).slice(0,7))}>›</button>
    </div>
    <ShiftPresets kind="days" mask={days.some(d => selected.has(dateKey(d)) && !(mask & (1 << d.getDay()))) ? 0 : mask}
      apply={applyWeek} hint={m+'월 선택만 바뀝니다. 적용 후 날짜를 개별 조정할 수 있어요.'}/>
    {mode.direct ? <div className="date-text">
      <label>{m}월 근무일 직접 입력
        <input type="text" value={raw ?? listed} placeholder="1, 3, 5-8, 22" autoComplete="off"
          onChange={e=>enter(e.target.value)}
          ref={el=>el?.setCustomValidity(invalid?'올바른 날짜와 범위를 입력해 주세요.':'')}
          onBlur={()=>{if(!invalid)setRaw(undefined)}} aria-invalid={invalid}/>
      </label>
      {invalid ? <small className="entry-warning">1~{days.length}일 사이의 날짜를 오름차순 범위로 입력하세요.</small>
        : <small>쉼표로 구분하고 연속 근무일은 5-8처럼 적으세요. 다른 달의 선택은 유지됩니다.</small>}
    </div> : <>
    <small>요일을 누르면 이 달의 해당 요일을 모두 선택합니다.</small>
    <div className="pick-grid">
      {weekdays.map((w,i) => {
        const list = days.filter(d => d.getDay() === i)
        return <button type="button" key={w} aria-label={w+'요일 전체'} aria-pressed={list.every(d => selected.has(dateKey(d)))} onClick={() => toggle(list)}>{w}</button>
      })}
      {days.map((d,i) => <button type="button" key={i} style={i ? undefined : {gridColumn:d.getDay()+1}}
        aria-label={dateKey(d)} aria-pressed={selected.has(dateKey(d))} onClick={() => toggle([d])}>{i+1}</button>)}
    </div></>}
    <div className="line">
      <strong>총 {dates.length}일 선택</strong>
      <button type="button" onClick={() => {
        if(days.every(d=>selected.has(dateKey(d))))void replaceDates(dates.filter(d=>!d.startsWith(month)))
        else {reset();toggle(days)}
      }}>{days.every(d=>selected.has(dateKey(d))) ? '이 달 선택 해제' : '이 달 전체 선택'}</button>
      <button type="button" onClick={() => void replaceDates([])}>모든 달 선택 해제</button>
    </div>
    {dates.some(d => !d.startsWith(month)) && <small>다른 달에서 선택한 날짜도 포함됩니다.</small>}
  </div>
}
