import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { UnifiedCredentialSelector } from '@/components/credential/UnifiedCredentialSelector'

const { store, post } = vi.hoisted(() => ({
  store: {
    credentials: [] as object[],
    credentialTypes: [{ name: 'googleOAuth2', displayName: 'Google OAuth2' }],
    fetchCredentialTypes: vi.fn(),
    fetchCredentials: vi.fn(),
  },
  post: vi.fn(),
}))
vi.mock('@/stores', () => ({ useCredentialStore: () => store }))
vi.mock('@/services/api', () => ({
  apiClient: { get: async () => ({ data: { enabled: true } }), post },
}))
vi.mock('@/components/credential/CredentialModal', () => ({ CredentialModal: () => null }))

const owner = {
  id: 'gconn_owner', name: 'owner@example.test', type: 'googleOAuth2', isOwner: true,
  googleAccount: { email: 'owner@example.test', services: ['analytics'] },
}
const props = {
  allowedTypes: ['googleOAuth2', 'googleOAuth2'], nodeType: 'gmail-tool', onChange: vi.fn(),
}
beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  })
  vi.clearAllMocks()
  store.credentials = [owner]
})

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
  vi.unstubAllGlobals()
})

test('keeps the existing selection when a user reviews and cancels additional access', async () => {
  store.credentials.push({ id: 'manual', name: 'Work Gmail', type: 'googleOAuth2' })
  render(<UnifiedCredentialSelector {...props} value="manual" />)
  expect(screen.queryByText('Allow')).toBeNull()
  expect(screen.queryByTitle('Create new credential')).toBeNull()
  fireEvent.click(screen.getByRole('combobox'))
  expect(await screen.findByText('Gmail permission required')).toBeInTheDocument()
  fireEvent.click(screen.getByText('Allow'))
  expect(await screen.findByRole('button', { name: 'Allow additional access' })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByRole('combobox')).toHaveTextContent('Work Gmail')
  expect(props.onChange).not.toHaveBeenCalled()
  expect(post).not.toHaveBeenCalled()
})

test('selects a matching account directly and removes it when access disappears', async () => {
  const view = render(<UnifiedCredentialSelector {...props} nodeType="google-analytics-4" />)
  fireEvent.click(screen.getByRole('combobox'))
  fireEvent.click(await screen.findByText(owner.name))
  expect(props.onChange).toHaveBeenCalledWith(owner.id)
  view.rerender(<UnifiedCredentialSelector {...props} nodeType="google-analytics-4" value={owner.id} />)
  expect(screen.getByRole('combobox')).toHaveTextContent(owner.name)
  store.credentials = []
  view.rerender(<UnifiedCredentialSelector {...props} nodeType="google-analytics-4" value={owner.id} />)
  expect(screen.getByRole('combobox')).toHaveTextContent('Select Google account')
  expect(post).not.toHaveBeenCalled()
})

test('offers one manual setup action and a new connection when there are no accounts', async () => {
  store.credentials = []
  render(<UnifiedCredentialSelector {...props} />)
  fireEvent.click(screen.getByRole('combobox'))
  const connect = await screen.findByText('Connect a Google account')
  expect(screen.getAllByText('Set up Google OAuth manually')).toHaveLength(1)
  fireEvent.click(connect)
  expect(await screen.findByRole('button', { name: 'Sign in with Google' })).toBeEnabled()
  expect(props.onChange).not.toHaveBeenCalled()
  expect(post).not.toHaveBeenCalled()
})

test('never offers to expand access on shared accounts or select view-only accounts', async () => {
  const shared = { ...owner, isOwner: false, sharedBy: { name: 'Other user' } }
  store.credentials = [
    { ...shared, permission: 'USE' },
    { ...shared, id: 'view', permission: 'VIEW', googleAccount: { ...owner.googleAccount, services: ['gmail'] } },
  ]
  render(<UnifiedCredentialSelector {...props} />)
  fireEvent.click(screen.getByRole('combobox'))
  expect(await screen.findByText('Connect a Google account')).toBeInTheDocument()
  expect(screen.queryByText(owner.name)).toBeNull()
  expect(screen.queryByText('Allow')).toBeNull()
})

test.each([
  ['airtable', 'airtable', 'Airtable'],
  ['github', 'github', 'GitHub'],
  ['slack-tool', 'slack', 'Slack'],
  ['hubspot', 'hubspot', 'HubSpot'],
])('%s opens the provider review without changing the node', async (nodeType, type, name) => {
  render(<UnifiedCredentialSelector {...props} allowedTypes={[type]} nodeType={nodeType} />)
  fireEvent.click(screen.getByRole('combobox'))
  fireEvent.click(await screen.findByText('Connect ' + name))
  expect(await screen.findByRole('button', { name: 'Continue with ' + name })).toBeEnabled()
  expect(post).not.toHaveBeenCalled()
  expect(props.onChange).not.toHaveBeenCalled()
})

test('filters managed accounts on unrelated nodes and retains manual credentials', async () => {
  store.credentials = [{ id: 'aconn_1', type: 'github', name: '@user' }, { id: 'manual', type: 'github', name: 'Test token' }]
  render(<UnifiedCredentialSelector {...props} allowedTypes={['github']} nodeType="http-request" />)
  fireEvent.click(screen.getByRole('combobox'))
  expect(await screen.findByText('Test token')).toBeInTheDocument()
  expect(screen.queryByText('@user')).toBeNull()
  expect(screen.queryByText('Connect GitHub')).toBeNull()
})
