import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { NodeSelectorContent } from '@/components/workflow/NodeSelectorPopover'
import { NodeType } from '@/types'

const mockNodeTypes: NodeType[] = [
  {
    type: 'http-request',
    displayName: 'HTTP Request',
    name: 'httpRequest',
    group: ['Core'],
    version: 1,
    description: 'Make HTTP requests to external APIs',
    defaults: { method: 'GET', url: '' },
    inputs: ['main'],
    outputs: ['main'],
    color: '#4F46E5',
    properties: []
  },
  {
    type: 'json-transform',
    displayName: 'JSON Transform',
    name: 'jsonTransform',
    group: ['Core'],
    version: 1,
    description: 'Transform JSON data using JavaScript expressions',
    defaults: { expression: 'return items;' },
    inputs: ['main'],
    outputs: ['main'],
    color: '#059669',
    properties: []
  },
  {
    type: 'webhook-trigger',
    displayName: 'Webhook Trigger',
    name: 'webhookTrigger',
    category: 'trigger',
    group: ['Triggers'],
    version: 1,
    description: 'Trigger workflow via webhook',
    defaults: { path: '/webhook' },
    inputs: [],
    outputs: ['main'],
    color: '#7C3AED',
    properties: []
  }
]

// The canvas opens NodeSelectorContent for click and keyboard insertion.
// It keeps categories visible and routes selection to onSelectNode.
const { useNodeTypes } = vi.hoisted(() => ({ useNodeTypes: vi.fn() }))
vi.mock('@/stores', () => ({ useNodeTypes }))
vi.mock('@/components/workflow/components/NodeIcon', () => ({
  NodeIcon: ({ config }: { config: { displayName: string; color: string } }) =>
    <span data-testid={config.displayName + '-icon'} style={{ color: config.color }} />,
}))

function mount(nodes = mockNodeTypes, filterType: 'all' | 'trigger' | 'regular' = 'all') {
  const onSelectNode = vi.fn()
  const onClose = vi.fn()
  useNodeTypes.mockReturnValue({ activeNodeTypes: nodes, isLoading: false, hasFetched: true })
  const view = render(<NodeSelectorContent {...{ onSelectNode, onClose, filterType }} />)
  const input = screen.getByRole('textbox', { name: 'Search nodes' })
  return { ...view, onSelectNode, onClose, input, search: (value: string) =>
    fireEvent.change(input, { target: { value } }) }
}

describe('Node selection in the editor', () => {
  it('focuses the search input on open', async () => {
    const { input } = mount()
    await waitFor(() => expect(input).toHaveFocus())
  })

  it('groups available nodes and reports the number of matches', () => {
    mount()
    const core = screen.getByRole('group', { name: 'Core' })
    expect(within(core).getAllByRole('button')).toHaveLength(2)
    expect(within(core).getByText('HTTP Request')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Triggers' })).getAllByRole('button')).toHaveLength(1)
  })

  it('offers only triggers for a trigger connection', () => {
    mount(mockNodeTypes, 'trigger')
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.getByText('Webhook Trigger')).toBeInTheDocument()
  })

  it('excludes triggers from the regular connection menu', () => {
    mount(mockNodeTypes, 'regular')
    expect(screen.queryByText('Webhook Trigger')).not.toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(2)
  })

  it('filters by name ignoring case and surrounding spaces', () => {
    mount().search('  hTTp  ')
    expect(screen.getByText('HTTP Request')).toBeInTheDocument()
    expect(screen.queryByText('JSON Transform')).not.toBeInTheDocument()
    expect(screen.queryByText('Triggers')).not.toBeInTheDocument()
  })

  it('searches descriptions', () => {
    mount().search('expressions')
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.getByText('JSON Transform')).toBeInTheDocument()
  })

  it('searches category names and restores all nodes when cleared', () => {
    const { search } = mount()
    search('core')
    expect(screen.getAllByRole('button')).toHaveLength(2)
    search('')
    expect(screen.getAllByRole('button')).toHaveLength(3)
  })

  it('shows an empty state for unmatched queries', () => {
    mount().search('nonexistent')
    expect(screen.getByText('No nodes found')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('selects the exact definition once', () => {
    const { onSelectNode } = mount()
    fireEvent.click(screen.getByRole('button', { name: /HTTP Request/ }))
    expect(onSelectNode).toHaveBeenCalledExactlyOnceWith(mockNodeTypes[0])
  })

  it('closes on Escape and detaches the listener on unmount', () => {
    const { unmount, onClose, onSelectNode } = mount()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onSelectNode).not.toHaveBeenCalled()
    unmount()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('passes the configured color to the node icon', () => {
    mount()
    expect(screen.getByTestId('HTTP Request-icon')).toHaveStyle({ color: '#4F46E5' })
  })

  it('sorts node names within each group without mutating store data', () => {
    const nodes = [{ ...mockNodeTypes[0], displayName: 'Z Last' }, { ...mockNodeTypes[1], displayName: 'A First' }]
    mount(nodes)
    expect(screen.getAllByRole('button')[0]).toHaveTextContent('A First')
    expect(nodes[0].displayName).toBe('Z Last')
  })
})
