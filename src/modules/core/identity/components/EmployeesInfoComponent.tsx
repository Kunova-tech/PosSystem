import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import { FormField } from '@/components/ui/FormField'
import { TextField } from '@/components/ui/TextField'
import { SelectField } from '@/components/ui/SelectField'
import { Button } from '@/components/ui/Button'

type DepartmentOption = { id: string; name: string; positions: { id: string; name: string; levelRank?: number | null }[] }

type Props = {
  idPrefix: string
  email: string
  fullName: string
  phone: string
  departmentId: string
  positionId: string
  departments: DepartmentOption[]
  hidePlacement?: boolean
  requiredPlacement?: boolean
  emailError?: string
  emailDisabled?: boolean
  nameError?: string
  departmentError?: string
  positionError?: string
  disabled?: boolean
  departmentDisabled?: boolean
  positionDisabled?: boolean
  phoneDisplay?: string
  departmentHint?: string
  positionHint?: string
  departmentTitle?: string
  positionTitle?: string
  children?: ReactNode
  departmentInactive?: boolean
  positionInactive?: boolean
  companies?: { id: string; name: string }[]
  selectedCompanyIds?: string[]
  companySelectionMode?: 'invite' | 'profile'
  companyHintKey?: string
  companyTitleKey?: string
  phoneDisabled?: boolean
  companyError?: string
  companyDisabled?: boolean
  canInviteValue?: boolean
  showCanInvite?: boolean
  onToggleCompany?: (id: string) => void
  onCanInviteChange?: (value: boolean) => void
  onEmailChange: (value: string) => void
  onNameChange: (value: string) => void
  onPhoneChange: (value: string) => void
  onDepartmentChange: (value: string) => void
  onPositionChange: (value: string) => void
}

export function EmployeesInfoComponent(props: Props) {
  const { t } = useTranslation()
  const {
    idPrefix, email, fullName, phone, departmentId, positionId, departments, hidePlacement = false, requiredPlacement = false,
    emailError, nameError, departmentError, positionError, disabled = false, emailDisabled = disabled,
    departmentDisabled = disabled, positionDisabled = disabled, phoneDisplay,
    departmentHint, positionHint, departmentInactive, positionInactive,
    departmentTitle, positionTitle, phoneDisabled = disabled,
    children,
    companies, selectedCompanyIds = [], companySelectionMode = 'invite', companyHintKey, companyTitleKey, companyError, companyDisabled = disabled,
    canInviteValue = false, showCanInvite = false, onToggleCompany, onCanInviteChange,
    onEmailChange, onNameChange, onPhoneChange, onDepartmentChange, onPositionChange,
  } = props
  const department = departments.find(item => item.id === departmentId)
  const inactive = (isInactive?: boolean) => isInactive ? <span className="identity-profile-inactive">{t('users.statusInactive')}</span> : null

  return <>
  <section className="identity-panel">
    <h3>{t('users.basicInformation')}</h3>
    <div className={`identity-invite-fields${hidePlacement ? ' identity-invite-fields--basic' : ''}`}>
      <FormField label={t('users.workEmail')} htmlFor={`${idPrefix}-email`} error={emailError}>
        <TextField id={`${idPrefix}-email`} type="email" required value={email} hasError={Boolean(emailError)} aria-invalid={Boolean(emailError)} aria-describedby={emailError ? `${idPrefix}-email-error` : undefined} onChange={event => onEmailChange(event.target.value)} autoComplete="email" disabled={emailDisabled} />
      </FormField>
      <FormField label={t('users.fieldFullName')} htmlFor={`${idPrefix}-name`} error={nameError}>
        <TextField id={`${idPrefix}-name`} required value={fullName} hasError={Boolean(nameError)} aria-invalid={Boolean(nameError)} aria-describedby={nameError ? `${idPrefix}-name-error` : undefined} onChange={event => onNameChange(event.target.value)} autoComplete="name" disabled={disabled} />
      </FormField>
      <FormField label={t('users.optionalPhone')} htmlFor={`${idPrefix}-phone`}>
        <TextField id={`${idPrefix}-phone`} type="tel" value={phoneDisplay ?? phone} onChange={event => onPhoneChange(event.target.value)} autoComplete="tel" disabled={phoneDisabled} />
      </FormField>
      {!hidePlacement && <><FormField label={<>{t(requiredPlacement ? 'users.placementDepartment' : 'users.optionalDepartment')}{inactive(departmentInactive)}</>} htmlFor={`${idPrefix}-department`} error={departmentError} hint={departmentHint}>
        <SelectField id={`${idPrefix}-department`} title={departmentTitle} aria-invalid={Boolean(departmentError)} aria-describedby={departmentError ? `${idPrefix}-department-error` : undefined} label={t('users.department')} value={departmentId} options={[{ value: '', label: t('users.selectDepartment'), disabled: requiredPlacement }, ...departments.map(item => ({ value: item.id, label: item.name }))]} onChange={onDepartmentChange} disabled={departmentDisabled} />
      </FormField>
      <FormField label={<>{requiredPlacement ? `${t('users.colPosition')} *` : t('users.optionalPosition')}{inactive(positionInactive)}</>} htmlFor={`${idPrefix}-position`} error={positionError} hint={positionHint || (requiredPlacement && department && !department.positions.length ? t('users.noEligiblePositions') : undefined)}>
        <SelectField id={`${idPrefix}-position`} title={positionTitle} aria-required={requiredPlacement} aria-invalid={Boolean(positionError)} aria-describedby={positionError ? `${idPrefix}-position-error` : undefined} label={t('users.colPosition')} value={positionId} options={[{ value: '', label: t('users.selectPosition'), disabled: requiredPlacement }, ...(department?.positions.map(item => ({ value: item.id, label: item.levelRank != null ? `${item.name} · L${item.levelRank}` : item.name, disabled: requiredPlacement && item.levelRank == null })) ?? [])]} onChange={onPositionChange} disabled={positionDisabled || !department} />
      </FormField></>}
    </div>
    {children}
  </section>
    {companies ? <section className={`identity-panel${companySelectionMode === 'profile' ? ' user-access-companies' : ''}`}>
      {companySelectionMode === 'profile' ? <div className="user-access-heading"><h3>{t('users.companySelection')}</h3><span>{t('users.editCompanyCount', { count: selectedCompanyIds.length })}</span></div> : <h3>{t(companyTitleKey ?? 'users.companySelection')}</h3>}
      <p className="identity-directory-muted">{t(companyHintKey ?? (companySelectionMode === 'invite' ? 'users.companySelectionHint' : 'users.viewCompanySelectionHint'))}</p>
      <div className="identity-company-buttons">{companies.map(company => {
        const selected = selectedCompanyIds.includes(company.id)
        return <Button id={companySelectionMode === 'invite' && company.id === companies[0]?.id ? 'user-company' : undefined} key={company.id} disabled={companyDisabled} variant={selected ? 'primary' : 'secondary'} aria-pressed={selected} onClick={() => onToggleCompany?.(company.id)}>{company.name}</Button>
      })}</div>
      {companyError ? <p id="user-company-error" className="ui-form-field__error" role="alert">{companyError}</p> : null}
      {showCanInvite ? <label className="identity-invite-switch"><input type="checkbox" role="switch" checked={canInviteValue} disabled={companyDisabled} onChange={event => onCanInviteChange?.(event.target.checked)} />{t('users.canInvite')}</label> : null}
    </section> : null}
  </>
}
