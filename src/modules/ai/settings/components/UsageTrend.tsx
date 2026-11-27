import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/Button'
import { IconInfo } from '@/components/icons/Icons'
import { Popover } from '@/components/ui/Popover'
import { usageDaily, usageTotals, type UsageMetric, type UsageRecord, type MyDailyUsage } from '../services/usageService'
export const compactUsage=(value:number)=>value>=1e6?(value/1e6).toFixed(1)+'M':value>=1000?(value/1000).toFixed(1)+'K':Math.round(value).toLocaleString()
export const usageMoney=(value:number)=>'MYR '+value.toLocaleString('en-MY',{minimumFractionDigits:2,maximumFractionDigits:2})
export const usageDate=(value:string)=>new Date(value+'T00:00:00Z').toLocaleDateString(undefined,{month:'short',day:'numeric',timeZone:'UTC'})
type Props = {
  metric: UsageMetric
  onMetric: (metric: UsageMetric) => void
  status?: string
  failed?: boolean
  compareControl?: ReactNode
} & ({ records: UsageRecord[]; daily?: never; start?: never; end?: never }
  | { records?: never; daily: MyDailyUsage[]; start: string; end: string })

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: 6,
})

export function UsageTrend({ records, daily, start, end, metric, onMetric, status, failed, compareControl }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(500)
  const [height, setHeight] = useState(175)
  const [active, setActive] = useState<number | null>(null)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const resize = () => {
      setWidth(Math.max(160, node.clientWidth))
      setHeight(Math.max(96, node.clientHeight))
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useEffect(() => setActive(null), [records, daily, metric, start, end])

  const totals = records ? usageTotals(records) : null
  const points = daily ? daily.map(day => ({
    date: day.date, requests: day.requestCount,
    input: day.inputTokens, output: day.outputTokens, cost: day.knownCostUsd,
  })) : usageDaily(records ?? [])
  const series = metric === 'tokens' ? ['input', 'output'] as const : [metric]
  const left = daily ? 76 : 55
  const right = 12, top = 25, bottom = 28
  const values = points.flatMap(point => series.map(key => point[key]).filter(value => value != null))
  const peak = Math.max(daily && metric === 'cost' ? 0.000001 : 1, ...values)
  const halfPeak = peak / 2
  const magnitude = 10 ** Math.floor(Math.log10(halfPeak))
  const step = [1, 2, 2.5, 5, 10].find(value => value * magnitude >= halfPeak) ?? 10
  const tickStep = metric === 'cost' ? Math.max(0.000001, step * magnitude) : Math.ceil(step * magnitude)
  const max = daily ? 2 * tickStep : peak * 1.12
  const dates = points.map(point => Date.parse(point.date))
  const firstDate = start ? Date.parse(start) : dates[0]
  const lastDate = end ? Date.parse(end) : dates[dates.length - 1]
  const span = lastDate - firstDate
  const dateX = (date: number) => left + (span ? (date - firstDate) / span : 0.5) * (width - left - right)
  const x = (i: number) => dateX(dates[i])
  const y = (value: number) => height - bottom - value / max * (height - top - bottom)
  const ticks = width < 360 ? [0, points.length - 1]
    : [0, Math.round((points.length - 1) / 2), points.length - 1]
  const tickDates = start
    ? (width < 360 ? [firstDate, lastDate] : [firstDate, firstDate + Math.floor(span / 172800000) * 86400000, lastDate])
    : ticks.map(i => dates[i])
  const hasAxis = points.length > 0 || !!start
  const singleDay = daily && points.length === 1 ? points[0] : null
  const costLabel = daily ? 'Known cost (USD)' : 'Cost (MYR)'

  function format(value: number | null) {
    if (value == null) return 'Unknown'
    if (metric !== 'cost') return compactUsage(value)
    if (!daily) return usageMoney(value)
    return value > 0 && value < 0.000001 ? '<$0.000001' : usd.format(value)
  }

  const inspected = points[active ?? (singleDay ? 0 : -1)]
  const labels = { input: 'Input', output: 'Output', requests: 'Requests', cost: daily ? 'Known cost' : 'Cost' }
  return <section className="ai-usage-panel">
    <header><h3>Usage Trend</h3><div className="ai-usage-segments ai-usage-trend-metrics" aria-label="Trend metric">
      {(['requests', 'tokens', 'cost'] as const).map(value =>
        <Button key={value} variant="ghost" aria-pressed={metric === value} onClick={() => onMetric(value)}>
          {value[0].toUpperCase() + value.slice(1)}
        </Button>)}
    </div></header>
    {totals && <div className="ai-usage-secondary">
      <span>Tool Calls <strong>{totals.calls.toLocaleString()}</strong></span>
      <span>Input {compactUsage(totals.input)} · Output {compactUsage(totals.output)}</span>
      <small>Mock usage · estimated MYR · not provider billing</small>
    </div>}
    <div className={daily ? 'ai-usage-legend ai-usage-legend--live' : 'ai-usage-legend'}>{series.map((key, index) =>
      <span key={key}><i className={index ? 'is-secondary' : ''} />
        {key === 'input' ? 'Input tokens' : key === 'output' ? 'Output tokens' : key === 'cost' ? costLabel : 'Requests'}
      </span>)}
      {metric === 'cost' && daily?.some(day => day.unknownCostRequestCount > 0) &&
        <Popover variant="info" label="About known costs" trigger={<IconInfo />}>
          <p>Requests with unknown costs are excluded from these subtotals.</p>
        </Popover>}
    </div>
    <div ref={ref} className="ai-usage-chart">
      {hasAxis ? <svg tabIndex={points.length > 0 ? 0 : undefined} role="img" aria-label={`Daily ${metric} trend`}
        viewBox={`0 0 ${width} ${height}`} onPointerLeave={() => setActive(null)}
        onPointerMove={event => {
          if (!points.length) return
          const bounds = event.currentTarget.getBoundingClientRect()
          const position = (event.clientX - bounds.left) / bounds.width * width
          setActive(points.reduce((closest, _, i) =>
            Math.abs(x(i) - position) < Math.abs(x(closest) - position) ? i : closest, 0))
        }}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          setActive(index => Math.max(0, Math.min(points.length - 1,
            (index ?? 0) + (event.key === 'ArrowRight' ? 1 : -1))))
        }}>
        {!daily && <text x={left} y={12}>{metric === 'cost' ? costLabel : metric === 'tokens' ? 'Tokens' : 'Requests'}</text>}
        {[0, max / 2, max].map(value => <g key={value}>
          <line x1={left} x2={width - right} y1={y(value)} y2={y(value)} stroke="var(--color-border)" />
          <text x={left - 8} y={y(value) + 4} textAnchor="end">{format(value)}</text>
        </g>)}
        {series.map((key, index) => {
          const color = index ? 'var(--color-info, #3b82f6)' : 'var(--color-brand)'
          const path = points.map((point, i) => {
            const value = point[key]
            if (value == null) return ''
            const command = i > 0 && points[i - 1][key] != null ? 'L' : 'M'
            return `${command}${x(i)},${y(value)}`
          }).join(' ')
          return <g key={key}>
            <path d={path} fill="none" stroke={color} strokeWidth="2" />
            {points.map((point, i) => {
              const value = point[key]
              const isolated = points[i - 1]?.[key] == null && points[i + 1]?.[key] == null
              return value != null && (isolated || points.length <= 14 || active === i)
                ? <circle key={point.date} cx={x(i)} cy={y(value)} r="3" fill={color} onPointerEnter={() => setActive(i)}>
                  <title>{usageDate(point.date)} · {key}: {format(value)}</title>
                </circle> : null
            })}
          </g>
        })}
        {[...new Set(tickDates)].map(date => <text key={date} x={dateX(date)} y={height - 5}
          textAnchor={!span ? 'middle' : date === firstDate ? 'start' : date === lastDate ? 'end' : 'middle'}>
          {usageDate(new Date(date).toISOString().slice(0, 10))}
        </text>)}
      </svg> : <p>No usage in this period.</p>}
    </div>
    {hasAxis && <div className={daily ? 'ai-usage-trend-footer' : undefined}>
      <p className="ai-usage-chart-caption" role={failed ? 'alert' : status ? 'status' : undefined}>
      {status ?? (points.length === 0 ? 'No usage in this period.' : inspected
        ? `${usageDate(inspected.date)} · ${series.map(key => `${labels[key]}: ${format(inspected[key])}`).join(' · ')}`
        : 'Hover over the chart or use arrow keys to inspect daily totals')}
      </p>
      {compareControl}
    </div>}
  </section>
}
