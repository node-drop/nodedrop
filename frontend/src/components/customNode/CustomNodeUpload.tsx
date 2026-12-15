import { useState } from 'react'
import { Upload } from 'lucide-react'
import { apiClient } from '@/services/api'
import { Button } from '../ui/button'
import { Input } from '../ui/input'

export const example = {
  format: 'nodedrop-transform-v1',
  name: 'community-uppercase',
  version: '1.0.0',
  displayName: 'Uppercase',
  description: 'Convert the text field on each input item to uppercase.',
  source: 'return items.map(row => ({ ...row, text: String(row.text ?? "").toUpperCase() }));'
}

export function CustomNodeUpload({ onUploadSuccess }: { onUploadSuccess?: () => void }) {
  const [file, setFile] = useState<File>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const upload = async () => {
    if (!file) return
    setError('')
    setBusy(true)
    try {
      if (file.size > 128 * 1024) throw Error('Choose a JSON file smaller than 128 KB.')
      const data = JSON.parse(await file.text())
      await apiClient.post('/custom-nodes/transforms', data)
      onUploadSuccess?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not install this transform')
    } finally { setBusy(false) }
  }
  return <div className="space-y-3">
    <h3 className="text-sm font-medium">Install a transform</h3>
    <p className="text-xs text-muted-foreground">Choose a NodeDrop JSON package. Each transform receives input rows and returns JSON objects. It runs without network, file or credential access.</p>
    <a className="block text-xs underline" download="community-uppercase.json"
      href={'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(example, null, 2))}>Download an example package</a>
    <Input type="file" aria-label="Transform package" accept=".json,application/json"
      onChange={event => { setFile(event.target.files?.[0]); setError('') }} />
    <p className="text-xs text-muted-foreground">Uploading a new version switches this workspace to it. Earlier versions remain in Marketplace.</p>
    {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
    <Button size="sm" className="w-full" disabled={!file || busy} onClick={upload}>
      <Upload className="size-4" /> {busy ? 'Installing…' : 'Install in workspace'}
    </Button>
  </div>
}
