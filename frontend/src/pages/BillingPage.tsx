import { useEffect, useState } from 'react'
import { Check, ExternalLink, Loader2 } from 'lucide-react'
import { WORKSPACE_PLANS } from '@nodedrop/types'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useWorkspaceStore } from '@/stores'

type Interval = 'month' | 'year'
type Billing = {
  enabled: boolean
  checkoutEnabled: boolean
  test: boolean
  customer: boolean
  subscribed: boolean
  plan: string
  amounts: Record<Interval, number>
  status?: string
  interval?: Interval
  periodEnd?: string
  cancelAt?: string
}

const usd = (cents: number) => new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: 0,
}).format(cents / 100)

export default function BillingPage() {
  const workspace = useWorkspaceStore(s => s.currentWorkspace)
  const [billing, setBilling] = useState<Billing>()
  const [interval, setInterval] = useState<Interval>('month')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const result = new URLSearchParams(location.search).get('checkout')
  const [waiting, setWaiting] = useState(result === 'success')

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function refresh(attempt = 0) {
      try {
        const response = await fetch('/api/billing', { signal: controller.signal, cache: 'no-store' })
        if (response.status === 403) return setError('Only the workspace owner can manage billing.')
        if (!response.ok) throw new Error()
        const data: Billing = await response.json()
        setBilling(data)
        if (result === 'success' && !data.subscribed && attempt < 8) {
          timer = setTimeout(() => refresh(attempt + 1), 2000)
        } else {
          setWaiting(false)
        }
      } catch {
        if (!controller.signal.aborted) setError('Unable to load billing. Refresh this page to retry.')
      }
    }
    void refresh()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [result])

  async function redirect(path: string) {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/billing/' + path, { method: 'POST' })
      if (response.status === 409) {
        setError('Your subscription has changed. Refresh this page before continuing.')
        return
      }
      if (!response.ok) throw new Error()
      const { url } = await response.json()
      const target = new URL(url)
      if (!['https://checkout.stripe.com', 'https://billing.stripe.com'].includes(target.origin)) throw new Error()
      location.assign(target.href)
    } catch {
      setError('Unable to open Stripe. Try again in a moment.')
    } finally {
      setBusy(false)
    }
  }

  const renewal = billing?.cancelAt || billing?.periodEnd
  const pro = billing?.plan === 'pro'
  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 p-6 md:p-10">
      <header className="space-y-1">
        <p className="text-sm text-muted-foreground">{workspace?.name}</p>
        <h1 className="text-2xl font-semibold tracking-tight">Billing</h1>
        <p className="text-sm text-muted-foreground">Each subscription covers one workspace. Prices are in USD.</p>
      </header>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!billing && !error && <Loader2 className="animate-spin" aria-label="Loading billing" />}
      {billing && <>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between text-lg">
              <span className="capitalize">{billing.plan} plan</span>
              {billing.test && <span className="text-xs font-normal text-muted-foreground">Stripe test mode</span>}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {billing.subscribed && billing.interval && <p>{usd(billing.amounts[billing.interval])} per {billing.interval} · {billing.status?.replaceAll('_', ' ')}</p>}
            {pro && renewal && <p>{billing.cancelAt ? 'Access ends' : 'Renews'} on {new Date(renewal).toLocaleDateString()}.</p>}
            {billing.subscribed && !pro && <p>Pro is inactive. Check your payment details in Stripe.</p>}
            {result === 'success' && !billing.subscribed && <p role="status">{waiting ? 'Confirming your subscription with Stripe…' : 'Payment confirmation is pending. Refresh before starting another checkout.'}</p>}
            {result === 'cancelled' && !billing.subscribed && <p>Checkout cancelled. Your plan is unchanged.</p>}
            {!billing.enabled && <p>Online billing is currently unavailable.</p>}
            {billing.customer && <Button variant="outline" disabled={!billing.enabled || busy} onClick={() => redirect('portal')}>
              Manage billing and invoices <ExternalLink className="size-4" />
            </Button>}
          </CardContent>
        </Card>
        {!billing.subscribed && billing.plan === 'free' && <Card>
          <CardHeader><CardTitle>NodeDrop Cloud Pro</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2">
              {(['month', 'year'] as const).map(period => (
                <button key={period} type="button" aria-pressed={interval === period} onClick={() => setInterval(period)}
                  className="rounded-lg border p-4 text-left text-sm aria-pressed:border-primary aria-pressed:bg-muted">
                  <span className="block text-lg font-semibold">{usd(billing.amounts[period])} / {period}</span>
                  {period === 'month' ? 'Billed monthly' : 'Save ' + usd(billing.amounts.month * 12 - billing.amounts.year) + ' a year'}
                </button>
              ))}
            </div>
            <ul className="grid gap-2 text-sm sm:grid-cols-2">
              {[
                WORKSPACE_PLANS.pro.maxMembers + ' members',
                WORKSPACE_PLANS.pro.maxWorkflows + ' workflows',
                WORKSPACE_PLANS.pro.maxExecutionsPerMonth.toLocaleString() + ' executions per month',
                WORKSPACE_PLANS.pro.maxCredentials + ' credentials',
              ].map(item => <li key={item} className="flex items-center gap-2"><Check className="size-4" />{item}</li>)}
            </ul>
            {billing.enabled && !billing.checkoutEnabled && <p>New subscriptions are currently paused.</p>}
            <Button disabled={!billing.checkoutEnabled || busy || waiting || result === 'success'} onClick={() => redirect('checkout/' + interval)}>
              {busy && <Loader2 className="size-4 animate-spin" />} Subscribe for {usd(billing.amounts[interval])}/{interval}
            </Button>
            <p className="text-xs text-muted-foreground">Renews automatically. Cancel in the billing portal to stop the next renewal.</p>
          </CardContent>
        </Card>}
      </>}
    </main>
  )
}
