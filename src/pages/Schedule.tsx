import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { dateKey, money, newId, shiftLength, shiftPay, useOperations, type Shift } from '../operations'

const initial = { id: 0, staffId: '', start: '18:00', end: '23:00', breakMinutes: '0', repeat: false }

export function Schedule() {
  const { staff, shifts, update } = useOperations()
  const [date, setDate] = useState(() => new Date())
  const [draft, setDraft] = useState(initial)
  const [message, setMessage] = useState('')
  const year = date.getFullYear()
  const month = date.getMonth()
  const days = new Date(year, month + 1, 0).getDate()
  const offset = new Date(year, month, 1).getDay()
  const selected = dateKey(date)
  const dayShifts = shifts.filter(shift => shift.date === selected).sort((a, b) => a.start.localeCompare(b.start))
  const occupiedDates = new Set(shifts.map(shift => shift.date))

  function select(next: Date) {
    setDate(next)
    setDraft(initial)
    setMessage('')
  }

  function edit(shift: Shift) {
    setDraft({ ...shift, staffId: String(shift.staffId), breakMinutes: String(shift.breakMinutes), repeat: false })
    setMessage('')
  }

  function save(event: FormEvent) {
    event.preventDefault()
    const staffId = Number(draft.staffId)
    const breakMinutes = Number(draft.breakMinutes)
    if (!Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes >= shiftLength(draft.start, draft.end)) {
      setMessage('휴게시간은 전체 근무시간보다 짧아야 합니다.')
      return
    }
    const error = update(current => {
      const person = current.staff.find(item => item.id === staffId)
      if (!person) throw new Error('근무할 직원을 선택해 주세요.')
      const previous = current.shifts.find(shift => shift.id === draft.id)
      if (draft.id && !previous) throw new Error('이미 삭제된 일정입니다.')
      const wage = previous?.staffId === staffId ? previous.wage : person.wage
      const base = { staffId, wage, start: draft.start, end: draft.end, breakMinutes }
      const additions = Array.from({ length: !previous && draft.repeat ? 4 : 1 }, (_, index) => ({
        ...base,
        id: previous?.id ?? newId(),
        date: dateKey(new Date(year, month, date.getDate() + index * 7)),
      }))
      return { ...current, shifts: [...current.shifts.filter(shift => shift.id !== draft.id), ...additions] }
    })
    setMessage(error || '근무 일정을 저장했습니다.')
    if (!error) setDraft(initial)
  }

  function remove(shift: Shift) {
    if (!window.confirm('이 근무 일정을 삭제할까요?')) return
    const error = update(current => ({ ...current, shifts: current.shifts.filter(item => item.id !== shift.id) }))
    if (!error && draft.id === shift.id) setDraft(initial)
    setMessage(error || '근무 일정을 삭제했습니다.')
  }

  return (
    <>
      <h2>근무표</h2>
      <div className="schedule-layout">
        <div className="schedule-board">
          <div className="line">
            <button type="button" className="secondary" aria-label="이전 달" onClick={() => select(new Date(year, month - 1, 1))}>‹</button>
            <strong className="month">{year}년 {month + 1}월</strong>
            <button type="button" className="secondary" aria-label="다음 달" onClick={() => select(new Date(year, month + 1, 1))}>›</button>
          </div>
          <div className="calendar">
            {['일', '월', '화', '수', '목', '금', '토'].map(day => <div key={day} className="weekday">{day}</div>)}
            {Array.from({ length: offset }, (_, index) => <div key={'blank-' + index} aria-hidden="true" />)}
            {Array.from({ length: days }, (_, index) => {
              const next = new Date(year, month, index + 1)
              const hasShift = occupiedDates.has(dateKey(next))
              return (
                <button type="button" className="day" key={index} aria-pressed={index + 1 === date.getDate()}
                  aria-label={(month + 1) + '월 ' + (index + 1) + '일' + (hasShift ? ', 근무 일정 있음' : '')}
                  onClick={() => select(next)}>
                  {index + 1}{hasShift && <span className="day-marker" />}
                </button>
              )
            })}
          </div>
        </div>
        <div className="schedule-details">
          <section className="panel">
            <h3>{month + 1}월 {date.getDate()}일 근무</h3>
            {dayShifts.length === 0 && <p className="empty">등록된 근무가 없습니다.</p>}
            {dayShifts.map(shift => (
              <div key={shift.id} className="operation-row">
                <div><strong>{staff.find(person => person.id === shift.staffId)?.name}</strong>
                  <small>{shift.start}–{shift.end} · 휴게 {shift.breakMinutes}분 · {money(shiftPay(shift))}</small></div>
                <div className="operation-actions">
                  <button type="button" className="secondary" onClick={() => edit(shift)}>수정</button>
                  <button type="button" className="secondary" onClick={() => remove(shift)}>삭제</button>
                </div>
              </div>
            ))}
          </section>
          <section className="panel">
            <h3>{draft.id ? '근무 수정' : '근무 일정 추가'}</h3>
            {staff.length === 0 ? <p><Link to="/staff">직원을 먼저 등록해 주세요.</Link></p> : (
              <form className="operation-form" onSubmit={save}>
                <label><span id="schedule-staff-label">직원</span><select aria-labelledby="schedule-staff-label" required value={draft.staffId} onChange={event => setDraft({ ...draft, staffId: event.target.value })}>
                  <option value="">직원 선택</option>
                  {staff.map(person => <option key={person.id} value={person.id}>{person.name} · {money(person.wage)}</option>)}
                </select></label>
                <div className="operation-fields">
                  <label>출근<input required type="time" value={draft.start} onChange={event => setDraft({ ...draft, start: event.target.value })} /></label>
                  <label>퇴근<input required type="time" value={draft.end} onChange={event => setDraft({ ...draft, end: event.target.value })} /></label>
                </div>
                <label>휴게시간 (분)<input required type="number" min="0" step="1" value={draft.breakMinutes} onChange={event => setDraft({ ...draft, breakMinutes: event.target.value })} /></label>
                {!draft.id && <label className="operation-checkbox"><input type="checkbox" checked={draft.repeat} onChange={event => setDraft({ ...draft, repeat: event.target.checked })} />매주 같은 요일에 4주 등록</label>}
                <div className="operation-actions">
                  <button className="operation-primary">{draft.id ? '변경 저장' : '일정 등록'}</button>
                  {!!draft.id && <button type="button" className="secondary" onClick={() => setDraft(initial)}>취소</button>}
                </div>
                <small className="muted">퇴근 시각이 출근 시각보다 빠르거나 같으면 다음 날로 계산합니다.</small>
              </form>
            )}
            <p className="muted" role="status">{message}</p>
          </section>
        </div>
      </div>
    </>
  )
}
