import { useState } from 'react'
import { ChartGantt, List } from 'lucide-react'
import { dateKey, shiftName, useOperations, type Shift } from '../operations'
import { DayTrack } from './DayTrack'
import './week-roster.css'

type Props = {
  days:Date[]
  shifts:Shift[]
  selected:string
  today:string
  isNew:(id:number)=>boolean|undefined
  onSelect:(day:Date,shift?:Shift)=>void
}

export function WeekRoster({days,shifts,selected,today,isNew,onSelect}:Props){
  const {staff,presets}=useOperations()
  const [timeline,setTimeline]=useState(false)
  const names=new Map(staff.map(p=>[p.id,p.name]))
  const pick=(s:Shift)=>onSelect(new Date(s.date+'T12:00:00'),s)

  return <div className="week-roster">
    <div className="week-heading">
      <span>날짜를 눌러 상세 보기</span>
      <button type="button" onClick={()=>setTimeline(!timeline)}>
        {timeline?<List size={16}/>:<ChartGantt size={16}/>}
        {timeline?'목록으로 보기':'시간대로 보기'}
      </button>
    </div>
    {days.map(d=>{
      const key=dateKey(d)
      const yesterday=dateKey(new Date(d.getFullYear(),d.getMonth(),d.getDate()-1))
      const weekday='일월화수목금토'[d.getDay()]
      const date=(d.getMonth()+1)+'/'+d.getDate()
      const rows=shifts.filter(s=>s.date===key || (s.date===yesterday && s.end<=s.start && s.end!=='00:00'))
        .sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start)||a.staffId-b.staffId)
      return <div key={key} className="week-row" data-selected={key===selected}>
        <button className="week-date" type="button" aria-pressed={key===selected}
          aria-current={key===today?'date':undefined} onClick={()=>onSelect(d)}>
          <strong>{date}</strong><span>{weekday}요일</span>
          {key===today && <small>오늘</small>}
        </button>
        {timeline?<DayTrack day={key} rows={rows} week isNew={isNew} onPick={pick}/>:
          !rows.length?<button type="button" className="week-empty" onClick={()=>onSelect(d)}>등록된 근무 없음</button>:
          <div className="week-shifts">
            {rows.map(s=>{
              const type=shiftName(s,presets)
              const carry=s.date!==key
              const hours=carry?'전날부터 '+s.end+'까지':s.start+' – '+(s.end<=s.start?'익일 ':'')+s.end
              return <button type="button" key={s.id} data-land={isNew(s.id)}
                className={'week-shift tone-'+s.staffId%6} onClick={()=>pick(s)}
                title={[names.get(s.staffId),type,hours,'휴게 '+s.breakMinutes+'분'].filter(Boolean).join(' · ')}>
                <span><b>{names.get(s.staffId)}</b>{type && <small>{type}</small>}</span>
                <time>{hours}</time>
              </button>
            })}
          </div>}
      </div>
    })}
  </div>
}
