import { TablePanel } from '@/components/ui/TablePanel'
import './ItemClassSkeleton.css'

function DetailPlaceholder() {
  return <div className="pos-class-loading__detail" aria-hidden="true">
    <div className="pos-class-loading__heading"><span /><span /></div>
    <span className="pos-class-loading__bar" />
    <div className="pos-class-loading__heading"><span /><span /></div>
    {[0, 1, 2].map(index => <div key={index} className="pos-class-loading__option">
      <span /><span /><span />
    </div>)}
  </div>
}

export function ItemClassSkeleton({ label, page = false }: { label: string; page?: boolean }) {
  if (!page) return <div className="pos-class-loading" role="status" aria-label={label}>
    <DetailPlaceholder />
  </div>

  return <main className="pos-categories pos-classes">
    <TablePanel className="pos-categories__panel pos-class-loading" role="status" aria-label={label}>
      <div className="pos-class-loading__toolbar" aria-hidden="true"><span /><span /></div>
      <div className="pos-classes__workspace" aria-hidden="true">
        <div className="pos-class-loading__library">
          {Array.from({ length: 8 }, (_, index) => <div key={index}>
            <span /><span /><span /><span />
          </div>)}
        </div>
        <DetailPlaceholder />
      </div>
      <div className="pos-class-loading__toolbar" aria-hidden="true"><span /><span /></div>
    </TablePanel>
  </main>
}
