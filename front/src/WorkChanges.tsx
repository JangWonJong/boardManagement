import {CalendarClock,ChevronRight} from 'lucide-react'
import { duration } from './pages/PayStatement'
import { useFeedback } from './Feedback'
import { FormTimes, Reason } from './InputOptions'
import { useEffect, useState, type FormEvent } from 'react'
import { api, money, type PaidShift } from './operations'

const statuses = { PENDING: '승인 대기', APPROVED: '승인', REJECTED: '반려', CANCELLED: '취소' }
type Change = {
  id: number; shiftId: number; requestedBy: string; status: keyof typeof statuses
  requestedStart: string; requestedEnd: string; reason: string; decisionNote?: string
  baseStart: string; baseEnd: string; deltaPay: number
  original:number; proposed:number; deltaMinutes:number; wage:number; breakMinutes:number
}

function interval(start: string, end: string) {
  return start.slice(11, 16) + ' – ' + (start.slice(0,10) === end.slice(0,10) ? '' : '익일 ') + end.slice(11,16)
}

function Comparison({change:c}:{change:Change}) {
  const before = Math.round(c.original*c.wage/60)
  const sign = c.deltaMinutes>0 ? '+' : c.deltaMinutes<0 ? '−' : ''
  return <div className="change-compare">
    <table>
      <thead><tr><th>구분</th><th>기존</th><th>변경 요청</th></tr></thead>
      <tbody>
        <tr><th>출근</th><td>{c.baseStart.slice(11,16)}</td><td>{c.requestedStart.slice(11,16)}</td></tr>
        <tr><th>퇴근</th><td>{interval(c.baseStart,c.baseEnd).split(' – ')[1]}</td><td>{interval(c.requestedStart,c.requestedEnd).split(' – ')[1]}</td></tr>
        <tr><th>근무시간</th><td>{duration(c.original)}</td><td>{duration(c.proposed)}</td></tr>
        <tr><th>기본급</th><td>{money(before)}</td><td>{money(before+c.deltaPay)}</td></tr>
      </tbody>
    </table>
    <small>시급 {money(c.wage)} · 휴게 {c.breakMinutes}분 제외</small>
    <strong>{c.deltaMinutes===0 ? '근무시간과 기본급 동일' :
      (c.deltaMinutes>0?'연장 ':'단축 ')+sign+duration(Math.abs(c.deltaMinutes))+' · 기본급 '+(c.deltaPay>0?'+':'')+money(c.deltaPay)}</strong>
  </div>
}

export function WorkChanges({ entries, refresh, closed }: {closed?:boolean;entries?: PaidShift[]; refresh: () => void}) {
  const { ask,toast } = useFeedback()
  const employee = entries !== undefined
  const path = employee ? '/me/work-changes' : '/work-changes'
  const [loaded,setLoaded]=useState(false)
  const [rows, setRows] = useState<Change[]>([])
  const [version, setVersion] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [id, setId] = useState(0)
  const available = entries?.filter(s => !rows.some(c => c.shiftId === s.id && c.status === 'PENDING'))
  const selected = available?.find(s => s.id === id)
  const overnight = selected && selected.end <= selected.start
  useEffect(() => {
    let active = true
    api<Change[]>(path + (employee ? '' : '?status=PENDING'))
      .then(result => { if (active) {setRows(result);setLoaded(true)} })
      .catch(() => { if (active) setError('요청을 불러올 수 없습니다.') })
    return () => { active = false }
  }, [path, employee, version])

  function reload() {
    setError('')
    setId(0)
    setVersion(v => v + 1)
    refresh()
  }

  async function save(suffix: string, data?: object) {
    if (busy) return
    setBusy(true)
    try {
      await api(path + suffix, 'POST', data)
      toast(suffix.endsWith('/approve') ? '근무 변경을 승인했습니다.' : suffix.endsWith('/reject') ? '근무 변경을 반려했습니다.' :
        suffix.endsWith('/cancel') ? '신청을 취소했습니다.' : '근무 변경을 신청했습니다.')
      reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장에 실패했습니다.')
    } finally { setBusy(false) }
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!selected) return
    const f = new FormData(e.currentTarget)
    const end = new Date(selected.date + 'T00:00:00Z')
    if (f.has('next')) end.setUTCDate(end.getUTCDate() + 1)
    void save('', {
      shiftId: selected.id, baseApprovalId: selected.approvalId,
      requestedStart: selected.date + 'T' + f.get('start'),
      requestedEnd: end.toISOString().slice(0,10) + 'T' + f.get('end'), reason: f.get('reason')
    })
  }

  const content = <div className="changes">
    <div className="line"><strong>{employee ? '근무시간 변경 신청' : '근무 변경 승인 대기 · '+rows.length+'건'}</strong>
      <button disabled={busy} onClick={reload}>새로고침</button></div>
    {closed && <p>정산이 확정된 달은 변경 신청이 제한됩니다.</p>}
    {employee && !closed && <select disabled={!available?.length} aria-label="변경할 근무" value={selected?.id ?? 0} onChange={e => setId(Number(e.target.value))}>
      <option value="0">{available?.length ? '변경할 근무를 선택하세요' : '변경 가능한 근무가 없습니다'}</option>
      {available?.map(s => <option key={s.id} value={s.id}>{Number(s.date.slice(5,7))}월 {Number(s.date.slice(-2))}일 · {s.start} ~ {s.end<=s.start?'익일 ':''}{s.end}</option>)}
    </select>}
    {!closed && selected && <form key={selected.id} onSubmit={submit}>
      <FormTimes start={selected.start} end={selected.end} actual/>
      <label><input type="checkbox" name="next" defaultChecked={overnight} /> 익일 퇴근</label>
      <Reason/>
      <button disabled={busy}>변경 신청</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    {employee && !!rows.length && <h3>전체 신청 내역 · {rows.length}건</h3>}
    {rows.map(c => <article key={c.id}>
      <div className="line"><b>{employee ? '' : c.requestedBy + ' · '}{c.requestedStart.slice(0,10)}</b>{statuses[c.status]}</div>
      {!employee && Number.isFinite(c.original) ? <Comparison change={c}/> :
        <div>{interval(c.baseStart,c.baseEnd)} → {interval(c.requestedStart,c.requestedEnd)} ({c.deltaPay > 0 ? '+' : ''}{money(c.deltaPay)})</div>}
      <p>신청 사유 · {c.reason}</p>{c.decisionNote && <p>반려 사유 · {c.decisionNote}</p>}
      {c.status === 'PENDING' && (employee ?
        <button disabled={busy} onClick={() => save('/'+c.id+'/cancel')}>신청 취소</button> :
        <div className="line">
          <button disabled={busy} onClick={async () => {
            const note = await ask({title:'근무 변경 반려',detail:c.requestedBy+' · '+c.requestedStart.slice(0,10),action:'반려하기',reason:true,danger:true})
            if (note) void save('/'+c.id+'/reject',{note})
          }}>반려</button>
          <button disabled={busy} onClick={() => save('/'+c.id+'/approve')}>승인</button>
        </div>)}
    </article>)}
  </div>
  return employee ? content : <details className="inbox">
    <summary className="task"><CalendarClock/>근무 변경 요청<b>{error?'확인 필요':loaded?rows.length+'건':'조회 중'}</b><ChevronRight/></summary>
    {content}
  </details>
}
