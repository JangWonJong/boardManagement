import { useEffect, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'

export type Employee = { id: number; name: string; wage: number }
export type Shift = { id: number; staffId: number; date: string; start: string; end: string; breakMinutes: number; wage: number }
export type PayrollRow = { person: Employee; entries: Shift[]; minutes: number; pay: number }
type Records = { staff: Employee[]; shifts: Shift[] }

export async function api<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const response = await fetch('/api/v1' + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  })
  if (!response.ok) {
    const detail = await response.json().catch(() => null)
    throw new Error(detail?.detail ?? '서버 연결이나 입력값을 확인해 주세요.')
  }
  return response.status === 204 ? undefined as T : response.json()
}

async function loadRecords(): Promise<Records> {
  const [staff, shifts] = await Promise.all([api<Employee[]>('/staff'), api<Shift[]>('/shifts')])
  return { staff, shifts }
}

export function useOperationsStore() {
  const [records, setRecords] = useState<Records>({ staff: [], shifts: [] })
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

  return { ...records, mutate, loading: loading || saving, connectionError, refresh }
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

export const paidMinutes = (shift: Shift) => shiftLength(shift.start, shift.end) - shift.breakMinutes
export const shiftPay = (shift: Shift) => Math.round(paidMinutes(shift) * shift.wage / 60)
