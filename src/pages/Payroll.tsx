export function Payroll() {
  return (
    <>
      <h2>급여 관리</h2>
      <p className="muted">선택한 달의 등록 근무시간 기준 기본 예상 급여</p>
      <div className="summary">
        <div className="muted">이번 달 예상 인건비 합계</div>
        <strong>0원</strong>
      </div>
      <p className="empty">등록된 직원이 없어</p>
      <section className="panel"><h3>내보내기 · 백업</h3><p className="muted">CSV 내보내기와 JSON 백업은 준비 중입니다.</p></section>
    </>
  )
}
