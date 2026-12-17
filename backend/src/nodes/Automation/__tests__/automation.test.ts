import { afterEach, expect, test } from 'bun:test'
import * as catalog from '../index'
import { discover, rank } from '../analysis'
import { metadata, extendOfficial } from '../extensions'
import { digest } from '../records'
import { deployments } from '../delivery'
import type { NodeDefinition } from '../../../types/node.types'

const originalFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = originalFetch
})
function fixture(responses: any[]) {
  const calls: { url: string; body: any; method: string }[] = []
  globalThis.fetch = (async (url: string, request: RequestInit) => {
    calls.push({
      url,
      method: request.method || 'GET',
      body: request.body ? JSON.parse(String(request.body)) : undefined,
    })
    const next = responses.shift()
    if (next instanceof Response) return next
    return Response.json(next)
  }) as any
  return calls
}
async function run(n: NodeDefinition, args: any, rows: any[] = [{}]) {
  const context: any = {
    getNodeParameter: (k: string) => args[k],
    getCredentials: async () => ({ token: 'rk_test_example' }),
    normalizeInputItems: (a: any) => a[0],
    extractJsonData: (a: any) => a.map((i: any) => i.json),
  }
  return (await n.execute.call(context, { main: [rows.map((json) => ({ json }))] }))[0].main![0].json
}
test('13 unique discoverable nodes with defaults and a main port', () => {
  expect(new Set(Object.values(catalog).map((n) => n.name)).size).toBe(13)
  for (const n of Object.values(catalog)) {
    expect(n.outputs).toContain('main')
    expect((n.properties as any[])[0].options.some((o) => o.value === n.defaults?.operation)).toBe(true)
  }
})
test('SEO and discovery preserve evidence and ignore private releases', () => {
  const page = metadata(
    '<title>Practice exams</title><meta name="robots" content="noindex"><a href="/blog">Blog</a><script>private</script>',
    'https://example.com/'
  )
  expect(page.text).not.toContain('private')
  expect(
    rank([{ ...page, clicks: 5, impressions: 600, position: 8 }], [{ url: page.url, clicks: 16 }])[0].reasons
  ).toContain('Clicks down at least 30%')
  expect(
    discover([page, page, { ...page, private: true, title: 'Private changes' }], { audience: 'exams' })
  ).toHaveLength(1)
  expect(discover([page], { history: ['Practice exams'] })).toHaveLength(0)
  expect(() => rank([{ url: 'file:///etc' }])).toThrow()
})
test('Search Console passes encoded properties, turns dimensions into named fields and feeds SEO', async () => {
  const calls = fixture([{ rows: [{ keys: ['https://example.com/'], clicks: 1, impressions: 500 }] }])
  const result = await run(catalog.SearchConsole, { site: 'sc-domain:example.com' })
  expect(calls[0].url).toContain('sc-domain%3Aexample.com')
  expect((await run(catalog.SEOAnalysis, {}, [result])).pages[0].ctrPercent).toBe(0.2)
})
test('GA4 maps dimensions and metrics and rejects non-numeric property IDs', async () => {
  fixture([
    {
      dimensionHeaders: [{ name: 'date' }],
      metricHeaders: [{ name: 'sessions' }],
      rows: [{ dimensionValues: [{ value: '20261201' }], metricValues: [{ value: '21' }] }],
    },
  ])
  expect((await run(catalog.Analytics, { property: '456' })).rows[0].sessions).toBe('21')
  await expect(run(catalog.Analytics, { property: '../bad' })).rejects.toThrow()
})
test('Stripe follows cursors and keeps minor units and currencies separate', async () => {
  const calls = fixture([
    { data: [{ id: 'x', type: 'charge', amount: 800, currency: 'eur' }], has_more: true },
    {
      data: [
        { id: 'y', type: 'refund', amount: -200, currency: 'eur' },
        { id: 'z', type: 'charge', amount: 70, currency: 'usd' },
      ],
      has_more: false,
    },
  ])
  expect((await run(catalog.Stripe, { operation: 'revenue' })).totalsMinorUnits).toEqual({
    eur: 600,
    usd: 70,
  })
  expect(calls[1].url).toContain('starting_after=x')
})
test('social previews initialize an MCP session, never call create_post and verify destinations', async () => {
  const session = () => [
    { result: { protocolVersion: '2025-11-25', capabilities: { tools: {} } } },
    new Response(null, { status: 202 }),
    {
      id: 2,
      result: {
        structuredContent: {
          plan: { fits: true },
          networks: [{ accountId: 'a', ok: true, network: 'test' }],
        },
      },
    },
  ]
  const calls = fixture([...session(), ...session()])
  const body = { operation: 'preview', options: { account_ids: ['a'], text: 'sample' } }
  const a = await run(catalog.GetSocial, body)
  expect(a.kind).toBe('create_post')
  expect(calls[2].body.params.name).toBe('check_post')
  await expect(
    run(catalog.GetSocial, { ...body, options: { account_ids: ['b'], text: 'sample' } })
  ).rejects.toThrow()
})
test('deployment identity excludes previews and mismatched commits', () => {
  const sha = 'a'.repeat(40)
  const data = {
    result: [
      { environment: 'preview' },
      {
        environment: 'production',
        deployment_trigger: { metadata: { branch: 'main', commit_hash: sha } },
        latest_stage: { status: 'success' },
      },
    ],
  }
  expect(deployments('pages', data, { sha }).matched).toBe(true)
  expect(deployments('pages', data, { sha: 'f'.repeat(40) }).matched).toBe(false)
})
test('approval digests survive JSONB property reordering but detect content changes', () => {
  expect(digest({ a: 1, b: [3, 2] })).toEqual(digest({ b: [3, 2], a: 1 }))
  expect(digest({ a: 1, b: [3, 2] })).not.toEqual(digest({ a: 1, b: [2, 3] }))
})
test('extensions retain previous operations and add GitHub and HTML capabilities', async () => {
  const html = extendOfficial(require('../../../../official-nodes/html/nodes/html.node.js'))
  expect(
    (await run(html, { operation: 'pageMetadata', inputField: 'html' }, [{ html: '<title>Test</title>' }]))
      .title
  ).toBe('Test')
  const gh = extendOfficial(require('../../../../official-nodes/github/nodes/github.node.js'))
  const calls = fixture([{ content: 'YQ==', encoding: 'base64', path: 'abc', sha: 'a' }])
  expect(
    (await run(gh, { operation: 'readFile', owner: 'org', repo: 'repo', change: { path: 'abc' } })).text
  ).toBe('a')
  expect(calls[0].method).toBe('GET')
  expect(
    (gh.properties as any[])
      .find((p) => p.name === 'operation')
      .options.some((o: any) => o.value === 'createPR')
  ).toBe(true)
})

test('Google property menus list only verified sites and paginate GA4 properties', async () => {
  const { SearchConsole, Analytics } = await import('../reports')
  const context = { getCredentials: async () => ({ accessToken: 'test-token' }) } as any
  const calls = fixture([
    { siteEntry: [{ siteUrl: 'sc-domain:example.test' }, { siteUrl: 'no', permissionLevel: 'siteUnverifiedUser' }] },
    { accountSummaries: [{ displayName: 'First', propertySummaries: [{ displayName: 'Web', property: 'properties/123' }] }], nextPageToken: 'more' },
    { accountSummaries: [{ propertySummaries: [{ displayName: 'App', property: 'properties/456' }] }] },
  ])
  expect(await SearchConsole.loadOptions!.sites.call(context)).toEqual([
    { name: 'sc-domain:example.test', value: 'sc-domain:example.test' },
  ])
  expect(await Analytics.loadOptions!.properties.call(context)).toEqual([
    { name: 'First · Web · 123', value: '123' }, { name: 'App · 456', value: '456' },
  ])
  expect(calls[2].url).toContain('pageToken=more')
})
