export type TableRowMeasurement = { width: number; height: number; capacity?: number }

/** A one-pixel dead band avoids page-size oscillation at fractional row boundaries. */
export function tableRowCapacity(available: number, rowHeight: number, previous?: number): number {
  const next = Math.min(200, Math.max(1, Math.floor(available / rowHeight)))
  if (previous && next > previous && available < (previous + 1) * rowHeight + 1) return previous
  if (previous && next < previous && available >= previous * rowHeight - 1) return previous
  return next
}

/** Observe the scrollport, never the table whose dimensions this function writes. */
export function observeTableRowFitting(
  container: HTMLDivElement,
  measurement: TableRowMeasurement,
  onCapacity: (capacity: number) => void,
): () => void {
  const table = container.querySelector('table')
  if (!table) return () => {}
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let lastWidth = -1
  let lastHeight = -1

  function clearFit() {
    table?.style.removeProperty('height')
    table?.querySelector<HTMLElement>('thead')?.style.removeProperty('height')
    table?.querySelectorAll<HTMLTableRowElement>('tbody tr').forEach(row => row.style.removeProperty('height'))
  }

  function measure() {
    if (stopped || !table) return
    const width = container.clientWidth
    const height = container.clientHeight
    if (width <= 0 || height <= 0) return
    // Duplicate notifications and subpixel layout noise must not reset fitted rows.
    if (width === lastWidth && Math.abs(height - lastHeight) <= 1) return
    const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>('tbody tr'))
    if (!rows.length) return
    clearFit()
    const header = table.querySelector<HTMLElement>('thead')
    const headerHeight = header?.getBoundingClientRect().height ?? 0
    const available = height - headerHeight
    if (available <= 0) return
    const natural = Math.max(1, ...rows.map(row => row.getBoundingClientRect().height))
    if (measurement.width !== width) {
      measurement.width = width
      measurement.height = natural
      measurement.capacity = undefined
    } else {
      // Short last pages must not increase capacity and reset navigation to page one.
      measurement.height = Math.max(measurement.height, natural)
    }
    const capacity = tableRowCapacity(available, measurement.height, measurement.capacity)
    lastWidth = width
    lastHeight = height
    if (rows.length <= capacity) {
      // Round down to a layout pixel to avoid generating a scrollbar from rounding up.
      const rowHeight = Math.floor(available / capacity * 64) / 64
      if (header) header.style.height = `${headerHeight}px`
      rows.forEach(row => { row.style.height = `${rowHeight}px` })
      table.style.height = `${headerHeight + rowHeight * rows.length}px`
    }
    if (measurement.capacity !== capacity) {
      measurement.capacity = capacity
      onCapacity(capacity)
    }
  }

  function schedule() {
    if (stopped) return
    if (container.clientWidth === lastWidth && Math.abs(container.clientHeight - lastHeight) <= 1) return
    clearTimeout(timer)
    // Mobile browser toolbars animate the viewport. Fit once after the resize settles.
    timer = setTimeout(measure, 120)
  }

  const observer = new ResizeObserver(schedule)
  observer.observe(container)
  measure()
  return () => {
    stopped = true
    observer.disconnect()
    clearTimeout(timer)
    clearFit()
  }
}
