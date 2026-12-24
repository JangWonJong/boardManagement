import { BarChart3, CalendarDays, Coins, Dice5, House, Users } from 'lucide-react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes } from 'react-router-dom'
import { Home } from './pages/Home'
import { Schedule } from './pages/Schedule'
import { Payroll } from './pages/Payroll'
import { Staff } from './pages/Staff'
import { Sales } from './pages/Sales'
import { isDemo, useOperationsStore } from './operations'
import './styles.css'
import './pages/roster.css'
import { FeedbackProvider } from './Feedback'
import { AccountBar, Access } from './Access'

const primaryTabs = [
  { path: '/', label: '홈', title: '홈', Icon: House, Page: Home },
  { path: '/schedule', label: '근무표', title: '근무표', Icon: CalendarDays, Page: Schedule },
  { path: '/pay', label: '급여', title: '급여 관리', Icon: Coins, Page: Payroll },
  { path: '/staff', label: '직원', title: '직원 관리', Icon: Users, Page: Staff },
]

const tabs = [
  ...primaryTabs,
  { path: '/sales', label: '매출', title: '매출 관리', Icon: BarChart3, Page: Sales },
]

function ManagerLayout() {
  const operations = useOperationsStore()
  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="logo" aria-hidden="true"><Dice5 size={28} /></span>
          <h1>보드게임 카페 매니저</h1>
        </div>
        {isDemo && <span className="pill">체험용</span>}
      </header>
      <div className="workspace">
        <main className="workspace-content" id="main-content">{operations.connectionError && (
          <div className="panel line" role="alert">
            <p>{operations.connectionError}</p>
            <button type="button" className="secondary" onClick={() => void operations.refresh()}>다시 연결</button>
          </div>
        )}
        <AccountBar />
        {isDemo && <p className="muted">공유용 미리보기 · 예시 데이터 · 관리자 기록은 조회만 가능</p>}<Outlet context={operations} /></main>
      </div>
      <nav className="tabs" aria-label="주 메뉴">
        {tabs.map(({ path, label, title, Icon }) => (
          <NavLink key={path} to={path} end className={path === '/sales' ? 'tab desktop-tab' : 'tab'}>
            <Icon size={21} aria-hidden="true" /><span className="mobile-label">{label}</span><span className="desktop-label">{title}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <BrowserRouter basename={import.meta.env.BASE_URL}>
    <FeedbackProvider><Access><Routes>
      <Route element={<ManagerLayout />}>
        {tabs.map(({ path, Page }) => <Route key={path} path={path} element={<Page />} />)}
        <Route path="*" element={<Navigate replace to="/" />} />
      </Route>
    </Routes></Access></FeedbackProvider>
  </BrowserRouter>,
)
