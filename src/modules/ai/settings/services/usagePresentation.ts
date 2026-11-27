import type { UsageGroup, UsageRow } from './usageService'

// Display only: keep exact token totals in APIs, exports and accessible labels.
export function usageTokenLabel(value:number|null|undefined) {
  if(value==null)return '—'
  return value<10000?value.toLocaleString('en-US'):new Intl.NumberFormat('en-US',{
    notation:'compact',maximumFractionDigits:value>=1e6?2:1,
  }).format(value)
}

export function usageWindow(days:number,end:string) {
  return {start:new Date(Date.parse(end)-(days-1)*86400000).toISOString().slice(0,10),end}
}

export function usageComparison(current:number,previous:number,days:number) {
  if(previous===0)return current===0?'No usage in either period':'No previous usage to compare'
  const change=(current-previous)/previous*100
  return `${change>0?'+':''}${change.toFixed(1)}% vs previous ${days} days`
}

export function usageExportCsv(rows:UsageRow[],group:UsageGroup,companyName:string,range:{start:string;end:string}) {
  const heading=group==='mcp'?'MCP':group[0].toUpperCase()+group.slice(1)
  const values:unknown[][]=[['Company','From (inclusive)','To (inclusive)','Source',heading,'Requests','Input tokens','Output tokens','Estimated cost (MYR)','Errors','Error rate (%)'],
    ...rows.map(row=>[companyName,range.start,range.end,'Mock estimate',row.name,row.requests,row.input,row.output,row.cost.toFixed(2),row.errors,row.requests?(row.errors/row.requests*100).toFixed(2):''])]
  return encodeUsageCsv(values)
}

export function encodeUsageCsv(values: unknown[][]) {
  return values.map(row=>row.map(value=>{
    const text=String(value ?? '')
    // Names are editable: prevent spreadsheet formula execution on export.
    return '"'+(/^(?:\s*[=+@-]|[\t\r\n])/.test(text)?"'"+text:text).replace(/"/g,'""')+'"'
  }).join(',')).join('\r\n')
}
