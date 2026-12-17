import { apps, type AppId } from './credentialApps'
import { Button } from '@/components/ui/button'
import { env } from '@/config/env'
import type { Credential } from '@/types'
import { Loader2 } from 'lucide-react'
import { useAppSignIn } from './useAppSignIn'

export function AppLogo({ app }: { app: AppId }) {
  return <img alt="" className="size-5 shrink-0 object-contain" src={env.API_BASE_URL + '/nodes/' + apps[app].nodes[0] + '/icon'} />
}

export function AppConnection({ app, credential, onConnected }: {
  app: AppId; credential?: Credential; onConnected: (id: string) => void
}) {
  const { name, description, origin } = apps[app]
  const { config, error, busy, connect, cancel } = useAppSignIn(name, '/oauth/apps/' + app, origin, onConnected)
  return (
    <div className="min-h-0 overflow-y-auto space-y-4 p-4 text-sm">
      <div className="flex items-center gap-2 font-medium">
        <AppLogo app={app} />
        <span className="break-all">{credential?.name || name}</span>
      </div>
      <p className="text-muted-foreground">{description}</p>
      {config && !config.enabled && (
        <div className="rounded-lg border p-3 text-xs space-y-2 bg-muted/40">
          <p className="font-medium">{name} sign-in needs server setup</p>
          {config.needsHttps ? <p>{name} requires an HTTPS callback. Ask your administrator to configure a secure NodeDrop URL.</p> :
            <>
              <p>Ask your administrator to configure the {name} app and register this callback URL.</p>
              <code className="block break-all select-all">{config.callbackUrl}</code>
            </>}
          <p>You can also choose a manual credential in the account menu.</p>
        </div>
      )}
      {error && <p role="alert" className="text-destructive text-xs break-words">{error}</p>}
      <Button type="button" className="w-full" variant="outline" disabled={!config?.enabled || busy}
        onClick={() => connect({ credentialId: credential?.id })}>
        {busy && <Loader2 className="animate-spin"/>}
        {busy ? 'Waiting for ' + name + '…' : (credential ? 'Reconnect ' : 'Continue with ') + name}
      </Button>
      {busy && <Button type="button" className="w-full" variant="ghost" onClick={cancel}>Cancel</Button>}
    </div>
  )
}
