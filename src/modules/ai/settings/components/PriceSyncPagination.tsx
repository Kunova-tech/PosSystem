import { Button } from '@/components/ui/Button'
import { PriceSyncSelect } from './PriceSyncSelect'

export function PriceSyncPagination({ page, pageSize, total, label, onPageChange, onPageSizeChange }: {
  page: number
  pageSize: number
  total: number
  label: string
  onPageChange: (page: number) => void
  onPageSizeChange: (size: number) => void
}) {
  const count = Math.max(1, Math.ceil(total / pageSize))
  return <nav className="ai-price-batch-pagination" aria-label={label}>
    <div className="ai-price-sync-page-size">
      <span>Rows per page</span>
      <PriceSyncSelect hideLabel label="Rows per page" value={String(pageSize)}
        options={[10, 25, 50, 100].map(size => ({ value: String(size), label: String(size) }))}
        onChange={value => onPageSizeChange(Number(value))} />
      <span>{total ? page * pageSize + 1 : 0}–{Math.min((page + 1) * pageSize, total)} of {total}</span>
    </div>
    <div>
      <Button variant="secondary" disabled={page === 0} onClick={() => onPageChange(page - 1)}>Previous</Button>
      <span>{page + 1} / {count}</span>
      <Button variant="secondary" disabled={page + 1 >= count} onClick={() => onPageChange(page + 1)}>Next</Button>
    </div>
  </nav>
}
