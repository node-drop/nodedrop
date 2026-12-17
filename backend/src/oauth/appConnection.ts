import { createHash, randomBytes } from 'node:crypto'
import { AppError } from '../utils/errors'

// Only server-defined providers, endpoints, scopes and credential types may be used here.
const apps = {
  airtable: {
    authorize: 'https://airtable.com/oauth2/v1/authorize', token: 'https://airtable.com/oauth2/v1/token',
    scopes: ['data.records:read', 'data.records:write', 'schema.bases:read'],
    nodes: ['airtable', 'airtable-trigger'],
  },
  github: {
    authorize: 'https://github.com/login/oauth/authorize', token: 'https://github.com/login/oauth/access_token',
    scopes: ['public_repo'], nodes: ['github', 'github-trigger'],
  },
  slack: {
    authorize: 'https://slack.com/oauth/v2/authorize', token: 'https://slack.com/api/oauth.v2.access',
    scopes: ['channels:read', 'chat:write', 'users:read'], nodes: ['slack', 'slack-message', 'slack-tool', 'slack-trigger'],
  },
  hubspot: {
    authorize: 'https://app.hubspot.com/oauth/authorize', token: 'https://api.hubspot.com/oauth/v3/token',
    scopes: ['oauth', 'crm.objects.contacts.read', 'crm.objects.contacts.write',
      'crm.objects.companies.read', 'crm.objects.companies.write', 'crm.objects.deals.read', 'crm.objects.deals.write'],
    nodes: ['hubspot'],
  },
}
export type AppProvider = keyof typeof apps
export const managedApp = (id: string) => id.startsWith('aconn_')
export function appProvider(value: string): AppProvider {
  if (!Object.hasOwn(apps, value)) throw new AppError('Unknown app.', 404)
  return value as AppProvider
}

function client(provider: AppProvider) {
  const prefix = provider.toUpperCase() + '_CONNECTION_CLIENT_'
  const id = process.env[prefix + 'ID']?.trim()
  const secret = process.env[prefix + 'SECRET']?.trim()
  return { id, secret }
}

export function appConfig(provider: AppProvider, callbackUrl: string) {
  const { id, secret } = client(provider)
  const url = new URL(callbackUrl)
  const needsHttps = url.protocol !== 'https:' && !(provider !== 'slack' &&
    url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))
  return { callbackUrl, needsHttps, enabled: !needsHttps && !!id && (!!secret || provider === 'airtable') }
}

export function beginApp(provider: AppProvider, redirectUri: string, state: string) {
  const { id } = client(provider)
  if (!id || !appConfig(provider, redirectUri).enabled) throw new AppError('App sign-in needs server setup.', 503)
  const app = apps[provider]
  const params = new URLSearchParams({ client_id: id, redirect_uri: redirectUri, state,
    response_type: 'code', scope: app.scopes.join(provider === 'slack' ? ',' : ' ') })
  const verifier = randomBytes(48).toString('base64url')
  if (provider === 'airtable' || provider === 'github') {
    params.set('code_challenge', createHash('sha256').update(verifier).digest('base64url'))
    params.set('code_challenge_method', 'S256')
  }
  return { clientId: id, verifier, authorizationUrl: app.authorize + '?' + params }
}

type TokenResponse = {
  ok?: boolean; access_token?: string; refresh_token?: string; expires_in?: number
  scope?: string; scopes?: string[]; team?: { id?: string; name?: string }; hub_id?: number
}
export type AppGrant = {
  provider: AppProvider; clientId: string; subject: string; label: string
  accessToken: string; refreshToken?: string; expiresAt?: number
}
const denied = () => new AppError('Could not verify this connection. Please reconnect the account.', 400)

async function request<T>(url: string, init: RequestInit): Promise<T> {
  try {
    const response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(12000) })
    if (!response.ok) throw denied()
    return await response.json() as T
  } catch { throw denied() }
}

async function tokens(provider: AppProvider, clientId: string, body: URLSearchParams) {
  const { id, secret } = client(provider)
  if (!id || id !== clientId || (!secret && provider !== 'airtable')) throw denied()
  const headers = new Headers({ Accept: 'application/json' })
  if (provider === 'airtable' && secret) {
    headers.set('Authorization', 'Basic ' + Buffer.from(id + ':' + secret).toString('base64'))
  } else {
    body.set('client_id', id)
    if (secret) body.set('client_secret', secret)
  }
  const result = await request<TokenResponse>(apps[provider].token, { method: 'POST', headers, body })
  if (!result?.access_token || result.ok === false || (result.expires_in !== undefined &&
    (!Number.isFinite(result.expires_in) || result.expires_in <= 0))) throw denied()
  return { ...result, accessToken: result.access_token, refreshToken: result.refresh_token,
    expiresAt: result.expires_in ? Date.now() + result.expires_in * 1000 : undefined }
}

export async function exchangeApp(provider: AppProvider, clientId: string, code: string, redirectUri: string, verifier: string): Promise<AppGrant> {
  const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri })
  if (provider === 'airtable' || provider === 'github') body.set('code_verifier', verifier)
  const result = await tokens(provider, clientId, body)
  const { accessToken, refreshToken, expiresAt } = result
  if (expiresAt && !refreshToken) throw denied()
  let subject: string | undefined
  let label: string | undefined
  let scopes = result.scopes || result.scope?.split(/[, ]+/)
  const headers = { Authorization: 'Bearer ' + accessToken, 'User-Agent': 'NodeDrop' }
  switch (provider) {
    case 'airtable': {
      const me = await request<{ id: string; scopes: string[] }>('https://api.airtable.com/v0/meta/whoami', { headers })
      subject = me.id
      label = 'Airtable · ' + me.id
      scopes = me.scopes
      break
    }
    case 'github': {
      const me = await request<{ id: number; login: string }>('https://api.github.com/user', { headers })
      subject = me.id?.toString()
      label = me.login && '@' + me.login
      break
    }
    case 'slack':
      subject = result.team?.id
      label = result.team?.name
      break
    case 'hubspot':
      subject = result.hub_id?.toString()
      label = 'HubSpot · ' + subject
      break
  }
  if (!subject || !label || !Array.isArray(scopes) || !apps[provider].scopes.every(s => scopes.includes(s))) throw denied()
  return { provider, clientId, subject, label, accessToken, refreshToken, expiresAt }
}

export async function refreshApp(grant: AppGrant): Promise<AppGrant> {
  if (!grant.expiresAt || grant.expiresAt > Date.now() + 120000) return grant
  if (!grant.refreshToken) throw denied()
  const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: grant.refreshToken })
  const result = await tokens(grant.provider, grant.clientId, body)
  if (!result.expiresAt || (grant.provider === 'airtable' && !result.refreshToken)) throw denied()
  return { ...grant, accessToken: result.accessToken, expiresAt: result.expiresAt,
    refreshToken: result.refreshToken || grant.refreshToken }
}

export function nodeAccess(grant: AppGrant) {
  const { provider, accessToken } = grant
  if (provider === 'hubspot') return { connectedApp: provider, apiKey: accessToken }
  // The Airtable node calls its Bearer token mode "pat". Legacy API keys use a raw header.
  if (provider === 'airtable') return { connectedApp: provider, accessToken, authenticationType: 'pat' }
  return { connectedApp: provider, accessToken }
}

export function assertAppNode(node: string | undefined, type: string, data: { connectedApp?: string }) {
  if (!data.connectedApp) return
  const provider = appProvider(data.connectedApp)
  if (type !== provider || !node || !apps[provider].nodes.includes(node)) {
    throw new AppError('This connection cannot be used by this node.', 403)
  }
}
