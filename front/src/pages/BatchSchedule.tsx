import {breakNotice} from '../checks'
import { useFeedback } from '../Feedback'
import { employmentOn, wageOn } from '../operations'
import { Clocks, Quantity } from '../InputOptions'
import { ShiftPresets } from './ShiftPresets'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Download, FileSpreadsheet, X } from 'lucide-react'
import type { Preview } from './Planner'
import { money, shiftLength, useOperations, type Shift } from '../operations'
import { MonthDays } from './MonthDays'
import { useOwnerDrafts, useScheduleGroup } from '../OwnerDrafts'

type Row = Omit<Shift,'id'|'wage'> & {line?:number}
function span(row: Row) {
  const a = Date.parse(row.date+'T'+row.start+':00Z')
  return [a,a+shiftLength(row.start,row.end)*60000]
}
function intervalLabel(r:Row) {
  return r.date+' '+r.start+'–'+(r.end<=r.start?'익일 ':'')+r.end
}
function key(r:Row) {
  return [r.staffId,r.date,r.start,r.end,r.breakMinutes].join('|')
}
function problems(rows: Row[], saved: Shift[]) {
  const spans = rows.map(span)
  const savedKeys = new Set(saved.map(key))
  const seen = new Set<string>()
  let existing=0
  const duplicates = new Set<number>()
  rows.forEach((row,i)=>{
    const id=key(row)
    if(savedKeys.has(id)) existing++
    if(savedKeys.has(id) || seen.has(id)) duplicates.add(i)
    seen.add(id)
  })
  const errors: string[] = rows.map(r => r.breakMinutes >= shiftLength(r.start,r.end) ? '휴게시간 확인' : '')
  rows.forEach((r,i) => {
    const [start,end] = spans[i]
    const conflict = saved.find(s => {
      if (s.staffId !== r.staffId) return false
      const [a,b] = span(s)
      return a<end && b>start
    })
    if (conflict) errors[i] = '기존 근무와 시간 겹침 · '+intervalLabel(conflict)
    for(let j=0;j<i;j++) {
      if (rows[j].staffId === r.staffId && spans[j][0]<end && spans[j][1]>start)
        {
          errors[i] = '목록 '+(j+1)+'번과 시간 겹침 · '+intervalLabel(rows[j])
          errors[j] = '목록 '+(i+1)+'번과 시간 겹침 · '+intervalLabel(r)
        }
    }
  })
  return {errors,duplicates,existing}
}

export function BatchSchedule({ selected, close, preview, person }: {selected: string; preview:Preview; person:number; close: (date?:string, count?:number)=>void}) {
  const { ask } = useFeedback()
  const { staff, shifts, history, mutate, loading } = useOperations()
  const {items}=useOwnerDrafts()
  const initial={start:preview.copy?.start??'18:00',end:preview.copy?.end??'23:00',breakMinutes:String(preview.copy?.breakMinutes??0)}
  const saved=items.scheduleGroup as {times:typeof initial;dates:string[];manual:boolean;worker:number}|undefined
  const defaultWorker=preview.copy?.staffId || person || staff[0]?.id
  const [worker,setWorker]=useState(saved?.worker??defaultWorker)
  const [times,setTimes] = useState(saved?.times??initial)
  const [dates,setDates] = useState<string[]>(saved?.dates??[])
  const [rows,setRows] = useState<Row[]>(preview.rows)
  const [message,setMessage] = useState('')
  const [fileStatus,setFileStatus] = useState('')
  const [busy,setBusy] = useState(false)
  const {errors,duplicates,existing} = problems(rows,shifts)
  const [manual,setManual]=useState(saved?.manual??!preview.excel)
  const dirty=!!(dates.length||rows.length||worker!==defaultWorker||JSON.stringify(times)!==JSON.stringify(initial))
  useScheduleGroup(dirty?{mode:'batch',date:selected,preview:{...preview,rows},worker,times,dates,manual}:undefined)
  const fileInput=useRef<HTMLInputElement>(null)
  useEffect(()=>{
    if(!preview.excel)return
    fileInput.current?.focus({preventScroll:true})
    fileInput.current?.scrollIntoView({block:'center'})
  },[preview.excel])
  const estimate = rows.reduce((total,r,i)=>{
    const employee = staff.find(s=>s.id===r.staffId)
    if (!employee || employmentOn(employee,history,r.date)!=='ACTIVE') {
      errors[i] ||= '재직 기간을 확인해 주세요.'
      return total
    }
    return errors[i] ? total : total+Math.round((shiftLength(r.start,r.end)-r.breakMinutes)*wageOn(employee,history,r.date)/60)
  },0)
  const invalid = errors.filter(Boolean).length
  const locked = busy || loading
  const append = (next:Row[], manual=false) => {
    if(rows.length+next.length>300) {setMessage('한 번에 최대 300건까지 등록할 수 있습니다.');return}
    setRows([...rows,...next])
    setMessage('')
    if (manual) setDates([])
    setFileStatus(manual ? '' : next.length+'건을 불러왔어요. 아래 목록을 확인해 주세요.')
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
        if (rows.length+next.length>300) throw Error('한 번에 300건까지 등록할 수 있어요. 목록을 줄인 뒤 파일을 다시 불러오세요.')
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
    <div className="line"><h3>{preview.excel ? '엑셀로 근무 등록' : preview.copy ? '다른 날로 복사' : preview.note ? '근무표 미리보기' : '여러 날짜에 근무 등록'}</h3>
      <button className="secondary" disabled={locked} onClick={async ()=>{if(!dirty || await ask({
          title:'작성을 그만둘까요?',detail:'입력한 시간과 목록 '+rows.length+'건, 선택한 날짜 '+dates.length+'일이 삭제돼요.',action:'저장 없이 닫기',danger:true
        })) close()}}>닫기</button>
    </div>
    {preview.note && <p className="roster-status">{preview.note}</p>}
    <div className="excel-tools">
      <button className="secondary" disabled={locked} onClick={()=>excel()}><Download size={16}/> 엑셀 양식 받기</button>
      <label><FileSpreadsheet size={17}/> 엑셀 불러오기<input ref={fileInput} type="file" accept=".xlsx" disabled={locked} onChange={e=>{
        const file=e.target.files?.[0];e.target.value='';if(file) void excel(file)
      }}/></label>
      <small>첫 시트 · 직원명 / 근무일 / 출근 / 퇴근 / 휴게시간(분) · .xlsx 최대 2MB</small>
      {fileStatus && <div className="file-status" role="status">{fileStatus}</div>}
    </div>
    {preview.excel && <button className="secondary manual-toggle" aria-expanded={manual} onClick={()=>setManual(!manual)}>
      {manual?'직접 입력 접기':'직접 입력해서 추가'}</button>}
    <div className={manual?'batch-layout':'batch-layout excel-only'}>
      <form className="operation-form" hidden={!manual} onSubmit={add}>
        <label>직원<select name="person" value={staff.some(s=>s.id===worker)?worker:''} onChange={e=>setWorker(+e.target.value)} required>
          {!staff.some(s=>s.id===worker)&&<option value="">직원을 다시 선택하세요</option>}
          {staff.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <MonthDays dates={dates} onChange={setDates} initial={dates[0]??selected} protectSelection/>
        <ShiftPresets kind="time" value={times} apply={setTimes}/>
        <div className="operation-fields clock-fields">
          <Clocks times={times} update={part=>setTimes({...times,...part})} named/>
        </div>
        <Quantity name="break" value={times.breakMinutes} change={breakMinutes=>setTimes({...times,breakMinutes})}/>
        <small className="check-note">{breakNotice(times)}</small>
        <small>퇴근이 출근보다 이르거나 같으면 다음 날 퇴근으로 계산합니다.</small>
        <button className="secondary" disabled={locked || !dates.length}>{dates.length ? '선택한 '+dates.length+'일을 목록에 추가' : '날짜를 선택해 주세요'}</button>
      </form>
      <div className="batch-review">
        <h3>등록할 근무 · {rows.length}건</h3>
        <p className="review-cost">{invalid?'오류가 있는 근무 제외 · ':''}추가될 기본급 <strong>{money(estimate)}</strong></p>
        <p className="muted">목록에 추가한 근무는 아직 달력에 표시되지 않아요. 내용을 확인한 뒤 ‘근무표에 등록’을 눌러 주세요.</p>
        {duplicates.size>0 && <div className="duplicate-note">
          <p>{[existing && '근무표와 동일 '+existing+'건',duplicates.size>existing && '목록 안에서 중복 '+(duplicates.size-existing)+'건'].filter(Boolean).join(' · ')}</p>
          <small>직원·날짜·출퇴근·휴게가 모두 같은 항목만 제외해요. 저장된 일정은 유지돼요.</small>
          <button className="secondary" type="button" disabled={locked} onClick={()=>{
          setRows(rows.filter((_,i)=>!duplicates.has(i)))
          setFileStatus('동일한 일정 '+duplicates.size+'건을 작성 목록에서 제외했습니다. 저장된 근무는 유지됩니다.')
          setMessage('')
        }}>중복 {duplicates.size}건 제외하기 · {rows.length-duplicates.size}건 남음</button></div>}
        <div className="batch-items">
          {!rows.length && <p className="empty">아직 목록에 추가한 근무가 없습니다.</p>}
          {rows.some(r=>breakNotice(r)) && <p className="check-note">휴게시간 확인 · {rows.filter(r=>breakNotice(r)).length}건 (휴게 자동 차감 없음)</p>}
          {rows.map((r,i)=><div className="batch-row" key={i}>
            <div>{i+1}. <strong>{staff.find(s=>s.id===r.staffId)?.name}</strong> · {r.date}
            <small>{r.line && '엑셀 '+r.line+'행 · '}{r.start}–{r.end<=r.start?'익일 ':''}{r.end} · 휴게 {r.breakMinutes}분</small>
            {!errors[i] && <small className="check-note">{breakNotice(r)}</small>}
            {errors[i] && <small className="roster-error">{errors[i]}</small>}</div>
            <button className="secondary" disabled={locked} aria-label={(i+1)+'번째 일정 제외'} onClick={()=>{setRows(rows.filter((_,j)=>j!==i));setMessage('');setFileStatus('')}}><X size={15}/></button>
          </div>)}
        </div>
        <p role="status" className="roster-error">{message || (rows.length>300 ? '300건 이하로 줄여 주세요.' : invalid ? invalid+'건에 오류가 있어요. 해당 근무를 수정하거나 목록에서 빼 주세요.' : dates.length && rows.length ? '선택한 날짜를 목록에 추가하거나 선택을 해제해 주세요.' : '')}</p>
        <button className="operation-primary" disabled={locked || rows.length>300 || !rows.length || !!invalid || !!dates.length} onClick={save}>
          {locked?'처리 중…':rows.length ? '근무표에 등록 ('+rows.length+'건)' : '근무표에 등록'}
        </button>
      </div>
    </div>
  </section>
}
