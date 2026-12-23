import { FormTimes, FormBreak } from '../InputOptions'
import { useState, type FormEvent } from 'react'
import { Download, FileSpreadsheet, X } from 'lucide-react'
import type { Preview } from './Planner'
import { money, shiftLength, useOperations, type Shift } from '../operations'
import { MonthDays } from './MonthDays'

type Row = Omit<Shift,'id'|'wage'> & {line?:number}
function span(row: Row) {
  const a = Date.parse(row.date+'T'+row.start+':00Z')
  return [a,a+shiftLength(row.start,row.end)*60000]
}
function problems(rows: Row[], saved: Shift[]) {
  const spans = rows.map(span)
  const errors: string[] = rows.map(r => r.breakMinutes >= shiftLength(r.start,r.end) ? '휴게시간 확인' : '')
  rows.forEach((r,i) => {
    const [start,end] = spans[i]
    if (saved.some(s => {
      if (s.staffId !== r.staffId) return false
      const [a,b] = span(s)
      return a<end && b>start
    })) errors[i] = '기존 일정과 중복'
    for(let j=0;j<i;j++) {
      if (rows[j].staffId === r.staffId && spans[j][0]<end && spans[j][1]>start)
        errors[j] = errors[i] = '목록 내 시간 중복'
    }
  })
  return errors
}

export function BatchSchedule({ selected, close, preview, person }: {selected: string; preview:Preview; person:number; close: (date?:string, count?:number)=>void}) {
  const { staff, shifts, mutate, loading } = useOperations()
  const [dates,setDates] = useState<string[]>([])
  const [rows,setRows] = useState<Row[]>(preview.rows)
  const [message,setMessage] = useState('')
  const [fileStatus,setFileStatus] = useState('')
  const [busy,setBusy] = useState(false)
  const errors = problems(rows,shifts)
  const invalid = errors.filter(Boolean).length
  const wages = new Map(staff.map(s=>[s.id,s.wage]))
  const estimate = rows.reduce((total,r,i)=>errors[i]?total:total+Math.round((shiftLength(r.start,r.end)-r.breakMinutes)*(wages.get(r.staffId)??0)/60),0)
  const locked = busy || loading
  const append = (next:Row[], manual=false) => {
    if(rows.length+next.length>300) {setMessage('한 번에 최대 300건까지 등록할 수 있습니다.');return}
    setRows([...rows,...next])
    setMessage('')
    if (manual) setDates([])
    setFileStatus(manual ? '' : next.length+'건을 목록에 추가했습니다. 아래 목록을 확인하고 일괄 등록을 눌러 주세요.')
  }
  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const start=String(data.get('start')),end=String(data.get('end'))
    const staffId=Number(data.get('person')),breakMinutes=Number(data.get('break'))
    append(dates.map(date => ({date,staffId,start,end,breakMinutes})),true)
  }
  async function excel(file?: File) {
    setBusy(true)
    setMessage('')
    setFileStatus(file ? '파일을 읽고 있습니다…' : '')
    try {
      const mod = await import('./shiftExcel')
      if(file) {
        const next = await mod.parseExcel(file,staff)
        if (rows.length+next.length>300) throw Error('기존 목록 포함 최대 300건입니다. 파일은 추가되지 않았습니다.')
        append(next)
      }
      else await mod.template()
    } catch (err) { setFileStatus(err instanceof Error ? err.message : '파일을 확인해 주세요.') }
    finally {setBusy(false)}
  }
  async function save() {
    if(locked || !rows.length || invalid || dates.length || rows.length>300) return
    setMessage('')
    setBusy(true)
    const error=await mutate('/shifts/batch','POST',{rows:rows.map(({line,...row})=>row)})
    setBusy(false)
    if(error) setMessage(error)
    else close(rows.map(r=>r.date).sort()[0],rows.length)
  }
  return <section className="panel batch">
    <div className="line"><h3>근무 일괄 등록</h3>
      <button className="secondary" disabled={locked} onClick={()=>{if((!rows.length && !dates.length) || confirm('작성한 목록을 저장하지 않고 닫을까요?')) close()}}>닫기</button>
    </div>
    {preview.note && <p className="roster-status">{preview.note}</p>}
    <div className="excel-tools">
      <button className="secondary" disabled={locked} onClick={()=>excel()}><Download size={16}/> 양식 다운로드</button>
      <label><FileSpreadsheet size={17}/> 엑셀 불러오기<input type="file" accept=".xlsx" disabled={locked} onChange={e=>{
        const file=e.target.files?.[0];e.target.value='';if(file) void excel(file)
      }}/></label>
      <small>첫 시트 · 직원명 / 근무일 / 출근 / 퇴근 / 휴게시간(분) · .xlsx 최대 2MB</small>
      {fileStatus && <div className="file-status" role="status">{fileStatus}</div>}
    </div>
    <div className="batch-layout">
      <form className="operation-form" onSubmit={add}>
        <label>직원<select name="person" defaultValue={preview.copy?.staffId || person || staff[0]?.id} required>{staff.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <MonthDays dates={dates} onChange={setDates} initial={selected}/>
        <FormTimes start={preview.copy?.start ?? '18:00'} end={preview.copy?.end ?? '23:00'}/>
        <FormBreak minutes={preview.copy?.breakMinutes ?? 0}/>
        <small>퇴근이 출근보다 이르거나 같으면 다음 날 퇴근으로 계산합니다.</small>
        <button className="secondary" disabled={locked || !dates.length}>선택한 {dates.length}일 목록에 추가</button>
      </form>
      <div className="batch-review">
        <h3>등록 전 확인 · {rows.length}건</h3>
        <p className="review-cost">{invalid?'오류 제외 ':''}추가 예상 기본급 <strong>{money(estimate)}</strong></p>
        <p className="muted">직원별로 날짜와 시간을 선택하거나 엑셀을 불러온 뒤 한 번에 저장하세요. 최대 300건</p>
        <div className="batch-items">
          {!rows.length && <p className="empty">아직 목록에 추가한 근무가 없습니다.</p>}
          {rows.map((r,i)=><div className="batch-row" key={i}>
            <div><strong>{staff.find(s=>s.id===r.staffId)?.name}</strong> · {r.date}
            <small>{r.line && '엑셀 '+r.line+'행 · '}{r.start}–{r.end<=r.start?'익일 ':''}{r.end} · 휴게 {r.breakMinutes}분</small>
            {errors[i] && <small className="roster-error">{errors[i]}</small>}</div>
            <button className="secondary" disabled={locked} aria-label={(i+1)+'번째 일정 제외'} onClick={()=>{setRows(rows.filter((_,j)=>j!==i));setMessage('');setFileStatus('')}}><X size={15}/></button>
          </div>)}
        </div>
        <p role="status" className="roster-error">{message || (rows.length>300 ? '300건 이하로 줄여 주세요.' : invalid ? invalid+'건의 일정을 확인해 주세요.' : dates.length && rows.length ? '선택한 날짜를 목록에 추가하거나 선택을 해제해 주세요.' : '')}</p>
        <button className="operation-primary" disabled={locked || rows.length>300 || !rows.length || !!invalid || !!dates.length} onClick={save}>
          {locked?'처리 중…':rows.length+'건 일괄 등록'}
        </button>
      </div>
    </div>
  </section>
}
