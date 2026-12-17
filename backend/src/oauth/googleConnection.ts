import { AppError } from '../utils/errors'
import type { OAuthProvider } from './OAuthProviderRegistry'

const base = 'https://www.googleapis.com/auth/'
const permissions = {
  analytics: ['analytics.readonly'],
  searchConsole: ['webmasters.readonly'],
  gmail: ['gmail.modify'],
  sheets: ['spreadsheets', 'drive.readonly'],
  drive: ['drive'],
  calendar: ['calendar'],
}

export type GoogleService = keyof typeof permissions
export type GoogleConnection = {
  subject: string
  email: string
  services: GoogleService[]
  accessToken: string
  refreshToken: string
  expiresIn: number
  tokenObtainedAt: string
}

export const managedGoogle = (id: string) => id.startsWith('gconn_')

export function googleClient() {
  const clientId = process.env.GOOGLE_CONNECTION_CLIENT_ID?.trim()
  const clientSecret = process.env.GOOGLE_CONNECTION_CLIENT_SECRET?.trim()
  if (!clientId || !clientSecret) throw new AppError('Google connections are not configured on this server.', 503)
  return { clientId, clientSecret }
}

export function googleServices(requested: unknown, existing: GoogleService[] = []): GoogleService[] {
  if (!Array.isArray(requested) || !requested.length ||
      requested.some(s => typeof s !== 'string' || !Object.hasOwn(permissions, s))) {
    throw new AppError('Choose a supported Google service.', 400)
  }
  return [...new Set([...existing, ...requested])]
}

export function googleScopes(services: GoogleService[]) {
  return ['openid', 'email', ...new Set(services.flatMap(s => permissions[s].map(scope => base + scope)))]
}

type Tokens = Awaited<ReturnType<OAuthProvider['exchangeCodeForTokens']>>

export async function verifyGoogleGrant(provider: OAuthProvider, tokens: Tokens, services: GoogleService[]) {
  const granted = new Set((tokens.scope || '').split(/\s+/))
  if (!tokens.accessToken || !googleScopes(services).slice(2).every(scope => granted.has(scope))) {
    throw new AppError('Google did not grant all selected permissions. The connection was not changed.', 400)
  }
  const profile = await provider.testConnection?.({ accessToken: tokens.accessToken, ...googleClient() })
  const info = profile?.userInfo
  if (!profile?.success || typeof info?.id !== 'string' || !info.id ||
      typeof info.email !== 'string' || !info.email || info.verified_email !== true) {
    throw new AppError('Could not verify the Google account.', 400)
  }
  return { subject: info.id as string, email: info.email as string }
}

export function mergeGoogleGrant(identity: { subject: string; email: string }, services: GoogleService[],
  tokens: Tokens, previous?: GoogleConnection): GoogleConnection {
  if (previous && previous.subject !== identity.subject) {
    throw new AppError('Choose the Google account you are updating.', 409)
  }
  if (previous?.services.some(s => !services.includes(s))) {
    throw new AppError('This account is already connected. Open it under Credentials to add services.', 409)
  }
  const refreshToken = tokens.refreshToken || previous?.refreshToken
  if (!refreshToken) throw new AppError('Reconnect with Google to allow offline access.', 400)
  return {
    ...identity, services, refreshToken, accessToken: tokens.accessToken,
    expiresIn: tokens.expiresIn || 3600, tokenObtainedAt: new Date().toISOString(),
  }
}

export async function refreshGoogleGrant(current: GoogleConnection, provider: OAuthProvider) {
  const expires = Date.parse(current.tokenObtainedAt) + current.expiresIn * 1000
  if (expires > Date.now() + 300_000) return current
  const client = googleClient()
  try {
    const next = await provider.refreshAccessToken?.({ ...client, refreshToken: current.refreshToken })
    if (!next?.accessToken) throw new Error()
    return { ...current, accessToken: next.accessToken, refreshToken: next.refreshToken || current.refreshToken,
      expiresIn: next.expiresIn || 3600, tokenObtainedAt: new Date().toISOString() }
  } catch {
    throw new AppError('Reconnect this Google account under Credentials.', 409)
  }
}

const nodeServices: Record<string, GoogleService> = {
  'google-analytics-4': 'analytics', 'google-search-console': 'searchConsole',
  'google-sheets': 'sheets', 'google-sheets-trigger': 'sheets',
  'google-drive': 'drive', gmail: 'gmail', gmailTrigger: 'gmail', 'gmail-tool': 'gmail',
  'google-calendar': 'calendar',
}

export function assertGoogleNode(node: string | undefined, type: string, data: { googleServices?: GoogleService[] }) {
  if (!data.googleServices) return
  const service = node && nodeServices[node]
  if (type !== 'googleOAuth2' || !service || !data.googleServices.includes(service)) {
    throw new AppError('Allow access to this Google service under Credentials.', 403)
  }
}
