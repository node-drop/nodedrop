import { afterEach, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { appConfig, appProvider, assertAppNode, beginApp, exchangeApp, nodeAccess, refreshApp } from '../appConnection'

const callback = 'http://localhost:5678/oauth/callback'
const original = global.fetch
const previous = new Map<string, string | undefined>()
function configure(provider: string, secret = true) {
  for (const [part, value] of [['ID', 'test-client'], ['SECRET', secret ? 'test-secret' : '']]) {
    const key = provider.toUpperCase() + '_CONNECTION_CLIENT_' + part
    previous.set(key, process.env[key])
    process.env[key] = value
  }
}
afterEach(() => {
  global.fetch = original
  for (const [key, value] of previous) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  previous.clear()
})

test('permits only known providers, with local callback rules and no secrets in URLs', () => {
  expect(() => appProvider('__proto__')).toThrow()
  configure('slack')
  expect(appConfig('slack', callback).needsHttps).toBe(true)
  expect(() => beginApp('slack', callback, 'state')).toThrow()
  const slack = beginApp('slack', 'https://example.test/oauth/callback', 'state')
  expect(slack.authorizationUrl).not.toContain('test-secret')
  expect(new URL(slack.authorizationUrl).searchParams.get('scope')).toBe('channels:read,chat:write,users:read')
  configure('github')
  expect(() => beginApp('github', 'http://other.example/oauth/callback', 'state')).toThrow()
  const url = new URL(beginApp('github', callback, 'state').authorizationUrl)
  expect(url.searchParams.get('scope')).toBe('public_repo')
  expect(url.searchParams.get('code_challenge_method')).toBe('S256')
})

test('Airtable uses PKCE, checks the account and scopes and rotates refresh tokens', async () => {
  configure('airtable', false)
  const { clientId, authorizationUrl, verifier } = beginApp('airtable', callback, 'state')
  const params = new URL(authorizationUrl).searchParams
  expect(params.get('code_challenge')).toBe(createHash('sha256').update(verifier).digest('base64url'))
  expect(authorizationUrl).not.toContain(verifier)
  const requests: { url: string; body: string }[] = []
  global.fetch = (async (input, init) => {
    requests.push({ url: String(input), body: String(init?.body) })
    if (String(input).endsWith('whoami')) return Response.json({ id: 'usr123', scopes: params.get('scope')!.split(' ') })
    return Response.json({ access_token: 'access', expires_in: 3600, refresh_token: 'rotate' + requests.length })
  }) as typeof fetch
  const grant = await exchangeApp('airtable', clientId, 'code', callback, verifier)
  expect(grant.subject).toBe('usr123')
  expect(new URLSearchParams(requests[0].body).get('code_verifier')).toBe(verifier)
  expect(requests[1].url).toBe('https://api.airtable.com/v0/meta/whoami')
  expect(await refreshApp(grant)).toBe(grant)
  const renewed = await refreshApp({ ...grant, expiresAt: 1 })
  expect(requests[2].body).toContain('refresh_token=rotate1')
  expect(renewed.refreshToken).toBe('rotate3')
  expect(nodeAccess(renewed)).toEqual({ connectedApp: 'airtable', accessToken: 'access', authenticationType: 'pat' })
  expect(() => assertAppNode('github', 'airtable', nodeAccess(renewed))).toThrow()
  expect(() => assertAppNode('airtable', 'apiKey', nodeAccess(renewed))).toThrow()
  assertAppNode('airtable-trigger', 'airtable', nodeAccess(renewed))
})

test('does not save partial grants or leak a provider error response', async () => {
  configure('slack')
  global.fetch = (async () => Response.json({ ok: true, team: { id: 'team', name: 'Team' },
    scope: 'channels:read', access_token: 'partial' })) as typeof fetch
  const run = () => exchangeApp('slack', 'test-client', 'code', 'https://example.test/oauth/callback', '')
  await expect(run()).rejects.toThrow('Could not verify')
  global.fetch = (async () => { throw new Error('test-secret') }) as typeof fetch
  await expect(run()).rejects.toThrow('Could not verify')
  await expect(exchangeApp('slack', 'wrong-client', 'code', callback, '')).rejects.toThrow()
})

test('HubSpot passes the short-lived token only to its own node as a bearer API key', async () => {
  configure('hubspot')
  const { authorizationUrl } = beginApp('hubspot', callback, 'state')
  const scopes = new URL(authorizationUrl).searchParams.get('scope')!.split(' ')
  global.fetch = (async () => Response.json({ access_token: 'access', hub_id: 123, scopes, expires_in: 1800,
    refresh_token: 'refresh' })) as typeof fetch
  const grant = await exchangeApp('hubspot', 'test-client', 'code', callback, '')
  expect(grant.subject).toBe('123')
  expect(nodeAccess(grant)).toEqual({ connectedApp: 'hubspot', apiKey: 'access' })
  assertAppNode('hubspot', 'hubspot', nodeAccess(grant))
})

test('GitHub binds an expiring grant to a verified user and keeps the refresh token private', async () => {
  configure('github')
  const { clientId, verifier } = beginApp('github', callback, 'state')
  const calls: string[] = []
  global.fetch = (async (input, init) => {
    calls.push(String(input))
    if (String(input).endsWith('/user')) return Response.json({ id: 123, login: 'test-user' })
    const form = new URLSearchParams(String(init?.body))
    if (form.get('code_verifier') !== verifier) return Response.json({}, { status: 400 })
    return Response.json({ scope: 'public_repo', access_token: 'access', expires_in: 28800, refresh_token: 'rotate' })
  }) as typeof fetch
  const grant = await exchangeApp('github', clientId, 'code', callback, verifier)
  expect(calls).toEqual(['https://github.com/login/oauth/access_token', 'https://api.github.com/user'])
  expect(grant.label).toBe('@test-user')
  expect(nodeAccess(grant)).toEqual({ connectedApp: 'github', accessToken: 'access' })
  assertAppNode('github', 'github', nodeAccess(grant))
  expect(() => assertAppNode('http-request', 'github', nodeAccess(grant))).toThrow()
})

test('Slack uses the workspace bot token and excludes the installing user token', async () => {
  configure('slack')
  global.fetch = (async () => Response.json({
    ok: true, team: { id: 'T123', name: 'Team' }, scope: 'users:read,channels:read,chat:write',
    access_token: 'bot', authed_user: { access_token: 'user' },
  })) as typeof fetch
  const grant = await exchangeApp('slack', 'test-client', 'code', 'https://example.test/oauth/callback', '')
  expect(grant.subject).toBe('T123')
  expect(nodeAccess(grant)).toEqual({ connectedApp: 'slack', accessToken: 'bot' })
  assertAppNode('slack-tool', 'slack', nodeAccess(grant))
})
