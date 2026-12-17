import { promises as fs } from 'node:fs'
import { extendOfficial } from '../../nodes/Automation/extensions'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { parseManifest, type Manifest } from '@nodedrop/node-sdk'
import type { NodeDefinition } from '../../types/node.types'

export const officialRoot = path.resolve(__dirname, '../../../official-nodes')
// Packages with local filesystem, arbitrary endpoint or code execution capabilities
// stay out of hosted deployments. Expand only after provider review.
const hosted = new Set([
  'airtable', 'anthropic', 'api-response', 'delay', 'email', 'filter', 'github', 'gmail',
  'google-sheets', 'html', 'http-response', 'hubspot', 'hunter', 'jwt-auth', 'openai',
  'request-parser', 'sendgrid', 'slack', 'telegram', 'textParser', 'transform', 'whatsapp'
])
export interface LoadedPackage {
  id: string
  path: string
  manifest: Manifest
  definitions: NodeDefinition[]
  checksum: string
}

export async function packageDirectories(root: string) {
  const dirs = await fs.readdir(root, { withFileTypes: true })
  return dirs.filter(dir => dir.isDirectory() && dir.name !== 'utils' && dir.name !== 'node_modules'
    && !dir.name.startsWith('.') && (process.env.NODE_ENV !== 'production' || hosted.has(dir.name)))
    .map(dir => path.join(root, dir.name)).sort()
}

export async function readManifest(dir: string): Promise<Manifest> {
  const manifest = parseManifest(JSON.parse(await fs.readFile(path.join(dir, 'package.json'), 'utf8')))
  for (const name of [manifest.main, ...manifest.nodes, ...manifest.credentials, ...manifest.oauthProviders]) {
    let current = dir
    for (const part of name.split('/')) {
      if (!(await fs.readdir(current)).includes(part)) throw Error('Missing file or incorrect case: ' + name)
      current = path.join(current, part)
      if ((await fs.lstat(current)).isSymbolicLink()) throw Error('Symbolic link in ' + name)
    }
    if (!(await fs.stat(current)).isFile()) throw Error('Expected file: ' + name)
  }
  return manifest
}

// Validate every shipped file including helpers, before loading any native code.
export async function checkDistribution(root: string) {
  const lock: Record<string, string> = JSON.parse(await fs.readFile(path.join(root, 'catalog.lock.json'), 'utf8'))
  const files = new Set<string>()
  async function inventory(dir: string) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      const key = path.relative(root, file).split(path.sep).join('/')
      if (entry.isDirectory()) await inventory(file)
      else if (!entry.isFile()) throw Error('Unsupported file in official catalog: ' + key)
      else if (key !== 'catalog.lock.json') {
        if (!Object.hasOwn(lock, key)) throw Error('Unlisted official file: ' + key)
        files.add(key)
      }
    }
  }
  await inventory(root)
  const hashes = new Map<string, string>()
  for (const key of Object.keys(lock).sort()) {
    if (!files.has(key)) throw Error('Missing official file: ' + key)
    const file = path.join(root, key)
    const value = key.endsWith('.png') ? await fs.readFile(file) : (await fs.readFile(file, 'utf8')).replaceAll('\r\n', '\n')
    const hash = createHash('sha256').update(value).digest('hex')
    if (lock[key] !== hash) throw Error('Official node checksum mismatch: ' + key)
    const id = key.split('/')[0]
    hashes.set(id, createHash('sha256').update((hashes.get(id) ?? '') + key + hash).digest('hex'))
  }
  return hashes
}

export function exportOf(file: string) {
  const resolved = require.resolve(file)
  delete require.cache[resolved]
  const mod = require(resolved)
  return mod.default ?? mod.nodeDefinition ?? mod
}

export function definitions(dir: string, manifest: Manifest): NodeDefinition[] {
  const nodes = manifest.nodes.map(file => extendOfficial(exportOf(path.join(dir, file))))
  if (new Set(nodes.map(n => n.name)).size !== nodes.length) throw Error('Duplicate node name in ' + manifest.name)
  return nodes
}
