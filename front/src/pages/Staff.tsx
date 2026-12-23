import { useDirect, TimeSwitch, Clocks, Quantity } from '../InputOptions'
import { useState, type FormEvent } from 'react'
import { MonthDays } from './MonthDays'
import { Link } from 'react-router-dom'
import { dateKey, isDemo, money, shiftLength, useOperations, type Employee } from '../operations'

const firstShift = () => ({ dates: [] as string[], start: '17:00', end: '23:00', breakMinutes: '0' })

export function Staff() {
  const modeTime = useDirect('time')
  const [schedule, setSchedule] = useState<ReturnType<typeof firstShift>>()
  const { staff, shifts, mutate, loading } = useOperations()
  const [draft, setDraft] = useState({ id: 0, name: '', wage: '' })
  const [message, setMessage] = useState('')

  function edit(person: Employee) {
    setMessage('')
    setSchedule(undefined)
    setDraft({ ...person, wage: String(person.wage) })
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    const name = draft.name.trim()
    const wage = Number(draft.wage)
    if (!name || !Number.isSafeInteger(wage) || wage < 1) {
      setMessage('이름과 올바른 시급을 입력해 주세요.')
      return
    }
    if (schedule && Number(schedule.breakMinutes) >= shiftLength(schedule.start, schedule.end)) {
      setMessage('휴게시간은 전체 근무시간보다 짧아야 합니다.')
      return
    }
    if (schedule && (!schedule.dates.length || schedule.dates.length>300)) {
      setMessage('근무일을 1~300일 선택해 주세요.')
      return
    }
    const initial = schedule && { ...schedule, date:schedule.dates[0], breakMinutes: Number(schedule.breakMinutes) }
    setMessage('저장 중…')
    const error = await mutate(draft.id ? '/staff/' + draft.id : '/staff', draft.id ? 'PUT' : 'POST', { name, wage, schedule: initial })
    setMessage(error || (schedule ? '직원과 근무 일정을 함께 등록했습니다.' : '직원 정보를 저장했습니다.'))
    if (!error) setSchedule(undefined)
    if (!error) setDraft({ id: 0, name: '', wage: '' })
  }

  async function remove(person: Employee) {
    if (!window.confirm(person.name + ' 직원을 삭제할까요?')) return
    setMessage('저장 중…')
    const error = await mutate('/staff/' + person.id, 'DELETE')
    if (!error && draft.id === person.id) setDraft({ id: 0, name: '', wage: '' })
    setMessage(error || '직원을 삭제했습니다.')
  }

  return (
    <>
      <h2>직원 관리</h2>
      <section className="panel">
        <div className="line"><h3>직원 목록 · {staff.length}명</h3><Link className="secondary" to="/schedule">근무표 보기</Link></div>
        {staff.length === 0 && <p className="empty">등록된 직원이 없습니다.</p>}
        {staff.map(person => (
          <div className="operation-row" key={person.id}>
            <div><strong>{person.name}</strong><small>시급 {money(person.wage)} · 근무 {shifts.filter(shift => shift.staffId === person.id).length}건</small></div>
            <div className="operation-actions">
              <button type="button" className="secondary" onClick={() => edit(person)}>수정</button>
              <button type="button" className="secondary" onClick={() => remove(person)}>삭제</button>
            </div>
          </div>
        ))}
      </section>
      <section className="panel">
        <h3>{draft.id ? '직원 정보 수정' : '직원 등록'}</h3>
        {!draft.id && !isDemo && <p className="muted">이름이 로그인 아이디가 됩니다. 공통 초기 비밀번호는 첫 로그인 후 변경하도록 안내해 주세요.</p>}
        <form className="operation-form" onSubmit={save}>
          <label>직원 이름 · 로그인 아이디<input required maxLength={30} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
          <Quantity value={draft.wage} wages={staff.map(s=>s.wage)} change={wage=>setDraft({...draft,wage})}/>
          {!draft.id && !isDemo && <div className="initial-shift">
            <label className="operation-checkbox"><input type="checkbox" checked={!!schedule} onChange={e => setSchedule(e.target.checked ? firstShift() : undefined)} />근무 일정도 함께 등록</label>
            {schedule && <>
              <MonthDays initial={dateKey(new Date())} dates={schedule.dates} onChange={dates=>setSchedule({...schedule,dates})}/>
              <TimeSwitch {...modeTime}/>
              <div className="shift-fields clock-fields">
                <Clocks direct={modeTime.direct} times={schedule} update={part=>setSchedule({...schedule,...part})}/>
              </div>
              <Quantity value={schedule.breakMinutes} change={breakMinutes=>setSchedule({...schedule,breakMinutes})}/>
              <small className="muted">퇴근이 출근보다 이르거나 같으면 다음 날로 계산합니다.</small>
            </>}
          </div>}
          <div className="operation-actions">
            <button className="operation-primary" disabled={loading}>{draft.id ? '변경 저장' : '직원 등록'}</button>
            {!!draft.id && <button type="button" className="secondary" onClick={() => setDraft({ id: 0, name: '', wage: '' })}>취소</button>}
          </div>
        </form>
        <p className="muted" role="status">{message}</p>
      </section>
    </>
  )
}
