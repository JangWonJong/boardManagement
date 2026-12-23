import { useFeedback } from '../Feedback'
import { useState } from 'react'
import { employmentOn, money, storeToday, useOperations, type Employee } from '../operations'
import './employment.css'

export const statusLabel = { ACTIVE:'재직', LEAVE:'휴직', LEFT:'퇴사', BEFORE:'입사 예정' }

export function EmploymentHistory({ person }: {person: Employee}) {
  const { ask,toast } = useFeedback()
  const {history, shifts, loading, mutate} = useOperations()
  const [date, setDate] = useState(storeToday)
  const [action, setAction] = useState('')
  const [message, setMessage] = useState('')
  const events = history.filter(h => h.staffId === person.id)
  const current = employmentOn(person, events, date)
  const next = events.filter(h => h.kind !== 'WAGE' && h.effectiveOn > date).at(-1)
  const conflicts = action && action !== 'ACTIVE' ? shifts.filter(s => s.staffId === person.id &&
    s.date >= date && (!next || s.date < next.effectiveOn)) : []
  const options = current === 'LEFT' ? [['ACTIVE','재입사']] : current === 'LEAVE'
    ? [['ACTIVE','복직'],['LEFT','퇴사']] : [['LEAVE','휴직'],['LEFT','퇴사']]
  async function save() {
    const title = options.find(([key])=>key===action)?.[1]
    if (!title || !date || !await ask({
      title:title+' 처리할까요?', action:title+' 처리', danger:action==='LEFT',
      detail:person.name+' · '+date+'부터 '+(action==='ACTIVE'?'로그인과 근무 등록을 허용합니다.':'로그인과 근무 등록을 제한합니다. 기존 급여 기록은 유지됩니다.')
    })) return
    const error = await mutate('/staff/'+person.id+'/employment','POST',{status:action,effectiveOn:date})
    setMessage(error)
    if (!error) toast(date+' '+title+' 처리를 저장했습니다.')
    if (!error) setAction('')
  }
  return <details className="staff-log">
    <summary>입·퇴사 관리 및 시급 이력</summary>
    <div className="staff-events">
      {events.map((event,index) => {
        const previous = events.slice(index+1).find(h=>h.kind!=='WAGE')
        const corrected = events.slice(0,index).some(h=>h.effectiveOn===event.effectiveOn &&
          (h.kind==='WAGE')===(event.kind==='WAGE'))
        return <div key={event.id} className={corrected?'superseded':''}>
          <time>{event.effectiveOn}</time>
          <span>{event.kind==='WAGE' ? money(event.priorWage!)+' → '+money(event.wage!)
            : event.kind==='ACTIVE' ? previous?.kind==='LEFT'?'재입사':'복직' : statusLabel[event.kind]}</span>
          {corrected ? <small>정정 전</small> : event.effectiveOn>storeToday() && <small>예정</small>}
        </div>
      })}
      <div><time>{person.hiredOn ?? '입사일 미지정'}</time><span>최초 시급 {money(person.initialWage ?? person.wage)}</span></div>
    </div>
    <div className="operation-form staff-status">
      <label>상태 적용일<input type="date" min={person.hiredOn ?? undefined} value={date}
        onChange={e=>{setDate(e.target.value);setAction('');setMessage('')}}/></label>
      <label>상태 변경<select disabled={!date || current==='BEFORE'} value={action} onChange={e=>{setAction(e.target.value);setMessage('')}}>
        <option value="">선택일 기준 · {statusLabel[current]}</option>
        {options.map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label>
      <button type="button" className="operation-primary" disabled={!date || !action || loading || !!conflicts.length} onClick={save}>상태 저장</button>
    </div>
    <p className="muted">휴직·퇴사는 적용일 당일부터 로그인과 신규 근무 등록이 제한됩니다. 기존 급여 기록은 유지됩니다.</p>
    {!!conflicts.length && <p role="alert">{conflicts[0].date} 등 근무 {conflicts.length}건이 겹칩니다. 먼저 근무표를 조정해 주세요.</p>}
    {message && <p role="status">{message}</p>}
  </details>
}
