import { ArrowRight, TrendingUp } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { money } from '../operations'

const daily = [
  { label: '15일', amount: 123000 }, { label: '16일', amount: 138000 },
  { label: '17일', amount: 142000 }, { label: '18일', amount: 132000 },
  { label: '19일', amount: 157000 }, { label: '20일', amount: 150000 },
  { label: '21일', amount: 174000 },
]
const monthly = [
  { label: '6월', amount: 3850000 }, { label: '7월', amount: 4190000 },
  { label: '8월', amount: 4510000 }, { label: '9월', amount: 4250000 },
  { label: '10월', amount: 4620000 }, { label: '11월', amount: 5060000 },
]

function SalesTrend({ data, title }: { data: typeof daily; title: string }) {
  return (
    <>
      <div className="sales-chart">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={data} accessibilityLayer aria-label={title}>
            <CartesianGrid vertical={false} stroke="#e6ebe7" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} />
            <YAxis width={55} tickLine={false} axisLine={false} tickFormatter={value => value / 10000 + '만'} />
            <Tooltip formatter={value => [money(Number(value)), '순매출']} />
            <Bar name="순매출" dataKey="amount" fill="#164b3a" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="sales-chart-data">
        <summary>금액 보기</summary>
        <dl className="sales-costs">
          {data.map(({ label, amount }) => <div key={label}><dt>{label}</dt><dd>{money(amount)}</dd></div>)}
        </dl>
      </details>
    </>
  )
}

export function HomeSalesTrend() {
  const latest = daily.at(-1)!.amount
  const previous = daily.at(-2)!.amount
  const change = ((latest - previous) / previous * 100).toFixed(1)
  return (
    <section className="panel">
      <div className="line">
        <h3>오늘 순매출</h3>
        <Link className="sales-icon-label" to="/sales?view=trend">매출 추이 <ArrowRight size={16} aria-hidden="true" /></Link>
      </div>
      <p className="muted">샘플 데이터 · 예시 영업일 11월 21일</p>
      <strong className="home-sales-total">{money(latest)}</strong>
      <p className="sales-icon-label home-sales-change"><TrendingUp size={16} aria-hidden="true" />전일 대비 +{change}% · 두 영업일 마감 기준</p>
      <h3>최근 7일 순매출</h3>
      <SalesTrend data={daily} title="최근 7일 순매출" />
    </section>
  )
}

export function MonthlySalesTrend() {
  return (
    <section className="panel">
      <h3>최근 6개월 순매출</h3>
      <p className="muted">샘플 데이터 · 마감 월 기준</p>
      <SalesTrend data={monthly} title="최근 6개월 순매출" />
    </section>
  )
}
