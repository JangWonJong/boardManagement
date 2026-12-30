import {AccountBar} from '../Access'
import {useOperations,isDemo,storeToday} from '../operations'
import {PayGrades} from './PayGrades'
import {ShiftPresets} from './ShiftPresets'
import {download} from '../download'
import {ThemePanel} from '../Theme'
import {Link} from 'react-router-dom'
import {HomeScreenGuide} from '../HomeScreen'
import {WorkAlerts} from '../WorkAlerts'

export function Preferences(){
  const {staff,shifts,grades,history,loading,connectionError}=useOperations()
  return <>
    <div className="line management-heading"><h2>설정</h2></div>
    <section className="panel"><h3>내 계정</h3><AccountBar/>{!isDemo && <WorkAlerts/>}</section>
    <ThemePanel/>
    {!isDemo && <>
      <HomeScreenGuide expanded/>
      <section className="panel">
        <h3>변경 이력</h3>
        <p>직원별 근무시간과 급여 변동, 비밀번호 초기화 기록을 확인하세요.</p>
        <div className="paper-tools"><Link to="/activity">근무·급여 변경 이력 보기</Link></div>
      </section>
      <section className="panel"><h3>근무 요일·시간 설정</h3>
        <ShiftPresets kind="days" manageOnly mask={0} apply={()=>{}}/>
        <ShiftPresets kind="time" manageOnly apply={()=>{}}/>
      </section>
      <PayGrades/>
      <section className="panel"><h3>직원·근무표 내보내기</h3>
        <p>직원, 직급, 인사 이력과 예정 근무표를 저장해요. 계정·승인·급여 정산은 포함되지 않아요. 개인정보가 담긴 파일이니 안전하게 보관해 주세요.</p>
        <button className="secondary" disabled={loading||!!connectionError} onClick={()=>download(
          JSON.stringify({version:1,exportedAt:new Date().toISOString(),staff,shifts,grades,history},null,2),
          'application/json','카페관리_백업_'+storeToday()+'.json')}>백업 파일 받기 (JSON)</button>
      </section>
    </>}
  </>
}
