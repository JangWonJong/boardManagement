import { Link } from 'react-router-dom'

const summary = [
  ['◷', '이번 달 근무시간', '0시간'],
  ['▣', '예상 인건비', '0원'],
  ['♧', '등록 직원', '0명'],
  ['▦', '오늘 근무', '0명'],
]

export function Home() {
  return (
    <>
      <h2 className="desktop-page-title">홈</h2>
      <div className="grid">
        {summary.map(([icon, label, value]) => (
          <div key={label} className="stat">
            <div className="symbol" aria-hidden="true">{icon}</div>
            <p>{label}</p>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <section className="panel">
        <div className="line">
          <h2>오늘 근무 일정</h2>
          <Link to="/schedule" className="secondary">근무표 보기</Link>
        </div>
        <p className="empty">오늘 등록된 근무가 없어</p>
      </section>
    </>
  )
}
