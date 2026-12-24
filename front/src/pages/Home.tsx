import { duration } from './PayStatement'
import { HomeSalesTrend } from './SalesTrend'
import { BarChart3, CalendarDays, ChevronRight, Clock, Coins, Plug, Users } from 'lucide-react'
import { Link } from 'react-router-dom'

import { useEffect, useState } from 'react'
import { api, dateKey, shiftName, isDemo, money, useOperations, type PayrollRow } from '../operations'
import { WorkChanges } from '../WorkChanges'

const shortcuts = [
  { path: '/schedule', label: '근무표', description: '오늘과 이번 달 일정', Icon: CalendarDays },
  { path: '/sales', label: '매출 관리', description: isDemo ? '시간대·테이블별 매출' : 'POS 연결 상태', Icon: BarChart3 },
  { path: '/pay', label: '급여 관리', description: '월별 정산과 명세서', Icon: Coins },
  { path: '/staff', label: '직원 관리', description: '직원 목록과 등록', Icon: Users },
]

export function Home() {
  const { staff, shifts, presets, refresh } = useOperations()
  const today = dateKey(new Date())
  const month = today.slice(0, 7)
  const [payroll, setPayroll] = useState<PayrollRow[]>()
  useEffect(() => {
    let active = true
    api<PayrollRow[]>('/payroll?month=' + month).then(rows => {
      if (active) setPayroll(rows)
    }).catch(() => { if (active) setPayroll(undefined) })
    return () => { active = false }
  }, [shifts, month])
  const todayShifts = shifts.filter(shift => shift.date === today).sort((a, b) => a.start.localeCompare(b.start))
  const summary = [
    { label: '오늘 근무', value: new Set(todayShifts.map(shift => shift.staffId)).size + '명', Icon: CalendarDays },
    { label: '이번 달 근무시간', value: payroll ? duration(payroll.reduce((sum, row) => sum + row.minutes, 0)) : '—', Icon: Clock },
    { label: '이번 달 기본급', value: payroll ? money(payroll.reduce((sum, row) => sum + row.pay, 0)) : '—', Icon: Coins },
    { label: '재직 직원', value: staff.filter(s=>!s.employment || s.employment==='ACTIVE').length + '명', Icon: Users },
  ]
  return (
    <>
      <header className="home-heading">
        <h2>매장 현황</h2>
        <p className="muted">{isDemo ? '예시 근무와 급여를 확인할 수 있습니다.' : new Date().toLocaleDateString('ko-KR',{year:'numeric',month:'long',day:'numeric',weekday:'long'})}</p>
      </header>

      <dl className="grid home-stats" aria-label="근무 요약">
        {summary.map(({ Icon, label, value }) => (
          <div key={label} className="stat">
            <dt><Icon size={19} aria-hidden="true" />{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {!isDemo && <WorkChanges refresh={refresh} />}

      <section className="home-shortcut-section" aria-labelledby="home-shortcuts">
        <h3 id="home-shortcuts">바로가기</h3>
        <div className="grid home-shortcuts">
          {shortcuts.map(({ path, label, description, Icon }) => (
            <Link key={path} to={path} className="home-shortcut">
              <span className="home-shortcut-icon"><Icon size={20} aria-hidden="true" /></span>
              <span><strong>{label}</strong><small>{description}</small></span>
              <ChevronRight size={16} aria-hidden="true" className="home-shortcut-arrow" />
            </Link>
          ))}
        </div>
      </section>

      {isDemo && <HomeSalesTrend />}

      <div className="home-details">
        <section className="panel">
          <h3>오늘 근무 일정</h3>
          {todayShifts.length === 0 && <p className="empty">오늘 등록된 근무가 없습니다. <Link to="/schedule">근무표 보기</Link></p>}
          {todayShifts.map(shift => (
            <div key={shift.id} className="operation-row">
              <strong>{staff.find(person => person.id === shift.staffId)?.name}</strong>
              <span>{shiftName(shift,presets)} {shift.start}–{shift.end<=shift.start?'익일 ':''}{shift.end}</span>
            </div>
          ))}
        </section>
        <section className="panel">
          <h3>매출 연동 상태</h3>
          <Link to="/sales?view=pos" className="home-status-link">
            <Plug size={18} aria-hidden="true" />
            <span><strong>POS 미연결</strong><small>연동 상태 보기</small></span>
            <ChevronRight size={16} aria-hidden="true" />
          </Link>
        </section>
      </div>
    </>
  )
}
