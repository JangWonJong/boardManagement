import { useFeedback } from '../Feedback'
import { employmentOn, rosterFilterKey, shiftName } from '../operations'
import { ShiftPresets } from './ShiftPresets'
import { useDirect, TimeSwitch, Clocks, Quantity } from '../InputOptions'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ManagementActions } from './ManagementActions'
import { Download, CalendarDays, CalendarCheck, Copy, ListChecks, CalendarPlus, ChevronLeft, ChevronRight } from 'lucide-react'
import { PatternEditor, BulkEdit, generate, type Weekly, type Preview } from './Planner'
import { BatchSchedule } from './BatchSchedule'
import { Link } from 'react-router-dom'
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
  const [date, setDate] = useState(() => new Date())
  const [person,setPerson]=useState(()=>isDemo ? 0 : Number(sessionStorage.getItem(rosterFilterKey)) || 0)
  const [draft, setDraft] = useState(()=>({...initial,staffId:person?String(person):''}))
  useEffect(()=>{
    if(isDemo || loading) return
    if(person && !staff.some(p=>p.id===person)){
      setPerson(0)
      setDraft(initial)
    } else if(person) sessionStorage.setItem(rosterFilterKey,String(person))
    else sessionStorage.removeItem(rosterFilterKey)
  },[person,staff,loading])
  const [message, setMessage] = useState('')
  const year = date.getFullYear()
  const month = date.getMonth()
  const priorMonth = month || 12
  const days = new Date(year, month + 1, 0).getDate()
  const offset = new Date(year, month, 1).getDay()
  const selected = dateKey(date)
  const [exporting,setExporting]=useState(false)
  const [preview,setPreview]=useState<Preview>()
  const [mode,setMode]=useState<'pattern'|'bulk'>()
  const [fetching,setFetching]=useState(false)
  const batch=!!preview || !!mode
  const ym=selected.slice(0,7)
  const visible=person ? shifts.filter(s=>s.staffId===person) : shifts
  const monthly=visible.filter(s=>s.date.startsWith(ym)).sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start))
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
  const today = dateKey(new Date())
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
        <div className="plan-stats">
          <div><span>{month+1}월 근무자</span><strong>{new Set(monthly.map(s=>s.staffId)).size}명</strong></div>
          <div><span>근무 일정</span><strong>{monthly.length}건</strong></div>
          <div><span>예정 근무시간</span><strong>{duration(monthly.reduce((n,s)=>n+paidMinutes(s),0))}</strong></div>
          <div><span>예상 기본급 · 근무표 기준</span><strong>{money(monthly.reduce((n,s)=>n+shiftPay(s),0))}</strong></div>
        </div>
        {!isDemo && <ManagementActions label="근무표 작성 및 수정" actions={[
          { title: '근무 등록 · 엑셀 업로드', hint: '여러 날짜 선택 또는 파일 등록', icon: CalendarPlus, tone: 'mint',
            disabled: busy, onClick: () => { setPreview({ rows: [] }); setMessage('') } },
          { title: exporting ? '파일 만드는 중…' : '근무표 엑셀 다운로드', hint: (month+1)+'월 · '+(person?'선택 직원':'전체 직원')+' '+monthly.length+'건',
            icon: Download, tone: 'mint', disabled: busy || exporting || !monthly.length, onClick: exportMonth },
          { title: '정기 근무 설정', hint: '요일·시간 저장 또는 불러오기', icon: CalendarDays, tone: 'sky',
            disabled: busy, onClick: () => { setMessage(''); setMode('pattern') } },
          { title: (month+1)+'월 근무표 만들기', hint: '정기 근무 미리보기', icon: CalendarCheck, tone: 'lavender',
            disabled: busy, onClick: () => plan(false) },
          { title: priorMonth+'월 근무표 복사', hint: (month+1)+'월 같은 요일로 가져오기', icon: Copy, tone: 'peach',
            disabled: busy, onClick: () => plan(true) },
          { title: '여러 근무 수정·삭제', hint: '변경할 일정 직접 선택', icon: ListChecks, tone: 'rose',
            disabled: busy || !monthly.length, onClick: () => { setMessage(''); setMode('bulk') } },
        ]}/>}
      </>}
      {mode==='pattern' && <PatternEditor month={ym} person={person} close={closeMode}/>}
      {mode==='bulk' && <BulkEdit rows={monthly} month={ym} close={closeMode}/>}
      {message && <p className="roster-status" role="status">{message}</p>}
      {preview && <BatchSchedule person={person} preview={preview} selected={selected} close={(day,count)=>{
        setPreview(undefined)
        if(day) {setDate(new Date(day+'T12:00:00'));setDraft({...initial,staffId:person?String(person):''});setMessage('');toast(count+'건의 근무를 등록했습니다.')}
      }}/>}
      {!batch && <>
      <div className="schedule-layout" inert={fetching}>
        <div className="schedule-board roster" ref={calendar}>
          <div className="line">
            <button type="button" className="secondary" aria-label="이전 달" disabled={fetching} onClick={() => select(new Date(year, month - 1, 1))}><ChevronLeft size={17}/></button>
            <div className="month-title"><strong>{year}년 {month + 1}월</strong><button className="secondary" onClick={()=>select(new Date())}>오늘</button></div>
            <button type="button" className="secondary" aria-label="다음 달" onClick={() => select(new Date(year, month + 1, 1))}><ChevronRight size={17}/></button>
          </div>
          <p className="roster-guide">날짜를 누르면 상세 일정이 열립니다. 유형이 없으면 시간이 표시됩니다.</p>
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
                  {list.slice(0,3).map(s => <span className={'shift-tag tone-'+s.staffId%6} key={s.id}>
                    <b>{names.get(s.staffId)}</b>
                    <span>{shiftName(s,presets) || <>{s.start}–{s.end}{s.end<=s.start?'⁺¹':''}</>}</span>
                  </span>)}
                  {list.length>3 && <small>+{list.length-3}건</small>}
                </button>
              )
            })}
            {Array.from({ length: (7 - (days + offset) % 7) % 7 }, (_,i) =>
              <div key={'end-' + i} aria-hidden="true" />)}
          </div>
        </div>
        <div className="schedule-details" ref={detail} tabIndex={-1}>
          <section className="panel">
            <div className="line day-heading">
              <h3>{month + 1}월 {date.getDate()}일 ({'일월화수목금토'[date.getDay()]}) <small className="day-count">{dayShifts.length}건</small></h3>
              <button className="secondary back-calendar" onClick={()=>{
                calendar.current?.querySelector<HTMLButtonElement>('.day[aria-pressed=true]')?.focus({preventScroll:true})
                calendar.current?.scrollIntoView({block:'start'})
              }}>달력으로</button>
            </div>
            {dayShifts.length === 0 && <p className="empty">등록된 근무가 없습니다.</p>}
            {dayShifts.map(shift => (
              <div key={shift.id} className="operation-row">
                <div><strong>{staff.find(person => person.id === shift.staffId)?.name}</strong>
                  <small>{shiftName(shift,presets) && shiftName(shift,presets)+' · '}{shift.start}–{shift.end<=shift.start?'익일 ':''}{shift.end} · 휴게 {shift.breakMinutes}분 · {money(shiftPay(shift))}</small></div>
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
                <ShiftPresets kind="time" value={draft} apply={hours => setDraft({...draft, ...hours})}/>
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
