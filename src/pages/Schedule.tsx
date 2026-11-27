export function Schedule() {
  const today = new Date()
  const year = today.getFullYear()
  const month = today.getMonth()
  const firstWeekday = new Date(year, month, 1).getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()

  return (
    <>
      <h2>근무표</h2>
      <div className="schedule-layout">
        <div className="schedule-board">
          <strong className="month">{year}년 {month + 1}월</strong>
          <div className="calendar">
            {['일', '월', '화', '수', '목', '금', '토'].map(day => <div key={day} className="weekday">{day}</div>)}
            {Array.from({ length: firstWeekday }, (_, index) => <div key={index} aria-hidden="true" />)}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const day = index + 1
              return <div key={day} className="day" aria-current={day === today.getDate() ? 'date' : undefined}>{day}</div>
            })}
          </div>
        </div>
        <div className="schedule-details">
          <section className="panel">
            <h3>{month + 1}월 {today.getDate()}일 근무</h3>
            <p className="empty">이 날짜에 등록된 근무가 없어</p>
          </section>
          <section className="panel">
            <h3>근무 일정 추가</h3>
            <p className="muted">일정 등록은 준비 중입니다.</p>
          </section>
        </div>
      </div>
    </>
  )
}
