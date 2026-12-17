import { useState } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Input } from '@/components/ui/input'
import { CustomNodeList } from '@/components/customNode/CustomNodeList'
import { CustomNodeUpload } from '@/components/customNode/CustomNodeUpload'
import { PackageValidator } from '@/components/customNode/PackageValidator'
import { NodeTemplateGenerator } from '@/components/customNode/NodeTemplateGenerator'
import { NodeMarketplace } from '@/components/node/NodeMarketplace'
import { useWorkspaceStore } from '@/stores/workspace'

export function CustomNodesPage() {
  const workspace = useWorkspaceStore(state => state.currentWorkspaceId)
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState('installed')
  const showInstalled = () => setTab('installed')
  return <div className="h-full flex-1 overflow-y-auto bg-background">
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-8">
      <h1 className="text-2xl font-semibold">Custom Nodes</h1>
      <p className="mt-2 text-sm text-muted-foreground">Manage, create, and discover custom nodes for your workflows</p>
      <Tabs key={workspace} value={tab} onValueChange={setTab} className="mt-6">
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="installed">Installed Nodes</TabsTrigger>
          <TabsTrigger value="marketplace">Marketplace</TabsTrigger>
          <TabsTrigger value="create">Create Node</TabsTrigger>
          <TabsTrigger value="upload">Upload</TabsTrigger>
          {import.meta.env.DEV && <TabsTrigger value="developer">Developer template</TabsTrigger>}
        </TabsList>
        <TabsContent value="installed" className="mt-5"><CustomNodeList /></TabsContent>
        <TabsContent value="marketplace" className="mt-5">
          <Input type="search" aria-label="Search marketplace" placeholder="Search marketplace..." value={search}
            onChange={event => setSearch(event.target.value)} />
          <NodeMarketplace searchTerm={search} />
        </TabsContent>
        <TabsContent value="create" className="mt-5"><PackageValidator onInstalled={showInstalled} /></TabsContent>
        <TabsContent value="upload" className="mt-5 max-w-lg"><CustomNodeUpload onUploadSuccess={showInstalled} /></TabsContent>
        {import.meta.env.DEV && <TabsContent value="developer" className="mt-5"><NodeTemplateGenerator /></TabsContent>}
      </Tabs>
    </div>
  </div>
}
