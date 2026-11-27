export function auxiliaryCompanyQuery(companyId: string): URLSearchParams {
  const normalized = companyId.trim()

  if (!/^[A-Za-z0-9_-]{1,64}$/.test(normalized)) {
    throw new Error('A valid Company ID is required.')
  }

  return new URLSearchParams({ companyId: normalized })
}