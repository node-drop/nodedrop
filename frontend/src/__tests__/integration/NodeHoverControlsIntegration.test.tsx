import { action, showNode, toggle } from '../support/node'
import { editor, toast } from '../support/editor'
import { describe, it, expect } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { canNodeExecuteIndividually, shouldShowExecuteButton, shouldShowDisableButton } from '@/utils/nodeTypeClassification'

describe('Registry and live canvas integration', () => {
  it.each(['action', 'transform', 'condition', 'trigger'])('uses catalog capabilities for %s', category => {
    showNode({ category, type: 'registered' })
    expect(canNodeExecuteIndividually('registered')).toBe(true)
    expect(shouldShowExecuteButton('registered')).toBe(true)
    expect(shouldShowDisableButton('registered')).toBe(true)
    expect(action()).toBeEnabled()
  })

  it('respects non-disableable definitions in the toolbar and menu', async () => {
    const { menu } = showNode({ canBeDisabled: false })
    expect(shouldShowDisableButton('http-request')).toBe(false)
    expect(screen.queryByRole('switch')).toBeNull()
    await menu()
    expect(screen.queryByRole('menuitem', { name: 'Disable Node' })).toBeNull()
  })

  it.each(['tool', 'service'])('refuses standalone execution for %s nodes', category => {
    showNode({ category })
    expect(shouldShowExecuteButton('http-request')).toBe(false)
    expect(screen.queryByRole('button', { name: /Execute/ })).toBeNull()
  })

  it.each([['trigger', 'workflow'], ['action', 'single'], ['transform', 'single']])('dispatches catalog %s nodes in %s mode', async (category, mode) => {
    const { execute } = showNode({ type: 'third-party', category })
    fireEvent.click(action())
    await waitFor(() => expect(execute).toHaveBeenCalledWith('start', undefined, mode))
    expect(action()).toBeEnabled()
  })

  it('reflects external disable and enable updates', () => {
    showNode()
    act(() => editor.getState().updateNode('start', { disabled: true }))
    expect(toggle()).toHaveAccessibleName(/Enable Test Node/)
    expect(action()).toBeDisabled()
    act(() => editor.getState().updateNode('start', { disabled: false }))
    expect(action()).toBeEnabled()
  })

  it('dispatches only once during a pending operation', async () => {
    let finish!: () => void
    const { execute } = showNode()
    execute.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
    fireEvent.click(action())
    expect(action()).toBeDisabled()
    fireEvent.click(action())
    expect(execute).toHaveBeenCalledOnce()
    await act(async () => { finish() })
    expect(action()).toBeEnabled()
  })

  it('requires a saved workflow', () => {
    const { execute } = showNode()
    act(() => editor.getState().updateWorkflow({ id: 'new' }))
    fireEvent.click(action())
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/save/i))
    expect(execute).not.toHaveBeenCalled()
  })

  it.each(['Network failure', 'Request timeout', 'Server busy'])('recovers after %s', async message => {
    const { execute } = showNode()
    execute.mockRejectedValueOnce(new Error(message))
    fireEvent.click(action())
    await waitFor(() => expect(action()).toHaveAccessibleName(/retry/))
    fireEvent.click(action())
    await waitFor(() => expect(action()).toHaveAccessibleName(/^Execute http/))
    expect(execute).toHaveBeenCalledTimes(2)
  })
})
