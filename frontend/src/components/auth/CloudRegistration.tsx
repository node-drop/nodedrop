import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { ArrowLeft, ArrowRight, Check, Eye, EyeOff, Loader2, Workflow } from 'lucide-react'
import { openWorkspace } from '@/config/edition'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useWorkspaceAddress } from './useWorkspaceAddress'

const steps = {
  email: { title: 'Create your free workspace', button: 'Send verification code' },
  code: { title: 'Check your email', button: 'Verify email' },
  profile: { title: 'Create your profile', button: 'Continue' },
  workspace: { title: 'Choose your workspace address', button: 'Create workspace' },
}
type Step = keyof typeof steps

async function requestCode(action: 'send-code' | 'verify-code', email: string, code?: string) {
  const response = await fetch('/api/auth/registration/' + action, {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, code }),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw Object.assign(new Error(data.message || 'Could not verify your email. Please try again.'), {
      retryAfter: Number(response.headers.get('Retry-After')) || 0,
    })
  }
  return data
}

export function CloudRegistration({ login }: { login: string }) {
  const { handleSignUp, isLoading } = useAuth()
  const [step, setStep] = useState<Step>('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const [slug, setSlug] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState<'submit' | 'resend' | null>(null)
  const [cooldown, setCooldown] = useState(0)
  const [sentAgain, setSentAgain] = useState(false)
  const [taken, setTaken] = useState(false)
  const busy = pending !== null || isLoading
  const domain = new URL(login).hostname.slice('cloud.'.length)
  const availability = useWorkspaceAddress(step === 'workspace' ? slug : '')
  const check = taken ? 'taken' : availability
  const invalid = check === 'invalid' || check === 'taken'
  const hint = {
    empty: 'Use letters, numbers and hyphens.',
    invalid: 'Start and end with a letter or number. Use hyphens between words.',
    checking: 'Checking availability…',
    available: 'This address is available.',
    taken: 'This address is unavailable. Try another one.',
    unknown: 'We’ll check this address when you create your workspace.',
  }[check]
  const current = steps[step]
  const index = Object.keys(steps).indexOf(step)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    form.current?.querySelector('input')?.focus()
  }, [step])
  useEffect(() => {
    if (cooldown <= 0) return
    const handle = window.setTimeout(() => setCooldown(seconds => Math.max(0, seconds - 1)), 1000)
    return () => window.clearTimeout(handle)
  }, [cooldown])

  function go(next: Step) {
    setError('')
    setVisible(false)
    setStep(next)
  }

  async function submit(event: FormEvent, resend = false) {
    event.preventDefault()
    if (busy || ((step === 'email' || resend) && cooldown > 0)) return
    setError('')
    setPending(resend ? 'resend' : 'submit')
    try {
      if (step === 'email' || resend) {
        const address = email.trim().toLowerCase()
        const result = await requestCode('send-code', address)
        if (!result.sent) throw new Error('Could not send your code. Please try again.')
        setEmail(address)
        setCode('')
        setCooldown(result.retryAfter || 60)
        setSentAgain(resend)
        go('code')
      } else if (step === 'code') {
        const result = await requestCode('verify-code', email, code)
        if (result.existing) {
          setCode('')
          setError('You already have an account. Sign in to open your workspace.')
          return
        }
        if (!result.verified) throw new Error('Please verify your email again.')
        setCode('')
        go('profile')
      } else if (step === 'profile') {
        if (!name.trim()) return setError('Enter your name.')
        if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(password)) {
          return setError('Use uppercase and lowercase letters and at least one number.')
        }
        go('workspace')
      } else {
        if (!slug || invalid || check === 'checking') return
        await handleSignUp(email, password, name.trim(), slug)
        openWorkspace(slug)
      }
    } catch (reason) {
      const failure = reason as { code?: string; message?: string; retryAfter?: number }
      if (failure.code === 'VERIFY_EMAIL_FIRST') {
        go('email')
        setCooldown(0)
        setPassword('')
      }
      if (failure.code === 'WORKSPACE_ADDRESS_TAKEN') setTaken(true)
      if (failure.retryAfter && (step === 'email' || resend)) setCooldown(failure.retryAfter)
      setError(reason instanceof TypeError ? 'Check your connection and try again.' :
        failure.message || 'Something went wrong. Please try again.')
    } finally {
      setPending(null)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 px-4 py-10">
      <div className="w-full max-w-[440px]">
        <div className="mb-6 flex items-center justify-center gap-2 text-xl font-semibold tracking-tight">
          <Workflow className="size-7" aria-hidden="true" /> NodeDrop <span className="font-normal text-muted-foreground">Cloud</span>
        </div>
        <Card className="gap-0 rounded-2xl p-6 shadow-sm sm:p-8">
          <div className="mb-3 flex items-center justify-between text-xs font-medium text-muted-foreground">
            <span>Step {index + 1} of 4</span>
            {step !== 'email' && <button type="button" className="flex items-center gap-1 hover:text-foreground"
              disabled={busy} onClick={() => {
                if (step === 'workspace') go('profile')
                else { go('email'); setPassword(''); setCode(''); setCooldown(0) }
              }}>
              <ArrowLeft className="size-3" />{step === 'workspace' ? 'Edit profile' : 'Change email'}
            </button>}
          </div>
          <div className="mb-6 flex gap-1.5" aria-hidden="true">
            {Object.keys(steps).map((key, i) => <span key={key} className={'h-1 flex-1 rounded-full ' +
              (i <= index ? 'bg-primary' : 'bg-muted')} />)}
          </div>
          <h1 className="mb-2 text-2xl font-semibold leading-tight tracking-tight">{current.title}</h1>
          <p className="mb-6 break-words text-sm leading-5 text-muted-foreground">
            {step === 'email' && 'Enter your email to get a six-digit code. No credit card required.'}
            {step === 'code' && <>We sent a code to <strong className="font-medium text-foreground">{email}</strong>. It expires in 10 minutes.</>}
            {step === 'profile' && <span className="flex items-center gap-1.5"><Check className="size-4 shrink-0 text-emerald-600" /> <span className="min-w-0">{email} verified</span></span>}
            {step === 'workspace' && 'This is the address you’ll use to open your workspace.'}
          </p>
          <form ref={form} onSubmit={submit} className="space-y-4">
            <fieldset key={step} disabled={busy} className="min-w-0 space-y-4">
              {step === 'email' && <div className="space-y-2">
                <Label htmlFor="signup-email">Email address</Label>
                <Input id="signup-email" type="email" autoComplete="email" required maxLength={254}
                  placeholder="you@company.com" value={email} onChange={e => { setEmail(e.target.value); setError(''); setCooldown(0) }} />
              </div>}
              {step === 'code' && <div className="space-y-2">
                <Label htmlFor="signup-code">Verification code</Label>
                <Input id="signup-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required
                  className="h-12 text-center font-mono text-xl tracking-[0.4em] md:text-xl" placeholder="000000"
                  value={code} onChange={e => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); setSentAgain(false) }} />
                {sentAgain && <p role="status" className="text-sm text-muted-foreground">A new code was sent. Use the latest email.</p>}
              </div>}
              {step === 'profile' && <>
                <div className="space-y-2">
                  <Label htmlFor="signup-name">Full name</Label>
                  <Input id="signup-name" autoComplete="name" required maxLength={100} value={name} onChange={e => setName(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="signup-password">Password</Label>
                  <div className="relative">
                    <Input id="signup-password" className="pr-10" type={visible ? 'text' : 'password'} required minLength={8}
                      maxLength={128} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} />
                    <button type="button" className="absolute inset-y-0 right-0 px-3 text-muted-foreground" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(v => !v)}>
                      {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                  <p className="text-xs text-muted-foreground">Use 8 or more characters with uppercase and lowercase letters and a number.</p>
                </div>
              </>}
              {step === 'workspace' && <div className="space-y-2">
                <Label htmlFor="signup-address">Workspace address</Label>
                <div className="flex items-center overflow-hidden rounded-md border border-input shadow-sm focus-within:ring-1 focus-within:ring-ring">
                  <Input id="signup-address" required maxLength={63} autoComplete="off" autoCapitalize="none" spellCheck={false}
                    aria-invalid={invalid} aria-describedby="address-hint" value={slug} placeholder="my-team"
                    className="min-w-0 flex-1 border-0 shadow-none focus-visible:ring-0" onChange={e => {
                      setSlug(e.target.value.toLowerCase().trim()); setError(''); setTaken(false)
                    }} />
                  <span className="pr-3 text-sm text-muted-foreground">.{domain}</span>
                </div>
                <p id="address-hint" role="status" className={'text-sm ' + (invalid ? 'text-destructive' :
                  check === 'available' ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground')}>{hint}</p>
              </div>}
            </fieldset>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button className="w-full" size="lg" type="submit" disabled={busy || (step === 'email' && !!cooldown) ||
              (step === 'code' && code.length !== 6) || (step === 'workspace' && (!slug || invalid || check === 'checking'))}>
              {pending === 'submit' && <Loader2 className="size-4 animate-spin" />}
              {step === 'email' && cooldown > 0 ? 'Try again in ' + cooldown + 's' : current.button}
              {!busy && <ArrowRight className="size-4" />}
            </Button>
            {step === 'code' && <Button variant="link" type="button" className="w-full" disabled={busy || cooldown > 0}
              onClick={event => submit(event, true)}>
              {cooldown ? 'Resend code in ' + cooldown + 's' : 'Resend code'}
            </Button>}
          </form>
        </Card>
        <p className="mt-5 text-center text-sm text-muted-foreground">Already have an account?{' '}
          <Link to="/login" className="font-medium text-foreground hover:underline">Sign in</Link>
        </p>
      </div>
    </main>
  )
}
