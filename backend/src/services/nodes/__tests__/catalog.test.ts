import { describe, test, expect, afterAll } from 'bun:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { NodeLoader } from '../NodeLoader'
import { officialRoot, checkDistribution } from '../OfficialCatalog'
import type { NodeService } from '../NodeService'

process.env.DATABASE_URL ||= 'postgres://localhost:1/unused'
process.env.CREDENTIAL_ENCRYPTION_KEY ||= '01'.repeat(32)
const { NodeService: Host } = await import('../NodeService')
const host = new Host()
const registered = new Map()
const loader = new NodeLoader(host, { registerCredentialType: c => registered.set(c.name, c) })
afterAll(async () => { await loader.cleanup() })

describe('official catalog', () => {
  test('loads the entire checked distribution with real modules', async () => {
    await host.loadBuiltInNodes()
    await loader.initialize()
    const packages = loader.getCatalog()
    expect(packages).toHaveLength(34)
    const names = packages.flatMap(pkg => pkg.definitions.map(n => n.name))
    expect(new Set(names).size).toBe(59)
    for (const name of ['slack', 'slack-message', 'slack-trigger', 'github', 'mysql', 'mongodb', 'jwt-auth'])
      expect(names).toContain(name)
    expect(registered.has('github')).toBe(true)
    for (const pkg of packages) {
      expect(pkg.definitions).toHaveLength(pkg.manifest.nodes.length)
      expect(pkg.path.startsWith(officialRoot)).toBe(true)
    }
  }, 120000)

  test('rejects helper files outside the checksum inventory', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'node-checksum-'))
    try {
      await fs.writeFile(path.join(dir, 'catalog.lock.json'), '{}')
      await fs.writeFile(path.join(dir, 'helper.js'), 'module.exports = {}')
      await expect(checkDistribution(dir)).rejects.toThrow('Unlisted official file: helper.js')
    } finally { await fs.rm(dir, { recursive: true, force: true }) }
  })

  test('reload uses the actual folder, rejection retains the old node, unload uses registered IDs', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'node-package-'))
    const root = path.join(dir, 'folder')
    const names = new Set()
    const dev = new NodeLoader({
      validateNodeDefinition: host.validateNodeDefinition.bind(host),
      registerNode: async n => { names.add(n.name); return { success: true, name: n.name } },
      unregisterNode: async name => { names.delete(name) },
    } as NodeService, { registerCredentialType() {} }, dir)
    try {
      await fs.mkdir(root)
      await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({
        name: '@example/hello', version: '1.0.0', main: 'Hello.node.js', nodes: ['Hello.node.js']
      }))
      const file = path.join(root, 'Hello.node.js')
      await fs.writeFile(file, 'module.exports = {}')
      expect((await dev.loadNodePackage(root)).success).toBe(false)
      expect(dev.getCatalog()).toHaveLength(0)
      const helper = path.join(root, 'helper.js')
      await fs.writeFile(helper, 'module.exports = "Hello"')
      await fs.writeFile(file, 'module.exports = { name:"hello", displayName:require("./helper.js"), description:"test", group:["a"], version:1, properties:[], inputs:[], outputs:[], execute(){} }')
      expect((await dev.loadNodePackage(root)).success).toBe(true)
      await fs.writeFile(helper, 'module.exports = "Reloaded"')
      expect((await dev.reloadNodePackage('@example/hello')).success).toBe(true)
      expect(dev.getCatalog()[0].definitions[0].displayName).toBe('Reloaded')
      await fs.writeFile(file, 'module.exports = {}')
      expect((await dev.reloadNodePackage('@example/hello')).success).toBe(false)
      expect(names.has('hello')).toBe(true)
      await dev.unloadNodePackage('@example/hello')
      expect(names.size).toBe(0)
    } finally { await dev.cleanup(); await fs.rm(dir, { recursive: true, force: true }) }
  })
})
