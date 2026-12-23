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

export function TimeSwitch(mode: Mode) {
  return <div>
    <InputSwitch title="근무시간" {...mode} />
    {mode.direct && <small className="entry-hint">24시간 기준 · 930 → 09:30, 1830 → 18:30</small>}
  </div>
}

function parseTime(raw:string) {
  if (raw==='0' || raw==='00') return '00:00'
  const match = raw.match(/^([01]?\d|2[0-3]):?([0-5]\d)$/)
  return match ? match[1].padStart(2,'0') + ':' + match[2] : ''
}

type ClockProps = {
  label:string; direct:boolean; value:string; onChange:(time:string)=>void; name?:string
}
function Clock({label,direct,value,onChange,name}:ClockProps) {
  const [typed,setTyped] = useState<string>()
  const raw = typed !== undefined && parseTime(typed) === value ? typed : value
  return <label>{label}
    {direct ? <input type="text" inputMode="numeric" autoComplete="off" placeholder="시:분" required
      value={raw} maxLength={5} pattern="0{1,2}|([01]?[0-9]|2[0-3]):?[0-5][0-9]" title="시간을 0930 또는 09:30 형식으로 입력하세요."
      onFocus={e=>e.currentTarget.select()}
      onChange={e=>{setTyped(e.target.value);onChange(parseTime(e.target.value))}}
      onBlur={()=>{if(value) setTyped(undefined)}}/>
      : <input type="time" required value={value} onChange={e=>{setTyped(undefined);onChange(e.target.value)}}
          onClick={e=>{try { e.currentTarget.showPicker?.() } catch { /* Native keyboard controls remain available */ }}}/>}
    {name && <input type="hidden" name={name} value={value}/>}
    {direct && raw && !value && <small className="entry-warning">시와 분을 확인해 주세요.</small>}
  </label>
}

type Pair = {start:string;end:string}
export function Clocks({times,update,direct,actual=false,named=false}:{
  times:Pair;update:(part:Partial<Pair>)=>void;direct:boolean;actual?:boolean;named?:boolean
}){
  return <>{(['start','end'] as const).map(key=><Clock key={key} direct={direct}
    name={named?key:undefined} label={(actual?'실제 ':'')+(key==='start'?'출근':'퇴근')}
    value={times[key]} onChange={v=>update({[key]:v})}/>)}</>
}

export function FormTimes({start,end,actual=false}:Pair & {actual?:boolean}){
  const mode=useDirect('time')
  const [times,setTimes]=useState({start,end})
  return <>
    <TimeSwitch {...mode}/>
    <div className="operation-fields clock-fields">
      <Clocks direct={mode.direct} times={times} update={part=>setTimes(t=>({...t,...part}))} named actual={actual}/>
    </div>
  </>
}

type QuantityProps = { value:string; change:(value:string)=>void; wages?:number[]; name?:string; compact?:boolean }
export function Quantity({value,change,wages,name,compact}:QuantityProps) {
  const label=wages?'시급 (원)':'휴게시간 (분)'
  const choices = wages ? [...new Set([...wages,11000,12000,13000])].slice(0,4) : [0,15,30,45,60]
  return <div className="entry-number">
    <label>{label}
      <input name={name} type="number" inputMode="numeric" required min={wages?1:0} max={wages?2147483647:1439}
        step={1} value={value} onChange={e=>change(e.target.value)}/>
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

export function Reason() {
  const [reason,setReason]=useState('')
  return <div>
    <input aria-label="변경 사유" name="reason" maxLength={300} placeholder="변경 사유 직접 입력" required
      value={reason} onChange={e=>setReason(e.target.value)}/>
    <div className="entry-chips" role="group" aria-label="변경 사유 빠른 선택">
      {['마감 지연','추가 근무','조기 퇴근'].map(r=><button type="button" key={r}
        aria-pressed={reason===r} onClick={()=>setReason(r)}>{r}</button>)}
    </div>
  </div>
}
