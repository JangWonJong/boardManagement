import { useEffect, useState } from 'react'

// The API returns store-local wall times, including the date for overnight work.
export function approvalTime(end: string) {
  return Number(end.slice(5,7))+'월 '+Number(end.slice(8,10))+'일 '+end.slice(11,16)
}

export function useBeforeEnd(end?: string) {
  const finish = end ? Date.parse(end.slice(0,16)+':00+09:00') : 0
  const [, tick] = useState(0)
  const waiting = finish > Date.now()
  useEffect(() => {
    if (!waiting) return
    let timer: number
    function check() {
      window.clearTimeout(timer)
      const remaining = finish - Date.now()
      if (remaining <= 0) tick(n => n+1)
      else timer = window.setTimeout(check, Math.min(remaining, 86400000))
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [finish, waiting])
  return waiting
}
