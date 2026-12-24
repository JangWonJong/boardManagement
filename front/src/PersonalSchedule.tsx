import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { duration } from './pages/PayStatement'
import { dateKey, money, paidMinutes, shiftName, type ShiftPreset, shiftPay, type PaidShift } from './operations'

const weekdays = [...'일월화수목금토']
const interval = (s: PaidShift) => s.start + '–' + (s.end <= s.start ? '익일 ' : '') + s.end

function ShiftLine({shift, name, showDate = false}: {shift: PaidShift; name:string; showDate?: boolean}) {
  return <div className="line item">
    <div>{showDate && <small>{Number(shift.date.slice(5,7))}월 {Number(shift.date.slice(-2))}일 ({weekdays[new Date(shift.date+'T00:00:00').getDay()]})</small>}
      <strong>{name && name+' · '}{interval(shift)}</strong>
      <small>근무 {duration(shift.minutes ?? paidMinutes(shift))}{shift.breakMinutes > 0 && ' · 휴게 '+shift.breakMinutes+'분'}</small>
    </div>
    <div className="shift-amount"><small>기본급</small><b>{money(shift.pay ?? shiftPay(shift))}</b></div>
  </div>
}

export function PersonalSchedule({month, entries, presets=[]}: {month:string; entries:PaidShift[]; presets?:ShiftPreset[]}) {
  const [year, n] = month.split('-').map(Number)
  const first = new Date(year,n-1,1).getDay()
  const days = new Date(year,n,0).getDate()
  const today = dateKey(new Date())
  const sorted = [...entries].sort((a,b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))
  const byDay = new Map<string,PaidShift[]>()
  for (const s of sorted) byDay.set(s.date, [...(byDay.get(s.date) ?? []), s])
  const [selected,setSelected] = useState(sorted.find(s => s.date >= today)?.date ??
    sorted.at(-1)?.date ?? (today.startsWith(month) ? today : month+'-01'))
  const shifts = byDay.get(selected) ?? []
  const day = Number(selected.slice(-2))

  return <div className="personal-schedule">
    <div className="line">
      <h2>{n}월 근무표</h2>
      <div className="my-key"><span>근무일</span><span>선택한 날</span></div>
    </div>
    <div className="my-calendar">
      {weekdays.map(d => <span key={d}>{d}</span>)}
      {Array.from({length: days}, (_, i) => {
        const date = dateKey(new Date(year,n-1,i+1))
        const items = byDay.get(date) ?? []
        const s = items[0]
        const name = s && shiftName(s,presets)
        return <button key={date} style={i===0 ? {gridColumnStart:first+1} : undefined}
          className={s ? 'has-work' : ''} aria-pressed={selected===date}
          aria-current={date===today ? 'date' : undefined}
          aria-label={n+'월 '+(i+1)+'일 '+(s ? items.map(item => [shiftName(item,presets),interval(item)].filter(Boolean).join(' ')).join(', ') : '근무 없음')}
          onClick={() => setSelected(date)}>
          <b>{i+1}</b>
          {name ? <small className="calendar-name" title={name}>{name}</small> : s && <small>{s.start}<span>{s.end<=s.start?'익일 ':''}{s.end}</span></small>}
          {items.length>1 && <em>+{items.length-1}건</em>}
        </button>
      })}
    </div>
    <div className="calendar-hint">날짜를 선택하면 근무 상세를 볼 수 있어요.</div>
    <div className="my-day" aria-live="polite">
      {!sorted.length ? <p>{n}월에 등록된 근무가 없습니다.</p> : <>
        <strong>{n}월 {day}일 ({weekdays[(first+day-1)%7]}){selected===today && <span className="today-label">오늘</span>}</strong>
        {!shifts.length && <p>등록된 근무가 없습니다.</p>}
        {shifts.map(s => <ShiftLine key={s.id} shift={s} name={shiftName(s,presets)}/>)}
      </>}
    </div>
    {!!sorted.length && <details className="my-list">
      <summary>전체 근무 목록 · {sorted.length}건 <span className="show-list">펼치기</span><span className="hide-list">접기</span><ChevronDown size={17}/></summary>
      {sorted.map(s => <ShiftLine key={s.id} shift={s} name={shiftName(s,presets)} showDate/>)}
    </details>}
  </div>
}
