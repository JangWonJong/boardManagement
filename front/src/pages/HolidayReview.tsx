import { useRef, useState, type FormEvent } from 'react'
import { api, dateKey, holidayResult, money, paidMinutes, storeToday, useOperations, wageOn, type HolidayInput, type PayrollRow } from '../operations'
import { duration } from './PayStatement'
import { useFeedback } from '../Feedback'
import { DraftNotice, useOwnerDrafts } from '../OwnerDrafts'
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

type ReviewDraft = {day:number;start:number;weeks:HolidayInput[];hours:string;minutes:string;basis:string}
export function reviewKey(month:string,staffId:number){return 'review:'+month+':'+staffId}
type Props={row:PayrollRow;month:string;done:()=>void;busy:boolean;setBusy:(busy:boolean)=>void}
export function HolidayReview({row,month,done,busy,setBusy}:Props) {
  const {history}=useOperations()
  const {toast,ask}=useFeedback()
  const {items,put}=useOwnerDrafts()
  const key=reviewKey(month,row.person.id)
  const draft=items[key] as ReviewDraft|undefined
  const previous=row.holiday?.weeks.map(w=>w.input)
  const day=draft?.day ?? (previous?.length?weekday(previous[0].holiday):0)
  const start=draft?.start ?? (previous?.length?weekday(previous[0].weekStart):1)
  const [error,setError]=useState('')
  const [checked,setChecked]=useState(false)
  const hours=draft?.hours ?? ''
  const minutes=draft?.minutes ?? ''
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
  const basis=JSON.stringify([row.holiday?.id,row.person.wage,row.entries.map(s=>[s.id,s.date,s.start,s.end,s.breakMinutes,s.wage,s.approvalId])])
  const changed=!!draft && basis!==draft.basis
  const weeks:HolidayInput[]=draft?.weeks ?? previous?.map(w=>row.holiday?.stale?{...w,attendance:'PENDING'}:w) ?? blank(day,start)
  const cards=useRef<(HTMLDetailsElement|null)[]>([])
  const pending=weeks.filter(w=>w.attendance==='PENDING').length
  const invalid=weeks.findIndex(w=>estimate(w).invalid)
  function jumpToWeek(index:number){
    const card=cards.current[index]
    if(!card)return
    card.open=true
    card.querySelector('summary')?.focus({preventScroll:true})
    card.scrollIntoView({block:'center'})
  }
  function edit(patch:Partial<ReviewDraft>){
    put(key,{day,start,weeks,hours,minutes,basis:draft?.basis ?? basis,...patch})
    setError('')
    setChecked(false)
  }
  function update(i:number,part:Partial<HolidayInput>){
    edit({weeks:weeks.map((w,index)=>index===i?{...w,...part}:w)})
  }
  async function changeDays(nextDay:number,nextStart:number){
    const next=blank(nextDay,nextStart)
    if((draft || previous?.length || checked) && !await ask({
      title:'검토 기준을 변경할까요?',
      detail:'주 시작일 '+days[nextStart]+'요일 · 유급 주휴일 '+days[nextDay]+'요일\n주별 시간, 통상시급과 출근 확인이 초기화돼요. 저장 전까지 기존 급여는 유지돼요.',
      action:'초기화 후 변경',cancel:'입력 유지',danger:true}))return
    edit({day:nextDay,start:nextStart,weeks:next,basis})
  }
  async function fillWeeks(){
    const total=weekly*4
    if(weeks.some(w=>w.periodDays!==28 || (w.contractMinutes && w.contractMinutes!==total)) &&
      !await ask({title:'모든 주에 같은 기준을 적용할까요?',detail:'모든 주의 산정 기간을 28일로, 총 소정근로시간을 '+duration(total)+'으로 바꿔요. 시급과 출근 기록은 그대로 유지돼요.',
        cancel:'입력 유지',action:'일괄 적용'}))return
    edit({weeks:weeks.map(w=>({...w,contractMinutes:total,periodDays:28}))})
  }
  async function discard(){
    if(!await ask({title:'주휴 검토 초안을 삭제할까요?',detail:month+' · '+row.person.name+'님의 임시 입력만 지워요. 서버에 저장한 검토 내용은 유지돼요.',
      action:'초안 삭제',cancel:'계속 작성',danger:true}))return
    put(key)
    setChecked(false)
    setError('')
  }
  async function pattern(){
    setBusy(true)
    try{
      const rows=(await api<Weekly[]>('/patterns')).filter(w=>w.staffId===row.person.id)
      if(!rows.length) return setError('저장된 정기 근무가 없어요. 계약서에 정한 주당 근무시간을 입력하세요.')
      const total=rows.reduce((n,w)=>n+paidMinutes(w),0)
      if((hours || minutes) && weekly!==total && !await ask({title:'주당 계약 근무시간을 바꿀까요?',
        detail:'정기 근무표를 기준으로 주당 근무시간을 '+duration(total)+'으로 바꿔요.',
        cancel:'입력 유지',action:'가져오기'}))return
      edit({hours:String(Math.floor(total/60)),minutes:String(total%60)})
    }catch{setError('정기 근무를 불러오지 못했습니다.')}
    finally{setBusy(false)}
  }
  async function save(e:FormEvent){
    e.preventDefault()
    if(!checked || busy) return
    if(changed && !await ask({title:'변경된 근무 기준을 확인했나요?',
      detail:'초안 작성 이후 근무, 시급 또는 저장된 검토가 바뀌었어요. 지금 입력한 내용으로 새 검토를 저장할까요?',
      action:'확인 후 저장',cancel:'다시 검토'}))return
    setBusy(true)
    try{
      await api('/payroll/weekly-holidays?month='+month,'POST',{staffId:row.person.id,entries:row.entries,previousId:row.holiday?.id??0,weeks})
      put(key)
      toast(row.person.name+'님의 주휴 검토를 저장했습니다.')
      done()
    }catch(err){setError(err instanceof Error?err.message:'저장 실패')}
    finally{setBusy(false)}
  }
  const options=days.map((d,i)=><option key={d} value={i}>{d}요일</option>)
  return <form className="holiday-form" onSubmit={save}>
    <h3>{row.person.name} · 주휴수당 검토</h3>
    <div className="draft-tools"><DraftNotice saved={!!draft}/>
      <button type="button" className="secondary" disabled={busy || !draft} onClick={discard}>초안 삭제</button></div>
    {changed && <p role="alert">근무, 시급 또는 저장된 검토가 바뀌었어요. 임시 입력과 최신 기록을 비교하고 저장해 주세요.</p>}
    <p>계약서에 정한 주 시작일과 주휴일을 확인하세요. 요일을 바꾸면 아래에 입력한 내용이 초기화돼요.</p>
    <fieldset disabled={busy}>
      <div className="holiday-fields">
        <label>주 시작일<select value={start} onChange={e=>void changeDays(day,+e.target.value)}>{options}</select></label>
        <label>유급 주휴일<select value={day} onChange={e=>void changeDays(+e.target.value,start)}>{options}</select></label>
      </div>
      <details className="holiday-help">
        <summary>계산 기준과 예외 확인</summary>
        <p>시간제 직원 기준으로 4주간 소정근로시간을 주 평균으로 환산해 15시간 이상인지 봅니다. 4주 미만 근로는 해당 기간을 사용하세요. 휴게와 추가 연장시간은 제외합니다.</p>
        <p>해당 주의 근로관계가 7일간 유지되고 소정근로일을 개근하면 지급 대상입니다. 다음 주 근무 예정은 필수가 아닙니다. 지각·조퇴만으로 결근 처리하지 마세요.</p>
        <p>주휴수당 = 산정 기간의 소정근로시간 합계 ÷ 같은 기간 동종 통상근로자의 소정근로일 수 × 시간급 통상임금. 원 미만은 주별로 올립니다.</p>
        <p>통상근로자가 주 5일이라면 4주 기준 20일입니다. 한 주 전체 휴가·휴업, 특수 근무제, 주휴일 변경, 시급에 주휴 포함 등 판단이 필요한 경우 확인 대기로 두고 노무 전문가에게 확인하세요.</p>
      </details>
      <div className="holiday-fill">
        <b>주당 계약 근무시간</b>
        <button type="button" className="secondary" onClick={pattern}>정기 근무시간 불러오기</button>
        <div className="holiday-fields">
          <label>시간<input type="number" min="0" max="40" value={hours} placeholder="22" onChange={e=>edit({hours:e.target.value})}/></label>
          <label>분<input type="number" min="0" max="59" value={minutes} placeholder="30" onChange={e=>edit({minutes:e.target.value})}/></label>
        </div>
        <button type="button" className="secondary" disabled={!Number.isInteger(weekly)||weekly<=0||weekly>2400||+minutes>59||+minutes<0||+hours<0}
          onClick={fillWeeks}>
          {weekly?duration(weekly)+' × 4주 일괄 적용':'4주 기준 일괄 적용'}
        </button>
      </div>
      <p>매주 계약 시간이 같을 때만 일괄 적용하세요. 주마다 다르면 아래에서 산정 기간과 총 소정근로시간을 각각 입력하세요. 통상근로일 수와 통상시급도 확인해 주세요.</p>
      <div className="week-progress">
        <b aria-live="polite">전체 {weeks.length}주 · 확인 대기 {pending}주</b>
        {pending>0 && <button type="button" className="secondary" onClick={()=>jumpToWeek(weeks.findIndex(w=>w.attendance==='PENDING'))}>확인할 주로 이동</button>}
      </div>
      {weeks.map((w,i)=>{
        const preview=estimate(w)
        const end=move(w.weekStart,6)
        const prefix=(i+1)+'주차 '
        return <details className="holiday-week" key={w.holiday+':'+start} open={i===0}
          ref={el=>{cards.current[i]=el}} onInvalidCapture={e=>{e.currentTarget.open=true}}>
          <summary><b>{prefix}· 주휴일 {w.holiday.slice(5).replace('-','/')}</b><strong>{preview.text}</strong></summary>
          <small>{w.weekStart} ~ {end} · 주 평균 {w.periodDays?Number((w.contractMinutes*7/60/w.periodDays).toFixed(3)):0}시간</small>
          <div className="holiday-fields">
            <label>산정 기간 (일)<input aria-label={prefix+'산정 기간 (일)'} type="number" min="7" max="28" required value={w.periodDays||''} onChange={e=>update(i,{periodDays:+e.target.value})}/></label>
            <label>통상근로일 수 (일)<input aria-label={prefix+'통상근로일 수 (일)'} type="number" min="1" max={w.periodDays} required={w.attendance==='ATTENDED'} value={w.ordinaryDays||''} onChange={e=>update(i,{ordinaryDays:+e.target.value})}/></label>
            <label>총 소정근로시간 (분)<input aria-label={prefix+'총 소정근로시간 (분)'} type="number" min="1" max="9600" required={w.attendance==='ATTENDED'} value={w.contractMinutes||''} onChange={e=>update(i,{contractMinutes:+e.target.value})}/><small>{duration(w.contractMinutes)}</small></label>
            <label>통상시급 (원)<input aria-label={prefix+'통상시급 (원)'} type="number" min="1" required value={w.wage||''} onChange={e=>update(i,{wage:+e.target.value})}/></label>
          </div>
          <label>해당 주 근로관계·출근 확인<select aria-label={prefix+'근로관계·출근 확인'} value={w.attendance} onChange={e=>update(i,{attendance:e.target.value as HolidayInput['attendance']})}>
            <option value="PENDING">확인 대기</option>
            <option value="ATTENDED" disabled={end>today}>7일간 재직 · 개근</option>
            <option value="ABSENT" disabled={end>today}>7일간 재직 · 결근 있음</option>
            <option value="NO_WEEK">해당 주 재직 기간 7일 미만</option>
          </select></label>
        </details>
      })}
      <strong>검토한 주휴수당 합계 {money(weeks.reduce((n,w)=>n+estimate(w).amount,0))}</strong>
      <label className="holiday-check"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>계약 조건과 출근 내역을 확인했습니다. 저장하면 확인을 마친 주의 수당만 급여에 반영돼요.</label>
      {error && <p role="alert">{error}</p>}
      {invalid>=0 && <button type="button" className="secondary" onClick={()=>jumpToWeek(invalid)}>{invalid+1}주차 시간·일수 확인하기</button>}
      <button className="operation-primary" disabled={!checked || invalid>=0}>주휴수당 검토 저장</button>
    </fieldset>
  </form>
}
