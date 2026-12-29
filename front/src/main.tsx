import { MessageSquarePlus, Settings, CircleUserRound, BarChart3, CalendarDays, Coins, House, Users } from 'lucide-react'
import { createRoot } from 'react-dom/client'
import { useLocation, createBrowserRouter, createRoutesFromElements, Navigate, NavLink, Outlet, Route, RouterProvider } from 'react-router-dom'
import { CafeDie } from './CafeDie'
import { Home } from './pages/Home'
import { Schedule } from './pages/Schedule'
import { Payroll } from './pages/Payroll'
import { Staff } from './pages/Staff'
import { Sales } from './pages/Sales'
import { isDemo, useOperationsStore } from './operations'
import './styles.css'
import './pages/roster.css'
import { FeedbackProvider } from './Feedback'
import './paper.css'
import {useEffect,useLayoutEffect,useRef} from 'react'
import {Loading} from './Loading'
import {Preferences} from './pages/Preferences'
import {Activity} from './pages/Activity'
import { Access } from './Access'
import './finish.css'
import { Suggestions } from './pages/Suggestions'
import { ThemeButton, ThemeProvider } from './Theme'
import './theme.css'
import './ux.css'
import { useMobileInput } from './useMobileInput'
import { IconProvider, InstallPage, registerCafeApp } from './HomeScreen'
import './home-screen.css'

const primaryTabs = [
  { path: '/', label: '홈', title: '홈', Icon: House, Page: Home },
  { path: '/schedule', label: '근무표', title: '근무표', Icon: CalendarDays, Page: Schedule },
  { path: '/pay', label: '급여', title: '급여 관리', Icon: Coins, Page: Payroll },
  { path: '/staff', label: '직원', title: '직원 관리', Icon: Users, Page: Staff },
]

const tabs = [
  ...primaryTabs,
  ...(!isDemo ? [{ path: '/suggestions', label: '건의', title: '건의 게시판', Icon: MessageSquarePlus, Page: Suggestions }] : []),
  { path:'/settings',label:'설정',title:'설정',Icon:Settings,Page:Preferences },
  ...isDemo?[{ path: '/sales', label: '매출', title: '매출 관리', Icon: BarChart3, Page: Sales }]:[],
]

function ManagerLayout() {
  const operations = useOperationsStore()
  const {pathname}=useLocation()
  const nav=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    const container=nav.current!
    const highlight=container.querySelector<HTMLElement>('.tab-highlight')!
    const active=container.querySelector<HTMLElement>('.tab.active')
    function align(){
      highlight.hidden=!active?.offsetWidth
      if(!active || highlight.hidden) return
      highlight.style.width=active.offsetWidth+'px'
      highlight.style.height=active.offsetHeight+'px'
      highlight.style.transform='translate('+active.offsetLeft+'px,'+active.offsetTop+'px)'
    }
    align()
    const observer=new ResizeObserver(align)
    observer.observe(container)
    if(active) observer.observe(active)
    return ()=>observer.disconnect()
  },[pathname])
  useEffect(()=>{window.scrollTo(0,0)},[pathname])
  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <CafeDie/>
          <h1>보드게임 카페 매니저</h1>
        </div>
        {isDemo && <span className="pill">체험용</span>}
      <ThemeButton/>
      <NavLink className="gear" to="/settings" aria-label="설정"><Settings size={22}/></NavLink></header>
      <div className="workspace">
        <main className="workspace-content" id="main-content">{operations.connectionError && (
          <div className="panel line" role="alert">
            <p>{operations.connectionError}</p>
            <button type="button" className="secondary" onClick={() => void operations.refresh()}>다시 연결</button>
          </div>
        )}
        {isDemo && <p className="muted">공유용 미리보기 · 예시 데이터 · 관리자 기록은 조회만 가능</p>}{operations.initializing ? <Loading label="매장 정보 불러오는 중"/> : !operations.connectionError || pathname==="/settings" ? <Outlet context={operations}/> : null}</main>
      </div>
      <nav ref={nav} className="tabs" aria-label="주 메뉴">
        <span aria-hidden="true" className="tab-highlight"/>
        {tabs.map(({ path, label, title, Icon }) => (
          <NavLink key={path} to={path} end className={!primaryTabs.some(t=>t.path===path) ? 'tab desktop-tab' : 'tab'}>
            <Icon size={21} aria-hidden="true" /><span className="mobile-label">{label}</span><span className="desktop-label">{title}</span>
          </NavLink>
        ))}
      <ThemeButton/>
      <NavLink className="owner-link" to="/settings"><CircleUserRound/>사장님</NavLink></nav>
    </div>
  )
}

function Application(){
  useMobileInput()
  return <FeedbackProvider><Access><Outlet/></Access></FeedbackProvider>
}

const router = createBrowserRouter(createRoutesFromElements(
  <>
  {!isDemo && <Route path="/install/:icon" element={<InstallPage/>}/>}
  <Route element={<Application/>}>
    <Route element={<ManagerLayout />}>
      {tabs.map(({ path, Page }) => <Route key={path} path={path} element={<Page />} />)}
      {!isDemo && <Route path="/activity" element={<Activity/>}/>}
      <Route path="*" element={<Navigate replace to="/" />} />
    </Route>
  </Route>
  </>
), {basename:import.meta.env.BASE_URL})

createRoot(document.getElementById('root')!).render(<ThemeProvider><IconProvider><RouterProvider router={router}/></IconProvider></ThemeProvider>)
if (!isDemo) registerCafeApp()
