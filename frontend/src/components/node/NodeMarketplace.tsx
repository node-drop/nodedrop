import { useEffect, useState } from 'react'
import { BadgeCheck, Box, Download, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiClient } from '@/services/api'

export interface Release {
  id: string
  name: string
  version: string
  versions: string[]
  verified: boolean
  description: string
  nodeTypes: string[]
  installedVersion?: string
  managed: boolean
}

export function NodeMarketplace({ searchTerm = '', onRefreshNodes }: {
  searchTerm?: string
  onRefreshNodes?: () => Promise<void>
}) {
  const [results, setResults] = useState<Release[]>([])
  const [pending, setPending] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [selected, setSelected] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let current = true
    setLoading(true)
    const timer = setTimeout(async () => {
      try {
        const response = await apiClient.get<{ packages: Release[] }>('/custom-nodes/marketplace/search?limit=100&query=' + encodeURIComponent(searchTerm))
        if (current) { setResults(response.data?.packages ?? []); setError('') }
      } catch (e) {
        if (current) setError(e instanceof Error ? e.message : 'Could not load packages')
      } finally { if (current) setLoading(false) }
    }, 150)
    return () => { current = false; clearTimeout(timer) }
  }, [searchTerm, revision])

  async function install(pkg: Release, version: string) {
    setPending(pkg.id)
    setError('')
    setNotice('')
    try {
      await apiClient.post('/custom-nodes/marketplace/install', { packageId: pkg.id, version })
      setNotice(pkg.name + ' ' + version + ' installed')
      setRevision(n => n + 1)
      await onRefreshNodes?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Installation failed')
    } finally { setPending('') }
  }

  return <section className="space-y-2 p-3" aria-label="Node marketplace">
    <p className="text-xs text-muted-foreground">Install packages for this workspace. Official packages ship with NodeDrop.</p>
    {error && <div role="alert" className="text-xs text-destructive">{error}
      <Button variant="link" size="sm" onClick={() => setRevision(n => n + 1)}>Retry</Button>
    </div>}
    {notice && <p role="status" className="text-xs text-primary">{notice}</p>}
    {loading && <Loader2 className="size-4 animate-spin" aria-label="Loading packages" />}
    {!error && !loading && !results.length && <p className="py-4 text-xs">No packages match your search.</p>}
    {results.map(pkg => {
      const version = selected[pkg.id] ?? pkg.version
      const installed = pkg.managed || pkg.installedVersion === version
      return <article key={pkg.id} className="rounded-md border bg-background p-3">
        <div className="flex items-center gap-1.5">
          {pkg.verified ? <BadgeCheck aria-label="Official" className="size-4 shrink-0 text-primary" /> : <Box aria-label="Isolated" className="size-4 shrink-0" />}
          <h3 className="truncate text-sm font-medium" title={pkg.name}>{pkg.name}</h3>
        </div>
        <p className="my-1.5 line-clamp-3 text-xs text-muted-foreground" title={pkg.description}>{pkg.description}</p>
        <p className="mb-2 text-xs text-muted-foreground">{pkg.verified ? 'Official' : 'Isolated transform'} · {pkg.nodeTypes.length} {pkg.nodeTypes.length === 1 ? 'node' : 'nodes'}</p>
        <div className="flex flex-wrap items-center justify-between gap-1">
          {pkg.versions.length > 1 ? <select aria-label={pkg.name + ' version'} value={version}
            className="rounded border bg-background p-1 text-xs"
            onChange={event => setSelected({ ...selected, [pkg.id]: event.target.value })}>
            {pkg.versions.map(v => <option key={v} value={v}>{v}{v === pkg.installedVersion ? ' (installed)' : ''}</option>)}
          </select> : <span className="text-xs">v{version}</span>}
          <Button size="sm" variant={installed ? 'outline' : 'default'} className="h-7 px-2 text-xs"
            disabled={installed || !!pending} onClick={() => install(pkg, version)}>
            {pending === pkg.id ? <Loader2 className="size-3 animate-spin" /> : !installed && <Download className="size-3" />}
            {installed ? 'Installed' : pkg.installedVersion ? 'Switch version' : 'Install'}
          </Button>
        </div>
      </article>
    })}
  </section>
}
