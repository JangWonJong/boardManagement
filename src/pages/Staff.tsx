import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { money, newId, useOperations, type Employee } from '../operations'

export function Staff() {
  const { staff, shifts, update } = useOperations()
  const [draft, setDraft] = useState({ id: 0, name: '', wage: '' })
  const [message, setMessage] = useState('')

  function edit(person: Employee) {
    setMessage('')
    setDraft({ ...person, wage: String(person.wage) })
  }

  function save(event: FormEvent) {
    event.preventDefault()
    const name = draft.name.trim()
    const wage = Number(draft.wage)
    if (!name || !Number.isSafeInteger(wage) || wage < 1) {
      setMessage('이름과 올바른 시급을 입력해 주세요.')
      return
    }
    const id = draft.id || newId()
    const error = update(current => {
      if (draft.id && !current.staff.some(person => person.id === draft.id)) {
        throw new Error('이미 삭제된 직원입니다.')
      }
      const person = { id, name, wage }
      return { ...current, staff: draft.id ? current.staff.map(item => item.id === id ? person : item) : [...current.staff, person] }
    })
    setMessage(error || '직원 정보를 저장했습니다.')
    if (!error) setDraft({ id: 0, name: '', wage: '' })
  }

  function remove(person: Employee) {
    if (!window.confirm(person.name + ' 직원을 삭제할까요?')) return
    const error = update(current => {
      if (current.shifts.some(shift => shift.staffId === person.id)) throw new Error('근무 기록이 있는 직원은 삭제할 수 없습니다.')
      return { ...current, staff: current.staff.filter(item => item.id !== person.id) }
    })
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
        <form className="operation-form" onSubmit={save}>
          <label>직원 이름<input required maxLength={30} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
          <label>시급 (원)<input required type="number" min="1" step="1" value={draft.wage} onChange={event => setDraft({ ...draft, wage: event.target.value })} /></label>
          <div className="operation-actions">
            <button className="operation-primary">{draft.id ? '변경 저장' : '직원 등록'}</button>
            {!!draft.id && <button type="button" className="secondary" onClick={() => setDraft({ id: 0, name: '', wage: '' })}>취소</button>}
          </div>
        </form>
        <p className="muted" role="status">{message}</p>
      </section>
    </>
  )
}
