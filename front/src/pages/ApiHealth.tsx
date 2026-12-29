import {useEffect,useState} from 'react'
import {Activity} from 'lucide-react'
import {api} from '../operations'
import {dateTime} from './PayStatement'
import './activity.css'

const labels={staff:'직원',shifts:'근무표',payroll:'급여','work-changes':'근무 변경',me:'직원 메뉴',
  login:'로그인',session:'접속 확인',suggestions:'건의',developer:'개발자 메뉴',activity:'변경 이력',
  grades:'직급',patterns:'정기 근무','shift-presets':'근무 유형',other:'기타'}
type Health={startedAt:string;requests:number;failures:number;recent:{at:string;status:number;area:keyof typeof labels}[]}

export function ApiHealth({revision}:{revision:number}){
  const [stats,setStats]=useState<Health|null>()
  useEffect(()=>{
    let live=true
    api<Health>('/developer/health').then(data=>{if(live)setStats(data)}).catch(()=>{if(live)setStats(null)})
    return ()=>{live=false}
  },[revision])
  return <details className="api-health">
    <summary><Activity size={18}/> 서버 오류
      <b>{stats===undefined?'확인 중':stats===null?'조회 실패':stats.failures+'건'}</b>
    </summary>
    {stats?<div>
      <p>{dateTime(stats.startedAt)} 시작 · API 요청 {stats.requests.toLocaleString('ko-KR')}건</p>
      <p>이 서버를 시작한 뒤 발생한 500번대 오류 중 최근 20건이에요. 아래 새로고침으로 갱신할 수 있어요.</p>
      {stats.recent.map((item,i)=><div className="activity-head" key={i}>
        <strong>{labels[item.area]} · {item.status}</strong><time dateTime={item.at}>{dateTime(item.at)}</time>
      </div>)}
    </div>:stats===null && <p>서버 상태를 확인할 수 없어요. 새로고침해 주세요.</p>}
  </details>
}
