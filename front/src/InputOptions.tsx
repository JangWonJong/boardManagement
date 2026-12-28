import { useState } from 'react'
import { Keyboard, MousePointerClick } from 'lucide-react'
import './input-options.css'

type Kind = 'time' | 'dates'
export function useDirect(kind: Kind) {
  const key = 'cafe.entry.' + kind
  const [direct, setDirect] = useState(() => {
    try { return localStorage.getItem(key) === 'direct' } catch { return false }
  })
  function choose(next: boolean) {
    setDirect(next)
    try { localStorage.setItem(key, next ? 'direct' : 'pick') } catch { /* Private browsing */ }
  }
  return { direct, choose }
}

type Mode = ReturnType<typeof useDirect>
export function InputSwitch({ title, direct, choose }: Mode & { title: string }) {
  return <div className="entry-switch">
    <strong>{title}</strong>
    <div role="group" aria-label={title+' 입력 방식'}>
      <button type="button" aria-pressed={!direct} onClick={()=>choose(false)}><MousePointerClick size={14}/>선택형</button>
      <button type="button" aria-pressed={direct} onClick={()=>choose(true)}><Keyboard size={15}/>직접 입력</button>
    </div>
  </div>
}

export { Clocks } from './ShiftClocks'

export function WageInput({ value, change, name }: { value:string; change:(v:string)=>void; name?:string }) {
  const [editing,setEditing] = useState(false)
  const digits = /^[0-9]+$/.test(value)
  const valid = digits && Number(value)>0 && Number(value)<=2147483647
  const formatted = valid ? Number(value).toLocaleString('ko-KR') : value
  return <input type="text" required inputMode="numeric" autoComplete="off"
    value={editing ? value : formatted}
    ref={el=>el?.setCustomValidity(!value || valid ? '' : '1원 이상 2,147,483,647원 이하의 정수로 입력해 주세요.')}
    aria-invalid={!!value && !valid}
    onFocus={e=>e.currentTarget.select()}
    onBlur={()=>setEditing(false)}
    onChange={e=>{
      setEditing(true)
      const raw=e.target.value.trim()
      const pasted=(e.nativeEvent as InputEvent).inputType==='insertFromPaste'
      const amount = !editing && !pasted ? raw.replaceAll(',','') : raw
      change(/^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)\s*원?$/.test(amount) ? amount.replace(/[^0-9]/g,'') : amount)
    }} name={name}/>
}

type QuantityProps = { value:string; change:(value:string)=>void; wages?:number[]; name?:string; compact?:boolean }
export function Quantity({value,change,wages,name,compact}:QuantityProps) {
  const label=wages?'시급 (원)':'휴게시간 (분)'
  const choices = wages ? [...new Set([...wages,11000,12000,13000])].slice(0,4) : [0,15,30,45,60]
  return <div className="entry-number">
    <label>{label}
      {wages ? <WageInput name={name} value={value} change={change}/> :
        <input name={name} type="number" inputMode="numeric" required min={0} max={1439}
          onFocus={e=>e.currentTarget.select()} step={1} value={value} onChange={e=>change(e.target.value)}/>}
    </label>
    {compact ? <select value="" aria-label="휴게시간 빠른 선택" onChange={e=>change(e.target.value)}>
      <option value="" disabled>빠른 선택</option>
      {choices.map(n=><option key={n} value={n}>{n}분</option>)}
    </select> : <div className="entry-chips" role="group" aria-label={label+' 빠른 선택'}>
      {choices.map(n=><button type="button" key={n} aria-pressed={value===String(n)} onClick={()=>change(String(n))}>
        {wages?n.toLocaleString('ko-KR')+'원':n+'분'}
      </button>)}
    </div>}
  </div>
}

export function FormBreak({minutes}:{minutes:number}) {
  const [value,setValue]=useState(String(minutes))
  return <Quantity name="break" value={value} change={setValue}/>
}

export function Reason({reason,setReason}:{reason:string; setReason:(value:string)=>void}) {
  return <div>
    <input aria-label="변경 사유" name="reason" maxLength={300} placeholder="변경 사유를 입력하거나 선택하세요" required pattern=".*\S.*" title="변경 사유를 입력해 주세요."
      value={reason} onChange={e=>setReason(e.target.value)}/>
    <div className="entry-chips" role="group" aria-label="변경 사유 빠른 선택">
      {['마감 지연','추가 근무','조기 퇴근'].map(r=><button type="button" key={r}
        aria-pressed={reason===r} onClick={()=>setReason(r)}>{r}</button>)}
    </div>
  </div>
}
