import { useEffect, useRef, useState } from 'react'
import { usageTableLayout } from '../services/usageTableLayout'

// Usage has a compact density range, independent of directory row stretching.
export function useUsagePagination<T>(items: T[], loading: boolean, filterKey: string, serverTotal?: number) {
  const tableRef=useRef<HTMLDivElement>(null)
  const [pageSize,setPageSize]=useState(0),[autoPageSize,setAutoPageSize]=useState(1)
  const total=serverTotal??items.length
  const effectivePageSize=serverTotal===undefined?(pageSize||autoPageSize):Math.min(200,pageSize||autoPageSize)
  const pageKey=JSON.stringify([filterKey,pageSize,effectivePageSize])
  const [location,setLocation]=useState({key:pageKey,page:1})
  const pageCount=Math.max(1,Math.ceil(total/effectivePageSize))
  // Reset synchronously so a filter/Auto change never fetches the previous page.
  const currentPage=location.key===pageKey?Math.min(location.page,pageCount):1
  const setPage=(page:number)=>setLocation({key:pageKey,page})
  useEffect(()=>{if(tableRef.current)tableRef.current.scrollTop=0},[filterKey,pageSize,effectivePageSize,currentPage])
  useEffect(()=>{
    const container=tableRef.current,table=container?.querySelector('table')
    if(loading||!container||!table||!items.length)return
    let frame=0
    const measure=()=>{
      const rows=Array.from(table.querySelectorAll<HTMLTableRowElement>('tbody tr'))
      rows.forEach(row=>row.style.removeProperty('height'))
      if(pageSize||!rows.length)return
      const rootSize=parseFloat(getComputedStyle(document.documentElement).fontSize)||16
      let minimum=2.375*rootSize
      // Preserve actual multi-line content, including duplicate tool identifiers.
      rows.forEach(row=>{
        minimum=Math.max(minimum,row.getBoundingClientRect?.().height??0)
        Array.from(row.cells).forEach(cell=>{
        const style=getComputedStyle(cell)
        // Inline siblings occupy the same line; adding their heights undercounts
        // capacity. Measure their combined vertical extent instead.
        const bounds=Array.from(cell.children).map(child=>child.getBoundingClientRect()).filter(rect=>rect.height>0)
        const content=bounds.length?Math.max(...bounds.map(rect=>rect.bottom))-Math.min(...bounds.map(rect=>rect.top)):(parseFloat(style.lineHeight)||parseFloat(style.fontSize)*1.5)
        minimum=Math.max(minimum,content+parseFloat(style.paddingTop)+parseFloat(style.paddingBottom)+1)
      })})
      const available=container.clientHeight-(table.querySelector('thead')?.getBoundingClientRect().height??0)
      if(available<=0)return
      const capacity=usageTableLayout(available,2.375*rootSize,minimum).capacity
      const nextCapacity=serverTotal===undefined?capacity:Math.min(200,capacity)
      setAutoPageSize(previous=>previous===nextCapacity?previous:nextCapacity)
      // Only the request table opts into sharing a small remainder on a full
      // page. Sparse results keep their natural height; other tables are unchanged.
      const packRemainder=getComputedStyle(container).getPropertyValue('--usage-pack-remainder').trim()==='1'
      const remainderHeight=(available-1)/nextCapacity
      const rowHeight=packRemainder&&rows.length===nextCapacity&&capacity===nextCapacity
        &&remainderHeight>=minimum&&remainderHeight<=minimum+8
        ?Math.floor(remainderHeight*100)/100:2.375*rootSize
      rows.forEach(row=>{row.style.height=rowHeight+'px'})
    }
    const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(measure)}
    const observer=new ResizeObserver(schedule)
    observer.observe(container);observer.observe(table);schedule()
    return()=>{observer.disconnect();cancelAnimationFrame(frame);table.querySelectorAll<HTMLTableRowElement>('tbody tr').forEach(row=>row.style.removeProperty('height'))}
  },[loading,items.length,pageSize,currentPage,effectivePageSize,filterKey,total,serverTotal])
  return {tableRef,rows:serverTotal===undefined?items.slice((currentPage-1)*effectivePageSize,currentPage*effectivePageSize):items,pagination:{total,pageSize,autoPageSize,effectivePageSize,currentPage,pageCount,onPageSizeChange:setPageSize,onPageChange:setPage}}
}
