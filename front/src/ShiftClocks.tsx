import {useId, useLayoutEffect, useRef, useState, type KeyboardEvent} from 'react'
import {Clock3, ChevronDown} from 'lucide-react'
import './shift-clocks.css'

type Pair = {start:string; end:string}
type Part = keyof Pair
const two = (n:number) => String(n).padStart(2,'0')
const format = (h:number, m:number) => two(h)+':'+two(m)
const choices = {
  start:['09:00','10:00','12:00','14:00','15:00','17:00','18:00','19:00'],
  end:['12:00','15:00','17:00','18:00','21:00','22:00','23:00','00:00'],
}

function parseTime(raw:string) {
  if (raw==='0' || raw==='00') return '00:00'
  const match = raw.match(/^([01]?\d|2[0-3]):?([0-5]\d)$/)
  return match ? match[1].padStart(2,'0') + ':' + match[2] : ''
}

function Wheel({
  unit,
  value,
  choose,
}: {
  unit: '시' | '분'
  value: number
  choose: (n: number) => void
}) {
  const count = unit === '시' ? 24 : 60
  const column = useRef<HTMLDivElement>(null)
  const limit = (n: number) => Math.max(0, Math.min(count - 1, n))
  useLayoutEffect(() => {
    const el = column.current!
    const step = el.clientHeight / 3
    // Only move on external changes. Snapping on every scroll event cancels a fling.
    if (step && Math.round(el.scrollTop / step) !== value) el.scrollTop = value * step
  }, [value])
  function move(e: KeyboardEvent) {
    const keys: Record<string, number> = {
      ArrowUp: value - 1,
      ArrowDown: value + 1,
      PageUp: value - 5,
      PageDown: value + 5,
      Home: 0,
      End: count - 1,
    }
    if (!Object.hasOwn(keys, e.key)) return
    e.preventDefault()
    choose(limit(keys[e.key]))
  }
  return (
    <div
      ref={column}
      role="spinbutton"
      tabIndex={0}
      className="shift-wheel"
      aria-label={unit + ' 선택'}
      aria-valuemin={0}
      aria-valuemax={count - 1}
      aria-valuenow={value}
      aria-valuetext={value + unit}
      onKeyDown={move}
      onScroll={(e) => {
        const el = e.currentTarget
        if (!el.clientHeight) return
        const next = limit(Math.round((el.scrollTop * 3) / el.clientHeight))
        if (next !== value) choose(next)
      }}
    >
      {Array.from({ length: count }, (_, n) => (
        <button
          type="button"
          key={n}
          tabIndex={-1}
          aria-hidden="true"
          className={n === value ? 'current' : ''}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => choose(n)}
        >
          {String(n).padStart(2, '0')}
          <small>{unit}</small>
        </button>
      ))}
    </div>
  )
}


function ClockField({label, value, active, pick, update, name, nextDay}:{
  label:string; value:string; active:boolean; pick:(open:boolean)=>void; update:(v:string)=>void
  name?:string; nextDay:boolean
}) {
  const id=useId()
  const [draft,setDraft]=useState<string>()
  const saved = useRef(value)
  const raw = draft!==undefined && parseTime(draft)===value ? draft : value
  return <div className="shift-clock" data-active={active}>
    <label htmlFor={id}>{label}{nextDay && <small>다음 날</small>}</label>
    <div>
      <input id={id} aria-label={label} inputMode="numeric" type="text" autoComplete="off"
        value={raw} maxLength={5} placeholder="시:분" required
        pattern="0{1,2}|([01]?[0-9]|2[0-3]):?[0-5][0-9]" title="시간을 0930 또는 09:30 형식으로 입력하세요."
        onFocus={e=>{if(value) saved.current=value; e.currentTarget.select();pick(true)}}
        onClick={()=>pick(true)}
        onChange={e=>{
          const text=e.target.value
          const valid=parseTime(text)
          setDraft(valid && /^\d{4}$/.test(text) ? undefined : text)
          update(valid)
        }}
        onKeyDown={e=>{
          if(e.key==='Escape') {e.preventDefault();setDraft(undefined);update(saved.current);e.currentTarget.blur()}
          if(e.key==='Enter') {e.preventDefault();if(value)e.currentTarget.blur()}
        }}
        onBlur={()=>{if(value)setDraft(undefined)}}/>
      <button type="button" aria-label={label+' 빠른 선택'} aria-expanded={active}
        onClick={()=>pick(!active)}><Clock3 size={17}/></button>
    </div>
    {name && <input type="hidden" name={name} value={value}/>}
    {!value && <small className="entry-warning">예시 09:30</small>}
  </div>
}

export function Clocks({times,update,actual=false,named=false,compact=false}:{
  times:Pair;update:(part:Partial<Pair>)=>void;actual?:boolean;named?:boolean;compact?:boolean
}) {
  const [part,setPart]=useState<Part|null>(compact ? null : actual?'end':'start')
  const [wheel,setWheel]=useState(false)
  const title=(key:Part)=>(actual?'변경 후 ':'')+(key==='start'?'출근':'퇴근')
  const current=part ? times[part] : ''
  const [h,m]=(current || '00:00').split(':').map(Number)
  function choose(value:string) {
    if (part) update({[part]:value})
  }
  function adjust(delta:number) {
    const total=(h*60+m+delta+1440)%1440
    choose(format(Math.floor(total/60),total%60))
  }
  return <>
    {(['start','end'] as const).map(key=><ClockField key={key} label={title(key)} value={times[key]}
      name={named?key:undefined} active={part===key} update={v=>update({[key]:v})}
      nextDay={key==='end' && !!times.start && !!times.end && times.end<times.start}
      pick={open=>setPart(open?key:null)}/>)}
    {part && <div className="shift-options" key={part}>
      <div className="shift-tools-head">
        <strong>{title(part)} 빠른 선택</strong>
        <button type="button" aria-expanded={wheel} onClick={()=>setWheel(!wheel)}>시·분 선택 <ChevronDown size={14}/></button>
      </div>
      <div className="clock-choices" role="group" aria-label={title(part)+' 추천 시간'}>
        {choices[part].map(time=><button type="button" key={time} aria-pressed={time===current}
          onClick={()=>choose(time)}>{time}</button>)}
      </div>
      {wheel && <div className="shift-wheels">
        <Wheel unit="시" value={h} choose={hour=>choose(format(hour,m))}/>
        <Wheel unit="분" value={m} choose={minute=>choose(format(h,minute))}/>
      </div>}
      <div className="clock-choices clock-adjust" role="group" aria-label={title(part)+' 미세 조정'}>
        {[-30,-5,5,30].map(n=><button type="button" key={n} disabled={!current}
          onClick={()=>adjust(n)}>{n<0?'−':'+'}{Math.abs(n)}분</button>)}
      </div>
    </div>}
  </>
}
