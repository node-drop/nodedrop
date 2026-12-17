import { NodeConfigDialog } from '@/components/workflow/NodeConfigDialog'
import { useNodeConfigDialogStore } from '@/stores/nodeConfigDialog'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { workflow, credentialStore, remove } = vi.hoisted(() => ({
  workflow: { updateNode: vi.fn(), executeNode: vi.fn(), getNodeExecutionResult: vi.fn(), executionState: { status: 'idle' } },
  credentialStore: {
    fetchCredentials: vi.fn(), fetchCredentialTypes: vi.fn(),
    credentials: ['first', 'second'].map(id => ({ id, type: 'httpBasicAuth' })),
  },
  remove: vi.fn(),
}))
vi.mock('@/stores', async () => ({
  useNodeConfigDialogStore: (await import('@/stores/nodeConfigDialog')).useNodeConfigDialogStore,
  useCredentialStore: Object.assign(() => credentialStore, { getState: () => credentialStore }),
  useWorkflowStore: () => workflow,
}))
vi.mock('@/hooks/workflow', () => ({ useDeleteNodes: () => remove }))
vi.mock('@/components/workflow/node-config/InputsColumn', () => ({ InputsColumn: () => null }))
vi.mock('@/components/workflow/node-config/OutputColumn', () => ({ OutputColumn: () => null }))
vi.mock('@/components/workflow/node-config/tabs/DocsTab', () => ({ DocsTab: () => null }))
vi.mock('@/components/workflow/node-config/tabs/SettingsTab', () => ({ SettingsTab: () => null }))
vi.mock('@/components/workflow/node-config/tabs/TestTab', () => ({ TestTab: () => null }))
vi.mock('@/components/workflow/components/NodeIcon', () => ({ NodeIcon: () => null }))
// Keep the real dialog, tabs, credential mapping, validation and store. Substitute only field widgets.
vi.mock('@/components/ui/form-generator', () => ({
  createField: (field: unknown) => field,
  getCustomComponent: vi.fn(),
  FormGenerator: ({ fields, values, onChange, disabled }: {
    fields: { name: string; displayName: string }[]
    values: Record<string, string>
    onChange: (field: string, value: string) => void
    disabled: boolean
  }) => <>{fields.map(field => <input key={field.name} disabled={disabled}
    aria-label={field.displayName} value={values[field.name] ?? ''}
    onChange={event => onChange(field.name, event.target.value)} />)}</>,
}))

const mockNode = {
  id: 'node-1',
  type: 'httpRequest',
  name: 'HTTP Request',
  parameters: {
    method: 'GET',
    url: 'https://api.example.com'
  },
  position: { x: 100, y: 100 },
  credentials: [],
  disabled: false
}

const mockNodeType = {
  type: 'httpRequest',
  displayName: 'HTTP Request',
  name: 'httpRequest',
  group: ['http'],
  version: 1,
  description: 'Make HTTP requests',
  defaults: {},
  inputs: ['main'],
  outputs: ['main'],
  properties: [
    { name: 'account', displayName: 'Account', type: 'credential' as const, allowedTypes: ['httpBasicAuth'] },
    {
      displayName: 'Method',
      name: 'method',
      type: 'options' as const,
      required: true,
      options: [
        { name: 'GET', value: 'GET' },
        { name: 'POST', value: 'POST' }
      ]
    },
    {
      displayName: 'URL',
      name: 'url',
      type: 'string' as const,
      required: true,
      description: 'The URL to make the request to'
    }
  ],
  credentials: [
    {
      name: 'httpBasicAuth',
      displayName: 'HTTP Basic Auth',
      description: 'Basic authentication',
      required: false
    }
  ]
}

function open(options: { readOnly?: boolean; ids?: string[] } = {}) {
  const close = vi.fn()
  const user = userEvent.setup()
  const node = { ...mockNode, credentials: options.ids ?? [] }
  render(<NodeConfigDialog isOpen node={node} nodeType={mockNodeType} onClose={close} readOnly={options.readOnly} />)
  const actions = async () => {
    const trigger = screen.getByRole('button', { name: 'Node actions' })
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    await screen.findByRole('menu')
  }
  const choose = async (name: string) => {
    await actions()
    await user.click(screen.getByRole('menuitem', { name }))
  }
  return { close, actions, choose }
}

const change = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } })
const dismiss = () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))
const saved = (updates: object) => expect(workflow.updateNode).toHaveBeenCalledWith(mockNode.id, expect.objectContaining(updates))

describe('Node configuration dialog', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    useNodeConfigDialogStore.getState().resetState()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('identifies the node being configured', () => {
    open()
    expect(screen.getByRole('dialog', { name: 'HTTP Request Configuration' })).toBeVisible()
  })
  it('preserves the form when switching between compact panels', async () => {
    const user = userEvent.setup()
    open()
    const field = screen.getByLabelText('Method')
    change('Method', 'POST')
    for (const name of ['Inputs', 'Output', 'Config']) {
      const button = screen.getByRole('button', { name })
      await user.click(button)
      expect(button).toHaveAttribute('aria-pressed', 'true')
    }
    expect(screen.getByLabelText('Method')).toBe(field)
    expect(field).toHaveValue('POST')
    dismiss()
    saved({ parameters: { ...mockNode.parameters, method: 'POST' } })
  })

  it('opens the current name for editing', () => {
    open()
    fireEvent.click(screen.getByText('HTTP Request'))
    expect(screen.getByLabelText('Node name')).toHaveValue('HTTP Request')
  })
  it('offers the disable action for an enabled node', async () => {
    await open().actions()
    expect(screen.getByRole('menuitem', { name: 'Disable Node' })).toBeVisible()
  })
  it('maps properties to the current parameters', () => {
    open()
    expect(screen.getByLabelText('Method')).toHaveValue('GET')
    expect(screen.getByLabelText('URL')).toHaveValue(mockNode.parameters.url)
  })
  it('resolves a saved credential by type', () => {
    open({ ids: ['first'] })
    expect(screen.getByLabelText('Account')).toHaveValue('first')
  })
  it('saves a renamed node when the dialog closes', () => {
    open()
    fireEvent.click(screen.getByText('HTTP Request'))
    change('Node name', 'Request 2')
    dismiss()
    saved({ name: 'Request 2' })
  })
  it('persists edited parameters and keeps the remaining values', () => {
    open()
    change('Method', 'POST')
    dismiss()
    saved({ parameters: { ...mockNode.parameters, method: 'POST' } })
  })
  it('disables the node on save', async () => {
    await open().choose('Disable Node')
    dismiss()
    saved({ disabled: true })
  })
  it('retains the unsaved form across tab switches', async () => {
    const { choose } = open()
    change('Method', 'POST')
    await choose('Response')
    await choose('Config')
    expect(screen.getByLabelText('Method')).toHaveValue('POST')
  })
  it('shows validation errors for an empty required URL', () => {
    open()
    change('URL', '')
    expect(screen.getByText(/validation error/i)).toBeVisible()
  })
  it('shows a success indicator for valid parameters', () => {
    open()
    expect(screen.getByText('Configuration is valid')).toBeVisible()
  })
  it('replaces an existing credential of the same type', () => {
    open({ ids: ['first'] })
    change('Account', 'second')
    dismiss()
    saved({ credentials: ['second'] })
  })
  it('deletes only after confirmation and never saves a deleted node', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true))
    const { choose, close } = open()
    change('Method', 'POST')
    await choose('Delete Node')
    expect(remove).toHaveBeenCalledExactlyOnceWith([mockNode.id])
    expect(close).toHaveBeenCalledTimes(1)
    expect(workflow.updateNode).not.toHaveBeenCalled()
  })
  it('leaves the node open when deletion is cancelled', async () => {
    vi.stubGlobal('confirm', vi.fn(() => false))
    const { choose, close } = open()
    await choose('Delete Node')
    expect(remove).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
  })
  it('closes without saving an unchanged configuration', () => {
    const { close } = open()
    dismiss()
    expect(close).toHaveBeenCalledTimes(1)
    expect(workflow.updateNode).not.toHaveBeenCalled()
  })
  it('requests credentials and credential types on mount', () => {
    open()
    expect(credentialStore.fetchCredentials).toHaveBeenCalled()
    expect(credentialStore.fetchCredentialTypes).toHaveBeenCalled()
  })
  it('displays the execution response', async () => {
    workflow.getNodeExecutionResult.mockReturnValue({ nodeId: mockNode.id, status: 'success', data: 'test-output' })
    await open().choose('Response')
    expect(screen.getByText(/test-output/)).toBeInTheDocument()
  })
  it('shows an empty state without an execution', async () => {
    await open().choose('Response')
    expect(screen.getByText('No Execution Data')).toBeVisible()
  })
  it('prevents read-only changes and deletion', async () => {
    const { actions } = open({ readOnly: true })
    expect(screen.getByLabelText('URL')).toBeDisabled()
    await actions()
    expect(screen.queryByRole('menuitem', { name: 'Delete Node' })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: 'Disable Node' })).toBeNull()
  })
})
