import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { apiClient } from '@/services/api'
import { example } from './CustomNodeUpload'

export function PackageValidator({ onInstalled }: { onInstalled?: () => void }) {
  const [text, setText] = useState(JSON.stringify(example, null, 2))
  const [valid, setValid] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(install: boolean) {
    setBusy(true)
    setError('')
    try {
      const pkg = JSON.parse(text)
      await apiClient.post(install ? '/custom-nodes/transforms' : '/custom-nodes/transforms/validate', pkg)
      if (install) onInstalled?.()
      else setValid(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not check the package')
    } finally { setBusy(false) }
  }
  return <div className="space-y-3">
    <label htmlFor="transform-source" className="text-sm font-medium">Transform JSON</label>
    <p className="text-sm text-muted-foreground">Edit the example or paste a package. The function receives an array of JSON objects called items and must return an array of objects.</p>
    <Textarea id="transform-source" className="min-h-64 font-mono text-xs" value={text} spellCheck={false}
      disabled={busy} onChange={event => { setText(event.target.value); setValid(false); setError('') }} />
    {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    {valid && <p role="status" className="text-sm">Package format and JavaScript syntax passed. Installing selects this version for the workspace.</p>}
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" disabled={busy || !text} onClick={() => submit(false)}>Validate Package</Button>
      <Button disabled={busy || !valid} onClick={() => submit(true)}>Install in workspace</Button>
      {valid && <a className="text-sm underline" download="transform.json"
        href={'data:application/json;charset=utf-8,' + encodeURIComponent(text)}>Download JSON</a>}
    </div>
  </div>
}
