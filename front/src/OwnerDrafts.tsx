import {createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode} from 'react'
import {useBlocker} from 'react-router-dom'
import {useFeedback} from './Feedback'

const storageKey = 'cafe.owner.drafts.v1'
type Drafts = Record<string,unknown>
type Store = {items:Drafts; put:(key:string,value?:unknown)=>void; temporary:boolean}
const Context = createContext<Store>({items:{},put:()=>{},temporary:false})
export const useOwnerDrafts = () => useContext(Context)

export function clearOwnerDrafts(){
  try { sessionStorage.removeItem(storageKey) } catch { /* Private browsing */ }
}

function restore(owner:string):Drafts {
  try {
    const data=JSON.parse(sessionStorage.getItem(storageKey) || 'null')
    if (owner && data?.owner===owner && data.items && typeof data.items==='object') return data.items
  } catch { /* Unavailable or invalid storage */ }
  return {}
}

// Scoped to the signed-in account and tab. Never persist auth or password fields.
export function OwnerDrafts({owner,children}:{owner:string;children:ReactNode}) {
  const [items,setItems]=useState(()=>restore(owner))
  const [temporary,setTemporary]=useState(false)
  const dirty=Object.keys(items).length>0
  useLayoutEffect(()=>{
    if (!dirty || !owner) {
      clearOwnerDrafts()
      setTemporary(dirty)
      return
    }
    try {
      sessionStorage.setItem(storageKey,JSON.stringify({owner,items}))
      setTemporary(false)
    } catch {
      clearOwnerDrafts()
      setTemporary(true)
    }
  },[owner,items,dirty])
  useEffect(()=>{
    if (!temporary) return
    function warn(e:BeforeUnloadEvent){e.preventDefault();e.returnValue=true}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[temporary])
  const put=useCallback((key:string,value?:unknown)=>{
    setItems(previous=>{
      if(previous[key]===value)return previous
      const next={...previous}
      delete next[key]
      if(value!==undefined)next[key]=value
      return next
    })
  },[])
  return <Context.Provider value={{items,put,temporary}}>{children}</Context.Provider>
}

export function useDraftGuard(label:string,dirty:boolean,saving:boolean) {
  const {ask,toast}=useFeedback()
  const {temporary}=useOwnerDrafts()
  const blocker=useBlocker(({currentLocation,nextLocation})=>
    (dirty || saving) && currentLocation.pathname!==nextLocation.pathname)
  const asking=useRef(false)
  useEffect(()=>{
    if(blocker.state!=='blocked'||asking.current)return
    if(saving){
      blocker.reset()
      toast('저장이 끝나면 이동해 주세요.')
      return
    }
    asking.current=true
    void ask({title:label+' 중에 이동할까요?',
      detail:'같은 탭에서 다시 열면 이어서 작성할 수 있어요. '+(temporary?'새로고침하면 사라져요.':'로그아웃하면 임시 내용이 삭제돼요.'),
      cancel:'계속 작성',action:'임시 보관 후 이동'}).then(leave=>{
        asking.current=false
        if(leave)blocker.proceed()
        else blocker.reset()
      })
  },[blocker,ask,toast,label,saving,temporary])
}

// Only one of the three full-page schedule editors is mounted at a time.
export function useScheduleGroup<T extends {mode:string}>(value:T|undefined){
  const {put}=useOwnerDrafts()
  const serialized=value && JSON.stringify(value)
  useLayoutEffect(()=>{
    put('scheduleGroup',serialized?JSON.parse(serialized):undefined)
  },[serialized,put])
}

export function DraftNotice({saved=true}:{saved?:boolean}){
  const {temporary}=useOwnerDrafts()
  return <p className="draft-notice" role="status">{!saved
    ? '작성 중인 내용을 이 탭에 임시 보관해요.'
    : temporary
    ? '다른 화면에 다녀와도 이어서 작성할 수 있어요. 새로고침하면 초안이 삭제돼요.'
    : '이 탭에 임시 저장됨 · 로그아웃하면 삭제돼요.'}</p>
}
