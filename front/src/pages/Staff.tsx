import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { dateKey, isDemo, money, shiftLength, useOperations, type Employee } from '../operations'

const firstShift = () => ({ date: dateKey(new Date()), start: '17:00', end: '23:00', breakMinutes: '0', repeat: false })

export function Staff() {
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
    const initial = schedule && { ...schedule, breakMinutes: Number(schedule.breakMinutes) }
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
          <label>시급 (원)<input required type="number" min="1" step="1" value={draft.wage} onChange={event => setDraft({ ...draft, wage: event.target.value })} /></label>
          {!draft.id && !isDemo && <div className="initial-shift">
            <label className="operation-checkbox"><input type="checkbox" checked={!!schedule} onChange={e => setSchedule(e.target.checked ? firstShift() : undefined)} />근무 일정도 함께 등록</label>
            {schedule && <>
              <div className="shift-fields">
                <label>첫 근무일<input type="date" required value={schedule.date} onChange={e => setSchedule({ ...schedule, date: e.target.value })} /></label>
                <label>출근<input type="time" required value={schedule.start} onChange={e => setSchedule({ ...schedule, start: e.target.value })} /></label>
                <label>퇴근<input type="time" required value={schedule.end} onChange={e => setSchedule({ ...schedule, end: e.target.value })} /></label>
                <label>휴게시간 (분)<input type="number" min="0" max="1439" required value={schedule.breakMinutes} onChange={e => setSchedule({ ...schedule, breakMinutes: e.target.value })} /></label>
              </div>
              <label className="operation-checkbox"><input type="checkbox" checked={schedule.repeat} onChange={e => setSchedule({ ...schedule, repeat: e.target.checked })} />첫날부터 매주 같은 요일에 4주 등록</label>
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
