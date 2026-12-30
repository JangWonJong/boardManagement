import { useFeedback } from '../Feedback'
import { DraftNotice, useDraftGuard, useOwnerDrafts } from '../OwnerDrafts'
import { EmploymentHistory, statusLabel } from './EmploymentHistory'
import { ResetPassword } from './ResetPassword'
import { ShiftPresets } from './ShiftPresets'
import { Clocks, Quantity } from '../InputOptions'
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import {Link} from 'react-router-dom'
import {rateNotice,breakNotice,rates} from '../checks'
import { MonthDays } from './MonthDays'
import { ChevronDown, UserPlus } from 'lucide-react'

import { dateKey, isDemo, money, storeToday, shiftLength, useOperations, type Employee } from '../operations'

const emptyStaff = { id: 0, name: '', wage: '', gradeId: 0, hiredOn:'', wageFrom:'', scheduleRate:false }
const firstShift = () => ({ dates: [] as string[], start: '17:00', end: '23:00', breakMinutes: '0' })
type StaffDraft={draft:typeof emptyStaff; baseline:typeof emptyStaff; schedule?:ReturnType<typeof firstShift>}

export function Staff() {
  const { ask,toast } = useFeedback()
  const {items,put}=useOwnerDrafts()
  const saved=items.staff as StaffDraft|undefined
  const [schedule, setSchedule] = useState(saved?.schedule)
  const firstSchedule=useRef<HTMLDetailsElement>(null)
  function focusSchedule(selector:string){
    const panel=firstSchedule.current
    if(!panel)return
    panel.open=true
    const target=panel.querySelector<HTMLElement>(selector) ?? panel.querySelector('summary')
    target?.focus({preventScroll:true})
    target?.scrollIntoView({block:'center'})
  }
  const { staff, shifts, grades, history, mutate, loading } = useOperations()
  const [show,setShow]=useState(!!saved)
  const [draft, setDraft] = useState(saved?.draft ?? emptyStaff)
  const [baseline,setBaseline]=useState(saved?.baseline ?? emptyStaff)
  const [message, setMessage] = useState('')
  const dirty=show && (!!schedule || JSON.stringify(draft)!==JSON.stringify(baseline))
  useDraftGuard(draft.id?'직원 정보 수정':'직원 등록',dirty,loading && show)
  useLayoutEffect(()=>{
    put('staff',dirty ? {draft,baseline,schedule} : undefined)
  },[put,dirty,draft,baseline,schedule])

  const selectedGrade = grades.find(g => g.id === draft.gradeId)
  const original = staff.find(person => person.id === draft.id)
  const changeRate = !!original && (original.wage !== Number(draft.wage) || draft.scheduleRate)
  const nextRate = history.filter(h=>h.staffId===draft.id && h.kind==='WAGE' && h.effectiveOn>draft.wageFrom).at(-1)
  const affected = shifts.filter(s=>s.staffId===draft.id && s.date>=draft.wageFrom &&
    (!nextRate || s.date<nextRate.effectiveOn) && s.wage!==Number(draft.wage))
  const nameInput = useRef<HTMLInputElement>(null)

  function focusForm() {
    setShow(true)
    requestAnimationFrame(()=>{
    nameInput.current?.focus({ preventScroll: true })
    nameInput.current?.scrollIntoView({ block: 'center' })
    })
  }

  async function confirmDiscard(title:string,action:string) {
    return !dirty || !!await ask({title,action,danger:true,cancel:'계속 작성',
      detail:'저장하지 않은 직원 정보'+(schedule?'와 근무 일정 '+schedule.dates.length+'일':'')+'이 삭제돼요.'})
  }

  function resetForm(){
    setShow(false)
    setDraft(emptyStaff)
    setBaseline(emptyStaff)
    setSchedule(undefined)
    setMessage('')
  }

  async function edit(person: Employee) {
    if(show && person.id===draft.id){focusForm();return}
    if(!await confirmDiscard('다른 직원 정보로 바꿀까요?','초안 삭제 후 수정'))return
    setMessage('')
    setSchedule(undefined)
    const initial={ ...emptyStaff, id:person.id, name:person.name, hiredOn:person.hiredOn ?? '', wageFrom:storeToday(), gradeId: person.gradeId ?? 0, wage: String(person.wage) }
    setBaseline(initial)
    setDraft(initial)
    focusForm()
  }

  async function toggleSchedule(enabled:boolean){
    if(enabled){setSchedule(firstShift());return}
    if(schedule && JSON.stringify(schedule)!==JSON.stringify(firstShift()) && !await ask({
      title:'근무 일정을 지울까요?',detail:'직원 정보는 유지하고 선택한 날짜와 근무시간만 삭제해요.',
      cancel:'일정 유지',action:'일정 삭제',danger:true}))return
    setSchedule(undefined)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if(loading)return
    if(draft.id && (!original || original.name!==baseline.name || original.wage!==Number(baseline.wage)
      || (original.gradeId??0)!==baseline.gradeId || (original.hiredOn??'')!==baseline.hiredOn)){
      setMessage('다른 곳에서 직원 정보가 변경됐어요. 입력한 내용을 따로 복사한 뒤 취소하고 다시 열어 주세요.')
      return
    }
    const name = draft.name.trim()
    const wage = Number(draft.wage)
    if (!name || !Number.isSafeInteger(wage) || wage < 1) {
      setMessage('이름과 올바른 시급을 입력해 주세요.')
      if(!name)nameInput.current?.focus()
      return
    }
    if (schedule && Number(schedule.breakMinutes) >= shiftLength(schedule.start, schedule.end)) {
      setMessage('휴게시간은 전체 근무시간보다 짧아야 합니다.')
      focusSchedule('input[name="break"]')
      return
    }
    if (schedule && (!schedule.dates.length || schedule.dates.length>300)) {
      setMessage('근무일을 1~300일 선택해 주세요.')
      focusSchedule('.date-pick button[aria-label^="20"], .date-text input')
      return
    }
    if (changeRate && affected.length && !await ask({
      title:'시급을 변경할까요?', action:'시급 변경',
      detail:name+' · '+money(original!.wage)+' → '+money(wage)+'\n'+draft.wageFrom+'부터 등록된 근무 '+affected.length+'건의 예상 급여를 다시 계산합니다.'
    })) return
    const initial = schedule && { ...schedule, date:schedule.dates[0], breakMinutes: Number(schedule.breakMinutes) }
    setMessage('저장 중…')
    const error = await mutate(draft.id ? '/staff/' + draft.id : '/staff', draft.id ? 'PUT' : 'POST', { name, wage, gradeId: draft.gradeId || null, hiredOn:draft.hiredOn || null, wageFrom:changeRate ? draft.wageFrom : null, schedule: initial })
    setMessage(error)
    if (!error) toast(changeRate ? draft.wageFrom+'부터 적용되는 시급을 저장했습니다.' :
      schedule ? '직원과 근무 일정을 함께 등록했습니다.' : '직원 정보를 저장했습니다.')
    if (!error) {put('staff');resetForm()}
  }

  async function remove(person: Employee) {
    if (!await ask({title:'직원을 삭제할까요?',detail:person.name+' 직원의 계정도 함께 삭제됩니다.'+(dirty && draft.id===person.id?' 작성 중인 수정 내용도 삭제돼요.':''),action:'직원 삭제',danger:true})) return
    setMessage('저장 중…')
    const error = await mutate('/staff/' + person.id, 'DELETE')
    if (!error && draft.id === person.id) {put('staff');resetForm()}
    setMessage(error)
    if (!error) toast(person.name+' 직원을 삭제했습니다.')
  }

  return (
    <>
      <div className="line management-heading"><h2>직원 관리</h2>
        <button className="operation-primary" disabled={loading} onClick={async()=>{
          if(!await confirmDiscard('새 직원을 등록할까요?','초안 삭제 후 새로 작성')) return
          resetForm();focusForm()
        }}><UserPlus size={16}/> 직원 등록</button>
      </div>
      {show && <div className="draft-tools"><DraftNotice saved={dirty}/>
        <button className="secondary" disabled={loading} onClick={focusForm}>{dirty?'이어서 작성':'직원 정보 입력'}</button>
      </div>}
      {!show && message && <p role="status">{message}</p>}
      <section className="panel staff-list">
        <h3>직원 목록 · {staff.length}명</h3>
        {staff.length === 0 && <p className="empty">등록된 직원이 없습니다.</p>}
        {staff.map(person => (
          <article key={person.id}><details className="staff-entry">
          <summary>
            <span aria-hidden="true" className="staff-initial">{Array.from(person.name)[0]}</span>
            <div><strong>{person.name}</strong>
              <span className="staff-badge" data-status={person.employment}>{statusLabel[person.employment ?? 'ACTIVE']}</span>
              {person.gradeId && <span className="grade-name">{grades.find(g => g.id === person.gradeId)?.name}</span>}
              <small>시급 {money(person.wage)} · 등록된 근무 {shifts.filter(shift => shift.staffId === person.id).length}건</small>
              <small className="check-note">{rateNotice(person,history,storeToday())}</small>
            </div><ChevronDown size={18} aria-hidden="true"/></summary>
          <div className="paper-tools">
            <Link to={'/schedule?staff='+person.id}>근무표</Link>
            <Link to={'/pay?staff='+person.id}>급여 내역</Link>
            {!isDemo && <Link to={'/activity?staff='+person.id}>변경 이력</Link>}
            <div className="operation-actions">
              <button type="button" disabled={loading} className="secondary" onClick={() => edit(person)}>수정</button>
              {!isDemo && person.employment==='ACTIVE' && <ResetPassword person={person} disabled={loading}/>}
              {!shifts.some(s=>s.staffId===person.id) && !history.some(h=>h.staffId===person.id) &&
                <button type="button" className="secondary destructive" onClick={() => remove(person)}>삭제</button>}
            </div>
          </div>
          {!isDemo && <EmploymentHistory person={person}/>}
          </details></article>
        ))}
      </section>
      {!isDemo && <Link to="/settings">직급별 시급 설정 →</Link>}
      {show && <section className="panel">
        <h3>{draft.id ? '직원 정보 수정' : '직원 등록'}</h3>
        {!draft.id && !isDemo && <p className="muted">직원은 등록한 이름으로 로그인해요. 초기 비밀번호는 직원에게 따로 알려 주세요.</p>}
        <form className="operation-form" onSubmit={save} inert={loading}>
          <label>직원 이름 · 로그인 아이디<input ref={nameInput} required maxLength={30} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
          {!isDemo && <label>입사일 (선택)<input type="date" value={draft.hiredOn} required={!!original?.hiredOn}
            onChange={e=>setDraft({...draft,hiredOn:e.target.value})}/></label>}
          {!isDemo && <label>직급
            <select value={draft.gradeId} onChange={event => {
              const grade = grades.find(g => g.id === Number(event.target.value))
              setDraft({ ...draft, gradeId: grade?.id ?? 0, wage: grade ? String(grade.wage) : draft.wage })
            }}>
              <option value="0">직급 미지정 · 시급 직접 입력</option>
              {grades.map(g => <option key={g.id} value={g.id}>{g.name} · {money(g.wage)}</option>)}
            </select>
          </label>}
          <Quantity value={draft.wage} wages={staff.map(s=>s.wage)} change={wage=>setDraft({...draft,wage})}/>
          {selectedGrade && <div className="grade-hint operation-actions">
            {Number(draft.wage) === selectedGrade.wage
              ? '직급 기본 시급입니다. 직원별로 금액을 바꿀 수 있습니다.'
              : <>
                <span>직급 기본 시급은 {money(selectedGrade.wage)}입니다.</span>
                <button type="button" className="secondary" onClick={() => setDraft({ ...draft, wage: String(selectedGrade.wage) })}>기본 시급 적용</button>
              </>}
          </div>}
          {original && !isDemo && <div className="wage-period">
            <strong>현재 시급 {money(original.wage)}</strong>
            {original.wage===Number(draft.wage) && <label className="operation-checkbox">
              <input type="checkbox" checked={draft.scheduleRate} onChange={e=>setDraft({...draft,scheduleRate:e.target.checked})}/>
              현재 시급을 적용할 날짜 지정하기
            </label>}
            {changeRate && <>
              <label>시급 적용 시작일<input type="date" required min={draft.hiredOn || undefined} value={draft.wageFrom}
                onChange={e=>setDraft({...draft,wageFrom:e.target.value})}/></label>
              {draft.wageFrom && <small>{draft.wageFrom}부터 {nextRate ? nextRate.effectiveOn+' 전날까지' : '다음 시급 변경 전까지'} · 기존 근무 {affected.length}건 재계산</small>}
              <small>출근일이 적용 기간에 속하면 이미 승인한 근무도 다시 계산해요. 같은 적용일에 금액을 바꾸면 이전 시급도 이력에 남아요.</small>
            </>}
          </div>}
          {!draft.id && !isDemo && <div className="initial-shift">
            <label className="operation-checkbox"><input type="checkbox" checked={!!schedule} onChange={e => void toggleSchedule(e.target.checked)} />근무 일정도 함께 등록</label>
            {schedule && <details className="first-schedule" open ref={firstSchedule} onInvalidCapture={e=>{e.currentTarget.open=true}}>
              <summary>함께 등록할 근무 · {schedule.dates.length}일 · {schedule.start}–{schedule.end<=schedule.start?'익일 ':''}{schedule.end}</summary>
              <small className="muted">선택한 날짜에만 등록해요. 매주 반복할 일정은 근무표의 ‘관리 · 엑셀’에서 정기 근무로 저장한 뒤 ‘월간 근무표 만들기’로 등록하세요.</small>
              <MonthDays initial={schedule.dates[0] ?? dateKey(new Date())} dates={schedule.dates} onChange={dates=>setSchedule({...schedule,dates})} protectSelection/>
              <ShiftPresets kind="time" value={schedule} apply={hours => setSchedule({...schedule, ...hours})}/>
              <div className="shift-fields clock-fields">
                <Clocks times={schedule} update={part=>setSchedule({...schedule,...part})}/>
              </div>
              <Quantity name="break" value={schedule.breakMinutes} change={breakMinutes=>setSchedule({...schedule,breakMinutes})}/>
              <small className="muted">퇴근 시간이 출근 시간과 같거나 이르면 다음 날 퇴근으로 계산해요.</small>
            </details>}
          </div>}
          {schedule && <small className="check-note">{breakNotice(schedule)}</small>}
          {draft.wage && Number(draft.wage)<rates[(draft.wageFrom||draft.hiredOn||storeToday()).slice(0,4)] && <small className="check-note">적용 연도의 최저시급보다 낮습니다. 시급을 확인하세요.</small>}
          <div className="operation-actions">
            <button className="operation-primary" disabled={loading}>{draft.id ? '변경 저장' : '직원 등록'}</button>
            <button type="button" className="secondary" onClick={async()=>{if(await confirmDiscard('작성을 취소할까요?','작성 내용 삭제'))resetForm()}}>취소</button>
          </div>
        </form>
        <p className="muted" role="status">{message}</p>
      </section>}
    </>
  )
}
