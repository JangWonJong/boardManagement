import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, dateKey, hours, money, paidMinutes, shiftPay, useOperations, type PayrollRow } from '../operations'

function download(content: string, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function Payroll() {
  const { staff, shifts } = useOperations()
  const [month, setMonth] = useState(() => dateKey(new Date()).slice(0, 7))
  const [result, setResult] = useState<{ month: string; rows: PayrollRow[] }>()
  const [error, setError] = useState('')
  const totals = result?.month === month ? result.rows : []
  const ready = result?.month === month

  useEffect(() => {
    let cancelled = false
    setError('')
    api<PayrollRow[]>('/payroll?month=' + encodeURIComponent(month))
      .then(rows => { if (!cancelled) setResult({ month, rows }) })
      .catch(() => { if (!cancelled) setError('급여 집계를 불러올 수 없습니다.') })
    return () => { cancelled = true }
  }, [month])

  function exportCsv() {
    const rows = [
      ['직원', '근무 횟수', '유급 근무시간', '기본 예상 급여(원)'],
      ...totals.map(({ person, entries, minutes, pay }) => [
        /^[\s]*[=+@-]/.test(person.name) ? "'" + person.name : person.name,
        entries.length, (minutes / 60).toFixed(2), pay,
      ]),
    ]
    const csv = rows.map(row => row.map(value => '"' + String(value).replace(/"/g, '""') + '"').join(',')).join('\r\n')
    download('\uFEFF' + csv, 'text/csv;charset=utf-8', '급여집계_' + month + '.csv')
  }

  return (
    <>
      <h2>급여 관리</h2>
      <div className="line">
        <label className="operation-month">집계 월<input type="month" required value={month} onChange={event => { if (event.target.value) setMonth(event.target.value) }} /></label>
        <Link to="/schedule" className="secondary">근무표 보기</Link>
      </div>
      <div className="summary">
        <div className="muted">예상 인건비 합계 · 근무 {totals.reduce((sum, row) => sum + row.entries.length, 0)}건</div>
        <strong>{ready ? money(totals.reduce((sum, item) => sum + item.pay, 0)) : error || '집계 불러오는 중…'}</strong>
      </div>
      <section className="panel">
        <h3>직원별 예상 급여</h3>
        {ready && totals.length === 0 && <p className="empty">등록된 직원이 없습니다.</p>}
        {totals.map(({ person, entries, minutes, pay }) => (
          <details className="payroll-person" key={person.id}>
            <summary>{person.name} · {entries.length}회 · {hours(minutes)} · <strong>{money(pay)}</strong></summary>
            {entries.length === 0 && <p className="muted">선택한 달의 근무 기록이 없습니다.</p>}
            {entries.map(shift => (
              <div className="operation-row" key={shift.id}>
                <span>{shift.date} · {shift.start}–{shift.end}<small>{hours(paidMinutes(shift))} · 적용 시급 {money(shift.wage)}</small></span>
                <strong>{money(shiftPay(shift))}</strong>
              </div>
            ))}
          </details>
        ))}
        <p className="muted">기본 예상 급여입니다. 수당과 공제는 집계 범위에서 제외됩니다.</p>
      </section>
      <section className="panel">
        <h3>내보내기 · 백업</h3>
        <div className="operation-actions operation-export">
          <button type="button" className="secondary" disabled={!ready} onClick={exportCsv}>선택 월 CSV</button>
          <button type="button" className="secondary" onClick={() => download(
            JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), staff, shifts }, null, 2),
            'application/json', '카페관리_백업_' + dateKey(new Date()) + '.json',
          )}>전체 기록 JSON</button>
        </div>
      </section>
    </>
  )
}
