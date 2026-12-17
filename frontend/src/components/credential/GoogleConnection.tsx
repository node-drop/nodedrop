import { googleAccount, googleApps, type Service } from './credentialApps'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useAppSignIn } from './useAppSignIn'
import type { Credential } from '@/types'
import { Check, Loader2 } from 'lucide-react'
import { useState } from 'react'

const permissions: Record<Service, string> = {
  analytics: 'Read reports and properties',
  searchConsole: 'Read search data and sites',
  sheets: 'Edit spreadsheets and read Drive files',
  drive: 'View and manage Drive files',
  gmail: 'Read, send and modify mail',
  calendar: 'View and manage calendars',
}
export function GoogleLogo() {
  return (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0" aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.56c2.08-1.92 3.28-4.74 3.28-8.09Z"/>
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.76c-.98.66-2.23 1.05-3.72 1.05-2.86 0-5.29-1.93-6.16-4.53H2.17v2.84A11 11 0 0 0 12 23Z"/>
      <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.17A11 11 0 0 0 1 12c0 1.78.43 3.46 1.17 4.94Z"/>
      <path fill="#EA4335" d="M12 5.37c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.55 10.55 0 0 0 12 1a11 11 0 0 0-9.83 6.06L5.84 9.9C6.71 7.3 9.14 5.37 12 5.37Z"/>
    </svg>
  )
}

interface Props {
  credential?: Credential
  service?: Service
  onConnected: (id: string) => void
}

export function GoogleConnection({ credential, service, onConnected }: Props) {
  const account = credential && googleAccount(credential)
  const [selected, setSelected] = useState<Service[]>(() => service && !account?.services.includes(service) ? [service] : [])
  const { config, error, busy, connect, cancel } = useAppSignIn(
    'Google', '/oauth/google', 'https://accounts.google.com', onConnected,
  )

  return (
    <div className="space-y-4 p-4 text-sm overflow-y-auto min-h-0">
      <div className="flex items-center gap-3">
        <GoogleLogo />
        <div className="min-w-0">
          <h3 className="font-medium break-all">{account?.email || 'Connect a Google account'}</h3>
          <p className="text-xs text-muted-foreground mt-1">Use one account across workflows in this workspace.</p>
        </div>
      </div>
      <div className="divide-y rounded-lg border">
        {(Object.keys(googleApps) as Service[]).filter(key => !service || key === service || account?.services.includes(key)).map(key => {
          const linked = account?.services.includes(key)
          return (
            <label key={key} className="flex items-center gap-3 p-3 cursor-pointer">
              {linked ? <Check aria-label="Connected" className="size-4 shrink-0 text-emerald-600"/> :
                <Checkbox checked={selected.includes(key)} disabled={busy || service === key}
                  onCheckedChange={checked => setSelected(old => checked ? [...old, key] : old.filter(v => v !== key))} />}
              <span className="min-w-0 text-xs font-medium">{googleApps[key]}
                <span className="block font-normal text-muted-foreground mt-0.5">{permissions[key]}</span>
              </span>
            </label>
          )
        })}
      </div>
      {config && !config.enabled && (
        <div className="rounded-lg border p-3 text-xs space-y-2 bg-muted/40">
          <p className="font-medium">Google sign-in needs server setup</p>
          <p>Ask your administrator to configure the Google OAuth client for connections and register this redirect URL.</p>
          <code className="block break-all select-all">{config.callbackUrl}</code>
        </div>
      )}
      {error && <p role="alert" className="text-destructive text-xs break-words">{error}</p>}
      <Button type="button" className="w-full" variant="outline"
        disabled={!config?.enabled || (!account && !selected.length) || busy} onClick={() => connect({
          credentialId: credential?.id, services: [...(account?.services || []), ...selected],
        })}>
        {busy ? <Loader2 className="animate-spin"/> : <GoogleLogo/>}
        {busy ? 'Waiting for Google…' : account ? selected.length ? 'Allow additional access' : 'Reconnect Google' : 'Sign in with Google'}
      </Button>
      {busy && <Button type="button" className="w-full" variant="ghost" onClick={cancel}>Cancel</Button>}
    </div>
  )
}
