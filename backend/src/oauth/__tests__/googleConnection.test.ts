import { afterEach, beforeEach, expect, test } from 'bun:test'
import {
  assertGoogleNode, googleClient, googleScopes, googleServices, mergeGoogleGrant,
  refreshGoogleGrant, verifyGoogleGrant,
} from '../googleConnection'
import type { OAuthProvider } from '../OAuthProviderRegistry'

const original = [process.env.GOOGLE_CONNECTION_CLIENT_ID, process.env.GOOGLE_CONNECTION_CLIENT_SECRET]
beforeEach(() => {
  process.env.GOOGLE_CONNECTION_CLIENT_ID = 'local-client'
  process.env.GOOGLE_CONNECTION_CLIENT_SECRET = 'local-secret'
})
afterEach(() => {
  for (const [i, name] of ['GOOGLE_CONNECTION_CLIENT_ID', 'GOOGLE_CONNECTION_CLIENT_SECRET'].entries()) {
    if (original[i] === undefined) delete process.env[name]
    else process.env[name] = original[i]
  }
})

const identity = { subject: 'account-1', email: 'owner@example.test' }
const profile = { id: identity.subject, email: identity.email, verified_email: true }
const provider = {
  testConnection: async () => ({ success: true, userInfo: profile }),
  refreshAccessToken: async () => ({ accessToken: 'updated', expiresIn: 3600 }),
} as unknown as OAuthProvider
const tokens = { scope: googleScopes(['analytics']).join(' '), accessToken: 'access', refreshToken: 'offline' }

test('requires a separate web client for Google workflow permissions', () => {
  expect(googleClient().clientId).toBe('local-client')
  delete process.env.GOOGLE_CONNECTION_CLIENT_SECRET
  expect(googleClient).toThrow('not configured')
})

test('asks only for chosen services and the existing account grants', () => {
  const services = googleServices(['searchConsole', 'analytics'], ['analytics'])
  expect(services).toEqual(['analytics', 'searchConsole'])
  expect(googleScopes(services)).toEqual([
    'openid', 'email', 'https://www.googleapis.com/auth/analytics.readonly',
    'https://www.googleapis.com/auth/webmasters.readonly',
  ])
  for (const value of [[], ['typo'], ['__proto__'], 'analytics']) expect(() => googleServices(value)).toThrow()
})

test('rejects partial consent and unverified profile data', async () => {
  expect(await verifyGoogleGrant(provider, tokens, ['analytics'])).toEqual(identity)
  await expect(verifyGoogleGrant(provider, tokens, ['analytics', 'searchConsole'])).rejects.toThrow('did not grant')
  await expect(verifyGoogleGrant({ ...provider, testConnection: async () => ({
    success: true, message: '', userInfo: { ...profile, verified_email: false },
  }) }, tokens, ['analytics'])).rejects.toThrow('verify')
})

test('keeps the refresh token for the same account only and prevents silent permission loss', () => {
  const old = mergeGoogleGrant(identity, ['analytics'], tokens)
  const update = { accessToken: 'updated' }
  expect(mergeGoogleGrant(identity, ['analytics', 'searchConsole'], update, old).refreshToken).toBe('offline')
  expect(() => mergeGoogleGrant(identity, ['analytics'], update)).toThrow('offline')
  expect(() => mergeGoogleGrant(identity, ['searchConsole'], update, old)).toThrow('already connected')
  expect(() => mergeGoogleGrant({ ...identity, subject: 'wrong' }, ['analytics'], update, old)).toThrow('Choose')
})

test('refreshes near expiry and preserves the previous offline token', async () => {
  const current = mergeGoogleGrant(identity, ['analytics'], tokens)
  expect(await refreshGoogleGrant(current, provider)).toBe(current)
  const expired = { ...current, tokenObtainedAt: new Date(0).toISOString() }
  const fresh = await refreshGoogleGrant(expired, provider)
  expect(fresh.accessToken).toBe('updated')
  expect(fresh.refreshToken).toBe('offline')
  await expect(refreshGoogleGrant(expired, { ...provider, refreshAccessToken: undefined })).rejects.toThrow('Reconnect')
})

test('restricts managed Google connections to the authorized node services', () => {
  const data = { googleServices: googleServices(['analytics']) }
  assertGoogleNode('google-analytics-4', 'googleOAuth2', data)
  expect(() => assertGoogleNode('google-search-console', 'googleOAuth2', data)).toThrow()
  expect(() => assertGoogleNode('http', 'googleOAuth2', data)).toThrow()
  expect(() => assertGoogleNode('google-analytics-4', 'apiKey', data)).toThrow()
})
