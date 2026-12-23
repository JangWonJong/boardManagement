import { useEffect, useState } from 'react'
import { CalendarDays, Download, DatabaseBackup } from 'lucide-react'
import { ManagementActions } from './ManagementActions'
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
  const { staff, shifts, grades, history, loading, connectionError } = useOperations()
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
      <div className="line management-heading">
        <h2>급여 관리</h2>
        <label className="operation-month">집계 월<input type="month" required value={month} onChange={event => { if (event.target.value) setMonth(event.target.value) }} /></label>
      </div>
      <div className="plan-stats">
        <div><span>근무 직원</span><strong>{ready ? totals.filter(row => row.entries.length).length+'명' : '–'}</strong></div>
        <div><span>근무 횟수</span><strong>{ready ? totals.reduce((n, row) => n + row.entries.length, 0)+'회' : '–'}</strong></div>
        <div><span>유급 근무시간</span><strong>{ready ? hours(totals.reduce((n, row) => n + row.minutes, 0)) : '–'}</strong></div>
        <div><span>예상 인건비 합계</span><strong>{ready ? money(totals.reduce((n, row) => n + row.pay, 0)) : error || '집계 불러오는 중…'}</strong></div>
      </div>
      <ManagementActions label="급여 관리 작업" actions={[
        { title: '급여표 다운로드', hint: Number(month.slice(5))+'월 직원별 급여 · CSV', icon: Download, tone: 'mint',
          disabled: !ready, onClick: exportCsv },
        { title: '근무표 보기', hint: '근무 일정 확인', icon: CalendarDays, tone: 'sky', to: '/schedule' },
        { title: '직원·근무 백업', hint: '전체 기간 · JSON', icon: DatabaseBackup, tone: 'peach',
          disabled: loading || !!connectionError, onClick: () => download(
            JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), staff, shifts, grades, history }, null, 2),
            'application/json', '카페관리_백업_' + dateKey(new Date()) + '.json',
          ) },
      ]}/>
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
    </>
  )
}
