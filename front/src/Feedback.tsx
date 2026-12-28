import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { CircleAlert, CircleCheck, MessageSquareText, ShieldQuestion, X } from 'lucide-react'
import './feedback.css'

type Question = { title:string; detail:string; action:string; cancel?:string; danger?:boolean; reason?:boolean; reasonLabel?:string }
type Answer = (value:string|null)=>void
type FeedbackApi = {
  ask: (question:Question)=>Promise<string|null>
  toast: (text:string,error?:boolean)=>void
}
const Context = createContext<FeedbackApi | null>(null)
export function useFeedback() {
  const api = useContext(Context)
  if (!api) throw new Error('FeedbackProvider missing')
  return api
}

export function FeedbackProvider({children}:{children:ReactNode}) {
  const [question,setQuestion] = useState<Question>()
  const pending = useRef<Answer | null>(null)
  const nextNotice=useRef(0)
  const [notice,setNotice] = useState<{id:number;text:string;error:boolean}>()
  const [paused,setPaused] = useState(false)
  const toast = (text:string,error=false) => { setPaused(false); setNotice({text,error,id:++nextNotice.current}) }
  useEffect(()=>{
    if (!notice || paused) return
    const timer = setTimeout(()=>setNotice(undefined),notice.error ? 6500 : 3500)
    return ()=>clearTimeout(timer)
  },[notice,paused])

  function ask(q:Question) {
    return new Promise<string|null>(resolve=>{
      if (pending.current) return resolve(null)
      pending.current=resolve
      setQuestion(q)
    })
  }
  function finish(value:string|null) {
    const resolve = pending.current
    pending.current=null
    setQuestion(undefined)
    resolve?.(value)
  }
  return <Context.Provider value={{ask,toast}}>
    {children}
    {question && <Confirm question={question} finish={finish}/>}
    {notice && <div className="app-toast" data-error={notice.error}
      onMouseEnter={()=>setPaused(true)} onMouseLeave={()=>setPaused(false)}
      onFocus={()=>setPaused(true)} onBlur={()=>setPaused(false)}>
      {notice.error ? <CircleAlert size={20}/> : <CircleCheck key={notice.id} size={20} className="success-check"/>}
      <span role={notice.error?'alert':'status'}>{notice.text}</span>
      <button type="button" aria-label="알림 닫기" onClick={()=>setNotice(undefined)}><X size={17}/></button>
    </div>}
  </Context.Provider>
}

function Confirm({question:q,finish}:{question:Question;finish:Answer}) {
  const ref=useRef<HTMLDialogElement>(null)
  const [reason,setReason]=useState('')
  useEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    if(q.reason) dialog.querySelector('textarea')?.focus()
    return ()=>dialog.close()
  },[q])
  const Icon=q.reason ? MessageSquareText : q.danger ? CircleAlert : ShieldQuestion
  return <dialog className="app-confirm" data-danger={!!q.danger} ref={ref} aria-labelledby="confirm-title"
    aria-describedby="confirm-detail" onCancel={e=>{e.preventDefault();finish(null)}}>
    <form onSubmit={e=>{
      e.preventDefault()
      if(!q.reason || reason.trim()) finish(q.reason ? reason.trim() : 'yes')
    }}>
      <div className="confirm-title"><Icon size={22}/><h3 id="confirm-title">{q.title}</h3></div>
      <p id="confirm-detail">{q.detail}</p>
      {q.reason && <label>{q.reasonLabel ?? '반려 사유'}
        <textarea value={reason} onChange={e=>setReason(e.target.value)} maxLength={300} required
          placeholder={q.reasonLabel ? '수정이 필요한 이유를 입력해 주세요.' : '직원에게 전달할 사유를 적어 주세요.'}/>
        <small>{reason.length} / 300</small>
      </label>}
      <div className="confirm-actions">
        <button type="button" onClick={()=>finish(null)}>{q.cancel ?? '취소'}</button>
        <button type="submit" disabled={q.reason && !reason.trim()}>{q.action}</button>
      </div>
    </form>
  </dialog>
}
