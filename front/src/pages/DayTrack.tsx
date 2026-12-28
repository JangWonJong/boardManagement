import { useState } from 'react'
import { isDemo, shiftLength, shiftName, useOperations, type Shift } from '../operations'
import { Link } from 'react-router-dom'

const minute = (s:string) => Number(s.slice(0,2))*60 + Number(s.slice(3,5))
const tick = (n:number) => n===1440?'24:00':String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')

export function DayTrack({day,rows,now,onPick,week=false,isNew}:{isNew?:(id:number)=>boolean|undefined;day:string;rows:Shift[];now?:string;onPick:(s:Shift)=>void;week?:boolean}) {
  const [expanded,setExpanded]=useState(false)
  const {staff,presets}=useOperations()
  const prior=new Date(Date.parse(day)-86400000).toISOString().slice(0,10)
  const slots=rows.filter(s=>s.date===day || s.date===prior).map(s=>{
    const start=minute(s.start)-(s.date===day?0:1440)
    const end=start+shiftLength(s.start,s.end)
    return {s,start:Math.max(0,start),end:Math.min(1440,end),lane:0}
  }).filter(v=>v.end>0).sort((a,b)=>a.start-b.start)
  if(!slots.length) return week?<p className="muted">일정 없음</p>:<p className="muted empty-day">
    오늘 등록된 근무가 없습니다.
    {!isDemo && <Link to={staff.length?'/schedule?add=1&date='+day:'/staff'}>{staff.length?'오늘 근무 추가':'직원 등록'}</Link>}
  </p>
  const lanes:number[]=[]
  for(const v of slots){
    const available=lanes.findIndex(n=>n<=v.start)
    v.lane=available<0?lanes.length:available
    lanes[v.lane]=v.end
  }
  const left=week?0:slots[0].start
  const right=week?1440:Math.max(...lanes)
  const pos=(n:number)=>(n-left)*100/(right-left)+'%'
  const marks=week?[0,360,720,1080,1440]:[left,right]
  const gaps:{start:number;end:number}[]=[]
  let cursor=left
  for(const {start,end} of slots){
    if(start>cursor) gaps.push({start:cursor,end:start})
    cursor=Math.max(cursor,end)
    for(const t of [start,end]) if(!week && marks.every(x=>Math.abs(x-t)>(right-left)*.15)) marks.push(t)
  }
  const collapsible=!week && lanes.length>3
  const visibleLanes=collapsible && !expanded?3:lanes.length
  const visibleSlots=slots.filter(v=>v.lane<visibleLanes)
  const current=now?minute(now)+Number(now.slice(6,8))/60:-1
  return <div className={week?'tracks weekly':'tracks'}>
    <div className="ruler">
      {marks.map(t=><small key={t} style={{left:pos(t),transform:t===left?'':t===right?'translateX(-100%)':'translateX(-50%)'}}>{tick(t)}</small>)}
    </div>
    <div className="bars">
      {lanes.slice(0,visibleLanes).map((_,i)=><div className="track" key={i}>
        {!week && i===0 && gaps.map(g=><span key={g.start} style={{left:pos(g.start),width:pos(left+g.end-g.start)}}>{(g.end-g.start)/(right-left)>.14?'미배정':''}</span>)}
        {slots.filter(v=>v.lane===i).map(({s,start,end})=>{
          const name=staff.find(p=>p.id===s.staffId)?.name
          const label=[name,shiftName(s,presets)].filter(Boolean).join(' · ')
          const time=(s.date!==day?'전날 ':'')+s.start+' – '+(s.end<=s.start?'익일 ':'')+s.end
          // Use the part of the shift visible today, including overnight carry-over.
          const progress=Math.min(1,Math.max(0,(current-start)/(end-start)))
          const state=progress===1?'done':current<start?'waiting':'moving'
          const description=label+' '+time+(week?'':' · 근무표 기준 '+Math.floor(progress*100)+'% 경과')
          return <button type="button" className={week?"band tone-"+s.staffId%6:"band"} data-land={isNew?.(s.id)} key={s.id} aria-label={description} title={description}
            style={{left:pos(start),width:pos(left+end-start)}} onClick={()=>onPick(s)}>
            {!week && <span className="piece-lane" data-state={state} aria-hidden="true">
              <span className="trail" style={{width:progress*100+'%'}}/>
              <span className="piece" style={{left:'clamp(min(50%, var(--radius)), '+progress*100+'%, max(50%, 100% - var(--radius)))'}}>
                <svg viewBox="0 0 40 42" aria-hidden="true"><path d="M13 13C5 -3 35 -3 27 13Q50 24 31 26L38 39Q39 42 24 41L20 33L16 41Q1 42 2 39L9 26Q-10 24 13 13Z"/></svg>
              </span>
            </span>}
            {week?<b>{name}</b>:<span className="shift-caption"><b>{label}</b><small>{time}</small></span>}
          </button>
        })}
      </div>)}
      {current>=left && current<right && <div className="marker" style={{left:pos(current)}}><small style={{transform:current<left+.15*(right-left)?'':current>right-.15*(right-left)?'translateX(-100%)':'translateX(-50%)'}}>현재 {now?.slice(0,5)}</small></div>}
    </div>
    {(week || visibleSlots.some(v=>(v.end-v.start)/(right-left)<.32)) && <div className="track-key">{visibleSlots.map(({s})=><button className={week?"tone-"+s.staffId%6:undefined} key={s.id} onClick={()=>onPick(s)}>{staff.find(p=>p.id===s.staffId)?.name} {shiftName(s,presets)} {s.date!==day?'전날 ':''}{s.start}–{s.end<=s.start?'익일 ':''}{s.end}</button>)}</div>}
    {collapsible && <button type="button" className="show-shifts" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
      {expanded?'접기 ↑':'근무 '+(slots.length-visibleSlots.length)+'건 더 보기 ↓'}
    </button>}
  </div>
}
