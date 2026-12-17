import { useState, useEffect, useCallback, useRef } from 'react'
import { MonitoringLayout } from '@/components/layouts/MonitoringLayout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useWorkspaceStore } from '@/stores'
import { apiClient } from '@/services/api'
import { toast } from 'sonner'
import { RefreshCw, ShieldCheck, Bot, Target, Inbox } from 'lucide-react'

type Job = {
  id: string
  kind: string
  profile: string
  payload: { title?: string; digest?: string }
  status: string
  wait_status: string
  resume_at: string
  result?: unknown
  execution_id: string
}
type Value = {
  enabled?: boolean
  monthlyLimit?: number
  model?: string
  instructions?: string
  knowledge?: string
  stopped?: boolean
  profiles?: string[]
  disabled?: string[]
  dailyLimit?: number
  target?: number
  count?: number
}
type Entry = { collection: string; key: string; value: Value; progress?: number }
type Dashboard = { jobs: Job[]; records: Entry[]; admin: boolean; user: string; workspace: string }
const tabs = [
  ['Reviews & jobs', Inbox],
  ['Agents', Bot],
  ['Goals', Target],
  ['Policy', ShieldCheck],
] as const
const split = (v: string) =>
  v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
export default function AutomationsPage() {
  const id = useWorkspaceStore((s) => s.currentWorkspace?.id)
  return <Workspace key={id} />
}
function Workspace() {
  const [info, setInfo] = useState<Dashboard>()
  const [error, setError] = useState(false)
  const [tab, setTab] = useState(0)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [value, setValue] = useState<Value>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  const seq = useRef(0)
  const load = useCallback(async () => {
    const request = ++seq.current
    try {
      const response = await apiClient.get<Dashboard>('/automations')
      if (!response.success || !response.data) throw Error()
      if (seq.current === request) {
        setInfo(response.data)
        setError(false)
      }
    } catch {
      if (seq.current === request) setError(true)
    }
  }, [])
  useEffect(() => {
    void load()
    const id = setInterval(() => void load(), 12000)
    return () => {
      clearInterval(id)
      seq.current++
    }
  }, [load])
  const collection = ['jobs', 'agents', 'goals', 'policy'][tab]
  const entries = info?.records.filter((r) => r.collection === collection) || []
  const usage = info?.records.find((r) => r.collection === 'usage')?.value.count || 0
  async function send(path: string, body: object) {
    setBusy(true)
    try {
      const result = await apiClient.post('/automations/' + path, body)
      if (!result.success) throw Error()
      toast.success(path === 'settings' ? 'Settings saved' : 'Decision recorded')
      await load()
    } catch {
      toast.error('Could not save. Refresh and check your permissions and input.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <MonitoringLayout
      title="Automations"
      subtitle="Review workflow requests and manage shared workspace settings."
    >
      <div className="space-y-5 max-w-4xl pb-12">
        <div className="flex items-center gap-1 flex-wrap border-b pb-3">
          {tabs.map(
            ([label, Icon], i) =>
              (i === 0 || info?.admin) && (
                <Button
                  size="sm"
                  key={label}
                  variant={i === tab ? 'secondary' : 'ghost'}
                  onClick={() => {
                    setTab(i)
                    setName('')
                    setValue(
                      i === 3
                        ? info?.records.find((r) => r.collection === 'policy')?.value || {}
                        : { enabled: true }
                    )
                  }}
                >
                  <Icon className="size-4" />
                  {label}
                </Button>
              )
          )}
          <Button
            size="icon"
            variant="ghost"
            className="ml-auto"
            aria-label="Refresh"
            onClick={() => void load()}
          >
            <RefreshCw className="size-4" />
          </Button>
        </div>
        {error && <p role="alert">Cannot load this workspace. Check access and refresh.</p>}
        {!info && !error && <p>Loading workspace…</p>}
        {tab === 0 && info && (
          <>
            {!info.jobs.length && (
              <div className="rounded-xl border border-dashed p-10 text-center">
                <Inbox className="mx-auto mb-3 text-muted-foreground" />
                <h2 className="font-medium">No requests yet</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  Run a workflow with Human Approval or a runner node to see it here.
                </p>
              </div>
            )}
            {info.jobs.map((job) => {
              const pending =
                job.status === 'pending' &&
                job.wait_status === 'pending' &&
                Date.parse(job.resume_at) > Date.now()
              const review =
                pending &&
                job.kind === 'human-approval' &&
                (job.profile === 'admins' ? info.admin : info.user === job.profile)
              return (
                <section key={job.id} className="rounded-xl border p-4 space-y-3">
                  <div className="flex items-start gap-2 justify-between">
                    <div>
                      <h2 className="font-medium">{job.payload.title || job.kind}</h2>
                      <p className="text-xs text-muted-foreground break-all">
                        {job.profile} · {job.execution_id}
                      </p>
                    </div>
                    <span className="text-xs rounded-full bg-muted px-3 py-1">
                      {job.wait_status === 'pending' || job.wait_status === 'resumed'
                        ? job.status
                        : job.wait_status}
                    </span>
                  </div>
                  <details open={review}>
                    <summary className="text-sm cursor-pointer">Request and result</summary>
                    <pre className="mt-2 text-xs p-3 whitespace-pre-wrap break-all rounded bg-muted max-h-80 overflow-auto">
                      {JSON.stringify({ request: job.payload, result: job.result }, null, 2)}
                    </pre>
                  </details>
                  {review && (
                    <>
                      <Input
                        aria-label="Review comment"
                        placeholder="Comment for the workflow owner"
                        value={notes[job.id] || ''}
                        onChange={(e) => setNotes({ ...notes, [job.id]: e.target.value })}
                      />
                      <div className="flex flex-wrap gap-2">
                        {['approved', 'changes', 'rejected'].map((decision, i) => (
                          <Button
                            key={decision}
                            disabled={busy || error}
                            variant={i === 0 ? 'default' : 'outline'}
                            size="sm"
                            onClick={() =>
                              void send('decision', {
                                id: job.id,
                                decision,
                                comment: notes[job.id] || '',
                                hash: job.payload.digest,
                              })
                            }
                          >
                            {['Approve and continue', 'Request changes', 'Reject'][i]}
                          </Button>
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Approval resumes this run. Other decisions stop it. Expires{' '}
                        {new Date(job.resume_at).toLocaleString()}.
                      </p>
                    </>
                  )}
                </section>
              )
            })}
          </>
        )}
        {tab > 0 && info?.admin && (
          <div className="grid md:grid-cols-[1fr_2fr] gap-5">
            <div className="space-y-2">
              {tab !== 3 && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setName('')
                    setValue({ enabled: true })
                  }}
                >
                  New {tab === 1 ? 'agent' : 'goal'}
                </Button>
              )}
              {entries.map((r) => (
                <button
                  key={r.key}
                  className="w-full text-left rounded-lg border p-3 text-sm hover:bg-muted"
                  onClick={() => {
                    setName(r.key)
                    setValue(r.value)
                  }}
                >
                  {r.key}
                  {tab === 2 && (
                    <>
                      <progress className="w-full block mt-2" value={r.progress} max={r.value.target} />
                      {r.progress} of {r.value.target} events
                    </>
                  )}
                  {tab === 1 && (
                    <span className="block text-xs text-muted-foreground">
                      {r.value.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  )}
                </button>
              ))}
              {tab === 3 && <p className="text-sm">{usage} managed actions today (UTC)</p>}
            </div>
            <form
              className="space-y-4 rounded-xl border p-5 text-sm"
              onSubmit={(e) => {
                e.preventDefault()
                void send('settings', { name, value, collection })
              }}
            >
              {tab !== 3 && (
                <label className="block">
                  Name
                  <Input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
                </label>
              )}
              {tab === 1 && (
                <>
                  <label className="block">
                    Monthly agent runs
                    <Input
                      type="number"
                      min={1}
                      max={1000000}
                      value={value.monthlyLimit ?? 1000}
                      onChange={(e) => setValue({ ...value, monthlyLimit: Number(e.target.value) })}
                    />
                  </label>
                  <label className="block">
                    Instructions
                    <Textarea
                      required
                      rows={5}
                      value={value.instructions || ''}
                      onChange={(e) => setValue({ ...value, instructions: e.target.value })}
                    />
                  </label>
                  <label className="block">
                    Shared knowledge
                    <Textarea
                      value={value.knowledge || ''}
                      onChange={(e) => setValue({ ...value, knowledge: e.target.value })}
                    />
                  </label>
                  <label className="block">
                    OpenAI model override
                    <Input
                      value={value.model || ''}
                      onChange={(e) => setValue({ ...value, model: e.target.value })}
                    />
                  </label>
                  <label className="block">
                    <input
                      type="checkbox"
                      checked={!!value.enabled}
                      onChange={(e) => setValue({ ...value, enabled: e.target.checked })}
                    />{' '}
                    Enable profile
                  </label>
                  <p className="text-muted-foreground">
                    Use its name in OpenAI or AI Agent. Connected tools stay on the workflow.
                  </p>
                </>
              )}
              {tab === 2 && (
                <>
                  <label className="block">
                    Target
                    <Input
                      required
                      type="number"
                      min={1}
                      value={value.target ?? 1}
                      onChange={(e) => setValue({ target: Number(e.target.value) })}
                    />
                  </label>
                  <p>
                    Use Data Tables → Progress with this name and one unique receipt ID per confirmed event.
                  </p>
                </>
              )}
              {tab === 3 && (
                <>
                  <label className="block">
                    <input
                      type="checkbox"
                      checked={!!value.stopped}
                      onChange={(e) => setValue({ ...value, stopped: e.target.checked })}
                    />{' '}
                    Pause managed actions
                  </label>
                  <label className="block">
                    Daily action limit
                    <Input
                      type="number"
                      min={1}
                      max={1000000}
                      value={value.dailyLimit ?? 1000}
                      onChange={(e) => setValue({ ...value, dailyLimit: Number(e.target.value) })}
                    />
                  </label>
                  <label className="block">
                    Allowed profiles, comma separated
                    <Input
                      key={String(tab)}
                      defaultValue={value.profiles?.join(', ')}
                      onChange={(e) => setValue({ ...value, profiles: split(e.target.value) })}
                    />
                  </label>
                  <label className="block">
                    Disabled action IDs
                    <Input
                      defaultValue={value.disabled?.join(', ')}
                      onChange={(e) => setValue({ ...value, disabled: split(e.target.value) })}
                    />
                  </label>
                  <p className="text-muted-foreground">
                    Covers new runner jobs, approval requests, profiled model calls, image generation and
                    managed writes. Empty profile list allows all configured profiles. Running jobs continue.
                  </p>
                </>
              )}
              <Button type="submit" disabled={busy || error}>
                Save {['', 'agent', 'goal', 'policy'][tab]}
              </Button>
            </form>
          </div>
        )}
      </div>
    </MonitoringLayout>
  )
}
