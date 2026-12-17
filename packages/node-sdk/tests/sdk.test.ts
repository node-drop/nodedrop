import { test, expect } from 'bun:test'
import { parameter, parseManifest, retry, output, items } from '../src'
test('defaults, paths and item indexes are distinct', () => {
  const ctx = { getNodeParameter: (key:string, index?:number) => ({ options: { enabled: false }, index })[key] }
  expect(parameter(ctx, 'options.enabled', true)).toBe(false)
  expect(parameter(ctx, 'options.limit', 20)).toBe(20)
  expect(parameter(ctx, 'index', 10, 0)).toBe(0)
  expect(parameter(ctx, 'index', 10, 2)).toBe(2)
  expect(items({ main: [output([{ a: 1 }])[0].main] })).toEqual([{ json: { a: 1 } }])
})
test('permanent errors and ambiguous writes are never retried', async () => {
  for (const [status,method,expected] of [[422,'GET',1],[500,'POST',1],[429,'POST',3],[503,'GET',3]] as const) {
    let calls = 0
    await retry(async () => { calls++; throw { status } }, { method, maxRetries: 2, sleep: async () => {} }).catch(() => {})
    expect(calls).toBe(expected)
  }
})
test('rejects invalid manifest entries', () => {
  const pkg = { name: 'test', version: '1.0.0', main: 'index.js', nodes: ['n.js'] }
  expect(parseManifest(pkg).nodes).toEqual(['n.js'])
  for (const nodes of [[], ['../n.js'], ['a.js', 'a.js'], 'n.js'])
    expect(() => parseManifest({ ...pkg, nodes })).toThrow()
})
