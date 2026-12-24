import {employmentOn, wageOn, paidMinutes, type Employee,type StaffEvent} from './operations'

// https://www.law.go.kr/LSW/flDownload.do?flSeq=167847381
export const rates:Record<string,number>={'2026':10320,'2027':10700}
export function rateNotice(p:Employee,history:StaffEvent[],today:string){
  for(const year of Object.keys(rates)){
    const date=[year+'-01-01',today,p.hiredOn||''].sort().at(-1)!
    if(date.startsWith(year) && employmentOn(p,history,date)==='ACTIVE' && wageOn(p,history,date)<rates[year])
      return (year>today.slice(0,4)?'내년 적용 예정 · ':'')+year+'년 최저시급 '+rates[year].toLocaleString('ko-KR')+'원 미만'
  }
}
// https://www.law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1029609645
export function breakNotice(s:{start:string;end:string;breakMinutes:string|number}){
  if(!s.start||!s.end) return
  const n=paidMinutes({...s,breakMinutes:Number(s.breakMinutes)})
  const rest=n>=480?60:n>=240?30:0
  if(Number(s.breakMinutes)<rest) return '휴게 '+rest+'분 기준을 확인하세요.'+(n===240?' 4시간 근무는 휴게 미사용 요청 여부도 확인하세요.':'')
}