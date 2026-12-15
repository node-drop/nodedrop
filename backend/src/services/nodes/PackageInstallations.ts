import { createHash } from 'node:crypto'
import { and, eq, inArray, isNull, like, or, sql } from 'drizzle-orm'
import { db } from '../../db/client'
import { nodeTypes, nodePackages } from '../../db/schema'
import type { LoadedPackage } from './OfficialCatalog'
import { asNode, transformPackage, runTransform, type TransformPackage } from './IsolatedTransform'

export class PackageError extends Error {}
const digest = (pkg: TransformPackage) => createHash('sha256').update(JSON.stringify(pkg)).digest('hex')
const prefix = (workspace: string) => 'transform:' + Buffer.from(workspace).toString('hex') + ':'
const sourceName = (workspace: string, id: string) =>
  id.startsWith('community-') ? prefix(workspace) + id : 'official:' + id
const compare = (a: string, b: string) => b.localeCompare(a, 'en', { numeric: true })

export async function resolveInstallation(name: string, workspace: string, pkg?: LoadedPackage) {
  const rows = await db.select({ node: nodeTypes, release: nodePackages }).from(nodeTypes)
    .leftJoin(nodePackages, eq(nodePackages.id, nodeTypes.packageId))
    .where(and(eq(nodeTypes.name, name), or(eq(nodeTypes.workspaceId, workspace), isNull(nodeTypes.workspaceId))))
  const record = rows.find(row => row.node.workspaceId === workspace) ?? rows.find(row => !row.node.workspaceId)
  if (!record?.node.active) return
  const { node, release } = record
  if (pkg) {
    // Existing global records predate the versioned catalog.
    if (!node.packageId && !node.workspaceId) return pkg.definitions.find(def => def.name === name)
    if (release?.name !== sourceName(workspace, pkg.id) || release.version !== pkg.manifest.version ||
        release.checksum !== pkg.checksum || node.packageVersion !== release.version) return
    return pkg.definitions.find(def => def.name === name)
  }
  if (!release || release.name !== sourceName(workspace, name) || release.version !== node.packageVersion) return
  const data = transformPackage.parse(release.packageJson)
  if (data.name === name && data.version === release.version && digest(data) === release.checksum) return asNode(data)
}

export async function listPackages(workspace: string, catalog: LoadedPackage[]) {
  const installed = await db.query.nodeTypes.findMany({
    where: or(eq(nodeTypes.workspaceId, workspace), isNull(nodeTypes.workspaceId)),
    columns: { name: true, packageVersion: true, packageId: true, workspaceId: true }
  })
  const releases = await db.select().from(nodePackages).where(like(nodePackages.name, prefix(workspace) + '%'))
  const grouped = new Map<string, TransformPackage[]>()
  for (const row of releases) {
    const data = transformPackage.parse(row.packageJson)
    if (digest(data) !== row.checksum || row.name !== sourceName(workspace, data.name)) continue
    grouped.set(data.name, [...(grouped.get(data.name) ?? []), data].sort((a, b) => compare(a.version, b.version)))
  }

  return [
    ...catalog.map(pkg => ({
      id: pkg.id, name: pkg.definitions[0].displayName, version: pkg.manifest.version,
      description: pkg.manifest.description, nodeTypes: pkg.definitions.map(d => d.name),
      versions: [pkg.manifest.version], checksum: pkg.checksum, verified: true,
      author: 'NodeDrop', keywords: pkg.manifest.keywords ?? []
    })),
    ...Array.from(grouped.values(), versions => ({
      id: versions[0].name, name: versions[0].displayName, version: versions[0].version,
      description: versions[0].description, nodeTypes: [versions[0].name],
      versions: versions.map(v => v.version), checksum: digest(versions[0]), verified: false,
      author: 'Workspace upload', keywords: ['transform']
    }))
  ].map(info => {
    const rows = installed.filter(row => info.nodeTypes.includes(row.name))
    const row = rows.find(r => r.workspaceId === workspace) ?? rows[0]
    return { ...info, installed: Boolean(row), installedVersion: row?.packageVersion ?? undefined,
      managed: Boolean(row && !row.packageId), updateAvailable: Boolean(row?.packageId && row.packageVersion !== info.version) }
  })
}

export async function validateTransform(upload: TransformPackage) {
  try {
    await runTransform('const transform = function(items) {\n' + upload.source + '\n}; return [];', [])
  } catch { throw new PackageError('Transform syntax or resource limit error') }
}

export async function installPackage(workspace: string, catalog: LoadedPackage[], id: string, version?: string, upload?: TransformPackage) {
  const official = catalog.find(pkg => pkg.id === id)
  const name = sourceName(workspace, id)
  if (official && version && version !== official.manifest.version) throw new PackageError('Unavailable bundled version')
  if (upload && (id !== upload.name || official)) throw new PackageError('Invalid transform name')
  let data = upload
  if (upload) await validateTransform(upload)
  if (!official && !upload) {
    if (!id.startsWith('community-')) throw new PackageError('Unknown package')
    const rows = await db.select().from(nodePackages).where(eq(nodePackages.name, name))
    const release = rows.sort((a, b) => compare(a.version, b.version)).find(row => !version || row.version === version)
    if (!release) throw new PackageError('Unknown version')
    data = transformPackage.parse(release.packageJson)
    if (data.name !== id || data.version !== release.version || digest(data) !== release.checksum) throw new PackageError('Invalid release')
  }
  const definitions = official?.definitions ?? [asNode(data!)]
  const selected = official?.manifest.version ?? data!.version
  const checksum = official?.checksum ?? digest(data!)
  const names = definitions.map(d => d.name)
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${name}))`)
    const existing = await tx.select().from(nodeTypes).where(and(inArray(nodeTypes.name, names),
      or(isNull(nodeTypes.workspaceId), eq(nodeTypes.workspaceId, workspace))))
    if (existing.some(row => !row.workspaceId || !row.packageId || row.isCore))
      throw new PackageError('A global or custom node already uses this name')
    await tx.insert(nodePackages).values({
      name, version: selected, packagePath: official ? 'official/' + id : 'isolated/' + id,
      displayName: definitions[0].displayName, description: definitions[0].description, checksum,
      packageJson: official?.manifest ?? data
    }).onConflictDoNothing()
    const [release] = await tx.select().from(nodePackages).where(and(eq(nodePackages.name, name), eq(nodePackages.version, selected)))
    if (!release || release.checksum !== checksum) throw new PackageError('This version already exists with different contents. Increase the version.')
    const previous = await tx.select().from(nodePackages).where(eq(nodePackages.name, name))
    const ids = previous.map(row => row.id)
    if (existing.some(row => !ids.includes(row.packageId!))) throw new PackageError('Another package uses this node name')
    // Update the whole package in one transaction. Other workspaces retain their pins.
    const current = await tx.select().from(nodeTypes).where(and(eq(nodeTypes.workspaceId, workspace), inArray(nodeTypes.packageId, ids)))
    const removed = current.filter(row => !names.includes(row.name)).map(row => row.id)
    if (removed.length) await tx.delete(nodeTypes).where(inArray(nodeTypes.id, removed))
    for (const def of definitions) {
      const fields = {
        displayName: def.displayName, description: def.description, group: def.group, version: def.version,
        defaults: def.defaults ?? {}, inputs: def.inputs, outputs: def.outputs, inputsConfig: def.inputsConfig,
        properties: typeof def.properties === 'function' ? def.properties() : def.properties,
        credentials: def.credentials, credentialSelector: def.credentialSelector,
        icon: def.icon, color: def.color, category: def.category, style: (def as typeof def & { style?: object }).style,
        outputComponent: def.outputComponent, packageVersion: selected, packageId: release.id,
        updatedAt: new Date()
      }
      await tx.insert(nodeTypes).values({ ...fields, workspaceId: workspace, name: def.name, isCore: false, active: true })
        .onConflictDoUpdate({ target: [nodeTypes.name, nodeTypes.workspaceId], set: fields })
    }
    await tx.execute(sql`UPDATE node_packages p SET install_count =
      (SELECT count(DISTINCT workspace_id) FROM nodes WHERE package_id = p.id), updated_at = now()
      WHERE p.name = ${name}`)
    return { success: true, packageName: id, version: selected, checksum, nodeTypes: names }
  })
}

export async function uninstallPackage(workspace: string, nodeName: string) {
  return db.transaction(async tx => {
    const [row] = await tx.select({ id: nodePackages.id, name: nodePackages.name }).from(nodeTypes)
      .innerJoin(nodePackages, eq(nodePackages.id, nodeTypes.packageId))
      .where(and(eq(nodeTypes.workspaceId, workspace), eq(nodeTypes.name, nodeName), eq(nodeTypes.isCore, false)))
    if (!row) throw new PackageError('No workspace package installed for this node')
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${row.name}))`)
    const removed = await tx.delete(nodeTypes).where(and(eq(nodeTypes.workspaceId, workspace),
      eq(nodeTypes.packageId, row.id), eq(nodeTypes.isCore, false))).returning({ name: nodeTypes.name })
    if (!removed.length) throw new PackageError('Installation changed. Refresh the list.')
    await tx.execute(sql`UPDATE node_packages SET install_count =
      (SELECT count(DISTINCT workspace_id) FROM nodes WHERE package_id = ${row.id}), updated_at = now()
      WHERE id = ${row.id}`)
    return { success: true, removed: removed.map(n => n.name) }
  })
}
