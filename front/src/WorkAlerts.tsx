import {Bell, BellOff} from 'lucide-react'
import {useEffect, useState} from 'react'
import {appleMobile, standalone} from './HomeScreen'
import {api} from './operations'

const needsInstall=appleMobile && !standalone
const supported=window.isSecureContext && 'serviceWorker' in navigator &&
  'PushManager' in window && 'Notification' in window
type Settings={publicKey:string|null;enabled:boolean}

async function device(){
  const registration=await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL)
  return registration?.pushManager?.getSubscription()
}

function settings(sub?:PushSubscription|null){
  return api<Settings>('/push/settings','POST',sub?{endpoint:sub.endpoint}:undefined)
}

// An existing browser subscription must not carry over to a different account.
export async function disconnectAlerts(){
  if (!supported || needsInstall) return
  const sub=await device()
  if(!sub)return
  await sub.unsubscribe()
  await api('/push/unsubscribe','POST',{endpoint:sub.endpoint})
}

export async function checkAlertAccount(developer=false){
  if(!supported || needsInstall)return
  const sub=await device()
  if(sub && (developer || !(await settings(sub)).enabled)) await sub.unsubscribe()
}

export function WorkAlerts({employee=false}:{employee?:boolean}){
  const [config,setConfig]=useState<Settings>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [revision,retry]=useState(0)
  const [denied,setDenied]=useState(supported && Notification.permission==='denied')
  useEffect(()=>{
    const refresh=()=>retry(n=>n+1)
    window.addEventListener('cafe-password-changed',refresh)
    return ()=>window.removeEventListener('cafe-password-changed',refresh)
  },[])
  useEffect(()=>{
    if (!supported || needsInstall)return
    let active=true
    device().then(settings).then(data=>{
      if(active){setConfig(data);setError('');setDenied(Notification.permission==='denied')}
    }).catch(()=>{if(active)setError('알림 설정을 불러오지 못했어요.')})
    return ()=>{active=false}
  },[revision])

  async function toggle(){
    if(!config?.publicKey || busy)return
    setBusy(true)
    setError('')
    try {
      if(config.enabled){
        await disconnectAlerts()
        setConfig({...config,enabled:false})
      } else {
        const permission=await Notification.requestPermission()
        setDenied(permission==='denied')
        if(permission!=='granted'){
          if(permission==='default')setError('알림 권한을 허용해야 받을 수 있어요.')
          return
        }
        const reg=await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL)
        if(!reg?.active)throw new Error()
        const old=await reg.pushManager.getSubscription()
        if(old)await old.unsubscribe()
        const raw=atob(config.publicKey.replace(/-/g,'+').replace(/_/g,'/'))
        const applicationServerKey=Uint8Array.from(raw,c=>c.charCodeAt(0))
        const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey})
        try {
          const {endpoint,keys}=sub.toJSON()
          await api('/push/subscribe','POST',{endpoint,...keys})
          setConfig({...config,enabled:true})
        } catch(e) { await sub.unsubscribe();throw e }
      }
    } catch { setError('알림 설정을 변경하지 못했어요. 연결과 권한을 확인해 주세요.') }
    finally { setBusy(false) }
  }

  const Icon=config?.enabled?Bell:BellOff
  return <div className="work-alerts">
    <div>
      <strong><Icon size={17}/>근무 변경 알림</strong>
      <p>{employee?'내 신청이 승인되거나 반려되면 알려드려요.':'직원이 근무시간 변경을 신청하면 알려드려요.'}</p>
      <small role="status">{needsInstall?'홈 화면에 보드카페를 추가한 뒤 새 아이콘으로 열어 알림을 켜세요.':
        !supported?'이 브라우저는 푸시 알림을 지원하지 않아요.':
        denied?'기기 설정에서 보드카페 알림을 허용한 뒤 새로고침하세요.':
        config?.publicKey===null?'서버에 알림 설정이 없어 지금은 알림을 켤 수 없어요.':
        config?.enabled?'이 기기에서 알림을 받고 있어요. 로그아웃하면 알림이 꺼져요.':'이 기기에서만 적용돼요.'}</small>
      {error && <p role="alert">{error}</p>}
    </div>
    {error ? <button className="secondary" type="button" onClick={()=>retry(n=>n+1)}>다시 확인</button>
      :config?.publicKey && (!denied||config.enabled) && <button className="secondary" type="button" disabled={busy}
        onClick={()=>void toggle()}>{busy?'변경 중…':config.enabled?'알림 끄기':'알림 켜기'}</button>}
  </div>
}
