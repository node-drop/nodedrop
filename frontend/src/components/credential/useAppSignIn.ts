import { useEffect, useRef, useState } from 'react'
import { apiClient } from '@/services/api'
import { useCredentialStore } from '@/stores'

type ConnectionConfig = { enabled: boolean; callbackUrl: string; needsHttps?: boolean }

export function useAppSignIn(name: string, endpoint: string, origin: string, onConnected: (id: string) => void) {
  const [config, setConfig] = useState<ConnectionConfig>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const cleanup = useRef<() => void>(() => {})
  useEffect(() => {
    let active = true
    apiClient.get<ConnectionConfig>(endpoint + '/connection')
      .then(result => {
        if (!result.data) throw new Error()
        if (active) setConfig(result.data)
      })
      .catch(() => { if (active) setError('Could not check ' + name + ' setup. Reopen this panel to try again.') })
    return () => { active = false; cleanup.current() }
  }, [endpoint, name])

  async function connect(body: Record<string, unknown>) {
    setError('')
    const popup = window.open('about:blank', '_blank', 'popup,width=560,height=720')
    if (!popup) return setError('Allow popups for NodeDrop and try again.')
    setBusy(true)
    let active = true
    let channel: BroadcastChannel | undefined
    function stop() {
      active = false
      window.removeEventListener('message', receive)
      channel?.close()
      window.clearTimeout(timer)
      if (!popup?.closed) popup?.close()
    }
    function receive(event: MessageEvent) {
      if (!active || (event.currentTarget !== channel &&
        (event.origin !== window.location.origin || event.source !== popup))) return
      const { type, credential: saved, error: detail } = event.data || {}
      if (type !== 'oauth-success' && type !== 'oauth-error') return
      stop()
      setBusy(false)
      if (type === 'oauth-error' || !saved?.id) return setError(detail || name + ' authorization failed.')
      void useCredentialStore.getState().fetchCredentials().then(() => onConnected(saved.id))
    }
    // Cross-Origin-Opener-Policy may make popup.closed appear true during sign-in.
    const timer = window.setTimeout(() => {
      stop()
      setBusy(false)
      setError('Sign-in timed out. Please try again.')
    }, 600000)
    cleanup.current = stop
    window.addEventListener('message', receive)
    try {
      const result = await apiClient.post<{ authorizationUrl: string }>(endpoint + '/connect', body)
      if (!active) return
      const url = new URL(result.data?.authorizationUrl || '')
      if (url.origin !== origin) throw new Error('Invalid sign-in URL.')
      const state = url.searchParams.get('state')
      if (!state) throw new Error('Missing sign-in state.')
      channel = new BroadcastChannel('nodedrop-oauth-' + state)
      channel.onmessage = receive
      popup.location.replace(url.href)
    } catch (e) {
      if (active) {
        stop()
        setBusy(false)
        setError(e instanceof Error ? e.message : 'Could not start sign-in.')
      }
    }
  }

  function cancel() {
    cleanup.current()
    setBusy(false)
  }
  return { config, error, busy, connect, cancel }
}
