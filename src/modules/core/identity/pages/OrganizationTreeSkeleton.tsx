function SkeletonCard({ left, top, type }: { left:number; top:number; type?:'department'|'position'|'executive' }) {
  return <div className={(type ? 'org-chart-card' : 'org-chart-scope')+' organization-skeleton-card'} data-node-type={type} style={{left,top}}>
    <span className="organization-skeleton-type" />
    <span className="organization-skeleton-name" />
    <span className="organization-skeleton-meta" />
  </div>
}

/** Same card dimensions and spacing as the compact chart; no mock data. */
export function OrganizationTreeSkeleton() {
  return <div className="organization-tree-skeleton" aria-hidden="true">
    <svg className="org-chart-lines" width="680" height="512" aria-hidden="true">
      <path d="M 340 84 V 104 M 340 188 V 198 H 116 V 208 M 340 198 V 208 M 340 198 H 564 V 208" />
      {[16,240,464].map(left=><path key={left} d={`M ${left+100} 292 V 302 H ${left-12} V 458 M ${left-12} 354 H ${left} M ${left-12} 458 H ${left}`} />)}
    </svg>
    <SkeletonCard left={240} top={0} />
    <SkeletonCard left={240} top={104} type="executive" />
    {[16,240,464].map(left=><div key={left}>
      <SkeletonCard left={left} top={208} type="department" />
      <SkeletonCard left={left} top={312} type="position" />
      <SkeletonCard left={left} top={416} type="position" />
    </div>)}
  </div>
}
