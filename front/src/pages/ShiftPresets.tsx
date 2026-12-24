import { useFeedback } from '../Feedback'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Settings2, X } from 'lucide-react'
import { Clocks, Quantity, TimeSwitch, useDirect } from '../InputOptions'
import { api, isDemo, shiftLength, useOperations, type ShiftPreset } from '../operations'
import './shift-presets.css'

export const weekdays = ['일','월','화','수','목','금','토']
export type ShiftHours = { start: string; end: string; breakMinutes: string }
const blank = { id: 0, name: '', dayMask: 0, start: '10:00', end: '15:00', breakMinutes: '0' }
function describe(p: ShiftPreset) {
  if (p.dayMask !== null) {
    const mask = p.dayMask
    return weekdays.filter((_, i) => mask & (1 << i)).join('·')
  }
  return p.start + '–' + (p.end <= p.start ? '익일 ' : '') + p.end + ' · 휴게 ' + p.breakMinutes + '분'
}

type Props = { manageOnly?:boolean; disabled?: boolean; hint?: string } & (
  { kind: 'days'; apply: (mask: number) => void; mask: number }
  | { kind: 'time'; apply: (hours: ShiftHours) => void; value?: ShiftHours }
)

export function ShiftPresets(props: Props) {
  const { presets, presetError, refreshPresets } = useOperations()
  const [open, setOpen] = useState(false)
  if (isDemo) return null
  const days = props.kind === 'days'
  const items = presets.filter(p => (p.dayMask !== null) === days)
  const title = days ? '근무 요일' : '근무시간'
  return <div className="shift-presets">
    <div className="preset-head">
      <strong>{days ? '요일 빠른 선택' : '근무 유형 선택'}</strong>
      <button type="button" aria-label={title+' 설정 관리'} onClick={() => setOpen(true)} disabled={presetError}>
        <Settings2 size={15}/> {days ? '요일 설정' : '유형 추가·수정'}
      </button>
    </div>
    {props.manageOnly && !presetError ? null : presetError ? <button type="button" onClick={refreshPresets}>설정 다시 불러오기</button> :
      <div className="preset-options">
        {items.map(p => {
          const active = props.kind === 'days' ? props.mask === p.dayMask :
            p.dayMask === null && props.value?.start === p.start && props.value.end === p.end &&
            props.value.breakMinutes === String(p.breakMinutes)
          return <button type="button" key={p.id} aria-pressed={active} disabled={props.disabled}
            onClick={() => {
              if (props.kind === 'days' && p.dayMask !== null) props.apply(p.dayMask)
              if (props.kind === 'time' && p.dayMask === null)
                props.apply({ start: p.start, end: p.end, breakMinutes: String(p.breakMinutes) })
            }}>
            <b>{p.name}</b><small>{describe(p)}</small>
          </button>
        })}
      </div>}
    {props.hint && <small>{props.hint}</small>}
    {open && <PresetEditor title={title} days={days} items={items} close={() => setOpen(false)}/>}
  </div>
}

function PresetEditor({title, days, items, close}: {
  title: string; days: boolean; items: ShiftPreset[]; close: () => void
}) {
  const { ask } = useFeedback()
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(blank)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const { refreshPresets } = useOperations()
  const mode = useDirect('time')
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])

  function select(id: number) {
    const p = items.find(item => item.id === id)
    setStatus('')
    if (!p) return setDraft(blank)
    setDraft(p.dayMask !== null ? { ...blank, id, name:p.name, dayMask:p.dayMask } :
      { ...blank, id, name:p.name, start:p.start, end:p.end, breakMinutes:String(p.breakMinutes) })
  }

  async function submit(remove: boolean) {
    if (busy) return
    const name = draft.name.trim()
    if (remove) {
      if (!await ask({title:'설정을 삭제할까요?',detail:draft.name+' 설정만 삭제하고 등록된 근무는 유지합니다.',action:'설정 삭제',danger:true})) return
    } else {
      if (!name) return setStatus('이름을 입력해 주세요.')
      if (days && !draft.dayMask) return setStatus('요일을 하나 이상 선택해 주세요.')
      if (!days && items.some(p => p.dayMask === null && p.id !== draft.id && p.start === draft.start && p.end === draft.end && p.breakMinutes === Number(draft.breakMinutes)))
        return setStatus('출퇴근 시간과 휴게시간이 같은 유형이 있습니다. 기존 유형의 이름을 수정해 주세요.')
      if (!days && Number(draft.breakMinutes) >= shiftLength(draft.start,draft.end))
        return setStatus('휴게시간은 근무시간보다 짧아야 합니다.')
    }
    const body = days ? { name, dayMask:draft.dayMask } :
      { name, start:draft.start, end:draft.end, breakMinutes:Number(draft.breakMinutes) }
    setBusy(true)
    try {
      await api('/shift-presets'+(draft.id ? '/'+draft.id : ''), remove ? 'DELETE' : draft.id ? 'PUT' : 'POST', remove ? undefined : body)
      await refreshPresets()
      select(0)
      setStatus(remove ? '설정을 삭제했습니다.' : '저장했습니다. 창을 닫고 원하는 설정을 선택하세요.')
    } catch(e) {
      setStatus(e instanceof Error ? e.message : '저장에 실패했습니다.')
    } finally { setBusy(false) }
  }

  // The editor has its own form, independent of the pending employee or shift.
  return createPortal(<dialog className="preset-editor" ref={dialog} aria-label={title+' 설정 관리'}
    onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <div className="line"><h3>{title} 설정 관리</h3>
      <button type="button" aria-label="설정 닫기" disabled={busy} onClick={close}><X size={19}/></button>
    </div>
    <form className="operation-form" onSubmit={(e: FormEvent) => {e.preventDefault();e.stopPropagation();void submit(false)}}>
      <label>수정할 설정<select disabled={busy} value={draft.id} onChange={e => select(Number(e.target.value))}>
        <option value="0">새 설정 추가</option>
        {items.map(p => <option key={p.id} value={p.id}>{p.name} · {describe(p)}</option>)}
      </select></label>
      <label>설정 이름<input required maxLength={30} placeholder={days ? '예: 화목토' : '예: 마감조'} value={draft.name}
        onChange={e => setDraft({...draft,name:e.target.value})}/></label>
      {days ? <div className="preset-week" role="group" aria-label="반복 요일">
        {weekdays.map((w,i) => <button key={w} type="button" aria-pressed={!!(draft.dayMask & (1<<i))}
          onClick={() => setDraft({...draft,dayMask:draft.dayMask ^ (1<<i)})}>{w}</button>)}
      </div> : <>
        <TimeSwitch {...mode}/>
        <div className="operation-fields clock-fields"><Clocks times={draft} direct={mode.direct} update={part => setDraft({...draft,...part})}/></div>
        <Quantity value={draft.breakMinutes} change={breakMinutes => setDraft({...draft,breakMinutes})}/>
        {draft.start && draft.end && draft.end <= draft.start && <small>다음 날 퇴근으로 계산합니다.</small>}
      </>}
      <small>{days ? '등록된 일정은 그대로 유지됩니다.' : '출퇴근 시각과 휴게시간이 일치하면 기존 달력에도 이 이름이 표시됩니다. 실제 근무시간은 바뀌지 않습니다.'}</small>
      {status && <div role="status">{status}</div>}
      <div className="operation-actions">
        <button className="operation-primary" disabled={busy}>{draft.id ? '변경 저장' : '설정 추가'}</button>
        {!!draft.id && <button type="button" disabled={busy} className="secondary destructive" onClick={() => submit(true)}>설정 삭제</button>}
      </div>
    </form>
  </dialog>,document.body)
}
