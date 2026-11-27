import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { apiRequest } from '@/services/httpClient'

type TickMember = { membershipId: string; name: string; enabled: boolean }
type Props = { entityId: string; id: string; kind: 'department' | 'position'; active: boolean; onSaved: () => Promise<void> }

export function OrganizationTicks({ entityId, id, kind, active, onSaved }: Props) {
  const { t } = useTranslation()
  const [members, setMembers] = useState<TickMember[] | null>(null)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const [saved, setSaved] = useState(false)
  const base = `/api/identity/entities/${encodeURIComponent(entityId)}`
  const departmentPath = `${base}/departments/${encodeURIComponent(id)}/special-tick`
  useEffect(() => {
    const controller = new AbortController()
    setMembers(null); setError(false); setSaved(false)
    const options = { auth: true, cache: 'no-store' as const, signal: controller.signal }
    const result = kind === 'department'
      ? apiRequest<{ enabled: boolean }>(departmentPath, options).then(state => [{ membershipId: id, name: t('org.departmentTick'), enabled: state.enabled }])
      : apiRequest<TickMember[]>(`${base}/positions/${encodeURIComponent(id)}/executive-ticks`, options)
    void result.then(rows => { if (!controller.signal.aborted) setMembers(rows) })
      .catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [entityId, id, kind, retry, t])

  async function toggle(member: TickMember) {
    setBusy(member.membershipId); setError(false); setSaved(false)
    try {
      await apiRequest<void>(kind === 'department' ? departmentPath
        : `${base}/memberships/${encodeURIComponent(member.membershipId)}/executive-tick`, {
        auth: true, method: 'PUT', body: { enabled: !member.enabled },
      })
      setMembers(rows => rows?.map(row => row.membershipId === member.membershipId ? { ...row, enabled: !member.enabled } : row) ?? null)
      setSaved(true)
      await onSaved()
    } catch { setError(true) }
    finally { setBusy(null) }
  }

  return <section className="org-chart-inspector-section org-ticks">
    <h4>{t('org.accessManagement')}</h4>
    <p className="org-chart-inspector-note">{t(kind === 'department' ? 'org.departmentTickHint' : 'org.executiveTickHint')}</p>
    {!members && !error ? <p role="status">{t('org.tickLoading')}</p> : null}
    {members?.length === 0 ? <p className="org-chart-inspector-note">{t('org.tickNoMembers')}</p> : null}
    {members?.map(member => <label className="org-tick-row" key={member.membershipId}>
      <span>{member.name}</span>
      <input type="checkbox" role="switch" checked={member.enabled} disabled={Boolean(busy) || (!active && !member.enabled)} onChange={() => void toggle(member)} />
    </label>)}
    {error ? <div role="alert"><span>{t('org.tickError')}</span> <Button variant="ghost" disabled={Boolean(busy)} onClick={() => setRetry(value => value + 1)}>{t('org.tickRetry')}</Button></div> : null}
    {saved ? <p role="status" className="org-chart-inspector-note">{t('org.tickSaved')}</p> : null}
  </section>
}
