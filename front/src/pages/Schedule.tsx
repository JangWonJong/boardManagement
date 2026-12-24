import { useFeedback } from '../Feedback'
import { employmentOn, rosterFilterKey, shiftName } from '../operations'
import { ShiftPresets } from './ShiftPresets'
import { useDirect, TimeSwitch, Clocks, Quantity } from '../InputOptions'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {WeekRoster} from './WeekRoster'
import {breakNotice} from '../checks'
import {storeToday} from '../operations'
import { CalendarPlus, ChevronLeft, ChevronRight } from 'lucide-react'
import { PatternEditor, BulkEdit, generate, type Weekly, type Preview } from './Planner'
import { BatchSchedule } from './BatchSchedule'
import { Link,useSearchParams } from 'react-router-dom'
import { duration } from './PayStatement'
import { api, paidMinutes, dateKey, isDemo, money, shiftLength, shiftPay, useOperations, type Shift } from '../operations'

const initial = { id: 0, staffId: '', start: '18:00', end: '23:00', breakMinutes: '0' }

export function Schedule() {
  const { staff, shifts, mutate, loading, history, presets } = useOperations()
  const { ask,toast } = useFeedback()
  const modeTime = useDirect('time')
  const calendar = useRef<HTMLDivElement>(null)
  const detail = useRef<HTMLDivElement>(null)
  function jumpTo(target: HTMLElement | null) {
    if (!target || !window.matchMedia('(max-width:1099px)').matches) return
    target.focus({preventScroll:true})
    target.scrollIntoView({block:'start'})
  }
  const [params]=useSearchParams()
  const dayParam=params.get('date')||''
  const [date, setDate]=useState(()=>new Date((/^\d{4}-\d{2}-\d{2}$/.test(dayParam)&&Number.isFinite(Date.parse(dayParam))?dayParam:storeToday())+'T12:00:00'))
  const [week,setWeek]=useState(false)
  const [menu,setMenu]=useState('')
  const weekDays=Array.from({length:7},(_,i)=>new Date(date.getFullYear(),date.getMonth(),date.getDate()-date.getDay()+i))
  const short=(d:Date)=>(d.getMonth()+1)+'/'+d.getDate()

  const [person,setPerson]=useState(()=>Number(params.get("staff")) || (isDemo || dayParam ? 0 : Number(sessionStorage.getItem(rosterFilterKey)) || 0))
  const [draft, setDraft] = useState(()=>({...initial,staffId:person?String(person):''}))
  useEffect(()=>{
    if(isDemo || loading) return
    if(person && !staff.some(p=>p.id===person)){
      setPerson(0)
      setDraft(initial)
    } else if(person) sessionStorage.setItem(rosterFilterKey,String(person))
    else sessionStorage.removeItem(rosterFilterKey)
  },[person,staff,loading])
  // Only new records after a successful save get the landing effect.
  const [beforeAdd,setBeforeAdd]=useState<Set<number>>()
  useEffect(()=>{
    if(!beforeAdd) return
    const timer=setTimeout(()=>setBeforeAdd(undefined),450)
    return ()=>clearTimeout(timer)
  },[beforeAdd])
  const isNew=(id:number)=>beforeAdd && !beforeAdd.has(id)
  const [message, setMessage] = useState('')
  const year = date.getFullYear()
  const month = date.getMonth()
  const priorMonth = month || 12
  const days = new Date(year, month + 1, 0).getDate()
  const offset = new Date(year, month, 1).getDay()
  const selected = dateKey(date)
  const [exporting,setExporting]=useState(false)
  const [preview,setPreview]=useState<Preview|undefined>(params.has("add")&&!isDemo&&staff.length?{rows:[]}:undefined)
  const [mode,setMode]=useState<'pattern'|'bulk'>()
  const [fetching,setFetching]=useState(false)
  const batch=!!preview || !!mode
  const ym=selected.slice(0,7)
  const visible=person ? shifts.filter(s=>s.staffId===person) : shifts
  const monthRows=shifts.filter(s=>s.date.startsWith(ym)).sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start))
  const monthly=person?monthRows.filter(s=>s.staffId===person):monthRows
  const summaryRows=week ? visible.filter(s=>s.date>=dateKey(weekDays[0]) && s.date<=dateKey(weekDays[6])) : monthly
  const dayShifts = monthly.filter(shift => shift.date === selected).sort((a, b) => a.start.localeCompare(b.start))
  async function exportMonth(){
    setExporting(true)
    try{
      const {exportSchedule}=await import('./shiftExcel')
      await exportSchedule(ym,monthly,staff,presets)
    } catch {toast('엑셀 파일을 만들지 못했습니다. 다시 시도해 주세요.',true)}
    finally{setExporting(false)}
  }
  async function plan(previous:boolean){
    setFetching(true)
    setMessage('')
    try {
      const source=previous ? visible : (await api<Weekly[]>('/patterns')).filter(s=>!person || s.staffId===person)
      const next=generate(ym,source,shifts,previous)
      if(next.rows.length) setPreview(next)
      else setMessage(next.note+' · '+(previous?'복사할 근무가 없습니다.':'추가할 근무가 없습니다. 정기 근무 설정을 확인해 주세요.'))
    } catch { setMessage('정기 근무를 불러오지 못했습니다.') }
    finally { setFetching(false) }
  }
  function closeMode(text=''){
    setMode(undefined)
    const [summary, ...instructions] = text.split('. ')
    setMessage(instructions.join('. '))
    if (summary) toast(summary)
  }
  const names = new Map(staff.map(s => [s.id,s.name]))
  const today = storeToday()
  const byDate = new Map<string,Shift[]>()
  for (const shift of monthly) {
    const group = byDate.get(shift.date) ?? []
    group.push(shift)
    byDate.set(shift.date, group)
  }
  const label = (s: Shift) => [names.get(s.staffId),shiftName(s,presets),s.start].filter(Boolean).join(' ')+'–'+(s.end<=s.start?'익일 ':'')+s.end

  function select(next: Date) {
    setDate(next)
    setDraft({...initial, staffId:person?String(person):''})
    setMessage('')
  }

  function edit(shift: Shift) {
    setDraft({ ...shift, staffId: String(shift.staffId), breakMinutes: String(shift.breakMinutes) })
    setMessage('')
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    const staffId = Number(draft.staffId)
    const breakMinutes = Number(draft.breakMinutes)
    if (!Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes >= shiftLength(draft.start, draft.end)) {
      setMessage('휴게시간은 전체 근무시간보다 짧아야 합니다.')
      return
    }
    setMessage('저장 중…')
    const error = await mutate(draft.id ? '/shifts/' + draft.id : '/shifts', draft.id ? 'PUT' : 'POST', {
      staffId, date: selected, start: draft.start, end: draft.end, breakMinutes,
    })
    setMessage(error)
    if (!error && !draft.id) setBeforeAdd(new Set(shifts.map(s=>s.id)))
    if (!error) toast('근무 일정을 저장했습니다.')
    if (!error) {
      if(person && staffId!==person) setPerson(0)
      setDraft({...initial,staffId:person && staffId===person ? String(person):''})
    }
  }

  async function remove(shift: Shift) {
    if (!await ask({title:'근무 일정을 삭제할까요?', action:'일정 삭제', danger:true,
      detail:names.get(shift.staffId)+' · '+shift.date+' · '+shift.start+'–'+shift.end+'\n이 근무는 급여 집계에서도 제외됩니다.'})) return
    setMessage('저장 중…')
    const error = await mutate('/shifts/' + shift.id, 'DELETE')
    if (!error && draft.id === shift.id) setDraft(initial)
    setMessage(error)
    if (!error) toast('근무 일정을 삭제했습니다.')
  }

  const busy = loading || fetching || !staff.length
  return (
    <>
      <div className="line management-heading">
        <h2>근무표</h2>
        {!batch && <select aria-label="직원 필터" value={person} disabled={fetching} onChange={e=>{
            setPerson(Number(e.target.value));setDraft({...initial,staffId:Number(e.target.value)?e.target.value:''});setMessage('')
          }}>
            <option value="0">전체 직원</option>
            {staff.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
          </select>}
      </div>
      {!batch && <>
        <div className="paper-tools" aria-label="근무표 작업">
          <div className="view-switch">{['월간','주간'].map((t,i)=><button key={t} aria-pressed={week===!!i} onClick={()=>setWeek(!!i)}>{t}</button>)}</div>
          {!isDemo && <>
            <button className="operation-primary" disabled={busy} onClick={()=>{setMenu('');setPreview({rows:[]});setMessage('')}}><CalendarPlus size={16}/>근무 추가</button>
            <button className="secondary" disabled={busy} aria-expanded={menu==='make'} onClick={()=>setMenu(menu==='make'?'':'make')}>근무표 만들기</button>
            <button className="secondary" aria-expanded={menu==='more'} onClick={()=>setMenu(menu==='more'?'':'more')}>더보기</button>
          </>}
        </div>
        {menu && <div className="paper-tools sub-tools" onClick={()=>setMenu('')}>
          {menu==='make'?<>
            <button disabled={busy} onClick={()=>plan(false)}>{month+1}월 정기 근무 미리보기</button>
            <button disabled={busy} onClick={()=>plan(true)}>{priorMonth}월 일정 복사 → {month+1}월</button>
          </>:<>
            <button disabled={busy} onClick={()=>{setMessage('');setMode('pattern')}}>정기 근무 설정</button>
            <button disabled={busy||!monthly.length} onClick={()=>{setMessage('');setMode('bulk')}}>일괄 수정 · 유형별 삭제</button>
            <button disabled={busy} onClick={()=>{setPreview({rows:[]});setMessage('')}}>엑셀 업로드</button>
            <button disabled={busy||exporting||!monthly.length} onClick={exportMonth}>{month+1}월 엑셀 다운로드</button>
          </>}
        </div>}
        <p className="month-recap">{week?"선택 주 · 출근일 기준":(month+1)+"월"} · {new Set(summaryRows.map(s=>s.staffId)).size}명 · {summaryRows.length}건 · {duration(summaryRows.reduce((n,s)=>n+paidMinutes(s),0))} · 예상 기본급 {money(summaryRows.reduce((n,s)=>n+shiftPay(s),0))}</p>
      </>}
      {mode==='pattern' && <PatternEditor month={ym} person={person} close={closeMode}/>}
      {mode==='bulk' && <BulkEdit rows={monthRows} month={ym} person={person} close={closeMode}/>}
      {message && <p className="roster-status" role="status">{message}</p>}
      {preview && <BatchSchedule person={person} preview={preview} selected={selected} close={(day,count)=>{
        setPreview(undefined)
        if(day) {setBeforeAdd(new Set(shifts.map(s=>s.id)));setDate(new Date(day+'T12:00:00'));setDraft({...initial,staffId:person?String(person):''});setMessage('');toast(count+'건의 근무를 등록했습니다.')}
      }}/>}
      {!batch && <>
      <div className="schedule-layout" inert={fetching}>
        <div className="schedule-board roster" ref={calendar}>
          <div className="line">
            <button type="button" className="secondary" aria-label={week?"이전 주":"이전 달"} disabled={fetching} onClick={() => select(week?new Date(year,month,date.getDate()-7):new Date(year, month - 1, 1))}><ChevronLeft size={17}/></button>
            <div className="month-title"><strong>{week?short(weekDays[0])+" – "+short(weekDays[6]):year+"년 "+(month+1)+"월"}</strong><button className="secondary" onClick={()=>select(new Date(today+"T12:00:00"))}>오늘</button></div>
            <button type="button" className="secondary" aria-label={week?"다음 주":"다음 달"} onClick={() => select(week?new Date(year,month,date.getDate()+7):new Date(year, month + 1, 1))}><ChevronRight size={17}/></button>
          </div>
          {week ? <WeekRoster days={weekDays} shifts={visible} selected={selected} today={today} isNew={isNew}
            onSelect={(d,s)=>{
              select(d)
              if(s) edit(s)
              requestAnimationFrame(()=>jumpTo(detail.current))
            }}
          />:<><p className="roster-guide">날짜를 누르면 상세 일정이 열립니다. 유형이 없으면 시간이 표시됩니다.</p>
          <div className="calendar">
            {['일', '월', '화', '수', '목', '금', '토'].map(day => <div key={day} className="weekday">{day}</div>)}
            {Array.from({ length: offset }, (_, index) => <div key={'blank-' + index} aria-hidden="true" />)}
            {Array.from({ length: days }, (_, index) => {
              const next = new Date(year, month, index + 1)
              const day = dateKey(next)
              const list = (byDate.get(day) ?? []).sort((a,b)=>a.start.localeCompare(b.start))
              const info = list.map(label).join(', ')
              return (
                <button type="button" className="day" key={index} aria-pressed={index + 1 === date.getDate()}
                  aria-label={(month + 1) + '월 ' + (index + 1) + '일' + info} title={info} aria-current={day === today ? 'date' : undefined}
                  onClick={() => { select(next); requestAnimationFrame(()=>jumpTo(detail.current)) }}>
                  <span className="day-number">{index + 1}</span>
                  {list.slice(0,3).map(s => {
                    const type=shiftName(s,presets)
                    return <span data-land={isNew(s.id)} className={'shift-tag tone-'+s.staffId%6+(type?' has-label':'')} key={s.id}>
                    <b>{names.get(s.staffId)}</b>
                    <span>{type || <>{s.start}–{s.end}{s.end<=s.start?'⁺¹':''}</>}</span>
                    </span>
                  })}
                  {list.length>3 && <small>+{list.length-3}건</small>}
                </button>
              )
            })}
            {Array.from({ length: (7 - (days + offset) % 7) % 7 }, (_,i) =>
              <div key={'end-' + i} aria-hidden="true" />)}
          </div></>}
        </div>
        <div className="schedule-details" ref={detail} tabIndex={-1}>
          <section className="panel">
            <div className="line day-heading">
              <h3>{month + 1}월 {date.getDate()}일 ({'일월화수목금토'[date.getDay()]}) <small className="day-count">{dayShifts.length}건</small></h3>
              <button className="secondary back-calendar" onClick={()=>{
                calendar.current?.querySelector<HTMLButtonElement>('.day[aria-pressed=true],.week-date[aria-pressed=true]')?.focus({preventScroll:true})
                calendar.current?.scrollIntoView({block:'start'})
              }}>{week?'주간표로':'달력으로'}</button>
            </div>
            {dayShifts.length === 0 && <p className="empty">등록된 근무가 없습니다.</p>}
            {dayShifts.map(shift => (
              <div key={shift.id} data-land={isNew(shift.id)} className="operation-row">
                <div><strong>{staff.find(person => person.id === shift.staffId)?.name}</strong>
                  <small>{shiftName(shift,presets) && shiftName(shift,presets)+' · '}{shift.start}–{shift.end<=shift.start?'익일 ':''}{shift.end} · 휴게 {shift.breakMinutes}분 · {money(shiftPay(shift))}</small><small className="check-note">{breakNotice(shift)}</small></div>
                <div className="operation-actions">
                  <button type="button" className="secondary" onClick={() => edit(shift)}>수정</button>
                  {!isDemo && <button type="button" className="secondary" onClick={()=>{
                    setMessage('')
                    setPreview({rows:[],copy:shift,note:label(shift)+' · 복사할 날짜를 선택해 목록에 추가하세요.'})
                    window.scrollTo(0,0)
                  }}>다른 날로 복사</button>}
                  <button type="button" className="secondary destructive" onClick={() => remove(shift)}>삭제</button>
                </div>
              </div>
            ))}
          </section>
          <section className="panel">
            <h3>{draft.id ? '근무 수정' : (month+1)+'월 '+date.getDate()+'일 근무 추가'}</h3>
            {staff.length === 0 ? <p><Link to="/staff">직원을 먼저 등록해 주세요.</Link></p> : (
              <form className="operation-form" onSubmit={save}>
                <label><span id="schedule-staff-label">직원</span><select aria-labelledby="schedule-staff-label" required value={draft.staffId} onChange={event => setDraft({ ...draft, staffId: event.target.value })}>
                  <option value="">직원 선택</option>
                  {staff.filter(s=>(!person||draft.id||s.id===person) && employmentOn(s,history,selected)==='ACTIVE').map(person => <option key={person.id} value={person.id}>{person.name} · {money(person.wage)}</option>)}
                </select></label>
                <small className="check-note">{breakNotice(draft)}</small><ShiftPresets kind="time" value={draft} apply={hours => setDraft({...draft, ...hours})}/>
                <TimeSwitch {...modeTime}/>
                <div className="operation-fields clock-fields">
                  <Clocks key={draft.id} direct={modeTime.direct} times={draft} update={part=>setDraft(d=>({...d,...part}))}/>
                </div>
                <Quantity value={draft.breakMinutes} change={v=>setDraft({...draft,breakMinutes:v})}/>
                <div className="operation-actions">
                  <button className="operation-primary" disabled={loading}>{draft.id ? '변경 내용 저장' : '근무 등록'}</button>
                  {!!draft.id && <button type="button" className="secondary" onClick={() => setDraft(initial)}>취소</button>}
                </div>
                <small className="muted">퇴근 시각이 출근 시각보다 빠르거나 같으면 다음 날로 계산합니다.</small>
              </form>
            )}

          </section>
        </div>
      </div>
      </>}
    </>
  )
}
