import { useFeedback } from '../Feedback'
import { useDirect, TimeSwitch, Clocks, Quantity } from '../InputOptions'
import { useEffect, useState, type FormEvent } from 'react'
import { api, dateKey, hours, money, paidMinutes, shiftLength, shiftPay, useOperations, type Shift } from '../operations'
import { ShiftPresets, weekdays } from './ShiftPresets'

type Times = Pick<Shift,'start'|'end'|'breakMinutes'>
export type Weekly = Times & {weekday:number;staffId:number}
export type Planned = Times & {staffId:number;date:string}
export type Preview = { rows: Planned[]; note?: string; copy?: Shift }

export function generate(month:string, source:Weekly[] | Shift[], saved:Shift[], previous:boolean):Preview {
  const [y,m]=month.split('-').map(Number)
  const prior = dateKey(new Date(y,m-2,1)).slice(0,7)
  const rows:Planned[]=[]
  let missing=0, existing=0
  function add(d:Date, item:Weekly | Shift) {
    if(d.getMonth()!==m-1) {missing++;return}
    const date=dateKey(d)
    const {staffId,start,end,breakMinutes}=item
    if(saved.some(s=>s.date===date && s.staffId===staffId && s.start===start && s.end===end && s.breakMinutes===breakMinutes)){
      existing++
      return
    }
    rows.push({date,staffId,start,end,breakMinutes})
  }
  for(const item of source){
    if('date' in item){
      const old=new Date(item.date+'T12:00:00')
      if(!item.date.startsWith(prior)) continue
      const first=1+(old.getDay()-new Date(y,m-1,1).getDay()+7)%7
      add(new Date(y,m-1,first+7*Math.floor((old.getDate()-1)/7)),item)
    }else{
      for(let i=1;i<=new Date(y,m,0).getDate();i++){
        const day=new Date(y,m-1,i)
        if(day.getDay()===item.weekday) add(day,item)
      }
    }
  }
  const note = (previous
    ? Number(prior.slice(5))+'월 근무를 '+m+'월의 같은 순서의 요일로 복사합니다. 예를 들어 첫째 월요일은 첫째 월요일로 옮깁니다.'
    : '매주 일하는 요일과 시간으로 '+m+'월 근무표를 미리 봅니다.') +
    (existing?' 이미 등록된 근무 '+existing+'건 제외.':'') +
    (missing?' '+m+'월에 없는 다섯째 요일 '+missing+'건 제외.':'')
  return {rows:rows.sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start)),note}
}

function CalendarImport({id,month,apply}:{id:number;month:string;apply:(rows:Weekly[])=>void}) {
  const {shifts}=useOperations()
  const source=shifts.filter(s=>s.staffId===id)
  const months=[...new Set(source.map(s=>s.date.slice(0,7)))].sort().reverse()
  const [from,setFrom]=useState(months.includes(month) ? month : months[0])
  const [choices,setChoices]=useState<Record<number,string>>({})
  if (!months.length) return <small>가져올 일정이 없습니다. 아래에서 요일과 시간을 선택하세요.</small>
  const rows=source.filter(s=>s.date.startsWith(from))
  const groups=weekdays.map((_,i)=>{
    const times=new Map<string,{row:Weekly;count:number}>()
    for(const s of rows){
      if(new Date(s.date+'T12:00:00').getDay()!==i) continue
      const {start,end,breakMinutes}=s
      const key=start+'–'+(end<=start?'익일 ':'')+end+' · 휴게 '+breakMinutes+'분'
      times.set(key,{row:{staffId:id,weekday:i,start,end,breakMinutes},count:(times.get(key)?.count??0)+1})
    }
    return [...times]
  })
  const missing=groups.some((group,i)=>group.length>1 && !choices[i])
  const proposed=groups.flatMap((group,i)=>{
    const match=group.length===1 ? group[0] : group.find(([name])=>name===choices[i])
    return match ? [match[1].row] : []
  })
  return <div className="calendar-import">
    <div className="line">
      <label>기존 근무표
        <select value={from} onChange={e=>{setFrom(e.target.value);setChoices({})}}>
          {months.map(m=><option key={m} value={m}>{m.slice(0,4)}년 {Number(m.slice(5))}월</option>)}
        </select>
      </label>
      <button type="button" className="secondary" disabled={missing || !proposed.length} onClick={()=>apply(proposed)}>요일·시간 불러오기</button>
    </div>
    <small>총 {rows.length}건 · {groups.flatMap((g,i)=>g.length?[weekdays[i]]:[]).join('·')}요일 · 한 번만 근무한 요일도 포함됩니다.</small>
    {groups.map((group,i)=>group.length>1 && <label key={i}>{weekdays[i]}요일 근무가 여러 종류입니다. 반복할 시간을 선택하세요.
      <select value={choices[i]??''} onChange={e=>setChoices({...choices,[i]:e.target.value})}>
        <option value="">시간 선택</option>
        {group.map(([key,v])=><option key={key} value={key}>{key} ({v.count}건)</option>)}
        <option value="skip">이 요일 제외</option>
      </select>
    </label>)}
  </div>
}

export function PatternEditor({month,person,close}:{month:string;person:number;close:(text?:string)=>void}){
  const { ask } = useFeedback()
  const modeTime=useDirect('time')
  const {staff}=useOperations()
  const [id,setId]=useState(person||staff[0].id)
  const [days,setDays]=useState<Weekly[]>([])
  const [savedCount,setSavedCount]=useState(0)
  const [imported,setImported]=useState(false)
  const [pending,setPending]=useState(true)
  const [error,setError]=useState('')
  const [dirty,setDirty]=useState(false)
  useEffect(()=>{
    let active=true
    api<Weekly[]>('/patterns').then(all=>{
      if(active) {const rows=all.filter(d=>d.staffId===id);setDays(rows);setSavedCount(rows.length);setPending(false)}
    }).catch(()=>{if(active)setError('정기 근무를 불러오지 못했습니다. 다시 열어 주세요.')})
    return ()=>{active=false}
  },[id])
  const change=(next:Weekly[])=>{setImported(false);setDays(next);setDirty(true);setError('')}
  const discard=()=>!dirty || ask({title:'수정을 그만둘까요?',detail:'변경한 요일과 시간이 저장되지 않습니다.',action:'저장 없이 이동',danger:true})
  async function save(e:FormEvent){
    e.preventDefault()
    if(pending || !dirty || (!days.length && !savedCount)) return
    if(days.some(d=>shiftLength(d.start,d.end)<=d.breakMinutes)) return setError('휴게시간은 근무시간보다 짧아야 합니다.')
    if(!days.length && !await ask({title:'정기 근무를 지울까요?',detail:'기존 일정은 유지됩니다.',action:'설정 삭제',danger:true})) return
    setPending(true)
    try{
      await api('/patterns/'+id,'PUT',{days:days.map(({weekday,start,end,breakMinutes})=>({weekday,start,end,breakMinutes}))})
      close(days.length ? '정기 근무를 저장했습니다. 원하는 달로 이동해 ‘근무표 만들기’를 누르면 등록 전에 일정을 확인할 수 있습니다.' : '정기 근무 설정을 지웠습니다. 기존 일정은 유지됩니다.')
    }catch(err){setError(err instanceof Error?err.message:'저장 실패');setPending(false)}
  }
  return <section className="panel planner">
    <div className="line"><h3>정기 근무 설정</h3><button className="secondary" disabled={pending&&dirty} onClick={async ()=>{if(await discard())close()}}>닫기</button></div>
    <p className="muted">매주 반복할 요일과 시간을 저장합니다. 기존 달력은 바뀌지 않으며, 저장 후 ‘근무표 만들기’에서 일정을 추가할 수 있어요.</p>
    <form className="operation-form" onSubmit={save}>
      <label>직원<select value={id} disabled={pending} onChange={async e=>{
        const nextId=Number(e.target.value)
        if(!await discard()) return
        setDirty(false);setImported(false);setPending(true);setDays([]);setError('');setId(nextId)
      }}>{staff.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      {pending && !dirty && <p role="status">{error || '정기 근무를 불러오는 중…'}</p>}
      {!pending && <div className="pattern-source">
        <strong role="status">{imported ? '근무표에서 불러왔어요. 요일과 시간을 확인한 뒤 저장하세요.' :
          dirty ? '아직 저장하지 않은 변경 사항이 있어요.' :
          savedCount ? '저장된 정기 근무 · 주 '+savedCount+'일' : '저장된 정기 근무가 없습니다.'}</strong>
        <CalendarImport key={id} id={id} month={month} apply={async next=>{
          if ((dirty || savedCount) && !await ask({title:'기존 근무표에서 불러올까요?',detail:'화면의 요일과 시간을 교체합니다. 저장하기 전까지 정기 설정과 달력은 변경되지 않습니다.',action:'불러오기'})) return
          change(next);setImported(true)
        }}/>
      </div>}
      <ShiftPresets kind="days" disabled={pending} mask={days.reduce((mask,d) => mask | (1 << d.weekday),0)}
        hint="같은 요일의 시간은 유지됩니다. 새 요일은 마지막으로 선택한 시간을 사용합니다."
        apply={mask => change(weekdays.flatMap((_,weekday) => mask & (1 << weekday)
          ? [days.find(d=>d.weekday===weekday) ?? { ...(days.at(-1) ?? {start:'18:00',end:'23:00',breakMinutes:0}), staffId:id, weekday }]
          : []))}/>
      <ShiftPresets kind="time" value={days.length && days.every(d=>d.start===days[0].start && d.end===days[0].end && d.breakMinutes===days[0].breakMinutes)
        ? {...days[0],breakMinutes:String(days[0].breakMinutes)} : undefined} disabled={pending || !days.length} hint="선택한 모든 요일에 적용한 후 각 요일을 따로 수정할 수 있어요."
        apply={hours => change(days.map(d => ({...d,...hours,breakMinutes:Number(hours.breakMinutes)})))}/>
      <TimeSwitch {...modeTime}/>
      {weekdays.map((w,i)=>{
        const row=days.find(d=>d.weekday===i)
        const update=(v:Partial<Times>)=>change(days.map(d=>d.weekday===i?{...d,...v}:d))
        return <div className="pattern-day" key={w}>
          <label className="operation-checkbox"><input type="checkbox" disabled={pending} checked={!!row}
            onChange={()=>change(row?days.filter(d=>d!==row):[...days,{...(days.at(-1)??{start:'18:00',end:'23:00',breakMinutes:0}),staffId:id,weekday:i}])}/>{w}요일</label>
          {row && <div className="planner-times">
            <Clocks direct={modeTime.direct} times={row} update={update}/>
            <Quantity compact value={row.breakMinutes<0?'':String(row.breakMinutes)}
              change={v=>update({breakMinutes:v===''?-1:Number(v)})}/>
          </div>}
        </div>
      })}
      <small>새로 선택한 요일은 직전에 선택한 요일의 시간을 가져옵니다. 퇴근이 출근보다 이르거나 같으면 다음 날로 계산합니다.</small>
      {!pending && error && <p role="alert">{error}</p>}
      <button disabled={pending||!dirty||(!days.length&&!savedCount)} className="operation-primary">{days.length ? '주 '+days.length+'일 정기 근무 저장' : savedCount ? '정기 근무 설정 삭제' : '근무 요일을 선택하세요'}</button>
    </form>
  </section>
}

export function BulkEdit({rows,month,close}:{rows:Shift[];month:string;close:(message?:string)=>void}){
  const { ask } = useFeedback()
  const modeTime=useDirect('time')
  const {staff,mutate,loading}=useOperations()
  const [selection,setSelection]=useState<number[]>([])
  const [error,setError]=useState('')
  const chosen=rows.filter(r=>selection.includes(r.id))
  const [time,setTime]=useState<Times>({start:rows[0].start,end:rows[0].end,breakMinutes:rows[0].breakMinutes})
  const select=(items:number[])=>{setError('');setSelection(items)}
  const changed=chosen.map(r=>({...r,...time}))
  const invalid=time.breakMinutes<0 || !(shiftLength(time.start,time.end)>time.breakMinutes)
  async function submit(action:'UPDATE'|'DELETE'){
    if(!chosen.length || loading || chosen.length>300) return
    const verb=action==='DELETE'?'삭제':'시간 변경'
    if(!await ask({title:'근무 '+chosen.length+'건 '+verb, action:verb, danger:action==='DELETE',
      detail:month+' · '+(action==='DELETE'?'삭제 후에는 복구할 수 없습니다.':time.start+'–'+time.end+' · 휴게 '+time.breakMinutes+'분으로 일괄 변경합니다.')
    })) return
    const err=await mutate('/shifts/selection','POST',{action,rows:chosen,...(action==='UPDATE'?time:{})})
    if(err) setError(err)
    else close(chosen.length+'건 '+verb+' 완료')
  }
  return <section className="panel planner">
    <div className="line"><h3>{Number(month.slice(5))}월 근무 수정·삭제</h3><button className="secondary" disabled={loading} onClick={()=>close()}>닫기</button></div>
    <p className="muted">현재 필터에 해당하는 일정만 표시합니다. 변경 신청이 대기 중이거나 승인된 근무는 수정할 수 없고, 신청 이력이 있는 근무는 삭제할 수 없습니다.</p>
    <label className="bulk-row"><input type="checkbox" checked={chosen.length===rows.length} onChange={e=>select(e.target.checked?rows.map(r=>r.id):[])}/>전체 선택 · {chosen.length}/{rows.length}건</label>
    <div className="batch-items">{rows.map(r=><label className="bulk-row" key={r.id}>
      <input type="checkbox" checked={selection.includes(r.id)} onChange={e=>select(e.target.checked?[...selection,r.id]:selection.filter(id=>id!==r.id))}/>
      <span>{r.date.slice(5)} · {staff.find(s=>s.id===r.staffId)?.name}</span>
      <small>{r.start}–{r.end} · 휴게 {r.breakMinutes}분</small>
    </label>)}</div>
    <form className="operation-form" onSubmit={e=>{e.preventDefault();void submit('UPDATE')}}>
      <ShiftPresets kind="time" value={{...time,breakMinutes:String(time.breakMinutes)}}
        apply={hours => setTime({...hours,breakMinutes:Number(hours.breakMinutes)})}/>
      <TimeSwitch {...modeTime}/>
      <div className="planner-times">
        <Clocks direct={modeTime.direct} times={time} update={part=>setTime({...time,...part})}/>
        <Quantity compact value={time.breakMinutes<0?'':String(time.breakMinutes)}
          change={v=>setTime({...time,breakMinutes:v===''?-1:Number(v)})}/>
      </div>
      {chosen.length>0 && <p className="muted">{invalid?'시간과 휴게시간을 확인하세요.':'변경 후 '+hours(changed.reduce((n,r)=>n+paidMinutes(r),0))+' · 예상 기본급 '+money(changed.reduce((n,r)=>n+shiftPay(r),0))}</p>}
      {error && <p role="alert">{error}</p>}
      {chosen.length>300 && <p role="alert">한 번에 300건까지 선택해 주세요.</p>}
      <div className="operation-actions">
        <button className="operation-primary" disabled={loading||!chosen.length||invalid||chosen.length>300}>{chosen.length ? '선택한 '+chosen.length+'건 시간 변경' : '근무시간 변경'}</button>
        <button type="button" className="secondary danger" disabled={loading||!chosen.length||chosen.length>300} onClick={()=>submit('DELETE')}>{chosen.length ? '선택한 '+chosen.length+'건 삭제' : '근무 삭제'}</button>
      </div>
    </form>
  </section>
}
