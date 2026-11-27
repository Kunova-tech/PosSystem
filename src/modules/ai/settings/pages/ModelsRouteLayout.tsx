import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { CompanyModelsPage } from './CompanyModelsPage'

const MODELS_PATH = '/ai/ai/ai-settings/models'

export function ModelsRouteLayout() {
  const { pathname } = useLocation()
  const showingModels =
    pathname.replace(/\/$/, '') === MODELS_PATH

  // Directly opening Pricing does not load the Models page.
  const [visitedModels, setVisitedModels] = useState(showingModels)

  useEffect(() => {
    if (showingModels) setVisitedModels(true)
  }, [showingModels])

  return (
    <>
      {(visitedModels || showingModels) && (
        <div
          hidden={!showingModels}
          style={{ display: showingModels ? 'contents' : 'none' }}
        >
          <CompanyModelsPage />
        </div>
      )}

      <Outlet />
    </>
  )
}