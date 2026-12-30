import { useFeedback } from '../Feedback'
import { employmentOn, rosterFilterKey, shiftName } from '../operations'
import { ShiftPresets } from './ShiftPresets'
import { Clocks, Quantity } from '../InputOptions'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { DraftNotice, useOwnerDrafts, useDraftGuard } from '../OwnerDrafts'
import {WeekRoster} from './WeekRoster'
import {breakNotice} from '../checks'
import {storeToday} from '../operations'
import { CalendarPlus, ChevronLeft, ChevronRight } from 'lucide-react'
import { CalendarTime } from '../CalendarTime'
import { PatternEditor, BulkEdit, generate, type Weekly, type Preview } from './Planner'
import { BatchSchedule } from './BatchSchedule'
import { Link,useSearchParams } from 'react-router-dom'
import { duration } from './PayStatement'
import { api, paidMinutes, dateKey, isDemo, money, shiftLength, shiftPay, useOperations, type Shift } from '../operations'

const initial = { id: 0, staffId: '', start: '18:00', end: '23:00', breakMinutes: '0' }
type SingleDraft={draft:typeof initial;original?:Shift;date:string;person:number}
const fields=(s:Shift)=>({id:s.id,staffId:String(s.staffId),start:s.start,end:s.end,breakMinutes:String(s.breakMinutes)})

export function Schedule() {
  const { staff, shifts, mutate, loading, history, presets } = useOperations()
  const { ask,toast } = useFeedback()
  const calendar = useRef<HTMLDivElement>(null)
  const detail = useRef<HTMLDivElement>(null)
  function jumpTo(target: HTMLElement | null) {
    if (!target || !window.matchMedia('(max-width:1099px)').matches) return
    target.focus({preventScroll:true})
    target.scrollIntoView({block:'start'})
  }
  const [params]=useSearchParams()
  const {items,put}=useOwnerDrafts()
  const [resume]=useState(()=>items.schedule as SingleDraft|undefined)
  const [group]=useState(()=>items.scheduleGroup as {mode:'pattern'|'bulk'|'batch';month?:string;date?:string;preview?:Preview}|undefined)
  const dayParam=resume?.date || group?.date || (group?.month?group.month+'-01':params.get('date'))||''
  const [date, setDate]=useState(()=>new Date((/^\d{4}-\d{2}-\d{2}$/.test(dayParam)&&Number.isFinite(Date.parse(dayParam))?dayParam:storeToday())+'T12:00:00'))
  const [week,setWeek]=useState(false)
  const [menu,setMenu]=useState('')
  const weekDays=Array.from({length:7},(_,i)=>new Date(date.getFullYear(),date.getMonth(),date.getDate()-date.getDay()+i))
  const short=(d:Date)=>(d.getMonth()+1)+'/'+d.getDate()

  const [person,setPerson]=useState(()=>resume?.person ?? (Number(params.get("staff")) || (isDemo || dayParam ? 0 : Number(sessionStorage.getItem(rosterFilterKey)) || 0)))
  const [draft, setDraft] = useState(()=>resume?.draft??({...initial,staffId:person?String(person):''}))
  const [original,setOriginal]=useState(resume?.original)
  const blank={...initial,staffId:person?String(person):''}
  const baseline=original && draft.id ? fields(original) : blank
  const dirty=!isDemo && (Object.keys(baseline) as (keyof typeof initial)[]).some(k=>baseline[k]!==draft[k])
  const stale=draft.id!==0 && !shifts.some(s=>s.id===draft.id && s.date===original?.date && s.staffId===original?.staffId &&
    s.start===original?.start && s.end===original?.end && s.breakMinutes===original?.breakMinutes)
  useDraftGuard('근무 작성',dirty||!!items.scheduleGroup,loading)
  async function discard(){
    return !dirty || !!await ask({title:'작성 중인 근무를 취소할까요?',detail:'저장하지 않은 입력만 지워져요. 이미 등록한 근무는 그대로예요.',
      action:'초안 삭제',cancel:'계속 작성',danger:true})
  }
  useEffect(()=>{
    if(isDemo || loading) return
    if(person && !staff.some(p=>p.id===person)){
      setPerson(0)
      if(!dirty)setDraft(initial)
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
  useLayoutEffect(()=>{
    put('schedule',dirty?{draft,original:draft.id?original:undefined,date:selected,person}:undefined)
  },[put,dirty,draft,original,selected,person])
  const [exporting,setExporting]=useState(false)
  const [preview,setPreview]=useState<Preview|undefined>(group?.preview??(!resume&&!group&&params.has("add")&&!isDemo&&staff.length?{rows:[]}:undefined))
  const [mode,setMode]=useState<'pattern'|'bulk'|undefined>(group?.mode==='batch'?undefined:group?.mode)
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
      else setMessage(next.note+' · '+(previous?'복사할 근무가 없습니다.':'추가할 근무가 없어요. ‘관리 · 엑셀’에서 정기 근무 설정을 확인해 주세요.'))
    } catch { setMessage('정기 근무를 불러오지 못했습니다.') }
    finally { setFetching(false) }
  }
  function closeMode(text=''){
    put('scheduleGroup')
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

  async function select(next: Date,shift?:Shift,jump=false) {
    if(!shift && dateKey(next)===selected){
      if(jump)jumpTo(detail.current)
      return
    }
    if(!await discard())return
    setDate(next)
    setOriginal(shift)
    setDraft(shift?fields(shift):blank)
    setMessage('')
    if(jump)requestAnimationFrame(()=>jumpTo(detail.current))
  }

  async function startTask(open:()=>void){
    if(!await discard())return
    setDraft(blank)
    setOriginal(undefined)
    open()
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if(stale||loading)return
    if(!staff.some(s=>s.id===Number(draft.staffId)))return setMessage('직원을 다시 선택해 주세요.')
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
    if (!error && draft.id === shift.id) setDraft(blank)
    setMessage(error)
    if (!error) toast('근무 일정을 삭제했습니다.')
  }

  const busy = loading || fetching || !staff.length
  return (
    <>
      <div className="line management-heading">
        <h2>근무표</h2>
        {!batch && <select aria-label="직원 필터" value={person} disabled={fetching} onChange={e=>{
            const value=e.target.value
            void startTask(()=>{setPerson(Number(value));setDraft({...initial,staffId:Number(value)?value:''});setMessage('')})
          }}>
            <option value="0">전체 직원</option>
            {staff.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
          </select>}
      </div>
      {!batch && <>
        <div className="paper-tools" aria-label="근무표 작업">
          <div className="view-switch">{['월간','주간'].map((t,i)=><button key={t} aria-pressed={week===!!i} onClick={()=>setWeek(!!i)}>{t}</button>)}</div>
          {!isDemo && <>
            <button className="operation-primary" disabled={busy} onClick={()=>startTask(()=>{setMenu('');setPreview({rows:[]});setMessage('')})}><CalendarPlus size={16}/>여러 날짜 등록</button>
            <button className="secondary" disabled={busy} aria-expanded={menu==='make'} onClick={()=>setMenu(menu==='make'?'':'make')}>월간 근무표 만들기</button>
            <button className="secondary" aria-expanded={menu==='more'} onClick={()=>setMenu(menu==='more'?'':'more')}>관리 · 엑셀</button>
          </>}
        </div>
        {menu && <div className="paper-tools sub-tools" onClick={()=>setMenu('')}>
          {menu==='make'?<>
            <button disabled={busy} onClick={()=>startTask(()=>plan(false))}>{month+1}월 정기 근무 미리보기</button>
            <button disabled={busy} onClick={()=>startTask(()=>plan(true))}>{priorMonth}월 근무를 {month+1}월로 복사</button>
          </>:<>
            <button disabled={busy} onClick={()=>startTask(()=>{setMessage('');setMode('pattern')})}>정기 근무 설정</button>
            <button disabled={busy||!monthly.length} onClick={()=>startTask(()=>{setMessage('');setMode('bulk')})}>근무 일괄 수정·삭제</button>
            <button disabled={busy} onClick={()=>startTask(()=>{setPreview({rows:[],excel:true});setMessage('')})}>엑셀로 근무 등록</button>
            <button disabled={busy||exporting||!monthly.length} onClick={exportMonth}>{month+1}월 엑셀 다운로드</button>
          </>}
        </div>}
        <p className="month-recap">{week?"선택한 주 · 출근일 기준":(month+1)+"월"} · {new Set(summaryRows.map(s=>s.staffId)).size}명 · {summaryRows.length}건 · {duration(summaryRows.reduce((n,s)=>n+paidMinutes(s),0))} · 예상 기본급 {money(summaryRows.reduce((n,s)=>n+shiftPay(s),0))}</p>
      </>}
      {(dirty||!!items.scheduleGroup) && <DraftNotice/>}
      {mode==='pattern' && <PatternEditor month={ym} person={person} close={closeMode}/>}
      {mode==='bulk' && <BulkEdit rows={monthRows} month={ym} person={person} close={closeMode}/>}
      {message && !dirty && <p className="roster-status" role="status">{message}</p>}
      {preview && <BatchSchedule person={person} preview={preview} selected={selected} close={(day,count)=>{
        put('scheduleGroup')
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
              void select(d,s,true)
            }}
          />:<><p className="roster-guide">날짜를 누르면 상세 일정을 볼 수 있어요. 유형이 없으면 시간을 표시해요.{monthly.some(s=>s.end<=s.start && !shiftName(s,presets)) && ' +1은 다음 날 퇴근이에요.'}</p>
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
                  aria-label={(month + 1) + '월 ' + (index + 1) + '일 ' + info} title={info} aria-current={day === today ? 'date' : undefined}
                  onClick={() => void select(next,undefined,true)}>
                  <span className="day-number">{index + 1}</span>
                  {list.slice(0,3).map(s => {
                    const type=shiftName(s,presets)
                    return <span data-land={isNew(s.id)} className={'shift-tag tone-'+s.staffId%6+(type?' has-label':'')} key={s.id}>
                    <b>{names.get(s.staffId)}</b>
                    {type ? <span>{type}</span> : <CalendarTime {...s}/>}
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
              }}>{week?'주간 보기':'달력 보기'}</button>
            </div>
            {dayShifts.length === 0 && <p className="empty">등록된 근무가 없습니다.</p>}
            {dayShifts.map(shift => (
              <div key={shift.id} data-land={isNew(shift.id)} className="operation-row">
                <div><strong>{staff.find(person => person.id === shift.staffId)?.name}</strong>
                  <small>{shiftName(shift,presets) && shiftName(shift,presets)+' · '}{shift.start}–{shift.end<=shift.start?'익일 ':''}{shift.end} · 휴게 {shift.breakMinutes}분 · {money(shiftPay(shift))}</small><small className="check-note">{breakNotice(shift)}</small></div>
                <div className="operation-actions">
                  <button type="button" className="secondary" onClick={() => select(date,shift)}>수정</button>
                  {!isDemo && <button type="button" className="secondary" onClick={()=>startTask(()=>{
                    setMessage('')
                    setPreview({rows:[],copy:shift,note:label(shift)+' · 복사할 날짜를 고르고 목록에 추가한 뒤 등록해 주세요.'})
                    window.scrollTo(0,0)
                  })}>다른 날로 복사</button>}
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
                <div className="operation-fields clock-fields">
                  <Clocks key={draft.id} times={draft} update={part=>setDraft(d=>({...d,...part}))}/>
                </div>
                <Quantity value={draft.breakMinutes} change={v=>setDraft({...draft,breakMinutes:v})}/>
                <div className="operation-actions">
                  {stale && <p role="alert">원본 근무가 변경되었거나 삭제됐어요. 초안을 닫고 최신 일정을 확인해 주세요.</p>}
                  {message && dirty && <p role="status" className="roster-error">{message}</p>}
                  <button className="operation-primary" disabled={loading||stale}>{draft.id ? '변경 내용 저장' : '근무 등록'}</button>
                  {(!!draft.id || dirty) && <button type="button" className="secondary" onClick={() => startTask(()=>setMessage(''))}>취소</button>}
                </div>
                <small className="muted">퇴근 시간이 출근 시간과 같거나 이르면 다음 날 퇴근으로 계산해요.</small>
              </form>
            )}

          </section>
        </div>
      </div>
      </>}
    </>
  )
}
