import { useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'

export type Employee = { id: number; name: string; wage: number }
export type Shift = { id: number; staffId: number; date: string; start: string; end: string; breakMinutes: number; wage: number }
type Records = { staff: Employee[]; shifts: Shift[] }

const key = 'boardgame-manager-react-v1'
const empty: Records = { staff: [], shifts: [] }

function readRecords(): Records {
  const raw = localStorage.getItem(key)
  return raw ? JSON.parse(raw) : empty
}

export function useOperationsStore() {
  const [records, setRecords] = useState(() => {
    try { return readRecords() } catch { return empty }
  })

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key !== key && event.key !== null) return
      try { setRecords(readRecords()) } catch { /* Keep the current snapshot. */ }
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  function update(change: (current: Records) => Records) {
    try {
      const next = change(readRecords())
      localStorage.setItem(key, JSON.stringify(next))
      setRecords(next)
      return ''
    } catch (error) {
      return error instanceof Error && error.name === 'Error'
        ? error.message : '기록을 저장할 수 없습니다. 브라우저 저장 공간을 확인해 주세요.'
    }
  }

  return { ...records, update }
}

export function useOperations() {
  return useOutletContext<ReturnType<typeof useOperationsStore>>()
}

export const money = (value: number) => value.toLocaleString('ko-KR') + '원'
export const hours = (value: number) => (value / 60).toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '시간'
export const dateKey = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
export const newId = () => crypto.getRandomValues(new Uint32Array(1))[0] + Date.now() * 1024

export function shiftLength(start: string, end: string) {
  const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
  const difference = toMinutes(end) - toMinutes(start)
  return difference <= 0 ? difference + 1440 : difference
}

export const paidMinutes = (shift: Shift) => shiftLength(shift.start, shift.end) - shift.breakMinutes
export const shiftPay = (shift: Shift) => Math.round(paidMinutes(shift) * shift.wage / 60)
