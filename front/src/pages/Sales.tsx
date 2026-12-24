import { isDemo } from '../operations'
import { MonthlySalesTrend } from './SalesTrend'
import { BadgeDollarSign, CalendarDays, ChevronRight, CircleAlert, Plug, RotateCcw, Wallet } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Link, useSearchParams } from 'react-router-dom'

const views = [
  { id: 'overview', label: '매출 요약' },
  { id: 'trend', label: '월별 추이' },
  { id: 'tables', label: '테이블 매출' },
  { id: 'pos', label: 'POS 연동' },
] as const

const tables = [
  { name: '1번 테이블', posId: 'T01', orders: 2, paid: 46000, refunded: 0 },
  { name: '2번 테이블', posId: 'T02', orders: 3, paid: 72000, refunded: 6000 },
  { name: '7번 테이블', posId: 'T07', orders: 2, paid: 54000, refunded: 0 },
]
const unmapped = { orders: 1, paid: 8000, refunded: 0 }
const cost = { labor: 48000, ingredients: 32000, fees: 3600, overhead: 25000 }
const krw = (value: number) => value.toLocaleString('ko-KR') + '원'

const hourlyNetSales = [
  { hour: '12시', amount: 8000 },
  { hour: '13시', amount: 12000 },
  { hour: '14시', amount: 22000 },
  { hour: '15시', amount: 14000 },
  { hour: '16시', amount: 17000 },
  { hour: '17시', amount: 21000 },
  { hour: '18시', amount: 23000 },
  { hour: '19시', amount: 32000 },
  { hour: '20시', amount: 25000 },
]

function HourlySalesChart() {
  return (
    <section className="panel">
      <h3 id="hourly-sales-title" className="sales-icon-label">
        시간대별 순매출
      </h3>
      <div className="sales-chart">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart accessibilityLayer aria-labelledby="hourly-sales-title" data={hourlyNetSales}>
            <CartesianGrid vertical={false} stroke="#e6ebe7" />
            <XAxis dataKey="hour" tickLine={false} axisLine={false} minTickGap={12} />
            <YAxis width={42} tickLine={false} axisLine={false} tickFormatter={value => value / 10000 + '만'} />
            <Tooltip formatter={value => [krw(Number(value)), '순매출']} />
            <Bar dataKey="amount" name="순매출" fill="#164b3a" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="sales-chart-data">
        <summary>시간대별 금액 보기</summary>
        <dl className="sales-costs">
          {hourlyNetSales.map(({ hour, amount }) => <div key={hour}><dt>{hour}</dt><dd>{krw(amount)}</dd></div>)}
        </dl>
      </details>
    </section>
  )
}

export function Sales() {
  const [params] = useSearchParams()
  if (!isDemo) return <>
    <div className="line management-heading"><h2>매출 관리</h2></div>
    <section className="panel">
      <div className="line"><h3>매출 내역</h3><span className="sales-status sales-icon-label"><Plug size={15} />POS 미연결</span></div>
      <p className="empty">아직 POS가 연결되지 않아 매출을 표시할 수 없습니다. 근무와 급여 관리는 계속 사용할 수 있습니다.</p>
    </section>
  </>
  const view = views.find(({ id }) => id === params.get('view'))?.id ?? 'overview'
  const rows = [...tables, unmapped]
  const paid = rows.reduce((sum, row) => sum + row.paid, 0)
  const refunded = rows.reduce((sum, row) => sum + row.refunded, 0)
  const sales = paid - refunded
  const totalCost = Object.values(cost).reduce((sum, value) => sum + value, 0)
  const tableSummary = (
    <section className="panel">
      <h3>테이블별 순매출</h3>
      <div className="sales-table-wrapper">
        <table className="sales-table">
          <thead><tr><th scope="col">테이블</th><th scope="col">주문</th><th scope="col">환불</th><th scope="col">순매출</th></tr></thead>
          <tbody>
            {[...tables, { ...unmapped, name: '미매핑' }].map(row => (
              <tr key={row.name}>
                <th scope="row">{row.name}</th><td>{row.orders}건</td>
                <td>{krw(row.refunded)}</td><td>{krw(row.paid - row.refunded)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><th scope="row">합계</th><td>{rows.reduce((sum, row) => sum + row.orders, 0)}건</td>
            <td>{krw(refunded)}</td><td>{krw(sales)}</td></tr></tfoot>
        </table>
      </div>
    </section>
  )

  return (
    <>
      <div className="sales-heading">
        <div>
          <h2>매출 관리</h2>
          <p className="muted">샘플 데이터</p>
        </div>
        <div className="sales-heading-meta">
          <span className="sales-date"><CalendarDays size={16} aria-hidden="true" />11월 21일</span>
          <Link className="sales-status sales-icon-label" to="/sales?view=pos">
            <Plug size={15} aria-hidden="true" />POS 미연결
          </Link>
        </div>
      </div>
      <nav className="sales-nav" aria-label="매출 메뉴">
        {views.map(({ id, label }) => (
          <Link key={id} to={id === 'overview' ? '/sales' : '/sales?view=' + id}
            aria-current={view === id ? 'page' : undefined}>{label}</Link>
        ))}
      </nav>

      {view === 'overview' && (
        <>
          <dl className="sales-stats">
            {[
              { label: '순매출', value: sales, Icon: Wallet },
              { label: '취소·환불', value: refunded, Icon: RotateCcw },
              { label: '예상 운영 손익', value: sales - totalCost, Icon: BadgeDollarSign },
            ].map(({ label, value, Icon }) => (
              <div className="stat" key={label}>
                <dt>{label}</dt><dd>{krw(value)}</dd><Icon className="sales-stat-icon" size={25} aria-hidden="true" />
              </div>
            ))}
          </dl>
          <div className="sales-insights">
            <HourlySalesChart />
            <section className="panel sales-alert">
              <h3>확인 필요</h3>
              <Link className="sales-alert-link" to="/sales?view=pos">
                <CircleAlert size={19} aria-hidden="true" />
                <span>테이블 미매핑 {unmapped.orders}건</span>
                <ChevronRight size={17} aria-hidden="true" />
              </Link>
            </section>
          </div>
          {tableSummary}
          <section className="panel">
            <h3>예상 비용</h3><p className="muted">총 결제 {krw(paid)}</p>
            <dl className="sales-costs">
              <div><dt><Link to="/pay">예상 인건비</Link></dt><dd>{krw(cost.labor)}</dd></div>
              <div><dt>식음료 원가</dt><dd>{krw(cost.ingredients)}</dd></div>
              <div><dt>결제 수수료</dt><dd>{krw(cost.fees)}</dd></div>
              <div><dt>고정비 배분</dt><dd>{krw(cost.overhead)}</dd></div>
            </dl>
          </section>
        </>
      )}

      {view === 'trend' && <MonthlySalesTrend />}
      {view === 'tables' && tableSummary}

      {view === 'pos' && (
        <>
          <section className="panel line">
            <div><h3>POS 연결 상태</h3><p className="muted">매장 POS 제품 확인 후 연동 예정</p></div>
            <span className="sales-status sales-icon-label"><Plug size={15} aria-hidden="true" />미연결</span>
          </section>
          <section className="panel">
            <h3>테이블 매핑 예시</h3>
            <dl className="sales-costs">
              {tables.map(table => <div key={table.posId}><dt>{table.name}</dt><dd>{table.posId}</dd></div>)}
            </dl>
          </section>
          <section className="panel">
            <h3>확인이 필요한 주문</h3>
            <p className="muted">예시 주문 1048 · {krw(unmapped.paid)} · POS 테이블 ID 없음</p>
          </section>
        </>
      )}
    </>
  )
}
