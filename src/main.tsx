import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { Home } from './pages/Home'
import { Schedule } from './pages/Schedule'
import { Payroll } from './pages/Payroll'
import { Staff } from './pages/Staff'
import './styles.css'

const tabs = [
  { path: '/', label: '홈', title: '홈', icon: '▦', Page: Home },
  { path: '/schedule', label: '근무표', title: '근무표', icon: '▦', Page: Schedule },
  { path: '/pay', label: '급여', title: '급여 관리', icon: '▣', Page: Payroll },
  { path: '/staff', label: '직원', title: '직원 관리', icon: '♧', Page: Staff },
]

function ManagerLayout() {
  const { pathname } = useLocation()
  const currentTab = tabs.find(({ path }) => path === pathname.replace(/\/$/, '') || (path === '/' && pathname === '/'))
  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="logo" aria-hidden="true">🎲</span>
          <div><h1>보드게임 카페 매니저</h1><div className="muted">사장님 전용 관리 화면</div></div>
        </div>
        <span className="pill">프로토타입</span>
      </header>
      <div className="workspace">
        <div className="workspace-bar">
          <span className="muted">{currentTab?.title}</span>
          <span className="pill">프로토타입</span>
        </div>
        <main className="workspace-content" id="main-content"><Outlet /></main>
      </div>
      <nav className="tabs" aria-label="주 메뉴">
        {tabs.map(({ path, label, title, icon }) => (
          <NavLink key={path} to={path} end className="tab">
            <span aria-hidden="true">{icon}</span><span className="mobile-label">{label}</span><span className="desktop-label">{title}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <Routes>
      <Route element={<ManagerLayout />}>
        {tabs.map(({ path, Page }) => <Route key={path} path={path} element={<Page />} />)}
        <Route path="*" element={<Navigate replace to="/" />} />
      </Route>
    </Routes>
  </BrowserRouter>,
)
