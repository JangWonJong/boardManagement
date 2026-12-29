import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, Clock3, MoonStar, Sun, Dices, X } from 'lucide-react'

const options = {
  auto: { name: '시간에 따라 자동', Icon: Clock3 },
  sun: { name: '햇살 카페', Icon: Sun },
  mint: { name: '민트', Icon: Dices },
  night: { name: '밤 카페', Icon: MoonStar },
}
type Mode = keyof typeof options
const key = 'cafe.theme.v1'
const clock = new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Seoul', hour:'2-digit', hourCycle:'h23'})
function byTime(): 'sun' | 'night' {
  const hour = Number(clock.format(new Date()))
  return hour >= 6 && hour < 18 ? 'sun' : 'night'
}
function readMode():Mode {
  try {
    const value=localStorage.getItem(key)
    if (value && Object.hasOwn(options,value)) return value as Mode
  } catch { /* Storage may be unavailable on a shared device. */ }
  return 'auto'
}
const ThemeContext=createContext<{mode:Mode, active:Mode, select:(mode:Mode)=>void, temporary:boolean}|null>(null)

export function ThemeProvider({children}:{children:ReactNode}) {
  const [mode,setMode]=useState(readMode)
  const [period,setPeriod]=useState(byTime)
  const [temporary,setTemporary]=useState(false)
  const active=mode==='auto'?period:mode
  useLayoutEffect(()=>{
    document.documentElement.dataset.theme=active
    const color = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (color) color.content = active==='night' ? '#081e24' : active==='mint' ? '#f8faf3' : '#faf7ee'
  },[active])
  useEffect(()=>{
    function sync(e:StorageEvent){
      if(e.key===key || e.key===null){setMode(readMode());setPeriod(byTime());setTemporary(false)}
    }
    window.addEventListener('storage',sync)
    return ()=>window.removeEventListener('storage',sync)
  },[])
  useEffect(()=>{
    if(mode!=='auto')return
    let timer:number
    function update(){
      clearTimeout(timer)
      setPeriod(byTime())
      timer=window.setTimeout(update,60000-Date.now()%60000)
    }
    update()
    document.addEventListener('visibilitychange',update)
    window.addEventListener('pageshow',update)
    return ()=>{
      clearTimeout(timer)
      document.removeEventListener('visibilitychange',update)
      window.removeEventListener('pageshow',update)
    }
  },[mode])
  function select(value:Mode) {
    setMode(value)
    setPeriod(byTime())
    try {localStorage.setItem(key,value);setTemporary(false)}
    catch {setTemporary(true)}
  }
  return <ThemeContext.Provider value={{mode,active,select,temporary}}>{children}</ThemeContext.Provider>
}

function ThemeChoices(){
  const {mode,active,select,temporary}=useContext(ThemeContext)!
  return <div className="theme-choices">
    <div role="group" aria-label="테마 선택">
      {(Object.keys(options) as Mode[]).map(value=>{
        const {name,Icon}=options[value]
        return <button type="button" key={value} data-choice={value} aria-pressed={mode===value} onClick={()=>select(value)}>
          <span aria-hidden="true"><Icon size={21}/></span>
          {name}
          {mode===value && <Check size={18} aria-hidden="true"/>}
        </button>
      })}
    </div>
    <p role="status">{mode==='auto'?'현재 '+options[active].name+' · 한국 시간 기준':'다른 테마를 고를 때까지 유지돼요.'}</p>
    <div className="theme-hours">자동 전환 · 06시 햇살 카페 / 18시 밤 카페</div>
    <small>민트는 직접 선택할 때만 적용돼요.</small>
    <small>{temporary?'브라우저 저장이 차단되어 새로고침하면 설정이 사라져요.':'이 브라우저에 저장되며 모든 계정에 적용돼요.'}</small>
  </div>
}

export function ThemePanel(){
  return <section className="panel"><h3>화면 테마</h3><ThemeChoices/></section>
}

export function ThemeButton(){
  const {mode,active}=useContext(ThemeContext)!
  const dialog=useRef<HTMLDialogElement>(null)
  const Icon=options[active].Icon
  return <>
    <button type="button" className="theme-open" aria-haspopup="dialog" aria-label="화면 테마"
      onClick={()=>dialog.current?.showModal()}><Icon size={18}/>테마<span>{mode==='auto'?'자동':options[active].name}</span></button>
    {createPortal(<dialog className="theme-dialog" ref={dialog} aria-label="화면 테마"
      onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close()}}>
      <div><header><h2>화면 테마</h2><button type="button" aria-label="닫기" onClick={()=>dialog.current?.close()}><X size={20}/></button></header>
      <ThemeChoices/></div>
    </dialog>,document.body)}
  </>
}
