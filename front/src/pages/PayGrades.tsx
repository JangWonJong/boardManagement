import { WageInput } from '../InputOptions'
import { useFeedback } from '../Feedback'
import { useRef, useState, type FormEvent } from 'react'
import { money, useOperations, type PayGrade } from '../operations'

const emptyGrade = { id: 0, name: '', wage: '' }

export function PayGrades() {
  const { toast } = useFeedback()
  const { grades, staff, mutate, loading } = useOperations()
  const [draft, setDraft] = useState(emptyGrade)
  const [message, setMessage] = useState('')
  const nameInput = useRef<HTMLInputElement>(null)

  function edit(grade?: PayGrade) {
    setDraft(grade ? { ...grade, wage: String(grade.wage) } : emptyGrade)
    setMessage('')
    nameInput.current?.focus()
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    const name = draft.name.trim()
    if (!name) return setMessage('직급명을 입력해 주세요.')
    if (grades.some(g => g.id !== draft.id && g.name.toLowerCase() === name.toLowerCase())) {
      return setMessage('이미 등록된 직급 이름입니다.')
    }
    const error = await mutate(draft.id ? '/grades/' + draft.id : '/grades', draft.id ? 'PUT' : 'POST',
      { name, wage: Number(draft.wage) })
    if (error) return setMessage(error)
    setMessage('')
    toast(name + ' 기본 시급을 저장했습니다.')
    setDraft(emptyGrade)
  }

  return (
    <details className="panel grade-panel">
      <summary>직급별 기본 시급 관리 · {grades.length}개</summary>
      <p className="muted">직급을 선택하면 기본 시급이 입력됩니다. 기본 시급을 바꿔도 기존 직원과 등록된 근무의 시급은 유지됩니다.</p>
      {grades.map(grade => (
        <div className="operation-row" key={grade.id}>
          <div><strong>{grade.name}</strong><small>시급 {money(grade.wage)} · 직원 {staff.filter(p => p.gradeId === grade.id).length}명</small></div>
          <div className="operation-actions">
            <button className="secondary" type="button" disabled={loading} onClick={() => edit(grade)}>직급 수정</button>
          </div>
        </div>
      ))}
      <form className="operation-form grade-form" onSubmit={save}>
        <label>직급명<input required ref={nameInput} maxLength={30} placeholder="예: 매니저" value={draft.name}
          onChange={e => setDraft({...draft, name:e.target.value})}/></label>
        <label>기본 시급 (원)<WageInput value={draft.wage} change={wage=>setDraft({...draft,wage})}/></label>
        <div className="operation-actions">
          <button className="operation-primary" disabled={loading}>{draft.id ? '직급 변경 저장' : '직급 등록'}</button>
          {!!draft.id && <button className="secondary" type="button" onClick={() => edit()}>취소</button>}
        </div>
      </form>
      {message && <p className="muted" role="status">{message}</p>}
    </details>
  )
}
