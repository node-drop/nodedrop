import { showNode, action } from '../../support/node'
import { describe, it, expect } from 'vitest'
import { screen } from '@testing-library/react'
import { NodeExecutionStatus } from '@/types'

describe('CustomNode on a React Flow canvas', () => {
  it('renders the workflow label and executable type', () => {
    const { element } = showNode()
    expect(element()).toBeVisible()
    expect(action()).toHaveAccessibleName(/http-request/)
  })

  it('connects main input and output handles', () => {
    const { container } = showNode()
    expect(container.querySelector('.react-flow__handle.target')).toBeInTheDocument()
    expect(container.querySelector('.react-flow__handle.source')).toBeInTheDocument()
  })

  it('marks a selected node on the flow canvas', () => {
    const { container } = showNode({ selected: true })
    expect(container.querySelector('.react-flow__node.selected')).toBeInTheDocument()
  })

  it('shows a disabled action when the node is disabled', () => {
    showNode({ disabled: true })
    expect(action()).toBeDisabled()
    expect(action()).toHaveAccessibleName(/disabled/)
  })

  it.each([
    [NodeExecutionStatus.RUNNING, /Executing/],
    [NodeExecutionStatus.COMPLETED, /success/],
    [NodeExecutionStatus.FAILED, /failed/]
  ] as const)('shows %s status', (value, label) => {
    const { status } = showNode()
    status(value)
    expect(action()).toHaveAccessibleName(label)
  })

  it('renders the label in compact mode', () => {
    const { element } = showNode({ compact: true })
    expect(element()).toBeVisible()
  })

  it('exposes a named toolbar for a trigger', () => {
    showNode({ type: 'manual-trigger', category: 'trigger' })
    expect(screen.getByRole('toolbar')).toHaveAccessibleName('Controls for Test Node')
  })

  it('keeps the node visible without an action in read-only mode', () => {
    const { element } = showNode({ readOnly: true })
    expect(element()).toBeVisible()
    expect(screen.queryByRole('toolbar')).toBeNull()
  })
})
