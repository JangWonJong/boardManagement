import {breakNotice} from '../checks'
import { useFeedback } from '../Feedback'
import { Clocks, Quantity } from '../InputOptions'
import { useEffect, useState, type FormEvent } from 'react'
import { api, dateKey, shiftName, hours, money, paidMinutes, shiftLength, shiftPay, useOperations, type Shift } from '../operations'
import { ShiftPresets, weekdays } from './ShiftPresets'
import { useOwnerDrafts, useScheduleGroup } from '../OwnerDrafts'
import { duration } from './PayStatement'

type Times = Pick<Shift,'start'|'end'|'breakMinutes'>
export type Weekly = Times & {weekday:number;staffId:number}
export type Planned = Times & {staffId:number;date:string}
export type Preview = { rows: Planned[]; note?: string; copy?: Shift; excel?: boolean }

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
  const {staff}=useOperations()
  const {items}=useOwnerDrafts()
  const [resume,setResume]=useState(()=>items.scheduleGroup as {id:number;days:Weekly[]}|undefined)
  const [id,setId]=useState(resume?.id||person||staff[0]?.id)
  const [days,setDays]=useState<Weekly[]>(resume?.days??[])
  const [savedCount,setSavedCount]=useState(0)
  const [imported,setImported]=useState(false)
  const [pending,setPending]=useState(true)
  const [error,setError]=useState('')
  const [dirty,setDirty]=useState(!!resume)
  useScheduleGroup(dirty?{mode:'pattern',id,days,month}:undefined)
  const [retry,setRetry]=useState(0)
  useEffect(()=>{
    let active=true
    api<Weekly[]>('/patterns').then(all=>{
      if(active) {const rows=all.filter(d=>d.staffId===id);if(!resume)setDays(rows);setSavedCount(rows.length);setPending(false)}
    }).catch(()=>{if(active)setError('정기 근무를 불러오지 못했습니다.')})
    return ()=>{active=false}
  },[id,resume,retry])
  const change=(next:Weekly[])=>{setImported(false);setDays(next);setDirty(true);setError('')}
  const discard=()=>!dirty || ask({title:'수정을 그만둘까요?',detail:'변경한 요일과 시간이 저장되지 않습니다.',action:'저장 없이 이동',danger:true})
  async function save(e:FormEvent){
    e.preventDefault()
    if(pending || !dirty || (!days.length && !savedCount)) return
    if(!staff.some(person=>person.id===id))return setError('등록된 직원을 다시 선택해 주세요.')
    if(days.some(d=>shiftLength(d.start,d.end)<=d.breakMinutes)) return setError('휴게시간은 근무시간보다 짧아야 합니다.')
    if(!days.length && !await ask({title:'정기 근무를 지울까요?',detail:'기존 일정은 유지됩니다.',action:'설정 삭제',danger:true})) return
    setPending(true)
    try{
      await api('/patterns/'+id,'PUT',{days:days.map(({weekday,start,end,breakMinutes})=>({weekday,start,end,breakMinutes}))})
      close(days.length ? '정기 근무를 저장했어요. 원하는 달에서 ‘월간 근무표 만들기’를 눌러 일정을 등록하세요.' : '정기 근무 설정을 지웠습니다. 기존 일정은 유지됩니다.')
    }catch(err){setError(err instanceof Error?err.message:'저장 실패');setPending(false)}
  }
  return <section className="panel planner">
    <div className="line"><h3>정기 근무 설정</h3><button className="secondary" disabled={pending&&dirty&&!error} onClick={async ()=>{if(await discard())close()}}>닫기</button></div>
    {pending && error && <button className="secondary" onClick={()=>{setError('');setRetry(n=>n+1)}}>정기 근무 다시 조회</button>}
    <p className="muted">매주 일할 요일과 시간을 저장해요. 달력에 등록하려면 ‘월간 근무표 만들기’에서 정기 근무를 선택하세요.</p>
    <form className="operation-form" onSubmit={save}>
      <label>직원<select value={id} disabled={pending} onChange={async e=>{
        const nextId=Number(e.target.value)
        if(!await discard()) return
        setResume(undefined);setDirty(false);setImported(false);setPending(true);setDays([]);setError('');setId(nextId)
      }}>{staff.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      {pending && !dirty && <p role="status">{error || '정기 근무를 불러오는 중…'}</p>}
      {!pending && <div className="pattern-source">
        <strong role="status">{imported ? '근무표에서 불러왔어요. 요일과 시간을 확인한 뒤 저장하세요.' :
          dirty ? '아직 저장하지 않은 변경 사항이 있어요.' :
          savedCount ? '저장된 정기 근무 · 주 '+savedCount+'일' : '저장된 정기 근무가 없어요. 요일과 시간을 직접 선택하거나 기존 근무표에서 불러오세요.'}</strong>
        <CalendarImport key={id} id={id} month={month} apply={async next=>{
          if ((dirty || savedCount) && !await ask({title:'근무표에서 요일과 시간을 불러올까요?',detail:'입력 중인 요일과 시간을 불러온 값으로 바꿔요. 저장된 정기 근무와 달력은 그대로예요.',action:'불러오기'})) return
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
      {weekdays.map((w,i)=>{
        const row=days.find(d=>d.weekday===i)
        const update=(v:Partial<Times>)=>change(days.map(d=>d.weekday===i?{...d,...v}:d))
        return <div className="pattern-day" key={w}>
          <label className="operation-checkbox"><input type="checkbox" disabled={pending} checked={!!row}
            onChange={()=>change(row?days.filter(d=>d!==row):[...days,{...(days.at(-1)??{start:'18:00',end:'23:00',breakMinutes:0}),staffId:id,weekday:i}])}/>{w}요일</label>
          {row && <div className="planner-times">
            <Clocks compact times={row} update={update}/>
            <Quantity compact value={row.breakMinutes<0?'':String(row.breakMinutes)}
              change={v=>update({breakMinutes:v===''?-1:Number(v)})}/>
            <small className="check-note">{breakNotice(row)}</small>
          </div>}
        </div>
      })}
      <small>새로 선택한 요일은 직전에 선택한 요일의 시간을 가져옵니다. 퇴근이 출근보다 이르거나 같으면 다음 날로 계산합니다.</small>
      {!pending && error && <p role="alert">{error}</p>}
      <button disabled={pending||!dirty||(!days.length&&!savedCount)} className="operation-primary">{days.length ? '주 '+days.length+'일 정기 근무 저장' : savedCount ? '정기 근무 설정 삭제' : '근무 요일을 선택하세요'}</button>
    </form>
  </section>
}

export function BulkEdit({rows,month,person,close}:{rows:Shift[];month:string;person:number;close:(message?:string)=>void}){
  const { ask } = useFeedback()
  const {staff,presets,mutate,loading}=useOperations()
  const {items}=useOwnerDrafts()
  const [resume]=useState(()=>items.scheduleGroup as {employee:number;selection:number[];type:string;time:Times}|undefined)
  const [employee,setEmployee]=useState(resume?.employee??person)
  const [selection,setSelection]=useState<number[]>(resume?.selection??[])
  const [type,setType]=useState(resume?.type??'')
  const names=new Map(staff.map(p=>[p.id,p.name]))
  const forStaff=rows.filter(r=>!employee||r.staffId===employee)
  const signature=(r:Times)=>[r.start,r.end,r.breakMinutes].join('|')
  const interval=(r:Times)=>r.start+'–'+(r.end<=r.start?'익일 ':'')+r.end+' · 휴게 '+r.breakMinutes+'분'
  const saved=presets.filter(p=>p.dayMask===null)
  const types=new Map<string,{example:Times;label:string;count:number}>()
  for(const preset of saved){
    const key=signature(preset)
    if(shiftName(preset,presets)) types.set(key,{example:preset,label:preset.name,count:0})
  }
  for(const r of forStaff){
    const key=signature(r)
    const group=types.get(key)
    if(group) group.count++
    else {
      const matching=saved.filter(p=>p.start===r.start && p.end===r.end)
      const label=matching.length===1 ? matching[0].name+' 시간대 · 휴게 다름'
        : matching.length ? '같은 시간대의 유형 여러 개' : '유형 미지정'
      types.set(key,{example:r,label,count:1})
    }
  }
  const shown=forStaff.filter(r=>!type||signature(r)===type)
  const example=types.get(type)?.example
  const typeLabel=types.get(type)?.label??'전체 유형'
  const [error,setError]=useState('')
  const chosen=shown.filter(r=>selection.includes(r.id))
  const [time,setTime]=useState<Times>(()=>resume?.time??(rows[0]?timesOf(rows[0]):{start:'10:00',end:'15:00',breakMinutes:0}))
  const modified=signature(time)!==signature(example??rows[0]??time)
  const dirty=!!selection.length||modified
  useScheduleGroup(dirty?{mode:'bulk',employee,selection,type,time,month}:undefined)
  async function discard(){
    return !dirty || !!await ask({title:'일괄 수정 내용을 지울까요?',detail:'선택한 근무 '+selection.length+'건과 입력값만 초기화돼요. 저장된 근무는 유지돼요.',action:'초안 삭제',cancel:'계속 수정',danger:true})
  }
  function timesOf({start,end,breakMinutes}:Times){return {start,end,breakMinutes}}
  async function filterType(key:string,nextEmployee=employee){
    if(key===type && nextEmployee===employee)return
    if(!await discard())return
    setEmployee(nextEmployee)
    setType(key)
    const match=types.get(key)?.example??rows[0]
    if(match) setTime(timesOf(match))
    select([])
  }
  const select=(items:number[])=>{setError('');setSelection(items)}
  const people=[...new Set(chosen.map(r=>r.staffId))]
  const summary=people.slice(0,3).map(id=>names.get(id)).join(', ')+(people.length>3?' 외 '+(people.length-3)+'명':'')
  const changed=chosen.map(r=>({...r,...time}))
  const beforeMinutes=chosen.reduce((n,r)=>n+paidMinutes(r),0)
  const afterMinutes=changed.reduce((n,r)=>n+paidMinutes(r),0)
  const beforePay=chosen.reduce((n,r)=>n+shiftPay(r),0)
  const afterPay=changed.reduce((n,r)=>n+shiftPay(r),0)
  const delta=afterPay-beforePay
  const difference=(delta>0?'+':'')+money(delta)
  const intervals=[...new Set(chosen.map(interval))]
  const comparison=duration(beforeMinutes)+' → '+duration(afterMinutes)+'\n예상 기본급 '+money(beforePay)+' → '+money(afterPay)+' ('+difference+')'
  const invalid=time.breakMinutes<0 || !(shiftLength(time.start,time.end)>time.breakMinutes)
  async function submit(action:'UPDATE'|'DELETE'){
    if(!chosen.length || loading || chosen.length>300) return
    const verb=action==='DELETE'?'삭제':'시간 변경'
    const byPerson=people.map(id=>{
      const items=chosen.filter(r=>r.staffId===id)
      const dates=[...new Set(items.map(r=>r.date))].sort().map(d=>Number(d.slice(-2))+'일')
      return names.get(id)+' '+items.length+'건 · '+dates.join(', ')
    })
    const scope=month+' · '+people.length+'명\n'+(example?typeLabel+' · '+interval(example):new Set(chosen.map(signature)).size+'개 시간대')+'\n'+byPerson.join('\n')
    if(!await ask({title:'근무 '+chosen.length+'건 '+verb+'할까요?',action:verb,danger:action==='DELETE',
      detail:scope+'\n\n'+(action==='DELETE'?'선택한 근무가 급여 집계에서 빠집니다. 근무 유형 설정은 유지되며 삭제한 일정은 복구할 수 없습니다.':interval(time)+'으로 일괄 변경합니다.\n'+comparison)
    })) return
    const err=await mutate('/shifts/selection','POST',{action,rows:chosen,...(action==='UPDATE'?time:{})})
    if(err) setError(err)
    else close('근무 '+chosen.length+'건 '+verb+' 완료')
  }
  return <section className="panel planner">
    <div className="line"><h3>{Number(month.slice(5))}월 근무 수정·삭제</h3><button className="secondary" disabled={loading} onClick={async()=>{if(await discard())close()}}>닫기</button></div>
    {selection.length!==chosen.length && <p role="alert">근무표가 바뀌어 일부 일정이 선택에서 빠졌어요. 직원과 건수를 다시 확인해 주세요.</p>}
    <div className="bulk-scope">
      <label>직원
        <select value={employee} disabled={loading} onChange={e=>void filterType('',+e.target.value)}>
          <option value={0}>전체 직원</option>
          {staff.filter(p=>rows.some(r=>r.staffId===p.id)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <div>
      <ShiftPresets kind="time" manageOnly apply={()=>{}}/>
      <div className="bulk-types preset-options" role="group" aria-label="등록된 근무 유형">
        <button type="button" aria-pressed={!type} onClick={()=>filterType('')}>전체 유형 · {forStaff.length}건</button>
        {[...types].map(([key,{example:r,label,count}])=><button type="button" key={key} disabled={!count||loading} aria-pressed={key===type} onClick={()=>filterType(key)}>
          <b>{label} · {count}건</b>
          <small>{interval(r)}</small>
        </button>)}
      </div>
      </div>
    </div>
    <p className="muted">출퇴근과 휴게시간이 모두 같은 근무만 묶어요. 휴게시간은 각 일정에 등록한 값으로 급여에 반영돼요.</p>
    <div className="bulk-selection">
      <label className="bulk-row"><input type="checkbox" disabled={!shown.length||loading}
        ref={node=>{if(node)node.indeterminate=chosen.length>0&&chosen.length<shown.length}}
        checked={!!shown.length&&chosen.length===shown.length}
        onChange={e=>select(e.target.checked?shown.map(r=>r.id):[])}/>
        {type?typeLabel:'표시된 일정'} 전체 선택 · {chosen.length}/{shown.length}건
      </label>
      <button type="button" className="secondary destructive" disabled={loading||!chosen.length||chosen.length>300} onClick={()=>submit('DELETE')}>
        {chosen.length?'선택한 '+chosen.length+'건 삭제':'선택한 일정 삭제'}
      </button>
    </div>
    {!!chosen.length && <p className="bulk-summary" role="status">{summary} · {chosen.length}건 · {hours(chosen.reduce((n,r)=>n+paidMinutes(r),0))} · 예상 기본급 {money(chosen.reduce((n,r)=>n+shiftPay(r),0))}</p>}
    {chosen.length>300 && <p role="alert">한 번에 300건까지 선택해 주세요.</p>}
    {error && <p role="alert">{error}</p>}
    <div className="batch-items bulk-list" key={employee+':'+type}>{shown.map(r=><label className="bulk-row" key={r.id}>
      <input type="checkbox" disabled={loading} checked={selection.includes(r.id)} onChange={e=>select(e.target.checked?[...selection,r.id]:selection.filter(id=>id!==r.id))}/>
      <span>{r.date.slice(5).replace('-','/')} ({weekdays[new Date(r.date+'T12:00:00').getDay()]})</span>
      <strong>{names.get(r.staffId)}</strong>
      <span className="bulk-kind">{types.get(signature(r))?.label}</span>
      <small>{interval(r)}</small>
    </label>)}</div>
    <p className="muted">변경 신청 이력이 있는 근무는 삭제할 수 없어요. 승인 대기 중이거나 승인된 근무는 시간도 바꿀 수 없어요.</p>
    <details className="bulk-time" open={!!resume} key={'time:'+employee+':'+type}>
      <summary>선택한 일정의 근무 유형·시간 변경</summary>
    <form className="operation-form" onSubmit={e=>{e.preventDefault();void submit('UPDATE')}}>
      <ShiftPresets kind="time" value={{...time,breakMinutes:String(time.breakMinutes)}}
        apply={hours => setTime({...hours,breakMinutes:Number(hours.breakMinutes)})}/>
      <div className="planner-times">
        <Clocks times={time} update={part=>setTime({...time,...part})}/>
        <Quantity compact value={time.breakMinutes<0?'':String(time.breakMinutes)}
          change={v=>setTime({...time,breakMinutes:v===''?-1:Number(v)})}/>
      </div>
      <small className="check-note">{breakNotice(time)}</small>
      {chosen.length>0 && (invalid?<p role="alert">시간과 휴게시간을 확인하세요.</p>:
        <section className="bulk-comparison" aria-label="일괄 변경 미리보기">
          <h4>변경 미리보기 · {summary} · {chosen.length}건</h4>
          <table><thead><tr><th>항목</th><th>변경 전</th><th>변경 후</th></tr></thead>
            <tbody>
              <tr><th>근무</th><td>{intervals.length===1?intervals[0]:intervals.length+'개 시간대'}</td><td>{interval(time)}</td></tr>
              <tr><th>유급 근무시간</th><td>{duration(beforeMinutes)}</td><td>{duration(afterMinutes)}</td></tr>
              <tr><th>기본급</th><td>{money(beforePay)}</td><td>{money(afterPay)}</td></tr>
            </tbody>
          </table>
          <div aria-live="polite">예상 기본급 차액 <strong>{difference}</strong></div>
          <small>현재 근무표의 시급 기준 · 주휴수당 제외</small>
          {intervals.length>1 && <details><summary>기존 근무시간 모두 보기</summary>{intervals.map(v=><p key={v}>{v}</p>)}</details>}
        </section>)}
      <div className="operation-actions">
        <button className="operation-primary" disabled={loading||!chosen.length||invalid||chosen.length>300}>{chosen.length ? '선택한 '+chosen.length+'건 시간 변경' : '근무시간 변경'}</button>
      </div>
    </form>
    </details>
  </section>
}
