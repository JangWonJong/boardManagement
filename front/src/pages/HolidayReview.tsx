import { useState, type FormEvent } from 'react'
import { api, dateKey, holidayResult, money, paidMinutes, storeToday, useOperations, wageOn, type HolidayInput, type PayrollRow } from '../operations'
import { duration } from './PayStatement'
import { useFeedback } from '../Feedback'
import type { Weekly } from './Planner'

const days=[...'일월화수목금토']
const weekday=(date:string)=>new Date(date+'T12:00:00').getDay()
function move(key:string,delta:number){
  const d=new Date(key+'T12:00:00')
  d.setDate(d.getDate()+delta)
  return dateKey(d)
}
function estimate(w:HolidayInput) {
  const {attendance,periodDays,contractMinutes,ordinaryDays,wage}=w
  if(attendance!=='ATTENDED') return {text:holidayResult[attendance],amount:0}
  if(!contractMinutes || !ordinaryDays || !wage || ordinaryDays>periodDays || contractMinutes>480*ordinaryDays ||
    contractMinutes*7>2400*periodDays) return {text:'시간·일수 확인 필요',amount:0,invalid:true}
  if(contractMinutes*7<900*periodDays) return {text:holidayResult.UNDER_15,amount:0}
  const amount=Math.ceil(contractMinutes*wage/(60*ordinaryDays))
  return {text:money(amount),amount}
}

type Props={row:PayrollRow;month:string;done:()=>void}
export function HolidayReview({row,month,done}:Props) {
  const {history}=useOperations()
  const {toast}=useFeedback()
  const previous=row.holiday?.weeks.map(w=>w.input)
  const [day,setDay]=useState(previous?weekday(previous[0].holiday):0)
  const [start,setStart]=useState(previous?weekday(previous[0].weekStart):1)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [checked,setChecked]=useState(false)
  const [hours,setHours]=useState('')
  const [minutes,setMinutes]=useState('')
  const weekly=Number(hours)*60+Number(minutes)
  const today=storeToday()
  function blank(d:number,s:number):HolidayInput[]{
    const first=month+'-01'
    const result:HolidayInput[]=[]
    for(let key=move(first,(d-weekday(first)+7)%7);key.startsWith(month);key=move(key,7)){
      result.push({holiday:key,weekStart:move(key,-((d-s+7)%7)),contractMinutes:0,
        ordinaryDays:20,periodDays:28,wage:wageOn(row.person,history,key),attendance:'PENDING'})
    }
    return result
  }
  const [weeks,setWeeks]=useState<HolidayInput[]>(()=>previous?.map(w=>row.holiday?.stale?{...w,attendance:'PENDING'}:w)??blank(day,start))
  function replace(next:HolidayInput[]){
    setWeeks(next);setError('');setChecked(false)
  }
  function update(i:number,part:Partial<HolidayInput>){
    replace(weeks.map((w,index)=>index===i?{...w,...part}:w))
  }
  async function pattern(){
    setBusy(true)
    try{
      const rows=(await api<Weekly[]>('/patterns')).filter(w=>w.staffId===row.person.id)
      if(!rows.length) return setError('정기 설정이 없습니다. 계약서에 정한 주당 시간을 입력하세요.')
      const total=rows.reduce((n,w)=>n+paidMinutes(w),0)
      setHours(String(Math.floor(total/60)))
      setMinutes(String(total%60))
      setError('')
    }catch{setError('정기 근무를 불러오지 못했습니다.')}
    finally{setBusy(false)}
  }
  async function save(e:FormEvent){
    e.preventDefault()
    if(!checked || busy) return
    setBusy(true)
    try{
      await api('/payroll/weekly-holidays?month='+month,'POST',{staffId:row.person.id,entries:row.entries,previousId:row.holiday?.id??0,weeks})
      toast(row.person.name+'님의 주휴 검토를 저장했습니다.')
      done()
    }catch(err){setError(err instanceof Error?err.message:'저장 실패');setBusy(false)}
  }
  const options=days.map((d,i)=><option key={d} value={i}>{d}요일</option>)
  return <form className="holiday-form" onSubmit={save}>
    <h3>{row.person.name} · 주휴수당 검토</h3>
    <p>주휴일이 속한 달에 합산합니다. 계약상 한 주와 주휴일을 확인하세요. 요일을 바꾸면 이 화면의 입력이 초기화됩니다.</p>
    <fieldset disabled={busy}>
      <div className="holiday-fields">
        <label>주 시작일<select value={start} onChange={e=>{setStart(+e.target.value);replace(blank(day,+e.target.value))}}>{options}</select></label>
        <label>유급 주휴일<select value={day} onChange={e=>{setDay(+e.target.value);replace(blank(+e.target.value,start))}}>{options}</select></label>
      </div>
      <details className="holiday-help">
        <summary>계산 기준과 예외 확인</summary>
        <p>시간제 직원 기준으로 4주간 소정근로시간을 주 평균으로 환산해 15시간 이상인지 봅니다. 4주 미만 근로는 해당 기간을 사용하세요. 휴게와 추가 연장시간은 제외합니다.</p>
        <p>해당 주의 근로관계가 7일간 유지되고 소정근로일을 개근하면 지급 대상입니다. 다음 주 근무 예정은 필수가 아닙니다. 지각·조퇴만으로 결근 처리하지 마세요.</p>
        <p>주휴수당 = 산정 기간의 소정근로시간 합계 ÷ 같은 기간 동종 통상근로자의 소정근로일 수 × 시간급 통상임금. 원 미만은 주별로 올립니다.</p>
        <p>통상근로자가 주 5일이라면 4주 기준 20일입니다. 한 주 전체 휴가·휴업, 특수 근무제, 주휴일 변경, 시급에 주휴 포함 등 판단이 필요한 경우 확인 대기로 두고 노무 전문가에게 확인하세요.</p>
      </details>
      <div className="holiday-fill">
        <b>매주 같은 시간으로 계약한 경우</b>
        <button type="button" className="secondary" onClick={pattern}>정기 근무에서 가져오기</button>
        <div className="holiday-fields">
          <label>주당 시간<input type="number" min="0" max="40" value={hours} placeholder="22" onChange={e=>setHours(e.target.value)}/></label>
          <label>추가 분<input type="number" min="0" max="59" value={minutes} placeholder="30" onChange={e=>setMinutes(e.target.value)}/></label>
        </div>
        <button type="button" className="secondary" disabled={!Number.isInteger(weekly)||weekly<=0||weekly>2400||+minutes>59||+minutes<0||+hours<0}
          onClick={()=>replace(weeks.map(w=>({...w,contractMinutes:weekly*4,periodDays:28})))}>
          {weekly?duration(weekly)+' × 4주 적용':'4주 기준으로 채우기'}
        </button>
      </div>
      <p>실제 출근 기록과 계약은 다를 수 있어요. 변동 근무는 각 주의 산정 기간과 합계 시간을 직접 수정하세요. 통상근로일 수와 통상시급도 확인하세요.</p>
      {weeks.map((w,i)=>{
        const preview=estimate(w)
        const end=move(w.weekStart,6)
        return <div className="holiday-week" key={w.holiday}>
          <div className="line"><b>주휴일 {w.holiday.slice(5).replace('-','/')}</b><strong>{preview.text}</strong></div>
          <small>{w.weekStart} ~ {end} · 주 평균 {w.periodDays?Number((w.contractMinutes*7/60/w.periodDays).toFixed(3)):0}시간</small>
          <div className="holiday-fields">
            <label>산정 기간 (일)<input type="number" min="7" max="28" required value={w.periodDays||''} onChange={e=>update(i,{periodDays:+e.target.value})}/></label>
            <label>통상근로일 수 (일)<input type="number" min="1" max={w.periodDays} required={w.attendance==='ATTENDED'} value={w.ordinaryDays||''} onChange={e=>update(i,{ordinaryDays:+e.target.value})}/></label>
            <label>기간 총 소정시간 (분)<input type="number" min="1" max="9600" required={w.attendance==='ATTENDED'} value={w.contractMinutes||''} onChange={e=>update(i,{contractMinutes:+e.target.value})}/><small>{duration(w.contractMinutes)}</small></label>
            <label>통상시급 (원)<input type="number" min="1" required value={w.wage||''} onChange={e=>update(i,{wage:+e.target.value})}/></label>
          </div>
          <label>해당 주 근로관계·출근 확인<select value={w.attendance} onChange={e=>update(i,{attendance:e.target.value as HolidayInput['attendance']})}>
            <option value="PENDING">확인 대기</option>
            <option value="ATTENDED" disabled={end>today}>1주 유지 · 개근</option>
            <option value="ABSENT" disabled={end>today}>1주 유지 · 결근 있음</option>
            <option value="NO_WEEK">1주 근로관계 미충족</option>
          </select></label>
        </div>
      })}
      <strong>검토한 주휴수당 합계 {money(weeks.reduce((n,w)=>n+estimate(w).amount,0))}</strong>
      <label className="holiday-check"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>계약 조건과 출근 내역을 확인했습니다. 확인 대기 중인 주는 합계에서 제외됩니다.</label>
      {error && <p role="alert">{error}</p>}
      <button className="operation-primary" disabled={!checked || weeks.some(w=>estimate(w).invalid)}>주휴 검토 저장</button>
    </fieldset>
  </form>
}
