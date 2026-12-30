import {Check, ChevronDown, Copy, ArrowUpRight, Share, SquarePlus} from 'lucide-react'
import {createContext, useContext, useEffect, useState, type ReactNode} from 'react'
import {Navigate, useParams} from 'react-router-dom'
import {icons, defaultIcon, iconIds, iconFile, installPath, manifestFile, type AppIcon} from './appIcons'

const base = import.meta.env.BASE_URL
const key = 'cafe.appIcon.v1'
export const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1)
export const standalone = !!(navigator as Navigator & {standalone?:boolean}).standalone
  || matchMedia('(display-mode: standalone)').matches
const valid = (value?:string|null):value is AppIcon => !!value && Object.hasOwn(icons,value)
const IconContext=createContext({icon:defaultIcon,select:(_id:AppIcon)=>{},temporary:false})

function savedIcon(){
  try {
    const stored=localStorage.getItem(key)
    if(valid(stored)) return stored
  } catch { /* Private browsing */ }
  const launch=new URLSearchParams(location.search).get('launchIcon')
  return standalone && valid(launch) ? launch : defaultIcon
}

export function IconProvider({children}:{children:ReactNode}){
  const [icon,setIcon]=useState(savedIcon)
  const [temporary,setTemporary]=useState(false)
  const install=iconIds.find(id=>location.pathname.replace(/\/?$/,'/')===base+installPath(id))
  function select(id:AppIcon){
    setIcon(id)
    try { localStorage.setItem(key,id);setTemporary(false) }
    catch { setTemporary(true) }
  }
  useEffect(()=>{
    if(import.meta.env.MODE==='demo')return
    if(standalone && (install || location.search.includes('launchIcon='))) select(install??savedIcon())
    function sync(e:StorageEvent){ if(e.key===key||e.key===null)setIcon(savedIcon()) }
    window.addEventListener('storage',sync)
    return ()=>window.removeEventListener('storage',sync)
  },[])
  useEffect(()=>{
    const id=install??icon
    const links={'apple-touch-icon':iconFile(id,180),icon:iconFile(id,192),manifest:manifestFile(id)}
    for(const [rel,file] of Object.entries(links)){
      const node=document.querySelector<HTMLLinkElement>('link[rel="'+rel+'"]')
      if(node && node.getAttribute('href')!==base+file)node.href=base+file
    }
  },[icon,install])
  return <IconContext.Provider value={{icon,select,temporary}}>{children}</IconContext.Provider>
}

export function AppLogo(){
  const {icon}=useContext(IconContext)
  return <img className="app-logo" alt="" width="48" height="48" src={base+iconFile(icon,180)}/>
}

export function registerCafeApp() {
  if (!window.isSecureContext || !('serviceWorker' in navigator)) return
  navigator.serviceWorker.register(base+'cafe-sw.js', {scope:base, updateViaCache:'none'})
    .catch(() => console.warn('오프라인 안내를 준비하지 못했어요. 온라인으로 계속 사용할 수 있어요.'))
}

export function HomeScreenGuide({expanded=false}:{expanded?:boolean}) {
  if(expanded) return <section className="panel"><h3>앱 아이콘</h3><IconPicker/></section>
  return <details className="home-screen-guide">
    <summary>
      <AppLogo/> 앱 아이콘 · 홈 화면에 추가 <ChevronDown size={17} aria-hidden="true"/>
    </summary>
    <IconPicker/>
  </details>
}

function IconPicker(){
  const {icon,select,temporary}=useContext(IconContext)
  return <div className="icon-picker">
    <div role="group" aria-label="앱 아이콘 선택">
      {iconIds.map(id=><button key={id} type="button" aria-pressed={icon===id} onClick={()=>select(id)}>
        <span><img alt="" width="64" height="64" src={base+iconFile(id,180)}/>
          {icon===id && <Check size={18} aria-hidden="true"/>}</span>
        {icons[id]}
      </button>)}
    </div>
    <small role="status">{temporary?'저장할 수 없어 이 화면에서만 적용돼요.':'선택한 아이콘은 이 브라우저에 저장돼요. 테마를 바꿔도 유지돼요.'}</small>
    <InstallActions key={icon} icon={icon}/>
  </div>
}

function InstallActions({icon}:{icon:AppIcon}){
  const [copy,setCopy]=useState<'done'|'manual'>()
  const url=new URL(base+installPath(icon),location.origin).href
  async function copyLink(){
    try { await navigator.clipboard.writeText(url); setCopy('done') }
    catch { setCopy('manual') }
  }
  return <>
    <p>아이폰에서는 Safari로 열어 홈 화면에 다시 추가해야 새 아이콘이 보여요.</p>
    <div className="icon-actions">
      {!standalone && <a href={url} target="_blank" rel="noopener noreferrer">홈 화면 추가 방법 보기 <ArrowUpRight size={16}/></a>}
      <button type="button" onClick={copyLink}><Copy size={15}/>설치 링크 복사</button>
    </div>
    {copy==='manual' && <input aria-label="설치 링크" readOnly value={url} onFocus={e=>e.target.select()}/>}
    <small role="status">{copy==='done'?'복사했어요. Safari 주소창에 붙여 넣어 주세요.':copy==='manual'?'위 주소를 직접 복사해 Safari에서 열어 주세요.':standalone?'링크를 복사해 Safari에서 열어 주세요.':''}</small>
  </>
}

export function InstallPage(){
  const {icon}=useParams()
  if(!valid(icon)||standalone)return <Navigate to="/" replace/>
  return <main className="icon-install">
    <div>
    <img src={base+iconFile(icon,180)} width="92" height="92" alt={icons[icon]}/>
    <strong>보드카페</strong>
    <h1>{icons[icon]} 아이콘 추가</h1>
    <p>아이폰에서는 이 페이지를 Safari로 열어 주세요.</p>
    <ol>
      <li>Safari에서 <Share size={16} aria-hidden="true"/> <b>공유</b>를 눌러요. 안 보이면 메뉴(…)를 열어 보세요.</li>
      <li><SquarePlus size={16} aria-hidden="true"/> <b>홈 화면에 추가</b>를 선택해요.</li>
      <li><b>웹 앱으로 열기</b> 옵션이 있으면 켜고 <b>추가</b>를 눌러요.</li>
    </ol>
    {!appleMobile && <p>다른 기기에서는 브라우저 메뉴의 앱 설치 또는 홈 화면 추가를 이용하세요.</p>}
    <small>새 아이콘으로 로그인한 뒤 기존 아이콘을 정리하세요. 처음에는 다시 로그인해야 할 수 있어요.</small>
    <a href={base}>보드카페 열기</a>
    </div>
  </main>
}
