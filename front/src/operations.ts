/// <reference types="vite/client" />
import { useEffect, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'

export type ShiftPreset = { id: number; name: string } & (
  { dayMask: number } | { dayMask: null; start: string; end: string; breakMinutes: number }
)
export const rosterFilterKey = 'cafe.schedule.staffId'
export type PayGrade = { id: number; name: string; wage: number }
export type Employment = 'ACTIVE' | 'BEFORE' | 'LEAVE' | 'LEFT'
export type Employee = { id: number; name: string; wage: number; gradeId?: number | null
  hiredOn?: string | null; employment?: Employment; initialWage?: number }
export type StaffEvent = { id:number; staffId:number; effectiveOn:string; kind: Exclude<Employment,'BEFORE'> | 'WAGE'
  wage:number | null; priorWage:number | null }

// History arrives newest effective date first, then newest correction.
export function employmentOn(person:Employee, history:StaffEvent[], date:string) {
  if (person.hiredOn && date < person.hiredOn) return 'BEFORE'
  return history.find((h): h is StaffEvent & {kind:Exclude<Employment,'BEFORE'>} =>h.staffId===person.id && h.kind!=='WAGE' && h.effectiveOn<=date)?.kind ?? 'ACTIVE'
}
export function wageOn(person:Employee, history:StaffEvent[], date:string) {
  return history.find(h=>h.staffId===person.id && h.kind==='WAGE' && h.effectiveOn<=date)?.wage ?? person.initialWage ?? person.wage
}
export const storeToday = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date())
export type Shift = { id: number; staffId: number; date: string; start: string; end: string; breakMinutes: number; wage: number }
// A label is a view of the current settings. Never guess between identical presets.
export function shiftName(shift: Pick<Shift,'start'|'end'|'breakMinutes'>, presets: ShiftPreset[]) {
  const matches = presets.filter(p => p.dayMask === null && p.start === shift.start &&
    p.end === shift.end && p.breakMinutes === shift.breakMinutes)
  return matches.length === 1 ? matches[0].name : ''
}
export type PaidShift = Shift & { approvalId?: number | null; minutes?:number; pay?:number }
export type HolidayInput = {
  holiday:string; weekStart:string; periodDays:number; contractMinutes:number; ordinaryDays:number; wage:number
  attendance:'PENDING'|'ATTENDED'|'ABSENT'|'NO_WEEK'
}
export const holidayResult = {PENDING:'확인 대기',NO_WEEK:'근로관계 1주 미충족',ABSENT:'결근',UNDER_15:'주 평균 15시간 미만',ELIGIBLE:'지급 대상'}
type HolidayReview = {id:number; stale:boolean; weeks:{input:HolidayInput;result:keyof typeof holidayResult;amount:number}[]}
export const holidayPay=(r:PayrollRow)=>r.holiday && !r.holiday.stale ? r.holiday.weeks.reduce((n,w)=>n+w.amount,0) : 0
export const needsReview=(r:PayrollRow)=>r.holiday ? r.holiday.stale || r.holiday.weeks.some(w=>w.result==='PENDING') : r.entries.length>0
export type PayrollRow = { holiday?:HolidayReview|null; person: Employee; entries: PaidShift[]; minutes: number; pay: number }
type Records = { history: StaffEvent[]; grades: PayGrade[]; staff: Employee[]; shifts: Shift[] }

export const isDemo = import.meta.env.MODE === 'demo'
let csrf = ''
export function setCsrf(token: string) { csrf = token }

function demoRecords(path: string, method: string) {
  if (method !== 'GET') throw new Error('미리보기에서는 기록을 변경할 수 없습니다.')

  const staff: Employee[] = [
    { id: 1, name: 'suzi', wage: 12000 },
    { id: 2, name: '예시 직원 B', wage: 13000 },
  ]
  const today = dateKey(new Date())
  const saved = sessionStorage.getItem('cafe.demo.data.v1')
  const days: { d: number; h: number }[] = saved ? JSON.parse(saved).shifts :
    [1,2,4,5,6,8,9,11,12,13,15,16,18,19,20,23,24,26,27,30].map(d => ({ d, h: d <= 20 ? 5 : 6 }))
  const shifts: Shift[] = [
    ...days.map(({ d, h }) => ({
      id: 100 + d, staffId: 1, date: '2026-12-' + String(d).padStart(2, '0'),
      start: '17:00', end: String((17 + h) % 24).padStart(2, '0') + ':00', breakMinutes: 0, wage: 12000,
    })),
    { id: 2, staffId: 2, date: today, start: '18:00', end: '23:00', breakMinutes: 30, wage: 13000 },
  ]
  if (path === '/staff-history') return []
  if (path === '/grades') return []
  if (path === '/staff') return staff
  if (path === '/shifts') return shifts
  const month = new URLSearchParams(path.split('?')[1]).get('month')
  return staff.map(person => {
    const entries = shifts.filter(shift => shift.staffId === person.id && shift.date.slice(0, 7) === month)
    return {
      person, entries,
      minutes: entries.reduce((sum, shift) => sum + paidMinutes(shift), 0),
      pay: entries.reduce((sum, shift) => sum + shiftPay(shift), 0),
    }
  })
}

// A lost response after a write does not mean the server rolled it back.
async function request(path:string,options:RequestInit) {
  const read=options.method==='GET'
  for(let attempt=0;;attempt++){
    const timer=new AbortController()
    const timeout=setTimeout(()=>timer.abort(),30000)
    try{
      const response=await fetch('/api/v1'+path,{...options,signal:timer.signal})
      if(!read || attempt || ![502,503,504].includes(response.status))return response
    }catch{
      if(!read)throw new Error('저장 결과를 확인하지 못했어요. 연결 후 최신 내역을 확인하고 필요하면 다시 저장해 주세요.')
      if(attempt)throw new Error('서버에 연결할 수 없어요. 연결을 확인하고 다시 시도해 주세요.')
    }finally{clearTimeout(timeout)}
    await new Promise(resolve=>setTimeout(resolve,600))
  }
}

export async function api<T>(path: string, method = 'GET', body?: object): Promise<T> {
  if (isDemo) return demoRecords(path, method) as T
  const response = await request(path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), 'X-CSRF-TOKEN': csrf },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  })
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) window.location.reload()
    const detail = await response.json().catch(() => null)
    throw new Error(detail?.detail ?? '서버 연결이나 입력값을 확인해 주세요.')
  }
  return response.status === 204 ? undefined as T : response.json()
}

async function loadRecords(): Promise<Records> {
  const [staff, shifts, grades, history] = await Promise.all([
    api<Employee[]>('/staff'), api<Shift[]>('/shifts'), api<PayGrade[]>('/grades'), api<StaffEvent[]>('/staff-history'),
  ])
  return { staff, shifts, grades, history }
}

export function useOperationsStore() {
  const [presets, setPresets] = useState<ShiftPreset[]>([])
  const [presetError, setPresetError] = useState(false)
  async function refreshPresets() {
    if (isDemo) return
    try {
      setPresets(await api<ShiftPreset[]>('/shift-presets'))
      setPresetError(false)
    } catch { setPresetError(true) }
  }
  useEffect(() => { void refreshPresets() }, [])
  const [records, setRecords] = useState<Records>({ history: [], grades: [], staff: [], shifts: [] })
  const [initializing,setInitializing]=useState(true)
  const [loading, setLoading] = useState(true)
  const [connectionError, setConnectionError] = useState('')
  const [saving, setSaving] = useState(false)
  const mutation = useRef(false)

  async function refresh() {
    setLoading(true)
    try {
      setRecords(await loadRecords())
      setConnectionError('')
    } catch {
      setConnectionError('운영 기록을 불러올 수 없습니다. 서버 연결을 확인해 주세요.')
    } finally {
      setInitializing(false)
      setLoading(false)
    }
  }

  useEffect(() => { void refresh() }, [])

  async function mutate(path: string, method: string, body?: object) {
    if (loading || mutation.current) return '요청을 처리하는 중입니다.'
    mutation.current = true
    setSaving(true)
    try {
      await api(path, method, body)
      await refresh()
      return ''
    } catch (error) {
      return error instanceof Error ? error.message : '기록을 저장할 수 없습니다.'
    } finally {
      mutation.current = false
      setSaving(false)
    }
  }

  return { initializing, ...records, presets, presetError, refreshPresets, mutate, loading: loading || saving, connectionError, refresh }
}

export function useOperations() {
  return useOutletContext<ReturnType<typeof useOperationsStore>>()
}

export const money = (value: number) => value.toLocaleString('ko-KR') + '원'
export const hours = (value: number) => (value / 60).toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '시간'
export const dateKey = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')

export function shiftLength(start: string, end: string) {
  const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
  const difference = toMinutes(end) - toMinutes(start)
  return difference <= 0 ? difference + 1440 : difference
}

export const paidMinutes = (shift: Pick<Shift,'start'|'end'|'breakMinutes'>) => shiftLength(shift.start, shift.end) - shift.breakMinutes
export const shiftPay = (shift: Shift) => Math.round(paidMinutes(shift) * shift.wage / 60)
