import {useEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {KeyRound} from 'lucide-react'
import {api, type Employee} from '../operations'
import {useFeedback} from '../Feedback'

export function ResetPassword({person,disabled}:{person:Employee;disabled:boolean}) {
  const {ask,toast}=useFeedback()
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const [result,setResult]=useState<{name:string;code:string}>()
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    if(!result)return
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[result])
  async function reset(){
    if(busy || !await ask({title:person.name+'님의 비밀번호를 초기화할까요?',
      detail:'이 직원의 모든 기기에서 로그인이 해제돼요. 새 임시 비밀번호는 다음 화면에서 한 번만 확인할 수 있어요.',
      action:'초기화',danger:true}))return
    setBusy(true)
    try {
      const data=await api<{temporaryPassword:string}>('/staff/'+person.id+'/reset-password','POST',{name:person.name})
      setNotice('')
      setResult({name:person.name,code:data.temporaryPassword})
    } catch(e) {
      toast(e instanceof Error ? e.message : '초기화 결과를 확인하지 못했어요.',true)
    } finally {setBusy(false)}
  }
  return <>
    <button type="button" className="secondary" disabled={busy||disabled} onClick={reset}>{busy?'초기화 중…':'비밀번호 초기화'}</button>
    {result && createPortal(<dialog className="app-confirm" ref={dialog} aria-labelledby="reset-heading" onClose={()=>setResult(undefined)}>
      <div className="confirm-title"><KeyRound size={20}/><h3 id="reset-heading">{result.name}님의 임시 비밀번호</h3></div>
      <code className="temporary-password">{result.code}</code>
      <p>직원 본인에게만 전달해 주세요. 닫으면 다시 볼 수 없어요.</p>
      <div className="confirm-actions">
        <button onClick={async()=>{
          try {await navigator.clipboard.writeText(result.code);setNotice('복사했어요.')}
          catch {setNotice('비밀번호를 길게 눌러 직접 복사해 주세요.')}
        }}>복사</button>
        <button onClick={()=>dialog.current?.close()}>확인 후 닫기</button>
      </div>
      <output aria-live="polite">{notice}</output>
    </dialog>,document.body)}
  </>
}
