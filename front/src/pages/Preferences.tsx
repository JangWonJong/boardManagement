import {AccountBar} from '../Access'
import {useOperations,isDemo,storeToday} from '../operations'
import {PayGrades} from './PayGrades'
import {ShiftPresets} from './ShiftPresets'
import {download} from '../download'
import {ThemePanel} from '../Theme'

export function Preferences(){
  const {staff,shifts,grades,history,loading,connectionError}=useOperations()
  return <>
    <div className="line management-heading"><h2>설정</h2></div>
    <section className="panel"><h3>내 계정</h3><AccountBar/></section>
    <ThemePanel/>
    {!isDemo && <>
      <section className="panel"><h3>근무표 빠른 선택</h3>
        <ShiftPresets kind="days" manageOnly mask={0} apply={()=>{}}/>
        <ShiftPresets kind="time" manageOnly apply={()=>{}}/>
      </section>
      <PayGrades/>
      <section className="panel"><h3>데이터 백업</h3>
        <p>직원, 직급, 변경 이력과 전체 근무 일정을 저장합니다. 개인정보가 포함된 파일입니다.</p>
        <button className="secondary" disabled={loading||!!connectionError} onClick={()=>download(
          JSON.stringify({version:1,exportedAt:new Date().toISOString(),staff,shifts,grades,history},null,2),
          'application/json','카페관리_백업_'+storeToday()+'.json')}>백업 다운로드 · JSON</button>
      </section>
    </>}
  </>
}
