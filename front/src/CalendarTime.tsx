export function CalendarTime({ start, end }: { start:string; end:string }) {
  const overnight=end<=start
  const whole=!overnight && start.endsWith(':00') && end.endsWith(':00')
  return <span className="calendar-time" title={start+'–'+(overnight?'익일 ':'')+end}>
    {whole && <em>{start.slice(0,2)}–{end.slice(0,2)}</em>}
    <time>{start}</time><time>{overnight && <sup>+1</sup>}{end}</time>
  </span>
}
