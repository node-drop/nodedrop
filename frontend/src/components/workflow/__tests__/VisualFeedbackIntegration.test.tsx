import { action, showNode, toggle } from '@/__tests__/support/node'
import { editor } from '@/__tests__/support/editor'
import { describe, it, expect } from 'vitest'
import { act, fireEvent } from '@testing-library/react'
import { NodeExecutionStatus } from '@/types'

describe('Execution transitions on the canvas', () => {
  it('updates both card and action from running to success', () => {
    const { element, status } = showNode()
    status(NodeExecutionStatus.RUNNING)
    expect(action()).toBeDisabled()
    status(NodeExecutionStatus.COMPLETED)
    expect(element().closest('.bg-card')).toHaveClass('border-green-500')
    expect(action()).toHaveAccessibleName(/success/)
    expect(action()).toBeEnabled()
  })

  it('updates both card and action on a retryable failure', () => {
    const { element, status } = showNode()
    status(NodeExecutionStatus.RUNNING)
    status(NodeExecutionStatus.FAILED, 'server unavailable')
    expect(element().closest('.bg-card')).toHaveClass('border-red-500')
    expect(action()).toHaveAccessibleDescription(/retry/)
  })

  it('locks the action during a whole-workflow run', () => {
    const { execute } = showNode()
    act(() => editor.getState().setExecutionState({ status: 'running' }))
    fireEvent.click(action())
    expect(execute).not.toHaveBeenCalled()
  })

  it('resumes from paused without retaining the waiting indicator', () => {
    const { status, element } = showNode()
    status(NodeExecutionStatus.RUNNING)
    status(NodeExecutionStatus.PAUSED)
    expect(element().closest('.bg-card')).toHaveClass('border-yellow-500')
    status(NodeExecutionStatus.RUNNING)
    expect(action()).toHaveAccessibleName(/Executing/)
    status(NodeExecutionStatus.COMPLETED)
    expect(element().closest('.bg-card')).toHaveClass('border-green-500')
  })

  it('disabled styling wins over the last result and selection', () => {
    const { status, element } = showNode({ selected: true })
    status(NodeExecutionStatus.COMPLETED)
    fireEvent.click(toggle())
    expect(element().closest('.bg-card')).toHaveClass('opacity-60')
    expect(action()).toBeDisabled()
  })
})
