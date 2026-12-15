import { useEffect, useState } from 'react'
import { Box, RefreshCw, Trash2 } from 'lucide-react'
import { apiClient } from '@/services/api'
import { Button } from '@/components/ui/button'
import type { Release } from '@/components/node/NodeMarketplace'

export function CustomNodeList() {
  const [packages, setPackages] = useState<Release[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [pending, setPending] = useState('')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let current = true
    setLoading(true)
    setError('')
    apiClient.get<Release[]>('/custom-nodes/packages')
      .then(result => { if (current) setPackages(result.data ?? []) })
      .catch(err => { if (current) setError(err.message || 'Could not load installed packages') })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [revision])

  const uninstall = async (pkg: Release) => {
    if (!window.confirm('Uninstall ' + pkg.name + ' from this workspace? Workflows using ' +
      pkg.nodeTypes.join(', ') + ' will stop working until the package is installed again.')) return
    setPending(pkg.id)
    try {
      await apiClient.delete('/custom-nodes/packages/' + encodeURIComponent(pkg.nodeTypes[0]))
      setRevision(n => n + 1)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Uninstall failed')
    } finally { setPending('') }
  }

  return <section aria-label="Installed packages" className="space-y-3">
    <div className="flex items-center justify-between">
      <h2 className="text-sm font-medium">Workspace packages</h2>
      <Button size="sm" variant="outline" disabled={loading || !!pending} onClick={() => setRevision(n => n + 1)}>
        <RefreshCw className="size-4" /> Refresh
      </Button>
    </div>
    {loading && <p role="status">Loading packages...</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {!loading && !error && !packages.length && <div className="rounded-lg border border-dashed py-12 text-center">
      <Box className="mx-auto mb-2 size-6 text-muted-foreground" />
      <p className="text-sm font-medium">No custom nodes installed</p>
      <p className="mt-1 text-sm text-muted-foreground">Browse Marketplace or create a transform to get started.</p>
    </div>}
    {!loading && packages.map(pkg => <article key={pkg.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
      <div>
        <h3 className="text-sm font-medium">{pkg.name}
          {pkg.installedVersion && <span className="ml-2 text-xs text-muted-foreground">v{pkg.installedVersion}</span>}
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">{pkg.nodeTypes.join(', ')}</p>
      </div>
      {pkg.managed ? <span className="text-xs text-muted-foreground">Managed by server</span> :
        <Button size="sm" variant="outline" disabled={!!pending} onClick={() => uninstall(pkg)}>
          <Trash2 className="size-4" /> {pending === pkg.id ? 'Uninstalling…' : 'Uninstall'}
        </Button>}
    </article>)}
  </section>
}
