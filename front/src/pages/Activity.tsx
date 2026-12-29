import {useEffect, useState} from 'react'
import {Link, useSearchParams} from 'react-router-dom'
import {RefreshCw} from 'lucide-react'
import {api,money,storeToday,useOperations} from '../operations'
import {MonthPicker} from '../MonthPicker'
import {dateTime,periodLabel} from './PayStatement'
import './activity.css'

const labels={INSERT:'근무 등록',UPDATE:'근무 수정',DELETE:'근무 삭제',EXTEND:'연장 승인',SHORTEN:'단축 승인',
  WAGE:'시급 변경',HOLIDAY:'주휴 검토 저장',CLOSE:'정산 확정',REOPEN:'확정 해제',PAID:'지급 기록',UNPAID:'지급 기록 취소',RESET:'비밀번호 초기화'}
type Snapshot={name:string;date:string;start?:string;end?:string;rest?:number;wage?:number;amount?:number;reason?:string}
type Event={kind:keyof typeof labels;at:string;before:Snapshot|null;after:Snapshot}
type Page={items:Event[];more:boolean}

function Summary({value:v}:{value:Snapshot}){
  return <div className="activity-value">
    {v.start && v.end && <span>{v.date.slice(5).replace('-','/')} · {v.name} · {v.start}–{v.end<=v.start?'익일 ':''}{v.end}</span>}
    {v.wage!=null && <small>{v.start?'휴게 '+v.rest+'분 · ':''}시급 {money(v.wage)}</small>}
    {v.amount!=null && <b>{money(v.amount)}</b>}
  </div>
}

function Entry({item}:{item:Event}){
  const {kind,at,before,after}=item
  const compare=!!before && kind!=='DELETE'
  const delta=after.start ? (kind==='DELETE'?0:after.amount!) - (before?.amount??0) : null
  return <li>
    <div className="activity-head"><strong>{after.name} · {labels[kind]}</strong><time dateTime={at}>{dateTime(at)} 처리</time></div>
    {!after.start && kind!=='RESET' && <small>{kind==='WAGE'?after.date+' 적용':periodLabel(after.date.slice(0,7))+' 정산'}</small>}
    {kind!=='RESET' && <div className="activity-values">
      {compare && <div><small>변경 전</small><Summary value={before}/></div>}
      <div>{compare && <small>변경 후</small>}<Summary value={after}/></div>
    </div>}
    {delta!==null && <strong className="activity-diff">기본급 {delta===0?'변동 없음':(delta>0?'+':'')+money(delta)}</strong>}
    {after.reason && <p>사유 · {after.reason}</p>}
  </li>
}

export function Activity(){
  const {staff}=useOperations()
  const [params,setParams]=useSearchParams()
  const value=params.get('month')??''
  const month=/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value)?value:storeToday().slice(0,7)
  const staffId=staff.find(p=>p.id===Number(params.get('staff')))?.id??0
  const [page,setPage]=useState(0)
  const [payroll,setPayroll]=useState(false)
  const [refresh,setRefresh]=useState(0)
  const [result,setResult]=useState<Page|null>()
  const url='/activity?month='+month+'&staffId='+staffId+'&page='+page+'&payroll='+payroll
  useEffect(()=>{
    let live=true
    setResult(undefined)
    api<Page>(url).then(data=>{if(live)setResult(data)}).catch(()=>{if(live)setResult(null)})
    return ()=>{live=false}
  },[url,refresh])
  function filter(month:string,staff:number){
    setPage(0)
    setParams({month,staff:String(staff)},{replace:true})
  }
  function move(next:number){
    setPage(next)
    window.scrollTo(0,0)
  }
  return <>
    <div className="line management-heading"><h2>변경 이력</h2></div>
    <section className="panel activity">
      <div className="activity-controls">
        <div className="operation-month"><MonthPicker label="적용 월" value={month} onChange={m=>filter(m,staffId)}/></div>
        <select aria-label="조회 직원" value={staffId} onChange={e=>filter(month,Number(e.target.value))}>
          <option value="0">전체 직원</option>
          {staff.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}
        </select>
        <button className="secondary" onClick={()=>{setPage(0);setRefresh(r=>r+1)}}><RefreshCw size={16}/> 새로고침</button>
      </div>
      <label className="activity-filter"><input type="checkbox" checked={payroll} onChange={e=>{setPayroll(e.target.checked);setPage(0)}}/>근무 수정·승인과 급여 기록만 보기</label>
      <p className="muted">근무일·적용일·정산 월 기준으로 최근 처리한 순서예요.</p>
      {result===undefined?<p role="status">기록을 불러오는 중…</p>:!result?<p role="alert">기록을 불러오지 못했어요. 새로고침해 주세요.</p>:
        !result.items.length?<p className="empty">해당 조건의 기록이 없어요.</p>:
        <ul>{result.items.map((item,i)=><Entry key={i} item={item}/>)}</ul>}
      {(page>0||result?.more) && <div className="activity-controls">
        <button className="secondary" disabled={!page} onClick={()=>move(page-1)}>이전</button>
        <span>{page+1}페이지</span>
        <button className="secondary" disabled={!result?.more} onClick={()=>move(page+1)}>다음</button>
      </div>}
      <small className="muted">근무표 직접 편집과 비밀번호 초기화는 이력 기능 도입 이후부터 기록돼요.</small>
    </section>
    <div className="paper-tools"><Link to="/staff">직원 관리</Link><Link to="/pay">급여 관리</Link></div>
  </>
}
