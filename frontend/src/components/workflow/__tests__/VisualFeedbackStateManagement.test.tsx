import { action, showNode } from '@/__tests__/support/node'
import { editor } from '@/__tests__/support/editor'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { act, fireEvent, waitFor } from '@testing-library/react'
import { NodeExecutionStatus } from '@/types'

describe('Live execution state and presentation', () => {
  afterEach(() => vi.useRealTimers())

  it.each([
    [NodeExecutionStatus.RUNNING, 'node-running'],
    [NodeExecutionStatus.COMPLETED, 'border-green-500'],
    [NodeExecutionStatus.FAILED, 'border-red-500'],
    [NodeExecutionStatus.PAUSED, 'border-yellow-500']
  ] as const)('uses the %s border on the card', (state, style) => {
    const { status, element } = showNode()
    status(state)
    expect(element().closest('.bg-card')).toHaveClass(style)
  })

  it('updates the button immediately during execution', () => {
    const { status } = showNode()
    status(NodeExecutionStatus.RUNNING)
    expect(action()).toHaveClass('executing')
    expect(action()).toBeDisabled()
    expect(action()).toHaveAttribute('aria-pressed', 'true')
  })

  it('gives live status priority over a previous result', () => {
    const { status } = showNode()
    status(NodeExecutionStatus.COMPLETED)
    status(NodeExecutionStatus.RUNNING)
    expect(action()).toHaveAccessibleName(/Executing/)
    expect(action()).not.toHaveClass('success')
  })

  it('clears the temporary success indicator after two seconds', () => {
    vi.useFakeTimers()
    const { status, element } = showNode()
    status(NodeExecutionStatus.COMPLETED)
    expect(action()).toHaveClass('success')
    act(() => vi.advanceTimersByTime(2000))
    expect(action()).not.toHaveClass('success')
    expect(element().closest('.bg-card')).toHaveClass('border-green-500')
  })

  it('disables execution for invalid configuration', () => {
    const { status } = showNode()
    status(NodeExecutionStatus.FAILED, 'invalid configuration')
    expect(action()).toBeDisabled()
    expect(action()).toHaveAccessibleDescription(/not retryable/)
  })

  it('allows retry for a temporary outage', async () => {
    const { status, execute } = showNode()
    status(NodeExecutionStatus.FAILED, 'network unavailable')
    expect(action()).toHaveClass('error-retryable')
    fireEvent.click(action())
    await waitFor(() => expect(execute).toHaveBeenCalledOnce())
  })

  it.each(['idle', 'success', 'cancelled', 'error'] as const)('unlocks individual actions after running changes to %s', state => {
    const { execute } = showNode()
    act(() => editor.getState().setExecutionState({ status: 'running' }))
    expect(action()).toBeDisabled()
    fireEvent.click(action())
    expect(execute).not.toHaveBeenCalled()
    act(() => editor.getState().setExecutionState({ status: state }))
    expect(action()).toBeEnabled()
  })

  it('does not erase selection while displaying an execution result', () => {
    const { status, element } = showNode({ selected: true })
    status(NodeExecutionStatus.COMPLETED)
    expect(element().closest('.bg-card')).toHaveClass('ring-2')
    expect(action()).toHaveAccessibleName(/success/)
  })
})
