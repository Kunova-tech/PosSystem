import { useEffect, useRef, useState } from 'react'

/** Ignore late results when a form closes, its category changes, or its company unmounts. */
export function useCodeGeneration() {
  const request = useRef<AbortController | null>(null)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => () => { request.current?.abort() }, [])

  function cancel() {
    request.current?.abort()
    request.current = null
    setGenerating(false)
    setError('')
  }

  async function generate(load: (signal: AbortSignal) => Promise<string>, onGenerated: (code: string) => void) {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setGenerating(true)
    setError('')
    try {
      const code = await load(controller.signal)
      if (!controller.signal.aborted && request.current === controller) onGenerated(code)
    } catch {
      if (!controller.signal.aborted && request.current === controller) setError('pos.codeGenerationFailed')
    } finally {
      if (request.current === controller) {
        request.current = null
        setGenerating(false)
      }
    }
  }

  return { generating, error, generate, cancel, clearError: () => setError('') }
}
