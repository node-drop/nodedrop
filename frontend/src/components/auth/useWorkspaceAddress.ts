import { useEffect, useState } from 'react'

type Check = 'checking' | 'available' | 'taken' | 'unknown'
const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

export function useWorkspaceAddress(slug: string) {
  const [result, setResult] = useState<{ slug: string, state: Check }>()
  const valid = label.test(slug) && !slug.startsWith('xn--')
  useEffect(() => {
    setResult(undefined)
    if (!valid) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch('/api/auth/workspace-availability?slug=' + encodeURIComponent(slug), {
          signal, cache: 'no-store',
        })
        if (!response.ok) throw new Error('Availability check failed')
        const { available } = await response.json()
        if (!signal.aborted) setResult({ slug, state: available ? 'available' : 'taken' })
      } catch {
        if (!signal.aborted) setResult({ slug, state: 'unknown' })
      }
    }, 350)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [slug, valid])

  if (!slug) return 'empty'
  if (!valid) return 'invalid'
  return result?.slug === slug ? result.state : 'checking'
}
